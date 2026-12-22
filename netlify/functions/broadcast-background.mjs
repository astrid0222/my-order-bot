import crypto from "node:crypto";
import { runBroadcast } from "../lib/core.mjs";

export default async (req) => {
  const key = crypto.createHash("sha256").update(process.env.WEBHOOK_SECRET || "").digest("hex");
  if (req.headers.get("x-key") !== key) return new Response("Forbidden", { status: 403 });
  const id = new URL(req.url).searchParams.get("id");
  if (id) { try { await runBroadcast(id); } catch (e) { console.error(e); } }
  return new Response("ok");
};
