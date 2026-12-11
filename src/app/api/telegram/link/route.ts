import { randomBytes } from "node:crypto";
import { freshEnough, parseSigned, verifySig } from "@/lib/sig";
import { loadToken, saveJson } from "@/lib/store";
import { tgEnabled, tgEnsureWebhook, tgUsername } from "@/lib/telegram";

// The verified owner signs "link telegram" and gets a one-time deep link to
// the bot. Opening it in Telegram links that chat to the token's alerts.
export async function POST(req: Request) {
  if (!tgEnabled()) return Response.json({ error: "Telegram alerts are not set up on this server" }, { status: 503 });
  const { message, signature } = (await req.json().catch(() => ({}))) as { message?: string; signature?: string };
  if (!message || !signature) return Response.json({ error: "Missing signature" }, { status: 400 });
  const p = parseSigned(message);
  if (p.action !== "link telegram" || !p.token || !p.wallet)
    return Response.json({ error: "Unexpected message" }, { status: 400 });
  if (!freshEnough(p.issued)) return Response.json({ error: "Signature expired" }, { status: 400 });
  if (!verifySig(message, signature, p.wallet)) return Response.json({ error: "Bad signature" }, { status: 400 });
  const rec = await loadToken(p.token);
  if (!rec) return Response.json({ error: "not_found" }, { status: 404 });
  if (rec.verification?.wallet !== p.wallet)
    return Response.json({ error: "Only the verified owner wallet can turn on alerts" }, { status: 403 });

  const appUrl = process.env.APP_URL || new URL(req.url).origin;
  await tgEnsureWebhook(appUrl);
  const code = randomBytes(12).toString("base64url");
  await saveJson(`telegram-links/${code}.json`, { mint: rec.mint, at: new Date().toISOString() });
  const bot = await tgUsername();
  return Response.json({ url: `https://t.me/${bot}?start=${code}`, bot });
}
