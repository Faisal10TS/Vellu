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
