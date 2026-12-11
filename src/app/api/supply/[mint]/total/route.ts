import { loadToken } from "@/lib/store";
import { liveSupply } from "@/lib/supply";

// Total supply (mint supply minus burned) as a plain number.
export async function GET(_req: Request, { params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  const rec = await loadToken(mint);
  if (!rec) return new Response("not found", { status: 404 });
  const s = await liveSupply(rec);
  return new Response(String(Number(s.total.toFixed(Math.min(rec.report.token.decimals, 9)))), {
    headers: {
      "content-type": "text/plain",
      "cache-control": "public, s-maxage=300, stale-while-revalidate=600",
      "access-control-allow-origin": "*",
    },
  });
}
