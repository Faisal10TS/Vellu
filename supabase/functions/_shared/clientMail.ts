// supabase/functions/_shared/clientMail.ts
// OPMAAK VAN DE KLANTMAILS BUITEN send-emails (08-12-2026): verjaardag
// (send-birthday-emails), stempelkaart (loyalty-notify), reviewverzoek
// (send-followups), reviewlink (request-review-link), "we missen je"
// (send-rebook-nudge) en de nieuwsbrief (send-newsletter). Zelfde opbouw als de
// klantmails in send-emails (nHead/nCard/nBtn + mailDoc): logo van de salon op
// een wit kaartje, rond kopicoon, korte titel, één zin, kaarten met een
// icoontegel per regel, één hoofdknop, en een donkere versie via de vl-klassen.
// Kleur = het accent van de salon; een heel licht accent wordt donkere inkt
// (zelfde regel als acOf in send-emails), anders verdwijnen knop en code.
// Iconen komen van vellu.cc/api/email-icon (hgift, hstar, hmail, hcalendar
// bestaan sinds 08-12-2026): eerst de frontend live, dan deze functies.
// Importeren altijd met spaties rond from (CLI-bundelvalkuil 06-12-2026):
//   import { clientKit } from "../_shared/clientMail.ts";

// Vellu-lettertypen (12-12-2026, Faisal: "the vellu font not that old one"):
// DM Sans voor tekst, Oswald voor titels en grote getallen, zoals de app en
// de website. Gmail laadt geen webfonts: daar een smalle systeemletter
// (Avenir Next Condensed op Apple, Arial Narrow op Windows, Roboto Condensed
// op Android), anders Arial. Zelfde stapels in send-emails en teamMail.ts.
const SANS = "'DM Sans',Helvetica,Arial,sans-serif";
const DISP = "'Oswald','Avenir Next Condensed','Arial Narrow','sans-serif-condensed',Arial,sans-serif";
const MONO = "'SFMono-Regular',Menlo,Consolas,'Courier New',monospace";
// @font-face binnen @media screen: klassiek Outlook (Word) negeert dat blok.
const FONTS = `<style>@media screen{@font-face{font-family:'DM Sans';font-style:normal;font-weight:200 800;src:url(https://www.vellu.cc/fonts/DMSans-latin.woff2) format('woff2');}@font-face{font-family:'Oswald';font-style:normal;font-weight:200 700;src:url(https://www.vellu.cc/fonts/Oswald-latin.woff2) format('woff2');}}</style>`;
const ICON_API = "https://www.vellu.cc/api/email-icon";
// Ophogen als api/email-icon.js een icoon anders tekent (een jaar cache per
// URL). 2 = agenda met puntjes, 11-12-2026. Zelfde getal als in send-emails.
const ICON_V = 3;

export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] as string));

// ---------- kleuren ----------
type RGB = number[];
const rgbOf = (h: string): RGB => [0, 2, 4].map((i) => parseInt(h.replace("#", "").slice(i, i + 2), 16));
const hexOf = (c: RGB) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const lum = (c: RGB) => { const l = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2]; };
// Accent van de salon; ongeldig = Vellu-goud, te licht (wit, pastel) = donkere inkt.
export const accentOf = (raw: unknown) => {
  const a = /^#[0-9a-fA-F]{6}$/.test(String(raw || "")) ? String(raw) : "#c9a96e";
  return lum(rgbOf(a)) > 0.72 ? "#3a3a3a" : a;
};

// Verborgen eerste regel voor de inbox (zie teamMail.ts). Leeg = geen.
const preheader = (t: string) => t ? `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;color:transparent;">${esc(t)}${"&#8199;&#847;".repeat(100)}${"&shy;&nbsp;".repeat(50)}</div>` : "";

export function clientKit(accentRaw: unknown) {
  const AC = accentOf(accentRaw);
  const acc = rgbOf(AC);
  // Accent als tekst in donkere modus: lichter tot 4,5:1 tegen de donkere kaart.
  const DK = (() => { const bg = lum([36, 33, 30]); let c: RGB = acc.map((v) => v * 0.75 + 255 * 0.25); for (let i = 0; i < 20 && (lum(c) + 0.05) / (bg + 0.05) < 4.5; i++) c = c.map((v) => v * 0.88 + 255 * 0.12); return hexOf(c); })();
  const D_RING = hexOf(acc.map((v, i) => v * 0.45 + [31, 28, 25][i] * 0.55));
  const RING = hexOf(acc.map((v) => v * 0.32 + 255 * 0.68));
  const icoUrl = (n: string, m: "light" | "dark") => `${ICON_API}?n=${n}&c=${AC.replace("#", "").toLowerCase()}&m=${m}&v=${ICON_V}`;
  // Licht zichtbaar, donker verborgen; doc() wisselt ze in donkere modus.
  const dualImg = (n: string, w: number, h: number, style: string) => `<img class="vl-l" src="${icoUrl(n, "light")}" width="${w}" height="${h}" alt="" style="${style}border:0;" /><!--[if !mso]><!--><img class="vl-d" src="${icoUrl(n, "dark")}" width="${w}" height="${h}" alt="" style="display:none;${style.replace(/display:[a-z-]+;/, "")}border:0;max-height:0;overflow:hidden;mso-hide:all;" /><!--<![endif]-->`;

  const lab = (t: string) => `<div class="vl-m" style="font-family:${SANS};font-size:10px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;color:#8a837a;line-height:1.4;">${t}</div>`;
  const val = (t: string) => `<div class="vl-t" style="font-family:${SANS};font-size:15px;font-weight:500;color:#1a1a1a;line-height:1.4;margin-top:2px;">${t}</div>`;
  const sub = (t: string) => `<div class="vl-m" style="font-family:${SANS};font-size:13px;color:#6b655e;line-height:1.45;margin-top:2px;">${t}</div>`;
  // Link in een zin: accent, onderstreept. href onbewerkt meegeven.
  const link = (href: string, label: string) => `<a class="vl-ac" href="${esc(href)}" style="color:${AC};text-decoration:underline;">${label}</a>`;
  const tile = (n: string) => dualImg(n, 30, 30, "display:block;");
  const cardWrap = (inner: string, pad: string, mb = 20) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="vl-card" style="border-collapse:separate;background:#f9f7f4;border:1px solid #ebe5dc;border-radius:16px;margin:0 0 ${mb}px;"><tr><td style="padding:${pad};">${inner}</td></tr></table>`;
  const row = (t: string, body: string, last: boolean) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="${last ? "" : "vl-sep"}" style="border-collapse:collapse;${last ? "" : "border-bottom:1px solid #e9e3d9;"}"><tr>${t ? `<td width="42" valign="top" style="width:42px;padding:14px 0;">${tile(t)}</td>` : ""}<td valign="top" style="padding:14px 0;">${body}</td></tr></table>`;
  // Kaart met regels: [icoon, inhoud]; null wordt overgeslagen.
  const card = (rows: ([string, string] | null | false)[]) => { const r = rows.filter(Boolean) as [string, string][]; return r.length ? cardWrap(r.map((x, i) => row(x[0], x[1], i === r.length - 1)).join(""), "2px 20px") : ""; };
  // Kaart met vrije tekst (nieuwsbrief): links uitgelijnd, gewone leesmaat.
  const textCard = (html: string) => cardWrap(`<div class="vl-t" style="font-family:${SANS};font-size:15px;line-height:1.65;color:#1a1a1a;word-break:break-word;overflow-wrap:anywhere;">${html}</div>`, "20px 22px");
  // Kortingscode groot in een eigen kaart, met stempels erboven als die er zijn.
  const codeBox = (kick: string, code: string, caption: string, top = "") => cardWrap(`<div style="text-align:center;">${top}${lab(kick)}<div class="vl-ac" style="font-family:${MONO};font-size:24px;font-weight:700;letter-spacing:0.12em;line-height:1.3;color:${AC};margin:6px 0 2px;word-break:break-all;">${esc(code)}</div>${sub(caption)}</div>`, "20px 20px");
  // Stempelkaart: gevulde en lege rondjes. Spatie ertussen voor mailprogramma's
  // die marge op een span negeren (klassiek Outlook toont ze dan als vierkantjes).
  const stamps = (filled: number, total: number) => `<div style="line-height:1;margin:0 0 12px;">${Array.from({ length: total }, (_, i) => `<span style="display:inline-block;width:14px;height:14px;border-radius:50%;margin:0 2px 4px;border:1.5px solid ${AC};background:${i < filled ? AC : "transparent"};"></span>`).join(" ")}</div>`;
  const stampCard = (filled: number, total: number, line: string) => cardWrap(`<div style="text-align:center;">${stamps(filled, total)}${sub(line)}</div>`, "16px 18px");
  // Rond kopicoon, titel, korte zin.
  const head = (icon: string, title: string, intro: string) => `${icon ? `<div style="text-align:center;">${dualImg(icon, 56, 56, "display:block;margin:0 auto 16px;")}</div>` : ""}<h2 class="vl-t" style="font-family:${DISP};font-weight:400;font-size:24px;line-height:1.25;margin:0 0 8px;text-align:center;color:#1a1a1a;">${title}</h2>${intro ? `<p class="vl-m" style="font-family:${SANS};color:#6b655e;font-size:14px;line-height:1.55;text-align:center;margin:0 auto 24px;max-width:420px;">${intro}</p>` : `<div style="height:16px;line-height:16px;font-size:0;">&nbsp;</div>`}`;
  // Hoofdknop in het accent (wit op accent blijft ook donker leesbaar).
  const btn = (href: string, label: string) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 12px;border-collapse:separate;"><tr><td style="background:${AC};border-radius:8px;text-align:center;"><a href="${esc(href)}" style="display:inline-block;padding:13px 28px;font-family:${SANS};font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#ffffff;text-decoration:none;">${label}</a></td></tr></table>`;
  // Tweede knop: wit met een accentrand.
  const btn2 = (href: string, label: string) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 12px;border-collapse:separate;"><tr><td class="vl-btn" style="background:#ffffff;border:1px solid ${RING};border-radius:8px;text-align:center;"><a class="vl-ac" href="${esc(href)}" style="display:inline-block;padding:12px 26px;font-family:${SANS};font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:${AC};text-decoration:none;">${label}</a></td></tr></table>`;
  // Kleine grijze regel onder een knop.
  const note = (t: string) => `<p class="vl-m" style="font-family:${SANS};color:#8a837a;font-size:12px;line-height:1.5;text-align:center;margin:4px 0 0;">${t}</p>`;
  // Gewone zin tussen de blokken.
  const para = (t: string) => `<p class="vl-m" style="font-family:${SANS};color:#6b655e;font-size:13px;line-height:1.55;text-align:center;margin:0 0 16px;">${t}</p>`;
  const space = (px: number) => `<div style="height:${px}px;line-height:${px}px;font-size:0;">&nbsp;</div>`;
  // Afsluiting: één zin, en onder een lijn de kleine regel (salon via Vellu,
  // afmelden). Zonder zin (t leeg) alleen wat lucht boven de lijn.
  const foot = (t: string, small = "") => `${t ? `<p class="vl-m" style="font-family:${SANS};color:#6b655e;font-size:13px;line-height:1.55;text-align:center;margin:24px 0 ${small ? 22 : 0}px;">${t}</p>` : space(28)}${small ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="vl-sep" style="border-collapse:collapse;border-top:1px solid #e8e0d5;"><tr><td class="vl-m" style="padding-top:16px;text-align:center;font-family:${SANS};font-size:11px;line-height:1.6;color:#8a837a;">${small}</td></tr></table>` : ""}`;

  // Kop: logo van de salon op een wit kaartje (logo's zijn voor wit getekend,
  // vaak een JPEG zonder transparantie), anders de naam als woordmerk; lijntje
  // in het accent eronder. Alleen de breedte begrenzen (zie lH in send-emails).
  const header = (logo: string | null, name: string) => logo
    ? `<div style="text-align:center;margin-bottom:28px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 12px;border-collapse:separate;"><tr><td style="background:#ffffff;border-radius:14px;padding:14px 18px;text-align:center;"><img src="${esc(logo)}" alt="${esc(name)}" style="width:auto;height:auto;max-width:180px;display:block;border:0;" /></td></tr></table><div style="width:40px;height:1px;background:${AC};margin:0 auto;"></div></div>`
    : `<div style="text-align:center;margin-bottom:28px;"><h1 class="vl-t" style="font-family:${DISP};font-size:24px;font-weight:400;letter-spacing:0.1em;line-height:1.25;margin:0;color:#1a1a1a;">${esc(name)}</h1><div style="width:40px;height:1px;background:${AC};margin:12px auto 0;"></div></div>`;

  // Heel document met de donkere versie (zelfde aanpak als mailDoc in send-emails).
  const doc = (o: { pre: string; logo: string | null; name: string }, inner: string) => {
    const rules = `.vl-l{display:none!important}.vl-d{display:block!important;max-height:none!important}.vl-body,.vl-bg{background:#171513!important;color:#ece6de!important}.vl-t{color:#f3eee7!important}.vl-m{color:#a9a196!important}.vl-card{background:#24211e!important;border-color:#37322c!important}.vl-sep{border-color:#37322c!important}.vl-ac{color:${DK}!important}.vl-btn{background:#24211e!important;border-color:${D_RING}!important}`;
    const og = `[data-ogsc] .vl-l{display:none!important}[data-ogsc] .vl-d{display:block!important;max-height:none!important}`;
    const body = `${preheader(o.pre)}<div class="vl-bg" style="font-family:${SANS};max-width:500px;margin:0 auto;padding:36px 20px 32px;color:#1a1a1a;">${header(o.logo, o.name)}${inner}</div>`;
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">${FONTS}<style>:root{color-scheme:light dark;supported-color-schemes:light dark;}@media (prefers-color-scheme:dark){${rules}}</style><style>${og}</style></head><body class="vl-body" style="margin:0;padding:0;">${body}</body></html>`;
  };

  return { AC, lab, val, sub, link, tile, card, textCard, codeBox, stamps, stampCard, head, btn, btn2, note, para, space, foot, doc };
}
