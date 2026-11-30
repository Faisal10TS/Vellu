// Weekweergave als tijdrooster (30-11-2026). TTNB, Esther: "i want the weekly
// plan to be duidelijker ... bunched up blocked times ariba den undia ... tin
// +3 ... Mane un day agenda pero e day agenda pone den week". Vroeger stond
// per dag eerst een stapel blokkade-chips en daaronder 2 (telefoon) of 5
// afspraken plus "+3". Nu: een urenkolom links en zeven dagkolommen, elke
// afspraak en elke blokkade op haar eigen tijd en zo hoog als ze duurt, net als
// de dagweergave. Niets wordt weggelaten.
//
// buildWeekDays() zet de agenda-gegevens om naar platte dagen (zelfde regels
// als de oude weekweergave en de dagweergave: welke blokkade waar telt, wie
// vrij is, wanneer een dag "gesloten" is). WeekTimeGrid tekent ze.
import { useLayoutEffect, useRef, useState } from "react";
import { blockAppliesOn, fmtTime, DEFAULT_HOURS } from "./shared.jsx";

const toMin = (t) => { const [h, m] = String(t || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
const pad2 = (n) => String(n).padStart(2, "0");
const L = (lang, nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
const isTimeRow = (startT, endT) => !!(startT && endT);

// Korte tijd voor smalle plekken: in de VS "10:00 AM" -> "10a", "11:30 PM" -> "11:30p";
// elders ongewijzigd ("10:00").
const shortTime = (hm) => fmtTime(hm).replace(":00 ", " ").replace(/s?([AP])M$/i, (_, x) => x.toLowerCase()).replace(/ ([ap])$/, "$1");

// Telefoon + twee mensen tegelijk: een baan is dan ~20px breed en "10:00"
// werd "1...". Compact: het uur vet en de minuten klein erboven ("10⁰⁰"),
// in de VS "10a" / "11:30a".
function CompactTime({ hm, style }) {
  const t = fmtTime(hm);
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (!m) return <span style={style}>{t.replace(":00", "").replace(/\s?([AP])M$/i, (_, x) => x.toLowerCase())}</span>;
  return <span style={{ letterSpacing: "-0.04em", ...style }}>{m[1]}<span style={{ fontSize: "0.66em", verticalAlign: "0.42em" }}>{m[2]}</span></span>;
}

// Werkvenster van één dag (voor de lichte arcering buiten werktijd).
// Met medewerkerfilter: haar werktijden (of haar/salonbrede uitzonderingen,
// die dan het weekrooster vervangen). Zonder filter: de openingstijden, en
// bij een teamsalon de werktijden van het hele team bij elkaar (TTNB heeft
// alle openingstijden op "gesloten" en werkt alleen met teamtijden).
// Uitzonderingen komen er zonder filter bovenop. null = niemand werkt.
export function workWindowOf({ dow, salonData, agendaStaff, exceptions = [], offIds = [] }) {
  const staffList = salonData.staff || [];
  // Zelfde terugval als het boeken (staffWindowsOn/hoursForDate): geen
  // eigen dagrooster = de openingstijden; geen openingstijden = de standaard.
  const bh = salonData.business_hours?.[dow] || DEFAULT_HOURS[dow];
  const openWh = (wh) => (wh && !wh.closed ? [{ open: wh.open || "08:00", close: wh.close || "20:00" }] : []);
  const exc = exceptions.map(ex => ({ open: ex.open || "08:00", close: ex.close || "20:00" }));
  let wins;
  if (agendaStaff) {
    const sm = staffList.find(s => s.id === agendaStaff);
    wins = exc.length ? exc : openWh(sm?.working_hours?.[dow] || bh);
  } else {
    const team = salonData.account_type === "team" && staffList.length > 0;
    // Wie die dag de hele dag vrij is, telt niet mee (anders lijkt de dag open).
    // Alleen actieve teamleden (zoals getEffectiveHours op de boekingspagina):
    // een uitgezette stylist maakt haar oude dagen niet "open".
    const base = team ? staffList.filter(s => s.active !== false && !offIds.includes(s.id)).flatMap(s => openWh(s.working_hours?.[dow] || bh)) : openWh(bh);
    wins = [...exc, ...base];
  }
  if (!wins.length) return null;
  return { open: Math.min(...wins.map(w => toMin(w.open))), close: Math.max(...wins.map(w => toMin(w.close))) };
}

// dates: ["YYYY-MM-DD" x7]; appts: de agenda-rijen zoals de dagweergave ze
// krijgt (filteredAgendaAppts: met filter gesplitst in deelblokken per stylist).
export function buildWeekDays({ dates, salonData, appts, agendaStaff, exceptionsFor, todayStr, c, accent }) {
  const staffNameById = (id) => (salonData.staff || []).find(sm => sm.id === id)?.name || "";
  // Wie hoort bij de kaart (review 30-11): zonder filter en met meer dan één
  // stylist staat de naam ALTIJD op de kaart (voor de behandeling), anders
  // weet je bij twee kaarten naast elkaar niet van wie welke is. Een
  // gedeelde boeking: "Esther +1". Met filter is het haar eigen week: geen
  // naam nodig (en de eerste naam van een gedeelde boeking zou fout zijn).
  const multiStaff = (salonData.staff || []).length > 1;
  const staffLabelOf = (a) => {
    if (agendaStaff || !multiStaff) return "";
    // Ontdubbelen: oude boekingen hebben soms "Lady, Lady" (vóór 05-10-2026).
    const names = [...new Set(String(a.staff_name || "").split(",").map(x => x.trim()).filter(Boolean))];
    return names.length ? names[0] + (names.length > 1 ? ` +${names.length - 1}` : "") : "";
  };
  // "Gesloten" alleen voor een blokkade die voor iedereen geldt (of, met
  // filter, voor haar). De vrije dag van één stylist (zonder filter) is "Vrij".
  const closesHere = (staffId) => !staffId || staffId === agendaStaff;
  return dates.map((ds) => {
    const dow = new Date(ds + "T12:00:00").getDay();
    const ov = salonData.day_overrides?.[ds];
    const blockMatchesStaff = !!ov && ov.type === "blocked" && (!agendaStaff || !ov.staff_id || ov.staff_id === agendaStaff);
    // Dienst-blokkades ("geen brows vandaag") blokkeren geen tijd: alleen een
    // schaartje in de dagkop, zoals in de oude week- en de dagweergave.
    const staffBlocksHere = (salonData.staff_blocks || [])
      .filter(b => blockAppliesOn(b, ds) && !b.service_id && (!agendaStaff || !b.staff_id || b.staff_id === agendaStaff));
    const serviceBlocked = (salonData.staff_blocks || [])
      .some(b => blockAppliesOn(b, ds) && b.service_id && (!agendaStaff || !b.staff_id || b.staff_id === agendaStaff));

    const legacyFull = blockMatchesStaff && !isTimeRow(ov.block_time_start, ov.block_time_end) ? ov : null;
    const legacyCloses = !!legacyFull && closesHere(legacyFull.staff_id);
    const fullRows = staffBlocksHere.filter(b => !isTimeRow(b.block_time_start, b.block_time_end));
    const closingRow = fullRows.find(b => closesHere(b.staff_id));
    const closed = legacyCloses || !!closingRow;
    const closedBy = (legacyCloses ? (legacyFull.staff_name || staffNameById(legacyFull.staff_id)) : "") || (closingRow ? staffNameById(closingRow.staff_id) : "");
    const offNames = [...new Set([
      ...(legacyFull && !legacyCloses ? [legacyFull.staff_name || staffNameById(legacyFull.staff_id)] : []),
      ...fullRows.filter(b => !closesHere(b.staff_id)).map(b => staffNameById(b.staff_id)),
    ].filter(Boolean))];

    const timeBlocks = [];
    if (blockMatchesStaff && isTimeRow(ov.block_time_start, ov.block_time_end)) {
      timeBlocks.push({ key: `owner-${ds}`, start: toMin(ov.block_time_start), end: toMin(ov.block_time_end), timeStart: ov.block_time_start, timeEnd: ov.block_time_end, staffName: ov.staff_name || staffNameById(ov.staff_id) || "", reason: ov.reason || "", row: null });
    }
    for (const b of staffBlocksHere) {
      if (!isTimeRow(b.block_time_start, b.block_time_end)) continue;
      timeBlocks.push({ key: `sb-${b.id}`, start: toMin(b.block_time_start), end: toMin(b.block_time_end), timeStart: b.block_time_start, timeEnd: b.block_time_end, staffName: staffNameById(b.staff_id), reason: b.reason || "", row: b });
    }

    const events = (appts || []).filter(a => a.date === ds).map(a => {
      const start = toMin(a.time);
      const dur = Math.max(15, parseInt(a.service_duration || 60) || 60);
      const cancelled = a.status === "cancelled" || a.status === "no_show";
      const color = cancelled ? c.danger : a.status === "completed" ? c.success : a.status === "pending_payment" ? c.warning : accent;
      return { key: `${a._slotKey || a.id}`, start, end: start + dur, a, color, cancelled, staffLabel: staffLabelOf(a) };
    }).sort((x, y) => x.start - y.start || x.end - y.end);

    return {
      ds, dow, isToday: ds === todayStr, dayNum: Number(ds.slice(8, 10)),
      closed, closedBy, offNames, serviceBlocked, timeBlocks, events,
      window: workWindowOf({ dow, salonData, agendaStaff, exceptions: exceptionsFor ? exceptionsFor(ds, agendaStaff) : [],
        offIds: [...(legacyFull && legacyFull.staff_id ? [legacyFull.staff_id] : []), ...fullRows.filter(b => b.staff_id).map(b => b.staff_id)] }),
    };
  });
}

// Banen naast elkaar bij overlap (twee stylisten tegelijk), zelfde regel als de
// dagweergave: elk item in de laagste vrije kolom van zijn overlapcluster.
function lanesOf(items) {
  const map = new Map();
  const sorted = [...items].sort((x, y) => x.start - y.start || x.end - y.end);
  let cluster = [], clusterEnd = -1;
  const flush = () => {
    if (!cluster.length) return;
    const colEnds = [];
    for (const ev of cluster) {
      let col = 0;
      while (col < colEnds.length && colEnds[col] > ev.start) col++;
      colEnds[col] = ev.end;
      ev._col = col;
    }
    for (const ev of cluster) map.set(ev.key, { col: ev._col, cols: colEnds.length });
    cluster = []; clusterEnd = -1;
  };
  for (const ev of sorted) {
    if (cluster.length && ev.start >= clusterEnd) flush();
    cluster.push(ev);
    clusterEnd = Math.max(clusterEnd, ev.end);
  }
  flush();
  return map;
}

export default function WeekTimeGrid({ days, c, accent, lang, isMobile, nowDs, nowMin, todayInk, selectedDs, onDayClick, onApptClick, onBlockClick }) {
  const DAY_HEADERS = lang === "nl" ? ["Ma", "Di", "Wo", "Do", "Vr", "Za", "Zo"] : lang === "es" ? ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] : ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
  // Telefoon: zeven kolommen in 390px was te krap (Faisal 30-11: "cramped"),
  // dus daar is de week een strook die je opzij veegt: ~3 dagen tegelijk,
  // de urenkolom blijft staan, opent op vandaag. Nog steeds alles in één
  // weergave, niet dag voor dag.
  const HOUR_H = isMobile ? 56 : 60;
  const RAIL = isMobile ? 38 : 52;
  const PEEK = 14;                   // stukje van de volgende dag: "er is meer"
  const scrollRef = useRef(null);
  const [vw, setVw] = useState(0);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !isMobile) return undefined;
    const read = () => setVw(el.clientWidth);
    read();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(read) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [isMobile]);
  // Precies drie hele dagen + een randje van de vierde, op elk toestel.
  const DAY_W = vw ? Math.max(84, Math.floor((vw - RAIL - PEEK) / 3)) : 104;
  // Ruimte achter zondag zodat ook de laatste dag netjes vooraan uitlijnt.
  const TAIL = vw ? Math.max(0, vw - RAIL - 3 * DAY_W) : 0;
  const M = isMobile ? 3 : 4;        // marge links/rechts in een dagkolom
  const LG = 2;                      // ruimte tussen banen
  const GAP = isMobile ? 1 : 2;      // verticale ruimte tussen kaarten
  const PAD_V = 3;
  const LH = isMobile ? 12 : 14;     // vaste regelhoogte: zo weten we wat er past
  const MIN_APPT_H = LH + 2 * PAD_V;
  const MIN_BLOCK_H = isMobile ? 12 : 14;
  const weekKey = days[0]?.ds;
  const todayIdx = days.findIndex(d => d.isToday);
  // Nieuwe week (of eerste keer): naar vandaag, anders naar maandag.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !isMobile || !vw) return;
    el.scrollLeft = Math.max(0, todayIdx) * DAY_W;
  }, [weekKey, isMobile, vw > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  // Eén venster voor de hele week: van het vroegste begin tot het laatste
  // einde (werktijden, afspraken en blokkades), afgerond op hele uren.
  let lo = Infinity, hi = -Infinity;
  for (const d of days) {
    if (d.window) { lo = Math.min(lo, d.window.open); hi = Math.max(hi, d.window.close); }
    for (const e of [...d.events, ...d.timeBlocks]) { lo = Math.min(lo, e.start); hi = Math.max(hi, e.end); }
  }
  if (!Number.isFinite(lo)) { lo = 9 * 60; hi = 17 * 60; }
  const startHour = Math.max(0, Math.floor(lo / 60));
  const endHour = Math.min(24, Math.max(startHour + 1, Math.ceil(hi / 60)));
  const dayStart = startHour * 60;
  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);
  const toPx = (min) => ((min - dayStart) / 60) * HOUR_H;

  // Per dag: banen + verticale plaatsing waarbij kaarten nooit over elkaar
  // vallen (een kort tijdvak lager dan de minimale kaarthoogte schuift de
  // volgende kaart in dezelfde baan een paar px omlaag, zoals in de dagweergave).
  const laid = days.map(d => {
    const items = [
      ...d.timeBlocks.map(b => ({ key: `blk:${b.key}`, start: b.start, end: b.end, minH: MIN_BLOCK_H, kind: "block", b })),
      ...d.events.map(e => ({ key: `apt:${e.key}`, start: e.start, end: e.end, minH: MIN_APPT_H, kind: "appt", e })),
    ];
    const lanes = lanesOf(items);
    const span = (key) => { const l = lanes.get(key); return !l || l.cols <= 1 ? [0, 1] : [l.col / l.cols, (l.col + 1) / l.cols]; };
    const placed = [];
    const out = [];
    for (const it of [...items].sort((x, y) => x.start - y.start || x.end - y.end)) {
      const [x0, x1] = span(it.key);
      let top = toPx(it.start);
      for (const p of placed) if (p.x0 < x1 && p.x1 > x0 && p.bottom + GAP > top) top = p.bottom + GAP;
      const height = Math.max(it.minH, toPx(it.end) - GAP - top);
      placed.push({ x0, x1, top, bottom: top + height });
      out.push({ ...it, top, height, lane: lanes.get(it.key) || { col: 0, cols: 1 } });
    }
    return { d, items: out };
  });
  const bodyH = Math.max(hours.length * HOUR_H, ...laid.flatMap(x => x.items.map(i => i.top + i.height + 2)));

  const laneStyle = (lane) => {
    if (!lane || lane.cols <= 1) return { left: M, right: M };
    const colW = `((100% - ${2 * M}px - ${LG * (lane.cols - 1)}px) / ${lane.cols})`;
    return { left: `calc(${M}px + ${lane.col} * (${colW} + ${LG}px))`, width: `calc(${colW})` };
  };
  const one = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", lineHeight: `${LH}px` };
  const hatch = { backgroundColor: `${c.text}1f`, backgroundImage: `repeating-linear-gradient(45deg, transparent 0 6px, ${c.text}1a 6px 9px)` };
  const anyAllDay = days.some(d => d.closed || d.offNames.length > 0);
  const fs = isMobile ? 10.5 : 11;
  const cols = isMobile ? `${RAIL}px repeat(7, ${DAY_W}px)` : `${RAIL}px repeat(7, minmax(0, 1fr))`;
  // Linkerkolom blijft staan bij opzij vegen: dekkende achtergrond nodig.
  const railBg = `linear-gradient(${c.inputBg}, ${c.inputBg}), ${c.bg}`;
  const stick = isMobile ? { position: "sticky", left: 0, zIndex: 6, background: railBg } : {};
  const dayKey = (ds, e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onDayClick(ds); } };

  return (
    <div data-week-grid data-week-timegrid className="vl-card" style={{ marginBottom: 20, overflow: "hidden" }}>
      <div ref={scrollRef} data-week-scroll style={isMobile ? { overflowX: "auto", scrollSnapType: "x mandatory", scrollPaddingLeft: RAIL, overscrollBehaviorX: "contain" } : undefined}>
      <div style={isMobile ? { width: RAIL + 7 * DAY_W + TAIL } : undefined}>
      {/* Dagkoppen: tik = die dag in de dagweergave */}
      <div style={{ display: "grid", gridTemplateColumns: cols, background: c.inputBg, borderBottom: `1px solid ${c.border}` }}>
        <div style={stick} />
        {days.map((d, i) => (
          <div key={d.ds} data-week-day={d.ds} role="button" tabIndex={0} onClick={() => onDayClick(d.ds)} onKeyDown={e => dayKey(d.ds, e)}
            title={L(lang, "Open deze dag", "Open this day", "Abrir este día")}
            style={{ textAlign: "center", padding: isMobile ? "7px 0 6px" : "9px 2px 8px", cursor: "pointer", position: "relative", scrollSnapAlign: "start", borderLeft: `1px solid ${c.border}`, background: selectedDs === d.ds ? `${accent}18` : "transparent" }}>
            <div style={{ fontSize: 9, fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: d.isToday ? accent : c.textLabel, marginBottom: 3 }}>{DAY_HEADERS[i]}</div>
            <div style={{ fontSize: 13, fontWeight: d.isToday ? 700 : 500, height: 24, minWidth: 26, display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: 7, color: d.isToday ? todayInk : c.text, background: d.isToday ? accent : "transparent", padding: "0 4px" }}>{d.dayNum}</div>
            {d.serviceBlocked && (
              <div title={L(lang, "Behandeling geblokkeerd op deze dag: tik voor details", "A treatment is blocked this day: tap for details", "Tratamiento bloqueado este día: toca para ver")} style={{ position: "absolute", top: 3, right: 3, display: "flex" }}>
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke={c.danger} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><line x1="20" y1="4" x2="8.12" y2="15.88" /><line x1="14.47" y1="14.48" x2="20" y2="20" /><line x1="8.12" y1="8.12" x2="12" y2="12" /></svg>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Hele-dag-regel: gesloten / vrij, los boven het rooster */}
      {anyAllDay && (
        <div data-week-allday style={{ display: "grid", gridTemplateColumns: cols, borderBottom: `1px solid ${c.border}` }}>
          <div style={{ ...stick, fontSize: 8, color: c.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", display: "flex", alignItems: "center", justifyContent: "flex-end", padding: "0 4px", textAlign: "right", lineHeight: 1.1 }}>{isMobile ? "" : L(lang, "Hele dag", "All day", "Todo el día")}</div>
          {days.map(d => (
            <div key={d.ds} onClick={() => onDayClick(d.ds)} style={{ borderLeft: `1px solid ${c.border}`, padding: isMobile ? "3px 3px" : "4px 4px", minWidth: 0, cursor: "pointer" }}>
              {d.closed ? (
                <div title={d.closedBy || ""} style={{ background: `${c.danger}18`, border: `1px solid ${c.danger}44`, borderRadius: 4, padding: "3px 4px", textAlign: "center", minWidth: 0 }}>
                  <div style={{ fontSize: 9, fontWeight: 700, color: c.danger, letterSpacing: "0.04em", textTransform: "uppercase", ...one, lineHeight: "12px" }}>{L(lang, "Gesloten", "Closed", "Cerrado")}</div>
                  {d.closedBy && <div style={{ fontSize: 9, color: c.danger, opacity: 0.85, ...one, lineHeight: "12px" }}>{d.closedBy}</div>}
                </div>
              ) : d.offNames.length > 0 ? (
                <div title={d.offNames.join(", ")} style={{ background: `${c.danger}10`, border: `1px dashed ${c.danger}44`, borderRadius: 4, padding: "3px 4px", textAlign: "center", minWidth: 0 }}>
                  <div style={{ fontSize: 9, fontWeight: 700, color: c.danger, letterSpacing: "0.04em", textTransform: "uppercase", ...one, lineHeight: "12px" }}>{L(lang, "Vrij", "Off", "Libre")}</div>
                  <div style={{ fontSize: 9, color: c.danger, opacity: 0.85, ...one, lineHeight: "12px" }}>{d.offNames.join(", ")}</div>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {/* Rooster */}
      <div style={{ display: "grid", gridTemplateColumns: cols, position: "relative" }}>
        <div style={{ position: "relative", height: bodyH, background: c.inputBg, ...stick, ...(isMobile ? { position: "sticky", borderRight: `1px solid ${c.border}` } : {}) }}>
          {hours.map((h, i) => (
            <div key={h} style={{ position: "absolute", top: i * HOUR_H, left: 0, right: 0, height: HOUR_H, padding: isMobile ? "4px 5px 0 0" : "5px 6px 0 0", fontSize: isMobile ? 9.5 : 10, color: c.textMuted, textAlign: "right", fontVariantNumeric: "tabular-nums", boxSizing: "border-box" }}>
              {isMobile ? shortTime(`${pad2(h)}:00`) : fmtTime(`${pad2(h)}:00`)}
            </div>
          ))}
        </div>
        {laid.map(({ d, items }) => {
          const w = d.window;
          return (
            <div key={d.ds} data-week-col={d.ds} onClick={() => onDayClick(d.ds)}
              style={{ position: "relative", height: bodyH, borderLeft: `1px solid ${c.border}`, cursor: "pointer", minWidth: 0, overflow: "hidden", background: d.isToday ? `${accent}0a` : "transparent" }}>
              {/* uurlijnen */}
              {hours.map((h, i) => i > 0 && <div key={h} style={{ position: "absolute", top: i * HOUR_H, left: 0, right: 0, borderTop: `1px dashed ${c.border}` }} />)}
              {/* buiten werktijd: licht grijs; een gesloten dag: grijs gearceerd */}
              {d.closed ? (
                <div aria-hidden="true" style={{ position: "absolute", inset: 0, ...hatch, opacity: 0.8 }} />
              ) : !w ? (
                <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: `${c.text}0d` }} />
              ) : (
                <>
                  {w.open > dayStart && <div aria-hidden="true" style={{ position: "absolute", top: 0, left: 0, right: 0, height: toPx(w.open), background: `${c.text}0d` }} />}
                  {w.close < endHour * 60 && <div aria-hidden="true" style={{ position: "absolute", top: toPx(w.close), left: 0, right: 0, bottom: 0, background: `${c.text}0d` }} />}
                </>
              )}
              {/* nu-lijn */}
              {nowDs === d.ds && nowMin >= dayStart && nowMin <= endHour * 60 && (
                <div data-now-line style={{ position: "absolute", left: 0, right: 0, top: toPx(nowMin), height: 2, background: accent, zIndex: 4, pointerEvents: "none" }}>
                  <div style={{ position: "absolute", left: -3, top: -3, width: 8, height: 8, borderRadius: "50%", background: accent }} />
                </div>
              )}
              {items.map(it => {
                const lane = laneStyle(it.lane);
                const narrow = it.lane.cols > 1;
                // Drie of meer banen op de telefoon (~30px): afknippen zonder
                // "..." (dat puntje kost drie letters) en de tijd compact.
                const tight = isMobile && it.lane.cols > 2;
                const short = isMobile && narrow; // twee banen: voornaam + medewerker
                const txt = tight ? { ...one, textOverflow: "clip" } : one;
                const lines = Math.max(1, Math.floor((it.height - 2 * PAD_V) / LH));
                if (it.kind === "block") {
                  const b = it.b;
                  const who = b.staffName || L(lang, "Iedereen", "Everyone", "Todos");
                  const editable = !!b.row;
                  const tf = isMobile ? shortTime : fmtTime;
                  const timeTxt = narrow ? tf(b.timeStart) : `${tf(b.timeStart)}–${tf(b.timeEnd)}`;
                  return (
                    <div key={it.key} data-week-block title={`${fmtTime(b.timeStart)}–${fmtTime(b.timeEnd)} · ${who}${b.reason ? ` · ${b.reason}` : ""}`}
                      onClick={editable ? (e) => { e.stopPropagation(); onBlockClick(b.row); } : undefined}
                      style={{ position: "absolute", top: it.top, height: it.height, ...lane, ...hatch, border: `1px dashed ${c.text}55`, borderRadius: 4, padding: `${PAD_V}px ${tight ? 1 : isMobile ? 4 : 5}px`, overflow: "hidden", zIndex: 1, boxSizing: "border-box", cursor: editable ? "pointer" : "inherit" }}>
                      {it.height - 2 * PAD_V >= LH - 2 && <div style={{ fontSize: isMobile ? 9.5 : 10, fontWeight: 700, color: c.textSub, fontVariantNumeric: "tabular-nums", ...txt }}>{tight ? <CompactTime hm={b.timeStart} /> : timeTxt}</div>}
                      {lines >= 2 && <div style={{ fontSize: isMobile ? 9.5 : 10, color: c.textSub, ...txt }}>{short ? who.split(/[ ,]/)[0] : who}</div>}
                      {!short && lines >= 3 && b.reason && <div style={{ fontSize: 10, color: c.textSub, fontStyle: "italic", ...one }}>{b.reason}</div>}
                    </div>
                  );
                }
                const { a, color, cancelled } = it.e;
                const endTxt = `${pad2(Math.floor(it.e.end / 60) % 24)}:${pad2(it.e.end % 60)}`;
                const tf = isMobile ? shortTime : fmtTime;
                const timeTxt = narrow ? tf(a.time) : `${tf(a.time)}–${tf(endTxt)}`;
                const name = short ? (a.client_name || "").split(" ")[0] : (a.client_name || "");
                const staff = a._unassigned ? L(lang, "Geen medewerker", "No stylist", "Sin estilista") : it.e.staffLabel;
                const svc = (a.service_name || "").split(" — ")[0];
                // Regels op volgorde van belang; wat niet past valt weg (de
                // tooltip en het afspraakvenster tonen alles).
                // Stylist vóór de behandeling: bij een korte kaart blijft zij staan.
                const rows = short ? [name, staff] : staff ? [name, staff, svc] : [name, svc];
                // Past de stylistregel niet (kaart van 45 min), dan komt zij op
                // de tijdregel: "14:00 Esther". Zo staat zij op elke kaart.
                const staffIdx = staff ? rows.indexOf(staff) : -1;
                const staffOnTime = !tight && staffIdx >= 0 && staffIdx >= lines - 1;
                const shownRows = (staffOnTime ? rows.filter((_, i) => i !== staffIdx) : rows).slice(0, lines - 1);
                const strike = cancelled ? { textDecoration: "line-through" } : {};
                return (
                  <div key={it.key} data-week-appt role="button" tabIndex={0}
                    title={`${fmtTime(a.time)}–${fmtTime(endTxt)} · ${a.client_name || ""} · ${a.service_name || ""}${a.staff_name ? ` · ${a.staff_name}` : ""}`}
                    onClick={(e) => { e.stopPropagation(); onApptClick(a); }}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onApptClick(a); } }}
                    style={{ position: "absolute", top: it.top, height: it.height, ...lane, zIndex: 2, boxSizing: "border-box",
                      background: `linear-gradient(${color}1c, ${color}1c), ${c.bg}`, borderLeft: `3px solid ${color}`, borderRadius: 4,
                      padding: `${PAD_V}px ${tight ? 1 : isMobile ? 4 : 5}px`, overflow: "hidden", cursor: "pointer", opacity: cancelled ? 0.55 : 1 }}>
                    {!tight && lines === 1 ? (
                      <div style={{ fontSize: fs, ...one }}>
                        <span style={{ fontWeight: 700, color, fontVariantNumeric: "tabular-nums", ...strike }}>{isMobile ? shortTime(a.time) : fmtTime(a.time)}</span>
                        {/* Eén regel: stylist direct na de tijd, zodat zij er altijd op staat; de klantnaam mag afgekapt worden. */}
                        {staff && <span style={{ color, fontWeight: 700, marginLeft: 5 }}>{staff}</span>}
                        <span style={{ color: c.text, fontWeight: 500, marginLeft: 5, ...strike }}>{name}</span>
                      </div>
                    ) : (
                      <>
                        <div style={{ fontSize: isMobile ? 9.5 : 10.5, fontWeight: 700, color, fontVariantNumeric: "tabular-nums", ...txt, ...strike }}>{tight ? <CompactTime hm={a.time} /> : staffOnTime ? <>{tf(a.time)}<span style={{ marginLeft: 5 }}>{staff}</span></> : timeTxt}</div>
                        {shownRows.map((row, ri) => row ? (
                          <div key={ri} style={{ fontSize: ri === 0 ? fs : (isMobile ? 9.5 : 10), fontWeight: ri === 0 ? 500 : (row === staff ? 700 : 400), color: ri === 0 ? c.text : (row === staff ? color : c.textSub), ...txt, ...(ri === 0 ? strike : {}) }}>{row}</div>
                        ) : null)}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      </div>
      </div>
    </div>
  );
}
