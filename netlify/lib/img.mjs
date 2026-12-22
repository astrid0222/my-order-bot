import zlib from "node:zlib";
import { CH, D, GW, GH } from "./font.mjs";

const INK = [20, 20, 20], DIM = [105, 105, 100], WHITE = [255, 255, 255], LINE = [190, 190, 185], HEAD = [236, 236, 232], GRID = [150, 150, 145];

const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (buf) => { let c = -1; for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (t, d) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(d.length);
  const td = Buffer.concat([Buffer.from(t), d]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
function encode(w, h, px) {
  const stride = w * 3 + 1, raw = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) px.copy(raw, y * stride + 1, y * w * 3, (y + 1) * w * 3);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

function canvas(w, hMax, bg) {
  const px = Buffer.alloc(w * hMax * 3);
  for (let i = 0; i < w * hMax; i++) { px[i * 3] = bg[0]; px[i * 3 + 1] = bg[1]; px[i * 3 + 2] = bg[2]; }
  const rect = (x, y, rw, rh, c) => {
    for (let j = Math.max(0, y); j < Math.min(hMax, y + rh); j++)
      for (let i = Math.max(0, x); i < Math.min(w, x + rw); i++) { const o = (j * w + i) * 3; px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; }
  };
  const glyph = (ch, x, y, s, c) => {
    let idx = CH.indexOf(ch); if (idx < 0) idx = CH.indexOf("?");
    for (let r = 0; r < GH; r++) {
      const v = parseInt(D.substr((idx * GH + r) * 3, 3), 16);
      for (let k = 0; k < GW; k++) if ((v >> (GW - 1 - k)) & 1) rect(x + k * s, y + r * s, s, s, c);
    }
  };
  const tw = (str, s = 1) => String(str).length * GW * s;
  const text = (x, y, str, s = 1, c = INK, bold = false) => {
    str = String(str);
    for (let i = 0; i < str.length; i++) { glyph(str[i], x + i * GW * s, y, s, c); if (bold) glyph(str[i], x + i * GW * s + 1, y, s, c); }
  };
  const right = (xr, y, str, s = 1, c = INK, bold = false) => text(xr - tw(str, s), y, str, s, c, bold);
  const center = (y, str, s = 1, c = INK, bold = false) => text(Math.round((w - tw(str, s)) / 2), y, str, s, c, bold);
  const dashes = (y) => { for (let x = 20; x < w - 20; x += 12) rect(x, y, 6, 2, LINE); };
  const done = (h) => encode(w, Math.min(h, hMax), px);
  return { rect, text, right, center, dashes, done, tw, w };
}

const cut = (s, n) => { s = String(s); return s.length > n ? s.slice(0, n - 1) + "~" : s; };
const W = 480;

export function receiptPng(d) {
  const c = canvas(W, 1400, WHITE);
  let y = 28;
  c.center(y, cut(d.shop, 22), 2, INK, true); y += 50;
  c.rect(20, y, W - 40, 2, INK); y += 18;
  c.center(y, "RECEIPT", 2, INK, true); y += 54;
  c.text(20, y, "Order #" + d.no, 1, INK, true); c.right(W - 20, y, d.date, 1, DIM); y += 28;
  c.text(20, y, "Customer: " + cut(d.cust, 32), 1, INK); y += 30;
  c.dashes(y); y += 16;
  for (const l of d.lines) {
    c.text(20, y, cut(l.name, 24) + " x" + l.qty, 1, INK);
    c.right(W - 20, y, l.amt, 1, INK, true); y += 28;
  }
  y += 4; c.dashes(y); y += 16;
  c.text(20, y, "Subtotal", 1, DIM); c.right(W - 20, y, d.sub, 1, INK); y += 28;
  if (d.fee) { c.text(20, y, "Bot fee", 1, DIM); c.right(W - 20, y, d.fee, 1, INK); y += 28; }
  y += 6;
  c.text(20, y, "TOTAL", 2, INK, true); c.right(W - 20, y, d.total, 2, INK, true); y += 52;
  c.dashes(y); y += 16;
  c.text(20, y, "Payment", 1, DIM); c.right(W - 20, y, cut(d.method, 24), 1, INK); y += 28;
  c.text(20, y, "Status", 1, DIM); c.right(W - 20, y, d.status, 1, INK, true); y += 44;
  c.center(y, "Thank you for your purchase!", 1, INK, true); y += 30;
  c.center(y, cut(d.shop, 40), 1, DIM); y += 40;
  return c.done(y);
}

export function tablePng(d) {
  const pad = 8, rowH = 30;
  const cw = d.cols.map((c) => c.w * GW + pad * 2);
  const W2 = Math.max(cw.reduce((a, b) => a + b, 0) + 32, 380);
  const n = d.rows.length + 1 + (d.foot ? 1 : 0);
  const y0 = 100, H = y0 + n * rowH + 60;
  const c = canvas(W2, H, WHITE);
  c.text(16, 16, cut(d.title, Math.floor((W2 - 32) / 20)), 2, INK, true);
  c.text(16, 64, cut(d.sub || "", Math.floor((W2 - 32) / 10)), 1, DIM);
  const row = (cells, y, fill, bold) => {
    if (fill) c.rect(16, y, W2 - 32, rowH, fill);
    let x = 16;
    cells.forEach((v, i) => {
      const col = d.cols[i], s = cut(v, col.w);
      c.text(col.r ? x + cw[i] - pad - s.length * GW : x + pad, y + 5, s, 1, INK, bold);
      x += cw[i];
    });
  };
  row(d.cols.map((x) => x.h), y0, HEAD, true);
  d.rows.forEach((r, i) => row(r, y0 + (i + 1) * rowH, null, false));
  if (d.foot) row(d.foot, y0 + (d.rows.length + 1) * rowH, HEAD, true);
  for (let r = 0; r <= n; r++) c.rect(16, y0 + r * rowH, W2 - 32, 1, GRID);
  let x = 16;
  for (let i = 0; i <= cw.length; i++) { c.rect(x, y0, 1, n * rowH + 1, GRID); x += cw[i] || 0; }
  c.text(16, y0 + n * rowH + 20, cut(d.note || "", Math.floor((W2 - 32) / 10)), 1, DIM);
  return c.done(y0 + n * rowH + 52);
}
