import { fmt, verdictText } from "@/lib/agent";
import { loadJson, loadToken, saveJson, saveToken } from "@/lib/store";
import { esc, tgSecret, tgSend } from "@/lib/telegram";

type Chat = { mints: string[] };

// Telegram calls this for every message the bot receives.
export async function POST(req: Request) {
  if (req.headers.get("x-telegram-bot-api-secret-token") !== tgSecret())
    return new Response("forbidden", { status: 403 });
  const update = await req.json().catch(() => null);
  const msg = update?.message;
  const chatId: number | undefined = msg?.chat?.id;
  const text: string = (msg?.text ?? "").trim();
  if (!chatId || !text) return Response.json({ ok: true });
  const appUrl = process.env.APP_URL || new URL(req.url).origin;
  const chatPath = `telegram-chats/${chatId}.json`;
  const chat = (await loadJson<Chat>(chatPath)) ?? { mints: [] };

  try {
    if (text.startsWith("/start")) {
      const code = text.split(/\s+/)[1];
      if (!code) {
        await tgSend(chatId, "Hi, I'm Tally. Open your token in Tally, verify ownership, then tap <b>Get alerts on Telegram</b> to link this chat.", { text: "Open Tally", url: appUrl });
        return Response.json({ ok: true });
      }
      const link = await loadJson<{ mint: string; at: string }>(`telegram-links/${code}.json`);
      if (!link || Date.now() - Date.parse(link.at) > 30 * 60_000) {
        await tgSend(chatId, "That link has expired. Go back to Tally and tap Get alerts on Telegram again.");
        return Response.json({ ok: true });
      }
      const rec = await loadToken(link.mint);
      if (!rec) return Response.json({ ok: true });
      rec.telegram = { chatId, username: msg.from?.username ?? null, linkedAt: new Date().toISOString() };
      rec.watch.enabled = true;
      await saveToken(rec);
      if (!chat.mints.includes(rec.mint)) chat.mints.push(rec.mint);
      await saveJson(chatPath, chat);
      await saveJson(`telegram-links/${code}.json`, { mint: link.mint, at: "1970-01-01T00:00:00.000Z" });
      const r = rec.report;
      await tgSend(
        chatId,
        [
          `<b>Alerts on for ${esc(r.token.name)} (${esc(r.token.symbol)})</b>`,
          `I check it about every 15 minutes and message you here when:`,
          `· circulating supply moves`,
          `· a vesting unlock is less than 48 hours away`,
          `· Coingecko lists the token`,
          `· Coingecko's supply drifts from the chain (with a ready update request)`,
          ``,
          `Now: ${esc(verdictText(r.verdict))}, ${r.score}/100. Circulating ${fmt(r.supply.circulating, 0)}.`,
          `Send /status any time, /stop to turn alerts off.`,
        ].join("\n"),
        { text: "Open in Tally", url: `${appUrl}/t/${rec.mint}` },
      );
    } else if (text.startsWith("/status")) {
      if (!chat.mints.length) await tgSend(chatId, "No tokens linked to this chat yet.");
      for (const mint of chat.mints) {
        const rec = await loadToken(mint);
        if (!rec) continue;
        const r = rec.report;
        const last = rec.watch.events[0];
        await tgSend(
          chatId,
          [
            `<b>${esc(r.token.name)} (${esc(r.token.symbol)})</b>`,
            `${esc(verdictText(r.verdict))}, ${r.score}/100`,
            `Circulating ${fmt(rec.watch.lastCirculating ?? r.supply.circulating, 0)}`,
            last ? `Last check: ${esc(last.title)}` : "",
          ].filter(Boolean).join("\n"),
          { text: "Open in Tally", url: `${appUrl}/t/${mint}` },
        );
      }
    } else if (text.startsWith("/stop")) {
      for (const mint of chat.mints) {
        const rec = await loadToken(mint);
        if (rec?.telegram?.chatId === chatId) {
          rec.telegram = null;
          await saveToken(rec);
        }
      }
      await saveJson(chatPath, { mints: [] });
      await tgSend(chatId, "Alerts are off for this chat. Link again from Tally whenever you want them back.");
    } else {
      await tgSend(chatId, "I only send alerts here. Send /status to see your tokens or /stop to turn alerts off.");
    }
  } catch {}
  return Response.json({ ok: true });
}
