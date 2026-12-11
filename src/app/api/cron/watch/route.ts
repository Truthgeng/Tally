import { listTokens, loadToken, saveToken } from "@/lib/store";
import { runWatch } from "@/lib/watch";

export const maxDuration = 300;

// Daily job (vercel.json cron): re-checks every watched token on its own.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`)
    return new Response("unauthorized", { status: 401 });
  const appUrl = process.env.APP_URL || new URL(req.url).origin;
  const results: { mint: string; events: number; error?: string }[] = [];
  for (const mint of await listTokens()) {
    try {
      const rec = await loadToken(mint);
      if (!rec || !rec.watch.enabled) continue;
      const ev = await runWatch(rec, appUrl);
      await saveToken(rec);
      results.push({ mint, events: ev.length });
    } catch (e) {
      results.push({ mint, events: 0, error: (e as Error).message });
    }
  }
  return Response.json({ checked: results.length, results });
}
