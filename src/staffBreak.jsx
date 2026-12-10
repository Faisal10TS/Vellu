// Pauze per teamlid (06-12-2026). Tammy Taylor Bonaire: "ze hebben niet
// dezelfde pauzes". De middagpauze van de salon werkt bij een teamaccount niet
// (de dag komt daar uit de werktijden van het team), dus elke medewerker kan
// per werkdag een eigen pauze krijgen. Zelfde sleutels als de middagpauze van
// de salon: working_hours[dag] = { closed, open, close, break_start?, break_end? }.
// Rekening mee gehouden in: boekingspagina (staffCoversWindow in ClientApp),
// book-appointment, reschedule-appointment, "+ Afspraak" (staffWindowsOn en de
// waarschuwingen) en de agenda (vrije gaten, grijs in de week). Een
// uitzonderingsdag kent geen pauze, net als bij de salon.
import { genTimes, fmtTime } from "./shared.jsx";

const OPTS = genTimes(15, 5, 23.5);
const toMin = (hm) => { const [h, m] = String(hm || "0:0").split(":").map(Number); return h * 60 + (m || 0); };

// Pauze alleen als hij binnen de werktijd valt (open < start < eind < close);
// anders weg, zodat er nooit kapotte sleutels worden opgeslagen (bijvoorbeeld
// na het verschuiven van begin- of eindtijd).
export function dayWithValidBreak(d) {
  if (!d || d.closed) return d;
  const next = { ...d };
  const open = next.open || "09:00", close = next.close || "17:30";
  const ok = next.break_start && next.break_end && open < next.break_start && next.break_start < next.break_end && next.break_end < close;
  if (!ok) { delete next.break_start; delete next.break_end; }
  return next;
}

// De pauze van een werkdag in minuten, of null.
export function breakMinutesOf(d) {
  if (!d || d.closed || !d.break_start || !d.break_end) return null;
  const start = toMin(d.break_start), end = toMin(d.break_end);
  return end > start ? { start, end } : null;
}

// Raakt [startMin, endMin) de pauze van deze werkdag?
export function overlapsBreak(d, startMin, endMin) {
  const b = breakMinutesOf(d);
  return !!b && startMin < b.end && endMin > b.start;
}

// Standaardpauze bij aanzetten: 12:00-13:00, of (past dat niet) het eerste
// halfuur na het begin van de werkdag.
function defaultBreak(open, close) {
  if (open < "12:00" && "13:00" < close) return { break_start: "12:00", break_end: "13:00" };
  const inside = OPTS.filter(x => x > open && x < close && /:(00|30)$/.test(x));
  return inside.length >= 2 ? { break_start: inside[0], break_end: inside[1] } : null;
}

const withCurrent = (list, cur) => (cur && !list.includes(cur) ? [...list, cur].sort() : list);

// Knop "Pauze" achter de tijden van een werkdag: aan = pauze erbij, nog eens
// = pauze weg. `day` is de dag zoals het formulier hem toont (open/close al
// ingevuld), onChange krijgt de nieuwe dag.
export function BreakChip({ day, onChange, lang, c, accent, small = false }) {
  const has = !!breakMinutesOf(day);
  const open = day?.open || "09:00", close = day?.close || "17:30";
  const label = lang === "nl" ? "Pauze" : lang === "es" ? "Pausa" : "Break";
  const toggle = () => {
    if (has) { const { break_start, break_end, ...rest } = day; onChange(rest); return; }
    const b = defaultBreak(open, close);
    if (b) onChange({ ...day, closed: false, open, close, ...b });
  };
  return (
    <button type="button" data-staff-break-toggle={has ? "on" : "off"} onClick={toggle}
      title={has ? (lang === "nl" ? "Pauze weghalen" : lang === "es" ? "Quitar pausa" : "Remove break") : (lang === "nl" ? "Pauze toevoegen" : lang === "es" ? "Añadir pausa" : "Add break")}
      style={{ padding: small ? "3px 8px" : "5px 10px", borderRadius: 8, fontSize: small ? 9 : 9.5, fontWeight: 600, letterSpacing: "0.05em", cursor: "pointer", whiteSpace: "nowrap", fontFamily: "var(--body-font, 'Jost', sans-serif)",
        border: `1px solid ${has ? accent : c.inputBorder}`, background: has ? `${accent}14` : "transparent", color: has ? accent : c.textMuted }}>
      {has ? <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>{label}<svg width="7" height="7" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg></span> : `+ ${label}`}
    </button>
  );
}

// Regel onder een werkdag met pauze: "Pauze [12:00] – [13:00]".
export function BreakLine({ day, onChange, lang, c, small = false, style, noLabel = false }) {
  const b = breakMinutesOf(day);
  if (!b) return null;
  const open = day.open || "09:00", close = day.close || "17:30";
  const sel = { background: c.bgCardHover, border: "1px solid " + c.inputBorder, borderRadius: small ? 6 : 8, padding: small ? "3px 4px" : "6px 8px", color: c.text, fontSize: small ? 10 : 11, fontFamily: "var(--body-font, 'Jost', sans-serif)", cursor: "pointer" };
  const setStart = (v) => {
    // Ligt het eind niet meer ná de nieuwe start: een half uur later.
    const later = OPTS.filter(x => x > v && x < close);
    onChange(dayWithValidBreak({ ...day, break_start: v, break_end: day.break_end <= v ? (later[1] || later[0] || day.break_end) : day.break_end }));
  };
  return (
    <div data-staff-break style={{ display: "flex", alignItems: "center", gap: small ? 4 : 6, ...style }}>
      {!noLabel && <span style={{ fontSize: small ? 9 : 9.5, color: c.textLabel, letterSpacing: "0.06em", textTransform: "uppercase" }}>{lang === "nl" ? "Pauze" : lang === "es" ? "Pausa" : "Break"}</span>}
      <select aria-label={lang === "nl" ? "Pauze van" : lang === "es" ? "Pausa desde" : "Break from"} value={day.break_start} onChange={e => setStart(e.target.value)} style={sel}>
        {withCurrent(OPTS.filter(x => x > open && x < close), day.break_start).map(t => <option key={t} value={t} style={{ background: c.selectBg }}>{fmtTime(t)}</option>)}
      </select>
      <span style={{ fontSize: small ? 10 : 11, color: c.textMuted }}>–</span>
      <select aria-label={lang === "nl" ? "Pauze tot" : lang === "es" ? "Pausa hasta" : "Break until"} value={day.break_end} onChange={e => onChange(dayWithValidBreak({ ...day, break_end: e.target.value }))} style={sel}>
        {withCurrent(OPTS.filter(x => x > day.break_start && x < close), day.break_end).map(t => <option key={t} value={t} style={{ background: c.selectBg }}>{fmtTime(t)}</option>)}
      </select>
    </div>
  );
}

// Eigen regel onder de tijden (telefoon en medewerkers-app): "+ Pauze", of
// "Pauze x [12:00] – [13:00]". Zo ziet elke werkdag er hetzelfde uit, ook als
// de tijden en de knop niet naast elkaar passen.
export function BreakRow({ day, onChange, lang, c, accent, small = false, style }) {
  return (
    <div data-staff-break-row style={{ display: "flex", alignItems: "center", gap: small ? 6 : 8, flexWrap: "wrap", ...style }}>
      <BreakChip day={day} onChange={onChange} lang={lang} c={c} accent={accent} small={small} />
      <BreakLine day={day} onChange={onChange} lang={lang} c={c} small={small} noLabel />
    </div>
  );
}
