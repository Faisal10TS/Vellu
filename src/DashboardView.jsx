// Dashboard van de eigenaar (december 2026): het scherm voor VANDAAG.
//
// - Even regelen: alleen wat nu een actie vraagt (klanten met een afspraak die
//   geen mail krijgen, afspraken van eerder die nog niet zijn afgerond, nog te
//   ontvangen geld, jarigen, wachtlijst, klanten die aan de beurt zijn). Niets
//   open = "Alles bij".
// - Vandaag: compacte tijdlijn met een nu-lijn, de volgende klant uitgelicht en
//   vrije gaten. Tik op een afspraak = de gewone afspraakkaart (renderApptCard)
//   met alle knoppen eronder.
// - Een kleine cijferstrook (deze week, deze maand, komende 7 dagen) met
//   DEZELFDE sommen als Analytics (analyticsData.js): echte week en maand,
//   een lopende periode tegen evenveel dagen van de vorige.
// - De snelle acties (dezelfde zeven als voorheen, gebouwd in OwnerApp).
// De cijfers (omzettegels, sterren, populaire diensten, de grafiek van 8 weken)
// staan sindsdien alleen in Analytics.

import { useEffect, useMemo, useState } from "react";
import { supabase, salonNow, fmt, fmtAmt, fmtTime, dateLocale, formatRegion, isSaleRow, outstandingOf, isOpenReceivable, NavIcon } from "./shared.jsx";
import {
  periodWindows, changePct, occupancy, apptWindows, priceOf, revenueSplit, addDays, datesFrom,
  buildClients, dueClients,
} from "./analyticsData.js";
import { loadApptHistory, mergeHistory } from "./apptHistory.js";
import { mailKey } from "./mailProblems.js";

const TX = {
  nl: {
    today: "Vandaag", nAppts: (n) => (n === 1 ? "1 afspraak" : `${n} afspraken`),
    expected: (v) => `${v} verwacht`, full: (p) => `${p}% vol`, closed: "gesloten",
    nothingToday: "Geen afspraken vandaag.", viewAgenda: "Bekijk agenda",
    free: (a, b) => `vrij ${a} – ${b}`, now: (t) => `nu ${t}`,
    next: "Volgende", inTime: (d) => `over ${d}`, busy: "Bezig", toFinish: "Nog afronden", awaiting: "Wacht op betaling",
    dur: (h, m) => (h ? `${h} u${m ? ` ${m} min` : ""}` : `${m} min`),
    tomorrow: (n, t) => (n ? `Morgen: ${n === 1 ? "1 afspraak" : `${n} afspraken`}, eerste om ${t}` : "Morgen staat er nog niets."),
    todo: "Even regelen", allDone: "Alles bij. Er staat niets open.",
    mail: (n) => (n === 1 ? "1 klant krijgt je mail niet" : `${n} klanten krijgen je mail niet`),
    mailSub: (n) => (n === 1 ? "Heeft wel een afspraak, maar krijgt geen herinnering." : "Ze hebben wel een afspraak, maar krijgen geen herinnering."),
    pastOpen: (n) => `${n === 1 ? "1 afspraak" : `${n} afspraken`} van eerder nog niet afgerond`,
    pastOpenSub: "Telt pas mee als omzet als je ze afrondt.", finish: "Afronden", hide: "Verberg", showAll: (n) => `Toon alle (${n})`,
    receivable: (v) => `${v} nog te ontvangen`, receivableSub: (n) => (n === 1 ? "1 open post" : `${n} open posten`), view: "Bekijk",
    bday: (names) => `Vandaag jarig: ${names}`,
    waitlist: (n) => (n === 1 ? "1 persoon op de wachtlijst" : `${n} mensen op de wachtlijst`), waitlistSub: (d) => `Eerste datum: ${d}`,
    due: (n) => (n === 1 ? "1 klant is aan de beurt" : `${n} klanten zijn aan de beurt`), dueSub: "Gebruikelijke tijd voorbij, niets geboekt.",
    thisWeek: "Deze week", thisMonth: "Deze maand", next7: "Komende 7 dagen", fullWord: "vol", vsPrev: "t.o.v. dezelfde dagen ervoor",
    allNumbers: "Alle cijfers in Analytics",
    actions: "Snelle acties",
  },
  en: {
    today: "Today", nAppts: (n) => (n === 1 ? "1 appointment" : `${n} appointments`),
    expected: (v) => `${v} expected`, full: (p) => `${p}% full`, closed: "closed",
    nothingToday: "No appointments today.", viewAgenda: "View agenda",
    free: (a, b) => `free ${a} – ${b}`, now: (t) => `now ${t}`,
    next: "Next", inTime: (d) => `in ${d}`, busy: "In progress", toFinish: "To complete", awaiting: "Awaiting payment",
    dur: (h, m) => (h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`),
    tomorrow: (n, t) => (n ? `Tomorrow: ${n === 1 ? "1 appointment" : `${n} appointments`}, first at ${t}` : "Nothing booked for tomorrow yet."),
    todo: "To do", allDone: "All caught up. Nothing is open.",
    mail: (n) => (n === 1 ? "1 client doesn't get your emails" : `${n} clients don't get your emails`),
    mailSub: (n) => (n === 1 ? "Has an appointment, but won't get a reminder." : "They have an appointment, but won't get a reminder."),
    pastOpen: (n) => `${n === 1 ? "1 earlier appointment" : `${n} earlier appointments`} not completed yet`,
    pastOpenSub: "They only count as revenue once you complete them.", finish: "Complete", hide: "Hide", showAll: (n) => `Show all (${n})`,
    receivable: (v) => `${v} still to receive`, receivableSub: (n) => (n === 1 ? "1 open item" : `${n} open items`), view: "View",
    bday: (names) => `Birthday today: ${names}`,
    waitlist: (n) => (n === 1 ? "1 person on the waitlist" : `${n} people on the waitlist`), waitlistSub: (d) => `First date: ${d}`,
    due: (n) => (n === 1 ? "1 client is due for a visit" : `${n} clients are due for a visit`), dueSub: "Past their usual time, nothing booked.",
    thisWeek: "This week", thisMonth: "This month", next7: "Next 7 days", fullWord: "full", vsPrev: "vs the same days before",
    allNumbers: "All numbers in Analytics",
    actions: "Quick actions",
  },
  es: {
    today: "Hoy", nAppts: (n) => (n === 1 ? "1 cita" : `${n} citas`),
    expected: (v) => `${v} previsto`, full: (p) => `${p}% lleno`, closed: "cerrado",
    nothingToday: "No hay citas hoy.", viewAgenda: "Ver agenda",
    free: (a, b) => `libre ${a} – ${b}`, now: (t) => `ahora ${t}`,
    next: "Siguiente", inTime: (d) => `en ${d}`, busy: "En curso", toFinish: "Por completar", awaiting: "Pendiente de pago",
    dur: (h, m) => (h ? `${h} h${m ? ` ${m} min` : ""}` : `${m} min`),
    tomorrow: (n, t) => (n ? `Mañana: ${n === 1 ? "1 cita" : `${n} citas`}, la primera a las ${t}` : "Para mañana aún no hay nada."),
    todo: "Pendiente", allDone: "Todo al día. No hay nada pendiente.",
    mail: (n) => (n === 1 ? "1 cliente no recibe tus correos" : `${n} clientes no reciben tus correos`),
    mailSub: (n) => (n === 1 ? "Tiene una cita, pero no recibirá el recordatorio." : "Tienen una cita, pero no recibirán el recordatorio."),
    pastOpen: (n) => `${n === 1 ? "1 cita anterior" : `${n} citas anteriores`} sin completar`,
    pastOpenSub: "Solo cuentan como ingresos cuando las completas.", finish: "Completar", hide: "Ocultar", showAll: (n) => `Ver todas (${n})`,
    receivable: (v) => `${v} por cobrar`, receivableSub: (n) => (n === 1 ? "1 pendiente" : `${n} pendientes`), view: "Ver",
    bday: (names) => `Cumpleaños hoy: ${names}`,
    waitlist: (n) => (n === 1 ? "1 persona en la lista de espera" : `${n} personas en la lista de espera`), waitlistSub: (d) => `Primera fecha: ${d}`,
    due: (n) => (n === 1 ? "1 cliente ya debería volver" : `${n} clientes ya deberían volver`), dueSub: "Pasó su tiempo habitual, sin reserva.",
    thisWeek: "Esta semana", thisMonth: "Este mes", next7: "Próximos 7 días", fullWord: "lleno", vsPrev: "frente a los mismos días antes",
    allNumbers: "Todas las cifras en Estadísticas",
    actions: "Acciones rápidas",
  },
};

const hm = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const parseD = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const pctOf = (a, b) => (b > 0 ? Math.round((a / b) * 100) : null);
const spanOf = (a) => {
  const w = apptWindows(a);
  if (!w.length) return { s: 0, e: 0 };
  return { s: Math.min(...w.map(x => x.s)), e: Math.max(...w.map(x => x.e)) };
};
// Klok van de salon als losse waarden (geen Date die verderop nog wordt gebruikt).
const clockOf = (salonData, loc) => {
  const now = salonNow(salonData);
  return {
    today: fmt(now),
    nowMin: now.getHours() * 60 + now.getMinutes(),
    todayDate: cap1(now.toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long" })),
  };
};
// Alleen de eerste letter groot ("Donderdag 10 december", niet "December").
const cap1 = (str) => (str ? str.charAt(0).toUpperCase() + str.slice(1) : str);
const svcShort = (a) => String(a.service_name || "").split(" — ")[0];

function Arrow({ up }) {
  return (
    <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      {up ? <><line x1="12" y1="19" x2="12" y2="5" /><polyline points="5 12 12 5 19 12" /></> : <><line x1="12" y1="5" x2="12" y2="19" /><polyline points="19 12 12 19 5 12" /></>}
    </svg>
  );
}
function ArrowRight() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ marginLeft: 5, verticalAlign: "-1px" }}>
      <line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" />
    </svg>
  );
}
function Label({ children, right, c }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, marginBottom: 10 }}>
      <div style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel }}>{children}</div>
      {right != null && <div style={{ fontSize: 10, letterSpacing: "0.06em", textTransform: "uppercase", color: c.textMuted, textAlign: "right" }}>{right}</div>}
    </div>
  );
}

// Eén regel in "Even regelen".
function TodoRow({ icon, tone, title, sub, action, c, first, children }) {
  return (
    <div style={{ borderTop: first ? "none" : `1px solid ${c.border}`, padding: first ? "0 0 10px" : "10px 0" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ width: 32, height: 32, borderRadius: 8, background: c.bgCardHover, color: tone || c.textSub, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <NavIcon name={icon} size={15} color="currentColor" />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, color: c.text, lineHeight: 1.4 }}>{title}</div>
          {sub && <div style={{ fontSize: 11, color: c.textMuted, marginTop: 2, lineHeight: 1.4 }}>{sub}</div>}
        </div>
        {action && (
          <button type="button" className="btn-ghost" onClick={action.onClick} aria-expanded={action.expanded}
            style={{ width: "auto", fontSize: 10, padding: "8px 12px", flexShrink: 0, borderRadius: 8 }}>{action.label}</button>
        )}
      </div>
      {children}
    </div>
  );
}

// Compacte afspraakregel; tik = de gewone afspraakkaart eronder.
function ApptRow({ a, open, onToggle, renderApptCard, c, accent, tx, mark, sub, dateLabel, showStaff, bleed = 0 }) {
  const sp = spanOf(a);
  const isNext = mark === "next";
  const done = mark === "done";
  const badge = mark === "busy" ? { text: tx.busy, color: accent }
    : mark === "finish" ? { text: tx.toFinish, color: c.warning }
    : a.status === "pending_payment" ? { text: tx.awaiting, color: c.warning } : null;
  return (
    <div style={{ marginTop: 4 }}>
      <button type="button" onClick={onToggle} aria-expanded={open}
        style={{
          width: "100%", display: "flex", alignItems: "center", gap: 12, textAlign: "left", cursor: "pointer",
          padding: isNext ? "10px 10px" : "9px 10px", borderRadius: 10, font: "inherit", color: "inherit",
          background: isNext ? `${accent}14` : open ? c.bgCardHover : "transparent",
          border: `1px solid ${isNext ? `${accent}55` : open ? c.border : "transparent"}`,
        }}>
        <div style={{ width: dateLabel ? 74 : 46, flexShrink: 0, fontVariantNumeric: "tabular-nums", fontSize: 12, color: done ? c.textMuted : isNext ? accent : c.textSub, lineHeight: 1.3 }}>
          {dateLabel && <div style={{ fontSize: 10, color: c.textMuted, whiteSpace: "nowrap" }}>{dateLabel}</div>}
          {fmtTime(hm(sp.s))}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 500, color: done ? c.textMuted : c.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {a.client_name || "—"}
            <span style={{ fontWeight: 400, color: c.textMuted }}> · {svcShort(a)}</span>
          </div>
          {(sub || showStaff) && (
            <div style={{ fontSize: 11, color: isNext ? accent : c.textMuted, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {[sub, showStaff ? a.staff_name : null].filter(Boolean).join(" · ")}
            </div>
          )}
        </div>
        {badge && <span style={{ fontSize: 9, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: badge.color, border: `1px solid ${badge.color}55`, background: `${badge.color}14`, borderRadius: 6, padding: "3px 7px", flexShrink: 0 }}>{badge.text}</span>}
        {done && <span style={{ color: c.success, display: "inline-flex", flexShrink: 0 }}><NavIcon name="check" size={14} color="currentColor" /></span>}
      </button>
      {/* bleed: op de computer iets breder dan de rij, zodat de knoppen
          (Markeer voltooid, Verplaats, ...) net zo breed zijn als in de agenda. */}
      {open && <div style={{ margin: `6px ${-bleed}px 0` }}>{renderApptCard(a)}</div>}
    </div>
  );
}

function Stat({ label, value, delta, sub, c }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: c.textLabel, marginBottom: 6, lineHeight: 1.3 }}>{label}</div>
      <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 22, fontWeight: 300, color: c.text, lineHeight: 1.05, whiteSpace: "nowrap" }}>{value}</div>
      <div style={{ fontSize: 10, color: c.textMuted, marginTop: 5, display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>{delta}{sub}</div>
    </div>
  );
}

export default function DashboardView({
  salonData, lang, c, accent, isMobile, cur, dashStaff, dashAppts, todayAppts, renderApptCard,
  receivables = [], bdayToday = [], isStarter, quickActions = [], mailMissed = [],
  onOpenAgenda, onOpenClients, onOpenInvoices, onOpenAnalytics, startOpen = false,
}) {
  const tx = TX[lang] || TX.en;
  const loc = dateLocale(lang);
  const ownerId = salonData.owner_id;
  const { today, nowMin, todayDate } = clockOf(salonData, loc);
  const weekStart = formatRegion() === "US" ? 0 : 1;
  const services = useMemo(() => salonData.services || [], [salonData.services]);
  const staffAll = useMemo(() => salonData.staff || [], [salonData.staff]);
  const members = useMemo(() => staffAll.filter(m => m.active !== false), [staffAll]);
  const occMembers = useMemo(() => (dashStaff ? members.filter(m => m.id === dashStaff) : members), [members, dashStaff]);
  const isTeam = salonData.account_type === "team";
  const showStaff = !dashStaff && members.length > 1;
  // Bedrag van een afspraak voor deze weergave: met een teamlid gekozen alleen
  // haar deel (zelfde verdeling als Analytics → Team).
  const amountOf = useMemo(() => (a) => (dashStaff
    ? revenueSplit(a, services, staffAll).filter(x => x.id === dashStaff).reduce((s, x) => s + x.amount, 0)
    : priceOf(a)), [dashStaff, services, staffAll]);

  const [openId, setOpenId] = useState(null);
  const [pastOpenShown, setPastOpenShown] = useState(false);
  const [pastAll, setPastAll] = useState(false);
  const [mailShown, setMailShown] = useState(false);
  const [mailAll, setMailAll] = useState(false);
  const [waitlist, setWaitlist] = useState([]);
  const [history, setHistory] = useState(null);
  const toggle = (id) => setOpenId(v => (v === id ? null : id));

  // Wachtlijst (wie wacht er vanaf vandaag).
  useEffect(() => {
    if (!ownerId || salonData.waitlist_enabled === false) return undefined;
    let off = false;
    (async () => {
      const { data } = await supabase.from("waitlist").select("id, date, staff_id").eq("owner_id", ownerId).eq("status", "waiting").gte("date", today);
      if (!off && Array.isArray(data)) setWaitlist(data);
    })();
    return () => { off = true; };
  }, [ownerId, salonData.waitlist_enabled, today]);
  // Geschiedenis voor "aan de beurt" (gedeeld met Analytics, één keer per
  // sessie). Even later, zodat het dashboard zelf eerst staat.
  useEffect(() => {
    if (!ownerId || isStarter) return undefined;
    let off = false;
    const t = setTimeout(async () => {
      const { data, error } = await loadApptHistory(ownerId);
      if (!off && !error) setHistory(data);
    }, 1200);
    return () => { off = true; clearTimeout(t); };
  }, [ownerId, isStarter]);

  // ── Vandaag ──
  const T = useMemo(() => {
    const items = todayAppts.map(a => ({ a, ...spanOf(a) })).sort((x, y) => x.s - y.s || String(x.a.id).localeCompare(String(y.a.id)));
    let nextId = null;
    for (const it of items) if (it.a.status !== "completed" && it.s >= nowMin) { nextId = it.a.id; break; }
    const list = [];
    let maxEnd = null, nowPlaced = false;
    for (const it of items) {
      if (maxEnd != null && it.s - maxEnd >= 30) list.push({ kind: "gap", from: maxEnd, to: it.s, key: `gap-${maxEnd}` });
      if (!nowPlaced && it.s > nowMin && items[0].s <= nowMin + 240) {
        // Nu-lijn vóór de eerste afspraak die nog moet beginnen (niet als er
        // vandaag pas over uren iets begint: dan zegt de lijn niets).
        if (!items.some(x => x.s <= nowMin && x.e > nowMin && x.a.status !== "completed")) list.push({ kind: "now", key: "now" });
        nowPlaced = true;
      }
      let mark = null;
      if (it.a.status === "completed") mark = "done";
      else if (it.s <= nowMin && it.e > nowMin) mark = "busy";
      else if (it.e <= nowMin) mark = "finish";
      else if (it.a.id === nextId) mark = "next";
      let sub = `${fmtTime(hm(it.s))} – ${fmtTime(hm(it.e))}`;
      if (mark === "next") {
        const d = it.s - nowMin;
        sub = `${tx.next} · ${tx.inTime(tx.dur(Math.floor(d / 60), d % 60))}`;
      }
      list.push({ kind: "appt", a: it.a, mark, sub, key: it.a._slotKey || it.a.id });
      maxEnd = maxEnd == null ? it.e : Math.max(maxEnd, it.e);
    }
    const expected = todayAppts.reduce((s, a) => s + amountOf(a), 0);
    const [occ] = occupancy([today], { sd: salonData, team: isTeam, members: occMembers, appts: dashAppts, today });
    const occPct = occ && occ.capacity > 0 ? pctOf(occ.booked, occ.capacity) : null;
    const tomorrow = addDays(today, 1);
    const tmr = dashAppts
      .filter(a => a.date === tomorrow && !isSaleRow(a) && a.status !== "cancelled" && a.status !== "no_show")
      .map(a => spanOf(a).s).sort((x, y) => x - y);
    return { list, expected, occPct, closed: occ && occ.capacity <= 0, tmrN: tmr.length, tmrFirst: tmr.length ? fmtTime(hm(tmr[0])) : null };
  }, [todayAppts, nowMin, today, salonData, isTeam, occMembers, dashAppts, amountOf, tx]);

  // ── Even regelen ──
  const mailRows = useMemo(() => [...mailMissed].sort((x, y) => x.date.localeCompare(y.date) || String(x.time || "").localeCompare(String(y.time || ""))), [mailMissed]);
  const pastOpen = useMemo(() => dashAppts
    .filter(a => a.status === "confirmed" && a.date && a.date < today && !isSaleRow(a))
    .sort((x, y) => y.date.localeCompare(x.date) || String(y.time || "").localeCompare(String(x.time || ""))), [dashAppts, today]);
  const recv = useMemo(() => {
    // OwnerApp geeft met een teamlid gekozen alleen haar open posten door.
    const open = (receivables || []).filter(isOpenReceivable);
    return { n: open.length, total: Math.round(open.reduce((s, r) => s + outstandingOf(r), 0) * 100) / 100 };
  }, [receivables]);
  const dueN = useMemo(() => {
    if (!history) return 0;
    const rows = mergeHistory(history, salonData.appointments);
    return dueClients(buildClients(rows, today, { countryCode: salonData.country_code, services }), today).length;
  }, [history, salonData.appointments, salonData.country_code, services, today]);
  // Met een teamlid gekozen: wie op haar wacht, plus wie op niemand in het bijzonder wacht.
  const waitShown = dashStaff ? waitlist.filter(w => !w.staff_id || w.staff_id === dashStaff) : waitlist;
  const waitFirst = waitShown.length ? waitShown.map(w => w.date).sort()[0] : null;

  // ── Cijfers ──
  const N = useMemo(() => {
    const rows = dashAppts;
    let first = null;
    for (const a of salonData.appointments || []) if (a.date && (!first || a.date < first)) first = a.date;
    const sum = (from, to) => {
      let s = 0;
      for (const a of rows) if (a.status === "completed" && a.date >= from && a.date <= to) s += amountOf(a);
      return Math.round(s * 100) / 100;
    };
    const one = (kind) => {
      const w = periodWindows(kind, 0, today, { weekStart });
      const curV = sum(w.from, w.effTo);
      const prevV = sum(w.prev.from, w.prev.to);
      const fullPrev = !!first && first <= w.prev.from;
      return { cur: curV, delta: fullPrev ? changePct(curV, prevV) : null };
    };
    const days = occupancy(datesFrom(today, addDays(today, 6)), { sd: salonData, team: isTeam, members: occMembers, appts: rows, today });
    const cap = days.reduce((s, d) => s + d.capacity, 0), bk = days.reduce((s, d) => s + d.booked, 0);
    return { week: one("week"), month: one("month"), next7: pctOf(bk, cap) };
  }, [dashAppts, salonData, today, weekStart, amountOf, isTeam, occMembers]);

  const delta = (v) => (v == null ? null : (
    <span title={tx.vsPrev} style={{ display: "inline-flex", alignItems: "center", gap: 3, color: v >= 0 ? c.success : c.danger, fontWeight: 600 }}>
      <Arrow up={v >= 0} />{Math.abs(v)}%
    </span>
  ));
  const fmtShortDate = (d) => cap1(parseD(d).toLocaleDateString(loc, { weekday: "short", day: "numeric", month: "short" }));

  // ── Blokken ──
  const todos = [];
  if (mailRows.length) {
    const n = new Set(mailRows.map(a => mailKey(a.client_email))).size;
    const shown = mailAll ? mailRows : mailRows.slice(0, 5);
    todos.push({
      key: "mail", icon: "mail", tone: c.warning, title: tx.mail(n), sub: tx.mailSub(n),
      action: { label: mailShown ? tx.hide : tx.view, expanded: mailShown, onClick: () => setMailShown(v => !v) },
      children: mailShown && (
          <div data-dash-mail style={{ marginTop: 8 }}>
            {shown.map(a => (
              // Eigen sleutel: een klant van vandaag staat ook in de lijst van vandaag.
              <ApptRow key={a.id} a={a} open={openId === `mail-${a.id}`} onToggle={() => toggle(`mail-${a.id}`)} renderApptCard={renderApptCard}
                c={c} accent={accent} tx={tx} mark={null} dateLabel={fmtShortDate(a.date)} showStaff={showStaff} bleed={isMobile ? 0 : 12} />
            ))}
            {!mailAll && mailRows.length > 5 && (
              <button type="button" onClick={() => setMailAll(true)} style={{ background: "none", border: "none", color: accent, fontSize: 11, cursor: "pointer", padding: "8px 10px", font: "inherit" }}>{tx.showAll(mailRows.length)}</button>
            )}
          </div>
      ),
    });
  }
  if (pastOpen.length) {
    const shown = pastAll ? pastOpen : pastOpen.slice(0, 5);
    todos.push({
      key: "past", icon: "alerttri", tone: c.warning, title: tx.pastOpen(pastOpen.length), sub: tx.pastOpenSub,
      action: { label: pastOpenShown ? tx.hide : tx.finish, expanded: pastOpenShown, onClick: () => setPastOpenShown(v => !v) },
      children: pastOpenShown && (
          <div data-dash-past-open style={{ marginTop: 8 }}>
            {shown.map(a => (
              <ApptRow key={a.id} a={a} open={openId === a.id} onToggle={() => toggle(a.id)} renderApptCard={renderApptCard}
                c={c} accent={accent} tx={tx} mark={null} dateLabel={fmtShortDate(a.date)} showStaff={showStaff} bleed={isMobile ? 0 : 12} />
            ))}
            {!pastAll && pastOpen.length > 5 && (
              <button type="button" onClick={() => setPastAll(true)} style={{ background: "none", border: "none", color: accent, fontSize: 11, cursor: "pointer", padding: "8px 10px", font: "inherit" }}>{tx.showAll(pastOpen.length)}</button>
            )}
          </div>
      ),
    });
  }
  if (recv.n > 0 && onOpenInvoices) todos.push({ key: "recv", icon: "money", title: tx.receivable(fmtAmt(cur, recv.total)), sub: tx.receivableSub(recv.n), action: { label: tx.view, onClick: onOpenInvoices } });
  if (bdayToday.length) todos.push({ key: "bday", icon: "gift", tone: accent, title: tx.bday(bdayToday.join(", ")) });
  if (waitShown.length && onOpenClients) todos.push({ key: "wait", icon: "clock", title: tx.waitlist(waitShown.length), sub: tx.waitlistSub(fmtShortDate(waitFirst)), action: { label: tx.view, onClick: onOpenClients } });
  if (dueN > 0 && onOpenAnalytics) todos.push({ key: "due", icon: "repeat", title: tx.due(dueN), sub: tx.dueSub, action: { label: tx.view, onClick: () => onOpenAnalytics("clients") } });
  // Nieuwe salon: de startlijst staat erboven of dat is nog niet zeker
  // (startOpen), of er is nog geen enkele afspraak. Dan is "Alles bij" niet waar.
  const hasAny = (salonData.appointments || []).length > 0;
  const todoCard = (startOpen || !hasAny) && !todos.length ? null : (
    <div className="vl-card" data-dash-todo style={{ padding: isMobile ? "16px 14px" : "18px 20px" }}>
      <Label c={c} right={todos.length || null}>{tx.todo}</Label>
      {todos.length ? todos.map(({ key, ...p }, i) => <TodoRow key={key} {...p} c={c} first={i === 0} />) : (
        <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12, color: c.textSub }}>
          <span style={{ color: c.success, display: "inline-flex" }}><NavIcon name="check" size={15} color="currentColor" /></span>{tx.allDone}
        </div>
      )}
    </div>
  );

  const headBits = [T.expected > 0 ? tx.expected(fmtAmt(cur, T.expected)) : null, T.closed ? tx.closed : T.occPct != null ? tx.full(T.occPct) : null].filter(Boolean);
  const todayCard = (
    <div className="vl-card" data-dash-today style={{ padding: isMobile ? "16px 14px" : "20px 22px" }}>
      <Label c={c} right={todayDate}>{tx.today}</Label>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
        <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 28, fontWeight: 300, color: c.text, lineHeight: 1.1 }}>{tx.nAppts(todayAppts.length)}</div>
        {headBits.length > 0 && <div style={{ fontSize: 12, color: c.textSub }}>{headBits.join(" · ")}</div>}
      </div>
      {todayAppts.length === 0 ? (
        <div style={{ padding: "14px 0 6px", fontSize: 12, color: c.textMuted }}>
          {tx.nothingToday}{" "}
          <button type="button" onClick={onOpenAgenda} style={{ background: "none", border: "none", padding: 0, color: accent, cursor: "pointer", font: "inherit", fontSize: 12 }}>{tx.viewAgenda}<ArrowRight /></button>
        </div>
      ) : (
        <div>
          {T.list.map(row => row.kind === "gap" ? (
            <div key={row.key} style={{ fontSize: 11, color: c.textMuted, padding: "6px 10px 6px 68px", borderLeft: "none", display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ flex: "0 0 14px", height: 0, borderTop: `1px dashed ${c.border}` }} />{tx.free(fmtTime(hm(row.from)), fmtTime(hm(row.to)))}
            </div>
          ) : row.kind === "now" ? (
            <div key="now" aria-hidden="true" style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0 2px" }}>
              <span style={{ fontSize: 10, fontWeight: 600, color: accent, letterSpacing: "0.04em", minWidth: 56, textAlign: "right", whiteSpace: "nowrap" }}>{tx.now(fmtTime(hm(nowMin)))}</span>
              <span style={{ flex: 1, height: 0, borderTop: `1.5px solid ${accent}` }} />
            </div>
          ) : (
            <ApptRow key={row.key} a={row.a} open={openId === (row.a._slotKey || row.a.id)} onToggle={() => toggle(row.a._slotKey || row.a.id)}
              renderApptCard={renderApptCard} c={c} accent={accent} tx={tx} mark={row.mark} sub={row.sub} showStaff={showStaff} bleed={isMobile ? 0 : 14} />
          ))}
        </div>
      )}
      <div style={{ fontSize: 11, color: c.textMuted, marginTop: 12, paddingTop: 10, borderTop: `1px solid ${c.border}` }}>{tx.tomorrow(T.tmrN, T.tmrFirst)}</div>
    </div>
  );

  const numbersCard = !hasAny ? null : (
    <div className="vl-card" data-dash-numbers style={{ padding: isMobile ? "16px 14px" : "18px 20px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12, alignItems: "end" }}>
        <Stat c={c} label={tx.thisWeek} value={fmtAmt(cur, N.week.cur)} delta={delta(N.week.delta)} />
        <Stat c={c} label={tx.thisMonth} value={fmtAmt(cur, N.month.cur)} delta={delta(N.month.delta)} />
        <Stat c={c} label={tx.next7} value={N.next7 != null ? `${N.next7}%` : "—"} sub={N.next7 != null ? tx.fullWord : null} />
      </div>
      {!isStarter && onOpenAnalytics && (
        <button type="button" onClick={() => onOpenAnalytics("overview")} style={{ marginTop: 14, background: "none", border: "none", padding: 0, color: accent, cursor: "pointer", font: "inherit", fontSize: 11 }}>{tx.allNumbers}<ArrowRight /></button>
      )}
    </div>
  );

  // Snelle acties: dezelfde zeven als voorheen (OwnerApp bouwt ze), in de
  // tegelstijl van toen. Telefoon 3 per rij, computer 2.
  const actionsCard = quickActions.length > 0 && (
    <div className="vl-card" data-quick-actions data-tour="quick-actions" style={{ padding: isMobile ? 14 : 18 }}>
      <Label c={c}>{tx.actions}</Label>
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(3, minmax(0, 1fr))" : "repeat(2, minmax(0, 1fr))", gap: 8 }}>
        {quickActions.map(x => (
          <button key={x.key} type="button" className={`vl-tile${x.primary ? " primary" : ""}`} title={x.title} onClick={x.onClick}>
            <span className="vl-tile-ico"><NavIcon name={x.icon} size={15} color="currentColor" /></span>
            <span className="vl-tile-label">{x.label}</span>
          </button>
        ))}
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14, marginBottom: 22 }}>
        {todoCard}{todayCard}{numbersCard}{actionsCard}
      </div>
    );
  }
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.35fr) minmax(0, 1fr)", gap: 18, alignItems: "start", marginBottom: 22 }}>
      {todayCard}
      <div style={{ display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}>
        {todoCard}{numbersCard}{actionsCard}
      </div>
    </div>
  );
}
