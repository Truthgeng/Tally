// The investigator: an AI agent loop that looks into the wallets Tally's rules
// can't label for sure. It picks which wallets to dig into, calls on-chain
// tools (who funded it, where its tokens came from, what program owns it,
// what else it holds), decides when it has enough evidence, and records a
// finding with that evidence. Facts it proves (pool, lock, exchange) are
// applied; team or treasury calls go to the founder to confirm.
import { isStepCount, jsonSchema, tool } from "ai";
import { ask as aiAsk } from "./ai";
import { isOnCurve, KNOWN_PROGRAMS, rpc, solscan } from "./solana";
import type { Holder, Pool } from "./types";

type Emit = (e: { type: "tool" | "found" | "warn"; text: string }) => void;
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const when = (t?: number | null) => (t ? new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "unknown time");

export type Finding = {
  address: string;
  verdict: "team" | "treasury" | "exchange" | "pool" | "lock" | "holder" | "unclear";
  confidence: "high" | "medium" | "low";
  reason: string;
  evidence: string[];
};

export type Ctx = {
  mint: string;
  decimals: number;
  symbol: string;
  developer: string | null;
  launch: string | null;
  pools: Pool[];
  holders: Holder[];
};

async function getTx(sig: string) {
  return rpc<any>("getTransaction", [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }]).catch(() => null);
}

// Tokens sit in token accounts owned by the wallet, so token transfers show up
// on those accounts' history, not always on the wallet's own.
async function tokenAccountsOf(owner: string, mint: string): Promise<string[]> {
  const r = await rpc<any>("getTokenAccountsByOwner", [owner, { mint }, { encoding: "jsonParsed" }]);
  return (r?.value ?? []).map((a: any) => a.pubkey as string);
}

async function signaturesFor(addresses: string[], limit: number) {
  const lists = await Promise.all(addresses.map((a) => rpc<any[]>("getSignaturesForAddress", [a, { limit }])));
  const seen = new Map<string, any>();
  for (const l of lists) for (const s of l ?? []) if (!seen.has(s.signature)) seen.set(s.signature, s);
  return [...seen.values()].sort((a, b) => (b.blockTime ?? 0) - (a.blockTime ?? 0));
}

function programsIn(tx: any): string[] {
  const ids = new Set<string>();
  for (const ix of tx?.transaction?.message?.instructions ?? []) ids.add(ix.programId);
  for (const inner of tx?.meta?.innerInstructions ?? []) for (const ix of inner.instructions) ids.add(ix.programId);
  return [...ids].filter((id) => KNOWN_PROGRAMS[id]).map((id) => KNOWN_PROGRAMS[id].name);
}

// How this transaction moved the token for `owner`, and who was on the other side.
function tokenMove(tx: any, owner: string, mint: string) {
  const pre = tx?.meta?.preTokenBalances ?? [];
  const post = tx?.meta?.postTokenBalances ?? [];
  const bal = (arr: any[], o: string) =>
    arr.filter((b: any) => b.mint === mint && b.owner === o).reduce((s: number, b: any) => s + Number(b.uiTokenAmount?.uiAmount ?? 0), 0);
  const delta = bal(post, owner) - bal(pre, owner);
  const owners = new Set<string>([...pre, ...post].filter((b: any) => b.mint === mint).map((b: any) => b.owner));
  owners.delete(owner);
  const others = [...owners]
    .map((o) => ({ o, d: bal(post, o) - bal(pre, o) }))
    .filter((x) => Math.abs(x.d) > 0 && Math.sign(x.d) === -Math.sign(delta))
    .sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
  return { delta, counterparty: others[0]?.o ?? null };
}

// The tool kit shared by the run-time investigator and the chat agent.
export function makeKit(ctx: Ctx, emit: Emit, opts: { anyAddress: boolean; limitMs: number }) {
  const findings: Finding[] = [];
  const known = new Map<string, string>();
  if (ctx.developer) known.set(ctx.developer, "Coingecko developer address");
  if (ctx.launch) known.set(ctx.launch, "paid for the token's launch");
  for (const p of ctx.pools) known.set(p.address, `${p.dex} pool`);
  for (const h of ctx.holders) if (!known.has(h.address)) known.set(h.address, `top holder #${h.rank} (${h.pct.toFixed(2)}%)`);
  // Full addresses in tool results, so the agent can follow a wallet it just found.
  const tag = (a: string | null) => (a ? `${a}${known.has(a) ? ` [${known.get(a)}]` : ""}` : "unknown");
  let calls = 0;
  const started = Date.now();
  const LIMIT_MS = opts.limitMs;
  const budget = () =>
    ++calls > 30
      ? "Tool budget used up. Record your findings now with what you have."
      : Date.now() - started > LIMIT_MS - 25_000
        ? "Time is almost up. Do not call more lookup tools: record your findings now with what you have."
        : null;
  const safe =
    <A,>(fn: (a: A) => Promise<unknown>) =>
    async (a: A) => {
      try {
        return await fn(a);
      } catch (e) {
        return { error: `LOOKUP FAILED (${(e as Error).message.slice(0, 80)}). This is missing data, not evidence. Retry once or treat the wallet as unclear.` };
      }
    };

  const tools = {
    inspect_account: tool({
      description: "What kind of account this is: a normal wallet or a program-controlled account, which program owns it, its SOL balance and how much of this token it holds.",
      inputSchema: jsonSchema<{ address: string }>({ type: "object", properties: { address: { type: "string" } }, required: ["address"] }),
      execute: safe(async ({ address }) => {
        const stop = budget();
        if (stop) return stop;
        emit({ type: "tool", text: `Inspecting account ${short(address)}` });
        const info = await rpc<any>("getAccountInfo", [address, { encoding: "jsonParsed" }]);
        const v = info?.value;
        const toks = await rpc<any>("getTokenAccountsByOwner", [address, { mint: ctx.mint }, { encoding: "jsonParsed" }]);
        const held = (toks?.value ?? []).reduce((s: number, a: any) => s + Number(a.account.data.parsed.info.tokenAmount.uiAmount ?? 0), 0);
        return {
          address,
          isNormalWallet: isOnCurve(address),
          ownerProgram: v?.owner ? (KNOWN_PROGRAMS[v.owner]?.name ?? (v.owner === "11111111111111111111111111111111" ? "System program (normal wallet)" : v.owner)) : "none: the wallet has no SOL, but it can still own token accounts",
          sol: v ? v.lamports / 1e9 : 0,
          holdsThisToken: held,
          knownAs: known.get(address) ?? null,
        };
      }),
    }),

    token_history: tool({
      description: `Recent transactions of this wallet that moved ${ctx.symbol}: when, how much in or out, from or to whom, and which known programs (DEX pools, locks) were involved. Shows whether it bought, received a transfer, sold or never moved.`,
      inputSchema: jsonSchema<{ address: string }>({ type: "object", properties: { address: { type: "string" } }, required: ["address"] }),
      execute: safe(async ({ address }) => {
        const stop = budget();
        if (stop) return stop;
        emit({ type: "tool", text: `Reading ${short(address)}'s ${ctx.symbol} history` });
        const tas = await tokenAccountsOf(address, ctx.mint);
        const sigs = (await signaturesFor([...tas, address], 30)).slice(0, 40);
        const rows: string[] = [];
        for (let i = 0; i < sigs.length && rows.length < 8; i += 5) {
          const txs = await Promise.all(sigs.slice(i, i + 5).map((s) => getTx(s.signature)));
          txs.forEach((tx, k) => {
            if (!tx) return;
            const m = tokenMove(tx, address, ctx.mint);
            if (!m.delta) return;
            const progs = programsIn(tx);
            rows.push(
              `${when(sigs[i + k].blockTime)}: ${m.delta > 0 ? "+" : ""}${m.delta.toLocaleString("en-US", { maximumFractionDigits: 0 })} ${ctx.symbol} ${m.delta > 0 ? "from" : "to"} ${tag(m.counterparty)}${progs.length ? ` via ${progs.join(", ")}` : ""}`,
            );
          });
        }
        return {
          address,
          tokenAccounts: tas.map(short),
          transactionsScanned: sigs.length,
          moreHistoryExists: sigs.length === 40,
          tokenMoves: rows.length ? rows : [`No ${ctx.symbol} movements in its last ${sigs.length} transactions`],
        };
      }),
    }),

    funding_source: tool({
      description:
        "Where this wallet came from: who sent it its first SOL, and who created its token account for this token and sent it the first tokens. Wallets funded by, or given tokens straight from, the deployer or another top holder near launch are often team wallets.",
      inputSchema: jsonSchema<{ address: string }>({ type: "object", properties: { address: { type: "string" } }, required: ["address"] }),
      execute: safe(async ({ address }) => {
        const stop = budget();
        if (stop) return stop;
        emit({ type: "tool", text: `Tracing where ${short(address)} and its tokens came from` });
        const out: Record<string, unknown> = { address, tokenLaunchWallets: { developer: ctx.developer ? short(ctx.developer) : null, launchPayer: ctx.launch ? short(ctx.launch) : null } };

        // First SOL into the wallet.
        const wsigs = (await rpc<any[]>("getSignaturesForAddress", [address, { limit: 1000 }])) ?? [];
        if (wsigs.length) {
          const first = wsigs[wsigs.length - 1];
          const tx = await getTx(first.signature);
          if (tx) {
            const keys: string[] = (tx.transaction.message.accountKeys ?? []).map((k: any) => k.pubkey ?? k);
            const pre: number[] = tx.meta?.preBalances ?? [];
            const post: number[] = tx.meta?.postBalances ?? [];
            let funder: string | null = null;
            let drop = 0;
            keys.forEach((k, i) => {
              const d = (pre[i] ?? 0) - (post[i] ?? 0);
              if (k !== address && d > drop) {
                drop = d;
                funder = k;
              }
            });
            out.wallet = { oldestTransaction: when(first.blockTime), historyLongerThanScanned: wsigs.length === 1000, firstSolFrom: tag(funder), feePayer: tag(keys[0]) };
          }
        } else out.wallet = "The wallet itself has never signed or received SOL. It only holds tokens someone else sent to it.";

        // First tokens into its token account.
        const tas = await tokenAccountsOf(address, ctx.mint);
        if (tas[0]) {
          const tsigs = (await rpc<any[]>("getSignaturesForAddress", [tas[0], { limit: 1000 }])) ?? [];
          const firstT = tsigs[tsigs.length - 1];
          const tx = firstT ? await getTx(firstT.signature) : null;
          if (tx) {
            const keys: string[] = (tx.transaction.message.accountKeys ?? []).map((k: any) => k.pubkey ?? k);
            const m = tokenMove(tx, address, ctx.mint);
            out.tokenAccount = {
              createdAt: when(firstT.blockTime),
              createdAndPaidFor: tag(keys[0]),
              firstTokens: m.delta ? `${m.delta.toLocaleString("en-US", { maximumFractionDigits: 0 })} ${ctx.symbol} from ${tag(m.counterparty)}` : "no tokens in its first transaction",
              via: programsIn(tx),
              link: solscan.tx(firstT.signature),
            };
          }
        }
        return out;
      }),
    }),

    other_holdings: tool({
      description: "How many other tokens this wallet holds and its SOL balance. Exchange and trading wallets hold many tokens; a dedicated team or treasury wallet usually holds few.",
      inputSchema: jsonSchema<{ address: string }>({ type: "object", properties: { address: { type: "string" } }, required: ["address"] }),
      execute: safe(async ({ address }) => {
        const stop = budget();
        if (stop) return stop;
        emit({ type: "tool", text: `Checking what else ${short(address)} holds` });
        const [toks, sol] = await Promise.all([
          rpc<any>("getTokenAccountsByOwner", [address, { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" }, { encoding: "jsonParsed" }]),
          rpc<any>("getBalance", [address]),
        ]);
        const nonzero = (toks?.value ?? []).filter((a: any) => Number(a.account.data.parsed.info.tokenAmount.uiAmount) > 0);
        return { address, tokenAccountsWithBalance: nonzero.length, sol: sol ? sol.value / 1e9 : null };
      }),
    }),

    funded_wallets: tool({
      description:
        "Which wallets this address sent SOL or this token to, from its recent transactions, and which of them are top holders. Use it to map a cluster: who else a suspected funder or team wallet paid.",
      inputSchema: jsonSchema<{ address: string }>({ type: "object", properties: { address: { type: "string" } }, required: ["address"] }),
      execute: safe(async ({ address }) => {
        const stop = budget();
        if (stop) return stop;
        emit({ type: "tool", text: `Mapping who ${short(address)} sent SOL or ${ctx.symbol} to` });
        const tas = await tokenAccountsOf(address, ctx.mint).catch(() => [] as string[]);
        const sigs = (await signaturesFor([address, ...tas], 50)).slice(0, 50);
        const sent = new Map<string, { sol: number; tokens: number; first: number | null }>();
        for (let i = 0; i < sigs.length; i += 5) {
          const txs = await Promise.all(sigs.slice(i, i + 5).map((x) => getTx(x.signature)));
          txs.forEach((tx, k) => {
            if (!tx) return;
            const keys: string[] = (tx.transaction.message.accountKeys ?? []).map((kk: any) => kk.pubkey ?? kk);
            const me = keys.indexOf(address);
            const pre: number[] = tx.meta?.preBalances ?? [];
            const post: number[] = tx.meta?.postBalances ?? [];
            const t = sigs[i + k].blockTime ?? null;
            if (me >= 0 && (pre[me] ?? 0) > (post[me] ?? 0)) {
              keys.forEach((kk, j) => {
                const gain = ((post[j] ?? 0) - (pre[j] ?? 0)) / 1e9;
                if (j !== me && gain > 0.001 && isOnCurve(kk)) {
                  const e = sent.get(kk) ?? { sol: 0, tokens: 0, first: t };
                  e.sol += gain;
                  sent.set(kk, e);
                }
              });
            }
            const m = tokenMove(tx, address, ctx.mint);
            if (m.delta < 0 && m.counterparty) {
              const e = sent.get(m.counterparty) ?? { sol: 0, tokens: 0, first: t };
              e.tokens += -m.delta;
              sent.set(m.counterparty, e);
            }
          });
        }
        const rows = [...sent.entries()]
          .sort((a, b) => (known.has(b[0]) ? 1 : 0) - (known.has(a[0]) ? 1 : 0) || b[1].tokens - a[1].tokens || b[1].sol - a[1].sol)
          .slice(0, 15)
          .map(([a, v]) => `${tag(a)}: ${v.sol ? `${v.sol.toFixed(3)} SOL` : ""}${v.sol && v.tokens ? " + " : ""}${v.tokens ? `${v.tokens.toLocaleString("en-US", { maximumFractionDigits: 0 })} ${ctx.symbol}` : ""} (${when(v.first)})`);
        return { address, transactionsScanned: sigs.length, sentTo: rows.length ? rows : ["No outgoing SOL or token transfers in the scanned transactions"] };
      }),
    }),

    record_finding: tool({
      description:
        "Record your conclusion about one wallet. Call once per wallet you investigated. Only say team or treasury when the evidence points there; use unclear when it does not.",
      inputSchema: jsonSchema<Finding>({
        type: "object",
        properties: {
          address: { type: "string" },
          verdict: { type: "string", enum: ["team", "treasury", "exchange", "pool", "lock", "holder", "unclear"] },
          confidence: { type: "string", enum: ["high", "medium", "low"] },
          reason: { type: "string", description: "One or two plain sentences a founder can follow." },
          evidence: { type: "array", items: { type: "string" }, description: "Specific facts from tool results." },
        },
        required: ["address", "verdict", "confidence", "reason", "evidence"],
      }),
      execute: async (f) => {
        if (!opts.anyAddress && !ctx.holders.some((h) => h.address === f.address)) return "That address is not one of the top holders.";
        findings.push({ ...f, reason: f.reason.replace(/—/g, ","), evidence: f.evidence.slice(0, 5).map((e) => e.replace(/—/g, ",")) });
        emit({ type: "found", text: `${short(f.address)}: ${f.verdict} (${f.confidence} confidence). ${f.reason}` });
        return "Recorded.";
      },
    }),
  };

  return { tools, findings, toolCalls: () => calls };
}

const holderBrief = (ctx: Ctx) =>
  ctx.holders.map((h) => ({
    rank: h.rank,
    address: h.address,
    pct: Number(h.pct.toFixed(3)),
    currentLabel: h.clsLabel,
    sureAboutIt: h.circulating !== "ask",
    coingeckoLabel: h.cgLabel,
  }));

export async function investigate(ctx: Ctx, emit: Emit): Promise<Finding[]> {
  const LIMIT_MS = 120_000;
  const { tools, findings } = makeKit(ctx, emit, { anyAddress: false, limitMs: LIMIT_MS });
  const holderList = holderBrief(ctx);
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), LIMIT_MS);
  try {
  await aiAsk({
    abortSignal: abort.signal,
    instructions: [
      `You are Tally's investigator. You work out who really holds a Solana token (${ctx.symbol}) so its circulating supply can be reported to Coingecko correctly.`,
      "Coingecko leaves team, treasury, foundation, locked and vesting wallets out of circulating supply. Pools, exchanges and ordinary holders count as circulating.",
      "Investigate every holder where sureAboutIt is false, plus any other holder of 2% or more whose origin you want to check. Skip burn addresses and known pools. At most 6 wallets.",
      "For each wallet, choose the tools that answer the question. Typical signs: funded by the deployer or launch wallet, received tokens straight from the deployer, never sold, holds few other tokens: likely team. Many tokens and many counterparties: exchange or trader. Bought through a DEX pool and trades: ordinary holder.",
      "Stop investigating a wallet as soon as the evidence is clear, and call record_finding for it. Never invent facts; base every claim on tool results, and never contradict a tool result. Missing or failed data is not evidence: say team or treasury only with a positive link (funded by, or tokens sent from, the developer, launch wallet or another top holder; or several top holders sharing one funder). Use medium or high confidence only with such a link. No em dashes.",
      "When you are done with all wallets, reply with one short sentence summarising what you found.",
    ].join("\n"),
    prompt: JSON.stringify({
      token: { mint: ctx.mint, symbol: ctx.symbol },
      developerWallet: ctx.developer,
      launchPayer: ctx.launch,
      pools: ctx.pools.slice(0, 5).map((p) => ({ address: p.address, dex: p.dex })),
      topHolders: holderList,
    }),
    tools,
    stopWhen: isStepCount(16),
  });
  } catch (e) {
    if (!abort.signal.aborted) throw e;
    emit({ type: "warn", text: `Investigation hit its 2-minute limit; keeping the ${findings.length} finding(s) it made` });
  } finally {
    clearTimeout(timer);
  }
  return findings;
}

// Apply findings to the holder list. Proven facts change the label; a team or
// treasury call stays a question for the founder, now with the agent's evidence.
export function applyFindings(holders: Holder[], findings: Finding[], confirmed: Set<string>) {
  for (const f of findings) {
    const h = holders.find((x) => x.address === f.address);
    if (!h) continue;
    h.agent = { verdict: f.verdict, confidence: f.confidence, reason: f.reason, evidence: f.evidence };
    if (confirmed.has(h.address)) continue;
    const sure = f.confidence === "high";
    if ((f.verdict === "exchange" || f.verdict === "holder") && sure && h.cls !== "lock" && h.cls !== "burn") {
      Object.assign(h, { cls: "holder", clsLabel: f.verdict === "exchange" ? "Exchange wallet (agent)" : "Ordinary holder (agent)", circulating: true });
    } else if (f.verdict === "pool" && sure) {
      Object.assign(h, { cls: "pool", clsLabel: "Pool (agent)", circulating: true });
    } else if (f.verdict === "lock" && sure) {
      Object.assign(h, { cls: "lock", clsLabel: "Locked (agent)", circulating: false });
    } else if (f.verdict === "team" || f.verdict === "treasury") {
      Object.assign(h, { cls: "possible_team", clsLabel: f.verdict === "team" ? "Likely team wallet (agent)" : "Likely treasury (agent)", circulating: "ask" });
    }
    h.evidence.push({ text: `Tally's investigation: ${f.reason}` });
  }
}

// The chat agent: answers the founder's question, and can investigate any
// wallet with the same tools when the question needs on-chain evidence.
export async function chatAgent(
  ctx: Ctx,
  facts: unknown,
  question: string,
  history: { q: string; a: string }[],
  emit: Emit,
): Promise<{ text: string; findings: Finding[] }> {
  const LIMIT_MS = 90_000;
  const { tools, findings } = makeKit(ctx, emit, { anyAddress: true, limitMs: LIMIT_MS });
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), LIMIT_MS);
  try {
    const text = await aiAsk({
      abortSignal: abort.signal,
      instructions: [
        `You are Tally, an agent that prepares a Solana token (${ctx.symbol}) for a Coingecko listing. You are talking to the token's founder.`,
        "For questions about the report (score, fixes, supply, readiness), answer from the facts JSON. Coingecko keeps its full criteria private; never promise a listing.",
        "When the founder asks you to investigate, check, trace or explain a wallet, or a question needs on-chain evidence, use the tools. Pick the tools that answer it, stop when the evidence is clear, then call record_finding for each wallet you reached a conclusion on.",
        "Every claim about a wallet must come from a tool result or the facts. A failed lookup is missing data, not evidence. Say team or treasury only with a positive link (funded by or given tokens by the developer, launch wallet or another top holder, or several top holders sharing one funder).",
        "Always call record_finding for every wallet you reach a conclusion on; the founder sees those as cards. If a recorded wallet is team or treasury, say they can leave it out of circulating supply with the button on its card. To follow a wallet, pass its full address to the tools.",
        "Final answer: under 120 words, plain and direct, no markdown headings, no em dashes. Short lists are fine. Use short addresses like ABCD…WXYZ.",
      ].join("\n"),
      messages: [
        { role: "user", content: `Facts:\n${JSON.stringify({ ...(facts as object), topHolders: holderBrief(ctx), developerWallet: ctx.developer, launchPayer: ctx.launch })}` },
        ...history.slice(-4).flatMap((h) => [
          { role: "user" as const, content: h.q },
          { role: "assistant" as const, content: h.a },
        ]),
        { role: "user", content: question },
      ],
      tools,
      stopWhen: isStepCount(12),
    });
    return { text, findings };
  } catch (e) {
    if (!abort.signal.aborted) throw e;
    return { text: findings.length ? "I ran out of time, but here's what I established:" : "I ran out of time before reaching a conclusion. Try asking about one wallet at a time.", findings };
  } finally {
    clearTimeout(timer);
  }
}
