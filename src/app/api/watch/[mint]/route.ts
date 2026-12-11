import { loadToken, saveToken } from "@/lib/store";
import { runWatch } from "@/lib/watch";

// Runs the watch check for one token right now (same job the scheduled watch runs).
export async function POST(req: Request, { params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  const rec = await loadToken(mint);
  if (!rec) return Response.json({ error: "not_found" }, { status: 404 });
  const events = await runWatch(rec, new URL(req.url).origin);
  await saveToken(rec);
  return Response.json({ events, watch: rec.watch });
}
