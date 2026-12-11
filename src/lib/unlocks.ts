// Unlock calendar: reads Streamflow vesting/lock streams for a mint and works
// out what unlocks next. Uses Streamflow's official SDK.
import { SolanaStreamClient } from "@streamflow/stream";

export type Unlock = {
  stream: string;
  escrow: string;
  recipient: string;
  name: string;
  deposited: number;
  withdrawn: number;
  unlockedNow: number;
  lockedNow: number;
  start: number;
  end: number;
  next: { at: number; amount: number }[];
};

const RPC = () => process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";

export async function streamflowUnlocks(mint: string, decimals: number): Promise<Unlock[]> {
  const client = new SolanaStreamClient(RPC());
  const found = await client.searchStreams({ mint });
  const now = Math.floor(Date.now() / 1000);
  const div = 10 ** decimals;
  const out: Unlock[] = [];
  for (const { publicKey, account: s } of found as any[]) {
    try {
      if (s.closed || (s.canceledAt && s.canceledAt > 0)) continue;
      const deposited = Number(s.depositedAmount.toString()) / div;
      const unlockedAt = (t: number) => Math.min(deposited, Number(s.unlocked(t).toString()) / div);
      const unlockedNow = unlockedAt(now);
      const next: Unlock["next"] = [];
      let t = now;
      for (let i = 0; i < 6; i++) {
        const cliff = Number(s.cliff) || Number(s.start);
        // Streams that release every second or minute are grouped into daily amounts.
        const period = Math.max(86_400, Number(s.period) || 1);
        const at = t < cliff ? cliff : cliff + (Math.floor((t - cliff) / period) + 1) * period;
        if (at > Number(s.end) + period) break;
        const amount = unlockedAt(at) - unlockedAt(t);
        if (amount > 0) next.push({ at, amount });
        t = at;
        if (unlockedAt(at) >= deposited) break;
      }
      out.push({
        stream: publicKey.toBase58(),
        escrow: s.escrowTokens,
        recipient: s.recipient,
        name: String(s.name ?? "").replace(/\0/g, "").trim(),
        deposited,
        withdrawn: Number(s.withdrawnAmount.toString()) / div,
        unlockedNow,
        lockedNow: Math.max(0, deposited - unlockedNow),
        start: Number(s.start),
        end: Number(s.end),
        next,
      });
    } catch {
      // aligned or unusual streams: skip rather than guess
    }
  }
  return out.sort((a, b) => (a.next[0]?.at ?? Infinity) - (b.next[0]?.at ?? Infinity));
}

export function nextUnlock(us: Unlock[]) {
  let best: { at: number; amount: number; stream: string } | null = null;
  for (const u of us) for (const n of u.next) if (!best || n.at < best.at) best = { ...n, stream: u.stream };
  return best;
}

// Tokens still locked in Streamflow at time t (seconds), from the stored
// schedule. Cheap enough to run on every supply endpoint call.
export function streamflowLockedAt(us: Unlock[] | undefined, t = Math.floor(Date.now() / 1000)) {
  let sum = 0;
  for (const u of us ?? []) {
    const passed = u.next.filter((x) => x.at <= t).reduce((a, x) => a + x.amount, 0);
    sum += Math.max(0, u.lockedNow - passed);
  }
  return sum;
}
export const isStreamflowLabel = (l: string) => /^streamflow/i.test(l);
