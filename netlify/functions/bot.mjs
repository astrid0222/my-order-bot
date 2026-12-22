import { handleUpdate, setupBot } from "../lib/core.mjs";

export const config = { path: ["/api/tg", "/api/setup"] };

export default async (req) => {
  const url = new URL(req.url);

  if (url.pathname === "/api/setup") {
    const key = process.env.WEBHOOK_SECRET;
    if (!key || url.searchParams.get("key") !== key) return new Response("Wrong or missing key. Open /api/setup?key=YOUR_WEBHOOK_SECRET", { status: 403 });
    if (!process.env.TELEGRAM_BOT_TOKEN) return new Response("TELEGRAM_BOT_TOKEN is missing in Netlify.", { status: 400 });
    const r = await setupBot(url.origin);
    return new Response(r && r.ok ? "Bot connected. Open your bot in Telegram and send /start." : "Failed: " + ((r && r.description) || "check TELEGRAM_BOT_TOKEN"), { status: 200 });
  }

  if (req.method !== "POST") return new Response("ok");
  const want = process.env.WEBHOOK_SECRET;
  if (want && req.headers.get("x-telegram-bot-api-secret-token") !== want) return new Response("Forbidden", { status: 403 });
  const body = await req.json().catch(() => null);
  if (body) { try { await handleUpdate(body, url.origin); } catch (e) { console.error(e); } }
  return new Response("ok");
};
