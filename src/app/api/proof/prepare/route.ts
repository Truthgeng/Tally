import { buildSnapshot, latestBlockhash, MEMO_PROGRAM } from "@/lib/proof";
import { loadToken, saveToken } from "@/lib/store";

// Builds the supply snapshot and the memo the owner will sign on Solana.
export async function POST(req: Request) {
  const { mint, wallet } = (await req.json().catch(() => ({}))) as { mint?: string; wallet?: string };
  const rec = mint ? await loadToken(mint) : null;
  if (!rec) return Response.json({ error: "not_found" }, { status: 404 });
  if (!rec.verification) return Response.json({ error: "Verify ownership first" }, { status: 403 });
  if (wallet !== rec.verification.wallet)
    return Response.json({ error: `Connect the verified wallet (${rec.verification.wallet.slice(0, 4)}…${rec.verification.wallet.slice(-4)})` }, { status: 403 });
  const snap = await buildSnapshot(rec);
  const bh = await latestBlockhash();
  rec.pendingProof = { ...snap, at: new Date().toISOString() };
  await saveToken(rec);
  return Response.json({ memo: snap.memo, hash: snap.hash, circulating: snap.circulating, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight, memoProgram: MEMO_PROGRAM });
}
