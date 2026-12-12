// Supply proof on Solana: the verified owner signs a Memo transaction on mainnet that
// carries a SHA-256 fingerprint of Tally's supply snapshot. Anyone can recompute the
// fingerprint from the snapshot Tally publishes and compare it with the memo on-chain.
import { createHash } from "node:crypto";
import { rpc } from "./solana";
import { liveSupply } from "./supply";
import type { TokenRecord } from "./types";

export const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

export type Proof = {
  signature: string;
  at: string;
  slot: number | null;
  hash: string;
  memo: string;
  snapshot: string; // canonical JSON that hashes to `hash`
  circulating: number;
  total: number;
};

function canonical(o: unknown): string {
  if (Array.isArray(o)) return `[${o.map(canonical).join(",")}]`;
  if (o && typeof o === "object")
    return `{${Object.keys(o as object).sort().map((k) => `${JSON.stringify(k)}:${canonical((o as any)[k])}`).join(",")}}`;
  return JSON.stringify(o);
}

export async function buildSnapshot(rec: TokenRecord) {
  const live = await liveSupply(rec);
  const snap = {
    v: 1,
    mint: rec.mint,
    symbol: rec.report.token.symbol,
    at: live.at,
    total: live.total,
    burned: live.burned,
    locked: live.locked,
    excluded: live.excluded,
    circulating: live.circulating,
    parts: live.parts.map((p) => ({ address: p.address, kind: p.kind, amount: p.amount, label: p.label })),
    owner: rec.verification?.wallet ?? null,
  };
  const snapshot = canonical(snap);
  const hash = createHash("sha256").update(snapshot).digest("hex");
  const memo = `Tally supply proof v1 | ${snap.symbol} ${rec.mint} | circulating ${Math.round(live.circulating)} | total ${Math.round(live.total)} | excluded ${live.parts.filter((p) => p.kind === "excluded").length} wallets | sha256 ${hash}`;
  return { snapshot, hash, memo, circulating: live.circulating, total: live.total };
}

export async function latestBlockhash() {
  const r = await rpc<any>("getLatestBlockhash", [{ commitment: "finalized" }]);
  return r.value as { blockhash: string; lastValidBlockHeight: number };
}

// Reads the transaction from mainnet and checks: it succeeded, the verified wallet paid
// for and signed it, and it carries exactly the memo Tally prepared.
export async function checkProofTx(signature: string, wallet: string, memo: string) {
  let tx: any = null;
  for (let i = 0; i < 12 && !tx; i++) {
    tx = await rpc<any>("getTransaction", [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]).catch(() => null);
    if (!tx) await new Promise((r) => setTimeout(r, 2500));
  }
  if (!tx) return { ok: false as const, error: "Transaction not found on Solana yet. Try again in a few seconds." };
  if (tx.meta?.err) return { ok: false as const, error: "The transaction failed on Solana." };
  const keys = tx.transaction.message.accountKeys.map((k: any) => (typeof k === "string" ? k : k.pubkey));
  if (keys[0] !== wallet) return { ok: false as const, error: "It wasn't paid for by the verified owner wallet." };
  const ixs = tx.transaction.message.instructions as any[];
  const memos = ixs.filter((ix) => ix.programId === MEMO_PROGRAM).map((ix) => (typeof ix.parsed === "string" ? ix.parsed : ""));
  if (!memos.includes(memo)) return { ok: false as const, error: "The memo on-chain doesn't match the prepared proof." };
  return { ok: true as const, slot: tx.slot as number };
}
