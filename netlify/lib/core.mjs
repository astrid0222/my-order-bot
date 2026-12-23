import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
import { receiptPng, tablePng } from "./img.mjs";
import { GROUPS, MSG, BTN } from "./texts.mjs";

const store = () => getStore({ name: "shop", consistency: "strong" });
const get = async (k, d = null) => { const v = await store().get(k, { type: "json", consistency: "strong" }).catch(() => null); return v == null ? d : v; };
const put = (k, v) => store().setJSON(k, v);
const del = (k) => store().delete(k).catch(() => {});
const now = () => Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clip = (s, n) => Array.from(String(s)).slice(0, n).join("");
const rid = () => crypto.randomBytes(3).toString("hex");
const OWNERS = () => String(process.env.OWNER_CHAT_ID || "").split(/[\s,]+/).filter((x) => /^\d+$/.test(x));
const phTime = (t = now()) => new Date(t + 8 * 36e5).toISOString();
const phDay = (t) => phTime(t).slice(0, 10);
const phStamp = (t) => phTime(t).slice(0, 16).replace("T", " ");

const ek = () => crypto.createHash("sha256").update(process.env.STOCK_KEY || "").digest();
const enc = (t) => {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", ek(), iv);
  const b = Buffer.concat([c.update(String(t), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), b].map((x) => x.toString("base64")).join(".");
};
const dec = (t) => {
  const [iv, tag, b] = t.split(".").map((x) => Buffer.from(x, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", ek(), iv); d.setAuthTag(tag);
  return Buffer.concat([d.update(b), d.final()]).toString("utf8");
};

let CFG = {}, ACT = null, ORIGIN = "", SAVED = "";
const flush = async () => { if (!ACT) return; const j = JSON.stringify(ACT); if (j !== SAVED) { SAVED = j; await put("u:" + ACT.id, ACT); } };
const DEF = { name: "My Shop", cur: "₱", pct: 10, min: 0, topmin: 2000, vouch: "", welcome: null, pay: null, help: null, admins: {}, n: 0, mode: "owner", seller: "", spay: null, sg: "", stm: [{ id: "smari", name: "MariBank", info: null }, { id: "sgotyme", name: "GoTyme", info: null }], tm: [{ id: "mari", name: "MariBank", info: null }, { id: "gotyme", name: "GoTyme", info: null }] };
const loadCfg = async () => { CFG = { ...DEF, ...(await get("cfg", {})) }; CFG.admins = CFG.admins || {}; CFG.tx = { ...(CFG.tx || {}) }; CFG.bt = { ...(CFG.bt || {}) }; };
const saveCfg = () => put("cfg", CFG);
const fmt = (c) => { const s = c < 0 ? "-" : ""; c = Math.abs(c); return s + CFG.cur + Math.floor(c / 100) + (c % 100 ? "." + String(c % 100).padStart(2, "0") : ""); };
const toC = (s) => { const n = Number(String(s).replace(/[^0-9.]/g, "")); return isFinite(n) && n > 0 ? Math.round(n * 100) : 0; };
const who = (u) => u.un || u.name || "id " + u.id;
const isOwner = (id) => OWNERS().includes(String(id));
const PERMS = { orders: "Orders", topups: "Top-ups", products: "Catalog", stock: "Stock", users: "Users", announce: "Announce", tickets: "Tickets" };
const can = (id, p) => isOwner(id) || !!(CFG.admins[id] && CFG.admins[id].perms.includes(p));
const isAdmin = (id) => isOwner(id) || !!CFG.admins[id];
const notify = async (perm, fn) => {
  const ids = new Set([...OWNERS(), ...Object.keys(CFG.admins).filter((i) => can(i, perm))]);
  for (const i of ids) if (i) await fn(i);
};

const isSeller = (id) => !!CFG.seller && String(id) === CFG.seller;
const sellerTools = (id) => isOwner(id) || isSeller(id);
const canHandle = (id, perm, to) => isOwner(id) || (can(id, perm) && (to === "seller" ? isSeller(id) : !isSeller(id)));
const notifyTo = async (perm, to, fn) => {
  const ids = new Set(OWNERS());
  if (to === "seller") { if (CFG.seller) ids.add(CFG.seller); }
  else for (const i of Object.keys(CFG.admins)) if (!isSeller(i) && can(i, perm)) ids.add(i);
  for (const i of ids) if (i) await fn(i);
};
const eff = (p) => (CFG.mode === "admin" && p.aprice && p.aprice >= p.price ? p.aprice : p.price);
const payTo = () => (CFG.mode === "admin" ? "seller" : "owner");
const tmList = () => (CFG.mode === "admin" ? CFG.stm : CFG.tm);
const callT = (m, p) => fetch("https://api.telegram.org/bot" + process.env.TELEGRAM_BOT_TOKEN + "/" + m, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p, (k, v) => (typeof v === "string" && v.toWellFormed ? v.toWellFormed() : v)) }).then((r) => r.json()).catch(() => ({ ok: false }));
const fixKb = (rows, plain) => rows.map((row) => row.map(({ alt, ...x }) => {
  if (plain && x.icon_custom_emoji_id) { delete x.icon_custom_emoji_id; if (alt) x.text = alt + " " + x.text; }
  return x;
}));
const fixP = (p, plain) => {
  const o = { ...p };
  if (o.reply_markup && o.reply_markup.inline_keyboard) o.reply_markup = { inline_keyboard: fixKb(o.reply_markup.inline_keyboard, plain) };
  if (plain) for (const k of ["entities", "caption_entities"]) if (o[k]) o[k] = noCE(o[k]);
  return o;
};
const usesPremium = (p) => hasCE(p.entities) || hasCE(p.caption_entities) || !!(p.reply_markup && (p.reply_markup.inline_keyboard || []).some((row) => row.some((x) => x.icon_custom_emoji_id)));
export const T = async (m, p) => {
  if (!process.env.TELEGRAM_BOT_TOKEN) return { ok: false };
  const r = await callT(m, fixP(p, false));
  if (!r.ok && r.error_code === 400 && usesPremium(p) && !String(r.description || "").includes("not modified")) return callT(m, fixP(p, true));
  return r;
};
const noCE = (e) => (e || []).filter((x) => x.type !== "custom_emoji");
const hasCE = (e) => (e || []).some((x) => x.type === "custom_emoji");
const rm = (kb) => (kb ? { reply_markup: { inline_keyboard: kb } } : {});
const b = (text, data) => ({ text, callback_data: data });

// fills {placeholders} and keeps premium emoji / formatting in the right place
function fill(tpl, ent, vars) {
  const edits = [], re = /\{(\w+)\}/g;
  let m, out = "", pos = 0, d = 0;
  while ((m = re.exec(tpl))) {
    if (!Object.prototype.hasOwnProperty.call(vars, m[1])) continue;
    const v = vars[m[1]], o = v !== null && typeof v === "object";
    edits.push({ s: m.index, e: m.index + m[0].length, v: String(o ? v.text : v), ent: o ? v.ent || [] : [] });
  }
  const inner = [];
  for (const ed of edits) {
    out += tpl.slice(pos, ed.s); pos = ed.e;
    for (const x of ed.ent) inner.push({ ...x, offset: x.offset + out.length });
    out += ed.v; d += ed.v.length - (ed.e - ed.s);
  }
  out += tpl.slice(pos);
  const mapPos = (x, isEnd) => {
    let shiftBy = 0;
    for (const ed of edits) {
      if (x >= ed.e) shiftBy += ed.v.length - (ed.e - ed.s);
      else if (x > ed.s) return ed.s + shiftBy + (isEnd ? ed.v.length : 0);
    }
    return x + shiftBy;
  };
  const outer = [];
  for (const e of ent || []) {
    const o = mapPos(e.offset, false), l = mapPos(e.offset + e.length, true) - o;
    if (l > 0) outer.push({ ...e, offset: o, length: l });
  }
  return { text: out, ent: [...outer, ...inner].sort((x, y) => x.offset - y.offset) };
}
const userVars = (u) => (u ? { username: u.un || u.name || "friend", name: u.name || (u.un ? u.un.slice(1) : "friend") } : {});
// M = a customer message. Pass the receiving user as "u" when it is not the person who just tapped.
const M = (key, vars = {}, u = ACT) => {
  const c = CFG.tx[key] || { text: MSG[key][2], ent: [] };
  return fill(c.text, c.ent, { ...userVars(u), shop: CFG.name, ...vars });
};
const lines = (list) => ({ text: list.map((x) => x.text).join("\n"), ent: list.reduce((a, x) => { for (const e of x.ent || []) a.ent.push({ ...e, offset: e.offset + a.at }); a.at += x.text.length + 1; return a; }, { at: 0, ent: [] }).ent });
// B = a customer button
const B = (key, data, vars = {}) => {
  const c = CFG.bt[key] || { text: BTN[key][2] };
  const x = b(fill(c.text, [], { shop: CFG.name, ...vars }).text, data);
  if (c.icon) { x.icon_custom_emoji_id = c.icon; x.alt = c.alt; }
  return x;
};
const BACK = () => [[B("menu", "mn")]];

async function send(chat, text, kb, ent) {
  if (text && typeof text === "object") { ent = text.ent; text = text.text; }
  if (ACT && String(chat) === ACT.id) await flush();
  const p = { chat_id: chat, text: String(text).slice(0, 4096), ...rm(kb) };
  if (ent && ent.length) p.entities = ent;
  let r = await T("sendMessage", p);
  if (!r.ok && hasCE(p.entities)) { p.entities = noCE(p.entities); r = await T("sendMessage", p); }
  return r;
}
const MET = { photo: "sendPhoto", video: "sendVideo", document: "sendDocument", animation: "sendAnimation", audio: "sendAudio", voice: "sendVoice" };
async function sendC(chat, c, kb) {
  if (!c) return { ok: false };
  if (ACT && String(chat) === ACT.id) await flush();
  if (c.t === "text") return send(chat, c.text, kb, c.ent);
  const p = { chat_id: chat, [c.t]: c.f, ...rm(kb) };
  if (c.cap) { p.caption = c.cap; if (c.ent && c.ent.length) p.caption_entities = c.ent; }
  let r = await T(MET[c.t], p);
  if (!r.ok && hasCE(p.caption_entities)) { p.caption_entities = noCE(p.caption_entities); r = await T(MET[c.t], p); }
  return r;
}
async function sendPng(chat, png, caption, kb, plain) {
  const capEnt = caption && typeof caption === "object" ? caption.ent || [] : [];
  const capText = caption && typeof caption === "object" ? caption.text : caption;
  if (!process.env.TELEGRAM_BOT_TOKEN) return { ok: false };
  if (ACT && String(chat) === ACT.id) await flush();
  const fd = new FormData();
  fd.append("chat_id", String(chat));
  fd.append("photo", new Blob([png], { type: "image/png" }), "image.png");
  if (capText) fd.append("caption", capText);
  if (capEnt.length) fd.append("caption_entities", JSON.stringify(plain ? noCE(capEnt) : capEnt));
  if (kb) fd.append("reply_markup", JSON.stringify({ inline_keyboard: fixKb(kb, plain) }));
  const r = await fetch("https://api.telegram.org/bot" + process.env.TELEGRAM_BOT_TOKEN + "/sendPhoto", { method: "POST", body: fd }).then((x) => x.json()).catch(() => ({ ok: false }));
  if (!r.ok && !plain && r.error_code === 400 && hasCE(capEnt)) return sendPng(chat, png, caption, kb, true);
  return r;
}
async function sendDoc(chat, name, text, caption) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return { ok: false };
  if (ACT && String(chat) === ACT.id) await flush();
  const fd = new FormData();
  fd.append("chat_id", String(chat));
  fd.append("document", new Blob(["\ufeff" + text], { type: "text/csv" }), name);
  if (caption) fd.append("caption", caption);
  return fetch("https://api.telegram.org/bot" + process.env.TELEGRAM_BOT_TOKEN + "/sendDocument", { method: "POST", body: fd }).then((r) => r.json()).catch(() => ({ ok: false }));
}
async function edit(q, text, kb) {
  const m = q.message;
  const o = text && typeof text === "object" ? text : { text, ent: [] };
  const r = await T("editMessageText", { chat_id: m.chat.id, message_id: m.message_id, text: String(o.text).slice(0, 4096), ...(o.ent && o.ent.length ? { entities: o.ent } : {}), ...rm(kb) });
  if (r.ok || String(r.description || "").includes("not modified")) return;
  const s = await send(m.chat.id, o, kb);
  if (!s.ok && isOwner(m.chat.id)) await T("sendMessage", { chat_id: m.chat.id, text: "⚠️ Telegram refused this screen: " + (s.description || "unknown error") });
}
const scr = (ctx, text, kb) => (ctx.q ? edit(ctx.q, text, kb) : send(ctx.chat, text, kb));
const clearKb = (q) => q && q.message ? T("editMessageReplyMarkup", { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }) : null;
const shift = (ent, by) => (ent || []).map((e) => ({ ...e, offset: e.offset + by }));
const personalize = (c, u) => {
  if (!c) return c;
  const key = c.t === "text" ? "text" : "cap", src = c[key] || "";
  if (!/\{(username|name)\}/.test(src)) return c;
  const vals = { username: u.un || u.name || "friend", name: u.name || (u.un ? u.un.slice(1) : "friend") };
  const edits = [], re = /\{(username|name)\}/g;
  let m, out = "", pos = 0;
  while ((m = re.exec(src))) edits.push({ s: m.index, e: m.index + m[0].length, v: vals[m[1]] });
  for (const ed of edits) { out += src.slice(pos, ed.s) + ed.v; pos = ed.e; }
  out += src.slice(pos);
  const mapPos = (x, isEnd) => {
    let d = 0;
    for (const ed of edits) {
      if (x >= ed.e) d += ed.v.length - (ed.e - ed.s);
      else if (x > ed.s) return ed.s + d + (isEnd ? ed.v.length : 0);
    }
    return x + d;
  };
  const ent = [];
  for (const e of c.ent || []) {
    const o = mapPos(e.offset, false), l = mapPos(e.offset + e.length, true) - o;
    if (l > 0) ent.push({ ...e, offset: o, length: l });
  }
  return { ...c, [key]: out, ent };
};
const extract = (m) => {
  if (m.text) return { t: "text", text: m.text, ent: m.entities || [] };
  const cap = { cap: m.caption || "", ent: m.caption_entities || [] };
  if (m.photo) return { t: "photo", f: m.photo[m.photo.length - 1].file_id, ...cap };
  for (const k of ["video", "document", "animation", "audio", "voice"]) if (m[k]) return { t: k, f: m[k].file_id, ...cap };
  return null;
};
const isMedia = (c) => c && ["photo", "video", "animation"].includes(c.t);

async function user(from) {
  const id = String(from.id);
  let u = await get("u:" + id);
  if (!u) {
    u = { id, bal: 0, warn: 0, banned: false, numbers: [], cart: {}, st: null, ledger: [], oh: [], vq: [], joined: now(), orders: 0, spent: 0 };
    const idx = await get("uidx", []); idx.push(id); await put("uidx", idx);
  }
  const un = from.username ? "@" + from.username : "";
  u.last = now();
  if (u.un !== un || u.name !== (from.first_name || "")) { u.un = un; u.name = from.first_name || ""; if (un) await put("un:" + un.toLowerCase(), id); }
  return u;
}
const getU = async (id) => (ACT && ACT.id === String(id) ? ACT : await get("u:" + id));
const saveU = async (u) => { if (!(ACT && ACT.id === u.id)) await put("u:" + u.id, u); };
async function findUser(arg) {
  if (!arg) return null;
  if (/^\d+$/.test(arg)) return getU(arg);
  const id = await get("un:" + arg.toLowerCase());
  return id ? getU(id) : null;
}
const addLedger = (u, k, a, note) => { u.ledger.push({ t: now(), k, a, note }); if (u.ledger.length > 50) u.ledger = u.ledger.slice(-50); };

const prod = (id) => get("p:" + id);
const allProds = async () => (await Promise.all((await get("pidx", [])).map(prod))).filter(Boolean);
const left = (p) => (p.type === "stock" ? p.stock.length : Infinity);
const TYPES = { stock: "Stock item", instant: "Instant (no stock)", manual: "Manual delivery" };

const BASE_CMDS = [["start", "Open the shop menu"], ["shop", "Browse products"], ["cart", "View your cart"], ["wallet", "Your wallet"], ["orders", "Your orders"], ["vouch", "Send a vouch"], ["ticket", "Submit a support ticket"], ["news", "Announcements"], ["help", "Help"]];
const setCmds = (id, extra) => T("setMyCommands", { scope: { type: "chat", chat_id: Number(id) }, commands: [...BASE_CMDS, ...extra].map(([command, description]) => ({ command, description })) });
const MENU = () => [[B("m_shop", "sh"), B("m_cart", "cart")], [B("m_wallet", "wl"), B("m_orders", "os")], [B("m_news", "nw"), B("m_ticket", "tk")], [B("m_help", "hp")]];

async function showMenu(ctx) {
  const c = CFG.welcome || { t: "text", text: "Welcome to " + CFG.name + ", {username}! 👋\nWhat would you like to do?", ent: [] };
  return sendC(ctx.chat, personalize(c, ctx.u), MENU());
}
async function showShop(ctx) {
  const cs = await get("cats", []), ps = await allProds();
  const rows = cs.filter((c) => ps.some((p) => p.cat === c.id && !p.hidden)).map((c) => [B("category", "sc:" + c.id, { category: c.name })]);
  if (!rows.length) return scr(ctx, M("shop_empty"), BACK());
  rows.push([B("menu", "mn")]);
  return scr(ctx, M("shop_pick"), rows);
}
async function showCat(ctx, cid) {
  const c = (await get("cats", [])).find((x) => x.id === cid);
  if (!c) return showShop(ctx);
  const ps = (await allProds()).filter((p) => p.cat === cid && !p.hidden);
  const rows = ps.map((p) => [B(p.type !== "stock" ? "product" : p.stock.length ? "product_stock" : "product_out", "pv:" + p.id, { product: p.name, price: fmt(eff(p)), left: p.type === "stock" ? p.stock.length : "" })]);
  rows.push([B("back_cats", "sh")]);
  return scr(ctx, M("cat_pick", { category: c.name }), rows);
}
async function showProduct(ctx, pid) {
  const p = await prod(pid);
  if (!p || p.hidden) return send(ctx.chat, M("prod_gone"), BACK());
  const out = p.type === "stock" && !p.stock.length;
  const head = M(p.type !== "stock" ? "prod_page" : out ? "prod_page_out" : "prod_page_stock", { product: p.name, price: fmt(eff(p)), left: p.type === "stock" ? p.stock.length : "" });
  const gap = p.desc ? "\n\n" : "";
  const text = head.text + gap + (p.desc || ""), ent = [...head.ent, ...shift(p.descE, head.text.length + gap.length)];
  const kb = out ? [[B("back", "sc:" + p.cat)]] : [[B("add_cart", "ad:" + p.id), B("buy_now", "bn:" + p.id)], [B("back", "sc:" + p.cat)]];
  if (p.media) return sendC(ctx.chat, { t: p.media.t, f: p.media.f, cap: text.slice(0, 1024), ent: ent.filter((e) => e.offset + e.length <= 1024) }, kb);
  return send(ctx.chat, text, kb, ent);
}

async function cartLines(items) {
  const out = [];
  for (const [pid, q] of Object.entries(items || {})) { const p = await prod(pid); if (p && !p.hidden && q > 0) out.push({ p, q }); }
  return out;
}
const subtotal = (ls) => ls.reduce((a, l) => a + eff(l.p) * l.q, 0);
const feeFor = (u, sub) => (u.warn >= 1 ? Math.max(Math.round((sub * CFG.pct) / 100), CFG.min) : 0);

async function showCart(ctx, u) {
  const ls = await cartLines(u.cart);
  if (!ls.length) return scr(ctx, M("cart_empty"), [[B("m_shop", "sh")], [B("menu", "mn")]]);
  const rows = ls.map((l) => [B("minus", "c-:" + l.p.id), B("cart_item", "nop", { product: clip(l.p.name, 22), qty: l.q }), B("plus", "c+:" + l.p.id)]);
  rows.push([B("checkout", "co"), B("clear", "cc")], [B("keep", "sh")]);
  return scr(ctx, M("cart_view", { subtotal: fmt(subtotal(ls)) }), rows);
}
async function checkout(ctx, u, items, fromCart) {
  const ls = await cartLines(items);
  if (!ls.length) return send(ctx.chat, M("cart_empty"), [[B("m_shop", "sh")]]);
  if (u.banned || u.warn >= 3) return send(ctx.chat, M("blocked_order"));
  for (const l of ls) if (l.p.type === "stock" && l.p.stock.length < l.q)
    return send(ctx.chat, M("low_stock", { product: l.p.name, left: l.p.stock.length }), [[B("m_cart", "cart")]]);
  const sub = subtotal(ls), fee = feeFor(u, sub), total = sub + fee;
  u.co = { items: Object.fromEntries(ls.map((l) => [l.p.id, l.q])), sub, fee, total, cart: !!fromCart };
  const after = (gap, m) => ({ text: gap + m.text, ent: shift(m.ent, gap.length) });
  const t = M("summary", {
    lines: lines(ls.map((l) => M("summary_line", { product: l.p.name, qty: l.q, amount: fmt(eff(l.p) * l.q) }))),
    subtotal: fmt(sub), total: fmt(total),
    fee: fee ? after("\n", M("summary_fee", { fee: fmt(fee) })) : "",
    warning: u.warn === 1 ? after("\n\n", M("summary_warn1")) : u.warn === 2 ? after("\n\n", M("summary_warn2")) : "",
  });
  const kb = [];
  if (u.bal >= total) kb.push([B("pay_wallet", "pw", { balance: fmt(u.bal) })]);
  else kb.push([B("add_funds_bal", "tu", { balance: fmt(u.bal) })]);
  kb.push([B("pay_manual", "pm")], [B("cancel", "mn")]);
  return send(ctx.chat, t, kb);
}
async function newOrder(u, co, method) {
  CFG.n += 1; await saveCfg();
  const items = []; let comm = 0;
  for (const [pid, qty] of Object.entries(co.items)) {
    const p = await prod(pid), pr = eff(p);
    items.push({ pid, name: p.name, type: p.type, qty, price: pr, base: p.price, lines: [] });
    if (CFG.mode === "admin") comm += (pr - p.price) * qty;
  }
  const o = { n: CFG.n, uid: u.id, who: who(u), items, sub: co.sub, fee: co.fee, total: co.total, method, status: "pending", ts: now(), vouch: null, to: payTo(), comm };
  await put("o:" + o.n, o);
  u.oh = [...(u.oh || []), o.n].slice(-30);
  return o;
}
async function reserve(o) {
  const ps = {};
  for (const it of o.items) {
    const p = await prod(it.pid);
    if (!p) return { ok: false, msg: it.name + " is no longer available.", key: "not_charged_gone", vars: { product: it.name } };
    if (p.type === "stock" && p.stock.length < it.qty) return { ok: false, msg: it.name + " is out of stock (" + p.stock.length + " left).", key: "not_charged_stock", vars: { product: it.name, left: p.stock.length } };
    ps[it.pid] = p;
  }
  const taken = {};
  for (const it of o.items) {
    if (it.type !== "stock") continue;
    try { taken[it.pid] = ps[it.pid].stock.slice(0, it.qty).map(dec); } catch (e) { return { ok: false, msg: "Stock could not be read. Check STOCK_KEY.", key: "not_charged_error", vars: {} }; }
  }
  for (const it of o.items) if (it.type === "stock") { it.lines = taken[it.pid]; ps[it.pid].stock.splice(0, it.qty); ps[it.pid].sold = (ps[it.pid].sold || 0) + it.qty; }
  for (const p of Object.values(ps)) await put("p:" + p.id, p);
  return { ok: true };
}
async function payWallet(ctx, u) {
  const co = u.co;
  if (!co) return send(ctx.chat, M("nothing_pay"), [[B("m_cart", "cart")]]);
  if (u.bal < co.total) return send(ctx.chat, M("low_balance"), [[B("add_funds", "tu")]]);
  const o = await newOrder(u, co, "Wallet");
  const r = await reserve(o);
  if (!r.ok) { o.status = "cancelled"; await put("o:" + o.n, o); return send(ctx.chat, M(r.key, r.vars), [[B("m_cart", "cart")]]); }
  u.bal -= co.total; addLedger(u, "buy", -co.total, "Order #" + o.n);
  if (co.cart) u.cart = {};
  u.co = null;
  await fulfill(o, u);
}

// One stock line = one account: email | password | profile and pin
async function sendStock(chat, it, u) {
  const blocks = it.lines.map((line) => {
    const [email, pass, ...pin] = line.split("|").map((x) => x.trim());
    if (pass === undefined) return { text: line, ent: [] }; // plain code or link
    return M("item_account", { email, pass, pin: pin.join(" | ") || "-" }, u);
  });
  const date = new Date().toLocaleDateString("en-US", { timeZone: "Asia/Manila", month: "long", day: "numeric", year: "numeric" });
  // 10 accounts per message keeps a big order under Telegram's length limit.
  for (let i = 0; i < blocks.length; i += 10) {
    const items = lines(blocks.slice(i, i + 10).flatMap((x, n) => (n ? [{ text: "" }, x] : [x])));
    await send(chat, M("item_stock", { product: it.name + (it.qty > 1 ? " (x" + it.qty + ")" : ""), qty: it.qty, date, items }, u));
  }
}
async function fulfill(o, u) {
  o.status = "paid"; await put("o:" + o.n, o);
  const chat = u.id; let manual = false;
  await send(chat, M("confirmed", { order: o.n }, u));
  for (const it of o.items) {
    if (it.type === "stock") await sendStock(chat, it, u);
    else if (it.type === "instant") { const p = await prod(it.pid); await send(chat, M("item_instant", { product: it.name, qty: it.qty }, u)); if (p && p.content) await sendC(chat, p.content); }
    else manual = true;
  }
  if (manual) {
    await send(chat, M("manual_wait", { order: o.n }, u));
    await notifyTo("orders", o.to, (id) => send(id, "🛎 Order #" + o.n + " from " + o.who + " has manual items:\n" + o.items.filter((i) => i.type === "manual").map((i) => "• " + i.name + " x" + i.qty).join("\n") + "\n\nDeliver them, then tap the button.", [[b("✅ Mark delivered", "md:" + o.n)]]));
    return;
  }
  await finish(o, u);
}
const receiptData = (o, u) => ({
  shop: CFG.name, tag: M("receipt_subtitle", {}, u).text, no: o.n, date: phStamp(o.done || o.ts), cust: who(u),
  lines: o.items.map((i) => ({ name: i.name, qty: i.qty, amt: fmt(i.price * i.qty) })),
  sub: fmt(o.sub), fee: o.fee ? fmt(o.fee) : "", total: fmt(o.total), method: o.method, status: "DELIVERED",
});
async function finish(o, u) {
  o.status = "delivered"; o.done = now(); u.orders = (u.orders || 0) + 1; u.spent = (u.spent || 0) + o.total;
  u.vq = [...(u.vq || []), o.n]; o.vouch = { state: "asked" };
  await put("o:" + o.n, o);
  const vq = await get("vouchq", []); vq.push(o.n); await put("vouchq", vq);
  const st = await get("stats", { days: {}, count: 0, total: 0 });
  const d = phDay(); st.days[d] = (st.days[d] || 0) + o.total; st.count += 1; st.total += o.total; st.comm = (st.comm || 0) + (o.comm || 0); await put("stats", st);
  await sendPng(u.id, receiptPng(receiptData(o, u)), M("receipt_caption", { order: o.n }, u));
  await send(u.id, M("vouch_thanks", { order: o.n }, u), [[B("send_vouch", "vc:" + o.n)]]);
}

const payInfo = (chat) => sendC(chat, (CFG.mode === "admin" ? CFG.spay : CFG.pay) || { t: "text", ...M("pay_unset") });
const ask = (ctx, text, st, skip) => { ctx.u.st = st; return send(ctx.chat, text, [...(skip ? [[b("⏭ Skip", "sk")]] : []), [st.a === "tu_amt" || st.a === "vch" ? B("cancel", "cx") : b("❌ Cancel", "cx")]]); };
async function addNumber(u, raw) {
  const nm = raw.replace(/\D/g, "") || raw.toLowerCase();
  if (!u.numbers.includes(nm)) u.numbers.push(nm);
  const lvl = await get("wn:" + nm, 0);
  if (lvl > u.warn) { u.warn = lvl; if (lvl >= 3) u.banned = true; }
  return !(u.banned || u.warn >= 3);
}
// ---- auto-accept: receipt checks (none of these prove the money arrived) ----
const normRef = (t) => String(t).replace(/[\s-]/g, "").toUpperCase();
const goodRef = (r) => /^[A-Z0-9]{8,20}$/.test(r) && r.replace(/\D/g, "").length >= 6;
async function loadShot(fileId) {
  try {
    const f = await T("getFile", { file_id: fileId });
    if (!f.ok || !f.result.file_path) return null;
    const r = await fetch("https://api.telegram.org/file/bot" + process.env.TELEGRAM_BOT_TOKEN + "/" + f.result.file_path, { signal: AbortSignal.timeout(5000) });
    return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
  } catch (e) { return null; }
}
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
function readProblems(text, ref, total) {
  const bad = [];
  if (!normRef(text).includes(ref)) bad.push("reference number not found on the image");
  const amounts = (text.match(/\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2}/g) || []).map((x) => Math.round(Number(x.replace(/,/g, "")) * 100));
  if (!amounts.includes(total)) bad.push("amount " + fmt(total) + " not found on the image");
  const days = [...text.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{1,2})\s*,?\s*(20\d\d)/gi)]
    .map((d) => Date.UTC(+d[3], MONTHS.indexOf(d[1].toLowerCase()), +d[2]));
  const today = Date.parse(phDay(now()));
  if (days.length && !days.some((d) => Math.abs(today - d) <= 864e5)) bad.push("date on the image is not recent");
  return bad;
}
async function scanShot(buf, ref, total) {
  try {
    const body = new URLSearchParams({ base64Image: "data:image/jpeg;base64," + buf.toString("base64"), OCREngine: "2", scale: "true" });
    const r = await fetch("https://api.ocr.space/parse/image", { method: "POST", headers: { apikey: process.env.OCR_API_KEY }, body, signal: AbortSignal.timeout(7000) });
    const j = await r.json();
    const text = (j.ParsedResults || []).map((x) => x.ParsedText || "").join("\n");
    if (j.IsErroredOnProcessing || !text.trim()) return ["the scanner could not read the image"];
    return readProblems(text, ref, total);
  } catch (e) { return ["the scanner did not respond"]; }
}
const markUsed = async (ref, hash, by) => { await put("ref:" + ref, by); if (hash) await put("img:" + hash, by); };
async function autoAlert(o) {
  const head = o.flags.length ? "🚨 POSSIBLE FAKE, but already delivered\n• " + o.flags.join("\n• ") : "⚡ Auto-accepted" + (process.env.OCR_API_KEY ? " (reference and amount matched the image)" : " (scanner OFF, image not read)");
  const cap = head + "\n\nCheck your payment history.\n\n" + orderText(o);
  await notifyTo("orders", o.to, (id) => T("sendPhoto", { chat_id: id, photo: o.photo, caption: clip(cap, 1024), ...rm([[b("🚫 Fake: ban buyer", "fk:" + o.n)]]) }));
}
// Returns after either delivering the order or handing it to the seller for manual checking.
async function takeOrder(ctx, u, st, ref) {
  const co = u.co; if (!co) return send(ctx.chat, M("expired"), BACK());
  const key = normRef(ref), shot = await loadShot(st.scan || st.photo);
  const hash = shot ? crypto.createHash("sha256").update(shot).digest("hex") : "";
  const reused = (await get("ref:" + key)) || (hash && (await get("img:" + hash)));
  const o = await newOrder(u, co, "GCash / manual");
  Object.assign(o, { photo: st.photo, payer: st.num, ref });
  await put("o:" + o.n, o);
  await markUsed(key, hash, "order " + o.n);
  if (co.cart) u.cart = {};
  u.co = null;
  let why = "";
  if (CFG.auto) {
    // Suspicious receipts are still delivered; the seller is warned and decides whether to ban.
    const flags = [];
    if (reused) flags.push("this receipt was already used (" + reused + ")");
    if (!goodRef(key)) flags.push("the reference number looks wrong");
    if (!shot) flags.push("the screenshot could not be downloaded");
    else if (process.env.OCR_API_KEY) flags.push(...(await scanShot(shot, key, o.total)));
    const r = await reserve(o);
    if (r.ok) { o.auto = true; o.flags = flags; await put("o:" + o.n, o); await autoAlert(o); return fulfill(o, u); }
    why = "⚠️ Not delivered: " + r.msg + (flags.length ? " Also check: " + flags.join("; ") + "." : "") + " Add stock, then tap Confirm.";
  }
  const pend = await get("opend", []); pend.push(o.n); await put("opend", pend);
  await alertOrder(o);
  if (why) await notifyTo("orders", o.to, (id) => send(id, "Order #" + o.n + "\n" + why));
  return send(ctx.chat, M("order_received", { order: o.n }), BACK());
}
async function proofStep(ctx, m) {
  const u = ctx.u, st = u.st, text = (m.text || "").trim();
  const no = () => [[B("cancel", "cx")]];
  if (st.s === "num") {
    if (!text || text.length > 40) return send(ctx.chat, M("ask_number"), no());
    if (!(await addNumber(u, text))) { u.st = null; return send(ctx.chat, M("blocked_order")); }
    st.num = text; st.s = "ph"; return send(ctx.chat, M("ask_shot"), no());
  }
  if (st.s === "ph") {
    if (!m.photo) return send(ctx.chat, M("need_photo"), no());
    st.photo = m.photo[m.photo.length - 1].file_id; st.scan = (m.photo.filter((p) => (p.file_size || 0) <= 1e6).pop() || m.photo[0]).file_id; st.s = "ref";
    return send(ctx.chat, M("ask_ref"), no());
  }
  if (st.s === "ref") {
    if (!text) return send(ctx.chat, M("need_ref"), no());
    const ref = text.slice(0, 60);
    u.st = null;
    if (st.k === "order") return takeOrder(ctx, u, st, ref);
    await markUsed(normRef(ref), "", "top-up");
    const id = rid();
    const tp = { id, uid: u.id, who: who(u), amt: st.amt, m: st.m, payer: st.num, ref, photo: st.photo, status: "pending", ts: now(), to: payTo() };
    await put("tp:" + id, tp);
    const tl = await get("tpend", []); tl.push(id); await put("tpend", tl);
        const ta2 = await get("tpall", []); ta2.push(id); await put("tpall", ta2.slice(-300));
    await alertTopup(tp);
    return send(ctx.chat, M("topup_received", { amount: fmt(st.amt) }), BACK());
  }
}
const orderText = (o) => "🧾 Order #" + o.n + " • " + o.who + " (id " + o.uid + ")\n" + o.items.map((i) => "• " + i.name + " x" + i.qty).join("\n") + "\nTotal: " + fmt(o.total) + (o.fee ? " (incl. bot fee " + fmt(o.fee) + ")" : "") + "\nPaid from: " + (o.payer || "-") + "\nRef: " + (o.ref || "-") + (o.to === "seller" ? "\n🧑‍💼 Admin mode" + (o.comm ? " • commission " + fmt(o.comm) : "") : "");
async function alertOrder(o, only) {
  const kb = [[b("✅ Confirm", "oc:" + o.n), b("❌ Reject", "or:" + o.n)]];
  const f = (id) => (o.photo ? T("sendPhoto", { chat_id: id, photo: o.photo, caption: orderText(o), ...rm(kb) }) : send(id, orderText(o), kb));
  if (only) return f(only);
  await notifyTo("orders", o.to, f);
}
const topupText = (t) => "💸 Top-up request • " + t.who + " (id " + t.uid + ")\nAmount: " + fmt(t.amt) + "\nVia: " + (t.m || "-") + (t.to === "seller" ? " (admin mode)" : "") + "\nPaid from: " + t.payer + "\nRef: " + t.ref;
async function alertTopup(t, only) {
  const kb = [[b("✅ Approve", "ta:" + t.id), b("❌ Reject", "tr:" + t.id)]];
  const f = (id) => T("sendPhoto", { chat_id: id, photo: t.photo, caption: topupText(t), ...rm(kb) });
  if (only) return f(only);
  await notifyTo("topups", t.to, f);
}
const dropFrom = async (key, v) => put(key, (await get(key, [])).filter((x) => x !== v));

async function showWallet(ctx, u) {
  const last = u.ledger.slice(-5).reverse().map((l) => phDay(l.t) + "  " + (l.a > 0 ? "+" : "") + fmt(l.a) + "  " + l.note).join("\n");
  return scr(ctx, M("wallet", { balance: fmt(u.bal), activity: last ? M("wallet_recent", { list: last }) : M("wallet_none") }), [[B("add_funds", "tu")], [B("menu", "mn")]]);
}
const status = (s) => (MSG["st_" + s] ? M("st_" + s) : { text: s, ent: [] });
async function showOrders(ctx, u) {
  const os = (await Promise.all((u.oh || []).slice(-8).map((n) => get("o:" + n)))).filter((o) => o && o.status !== "void" && o.status !== "cancelled").reverse();
  if (!os.length) return scr(ctx, M("orders_none"), [[B("m_shop", "sh")], [B("menu", "mn")]]);
  const rows = [];
  for (let i = 0; i < os.length; i += 2) rows.push(os.slice(i, i + 2).map((o) => B("order", "rc:" + o.n, { order: o.n })));
  rows.push([B("history", "hi")], [B("menu", "mn")]);
  const list = lines(os.map((o) => fill("#{n} • {day} • {total} • {status}", [], { n: o.n, day: phDay(o.ts), total: fmt(o.total), status: status(o.status) })));
  return scr(ctx, M("orders_list", { list }), rows);
}
async function sendReceipt(ctx, u, n) {
  const o = await get("o:" + n);
  if (!o || o.uid !== u.id) return send(ctx.chat, M("order_missing"));
  if (o.status !== "delivered") return send(ctx.chat, M("receipt_wait", { order: n, status: status(o.status) }));
  return sendPng(ctx.chat, receiptPng(receiptData(o, u)), M("receipt_caption", { order: n }));
}
async function sendHistory(ctx, u) {
  const os = (await Promise.all((u.oh || []).slice(-25).map((n) => get("o:" + n)))).filter((o) => o && o.status !== "void" && o.status !== "cancelled").reverse();
  return sendPng(ctx.chat, tablePng(histTable({ title: CFG.name, sub: who(u) + " | Wallet " + fmt(u.bal) + " | " + os.length + " orders", orders: os, user: false, note: "Your latest orders." })), M("history_caption"));
}
const showHelp = (ctx) => sendC(ctx.chat, personalize(CFG.help || { t: "text", text: "Browse the shop, add items to your cart, and pay with your wallet or manually.\nAfter delivery you'll get a receipt and can send a vouch.\n\nNeed help? Contact the seller.", ent: [] }, ctx.u), BACK());

async function submitVouch(ctx, m, n) {
  const u = ctx.u, c = extract(m), o = await get("o:" + n);
  if (!c || !o || o.uid !== u.id) { u.st = null; return send(ctx.chat, M("vouch_missing")); }
  if (!["text", "photo", "video"].includes(c.t)) return send(ctx.chat, M("vouch_type"));
  o.vouch = { state: "pending", c }; await put("o:" + n, o); u.st = null;
  await notifyTo("orders", o.to || "owner", async (id) => {
    await send(id, "🙏 Vouch for order #" + n + " from " + o.who + ". Approve to post it to your vouch channel:");
    await sendC(id, c, [[b("✅ Approve & post", "vo:" + n), b("❌ Reject", "vr:" + n)]]);
  });
  return send(ctx.chat, M("vouch_sent"), BACK());
}
async function postVouch(ctx, n) {
  const o = await get("o:" + n);
  if (!o || !o.vouch || o.vouch.state !== "pending") return send(ctx.chat, "That vouch was already handled.");
  if (!canHandle(ctx.u.id, "orders", o.to || "owner")) return send(ctx.chat, "You can't approve this one.");
  if (!CFG.vouch) return send(ctx.chat, "⚠️ Set your vouch channel first: /settings → Vouch channel.");
  const c = { ...o.vouch.c }, tag = "— " + o.who + " • Order #" + n;
  if (c.t === "text") c.text = c.text + "\n\n" + tag; else c.cap = (c.cap ? c.cap + "\n\n" : "") + tag;
  const r = await sendC(CFG.vouch, c);
  if (!r.ok) return send(ctx.chat, "⚠️ I couldn't post to your channel (" + (r.description || "error") + "). Make sure the bot is an admin there that can post.");
  o.vouch = { state: "posted" }; await put("o:" + n, o);
  await dropFrom("vouchq", n);
  const cu = await getU(o.uid); if (cu) { cu.vq = (cu.vq || []).filter((x) => x !== n); await saveU(cu); await send(cu.id, M("vouch_posted", { order: n }, cu)); }
  return send(ctx.chat, "✅ Posted to your vouch channel.");
}

async function warnUser(u, set) {
  u.warn = set != null ? set : Math.min(3, u.warn + 1);
  u.banned = u.warn >= 3;
  for (const nm of u.numbers) await put("wn:" + nm, u.warn);
  if (u.warn >= 1 && u.warn <= 3) await send(u.id, M("warn" + u.warn, {}, u));
  await saveU(u);
}
const userInfo = (u) => who(u) + " (id " + u.id + ")\nJoined: " + phDay(u.joined) + " • Last active: " + (u.last ? phStamp(u.last) : "-") + "\nBalance: " + fmt(u.bal) + "\nOrders: " + (u.orders || 0) + " • Spent: " + fmt(u.spent || 0) + "\nWarnings: " + u.warn + (u.banned ? " • BANNED" : "") + "\nPayer numbers: " + (u.numbers.join(", ") || "-");
async function showAdmin(ctx) {
  const id = ctx.u.id, rows = [], own = isOwner(id);
  if (own) rows.push([b("✏️ Edit texts & buttons", "ed")]);
  if (own) rows.push([b("⚡ Auto-accept: " + (CFG.auto ? "ON" : "OFF") + " (tap to switch)", "xauto")]);
  if (own) rows.push([b("🔁 Mode: " + (CFG.mode === "admin" ? "🧑‍💼 Admin" : "👑 Owner") + " (tap to switch)", "xm")]);
  if (can(id, "products")) rows.push([b("📦 Catalog", "xc")]);
  if (can(id, "orders")) rows.push([b("📥 Pending orders", "xo")]);
  if (can(id, "topups")) rows.push([b("💸 Pending top-ups", "xt")]);
  if (can(id, "tickets")) rows.push([b("🎫 Tickets", "xk2")]);
  if (can(id, "users")) rows.push([b("👥 Users", "ul:0")]);
  if (can(id, "announce")) rows.push([b("📣 Announce", "an")]);
  if (own) rows.push([b("🧾 Order history", "ho"), b("🗑 Void orders", "xv")], [b("📊 Sales", "xl"), b("🧑‍💼 Admin-mode funds", "xf")], [b("⚙️ Settings", "s")]);
  if (isSeller(id) && !own) {
    if (CFG.mode === "admin") rows.push([b("💲 Set prices", "qp")]);
    rows.push([b("💳 My payment details", "qd"), b("🏦 My top-up methods", "qm")]);
  }
  return scr(ctx, own ? "🛠 Owner panel\nMode: " + (CFG.mode === "admin" ? "Admin (customers see the seller's prices and payment details)" : "Owner") + (CFG.auto ? "\n⚡ Auto-accept is ON: orders are delivered without your approval. Scanner: " + (process.env.OCR_API_KEY ? "ON" : "OFF (add OCR_API_KEY)") : "") : "🛠 Admin panel" + (isSeller(id) ? "\nAdmin mode is " + (CFG.mode === "admin" ? "ON" : "OFF") : ""), rows);
}
async function showCatalog(ctx) {
  const cs = await get("cats", []), ps = await allProds();
  const rows = cs.map((c) => [b("📁 " + c.name + " (" + ps.filter((p) => p.cat === c.id).length + ")", "xk:" + c.id)]);
  rows.push([b("➕ New category", "xn")], [b("⬅ Panel", "x")]);
  return scr(ctx, "📦 Catalog\n\nCategories group your products. Pick one to manage it.", rows);
}
async function showCatAdmin(ctx, cid) {
  const c = (await get("cats", [])).find((x) => x.id === cid);
  if (!c) return showCatalog(ctx);
  const ps = (await allProds()).filter((p) => p.cat === cid);
  const rows = ps.map((p) => [b((p.hidden ? "🙈 " : "") + p.name + " — " + fmt(p.price), "xa:" + p.id)]);
  rows.push([b("➕ Add product", "xp:" + cid)], [b("✏️ Rename", "xr:" + cid), b("🗑 Delete", "xd:" + cid)], [b("⬅ Catalog", "xc")]);
  return scr(ctx, "📁 " + c.name, rows);
}
async function showProdAdmin(ctx, pid) {
  const p = await prod(pid);
  if (!p) return showCatalog(ctx);
  const rows = [[b("✏️ Name", "xe:name:" + pid), b("📝 Description", "xe:desc:" + pid)], [b("💲 Price", "xe:price:" + pid), b("🖼 Media", "xe:media:" + pid)]];
  if (isOwner(ctx.u.id)) rows.push([b("🧑‍💼 Admin-mode price", "xe:aprice:" + pid)]);
  if (p.type === "stock") rows.push([b("➕ Add stock", "xs:" + pid), b("🧹 Clear stock", "xz:" + pid)]);
  if (p.type === "instant") rows.push([b("🎁 Delivery content", "xe:content:" + pid)]);
  rows.push([b(p.hidden ? "👁 Show in shop" : "🙈 Hide from shop", "xh:" + pid), b("🗑 Delete", "xq:" + pid)], [b("⬅ Back", "xk:" + p.cat)]);
  return scr(ctx, "📦 " + p.name + "\nPrice: " + fmt(p.price) + (isOwner(ctx.u.id) ? "\nAdmin-mode price: " + (p.aprice ? fmt(p.aprice) : "not set") : "") + "\nType: " + TYPES[p.type] + (p.type === "stock" ? "\nStock: " + p.stock.length : "") + "\nSold: " + (p.sold || 0) + "\nStatus: " + (p.hidden ? "Hidden" : "Visible") + (p.desc ? "\n\n" + p.desc.slice(0, 300) : ""), rows);
}
async function showSettings(ctx) {
  const rows = [
    [b("🏷 Shop name", "s:name"), b("👋 Welcome", "s:welcome")],
    [b("💳 Payment details", "s:pay"), b("❓ Help text", "s:help")],
    [b("💲 Currency", "s:cur"), b("% Bot fee", "s:fee")],
    [b("🔻 Min top-up", "s:topmin"), b("📣 Vouch channel", "s:vouch")],
    [b("🏦 Top-up methods", "sm"), b("🧑‍💼 Seller setup", "sv")],
    [b("🎫 Support group", "ssg"), b("👮 Admins", "sa")],
    [b("😀 Emoji test", "se"), b("⬅ Panel", "x")],
  ];
  const sv = CFG.seller ? await get("u:" + CFG.seller) : null;
  return scr(ctx, "⚙️ Settings\n\nShop: " + CFG.name + "\nCurrency: " + CFG.cur + "\nBot fee: " + CFG.pct + "% (min " + fmt(CFG.min) + ")\nMin top-up: " + fmt(CFG.topmin) + "\nVouch channel: " + (CFG.vouch || "not set") + "\nWelcome: " + (CFG.welcome ? "custom" : "default") + " • Payment: " + (CFG.pay ? "set" : "NOT SET") + " • Help: " + (CFG.help ? "custom" : "default") + "\nTop-up methods: " + CFG.tm.map((x) => x.name + (x.info ? " ✅" : " ⚠️")).join(", ") + "\nMode: " + (CFG.mode === "admin" ? "Admin" : "Owner") + " • Seller: " + (sv ? who(sv) : CFG.seller || "not set") + "\nSupport group: " + (CFG.sg || "not set") + "\nAdmins: " + Object.keys(CFG.admins).length, rows);
}
async function showTopupMethods(ctx, which = "o") {
  const L = which === "s" ? CFG.stm : CFG.tm, p = which === "s" ? "q" : "s";
  const rows = L.map((x) => [b((x.info ? "✅ " : "⚠️ ") + x.name + " — set details", p + "me:" + x.id), b("🗑", p + "mr:" + x.id)]);
  rows.push([b("➕ Add method", p + "ma")], [which === "s" ? b("⬅ Panel", "x") : b("⬅ Settings", "s")]);
  return scr(ctx, (which === "s" ? "🏦 Seller top-up methods" : "🏦 Top-up methods") + "\n\nCustomers can only add funds through the methods listed here while this mode is ON. A method marked ⚠️ has no payment details yet, so customers won't see it until you set them.", rows);
}
async function showAdmins(ctx) {
  const rows = [];
  for (const id of Object.keys(CFG.admins)) { const au = await get("u:" + id); rows.push([b("👮 " + (au ? who(au) : id), "sd:" + id)]); }
  rows.push([b("➕ Add admin", "sn")], [b("⬅ Settings", "s")]);
  return scr(ctx, "👮 Admins\n\nAdmins can do the tasks you allow. Only you can change settings and admins.", rows);
}
async function showAdminDetail(ctx, id) {
  const a = CFG.admins[id];
  if (!a) return showAdmins(ctx);
  const au = await get("u:" + id);
  const rows = Object.entries(PERMS).map(([k, l]) => [b((a.perms.includes(k) ? "✅ " : "⬜ ") + l, "st:" + id + ":" + k)]);
  rows.push([b(isSeller(id) ? "⭐ Seller (tap to remove)" : "⭐ Make seller (commission admin)", "sl:" + id)], [b("🗑 Remove admin", "sr:" + id)], [b("⬅ Admins", "sa")]);
  return scr(ctx, "👮 Admin " + (au ? who(au) + " (id " + id + ")" : id) + (isSeller(id) ? " ⭐ seller" : "") + "\nTap to turn permissions on or off.", rows);
}
const need = (ctx, perm, toast) => { if (can(ctx.u.id, perm)) return true; if (ctx.q) ctx.toast = "Not allowed"; else send(ctx.chat, "You don't have permission for that."); return false; };
const isBtn = (kind) => kind === "b";
const reg = (kind) => (isBtn(kind) ? BTN : MSG);
const saved = (kind) => (isBtn(kind) ? CFG.bt : CFG.tx);
const holders = (def) => [...new Set(def.match(/\{\w+\}/g) || [])];
async function showEditor(ctx) {
  const rows = Object.entries(GROUPS).map(([k, l]) => [b(l, "edg:" + k)]);
  rows.push([b("👋 Welcome", "s:welcome"), b("❓ Help", "s:help"), b("💳 Payment", "s:pay")], [b("⬅ Panel", "x")]);
  return scr(ctx, "✏️ Edit texts & buttons\n\nThis changes what your customers see. Pick a section. You can use Premium emoji.", rows);
}
async function showEditGroup(ctx, g) {
  if (!GROUPS[g]) return showEditor(ctx);
  return scr(ctx, GROUPS[g] + "\n\nWhat do you want to change?", [[b("💬 Messages", "edl:" + g + ":m:0"), b("🔘 Buttons", "edl:" + g + ":b:0")], [b("⬅ Back", "ed")]]);
}
async function showEditList(ctx, g, kind, page) {
  const keys = Object.keys(reg(kind)).filter((k) => reg(kind)[k][0] === g);
  if (!keys.length) return showEditGroup(ctx, g);
  const per = 8, pages = Math.ceil(keys.length / per);
  page = Math.min(Math.max(0, page || 0), pages - 1);
  const rows = keys.slice(page * per, page * per + per).map((k) => [b((saved(kind)[k] ? "✏️ " : "") + reg(kind)[k][1], "edi:" + kind + ":" + k)]);
  const nav = [];
  if (page > 0) nav.push(b("⬅ Prev", "edl:" + g + ":" + kind + ":" + (page - 1)));
  if (page < pages - 1) nav.push(b("Next ➡", "edl:" + g + ":" + kind + ":" + (page + 1)));
  if (nav.length) rows.push(nav);
  rows.push([b("⬅ Back", "edg:" + g)]);
  return scr(ctx, GROUPS[g] + " • " + (isBtn(kind) ? "Buttons" : "Messages") + " (page " + (page + 1) + "/" + pages + ")\n\n✏️ means you already changed it.", rows);
}
// sends the item exactly as saved, with {placeholders} left visible
const preview = (chat, kind, k) => (isBtn(kind) ? send(chat, "This is how the button looks now:", [[B(k, "nop")]]) : send(chat, CFG.tx[k] || { text: MSG[k][2], ent: [] }));
async function showEditItem(ctx, kind, k) {
  const it = reg(kind)[k];
  if (!it) return showEditor(ctx);
  await preview(ctx.chat, kind, k);
  const ph = [...holders(it[2]), ...(isBtn(kind) || (it[3] && it[3].popup) ? [] : ["{name}", "{username}", "{shop}"])];
  const note = isBtn(kind) ? "A button can have one Premium emoji. It is always shown before the text." : it[3] && it[3].popup ? "This is a small popup. Telegram shows plain text only, so no Premium emoji." : "";
  return send(ctx.chat, (isBtn(kind) ? "🔘 " : "💬 ") + it[1] + "\n" + (ph.length ? "\nYou can use: " + [...new Set(ph)].join(" ") : "") + (note ? "\n" + note : ""),
    [[b("✏️ Change", "ede:" + kind + ":" + k)], [b("↩️ Reset to default", "edr:" + kind + ":" + k)], [b("⬅ Back", "edl:" + it[0] + ":" + kind + ":0")]]);
}
async function saveEdit(ctx, m) {
  const u = ctx.u, { k, kind } = u.st, it = reg(kind)[k], chat = ctx.chat, no = [[b("❌ Cancel", "cx")]];
  if (!it) { u.st = null; return; }
  const opt = it[3] || {};
  let text = m.text || "", ent = m.entities || [];
  if (!text.trim()) return send(chat, "Please send it as a text message.", no);
  const missing = (opt.need || []).filter((x) => !text.includes("{" + x + "}"));
  if (missing.length) return send(chat, "Please keep " + missing.map((x) => "{" + x + "}").join(" ") + " in your text, then send it again.", no);
  if (isBtn(kind)) {
    const e = ent.find((x) => x.type === "custom_emoji");
    let icon = "", alt = "";
    if (e) { icon = e.custom_emoji_id; alt = text.slice(e.offset, e.offset + e.length); text = text.slice(0, e.offset) + text.slice(e.offset + e.length); }
    text = text.replace(/\s+/g, " ").trim();
    if (!text) return send(chat, "A button needs some words too. Send the emoji together with a label.", no);
    if (text.length > 60) return send(chat, "That label is too long. Keep it under 60 characters.", no);
    CFG.bt[k] = icon ? { text, icon, alt } : { text };
  } else {
    if (opt.popup && text.length > 190) return send(chat, "A popup can be at most 190 characters.", no);
    if (text.length > 3000) return send(chat, "That is too long. Keep it under 3000 characters.", no);
    CFG.tx[k] = { text, ent: opt.popup ? [] : ent };
  }
  await saveCfg(); u.st = null;
  await send(chat, "✅ Saved.");
  return showEditItem({ chat, u }, kind, k);
}
async function onCmd(ctx, cmd, args) {
  const u = ctx.u, chat = ctx.chat;
  switch (cmd) {
    case "/start": case "/menu": return showMenu(ctx);
    case "/shop": return showShop(ctx);
    case "/cart": return showCart(ctx, u);
    case "/wallet": return showWallet(ctx, u);
    case "/orders": return showOrders(ctx, u);
    case "/help": return showHelp(ctx);
    case "/ticket": return startTicket(ctx, u);
    case "/news": return showNews(ctx);
    case "/vouch":
      if (!(u.vq && u.vq.length)) return send(chat, M("vouch_none"));
      return ask(ctx, M("vouch_ask", { order: u.vq[0] }), { a: "vch", n: u.vq[0] });
    case "/cancel": return send(chat, M("cancelled"), BACK());
  }
  if (!isAdmin(u.id)) return send(chat, M("use_menu"));
  switch (cmd) {
    case "/owner": if (!isOwner(u.id)) return send(chat, "That command is only for the owner."); return showAdmin(ctx);
    case "/admin": return showAdmin(ctx);
    case "/settings": if (!isOwner(u.id)) return send(chat, "Only the owner can open settings."); return showSettings(ctx);
    case "/pending": if (need(ctx, "orders")) return showPending(ctx); return;
    case "/users": if (need(ctx, "users")) return showUsers(ctx); return;
    case "/tickets": if (need(ctx, "tickets")) return showTickets(chat); return;
    case "/history": if (isOwner(u.id)) return showHistoryMenu(ctx); return send(chat, "Only the owner can see order history.");
    case "/void": {
      if (!isOwner(u.id)) return send(chat, "Only the owner can void orders.");
      const n = Number(args[0]);
      if (!n) return send(chat, "Usage: /void <order number>");
      return showVoidConfirm(ctx, n);
    }
    case "/sales": if (isOwner(u.id)) return showSales(ctx); return send(chat, "Only the owner can see sales.");
    case "/announce": if (need(ctx, "announce")) return ask(ctx, "📣 Send the announcement now. You can use text, photo, video, or Premium emoji.", { a: "ann" }); return;
    case "/emojitest": return ask(ctx, "😀 Send me a message with a Premium emoji and I'll try to send it back.", { a: "et" });
    case "/warn": case "/unwarn": case "/ban": case "/unban": case "/addfunds": case "/balance": case "/user": {
      if (!need(ctx, "users")) return;
      const t = await findUser(args[0]);
      if (!t) return send(chat, "Usage: " + cmd + " <@username or id>" + (cmd === "/addfunds" ? " <amount>" : "") + "\nThe person must have started the bot.");
      if (cmd === "/warn") { await warnUser(t); return send(chat, "⚠️ " + who(t) + " now has warning " + t.warn + (t.banned ? " (banned)." : ".")); }
      if (cmd === "/unwarn") { await warnUser(t, Math.max(0, t.warn - 1)); return send(chat, "✅ " + who(t) + " now has warning " + t.warn + "."); }
      if (cmd === "/ban") { await warnUser(t, 3); return send(chat, "🚫 " + who(t) + " is banned."); }
      if (cmd === "/unban") { for (const nm of t.numbers) await put("wn:" + nm, 0); t.warn = 0; t.banned = false; await saveU(t); return send(chat, "✅ " + who(t) + " can order again (warnings cleared)."); }
      if (cmd === "/addfunds") {
        const a = Math.round(Number(args[1]) * 100);
        if (!isFinite(a) || !a) return send(chat, "Usage: /addfunds <@username or id> <amount> (use a minus sign to deduct)");
        t.bal += a; addLedger(t, "adj", a, "Adjusted by admin"); await saveU(t);
        await send(t.id, M(a > 0 ? "funds_added" : "funds_adjusted", { amount: fmt(a), balance: fmt(t.bal) }, t));
        return send(chat, "✅ " + who(t) + " balance: " + fmt(t.bal));
      }
      return send(chat, userInfo(t));
    }
    case "/warnings": {
      if (!need(ctx, "users")) return;
      const us = (await Promise.all((await get("uidx", [])).map((id) => get("u:" + id)))).filter((x) => x && x.warn > 0);
      return send(chat, us.length ? "⚠️ Users with warnings:\n\n" + us.map((x) => who(x) + " (id " + x.id + ") — " + x.warn + (x.banned ? " BANNED" : "")).join("\n") : "No users have warnings.");
    }
  }
  return send(chat, isOwner(u.id) ? "Unknown command. Try /owner." : "Unknown command. Try /admin.");
}
async function showPending(ctx) {
  const os = (await Promise.all((await get("opend", [])).slice(-10).map((n) => get("o:" + n)))).filter((o) => o && o.status === "pending" && canHandle(ctx.u.id, "orders", o.to || "owner"));
  if (!os.length) return send(ctx.chat, "✅ No pending orders.");
  for (const o of os) await alertOrder(o, ctx.chat);
}
async function showSales(ctx) {
  const st = await get("stats", { days: {}, count: 0, total: 0, comm: 0 });
  const days = Object.keys(st.days).sort().slice(-7).reverse();
  const today = phDay(), wk = days.reduce((a, d) => a + st.days[d], 0);
  return send(ctx.chat, "📊 Sales\n\nToday: " + fmt(st.days[today] || 0) + "\nLast 7 days: " + fmt(wk) + "\nAll time: " + fmt(st.total) + " (" + st.count + " orders)\nSeller commission (admin mode): " + fmt(st.comm || 0) + "\n\n" + (days.map((d) => d + "  " + fmt(st.days[d])).join("\n") || "No sales yet."));
}

const cap1 = (s) => String(s)[0].toUpperCase() + String(s).slice(1);
function histTable({ title, sub, orders, user, note, totals }) {
  const tot = totals || orders, del = tot.filter((o) => o.status === "delivered");
  const qty = (o) => o.items.reduce((a, i) => a + i.qty, 0);
  const row = (o) => [phStamp(o.ts).slice(5), "#" + o.n, ...(user ? [o.who] : []), o.items[0].name + (o.items.length > 1 ? " +" + (o.items.length - 1) : ""), String(qty(o)), fmt(o.total), cap1(o.status)];
  const cols = user
    ? [{ h: "Date", w: 11 }, { h: "Order", w: 5 }, { h: "Username", w: 18 }, { h: "Item", w: 20 }, { h: "Qty", w: 3, r: 1 }, { h: "Total", w: 9, r: 1 }, { h: "Status", w: 9 }]
    : [{ h: "Date", w: 11 }, { h: "Order", w: 5 }, { h: "Item", w: 20 }, { h: "Qty", w: 3, r: 1 }, { h: "Total", w: 9, r: 1 }, { h: "Status", w: 9 }];
  const sums = [String(del.reduce((a, o) => a + qty(o), 0)), fmt(del.reduce((a, o) => a + o.total, 0)), del.length + " done"];
  const foot = totals === null ? null : user ? ["TOTAL", "", "", "", ...sums] : ["TOTAL", "", "", ...sums];
  return { title, tag: M("receipt_subtitle", {}, null).text, sub, cols, rows: orders.map(row), foot, note };
}
async function loadOrders(limit = 300) {
  const ns = [];
  for (let n = CFG.n; n >= Math.max(1, CFG.n - limit + 1); n--) ns.push(n);
  const out = [];
  for (let i = 0; i < ns.length; i += 40) out.push(...(await Promise.all(ns.slice(i, i + 40).map((n) => get("o:" + n)))));
  return out.filter(Boolean);
}
const FLT = { today: "Today", "7d": "Last 7 days", month: "This month", all: "All time" };
const inRange = (o, f) => f === "all" || (f === "today" ? phDay(o.ts) === phDay() : f === "7d" ? o.ts >= now() - 7 * 864e5 : phDay(o.ts).slice(0, 7) === phDay().slice(0, 7));
const reportOrders = async (f) => (await loadOrders()).filter((o) => o.status !== "void" && o.status !== "cancelled" && inRange(o, f));
async function showHistoryMenu(ctx) {
  return scr(ctx, "🧾 Order history\n\nPick a period. You'll get an Excel-style image, and you can also download a CSV file.", [[b("Today", "hf:today"), b("Last 7 days", "hf:7d")], [b("This month", "hf:month"), b("All time", "hf:all")], [b("⬅ Panel", "x")]]);
}
async function ownerHistory(ctx, f) {
  const os = (await reportOrders(f)).sort((a, b2) => b2.ts - a.ts);
  if (!os.length) return send(ctx.chat, "No orders for " + FLT[f] + ".", [[b("⬅ History", "ho")]]);
  const per = 30, pages = Math.ceil(os.length / per);
  for (let p = 0; p < pages; p++) {
    const spec = histTable({ title: CFG.name + " ORDERS", sub: FLT[f] + " | " + os.length + " orders" + (pages > 1 ? " | page " + (p + 1) + "/" + pages : ""), orders: os.slice(p * per, p * per + per), user: true, note: "Void and cancelled orders are not shown. Totals count delivered orders only.", totals: p === pages - 1 ? os : null });
    await sendPng(ctx.chat, tablePng(spec), "🧾 " + FLT[f] + (pages > 1 ? " (" + (p + 1) + "/" + pages + ")" : ""));
  }
  return send(ctx.chat, "Want it as a spreadsheet?", [[b("📄 Download CSV (Excel)", "hc:" + f)], [b("⬅ History", "ho")]]);
}
async function ownerCsv(ctx, f) {
  const os = (await reportOrders(f)).sort((a, b2) => a.ts - b2.ts);
  const q = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
  const lines = [["Date", "Time", "Order", "Username", "User ID", "Items", "Qty", "Total", "Status", "Payment", "Received by", "Commission"].map(q).join(",")];
  for (const o of os) {
    const st = phStamp(o.ts).split(" ");
    lines.push([st[0], st[1], o.n, o.who, o.uid, o.items.map((i) => i.name + " x" + i.qty).join("; "), o.items.reduce((a, i) => a + i.qty, 0), (o.total / 100).toFixed(2), o.status, o.method, o.to === "seller" ? "Admin" : "Owner", ((o.comm || 0) / 100).toFixed(2)].map(q).join(","));
  }
  return sendDoc(ctx.chat, "orders-" + f + "-" + phDay() + ".csv", lines.join("\r\n"), "📄 " + FLT[f] + " • " + os.length + " orders");
}

async function showVoidList(ctx) {
  const os = (await loadOrders(30)).filter((o) => o.status !== "void").sort((a, b2) => b2.n - a.n).slice(0, 10);
  if (!os.length) return scr(ctx, "🗑 Void orders\n\nThere are no orders to void.", [[b("⬅ Panel", "x")]]);
  const rows = os.map((o) => [b("#" + o.n + " • " + o.who + " • " + fmt(o.total) + " • " + o.status, "xvo:" + o.n)]);
  rows.push([b("⬅ Panel", "x")]);
  return scr(ctx, "🗑 Void orders\n\nPick the order to void, for example a test order. For older orders use /void <number>.", rows);
}
async function showVoidConfirm(ctx, n) {
  const o = await get("o:" + n);
  if (!o || o.status === "void") return send(ctx.chat, "Order not found, or it is already void.");
  const rows = [[b("🗑 Void", "xvy:" + n + ":0")]];
  if (o.items.some((i) => i.type === "stock" && i.lines && i.lines.length)) rows.push([b("🗑 Void and return items to stock", "xvy:" + n + ":1")]);
  rows.push([b("Cancel", "xv")]);
  return scr(ctx, "Void order #" + n + "?\n\n" + orderText(o) + "\nStatus: " + o.status + "\n\nIt will be removed from sales, history, the customer's totals and vouch reminders. " + (o.method === "Wallet" && ["paid", "delivered"].includes(o.status) ? "The wallet payment will be refunded. " : "") + "The customer is not notified.", rows);
}
async function voidOrder(o, restock, by) {
  const was = o.status, delivered = was === "delivered";
  const cu = await getU(o.uid);
  if (delivered) {
    const st = await get("stats", { days: {}, count: 0, total: 0, comm: 0 });
    const d = phDay(o.done || o.ts);
    st.days[d] = Math.max(0, (st.days[d] || 0) - o.total); st.count = Math.max(0, st.count - 1); st.total = Math.max(0, st.total - o.total); st.comm = Math.max(0, (st.comm || 0) - (o.comm || 0));
    await put("stats", st);
  }
  if (cu) {
    if (delivered) { cu.orders = Math.max(0, (cu.orders || 0) - 1); cu.spent = Math.max(0, (cu.spent || 0) - o.total); }
    cu.vq = (cu.vq || []).filter((x) => x !== o.n);
    if (o.method === "Wallet" && ["paid", "delivered"].includes(was)) { cu.bal += o.total; addLedger(cu, "adj", o.total, "Void refund #" + o.n); }
    await saveU(cu);
  }
  if (restock) {
    for (const it of o.items) {
      if (it.type !== "stock" || !it.lines || !it.lines.length) continue;
      const p = await prod(it.pid);
      if (p) { try { p.stock.unshift(...it.lines.map(enc)); p.sold = Math.max(0, (p.sold || 0) - it.qty); await put("p:" + p.id, p); } catch (e) { /* no STOCK_KEY */ } }
    }
  }
  await dropFrom("vouchq", o.n); await dropFrom("opend", o.n);
  o.status = "void"; o.voidAt = now(); o.voidBy = by; o.vouch = { state: "void" };
  await put("o:" + o.n, o);
}

async function loadUsers() {
  const ids = await get("uidx", []), out = [];
  for (let i = 0; i < ids.length; i += 40) out.push(...(await Promise.all(ids.slice(i, i + 40).map((id) => get("u:" + id)))));
  return out.filter(Boolean).sort((a, b2) => (b2.last || 0) - (a.last || 0));
}
const userLine = (x) => who(x) + " • id " + x.id + "\nJoined " + phDay(x.joined) + " • Last active " + (x.last ? phStamp(x.last) : "-") + "\nOrders " + (x.orders || 0) + " • Spent " + fmt(x.spent || 0) + " • Balance " + fmt(x.bal) + (x.warn ? " • Warnings " + x.warn : "") + (x.banned ? " • BANNED" : "");
async function showUsers(ctx, page = 0, query = "") {
  const all = await loadUsers(), today = phDay(), q = query.toLowerCase();
  const list = query ? all.filter((x) => (x.un || "").toLowerCase().includes(q) || (x.name || "").toLowerCase().includes(q) || x.id.includes(q)) : all;
  const per = 8, pages = Math.max(1, Math.ceil(list.length / per));
  page = Math.min(Math.max(0, page), pages - 1);
  const part = list.slice(page * per, page * per + per);
  const head = query ? "🔎 Results for " + query + ": " + list.length : "👥 Users\nTotal: " + all.length + " • New today: " + all.filter((x) => phDay(x.joined) === today).length + " • Active today: " + all.filter((x) => x.last && phDay(x.last) === today).length + " • Banned: " + all.filter((x) => x.banned).length + "\nPage " + (page + 1) + "/" + pages;
  const body = part.length ? part.map((x, i) => (page * per + i + 1) + ". " + userLine(x)).join("\n\n") : "No users found.";
  const nav = [];
  if (!query) { if (page > 0) nav.push(b("⬅ Prev", "ul:" + (page - 1))); if (page < pages - 1) nav.push(b("Next ➡", "ul:" + (page + 1))); }
  const rows = []; if (nav.length) rows.push(nav);
  rows.push([b("🔎 Search", "uq"), b("⬅ Panel", "x")]);
  return scr(ctx, head + "\n\n" + body + "\n\nDetails: /user <@name|id>", rows);
}
async function showSellerFunds(ctx) {
  const tps = (await Promise.all((await get("tpall", [])).map((id) => get("tp:" + id)))).filter((t) => t && t.to === "seller" && t.status === "approved");
  const last = tps.slice(-10).reverse().map((t) => phStamp(t.ts).slice(5) + " • " + t.who + " • " + fmt(t.amt) + " • " + (t.m || "-")).join("\n");
  return scr(ctx, "🧑‍💼 Funds added in Admin mode\n\nApproved top-ups: " + tps.length + "\nTotal: " + fmt(tps.reduce((a, t) => a + t.amt, 0)) + (last ? "\n\nLatest:\n" + last : ""), [[b("⬅ Panel", "x")]]);
}
async function showSellerSetup(ctx) {
  const sv = CFG.seller ? await get("u:" + CFG.seller) : null;
  const rows = [[b("💲 Seller prices", "qp")], [b("💳 Seller payment details", "qd")], [b("🏦 Seller top-up methods", "qm")], [b("👮 Choose the seller (Admins)", "sa")], [b("⬅ Settings", "s")]];
  return scr(ctx, "🧑‍💼 Seller setup\n\nSeller: " + (sv ? who(sv) : CFG.seller || "not set") + "\nMode: " + (CFG.mode === "admin" ? "Admin (customers see her prices and payment details)" : "Owner") + "\nSeller payment details: " + (CFG.spay ? "set" : "NOT SET") + "\nSeller top-up methods: " + CFG.stm.map((x) => x.name + (x.info ? " ✅" : " ⚠️")).join(", ") + "\n\nOpen Admins, pick an admin, and tap Make seller. Then switch modes from the owner panel.", rows);
}
async function showSellerPrices(ctx) {
  const ps = await allProds();
  const rows = ps.map((p) => [b(clip(p.name, 24) + " — " + fmt(eff(p)) + " (min " + fmt(p.price) + ")", "qpp:" + p.id)]);
  rows.push([b("⬅ Panel", "x")]);
  return scr(ctx, "💲 Set prices\n\nCustomers see these prices while Admin mode is ON. Each price must be at least the minimum shown.", rows);
}

const TKCH = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const tkNew = () => "T-" + Array.from(crypto.randomBytes(6)).map((x) => TKCH[x % TKCH.length]).join("");
const staffName = (f) => (f.username ? "@" + f.username : f.first_name || "staff");
function parseTicket(text) {
  const g = (re) => { const m = text.match(re); return m ? m[1].trim() : ""; };
  const r = text.match(/REASON\s*FOR\s*SUBMITTING\s*:\s*([\s\S]*)$/i);
  return { no: g(/TICKET\s*NUMBER\s*#?\s*:\s*([A-Za-z0-9-]+)/i), un: g(/USERNAME\s*:\s*(\S+)/i), id: g(/\bID\s*:\s*(\d+)/i), reason: r ? r[1].trim() : "" };
}
async function startTicket(ctx, u) {
  const chat = ctx.chat;
  if (!CFG.sg) return send(chat, M("tk_off"), BACK());
  if (u.tk) {
    const t = await get("tk:" + u.tk);
    if (t && t.status === "open") return send(chat, M("tk_open", { ticket: t.id }), BACK());
    u.tk = null;
  }
  const id = tkNew();
  const body = "TICKET NUMBER#: " + id + "\nUSERNAME: " + (u.un || "none") + "\nID: " + u.id + "\nREASON FOR SUBMITTING: ";
  u.st = { a: "tk", id };
  const form = M("tk_form", { ticket: id }), head = form.text + "\n\n";
  return send(chat, head + body, [[B("cancel", "cx")]], [...form.ent, { type: "code", offset: head.length, length: body.length }]);
}
async function submitTicket(ctx, m, id, reason) {
  const u = ctx.u, lastN = (u.oh || []).slice(-1)[0];
  const t = { id, uid: u.id, who: who(u), reason: reason.slice(0, 1000), ts: now(), last: now(), status: "open", card: 0 };
  const pp = await T("getUserProfilePhotos", { user_id: Number(u.id), limit: 1 });
  if (pp.ok && pp.result && pp.result.total_count > 0) {
    const ph = pp.result.photos[0];
    const r0 = await T("sendPhoto", { chat_id: CFG.sg, photo: ph[ph.length - 1].file_id, caption: "Profile photo: " + who(u) });
    if (r0.ok) await put("tkm:" + r0.result.message_id, id);
  }
  const nm = u.name || who(u), head = "🎫 Ticket " + id + "\n👤 ";
  const text = (head + nm + "\nUsername: " + (u.un || "none") + "\nID: " + u.id + "\nLast order: " + (lastN ? "#" + lastN : "none") + " • Warnings: " + u.warn + " • Wallet: " + fmt(u.bal) + "\n\nReason:\n" + t.reason + "\n\n↩️ Reply to this message to answer the customer.").slice(0, 4096);
  const base = { chat_id: CFG.sg, text, ...rm([[b("✅ Solved", "ks:" + id)]]) };
  let r = await T("sendMessage", { ...base, entities: [{ type: "text_mention", offset: head.length, length: nm.length, user: { id: Number(u.id) } }] });
  if (!r.ok) r = await T("sendMessage", base);
  if (!r.ok) { u.st = null; return send(ctx.chat, M("tk_fail"), BACK()); }
  t.card = r.result.message_id;
  await put("tkm:" + t.card, id); await put("tk:" + id, t);
  const open = await get("tkopen", []); open.push(id); await put("tkopen", open);
  u.tk = id; u.st = null;
  if (m.photo) { const r2 = await T("copyMessage", { chat_id: CFG.sg, from_chat_id: m.chat.id, message_id: m.message_id, reply_to_message_id: t.card, allow_sending_without_reply: true }); if (r2.ok) await put("tkm:" + r2.result.message_id, id); }
  return send(ctx.chat, M("tk_done", { ticket: id }), BACK());
}
async function relayToGroup(ctx, m, t) {
  const r = await T("copyMessage", { chat_id: CFG.sg, from_chat_id: m.chat.id, message_id: m.message_id, reply_to_message_id: t.card, allow_sending_without_reply: true });
  if (!r.ok) return send(ctx.chat, M("tk_relay_fail"));
  await put("tkm:" + r.result.message_id, t.id);
  t.last = now(); await put("tk:" + t.id, t);
}
async function markSolved(t, by) {
  t.status = "solved"; t.solved = now(); t.by = by;
  await put("tk:" + t.id, t); await dropFrom("tkopen", t.id);
  const cu = await getU(t.uid);
  if (cu && cu.tk === t.id) { cu.tk = null; await saveU(cu); }
  await send(t.uid, M("tk_solved", { ticket: t.id }, cu), BACK());
  if (CFG.sg) await T("sendMessage", { chat_id: CFG.sg, text: "✅ Ticket " + t.id + " solved" + (by === "auto" ? " automatically (no messages for 1 hour)." : " by " + by + "."), reply_to_message_id: t.card, allow_sending_without_reply: true });
}
async function showTickets(chat) {
  const open = (await Promise.all((await get("tkopen", [])).map((id) => get("tk:" + id)))).filter((t) => t && t.status === "open");
  if (!open.length) return send(chat, "✅ No open tickets.");
  return send(chat, "🎫 Open tickets (" + open.length + ")\n\n" + open.map((t) => t.id + " • " + t.who + " • opened " + Math.round((now() - t.ts) / 60000) + " min ago • last message " + Math.round((now() - t.last) / 60000) + " min ago").join("\n"));
}
async function onGroup(m) {
  const text = (m.text || "").trim(), chat = m.chat.id, fid = String(m.from.id);
  const cmd = text.startsWith("/") ? text.split(/\s+/)[0].split("@")[0].toLowerCase() : "";
  if (cmd === "/setsupport") {
    if (!isOwner(fid)) return;
    CFG.sg = String(chat); await saveCfg();
    return send(chat, "✅ This group is now the support group. New tickets will appear here. Reply to a ticket message to answer the customer, and send /solved to close it.");
  }
  if (String(chat) !== CFG.sg) return;
  if (!(isOwner(fid) || can(fid, "tickets"))) return;
  if (cmd === "/tickets") return showTickets(chat);
  let t = null;
  const rt = m.reply_to_message;
  if (rt) { const tid = await get("tkm:" + rt.message_id); if (tid) t = await get("tk:" + tid); }
  if (cmd === "/solved") {
    const arg = text.split(/\s+/)[1];
    if (!t && arg) t = await get("tk:" + arg.toUpperCase());
    if (!t) return send(chat, "Reply to a ticket message with /solved, or send /solved T-XXXXXX.");
    if (t.status !== "open") return send(chat, "That ticket is already solved.");
    return markSolved(t, staffName(m.from));
  }
  if (cmd || !t) return;
  if (t.status !== "open") return T("sendMessage", { chat_id: chat, text: "Ticket " + t.id + " is already solved. The customer can submit a new ticket.", reply_to_message_id: m.message_id });
  const head = M("tk_reply", { ticket: t.id }, await getU(t.uid)), pre = head.text + "\n";
  if (m.text) await send(t.uid, pre + m.text, null, [...head.ent, ...shift(m.entities, pre.length)]);
  else { await send(t.uid, head); await T("copyMessage", { chat_id: t.uid, from_chat_id: m.chat.id, message_id: m.message_id }); }
  t.last = now(); await put("tk:" + t.id, t);
}
async function showNews(ctx) {
  const a = (await get("anns", [])).slice(-3).reverse();
  if (!a.length) return scr(ctx, M("news_none"), BACK());
  await send(ctx.chat, M("news_head"));
  for (const x of a) { await send(ctx.chat, M("news_date", { date: phDay(x.t) })); await sendC(ctx.chat, x.c); }
  return send(ctx.chat, M("news_end"), BACK());
}
async function onInput(ctx, m) {
  const u = ctx.u, st = u.st, chat = ctx.chat, text = (m.text || "").trim();
  const done = (t) => { u.st = null; return send(chat, t); };
  switch (st.a) {
    case "pf": return proofStep(ctx, m);
    case "edt": if (!isOwner(u.id)) break; return saveEdit(ctx, m);
    case "tu_amt": {
      const a = toC(text);
      if (!a || a < CFG.topmin) return send(chat, M("topup_min", { min: fmt(CFG.topmin) }), [[B("cancel", "cx")]]);
      const ms = tmList().filter((x) => x.info);
      if (!ms.length) { u.st = null; return send(chat, M("topup_off"), BACK()); }
      u.st = { a: "tu_m", amt: a };
      return send(chat, M("topup_how", { amount: fmt(a) }), [...ms.map((x) => [B("method", "tm:" + x.id, { method: x.name })]), [B("cancel", "cx")]]);
    }
    case "vch": return submitVouch(ctx, m, st.n);
    case "ann": {
      if (!can(u.id, "announce")) return;
      const c = extract(m); if (!c) return send(chat, "Please send text, a photo, or a video.");
      await put("ann:" + u.id, c); u.st = null;
      const n = (await get("uidx", [])).length;
      await send(chat, "Preview:");
      await sendC(chat, c);
      return send(chat, "Send this to " + n + " users?", [[b("📣 Send now", "anx"), b("❌ Cancel", "cx")]]);
    }
    case "et": {
      u.st = null;
      const r = await T("sendMessage", { chat_id: chat, text: m.text || "(no text)", entities: m.entities || [] });
      if (r.ok) return send(chat, hasCE(m.entities) ? "✅ Premium emoji were sent successfully. Your bot can use them." : "Sent. That message had no Premium emoji, so nothing was tested.");
      return send(chat, "❌ Telegram refused it: " + (r.description || "unknown error") + "\n\nYour bot probably can't send Premium emoji yet, so normal emoji will be used instead.");
    }
    case "set": {
      if (!isOwner(u.id)) return;
      const k = st.k;
      if (k.startsWith("tm:")) {
        const mth = CFG.tm.find((x) => x.id === k.slice(3)), c = extract(m);
        if (!mth) return done("Method not found.");
        if (!c || !["text", "photo", "video", "animation"].includes(c.t)) return send(chat, "Please send text or a QR photo.");
        mth.info = c; await saveCfg(); u.st = null;
        await send(chat, "✅ Saved. Here is how customers will see it:"); await sendC(chat, c); return showTopupMethods(ctx);
      }
      if (["welcome", "pay", "help"].includes(k)) {
        const c = extract(m); if (!c || !["text", "photo", "video", "animation"].includes(c.t)) return send(chat, "Please send text, a photo, or a video.");
        CFG[k] = c; await saveCfg(); u.st = null;
        await send(chat, "✅ Saved. Here is how it looks:"); await sendC(chat, c); return showSettings(ctx);
      }
      if (k === "name") { if (!text) return; CFG.name = text.slice(0, 40); }
      else if (k === "cur") { if (!text) return; CFG.cur = text.slice(0, 4); }
      else if (k === "fee") {
        const p = text.split(/[\s,]+/); const pct = Number(p[0]), mn = p[1] ? toC(p[1]) : 0;
        if (!isFinite(pct) || pct < 0 || pct > 100) return send(chat, "Send the percentage, and optionally a minimum fee. Example: 10 5");
        CFG.pct = pct; CFG.min = mn;
      } else if (k === "topmin") { const a = toC(text); if (!a) return send(chat, "Send an amount, for example 20."); CFG.topmin = a; }
      else if (k === "vouch") {
        const id = m.forward_from_chat ? String(m.forward_from_chat.id) : text;
        if (!/^(-?\d+|@\w+)$/.test(id)) return send(chat, "Send the channel @username or numeric ID, or forward any post from the channel.");
        CFG.vouch = id;
      }
      await saveCfg(); u.st = null; await send(chat, "✅ Saved."); return showSettings(ctx);
    }
    case "tmadd": {
      if (!isOwner(u.id) || !text) return;
      CFG.tm.push({ id: rid(), name: text.slice(0, 30), info: null }); await saveCfg(); u.st = null;
      return showTopupMethods(ctx);
    }
    case "adm": {
      if (!isOwner(u.id)) return;
      const t = /^\d+$/.test(text) ? { id: text } : await findUser(text.startsWith("@") ? text : "@" + text);
      if (!t) return send(chat, "I couldn't find that username. They need to open this bot and send /start first. You can also send their numeric ID.", [[b("❌ Cancel", "cx")]]);
      const aid = String(t.id);
      if (isOwner(aid)) return send(chat, "That account is already an owner.", [[b("❌ Cancel", "cx")]]);
      CFG.admins[aid] = { perms: ["orders", "topups"] }; await saveCfg(); u.st = null;
      await setCmds(aid, [["admin", "Admin panel"]]);
      await send(aid, "👮 You were added as an admin. Send /admin to open your panel.");
      await send(chat, "✅ Admin added. They can confirm or reject orders and approve top-ups. Adjust their permissions below.");
      return showAdminDetail(ctx, aid);
    }
        case "cat": {
      if (!can(u.id, "products") || !text) return;
      const cs = await get("cats", []);
      if (st.id) { const c = cs.find((x) => x.id === st.id); if (c) c.name = clip(text, 40); } else cs.push({ id: rid(), name: clip(text, 40) });
      await put("cats", cs); u.st = null; return showCatalog(ctx);
    }
    case "tk": {
          const raw = (m.text || m.caption || "").trim(), p = parseTicket(raw), errs = [];
          if (!p.no || p.no.toUpperCase() !== st.id) errs.push(M("tk_e_no", { value: st.id }));
          if (p.un.toLowerCase() !== (u.un || "none").toLowerCase()) errs.push(M("tk_e_user", { value: u.un || "none" }));
          if (p.id !== u.id) errs.push(M("tk_e_id", { value: u.id }));
          if (p.reason.length < 10) errs.push(M("tk_e_reason"));
          if (errs.length) {
            const joined = errs.reduce((a, x) => { const gap = a.text ? ", " : ""; a.ent.push(...shift(x.ent, a.text.length + gap.length)); a.text += gap + x.text; return a; }, { text: "", ent: [] });
            return send(chat, M("tk_bad", { problems: joined }), [[B("cancel", "cx")]]);
          }
          return submitTicket(ctx, m, st.id, p.reason);
        }
        case "uq": { if (!can(u.id, "users") || !text) return; u.st = null; return showUsers(ctx, 0, text); }
        case "qprice": {
          if (!sellerTools(u.id) || (!isOwner(u.id) && CFG.mode !== "admin")) return done("Admin mode is off right now.");
          const p = await prod(st.pid); if (!p) return done("Product not found.");
          const a = toC(text);
          if (!a || a < p.price) return send(chat, "Send a price of at least " + fmt(p.price) + ".", [[b("❌ Cancel", "cx")]]);
          p.aprice = a; await put("p:" + p.id, p); u.st = null;
          await send(chat, "✅ Price saved: " + fmt(a) + " (commission " + fmt(a - p.price) + " per item).");
          return showSellerPrices(ctx);
        }
        case "sset": {
          if (!sellerTools(u.id)) return;
          const k = st.k, c = extract(m);
          if (!c || !["text", "photo", "video", "animation"].includes(c.t)) return send(chat, "Please send text or a QR photo.");
          if (k === "spay") { CFG.spay = c; await saveCfg(); u.st = null; await send(chat, "✅ Saved. Here is how customers will see it:"); await sendC(chat, c); return showAdmin(ctx); }
          const mth = CFG.stm.find((x) => x.id === k.slice(3));
          if (!mth) return done("Method not found.");
          mth.info = c; await saveCfg(); u.st = null;
          await send(chat, "✅ Saved. Here is how customers will see it:"); await sendC(chat, c); return showTopupMethods(ctx, "s");
        }
        case "stmadd": {
          if (!sellerTools(u.id) || !text) return;
          CFG.stm.push({ id: rid(), name: text.slice(0, 30), info: null }); await saveCfg(); u.st = null;
          return showTopupMethods(ctx, "s");
        }
        case "np": return wizard(ctx, m);
    case "pe": {
      if (!can(u.id, "products")) return;
      const p = await prod(st.pid); if (!p) return done("Product not found.");
      if (st.f === "name") { if (!text) return; p.name = clip(text, 60); }
      else if (st.f === "desc") { if (!text) return; p.desc = text.slice(0, 900); p.descE = (m.entities || []).filter((e) => e.offset + e.length <= p.desc.length); }
      else if (st.f === "aprice") { if (!isOwner(u.id)) return; const a = toC(text); if (!a || a < p.price) return send(chat, "Send a price that is at least the base price (" + fmt(p.price) + ")."); p.aprice = a; }
          else if (st.f === "price") { const a = toC(text); if (!a) return send(chat, "Send a price, for example 55."); p.price = a; }
      else if (st.f === "media") { const c = extract(m); if (!isMedia(c)) return send(chat, "Please send a photo or video."); p.media = { t: c.t, f: c.f }; }
      else if (st.f === "content") { const c = extract(m); if (!c) return send(chat, "Send the content customers should receive."); p.content = c; }
      await put("p:" + p.id, p); u.st = null; return showProdAdmin(ctx, p.id);
    }
    case "stk": {
      if (!can(u.id, "stock")) return;
      if (!process.env.STOCK_KEY) return done("⚠️ STOCK_KEY is missing in Netlify. Add it first.");
      const p = await prod(st.pid); if (!p) return done("Product not found.");
      const lines = text.split("\n").map((x) => x.trim()).filter(Boolean);
      if (!lines.length) return send(chat, "Send the items, one per line.");
      p.stock.push(...lines.map(enc)); await put("p:" + p.id, p);
      return send(chat, "✅ Added " + lines.length + ". Stock is now " + p.stock.length + ".\nSend more, or tap Done.", [[b("✅ Done", "xa:" + p.id)]]);
    }
  }
  u.st = null;
}
async function wizard(ctx, m) {
  const u = ctx.u, st = u.st, d = st.d, chat = ctx.chat, text = (m.text || "").trim();
  if (st.s === "name") { if (!text) return; d.name = clip(text, 60); st.s = "desc"; return send(chat, "Send the description (Premium emoji are fine), or skip.", [[b("⏭ Skip", "sk")], [b("❌ Cancel", "cx")]]); }
  if (st.s === "desc") { if (!text) return; d.desc = text.slice(0, 900); d.descE = (m.entities || []).filter((e) => e.offset + e.length <= d.desc.length); st.s = "price"; return send(chat, "Send the price, for example 55.", [[b("❌ Cancel", "cx")]]); }
  if (st.s === "price") {
    const a = toC(text); if (!a) return send(chat, "Send a price, for example 55.");
    d.price = a; st.s = "type";
    return send(chat, "How is this product delivered?\n\n• Stock item: each purchase sends one item from your stock\n• Instant: sends the same message or file every time\n• Manual: you deliver it yourself and tap a button", [[b("📦 Stock item", "nt:stock")], [b("⚡ Instant", "nt:instant")], [b("🤝 Manual", "nt:manual")], [b("❌ Cancel", "cx")]]);
  }
  if (st.s === "media") {
    const c = extract(m); if (!isMedia(c)) return send(chat, "Please send a photo or video, or skip.", [[b("⏭ Skip", "sk")]]);
    d.media = { t: c.t, f: c.f }; return afterMedia(ctx);
  }
  if (st.s === "content") {
    const c = extract(m); if (!c) return send(chat, "Send the content customers should receive.");
    d.content = c; return createProduct(ctx);
  }
}
async function afterMedia(ctx) {
  const st = ctx.u.st;
  if (st.d.type === "instant") { st.s = "content"; return send(ctx.chat, "🎁 Now send the content customers receive after buying (text, file, photo, link...).", [[b("❌ Cancel", "cx")]]); }
  return createProduct(ctx);
}
async function createProduct(ctx) {
  const u = ctx.u, d = u.st.d, id = rid();
  const p = { id, cat: d.cat, name: d.name, desc: d.desc || "", descE: d.descE || [], price: d.price, type: d.type, media: d.media || null, content: d.content || null, stock: [], hidden: false, sold: 0 };
  await put("p:" + id, p);
  const idx = await get("pidx", []); idx.push(id); await put("pidx", idx);
  u.st = null;
  await send(ctx.chat, "✅ Product created." + (p.type === "stock" ? " Tap Add stock to load items." : ""));
  return showProdAdmin(ctx, id);
}

async function route(ctx, q, u) {
  const chat = ctx.chat;
  if (u.banned && !isOwner(u.id)) { ctx.toast = M("t_notallowed").text; return; }
  const [c, a, a2] = q.data.split(":");
  switch (c) {
    case "nop": return;
    case "mn": u.st = null; return showMenu(ctx);
    case "cx": u.st = null; await send(chat, M("cancelled"), BACK()); return;
    case "sh": return showShop(ctx);
    case "sc": return showCat(ctx, a);
    case "pv": return showProduct(ctx, a);
    case "hp": return showHelp(ctx);
        case "nw": return showNews(ctx);
        case "tk": return startTicket(ctx, u);
    case "cart": return showCart(ctx, u);
    case "ad": case "bn": {
      const p = await prod(a);
      if (!p || p.hidden) { ctx.toast = M("t_unavailable").text; return; }
      if (c === "bn") return checkout(ctx, u, { [p.id]: 1 }, false);
      const have = u.cart[p.id] || 0;
      if (left(p) < have + 1) { ctx.toast = M("t_nostock").text; return; }
      u.cart[p.id] = have + 1; ctx.toast = M("t_added").text;
      return send(chat, M("added", { product: p.name }), [[B("view_cart", "cart"), B("keep", "sh")]]);
    }
    case "c+": case "c-": {
      const p = await prod(a); if (!p) return;
      const n = (u.cart[a] || 0) + (c === "c+" ? 1 : -1);
      if (n > left(p)) { ctx.toast = M("t_nostock").text; return; }
      if (n <= 0) delete u.cart[a]; else u.cart[a] = n;
      return showCart(ctx, u);
    }
    case "cc": u.cart = {}; return showCart(ctx, u);
    case "co": return checkout(ctx, u, u.cart, true);
    case "pw": return payWallet(ctx, u);
    case "pm": {
      if (!u.co) { ctx.toast = M("t_reopen").text; return; }
      u.st = { a: "pf", k: "order", s: "num" };
      await send(chat, M("pay_manual", { total: fmt(u.co.total) }));
      await payInfo(chat);
      return send(chat, M("pay_after"), [[B("cancel", "cx")]]);
    }
    case "wl": return showWallet(ctx, u);
    case "tu": return ask(ctx, M("topup_ask", { min: fmt(CFG.topmin) }), { a: "tu_amt" });
    case "os": return showOrders(ctx, u);
    case "rc": return sendReceipt(ctx, u, Number(a));
    case "hi": return sendHistory(ctx, u);
    case "vc": return ask(ctx, M("vouch_ask", { order: a }), { a: "vch", n: Number(a) });
    case "tm": {
      const st = u.st, mth = tmList().find((x) => x.id === a);
      if (!st || st.a !== "tu_m" || !mth || !mth.info) { ctx.toast = M("t_restart").text; return; }
      u.st = { a: "pf", k: "topup", s: "num", amt: st.amt, m: mth.name };
      await send(chat, M("topup_send", { amount: fmt(st.amt), method: mth.name }));
      await sendC(chat, mth.info);
      return send(chat, M("pay_after"), [[B("cancel", "cx")]]);
    }
    case "sk": {
      const st = u.st; if (!st || st.a !== "np") return;
      if (st.s === "desc") { st.s = "price"; return send(chat, "Send the price, for example 55.", [[b("❌ Cancel", "cx")]]); }
      if (st.s === "media") return afterMedia(ctx);
      return;
    }
  }
  if (!isAdmin(u.id)) { ctx.toast = "Not allowed"; return; }
  switch (c) {
    case "x": return showAdmin(ctx);
    case "xc": if (need(ctx, "products")) return showCatalog(ctx); return;
    case "xk": if (need(ctx, "products")) return showCatAdmin(ctx, a); return;
    case "xn": if (need(ctx, "products")) return ask(ctx, "Name of the new category:", { a: "cat" }); return;
    case "xr": if (need(ctx, "products")) return ask(ctx, "New name for this category:", { a: "cat", id: a }); return;
    case "xd": if (need(ctx, "products")) return scr(ctx, "Delete this category and all products in it?", [[b("🗑 Yes, delete", "xdy:" + a), b("Cancel", "xk:" + a)]]); return;
    case "xdy": {
      if (!need(ctx, "products")) return;
      await put("cats", (await get("cats", [])).filter((x) => x.id !== a));
      const ps = (await allProds()).filter((p) => p.cat === a);
      for (const p of ps) await del("p:" + p.id);
      await put("pidx", (await get("pidx", [])).filter((id) => !ps.some((p) => p.id === id)));
      return showCatalog(ctx);
    }
    case "xp": if (need(ctx, "products")) return ask(ctx, "Name of the new product:", { a: "np", s: "name", d: { cat: a } }); return;
    case "nt": {
      const st = u.st; if (!st || st.a !== "np" || st.s !== "type") return;
      st.d.type = a; st.s = "media";
      return send(chat, "Send a photo or video for this product, or skip.", [[b("⏭ Skip", "sk")], [b("❌ Cancel", "cx")]]);
    }
    case "xa": if (need(ctx, "products")) { u.st = null; return showProdAdmin(ctx, a); } return;
    case "xe": {
      if (!need(ctx, "products")) return;
      const prompts = { name: "Send the new name:", desc: "Send the new description:", price: "Send the new price:", media: "Send a new photo or video:", content: "Send the new delivery content:", aprice: "Send the admin-mode price (at least the base price):" };
      if (a === "aprice" && !isOwner(u.id)) { ctx.toast = "Owner only"; return; }
          return ask(ctx, prompts[a], { a: "pe", f: a, pid: a2 });
    }
    case "xs": if (need(ctx, "stock")) return ask(ctx, "📦 Send the items to add, one per line. You can send several messages, then tap Done.", { a: "stk", pid: a }); return;
    case "xz": if (need(ctx, "stock")) return scr(ctx, "Remove ALL stock from this product?", [[b("🧹 Yes, clear", "xzy:" + a), b("Cancel", "xa:" + a)]]); return;
    case "xzy": { if (!need(ctx, "stock")) return; const p = await prod(a); if (p) { p.stock = []; await put("p:" + a, p); } return showProdAdmin(ctx, a); }
    case "xh": { if (!need(ctx, "products")) return; const p = await prod(a); if (p) { p.hidden = !p.hidden; await put("p:" + a, p); } return showProdAdmin(ctx, a); }
    case "xq": if (need(ctx, "products")) return scr(ctx, "Delete this product?", [[b("🗑 Yes, delete", "xqy:" + a), b("Cancel", "xa:" + a)]]); return;
    case "xqy": {
      if (!need(ctx, "products")) return;
      const p = await prod(a); await del("p:" + a);
      await put("pidx", (await get("pidx", [])).filter((id) => id !== a));
      return showCatAdmin(ctx, p ? p.cat : "");
    }
    case "xo": if (need(ctx, "orders")) return showPending(ctx); return;
    case "xl": if (isOwner(u.id)) return showSales(ctx); ctx.toast = "Owner only"; return;
    case "xt": {
      if (!need(ctx, "topups")) return;
      const ts = (await Promise.all((await get("tpend", [])).slice(-10).map((id) => get("tp:" + id)))).filter((t) => t && t.status === "pending");
      if (!ts.length) return send(chat, "✅ No pending top-ups.");
      for (const t of ts.filter((x) => canHandle(u.id, "topups", x.to || "owner"))) await alertTopup(t, chat); return;
    }
    case "xu": if (need(ctx, "users")) return send(chat, "👥 Users & warnings\n\n/user <@name|id> — details\n/warn <@name|id> — add a warning\n/unwarn <@name|id> — remove one\n/ban and /unban <@name|id>\n/addfunds <@name|id> <amount>\n/warnings — everyone with a warning"); return;
    case "xk2": if (need(ctx, "tickets")) return showTickets(chat); return;
        case "ks": {
          if (!need(ctx, "tickets")) return;
          const t = await get("tk:" + a);
          if (!t || t.status !== "open") { await clearKb(q); ctx.toast = "Already solved"; return; }
          await clearKb(q); return markSolved(t, who(u));
        }
        case "ul": if (need(ctx, "users")) return showUsers(ctx, Number(a)); return;
        case "uq": if (need(ctx, "users")) return ask(ctx, "Send a username, name or ID to search:", { a: "uq" }); return;
        case "qp": case "qpp": {
          if (!sellerTools(u.id)) { ctx.toast = "Not allowed"; return; }
          if (!isOwner(u.id) && CFG.mode !== "admin") { ctx.toast = "Admin mode is off"; return; }
          if (c === "qp") return showSellerPrices(ctx);
          return ask(ctx, "Send your price for this product. It must be at least the minimum shown.", { a: "qprice", pid: a });
        }
        case "qd": if (sellerTools(u.id)) return ask(ctx, "Send the payment details customers should use while Admin mode is ON (for example your GCash name and number, or a QR photo). Premium emoji are fine.", { a: "sset", k: "spay" }); ctx.toast = "Not allowed"; return;
        case "qm": if (sellerTools(u.id)) return showTopupMethods(ctx, "s"); ctx.toast = "Not allowed"; return;
        case "qme": if (sellerTools(u.id)) return ask(ctx, "Send the payment details for " + ((CFG.stm.find((x) => x.id === a) || {}).name || "this method") + " (account name, number, or a QR photo).", { a: "sset", k: "tm:" + a }); ctx.toast = "Not allowed"; return;
        case "qma": if (sellerTools(u.id)) return ask(ctx, "Send the name of the new top-up method (for example Maya):", { a: "stmadd" }); ctx.toast = "Not allowed"; return;
        case "qmr": if (sellerTools(u.id)) { CFG.stm = CFG.stm.filter((x) => x.id !== a); await saveCfg(); return showTopupMethods(ctx, "s"); } ctx.toast = "Not allowed"; return;
        case "xauto": {
      if (!isOwner(u.id)) { ctx.toast = "Owner only"; return; }
      CFG.auto = !CFG.auto; await saveCfg(); return showAdmin(ctx);
    }
    case "fk": {
      if (!need(ctx, "orders")) return;
      const o = await get("o:" + a);
      if (!o || !o.auto || o.fake) { await clearKb(q); ctx.toast = "Already handled"; return; }
      if (!canHandle(u.id, "orders", o.to || "owner")) { ctx.toast = "Not allowed"; return; }
      const cu = await getU(o.uid);
      if (isAdmin(cu.id)) { ctx.toast = "That buyer is you or an admin"; return; }
      o.fake = true; await put("o:" + o.n, o); await clearKb(q);
      await warnUser(cu, 3);
      return send(chat, "🚫 " + who(cu) + " is banned (order #" + o.n + "). Change that account's password now. To undo: /unban " + cu.id);
    }
    case "oc": {
      if (!need(ctx, "orders")) return;
      const o = await get("o:" + a);
          if (o && !canHandle(u.id, "orders", o.to || "owner")) { ctx.toast = "Not allowed"; return; }
      if (!o || o.status !== "pending") { await clearKb(q); ctx.toast = "Already handled"; return; }
      const cu = await getU(o.uid), r = await reserve(o);
      if (!r.ok) return send(chat, "⚠️ Order #" + o.n + ": " + r.msg + " Add stock, then tap Confirm again.");
      await dropFrom("opend", o.n); await clearKb(q);
      await fulfill(o, cu); await saveU(cu); return;
    }
    case "or": {
      if (!need(ctx, "orders")) return;
      const o = await get("o:" + a);
          if (o && !canHandle(u.id, "orders", o.to || "owner")) { ctx.toast = "Not allowed"; return; }
      if (!o || o.status !== "pending") { await clearKb(q); ctx.toast = "Already handled"; return; }
      o.status = "rejected"; await put("o:" + o.n, o); await dropFrom("opend", o.n); await clearKb(q);
      await send(o.uid, M("rejected", { order: o.n }, await getU(o.uid)));
      return send(chat, "Order #" + o.n + " rejected. The customer was notified.");
    }
    case "md": {
      if (!need(ctx, "orders")) return;
      const o = await get("o:" + a);
          if (o && !canHandle(u.id, "orders", o.to || "owner")) { ctx.toast = "Not allowed"; return; }
      if (!o || o.status !== "paid") { await clearKb(q); ctx.toast = "Already handled"; return; }
      await clearKb(q); const cu = await getU(o.uid);
      await send(cu.id, M("manual_done", { order: o.n }, cu));
      await finish(o, cu); await saveU(cu); return;
    }
    case "ta": {
      if (!need(ctx, "topups")) return;
      const t = await get("tp:" + a);
          if (t && !canHandle(u.id, "topups", t.to || "owner")) { ctx.toast = "Not allowed"; return; }
      if (!t || t.status !== "pending") { await clearKb(q); ctx.toast = "Already handled"; return; }
      t.status = "approved"; await put("tp:" + a, t); await dropFrom("tpend", a); await clearKb(q);
      const cu = await getU(t.uid); cu.bal += t.amt; addLedger(cu, "topup", t.amt, "Top-up"); await saveU(cu);
      await send(cu.id, M("topup_ok", { amount: fmt(t.amt), balance: fmt(cu.bal) }, cu));
      return send(chat, "✅ Approved. " + who(cu) + " balance: " + fmt(cu.bal));
    }
    case "tr": {
      if (!need(ctx, "topups")) return;
      const t = await get("tp:" + a);
          if (t && !canHandle(u.id, "topups", t.to || "owner")) { ctx.toast = "Not allowed"; return; }
      if (!t || t.status !== "pending") { await clearKb(q); ctx.toast = "Already handled"; return; }
      t.status = "rejected"; await put("tp:" + a, t); await dropFrom("tpend", a); await clearKb(q);
      await send(t.uid, M("topup_no", { amount: fmt(t.amt) }, await getU(t.uid)));
      return send(chat, "Top-up rejected.");
    }
    case "vo": if (need(ctx, "orders")) { await clearKb(q); return postVouch(ctx, Number(a)); } return;
    case "vr": {
      if (!need(ctx, "orders")) return;
      const o = await get("o:" + a);
          if (o && !canHandle(u.id, "orders", o.to || "owner")) { ctx.toast = "Not allowed"; return; } await clearKb(q);
      if (o && o.vouch && o.vouch.state === "pending") { o.vouch = { state: "asked" }; await put("o:" + o.n, o); await send(o.uid, M("vouch_refused", { order: o.n }, await getU(o.uid))); }
      return send(chat, "Vouch rejected.");
    }
    case "wn": {
      if (!need(ctx, "users")) return;
      const t = await getU(a); await clearKb(q); if (!t) return;
      await warnUser(t); await dropFrom("vouchq", Number(a2));
      return send(chat, "⚠️ " + who(t) + " now has warning " + t.warn + (t.banned ? " (banned)." : "."));
    }
    case "ws": if (need(ctx, "users")) { await clearKb(q); await dropFrom("vouchq", Number(a)); return send(chat, "Skipped."); } return;
    case "an": if (need(ctx, "announce")) return ask(ctx, "📣 Send the announcement now. You can use text, photo, video, or Premium emoji.", { a: "ann" }); return;
    case "anx": {
      if (!need(ctx, "announce")) return;
      const cont = await get("ann:" + u.id); if (!cont) { ctx.toast = "Nothing to send"; return; }
      await clearKb(q);
      const anns = await get("anns", []); anns.push({ t: now(), c: cont }); await put("anns", anns.slice(-20));
      const ids = await get("uidx", []), jid = rid();
      await put("job:" + jid, { c: cont, ids, by: u.id }); await del("ann:" + u.id);
      const key = crypto.createHash("sha256").update(process.env.WEBHOOK_SECRET || "").digest("hex");
      const r = await fetch(ORIGIN + "/.netlify/functions/broadcast-background?id=" + jid, { method: "POST", headers: { "x-key": key } }).catch(() => null);
      if (r && r.status < 300) return send(chat, "📣 Sending to " + ids.length + " users in the background. I'll tell you when it's done.");
      await runBroadcast(jid); return;
    }
  }
  if (!isOwner(u.id)) { ctx.toast = "Owner only"; return; }
  switch (c) {
    case "s": if (a) {
      const P = { name: "Send the new shop name:", welcome: "Send the new welcome message. Type {username} where you want the customer's @username, or {name} for their first name. You can also use Premium emoji, a photo, or a video.", pay: "Send your payment details (for example GCash name and number). You can use Premium emoji or a QR photo.", help: "Send the new help text. You can use {username} or {name} here too:", cur: "Send the currency symbol, for example ₱:", fee: "Send the bot fee percentage, and optionally a minimum fee. Example: 10 5", topmin: "Send the minimum top-up amount:", vouch: "Send your vouch channel @username or numeric ID, or forward any post from it. The bot must be an admin there." };
      return ask(ctx, P[a], { a: "set", k: a });
    } return showSettings(ctx);
    case "ed": u.st = null; return showEditor(ctx);
    case "edg": return showEditGroup(ctx, a);
    case "edl": return showEditList(ctx, a, a2, Number(q.data.split(":")[3]));
    case "edi": u.st = null; return showEditItem(ctx, a, a2);
    case "ede": if (!reg(a)[a2]) return; u.st = { a: "edt", kind: a, k: a2 }; return send(chat, isBtn(a) ? "Send the new button label. You can put one Premium emoji in it." : "Send the new message. You can use Premium emoji and text formatting.", [[b("❌ Cancel", "cx")]]);
    case "edr": if (!reg(a)[a2]) return; delete saved(a)[a2]; await saveCfg(); ctx.toast = "Back to default"; return showEditItem(ctx, a, a2);
    case "se": return ask(ctx, "😀 Send me a message with a Premium emoji and I'll try to send it back.", { a: "et" });
    case "xm": {
          if (CFG.mode !== "admin" && (!CFG.seller || !CFG.admins[CFG.seller])) { ctx.toast = "Choose a seller first (Settings, Admins)"; return; }
          CFG.mode = CFG.mode === "admin" ? "owner" : "admin"; await saveCfg();
          if (CFG.seller) await send(CFG.seller, CFG.mode === "admin" ? "🧑‍💼 Admin mode is ON. Customers now see your prices and your payment details." : "👑 Admin mode is OFF. Customers see the owner's prices and payment details again.");
          return showAdmin(ctx);
        }
        case "xv": return showVoidList(ctx);
        case "xvo": return showVoidConfirm(ctx, Number(a));
        case "xvy": {
          const o = await get("o:" + a);
          if (!o || o.status === "void") { ctx.toast = "Already void"; return; }
          await voidOrder(o, a2 === "1", who(u));
          await send(chat, "✅ Order #" + o.n + " voided."); return showVoidList(ctx);
        }
        case "ho": return showHistoryMenu(ctx);
        case "hf": return ownerHistory(ctx, a);
        case "hc": return ownerCsv(ctx, a);
        case "xf": return showSellerFunds(ctx);
        case "sv": return showSellerSetup(ctx);
        case "ssg": return send(chat, "🎫 Support group\n\nCurrent: " + (CFG.sg || "not set") + "\n\n1. Create a normal group and add your bot.\n2. Make the bot an admin (or turn off its privacy mode in @BotFather) so it can read replies.\n3. Send /setsupport inside that group.\n\nAdmins who may answer tickets need the Tickets permission.", [[b("⬅ Settings", "s")]]);
        case "sl": {
          const ad = CFG.admins[a]; if (!ad) return;
          if (isSeller(a)) { CFG.seller = ""; CFG.mode = "owner"; }
          else { CFG.seller = a; for (const p of ["orders", "topups"]) if (!ad.perms.includes(p)) ad.perms.push(p); }
          await saveCfg(); return showAdminDetail(ctx, a);
        }
        case "sm": return showTopupMethods(ctx);
    case "sme": return ask(ctx, "Send the payment details for " + ((CFG.tm.find((x) => x.id === a) || {}).name || "this method") + " (account name, number, or a QR photo). Premium emoji are fine.", { a: "set", k: "tm:" + a });
    case "sma": return ask(ctx, "Send the name of the new top-up method (for example Maya):", { a: "tmadd" });
    case "smr": CFG.tm = CFG.tm.filter((x) => x.id !== a); await saveCfg(); return showTopupMethods(ctx);
    case "sa": return showAdmins(ctx);
    case "sn": return ask(ctx, "Send the @username of the new admin. They must open this bot and send /start first. You can also send their numeric Telegram ID.", { a: "adm" });
    case "sd": return showAdminDetail(ctx, a);
    case "st": { const ad = CFG.admins[a]; if (!ad) return; ad.perms = ad.perms.includes(a2) ? ad.perms.filter((x) => x !== a2) : [...ad.perms, a2]; await saveCfg(); return showAdminDetail(ctx, a); }
    case "sr": delete CFG.admins[a]; if (isSeller(a)) { CFG.seller = ""; CFG.mode = "owner"; } await saveCfg(); return showAdmins(ctx);
  }
}

export async function handleUpdate(upd, origin) {
  if (upd.update_id != null) {
    const seen = await get("seen", []);
    if (seen.includes(upd.update_id)) return;
    seen.push(upd.update_id); await put("seen", seen.slice(-100));
  }
  await loadCfg(); ORIGIN = origin;
  const q = upd.callback_query, m = upd.message;
  const from = q ? q.from : m && m.from;
  if (!from || from.is_bot) return;
  if (m && m.chat.type !== "private") { ACT = null; try { await onGroup(m); } catch (e) { console.error(e); } return; }
  if (q && !q.message) return;
  const u = await user(from); ACT = u; SAVED = "";
  try {
    if (q) {
      const ctx = { q, chat: q.message.chat.id, u };
      try { await route(ctx, q, u); }
      finally { await T("answerCallbackQuery", { callback_query_id: q.id, ...(ctx.toast ? { text: ctx.toast } : {}) }); }
    } else await onMsg(m, u);
  } catch (e) { console.error(e); }
  await flush();
}
async function onMsg(m, u) {
  const chat = m.chat.id, ctx = { chat, u };
  const text = (m.text || "").trim();
  const isCmd = text.startsWith("/");
  const cmd = isCmd ? text.split(/\s+/)[0].split("@")[0].toLowerCase() : "";
  const args = text.split(/\s+/).slice(1);
  if (cmd === "/id") return send(chat, "Your chat ID: " + u.id);
  if (u.banned && !isOwner(u.id)) return send(chat, M("banned"));
  if (isCmd) { u.st = null; return onCmd(ctx, cmd, args); }
  if (u.st) return onInput(ctx, m);
  if (u.tk) {
    const t = await get("tk:" + u.tk);
    if (t && t.status === "open") return relayToGroup(ctx, m, t);
    u.tk = null;
  }
  if (u.vq && u.vq.length && extract(m)) return submitVouch(ctx, m, u.vq[0]);
  return send(chat, M("use_menu"));
}

export async function runBroadcast(id) {
  await loadCfg(); ACT = null;
  const j = await get("job:" + id); if (!j) return;
  let ok = 0, fail = 0;
  for (const uid of j.ids) {
    let r = await sendC(uid, j.c);
    if (!r.ok && r.error_code === 429) { await sleep(((r.parameters && r.parameters.retry_after) || 2) * 1000); r = await sendC(uid, j.c); }
    r && r.ok ? ok++ : fail++;
    await sleep(60);
  }
  await del("job:" + id);
  await send(j.by, "📣 Announcement finished. Delivered: " + ok + " • Failed or blocked: " + fail);
}

export async function cronTick() {
  await loadCfg(); ACT = null;
  const vq = await get("vouchq", []);
  for (const n of vq) {
    const o = await get("o:" + n);
    if (!o || o.status !== "delivered" || !o.vouch || o.vouch.state === "posted") { await dropFrom("vouchq", n); continue; }
    if (o.remind || o.vouch.state === "pending" || now() - o.done < 24 * 36e5) continue;
    o.remind = true; await put("o:" + n, o);
    await send(o.uid, M("vouch_remind", { order: n }, await getU(o.uid)), [[B("send_vouch", "vc:" + n)]]);
    await notify("users", (id) => send(id, "⏰ No vouch yet from " + o.who + " for order #" + n + " (24h+). Warn them?", [[b("⚠️ Warn user", "wn:" + o.uid + ":" + n), b("Skip", "ws:" + n)]]));
  }
  for (const id of await get("tkopen", [])) {
    const t = await get("tk:" + id);
    if (!t || t.status !== "open") { await dropFrom("tkopen", id); continue; }
    if (now() - t.last >= 36e5) await markSolved(t, "auto");
  }
}
export async function setupBot(origin) {
  await loadCfg();
  const secret_token = process.env.WEBHOOK_SECRET || undefined;
  const r = await T("setWebhook", { url: origin + "/api/tg", secret_token, allowed_updates: ["message", "callback_query"] });
  await T("setMyCommands", { commands: BASE_CMDS.map(([command, description]) => ({ command, description })) });
  for (const id of OWNERS()) await setCmds(id, [["owner", "Owner panel"], ["settings", "Settings"], ["pending", "Pending orders"], ["sales", "Sales"], ["announce", "Send an announcement"], ["warnings", "Users with warnings"], ["history", "Order history"], ["void", "Void an order"], ["users", "Users list"], ["tickets", "Open tickets"]]);
  for (const id of Object.keys(CFG.admins)) await setCmds(id, [["admin", "Admin panel"]]);
  return r;
}
