// supabase/functions/waitlist-notify/index.ts
// Fired by the PUBLIC booking page when an anonymous visitor joins a salon's
// waitlist. Since 05-10-2026 this function ALSO creates the waitlist rows (the
// browser no longer inserts; anon has no INSERT on waitlist anymore). Then it
// sends two emails via send-emails:
//   1. a confirmation to the client ("you're on the waitlist")
//   2. a notification to the salon (owner + the anchored stylist)
//
// Waarom de insert hier: hiervoor kon iedereen deze functie aanroepen met elk
// adres en elke tekst, zonder dat er een wachtlijstrij bestond — een
// Vellu-mailrelais. Nu mailt hij alleen voor rijen die hij zelf net aanmaakte,
// met de waarden van die rijen, en nooit twee keer voor dezelfde (salon,
// adres, dag) zolang die nog wacht. De invoer wordt gecontroleerd zoals de
// boekingspagina dat doet: wachtlijst aan, naam en e-mail, telefoon als de
// salon dat verplicht, dagen tussen vandaag (salontijd) en max_advance_days
// waarop na nu + min_advance_hours nog iets te boeken valt, stylist en
// behandelingen van deze salon.
//
// Why a server-side function: the recipient addresses — the salon's contact
// email and the stylist's email — are deliberately NOT in the public salon
// payload, and an anonymous visitor has no session to call send-emails
// directly (it 401s). This resolves everything from IDs with the service role.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ALLOWED_ORIGINS = [
  "https://vellu.cc",
  "https://www.vellu.cc",
  "https://vellu.io",
  "https://www.vellu.io",
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:5175",
  "http://localhost:5176",
];

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// Dutch-language markets — keep in sync with COUNTRIES (defaultLang "nl") in
// SRC/shared.jsx and the other edge functions. Salon-facing email language.
const DUTCH_COUNTRIES = new Set(["NL", "BE", "AW", "CW", "BQ", "SX"]);

function corsHeaders(origin: string | null) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : "https://vellu.cc";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(status: number, body: unknown, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });
}

// Simple in-memory rate limit per IP — the publishable key is public, so this
// endpoint is reachable by anyone; cap the blast radius of abuse.
const RATE_LIMIT: Map<string, { count: number; resetAt: number }> = new Map();
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 20;
function rateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = RATE_LIMIT.get(ip);
  if (!entry || entry.resetAt < now) {
    RATE_LIMIT.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_MAX) return false;
  entry.count++;
  return true;
}

// IP voor de rate limit: eerst de headers die de gateway zelf zet, pas daarna
// het eerste x-forwarded-for-veld (zelfde helper als book-appointment).
function clientIp(req: Request): string {
  const h = req.headers;
  const ip = h.get("cf-connecting-ip") || h.get("x-real-ip") || (h.get("x-forwarded-for") || "").split(",")[0];
  return String(ip || "").trim() || "unknown";
}

// Hoe vaak één e-mailadres zich binnen 24 uur mag aanmelden: bij één salon en
// bij alle salons samen. Elke aanmelding = één mail naar het adres en één naar
// de salon. Zie het plafond in de handler.
const MAX_PER_SALON_PER_DAY = 5;
const MAX_TOTAL_PER_DAY = 15;

const isEmail = (s: unknown) => typeof s === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

// Tekst die Postgres niet kan opslaan (U+0000 en losse surrogaathelften) gaat
// eruit, in de hele aanvraag, vóór elke controle (25-11-2026), net als in
// book-appointment. Anders faalde pas de insert ná de klantenstop, en die
// bereikt alleen een bestaande klant: een stil "ja, klant".
const LOSSE_SURROGAAT = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
function schoon(v: unknown, diepte = 0): unknown {
  if (typeof v === "string") return v.replace(/\u0000/g, "").replace(LOSSE_SURROGAAT, String.fromCharCode(0xfffd));
  if (v === null || typeof v !== "object") return v;
  // Zo diep stuurt de boekingspagina nooit iets; weg ermee in plaats van het
  // ongeschoond door te laten.
  if (diepte > 8) return null;
  if (Array.isArray(v)) return v.map((x) => schoon(x, diepte + 1));
  // Object.fromEntries maakt van "__proto__" een gewone sleutel; met
  // uit[k] = ... werd het (in Node) het prototype van het object.
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [schoon(k) as string, schoon(x, diepte + 1)]));
}
// Inkorten zonder een emoji doormidden te knippen.
const kap = (s: string, n: number) => s.slice(0, n).replace(/[\ud800-\udbff]$/, "");

// "Vandaag" in de tijdzone van de salon (zelfde tabel als book-appointment):
// op Bonaire is het om 21:00 lokaal in UTC al morgen.
const TZ_BY_COUNTRY: Record<string, string> = {
  NL: "Europe/Amsterdam",
  BE: "Europe/Brussels",
  GB: "Europe/London",
  AW: "America/Curacao",
  CW: "America/Curacao",
  BQ: "America/Curacao",
  SX: "America/Curacao",
  US: "America/New_York",
};
// VS (15-11-2026): meerdere tijdzones, de salon kiest er een
// (profiles.timezone). Telt alleen bij het eigen land; zelfde lijst als
// US_TIMEZONES in shared.jsx en profiles_timezone_check (samen wijzigen).
const SALON_TZS: Record<string, string[]> = {
  US: ["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu"],
};
const tzFor = (code?: string | null, tz?: string | null) => {
  const cc = String(code || "").toUpperCase();
  if (tz && (SALON_TZS[cc] || []).includes(tz)) return tz;
  return TZ_BY_COUNTRY[cc] || "Europe/Amsterdam";
};
function salonToday(tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch { return new Date().toISOString().slice(0, 10); }
}
// Datum en minuut-van-de-dag van een moment, in salontijd.
function salonClock(at: Date, tz: string): { date: string; min: number } {
  try {
    const p: Record<string, string> = {};
    for (const part of new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    }).formatToParts(at)) p[part.type] = part.value;
    return { date: `${p.year}-${p.month}-${p.day}`, min: (+p.hour % 24) * 60 + +p.minute };
  } catch {
    const iso = at.toISOString();
    return { date: iso.slice(0, 10), min: +iso.slice(11, 13) * 60 + +iso.slice(14, 16) };
  }
}
const toMin = (hm: string) => { const [h, m] = String(hm || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
// Echte kalenderdatum (2026-02-31 haalt de regex wel, maar niet de database).
const isRealDate = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

async function sendEmail(type: string, booking: Record<string, unknown>) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/send-emails`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-internal-secret": SUPABASE_SERVICE_KEY },
    body: JSON.stringify({ type, booking }),
  });
  if (!res.ok) console.error("waitlist send-emails failed:", type, await res.text().catch(() => ""));
}

serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, origin);

  const ip = clientIp(req);
  if (!rateLimit(ip)) return json(429, { error: "rate_limited" }, origin);

  let payload: any;
  try { payload = await req.json(); } catch { return json(400, { error: "invalid_json" }, origin); }
  payload = schoon(payload);

  const ownerId = String(payload?.owner_id || "");
  const clientEmail = String(payload?.client_email || "").trim().toLowerCase();
  const clientName = kap(String(payload?.client_name || "").trim(), 120).trim();
  const clientPhone = payload?.client_phone ? (kap(String(payload.client_phone).trim(), 40).trim() || null) : null;
  const notes = payload?.notes ? (kap(String(payload.notes).trim(), 300).trim() || null) : null;
  // Client's own language for their confirmation — es was added after this
  // function was written, so accept all three (Spanish clients were silently
  // getting Dutch emails).
  const clientLang = ["en", "es"].includes(payload?.lang) ? payload.lang : "nl";
  // Opgeslagen op de rij (waitlist.lang) zodat de "plek vrij"-mail later ook in
  // haar taal gaat; onbekend = null, dan valt die mail terug op de salontaal.
  const rowLang = ["nl", "en", "es"].includes(payload?.lang) ? payload.lang : null;
  const staffIdIn = payload?.staff_id ? String(payload.staff_id) : null;
  const serviceIdsIn: string[] = Array.isArray(payload?.service_ids) ? payload.service_ids.map((x: unknown) => String(x)).slice(0, 10) : [];
  // Dates: keep only real YYYY-MM-DD dates, dedup, cap.
  const datesIn = [...new Set((Array.isArray(payload?.dates) ? payload.dates : [])
    .map((d: unknown) => String(d))
    .filter((d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && isRealDate(d)))].slice(0, 60) as string[];

  // E-mailadres hoogstens 254 tekens: langer past niet in de index op
  // waitlist, en die insert komt pas na de klantenstop.
  if (!ownerId || !isEmail(clientEmail) || clientEmail.length > 254 || !clientName || datesIn.length === 0) {
    return json(400, { error: "missing_fields" }, origin);
  }
  // Id's alleen zoals de database ze schrijft (kleine letters, met streepjes);
  // zo stuurt de boekingspagina ze ook. Een andere schrijfwijze vond Postgres
  // wel, maar de vergelijkingen in JS niet: het plafond per salon telde dan
  // niet mee (26-11-2026, gevonden bij de klantenstop-tests).
  const IS_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  if (!IS_ID.test(ownerId) || (staffIdIn !== null && !IS_ID.test(staffIdIn)) || !serviceIdsIn.every((s) => IS_ID.test(s))) {
    return json(400, { error: "missing_fields" }, origin);
  }

  // Resolve the salon. If it doesn't exist, do nothing (can't leak anything).
  const { data: salon } = await supabase
    .from("profiles")
    .select("business_name, accent_color, logo_url, slug, salon_email, email, country_code, timezone, salon_lang, staff_view_revenue, staff_view_client_contact, waitlist_enabled, phone_required, max_advance_days, min_advance_hours, business_hours, day_overrides, account_type, deactivated_at, new_clients_paused")
    .eq("id", ownerId)
    .maybeSingle();
  if (!salon) return json(404, { error: "salon_not_found" }, origin);
  // Gedeactiveerde salon (23-10-2026): geen nieuwe wachtlijstrijen en geen mails.
  if (salon.deactivated_at) return json(403, { error: "salon_deactivated" }, origin);
  // Wachtlijst uitgezet: de pagina toont de knop dan niet, dus dit is een
  // verzoek buiten de pagina om.
  if (salon.waitlist_enabled === false) return json(403, { error: "waitlist_disabled" }, origin);
  if (salon.phone_required && (String(clientPhone || "").match(/[0-9]/g) || []).length < 6) {
    return json(400, { error: "phone_required" }, origin);
  }

  // Alleen dagen die de boekingspagina zelf aanbiedt: vandaag (salontijd) t/m
  // vandaag + max_advance_days.
  const salonTz = tzFor(salon.country_code, salon.timezone);
  const today = salonToday(salonTz);
  const lastDay = addDays(today, parseInt(salon.max_advance_days) || 60);
  let dates = datesIn.filter((d) => d >= today && d <= lastDay).sort();

  // En alleen dagen waarop nog iets te boeken valt. Vroegst boekbare moment =
  // nu + min_advance_hours (dezelfde grens als too_soon in book-appointment).
  // Valt dat op een latere dag, dan vallen de dagen ervoor af. Valt het op een
  // gekozen dag, dan moet die dag daarna nog open zijn: Bloom 05-10 om 18:05,
  // sluiting 18:30, twee uur voorlooptijd — die wachtlijstrij kon nooit meer
  // iets worden. "Open tot" is hier bewust ruim (laatste sluitingstijd van
  // salon, teamleden en uitzonderingen samen), zodat een dag die de pagina
  // nog aanbiedt nooit wordt geweigerd.
  const earliest = salonClock(new Date(Date.now() + (Number(salon.min_advance_hours) || 0) * 60 * 60 * 1000), salonTz);
  dates = dates.filter((d) => d >= earliest.date);
  if (dates.includes(earliest.date)) {
    const d = earliest.date;
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    const fb = salon.business_hours?.[dow];
    const closes: string[] = [];
    // Geen weekdag-uren opgeslagen: de pagina valt dan terug op standaarduren
    // die we hier niet kennen. Net als bij een mislukte opvraging: niet weigeren.
    if (!fb) closes.push("23:59");
    else if (!fb.closed) closes.push(fb.close || "17:30");
    if (salon.account_type === "team") {
      const { data: team, error: teamErr } = await supabase
        .from("staff_members")
        .select("working_hours")
        .eq("owner_id", ownerId)
        .eq("active", true);
      if (teamErr) closes.push("23:59");
      for (const s of team || []) {
        const w = (s as any).working_hours?.[dow];
        if (w && !w.closed) closes.push(w.close || fb?.close || "17:30");
      }
    }
    const { data: excRows, error: excErr } = await supabase
      .from("staff_day_overrides")
      .select("block_time_end")
      .eq("owner_id", ownerId)
      .eq("date", d)
      .eq("kind", "exception");
    if (excErr) closes.push("23:59");
    for (const r of excRows || []) if ((r as any).block_time_end) closes.push((r as any).block_time_end);
    const legacy = salon.day_overrides?.[d];
    if (legacy?.type === "exception" && legacy.close) closes.push(legacy.close);
    const laatsteSluiting = closes.length ? Math.max(...closes.map(toMin)) : -1;
    if (earliest.min >= laatsteSluiting) dates = dates.filter((x) => x !== d);
  }
  if (dates.length === 0) return json(400, { error: "invalid_dates" }, origin);

  // Zelf gekozen salontaal (profiles.salon_lang, sinds 12-11-2026), anders het land.
  const salonLang = ["nl", "en", "es"].includes(salon.salon_lang) ? salon.salon_lang
    : (DUTCH_COUNTRIES.has(salon.country_code || "NL") ? "nl" : "en");
  const salonEmail = salon.salon_email || salon.email || "";

  // Behandelingen: alleen zichtbare diensten van deze salon, in de volgorde
  // waarin de klant ze koos. Namen in de salontaal voor de salonmelding.
  let serviceIds: string[] = [];
  let serviceName = "";
  // Mislukte opvraging onthouden (26-11-2026): zonder diensten zou de
  // klantenstop per medewerker hieronder met de verkeerde groep stylisten
  // rekenen. Daar pas afhandelen (zelfde late plek voor iedereen).
  let svcLookupErr = false;
  if (serviceIdsIn.length) {
    const { data: svcs, error: svcErr } = await supabase
      .from("services")
      .select("id, name, name_nl, name_en, name_es")
      .in("id", serviceIdsIn)
      .eq("owner_id", ownerId)
      .eq("visible", true);
    if (svcErr) svcLookupErr = true;
    if (svcs?.length) {
      // Preserve the order the client picked them in.
      const byId = new Map(svcs.map((s: any) => [s.id, (salonLang === "nl" ? s.name_nl : salonLang === "es" ? (s.name_es || s.name_en) : s.name_en) || s.name_nl || s.name_en || s.name || ""]));
      serviceIds = [...new Set(serviceIdsIn.filter((id) => byId.has(id)))];
      serviceName = serviceIds.map((id) => byId.get(id)).filter(Boolean).join(" + ");
    }
  }

  // Stylist: alleen een actieve stylist van deze salon, anders geen (dan valt
  // het id stil weg, net als een vreemd id). Sinds 26-11-2026 ook haar keuze
  // voor nieuwe klanten (staff_members.new_clients_mode), voor de klantenstop
  // per medewerker hieronder.
  let staffId: string | null = null;
  let staffName = "";
  let staffEmail = "";
  let staffMode = "open";
  // Mislukte opvraging: dan weten we haar keuze niet. Niet stil "geen stylist"
  // maken (dan zou haar eis wegvallen), maar bij de klantenstop hieronder 500.
  let staffLookupErr = false;
  if (staffIdIn) {
    const { data: staff, error: staffErr } = await supabase
      .from("staff_members")
      .select("id, name, email, new_clients_mode")
      .eq("id", staffIdIn)
      .eq("owner_id", ownerId)
      .eq("active", true)
      .maybeSingle();
    if (staffErr) staffLookupErr = true;
    if (staff) {
      staffId = staff.id; staffName = staff.name || ""; staffEmail = staff.email || "";
      staffMode = staff.new_clients_mode || "open";
    }
  }

  // Al wachtend voor die dag (zelfde salon, zelfde adres)? Dan niet nog een rij
  // en niet nog een mail: een tweede klik of een herhaalde aanroep stuurt niets.
  const nogNietWachtend = async (): Promise<string[] | null> => {
    const { data: bestaand, error: bestaandErr } = await supabase
      .from("waitlist")
      .select("date, client_email")
      .eq("owner_id", ownerId)
      .eq("status", "waiting")
      .in("date", dates)
      .ilike("client_email", likeEscape(clientEmail));
    if (bestaandErr) return null;
    const alWachtend = new Set((bestaand || [])
      .filter((r: any) => String(r.client_email || "").trim().toLowerCase() === clientEmail)
      .map((r: any) => String(r.date)));
    return dates.filter((d) => !alWachtend.has(d));
  };
  let nieuweDagen = await nogNietWachtend();
  if (!nieuweDagen) return json(500, { error: "waitlist_lookup_failed" }, origin);
  if (nieuweDagen.length === 0) return json(200, { success: true, inserted: 0 }, origin);

  // Mailplafond per adres (audit 05-10, zwakke plek 3). Elke geslaagde
  // aanmelding stuurt één mail naar dit adres en één naar de salon. Zonder
  // plafond kon iemand met andermans adres steeds een nieuwe dag kiezen en zo
  // tientallen mails laten versturen. Eén aanmelding = één insert, en alle
  // rijen daarvan delen dezelfde created_at; zo tellen we aanmeldingen, niet
  // dagen. Een echte klant komt hier nooit aan: die meldt zich hooguit een
  // paar keer aan.
  const sinds = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data: recent, error: recentErr } = await supabase
    .from("waitlist")
    .select("owner_id, client_email, created_at")
    .ilike("client_email", likeEscape(clientEmail))
    .gte("created_at", sinds)
    .limit(1000);
  if (recentErr) return json(500, { error: "waitlist_lookup_failed" }, origin);
  const eigen = (recent || []).filter((r: any) => String(r.client_email || "").trim().toLowerCase() === clientEmail);
  const aanmeldingen = new Set(eigen.map((r: any) => String(r.created_at))).size;
  const hierAanmeldingen = new Set(eigen.filter((r: any) => r.owner_id === ownerId).map((r: any) => String(r.created_at))).size;
  if (hierAanmeldingen >= MAX_PER_SALON_PER_DAY || aanmeldingen >= MAX_TOTAL_PER_DAY) {
    return json(429, { error: "waitlist_limit" }, origin);
  }

  // Klantenstop (profiles.new_clients_paused, 25-11-2026): dan alleen bestaande
  // klanten van deze salon, net als in book-appointment (salon_has_client; de
  // regels staan in de migratie). Een wachtlijstrij maakt iemand géén klant.
  // Bewust hier, NA "al wachtend" en het mailplafond en vlak vóór de insert:
  // die twee gaven anders alleen een klant een ander antwoord (200 inserted 0,
  // 429) dan een nieuwe boeker (403), zonder rij en zonder mail. Nu krijgen ze
  // tot hier hetzelfde antwoord, en wie hier doorkomt krijgt een echte rij met
  // mail naar dat adres. Alleen de code terug, niets loggen.
  //
  // Klantenstop per medewerker (staff_members.new_clients_mode, 26-11-2026):
  // 'open' = iedereen, 'salon' = alleen klanten van de salon, 'own' = alleen
  // haar eigen klanten (client_may_book_staff kiest de juiste controle). De
  // salonbrede stop blijft de baas: een medewerker voegt alleen eisen toe.
  // - Stylist gekozen en niet open: zij moet deze klant aannemen.
  // - Geen stylist (of een vreemd/inactief id, stil weggevallen): per gekozen
  //   dienst de actieve stylisten die hem doen (staff_services, of geen lijst =
  //   alles; zonder diensten: alle actieve stylisten). Zijn die allemaal niet
  //   open, dan moet minstens één van hen deze klant aannemen. Anders geen eis.
  // Welke controles we doen hangt alleen af van het verzoek en de publieke
  // instellingen, nooit van wie de klant is; alles in één Promise.all. Bij een
  // weigering noemen we ALLE niet-open stylisten die meetelden (publiek), nooit
  // welke controle faalde; zonder stylistregel blijft het antwoord zoals het was.
  let gekozenEis = false;
  let dichteGroepen: string[][] = [];
  if (staffLookupErr) return json(500, { error: "waitlist_lookup_failed" }, origin);
  if (staffId) {
    gekozenEis = staffMode !== "open";
  } else {
    const { data: actief, error: actErr } = await supabase
      .from("staff_members")
      .select("id, new_clients_mode")
      .eq("owner_id", ownerId)
      .eq("active", true);
    if (actErr) return json(500, { error: "waitlist_lookup_failed" }, origin);
    const lijst = (actief || []) as Array<{ id: string; new_clients_mode: string | null }>;
    const isOpen = new Map(lijst.map((s) => [s.id, (s.new_clients_mode || "open") === "open"]));
    if (lijst.some((s) => !isOpen.get(s.id))) {
      if (svcLookupErr) return json(500, { error: "waitlist_lookup_failed" }, origin);
      let groepen: string[][];
      if (serviceIds.length === 0) {
        groepen = [lijst.map((s) => s.id)];
      } else {
        // Alle rijen, in pagina's van 1000 (PostgREST kapt anders af en dan
        // lijkt een stylist met een lange lijst "geen lijst" = alles te doen).
        // Niet op service_id filteren: we moeten weten of ze überhaupt een
        // lijst heeft.
        const ss: any[] = [];
        for (let van = 0; ; van += 1000) {
          const { data, error: ssErr } = await supabase
            .from("staff_services")
            .select("staff_id, service_id")
            .in("staff_id", lijst.map((s) => s.id))
            .order("staff_id")
            .order("service_id")
            .range(van, van + 999);
          if (ssErr) return json(500, { error: "waitlist_lookup_failed" }, origin);
          ss.push(...(data || []));
          if ((data || []).length < 1000) break;
        }
        const metLijst = new Set(ss.map((r: any) => String(r.staff_id)));
        const doet = new Set(ss.map((r: any) => `${r.staff_id}:${r.service_id}`));
        groepen = serviceIds.map((sid) => lijst
          .filter((s) => !metLijst.has(s.id) || doet.has(`${s.id}:${sid}`))
          .map((s) => s.id));
      }
      dichteGroepen = groepen.filter((g) => g.length > 0 && g.every((id) => !isOpen.get(id)));
    }
  }
  const dichteIds = [...new Set([
    ...(gekozenEis && staffId ? [staffId] : []),
    ...dichteGroepen.flat(),
  ])].sort();
  const stylistEis = dichteIds.length > 0;
  if (salon.new_clients_paused === true || stylistEis) {
    const [salonRes, ...staffRes] = await Promise.all([
      salon.new_clients_paused === true
        ? supabase.rpc("salon_has_client", { p_owner: ownerId, p_email: clientEmail, p_phone: clientPhone })
        : Promise.resolve(null),
      ...dichteIds.map((sid) => supabase.rpc("client_may_book_staff", {
        p_owner: ownerId,
        p_staff: sid,
        p_email: clientEmail,
        p_phone: clientPhone,
      })),
    ]);
    if ((salonRes && salonRes.error) || staffRes.some((r) => r.error)) {
      return json(500, { error: "waitlist_lookup_failed" }, origin);
    }
    const magBij = new Map(dichteIds.map((sid, i) => [sid, staffRes[i].data === true]));
    const salonOk = salon.new_clients_paused !== true || salonRes?.data === true;
    const gekozenOk = !gekozenEis || (staffId !== null && magBij.get(staffId) === true);
    const groepenOk = dichteGroepen.every((g) => g.some((id) => magBij.get(id) === true));
    if (!(salonOk && gekozenOk && groepenOk)) {
      return json(403, stylistEis
        ? { error: "new_clients_paused", staff_ids: dichteIds }
        : { error: "new_clients_paused" }, origin);
    }
  }

  // Twee identieke aanvragen tegelijk kwamen allebei langs de controle
  // hierboven en zetten dan allebei rijen neer, met twee keer mail. Sinds
  // 12-11-2026 houdt de unieke index waitlist_waiting_unique (salon, adres,
  // dag, alleen status 'waiting') de tweede tegen: die krijgt 23505. Dan kijken
  // we opnieuw welke dagen echt nog nieuw zijn; zijn dat er geen, dan heeft de
  // andere aanvraag alles al gedaan (inclusief de mails) en melden we 0.
  const rijen = (dagen: string[]) => dagen.map((d) => ({
    owner_id: ownerId,
    staff_id: staffId,
    date: d,
    client_name: clientName,
    client_email: clientEmail,
    client_phone: clientPhone,
    service_ids: serviceIds.length ? serviceIds : null,
    notes,
    status: "waiting",
    lang: rowLang,
  }));
  let inserted: any[] | null = null;
  let insErr: any = null;
  for (let poging = 0; poging < 3; poging++) {
    const r = await supabase
      .from("waitlist")
      .insert(rijen(nieuweDagen))
      .select("date, client_name, client_email, client_phone, notes");
    if (!r.error) { inserted = r.data; break; }
    insErr = r.error;
    if (r.error.code !== "23505") break;
    nieuweDagen = await nogNietWachtend();
    if (!nieuweDagen) return json(500, { error: "waitlist_lookup_failed" }, origin);
    if (nieuweDagen.length === 0) return json(200, { success: true, inserted: 0 }, origin);
  }
  if (!inserted || inserted.length === 0) {
    console.error("waitlist insert failed:", insErr);
    return json(500, { error: "insert_failed" }, origin);
  }
  // De mails gebruiken wat er echt is opgeslagen.
  const rij = inserted[0];
  const insertedDates = inserted.map((r: any) => String(r.date)).sort();

  const brand = {
    salon_name: salon.business_name || "",
    salon_accent: salon.accent_color || "",
    salon_logo: salon.logo_url || "",
    salon_slug: salon.slug || "",
    salon_email: salonEmail, // Reply-To for the client's confirmation
    // Land van de salon: send-emails schrijft de datums dan in VS-opmaak.
    country_code: salon.country_code || null,
  };

  // De rijen staan er; een mailhapering mag de aanmelding niet als mislukt
  // laten lijken.
  try {
    // 1) Client confirmation (client's chosen language). Alleen de dagen die
    // nu echt zijn toegevoegd.
    await sendEmail("waitlist_confirmation", {
      ...brand,
      client_name: rij.client_name,
      client_email: rij.client_email,
      dates: insertedDates,
      lang: clientLang,
    });

    // 2) Salon notification (salon language). Owner + the anchored stylist.
    const staffEmails = staffEmail ? [staffEmail] : [];
    await sendEmail("waitlist_joined", {
      ...brand,
      owner_email: salonEmail,
      staff_emails: staffEmails,
      staff_view_revenue: salon.staff_view_revenue,
      staff_view_client_contact: salon.staff_view_client_contact,
      client_name: rij.client_name,
      client_email: rij.client_email,
      client_phone: rij.client_phone,
      service_name: serviceName,
      staff_name: staffName,
      dates: insertedDates,
      notes: rij.notes,
      lang: salonLang,
      // send-emails renders owner-facing mails from owner_lang; keep lang too
      // so older send-emails versions stay compatible.
      owner_lang: salonLang,
    });
  } catch (e) {
    console.error("waitlist mails failed:", e);
  }

  return json(200, { success: true, inserted: inserted.length }, origin);
});
