import { getStore } from "@netlify/blobs";

export const config = { path: "/api/debug" };

const owners = () => String(process.env.OWNER_CHAT_ID || "").split(/[\s,]+/).filter((x) => /^\d+$/.test(x));

export default async (req) => {
  const url = new URL(req.url);
  if (!process.env.WEBHOOK_SECRET || url.searchParams.get("key") !== process.env.WEBHOOK_SECRET) return new Response("Wrong or missing key", { status: 403 });
  const out = [];
  const t = async (label, fn) => {
    const s = Date.now();
    try { const r = await fn(); out.push(label + ": " + JSON.stringify(r) + " (" + (Date.now() - s) + " ms)"); return r; }
    catch (e) { out.push(label + ": ERROR " + (e && e.message ? e.message : e)); return null; }
  };
  out.push("Environment");
  out.push("TELEGRAM_BOT_TOKEN: " + (process.env.TELEGRAM_BOT_TOKEN ? "set" : "MISSING"));
  out.push("OWNER_CHAT_ID: " + owners().length + " id(s)");
  out.push("STOCK_KEY: " + (process.env.STOCK_KEY ? "set" : "MISSING"));
  out.push("");
  out.push("Storage test");
  const strong = getStore({ name: "shop", consistency: "strong" });
  const plain = getStore("shop");
  const key = "diag-" + Date.now();
  await t("write", () => strong.setJSON(key, { v: 1 }));
  await t("read right away (strong store)", () => strong.get(key, { type: "json" }));
  await t("read right away (strong option on the read)", () => plain.get(key, { type: "json", consistency: "strong" }));
  await t("read right away (normal store)", () => plain.get(key, { type: "json" }));
  await t("overwrite", () => strong.setJSON(key, { v: 2 }));
  await t("read after overwrite (strong store)", () => strong.get(key, { type: "json" }));
  await t("read after overwrite (normal store)", () => plain.get(key, { type: "json" }));
  await t("delete", () => strong.delete(key));
  out.push("");
  out.push("Saved data");
  await t("settings found", async () => {
    const c = await strong.get("cfg", { type: "json" });
    return c ? { name: c.name, payment: !!c.pay, vouch: c.vouch || "not set", topup: (c.tm || []).map((m) => m.name + (m.info ? " ok" : " empty")), admins: Object.keys(c.admins || {}).length } : null;
  });
  for (const id of owners()) await t("owner " + id + " record", async () => {
    const u = await strong.get("u:" + id, { type: "json" });
    return u ? { waitingFor: u.st ? u.st.a : "nothing", warn: u.warn, vouchQueue: u.vq } : null;
  });
  return new Response(out.join("\n"), { headers: { "content-type": "text/plain; charset=utf-8" } });
};
