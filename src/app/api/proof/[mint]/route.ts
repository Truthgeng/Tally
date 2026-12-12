import { loadToken } from "@/lib/store";

// Public proof record: each proof's snapshot, its SHA-256 and the Solana transaction
// that carries that fingerprint. sha256(snapshot) must equal the hash in the memo.
export async function GET(_req: Request, { params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  const rec = await loadToken(mint);
  if (!rec) return Response.json({ error: "not_found" }, { status: 404 });
  return Response.json(
    {
      mint,
      howToVerify: "sha256(snapshot) must equal `hash`, and the transaction's memo (Solana mainnet, Memo program) must contain that hash and be signed by `owner`.",
      owner: rec.verification?.wallet ?? null,
      proofs: (rec.proofs ?? []).map((p) => ({ ...p, solscan: `https://solscan.io/tx/${p.signature}` })),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
