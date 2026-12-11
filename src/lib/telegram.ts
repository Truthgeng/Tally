// Telegram bot helpers: send alerts, link a founder's chat, set the webhook.
import { createHash } from "node:crypto";

const token = () => process.env.TELEGRAM_BOT_TOKEN || "";
export const tgEnabled = () => !!token();
export const tgSecret = () => createHash("sha256").update(`tally:${token()}`).digest("hex").slice(0, 32);

async function call(method: string, body: object) {
  const r = await fetch(`https://api.telegram.org/bot${token()}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(`Telegram ${method}: ${j.description ?? r.status}`);
  return j.result;
}

export async function tgSend(chatId: number | string, text: string, buttonUrl?: { text: string; url: string }) {
  return call("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(buttonUrl ? { reply_markup: { inline_keyboard: [[buttonUrl]] } } : {}),
  });
}

let username: string | null = null;
export async function tgUsername() {
  if (!username) username = (await call("getMe", {})).username as string;
  return username;
}

export async function tgEnsureWebhook(appUrl: string) {
  const url = `${appUrl}/api/telegram/webhook`;
  const info = await call("getWebhookInfo", {});
  if (info.url !== url) await call("setWebhook", { url, secret_token: tgSecret(), allowed_updates: ["message"] });
}

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
