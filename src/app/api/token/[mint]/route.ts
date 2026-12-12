import { applyFindings, type Finding } from "@/lib/investigate";
import { loadToken } from "@/lib/store";

export async function GET(_req: Request, { params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  const rec = await loadToken(mint);
  if (!rec) return Response.json({ error: "not_found" }, { status: 404 });
  // Findings from the chat agent survive re-runs: put them back on the holder list.
  if (rec.chatFindings?.length)
    applyFindings(rec.report.holders, rec.chatFindings as Finding[], new Set(rec.excluded.map((x) => x.address)));
  // Never expose the founder's Telegram chat id.
  const telegram = rec.telegram ? { chatId: 0, username: rec.telegram.username, linkedAt: rec.telegram.linkedAt } : null;
  return Response.json({ ...rec, telegram }, { headers: { "cache-control": "no-store" } });
}
