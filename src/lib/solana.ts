// Minimal Solana JSON-RPC client (no SDK) plus helpers used by the agent.
import { ed25519 } from "@noble/curves/ed25519.js";
import bs58 from "bs58";

const RPC = () => process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";

let rpcId = 0;
export async function rpc<T = any>(method: string, params: unknown[], tries = 5): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(RPC(), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
        cache: "no-store",
      });
      if (res.status === 429) {
        lastErr = new Error("rate limited by the Solana RPC");
        await sleep(700 * (i + 1));
        continue;
      }
      const j = await res.json();
      if (j.error) throw new Error(`${method}: ${j.error.message}`);
      return j.result as T;
    } catch (e) {
      lastErr = e;
      await sleep(400 * (i + 1));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`${method} failed`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const SYSTEM_PROGRAM = "11111111111111111111111111111111";
export const INCINERATOR = "1nc1nerator11111111111111111111111111111111";

export const solscan = {
  account: (a: string) => `https://solscan.io/account/${a}`,
  token: (a: string) => `https://solscan.io/token/${a}`,
  tx: (s: string) => `https://solscan.io/tx/${s}`,
};

export function isValidAddress(a: string): boolean {
  try {
    return bs58.decode(a).length === 32;
  } catch {
    return false;
  }
}

// A normal wallet key is a point on the ed25519 curve. Program-derived addresses
// (pools, vaults, locks) are deliberately off the curve.
export function isOnCurve(a: string): boolean {
  try {
    const bytes = bs58.decode(a);
    ed25519.Point.fromBytes(bytes);
    return true;
  } catch {
    return false;
  }
}

export type MintInfo = {
  program: string;
  decimals: number;
  supplyRaw: string;
  supply: number;
  mintAuthority: string | null;
  freezeAuthority: string | null;
};

export async function getMint(mint: string): Promise<MintInfo | null> {
  const r = await rpc<any>("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
  const v = r?.value;
  if (!v || v.data?.parsed?.type !== "mint") return null;
  const info = v.data.parsed.info;
  const decimals = Number(info.decimals);
  return {
    program: v.owner,
    decimals,
    supplyRaw: info.supply,
    supply: Number(BigInt(info.supply)) / 10 ** decimals,
    mintAuthority: info.mintAuthority ?? null,
    freezeAuthority: info.freezeAuthority ?? null,
  };
}

export async function getMultipleAccounts(addresses: string[]): Promise<(any | null)[]> {
  const out: (any | null)[] = [];
  for (let i = 0; i < addresses.length; i += 100) {
    const chunk = addresses.slice(i, i + 100);
    const r = await rpc<any>("getMultipleAccounts", [chunk, { encoding: "jsonParsed" }]);
    out.push(...(r?.value ?? chunk.map(() => null)));
  }
  return out;
}

// Sum of `mint` held by `owner` across all of its token accounts (UI amount).
export async function balanceOf(owner: string, mint: string): Promise<{ amount: number; accounts: string[] }> {
  const r = await rpc<any>("getTokenAccountsByOwner", [owner, { mint }, { encoding: "jsonParsed" }]);
  let amount = 0;
  const accounts: string[] = [];
  for (const a of r?.value ?? []) {
    accounts.push(a.pubkey);
    amount += Number(a.account.data.parsed.info.tokenAmount.uiAmountString ?? 0);
  }
  return { amount, accounts };
}

// Program IDs the agent recognises when it inspects who controls a holder account.
export const KNOWN_PROGRAMS: Record<string, { name: string; kind: "pool" | "curve" | "lock" | "multisig" }> = {
  dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN: { name: "Meteora Dynamic Bonding Curve", kind: "curve" },
  cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG: { name: "Meteora DAMM v2", kind: "pool" },
  Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB: { name: "Meteora DAMM v1", kind: "pool" },
  LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo: { name: "Meteora DLMM", kind: "pool" },
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8": { name: "Raydium AMM v4", kind: "pool" },
  CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C: { name: "Raydium CPMM", kind: "pool" },
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: { name: "Raydium CLMM", kind: "pool" },
  LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj: { name: "Raydium LaunchLab", kind: "curve" },
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: { name: "Orca Whirlpool", kind: "pool" },
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P": { name: "Pump.fun bonding curve", kind: "curve" },
  pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA: { name: "PumpSwap AMM", kind: "pool" },
  strmRqUCoQUgGUan5YhzUZa6KqdzwX5L6FpUxfmKg5m: { name: "Streamflow (vesting)", kind: "lock" },
  LocpQgucEQHbqNABEYvBvwoxCPsSbG91A1QaQhQQqjn: { name: "Jupiter Lock (vesting)", kind: "lock" },
  SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf: { name: "Squads multisig", kind: "multisig" },
};

const IGNORE_PROGRAMS = new Set([
  SYSTEM_PROGRAM,
  TOKEN_PROGRAM,
  TOKEN_2022,
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  "ComputeBudget111111111111111111111111111111",
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4",
]);

// Looks at the most recent transactions that touched a token account and reports
// which known programs were involved. Used to work out what a program-owned
// (off-curve) holder really is: a pool, a bonding curve or a lock.
export async function programsTouching(account: string, limit = 3) {
  const sigs = await rpc<any[]>("getSignaturesForAddress", [account, { limit }]);
  const seen = new Map<string, { name: string; kind: string; sig: string }>();
  let unknown: string | null = null;
  for (const s of sigs ?? []) {
    const tx = await rpc<any>("getTransaction", [
      s.signature,
      { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 },
    ]).catch(() => null);
    if (!tx) continue;
    const ids = new Set<string>();
    for (const ix of tx.transaction?.message?.instructions ?? []) ids.add(ix.programId);
    for (const inner of tx.meta?.innerInstructions ?? []) for (const ix of inner.instructions) ids.add(ix.programId);
    for (const id of ids) {
      if (KNOWN_PROGRAMS[id]) {
        if (!seen.has(id)) seen.set(id, { ...KNOWN_PROGRAMS[id], sig: s.signature });
      } else if (!IGNORE_PROGRAMS.has(id) && !unknown) unknown = id;
    }
    if (seen.size) break;
  }
  return { known: [...seen.entries()].map(([id, v]) => ({ id, ...v })), unknownProgram: unknown };
}

// Walks back to the first transactions of the mint and returns the fee payer of
// the earliest one: the wallet that paid to create the token.
export async function launchSigner(mint: string, maxPages = 8): Promise<{ wallet: string; sig: string } | null> {
  let before: string | undefined;
  let oldest: any = null;
  for (let p = 0; p < maxPages; p++) {
    const page = await rpc<any[]>("getSignaturesForAddress", [mint, { limit: 1000, ...(before ? { before } : {}) }]);
    if (!page?.length) break;
    oldest = page[page.length - 1];
    before = oldest.signature;
    if (page.length < 1000) break;
    if (p === maxPages - 1) return null; // too much history to walk on a public RPC
  }
  if (!oldest) return null;
  const tx = await rpc<any>("getTransaction", [
    oldest.signature,
    { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 },
  ]).catch(() => null);
  const keys = tx?.transaction?.message?.accountKeys;
  const payer = keys?.[0]?.pubkey ?? keys?.[0];
  return payer ? { wallet: String(payer), sig: oldest.signature } : null;
}
