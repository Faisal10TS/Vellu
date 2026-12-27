// Duur invullen in uren én minuten (26-12-2026, salon: "mester tin un option
// pa pone 1h of 60min, awoki ta minutes so"). Opgeslagen wordt nog altijd een
// aantal minuten; dit is alleen de vertaling van en naar de twee vakjes.
const MAX = 24 * 60;
const cap = (n) => String(Math.min(MAX, Math.round(n)));

// "90" -> { h: "1", m: "30" }, "60" -> { h: "1", m: "" }, "45" -> { h: "", m: "45" }
export function splitDur(value) {
  const n = value === "" || value == null ? NaN : Math.round(Number(value));
  if (!Number.isFinite(n) || n < 0) return { h: "", m: "" };
  const h = Math.floor(n / 60), m = n % 60;
  return { h: h ? String(h) : "", m: m || !h ? String(m) : "" };
}

// Wat er in een vakje mag staan: cijfers, en 1,5 / 1.5 / 1:30 / "1u30".
export const cleanDur = (s) => String(s).replace(/[hu:]+/gi, ":").replace(/[^\d.,:]/g, "").slice(0, 5);

// "1" = 60, "1,5" = 90, "1:30" = 90. Het cijferblok van een telefoon heeft geen
// dubbele punt, dus "1,30" is daar ook 1 uur 30 (1,25 / 1,50 / 1,75 = decimaal).
function hoursToMin(s) {
  const clock = s.match(/^(\d*)[:.,](\d\d)$/);
  if (clock && Number(clock[2]) < 60 && (s.includes(":") || !/^(25|50|75)$/.test(clock[2]))) return Number(clock[1] || 0) * 60 + Number(clock[2]);
  const [a, b] = s.split(":");
  return (parseFloat(a.replace(",", ".")) || 0) * 60 + (parseInt(b) || 0);
}

// De twee vakjes samen als minuten (tekst, zoals de formulieren het bewaren).
// Allebei leeg = "", zodat "niets ingevuld" iets anders blijft dan 0.
// Wie uit gewoonte minuten typt krijgt minuten: 60 of meer bij de minuten is de
// hele duur, en een geheel getal boven 12 in het urenvakje ook. Dat laatste
// alleen terwijl daar getypt wordt (`typed`), zodat bewaarde lange duren blijven.
export function joinDur(h, m, typed) {
  const hs = cleanDur(h), ms = cleanDur(m);
  if (!/\d/.test(hs + ms)) return "";
  if (typed === "h" && /^\d+$/.test(hs) && Number(hs) > 12) return cap(Number(hs));
  const mins = parseInt(ms) || 0;
  if (/[:.,]\d/.test(ms) && mins <= 12) return cap(hoursToMin(ms));
  return cap(mins >= 60 ? mins : hoursToMin(hs) + mins);
}

// Duur zoals KLANTEN hem zien (27-12-2026, profiles.duration_display, kaart
// Stijl in Instellingen): "minutes" = "90 min" (standaard), "hours" = "1 uur
// 30 min" (en/es "1 h 30 min"). Boekingspagina, de HTML voor crawlers en de
// bevestigingsmail; send-emails heeft een kopie (durTxt), houd die gelijk.
// Harde spaties binnen een deel, zodat een regel hoogstens tussen uur en min breekt.
const inHours = (display) => display === "hours";
const hourWord = (lang) => (lang === "nl" ? "uur" : "h");
export function fmtDur(minutes, lang, display) {
  const n = Math.round(Number(minutes));
  if (!inHours(display) || !(n >= 60)) return `${minutes} min`;
  const m = n % 60;
  return `${Math.floor(n / 60)}\u00a0${hourWord(lang)}${m ? ` ${m}\u00a0min` : ""}`;
}
// Bereik van varianten: "40–80 min", "1–2 uur" of "40 min – 1 uur 20 min"
// (past het niet op één regel, dan breekt het na het streepje).
export function fmtDurRange(lo, hi, lang, display) {
  if (lo === hi) return fmtDur(lo, lang, display);
  if (!inHours(display) || hi < 60) return `${lo}–${hi} min`;
  if (lo % 60 === 0 && hi % 60 === 0) return `${lo / 60}–${hi / 60}\u00a0${hourWord(lang)}`;
  return `${fmtDur(lo, lang, display).replace(/ /g, "\u00a0")}\u00a0– ${fmtDur(hi, lang, display)}`;
}
