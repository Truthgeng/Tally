// The watch job: re-reads supply from the chain, compares it with the last
// value and with what Coingecko shows, logs what changed and drafts a supply
// update request when Coingecko's number has drifted.
import { coingecko } from "./coingecko";
import { fmt } from "./agent";
import { liveSupply } from "./supply";
import type { TokenRecord, WatchEvent } from "./types";

const DRIFT = 0.02; // 2%

export async function runWatch(rec: TokenRecord, appUrl: string): Promise<WatchEvent[]> {
  const events: WatchEvent[] = [];
  const now = new Date().toISOString();
  const live = await liveSupply(rec);
  const prev = rec.watch.lastCirculating;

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

  const id = rec.report.market.coingeckoId;
  if (id) {
    try {
      const c = await coingecko.coin(id);
      const cgCirc = Number(c.data?.market_data?.circulating_supply ?? NaN);
      if (Number.isFinite(cgCirc) && live.circulating > 0) {
        const gap = (cgCirc - live.circulating) / live.circulating;
        if (Math.abs(gap) > DRIFT) {
          const endpoint = `${appUrl}/api/supply/${rec.mint}/circulating`;
          events.push({
            at: now,
            kind: "cg_drift",
            title: `Coingecko's circulating supply is ${fmt(Math.abs(gap) * 100, 1)}% ${gap > 0 ? "higher" : "lower"} than the chain`,
            detail: `Coingecko shows ${fmt(cgCirc, 0)}, Solana says ${fmt(live.circulating, 0)}.`,
            draft: [
              `Token Supply update request for ${rec.report.token.name} (${rec.report.token.symbol})`,
              `Contract: ${rec.mint} (Solana)`,
              `Total supply: ${fmt(live.total, 0)} (mint supply minus ${fmt(live.burned, 0)} burned)`,
              `Circulating supply: ${fmt(live.circulating, 0)}`,
              `Circulating supply API: ${endpoint}`,
              `Total supply API: ${appUrl}/api/supply/${rec.mint}/total`,
              `Uncirculated wallets:`,
              ...live.parts.map((p) => `- ${p.address} (${p.kind}: ${p.label}) ${fmt(p.amount, 0)}`),
              `Coingecko currently shows ${fmt(cgCirc, 0)}, a ${fmt(Math.abs(gap) * 100, 1)}% difference.`,
            ].join("\n"),
          });
        } else {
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
  } else if (prev !== null && !events.length) {
    events.push({ at: now, kind: "ok", title: "No change", detail: `Circulating supply steady at ${fmt(live.circulating, 0)}.` });
  }

  rec.watch.lastCheckedAt = now;
  rec.watch.lastCirculating = live.circulating;
  rec.watch.events = [...events, ...rec.watch.events].slice(0, 60);
  return events;
}
