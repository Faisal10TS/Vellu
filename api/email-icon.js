// api/email-icon.js — icoontjes voor de klantmails in de kleur van de salon
// (29-11-2026).
//
// WAAROM
// Gmail en Outlook tonen geen SVG in mails, en een vaste PNG heeft één kleur.
// Deze route tekent de NavIcon-lijnen (src/shared.jsx) zelf als PNG, in het
// accent van de salon, met de tegel erin gebakken: Gmail in donkere modus
// kleurt achtergronden om maar plaatjes niet, dus een tegel als CSS-achtergrond
// werd daar donker met een donker icoon erop.
//
// GEBRUIK   /api/email-icon?n=<icoon>&c=<rrggbb>&m=light|dark
//   n: calendar | scissors | mappin | tag | clock | user | chat | check | calbtn
//      | image | card | hclock | hx | hrefresh | hreceipt | hbell | hlink | hcard
//      (user en chat sinds 06-12-2026, voor de meldingen aan de salon)
//      (hlink sinds 07-12-2026, kop van de mail "deel je boekingslink";
//      image sinds 07-12-2026, kaart "Make it yours" in de welkomstmail;
//      card en hcard sinds 08-12-2026, mail "betaling niet gelukt";
//      link, receipt en huser sinds 08-12-2026: abonnementsmails, factuur en
//      de uitnodiging voor een teamlid in de nieuwe opmaak;
//      star, gift, mail, hstar, hgift, hmail en hcalendar ook sinds 08-12-2026:
//      dagoverzicht, beoordelingsmail en de klantmails buiten send-emails)
//      (calbtn = klein kalendericoon zonder tegel, voor de agendaknoppen;
//       check en h* = grote ronde kop bovenaan een mail)
//   c: accentkleur zonder #, precies 6 hex
//   m: light = lichte tegel + donker accent, dark = donkere tegel + licht accent
//   v: versie, wordt genegeerd; staat er alleen zodat een nieuwe tekening een
//      nieuwe URL krijgt (v=2 sinds 11-12-2026: agenda met puntjes; v=3 sinds
//      12-12-2026: betaalkaart zoals NavIcon card)
// Alles is deterministisch per URL: een jaar cachen op de CDN van Vercel, dus
// elk icoon per kleur wordt maar één keer getekend.
//
// HOE
// Geen afbeeldingsbibliotheek: elke lijn is een reeks punten (bochten en bogen
// vooraf in stukjes), een pixel krijgt dekking op basis van de afstand tot de
// dichtstbijzijnde lijn (ronde uiteinden en hoeken vanzelf, zoals
// stroke-linecap/linejoin round), randen zacht. PNG via zlib uit Node zelf.

import { deflateSync } from "node:zlib";

// ---------- geometrie (viewBox 0 0 24 24, gelijk aan NavIcon) ----------
const rrect = (x, y, w, h, r) => {
  const pts = [];
  const arc = (cx, cy, a0) => { for (let i = 0; i <= 8; i++) { const a = a0 + (Math.PI / 2) * (i / 8); pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } };
  arc(x + w - r, y + r, -Math.PI / 2); arc(x + w - r, y + h - r, 0); arc(x + r, y + h - r, Math.PI / 2); arc(x + r, y + r, Math.PI);
  pts.push(pts[0]);
  return pts;
};
const circle = (cx, cy, r, n = 48) => Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n)]);
const cubic = (p0, p1, p2, p3, n = 24) => Array.from({ length: n + 1 }, (_, i) => {
  const t = i / n, u = 1 - t;
  return [u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]];
});
// SVG-boog (endpoint-notatie) -> punten; rx = ry, geen rotatie (genoeg hier).
const arcTo = (p0, r, large, sweep, p1, n = 24) => {
  const [x1, y1] = p0, [x2, y2] = p1;
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  let rr = r; const d2 = dx * dx + dy * dy; if (d2 > rr * rr) rr = Math.sqrt(d2);
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rr * rr - d2) / d2));
  const cx = k * dy + (x1 + x2) / 2, cy = -k * dx + (y1 + y2) / 2;
  let a0 = Math.atan2(y1 - cy, x1 - cx), a1 = Math.atan2(y2 - cy, x2 - cx);
  let da = a1 - a0;
  if (sweep && da < 0) da += 2 * Math.PI;
  if (!sweep && da > 0) da -= 2 * Math.PI;
  return Array.from({ length: n + 1 }, (_, i) => [cx + rr * Math.cos(a0 + (da * i) / n), cy + rr * Math.sin(a0 + (da * i) / n)]);
};
// Versie van de tekeningen; zie ICON_V in de mailfuncties (11-12-2026: 2,
// 12-12-2026: 3 = nieuwe betaalkaart).
const ICON_V = 3;
const ICONS = {
  // Met de vijf puntjes van NavIcon calendar/planning (11-12-2026); een punt =
  // een lijntje van 0,01 lang, net als de punt van tag. Wie een icoon hier anders
  // tekent: ICON_V hieronder én in send-emails, _shared/clientMail.ts en
  // _shared/teamMail.ts ophogen, anders blijven Gmail en de CDN het oude plaatje
  // tonen (een jaar). Eerst deze route live, dan pas de functies. De auth-mails
  // in supabase/templates/*.html hebben vaste URL's zonder v (check, clock,
  // user, hrefresh, hbell, hlink, hclock): teken je die anders, zet daar ook &v=.
  calendar: [rrect(3, 4, 18, 18, 2), [[16, 2], [16, 6]], [[8, 2], [8, 6]], [[3, 10], [21, 10]],
    [[8, 14], [8.01, 14]], [[12, 14], [12.01, 14]], [[16, 14], [16.01, 14]], [[8, 18], [8.01, 18]], [[12, 18], [12.01, 18]]],
  scissors: [circle(6, 6, 3), circle(6, 18, 3), [[20, 4], [8.12, 15.88]], [[14.47, 14.48], [20, 20]], [[8.12, 8.12], [12, 12]]],
  // M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z + cirkel
  mappin: [[...cubic([21, 10], [21, 17], [12, 23], [12, 23]), ...cubic([12, 23], [12, 23], [3, 17], [3, 10]).slice(1), ...arcTo([3, 10], 9, 0, 1, [21, 10], 36).slice(1)], circle(12, 10, 3)],
  // M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z + punt
  tag: [[[20.59, 13.41], [13.42, 20.58], ...arcTo([13.42, 20.58], 2, 0, 1, [10.59, 20.58], 10).slice(1), [2, 12], [2, 2], [12, 2], [20.59, 10.59], ...arcTo([20.59, 10.59], 2, 0, 1, [20.59, 13.41], 10).slice(1)], [[7, 7], [7.01, 7]]],
  check: [[[20, 6], [9, 17], [4, 12]]],
  // Vanaf 29-11 ook voor de andere klantmails (feather-lijnen, zelfde dikte).
  clock: [circle(12, 12, 10), [[12, 6], [12, 12], [16, 14]]],
  x: [[[18, 6], [6, 18]], [[6, 6], [18, 18]]],
  // rotate-cw: polyline 23 4 23 10 17 10 + M20.49 15a9 9 0 1 1-2.12-9.36L23 10
  refresh: [[[23, 4], [23, 10], [17, 10]], [...arcTo([20.49, 15], 9, 1, 1, [18.37, 5.64], 48), [23, 10]]],
  // file-text
  receipt: [[[14, 2], [6, 2], ...arcTo([6, 2], 2, 0, 0, [4, 4], 10).slice(1), [4, 20], ...arcTo([4, 20], 2, 0, 0, [6, 22], 10).slice(1), [18, 22], ...arcTo([18, 22], 2, 0, 0, [20, 20], 10).slice(1), [20, 8], [14, 2]], [[14, 2], [14, 8], [20, 8]], [[16, 13], [8, 13]], [[16, 17], [8, 17]], [[10, 9], [8, 9]]],
  // M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9 + M13.73 21a2 2 0 0 1-3.46 0
  bell: [[...arcTo([18, 8], 6, 0, 0, [6, 8], 32), ...cubic([6, 8], [6, 15], [3, 17], [3, 17]).slice(1), [21, 17], ...cubic([21, 17], [21, 17], [18, 15], [18, 8]).slice(1)], arcTo([13.73, 21], 2, 0, 1, [10.27, 21], 12)],
  // Sinds 06-12-2026 voor de meldingen aan de salon (NavIcon user en chat).
  // M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2 + cirkel 12,7 r4
  user: [[[20, 21], [20, 19], ...arcTo([20, 19], 4, 0, 0, [16, 15], 10).slice(1), [8, 15], ...arcTo([8, 15], 4, 0, 0, [4, 19], 10).slice(1), [4, 21]], circle(12, 7, 4)],
  // M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z
  chat: [[[21, 15], ...arcTo([21, 15], 2, 0, 1, [19, 17], 10).slice(1), [7, 17], [3, 21], [3, 5], ...arcTo([3, 5], 2, 0, 1, [5, 3], 10).slice(1), [19, 3], ...arcTo([19, 3], 2, 0, 1, [21, 5], 10).slice(1), [21, 15]]],
  // Sinds 07-12-2026 voor de Team Vellu-mail "deel je boekingslink" (feather link).
  // M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71
  // M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71
  link: [
    [[10, 13], ...arcTo([10, 13], 5, 0, 0, [17.54, 13.54], 16).slice(1), [20.54, 10.54], ...arcTo([20.54, 10.54], 5, 0, 0, [13.47, 3.47], 24).slice(1), [11.75, 5.18]],
    [[14, 11], ...arcTo([14, 11], 5, 0, 0, [6.46, 10.46], 16).slice(1), [3.46, 13.46], ...arcTo([3.46, 13.46], 5, 0, 0, [10.53, 20.53], 24).slice(1), [12.24, 18.82]],
  ],
  // feather "image": kader, zonnetje, berg (logo/cover van de boekingspagina).
  image: [rrect(3, 3, 18, 18, 2), circle(8.5, 8.5, 1.5), [[21, 15], [16, 10], [5, 21]]],
  // Betaalkaart zoals NavIcon card (12-12-2026, gelijk aan dd6edbc): kaart,
  // strookband van twee dunne lijnen, twee tekstregels en een blokje. De
  // binnenlijnen zijn dunner, zoals in de app (strokeWidth 1.2 en 1.1).
  card: [
    rrect(1.5, 5.5, 21, 13, 2.5),
    { w: 1.2, pts: [[1.5, 8.7], [22.5, 8.7]] },
    { w: 1.2, pts: [[1.5, 11.1], [22.5, 11.1]] },
    { w: 1.2, pts: [[5, 14.2], [11.5, 14.2]] },
    { w: 1.2, pts: [[5, 16.2], [9.2, 16.2]] },
    { w: 1.1, pts: rrect(15.4, 13.8, 4.2, 2.4, 1.2) },
  ],
  // feather "star": polygon 12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26.
  star: [[[12, 2], [15.09, 8.26], [22, 9.27], [17, 14.14], [18.18, 21.02], [12, 17.77], [5.82, 21.02], [7, 14.14], [2, 9.27], [8.91, 8.26], [12, 2]]],
  // feather "gift": doos, deksel, lint, twee lussen (M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z en gespiegeld).
  gift: [
    [[20, 12], [20, 22], [4, 22], [4, 12]],
    [[2, 7], [22, 7], [22, 12], [2, 12], [2, 7]],
    [[12, 22], [12, 7]],
    [[12, 7], [7.5, 7], ...arcTo([7.5, 7], 2.5, 0, 1, [7.5, 2], 16).slice(1), ...cubic([7.5, 2], [11, 2], [12, 7], [12, 7]).slice(1)],
    [[12, 7], [16.5, 7], ...arcTo([16.5, 7], 2.5, 0, 0, [16.5, 2], 16).slice(1), ...cubic([16.5, 2], [13, 2], [12, 7], [12, 7]).slice(1)],
  ],
  // feather "mail": envelop met klep.
  mail: [rrect(2, 4, 20, 16, 2), [[22, 6], [12, 13], [2, 6]]],
};
const SEGS = {};
for (const [k, lines] of Object.entries(ICONS)) {
  const s = [];
  for (const item of lines) {
    const pl = Array.isArray(item) ? item : item.pts;
    const w = Array.isArray(item) ? 1.8 : item.w;
    for (let i = 0; i + 1 < pl.length; i++) s.push([pl[i][0], pl[i][1], pl[i + 1][0], pl[i + 1][1], w]);
  }
  SEGS[k] = s;
}
const segDist = (px, py, s) => {
  const [ax, ay, bx, by] = s, vx = bx - ax, vy = by - ay;
  const L = vx * vx + vy * vy;
  const t = L ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / L)) : 0;
  const qx = ax + t * vx - px, qy = ay + t * vy - py;
  return Math.sqrt(qx * qx + qy * qy);
};

// ---------- kleur ----------
const hex = (h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, f) => a.map((v, i) => Math.round(v * f + b[i] * (1 - f)));
const lum = (c) => { const l = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// Schuif de icoonkleur richting zwart (licht) of wit (donker) tot ze genoeg
// afsteekt tegen de tegel: een pastelaccent blijft zo zichtbaar.
const readable = (ink, bg, toward, min) => { let c = ink; for (let i = 0; i < 20 && contrast(c, bg) < min; i++) c = mix(toward, c, 0.12); return c; };
const WHITE = [255, 255, 255], BLACK = [26, 24, 22], DARK_BG = [31, 28, 25];
function palette(accent, mode) {
  if (mode === "dark") {
    const tile = mix(accent, DARK_BG, 0.24);
    let ink = mix(accent, WHITE, 0.75);
    ink = readable(ink, tile, WHITE, 4);
    return { tile, ink, ring: mix(accent, DARK_BG, 0.45) };
  }
  const tile = mix(accent, WHITE, 0.12);
  const ink = readable(accent, tile, BLACK, 4);
  return { tile, ink, ring: mix(accent, WHITE, 0.32) };
}

// ---------- PNG ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

// ---------- tekenen ----------
// Maten = 4x de getoonde maat (scherp op retina): tegel 30px -> 120, vinkje 56 -> 224, knopicoon 13 -> 52.
const SPEC = {
  calendar: { size: 120, icon: "calendar", iconPx: 56, tile: "rrect" },
  scissors: { size: 120, icon: "scissors", iconPx: 56, tile: "rrect" },
  mappin: { size: 120, icon: "mappin", iconPx: 56, tile: "rrect" },
  tag: { size: 120, icon: "tag", iconPx: 56, tile: "rrect" },
  check: { size: 224, icon: "check", iconPx: 104, tile: "circle" },
  calbtn: { size: 52, icon: "calendar", iconPx: 52, tile: null },
  clock: { size: 120, icon: "clock", iconPx: 56, tile: "rrect" },
  user: { size: 120, icon: "user", iconPx: 56, tile: "rrect" },
  chat: { size: 120, icon: "chat", iconPx: 56, tile: "rrect" },
  image: { size: 120, icon: "image", iconPx: 56, tile: "rrect" },
  card: { size: 120, icon: "card", iconPx: 56, tile: "rrect" },
  link: { size: 120, icon: "link", iconPx: 56, tile: "rrect" },
  receipt: { size: 120, icon: "receipt", iconPx: 56, tile: "rrect" },
  star: { size: 120, icon: "star", iconPx: 56, tile: "rrect" },
  gift: { size: 120, icon: "gift", iconPx: 56, tile: "rrect" },
  mail: { size: 120, icon: "mail", iconPx: 56, tile: "rrect" },
  // Grote ronde iconen bovenaan een mail (zoals het vinkje van de bevestiging).
  hclock: { size: 224, icon: "clock", iconPx: 96, tile: "circle" },
  hx: { size: 224, icon: "x", iconPx: 96, tile: "circle" },
  hrefresh: { size: 224, icon: "refresh", iconPx: 96, tile: "circle" },
  hreceipt: { size: 224, icon: "receipt", iconPx: 96, tile: "circle" },
  hbell: { size: 224, icon: "bell", iconPx: 96, tile: "circle" },
  hlink: { size: 224, icon: "link", iconPx: 96, tile: "circle" },
  hcard: { size: 224, icon: "card", iconPx: 96, tile: "circle" },
  huser: { size: 224, icon: "user", iconPx: 96, tile: "circle" },
  hstar: { size: 224, icon: "star", iconPx: 96, tile: "circle" },
  hgift: { size: 224, icon: "gift", iconPx: 96, tile: "circle" },
  hmail: { size: 224, icon: "mail", iconPx: 96, tile: "circle" },
  hcalendar: { size: 224, icon: "calendar", iconPx: 96, tile: "circle" },
};
export function render(name, accentHex, mode) {
  const sp = SPEC[name];
  const accent = hex(accentHex);
  const pal = palette(accent, mode);
  const N = sp.size, out = Buffer.alloc(N * N * 4);
  const scale = sp.iconPx / 24, off = (N - sp.iconPx) / 2;
  const segs = SEGS[sp.icon];
  // Knopicoon (geen tegel): in de kleur van de knoptekst.
  const ink = sp.tile ? pal.ink : (mode === "dark" ? readable(mix(accent, WHITE, 0.75), DARK_BG, WHITE, 4) : readable(accent, WHITE, BLACK, 4));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const px = x + 0.5, py = y + 0.5;
    // tegel
    let ta = 0, ringA = 0;
    if (sp.tile === "rrect") {
      const r = 32, qx = Math.abs(px - N / 2) - (N / 2 - r), qy = Math.abs(py - N / 2) - (N / 2 - r);
      const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
      ta = Math.max(0, Math.min(1, 0.5 - d));
    } else if (sp.tile === "circle") {
      const d = Math.hypot(px - N / 2, py - N / 2) - (N / 2 - 1);
      ta = Math.max(0, Math.min(1, 0.5 - d));
      ringA = Math.max(0, Math.min(1, 2.5 - Math.abs(d + 2))) * ta;
    }
    // lijn
    const ix = (px - off) / scale, iy = (py - off) / scale;
    // Dekking per lijn met haar eigen dikte (s[4]); de sterkste telt.
    let la = 0;
    for (const s of segs) { const a = (s[4] * scale) / 2 - segDist(ix, iy, s) * scale + 0.5; if (a > la) la = a; }
    la = Math.min(1, la);
    // samenstellen: tegel (met rand) onder, lijn erover
    let c = pal.tile.slice(), a = ta;
    if (ringA > 0) c = mix(pal.ring, c, ringA);
    if (!sp.tile) { c = ink; a = la; }
    else if (la > 0) { c = mix(ink, c, la); a = Math.max(a, la); }
    const o = (y * N + x) * 4;
    out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = Math.round(a * 255);
  }
  return png(N, N, out);
}

export default function handler(req, res) {
  const q = req.query || {};
  const n = String(q.n || ""), c = String(q.c || "").toLowerCase(), m = String(q.m || "light");
  if (!SPEC[n] || !/^[0-9a-f]{6}$/.test(c) || (m !== "light" && m !== "dark")) {
    res.status(400).setHeader("Cache-Control", "no-store").send("bad request");
    return;
  }
  const body = render(n, c, m);
  res.setHeader("Content-Type", "image/png");
  // Vraagt een mail om een nieuwere versie dan deze route kent (functies eerder
  // live dan de frontend), dan niet cachen: anders blijft het oude plaatje een
  // jaar onder de nieuwe URL staan.
  const v = Number(q.v || 0);
  res.setHeader("Cache-Control", v > ICON_V ? "no-store" : "public, max-age=31536000, s-maxage=31536000, immutable");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.status(200).send(body);
}
