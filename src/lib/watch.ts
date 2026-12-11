// The watch job: re-reads supply from the chain, compares it with the last
// value and with what Coingecko shows, notices when the token gets listed,
// warns before vesting unlocks, drafts a supply update when Coingecko drifts,
// and messages the founder on Telegram when something worth knowing happens.
import { coingecko, cgCoinUrl } from "./coingecko";
import { fmt } from "./agent";
import { liveSupply } from "./supply";
import { esc, tgEnabled, tgSend } from "./telegram";
import type { TokenRecord, WatchEvent } from "./types";
import { streamflowUnlocks } from "./unlocks";

const DRIFT = 0.02; // 2%
const UNLOCK_WARN_SECONDS = 48 * 3600;
const NOTIFY: WatchEvent["kind"][] = ["supply_change", "cg_drift", "listed", "unlock_soon"];

export async function runWatch(rec: TokenRecord, appUrl: string): Promise<WatchEvent[]> {
  const events: WatchEvent[] = [];
  const now = new Date().toISOString();
  const alerted = new Set(rec.watch.alerted ?? []);
  const live = await liveSupply(rec);
  const prev = rec.watch.lastCirculating;
  const sym = rec.report.token.symbol;

  if (prev === null) {
    events.push({
      at: now,
      kind: "baseline",
      title: "Watch started",
      detail: `Baseline circulating supply ${fmt(live.circulating, 0)} (total ${fmt(live.total, 0)}, locked ${fmt(live.locked, 0)}, excluded ${fmt(live.excluded, 0)}).`,
    });
  } else {
    const diff = live.circulating - prev;
    if (Math.abs(diff) > Math.max(1, prev * 0.001)) {
      events.push({
        at: now,
        kind: "supply_change",
        title: `Circulating supply ${diff > 0 ? "rose" : "fell"} by ${fmt(Math.abs(diff), 0)}`,
        detail: `Was ${fmt(prev, 0)}, now ${fmt(live.circulating, 0)}. Breakdown now: total ${fmt(live.total, 0)}, burned ${fmt(live.burned, 0)}, locked ${fmt(live.locked, 0)}, excluded ${fmt(live.excluded, 0)}. The live supply endpoint already returns the new number.`,
      });
    }
  }

  // Did the token just get listed on Coingecko?
  let id = rec.report.market.coingeckoId;
  if (!id) {
    try {
      const t = await coingecko.token(rec.mint);
      const newId = t.data?.data?.attributes?.coingecko_coin_id ?? null;
      if (newId) {
        id = newId;
        rec.report.market.coingeckoId = newId;
        rec.report.verdict = "listed";
        events.push({
          at: now,
          kind: "listed",
          title: `${sym} is now listed on Coingecko`,
          detail: `Coingecko lists it as "${newId}" (${cgCoinUrl(newId)}). From now on I compare Coingecko's circulating supply with the chain on every check.`,
        });
      }
    } catch {}
  }

  // Vesting unlocks coming up in the next 48 hours.
  if (rec.report.unlocks?.length) {
    try {
      const fresh = await streamflowUnlocks(rec.mint, rec.report.token.decimals);
      rec.report.unlocks = fresh;
      const nowS = Math.floor(Date.now() / 1000);
      for (const u of fresh) {
        const n = u.next[0];
        if (!n || n.at - nowS > UNLOCK_WARN_SECONDS || n.at < nowS) continue;
        const key = `${u.stream}:${n.at}`;
        if (alerted.has(key)) continue;
        alerted.add(key);
        const hours = Math.max(1, Math.round((n.at - nowS) / 3600));
        events.push({
          at: now,
          kind: "unlock_soon",
          title: `${fmt(n.amount, 0)} ${sym} unlocks in about ${hours}h`,
          detail: `Streamflow stream ${u.stream.slice(0, 4)}…${u.stream.slice(-4)} unlocks ${fmt(n.amount, 0)} on ${new Date(n.at * 1000).toUTCString()}. Your supply endpoint will count it as circulating once it moves out of the lock.`,
        });
      }
    } catch {}
  }

  if (id) {
    try {
      const c = await coingecko.coin(id);
      const cgCirc = Number(c.data?.market_data?.circulating_supply ?? NaN);
      if (Number.isFinite(cgCirc) && live.circulating > 0) {
        const gap = (cgCirc - live.circulating) / live.circulating;
        rec.report.market.cgCirculating = cgCirc;
        if (Math.abs(gap) > DRIFT) {
          const endpoint = `${appUrl}/api/supply/${rec.mint}/circulating`;
          const key = `drift:${Math.round(cgCirc)}:${Math.round(live.circulating)}`;
          const draft = [
            `Token Supply update request for ${rec.report.token.name} (${sym})`,
            `Contract: ${rec.mint} (Solana)`,
            `Total supply: ${fmt(live.total, 0)} (mint supply minus ${fmt(live.burned, 0)} burned)`,
            `Circulating supply: ${fmt(live.circulating, 0)}`,
            `Circulating supply API: ${endpoint}`,
            `Total supply API: ${appUrl}/api/supply/${rec.mint}/total`,
            `Uncirculated wallets:`,
            ...live.parts.map((p) => (p.address === "streamflow" ? `- ${p.label}: ${fmt(p.amount, 0)} still locked` : `- ${p.address} (${p.kind}: ${p.label}) ${fmt(p.amount, 0)}`)),
            `Coingecko currently shows ${fmt(cgCirc, 0)}, a ${fmt(Math.abs(gap) * 100, 1)}% difference.`,
          ].join("\n");
          if (!alerted.has(key)) {
            alerted.add(key);
            events.push({
              at: now,
              kind: "cg_drift",
              title: `Coingecko's circulating supply is ${fmt(Math.abs(gap) * 100, 1)}% ${gap > 0 ? "higher" : "lower"} than the chain`,
              detail: `Coingecko shows ${fmt(cgCirc, 0)}, Solana says ${fmt(live.circulating, 0)}.`,
              draft,
            });
          }
        } else if (!events.length) {
          events.push({
            at: now,
            kind: "ok",
            title: "Coingecko matches the chain",
            detail: `Coingecko ${fmt(cgCirc, 0)} vs chain ${fmt(live.circulating, 0)} (within ${DRIFT * 100}%).`,
          });
        }
      }
    } catch (e) {
      events.push({ at: now, kind: "error", title: "Could not read Coingecko coin data", detail: (e as Error).message });
    }
  }
  if (prev !== null && !events.length) {
    events.push({ at: now, kind: "ok", title: "No change", detail: `Circulating supply steady at ${fmt(live.circulating, 0)}.` });
  }

  // Tell the founder on Telegram.
  const worth = events.filter((e) => NOTIFY.includes(e.kind));
  if (worth.length && rec.telegram && tgEnabled()) {
    for (const e of worth) {
      const text = [`<b>${esc(sym)} · ${esc(e.title)}</b>`, esc(e.detail), e.draft ? `\n<pre>${esc(e.draft)}</pre>` : ""].join("\n");
      await tgSend(rec.telegram.chatId, text, { text: "Open in Tally", url: `${appUrl}/t/${rec.mint}` }).catch(() => null);
    }
  }

  rec.watch.lastCheckedAt = now;
  rec.watch.lastCirculating = live.circulating;
  rec.watch.alerted = [...alerted].slice(-200);
  // Keep the log readable: frequent checks with nothing new don't pile up.
  const keep = events.filter((e) => e.kind !== "ok" || rec.watch.events[0]?.title !== e.title);
  rec.watch.events = [...keep, ...rec.watch.events].slice(0, 60);
  return events;
}
