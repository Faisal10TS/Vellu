// Mails aan nieuwe salons: welkom, duwtjes, halverwege en het einde van de proef (01-01-2027).
// De echte serverfuncties, met een nagemaakte database, klok en postbode. Alles verzonnen.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PROJECT } from "./lib.mjs";

const DAG = 864e5, EchteDate = Date, echteTimer = globalThis.setTimeout, echteFetch = globalThis.fetch, DB = "https://db.test", SLEUTEL = "sleutel-SUPABASE_SERVICE_ROLE_KEY";
export const W = {}; // de wereld: rijen, verstuurde mails, pushes, klok
const VREEMD = new Set(); // onbekende aanroepen van alle mails samen; begin() wist deze niet
const functies = {}; let geladen = 0;
// Een functie laden zoals Supabase hem draait; met `bron` een andere versie (proefje).
export const laad = async (naam, bron) => {
  if (functies[naam] && !bron) return functies[naam];
  const plek = naam + "#" + ++geladen; // eigen plek: er laden er soms twee tegelijk
  const nep = { name: "nep", setup(b) {
    b.onResolve({ filter: /^https:/ }, (a) => ({ path: a.path, namespace: "nep" }));
    b.onLoad({ filter: /.*/, namespace: "nep" }, (a) => ({ contents: /supabase-js/.test(a.path) ? "export const createClient = () => globalThis.__sm.client;" : `export const serve = (f) => { globalThis.__sm["${plek}"] = f; };` }));
  } };
  const map = join(PROJECT, "supabase/functions", naam), in_ = bron ? { stdin: { contents: bron, loader: "ts", resolveDir: map } } : { entryPoints: [join(map, "index.ts")] };
  const r = await build({ ...in_, bundle: true, write: false, format: "esm", platform: "neutral", plugins: [nep], logLevel: "silent" });
  globalThis.Deno = { env: { get: (k) => (k === "SUPABASE_URL" ? DB : "sleutel-" + k) } }; globalThis.__sm ||= { client: { from: tabel, rpc: async () => ({ data: false, error: null }), auth: { admin: { getUserById: async (id) => ({ data: { user: { email: W.logins[id] || null } } }) }, getUser: async () => ({ data: { user: null }, error: null }) } } };
  await import("data:text/javascript;base64," + Buffer.from(r.outputFiles[0].contents).toString("base64")); return (functies[naam] = globalThis.__sm[plek]);
};

// ── De database: filters, sleutels en checks zoals Postgres ze heeft ──
const PROFIEL = { id: "", business_name: "", slug: "", email: "", salon_email: null, created_at: "", subscription_status: "trialing", trial_ends_at: null, trial_used: true, current_period_start: null, mollie_subscription_id: null, is_demo: false, deactivated_at: null, salon_lang: null, country_code: "NL", timezone: null, plan: "professional", billing_interval: null, plan_expires_at: null, cancel_at_period_end: false, referral_credit_days: 0, referral_code: "LOTUS7" };
const KOLOMMEN = {
  profiles: Object.keys(PROFIEL), services: ["id", "owner_id", "visible"], appointments: ["id", "owner_id", "date", "status", "is_sale"],
  activation_nudges: ["owner_id", "kind", "sent_at"], activation_nudge_jobs: ["id", "secret", "mode", "test_to", "test_lang", "only_owners", "started_at", "finished_at", "result"],
  app_source_requests: ["owner_id", "sent_at", "sent_count"], app_source_send_jobs: ["id", "secret", "mode", "test_to", "test_lang", "only_owners", "started_at", "finished_at", "result"],
  renewal_reminder_log: ["owner_id", "plan_expires_at", "kind", "sent_at"], payment_events: ["id", "owner_id", "status", "event_type", "amount_eur", "created_at"], payment_invoices: ["id", "owner_id"],
  push_subscriptions: ["id", "user_id"], referral_promos: ["starts_at", "ends_at", "reward_days"], cron_health: ["job_name", "status", "duration_ms", "items_processed", "error_message"], app_admins: ["user_id"],
};
const SLEUTELS = { activation_nudges: ["owner_id", "kind"], renewal_reminder_log: ["owner_id", "plan_expires_at", "kind"], app_source_requests: ["owner_id"] };
const waarde = (v) => (typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) ? EchteDate.parse(v) : v);
// Zoals SQL: een vergelijking met null is nooit waar.
const TOETS = { eq: (a, b) => a != null && waarde(a) === waarde(b), neq: (a, b) => a != null && waarde(a) !== waarde(b), gt: (a, b) => a != null && waarde(a) > waarde(b), gte: (a, b) => a != null && waarde(a) >= waarde(b), lt: (a, b) => a != null && waarde(a) < waarde(b), lte: (a, b) => a != null && waarde(a) <= waarde(b), is: (a, b) => (a ?? null) === b };
const letterlijk = (s) => (s === "null" ? null : s === "true" ? true : s === "false" ? false : s.replace(/^"|"$/g, ""));
const splits = (s) => { const uit = [""]; let diep = 0, q = false; for (const c of s) { if (c === '"') q = !q; if (!q && c === "(") diep++; if (!q && c === ")") diep--; if (c === "," && !diep && !q) uit.push(""); else uit[uit.length - 1] += c; } return uit; };
function tabel(t) {
  if (!KOLOMMEN[t]) throw new Error("onbekende tabel " + t);
  const filters = []; let doe = "lees", stof = null, tellen = false, kop = false, velden = null, max = Infinity, fout = null;
  const kolom = (k) => { if (!KOLOMMEN[t].includes(k)) fout = { code: "42703", message: `kolom ${t}.${k} bestaat niet` }; };
  const zeef = (op) => (k, v) => { kolom(k); filters.push((r) => TOETS[op](r[k], v)); return q; };
  const of = (s) => { const delen_ = splits(s).map((d) => { const en = /^and\((.*)\)$/.exec(d); if (en) { const a = splits(en[1]).map(los); return (r) => a.every((f) => f(r)); } return los(d); }); return (r) => delen_.some((f) => f(r)); };
  const los = (d) => { const [, k, op, v] = /^(\w+)\.(\w+)\.(.*)$/s.exec(d); kolom(k); return (r) => TOETS[op](r[k], letterlijk(v)); };
  const klaar = () => {
    if (W.stuk?.(t, doe)) return { data: null, count: null, error: { message: "database weigert" } };
    if (fout) return { data: null, count: null, error: fout };
    const rijen = (W[t] ||= []);
    if (doe === "insert") {
      const nieuw = { ...(t === "activation_nudges" || t === "renewal_reminder_log" ? { sent_at: new Date().toISOString() } : {}), ...stof };
      if (t === "activation_nudges" && nieuw.kind === "halfway" && W.zonderMigratie) return { data: null, error: { code: "23514", message: 'violates check constraint "activation_nudges_kind_check"' } };
      if (SLEUTELS[t] && rijen.some((r) => SLEUTELS[t].every((k) => waarde(r[k]) === waarde(nieuw[k])))) return { data: null, error: { code: "23505", message: "duplicate key" } };
      rijen.push(nieuw); return { data: [nieuw], error: null };
    }
    const r = rijen.filter((x) => filters.every((f) => f(x)));
    if (doe === "delete") { W[t] = rijen.filter((x) => !r.includes(x)); return { data: r, error: null }; }
    if (doe === "update") r.forEach((x) => Object.assign(x, stof));
    return { data: kop ? null : r.slice(0, max).map((x) => (velden ? Object.fromEntries(velden.map((k) => [k, x[k] ?? null])) : { ...x })), count: tellen ? r.length : null, error: null };
  };
  const q = { ...Object.fromEntries(Object.keys(TOETS).map((op) => [op, zeef(op)])), select: (s, o) => { if (s !== "*") { velden = s.split(",").map((k) => k.trim()); velden.forEach(kolom); } tellen = !!o?.count; kop = !!o?.head; return q; },
    not: (k, op, v) => { kolom(k); filters.push((r) => r[k] != null && v === null ? true : v !== null && !TOETS[op](r[k], v)); return q; }, in: (k, l) => { kolom(k); filters.push((r) => l.some((v) => waarde(v) === waarde(r[k]))); return q; }, or: (s) => { filters.push(of(s)); return q; },
    order: () => q, limit: (n) => { max = n; return q; }, insert: (x) => { doe = "insert"; stof = x; Object.keys(x).forEach(kolom); return q; }, update: (x) => { doe = "update"; stof = x; Object.keys(x).forEach(kolom); return q; }, delete: () => { doe = "delete"; return q; },
    maybeSingle: async () => { const r = klaar(); return r.error ? r : { data: r.data[0] || null, error: null }; }, single: async () => q.maybeSingle(), then: (ja, nee) => Promise.resolve().then(klaar).then(ja, nee) };
  return q;
}

// ── De wereld ──
let teller = 0;
export const begin = (nu = "2027-02-01T14:00:00Z") => { for (const k of Object.keys(W)) delete W[k]; for (const t of Object.keys(KOLOMMEN)) W[t] = []; Object.assign(W, { nu: EchteDate.parse(nu), logins: {}, mails: [], pushes: [], aanvragen: [], betaallinks: 0 }); return W; };
export const zetKlok = (nu) => { W.nu = typeof nu === "number" ? nu : EchteDate.parse(nu); };
const iso = (ms) => new EchteDate(ms).toISOString();
// Een salon; `proef` = dagen, `diensten` = zichtbare diensten, `afspraken` = [datum of {date, status, is_sale}].
export const salon = ({ naam = "Salon Lotus", sinds, proef = 14, diensten = 0, afspraken = [], login = true, ...rest } = {}) => {
  const id = `aaaaaaaa-0000-4000-8000-${String(++teller).padStart(12, "0")}`, start = EchteDate.parse(sinds || "2027-01-31T12:00:00Z"), mail = `salon${teller}@example.test`;
  const p = { ...PROFIEL, id, business_name: naam, slug: naam.toLowerCase().replace(/[^a-z]+/g, "-"), email: mail, created_at: iso(start), current_period_start: iso(start), trial_ends_at: iso(start + proef * DAG), ...rest };
  W.profiles.push(p); if (login) W.logins[id] = p.email;
  W.services.push(...Array.from({ length: diensten }, () => ({ id: ++teller, owner_id: id, visible: true })));
  W.appointments.push(...afspraken.map((a) => ({ id: ++teller, owner_id: id, status: "confirmed", is_sale: false, ...(typeof a === "string" ? { date: a } : a) }))); return p;
};
const inWereld = async (doe) => {
  class Klok extends EchteDate { constructor(...a) { if (a.length) super(...a); else super(W.nu); } static now() { return W.nu; } }
  const stil = [console.error, console.log]; W.klachten = []; console.error = (...a) => W.klachten.push(a.join(" ")); console.log = () => {};
  globalThis.Date = Klok; globalThis.setTimeout = (f, ms, ...a) => echteTimer(f, ms === 400 ? 0 : ms, ...a);
  globalThis.fetch = async (u, x = {}) => {
    const lijf = x.body ? JSON.parse(x.body) : null, pad = String(u).replace(DB, ""), ja = (o, st = 200) => new Response(JSON.stringify(o), { status: st });
    if (u === "https://api.resend.com/emails") { if (W.netwerkWeg?.(lijf)) throw new Error("netwerk weg"); if (W.postWeigert?.(lijf)) return ja({ message: "nee" }, 500); W.mails.push({ ...lijf, op: W.nu }); return ja({ id: "m" }); }
    if (pad === "/functions/v1/send-emails") { W.aanvragen.push(lijf); return (await laad("send-emails"))(new Request(u, { method: "POST", headers: { ...x.headers, "x-real-ip": "ip" + ++teller }, body: x.body })); }
    if (pad === "/functions/v1/send-push-notification") { W.pushes.push(lijf); return ja({}); }
    const wie = /^\/auth\/v1\/admin\/users\/(.+)$/.exec(pad); if (wie) return ja({ email: W.logins[wie[1]] || null });
    if (/^\/rest\/v1\/pay_links/.test(pad)) { if (x.method === "POST") W.betaallinks++; return ja([], 201); }
    VREEMD.add(String(u)); return ja({}, 404);
  };
  try { return await doe(); } finally { globalThis.Date = EchteDate; globalThis.setTimeout = echteTimer; globalThis.fetch = echteFetch; [console.error, console.log] = stil; }
};
const roep = async (naam, body = {}, geheim = { "x-internal-secret": SLEUTEL }) => { await Promise.all([laad(naam), laad("send-emails")]); return inWereld(async () => { const r = await (await laad(naam))(new Request(`${DB}/f`, { method: "POST", headers: geheim, body: JSON.stringify(body) })); return { st: r.status, ...(await r.json()) }; }); };
// De dagelijkse taken, en een opdracht via SQL.
export const duwtjes = (nu) => { if (nu) zetKlok(nu); return roep("send-activation-nudges"); };
export const herinnering = (nu) => { if (nu) zetKlok(nu); return roep("send-renewal-reminder"); };
export const opdracht = (functie, o) => { const t = functie === "send-activation-nudges" ? "activation_nudge_jobs" : "app_source_send_jobs", id = `bbbbbbbb-0000-4000-8000-${String(++teller).padStart(12, "0")}`, secret = "geheim-geheim-geheim-geheim"; W[t].push({ id, secret, mode: "send", test_to: null, test_lang: "nl", only_owners: null, started_at: null, ...o }); return roep(functie, { job_id: id, secret }, {}); };
const van = (p) => W.mails.filter((m) => m.to.includes(p.email)), soorten = (p) => W.activation_nudges.filter((r) => r.owner_id === p.id).map((r) => r.kind).join(",");
const reden = (r, p) => (r.skipped || []).find((x) => x.id === p.id)?.reason || "";

// ── Teksten nakijken ──
const ontcijfer = (s) => s.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
export const links = (m) => [...m.html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((x) => ontcijfer(x[1]));
export const knoppen = (m) => [...m.html.matchAll(/<td (?:class="vl-btn" )?style="background:#[^"]*"><a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((x) => [ontcijfer(x[1]), ontcijfer(x[2])]);
export const voorvertoning = (m) => ontcijfer(/<div style="display:none;font-size:1px[^"]*">([\s\S]*?)(?:&#8199;|<\/div>)/.exec(m.html)?.[1] || "");
const lees = (m) => ontcijfer(m.html.replace(/<style[\s\S]*?<\/style>/g, " ").replace(/&#8199;|&#847;|&shy;|&nbsp;/g, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");
const WOORDEN = {
  nl: /\b(je|jouw|jij|het|een|niet|behandeling(en)?|afspra(ak|ken)|klanten|boekingspagina|proef(periode)?|prijslijst|vragen|nog|wordt)\b/i,
  en: /\b(you|your|the|and|with|treatments?|appointments?|clients?|booking|price list|trial|questions|reply|nothing)\b/i,
  es: /\b(tu|tus|ti|el|los|una|citas?|tratamientos?|clientes?|página|prueba|lista de precios|preguntas|correo|nada)\b/i,
};
// Wat er mis is met een mail in die taal ("" = niets). Salonnaam, adressen en links tellen niet mee.
const OWNER = readFileSync(join(PROJECT, "src/OwnerApp.jsx"), "utf8");
const DIEP = ["services&pricelist=1", "services", "import", "salon&look=1", "billing", "addappt", "meldingen", "settings"];
export const mankeert = (m, lang, slug) => {
  const kaal = (s) => s.replace(/https?:\/\/\S+|\S+@\S+|\b(www\.)?vellu\.cc\S*|Salon Lotus|Team Vellu|Instagram-bio|WhatsApp-status|Vellu (Professional|Starter)|Bio de Instagram/g, " "), stukken = { onderwerp: m.subject, voorvertoning: voorvertoning(m), mail: lees(m), tekst: m.text };
  for (const [wat, ruw] of Object.entries(stukken)) {
    if (!String(ruw || "").trim()) return `${wat} is leeg`;
    const fout = /undefined|\bNaN\b|\bnull\b|\[object|Invalid Date|\{\w+\}|  +[.,]| ,|\.\.|\?\./.exec(wat === "mail" ? ruw.replace(/\s+([.,])/g, "$1") : ruw); if (fout) return `${wat}: "${ruw.slice(Math.max(0, fout.index - 30), fout.index + 30)}"`;
    const teken = /[\u2013\u2014\u2190-\u21ff\u2605\u2606\u2713\u2714]|\p{Extended_Pictographic}/u.exec(ruw); if (teken) return `${wat}: teken "${teken[0]}"`;
    const meer = /\b1 (behandelingen|afspraken|dagen|treatments|appointments|days|tratamientos|citas|días)\b/.exec(ruw); if (meer) return `${wat}: "${meer[0]}"`;
    for (const l of Object.keys(WOORDEN)) { const raak = WOORDEN[l].exec(kaal(ruw)); if (l !== lang && raak) return `${wat}: "${raak[0]}" is geen ${lang}`; if (l === lang && !raak && wat !== "onderwerp") return `${wat}: geen ${lang}`; }
    if (/\bturnos?\b/i.test(ruw)) return `${wat}: turno`;
    // De taken draaien elke dag: op zondag is "deze week" al voorbij.
    const week = /deze week|this week|esta semana/i.exec(ruw); if (week) return `${wat}: "${week[0]}"`;
    // Spaans: elk ! en ? heeft een omgekeerd teken ervoor (adressen tellen niet mee).
    if (lang === "es") { const s = ruw.replace(/(https?:\/\/|vellu\.cc)\S+/g, ""); for (const [a, b] of ["¡!", "¿?"]) if (s.split(a).length !== s.split(b).length) return `${wat}: ${b} zonder ${a}`; }
  }
  for (const u of links(m)) {
    const tab = /^https:\/\/vellu\.cc\/owner\?tab=(.+)$/.exec(u);
    if (tab ? !DIEP.includes(tab[1]) || !OWNER.includes(`tab !== "${tab[1].split("&")[0]}"`) : ![`https://vellu.cc/${slug}`, "https://vellu.cc/?ref=LOTUS7"].includes(u) && !/^https:\/\/(www\.)?vellu\.cc\/pay\/[0-9a-f]{64}(\?l=\w\w)?$/.test(u) && !(u.startsWith("https://wa.me/?text=") && decodeURIComponent(u).endsWith(`https://vellu.cc/${slug}`))) return `link ${u}`;
  }
  if (!knoppen(m).length) return "geen knop"; return "";
};
const TALEN = ["nl", "en", "es"], eersteKnop = (m) => knoppen(m)[0]?.[0].replace("https://vellu.cc/owner?tab=", "");

export const delen = {
  "startmails: taal en dagen": { chrome: false, doe: async (t) => {
    begin(); const dienst = { sinds: "2027-01-31T20:00:00Z" };
    const wie = [["es in Nederland", { salon_lang: "es", country_code: "NL" }, /^Agrega tus tratamientos/], ["en op Bonaire", { salon_lang: "en", country_code: "BQ" }, /^Put your treatments/], ["nl in de VS", { salon_lang: "nl", country_code: "US" }, /^Zet je behandelingen/], ["geen keuze, Bonaire", { country_code: "BQ" }, /^Zet je/], ["geen keuze, België", { country_code: "BE" }, /^Zet je/], ["geen keuze, VS", { country_code: "US" }, /^Put your/], ["geen keuze, land onbekend", { country_code: null }, /^Zet je/]].map(([n, o, re]) => [n, salon({ ...dienst, ...o }), re]);
    await duwtjes("2027-02-01T14:00:00Z"); for (const [n, p, re] of wie) t.goed(`taal: ${n}`, van(p).length === 1 && re.test(van(p)[0].subject), van(p).map((m) => m.subject).join());
    // Kalenderdagen op haar eigen klok; de taak draait om 14:00 UTC.
    for (const [n, sinds, land, hoort] of [["zelfde dag niet", "2027-02-01T08:00:00Z", "NL", 0], ["gisteravond laat wel, ook al is het geen 24 uur", "2027-01-31T22:30:00Z", "NL", 1], ["net na middernacht in Nederland niet", "2027-01-31T23:30:00Z", "NL", 0], ["op Curaçao is het dan nog gisteren", "2027-02-01T03:30:00Z", "CW", 1], ["net na middernacht op Curaçao niet", "2027-02-01T04:30:00Z", "CW", 0], ["zelfde tijdstip, Los Angeles: nog gisteren", "2027-02-01T07:30:00Z", "US", 1]]) {
      begin(); const p = salon({ sinds, country_code: land, timezone: land === "US" ? "America/Los_Angeles" : null }), r = await duwtjes("2027-02-01T14:00:00Z"); t.goed(n, van(p).length === hoort && (hoort || /vandaag aangemeld/.test(reden(r, p))), reden(r, p));
    }
    begin(); const laat = salon({ country_code: "CW", sinds: "2027-01-31T12:00:00Z" }); await duwtjes("2027-02-01T02:00:00Z"); t.goed("ronde op een ander uur: op Curaçao is het nog dezelfde dag", !van(laat).length);
    for (const [n, dagen, afspraken, hoort] of [["afsprakenmail: dag 2 niet", 2, [], ""], ["dag 3 wel", 3, [], "no_bookings"], ["ook met één eigen test", 3, ["2027-02-02"], "no_bookings"], ["met twee afspraken niet", 3, ["2027-02-02", "2027-02-03"], ""], ["verkoop en geannuleerd tellen niet", 3, ["2027-02-02", { date: "2027-02-01", is_sale: true }, { date: "2027-02-04", status: "cancelled" }], "no_bookings"], ["na 30 dagen niet meer", 32, [], ""]]) {
      begin(); const p = salon({ sinds: iso(EchteDate.parse("2027-02-01T15:00:00Z") - dagen * DAG), diensten: 3, afspraken, ...(dagen > 30 ? { subscription_status: "active" } : {}) }); await duwtjes("2027-02-01T14:00:00Z"); t.goed(n, soorten(p) === hoort, soorten(p));
    }
    begin(); const uit = [salon({ is_demo: true }), salon({ deactivated_at: "2027-01-31T14:00:00Z" }), salon({ subscription_status: "past_due" }), salon({ trial_ends_at: "2027-02-01T10:00:00Z" })]; await duwtjes(); t.goed("demo, uitgezet, zonder abonnement en na de proef: nooit", !W.mails.length && uit.every((p) => !soorten(p)), JSON.stringify(W.mails.map((m) => m.to)));
  } },
  "startmails: hooguit één per dag": { chrome: false, doe: async (t) => {
    // Dag voor dag een hele proef doorlopen. `wanneer` past de salon onderweg aan.
    const loop = async (o, wanneer = {}) => { begin(); const p = salon({ sinds: "2027-01-10T20:00:00Z", ...o }), uit = []; for (let d = 0; d <= (o.proef || 14) + 3; d++) { wanneer[d]?.(p); const voor = W.mails.length; zetKlok(EchteDate.parse("2027-01-10T14:00:00Z") + d * DAG); if (d) await duwtjes(); const n = W.mails.length - voor; if (n > 1) uit.push(`${n} op dag ${d}!`); if (n) uit.push(`${d}:${W.activation_nudges.at(-1).kind}`); await duwtjes(); if (W.mails.length - voor > n) uit.push(`tweede ronde op dag ${d} mailt nog eens`); } return uit.join(" "); };
    const diensten = (n) => (p) => W.services.push(...Array.from({ length: n }, () => ({ id: ++teller, owner_id: p.id, visible: true }))), plan = (n, datum) => (p) => W.appointments.push(...Array.from({ length: n }, () => ({ id: ++teller, owner_id: p.id, date: datum, status: "confirmed", is_sale: false })));
    for (const [n, o, w, hoort] of [
      ["niets gedaan, 14 dagen", {}, {}, "1:no_services 7:halfway"], ["niets gedaan, 30 dagen", { proef: 30 }, {}, "1:no_services 15:halfway"],
      ["diensten op dag 2", {}, { 2: diensten(5) }, "1:no_services 3:no_bookings 7:halfway"], ["diensten op dag 6: halverwege pas twee dagen na het vorige duwtje", {}, { 6: diensten(5) }, "1:no_services 6:no_bookings 8:halfway"],
      ["loopt goed", {}, { 0: diensten(5), 1: plan(4, "2027-01-28") }, ""], ["drie afspraken is nog weinig", {}, { 0: diensten(5), 1: plan(3, "2027-01-28") }, "7:halfway"], ["vier, maar niets meer gepland", {}, { 0: diensten(5), 1: plan(4, "2027-01-15") }, "7:halfway"],
      ["vier, pas leeg in de laatste vier dagen", {}, { 0: diensten(5), 1: plan(4, "2027-01-19") }, ""],
    ]) { const r = await loop(o, w); t.goed(n, r === hoort, `${r || "niets"}, hoort ${hoort || "niets"}`); }
    begin(); let p = salon(); W.app_source_requests.push({ owner_id: p.id, sent_at: "2027-02-01T12:00:00Z", sent_count: 1 }); let r = await duwtjes("2027-02-01T14:00:00Z"); t.goed("niet op de dag van de welkomstmail", !W.mails.length && /vandaag al een mail/.test(reden(r, p)), reden(r, p));
    begin(); p = salon({ sinds: "2027-01-21T12:00:00Z" }); W.renewal_reminder_log.push({ owner_id: p.id, plan_expires_at: p.trial_ends_at, kind: "trial_ending", sent_at: "2027-02-01T08:00:00Z" }); r = await duwtjes("2027-02-01T14:00:00Z"); t.goed("niet op de dag van de proefmail", !W.mails.length, reden(r, p));
  } },
  "startmails: halverwege de proef": { chrome: false, doe: async (t) => {
    const nu = "2027-02-08T14:00:00Z", half = { sinds: "2027-02-01T09:00:00Z" }, al = (p, kind, d) => W.activation_nudges.push({ owner_id: p.id, kind, sent_at: d }), vast = (p) => { al(p, "no_services", "2027-02-02T14:00:00Z"); al(p, "no_bookings", "2027-02-04T14:00:00Z"); return p; }, vier = (d) => Array(4).fill(d);
    for (const [n, o, hoort] of [
      ["geen diensten", {}, "services"], ["weinig afspraken", { diensten: 12, afspraken: ["2027-02-20"] }, "appointments"], ["niets gepland", { diensten: 12, afspraken: vier("2027-02-07") }, "planned"], ["iets vandaag telt als gepland", { diensten: 12, afspraken: vier("2027-02-08") }, null], ["volop bezig zonder zichtbare diensten: niets", { afspraken: vier("2027-02-20") }, null], ["zonder zichtbare diensten, niets meer gepland", { afspraken: vier("2027-02-07") }, "planned"],
      ["verkoop en geannuleerd tellen niet", { diensten: 2, afspraken: ["2027-02-20", ...vier("2027-02-20").map((date, i) => (i % 2 ? { date, is_sale: true } : { date, status: "cancelled" }))] }, "appointments"], ["dag 6 nog niet", { sinds: "2027-02-02T09:00:00Z" }, null], ["30 dagen: dag 14 niet", { sinds: "2027-01-25T09:00:00Z", proef: 30 }, null], ["30 dagen: dag 15 wel", { sinds: "2027-01-24T09:00:00Z", proef: 30 }, "services"],
      ["nog 5 dagen: wel", { sinds: "2027-01-30T09:00:00Z" }, "services"], ["nog 4 dagen: niet", { sinds: "2027-01-29T09:00:00Z" }, null], ["proef voorbij: niet", { sinds: "2027-01-20T09:00:00Z" }, null], ["abonnement: niet", { subscription_status: "active" }, null],
      ["account ouder dan 30 dagen, proef loopt nog", { created_at: "2026-12-01T09:00:00Z", current_period_start: "2027-01-20T09:00:00Z", trial_ends_at: "2027-02-25T09:00:00Z" }, "services"], ["proef later gestart: telt vanaf de start", { created_at: "2027-01-20T09:00:00Z", current_period_start: "2027-02-04T09:00:00Z", trial_ends_at: "2027-02-18T09:00:00Z" }, null],
      ["Curaçao: daar is het dag 7", { country_code: "CW", sinds: "2027-02-02T03:00:00Z" }, "services"], ["zelfde moment in Nederland: dag 6", { sinds: "2027-02-02T03:00:00Z" }, null],
    ]) { begin(nu); vast(salon({ ...half, ...o })); const r = await duwtjes(), x = r.results[0]; t.goed(n, hoort ? x?.kind === "halfway" && x.missing === hoort && x.ok : !r.results.length, x ? `${x.kind} ${x.missing}` : r.skipped[0]?.reason); }
    for (const [d, hoort] of [["2027-02-07T14:00:00Z", 0], ["2027-02-06T14:00:00Z", 1]]) { begin(nu); const p = salon({ ...half, diensten: 1 }); al(p, "no_bookings", d); await duwtjes(); t.goed(`${hoort ? "twee dagen" : "één dag"} na een ander duwtje`, W.mails.length === hoort); }
    // De inhoud, met echte aantallen.
    const stuur = async (o) => { begin(nu); const p = vast(salon({ ...half, ...o })); await duwtjes(); return van(p)[0] || { subject: "", html: "", text: "" }; };
    let m = await stuur({ diensten: 12, afspraken: ["2027-02-20"] }); t.goed("aantallen, enkelvoud en één hoofdknop", /Je proef is halverwege\. Je 12 behandelingen staan klaar, maar er staat pas 1 afspraak in je agenda\./.test(m.text) && knoppen(m).length === 1 && eersteKnop(m) === "addappt" && m.subject === "Salon Lotus, zet je komende afspraken in Vellu", m.text);
    t.goed("zegt dat de klant meteen een bevestiging krijgt", /krijgt je klant meteen een bevestiging\. Die kun je uitvinken\./.test(m.text) && /meteen een bevestiging/.test(m.html)); const deel = (x) => links(x).includes("https://vellu.cc/salon-lotus") && /Nog geen klanten\? Deel dan je link: https:\/\/vellu\.cc\/salon-lotus/.test(x.text); t.goed("hooguit een eigen test: ook haar link", deel(m), m.text);
    t.goed("tot wanneer, en er wordt niets afgeschreven", /Je proef eindigt op maandag 15 februari\. Er wordt niets vanzelf afgeschreven\./.test(m.text) && /Je proef eindigt op/.test(m.html) && links(m).some((u) => u.endsWith("?tab=meldingen")), m.text); t.goed("geen prijzen", !/€|\$|abonnement|plan/i.test(m.text));
    m = await stuur({ diensten: 1, mollie_subscription_id: "sub_x" }); t.goed("automatisch betalen staat aan: die belofte niet", /Je behandeling staat klaar, maar je agenda is nog leeg/.test(m.text) && !/niets vanzelf/.test(m.text + m.html) && /Automatisch betalen staat aan\./.test(m.text), m.text);
    m = await stuur({ diensten: 3, afspraken: ["2027-02-20", "2027-02-21"] }); t.goed("met twee afspraken geen regel over je link", /staan pas 2 afspraken/.test(m.text) && !deel(m), m.text);
    // Meldingen: wie ze al aan heeft, hoeft dat niet nog eens te lezen.
    const meld = (x) => links(x).some((u) => u.endsWith("?tab=meldingen")) || /Zet Vellu op je telefoon/.test(x.text);
    for (const [n, van_, hoort] of [["eigen meldingen staan aan: die regel niet", (p) => p.id, false], ["alleen meldingen van iemand anders: wel", () => "ander", true]]) { begin(nu); const p = vast(salon({ ...half, diensten: 2 })); W.push_subscriptions.push({ id: "ps", user_id: van_(p) }); await duwtjes(); t.goed(n, van(p).length === 1 && meld(van(p)[0]) === hoort, van(p)[0]?.text); }
    begin(nu); const pt = vast(salon({ ...half, diensten: 2 })); W.stuk = (x) => x === "push_subscriptions"; await duwtjes(); t.goed("meldingen niet te tellen: de mail gaat gewoon uit, met die regel", van(pt).length === 1 && meld(van(pt)[0]), JSON.stringify(W.mails.map((x) => x.subject)));
    m = await stuur({}); t.goed("geen diensten: naar de prijslijst", eersteKnop(m) === "services&pricelist=1" && /boekingspagina is nog leeg/.test(m.text), m.text); m = await stuur({ diensten: 3, afspraken: vier("2027-02-03") }); t.goed("niets gepland: aantal klopt", /Er staan 4 afspraken in Vellu, maar niets vanaf vandaag/.test(m.text) && eersteKnop(m) === "addappt", m.text);
    m = await stuur({ proef: 14, country_code: "CW", sinds: "2027-02-02T02:00:00Z" }); t.goed("einddatum op haar eigen klok", /op maandag 15 februari\./.test(m.text) && /Maandag 15 februari/.test(m.html), m.text); m = await stuur({ country_code: "US", diensten: 2 }); t.goed("VS: maand eerst", /Monday, February 15/.test(m.text), m.text);
    m = await stuur({ sinds: "2027-01-30T09:00:00Z" }); t.goed("later verstuurd: over de helft", /Je proef is al over de helft\./.test(m.text), m.text);
  } },
  "startmails: als er iets misgaat": { chrome: false, doe: async (t) => {
    const nu = "2027-02-08T14:00:00Z", half = { sinds: "2027-02-01T09:00:00Z", diensten: 2, afspraken: ["2027-02-20", "2027-02-21"] }, nieuw = { sinds: "2027-02-07T12:00:00Z" };
    begin(nu); W.zonderMigratie = true; const a = salon(half), b = salon(nieuw); let r = await duwtjes(); t.goed("zonder migratie: die ene niet, de rest wel", !van(a).length && van(b).length === 1 && r.st === 200 && /claim mislukt.*kind_check/.test(r.results.find((x) => x.id === a.id).reason), JSON.stringify(r.results)); t.goed("en het beheer ziet het", W.cron_health[0].status === "degraded");
    begin(nu); let p = salon(nieuw); const q = salon(nieuw); W.postWeigert = (x) => x.to.includes(p.email); await duwtjes(); t.goed("mail geweigerd: claim weer weg", !soorten(p) && soorten(q) === "no_services"); W.postWeigert = null; await duwtjes(iso(W.nu + DAG)); t.goed("de dag erna alsnog, de ander niet dubbel", van(p).length === 1 && van(q).length === 1);
    begin(nu); p = salon(nieuw); const na = salon(nieuw); W.netwerkWeg = (x) => x.to.includes(p.email); r = await duwtjes(); t.goed("netwerk weg: de ronde gaat door", r.st === 200 && !soorten(p) && van(na).length === 1, JSON.stringify(r).slice(0, 300));
    begin(nu); p = salon({ ...nieuw, diensten: 4 }); W.stuk = (x) => x === "services"; r = await duwtjes(); t.goed("tellen mislukt: niet zomaar \"je hebt geen behandelingen\"", !W.mails.length && /tellen mislukt/.test(reden(r, p)), reden(r, p));
    begin(nu); salon(nieuw); W.stuk = (x, d) => x === "activation_nudges" && d === "lees"; r = await duwtjes(); t.goed("weet niet wie al een mail kreeg: niemand mailen", !W.mails.length && r.st === 500 && W.cron_health[0].status === "error");
    begin(nu); salon(nieuw); await laad("send-activation-nudges"); r = await roep("send-activation-nudges", {}, {}); t.goed("zonder geheim niets", r.st === 401 && !W.mails.length);
    // Proefdraaien en testmails.
    begin(nu); const h = salon(half), s = salon({ ...nieuw, salon_email: "geen adres", email: "goed@example.test" }), ok = salon({ ...half, afspraken: Array(5).fill("2027-02-20") }); r = await opdracht("send-activation-nudges", { mode: "dry_run" });
    t.goed("dry_run: wie, wat, in welke taal, en waarom niet", !W.mails.length && !W.activation_nudges.length && r.count === 2 && r.due.find((x) => x.id === h.id)?.missing === "appointments" && r.due.find((x) => x.id === h.id).lang === "nl" && r.due.find((x) => x.id === s.id)?.to === "goed@example.test" && /in gebruik \(5 afspraken, 5 vanaf vandaag\)/.test(reden(r, ok)), JSON.stringify(r).slice(0, 500));
    for (const l of TALEN) { begin(nu); r = await opdracht("send-activation-nudges", { mode: "test", test_to: "test@example.test", test_lang: l }); t.goed(`testmails ${l}: alle vijf, in die taal`, r.sent === 5 && W.mails.every((m) => m.subject.startsWith("[TEST ") && m.to.join() === "test@example.test") && r.results.every((x) => x.lang === l), JSON.stringify(r).slice(0, 300)); }
    begin(nu); const oud = salon({ created_at: "2026-10-01T10:00:00Z", subscription_status: "past_due", trial_ends_at: "2026-10-15T10:00:00Z", diensten: 2 }); await opdracht("send-activation-nudges", { only_owners: [oud.id] }); t.goed("met naam gekozen: ook na de proef, met de eerlijke zin erbij", van(oud).length === 1 && /Je gratis proefperiode is afgelopen/.test(van(oud)[0].text)); await opdracht("send-activation-nudges", { only_owners: [oud.id] }); t.goed("maar nooit halverwege of dubbel", van(oud).length === 1);
  } },
  "startmails: welkomstmail": { chrome: false, doe: async (t) => {
    for (const [n, o, titel, knop, kop] of [["nl", { country_code: "BQ" }, "Welkom bij Vellu, Salon Lotus", "Zet je behandelingen erop", "In 3 stappen aan de slag"], ["en", { country_code: "BQ", salon_lang: "en" }, "Welcome to Vellu, Salon Lotus", "Add your treatments", "Get started in 3 steps"], ["es", { salon_lang: "es" }, "Te damos la bienvenida a Vellu, Salon Lotus", "Agrega tus tratamientos", "Empieza en 3 pasos"]]) for (const actie of [null, 14, 30, 60]) {
      begin(); const p = salon(o), ander = salon(); if (actie) W.referral_promos.push({ starts_at: "2027-01-01T00:00:00Z", ends_at: "2027-02-28T12:00:00Z", reward_days: actie }); const r = await opdracht("send-source-request", { only_owners: [p.id] }), m = van(p)[0];
      t.goed(`${n}${actie ? `, actie ${actie} dagen` : ""}: alleen zij, goede taal`, r.sent === 1 && !van(ander).length && m?.subject === titel && m.text.includes(kop) && W.app_source_requests[0].sent_count === 1, m?.subject); if (!m) continue;
      const u = links(m), plek = (x) => u.findIndex((y) => y.includes(x)); t.goed(`${n}: één knop, naar de prijslijst`, knoppen(m).length === 1 && knoppen(m)[0][1] === knop && eersteKnop(m) === "services&pricelist=1", JSON.stringify(knoppen(m))); t.goed(`${n}: stappen op volgorde, link bovenaan`, u[0] === `https://vellu.cc/${p.slug}` && plek("pricelist") < plek("addappt") && plek("addappt") < plek("look=1"), u.join(" "));
      const mis = mankeert(m, n, p.slug); t.goed(`${n}: tekst en links`, !mis, mis);
    }
    for (const l of TALEN) { begin(); const r = await opdracht("send-source-request", { mode: "test", test_to: "test@example.test", test_lang: l }); t.goed(`testmail ${l}`, r.sent === 1 && r.lang === l && W.mails[0].subject.startsWith(`[TEST ${l}`), JSON.stringify(r).slice(0, 200)); }
  } },
  "startmails: einde van de proef": { chrome: false, doe: async (t) => {
    const nu = "2027-02-11T08:00:00Z", proef = { sinds: "2027-01-31T04:00:00Z", plan: "professional" }, twee = ["2027-02-20", "2027-02-21"]; // eindigt 14-2 04:00 UTC
    for (const [n, o, hoort] of [["geen diensten", {}, "services"], ["nul afspraken", { diensten: 3 }, "appointments"], ["één afspraak, plus verkoop en geannuleerd", { diensten: 3, afspraken: ["2027-02-20", { date: "2027-02-10", is_sale: true }, { date: "2027-02-12", status: "cancelled" }] }, "appointments"], ["begonnen", { diensten: 3, afspraken: twee }, undefined], ["geen diensten, drie afspraken", { afspraken: [...twee, "2027-02-22"] }, "services"], ["geen zichtbare diensten, wel volop bezig", { afspraken: [...twee, ...twee] }, undefined]]) {
      begin(nu); const p = salon({ ...proef, ...o }); await herinnering(); const v = W.aanvragen[0]?.booking, m = van(p)[0]; t.goed(`${n}: wat er mist gaat mee`, W.aanvragen.length === 1 && v.start_missing === hoort && v.days_left === 3 && (hoort ? v.start_days_left === 3 : !Object.keys(v).some((k) => /^start_|slug/.test(k))), JSON.stringify(v)); t.goed(`${n}: de betaallink wordt altijd gemaakt`, W.betaallinks === 1 && /\/pay\/[0-9a-f]{64}/.test(m.html));
      if (hoort) t.goed(`${n}: eerst die stap, betalen alleen als tekst`, m.subject === "Je hebt nog 3 dagen om Vellu te proberen" && knoppen(m).length === 1 && eersteKnop(m) === (hoort === "services" ? "services&pricelist=1" : "addappt") && /Er wordt niets afgeschreven/.test(m.text) && /Zet automatisch betalen aan/.test(m.text), m.text);
      else t.goed(`${n}: de gewone mail`, m.subject === "Je proefperiode van Vellu eindigt over 3 dagen" && knoppen(m)[0][1] === "Automatisch betalen aanzetten", m.subject);
    }
    begin(nu); let p = salon({ ...proef, diensten: 3 }); W.stuk = (x) => x === "appointments"; await herinnering(); t.goed("tellen mislukt: de gewone mail", !("start_missing" in W.aanvragen[0].booking) && van(p).length === 1);
    const vroeg = async (d, l, o = {}) => { begin(); const q = salon({ diensten: 1, ...o, trial_ends_at: iso(W.nu + d * DAG), salon_lang: l }); await herinnering(); return van(q)[0]; };
    for (const [l, morgen, tweeDagen] of [["nl", "Je kunt Vellu nog tot morgen proberen", "Je hebt nog 2 dagen om Vellu te proberen"], ["en", "You can try Vellu until tomorrow", "You have 2 days left to try Vellu"], ["es", "Puedes probar Vellu hasta mañana", "Te quedan 2 días para probar Vellu"]]) { const een = await vroeg(0.9, l), m = await vroeg(1.9, l); t.goed(`${l}: morgen en 2 dagen`, een.subject === morgen && m.subject === tweeDagen, `${een.subject} / ${m.subject}`); }
    // Het aantal dagen hoort bij de datum in dezelfde mail: kalenderdagen op haar klok.
    for (const [n, einde, land, over, datum] of [["eindigt overmorgen om 15:00 (54 uur, dus geen 3 dagen)", "2027-02-13T14:00:00Z", "NL", "Je hebt nog 2 dagen om Vellu te proberen", "Zaterdag 13 februari"], ["eindigt overmorgen laat", "2027-02-13T22:30:00Z", "NL", "Je hebt nog 2 dagen om Vellu te proberen", "Zaterdag 13 februari"], ["eindigt morgenavond (37 uur)", "2027-02-12T21:00:00Z", "NL", "Je kunt Vellu nog tot morgen proberen", "Vrijdag 12 februari"], ["eindigt vanavond", "2027-02-11T20:00:00Z", "NL", "Vandaag is de laatste dag van je Vellu-proef", "Donderdag 11 februari"], ["Curaçao: 03:00 UTC is daar nog de avond ervoor", "2027-02-14T03:00:00Z", "CW", "Je hebt nog 2 dagen om Vellu te proberen", "Zaterdag 13 februari"]])
      for (const diensten of [0, 2]) { begin(nu); const q = salon({ ...proef, diensten, country_code: land, trial_ends_at: einde }); await herinnering(); const m = van(q)[0]; t.goed(`${n}, ${diensten ? "zonder afspraken" : "zonder diensten"}`, m.subject === over && m.text.includes(datum), `${m.subject} / ${/\w+dag \d+ \w+/.exec(m.text)?.[0]}`); }
    for (const [l, onderwerp] of [["en", "Today is the last day of your Vellu trial"], ["es", "Hoy es el último día de tu prueba de Vellu"]]) { const m = await vroeg(0.3, l); t.goed(`${l}: vandaag`, m.subject === onderwerp, m.subject); const mis = mankeert(m, l, "salon-lotus"); t.goed(`${l}: vandaag, tekst`, !mis, mis); }
    begin(nu); p = salon({ ...proef, diensten: 2, afspraken: twee, trial_ends_at: "2027-02-13T14:00:00Z" }); await herinnering(); t.goed("de gewone mail telt zoals altijd", van(p)[0].subject === "Je proefperiode van Vellu eindigt over 3 dagen", van(p)[0].subject);
    // Nog geen klanten: ook haar link. Bij de behandelingen één keer zeggen wat er mist.
    begin(nu); p = salon({ ...proef, diensten: 2 }); await herinnering(); let pm = van(p)[0]; t.goed("nul afspraken: lege agenda, ook haar link, en de bevestiging", /Je agenda is nog leeg\./.test(pm.text) && links(pm).includes("https://vellu.cc/salon-lotus") && /Nog geen klanten\? Deel dan je link/.test(pm.text) && /krijgt je klant meteen een bevestiging/.test(pm.text), pm.text);
    begin(nu); p = salon({ ...proef, diensten: 2, afspraken: ["2027-02-20"] }); await herinnering(); pm = van(p)[0]; t.goed("één afspraak: niet zeggen dat de agenda leeg is", /Er staat pas 1 afspraak in je agenda\./.test(pm.text) && !/nog leeg/.test(pm.text), pm.text);
    begin(nu); p = salon({ ...proef }); await herinnering(); pm = van(p)[0]; t.goed("zonder diensten: geen tweede keer, geen link naar een lege pagina", pm.text.split(/behandelingen/i).length === 2 && !links(pm).includes("https://vellu.cc/salon-lotus"), pm.text);
    begin(nu); p = salon({ ...proef, deactivated_at: nu }); await herinnering(); t.goed("uitgezet: geen proefmail", !W.mails.length);
    // Spaanse meldingen op de telefoon.
    begin("2027-02-12T08:00:00Z"); salon({ ...proef, salon_lang: "es", country_code: "CW", mollie_subscription_id: "sub_1", trial_ends_at: "2027-02-14T03:00:00Z" }); await herinnering(); const a = W.pushes[0] || {}; t.goed("push es: loopt bijna af", a.title === "Tu prueba está por terminar" && /^El 15 de febrero cobraremos €35,00\. Puedes desactivarlo antes del 14 de febrero a las 19:00, en Suscripción\.$/.test(a.body), JSON.stringify(a));
    await herinnering("2027-02-15T08:00:00Z"); t.goed("push es: vandaag", W.pushes[1]?.title === "Tu suscripción empieza hoy" && W.pushes[1].body === "Hoy cobramos €35,00. Tu panel sigue abierto.", JSON.stringify(W.pushes[1]));
    begin("2027-02-15T08:00:00Z"); salon({ ...proef, salon_lang: "es" }); await herinnering(); t.goed("push es: afgelopen", W.pushes[0]?.title === "Tu prueba ha terminado" && /^Elige un plan/.test(W.pushes[0].body), JSON.stringify(W.pushes[0]));
  } },
  "startmails: proef die tussen 08:00 en 09:05 eindigt": { chrome: false, doe: async (t) => {
    // api/check-trials zet haar om 09:05 op past_due; de taak van 08:00 zag haar nog lopen.
    const loop = async (o = {}, om0905 = () => {}) => { begin(); const p = salon({ sinds: "2027-01-28T08:30:00Z", diensten: 3, afspraken: ["2027-02-20", "2027-02-21"], ...o }); await herinnering("2027-02-11T08:00:00Z"); p.subscription_status = "past_due"; om0905(p); await herinnering("2027-02-12T08:00:00Z"); await herinnering("2027-02-13T08:00:00Z"); return p; }, kreeg = (p) => van(p).filter((m) => /is afgelopen/.test(m.subject)).length;
    let p = await loop(); t.goed("krijgt de dag erna alsnog bericht, één keer", kreeg(p) === 1 && W.pushes.length === 1 && W.mails.filter((m) => /Proef afgelopen zonder betaling/.test(m.subject)).length === 1, W.mails.map((m) => m.subject).join(" / "));
    const gebeurd = (o) => (x) => W.payment_events.push({ id: "e", owner_id: x.id, status: "failed", event_type: "recurring.failed", amount_eur: 35, created_at: "2027-02-12T03:00:00Z", ...o });
    for (const [n, o, erbij] of [
      ["automatisch betalen mislukte", {}, gebeurd({})], ["automatisch betalen verliep", {}, gebeurd({ status: "expired", event_type: "recurring.expired" })], ["automatisch betalen werd afgebroken", {}, gebeurd({ status: "canceled", event_type: "recurring.canceled" })], ["ooit betaald", {}, gebeurd({ status: "paid", event_type: "oneoff.paid", created_at: "2026-03-01T10:00:00Z" })], ["ooit een factuur", {}, (x) => W.payment_invoices.push({ id: "f", owner_id: x.id })], ["nog een Mollie-abonnement", {}, (x) => { x.mollie_subscription_id = "sub_1"; }], ["uitgezet", {}, (x) => { x.deactivated_at = "2027-02-11T10:00:00Z"; }], ["al veel langer voorbij", { trial_ends_at: "2027-02-10T05:00:00Z", subscription_status: "past_due" }, () => {}], ["nakijken lukt niet", {}, () => { W.stuk = (tab) => tab === "payment_events"; }],
    ]) { p = await loop(o, erbij); t.goed(`${n}: geen "proef afgelopen"`, kreeg(p) === 0, van(p).map((m) => m.subject).join(" / ")); }
    // Zij wilde zelf betalen, of zette automatisch betalen weer uit: dan is er geen afschrijving mislukt.
    for (const [n, erbij] of [
      ["betaallink afgebroken", gebeurd({ status: "canceled", event_type: "first.canceled", amount_eur: 19, created_at: "2027-02-11T10:00:00Z" })], ["betaallink verlopen", gebeurd({ status: "expired", event_type: "first.expired", amount_eur: 19, created_at: "2027-02-11T10:15:00Z" })], ["door haar bank geweigerd", gebeurd({ event_type: "first.failed", amount_eur: 19, created_at: "2027-02-11T10:00:00Z" })], ["jaarbetaling afgebroken", gebeurd({ status: "canceled", event_type: "oneoff.canceled", amount_eur: 190, created_at: "2027-02-11T10:00:00Z" })],
      ["automatisch betalen weer uitgezet na de mail vooraf", (x) => W.renewal_reminder_log.push({ owner_id: x.id, plan_expires_at: x.trial_ends_at, kind: "trial_autopay_ending", sent_at: "2027-02-08T08:00:00Z" })],
    ]) { p = await loop({}, erbij); t.goed(`${n}: wel bericht, één keer`, kreeg(p) === 1 && W.pushes.length === 1 && W.mails.filter((m) => /Proef afgelopen zonder betaling/.test(m.subject)).length === 1, van(p).map((m) => m.subject).join(" / ")); }
    // Zelfde poging bij een proef die 's middags eindigde (nog trialing om 08:00): ook bericht, dus geen verschil.
    begin(); p = salon({ sinds: "2027-01-28T05:00:00Z" }); gebeurd({ status: "canceled", event_type: "first.canceled", created_at: "2027-02-11T06:00:00Z" })(p); await herinnering("2027-02-11T08:00:00Z"); t.goed("gewone weg met een afgebroken poging: hetzelfde", kreeg(p) === 1);
    p = await loop({}, gebeurd({ status: "paid", event_type: "first.paid", amount_eur: 0.01, created_at: "2027-02-05T10:00:00Z" })); t.goed("alleen de machtiging van 1 cent is niet betalen: wel bericht", kreeg(p) === 1);
    begin(); p = salon({ sinds: "2027-01-28T05:00:00Z" }); await herinnering("2027-02-11T08:00:00Z"); p.subscription_status = "past_due"; await herinnering("2027-02-12T08:00:00Z"); t.goed("gewone dag: één keer, niet nog eens via de nieuwe weg", kreeg(p) === 1 && W.pushes.length === 1);
  } },
  "startmails: elke tekst en elke knop": { chrome: false, doe: async (t) => {
    for (const lang of TALEN) {
      for (const m of await alleMails(lang)) { const mis = mankeert(m, lang, "salon-lotus"); t.goed(`${lang} ${m.naam}`, !mis, mis); }
      // Eerst haar eigen afspraken, dan importeren, dan pas de link delen.
      const m = (await alleMails(lang)).find((x) => x.naam === "afspraken"), u = links(m).filter((x) => !/^https:\/\/vellu\.cc\/salon-lotus$/.test(x)); t.goed(`${lang}: volgorde van de afsprakenmail`, m.subject.startsWith("Salon Lotus, ") && /addappt/.test(u[0]) && /import/.test(u[1]) && /wa\.me/.test(u[2]) && knoppen(m).length === 2, u.join(" "));
    }
    // Zelf toevoegen is een echte link, geen "Instellingen, Diensten".
    const b = (await alleMails("nl")).find((x) => x.naam === "behandelingen"); t.goed("behandelingen: ook een link om ze zelf toe te voegen", links(b).includes("https://vellu.cc/owner?tab=services") && knoppen(b).length === 1, links(b).join(" "));
  } },
};
// Elk onderdeel kijkt aan het eind of er iets onbekends werd aangeroepen, in welke mail dan ook.
for (const [naam, d] of Object.entries(delen)) { const doe = d.doe; d.doe = async (t, ...r) => { VREEMD.clear(); await doe(t, ...r); t.goed(`${naam}: geen onbekende aanroepen`, !VREEMD.size, [...VREEMD].join()); }; }
// Elke mail één keer, zoals hij echt de deur uit gaat (ook voor de plaatjes).
export async function alleMails(lang, { land = "NL", naam = "Salon Lotus" } = {}) {
  const uit = [], basis = { salon_lang: lang, country_code: land, naam }, pak = (n) => uit.push({ ...W.mails.find((m) => !/^Proef afgelopen zonder/.test(m.subject)), naam: n });
  begin(); await opdracht("send-source-request", { only_owners: [salon(basis).id] }); pak("welkom");
  begin(); salon(basis); await duwtjes("2027-02-01T14:00:00Z"); pak("behandelingen");
  begin(); salon({ ...basis, diensten: 12, sinds: "2027-01-29T12:00:00Z" }); await duwtjes("2027-02-01T14:00:00Z"); pak("afspraken");
  for (const [n, o] of [["halverwege-behandelingen", {}], ["halverwege-afspraken", { diensten: 12, afspraken: ["2027-02-02"] }], ["halverwege-gepland", { diensten: 12, afspraken: Array(6).fill("2027-01-29") }]]) { begin(); const p = salon({ ...basis, sinds: "2027-01-25T12:00:00Z", ...o }); for (const kind of ["no_services", "no_bookings"]) W.activation_nudges.push({ owner_id: p.id, kind, sent_at: "2027-01-28T14:00:00Z" }); await duwtjes("2027-02-01T14:00:00Z"); pak(n); }
  const middag = { trial_ends_at: "2027-02-03T14:00:00Z" }; // zo eindigt de proef bij de meeste salons: niet precies na 3 x 24 uur
  for (const [n, o] of [["proef-gewoon", { diensten: 12, afspraken: ["2027-02-02", "2027-02-03"] }], ["proef-behandelingen", middag], ["proef-afspraken", { ...middag, diensten: 12 }], ["proef-afgelopen", { trial_ends_at: "2027-02-01T05:00:00Z" }]]) { begin(); salon({ ...basis, sinds: "2027-01-21T05:00:00Z", ...o }); await herinnering("2027-02-01T08:00:00Z"); pak(n); }
  return uit;
}
