// Rekenwerk voor de Klanten-tab (CustomersView in OwnerApp.jsx), los van de
// weergave zodat het met een simpel script te testen is (december 2026).
//
// Werkt op de klantkaarten die CustomersView al bouwt (sleutel, appts nieuwste
// eerst, next, lastVisit, visitCount, totalSpent, outstanding, birthday,
// isBusiness). Datums zijn strings "YYYY-MM-DD" op de klok van de salon;
// "vandaag" komt van de aanroeper (salonNow).
//
// "Aan de beurt" gebruikt precies de regel van het dashboard en Analytics
// (intervalOf + dueInfo uit analyticsData.js), zodat de getallen gelijk zijn.
import { addDays, daysBetween, dueInfo, intervalOf, staffIdsOf, upcomingByAltKey, upcomingViaAltKeys } from "./analyticsData.js";
export { upcomingByAltKey };
import { isSaleRow } from "./shared.jsx";

export const CLIENT_FILTERS = ["all", "due", "new", "regular", "open", "birthday", "business"];
export const CLIENT_SORTS = ["recent", "az", "visits", "spent"];

// Nieuw = eerste bezoek in de laatste 30 dagen, of nog geen bezoek maar wel
// iets geboekt. Vaste klant = minstens 4 bezoekdagen in 12 maanden en de
// laatste hooguit 120 dagen geleden (wie al maanden weg is, is geen vaste
// klant meer). Verjaardagen: binnen 30 dagen (filter), binnen 7 (label).
export const NEW_DAYS = 30;
export const REGULAR_VISITS = 4;
export const REGULAR_RECENT_DAYS = 120;
export const BIRTHDAY_FILTER_DAYS = 30;
export const BIRTHDAY_TAG_DAYS = 7;

const OPEN_STATES = new Set(["cancelled", "no_show", "completed"]);

// Eerste dienstnaam van een afspraak: "BIAB · Nail art" → "BIAB" (de rest is
// de toevoeging), "Gellak — lang" → "Gellak".
export const serviceLabelOf = (a) => String(a?.service_name || "").split(" · ")[0].split(" — ")[0].trim();
export const priceOf = (a) => parseFloat(a?.service_price || 0) || 0;

// Dagen tot de volgende verjaardag (0 = vandaag), of null. 29 februari valt
// in een gewoon jaar op 28 februari.
export function daysUntilBirthday(birthday, today) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(birthday || ""));
  if (!m || !today) return null;
  const mon = Number(m[2]), day = Number(m[3]);
  if (!(mon >= 1 && mon <= 12 && day >= 1 && day <= 31)) return null;
  const y = Number(String(today).slice(0, 4));
  const on = (yy) => {
    const leap = (yy % 4 === 0 && yy % 100 !== 0) || yy % 400 === 0;
    const dd = mon === 2 && day === 29 && !leap ? 28 : day;
    return `${yy}-${String(mon).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  };
  const thisYear = on(y);
  return daysBetween(today, thisYear >= today ? thisYear : on(y + 1));
}

// Alles wat de lijst en de klantkaart over één klant laten zien.
// upcomingByKey (optioneel, uit upcomingByAltKey over ALLE afspraken): een
// volgende afspraak die alleen met telefoon of naam is ingevoerd, staat op een
// andere kaart; zonder deze opzoeking zou ze hier ten onrechte "aan de beurt"
// staan terwijl het dashboard en Analytics haar niet meetellen.
export function factsOf(cl, today, { birthdayOn = false, upcomingByKey = null, countryCode = "NL" } = {}) {
  const appts = Array.isArray(cl?.appts) ? cl.appts : [];
  // Bezoekdagen zoals Analytics: afgerond, geen kassaverkoop, tot en met
  // vandaag, één per dag.
  const visits = [...new Set(appts
    .filter((a) => a.status === "completed" && !isSaleRow(a) && a.date && a.date <= today)
    .map((a) => a.date))].sort();
  // Iets geboekt vanaf vandaag (zelfde regel als buildClients in Analytics):
  // dan is ze niet "aan de beurt".
  let upcoming = null;
  for (const a of appts) {
    if (!a.date || a.date < today || isSaleRow(a) || OPEN_STATES.has(a.status)) continue;
    if (!upcoming || a.date < upcoming) upcoming = a.date;
  }
  const interval = intervalOf(visits);
  const first = visits[0] || null;
  const last = visits[visits.length - 1] || null;
  // Alleen voor "aan de beurt" ook op nummer/naam/e-mail van andere kaarten
  // zoeken; Nieuw en de sortering blijven bij de eigen afspraken (anders werd
  // iedereen op een gedeeld adres "Nieuw" zodra één van hen iets boekte).
  const altUp = !upcoming && upcomingByKey && interval ? upcomingViaAltKeys(cl, upcomingByKey, countryCode) : null;
  const due = dueInfo({ interval, last, upcoming: upcoming || altUp }, today);
  const since12 = addDays(today, -365);
  const visits12 = visits.filter((d) => d >= since12).length;
  const isNew = first ? first >= addDays(today, -NEW_DAYS) : !!upcoming;
  const isRegular = visits12 >= REGULAR_VISITS && !!last && daysBetween(last, today) <= REGULAR_RECENT_DAYS;
  const noShows = appts.filter((a) => a.status === "no_show").length;
  const todayAppt = cl?.next && cl.next.date === today ? cl.next : null;
  const bdayIn = birthdayOn && cl?.birthday ? daysUntilBirthday(cl.birthday, today) : null;
  // Laatste echte bezoek (rij), voor "Laatst: 12 okt, BIAB" en Opnieuw boeken.
  const lastRow = appts.find((a) => a.status === "completed" && !isSaleRow(a) && a.date && a.date <= today) || null;
  return { visits, first, last, lastRow, interval, upcoming, due, visits12, isNew, isRegular, noShows, todayAppt, bdayIn };
}

export function matchesFilter(filter, cl, f) {
  switch (filter) {
    case "due": return !!f.due;
    case "new": return !!f.isNew;
    case "regular": return !!f.isRegular;
    case "open": return (cl.outstanding || 0) > 0.005;
    case "birthday": return f.bdayIn != null && f.bdayIn <= BIRTHDAY_FILTER_DAYS;
    case "business": return !!cl.isBusiness;
    default: return true;
  }
}

// Aantal per filter (voor de chips).
export function filterCounts(list, factsByKey) {
  const out = Object.fromEntries(CLIENT_FILTERS.map((k) => [k, 0]));
  for (const cl of list) {
    const f = factsByKey.get(cl.key);
    if (!f) continue;
    for (const k of CLIENT_FILTERS) if (matchesFilter(k, cl, f)) out[k]++;
  }
  return out;
}

const byName = (a, b) => String(a.name || "").localeCompare(String(b.name || ""));

// Sorteren. "recent": wie het laatst kwam bovenaan; wie vandaag een afspraak
// heeft of nog nooit kwam maar wel iets geboekt heeft, telt als vandaag.
// Klanten zonder bezoek en zonder afspraak (alleen geïmporteerd) onderaan, op naam.
export function sortClients(list, sort, factsByKey, today) {
  const f = (cl) => factsByKey.get(cl.key) || {};
  const recentKey = (cl) => {
    const x = f(cl);
    if (x.todayAppt) return today;
    if (x.last) return x.last;
    return x.upcoming ? today : "";
  };
  const out = [...list];
  if (sort === "az") return out.sort(byName);
  if (sort === "visits") return out.sort((a, b) => (b.visitCount || 0) - (a.visitCount || 0) || byName(a, b));
  if (sort === "spent") return out.sort((a, b) => (b.totalSpent || 0) - (a.totalSpent || 0) || byName(a, b));
  return out.sort((a, b) => {
    const ka = recentKey(a), kb = recentKey(b);
    if (ka !== kb) return ka < kb ? 1 : -1;
    // Zelfde dag: wie vandaag nog komt op tijd, daarna op naam.
    const ta = f(a).todayAppt?.time || "", tb = f(b).todayAppt?.time || "";
    if (ta !== tb) return ta ? (tb ? ta.localeCompare(tb) : -1) : 1;
    return byName(a, b);
  });
}

// Zoeken zonder accenten ("jose" vindt "José"), ook op contactpersoon en notitie.
export const foldText = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Geschiedenis per jaar, nieuwste jaar eerst. Per jaar: de rijen (nieuwste
// eerst, zoals appts al staat), het aantal bezoeken en wat er afgerond is.
export function historyByYear(appts) {
  const years = new Map();
  for (const a of appts || []) {
    const y = String(a.date || "").slice(0, 4) || "—";
    let g = years.get(y);
    if (!g) { g = { year: y, rows: [], visits: 0, total: 0 }; years.set(y, g); }
    g.rows.push(a);
    if (a.status === "completed") {
      g.total = Math.round((g.total + priceOf(a)) * 100) / 100;
      if (!isSaleRow(a)) g.visits++;
    }
  }
  return [...years.values()].sort((a, b) => (a.year < b.year ? 1 : a.year > b.year ? -1 : 0));
}

// Namen van de stylisten op een afspraak (zelfde regel als elders).
export function staffNamesOf(a, staffList) {
  const ids = staffIdsOf(a);
  return ids.map((id) => (staffList || []).find((s) => s.id === id)?.name).filter(Boolean);
}

// Voorstel voor "Opnieuw boeken": de dienst en stylist van het laatste
// bezoek, alleen als die nog bestaan en actief zijn.
export function rebookSuggestion(lastRow, serviceList, staffList) {
  if (!lastRow) return { serviceId: "", staffId: "", label: "", staffName: "" };
  const parts = Array.isArray(lastRow.service_breakdown) ? lastRow.service_breakdown : [];
  let serviceId = parts[0]?.service_id || lastRow.service_id || "";
  const svc = (serviceList || []).find((s) => s.id === serviceId);
  if (!svc || svc.active === false) serviceId = "";
  const sid = lastRow.staff_id || parts[0]?.staff_id || "";
  const st = (staffList || []).find((s) => s.id === sid);
  const staffId = st && st.active !== false ? sid : "";
  // Geen label als de dienst niet wordt ingevuld (bestaat niet meer of staat
  // uit): anders beloofde de knop "BIAB" en opende het formulier leeg.
  return { serviceId, staffId, label: serviceId ? serviceLabelOf(lastRow) : "", staffName: staffId ? st.name : "" };
}

// Allergieën: de nieuwste niet-lege opgave op een afspraak, anders die op de
// gedeelde klantrij (de klant vult ze zelf in bij het boeken).
export function allergiesOf(cl) {
  for (const a of cl?.appts || []) {
    const s = String(a.client_allergies || "").trim();
    if (s) return s;
  }
  for (const a of cl?.appts || []) {
    const s = String(a.clients?.allergies || "").trim();
    if (s) return s;
  }
  return "";
}

// Laatste advies na een bezoek (Notitie per bezoek), met of ze het opvolgde.
export function lastAdviceOf(cl) {
  const a = (cl?.appts || []).find((x) => String(x.visit_advice || "").trim());
  return a ? { date: a.date, text: String(a.visit_advice).trim(), followed: a.advice_followed ?? null } : null;
}
