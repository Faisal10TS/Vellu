// Rekenwerk voor de Analytics-tab (AnalyticsView.jsx), los van de weergave
// zodat het met een simpel script te testen is. December 2026: de tab kreeg
// één periodekeuze voor de hele pagina, een vooruitblik op de agenda en een
// klantenblik. Alles hier werkt op datumstrings "YYYY-MM-DD" op de klok van de
// salon; "vandaag" komt van de aanroeper (salonNow).
//
// Definities (gelijk aan wat de app elders al telt):
// - omzet = service_price van afgeronde rijen, kassaverkopen inbegrepen (zoals
//   de dashboardtegels); producten = de productregels daarvan;
// - bezoek = afgeronde afspraak die geen kassaverkoop is;
// - klant = mailKeyOf → telefoon → naam (meer dan één woord), dezelfde
//   sleutel als de klantenlijst (CustomersView). Een losse voornaam zonder
//   contactgegevens is geen herkenbare klant en telt niet mee.
import { isSaleRow, isLateCancel, staffShareOf, partPricesOf, waDigits, blockAppliesOn, DEFAULT_HOURS } from "./shared.jsx";
import { isAnonSaleName } from "./anonSale.js";

// ── Datums ─────────────────────────────────────────────────────
const pad = (n) => String(n).padStart(2, "0");
const parse = (s) => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); };
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (s, n) => { const d = parse(s); return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };
export const daysBetween = (a, b) => {
  const pa = parse(a), pb = parse(b);
  return Math.round((Date.UTC(pb.getFullYear(), pb.getMonth(), pb.getDate()) - Date.UTC(pa.getFullYear(), pa.getMonth(), pa.getDate())) / 86400000);
};
export const dowOf = (s) => parse(s).getDay();
export const datesFrom = (from, to) => { const out = []; for (let s = from; s <= to; s = addDays(s, 1)) out.push(s); return out; };
const minS = (a, b) => (a < b ? a : b);
// Tijdstempel (created_at) als datum op de klok van de salon (tz uit tzFor).
export function isoDay(iso, tz) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try { if (tz) return d.toLocaleDateString("en-CA", { timeZone: tz }); } catch { /* onbekende zone */ }
  return ymd(d);
}
const toMin = (hm) => { const [h, m] = String(hm || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };

// ── Perioden ───────────────────────────────────────────────────
// Grenzen van een hele periode; offset 0 = de lopende, -1 = de vorige, enz.
export function periodBounds(kind, offset, today, { weekStart = 1, custom = null } = {}) {
  const t = parse(today);
  if (kind === "week") {
    const back = (t.getDay() - weekStart + 7) % 7;
    const from = addDays(today, -back + 7 * offset);
    return { from, to: addDays(from, 6) };
  }
  if (kind === "quarter") {
    const q0 = Math.floor(t.getMonth() / 3) * 3 + 3 * offset;
    return { from: ymd(new Date(t.getFullYear(), q0, 1)), to: ymd(new Date(t.getFullYear(), q0 + 3, 0)) };
  }
  if (kind === "year") {
    const y = t.getFullYear() + offset;
    return { from: `${y}-01-01`, to: `${y}-12-31` };
  }
  if (kind === "custom" && custom?.from && custom?.to) {
    const len = daysBetween(custom.from, custom.to) + 1;
    return { from: addDays(custom.from, len * offset), to: addDays(custom.to, len * offset) };
  }
  // month (ook de terugval)
  return { from: ymd(new Date(t.getFullYear(), t.getMonth() + offset, 1)), to: ymd(new Date(t.getFullYear(), t.getMonth() + offset + 1, 0)) };
}

// De gekozen periode plus de vergelijking. Loopt de periode nog, dan telt hij
// t/m vandaag en vergelijkt hij met even veel dagen van de vorige periode
// (1-10 december met 1-10 november, niet met heel november).
export function periodWindows(kind, offset, today, opts = {}) {
  const cur = periodBounds(kind, offset, today, opts);
  const effTo = minS(cur.to, today);
  const inProgress = cur.from <= today && today < cur.to;
  const prevFull = periodBounds(kind, offset - 1, today, opts);
  const elapsed = Math.max(0, daysBetween(cur.from, effTo));
  const prevTo = inProgress ? minS(prevFull.to, addDays(prevFull.from, elapsed)) : prevFull.to;
  return { from: cur.from, to: cur.to, effTo, inProgress, future: cur.from > today, prev: { from: prevFull.from, to: prevTo, fullTo: prevFull.to } };
}

// ── Bedragen ───────────────────────────────────────────────────
export const priceOf = (a) => parseFloat(a?.service_price || 0) || 0;
export const productsOf = (a) => (Array.isArray(a?.products) ? a.products : []).reduce((s, it) => s + (parseFloat(it?.price) || 0) * (parseInt(it?.qty) || 1), 0);
const round2 = (n) => Math.round(n * 100) / 100;

// ── Klantsleutel (zelfde als CustomersView) ────────────────────
export const mailKeyOf = (e) => { const s = String(e || "").trim().toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : ""; };
export function clientKeyOf(a, countryCode) {
  const m = mailKeyOf(a?.client_email);
  if (m) return m;
  const d = waDigits(a?.client_phone, countryCode);
  if (d.length >= 8) return `tel:${d}`;
  const s = String(a?.client_name || "").trim();
  if (!s || s === "—" || s.split(/\s+/).filter(Boolean).length < 2) return "";
  // Kassaverkoop zonder klant ("Losse verkoop"): hoort bij niemand, net als
  // in de klantenlijst (anonSale in CustomersView).
  if (isAnonSaleName(s)) return "";
  const norm = s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return `naam:${norm || s.toLowerCase()}`;
}

// Alle sleutels waaronder een rij te vinden is (e-mail, telefoon, volledige naam).
export function altKeysOf(a, countryCode) {
  const out = [];
  const m = mailKeyOf(a?.client_email);
  if (m) out.push(m);
  const d = waDigits(a?.client_phone, countryCode);
  if (d.length >= 8) out.push(`tel:${d}`);
  const n = clientKeyOf({ client_name: a?.client_name }, countryCode);
  if (n) out.push(n);
  return out;
}

// Eerste (afgeronde) bezoekdatum per klant, over de hele geschiedenis.
export function firstVisits(rows, countryCode) {
  const first = new Map();
  for (const a of rows) {
    if (a.status !== "completed" || isSaleRow(a) || !a.date) continue;
    const k = clientKeyOf(a, countryCode);
    if (!k) continue;
    const f = first.get(k);
    if (!f || a.date < f) first.set(k, a.date);
  }
  return first;
}

// ── Diensten per afspraak (zelfde regels als de oude "Populaire diensten") ──
const baseLabel = (s) => String(s || "").split(" — ")[0].split(" + ")[0].trim();
function serviceParts(a, services, staff) {
  const bd = Array.isArray(a.service_breakdown) ? a.service_breakdown : [];
  const parts = bd.length
    ? bd.map(p => ({ id: p.service_id || null, label: baseLabel(p.label) }))
    : [{ id: a.service_id || null, label: baseLabel(String(a.service_name || "").split(" · ")[0]) }];
  const prices = bd.length > 1 ? partPricesOf(a, services, staff) : null;
  const servicesTotal = Math.max(0, priceOf(a) - productsOf(a));
  return parts.map((p, i) => ({ ...p, revenue: prices ? prices[i] : (i === 0 ? servicesTotal : 0) }));
}
const byStoredName = (services, txt) => {
  const n = String(txt || "").trim().toLowerCase();
  return n ? services.find(s => [s.name_nl, s.name_en, s.name_es].some(x => String(x || "").trim().toLowerCase() === n)) || null : null;
};
// Dienst-id van een afspraak voor tellingen (eerste deel).
export function firstServiceIdOf(a, services) {
  const p = serviceParts(a, services, [])[0];
  if (!p) return null;
  return p.id || byStoredName(services, p.label)?.id || null;
}

// Stylisten met een eigen deel in een afspraak (apptInvolvesStaff-regel).
export function staffIdsOf(a) {
  const ids = new Set();
  if (a.staff_id) ids.add(a.staff_id);
  for (const v of Object.values(a.staff_assignments || {})) if (v) ids.add(v);
  for (const p of (Array.isArray(a.service_breakdown) ? a.service_breakdown : [])) if (p?.staff_id) ids.add(p.staff_id);
  return [...ids];
}

// ── Samenvatting van één periode ───────────────────────────────
// ctx: { services, staff, countryCode, first (Map uit firstVisits) }
export function summarize(rows, from, to, ctx) {
  const services = ctx.services || [], staffList = ctx.staff || [];
  const out = {
    revenue: 0, products: 0, visits: 0, visitRevenue: 0,
    noShows: 0, lateCancels: 0, missed: 0,
    clients: 0, newClients: 0,
    byDay: {}, byDow: [0, 0, 0, 0, 0, 0, 0], byDowVisits: [0, 0, 0, 0, 0, 0, 0],
    services: [], productItems: 0, productList: [], productByStaff: [],
  };
  const clientSet = new Set(), newSet = new Set();
  const svc = {}, prod = {}, prodStaff = {};
  for (const a of rows) {
    if (!a.date || a.date < from || a.date > to) continue;
    const sale = isSaleRow(a);
    if (a.status === "completed") {
      const r = priceOf(a);
      out.revenue += r;
      out.byDay[a.date] = (out.byDay[a.date] || 0) + r;
      out.byDow[dowOf(a.date)] += r;
      const items = Array.isArray(a.products) ? a.products : [];
      for (const it of items) {
        const q = parseInt(it?.qty) || 1, v = (parseFloat(it?.price) || 0) * q;
        // Korting en een ingewisselde kadobon zijn geen verkocht product: wel in
        // het bedrag, niet in het aantal of de lijst (net als het verkooprapport).
        const n = v < 0 || it?.kind === "voucher_redeem" ? 0 : q;
        out.products += v; out.productItems += n;
        if (n) {
          const name = String(it?.name || "?");
          const p = prod[name] || (prod[name] = { name, qty: 0, revenue: 0 });
          p.qty += n; p.revenue += v;
        }
        const sid = a.staff_id || "";
        const who = (sid && staffList.find(m => m.id === sid)?.name) || String(a.staff_name || "").split(",")[0].trim() || "";
        const g = prodStaff[who] || (prodStaff[who] = { name: who, qty: 0, revenue: 0 });
        g.qty += n; g.revenue += v;
      }
      if (!sale) {
        out.visits++; out.visitRevenue += r; out.byDowVisits[dowOf(a.date)]++;
        const k = clientKeyOf(a, ctx.countryCode);
        if (k) {
          clientSet.add(k);
          const f = ctx.first?.get(k);
          if (f && f >= from && f <= to) newSet.add(k);
        }
      }
    } else if (!sale && a.status === "no_show") {
      out.noShows++; out.missed += priceOf(a);
    } else if (!sale && isLateCancel(a)) {
      out.lateCancels++; out.missed += priceOf(a);
    }
    // Populaire diensten: afgerond of (nog niet afgevinkt) bevestigd, omzet
    // alleen van afgeronde.
    if (!sale && (a.status === "completed" || a.status === "confirmed")) {
      const done = a.status === "completed";
      for (const p of serviceParts(a, services, staffList)) {
        const s = (p.id && services.find(x => x.id === p.id)) || (!p.id ? byStoredName(services, p.label) : null);
        const id = s?.id || p.id;
        const key = id ? `id:${id}` : `name:${p.label.toLowerCase() || "?"}`;
        const g = svc[key] || (svc[key] = { key, serviceId: id || null, label: p.label || "?", count: 0, revenue: 0 });
        g.count++;
        if (done) g.revenue += p.revenue;
      }
    }
  }
  out.revenue = round2(out.revenue); out.products = round2(Math.min(out.products, out.revenue)); out.missed = round2(out.missed);
  out.treatments = round2(out.revenue - out.products);
  out.avgTicket = out.visits ? round2(out.visitRevenue / out.visits) : 0;
  out.clients = clientSet.size; out.newClients = newSet.size;
  out.services = Object.values(svc).sort((a, b) => (b.count - a.count) || (b.revenue - a.revenue));
  out.productList = Object.values(prod).sort((a, b) => (b.qty - a.qty) || (b.revenue - a.revenue));
  out.productByStaff = Object.values(prodStaff).sort((a, b) => b.revenue - a.revenue);
  return out;
}

// Lopend totaal per dag, voor de lijn "deze periode tegen de vorige".
export function runningTotals(byDay, from, to) {
  let sum = 0;
  return datesFrom(from, to).map(d => (sum += byDay[d] || 0));
}

// Procentuele verandering, of null als er niets te vergelijken valt.
export const changePct = (cur, prev) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null);

// Omzet van één afspraak per stylist. Gedeelde boeking: elk haar eigen
// deel; niet te verdelen (deel niet meer in de catalogus, geen opgeslagen
// deelprijs) = de hele prijs één keer, bij de eerste stylist. Zelfde regel
// als de oude "Team prestaties".
export function revenueSplit(a, services = [], staff = []) {
  const bdIds = Array.isArray(a.service_breakdown) ? a.service_breakdown.map(p => p?.staff_id).filter(Boolean) : [];
  const ids = bdIds.length ? Array.from(new Set(bdIds)) : (a.staff_id ? [a.staff_id] : []);
  if (ids.length <= 1) return ids.map(id => ({ id, amount: priceOf(a) }));
  const splitsbaar = !!partPricesOf(a, services, staff);
  const eerste = ids.includes(a.staff_id) ? a.staff_id : ids[0];
  return ids.map(id => ({ id, amount: splitsbaar ? staffShareOf(a, id, services, staff) : (id === eerste ? priceOf(a) : 0) }));
}

// ── Team per periode (oude "Team prestaties", nu voor de gekozen periode) ──
export function teamStats(rows, from, to, { services, staff, reviews, countryCode, tz }) {
  const stats = {};
  for (const s of staff || []) {
    stats[s.id] = { id: s.id, name: s.name, role: s.role || "", total: 0, completed: 0, cancelled: 0, noShow: 0, revenue: 0, clients: new Set(), ratingSum: 0, ratingCount: 0 };
  }
  for (const rv of reviews || []) {
    const d = isoDay(rv.created_at, tz);
    if (!d || d < from || d > to) continue;
    for (const x of (Array.isArray(rv.review_staff) ? rv.review_staff : [])) {
      const row = stats[x.staff_id];
      if (row) { row.ratingSum += x.rating; row.ratingCount++; }
    }
  }
  for (const a of rows) {
    if (!a.date || a.date < from || a.date > to || isSaleRow(a)) continue;
    for (const { id, amount } of revenueSplit(a, services || [], staff || [])) {
      const row = stats[id];
      if (!row) continue;
      row.total++;
      if (a.status === "completed") {
        row.completed++;
        row.revenue += amount;
        const k = clientKeyOf(a, countryCode);
        if (k) row.clients.add(k);
      } else if (a.status === "cancelled") row.cancelled++;
      else if (a.status === "no_show") row.noShow++;
    }
  }
  return Object.values(stats)
    .filter(r => r.total > 0)
    .map(r => ({ ...r, revenue: round2(r.revenue), clients: r.clients.size, avgTicket: r.completed ? round2(r.revenue / r.completed) : 0, rating: r.ratingCount ? r.ratingSum / r.ratingCount : null }))
    .sort((a, b) => b.revenue - a.revenue);
}

// ── Klanten ────────────────────────────────────────────────────
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
// Dagen tussen opeenvolgende bezoekdatums (oplopend, één per dag).
export const gapsOf = (visits) => {
  const gaps = [];
  for (let i = 1; i < visits.length; i++) gaps.push(daysBetween(visits[i - 1], visits[i]));
  return gaps;
};
// Haar gebruikelijke tijd tussen twee bezoeken: de mediaan, minstens een week.
// Pas vanaf twee bezoeken; daarvoor is er geen ritme.
export const intervalOf = (visits) => {
  const gaps = gapsOf(visits);
  return gaps.length ? Math.max(7, Math.round(median(gaps))) : null;
};

// Eén rij per herkenbare klant met haar bezoekdatums (oplopend, één per dag),
// eerstvolgende geboekte afspraak en wat ze de laatste 12 maanden besteedde.
export function buildClients(rows, today, { countryCode, services = [] } = {}) {
  const map = new Map();
  const since12 = addDays(today, -365);
  const sorted = [...rows].filter(a => a.date).sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
  for (const a of sorted) {
    const k = clientKeyOf(a, countryCode);
    if (!k) continue;
    const c = map.get(k) || { key: k, name: "", phone: "", email: "", lang: null, visits: [], visitRows: [], upcoming: null, spend12: 0, visits12: 0 };
    if (a.client_name && String(a.client_name).trim() && a.client_name !== "—") c.name = String(a.client_name).trim();
    if (a.client_phone) c.phone = a.client_phone;
    if (mailKeyOf(a.client_email)) c.email = String(a.client_email).trim();
    if (["nl", "en", "es"].includes(a.lang)) c.lang = a.lang;
    const sale = isSaleRow(a);
    if (a.status === "completed" && a.date <= today) {
      if (a.date >= since12) c.spend12 += priceOf(a);
      if (!sale) {
        if (a.date >= since12) c.visits12++;
        if (c.visits[c.visits.length - 1] !== a.date) c.visits.push(a.date);
        c.visitRows.push(a);
      }
    } else if (!sale && a.date >= today && a.status !== "cancelled" && a.status !== "no_show" && a.status !== "completed") {
      if (!c.upcoming || a.date < c.upcoming) c.upcoming = a.date;
    }
    map.set(k, c);
  }
  // Een volgende afspraak die met alleen telefoon of naam is ingevoerd, krijgt
  // een andere sleutel dan haar bezoeken op e-mail. Dan zou ze ten onrechte
  // "aan de beurt" staan (en een WhatsApp krijgen): zoek ook op nummer en naam.
  const upBy = upcomingByAltKey(rows, today, countryCode);
  for (const c of map.values()) {
    if (c.upcoming) continue;
    const u = upcomingViaAltKeys(c, upBy, countryCode);
    if (u) c.upcoming = u;
  }
  for (const c of map.values()) {
    const gaps = gapsOf(c.visits);
    c.gaps = gaps;
    c.interval = intervalOf(c.visits);
    c.last = c.visits[c.visits.length - 1] || null;
    const lastRow = c.visitRows[c.visitRows.length - 1] || null;
    c.lastServiceId = lastRow ? firstServiceIdOf(lastRow, services) : null;
    c.lastServiceName = lastRow ? baseLabel(String(lastRow.service_name || "").split(" · ")[0]) : "";
    c.nudgeSent = !!lastRow?.rebook_nudge_sent;
    c.spend12 = round2(c.spend12);
  }
  return map;
}

// Wie is "aan de beurt": minstens twee bezoeken, haar gebruikelijke tijd
// tussen twee bezoeken (mediaan) is voorbij en er staat niets geboekt. Wie al
// veel langer weg is (meer dan drie keer haar ritme, of een half jaar) valt
// erbuiten: dat is een andere vraag dan "even herinneren".
// Eerstvolgende geboekte datum (vanaf vandaag, niet geannuleerd/no-show/
// afgerond, geen kassaverkoop) per sleutel: e-mail, tel:<cijfers> en volledige
// naam. Ook de Klanten-tab gebruikt dit, zodat "aan de beurt" daar gelijk is.
export function upcomingByAltKey(rows, today, countryCode) {
  const upBy = new Map();
  for (const a of rows || []) {
    if (!a?.date || a.date < today || isSaleRow(a) || ["cancelled", "no_show", "completed"].includes(a.status)) continue;
    for (const k of altKeysOf(a, countryCode)) if (!upBy.has(k) || a.date < upBy.get(k)) upBy.set(k, a.date);
  }
  return upBy;
}
// Vroegste datum uit upcomingByAltKey onder e-mail, nummer of naam van een klant.
export function upcomingViaAltKeys(c, upBy, countryCode) {
  let best = null;
  for (const k of altKeysOf({ client_email: c?.email, client_phone: c?.phone, client_name: c?.name }, countryCode)) {
    const d = upBy.get(k);
    if (d && (!best || d < best)) best = d;
  }
  return best;
}

export function dueClients(clients, today) {
  const out = [];
  for (const c of clients.values()) {
    const d = dueInfo(c, today);
    if (d) out.push({ ...c, ...d });
  }
  return out.sort((a, b) => a.overdue - b.overdue);
}

// Dezelfde regel voor één klant, ook gebruikt door de Klanten-tab
// (clientsData.js), zodat "aan de beurt" daar en hier hetzelfde telt.
// c: { interval, last, upcoming } — upcoming = datum van iets geboekts of null.
export function dueInfo(c, today) {
  if (!c?.interval || !c.last || c.upcoming) return null;
  const since = daysBetween(c.last, today);
  const overdue = since - c.interval;
  const grace = Math.max(3, Math.round(c.interval * 0.1));
  if (overdue < grace) return null;
  if (since > Math.min(c.interval * 3, 183)) return null;
  return { since, overdue };
}

// Kerncijfers van de klantenblik.
export function clientMetrics(clients, rows, today, { countryCode, tz } = {}) {
  // Komt terug binnen 12 weken: van elk bezoek tussen 12 maanden en 12 weken
  // geleden (dan heeft ze de tijd gehad), het deel waarna binnen 84 dagen een
  // volgend bezoek of een geboekte afspraak kwam.
  const wFrom = addDays(today, -365), wTo = addDays(today, -84);
  let retTotal = 0, retBack = 0;
  for (const c of clients.values()) {
    const next = [...c.visits, ...(c.upcoming ? [c.upcoming] : [])];
    c.visits.forEach((d, i) => {
      if (d < wFrom || d > wTo) return;
      retTotal++;
      const n = next[i + 1];
      if (n && daysBetween(d, n) <= 84) retBack++;
    });
  }
  // Volgende afspraak al geboekt bij het bezoek: van de bezoeken van de
  // laatste 90 dagen het deel waarbij er toen al een latere afspraak stond
  // (aangemaakt uiterlijk op de bezoekdag).
  const rFrom = addDays(today, -90);
  const byKey = new Map();
  for (const a of rows) {
    if (isSaleRow(a) || a.status === "cancelled" || !a.date) continue;
    const k = clientKeyOf(a, countryCode);
    if (!k) continue;
    (byKey.get(k) || byKey.set(k, []).get(k)).push(a);
  }
  let rebTotal = 0, rebYes = 0;
  for (const [, list] of byKey) {
    for (const v of list) {
      if (v.status !== "completed" || v.date < rFrom || v.date > today) continue;
      rebTotal++;
      const yes = list.some(o => o !== v && o.date > v.date && o.created_at && isoDay(o.created_at, tz) <= v.date);
      if (yes) rebYes++;
    }
  }
  // Ritme: mediaan van ieders eigen ritme, van klanten die het laatste jaar kwamen.
  const intervals = [...clients.values()].filter(c => c.interval && c.last && c.last >= wFrom).map(c => c.interval);
  // Nieuw en terugkerend per maand, de laatste 6 maanden (incl. de lopende).
  const t = parse(today);
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(t.getFullYear(), t.getMonth() - i, 1);
    months.push({ key: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, month: d.getMonth(), year: d.getFullYear(), newCount: 0, returning: 0 });
  }
  for (const c of clients.values()) {
    const firstMonth = c.visits[0]?.slice(0, 7);
    const seen = new Set(c.visits.map(d => d.slice(0, 7)));
    for (const m of months) {
      if (!seen.has(m.key)) continue;
      if (firstMonth === m.key) m.newCount++; else m.returning++;
    }
  }
  const best = [...clients.values()].filter(c => c.spend12 > 0).sort((a, b) => b.spend12 - a.spend12).slice(0, 5);
  return {
    returnRate: retTotal >= 10 ? Math.round((retBack / retTotal) * 100) : null,
    returnSample: retTotal,
    rebookRate: rebTotal >= 10 ? Math.round((rebYes / rebTotal) * 100) : null,
    rebookSample: rebTotal,
    intervalWeeks: intervals.length >= 3 ? Math.round((median(intervals) / 7) * 10) / 10 : null,
    months, best,
  };
}

// ── Agenda: hoe vol ────────────────────────────────────────────
// Vensters die een afspraak bezet, per stylist: zelfde regel als
// vensterVanBestaande in book-appointment (en get_booked_slots_range), zonder
// de pauze tussen afspraken.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function apptWindows(a) {
  const start = toMin(a.time || "00:00");
  const total = parseInt(a.service_duration);
  const parts = Array.isArray(a.service_breakdown) ? a.service_breakdown.filter(p => p && typeof p === "object") : [];
  if (!parts.some(p => UUID_RE.test(String(p.staff_id || "")))) {
    return [{ staffId: a.staff_id || null, s: start, e: start + (Number.isFinite(total) && total > 0 ? total : 60) }];
  }
  const sa = a.staff_assignments && typeof a.staff_assignments === "object" ? a.staff_assignments : {};
  const list = parts.map(p => {
    const off = Math.round(parseFloat(p.offset_min)), dur = Math.round(parseFloat(p.duration));
    const own = UUID_RE.test(String(p.staff_id || "")) ? p.staff_id : null;
    const viaSa = UUID_RE.test(String(sa[p.service_id] || "")) ? sa[p.service_id] : null;
    return { staffId: own || viaSa || a.staff_id || null, off: Number.isFinite(off) ? off : 0, dur: Number.isFinite(dur) ? dur : total };
  });
  const span = Math.max(...list.map(r => r.off + (r.dur || 0)));
  return list.map(r => {
    const dur = Number.isFinite(total) && r.off + (r.dur || 0) === span && span < total ? total - r.off : r.dur;
    const s = start + r.off;
    return { staffId: r.staffId, s, e: s + (dur || 60) };
  });
}

// Intervalrekenen op [{s,e}] in minuten.
export function mergeIv(list) {
  const s = list.filter(w => w.e > w.s).sort((a, b) => a.s - b.s);
  const out = [];
  for (const w of s) {
    const last = out[out.length - 1];
    if (last && w.s <= last.e) last.e = Math.max(last.e, w.e); else out.push({ s: w.s, e: w.e });
  }
  return out;
}
export function subtractIv(base, cut) {
  let out = mergeIv(base);
  for (const c of mergeIv(cut)) {
    const next = [];
    for (const w of out) {
      if (c.e <= w.s || c.s >= w.e) { next.push(w); continue; }
      if (c.s > w.s) next.push({ s: w.s, e: c.s });
      if (c.e < w.e) next.push({ s: c.e, e: w.e });
    }
    out = next;
  }
  return out;
}
export function intersectIv(a, b) {
  const out = [];
  for (const x of mergeIv(a)) for (const y of mergeIv(b)) {
    const s = Math.max(x.s, y.s), e = Math.min(x.e, y.e);
    if (e > s) out.push({ s, e });
  }
  return mergeIv(out);
}
export const lengthIv = (list) => list.reduce((n, w) => n + (w.e - w.s), 0);

// Blokkades voor één medewerker (of de salon: staffId null) op een datum, als
// vensters; een hele dag = 0-1440. Zelfde regels als staffFreeAt in OwnerApp:
// salonbreed of van haar. Een blokkade van één medewerker sluit de salon niet
// (isDayBlocked op de boekingspagina), en een blokkade voor één dienst sluit
// de agenda niet: die tellen hier niet mee.
export function blockWindows(date, staffId, { dayOverrides = {}, staffBlocks = [] }) {
  const out = [];
  const ov = dayOverrides[date];
  if (ov?.type === "blocked" && (!ov.staff_id || ov.staff_id === staffId)) {
    out.push(ov.block_time_start && ov.block_time_end ? { s: toMin(ov.block_time_start), e: toMin(ov.block_time_end) } : { s: 0, e: 1440 });
  }
  for (const b of staffBlocks) {
    if (!blockAppliesOn(b, date) || b.service_id) continue;
    if (b.staff_id && b.staff_id !== staffId) continue;
    out.push(b.block_time_start && b.block_time_end ? { s: toMin(b.block_time_start), e: toMin(b.block_time_end) } : { s: 0, e: 1440 });
  }
  return out;
}

// Werkvensters op een datum, de pauze er al uit. member = een medewerker,
// null = de salon zelf (zonder medewerkers). Zelfde regels als de
// boekingspagina (staffCoversWindow) en book-appointment:
// - teamaccount: een uitzondering (salonbreed of van haar) VERVANGT het
//   weekrooster en kent geen pauze; zonder eigen rooster voor die dag gelden
//   de salonuren (= staffWindowsOn in OwnerApp);
// - gedeeld account/solo: een uitzondering VERBREEDT de dag (getEffectiveHours
//   op de boekingspagina): van de vroegste tot de laatste tijd van de
//   uitzondering(en) en de gewone salonuren, zonder pauze. Een medewerker
//   werkt daarbinnen in de uitzondering óf in haar eigen rooster
//   (staffCoversWindow); zonder eigen rooster de hele dag.
export function workWindows(sd, member, date, { team = true } = {}) {
  const exc = [];
  const ov = (sd.day_overrides || {})[date];
  if (ov?.type === "exception" && ov.open && ov.close && (!member || !ov.staff_id || ov.staff_id === member.id)) exc.push({ s: toMin(ov.open), e: toMin(ov.close) });
  for (const r of sd.staff_exceptions || []) {
    if (r.date === date && r.block_time_start && r.block_time_end && (!member || !r.staff_id || r.staff_id === member.id)) exc.push({ s: toMin(r.block_time_start), e: toMin(r.block_time_end) });
  }
  const dow = dowOf(date);
  const salonW = weekWindows(sd.business_hours?.[dow] || DEFAULT_HOURS[dow]);
  const own = member?.working_hours?.[dow] || null;
  if (team && member) {
    if (exc.length) return mergeIv(exc);
    return own ? weekWindows(own) : salonW;
  }
  const ownW = own ? weekWindows(own) : null;
  if (!exc.length) return ownW ? intersectIv(salonW, ownW) : salonW;
  // Uitzonderingsdag: de verbrede dag (alle uitzonderingen van die datum tellen
  // mee, net als getExceptionsFor op de boekingspagina).
  const all = allExceptions(sd, date);
  const sd0 = sd.business_hours?.[dow] || DEFAULT_HOURS[dow];
  const pts = [...all];
  if (sd0 && !sd0.closed && sd0.open && sd0.close) pts.push({ s: toMin(sd0.open), e: toMin(sd0.close) });
  const hull = [{ s: Math.min(...pts.map(w => w.s)), e: Math.max(...pts.map(w => w.e)) }];
  if (!member || !ownW) return hull;
  return intersectIv(hull, mergeIv([...exc, ...ownW]));
}
function allExceptions(sd, date) {
  const out = [];
  const ov = (sd.day_overrides || {})[date];
  if (ov?.type === "exception" && ov.open && ov.close) out.push({ s: toMin(ov.open), e: toMin(ov.close) });
  for (const r of sd.staff_exceptions || []) {
    if (r.date === date && r.block_time_start && r.block_time_end) out.push({ s: toMin(r.block_time_start), e: toMin(r.block_time_end) });
  }
  return out;
}
function weekWindows(wh) {
  if (!wh || wh.closed || !wh.open || !wh.close) return [];
  const s = toMin(wh.open), e = toMin(wh.close);
  if (wh.break_start && wh.break_end) {
    const bs = toMin(wh.break_start), be = toMin(wh.break_end);
    if (s < bs && bs < be && be < e) return [{ s, e: bs }, { s: be, e }];
  }
  return e > s ? [{ s, e }] : [];
}

// Bezetting per dag. ctx:
//   sd: salonData (roosters, uitzonderingen, blokkades);
//   members: actieve medewerkers; leeg = de salon als geheel. Met medewerkers
//     telt elke medewerker haar eigen uren en afspraken; een afspraak zonder
//     (actieve) medewerker telt één keer mee binnen de open uren;
//   team: teamaccount (regels voor uitzonderingen, zie workWindows);
//   appts: alle rijen (hier gefilterd);
//   nowMin: minuten sinds middernacht van vandaag (vrije plekken vandaag pas vanaf nu);
//   workedOnly: alleen dagen waarop er (voor dat teamlid) iets geboekt stond.
//     Voor het verleden: verlopen blokkades ruimt de database op
//     (auto_delete_past_blocks), dus een vrije week zou anders als een lege
//     agenda tellen.
export function occupancy(dates, ctx) {
  const { sd, team, members = [], today, nowMin = 0, workedOnly = false } = ctx;
  const dayOverrides = sd.day_overrides || {}, staffBlocks = sd.staff_blocks || [];
  const memberIds = new Set(members.map(m => m.id));
  const byDate = {};
  for (const a of ctx.appts || []) {
    if (!a.date || isSaleRow(a) || a.status === "cancelled") continue;
    (byDate[a.date] || (byDate[a.date] = [])).push(a);
  }
  return dates.map(date => {
    const appts = byDate[date] || [];
    const wins = appts.flatMap(a => apptWindows(a).map(w => ({ ...w, price: priceOf(a) })));
    const perMember = members.length > 0;
    const who = perMember ? members : [null];
    const loose = perMember ? wins.filter(w => !memberIds.has(w.staffId)) : [];
    let capacity = 0, booked = 0;
    const perStaff = {};
    let free = [], openAll = [];
    for (const m of who) {
      const mine = perMember ? wins.filter(w => w.staffId === m.id) : wins;
      if (workedOnly && !mine.length && !loose.length) continue;
      const open = subtractIv(workWindows(sd, m, date, { team }), blockWindows(date, m?.id || null, { dayOverrides, staffBlocks }));
      const busy = intersectIv(open, mine);
      const cap = lengthIv(open), bk = lengthIv(busy);
      capacity += cap; booked += bk;
      if (m) perStaff[m.id] = { capacity: cap, booked: bk };
      openAll = openAll.concat(open);
      let f = subtractIv(open, mine);
      if (date === today) f = subtractIv(f, [{ s: 0, e: nowMin }]);
      free = free.concat(f);
    }
    if (loose.length) {
      const u = mergeIv(openAll);
      booked = Math.min(capacity, booked + loose.reduce((n, w) => n + lengthIv(intersectIv(u, [w])), 0));
    }
    const value = appts.filter(a => a.status !== "no_show").reduce((s, a) => s + priceOf(a), 0);
    return { date, capacity, booked, perStaff, free: mergeIv(free), value: round2(value), count: appts.length };
  });
}

// "Wanneer is het druk": gemiddelde geboekte minuten per weekdag x uur over
// de afgelopen `weeks` weken. Afgerond en bevestigd tellen, geannuleerd en
// no-show niet. Een behandeling van 3 uur telt in alle 3 de uren.
export function busyGrid(rows, today, weeks = 8) {
  const from = addDays(today, -7 * weeks), to = addDays(today, -1);
  const grid = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const a of rows) {
    if (!a.date || a.date < from || a.date > to || isSaleRow(a)) continue;
    if (a.status !== "completed" && a.status !== "confirmed") continue;
    const d = dowOf(a.date);
    for (const w of apptWindows(a)) {
      for (let h = Math.floor(w.s / 60); h * 60 < w.e && h < 24; h++) {
        const ov = Math.min(w.e, (h + 1) * 60) - Math.max(w.s, h * 60);
        if (ov > 0) grid[d][h] += ov;
      }
    }
  }
  for (const row of grid) for (let h = 0; h < 24; h++) row[h] = row[h] / weeks;
  return grid;
}
