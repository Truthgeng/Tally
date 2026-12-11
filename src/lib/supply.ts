// Live supply, read fresh from Solana every time. This is what the public
// supply endpoints return and what the watch job compares against.
import { balanceOf, getMint, INCINERATOR } from "./solana";
import type { TokenRecord } from "./types";
import { isStreamflowLabel, streamflowLockedAt } from "./unlocks";

export type LiveSupply = {
  at: string;
  total: number;
  burned: number;
  locked: number;
  excluded: number;
  circulating: number;
  parts: { address: string; kind: "burn" | "lock" | "excluded"; amount: number; label: string }[];
};

export async function liveSupply(rec: TokenRecord): Promise<LiveSupply> {
  const mint = rec.mint;
  const m = await getMint(mint);
  if (!m) throw new Error("mint not found");
  const parts: LiveSupply["parts"] = [];

  const burnBal = await balanceOf(INCINERATOR, mint).catch(() => ({ amount: 0 }));
  if (burnBal.amount > 0) parts.push({ address: INCINERATOR, kind: "burn", amount: burnBal.amount, label: "Incinerator" });

  const streams = rec.report.unlocks ?? [];
  const locks = rec.report.holders.filter((h) => h.cls === "lock");
  if (streams.length) {
    parts.push({ address: "streamflow", kind: "lock", amount: streamflowLockedAt(streams), label: `${streams.length} Streamflow vesting stream(s)` });
  }
  for (const l of locks) {
    if (streams.length && isStreamflowLabel(l.clsLabel)) continue;
    const b = await balanceOf(l.address, mint).catch(() => null);
    parts.push({ address: l.address, kind: "lock", amount: b ? b.amount : l.amount, label: l.clsLabel });
  }
  for (const x of rec.excluded) {
    if (x.address === INCINERATOR || locks.some((l) => l.address === x.address)) continue;
    const b = await balanceOf(x.address, mint).catch(() => null);
    parts.push({ address: x.address, kind: "excluded", amount: b ? b.amount : 0, label: x.reason });
  }
  const sum = (k: string) => parts.filter((p) => p.kind === k).reduce((s, p) => s + p.amount, 0);
  const burned = sum("burn");
  const total = m.supply - burned;
  const locked = sum("lock");
  const excluded = sum("excluded");
  return {
    at: new Date().toISOString(),
    total,
    burned,
    locked,
    excluded,
    circulating: Math.max(0, total - locked - excluded),
    parts,
  };
}
