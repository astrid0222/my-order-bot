import zlib from "node:zlib";
import { CH, D, GW, GH } from "./font.mjs";
import { TH, META, DATA } from "./title.mjs";

const INK = [20, 20, 20], DIM = [105, 105, 100], WHITE = [255, 255, 255], LINE = [190, 190, 185];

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

function canvas(w, hMax, bg, base) {
  const px = base || Buffer.alloc(w * hMax * 3);
  for (let i = 0; bg && i < w * hMax; i++) { px[i * 3] = bg[0]; px[i * 3 + 1] = bg[1]; px[i * 3 + 2] = bg[2]; }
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

// fancy letters (𝐧𝐞𝐭𝐟𝐥𝐢𝐱, 𝔭𝔯𝔬𝔡𝔲𝔠𝔱𝔰) become normal letters, and emoji are removed, so images stay readable
const clean = (s) => String(s).normalize("NFKC").replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/[\p{Extended_Pictographic}\uFE0F\u200D\u{E0000}-\u{E007F}]/gu, "").replace(/\s+/g, " ").trim();
const cut = (s, n) => { s = clean(s); return s.length > n ? s.slice(0, n - 1) + "~" : s; };

const HEAD_RED = [176, 24, 34], BAND = [252, 230, 232], FOOT = [242, 196, 200], GRID_RED = [222, 150, 156];
const W = 720, PAD = 48, RED = [150, 22, 30], TITLE_RED = [190, 16, 28];

function paper(w, h, seed) {
  let r = (seed * 7919 + 17) >>> 0;
  const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296);
  const px = Buffer.alloc(w * h * 3, 238);
  const cell = 92, cols = Math.ceil(w / cell) + 2, rows = Math.ceil(h / cell) + 2;
  const pts = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) pts.push([(i - 0.5 + rnd() * 0.8 - 0.4) * cell, (j - 0.5 + rnd() * 0.8 - 0.4) * cell, rnd() * 24]);
  const tri = (a, b2, c) => {
    const det = (b2[1] - c[1]) * (a[0] - c[0]) + (c[0] - b2[0]) * (a[1] - c[1]);
    if (!det) return;
    const nx = (b2[1] - a[1]) * (c[2] - a[2]) - (b2[2] - a[2]) * (c[1] - a[1]);
    const ny = (b2[2] - a[2]) * (c[0] - a[0]) - (b2[0] - a[0]) * (c[2] - a[2]);
    const nz = (b2[0] - a[0]) * (c[1] - a[1]) - (b2[1] - a[1]) * (c[0] - a[0]);
    const tone = Math.max(-1, Math.min(1, ((nx + ny) / (nz || 1)) * 2.2)) * 11;
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b2[0], c[0]))), x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b2[0], c[0])));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b2[1], c[1]))), y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b2[1], c[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const u = ((b2[1] - c[1]) * (x - c[0]) + (c[0] - b2[0]) * (y - c[1])) / det;
      const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / det;
      if (u < -0.002 || v < -0.002 || u + v > 1.002) continue;
      const g = Math.round(237 + tone * (0.45 + 0.55 * (1 - u))), o = (y * w + x) * 3;
      px[o] = g; px[o + 1] = g; px[o + 2] = g;
    }
  };
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
    const a = pts[j * cols + i], b2 = pts[j * cols + i + 1], c = pts[(j + 1) * cols + i], d = pts[(j + 1) * cols + i + 1];
    if (rnd() < 0.5) { tri(a, b2, c); tri(b2, d, c); } else { tri(a, b2, d); tri(a, d, c); }
  }
  return px;
}

// big script lettering, shrunk to fit the paper
function title(px, w, h, str, y, color) {
  const offs = [];
  let at = 0;
  for (const m of META) { offs.push(at); at += m[0] * TH; }
  const ids = [...clean(str).slice(0, 24)].map((ch) => ch.charCodeAt(0) - 32).filter((i) => i >= 0 && i < META.length);
  const width = ids.reduce((a, i) => a + META[i][2], 0);
  if (!width) return;
  const k = Math.min(1.25, (w - PAD * 2 - 30) / width);
  let pen = (w - width * k) / 2;
  for (const i of ids) {
    const [gw, x0, adv] = META[i];
    for (let dy = 0; dy < Math.round(TH * k); dy++) for (let dx = 0; dx < Math.round(gw * k); dx++) {
      let al = 0;
      for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const sx = Math.min(gw - 1, Math.floor((dx + ox) / k)), sy = Math.min(TH - 1, Math.floor((dy + oy) / k));
        al += DATA[offs[i] + sy * gw + sx];
      }
      al /= 1020;
      const X = Math.round(pen + x0 * k) + dx, Y = y + dy;
      if (!al || X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const o = (Y * w + X) * 3;
      for (let c = 0; c < 3; c++) px[o + c] = Math.round(px[o + c] * (1 - al) + color[c] * al);
    }
    pen += adv * k;
  }
}

export function receiptPng(d) {
  const H = 930 + d.lines.length * 46 + (d.fee ? 46 : 0);
  const h = Math.min(H, 2600);
  const px = paper(W, h, Number(d.no) || 1);
  const c = canvas(W, h, null, px);
  const dashed = (y) => { for (let x = PAD - 6; x < W - PAD; x += 17) c.rect(x, y, 12, 5, RED); };
  const pair = (y, left, rightText, s = 2, bold = false) => { c.text(PAD, y, left, s, INK, bold); c.right(W - PAD, y, rightText, s, INK, bold); };
  let y = 30;
  title(px, W, h, d.shop, y, TITLE_RED); y += 164;
  c.center(y, cut(d.tag || "Official Receipt", 30), 2, INK, true); y += 60;
  dashed(y); y += 30;
  c.text(PAD, y, "Items", 3, INK, true); c.right(W - PAD, y, "Price", 3, INK, true); y += 82;
  let count = 0;
  for (const l of d.lines) {
    pair(y, cut(l.name, 20) + " x" + l.qty, clean(l.amt)); y += 46; count += Number(l.qty) || 0;
  }
  y += 16; dashed(y); y += 32;
  pair(y, "Total items", String(count)); y += 46;
  pair(y, "Subtotal", clean(d.sub)); y += 46;
  if (d.fee) { pair(y, "Bot fee", clean(d.fee)); y += 46; }
  c.text(PAD, y, "TOTAL", 3, INK, true); c.right(W - PAD, y, clean(d.total), 3, INK, true); y += 76;
  dashed(y); y += 28;
  for (const line of ["ORDER #: " + String(d.no).padStart(6, "0"), "CUSTOMER: " + cut(d.cust, 34), "PAYMENT: " + cut(d.method, 34), "STATUS: " + d.status, "DATE: " + d.date]) {
    c.text(PAD, y, line.toUpperCase(), 1, INK); y += 25;
  }
  y += 24;
  let seed = (Number(d.no) || 1) * 2654435761 >>> 0, x = 130;
  while (x < W - 134) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    const bar = 2 + ((seed >>> 16) % 3) * 2, gap = 2 + ((seed >>> 8) % 2) * 3;
    c.rect(x, y, bar, 72, INK); x += bar + gap;
  }
  y += 80;
  const letters = [...cut(d.shop, 18).toUpperCase()];
  letters.forEach((ch, i) => c.text(Math.round(130 + ((i + 0.5) * (W - 260)) / letters.length - 5), y, ch, 1, INK));
  y += 44;
  c.center(y, "Thank you for your purchase!", 1, INK, true);
  return c.done(h);
}

export function tablePng(d) {
  const pad = 8, rowH = 32;
  const cw = d.cols.map((c) => c.w * GW + pad * 2);
  const W2 = Math.max(cw.reduce((a, b) => a + b, 0) + 32, 380);
  const n = d.rows.length + 1 + (d.foot ? 1 : 0);
  const y0 = 134, H = y0 + n * rowH + 60;
  const c = canvas(W2, H, WHITE);
  const fit = Math.floor((W2 - 32) / 10);
  c.rect(0, 0, W2, 8, TITLE_RED);
  c.text(16, 22, cut(d.title, Math.floor((W2 - 32) / 20)), 2, TITLE_RED, true);
  c.text(16, 70, cut(d.tag || "", fit), 1, INK, true);
  c.text(16, 98, cut(d.sub || "", fit), 1, DIM);
  const row = (cells, y, fill, bold, ink = INK) => {
    if (fill) c.rect(16, y, W2 - 32, rowH, fill);
    let x = 16;
    cells.forEach((v, i) => {
      const col = d.cols[i], s = cut(v, col.w);
      c.text(col.r ? x + cw[i] - pad - s.length * GW : x + pad, y + 6, s, 1, ink, bold);
      x += cw[i];
    });
  };
  row(d.cols.map((x) => x.h), y0, HEAD_RED, true, WHITE);
  d.rows.forEach((r, i) => row(r, y0 + (i + 1) * rowH, i % 2 ? null : BAND, false));
  if (d.foot) row(d.foot, y0 + (d.rows.length + 1) * rowH, FOOT, true);
  for (let r = 0; r <= n; r++) c.rect(16, y0 + r * rowH, W2 - 32, 1, GRID_RED);
  let x = 16;
  for (let i = 0; i <= cw.length; i++) { c.rect(x, y0, 1, n * rowH + 1, GRID_RED); x += cw[i] || 0; }
  c.text(16, y0 + n * rowH + 20, cut(d.note || "", fit), 1, DIM);
  return c.done(y0 + n * rowH + 52);
}
