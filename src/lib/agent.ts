// Tally's listing agent. Given a Solana mint it gathers chain + Coingecko data,
// labels the top holders, works out circulating supply the way Coingecko
// defines it, scores listing readiness and writes the founder's memo.
import { ask as aiAsk, lastWorkingModel } from "./ai";
import { applyFindings, investigate } from "./investigate";
import { coingecko, CoingeckoError, gtPoolUrl, gtTokenUrl, type Source } from "./coingecko";
import {
  balanceOf,
  getMint,
  getMultipleAccounts,
  INCINERATOR,
  isOnCurve,
  KNOWN_PROGRAMS,
  launchSigner,
  programsTouching,
  solscan,
} from "./solana";
import type { Check, Holder, Pool, Report, TokenRecord } from "./types";
import { isStreamflowLabel, nextUnlock, streamflowUnlocks, type Unlock } from "./unlocks";

export type AgentEvent =
  | { type: "step"; text: string }
  | { type: "found"; text: string }
  | { type: "warn"; text: string }
  | { type: "tool"; text: string };

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const CURVE_DEX = /(dbc|bonding|pump-?fun$|pumpfun$|launchlab|moonshot|boop|believe|bags)/i;
const EXCHANGE = /(binance|bybit|okx|gate|mexc|kucoin|bitget|coinbase|kraken|htx|bitmart|lbank|crypto\.com)/i;

export const fmt = (n: number | null | undefined, d = 2) =>
  n === null || n === undefined ? "n/a" : n.toLocaleString("en-US", { maximumFractionDigits: d });

export async function runAgent(
  mint: string,
  emit: (e: AgentEvent) => void,
  prev: TokenRecord | null,
): Promise<Report> {
  const steps: string[] = [];
  const sources: Source[] = [];
  const step = (text: string) => {
    steps.push(text);
    emit({ type: "step", text });
  };
  const found = (text: string) => {
    steps.push(`  ${text}`);
    emit({ type: "found", text });
  };
  const warn = (text: string) => {
    steps.push(`  ! ${text}`);
    emit({ type: "warn", text });
  };

  // 1. Chain: the mint account itself.
  step("Reading the mint account on Solana");
  const chain = await getMint(mint);
  if (!chain) throw new Error("That address is not a token mint on Solana mainnet.");
  found(
    `Supply ${fmt(chain.supply, 4)} · ${chain.decimals} decimals · mint authority ${chain.mintAuthority ? "LIVE" : "revoked"} · freeze authority ${chain.freezeAuthority ? "LIVE" : "revoked"}`,
  );

  // 2. Coingecko: token data + info.
  step("Pulling market data and token info from Coingecko");
  let t: any = null;
  let info: any = null;
  try {
    const [a, b] = await Promise.all([coingecko.token(mint), coingecko.tokenInfo(mint)]);
    t = a.data?.data?.attributes ?? null;
    info = b.data?.data?.attributes ?? null;
    sources.push(a.source, b.source);
  } catch (e) {
    if (e instanceof CoingeckoError && e.status === 404) warn("Coingecko has no onchain record of this token yet");
    else throw e;
  }
  const coingeckoId: string | null = t?.coingecko_coin_id ?? info?.coingecko_coin_id ?? null;
  const name = t?.name ?? info?.name ?? "Unknown token";
  const symbol = t?.symbol ?? info?.symbol ?? "?";
  if (t) found(`${name} (${symbol}) · ${coingeckoId ? `listed on Coingecko as "${coingeckoId}"` : "not listed on Coingecko yet"}`);
  const lp = t?.launchpad_details ?? info?.launchpad_details ?? null;
  const graduationPct = num(lp?.graduation_percentage);
  const stillOnCurve = !!lp && lp.completed === false;
  if (lp) found(`Launchpad bonding curve: ${fmt(graduationPct)}% to graduation${stillOnCurve ? " (not graduated)" : " (graduated)"}`);

  // 3. Pools.
  step("Finding the token's trading pools");
  let pools: Pool[] = [];
  if (t) {
    try {
      const p = await coingecko.pools(mint);
      sources.push(p.source);
      pools = (p.data?.data ?? []).map((x: any) => ({
        address: x.attributes.address,
        name: x.attributes.name,
        dex: x.relationships?.dex?.data?.id ?? "unknown",
        reserveUsd: num(x.attributes.reserve_in_usd) ?? 0,
        volume24h: num(x.attributes.volume_usd?.h24) ?? 0,
        createdAt: x.attributes.pool_created_at ?? null,
      }));
    } catch (e) {
      warn(`Could not read pools: ${(e as Error).message}`);
    }
  }
  const dexPools = pools.filter((p) => !CURVE_DEX.test(p.dex));
  found(
    pools.length
      ? `${pools.length} pool(s): ${pools
          .slice(0, 4)
          .map((p) => `${p.dex} $${fmt(p.reserveUsd, 0)} liquidity`)
          .join(", ")}`
      : "No pools found",
  );

  // 4. If already listed, read Coingecko's own supply numbers for comparison.
  let cgCirculating: number | null = null;
  let cgTotal: number | null = null;
  if (coingeckoId) {
    step("Token is listed: reading Coingecko's circulating supply to compare");
    try {
      const c = await coingecko.coin(coingeckoId);
      sources.push(c.source);
      cgCirculating = num(c.data?.market_data?.circulating_supply);
      cgTotal = num(c.data?.market_data?.total_supply);
      found(`Coingecko shows circulating ${fmt(cgCirculating, 0)} / total ${fmt(cgTotal, 0)}`);
    } catch (e) {
      warn(`Could not read coin data: ${(e as Error).message}`);
    }
  }

  // 5. Holders.
  step("Pulling the top holders from Coingecko");
  let rawHolders: any[] = [];
  if (t) {
    try {
      const h = await coingecko.topHolders(mint, 20);
      sources.push(h.source);
      rawHolders = h.data?.data?.attributes?.holders ?? [];
    } catch (e) {
      warn(`Top holders unavailable: ${(e as Error).message}`);
    }
  }
  found(`${rawHolders.length} holders to inspect`);

  // 6. Launch wallet (for ownership verification + creator labelling).
  step("Tracing the wallet that launched the token");
  let signer: { wallet: string; sig: string } | null = null;
  try {
    signer = await launchSigner(mint);
    if (signer) found(`Launch transaction paid by ${short(signer.wallet)}`);
    else warn("Too much history to trace the launch transaction on this RPC");
  } catch (e) {
    warn(`Could not trace launch: ${(e as Error).message}`);
  }
  const developer: string | null = info?.developer_address ?? null;
  if (developer) found(`Coingecko lists the developer wallet as ${short(developer)}`);

  // 7. Label holders.
  step("Labelling each top holder (pool, lock, burn, team or real holder)");
  const holders = await labelHolders(rawHolders, mint, pools, developer, signer?.wallet ?? null, prev, found);

  // 7b. Unlock calendar from Streamflow.
  step("Reading vesting schedules from Streamflow");
  let unlocks: Unlock[] = [];
  try {
    unlocks = await streamflowUnlocks(mint, chain.decimals);
    if (unlocks.length) {
      const locked = unlocks.reduce((s, u) => s + u.lockedNow, 0);
      const nx = nextUnlock(unlocks);
      found(
        `${unlocks.length} Streamflow stream(s), ${fmt(locked, 0)} still locked${nx ? ` · next unlock ${fmt(nx.amount, 0)} on ${new Date(nx.at * 1000).toUTCString().slice(0, 16)}` : ""}`,
      );
    } else found("No Streamflow vesting streams for this token");
  } catch (e) {
    warn(`Could not read Streamflow schedules: ${(e as Error).message.slice(0, 120)}`);
  }

  // 7c. The investigator: an AI loop with on-chain tools looks into the
  //     wallets the rules above can't label for sure.
  let investigation: Report["investigation"] = null;
  const unsure = holders.filter((h) => h.circulating === "ask" || (h.cls === "holder" && h.pct >= 2 && !h.cgLabel));
  if (unsure.length) {
    step(`Investigating ${unsure.length} wallet${unsure.length === 1 ? "" : "s"} I can't label for sure`);
    let toolCalls = 0;
    try {
      const findings = await investigate(
        { mint, decimals: chain.decimals, symbol, developer, launch: signer?.wallet ?? null, pools, holders },
        (e) => {
          if (e.type === "tool") {
            toolCalls++;
            steps.push(`    > ${e.text}`);
            emit(e);
          } else if (e.type === "found") found(e.text);
          else warn(e.text);
        },
      );
      applyFindings(holders, findings, new Set((prev?.excluded ?? []).map((x) => x.address)));
      investigation = { model: lastWorkingModel(), toolCalls, findings: findings.length, summary: `${findings.length} wallet(s) investigated with ${toolCalls} on-chain lookups` };
      if (!findings.length) warn("The investigator didn't reach a conclusion on any wallet");
    } catch (e) {
      warn(`Investigation skipped: ${(e as Error).message.slice(0, 120)}`);
    }
  }

  // 8. Supply maths, Coingecko's definition:
  //    total = max supply minus burned; circulating = total minus locked, vested,
  //    foundation and treasury wallets.
  step("Calculating circulating supply the way Coingecko defines it");
  const confirmed = new Set((prev?.excluded ?? []).map((x) => x.address));
  const burned = holders.filter((h) => h.cls === "burn").reduce((s, h) => s + h.amount, 0);
  // Streamflow locks come from the streams themselves (all of them, not only the
  // ones in the top 20); other lock programs from the holder list.
  const sfLocked = unlocks.reduce((s, u) => s + u.lockedNow, 0);
  const locked =
    holders.filter((h) => h.cls === "lock" && !(unlocks.length && isStreamflowLabel(h.clsLabel))).reduce((s, h) => s + h.amount, 0) +
    sfLocked;
  let confirmedExcluded = 0;
  for (const h of holders) if (confirmed.has(h.address) && h.cls !== "lock" && h.cls !== "burn") confirmedExcluded += h.amount;
  // Founder-confirmed wallets that are not in the top list.
  for (const x of prev?.excluded ?? []) {
    if (holders.some((h) => h.address === x.address)) continue;
    try {
      confirmedExcluded += (await balanceOf(x.address, mint)).amount;
    } catch {}
  }
  const pendingReview = holders
    .filter((h) => h.circulating === "ask" && !confirmed.has(h.address))
    .reduce((s, h) => s + h.amount, 0);
  const total = chain.supply - burned;
  const circulating = Math.max(0, total - locked - confirmedExcluded);
  const supply = {
    total,
    burned,
    locked,
    confirmedExcluded,
    pendingReview,
    circulating,
    circulatingIfConfirmed: Math.max(0, circulating - pendingReview),
  };
  found(
    `Total ${fmt(total, 0)} · locked ${fmt(locked, 0)} · excluded by founder ${fmt(confirmedExcluded, 0)} → circulating ${fmt(circulating, 0)}`,
  );
  if (pendingReview > 0) found(`${fmt(pendingReview, 0)} sits in wallets the founder should confirm (team, treasury or not)`);

  // 9. Readiness checks.
  step("Scoring listing readiness");
  const checks = buildChecks({ chain, t, info, pools, dexPools, holders, stillOnCurve, coingeckoId });
  const scored = checks.filter((c) => c.weight > 0);
  const tw = scored.reduce((s, c) => s + c.weight, 0);
  const got = scored.reduce((s, c) => s + c.weight * (c.status === "pass" ? 1 : c.status === "warn" ? 0.5 : 0), 0);
  const score = Math.round((got / tw) * 100);
  const blocker = checks.some((c) => (c.id === "tracked" || c.id === "mint" || c.id === "honeypot") && c.status === "fail");
  const verdict: Report["verdict"] = coingeckoId
    ? "listed"
    : blocker
      ? "not_ready"
      : score >= 80
        ? "ready"
        : score >= 55
          ? "almost"
          : "not_ready";
  found(`Score ${score}/100 · ${verdictText(verdict)}`);

  // The developer wallet Coingecko records is the strongest signal. The launch
  // fee payer is only used when there is none, because launchpads (Bags,
  // pump.fun) often pay for the launch from their own wallet.
  const owners = [
    developer && { wallet: developer, why: "Developer wallet on Coingecko", url: solscan.account(developer) },
    !developer && signer && { wallet: signer.wallet, why: "Paid for the launch transaction", url: solscan.tx(signer.sig) },
    chain.mintAuthority && { wallet: chain.mintAuthority, why: "Current mint authority", url: solscan.account(chain.mintAuthority) },
  ].filter(Boolean) as Report["owners"];

  const report: Report = {
    runAt: new Date().toISOString(),
    steps,
    sources,
    token: { mint, name, symbol, image: t?.image_url ?? info?.image_url ?? null, decimals: chain.decimals },
    market: {
      priceUsd: num(t?.price_usd),
      fdvUsd: num(t?.fdv_usd),
      marketCapUsd: num(t?.market_cap_usd),
      reserveUsd: num(t?.total_reserve_in_usd),
      volume24h: num(t?.volume_usd?.h24),
      coingeckoId,
      onCurve: stillOnCurve,
      graduationPct,
      pools,
      cgCirculating,
      cgTotal,
    },
    info: {
      websites: info?.websites ?? [],
      twitter: info?.twitter_handle ?? null,
      telegram: info?.telegram_handle ?? null,
      discord: info?.discord_url ?? null,
      description: info?.description ?? null,
      gtScore: num(info?.gt_score),
      holdersCount: num(info?.holders?.count),
      top10Pct: num(info?.holders?.distribution_percentage?.top_10),
      honeypot: info?.is_honeypot ?? null,
      developerAddress: developer,
      developerHoldingPct: num(info?.developer_holding_percentage),
      categories: info?.categories ?? [],
    },
    chain: { ...chain, launchSigner: signer },
    holders,
    supply,
    checks,
    score,
    verdict,
    owners,
    ai: null,
    unlocks,
    investigation,
  };

  // 10. AI write-up, grounded only in the facts above.
  step("Writing the founder memo and listing description");
  try {
    report.ai = await writeMemo(report);
    found("Memo ready");
  } catch (e) {
    warn(`AI write-up unavailable, using the plain summary (${(e as Error).message.slice(0, 80)})`);
    report.ai = plainMemo(report);
  }
  return report;
}

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export const verdictText = (v: Report["verdict"]) =>
  ({ ready: "Ready to apply", almost: "Almost ready", not_ready: "Not ready yet", listed: "Already listed" })[v];

async function labelHolders(
  raw: any[],
  mint: string,
  pools: Pool[],
  developer: string | null,
  launch: string | null,
  prev: TokenRecord | null,
  found: (t: string) => void,
): Promise<Holder[]> {
  if (!raw.length) return [];
  const addresses = raw.map((h) => String(h.address));
  const accounts = await getMultipleAccounts(addresses).catch(() => addresses.map(() => null));
  const poolSet = new Set(pools.map((p) => p.address));
  const confirmed = new Set((prev?.excluded ?? []).map((x) => x.address));
  const out: Holder[] = [];
  let traced = 0;

  for (let i = 0; i < raw.length; i++) {
    const h = raw[i];
    const acc = accounts[i];
    let entity = addresses[i];
    let tokenAccount: string | null = null;
    // Coingecko may return a token account; resolve it to the account's owner.
    if (acc?.data?.parsed?.type === "account") {
      tokenAccount = entity;
      entity = acc.data.parsed.info.owner;
    }
    const base: Holder = {
      rank: Number(h.rank ?? i + 1),
      address: entity,
      amount: num(h.amount) ?? 0,
      pct: num(h.percentage) ?? 0,
      valueUsd: num(h.value),
      cgLabel: h.label && !/^wallet \d+$/i.test(h.label) ? h.label : null,
      cls: "holder",
      clsLabel: "Holder",
      circulating: true,
      evidence: [{ text: "Account on Solscan", url: solscan.account(entity) }],
    };

    if (entity === INCINERATOR) {
      Object.assign(base, { cls: "burn", clsLabel: "Burn address", circulating: false });
      base.evidence.push({ text: "Solana incinerator: tokens sent here can never move" });
    } else if (poolSet.has(entity)) {
      const p = pools.find((x) => x.address === entity)!;
      Object.assign(base, { cls: CURVE_DEX.test(p.dex) ? "curve" : "pool", clsLabel: `${p.dex} pool`, circulating: true });
      base.evidence.push({ text: "Matches a pool on GeckoTerminal", url: gtPoolUrl(entity) });
    } else if (!isOnCurve(entity)) {
      // Program-controlled account. Work out which program.
      let kind: string | null = null;
      let pname = "Program-controlled account";
      const ownerAcc = (await getMultipleAccounts([entity]).catch(() => [null]))[0];
      if (ownerAcc && KNOWN_PROGRAMS[ownerAcc.owner]) {
        kind = KNOWN_PROGRAMS[ownerAcc.owner].kind;
        pname = KNOWN_PROGRAMS[ownerAcc.owner].name;
        base.evidence.push({ text: `Account owned by ${pname}`, url: solscan.account(ownerAcc.owner) });
      } else if (traced < 6) {
        traced++;
        try {
          const ta = tokenAccount ?? (await balanceOf(entity, mint)).accounts[0];
          if (ta) {
            const r = await programsTouching(ta);
            if (r.known[0]) {
              kind = r.known[0].kind;
              pname = r.known[0].name;
              base.evidence.push({ text: `Its token account was last used by ${pname}`, url: solscan.tx(r.known[0].sig) });
            } else if (r.unknownProgram) {
              base.evidence.push({ text: `Last used by an unrecognised program`, url: solscan.account(r.unknownProgram) });
            }
          }
        } catch {}
      }
      if (kind === "lock") Object.assign(base, { cls: "lock", clsLabel: pname, circulating: false });
      else if (kind === "pool" || kind === "curve") Object.assign(base, { cls: kind, clsLabel: pname, circulating: true });
      else if (kind === "multisig")
        Object.assign(base, { cls: "multisig", clsLabel: `${pname} (likely treasury)`, circulating: "ask" });
      else Object.assign(base, { cls: "program", clsLabel: pname, circulating: "ask" });
    } else if (entity === developer || entity === launch) {
      Object.assign(base, { cls: "creator", clsLabel: "Creator / developer wallet", circulating: "ask" });
      base.evidence.push({ text: entity === developer ? "Coingecko developer address" : "Paid for the launch transaction" });
    } else if (base.cgLabel && EXCHANGE.test(base.cgLabel)) {
      Object.assign(base, { cls: "holder", clsLabel: `Exchange: ${base.cgLabel}`, circulating: true });
    } else if (base.pct >= 3) {
      Object.assign(base, { cls: "possible_team", clsLabel: "Large wallet (team or treasury?)", circulating: "ask" });
      base.evidence.push({ text: `Holds ${fmt(base.pct)}% of supply: big enough that the founder should say what it is` });
    }
    if (base.cgLabel) base.evidence.push({ text: `Coingecko label: ${base.cgLabel}` });
    if (confirmed.has(base.address) && base.circulating !== false) {
      base.circulating = false;
      base.clsLabel += " · confirmed treasury by founder";
    }
    out.push(base);
  }
  const counts = out.reduce<Record<string, number>>((m, h) => ((m[h.cls] = (m[h.cls] ?? 0) + 1), m), {});
  found(
    Object.entries(counts)
      .map(([k, v]) => `${v} ${k.replace("_", " ")}`)
      .join(" · "),
  );
  return out;
}

function buildChecks(x: {
  chain: { mintAuthority: string | null; freezeAuthority: string | null };
  t: any;
  info: any;
  pools: Pool[];
  dexPools: Pool[];
  holders: Holder[];
  stillOnCurve: boolean;
  coingeckoId: string | null;
}): Check[] {
  const checks: Check[] = [];
  const dexLiq = x.dexPools.reduce((s, p) => s + p.reserveUsd, 0);
  const vol = x.pools.reduce((s, p) => s + p.volume24h, 0);

  checks.push({
    id: "tracked",
    label: "Trades on a DEX pool Coingecko tracks",
    weight: 20,
    status: x.dexPools.length ? "pass" : "fail",
    detail: x.dexPools.length
      ? `${x.dexPools.length} DEX pool(s) found on GeckoTerminal.`
      : x.stillOnCurve
        ? "Only trading on its launchpad bonding curve. Coingecko requires active trading on an exchange it tracks, so graduate to a DEX pool first."
        : "No trading pool found. Coingecko requires the token to be actively trading on an exchange it tracks.",
    source: "support.coingecko.com: How to List a New Cryptocurrency",
  });
  checks.push({
    id: "liquidity",
    label: "Enough liquidity",
    weight: 15,
    status: dexLiq >= 50_000 ? "pass" : dexLiq >= 10_000 ? "warn" : "fail",
    detail: `$${fmt(dexLiq, 0)} in DEX pools. Coingecko names liquidity as a criterion but publishes no number; Tally's guide is $50k+ (warn under $50k, fail under $10k).`,
  });
  checks.push({
    id: "volume",
    label: "Organic trading volume",
    weight: 10,
    status: vol >= 10_000 ? "pass" : vol >= 1_000 ? "warn" : "fail",
    detail: `$${fmt(vol, 0)} traded in the last 24h across all pools.`,
  });
  checks.push({
    id: "mint",
    label: "Mint authority revoked",
    weight: 10,
    status: x.chain.mintAuthority ? "fail" : "pass",
    detail: x.chain.mintAuthority
      ? `Mint authority is still live (${x.chain.mintAuthority}). Anyone holding it can print more tokens. Revoke it before applying.`
      : "No one can mint more tokens (read from the mint account on Solana).",
  });
  checks.push({
    id: "freeze",
    label: "Freeze authority revoked",
    weight: 10,
    status: x.chain.freezeAuthority ? "fail" : "pass",
    detail: x.chain.freezeAuthority
      ? `Freeze authority is live (${x.chain.freezeAuthority}): holders' tokens can be frozen. Coingecko checks for suspicious functions.`
      : "No one can freeze holders' tokens.",
  });
  const hc = num(x.info?.holders?.count);
  checks.push({
    id: "holders",
    label: "Holder base",
    weight: 10,
    status: hc === null ? "warn" : hc >= 300 ? "pass" : hc >= 100 ? "warn" : "fail",
    detail: hc === null ? "Coingecko has no holder count yet." : `${fmt(hc, 0)} holders according to Coingecko.`,
  });
  const top10 = x.holders
    .filter((h) => !["pool", "curve", "lock", "burn"].includes(h.cls))
    .slice(0, 10)
    .reduce((s, h) => s + h.pct, 0);
  checks.push({
    id: "concentration",
    label: "Supply not concentrated in a few wallets",
    weight: 10,
    status: !x.holders.length ? "warn" : top10 <= 30 ? "pass" : top10 <= 50 ? "warn" : "fail",
    detail: x.holders.length
      ? `Top 10 non-pool, non-lock wallets hold ${fmt(top10)}% of supply.`
      : "No holder data to check.",
  });
  const sites = (x.info?.websites ?? []).length;
  const tw = !!x.info?.twitter_handle;
  checks.push({
    id: "presence",
    label: "Website and socials",
    weight: 10,
    status: sites && tw ? "pass" : sites || tw ? "warn" : "fail",
    detail: `${sites ? "Website listed" : "No website"} · ${tw ? `X @${x.info.twitter_handle}` : "no X account"} on Coingecko's token info. Coingecko rejects projects whose site doesn't explain purpose, team and socials.`,
    source: "support.coingecko.com: Why is my token not listed",
  });
  const oldest = x.pools
    .map((p) => (p.createdAt ? Date.parse(p.createdAt) : NaN))
    .filter((n) => !Number.isNaN(n))
    .sort((a, b) => a - b)[0];
  const days = oldest ? (Date.now() - oldest) / 86_400_000 : null;
  checks.push({
    id: "age",
    label: "Trading history",
    weight: 5,
    status: days === null ? "fail" : days >= 14 ? "pass" : days >= 3 ? "warn" : "fail",
    detail: days === null ? "No pool age available." : `Oldest pool is ${fmt(days, 1)} days old (project maturity is a Coingecko criterion).`,
  });
  const hp = x.info?.is_honeypot;
  checks.push({
    id: "honeypot",
    label: "Not a honeypot",
    weight: 0,
    status: hp === true ? "fail" : hp === false ? "pass" : "warn",
    detail: hp === true ? "Coingecko flags this token as a honeypot." : hp === false ? "Coingecko reports no honeypot." : "Honeypot status unknown (normal on Solana).",
  });
  return checks;
}

function plainMemo(r: Report): { memo: string; description: string } {
  const fixes = r.checks.filter((c) => c.status !== "pass" && c.weight > 0).sort((a, b) => b.weight - a.weight);
  const head =
    r.verdict === "listed"
      ? `${r.token.symbol} is already on Coingecko.`
      : r.verdict === "ready"
        ? `${r.token.symbol} looks ready to apply.`
        : `${r.token.symbol} is ${r.verdict === "almost" ? "almost ready" : "not ready yet"} (score ${r.score}/100).`;
  const fixLine = fixes.length ? ` Fix first: ${fixes.slice(0, 3).map((f) => f.label.charAt(0).toLowerCase() + f.label.slice(1)).join(", then ")}.` : "";
  const supply = ` Circulating supply by Coingecko's rules is ${fmt(r.supply.circulating, 0)} of ${fmt(r.supply.total, 0)}.`;
  return {
    memo: head + fixLine + supply,
    description: `${r.token.name} (${r.token.symbol}) is a token on Solana. [Founder: describe what the project does, who it is for and how the token is used, in the third person, 400+ characters.]`,
  };
}

async function writeMemo(r: Report): Promise<{ memo: string; description: string }> {
  const facts = {
    token: r.token,
    verdict: verdictText(r.verdict),
    score: r.score,
    failedOrWarned: r.checks.filter((c) => c.status !== "pass").map((c) => ({ check: c.label, status: c.status, detail: c.detail })),
    supply: Object.fromEntries(Object.entries(r.supply).map(([k, v]) => [k, Math.round(Number(v))])),
    market: { ...r.market, pools: r.market.pools.slice(0, 3) },
    coingeckoDescription: r.info.description,
    websites: r.info.websites,
    twitter: r.info.twitter,
    categories: r.info.categories,
  };
  const text = await aiAsk({
    instructions: [
      "You are Tally, an agent that prepares Solana tokens for a Coingecko listing.",
      "Use ONLY the facts in the JSON. Never invent numbers, partners, team members or features.",
      "Never use em dashes. Use commas or full stops. Plain, direct English, no hype words. Write token amounts as whole numbers with commas.",
      "Return strict JSON: {\"memo\": string, \"description\": string}.",
      "memo: 3 to 5 short sentences to the founder: the verdict, the most important fixes in order, and one line on circulating supply.",
      "description: the project description for Coingecko's form. Third person, neutral, at least 400 characters, no price talk or promises.",
      "If the facts don't say what the project does, write what is known and add placeholders like [Founder: describe what the product does] instead of guessing.",
    ].join("\n"),
    prompt: JSON.stringify(facts),
  });
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  const parsed = JSON.parse(json);
  const clean = (s: string) => String(s ?? "").replace(/—/g, ",").trim();
  return { memo: clean(parsed.memo), description: clean(parsed.description) };
}
