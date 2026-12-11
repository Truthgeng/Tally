import { listTokens, loadJson, loadToken, saveJson, saveToken } from "@/lib/store";
import { runWatch } from "@/lib/watch";

export const maxDuration = 300;

const MIN_GAP_MS = 10 * 60_000;

// Re-checks every watched token. Two callers:
// - Vercel cron (once a day on Hobby) with the CRON_SECRET bearer token.
// - A GitHub Actions schedule every 15 minutes, which is just an alarm clock.
//   It needs no secret, so the endpoint refuses to run more than once per
//   10 minutes for unauthenticated calls.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const trusted = !!secret && req.headers.get("authorization") === `Bearer ${secret}`;
  if (!trusted) {
    const last = await loadJson<{ at: string }>("system/last-watch.json");
    const since = last ? Date.now() - Date.parse(last.at) : Infinity;
    if (since < MIN_GAP_MS)
      return Response.json({ skipped: true, reason: "ran recently", nextInSeconds: Math.ceil((MIN_GAP_MS - since) / 1000) });
  }
  await saveJson("system/last-watch.json", { at: new Date().toISOString() });
  const appUrl = process.env.APP_URL || new URL(req.url).origin;
  const results: { mint: string; events: string[]; error?: string }[] = [];
  for (const mint of await listTokens()) {
    try {
      const rec = await loadToken(mint);
      if (!rec || !rec.watch.enabled) continue;
      const ev = await runWatch(rec, appUrl);
      await saveToken(rec);
      results.push({ mint, events: ev.map((e) => e.kind) });
    } catch (e) {
      results.push({ mint, events: [], error: (e as Error).message });
    }
  }
  return Response.json({ checked: results.length, results });
}
