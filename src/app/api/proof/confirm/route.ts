import { checkProofTx } from "@/lib/proof";
import { loadToken, saveToken } from "@/lib/store";

export const maxDuration = 60;

// Confirms the proof transaction on mainnet and saves it with its snapshot.
export async function POST(req: Request) {
  const { mint, signature } = (await req.json().catch(() => ({}))) as { mint?: string; signature?: string };
  const rec = mint ? await loadToken(mint) : null;
  if (!rec || !signature) return Response.json({ error: "not_found" }, { status: 404 });
  const p = rec.pendingProof;
  if (!p || !rec.verification) return Response.json({ error: "No proof is waiting. Prepare it again." }, { status: 400 });
  const check = await checkProofTx(signature, rec.verification.wallet, p.memo);
  if (!check.ok) return Response.json({ error: check.error }, { status: 400 });
  const proof = { signature, at: new Date().toISOString(), slot: check.slot, hash: p.hash, memo: p.memo, snapshot: p.snapshot, circulating: p.circulating, total: p.total };
  rec.proofs = [proof, ...(rec.proofs ?? [])].slice(0, 50);
  rec.pendingProof = null;
  rec.watch.events.unshift({ at: proof.at, kind: "ok", title: "Supply proof recorded on Solana", detail: `Circulating ${Math.round(p.circulating).toLocaleString("en-US")} · sha256 ${p.hash.slice(0, 16)}… · tx ${signature.slice(0, 8)}…` });
  await saveToken(rec);
  return Response.json({ ok: true, proof: { ...proof, snapshot: undefined } });
}
