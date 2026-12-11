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
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { blockAppliesOn, fmtTime, DEFAULT_HOURS, partLabelOf } from "./shared.jsx";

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
  // Pauze (06-12-2026): met filter die van haar (of de salon als ze geen eigen
  // dagrooster heeft); zonder filter alleen bij een salon zonder team (bij een
  // team werkt een ander misschien door). Een uitzonderingsdag kent geen pauze.
  let pauzeDag = null;
  if (agendaStaff) {
    const sm = staffList.find(s => s.id === agendaStaff);
    wins = exc.length ? exc : openWh(sm?.working_hours?.[dow] || bh);
    if (!exc.length) pauzeDag = sm?.working_hours?.[dow] || bh;
  } else {
    const team = salonData.account_type === "team" && staffList.length > 0;
    // Wie die dag de hele dag vrij is, telt niet mee (anders lijkt de dag open).
    // Alleen actieve teamleden (zoals getEffectiveHours op de boekingspagina):
    // een uitgezette stylist maakt haar oude dagen niet "open".
    const base = team ? staffList.filter(s => s.active !== false && !offIds.includes(s.id)).flatMap(s => openWh(s.working_hours?.[dow] || bh)) : openWh(bh);
    wins = [...exc, ...base];
    if (!team && !exc.length) pauzeDag = bh;
  }
  if (!wins.length) return null;
  const pauze = pauzeDag && !pauzeDag.closed && pauzeDag.break_start && pauzeDag.break_end && pauzeDag.break_end > pauzeDag.break_start
    ? { start: toMin(pauzeDag.break_start), end: toMin(pauzeDag.break_end) } : null;
  return { open: Math.min(...wins.map(w => toMin(w.open))), close: Math.max(...wins.map(w => toMin(w.close))), pauze };
}

// dates: ["YYYY-MM-DD" x7]; appts: de agenda-rijen zoals de dagweergave ze
// krijgt (filteredAgendaAppts: met filter gesplitst in deelblokken per stylist).
// offForOwn (medewerkers-app): haar eigen hele-dagblokkade heet "Vrij", niet
// "Gesloten" (zo stond het ook in haar oude weekweergave).
export function buildWeekDays({ dates, salonData, appts, agendaStaff, exceptionsFor, todayStr, c, accent, offForOwn = false }) {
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
    const closedOff = offForOwn && closed && !legacyCloses && !!closingRow?.staff_id;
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
      timeBlocks.push({ key: `sb-${b.id}`, start: toMin(b.block_time_start), end: toMin(b.block_time_end), timeStart: b.block_time_start, timeEnd: b.block_time_end, staffName: staffNameById(b.staff_id), reason: b.reason || "", row: b._readonly ? null : b });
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
      closed, closedOff, closedBy, offNames, serviceBlocked, timeBlocks, events,
      window: workWindowOf({ dow, salonData, agendaStaff, exceptions: exceptionsFor ? exceptionsFor(ds, agendaStaff) : [],
        offIds: [...(legacyFull && legacyFull.staff_id ? [legacyFull.staff_id] : []), ...fullRows.filter(b => b.staff_id).map(b => b.staff_id)] }),
    };
  });
}

// Medewerkers-app (30-11-2026): dezelfde week, uit wat een medewerker laadt.
// Zij heeft alleen haar EIGEN blokkades en extra werkdagen (staff_day_overrides
// met haar staff_id); de werktijden van collega's komen uit public_staff, de
// openingstijden uit het salonprofiel. viewStaff = wiens agenda er staat: zij
// zelf, een collega (chip) of null (Iedereen). Met één persoon wordt een
// gedeelde boeking haar eigen deel of delen, op hun eigen tijd en duur, net als
// mySlots in StaffApp en de eigenaarsagenda met een medewerkerfilter.
// teamOverrides (review 30-11): de rijen van de salon (staff_id leeg) en, met
// teamzicht, van collega's, uit public_staff_day_overrides (zonder reden). Zo
// kloppen een salonbrede extra open dag, een blokkade voor iedereen en de
// vrije dag van een collega, net als bij de eigenaar en op de boekingspagina.
// Alleen-lezen: tikken opent geen bewerkvenster (dat mag zij niet).
export function buildStaffWeekDays({ dates, salonProfile, myStaff, salonStaff = [], viewStaff, staffBlocks = [], staffExceptions = [], teamOverrides = [], appts = [], todayStr, c, accent }) {
  const meId = myStaff?.id;
  const staff = [
    { ...(salonStaff.find(s => s.id === meId) || {}), ...myStaff, active: true },
    ...salonStaff.filter(s => s.id !== meId),
  ];
  const salonData = {
    staff,
    staff_blocks: [
      ...staffBlocks.map(b => ({ ...b, staff_id: b.staff_id || meId })),
      ...teamOverrides.filter(r => r.staff_id !== meId && (r.kind || "block") !== "exception").map(r => ({ ...r, _readonly: true })),
    ],
    business_hours: salonProfile?.business_hours,
    account_type: salonProfile?.account_type,
    day_overrides: salonProfile?.day_overrides,
  };
  const exceptionsFor = (ds, staffId) => {
    const out = [];
    const ov = (salonProfile?.day_overrides || {})[ds];
    if (ov?.type === "exception") out.push({ staff_id: ov.staff_id || null, open: ov.open, close: ov.close });
    for (const r of staffExceptions) {
      if (r.date !== ds || !r.block_time_start || !r.block_time_end) continue;
      out.push({ staff_id: r.staff_id || meId, open: r.block_time_start, close: r.block_time_end });
    }
    for (const r of teamOverrides) {
      if (r.kind !== "exception" || r.staff_id === meId || r.date !== ds || !r.block_time_start || !r.block_time_end) continue;
      out.push({ staff_id: r.staff_id || null, open: r.block_time_start, close: r.block_time_end });
    }
    return out.filter(e => !staffId || !e.staff_id || e.staff_id === staffId);
  };
  const rows = !viewStaff ? appts : appts.flatMap(a => {
    const bd = Array.isArray(a.service_breakdown) ? a.service_breakdown : [];
    const parts = bd.map((p, i) => ({ p, i })).filter(({ p }) => p && p.staff_id === viewStaff);
    if (!parts.length) return [a];
    const [h, m] = String(a.time || "0:0").split(":").map(Number);
    const baseMin = (h || 0) * 60 + (m || 0);
    return parts.map(({ p, i }) => {
      const start = baseMin + (p.offset_min || 0);
      return {
        ...a,
        time: `${pad2(Math.floor(start / 60))}:${pad2(start % 60)}`,
        service_duration: p.duration || a.service_duration,
        service_name: partLabelOf(a, i, staff),
        _slotKey: `${a.id}::${p.offset_min || 0}`,
      };
    });
  });
  return buildWeekDays({ dates, salonData, appts: rows, agendaStaff: viewStaff || null, exceptionsFor, todayStr, c, accent, offForOwn: true });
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
  // weergave, niet dag voor dag. Alleen als zeven dagen ECHT niet passen
  // (gemeten breedte, niet isMobile: die geldt tot 1024px, en in een smal
  // computervenster kun je niet vegen). Met knoppen ernaast voor de muis.
  const HOUR_H = isMobile ? 56 : 60;
  const RAIL = isMobile ? 38 : 52;
  const PEEK = 14;                   // stukje van de volgende dag: "er is meer"
  const scrollRef = useRef(null);
  const [vw, setVw] = useState(0);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const read = () => setVw(el.clientWidth);
    read();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(read) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  // Past de week niet met minstens MIN_DAY per dag, dan opzij vegen.
  const MIN_DAY = 96;
  const swipe = vw ? (vw - RAIL) / 7 < MIN_DAY : isMobile;
  // Hele dagen in beeld + een randje van de volgende: drie op een telefoon,
  // vier in een smal venster (dagen van ~140px, niet onnodig breed).
  const VISIBLE = vw ? Math.min(6, Math.max(3, Math.floor((vw - RAIL - PEEK) / 140))) : 3;
  const DAY_W = vw ? Math.max(84, Math.floor((vw - RAIL - PEEK) / VISIBLE)) : 104;
  // Ruimte achter zondag zodat ook de laatste dag netjes vooraan uitlijnt.
  const TAIL = vw ? Math.max(0, vw - RAIL - VISIBLE * DAY_W) : 0;
  const M = isMobile ? 3 : 4;        // marge links/rechts in een dagkolom
  const LG = 2;                      // ruimte tussen banen
  const GAP = isMobile ? 1 : 2;      // verticale ruimte tussen kaarten
  const PAD_V = 3;
  const LH = isMobile ? 12 : 14;     // vaste regelhoogte: zo weten we wat er past
  const MIN_APPT_H = LH + 2 * PAD_V;
  const MIN_BLOCK_H = isMobile ? 12 : 14;
  const weekKey = days[0]?.ds;
  const todayIdx = days.findIndex(d => d.isToday);
  // Welke dagen staan in beeld (voor de knoppen en "Ma 30 – Wo 2").
  const [firstRaw, setFirst] = useState(0);
  const first = Math.min(firstRaw, 7 - VISIBLE);
  // Tijdens het soepel scrollen na een knop telt het doel, niet de tussenstand
  // (review 30-11: snel twee keer klikken ging anders verloren of terug).
  const navTarget = useRef(null);
  const navTimer = useRef(0);
  useEffect(() => () => clearTimeout(navTimer.current), []);
  const onStripScroll = (e) => {
    const x = e.currentTarget.scrollLeft;
    if (navTarget.current != null) {
      if (Math.abs(x - navTarget.current * DAY_W) > 2) return;
      navTarget.current = null;
    }
    setFirst(Math.min(7 - VISIBLE, Math.max(0, Math.round(x / DAY_W))));
  };
  const goDay = (delta) => {
    const el = scrollRef.current;
    if (!el) return;
    const next = Math.min(7 - VISIBLE, Math.max(0, (navTarget.current ?? first) + delta));
    navTarget.current = next;
    clearTimeout(navTimer.current);
    // Vangnet: veegt iemand tussendoor, dan volgt het label weer de strook.
    navTimer.current = setTimeout(() => {
      navTarget.current = null;
      const sc = scrollRef.current;
      if (sc) setFirst(Math.min(7 - VISIBLE, Math.max(0, Math.round(sc.scrollLeft / DAY_W))));
    }, 900);
    el.scrollTo({ left: next * DAY_W, behavior: "smooth" });
    setFirst(next);
  };
  // Nieuwe week (of eerste keer): naar de gekozen dag als die in deze week
  // valt (een dag uit de maandweergave), anders vandaag, anders maandag.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !swipe || !vw) return;
    const selIdx = days.findIndex(d => d.ds === selectedDs);
    const start = Math.min(7 - VISIBLE, Math.max(0, selIdx >= 0 ? selIdx : todayIdx));
    navTarget.current = null;
    el.scrollLeft = start * DAY_W;
    setFirst(start);
  }, [weekKey, swipe, vw > 0]); // eslint-disable-line react-hooks/exhaustive-deps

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
  // Uurlabels staan OP hun lijn (half erboven, half eronder), dus boven en
  // onder het rooster een randje zodat het eerste en laatste label passen.
  const TOP = 12, BOTTOM = 10;
  const gridH = hours.length * HOUR_H;
  const toPx = (min) => TOP + ((min - dayStart) / 60) * HOUR_H;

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
  const bodyH = Math.max(TOP + gridH + BOTTOM, ...laid.flatMap(x => x.items.map(i => i.top + i.height + 2)));

  const laneStyle = (lane) => {
    if (!lane || lane.cols <= 1) return { left: M, right: M };
    const colW = `((100% - ${2 * M}px - ${LG * (lane.cols - 1)}px) / ${lane.cols})`;
    return { left: `calc(${M}px + ${lane.col} * (${colW} + ${LG}px))`, width: `calc(${colW})` };
  };
  const one = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", lineHeight: `${LH}px` };
  // Rustiger (11-12-2026, "as clean as possible"): dunne lijnen zonder
  // stippels, geen grijze balken achter koppen en uren, en een blokkade is een
  // grijs vlak met fijne arcering en een grijze streep links, net als de
  // afspraakkaarten (geen stippelrand meer). c.text is hex in beide thema's,
  // dus daar mag de alfa achter (c.border is rgba()).
  const LINE = `${c.text}12`;
  const OFF = `${c.text}08`;        // buiten werktijd / pauze / gesloten
  // Dekkend (paginakleur eronder), zodat uurlijnen er niet doorheen lopen.
  const blockBg = { backgroundColor: c.bg, backgroundImage: `repeating-linear-gradient(135deg, ${c.text}17 0 1px, transparent 1px 6px), linear-gradient(${c.text}14, ${c.text}14)` };
  const anyAllDay = days.some(d => d.closed || d.offNames.length > 0);
  const fs = isMobile ? 10.5 : 11;
  const cols = swipe ? `${RAIL}px repeat(7, ${DAY_W}px)` : `${RAIL}px repeat(7, minmax(0, 1fr))`;
  // Linkerkolom blijft staan bij opzij vegen: dekkende achtergrond nodig.
  const railBg = `linear-gradient(${c.bgCard}, ${c.bgCard}), ${c.bg}`;
  const stick = swipe ? { position: "sticky", left: 0, zIndex: 6, background: railBg } : {};
  const dayKey = (ds, e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onDayClick(ds); } };

  return (
    <div data-week-grid data-week-timegrid className="vl-card" style={{ marginBottom: 20, overflow: "hidden" }}>
      {/* Opzij-strook: knoppen voor wie niet kan vegen (muis, smal venster) en
          meteen een teken dat er meer dagen zijn. */}
      {swipe && (
        <div data-week-nav style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "6px 6px", borderBottom: `1px solid ${LINE}` }}>
          {[[-1, "M15 6l-6 6 6 6", L(lang, "Vorige dag", "Previous day", "Día anterior"), first <= 0],
            [1, "M9 6l6 6-6 6", L(lang, "Volgende dag", "Next day", "Día siguiente"), first >= 7 - VISIBLE]].map(([delta, d, label, off], k) => {
            const btn = (
              <button key={delta} type="button" aria-label={label} title={label} disabled={off} onClick={() => goDay(delta)}
                data-week-nav-btn={delta < 0 ? "prev" : "next"}
                style={{ width: 34, height: 30, borderRadius: 8, border: "none", background: "transparent", color: c.text, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: off ? "default" : "pointer", opacity: off ? 0.35 : 1, padding: 0, flexShrink: 0 }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
              </button>
            );
            return k === 0 ? [btn, (
              <div key="range" aria-live="polite" style={{ fontSize: 13, fontWeight: 600, color: c.text, textAlign: "center", flex: 1, minWidth: 0, fontVariantNumeric: "tabular-nums" }}>
                {DAY_HEADERS[first]} {days[first]?.dayNum} – {DAY_HEADERS[first + VISIBLE - 1]} {days[first + VISIBLE - 1]?.dayNum}
              </div>
            )] : btn;
          })}
        </div>
      )}
      <div ref={scrollRef} data-week-scroll onScroll={swipe ? onStripScroll : undefined} style={swipe ? { overflowX: "auto", scrollSnapType: "x mandatory", scrollPaddingLeft: RAIL, overscrollBehaviorX: "contain" } : undefined}>
      <div style={swipe ? { width: RAIL + 7 * DAY_W + TAIL } : undefined}>
      {/* Dagkoppen: tik = die dag in de dagweergave */}
      <div style={{ display: "grid", gridTemplateColumns: cols, borderBottom: `1px solid ${LINE}` }}>
        <div style={stick} />
        {days.map((d, i) => (
          <div key={d.ds} data-week-day={d.ds} role="button" tabIndex={0} onClick={() => onDayClick(d.ds)} onKeyDown={e => dayKey(d.ds, e)}
            title={L(lang, "Open deze dag", "Open this day", "Abrir este día")}
            style={{ textAlign: "center", padding: isMobile ? "8px 0 7px" : "10px 2px 9px", cursor: "pointer", position: "relative", scrollSnapAlign: "start" }}>
            <div style={{ fontSize: 9, fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: d.isToday ? accent : c.textLabel, marginBottom: 3 }}>{DAY_HEADERS[i]}</div>
            {/* Vandaag: gevuld vakje. Een gekozen andere dag: licht getint vakje met
                gewone tekstkleur (accent als tekst is bij lichte salonkleuren
                onleesbaar; review 11-12). */}
            <div style={{ fontSize: 14, fontWeight: d.isToday || selectedDs === d.ds ? 700 : 500, height: 26, minWidth: 28, display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: 8, color: d.isToday ? todayInk : c.text, background: d.isToday ? accent : selectedDs === d.ds ? `${accent}26` : "transparent", padding: "0 4px", fontVariantNumeric: "tabular-nums" }}>{d.dayNum}</div>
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
        <div data-week-allday style={{ display: "grid", gridTemplateColumns: cols, borderBottom: `1px solid ${LINE}` }}>
          <div style={{ ...stick, fontSize: 8, color: c.textMuted, textTransform: "uppercase", letterSpacing: "0.06em", display: "flex", alignItems: "center", justifyContent: "flex-end", padding: "0 4px", textAlign: "right", lineHeight: 1.1 }}>{isMobile ? "" : L(lang, "Hele dag", "All day", "Todo el día")}</div>
          {days.map(d => (
            <div key={d.ds} onClick={() => onDayClick(d.ds)} style={{ padding: isMobile ? "4px 3px" : "5px 4px", minWidth: 0, cursor: "pointer" }}>
              {d.closed ? (
                <div title={d.closedBy || ""} style={{ background: `${c.text}12`, borderRadius: 6, padding: "3px 4px", textAlign: "center", minWidth: 0 }}>
                  <div style={{ fontSize: 9, fontWeight: 700, color: c.textSub, letterSpacing: "0.06em", textTransform: "uppercase", ...one, lineHeight: "12px" }}>{d.closedOff ? L(lang, "Vrij", "Off", "Libre") : L(lang, "Gesloten", "Closed", "Cerrado")}</div>
                  {d.closedBy && <div style={{ fontSize: 10, color: c.text, ...one, lineHeight: "13px" }}>{d.closedBy}</div>}
                </div>
              ) : d.offNames.length > 0 ? (
                <div title={d.offNames.join(", ")} style={{ background: `${c.text}0c`, borderRadius: 6, padding: "3px 4px", textAlign: "center", minWidth: 0 }}>
                  <div style={{ fontSize: 9, fontWeight: 700, color: c.textMuted, letterSpacing: "0.06em", textTransform: "uppercase", ...one, lineHeight: "12px" }}>{L(lang, "Vrij", "Off", "Libre")}</div>
                  <div style={{ fontSize: 10, color: c.text, ...one, lineHeight: "13px" }}>{d.offNames.join(", ")}</div>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {/* Rooster */}
      <div style={{ display: "grid", gridTemplateColumns: cols, position: "relative" }}>
        <div style={{ position: "relative", height: bodyH, ...stick }}>
          {[...hours, endHour].map(h => (
            <div key={h} style={{ position: "absolute", top: toPx(h * 60), left: 0, right: 0, transform: "translateY(-50%)", padding: isMobile ? "0 6px 0 0" : "0 8px 0 0", fontSize: isMobile ? 9.5 : 10, lineHeight: "12px", color: c.textMuted, textAlign: "right", fontVariantNumeric: "tabular-nums", boxSizing: "border-box", whiteSpace: "nowrap" }}>
              {isMobile ? shortTime(`${pad2(h % 24)}:00`) : fmtTime(`${pad2(h % 24)}:00`)}
            </div>
          ))}
        </div>
        {laid.map(({ d, items }) => {
          const w = d.window;
          return (
            <div key={d.ds} data-week-col={d.ds} onClick={() => onDayClick(d.ds)}
              style={{ position: "relative", height: bodyH, borderLeft: `1px solid ${LINE}`, cursor: "pointer", minWidth: 0, overflow: "hidden", background: d.isToday ? `${accent}08` : "transparent" }}>
              {/* uurlijnen */}
              {[...hours, endHour].map(h => <div key={h} style={{ position: "absolute", top: toPx(h * 60), left: 0, right: 0, borderTop: `1px solid ${LINE}` }} />)}
              {/* buiten werktijd, pauze en een gesloten dag: dezelfde lichte grijstint */}
              {/* Alleen binnen het rooster (niet in de randjes boven en onder). */}
              {d.closed || !w ? (
                <div aria-hidden="true" style={{ position: "absolute", top: TOP, height: gridH, left: 0, right: 0, background: OFF }} />
              ) : (
                <>
                  {w.open > dayStart && <div aria-hidden="true" style={{ position: "absolute", top: TOP, left: 0, right: 0, height: Math.min(gridH, toPx(w.open) - TOP), background: OFF }} />}
                  {w.close < endHour * 60 && <div aria-hidden="true" style={{ position: "absolute", top: toPx(w.close), left: 0, right: 0, height: Math.max(0, TOP + gridH - toPx(w.close)), background: OFF }} />}
                  {w.pauze && w.pauze.end > dayStart && w.pauze.start < endHour * 60 && <div aria-hidden="true" data-week-break style={{ position: "absolute", top: toPx(Math.max(w.pauze.start, dayStart)), height: toPx(Math.min(w.pauze.end, endHour * 60)) - toPx(Math.max(w.pauze.start, dayStart)), left: 0, right: 0, background: OFF }} />}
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
                      style={{ position: "absolute", top: it.top, height: it.height, ...lane, ...blockBg, borderLeft: `3px solid ${c.text}40`, borderRadius: 6, padding: `${PAD_V}px ${tight ? 1 : isMobile ? 4 : 5}px`, overflow: "hidden", zIndex: 1, boxSizing: "border-box", cursor: editable ? "pointer" : "inherit" }}>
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
                      background: `linear-gradient(${color}1a, ${color}1a), ${c.bg}`, borderLeft: `3px solid ${color}`, borderRadius: 6,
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
