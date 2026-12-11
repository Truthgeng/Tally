import { loadToken } from "@/lib/store";

export async function GET(_req: Request, { params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  const rec = await loadToken(mint);
  if (!rec) return Response.json({ error: "not_found" }, { status: 404 });
  // Never expose the founder's Telegram chat id.
  const telegram = rec.telegram ? { chatId: 0, username: rec.telegram.username, linkedAt: rec.telegram.linkedAt } : null;
  return Response.json({ ...rec, telegram }, { headers: { "cache-control": "no-store" } });
}
