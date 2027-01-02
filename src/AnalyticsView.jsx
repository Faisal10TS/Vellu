// Analytics van de eigenaar (december 2026). Vervangt de oude pagina met losse
// "7 dagen / 30 dagen / 90 dagen"-blokken door vier tabs:
//   Overzicht  hoe ging de gekozen periode, vergeleken met de vorige
//   Agenda     hoe vol staan de komende twee weken, en wanneer is het druk
//   Klanten    komen ze terug, wie is aan de beurt, wie zijn de vaste klanten
//   Team       per teamlid, voor dezelfde periode als Overzicht
// Het rekenwerk staat in analyticsData.js. De geschiedenis (alle afspraken,
// alleen de kolommen die hier nodig zijn) wordt bij het openen één keer
// opgehaald: het geheugen van de app heeft alleen de laatste 90 dagen, en
// "komt terug" of een jaar vergelijken gaat verder terug.
import { Fragment, useEffect, useMemo, useState } from "react";
import {
  supabase, salonNow, fmt, fmtAmt, fmtTime, dateLocale, formatRegion,
  ServiceIcon, serviceIconKeyOf, getWhatsAppUrl, salonLangOf, isSaleRow, tzFor,
  selRing,
} from "./shared.jsx";
import {
  periodWindows, summarize, runningTotals, changePct, teamStats, buildClients, dueClients,
  clientMetrics, occupancy, busyGrid, firstVisits, addDays, datesFrom, daysBetween,
  lengthIv, revenueSplit,
} from "./analyticsData.js";
import { loadApptHistory, mergeHistory } from "./apptHistory.js";


const KINDS = ["week", "month", "quarter", "year", "custom"];

const TX = {
  nl: {
    tabs: { overview: "Overzicht", agenda: "Agenda", clients: "Klanten", team: "Team" },
    kinds: { week: "Week", month: "Maand", quarter: "Kwartaal", year: "Jaar", custom: "Eigen" },
    quarter: (q, y) => `K${q} ${y}`,
    vs: (r) => `vergeleken met ${r}`, noCompare: "nog geen volledige vorige periode in Vellu",
    prev: "Vorige periode", next: "Volgende periode", from: "Van", to: "T/m",
    revenue: "Omzet", thisPeriod: "Deze periode", lastPeriod: "Vorige periode", uptoDay: "t/m deze dag",
    treatments: "Behandelingen", products: "Producten",
    visits: "Afspraken", visitsSub: "afgerond",
    avgTicket: "Gem. besteding", avgTicketSub: "per afspraak",
    newClients: "Nieuwe klanten", newClientsSub: (p, n) => `${p}% van ${n} ${n === 1 ? "klant" : "klanten"}`,
    occ: "Bezetting", occSub: "op gewerkte dagen",
    prevWas: (v) => `vorige periode: ${v}`,
    insights: "Wat valt op",
    insDue: (n) => n === 1 ? "1 klant is aan de beurt voor een nieuwe afspraak en heeft nog niets geboekt." : `${n} klanten zijn aan de beurt voor een nieuwe afspraak en hebben nog niets geboekt.`,
    seeWho: "Bekijk wie",
    insDays: (best, p, quiet) => `${best} bracht de meeste omzet (${p}%), ${quiet} het minst.`,
    insGrow: (s, n, p) => `${s} groeit: ${n}× tegen ${p}× in de vorige periode.`,
    insMissed: (n, amt) => `${n}× no-show of te laat geannuleerd: ${amt} aan gemiste omzet.`,
    insFee: (amt) => `Een no-show-vergoeding van 20% was ${amt} geweest.`,
    setUp: "Instellen",
    insNew: (n, d) => `${n} nieuwe klanten, ${d} meer dan in de vorige periode.`,
    popular: "Populaire diensten", top5: "Top 5", productsSold: "Verkochte producten",
    noData: "Geen afspraken in deze periode.",
    loading: "Gegevens laden…",
    histFailed: "Oudere afspraken konden niet geladen worden. Je ziet nu alleen de laatste 90 dagen.",
    next14: "Komende 14 dagen", bookedOfOpen: "van de open uren geboekt", alreadyBooked: "al geboekt",
    halfFull: "half vol", closed: "dicht",
    quietDay: "Rustigste dag komende 7 dagen",
    dayBooked: (p, n) => `${p}% geboekt · ${n} ${n === 1 ? "afspraak" : "afspraken"}`,
    freeAt: "Nog vrij", shareSlots: "Deel vrije plekken", waitlistN: (n) => `Wachtlijst (${n})`,
    shareText: (salon, day, wins, link) => `Nog plek bij ${salon} op ${day}: ${wins}. Boek direct via ${link}`,
    copied: "Tekst gekopieerd", copyFailed: "Kopiëren lukte niet",
    weekFull: "Je komende week zit goed vol: geen dag met veel vrije tijd.",
    pickDay: "Kies een dag om de vrije plekken te zien.",
    perMember: "Per teamlid", bookedAmt: (amt) => `${amt} geboekt`,
    busy: "Wanneer is het druk", busySub: "gemiddeld per week, laatste 8 weken", calm: "rustig", full: "druk",
    cellText: (day, hrs, mins) => `${day} ${hrs}: gemiddeld ${mins} geboekt`,
    cellTextTeam: (day, hrs, mins) => `${day} ${hrs}: gemiddeld ${mins} geboekt, alle teamleden samen`,
    noBusy: "Nog te weinig afspraken in de laatste 8 weken.",
    comeBack: "Komt terug", comeBackSub: "binnen 12 weken",
    rebook: "Volgende al geboekt", rebookSub: "bij het bezoek",
    rhythm: "Ritme", rhythmSub: "gemiddeld tussen bezoeken", weeksShort: (x) => `${x} wk`,
    notEnough: "nog te weinig gegevens",
    newVsReturning: "Nieuw en terugkerend", sixMonths: "6 maanden", newL: "Nieuw", returningL: "Terugkerend",
    due: "Aan de beurt", dueSub: "gebruikelijke tijd voorbij, niets geboekt",
    every: (w) => `meestal om de ${w} wk`,
    lateW: (w) => `${w} wk over tijd`, lateD: (d) => `${d} ${d === 1 ? "dag" : "dagen"} over tijd`,
    mailSent: "herinneringsmail verstuurd", noDue: "Niemand is op dit moment over tijd.",
    showAll: (n) => `Toon alle (${n})`, showLess: "Toon minder",
    best: "Beste klanten", bestSub: "laatste 12 maanden",
    visitsN: (n) => `${n} ${n === 1 ? "bezoek" : "bezoeken"}`,
    noPhone: "geen telefoonnummer",
    apptsN: (n) => `${n} ${n === 1 ? "afspraak" : "afspraken"}`, completedPct: (p) => `${p}% afgerond`,
    noShowPct: (p) => `${p}% no-show`, clientsN: (n) => `${n} ${n === 1 ? "klant" : "klanten"}`,
    occN: (p) => `${p}% bezet`, avgN: (amt) => `gem. ${amt}`,
    productsByStaff: "Producten per teamlid", itemsN: (n) => `${n} stuks`,
    noTeam: "Nog geen afspraken van het team in deze periode.",
    minutes: (m) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} u${m % 60 ? ` ${m % 60} min` : ""}`,
  },
  en: {
    tabs: { overview: "Overview", agenda: "Agenda", clients: "Clients", team: "Team" },
    kinds: { week: "Week", month: "Month", quarter: "Quarter", year: "Year", custom: "Custom" },
    quarter: (q, y) => `Q${q} ${y}`,
    vs: (r) => `compared with ${r}`, noCompare: "no full previous period in Vellu yet",
    prev: "Previous period", next: "Next period", from: "From", to: "To",
    revenue: "Revenue", thisPeriod: "This period", lastPeriod: "Previous period", uptoDay: "up to this day",
    treatments: "Treatments", products: "Products",
    visits: "Appointments", visitsSub: "completed",
    avgTicket: "Average spend", avgTicketSub: "per appointment",
    newClients: "New clients", newClientsSub: (p, n) => `${p}% of ${n} ${n === 1 ? "client" : "clients"}`,
    occ: "Occupancy", occSub: "on days worked",
    prevWas: (v) => `previous period: ${v}`,
    insights: "What stands out",
    insDue: (n) => n === 1 ? "1 client is due for a visit and hasn't booked yet." : `${n} clients are due for a visit and haven't booked yet.`,
    seeWho: "See who",
    insDays: (best, p, quiet) => `${best} brought in the most revenue (${p}%), ${quiet} the least.`,
    insGrow: (s, n, p) => `${s} is growing: ${n}× versus ${p}× in the previous period.`,
    insMissed: (n, amt) => `${n}× no-show or late cancellation: ${amt} in missed revenue.`,
    insFee: (amt) => `A 20% no-show fee would have been ${amt}.`,
    setUp: "Set up",
    insNew: (n, d) => `${n} new clients, ${d} more than in the previous period.`,
    popular: "Popular services", top5: "Top 5", productsSold: "Products sold",
    noData: "No appointments in this period.",
    loading: "Loading data…",
    histFailed: "Older appointments couldn't be loaded. You're only seeing the last 90 days.",
    next14: "Next 14 days", bookedOfOpen: "of open hours booked", alreadyBooked: "already booked",
    halfFull: "half full", closed: "closed",
    quietDay: "Quietest day in the next 7 days",
    dayBooked: (p, n) => `${p}% booked · ${n} ${n === 1 ? "appointment" : "appointments"}`,
    freeAt: "Still free", shareSlots: "Share open slots", waitlistN: (n) => `Waitlist (${n})`,
    shareText: (salon, day, wins, link) => `Openings at ${salon} on ${day}: ${wins}. Book here: ${link}`,
    copied: "Text copied", copyFailed: "Couldn't copy",
    weekFull: "Your coming week is nicely full: no day with much free time.",
    pickDay: "Pick a day to see the open slots.",
    perMember: "Per team member", bookedAmt: (amt) => `${amt} booked`,
    busy: "When are you busy", busySub: "average per week, last 8 weeks", calm: "quiet", full: "busy",
    cellText: (day, hrs, mins) => `${day} ${hrs}: on average ${mins} booked`,
    cellTextTeam: (day, hrs, mins) => `${day} ${hrs}: on average ${mins} booked, all team members together`,
    noBusy: "Not enough appointments in the last 8 weeks yet.",
    comeBack: "Come back", comeBackSub: "within 12 weeks",
    rebook: "Next one booked", rebookSub: "at the visit",
    rhythm: "Rhythm", rhythmSub: "average between visits", weeksShort: (x) => `${x} wk`,
    notEnough: "not enough data yet",
    newVsReturning: "New and returning", sixMonths: "6 months", newL: "New", returningL: "Returning",
    due: "Due for a visit", dueSub: "usual time has passed, nothing booked",
    every: (w) => `usually every ${w} wk`,
    lateW: (w) => `${w} wk overdue`, lateD: (d) => `${d} ${d === 1 ? "day" : "days"} overdue`,
    mailSent: "reminder email sent", noDue: "Nobody is overdue right now.",
    showAll: (n) => `Show all (${n})`, showLess: "Show less",
    best: "Best clients", bestSub: "last 12 months",
    visitsN: (n) => `${n} ${n === 1 ? "visit" : "visits"}`,
    noPhone: "no phone number",
    apptsN: (n) => `${n} ${n === 1 ? "appointment" : "appointments"}`, completedPct: (p) => `${p}% completed`,
    noShowPct: (p) => `${p}% no-show`, clientsN: (n) => `${n} ${n === 1 ? "client" : "clients"}`,
    occN: (p) => `${p}% booked`, avgN: (amt) => `avg ${amt}`,
    productsByStaff: "Products per team member", itemsN: (n) => `${n} ${n === 1 ? "item" : "items"}`,
    noTeam: "No team appointments in this period yet.",
    minutes: (m) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`,
  },
  es: {
    tabs: { overview: "Resumen", agenda: "Agenda", clients: "Clientes", team: "Equipo" },
    kinds: { week: "Semana", month: "Mes", quarter: "Trimestre", year: "Año", custom: "Fechas" },
    quarter: (q, y) => `T${q} ${y}`,
    vs: (r) => `comparado con ${r}`, noCompare: "aún no hay un periodo anterior completo en Vellu",
    prev: "Periodo anterior", next: "Periodo siguiente", from: "Desde", to: "Hasta",
    revenue: "Ingresos", thisPeriod: "Este periodo", lastPeriod: "Periodo anterior", uptoDay: "hasta este día",
    treatments: "Tratamientos", products: "Productos",
    visits: "Citas", visitsSub: "completadas",
    avgTicket: "Gasto medio", avgTicketSub: "por cita",
    newClients: "Clientes nuevos", newClientsSub: (p, n) => `${p}% de ${n} ${n === 1 ? "cliente" : "clientes"}`,
    occ: "Ocupación", occSub: "en días trabajados",
    prevWas: (v) => `periodo anterior: ${v}`,
    insights: "Lo más destacado",
    insDue: (n) => n === 1 ? "A 1 cliente ya le toca volver y aún no ha reservado." : `A ${n} clientes ya les toca volver y aún no han reservado.`,
    seeWho: "Ver quiénes",
    insDays: (best, p, quiet) => `${best} trajo más ingresos (${p}%), ${quiet} el que menos.`,
    insGrow: (s, n, p) => `${s} está creciendo: ${n}× frente a ${p}× en el periodo anterior.`,
    insMissed: (n, amt) => `${n}× ausencia o cancelación tardía: ${amt} en ingresos perdidos.`,
    insFee: (amt) => `Una tarifa por ausencia del 20% habría sido ${amt}.`,
    setUp: "Configurar",
    insNew: (n, d) => `${n} clientes nuevos, ${d} más que en el periodo anterior.`,
    popular: "Servicios populares", top5: "Top 5", productsSold: "Productos vendidos",
    noData: "No hay citas en este periodo.",
    loading: "Cargando datos…",
    histFailed: "No se pudieron cargar las citas anteriores. Solo ves los últimos 90 días.",
    next14: "Próximos 14 días", bookedOfOpen: "de las horas abiertas reservadas", alreadyBooked: "ya reservado",
    halfFull: "medio lleno", closed: "cerrado",
    quietDay: "Día más tranquilo de los próximos 7 días",
    dayBooked: (p, n) => `${p}% reservado · ${n} ${n === 1 ? "cita" : "citas"}`,
    freeAt: "Aún libre", shareSlots: "Compartir huecos libres", waitlistN: (n) => `Lista de espera (${n})`,
    shareText: (salon, day, wins, link) => `Hay huecos libres en ${salon} el ${day}: ${wins}. Reserva aquí: ${link}`,
    copied: "Texto copiado", copyFailed: "No se pudo copiar",
    weekFull: "Tu próxima semana está bastante llena: no hay días con mucho tiempo libre.",
    pickDay: "Elige un día para ver los huecos libres.",
    perMember: "Por miembro del equipo", bookedAmt: (amt) => `${amt} reservado`,
    busy: "Cuándo hay más trabajo", busySub: "promedio por semana, últimas 8 semanas", calm: "tranquilo", full: "lleno",
    cellText: (day, hrs, mins) => `${day} ${hrs}: promedio ${mins} reservado`,
    cellTextTeam: (day, hrs, mins) => `${day} ${hrs}: promedio ${mins} reservado, todo el equipo junto`,
    noBusy: "Aún hay pocas citas en las últimas 8 semanas.",
    comeBack: "Vuelve", comeBackSub: "dentro de 12 semanas",
    rebook: "Próxima ya reservada", rebookSub: "en la visita",
    rhythm: "Ritmo", rhythmSub: "promedio entre visitas", weeksShort: (x) => `${x} sem`,
    notEnough: "aún pocos datos",
    newVsReturning: "Nuevos y recurrentes", sixMonths: "6 meses", newL: "Nuevos", returningL: "Recurrentes",
    due: "Les toca volver", dueSub: "pasó su tiempo habitual, sin reserva",
    every: (w) => `normalmente cada ${w} sem`,
    lateW: (w) => `${w} sem de retraso`, lateD: (d) => `${d} ${d === 1 ? "día" : "días"} de retraso`,
    mailSent: "recordatorio enviado", noDue: "Nadie está atrasado en este momento.",
    showAll: (n) => `Ver todos (${n})`, showLess: "Ver menos",
    best: "Mejores clientes", bestSub: "últimos 12 meses",
    visitsN: (n) => `${n} ${n === 1 ? "visita" : "visitas"}`,
    noPhone: "sin teléfono",
    apptsN: (n) => `${n} ${n === 1 ? "cita" : "citas"}`, completedPct: (p) => `${p}% completadas`,
    noShowPct: (p) => `${p}% ausencias`, clientsN: (n) => `${n} ${n === 1 ? "cliente" : "clientes"}`,
    occN: (p) => `${p}% ocupado`, avgN: (amt) => `media ${amt}`,
    productsByStaff: "Productos por miembro", itemsN: (n) => `${n} uds.`,
    noTeam: "Aún no hay citas del equipo en este periodo.",
    minutes: (m) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`,
  },
};

// WhatsApp-bericht aan een klant die aan de beurt is: in HAAR taal (de taal
// van haar laatste boeking), anders de salontaal. De aanhef is de klant: zij
// ontvangt het bericht via de wa.me-link van de salon.
const WA_DUE = {
  nl: (first, weeks, svc, salon, link) => `Hoi ${first}! Het is alweer ${weeks} ${weeks === 1 ? "week" : "weken"} sinds je laatste ${svc || "bezoek"} bij ${salon}. Zin om weer een afspraak te maken? Boek hier: ${link}`,
  en: (first, weeks, svc, salon, link) => `Hi ${first}! It's been ${weeks} ${weeks === 1 ? "week" : "weeks"} since your last ${svc || "visit"} at ${salon}. Would you like to book your next appointment? Book here: ${link}`,
  es: (first, weeks, svc, salon, link) => `¡Hola ${first}! Ya ${weeks === 1 ? "ha pasado 1 semana" : `han pasado ${weeks} semanas`} desde tu última visita${svc ? ` (${svc})` : ""} en ${salon}. ¿Te gustaría reservar tu próxima cita? Reserva aquí: ${link}`,
};

// ── Kleine hulpjes ─────────────────────────────────────────────
const parseD = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const hex6 = (h) => { const x = String(h || "").replace("#", ""); return "#" + (x.length === 3 ? x.split("").map(ch => ch + ch).join("") : x.slice(0, 6)); };
const alpha = (h, a) => hex6(h) + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, "0");
const pctOf = (a, b) => (b > 0 ? Math.round((a / b) * 100) : null);
const cap1 = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
// 2026-12-06 is een zondag: +dow geeft elke weekdag.
const wdName = (dow, loc, style = "short") => new Date(2026, 11, 6 + dow).toLocaleDateString(loc, { weekday: style });
const svcNameOf = (s, lang) => (!s ? "" : lang === "nl" ? s.name_nl : lang === "es" ? (s.name_es || s.name_en || s.name_nl) : (s.name_en || s.name_nl));
const hourShort = (h) => (formatRegion() === "US" ? `${h % 12 || 12}${h < 12 ? "a" : "p"}` : String(h));
const hm = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const waDigitsOk = (phone) => String(phone || "").replace(/[^0-9]/g, "").length >= 7;
const initialsOf = (name) => String(name || "?").trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w.charAt(0).toUpperCase()).join("") || "?";

function Arrow({ up, size = 9 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      {up ? <><line x1="12" y1="19" x2="12" y2="5" /><polyline points="5 12 12 5 19 12" /></> : <><line x1="12" y1="5" x2="12" y2="19" /><polyline points="19 12 12 19 5 12" /></>}
    </svg>
  );
}
function Chevron({ left }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {left ? <polyline points="15 18 9 12 15 6" /> : <polyline points="9 18 15 12 9 6" />}
    </svg>
  );
}
function WhatsAppLogo({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/>
    </svg>
  );
}
// Iconen bij "Wat valt op" (lijntekeningen, currentColor).
function InsightIcon({ kind }) {
  const p = { width: 15, height: 15, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" };
  if (kind === "users") return <svg {...p}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>;
  if (kind === "calendar") return <svg {...p}><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /><path d="M8 14h.01" /><path d="M12 14h.01" /><path d="M16 14h.01" /><path d="M8 18h.01" /><path d="M12 18h.01" /></svg>;
  if (kind === "trend") return <svg {...p}><polyline points="22 7 13.5 15.5 8.5 10.5 2 17" /><polyline points="16 7 22 7 22 13" /></svg>;
  if (kind === "alert") return <svg {...p}><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>;
  return <svg {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /><line x1="19" y1="3" x2="19" y2="7" /><line x1="17" y1="5" x2="21" y2="5" /></svg>;
}

// Verandering tegenover de vorige periode, als badge met pijltje + tekst
// (kleur is nooit het enige signaal).
function Delta({ value, suffix = "%", c }) {
  if (value == null || value === 0 || !Number.isFinite(value)) return null;
  const up = value > 0;
  const col = up ? c.success : c.danger;
  return (
    <span style={{ fontSize: 10, color: col, display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 8px", borderRadius: 6, background: alpha(col, 0.1), border: `1px solid ${alpha(col, 0.2)}`, whiteSpace: "nowrap" }}>
      <Arrow up={up} /> {Math.abs(value)}{suffix}
    </span>
  );
}

function Chip({ active, onClick, children, c, accent, compact }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} style={{
      padding: compact ? "7px 6px" : "7px 13px", flexGrow: compact ? 1 : 0, borderRadius: 8, cursor: "pointer", fontSize: 10, fontWeight: 600, fontFamily: "inherit",
      letterSpacing: "0.06em", textTransform: "uppercase", whiteSpace: "nowrap", flexShrink: 0,
      background: active ? accent : "transparent", color: active ? c.btnOnDark : c.textSub,
      border: `1px solid ${active ? accent : c.inputBorder}`, boxShadow: active ? selRing(accent, c.bg) : "none",
    }}>{children}</button>
  );
}

function CardHead({ title, sub, c, right }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, marginBottom: 14 }}>
      <div style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel }}>{title}</div>
      {right || (sub ? <div style={{ fontSize: 9, color: c.textMuted, letterSpacing: "0.06em", textTransform: "uppercase", textAlign: "right" }}>{sub}</div> : null)}
    </div>
  );
}

function Tile({ label, value, sub, delta, c, accent, isMobile }) {
  return (
    <div className="stat-card" style={{ display: "flex", flexDirection: "column", gap: 6, padding: isMobile ? "12px 12px" : "16px 18px", minWidth: 0 }}>
      <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: c.textLabel }}>{label}</div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: isMobile ? 26 : 30, fontWeight: 300, color: accent, lineHeight: 1 }}>{value}</div>
        {delta}
      </div>
      {sub && <div style={{ fontSize: 10, color: c.textMuted, lineHeight: 1.35 }}>{sub}</div>}
    </div>
  );
}

// Lopend totaal van de omzet: deze periode (lijn) tegen de vorige (stippel).
// Hover/tik toont per dag beide totalen.
function RunningChart({ dates, curRun, prevRun, c, accent, cur, loc, tx }) {
  const [hover, setHover] = useState(null);
  const N = Math.max(dates.length, prevRun.length, 2);
  const W = 600, H = 150, PT = 12, PB = 4;
  const max = Math.max(1, ...curRun, ...prevRun);
  const x = (i) => (i / (N - 1)) * W;
  const y = (v) => PT + (1 - v / max) * (H - PT - PB);
  const path = (arr) => arr.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const area = curRun.length > 1 ? `${path(curRun)} L${x(curRun.length - 1).toFixed(1)},${H - PB} L0,${H - PB} Z` : "";
  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (!r.width) return;
    setHover(Math.max(0, Math.min(N - 1, Math.round(((e.clientX - r.left) / r.width) * (N - 1)))));
  };
  const fmtDay = (s) => parseD(s).toLocaleDateString(loc, { day: "numeric", month: "short" });
  const ticks = dates.length ? [0, Math.floor((dates.length - 1) / 2), dates.length - 1] : [];
  const last = curRun.length - 1;
  const hv = hover;
  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ display: "flex", gap: 14, fontSize: 10, color: c.textSub, marginBottom: 8, flexWrap: "wrap" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 16, height: 2, background: accent, borderRadius: 2 }} />{tx.thisPeriod}</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 16, height: 0, borderTop: `2px dashed ${c.textMuted}` }} />{tx.lastPeriod}</span>
      </div>
      <div style={{ position: "relative", height: H }}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ width: "100%", height: H, display: "block", overflow: "visible", touchAction: "pan-y" }}
          onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label={`${tx.thisPeriod} / ${tx.lastPeriod}`}>
          <line x1="0" x2={W} y1={H - PB} y2={H - PB} stroke={c.border} strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <line x1="0" x2={W} y1={y(max / 2)} y2={y(max / 2)} stroke={c.border} strokeWidth="1" strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
          {prevRun.length > 1 && <path d={path(prevRun)} fill="none" stroke={c.textMuted} strokeWidth="2" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" opacity="0.7" />}
          {area && <path d={area} fill={alpha(accent, 0.1)} stroke="none" />}
          {curRun.length > 1 && <path d={path(curRun)} fill="none" stroke={accent} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
          {hv != null && <line x1={x(hv)} x2={x(hv)} y1={PT} y2={H - PB} stroke={c.textMuted} strokeWidth="1" vectorEffect="non-scaling-stroke" />}
        </svg>
        {last >= 0 && hv == null && (
          <span style={{ position: "absolute", left: `${(x(last) / W) * 100}%`, top: y(curRun[last]), width: 9, height: 9, borderRadius: "50%", background: accent, border: `2px solid ${c.bg || "#fff"}`, transform: "translate(-50%,-50%)", pointerEvents: "none" }} />
        )}
        {hv != null && hv < curRun.length && (
          <span style={{ position: "absolute", left: `${(x(hv) / W) * 100}%`, top: y(curRun[hv]), width: 9, height: 9, borderRadius: "50%", background: accent, border: `2px solid ${c.bg || "#fff"}`, transform: "translate(-50%,-50%)", pointerEvents: "none" }} />
        )}
        {hv != null && (
          <div style={{ position: "absolute", top: -6, left: `${Math.min(82, Math.max(18, (x(hv) / W) * 100))}%`, transform: "translate(-50%,-100%)", background: c.selectBg, border: `1px solid ${c.border}`, borderRadius: 8, padding: "6px 9px", fontSize: 11, color: c.text, whiteSpace: "nowrap", pointerEvents: "none", boxShadow: "0 6px 18px rgba(0,0,0,0.12)", zIndex: 2 }}>
            <div style={{ fontSize: 10, color: c.textMuted, marginBottom: 2 }}>{hv < dates.length ? fmtDay(dates[hv]) : ""} · {tx.uptoDay}</div>
            {hv < curRun.length && <div>{tx.thisPeriod}: <b style={{ fontWeight: 600 }}>{fmtAmt(cur, curRun[hv])}</b></div>}
            {hv < prevRun.length && <div style={{ color: c.textSub }}>{tx.lastPeriod}: {fmtAmt(cur, prevRun[hv])}</div>}
          </div>
        )}
      </div>
      <div style={{ position: "relative", height: 14, marginTop: 6 }}>
        {ticks.map((i, k) => (
          <span key={k} style={{ position: "absolute", left: `${(x(i) / W) * 100}%`, transform: k === 0 ? "none" : k === 2 ? "translateX(-100%)" : "translateX(-50%)", fontSize: 9, color: c.textMuted, whiteSpace: "nowrap" }}>{fmtDay(dates[i])}</span>
        ))}
      </div>
    </div>
  );
}

// Twee weken vooruit: per dag hoe vol (staaf) met een lijn op de helft. Tik
// op een dag = die dag in de kaart eronder.
function DayBars({ days, selected, onSelect, c, accent, cur, loc, tx }) {
  return (
    <div>
      <div style={{ position: "relative", height: 116, display: "flex", alignItems: "flex-end", gap: 2 }}>
        <div aria-hidden="true" style={{ position: "absolute", left: 0, right: 0, bottom: 58, borderTop: `1px dashed ${c.textMuted}`, opacity: 0.55, pointerEvents: "none" }} />
        {days.map(d => {
          const closed = d.pct == null;
          const sel = d.date === selected;
          const label = parseD(d.date).toLocaleDateString(loc, { weekday: "short", day: "numeric", month: "short" });
          return (
            <button key={d.date} type="button" disabled={closed} onClick={() => onSelect(d.date)} aria-pressed={sel}
              title={closed ? `${label} · ${tx.closed}` : `${label} · ${d.pct}% · ${fmtAmt(cur, d.value)}`}
              aria-label={closed ? `${label}: ${tx.closed}` : `${label}: ${d.pct}%`}
              style={{ flex: 1, minWidth: 0, height: "100%", display: "flex", alignItems: "flex-end", background: sel ? c.bgCardHover : "none", borderRadius: 6, border: "none", padding: 0, cursor: closed ? "default" : "pointer" }}>
              {closed
                ? <span style={{ width: "100%", height: 2, background: c.border, borderRadius: 2 }} />
                : <span style={{ width: "100%", height: `${Math.max(3, Math.min(100, d.pct))}%`, borderRadius: "4px 4px 0 0", background: d.pct >= 50 ? accent : alpha(accent, 0.42) }} />}
            </button>
          );
        })}
      </div>
      <div style={{ display: "flex", gap: 2, marginTop: 7 }}>
        {days.map(d => {
          const dt = parseD(d.date);
          const sel = d.date === selected;
          return (
            <div key={d.date} style={{ flex: 1, minWidth: 0, textAlign: "center", fontSize: 9, lineHeight: 1.35, color: sel ? c.text : c.textMuted, fontWeight: sel ? 600 : 400 }}>
              {dt.toLocaleDateString(loc, { weekday: "narrow" })}<br />{dt.getDate()}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Weekdag x uur: hoeveel minuten er gemiddeld geboekt stonden. Eén kleur,
// lichter = rustiger.
function Heatmap({ grid, order, lo, hi, c, accent, loc, tx, isMobile, team }) {
  const cellText = team ? tx.cellTextTeam : tx.cellText;
  const [sel, setSel] = useState(null);
  const hours = [];
  for (let h = lo; h <= hi; h++) hours.push(h);
  const max = Math.max(1, ...order.flatMap(d => hours.map(h => grid[d][h])));
  const step = hours.length > 10 ? 2 : 1;
  const readout = sel ? cellText(cap1(wdName(sel.d, loc, "long")), `${fmtTime(hm(sel.h * 60))}–${fmtTime(hm((sel.h + 1) * 60))}`, tx.minutes(Math.round(grid[sel.d][sel.h]))) : null;
  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: `30px repeat(${hours.length}, minmax(0, 1fr))`, gap: 2 }} onMouseLeave={() => setSel(null)}>
        <div />
        {hours.map(h => <div key={h} style={{ fontSize: 9, color: c.textMuted, textAlign: "center", lineHeight: "14px" }}>{(h - lo) % step === 0 ? hourShort(h) : ""}</div>)}
        {order.map(d => (
          <Fragment key={d}>
            <div style={{ fontSize: 10, color: c.textMuted, alignSelf: "center" }}>{cap1(wdName(d, loc)).replace(/\.$/, "")}</div>
            {hours.map(h => {
              const v = grid[d][h];
              const on = sel && sel.d === d && sel.h === h;
              return (
                <button key={h} type="button" onMouseEnter={() => setSel({ d, h })} onFocus={() => setSel({ d, h })} onClick={() => setSel({ d, h })}
                  aria-label={cellText(wdName(d, loc, "long"), fmtTime(hm(h * 60)), tx.minutes(Math.round(v)))}
                  style={{ height: isMobile ? 22 : 24, borderRadius: 4, padding: 0, cursor: "pointer", border: "none", boxShadow: on ? `inset 0 0 0 2px ${c.text}` : "none", background: v > 0.5 ? alpha(accent, 0.12 + 0.88 * (v / max)) : c.inputBg }} />
              );
            })}
          </Fragment>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginTop: 10, minHeight: 18, flexWrap: "wrap" }}>
        <div style={{ fontSize: 11, color: c.textSub }}>{readout || ""}</div>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 9, color: c.textMuted, marginLeft: "auto" }}>
          {tx.calm}
          {[0.15, 0.35, 0.55, 0.75, 1].map(a => <span key={a} style={{ width: 12, height: 10, borderRadius: 3, background: alpha(accent, 0.12 + 0.88 * a) }} />)}
          {tx.full}
        </div>
      </div>
    </div>
  );
}

// Nieuw en terugkerend per maand, gestapeld.
function StackedMonths({ months, c, accent, loc, tx }) {
  const max = Math.max(1, ...months.map(m => m.newCount + m.returning));
  const BAR = 104;
  return (
    <div>
      <div style={{ display: "flex", gap: 14, fontSize: 10, color: c.textSub, marginBottom: 10 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: accent }} />{tx.returningL}</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: alpha(accent, 0.38) }} />{tx.newL}</span>
      </div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 10 }}>
        {months.map(m => {
          const tot = m.newCount + m.returning;
          const name = new Date(m.year, m.month, 1).toLocaleDateString(loc, { month: "short" });
          return (
            <div key={m.key} title={`${name}: ${m.returning} ${tx.returningL.toLowerCase()}, ${m.newCount} ${tx.newL.toLowerCase()}`} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "stretch" }}>
              <div style={{ textAlign: "center", fontSize: 10, color: c.textSub, marginBottom: 4, fontVariantNumeric: "tabular-nums" }}>{tot || ""}</div>
              <div style={{ height: BAR, display: "flex", flexDirection: "column", justifyContent: "flex-end", gap: m.newCount && m.returning ? 2 : 0 }}>
                {m.newCount > 0 && <div style={{ height: Math.max(3, (m.newCount / max) * BAR), background: alpha(accent, 0.38), borderRadius: "4px 4px 0 0" }} />}
                {m.returning > 0 && <div style={{ height: Math.max(3, (m.returning / max) * BAR), background: accent, borderRadius: m.newCount ? 0 : "4px 4px 0 0" }} />}
                {tot === 0 && <div style={{ height: 2, background: c.border }} />}
              </div>
              <div style={{ textAlign: "center", fontSize: 9, color: c.textMuted, marginTop: 6 }}>{cap1(name).replace(/\.$/, "")}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ServiceRow({ s, max, last, svc, c, accent, cur, categories }) {
  const thumb = svc?.photos?.[0]?.url || (typeof svc?.photos?.[0] === "string" ? svc.photos[0] : null);
  const ik = thumb ? null : serviceIconKeyOf(svc || { name: s.label }, categories);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: last ? 0 : 14 }}>
      {ik === "none" ? <div aria-hidden="true" style={{ width: 40, height: 40, flexShrink: 0 }} /> : (
        <div style={{ width: 40, height: 40, borderRadius: 10, background: c.inputBg, border: `1px solid ${c.border}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, overflow: "hidden", position: "relative" }}>
          {thumb ? <img src={thumb} alt="" loading="lazy" onError={e => { e.target.style.display = "none"; }} style={{ width: "100%", height: "100%", objectFit: "cover", position: "absolute", inset: 0 }} /> : <ServiceIcon name={ik} size={16} color={c.textMuted} />}
        </div>
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 6 }}>
          <span style={{ fontSize: 13, fontWeight: 500, color: c.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.name}</span>
          <span style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 15, color: accent, flexShrink: 0, lineHeight: 1 }}>{fmtAmt(cur, s.revenue)}</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ flex: 1, height: 5, borderRadius: 4, background: c.inputBg, overflow: "hidden" }}>
            <div style={{ height: "100%", borderRadius: 4, background: accent, width: `${(s.count / max) * 100}%` }} />
          </div>
          <span style={{ fontSize: 10, color: c.textMuted, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{s.count}×</span>
        </div>
      </div>
    </div>
  );
}

export default function AnalyticsView({ salonData, appts, lang, c, accent, isMobile, cur, toast, reviews, onOpenClients, onOpenSettings, initialTab = null, onTabChange }) {
  const tx = TX[lang] || TX.en;
  const loc = dateLocale(lang);
  const ownerId = salonData.owner_id;
  const countryCode = salonData.country_code;
  const now = salonNow(salonData);
  const today = fmt(now);
  // Vrije tijd vandaag pas vanaf het volgende kwartier (geen "nog vrij 16:51").
  const nowMin = Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15;
  const weekStart = formatRegion() === "US" ? 0 : 1;
  const staffAll = useMemo(() => salonData.staff || [], [salonData.staff]);
  const services = useMemo(() => salonData.services || [], [salonData.services]);
  const members = useMemo(() => staffAll.filter(m => m.active !== false), [staffAll]);
  // Teamaccount: andere regel voor uitzonderingsdagen (zie workWindows). Met
  // medewerkers (team of gedeeld account) telt de bezetting per medewerker.
  const isTeam = salonData.account_type === "team";
  const tz = tzFor(salonData);
  const showTeam = staffAll.length > 0;
  const isPro = salonData.plan === "professional";

  // initialTab: vanaf het dashboard meteen op Klanten openen ("aan de beurt").
  // De gekozen tab staat in OwnerApp: terug naar Analytics = dezelfde tab, en de
  // terugpijl van de browser kan hem ook zetten.
  const tab = ["overview", "agenda", "clients", "team"].includes(initialTab) ? initialTab : "overview";
  const setTab = onTabChange;
  const [period, setPeriod] = useState({ kind: "month", offset: 0 });
  const [custom, setCustom] = useState(() => ({ from: addDays(today, -29), to: today }));
  const [history, setHistory] = useState(null);
  const [histFailed, setHistFailed] = useState(false);
  const [waitlist, setWaitlist] = useState([]);
  const [selDay, setSelDay] = useState(null);
  const [dueOpen, setDueOpen] = useState(false);

  // Geschiedenis: alle afspraken van de salon, smalle kolommen.
  useEffect(() => {
    if (!ownerId) return undefined;
    let off = false;
    (async () => {
      // Eén keer per sessie, gedeeld met het dashboard (apptHistory.js).
      const { data, error } = await loadApptHistory(ownerId);
      if (off) return;
      if (error) setHistFailed(true);
      setHistory(data || []);
    })();
    return () => { off = true; };
  }, [ownerId]);
  // Wie wacht er (voor de knop bij een rustige dag).
  useEffect(() => {
    if (!ownerId || salonData.waitlist_enabled === false) return undefined;
    let off = false;
    (async () => {
      const { data } = await supabase.from("waitlist").select("id, date, staff_id").eq("owner_id", ownerId).eq("status", "waiting").gte("date", today);
      if (!off && Array.isArray(data)) setWaitlist(data);
    })();
    return () => { off = true; };
  }, [ownerId, today, salonData.waitlist_enabled]);

  // Geschiedenis + wat de app in het geheugen heeft (dat is actueler: realtime).
  const rows = useMemo(() => mergeHistory(history, appts), [history, appts]);
  const ready = history !== null;

  // ── Periode (Overzicht + Team) ──
  const P = useMemo(() => {
    if (!ready) return null;
    const cu = period.kind === "custom" ? (custom.from <= custom.to ? custom : { from: custom.to, to: custom.from }) : null;
    const win = periodWindows(period.kind, period.offset, today, { weekStart, custom: cu });
    const first = firstVisits(rows, countryCode);
    const ctx = { services, staff: staffAll, countryCode, first };
    const curS = summarize(rows, win.from, win.effTo, ctx);
    const prevS = summarize(rows, win.prev.from, win.prev.to, ctx);
    const prevFull = win.prev.fullTo !== win.prev.to ? summarize(rows, win.prev.from, win.prev.fullTo, ctx) : prevS;
    const occOf = (from, to) => {
      if (from > to) return null;
      const days = occupancy(datesFrom(from, to), { sd: salonData, team: isTeam, members, appts: rows, today, nowMin, workedOnly: true });
      const out = { capacity: 0, booked: 0, perStaff: {} };
      for (const d of days) {
        out.capacity += d.capacity; out.booked += d.booked;
        for (const [id, v] of Object.entries(d.perStaff)) {
          const p = out.perStaff[id] || (out.perStaff[id] = { capacity: 0, booked: 0 });
          p.capacity += v.capacity; p.booked += v.booked;
        }
      }
      return out;
    };
    const occCur = occOf(win.from, win.effTo);
    const occPrev = occOf(win.prev.from, win.prev.to);
    const team = teamStats(rows, win.from, win.effTo, { services, staff: staffAll, reviews: salonData.reviews, countryCode, tz });
    // Stond de vorige periode helemaal in Vellu? Zo niet (nieuwe salon), dan
    // geen percentages: "+1343%" tegen een halve maand zegt niets.
    let firstDate = null;
    for (const a of rows) if (a.date && (!firstDate || a.date < firstDate)) firstDate = a.date;
    return {
      win, curS, prevS, fullPrev: !!firstDate && firstDate <= win.prev.from,
      dates: datesFrom(win.from, win.to),
      curRun: win.effTo >= win.from ? runningTotals(curS.byDay, win.from, win.effTo) : [],
      prevRun: runningTotals(prevFull.byDay, win.prev.from, win.prev.fullTo),
      occCur: occCur && occCur.capacity > 0 ? pctOf(occCur.booked, occCur.capacity) : null,
      occPrev: occPrev && occPrev.capacity > 0 ? pctOf(occPrev.booked, occPrev.capacity) : null,
      occStaff: occCur ? occCur.perStaff : {},
      team,
    };
  }, [ready, rows, period, custom, today, weekStart, countryCode, services, staffAll, salonData, isTeam, members, nowMin, tz]);

  // ── Klanten ──
  const C = useMemo(() => {
    if (!ready) return null;
    const clients = buildClients(rows, today, { countryCode, services });
    return { due: dueClients(clients, today), metrics: clientMetrics(clients, rows, today, { countryCode, tz }) };
  }, [ready, rows, today, countryCode, services, tz]);

  // ── Agenda: komende 14 dagen + drukte ──
  const A = useMemo(() => {
    if (!ready) return null;
    const dates = datesFrom(today, addDays(today, 13));
    const days = occupancy(dates, { sd: salonData, team: isTeam, members, appts: rows, today, nowMin });
    const capacity = days.reduce((s, d) => s + d.capacity, 0);
    const booked = days.reduce((s, d) => s + d.booked, 0);
    const value = days.reduce((s, d) => s + d.value, 0);
    // Waarde per medewerker (eigen deel bij een gedeelde boeking; zelfde
    // verdeling als de Team-tab).
    const staffValue = {};
    for (const a of rows) {
      if (!a.date || a.date < today || a.date > dates[dates.length - 1] || isSaleRow(a) || a.status === "cancelled" || a.status === "no_show") continue;
      for (const { id, amount } of revenueSplit(a, services, staffAll)) staffValue[id] = (staffValue[id] || 0) + amount;
    }
    const perStaff = members.map(m => {
      const cap = days.reduce((s, d) => s + (d.perStaff[m.id]?.capacity || 0), 0);
      const bk = days.reduce((s, d) => s + (d.perStaff[m.id]?.booked || 0), 0);
      return { id: m.id, name: m.name, pct: pctOf(bk, cap), value: Math.round((staffValue[m.id] || 0) * 100) / 100 };
    }).filter(r => r.pct != null);
    // Rustigste dag van de komende week (vanaf morgen: van vandaag is een
    // deel al voorbij) met nog minstens een uur vrij.
    let quiet = null;
    for (const d of days.slice(1, 8)) {
      if (d.capacity <= 0 || lengthIv(d.free) < 60) continue;
      const r = d.booked / d.capacity;
      if (!quiet || r < quiet.r) quiet = { date: d.date, r };
    }
    const grid = busyGrid(rows, today, 8);
    let lo = 24, hi = -1;
    grid.forEach(row => row.forEach((v, h) => { if (v > 0.5) { lo = Math.min(lo, h); hi = Math.max(hi, h); } }));
    if (hi >= 0 && hi - lo < 7) { const pad = 7 - (hi - lo); lo = Math.max(0, lo - Math.floor(pad / 2)); hi = Math.min(23, lo + 7); }
    return {
      days: days.map(d => ({ ...d, pct: d.capacity > 0 ? Math.round((d.booked / d.capacity) * 100) : null })),
      pct: pctOf(booked, capacity), value, perStaff,
      quiet: quiet && quiet.r < 0.8 ? quiet.date : null,
      grid, lo, hi,
    };
  }, [ready, rows, today, salonData, isTeam, members, nowMin, services, staffAll]);

  const slug = salonData.id;
  const salonName = salonData.name || "";
  const linkBase = slug ? `https://vellu.cc/${slug}` : "https://vellu.cc";
  const card = { background: c.bgCard, border: "1px solid " + c.border, borderRadius: 14, padding: isMobile ? "16px 16px" : "20px 22px", marginBottom: 14 };
  const fmtRange = (a, b) => {
    if (a === b) return parseD(a).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" });
    const sameYear = a.slice(0, 4) === b.slice(0, 4);
    return `${parseD(a).toLocaleDateString(loc, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) })} – ${parseD(b).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" })}`;
  };

  const share = async (text) => {
    try {
      if (isMobile && navigator.share) { await navigator.share({ text }); return; }
    } catch (e) {
      if (e?.name === "AbortError") return;
    }
    try { await navigator.clipboard.writeText(text); toast?.show?.(tx.copied); }
    catch { toast?.show?.(tx.copyFailed, "error"); }
  };

  const tabs = ["overview", "agenda", "clients", ...(showTeam ? ["team"] : [])];
  const activeTab = tabs.includes(tab) ? tab : "overview";

  // ── Periodekiezer ──
  const periodBar = P && (() => {
    const { win } = P;
    const k = period.kind;
    const d0 = parseD(win.from);
    const label = k === "month" ? cap1(d0.toLocaleDateString(loc, { month: "long", year: "numeric" }))
      : k === "quarter" ? tx.quarter(Math.floor(d0.getMonth() / 3) + 1, d0.getFullYear())
      : k === "year" ? String(d0.getFullYear())
      : fmtRange(win.from, win.to);
    const navBtn = (left, disabled) => (
      <button type="button" className="btn-ghost" disabled={disabled} aria-label={left ? tx.prev : tx.next}
        onClick={() => setPeriod(p => ({ ...p, offset: p.offset + (left ? -1 : 1) }))}
        style={{ width: 34, height: 34, padding: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: 8, opacity: disabled ? 0.35 : 1, cursor: disabled ? "default" : "pointer" }}>
        <Chevron left={left} />
      </button>
    );
    const dateInput = (val, on, aria) => (
      <input type="date" value={val} max={today} aria-label={aria} onChange={e => e.target.value && on(e.target.value)}
        style={{ background: c.inputBg, border: `1px solid ${c.inputBorder}`, borderRadius: 8, padding: "7px 9px", color: c.text, fontSize: 12, fontFamily: "inherit", colorScheme: "light dark" }} />
    );
    return (
      <div style={{ marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <div role="group" style={{ display: "flex", gap: isMobile ? 4 : 6, overflowX: "auto", maxWidth: "100%", width: isMobile ? "100%" : "auto", paddingBottom: 2 }}>
            {KINDS.map(kd => <Chip key={kd} compact={isMobile} active={k === kd} c={c} accent={accent} onClick={() => setPeriod({ kind: kd, offset: 0 })}>{tx.kinds[kd]}</Chip>)}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginLeft: isMobile ? 0 : "auto", width: isMobile ? "100%" : "auto", justifyContent: "space-between" }}>
            {k !== "custom" && navBtn(true, false)}
            <div style={{ textAlign: "center", minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 500, color: c.text }}>{label}</div>
              <div style={{ fontSize: 10, color: c.textMuted }}>{P.fullPrev ? tx.vs(fmtRange(win.prev.from, win.prev.to)) : tx.noCompare}</div>
            </div>
            {k !== "custom" && navBtn(false, period.offset >= 0)}
          </div>
        </div>
        {k === "custom" && (
          <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 10, flexWrap: "wrap", fontSize: 11, color: c.textMuted }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>{tx.from} {dateInput(custom.from, v => setCustom(x => ({ ...x, from: v })), tx.from)}</label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>{tx.to} {dateInput(custom.to, v => setCustom(x => ({ ...x, to: v })), tx.to)}</label>
          </div>
        )}
      </div>
    );
  })();

  // ── Tab: Overzicht ──
  const overview = () => {
    const { curS, prevS, win } = P;
    const empty = curS.revenue === 0 && curS.visits === 0;
    const treatPct = pctOf(curS.treatments, curS.revenue);
    const prodPct = curS.revenue > 0 ? 100 - (treatPct || 0) : 0;
    const allClients = curS.clients;
    // Bij kleine aantallen zegt een percentage weinig (1 tegen 2 = -50%).
    const cmp = P.fullPrev;
    const chg = (a, b, min) => (cmp && b >= min ? changePct(a, b) : null);
    // Wat valt op: hooguit vier regels, op volgorde van "hier kun je iets mee".
    const ins = [];
    if (C && C.due.length) ins.push({ icon: "users", text: tx.insDue(C.due.length), action: { label: tx.seeWho, onClick: () => { setTab("clients"); setDueOpen(false); } } });
    const pDays = daysBetween(win.from, win.effTo) + 1;
    if (pDays >= 14 && curS.visits >= 8) {
      const open = [0, 1, 2, 3, 4, 5, 6].filter(d => curS.byDowVisits[d] > 0);
      const tot = curS.byDow.reduce((s, v) => s + v, 0);
      if (open.length >= 2 && tot > 0) {
        const best = open.reduce((b, d) => (curS.byDow[d] > curS.byDow[b] ? d : b), open[0]);
        const quiet = open.reduce((b, d) => (curS.byDow[d] < curS.byDow[b] ? d : b), open[0]);
        if (best !== quiet) ins.push({ icon: "calendar", text: tx.insDays(cap1(wdName(best, loc, "long")), Math.round((curS.byDow[best] / tot) * 100), wdName(quiet, loc, "long")) });
      }
    }
    const prevCount = new Map(prevS.services.map(s => [s.key, s.count]));
    let grow = null;
    for (const s of curS.services) {
      const p = prevCount.get(s.key) || 0;
      if (s.count - p >= 3 && (!grow || s.count - p > grow.d)) grow = { s, p, d: s.count - p };
    }
    if (grow && cmp) ins.push({ icon: "trend", text: tx.insGrow(svcNameOf(services.find(x => x.id === grow.s.serviceId), lang) || grow.s.label, grow.s.count, grow.p) });
    const missedN = curS.noShows + curS.lateCancels;
    if (missedN > 0 && curS.missed > 0) {
      const feeOn = !!salonData.no_show_fee_enabled;
      ins.push({ icon: "alert", text: tx.insMissed(missedN, fmtAmt(cur, curS.missed)) + (feeOn ? "" : ` ${tx.insFee(fmtAmt(cur, Math.round(curS.missed * 20) / 100))}`), action: feeOn || !onOpenSettings ? null : { label: tx.setUp, onClick: () => onOpenSettings("planning") } });
    }
    if (cmp && curS.newClients > prevS.newClients && prevS.newClients > 0) ins.push({ icon: "spark", text: tx.insNew(curS.newClients, curS.newClients - prevS.newClients) });
    const svcTop = curS.services.slice(0, 5).map(s => {
      const svc = s.serviceId ? services.find(x => x.id === s.serviceId) : null;
      return { ...s, svc, name: svcNameOf(svc, lang) || s.label };
    });
    return (
      <>
        {periodBar}
        <div style={card}>
          <CardHead title={tx.revenue} c={c} />
          <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: isMobile ? 36 : 42, fontWeight: 300, color: accent, lineHeight: 1 }}>{fmtAmt(cur, curS.revenue)}</div>
            <Delta value={cmp ? changePct(curS.revenue, prevS.revenue) : null} c={c} />
            {cmp && <span style={{ fontSize: 11, color: c.textMuted }}>{tx.prevWas(fmtAmt(cur, prevS.revenue))}</span>}
          </div>
          {curS.revenue > 0 || P.prevRun.some(v => v > 0)
            ? <RunningChart dates={P.dates} curRun={P.curRun} prevRun={P.prevRun} c={c} accent={accent} cur={cur} loc={loc} tx={tx} />
            : <div style={{ fontSize: 12, color: c.textMuted, padding: "18px 0 4px" }}>{tx.noData}</div>}
          {curS.revenue > 0 && (
            <div style={{ marginTop: 18 }}>
              <div style={{ display: "flex", height: 8, gap: curS.products > 0 && curS.treatments > 0 ? 2 : 0 }}>
                {curS.treatments > 0 && <div style={{ flex: curS.treatments, background: accent, borderRadius: curS.products > 0 ? "4px 0 0 4px" : 4 }} />}
                {curS.products > 0 && <div style={{ flex: curS.products, background: alpha(accent, 0.38), borderRadius: curS.treatments > 0 ? "0 4px 4px 0" : 4 }} />}
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginTop: 8, fontSize: 11, color: c.textSub, flexWrap: "wrap" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 9, height: 9, borderRadius: 3, background: accent }} />{tx.treatments} <b style={{ fontWeight: 600, color: c.text }}>{fmtAmt(cur, curS.treatments)}</b> · {treatPct}%</span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 9, height: 9, borderRadius: 3, background: alpha(accent, 0.38) }} />{tx.products} <b style={{ fontWeight: 600, color: c.text }}>{fmtAmt(cur, curS.products)}</b> · {prodPct}%</span>
              </div>
            </div>
          )}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(4, minmax(0, 1fr))", gap: 10, marginBottom: 14 }}>
          <Tile c={c} accent={accent} isMobile={isMobile} label={tx.visits} value={curS.visits} delta={<Delta value={chg(curS.visits, prevS.visits, 5)} c={c} />} sub={cmp ? `${tx.visitsSub} · ${tx.prevWas(prevS.visits)}` : tx.visitsSub} />
          <Tile c={c} accent={accent} isMobile={isMobile} label={tx.avgTicket} value={curS.visits ? fmtAmt(cur, curS.avgTicket) : "—"} delta={<Delta value={cmp && prevS.visits >= 5 ? changePct(curS.avgTicket, prevS.avgTicket) : null} c={c} />} sub={tx.avgTicketSub} />
          <Tile c={c} accent={accent} isMobile={isMobile} label={tx.newClients} value={curS.newClients} delta={<Delta value={chg(curS.newClients, prevS.newClients, 3)} c={c} />} sub={allClients ? tx.newClientsSub(pctOf(curS.newClients, allClients), allClients) : null} />
          <Tile c={c} accent={accent} isMobile={isMobile} label={tx.occ} value={P.occCur != null ? `${P.occCur}%` : "—"} delta={cmp && P.occCur != null && P.occPrev != null ? <Delta value={P.occCur - P.occPrev} suffix=" pt" c={c} /> : null} sub={tx.occSub} />
        </div>

        {ins.length > 0 && (
          <div style={card}>
            <CardHead title={tx.insights} c={c} />
            {ins.slice(0, 4).map((it, i) => (
              <div key={i} style={{ display: "flex", gap: 12, alignItems: "flex-start", paddingTop: i ? 12 : 0, marginTop: i ? 12 : 0, borderTop: i ? `1px solid ${c.border}` : "none" }}>
                <span className="vl-ico-tile" style={{ width: 30, height: 30 }}><InsightIcon kind={it.icon} /></span>
                <div style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: 1.5, color: c.text, alignSelf: "center" }}>{it.text}</div>
                {it.action && <button type="button" className="btn-ghost" onClick={it.action.onClick} style={{ fontSize: 10, padding: "8px 12px", flexShrink: 0, alignSelf: "center" }}>{it.action.label}</button>}
              </div>
            ))}
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: isMobile || !(isPro && curS.productList.length) ? "1fr" : "1fr 1fr", gap: 14, alignItems: "start" }}>
          <div style={card}>
            <CardHead title={tx.popular} sub={tx.top5} c={c} />
            {empty || !svcTop.length ? (
              <div style={{ fontSize: 12, color: c.textMuted, textAlign: "center", padding: "18px 0" }}>{tx.noData}</div>
            ) : svcTop.map((s, i) => <ServiceRow key={s.key} s={s} svc={s.svc} max={svcTop[0].count} last={i === svcTop.length - 1} c={c} accent={accent} cur={cur} categories={salonData.categories} />)}
          </div>
          {isPro && curS.productList.length > 0 && (
            <div style={card} data-products-sold>
              <CardHead title={tx.productsSold} sub={tx.itemsN(curS.productItems)} c={c} />
              {curS.productList.slice(0, 5).map((p, i) => (
                <div key={p.name} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, paddingTop: i ? 10 : 0, marginTop: i ? 10 : 0, borderTop: i ? `1px solid ${c.border}` : "none" }}>
                  <span style={{ fontSize: 13, color: c.text, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
                  <span style={{ fontSize: 11, color: c.textMuted, whiteSpace: "nowrap" }}>{p.qty}× · <span style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 15, color: accent }}>{fmtAmt(cur, p.revenue)}</span></span>
                </div>
              ))}
            </div>
          )}
        </div>
      </>
    );
  };

  // ── Tab: Agenda ──
  const agenda = () => {
    const shownDate = (selDay && A.days.some(d => d.date === selDay && d.pct != null)) ? selDay : A.quiet;
    const day = shownDate ? A.days.find(d => d.date === shownDate) : null;
    const wins = day ? day.free.filter(w => w.e - w.s >= 30) : [];
    const winTxt = (fmtFn) => wins.slice(0, 4).map(w => `${fmtFn(hm(w.s))}–${fmtFn(hm(w.e))}`).join(", ");
    const sl = salonLangOf(salonData);
    const shareTxt = day && wins.length ? (TX[sl] || TX.nl).shareText(salonName, parseD(day.date).toLocaleDateString(dateLocale(sl), { weekday: "long", day: "numeric", month: "long" }), winTxt(fmtTime), linkBase) : "";
    const waitN = day ? waitlist.filter(w => w.date === day.date).length : 0;
    const hasBusy = A.hi >= 0;
    const order = [0, 1, 2, 3, 4, 5, 6].map(i => (i + weekStart) % 7);
    return (
      <>
        <div style={card}>
          <CardHead title={tx.next14} c={c} right={
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 9, color: c.textMuted, letterSpacing: "0.06em", textTransform: "uppercase" }}>
              <span style={{ width: 14, height: 0, borderTop: `1px dashed ${c.textMuted}` }} />{tx.halfFull}
            </span>
          } />
          <div style={{ display: "flex", gap: isMobile ? 18 : 32, marginBottom: 16, flexWrap: "wrap" }}>
            <div>
              <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: isMobile ? 34 : 40, fontWeight: 300, color: accent, lineHeight: 1 }}>{A.pct != null ? `${A.pct}%` : "—"}</div>
              <div style={{ fontSize: 11, color: c.textMuted, marginTop: 4 }}>{tx.bookedOfOpen}</div>
            </div>
            <div>
              <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: isMobile ? 34 : 40, fontWeight: 300, color: c.text, lineHeight: 1 }}>{fmtAmt(cur, A.value)}</div>
              <div style={{ fontSize: 11, color: c.textMuted, marginTop: 4 }}>{tx.alreadyBooked}</div>
            </div>
          </div>
          <DayBars days={A.days} selected={shownDate} onSelect={setSelDay} c={c} accent={accent} cur={cur} loc={loc} tx={tx} />
        </div>

        <div style={card}>
          {day ? (
            <>
              <CardHead title={shownDate === A.quiet && !selDay ? tx.quietDay : cap1(parseD(day.date).toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long" }))} sub={shownDate === A.quiet && !selDay ? parseD(day.date).toLocaleDateString(loc, { weekday: "long", day: "numeric", month: "long" }) : null} c={c} />
              <div style={{ fontSize: 13, color: c.text, marginBottom: 10 }}>{tx.dayBooked(day.pct, day.count)}</div>
              {wins.length > 0 && (
                <>
                  <div style={{ fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: c.textLabel, marginBottom: 8 }}>{tx.freeAt}</div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
                    {wins.slice(0, 6).map(w => <span key={w.s} style={{ fontSize: 12, padding: "5px 10px", borderRadius: 8, border: `1px solid ${c.inputBorder}`, color: c.text, fontVariantNumeric: "tabular-nums" }}>{fmtTime(hm(w.s))}–{fmtTime(hm(w.e))}</span>)}
                  </div>
                  <div style={{ fontSize: 12, lineHeight: 1.5, color: c.textSub, background: c.inputBg, border: `1px solid ${c.border}`, borderRadius: 8, padding: "10px 12px", marginBottom: 12 }}>{shareTxt}</div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button type="button" className="btn-primary" onClick={() => share(shareTxt)} style={{ fontSize: 11, padding: "11px 18px", borderRadius: 8, width: "auto", flex: isMobile ? "1 1 160px" : "0 0 auto" }}>{tx.shareSlots}</button>
                    {waitN > 0 && onOpenClients && <button type="button" className="btn-ghost" onClick={onOpenClients} style={{ fontSize: 11, padding: "11px 18px", flex: isMobile ? "1 1 120px" : "0 0 auto" }}>{tx.waitlistN(waitN)}</button>}
                  </div>
                </>
              )}
            </>
          ) : (
            <div style={{ fontSize: 13, color: c.textSub }}>{A.days.some(d => d.pct != null) ? (selDay ? tx.pickDay : tx.weekFull) : tx.pickDay}</div>
          )}
        </div>

        {A.perStaff.length > 1 && (
          <div style={card}>
            <CardHead title={tx.perMember} sub={tx.next14} c={c} />
            {A.perStaff.map((r, i) => (
              <div key={r.id} style={{ paddingTop: i ? 12 : 0, marginTop: i ? 12 : 0, borderTop: i ? `1px solid ${c.border}` : "none" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, marginBottom: 6 }}>
                  <span style={{ fontSize: 13, fontWeight: 500, color: c.text }}>{r.name}</span>
                  <span style={{ fontSize: 11, color: c.textMuted, whiteSpace: "nowrap" }}><b style={{ color: c.text, fontWeight: 600 }}>{r.pct}%</b> · {tx.bookedAmt(fmtAmt(cur, r.value))}</span>
                </div>
                <div style={{ height: 5, borderRadius: 4, background: c.inputBg, overflow: "hidden" }}>
                  <div style={{ height: "100%", width: `${Math.min(100, r.pct)}%`, background: r.pct >= 50 ? accent : alpha(accent, 0.42), borderRadius: 4 }} />
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={card}>
          <CardHead title={tx.busy} sub={tx.busySub} c={c} />
          {hasBusy ? <Heatmap grid={A.grid} order={order} lo={A.lo} hi={A.hi} c={c} accent={accent} loc={loc} tx={tx} isMobile={isMobile} team={members.length > 1} />
            : <div style={{ fontSize: 12, color: c.textMuted, textAlign: "center", padding: "18px 0" }}>{tx.noBusy}</div>}
        </div>
      </>
    );
  };

  // ── Tab: Klanten ──
  const clientsTab = () => {
    const m = C.metrics;
    const fmtNum = (x) => Number(x).toLocaleString(loc, { maximumFractionDigits: 1 });
    const list = dueOpen ? C.due : C.due.slice(0, 5);
    const waLink = (cl) => {
      const msgLang = ["nl", "en", "es"].includes(cl.lang) ? cl.lang : salonLangOf(salonData);
      const svc = cl.lastServiceId ? services.find(s => s.id === cl.lastServiceId) : null;
      const svcName = svcNameOf(svc, msgLang) || cl.lastServiceName || "";
      const first = String(cl.name || "").trim().split(/\s+/)[0] || "";
      // ?book= opent de dienst meteen; bestaat hij niet meer online, dan
      // toont de boekingspagina gewoon het profiel.
      const link = cl.lastServiceId && svc ? `${linkBase}?book=${cl.lastServiceId}` : linkBase;
      return getWhatsAppUrl(cl.phone, WA_DUE[msgLang](first, Math.max(1, Math.round(cl.since / 7)), svcName, salonName, link), countryCode);
    };
    return (
      <>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: isMobile ? 8 : 10, marginBottom: 14 }}>
          <Tile c={c} accent={accent} isMobile={isMobile} label={tx.comeBack} value={m.returnRate != null ? `${m.returnRate}%` : "—"} sub={m.returnRate != null ? tx.comeBackSub : tx.notEnough} />
          <Tile c={c} accent={accent} isMobile={isMobile} label={tx.rebook} value={m.rebookRate != null ? `${m.rebookRate}%` : "—"} sub={m.rebookRate != null ? tx.rebookSub : tx.notEnough} />
          <Tile c={c} accent={accent} isMobile={isMobile} label={tx.rhythm} value={m.intervalWeeks != null ? tx.weeksShort(fmtNum(m.intervalWeeks)) : "—"} sub={m.intervalWeeks != null ? tx.rhythmSub : tx.notEnough} />
        </div>

        <div style={card}>
          <CardHead title={tx.due} sub={C.due.length ? `${C.due.length}` : null} c={c} />
          <div style={{ fontSize: 11, color: c.textMuted, marginTop: -8, marginBottom: 14 }}>{tx.dueSub}</div>
          {C.due.length === 0 ? (
            <div style={{ fontSize: 12, color: c.textMuted, textAlign: "center", padding: "12px 0" }}>{tx.noDue}</div>
          ) : list.map((cl, i) => {
            const late = cl.overdue >= 7 ? tx.lateW(Math.round(cl.overdue / 7)) : tx.lateD(cl.overdue);
            const svc = cl.lastServiceId ? services.find(s => s.id === cl.lastServiceId) : null;
            const svcLabel = svcNameOf(svc, lang) || cl.lastServiceName;
            return (
              <div key={cl.key} style={{ display: "flex", alignItems: "center", gap: 12, paddingTop: i ? 12 : 0, marginTop: i ? 12 : 0, borderTop: i ? `1px solid ${c.border}` : "none" }}>
                <span aria-hidden="true" style={{ width: 36, height: 36, borderRadius: "50%", background: alpha(accent, 0.14), color: accent, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 600, flexShrink: 0 }}>{initialsOf(cl.name)}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 500, color: c.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cl.name}</div>
                  <div style={{ fontSize: 11, color: c.textMuted, marginTop: 2, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                    {svcLabel && <span>{svcLabel}</span>}
                    <span>{tx.every(fmtNum(Math.round((cl.interval / 7) * 10) / 10))}</span>
                    <span style={{ fontSize: 10, padding: "1px 7px", borderRadius: 6, color: c.warning, background: alpha(c.warning || "#d97706", 0.1), border: `1px solid ${alpha(c.warning || "#d97706", 0.25)}`, whiteSpace: "nowrap" }}>{late}</span>
                    {cl.nudgeSent && <span style={{ fontSize: 10, whiteSpace: "nowrap" }}>· {tx.mailSent}</span>}
                  </div>
                </div>
                {waDigitsOk(cl.phone) ? (
                  <a href={waLink(cl)} target="_blank" rel="noopener noreferrer" className="btn-ghost" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 10, padding: "8px 12px", color: "#25d366", borderColor: "rgba(37,211,102,0.35)", textDecoration: "none", flexShrink: 0 }}>
                    <WhatsAppLogo size={14} />{isMobile ? "" : "WhatsApp"}
                  </a>
                ) : <span style={{ fontSize: 10, color: c.textMuted, flexShrink: 0 }}>{tx.noPhone}</span>}
              </div>
            );
          })}
          {C.due.length > 5 && (
            <div style={{ display: "flex", justifyContent: "center", marginTop: 14 }}>
              <button type="button" className="btn-ghost" onClick={() => setDueOpen(v => !v)} style={{ fontSize: 11, padding: "9px 18px" }}>{dueOpen ? tx.showLess : tx.showAll(C.due.length)}</button>
            </div>
          )}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 14, alignItems: "start" }}>
          <div style={card}>
            <CardHead title={tx.newVsReturning} sub={tx.sixMonths} c={c} />
            <StackedMonths months={m.months} c={c} accent={accent} loc={loc} tx={tx} />
          </div>
          <div style={card}>
            <CardHead title={tx.best} sub={tx.bestSub} c={c} />
            {m.best.length === 0 ? <div style={{ fontSize: 12, color: c.textMuted, textAlign: "center", padding: "18px 0" }}>{tx.noData}</div> : m.best.map((b, i) => (
              <div key={b.key} style={{ display: "flex", alignItems: "center", gap: 10, paddingTop: i ? 10 : 0, marginTop: i ? 10 : 0, borderTop: i ? `1px solid ${c.border}` : "none" }}>
                <span style={{ width: 16, fontSize: 11, color: c.textMuted, fontVariantNumeric: "tabular-nums" }}>{i + 1}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, color: c.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.name}</div>
                  <div style={{ fontSize: 10, color: c.textMuted }}>{tx.visitsN(b.visits12)}</div>
                </div>
                <span style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 16, color: accent, whiteSpace: "nowrap" }}>{fmtAmt(cur, b.spend12)}</span>
              </div>
            ))}
          </div>
        </div>
        {reviews}
      </>
    );
  };

  // ── Tab: Team ──
  const teamTab = () => {
    const rowsT = P.team;
    const maxRev = Math.max(1, ...rowsT.map(r => r.revenue));
    const byStaff = isPro ? P.curS.productByStaff.filter(g => g.qty > 0) : [];
    return (
      <>
        {periodBar}
        <div style={card}>
          <CardHead title={tx.tabs.team} c={c} />
          {rowsT.length === 0 ? <div style={{ fontSize: 12, color: c.textMuted, textAlign: "center", padding: "18px 0" }}>{tx.noTeam}</div> : rowsT.map((r, i) => {
            const occ = P.occStaff[r.id];
            const occPct = occ && occ.capacity > 0 ? pctOf(occ.booked, occ.capacity) : null;
            const doneP = pctOf(r.completed, r.total) || 0;
            const nsP = pctOf(r.noShow, r.total) || 0;
            return (
              <div key={r.id} style={{ paddingTop: i ? 14 : 0, marginTop: i ? 14 : 0, borderTop: i ? `1px solid ${c.border}` : "none" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <span style={{ fontSize: 13, fontWeight: 500, color: c.text }}>{r.name}</span>
                    {r.role && <span style={{ fontSize: 10, color: c.textMuted, marginLeft: 8 }}>{r.role}</span>}
                  </div>
                  <span style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 20, color: accent, lineHeight: 1 }}>{fmtAmt(cur, r.revenue)}</span>
                </div>
                <div style={{ height: 4, borderRadius: 4, background: c.inputBg, overflow: "hidden", marginBottom: 8 }}>
                  <div style={{ height: "100%", borderRadius: 4, background: accent, width: `${(r.revenue / maxRev) * 100}%` }} />
                </div>
                <div style={{ display: "flex", gap: 12, fontSize: 10, color: c.textMuted, flexWrap: "wrap" }}>
                  <span>{tx.apptsN(r.total)}</span>
                  <span>{tx.completedPct(doneP)}</span>
                  <span style={{ color: nsP >= 15 ? c.danger : c.textMuted }}>{tx.noShowPct(nsP)}</span>
                  <span>{tx.clientsN(r.clients)}</span>
                  {r.completed > 0 && <span>{tx.avgN(fmtAmt(cur, r.avgTicket))}</span>}
                  {occPct != null && <span>{tx.occN(occPct)}</span>}
                  {r.rating != null && (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                      <svg width="10" height="10" viewBox="0 0 20 20" fill={accent} aria-hidden="true"><path d="M10 1l2.39 4.84 5.34.78-3.87 3.77.91 5.32L10 13.28l-4.77 2.43.91-5.32L2.27 6.62l5.34-.78L10 1z" /></svg>
                      {Number(r.rating).toLocaleString(loc, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {byStaff.length > 0 && (
          <div style={card}>
            <CardHead title={tx.productsByStaff} c={c} />
            {byStaff.map((g, i) => (
              <div key={g.name || i} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, paddingTop: i ? 10 : 0, marginTop: i ? 10 : 0, borderTop: i ? `1px solid ${c.border}` : "none" }}>
                <span style={{ fontSize: 13, color: c.text }}>{g.name || "—"}</span>
                <span style={{ fontSize: 11, color: c.textMuted, whiteSpace: "nowrap" }}>{tx.itemsN(g.qty)} · <span style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 15, color: accent }}>{fmtAmt(cur, g.revenue)}</span></span>
              </div>
            ))}
          </div>
        )}
      </>
    );
  };

  return (
    <div>
      <div role="tablist" aria-label="Analytics" style={{ display: "flex", gap: isMobile ? 20 : 28, borderBottom: `1px solid ${c.border}`, marginBottom: 16, overflowX: "auto" }}>
        {tabs.map(k => (
          <button key={k} type="button" role="tab" aria-selected={activeTab === k} onClick={() => setTab(k)} style={{
            background: "none", border: "none", borderBottom: `2px solid ${activeTab === k ? accent : "transparent"}`, marginBottom: -1,
            padding: "10px 0", color: activeTab === k ? c.text : c.textMuted, fontFamily: "inherit", fontSize: 11, fontWeight: 600,
            letterSpacing: "0.12em", textTransform: "uppercase", cursor: "pointer", whiteSpace: "nowrap",
          }}>{tx.tabs[k]}</button>
        ))}
      </div>
      {histFailed && <div style={{ fontSize: 11, color: c.textMuted, marginBottom: 12 }}>{tx.histFailed}</div>}
      {!ready ? (
        <div aria-busy="true">
          <div style={{ fontSize: 11, color: c.textMuted, marginBottom: 10 }}>{tx.loading}</div>
          {[150, 90, 220].map((h, i) => <div key={i} style={{ ...card, height: h, opacity: 0.6 }} />)}
        </div>
      ) : activeTab === "overview" ? overview()
        : activeTab === "agenda" ? agenda()
        : activeTab === "clients" ? clientsTab()
        : teamTab()}
    </div>
  );
}

