// supabase/functions/_shared/teamMail.ts
// OPMAAK VAN DE TEAM VELLU-MAILS AAN SALONS (07-12-2026, Faisal: "nowadays
// people dont really like to read"). De welkomstmail (send-source-request) en
// de activatiemails (send-activation-nudges) krijgen dezelfde opbouw als de
// klant- en salonmails uit send-emails (nLab/nVal/nSub/nRow/nCard/nHead/nBtn +
// mailDoc): rond kopicoon, korte titel, één zin, kaarten met een icoon- of
// cijfertegel per regel, één hoofdknop, een verborgen voorvertoningsregel voor
// de inbox, en een donkere versie via de vl-klassen.
// Kleur = het Vellu-accent (AC), niet dat van een salon: Team Vellu schrijft.
// Iconen komen van vellu.cc/api/email-icon; hlink bestaat sinds 07-12-2026, dus
// eerst de frontend live (icoon-URL 200), dan pas deze functies deployen.
// Importeren altijd met spaties rond from (CLI-bundelvalkuil 06-12-2026):
//   import { teamMail, ... } from "../_shared/teamMail.ts";

export const AC = "#8A7356";
// Vellu-lettertypen (12-12-2026): DM Sans + Oswald, zie clientMail.ts.
const SANS = "'DM Sans',Helvetica,Arial,sans-serif";
const DISP = "'Oswald','Avenir Next Condensed','Arial Narrow','sans-serif-condensed',Arial,sans-serif";
// @font-face binnen @media screen: klassiek Outlook (Word) negeert dat blok
// (anders viel het voor alle tekst terug op Times New Roman). Zelfde als send-emails.
const FONTS = `<style>@media screen{@font-face{font-family:'DM Sans';font-style:normal;font-weight:200 800;src:url(https://www.vellu.cc/fonts/DMSans-latin.woff2) format('woff2');}@font-face{font-family:'Oswald';font-style:normal;font-weight:200 700;src:url(https://www.vellu.cc/fonts/Oswald-latin.woff2) format('woff2');}}</style>`;
const ICON_API = "https://www.vellu.cc/api/email-icon";
// Ophogen als api/email-icon.js een icoon anders tekent (een jaar cache per
// URL). 2 = agenda met puntjes, 11-12-2026. Zelfde getal als in send-emails.
const ICON_V = 3;

export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] as string));

// ---------- kleuren (zelfde regels als api/email-icon.js en send-emails) ----------
type RGB = number[];
const rgbOf = (h: string): RGB => [0, 2, 4].map((i) => parseInt(h.replace("#", "").slice(i, i + 2), 16));
const hexOf = (c: RGB) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const mix = (a: RGB, b: RGB, f: number): RGB => a.map((v, i) => Math.round(v * f + b[i] * (1 - f)));
const lum = (c: RGB) => { const l = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; };
const contrast = (a: RGB, b: RGB) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const readable = (ink: RGB, bg: RGB, toward: RGB, min: number) => { let c = ink; for (let i = 0; i < 20 && contrast(c, bg) < min; i++) c = mix(toward, c, 0.12); return c; };
const WHITE: RGB = [255, 255, 255], BLACK: RGB = [26, 24, 22], DARK_BG: RGB = [31, 28, 25];
const ACC = rgbOf(AC);
// Cijfertegel = dezelfde tegel als de icoontjes (licht en donker).
const TILE = mix(ACC, WHITE, 0.12), INK = readable(ACC, TILE, BLACK, 4);
const D_TILE = mix(ACC, DARK_BG, 0.24), D_INK = readable(mix(ACC, WHITE, 0.75), D_TILE, WHITE, 4);
const RING = mix(ACC, WHITE, 0.32), D_RING = mix(ACC, DARK_BG, 0.45);
// Accent als tekst in donkere modus: lichter tot 4,5:1 tegen de donkere kaart.
const DK = (() => { const bg = lum([36, 33, 30]); let c: RGB = ACC.map((v) => v * 0.75 + 255 * 0.25); for (let i = 0; i < 20 && (lum(c) + 0.05) / (bg + 0.05) < 4.5; i++) c = c.map((v) => v * 0.88 + 255 * 0.12); return hexOf(c); })();

// ---------- iconen ----------
const icoUrl = (n: string, m: "light" | "dark") => `${ICON_API}?n=${n}&c=${AC.replace("#", "").toLowerCase()}&m=${m}&v=${ICON_V}`;
// Licht zichtbaar, donker verborgen; mailDoc wisselt ze in donkere modus.
// Klassiek Outlook kent display:none niet altijd: donker ook in [if !mso].
const dualImg = (n: string, w: number, h: number, style: string) => `<img class="vl-l" src="${icoUrl(n, "light")}" width="${w}" height="${h}" alt="" style="${style}border:0;" /><!--[if !mso]><!--><img class="vl-d" src="${icoUrl(n, "dark")}" width="${w}" height="${h}" alt="" style="display:none;${style.replace(/display:[a-z-]+;/, "")}border:0;max-height:0;overflow:hidden;mso-hide:all;" /><!--<![endif]-->`;

// ---------- bouwstenen ----------
export const lab = (t: string) => `<div class="vl-m" style="font-family:${SANS};font-size:10px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;color:#8a837a;line-height:1.4;">${t}</div>`;
export const val = (t: string) => `<div class="vl-t" style="font-family:${SANS};font-size:15px;font-weight:500;color:#1a1a1a;line-height:1.4;margin-top:2px;">${t}</div>`;
export const sub = (t: string) => `<div class="vl-m" style="font-family:${SANS};font-size:13px;color:#6b655e;line-height:1.45;margin-top:2px;">${t}</div>`;
// Link binnen een sub-regel: accent, onderstreept. nowrap = de link als geheel
// naar de volgende regel in plaats van midden in het adres af te breken.
export const subLink = (href: string, label: string, nowrap = false) => `<a class="vl-ac" href="${esc(href)}" style="color:${AC};text-decoration:underline;${nowrap ? "white-space:nowrap;" : ""}">${label}</a>`;
// Tegels links in een kaartregel: icoon (api/email-icon) of stapnummer.
export const tileIcon = (n: string) => dualImg(n, 30, 30, "display:block;");
export const tileNum = (k: number) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr><td class="vl-num" width="30" height="30" align="center" valign="middle" style="width:30px;height:30px;background:${hexOf(TILE)};border-radius:8px;font-family:${SANS};font-size:14px;font-weight:600;line-height:30px;color:${hexOf(INK)};text-align:center;">${k}</td></tr></table>`;
// Lege tegel = regel zonder icoonkolom (bijv. de bedrijfsgegevens op de factuur).
const row = (tile: string, body: string, last: boolean) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="${last ? "" : "vl-sep"}" style="border-collapse:collapse;${last ? "" : "border-bottom:1px solid #e9e3d9;"}"><tr>${tile ? `<td width="42" valign="top" style="width:42px;padding:14px 0;">${tile}</td>` : ""}<td valign="top" style="padding:14px 0;">${body}</td></tr></table>`;
// Bedragregel binnen een kaartregel: label links, bedrag rechts (factuur).
// total = eindbedrag: vet, in het accent. Zelfde als nKV in send-emails.
export const kv = (l: string, r: string, total = false) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin-top:4px;"><tr><td class="${total ? "vl-t" : "vl-m"}" valign="top" style="padding:0;font-family:${SANS};font-size:13px;line-height:1.45;color:${total ? "#1a1a1a" : "#6b655e"};${total ? "font-weight:600;" : ""}">${l}</td><td class="${total ? "vl-ac" : "vl-t"}" valign="top" align="right" style="padding:0 0 0 12px;white-space:nowrap;font-family:${SANS};font-size:13px;line-height:1.45;font-weight:${total ? 600 : 500};color:${total ? AC : "#1a1a1a"};">${r}</td></tr></table>`;
const cardWrap = (inner: string, pad: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="vl-card" style="border-collapse:separate;background:#f9f7f4;border:1px solid #ebe5dc;border-radius:16px;margin:0 0 20px;"><tr><td style="padding:${pad};">${inner}</td></tr></table>`;
// Kaart met regels: [tegel, inhoud]. string[] mag ook: een lijst die met
// filter(Boolean) of push is opgebouwd, leest TypeScript niet als tupel.
export const card = (rows: ([string, string] | string[])[]) => cardWrap(rows.map((r, i) => row(r[0], r[1], i === rows.length - 1)).join(""), "2px 20px");
// Kaart met een tijd links per regel (dagoverzicht "je afspraken voor morgen",
// send-reminders). Kolom breed genoeg voor "10:30 AM" (VS).
export const timeCard = (rows: [string, string][]) => cardWrap(rows.map((r, i) => {
  const last = i === rows.length - 1;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="${last ? "" : "vl-sep"}" style="border-collapse:collapse;${last ? "" : "border-bottom:1px solid #e9e3d9;"}"><tr><td class="vl-ac" width="76" valign="top" style="width:76px;padding:14px 8px 14px 0;white-space:nowrap;font-family:${SANS};font-size:15px;font-weight:600;line-height:1.4;color:${AC};">${r[0]}</td><td valign="top" style="padding:14px 0;">${r[1]}</td></tr></table>`;
}).join(""), "2px 20px");
// Rond kopicoon (check, hreceipt, hlink, ...), titel, één korte zin.
export const head = (icon: string, title: string, intro: string) => `<div style="text-align:center;">${dualImg(icon, 56, 56, "display:block;margin:0 auto 16px;")}</div><h2 class="vl-t" style="font-family:${DISP};font-weight:400;font-size:24px;line-height:1.25;margin:0 0 8px;text-align:center;color:#1a1a1a;">${title}</h2><p class="vl-m" style="font-family:${SANS};color:#6b655e;font-size:14px;line-height:1.55;text-align:center;margin:0 auto 24px;max-width:420px;">${intro}</p>`;
// Kopje boven een kaart of rij chips.
export const kicker = (t: string) => `<p class="vl-m" style="font-family:${SANS};font-size:10px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;color:#8a837a;line-height:1.4;margin:4px 0 10px 4px;">${t}</p>`;
// De boekingslink groot in een eigen kaart: het belangrijkste van de mail.
export const linkBox = (href: string, label: string, kick: string, caption: string) => cardWrap(`<div style="text-align:center;word-break:break-word;overflow-wrap:anywhere;">${lab(kick)}<div style="font-family:${DISP};font-size:21px;line-height:1.25;margin:6px 0 4px;"><a class="vl-ac" href="${esc(href)}" style="color:${AC};text-decoration:none;">${label}</a></div>${sub(caption)}</div>`, "18px 20px");
// Labels als losse chips; de spatie ertussen houdt ze uit elkaar waar een
// mailprogramma padding/marge van een span negeert (klassiek Outlook).
export const chips = (list: string[]) => `<div style="margin:0 0 18px 4px;line-height:1;">${list.map((t) => `<span class="vl-chip" style="display:inline-block;border:1px solid #e3dccf;background:#ffffff;border-radius:8px;padding:6px 10px;margin:0 6px 8px 0;font-family:${SANS};font-size:12px;color:#1a1a1a;line-height:1.3;">${t}</span>`).join(" ")}</div>`;
// Hoofdknop in het accent (wit op accent blijft ook in donkere modus leesbaar).
export const btn = (href: string, label: string) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 12px;border-collapse:separate;"><tr><td style="background:${AC};border-radius:8px;text-align:center;"><a href="${esc(href)}" style="display:inline-block;padding:13px 28px;font-family:${SANS};font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#ffffff;text-decoration:none;">${label}</a></td></tr></table>`;
// Tweede knop: wit met een accentrand.
export const btn2 = (href: string, label: string) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 12px;border-collapse:separate;"><tr><td class="vl-btn" style="background:#ffffff;border:1px solid ${hexOf(RING)};border-radius:8px;text-align:center;"><a class="vl-ac" href="${esc(href)}" style="display:inline-block;padding:12px 26px;font-family:${SANS};font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:${hexOf(INK)};text-decoration:none;">${label}</a></td></tr></table>`;
// Kleine grijze regel onder een knop.
export const note = (t: string) => `<p class="vl-m" style="font-family:${SANS};color:#8a837a;font-size:12px;line-height:1.5;text-align:center;margin:4px 0 0;">${t}</p>`;
// Gewone zin in de mail (bijv. "je proef is afgelopen").
export const para = (t: string) => `<p class="vl-m" style="font-family:${SANS};color:#6b655e;font-size:13px;line-height:1.55;text-align:center;margin:0 0 16px;">${t}</p>`;
// Afsluiting: vraagregel, lijn, Team Vellu. Nooit een persoonsnaam.
export const foot = (questions: string) => `<p class="vl-m" style="font-family:${SANS};color:#6b655e;font-size:13px;line-height:1.55;text-align:center;margin:20px 0 22px;">${questions}</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="vl-sep" style="border-collapse:collapse;border-top:1px solid #e8e0d5;"><tr><td style="padding-top:18px;text-align:center;"><div class="vl-t" style="font-family:${DISP};font-size:16px;letter-spacing:0.02em;color:#1a1a1a;">Team Vellu</div><div class="vl-m" style="font-family:${SANS};font-size:12px;color:#8a837a;margin-top:2px;">vellu.cc</div></td></tr></table>`;

// Verborgen eerste regel: wat de inbox onder het onderwerp toont. Zonder deze
// regel liet Gmail "vellu Hi Bloom Studio, Welcome to Vellu! ..." zien. De
// opvulling erna houdt de rest van de mail in de meeste inboxen uit de
// voorvertoning (&#8199;&#847; eerst, &shy; als laatste: Windows-Outlook kan
// &shy; als streepje tonen). Apple Mail op iOS en Yahoo kunnen toch een stuk
// van de mail erachter laten zien, dus laat de voorvertoningsregel nooit
// beginnen met dezelfde zin als de mail zelf.
const preheader = (t: string) => `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;color:transparent;">${esc(t)}${"&#8199;&#847;".repeat(100)}${"&shy;&nbsp;".repeat(50)}</div>`;

// Heel document met de donkere versie (zelfde aanpak als mailDoc in send-emails):
// color-scheme zegt "ik heb een eigen donkere versie", @media zet die neer.
// Outlook.com kleurt zelf om (data-ogsc): daar alleen de iconen wisselen.
export function teamMail(pre: string, inner: string) {
  const rules = `.vl-l{display:none!important}.vl-d{display:block!important;max-height:none!important}.vl-body,.vl-bg{background:#171513!important;color:#ece6de!important}.vl-t{color:#f3eee7!important}.vl-m{color:#a9a196!important}.vl-card{background:#24211e!important;border-color:#37322c!important}.vl-sep{border-color:#37322c!important}.vl-ac{color:${DK}!important}.vl-btn{background:#24211e!important;border-color:${hexOf(D_RING)}!important}.vl-num{background:${hexOf(D_TILE)}!important;color:${hexOf(D_INK)}!important}.vl-chip{background:#24211e!important;border-color:#37322c!important;color:#f3eee7!important}`;
  const og = `[data-ogsc] .vl-l{display:none!important}[data-ogsc] .vl-d{display:block!important;max-height:none!important}`;
  const wordmark = `<div style="text-align:center;margin-bottom:28px;"><h1 class="vl-t" style="font-family:${DISP};font-size:30px;font-weight:400;letter-spacing:0.02em;line-height:1.1;margin:0;color:#1a1a1a;">vellu</h1><div style="width:40px;height:1px;background:${AC};margin:12px auto 0;"></div></div>`;
  const body = `${preheader(pre)}<div class="vl-bg" style="font-family:${SANS};max-width:500px;margin:0 auto;padding:36px 20px 32px;color:#1a1a1a;">${wordmark}${inner}</div>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">${FONTS}<style>:root{color-scheme:light dark;supported-color-schemes:light dark;}@media (prefers-color-scheme:dark){${rules}}</style><style>${og}</style></head><body class="vl-body" style="margin:0;padding:0;">${body}</body></html>`;
}
