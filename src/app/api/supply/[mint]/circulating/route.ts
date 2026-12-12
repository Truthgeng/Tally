import { loadToken } from "@/lib/store";
import { liveSupply } from "@/lib/supply";

// The endpoint Coingecko asks for: returns circulating supply as a plain number.
// Add ?format=json for the full breakdown.
export async function GET(req: Request, { params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  const rec = await loadToken(mint);
  if (!rec) return new Response("not found", { status: 404 });
  const s = await liveSupply(rec);
  const headers = { "cache-control": "public, s-maxage=300, stale-while-revalidate=600", "access-control-allow-origin": "*" };
  if (new URL(req.url).searchParams.get("format") === "json") {
    const p = rec.proofs?.[0];
    const latestProof = p ? { signature: p.signature, at: p.at, sha256: p.hash, circulating: p.circulating, solscan: `https://solscan.io/tx/${p.signature}`, record: `/api/proof/${mint}` } : null;
    return Response.json({ ...s, latestProof }, { headers });
  }
  return new Response(String(round(s.circulating, rec.report.token.decimals)), {
    headers: { ...headers, "content-type": "text/plain" },
  });
}

const round = (n: number, d: number) => Number(n.toFixed(Math.min(d, 9)));
