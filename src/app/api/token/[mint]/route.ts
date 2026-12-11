import { loadToken } from "@/lib/store";

export async function GET(_req: Request, { params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  const rec = await loadToken(mint);
  if (!rec) return Response.json({ error: "not_found" }, { status: 404 });
  return Response.json(rec, { headers: { "cache-control": "no-store" } });
}
