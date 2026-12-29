// supabase/functions/book-appointment/index.ts
//
// Server-side booking creation. Handles ALL the things that used to be done
// client-side and were therefore trivially bypassable:
//
//   - validates services belong to the salon
//   - validates variants/extras belong to their services
//   - validates staff belongs to the salon AND is assigned to the services
//   - recomputes price from services + variants + extras (NEVER trusts client)
//   - validates + applies discount code from the salon's own list
//   - validates date/time is in [now + min_advance_hours, now + max_advance_days]
//   - validates business hours / day_overrides (closed/blocked/time-blocked)
//   - validates slot doesn't conflict with existing appointments (+ break_minutes)
//   - upserts client record
//   - inserts appointment with SERVER-CALCULATED price + duration
//   - generates a cryptographically secure cancellation token
//
// Runs with SERVICE_ROLE so it can bypass RLS. That's the whole point — the
// public tables (appointments, clients, cancellation_tokens) are locked down
// to service_role-only for writes, and this function is the only way in.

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

function corsHeaders(origin: string | null) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : "https://vellu.cc";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function err(status: number, code: string, origin: string | null) {
  return new Response(JSON.stringify({ error: code }), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });
}

function ok(body: unknown, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });
}

// Cryptographically secure random token
function generateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Parse HH:MM into minutes since midnight
function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
}

// ── Salontijd → UTC ─────────────────────────────────────────────────────────
// Letterlijk dezelfde helpers als in cancel-appointment/send-reminders. Datum
// en tijd van een afspraak staan in de tijdzone van de SALON; wie ze zonder
// omrekening in een Date stopt, leest ze als UTC. Op Bonaire (UTC-4) schuift de
// afspraak daardoor vier uur naar voren en werd elk zelfde-dag-slot binnen vier
// uur geweigerd met too_soon, ook bij min_advance_hours = 0. Via Intl en niet
// met een vaste offset-tabel, want Amsterdam wisselt tussen +1 en +2 en die
// grens ligt elk jaar ergens anders.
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

// VS-opmaak (fase 2, 15-11-2026), gelijk aan src/regionFormat.js: alleen een
// salon in de VS (country_code "US") schrijft $1,234.50, 2:30 PM, 11/19/2026
// en de maand eerst. Elk ander land krijgt precies wat hier al stond, ook
// Bonaire met de dollar. Zelfde helpers (isUsCc, usAmt, usTime, usTimesIn,
// usDateLoc, usNumDate) in elke edge-functie; samen wijzigen.
const isUsCc = (cc?: unknown) => String(cc || "").toUpperCase() === "US";
// Bedrag met symbool: VS "$1,234.50" en "-$12.50"; anders "€1.234,50" en "€-12,50".
const usAmt = (sym: string, n: unknown, cc?: unknown) => {
  const v = Number(n) || 0;
  const [i, d] = Math.abs(v).toFixed(2).split(".");
  const neg = v < 0 && Number(Math.abs(v).toFixed(2)) !== 0;
  if (isUsCc(cc)) return (neg ? "-" : "") + (sym || "") + i.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "." + d;
  return (sym || "") + (neg ? "-" : "") + i.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "," + d;
};
// Kloktijd "14:30" (of "9:00", "14:30:00") -> VS "2:30 PM"; 12:00 = "12:00 PM",
// 00:00 en 24:00 = "12:00 AM". Buiten de VS, of als het geen kale kloktijd is,
// ongewijzigd terug, zodat dubbel opmaken niets kapotmaakt.
const usTime = (hm: unknown, cc?: unknown) => {
  const s = hm == null ? "" : String(hm);
  if (!isUsCc(cc)) return s;
  const m = /^\s*(\d{1,2})[:.](\d{2})(?::\d{2})?\s*$/.exec(s);
  if (!m) return s;
  const h = Number(m[1]);
  if (h > 24 || Number(m[2]) > 59) return s;
  return `${h % 12 || 12}:${m[2]} ${h >= 12 && h < 24 ? "PM" : "AM"}`;
};
// Kloktijden IN een tekst ("10:00 - 17:30", "om 9:00") -> VS 12-uurs; alleen
// losse HH:MM die nog niet door AM/PM gevolgd worden. Anders ongewijzigd.
const usTimesIn = (text: unknown, cc?: unknown) => {
  const s = text == null ? "" : String(text);
  if (!isUsCc(cc)) return s;
  return s.replace(/(^|[^\d:.,/])([01]?\d|2[0-4]):([0-5]\d)(?![\d:]|\s?[AaPp]\.?\s?[Mm]\b)/g,
    (_all: string, pre: string, h: string, mm: string) => pre + usTime(`${h}:${mm}`, cc));
};
// Locale voor toLocale*String en Intl.DateTimeFormat: VS nl-NL / es-US / en-US,
// anders nl-NL / es-ES / en-GB.
const usDateLoc = (lang: string, cc?: unknown) => isUsCc(cc)
  ? (lang === "nl" ? "nl-NL" : lang === "es" ? "es-US" : "en-US")
  : (lang === "nl" ? "nl-NL" : lang === "es" ? "es-ES" : "en-GB");
// Kale datum "2026-11-19" -> VS "11/19/2026". Buiten de VS ongewijzigd terug:
// daar tonen de pushmeldingen al de ISO-datum, en dat blijft zo.
const usNumDate = (ymd: unknown, cc?: unknown) => {
  const s = ymd == null ? "" : String(ymd);
  if (!isUsCc(cc)) return s;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${Number(m[2])}/${Number(m[3])}/${m[1]}` : s;
};

function tzOffsetMs(at: Date, tz: string) {
  try {
    const p: Record<string, string> = {};
    for (const part of new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(at)) p[part.type] = part.value;
    const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
    return asUtc - at.getTime();
  } catch { return 0; } // onbekende zone: liever de oude UTC-aanname dan crashen
}

function localToUtc(dateStr: string, timeStr: string, tz: string) {
  const naive = new Date(`${dateStr}T${timeStr}:00Z`);
  if (isNaN(naive.getTime())) return null;
  // Twee rondes, gelijk aan src/shared.jsx en send-reminders: met één ronde lag
  // 01:00-02:00 op de wisselnacht van de zomertijd een uur verkeerd.
  const guess = new Date(naive.getTime() - tzOffsetMs(naive, tz));
  return new Date(naive.getTime() - tzOffsetMs(guess, tz));
}

// Tekst die Postgres niet kan opslaan (U+0000 en losse surrogaathelften) gaat
// eruit, in de HELE aanvraag, vóór elke controle (25-11-2026). Anders faalde
// pas een insert ná de klantenstop (stap 10d), en die bereikt alleen een
// bestaande klant: een 500 zonder boeking en zonder mail tegenover een 403
// voor een nieuwe boeker, dus een stil "ja, dit adres is klant". Ook los van
// de klantenstop gaf zo'n teken gewoon een 500.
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
// Inkorten zonder een emoji doormidden te knippen: een losse eerste helft aan
// het eind kan Postgres ook niet opslaan.
const kap = (s: string, n: number) => s.slice(0, n).replace(/[\ud800-\udbff]$/, "");

// Simple in-memory rate limiter per IP. Resets when function cold-starts but
// adequate for abuse mitigation combined with Supabase's own request limits.
const RATE_LIMIT: Map<string, { count: number; resetAt: number }> = new Map();
const RATE_WINDOW_MS = 60_000; // 1 minute
const RATE_MAX = 5;            // max 5 bookings per IP per minute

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

// IP van de bezoeker voor de rate limit. Eerst de headers die de gateway zelf
// zet (cf-connecting-ip, x-real-ip); pas daarna het eerste x-forwarded-for-veld,
// dat een bezoeker zelf kan meesturen. Bewust geen "meest rechtse hop"-gok: die
// kan alle bezoekers in één emmer stoppen. Zelfde helper in de andere publieke
// functies (cancel-, reschedule-appointment, waitlist-notify, request-review-link).
function clientIp(req: Request): string {
  const h = req.headers;
  const ip = h.get("cf-connecting-ip") || h.get("x-real-ip") || (h.get("x-forwarded-for") || "").split(",")[0];
  return String(ip || "").trim() || "unknown";
}

// Vensters die een BESTAANDE afspraak in de agenda bezet. Een teamboeking
// (service_breakdown met stylisten) bezet per stylist alleen haar eigen deel:
// starttijd + offset_min, de duur van dat deel plus de pauze. Werd hiervoor de
// hele afspraak op de eerste stylist gelegd, dan was het deel van de tweede
// stylist onzichtbaar en kon zij dubbel geboekt worden (en was de eerste te
// lang bezet). Zonder stylisten in de breakdown: de hele afspraak op staff_id,
// het oude gedrag. Zelfde regel als get_booked_slots(_range) in de database.
function vensterVanBestaande(e: any, breakMin: number): { staffId: string | null; start: number; end: number }[] {
  const start = toMinutes(String(e.time || "00:00"));
  const total = parseInt(e.service_duration);
  const parts = Array.isArray(e.service_breakdown) ? e.service_breakdown.filter((p: any) => p && typeof p === "object") : [];
  if (!parts.some((p: any) => UUID_RE_SLOT.test(String(p.staff_id || "")))) {
    return [{ staffId: e.staff_id || null, start, end: start + (total || 60) + breakMin }];
  }
  // Zelfde regels als get_booked_slots_range: een deel zonder eigen stylist hoort
  // bij de toewijzing per dienst (staff_assignments) en anders bij de primaire
  // stylist; eindigen de delen vóór service_duration (alleen de duur aangepast),
  // dan loopt het laatste deel door tot het einde van de afspraak.
  const sa = e.staff_assignments && typeof e.staff_assignments === "object" ? e.staff_assignments : {};
  const rows = parts.map((p: any) => {
    const offRaw = Math.round(parseFloat(p.offset_min));
    const durRaw = Math.round(parseFloat(p.duration));
    const own = UUID_RE_SLOT.test(String(p.staff_id || "")) ? p.staff_id : null;
    const viaSa = UUID_RE_SLOT.test(String(sa[p.service_id] || "")) ? sa[p.service_id] : null;
    return { staffId: own || viaSa || e.staff_id || null, off: Number.isFinite(offRaw) ? offRaw : 0, dur: Number.isFinite(durRaw) ? durRaw : total };
  });
  const span = Math.max(...rows.map((r: any) => r.off + (r.dur || 0)));
  return rows.map((r: any) => {
    const dur = Number.isFinite(total) && r.off + (r.dur || 0) === span && span < total ? total - r.off : r.dur;
    const s = start + r.off;
    return { staffId: r.staffId, start: s, end: s + (dur || 60) + breakMin };
  });
}
const UUID_RE_SLOT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Kassaverkoop (geen afspraak): bezet nooit een tijdslot. Oude rijen missen de
// is_sale-vlag, vandaar ook de structurele herkenning.
const isVerkoopRij = (e: any) =>
  e?.is_sale === true ||
  (!e?.service_id && (parseInt(e?.service_duration) || 0) === 0 && Array.isArray(e?.products) && e.products.length > 0);

serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return err(405, "method_not_allowed", origin);

  // Rate limit per IP
  const ip = clientIp(req);
  if (!rateLimit(ip)) return err(429, "rate_limited", origin);

  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return err(400, "invalid_json", origin);
  }
  payload = schoon(payload);

  const {
    salon_slug,
    service_ids,
    variant_ids,            // { [service_id]: variant_id }
    variant_qtys,           // { [variant_id]: quantity } — per_unit variants only
    extra_ids,              // { [service_id]: [extra_id] }
    extra_qtys,             // { [extra_id]: quantity } — per_unit extras only
    staff_ids_per_service,  // { [service_id]: staff_id | null }
    product_ids,            // { [product_id]: quantity } — retail products (Professional)
    discount_code,
    date,
    time,
    client,                 // { firstName, lastName, email, phone, allergies }
    payment_method,
    location_id,
    policy_agreed,
    lang,
  } = payload || {};

  // ---------- 0. Input shape validation ----------
  if (!salon_slug || typeof salon_slug !== "string") return err(400, "missing_salon_slug", origin);
  if (!Array.isArray(service_ids) || service_ids.length === 0) return err(400, "missing_services", origin);
  if (service_ids.length > 10) return err(400, "too_many_services", origin);
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return err(400, "invalid_date", origin);
  if (typeof time !== "string" || !/^\d{2}:\d{2}$/.test(time)) return err(400, "invalid_time", origin);
  // Een datum die niet bestaat (2026-02-30) gaf pas bij de eerste datumquery
  // een 500; nu meteen een nette weigering.
  {
    const echt = new Date(date + "T00:00:00Z");
    if (isNaN(echt.getTime()) || echt.toISOString().slice(0, 10) !== date) return err(400, "invalid_date", origin);
  }

  // ---------- 0b. Id's: alleen een uuid zoals de database hem schrijft ----------
  // (25-11-2026) De boekingspagina stuurt id's altijd zo (kleine letters, met
  // streepjes). Een lijstje [id], een id in hoofdletters of zonder streepjes
  // kwam door de controles (PostgREST en Postgres lezen ze als hetzelfde id)
  // maar niet door de vergelijkingen in JS: dubbel geboekte stylist, verkeerde
  // prijs, of een insert die pas ná de klantenstop faalde (alleen bij een
  // bestaande klant: een stil "ja, klant"). Daarom hier, vooraan, voor iedereen
  // gelijk.
  const IS_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const isId = (v: unknown) => typeof v === "string" && IS_ID.test(v);
  const leegOfId = (v: unknown) => v == null || v === "" || isId(v);
  const kaartOk = (m: unknown, waarde: (v: unknown) => boolean) =>
    m == null || (typeof m === "object" && !Array.isArray(m) &&
      Object.entries(m as Record<string, unknown>).every(([k, v]) => isId(k) && waarde(v)));
  const getal = (v: unknown) => v == null || ((typeof v === "number" || typeof v === "string") && String(v).length <= 6);
  if (!service_ids.every(isId)) return err(400, "invalid_service", origin);
  if (!kaartOk(variant_ids, leegOfId) || !kaartOk(variant_qtys, getal)) return err(400, "invalid_variant", origin);
  if (!kaartOk(extra_ids, (v) => v == null || (Array.isArray(v) && v.length <= 20 && v.every(isId))) || !kaartOk(extra_qtys, getal)) return err(400, "invalid_extra", origin);
  if (!kaartOk(staff_ids_per_service, leegOfId)) return err(400, "invalid_staff", origin);
  // (26-11-2026) Een stylist onder een dienst die niet in deze boeking zit, telt
  // verderop nergens mee behalve in de klantenstop per medewerker (en in
  // staffIdsFlat). Daarom hier al weigeren, voor iedereen gelijk en vóór elke
  // databaseronde. De boekingspagina stuurt alleen sleutels uit service_ids.
  if (staff_ids_per_service != null && Object.keys(staff_ids_per_service).some((k) => !service_ids.includes(k))) return err(400, "invalid_staff", origin);
  if (!kaartOk(product_ids, getal)) return err(400, "invalid_product", origin);
  if (!leegOfId(location_id)) return err(400, "invalid_location", origin);
  if (!client || typeof client !== "object") return err(400, "missing_client", origin);
  const email = String(client.email || "").trim().toLowerCase();
  const firstName = kap(String(client.firstName || "").trim(), 80).trim();
  const lastName = kap(String(client.lastName || "").trim(), 80).trim();
  const phone = kap(String(client.phone || "").trim(), 40).trim() || null;
  // Een ingevuld nummer heeft minstens 6 cijfers (zelfde regel als de
  // boekingspagina); "x" of "-" is geen telefoonnummer. Leeg blijft toegestaan
  // zolang de salon het niet verplicht (phone_required, verderop).
  if (phone && (phone.match(/[0-9]/g) || []).length < 6) return err(400, "invalid_phone", origin);
  const allergies = kap(String(client.allergies || "").trim(), 500).trim() || null;
  // Verjaardag (optioneel veld op de boekingspagina, alleen als de salon het
  // aanzet). Strikt jjjj-mm-dd en een plausibel jaar; anders stil negeren —
  // een rare datum mag nooit de boeking zelf blokkeren.
  const birthday = (() => {
    const b = String(client.birthday || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b)) return null;
    const y = parseInt(b.slice(0, 4), 10);
    if (y < 1900 || y > new Date().getUTCFullYear()) return null;
    // Ook een bestaande dag: "2026-02-31" kwam door de regex en liet daarna de
    // clients-insert falen (alleen bij een nieuwe klantrij, dus alleen bij
    // bestaande klanten onder de klantenstop: een stil "ja, klant").
    const echt = new Date(b + "T00:00:00Z");
    if (isNaN(echt.getTime()) || echt.toISOString().slice(0, 10) !== b) return null;
    return b;
  })();
  // Hoogstens 254 tekens (de grens voor een e-mailadres). Een veel langer adres
  // past niet in de index op clients/appointments, en die insert komt pas na
  // de klantenstop: alleen een bestaande klant liep daarop vast.
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err(400, "invalid_email", origin);
  if (!firstName || !lastName) return err(400, "missing_name", origin);
  // Botval: het veld `website` staat op de boekingspagina buiten beeld en heeft
  // autocomplete uit, dus een echte klant kan het niet invullen. Formulierbots
  // vullen elk veld dat ze vinden. De client stuurde het al mee, maar de server
  // keek er nooit naar — daardoor deed de val niets. Bewust een generieke fout
  // zonder uitleg, zodat een bot niet leert welk veld hem verraadt.
  if (String(client.website || "").trim()) return err(400, "invalid_request", origin);

  // ---------- 1. Look up salon ----------
  const { data: salon, error: salonErr } = await supabase
    .from("profiles")
    .select("id, business_name, email, salon_email, owner_name, business_hours, day_overrides, min_advance_hours, max_advance_days, break_minutes, phone_required, discount_codes, booking_policy, account_type, accent_color, logo_url, address, kvk_number, btw_id, btw_rate, iban, iban_holder, payment_link, prepay_enabled, prepay_term_hours, country_code, timezone, salon_lang, plan, staff_view_revenue, staff_view_client_contact, auto_block_no_show_threshold, cancel_deadline_hours, deactivated_at, new_clients_paused")
    .eq("slug", salon_slug)
    .maybeSingle();
  if (salonErr || !salon) return err(404, "salon_not_found", origin);
  // Gedeactiveerde salon (23-10-2026): geen nieuwe boekingen, vóór alle
  // verdere validatie zodat er ook geen slot, mail, sms of push volgt.
  if (salon.deactivated_at) return err(403, "salon_deactivated", origin);
  if (salon.phone_required && !phone) return err(400, "phone_required", origin);
  // Only require explicit policy agreement when the salon actually has a
  // booking policy to agree to. New salons have none, so the client UI shows
  // no checkbox — enforcing it unconditionally here would reject every booking.
  if (salon.booking_policy && !policy_agreed) return err(400, "policy_not_agreed", origin);

  // ---------- 2. Validate services belong to this salon ----------
  // visible=true is hier geen weergave-detail maar de echte grens: de
  // boekingspagina toont een verborgen dienst ("on hold") niet, maar iemand kan
  // een service_id rechtstreeks POSTen. Zo'n boeking hoort te stranden, anders
  // krijgt de salon alsnog afspraken voor iets wat ze niet aanbiedt. Het filter
  // staat in de query, dus een verborgen dienst valt vanzelf in de
  // lengte-controle hieronder en geeft "invalid_service".
  const { data: services, error: svcErr } = await supabase
    .from("services")
    .select("id, name_nl, name_en, name_es, price, duration, owner_id")
    .in("id", service_ids)
    .eq("owner_id", salon.id)
    .eq("visible", true)
    // Prijs op aanvraag (27-12-2026): staat op de pagina met een contactknop,
    // maar is niet online te boeken. Zelfde weigering als een verborgen dienst.
    .eq("price_on_request", false);
  if (svcErr) return err(500, "db_error_services", origin);
  if (!services || services.length !== service_ids.length) return err(400, "invalid_service", origin);

  // Order services by request order for consistent naming
  const servicesOrdered = service_ids.map((sid: string) => services.find((s) => s.id === sid)!);

  // ---------- 3. Validate variants ----------
  const variantIdsFlat: string[] = Object.values(variant_ids || {}).filter(Boolean) as string[];
  let variantsById: Record<string, any> = {};
  if (variantIdsFlat.length > 0) {
    const { data: variants, error: vErr } = await supabase
      .from("service_variants")
      .select("id, service_id, name_nl, name_en, name_es, price, duration, per_unit, max_quantity")
      .in("id", variantIdsFlat);
    if (vErr) return err(500, "db_error_variants", origin);
    if (!variants || variants.length !== variantIdsFlat.length) return err(400, "invalid_variant", origin);
    for (const v of variants) {
      // variant must belong to one of the services in this booking
      if (!service_ids.includes(v.service_id)) return err(400, "variant_service_mismatch", origin);
      variantsById[v.id] = v;
    }
    // ...en precies bij de dienst waaronder hij gekozen is: anders rekent een
    // geknutseld verzoek de goedkope variant van dienst B af onder dienst A.
    for (const [sid, vid] of Object.entries(variant_ids || {})) {
      if (vid && variantsById[vid as string]?.service_id !== sid) return err(400, "variant_service_mismatch", origin);
    }
  }
  // Heeft een dienst varianten, dan is er één nodig (de boekingspagina dwingt
  // dat al af in stap 1); zonder variant zou de basisprijs van de dienst gelden.
  {
    const { data: svcVariants, error: svErr } = await supabase
      .from("service_variants")
      .select("service_id")
      .in("service_id", service_ids);
    if (svErr) return err(500, "db_error_variants", origin);
    const metVarianten = new Set((svcVariants || []).map((r: any) => r.service_id));
    for (const sid of service_ids) {
      if (metVarianten.has(sid) && !variant_ids?.[sid]) return err(400, "variant_required", origin);
    }
  }

  // ---------- 4. Validate extras ----------
  const extraIdsFlat: string[] = Object.values(extra_ids || {}).flat().filter(Boolean) as string[];
  let extrasById: Record<string, any> = {};
  if (extraIdsFlat.length > 0) {
    const { data: extras, error: eErr } = await supabase
      .from("service_extras")
      .select("id, service_id, name_nl, name_en, name_es, price, duration, per_unit, max_quantity")
      .in("id", extraIdsFlat);
    if (eErr) return err(500, "db_error_extras", origin);
    if (!extras || extras.length !== extraIdsFlat.length) return err(400, "invalid_extra", origin);
    for (const e of extras) {
      if (!service_ids.includes(e.service_id)) return err(400, "extra_service_mismatch", origin);
      extrasById[e.id] = e;
    }
    // Ook een extra hoort bij de dienst waaronder hij is meegestuurd.
    for (const [sid, eids] of Object.entries(extra_ids || {})) {
      for (const eid of (Array.isArray(eids) ? eids : [])) {
        if (eid && extrasById[eid as string]?.service_id !== sid) return err(400, "extra_service_mismatch", origin);
      }
    }
  }

  // ---------- 4b. Validate retail products (Professional plan) ----------
  const productSel: Record<string, number> = {};
  let productsById: Record<string, any> = {};
  const prodIds = Object.keys(product_ids || {}).filter((k) => (parseInt((product_ids as Record<string, unknown>)[k] as string) || 0) > 0);
  if (prodIds.length > 0) {
    // Products are a Professional feature; a Starter salon's page never
    // offers them, so receiving them here means a forged request.
    if (salon.plan !== "professional") return err(400, "products_not_available", origin);
    if (prodIds.length > 20) return err(400, "too_many_products", origin);
    // visible_online=false betekent "alleen aan de kassa verkopen": de publieke
    // boekingspagina toont zo'n product niet, dus als het hier toch binnenkomt
    // is de request geknutseld — zelfde weigering als een onbekend/inactief
    // product. De kassa raakt dit pad niet (die boekt via directe inserts in
    // het dashboard, niet via deze functie) en blijft dus gewoon verkopen.
    const { data: prods, error: pErr } = await supabase
      .from("products")
      .select("id, owner_id, name_nl, name_en, name_es, price, active, stock")
      .in("id", prodIds)
      .eq("owner_id", salon.id)
      .eq("active", true)
      .eq("visible_online", true);
    if (pErr) return err(500, "db_error_products", origin);
    if (!prods || prods.length !== prodIds.length) return err(400, "invalid_product", origin);
    for (const p of prods) productsById[p.id] = p;
    for (const pid of prodIds) productSel[pid] = Math.max(1, Math.min(20, parseInt((product_ids as Record<string, unknown>)[pid] as string) || 1));
  }

  // ---------- 5. Validate staff (if provided) ----------
  // Dedupe: the same stylist can legitimately be picked for multiple services
  // in ONE booking (e.g. Lady does both nails and toes). Without dedupe the
  // length check below rejects the booking because a `SELECT ... IN (id, id)`
  // returns one row, not two.
  const staffIdsFlat: string[] = Array.from(new Set(
    Object.values(staff_ids_per_service || {}).filter(Boolean) as string[]
  ));

  // Team accounts with 2+ eligible staff require an explicit stylist per
  // service — otherwise the booking floats without attribution and never
  // shows up in a per-staff agenda filter. The client UI enforces this too;
  // this is the trust-nothing server-side backstop.
  if (salon.account_type === "team") {
    const { count: staffCount } = await supabase
      .from("staff_members")
      .select("*", { count: "exact", head: true })
      .eq("owner_id", salon.id)
      .eq("active", true);
    if ((staffCount || 0) > 1) {
      for (const sid of service_ids) {
        if (!staff_ids_per_service?.[sid]) return err(400, "staff_required", origin);
      }
    }
  }

  let staffById: Record<string, any> = {};
  if (staffIdsFlat.length > 0) {
    const { data: staff, error: stErr } = await supabase
      .from("staff_members")
      // new_clients_mode: klantenstop per medewerker (10c/10d, 26-11-2026).
      // Alleen actieve teamleden: een gedeactiveerde stylist hoort niet online
      // geboekt te worden (en heeft geen geldige klantenstop-keuze meer).
      .select("id, name, email, owner_id, iban, iban_holder, payment_link, new_clients_mode")
      .in("id", staffIdsFlat)
      .eq("owner_id", salon.id)
      .eq("active", true);
    if (stErr) return err(500, "db_error_staff", origin);
    if (!staff || staff.length !== staffIdsFlat.length) return err(400, "invalid_staff", origin);
    for (const s of staff) staffById[s.id] = s;

    // Validate each staff is assigned to the service they're picked for
    const { data: staffSvc, error: ssErr } = await supabase
      .from("staff_services")
      .select("staff_id, service_id")
      .in("staff_id", staffIdsFlat);
    if (ssErr) return err(500, "db_error_staff_services", origin);
    const assigned = new Set(staffSvc?.map((r) => `${r.staff_id}:${r.service_id}`) || []);
    for (const [sid, stid] of Object.entries(staff_ids_per_service || {})) {
      if (stid && !assigned.has(`${stid}:${sid}`)) {
        // If no staff_services rows exist for that staff, assume they do all services (legacy behavior)
        const anyRows = staffSvc?.some((r) => r.staff_id === stid);
        if (anyRows) return err(400, "staff_not_assigned", origin);
      }
    }

    // Extra's kunnen per medewerker uitstaan (staff_extra_exclusions:
    // rij = "voert deze extra NIET uit"). De publieke pagina filtert dit al,
    // maar dit is de trust-nothing-grens: een geknutseld verzoek dat een
    // uitgesloten combinatie boekt, wordt hier geweigerd.
    if (extraIdsFlat.length > 0) {
      const { data: exclRows, error: exclErr } = await supabase
        .from("staff_extra_exclusions")
        .select("staff_id, extra_id")
        .in("staff_id", staffIdsFlat);
      if (exclErr) return err(500, "db_error_staff_extras", origin);
      const excluded = new Set((exclRows || []).map((r) => `${r.staff_id}:${r.extra_id}`));
      if (excluded.size > 0) {
        for (const [sid, stid] of Object.entries(staff_ids_per_service || {})) {
          if (!stid) continue;
          for (const eid of ((extra_ids as Record<string, string[]>)?.[sid] || [])) {
            if (excluded.has(`${stid}:${eid}`)) return err(400, "staff_extra_excluded", origin);
          }
        }
      }
    }
  }

  // ---------- 5c. Per-medewerker prijzen ----------
  // Een salon kan per medewerker een afwijkende prijs zetten voor dezelfde
  // dienst (staff_service_prices; variant_id NULL = prijs op de dienst).
  // Geen rij = standaardprijs. "Geen voorkeur" (geen medewerker) rekent
  // altijd de standaardprijs.
  const priceOverrides: Record<string, number> = {};
  if (staffIdsFlat.length > 0) {
    const { data: spRows, error: spErr } = await supabase
      .from("staff_service_prices")
      .select("staff_id, service_id, variant_id, price")
      .in("staff_id", staffIdsFlat)
      .in("service_id", service_ids);
    if (spErr) return err(500, "db_error_staff_prices", origin);
    for (const r of spRows || []) {
      const p = parseFloat(r.price);
      if (Number.isFinite(p)) priceOverrides[`${r.staff_id}:${r.service_id}:${r.variant_id || ""}`] = p;
    }
  }

  // ---------- 6. Recalculate price + duration server-side ----------
  let totalPrice = 0;
  let totalDuration = 0;
  const serviceNameParts: string[] = [];
  // Per-service breakdown so a staff-filtered agenda can render each
  // stylist's own sub-slot at the correct start time inside a combined
  // booking. Duration + offset_min mean a downstream reader doesn't need
  // to reconstruct the math from the service list.
  const serviceBreakdown: any[] = [];
  let runningOffset = 0;

  // Per-unit extras (e.g. "broken nail x3"): clamp the client-sent quantity to
  // [1, max_quantity]. Non-per-unit extras are always quantity 1.
  const extraQty = (e: any) => e.per_unit ? Math.max(1, Math.min(parseInt(extra_qtys?.[e.id]) || 1, e.max_quantity || 10)) : 1;
  const variantQty = (v: any) => v && v.per_unit ? Math.max(1, Math.min(parseInt(variant_qtys?.[v.id]) || 1, v.max_quantity || 10)) : 1;
  // Language-aware name pick for agenda/email labels: Spanish → name_es
  // (fall back to EN then NL); English → name_en (fall back NL); else NL.
  const nmIn = (o: any, l: unknown) => l === "es" ? (o.name_es || o.name_en || o.name_nl) : (l === "nl" ? o.name_nl : (o.name_en || o.name_nl));
  const nmOf = (o: any) => nmIn(o, lang);
  // De eigenaar leest haar melding (mail + push) in de taal van de SALON, niet
  // in die van de klant (zelfde regel als owner_lang verderop). De opgeslagen
  // service_name en alle klantmails blijven in de klanttaal.
  // Sinds 12-11-2026 kiest de salon die taal zelf (profiles.salon_lang, bij het
  // aanmelden en in Instellingen); zonder keuze geldt nog de landregel.
  const ownSalonLang = String(salon.salon_lang || "");
  const ownerLang = ["nl", "en", "es"].includes(ownSalonLang) ? ownSalonLang
    : (["NL", "BE", "AW", "CW", "BQ", "SX"].includes(salon.country_code || "NL") ? "nl" : "en");
  const nmSalon = (o: any) => nmIn(o, ownerLang);
  const ownerNameParts: string[] = [];

  for (const svc of servicesOrdered) {
    const variantId = variant_ids?.[svc.id];
    const svcExtras = (extra_ids?.[svc.id] || []).map((eid: string) => extrasById[eid]).filter(Boolean);
    const variant = variantId ? variantsById[variantId] : null;
    const staffId = staff_ids_per_service?.[svc.id];
    // Prijs: eerst de eventuele per-medewerker-prijs (variant-specifiek gaat
    // vóór dienst-breed), anders de standaard variant-/dienstprijs.
    const unitPrice = variant
      ? (staffId && priceOverrides[`${staffId}:${svc.id}:${variant.id}`] !== undefined
          ? priceOverrides[`${staffId}:${svc.id}:${variant.id}`]
          : parseFloat(variant.price))
      : (staffId && priceOverrides[`${staffId}:${svc.id}:`] !== undefined
          ? priceOverrides[`${staffId}:${svc.id}:`]
          : parseFloat(svc.price));
    const price = variant ? unitPrice * variantQty(variant) : unitPrice;
    // Extras can carry their own time (removal / intricate design = +30 min);
    // per-unit extras count × quantity. No duration set = 0, old behaviour.
    const extrasDur = svcExtras.reduce((s: number, e: any) => s + (parseInt(e.duration) || 0) * extraQty(e), 0);
    const duration = (variant ? parseInt(variant.duration) : parseInt(svc.duration)) + extrasDur;
    const extrasPrice = svcExtras.reduce((s: number, e: any) => s + parseFloat(e.price || 0) * extraQty(e), 0);
    totalPrice += price + extrasPrice;
    totalDuration += duration;

    // Build display name
    let label = nmOf(svc);
    if (variant) label += " — " + nmOf(variant) + (variant.per_unit && variantQty(variant) > 1 ? ` ×${variantQty(variant)}` : "");
    if (staffId && staffById[staffId]) label += ` (${staffById[staffId].name})`;
    if (svcExtras.length > 0) {
      label += " + " + svcExtras.map((e: any) => {
        const nm = nmOf(e);
        const q = extraQty(e);
        return q > 1 ? `${nm} ×${q}` : nm;
      }).join(", ");
    }
    serviceNameParts.push(label);
    {
      let ol = nmSalon(svc);
      if (variant) ol += " — " + nmSalon(variant) + (variant.per_unit && variantQty(variant) > 1 ? ` ×${variantQty(variant)}` : "");
      if (staffId && staffById[staffId]) ol += ` (${staffById[staffId].name})`;
      if (svcExtras.length > 0) {
        ol += " + " + svcExtras.map((e: any) => { const q = extraQty(e); return q > 1 ? `${nmSalon(e)} ×${q}` : nmSalon(e); }).join(", ");
      }
      ownerNameParts.push(ol);
    }

    // Compact label for the agenda card: service name + variant + extras,
    // without the parenthetical staff name — the agenda already renders
    // that separately via the filter pill. Extras included since 30-09-2026
    // (Esther/TTNB: the mail showed "+ Gel x/Biab verlenging", the app not).
    let shortLabel = nmOf(svc);
    if (variant) shortLabel += " — " + nmOf(variant) + (variant.per_unit && variantQty(variant) > 1 ? ` ×${variantQty(variant)}` : "");
    if (svcExtras.length > 0) {
      shortLabel += " + " + svcExtras.map((e: any) => { const q = extraQty(e); return q > 1 ? `${nmOf(e)} ×${q}` : nmOf(e); }).join(", ");
    }
    serviceBreakdown.push({
      service_id: svc.id,
      staff_id: staffId || null,
      duration,
      offset_min: runningOffset,
      label: shortLabel,
      // Brutoprijs van dít deel (dienst/variant + extra's, vóór korting en
      // zonder producten). Zo kan een stylist die één deel van een gecombineerde
      // boeking doet haar eigen aandeel zien i.p.v. de hele boeking — zie
      // staffShareOf in shared.jsx, dat naar rato schaalt naar service_price.
      // Uitzondering: een AFGEBAKENDE code (bepaalde behandelingen of één
      // stylist) zet in stap 7 zijn korting op de delen waar hij op geldt, zodat
      // die schaal niet over de andere delen uitsmeert.
      price: Math.round((price + extrasPrice) * 100) / 100,
      // Sinds 28-11-2026: de gekozen optie en extra's als id's, zodat de
      // herinneringsmail (send-rebook-nudge) "Opnieuw boeken" met precies
      // dezelfde keuze kan openen. Alleen als ze er zijn.
      ...(variant ? { variant_id: variant.id, ...(variant.per_unit ? { variant_qty: variantQty(variant) } : {}) } : {}),
      ...(svcExtras.length > 0 ? { extras: svcExtras.map((e: any) => ({ id: e.id, qty: extraQty(e) })) } : {}),
    });
    runningOffset += duration;
  }

  // Retail products ride along with the booking: price added before the
  // discount (like everything else), names appended to the combined label,
  // and a structured record kept for invoices/analytics. No duration.
  const orderedProducts = Object.entries(productSel).map(([pid, qty]) => {
    const p = productsById[pid];
    return { id: pid, name: nmOf(p), price: parseFloat(p.price) || 0, qty };
  });
  if (orderedProducts.length > 0) {
    totalPrice += orderedProducts.reduce((s, it) => s + it.price * it.qty, 0);
    serviceNameParts.push(...orderedProducts.map((it) => it.qty > 1 ? `${it.name} ×${it.qty}` : it.name));
    ownerNameParts.push(...orderedProducts.map((it) => {
      const nm = nmSalon(productsById[it.id]);
      return it.qty > 1 ? `${nm} ×${it.qty}` : nm;
    }));
  }

  // ---------- 7. Apply discount (if any) ----------
  // Twee bronnen, in deze volgorde:
  //   a. profiles.discount_codes — de codes die de eigenaar zelf aanmaakt. Die
  //      gelden voor iedereen en staan (alleen zij) ook in de publieke payload.
  //   b. birthday_discount_codes — de persoonlijke verjaardagscodes. Die staan
  //      bewust NIET in profiles: daar werden ze via de view public_salons aan
  //      iedere anonieme bezoeker uitgeleverd, waardoor een code als
  //      BDAY-ESTHER-15 door iedereen inwisselbaar was én het e-mailadres van
  //      die klant verklapte. Deze functie draait met de service_role en leest
  //      de tabel dus gewoon.
  // Draagt de gevonden code een e-mailadres, dan is hij persoonlijk en moet het
  // adres van de boeker exact matchen. Codes van de eigenaar hebben dat veld niet
  // en blijven voor iedereen geldig.
  let appliedDiscount: any = null;
  if (discount_code) {
    const code = String(discount_code).trim().toUpperCase();
    const salonCodes = Array.isArray(salon.discount_codes) ? salon.discount_codes : [];
    let match = salonCodes.find((c: any) => c.code?.toUpperCase() === code && c.active);
    if (!match) {
      // Geldigheid met een dag speling: de mail belooft "geldig deze maand" en
      // onze salons lopen tot 4 uur achter op UTC. Zonder die marge krijgt een
      // klant op Bonaire op de 31e om 20:01 lokale tijd te horen dat haar
      // verjaardagscode verlopen is, terwijl het daar nog gewoon die maand is.
      // De opruimpas in send-birthday-emails gooit de rij daarna alsnog weg.
      const graceFrom = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const { data: bday, error: bdErr } = await supabase
        .from("birthday_discount_codes")
        .select("code, client_email, discount_pct, expires_on, used_at, staff_id")
        .eq("owner_id", salon.id)
        .eq("code", code)
        .gte("expires_on", graceFrom)
        .maybeSingle();
      if (bdErr) return err(500, "db_error_discount", origin);
      // Eenmalig cadeau: is de code al bij een eerdere boeking gestempeld
      // (used_at gezet na de geslaagde insert, verderop), dan weigeren we hem
      // hier expliciet — een aparte foutcode zodat de klant "al gebruikt" te
      // zien krijgt in plaats van het misleidende "ongeldige code".
      if (bday?.used_at) return err(403, "discount_already_used", origin);
      if (bday) {
        match = {
          code: bday.code,
          amount: bday.discount_pct,
          type: "percent",
          active: true,
          source: "birthday",
          client_email: bday.client_email,
          // Stempelkaart per teamlid: de code hoort bij één stylist.
          staff_id: bday.staff_id || null,
        };
      }
    }
    if (!match) return err(400, "invalid_discount", origin);
    // Persoonlijke code? Dan alleen voor de eigenaar van dat adres. `email` is
    // hierboven al getrimd en lowercase gemaakt; de opgeslagen kant idem, maar we
    // normaliseren nog een keer voor oudere/handmatig ingevoerde waarden.
    const boundTo = String(match.client_email || "").trim().toLowerCase();
    if (boundTo && boundTo !== email) return err(403, "discount_not_yours", origin);
    const amt = parseFloat(match.amount) || 0;
    // Afbakening van een eigenaarcode (sinds 11-10-2026, voor seizoensacties als
    // "15% op deze vijf gezichtsbehandelingen, voor afspraken in nov–jan"):
    //   - valid_from / valid_until: de AFSPRAAKdatum (kalenderdatum in salontijd,
    //     dezelfde `date` als overal in deze functie), niet de boekdatum — de
    //     actie gaat over wanneer de behandeling plaatsvindt;
    //   - service_ids: korting alleen op die behandelingen; de rest van de
    //     boeking en producten blijven vol geprijsd.
    // Alle drie optioneel; een code zonder deze velden werkt precies als altijd.
    // Alleen een geldige YYYY-MM-DD telt: rommel in het veld mag een code niet
    // stilletjes ongeldig of juist onbeperkt maken door een rare stringvergelijking.
    const isDay = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
    if ((isDay(match.valid_from) && date < match.valid_from) || (isDay(match.valid_until) && date > match.valid_until)) {
      return err(403, "discount_not_valid_date", origin);
    }
    const svcIds: string[] = Array.isArray(match.service_ids)
      ? match.service_ids.filter((x: unknown) => typeof x === "string" && x)
      : [];
    if (match.staff_id || svcIds.length > 0) {
      // Beperkte code: de korting geldt alleen voor de delen die er recht op
      // hebben. Aan een stylist gebonden (stempelkaart per teamlid): alleen de
      // delen die zíj doet — anders spaart een klant bij Lady en verzilvert ze
      // bij Esther. Met service_ids: alleen die behandelingen. Delen daarbuiten
      // en producten blijven vol geprijsd; valt er niets onder, dan is de code
      // hier ongeldig, met een foutcode die zegt wáárom.
      const ofStaff = match.staff_id ? serviceBreakdown.filter((p) => p.staff_id === match.staff_id) : serviceBreakdown;
      if (ofStaff.length === 0) return err(403, "discount_staff_mismatch", origin);
      const eligibleParts = ofStaff.filter((p) => svcIds.length === 0 || svcIds.includes(p.service_id));
      const eligible = eligibleParts.reduce((s, p) => s + (Number(p.price) || 0), 0);
      if (eligible <= 0) return err(403, svcIds.length > 0 ? "discount_service_mismatch" : "discount_staff_mismatch", origin);
      // Vast bedrag hooguit tot het bedrag waar de korting op geldt — anders
      // zou €20 korting op een behandeling van €15 de rest van de boeking
      // afprijzen. Verjaardags-/stempelcodes zijn altijd een percentage.
      const off = match.type === "percent" ? eligible * amt / 100 : Math.min(amt, eligible);
      const beforeCents = Math.round(totalPrice * 100);
      totalPrice = Math.max(0, totalPrice - off);
      // De korting ook PER DEEL vastleggen (review 11-10-2026). Alleen het
      // totaal verlagen liet service_breakdown op brutoprijzen staan, en
      // partPricesOf (shared.jsx) smeert het verschil met service_price dan
      // naar rato over ÁLLE delen uit: bij "15% op de facial" + een manicure
      // zonder korting stonden agenda, omzet per stylist, facturen en "Afspraak
      // bewerken" allebei op €92,50 in plaats van €85 en €100. Met de korting
      // op de delen zelf tellen ze precies op tot service_price − producten,
      // de schaal van partPricesOf wordt 1, en elk deel houdt zijn echte
      // bedrag. Codes zonder afbakening raken alle delen gelijk en blijven
      // bruto + schaal, zoals altijd.
      // Rekenen in HELE CENTEN, vanaf wat de klant echt betaalt (het afgeronde
      // totaal vóór en ná de korting), niet vanaf round(off): bij een halve cent
      // ronden die twee verschillend af en kwam er een cent op een deel zónder
      // korting terecht (€45,01 i.p.v. €45,00, review 11-10). Naar rato over de
      // delen die eronder vallen en iets kosten; het restje gaat naar het
      // grootste daarvan, nooit naar een gratis deel.
      const restCents = beforeCents - Math.round(totalPrice * 100);
      const paying = eligibleParts.filter((p) => (Number(p.price) || 0) > 0);
      const grossCents = paying.map((p) => Math.round((Number(p.price) || 0) * 100));
      const eligibleCents = grossCents.reduce((s, c) => s + c, 0);
      if (paying.length > 0 && eligibleCents > 0) {
        let largest = 0;
        grossCents.forEach((c, i) => { if (c > grossCents[largest]) largest = i; });
        const shares = grossCents.map((c, i) => i === largest ? 0 : Math.min(c, Math.round(restCents * c / eligibleCents)));
        shares[largest] = Math.min(grossCents[largest], restCents - shares.reduce((s, v) => s + v, 0));
        const nets = grossCents.map((c, i) => Math.max(0, c - shares[i]));
        // Wordt de hele boeking gratis (100% of een vast bedrag dat alles
        // dekt), laat de delen dan bruto: partPricesOf schaalt ze dan zelf naar
        // nul. Alle delen op 0 schrijven gaf daar null en geen prijs per deel.
        const restOfBooking = serviceBreakdown.filter((p) => !paying.includes(p)).reduce((s, p) => s + (Number(p.price) || 0), 0);
        if (nets.some((n) => n > 0) || restOfBooking > 0) {
          paying.forEach((p, i) => { p.price = nets[i] / 100; });
        }
      }
    } else if (match.type === "percent") {
      totalPrice = Math.max(0, totalPrice * (1 - amt / 100));
    } else {
      totalPrice = Math.max(0, totalPrice - amt);
    }
    appliedDiscount = match;
  }

  // Round to 2 decimals
  totalPrice = Math.round(totalPrice * 100) / 100;

  // ---------- 8. Validate date/time is in future + within advance window ----------
  const now = new Date();
  // `date`/`time` zijn SALONTIJD, geen UTC. Werd het hier als UTC gelezen, dan
  // lag de afspraak voor een Bonaire-salon (UTC-4) vier uur te vroeg en sneuvelde
  // elk zelfde-dag-slot binnen vier uur op too_soon, zelfs met min_advance_hours
  // op 0. Omrekenen via de tijdzone van het land van de salon lost dat op en
  // houdt tegelijk rekening met de zomertijdwissel van de NL/BE-salons.
  const salonTz = tzFor(salon.country_code, salon.timezone);
  const apptStart = localToUtc(date, time, salonTz);
  if (!apptStart) return err(400, "invalid_datetime", origin);
  const minAdvanceMs = (salon.min_advance_hours || 0) * 60 * 60 * 1000;
  const maxAdvanceMs = (salon.max_advance_days || 60) * 24 * 60 * 60 * 1000;
  if (apptStart.getTime() < now.getTime() + minAdvanceMs) return err(400, "too_soon", origin);
  if (apptStart.getTime() > now.getTime() + maxAdvanceMs) return err(400, "too_far", origin);

  // ---------- 9. Validate business hours + day overrides ----------
  // De weekdag hoort bij de KALENDERDATUM die de klant koos, niet bij het
  // omgerekende UTC-moment: een Bonairiaanse zondagavond-afspraak van 22:00 is
  // in UTC al maandag, en dan zouden we de verkeerde openingstijden pakken.
  const dayOfWeek = new Date(`${date}T00:00:00Z`).getUTCDay();
  const override = salon.day_overrides?.[date];

  // Exception days (extra availability), merged from BOTH sources:
  // - staff_day_overrides rows with kind='exception' (the current model —
  //   many per date, block_time_start/end double as open/close, staff_id
  //   NULL = salon-wide)
  // - the legacy profiles.day_overrides JSON entry (one per date)
  const { data: excRows, error: excErr } = await supabase
    .from("staff_day_overrides")
    .select("staff_id, block_time_start, block_time_end")
    .eq("owner_id", salon.id)
    .eq("date", date)
    .eq("kind", "exception");
  if (excErr) return err(500, "db_error_exceptions", origin);
  const exceptions: { staff_id: string | null; open: string; close: string }[] =
    (excRows || [])
      .filter((r: any) => r.block_time_start && r.block_time_end)
      .map((r: any) => ({ staff_id: r.staff_id || null, open: r.block_time_start, close: r.block_time_end }));
  if (override?.type === "exception" && override.open && override.close) {
    exceptions.push({ staff_id: override.staff_id || null, open: override.open, close: override.close });
  }
  const exceptionsForStaff = (sid: string) => exceptions.filter(e => !e.staff_id || e.staff_id === sid);
  if (override?.type === "blocked") {
    // Een blokkade met staff_id geldt alleen voor DIE medewerker (de "Voor
    // wie?"-keuze in Instellingen). De boekingspagina biedt collega's op zo'n
    // dag gewoon aan; zonder deze check weigerde de server die boekingen
    // alsnog salon-breed. Geen medewerker gekozen ("geen voorkeur") telt als
    // niet-geraakt: de pagina toont het slot dan alleen als een collega vrij
    // is, precies zoals de uitzonderingen-tak hierboven dat al deed.
    const blokkadeRaaktDezeBoeking = !override.staff_id || staffIdsFlat.includes(override.staff_id);
    if (blokkadeRaaktDezeBoeking) {
      if (override.block_time_start && override.block_time_end) {
        // time-slot block
        const blockStart = toMinutes(override.block_time_start);
        const blockEnd = toMinutes(override.block_time_end);
        const apptMinutes = toMinutes(time);
        const apptEnd = apptMinutes + totalDuration;
        if (apptMinutes < blockEnd && apptEnd > blockStart) return err(400, "slot_blocked", origin);
      } else {
        return err(400, "day_blocked", origin);
      }
    }
  }

  // Staff-scoped exceptions only widen hours for that specific stylist —
  // the salon-wide bounds stay closed unless every service in this booking
  // is going to that same staff. Otherwise use the weekday's business_hours.
  const applyExceptionSalonWide = override?.type === "exception" && (
    !override.staff_id ||
    Object.values(staff_ids_per_service || {}).filter(Boolean).every((s: any) => s === override.staff_id)
  );
  let dayHours = applyExceptionSalonWide
    ? { open: override.open, close: override.close, closed: false }
    : salon.business_hours?.[dayOfWeek];

  // Team accounts: the "salon" is open whenever at least ONE stylist is open,
  // and the effective window is the union of every open stylist's hours for
  // that day. Mirrors ClientApp.getEffectiveHours so client and server agree
  // — otherwise a client sees Friday as bookable (because Lady works) while
  // the server rejects it based on the salon-level Friday=closed flag.
  if (!applyExceptionSalonWide && salon.account_type === "team") {
    const { data: allStaff } = await supabase
      .from("staff_members")
      .select("id, working_hours")
      .eq("owner_id", salon.id)
      .eq("active", true);
    const openWindows = (allStaff || [])
      .map((s: any) => s.working_hours?.[dayOfWeek])
      .filter((d: any) => d && !d.closed);
    if (openWindows.length > 0) {
      const fb = salon.business_hours?.[dayOfWeek] || {};
      const fbOpen = fb.open || "09:00";
      const fbClose = fb.close || "17:30";
      let open = "23:59", close = "00:00";
      for (const w of openWindows) {
        const o = w.open || fbOpen;
        const cl = w.close || fbClose;
        if (o < open) open = o;
        if (cl > close) close = cl;
      }
      dayHours = { closed: false, open, close };
    }
  }

  // Any exception window widens the salon-level day bounds — the per-staff
  // fit is enforced right below, so the outer bounds only need to contain
  // the union of everything that's open today.
  if (exceptions.length > 0) {
    let open = dayHours && !dayHours.closed ? dayHours.open : "23:59";
    let close = dayHours && !dayHours.closed ? dayHours.close : "00:00";
    for (const e of exceptions) {
      if (e.open < open) open = e.open;
      if (e.close > close) close = e.close;
    }
    dayHours = { closed: false, open, close };
  }

  if (!dayHours || dayHours.closed) return err(400, "closed", origin);
  const openMin = toMinutes(dayHours.open);
  const closeMin = toMinutes(dayHours.close);
  const apptStartMin = toMinutes(time);
  const apptEndMin = apptStartMin + totalDuration;
  if (apptStartMin < openMin || apptEndMin > closeMin) return err(400, "outside_hours", origin);
  // Midday break (middagpauze): optional break_start/break_end on the weekday
  // split the day into a morning and an afternoon segment. The WHOLE
  // appointment must fit inside one segment — same rule as the closing time,
  // applied per segment. Days without the keys behave exactly as before.
  // Note: exception windows and team-union hours never carry break keys, so
  // this only fires on the salon's own business_hours.
  if (dayHours.break_start && dayHours.break_end) {
    const breakStartMin = toMinutes(dayHours.break_start);
    const breakEndMin = toMinutes(dayHours.break_end);
    const fitsMorning = apptEndMin <= breakStartMin;
    const fitsAfternoon = apptStartMin >= breakEndMin;
    if (!fitsMorning && !fitsAfternoon) return err(400, "outside_hours", origin);
  }

  // Deelvensters per stylist. In een gecombineerde boeking doet elke stylist
  // ALLEEN haar eigen dienst(en), dus haar werktijden en blokkades horen tegen
  // dát deelvenster te worden getoetst — niet tegen de hele boeking.
  //
  // Waarom dit een echte bug was (TTNB, zaterdag 12-09-2026): Lady was
  // geblokkeerd 11:15-12:00; een klant boekte BIAB bij Esther (90 min) +
  // pedicure bij Lady (60 min) om 10:30, dus Esther 10:30-12:00 en Lady
  // 12:00-13:00 — Lady's blokkade raakt haar deel niet. De tijdkiezer bood
  // 10:30 dan ook terecht aan (die rekent al per deelvenster), maar de server
  // legde Lady's blokkade tegen het hele venster 10:30-13:00 en weigerde met
  // "medewerker niet beschikbaar". Pas vanaf 12:00 lukte het. Nu toetsen we
  // per deel, precies zoals de dubbelboekingscheck in stap 10 al deed.
  const vensterVoorStaff = (staffId: string | null) => {
    const eigen = serviceBreakdown.filter((p: any) => p.staff_id === staffId);
    // Geen eigen deel (kan niet voorkomen zolang staffIdsFlat uit de breakdown
    // komt): terugvallen op het hele venster is de veilige kant.
    if (eigen.length === 0) return [{ start: apptStartMin, end: apptEndMin }];
    return eigen.map((p: any) => ({
      start: apptStartMin + p.offset_min,
      end: apptStartMin + p.offset_min + p.duration,
    }));
  };

  // Also verify each picked stylist is personally open at the booked time. A
  // team salon can be "open" because one staff works while a DIFFERENT staff
  // (the one this booking picked) is off that weekday — booking her should
  // still fail. Exception windows REPLACE the weekly schedule for that date:
  // when a stylist has one or more (own or salon-wide), each of her own
  // sub-windows must fit inside one of them.
  if (salon.account_type === "team" && staffIdsFlat.length > 0) {
    const { data: pickedStaff } = await supabase
      .from("staff_members")
      .select("id, name, working_hours")
      .in("id", staffIdsFlat);
    for (const s of pickedStaff || []) {
      const eigenVensters = vensterVoorStaff(s.id);
      const exc = exceptionsForStaff(s.id);
      if (exc.length > 0) {
        const fits = eigenVensters.every(v => exc.some(e => v.start >= toMinutes(e.open) && v.end <= toMinutes(e.close)));
        if (!fits) return err(400, "staff_not_available", origin);
        continue;
      }
      const day = s.working_hours?.[dayOfWeek];
      if (!day || day.closed) return err(400, "staff_not_available", origin);
      const sOpen = toMinutes(day.open || dayHours.open);
      const sClose = toMinutes(day.close || dayHours.close);
      if (eigenVensters.some(v => v.start < sOpen || v.end > sClose)) return err(400, "staff_not_available", origin);
      // Eigen pauze van deze medewerker (06-12-2026). Alleen in haar
      // weekrooster; een uitzonderingsdag (hierboven) kent geen pauze. Zelfde
      // regel als staffCoversWindow in ClientApp.jsx.
      if (day.break_start && day.break_end) {
        const bs = toMinutes(day.break_start), be = toMinutes(day.break_end);
        if (be > bs && eigenVensters.some(v => v.start < be && v.end > bs)) return err(400, "staff_not_available", origin);
      }
    }
  }

  // ---------- 9b. Validate staff-specific blocks ----------
  // A stylist can mark themselves off (whole day) or block a time window even
  // when the salon is open. If any staff involved in this booking has a
  // matching block on this date, reject the booking.
  // Terugkerende blokkades ("elke zondag"): weekday-rijen gelden elke week op
  // die dag vanaf hun ankerdatum. De query haalt beide vormen op; de
  // ankercheck (date >= b.date) gebeurt hieronder in JS.
  const blokGeldtVandaag = (b: any) =>
    b.weekday == null ? b.date === date : (b.weekday === dayOfWeek && date >= b.date);
  if (staffIdsFlat.length > 0) {
    const { data: staffBlocksRaw, error: sbErr } = await supabase
      .from("staff_day_overrides")
      .select("staff_id, service_id, weekday, date, block_time_start, block_time_end")
      .in("staff_id", staffIdsFlat)
      .or(`date.eq.${date},weekday.eq.${dayOfWeek}`)
      // kind='exception' rows are EXTRA availability, not blocks — without
      // this filter every exception day would reject its own bookings.
      .eq("kind", "block");
    if (sbErr) return err(500, "db_error_staff_blocks", origin);
    const staffBlocks = (staffBlocksRaw || []).filter(blokGeldtVandaag);
    for (const b of staffBlocks || []) {
      if (b.service_id) {
        // Dienst-specifieke blokkade ("maandag geen brows voor Demi"): alleen
        // relevant als deze medewerker déze dienst in deze boeking doet, en
        // dan getoetst tegen het deelvenster van die dienst — andere diensten
        // van dezelfde medewerker gaan die dag gewoon door.
        const part = serviceBreakdown.find((p: any) => p.service_id === b.service_id && p.staff_id === b.staff_id);
        if (!part) continue;
        const ps = apptStartMin + part.offset_min;
        const pe = ps + part.duration;
        if (!b.block_time_start || !b.block_time_end) return err(400, "staff_service_day_blocked", origin);
        if (ps < toMinutes(b.block_time_end) && pe > toMinutes(b.block_time_start)) return err(400, "staff_service_day_blocked", origin);
        continue;
      }
      if (!b.block_time_start) return err(400, "staff_day_blocked", origin);
      const blockStart = toMinutes(b.block_time_start);
      const blockEnd = toMinutes(b.block_time_end);
      // Alleen het deel dat DEZE stylist zelf doet (zie vensterVoorStaff).
      if (vensterVoorStaff(b.staff_id).some(v => v.start < blockEnd && v.end > blockStart)) return err(400, "staff_time_blocked", origin);
    }
  }
  // Salon-wide time blocks live as staff_day_overrides rows with staff_id IS
  // NULL. Multiple rows per date are supported so the owner can carve out
  // several unavailable windows (e.g. 10-11 AND 14-15).
  const { data: salonBlocksRaw, error: sbErrAll } = await supabase
    .from("staff_day_overrides")
    .select("service_id, weekday, date, block_time_start, block_time_end")
    .is("staff_id", null)
    .eq("owner_id", salon.id)
    .or(`date.eq.${date},weekday.eq.${dayOfWeek}`)
    .eq("kind", "block");
  if (sbErrAll) return err(500, "db_error_salon_blocks", origin);
  const salonBlocks = (salonBlocksRaw || []).filter(blokGeldtVandaag);
  for (const b of salonBlocks || []) {
    if (b.service_id) {
      // Salonbrede dienst-blokkade (staff_id NULL + service_id): niemand
      // doet die dienst die dag/dat venster — de behandelkamer is bezet.
      const part = serviceBreakdown.find((p: any) => p.service_id === b.service_id);
      if (!part) continue;
      const ps = apptStartMin + part.offset_min;
      const pe = ps + part.duration;
      if (!b.block_time_start || !b.block_time_end) return err(400, "service_day_blocked", origin);
      if (ps < toMinutes(b.block_time_end) && pe > toMinutes(b.block_time_start)) return err(400, "service_day_blocked", origin);
      continue;
    }
    // Rij-gebaseerde hele-dag-salonblokkade (bestond eerst alleen als legacy
    // JSON; wekelijkse blokkades maken hem nu ook als rij aan): geen tijden
    // en geen dienst = de salon is die dag dicht.
    if (!b.block_time_start || !b.block_time_end) return err(400, "day_blocked", origin);
    const blockStart = toMinutes(b.block_time_start);
    const blockEnd = toMinutes(b.block_time_end);
    if (apptStartMin < blockEnd && apptEndMin > blockStart) return err(400, "slot_blocked", origin);
  }

  // ---------- 10. Slot conflict check ----------
  const breakMin = parseInt(salon.break_minutes || 0);
  // Kassaverkopen (is_sale) zijn geen afspraken en bezetten geen slot; oude
  // verkooprijen zonder vlag vallen er in JS uit (isVerkoopRij).
  const haalBestaande = () => supabase
    .from("appointments")
    .select("id, time, service_duration, staff_id, status, service_breakdown, staff_assignments, is_sale, service_id, products, created_at")
    .eq("owner_id", salon.id)
    .eq("date", date)
    .not("status", "in", '("cancelled","no_show")')
    .or("is_sale.is.null,is_sale.eq.false");
  const { data: existingAppts, error: exErr } = await haalBestaande();
  if (exErr) return err(500, "db_error_conflict_check", origin);

  // Per dienst toetsen, niet één keer voor de hele boeking. Een teamboeking
  // (knippen bij Lady 10:00-11:00, kleuren bij Esther 11:00-12:00) werd hiervoor
  // uitsluitend tegen de EERSTE stylist gelegd; alles wat bij Esther al in de
  // agenda stond werd overgeslagen omdat haar staff_id niet die van Lady is, en
  // zo kon je haar dubbelboeken. serviceBreakdown bevat per dienst al de stylist,
  // de duur en de startverschuiving binnen de boeking, dus we toetsen elk
  // deelvenster tegen precies de afspraken die dat venster kunnen bezetten:
  // die van dezelfde stylist plus die zonder stylist (die bezetten de hele
  // salon — één behandelstoel, "geen voorkeur", of een oude rij van vóór het
  // teamtijdperk). Heeft de nieuwe dienst zelf geen stylist, dan botst hij met
  // álles, precies zoals een solo-salon dat altijd al deed. Een bestaande
  // teamboeking telt per deel mee (vensterVanBestaande), zodat ook het deel van
  // haar tweede stylist bezet is.
  const botstMet = (rows: any[]) => {
    const bestaandeVensters = rows.filter((e: any) => !isVerkoopRij(e)).flatMap((e: any) => vensterVanBestaande(e, breakMin));
    for (const deel of serviceBreakdown) {
      const deelStart = apptStartMin + deel.offset_min;
      const deelEnd = deelStart + deel.duration + breakMin;
      for (const bestaand of bestaandeVensters) {
        // Alleen overslaan als BEIDE kanten een (verschillende) stylist hebben.
        if (deel.staff_id && bestaand.staffId && bestaand.staffId !== deel.staff_id) continue;
        if (deelStart < bestaand.end && deelEnd > bestaand.start) return true;
      }
    }
    return false;
  };
  if (botstMet(existingAppts || [])) return err(409, "slot_conflict", origin);

  // ---------- 10a. Vestiging ----------
  // location_id ging ongetoetst de insert in. Een id dat niet van deze salon is
  // liet die insert pas helemaal aan het eind falen (appointment_create_failed),
  // en onder de klantenstop alleen voor wie daar al doorheen was: een stil
  // "ja, klant" zonder dat er iets geboekt werd. Daarom hier, voor iedereen gelijk.
  if (location_id != null && location_id !== "") {
    const locId = String(location_id);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(locId)) return err(400, "invalid_location", origin);
    const { data: loc, error: locErr } = await supabase
      .from("locations")
      .select("id")
      .eq("id", locId)
      .eq("owner_id", salon.id)
      .maybeSingle();
    if (locErr) return err(500, "db_error_location", origin);
    if (!loc) return err(400, "invalid_location", origin);
  }

  // 12a en 12b staan sinds 25-11-2026 hier, vóór de klantenstop (10d): ze
  // kunnen weigeren (prepay_not_available, prepay_too_late), en dat moet voor
  // een klant en een nieuwe boeker op dezelfde manier gebeuren.
  // ---------- 12a. Betaalgegevens voor deze boeking ----------
  // Esther/TTNB 25-09-2026: "als het Lady's klant is die vooruitbetaalt, moet
  // het naar Lady's rekening". Staat er precies één teamlid op de boeking en
  // heeft zij eigen betaalgegevens (in haar eigen app onder Instellingen →
  // Factuur), dan gaan vooruitbetaling en herinnering naar háár IBAN/betaallink.
  // Twee stylistes op één boeking, of geen eigen gegevens: de salon. Dezelfde
  // regel staat in prepay-watch (herinnering) en OwnerApp (WhatsApp-knoppen).
  const payStaff = staffIdsFlat.length === 1 ? staffById[staffIdsFlat[0]] : null;
  const staffHasPay = !!(payStaff && (String(payStaff.iban || "").trim() || String(payStaff.payment_link || "").trim()));
  const payDetails = staffHasPay
    ? { iban: String(payStaff.iban || ""), iban_holder: String(payStaff.iban_holder || payStaff.name || ""), payment_link: String(payStaff.payment_link || "") }
    : { iban: String(salon.iban || ""), iban_holder: String(salon.iban_holder || salon.business_name || ""), payment_link: String(salon.payment_link || "") };

  // ---------- 12b. Vooruitbetalen ----------
  // De klant koos "Vooruitbetalen": de afspraak wordt een RESERVERING (status
  // pending_payment) die het slot vasthoudt tot payment_due_at. De salon zet
  // hem in de app op "Betaling ontvangen" (→ confirmed); prepay-watch laat hem
  // na de termijn vervallen en geeft de tijd weer vrij. Kan alleen als de salon
  // het aanzet én er een betaallink of IBAN is (van de salon, of van het ene
  // teamlid op de boeking) — anders valt er nergens naar te betalen. Gratis
  // (bv. 100% korting): niets te betalen, gewoon bevestigen.
  const prepayReady = !!salon.prepay_enabled && !!(salon.payment_link || salon.iban || staffHasPay);
  if (payment_method === "prepay" && !prepayReady) return err(400, "prepay_not_available", origin);
  const prepay = payment_method === "prepay" && prepayReady && Number(totalPrice) > 0;
  // Begint de afspraak binnen 4 uur, dan past er geen termijn meer tussen "nu
  // + 2 uur" en "start - 2 uur": de klant kan dan niet meer op tijd betalen en
  // de salon de betaling niet meer zien. De boekingspagina biedt Vooruitbetalen
  // dan ook niet aan; dit is de grens voor een verzoek dat het toch probeert.
  if (prepay && apptStart.getTime() - Date.now() < 4 * 3600000) return err(400, "prepay_too_late", origin);
  let dueAt: Date | null = null;
  if (prepay) {
    const nowMs = Date.now();
    const startMs = apptStart.getTime();
    // Betaaltermijn van de salon (Instellingen → Vooruitbetalen, sinds
    // 25-09-2026; was vast 24 uur, of 48 bij een afspraak over meer dan een
    // week), maar uiterlijk 2 uur vóór de afspraak zodat de salon de betaling
    // nog kan zien; en nooit korter dan 2 uur vanaf nu, behalve als de
    // afspraak zelf eerder begint.
    const termHours = Math.min(336, Math.max(1, Number(salon.prepay_term_hours) || 24));
    let due = nowMs + termHours * 3600000;
    due = Math.min(due, startMs - 2 * 3600000);
    due = Math.max(due, Math.min(nowMs + 2 * 3600000, startMs));
    dueAt = new Date(due);
  }

  // ---------- 10c. Klantenstop per medewerker: wie is dicht? ----------
  // (26-11-2026) Per teamlid staat staff_members.new_clients_mode op 'open'
  // (iedereen), 'salon' (alleen klanten van de salon, salon_has_client) of 'own'
  // (alleen wie al bij HAAR was, of op een zichtbare klantkaart staat;
  // staff_has_client). client_may_book_staff kiest per stylist de juiste regel.
  // De salonbrede stop blijft de baas: die eist altijd een salonklant, de
  // keuzes per stylist komen daar alleen bovenop.
  // Wie dicht is, is publieke salonconfig (public_staff). Alles hieronder hangt
  // dus alleen af van het verzoek en die config, nooit van wie er boekt: elke
  // boeker krijgt dezelfde opvragingen, in dezelfde rondes.
  const isDicht = (s: any) => String(s?.new_clients_mode || "open") !== "open";
  // Stylisten die op een deel van deze boeking staan en niet open zijn.
  const dichteStylisten: string[] = Array.from(new Set(
    serviceBreakdown
      .map((p: any) => p.staff_id)
      .filter((id: any) => id && isDicht(staffById[id])) as string[],
  )).sort();
  // Delen zonder stylist ("geen voorkeur"; kan alleen bij een salon zonder of
  // met één actief teamlid, zie staff_required in stap 5). Zo'n deel is dicht
  // als ELKE stylist die het kan doen (actief, doet de dienst volgens
  // staff_services of heeft geen dienstenlijst, geen van de gekozen extra's
  // uitgesloten) niet open is; dan moet minstens één van hen deze klant
  // aannemen. Kan niemand het deel doen, of zijn er geen stylisten, dan geldt
  // geen eis per medewerker (de salonbrede stop wel). We wijzen hier nooit een
  // stylist toe: de boeking blijft zonder voorkeur.
  const dichteLosseDelen: string[][] = [];
  const losseDelen = serviceBreakdown.filter((p: any) => !p.staff_id);
  if (losseDelen.length > 0) {
    const { data: actief, error: acErr } = await supabase
      .from("staff_members")
      .select("id, new_clients_mode")
      .eq("owner_id", salon.id)
      .eq("active", true);
    if (acErr) return err(500, "db_error_staff", origin);
    const actieven = actief || [];
    if (actieven.some(isDicht)) {
      const actieveIds = actieven.map((s: any) => s.id);
      const losseExtras = Array.from(new Set(
        losseDelen.flatMap((p: any) => ((extra_ids as Record<string, string[]>)?.[p.service_id] || [])),
      ));
      // staff_services kan bij een groot team over de 1000-rijengrens van
      // PostgREST gaan: in pagina's ophalen (aantal rondes hangt alleen af van
      // de salonconfig).
      const haalDienstenlijsten = async () => {
        const rijen: any[] = [];
        for (let van = 0; ; van += 1000) {
          const { data, error } = await supabase
            .from("staff_services")
            .select("staff_id, service_id")
            .in("staff_id", actieveIds)
            .order("staff_id")
            .order("service_id")
            .range(van, van + 999);
          if (error) return { data: null, error };
          rijen.push(...(data || []));
          if ((data || []).length < 1000) return { data: rijen, error: null };
        }
      };
      const [ssRes, exRes]: any[] = await Promise.all([
        haalDienstenlijsten(),
        losseExtras.length > 0
          ? supabase
              .from("staff_extra_exclusions")
              .select("staff_id, extra_id")
              .in("staff_id", actieveIds)
              .in("extra_id", losseExtras)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (ssRes.error) return err(500, "db_error_staff_services", origin);
      if (exRes.error) return err(500, "db_error_staff_extras", origin);
      const dienstenVan = new Map<string, Set<string>>();
      for (const r of ssRes.data || []) {
        if (!dienstenVan.has(r.staff_id)) dienstenVan.set(r.staff_id, new Set());
        dienstenVan.get(r.staff_id)!.add(r.service_id);
      }
      const uitgesloten = new Set((exRes.data || []).map((r: any) => `${r.staff_id}:${r.extra_id}`));
      for (const deel of losseDelen) {
        const extrasVanDeel: string[] = (extra_ids as Record<string, string[]>)?.[deel.service_id] || [];
        const kanHet = actieven.filter((s: any) => {
          const lijst = dienstenVan.get(s.id);
          if (lijst && !lijst.has(deel.service_id)) return false;
          return !extrasVanDeel.some((eid) => uitgesloten.has(`${s.id}:${eid}`));
        });
        if (kanHet.length > 0 && kanHet.every(isDicht)) {
          dichteLosseDelen.push(kanHet.map((s: any) => s.id).sort());
        }
      }
    }
  }
  // Iedere stylist die meetelt één keer (één client_may_book_staff per persoon).
  const ksStylisten: string[] = Array.from(new Set([...dichteStylisten, ...dichteLosseDelen.flat()])).sort();
  const stopApplies = salon.new_clients_paused === true || ksStylisten.length > 0;
  // De weigering. Telt er een stylist mee, dan staan ÁLLE meetellende stylisten
  // erin (publieke config), nooit "bij wie je zakte". Alleen de salonbrede stop:
  // precies het antwoord van vóór 26-11-2026.
  const ksWeiger = () => ksStylisten.length > 0
    ? new Response(JSON.stringify({ error: "new_clients_paused", staff_ids: ksStylisten }), {
        status: 403,
        headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
      })
    : err(403, "new_clients_paused", origin);

  // ---------- 10d. Klantenstop ----------
  // Zet de salon in Instellingen → Planning & boekingen de klantenstop aan
  // (profiles.new_clients_paused, 25-11-2026), dan boekt online alleen nog wie
  // al klant is bij DEZE salon (salon_has_client, alleen voor de service role;
  // de regels staan in de migratie): hetzelfde e-mailadres als op een afspraak
  // of klantkaart, of hetzelfde nummer bij iemand van wie de salon geen
  // e-mailadres heeft. De salon zelf plant in de agenda iedereen in; dat loopt
  // niet via deze function.
  // Sinds 26-11-2026 ook per medewerker (10c): dezelfde plek, dezelfde ronde,
  // dezelfde weigering (plus de lijst staff_ids zodra een stylist meetelt).
  // Bewust zo laat: alles wat verder nog op de invoer kan weigeren staat
  // hierboven, en wat daarna nog mis kan gaan is een storing, geen invoer
  // (daarom schoon() en de lengtegrens op het e-mailadres bovenaan). Wie hier
  // met een e-mailadres doorkomt, krijgt een echte boeking met mail naar dat
  // adres, dus stil uitproberen of een adres klant is kan niet. Bij een match
  // op alleen het nummer gaat de mail naar het adres van de boeker; dat kan
  // alleen bij klanten zonder e-mailadres bij de salon, en is de prijs van
  // "WhatsApp-klanten kunnen ook online boeken". In het antwoord alleen de
  // code, geen klantgegevens, en niets loggen.
  // Vóór stap 11: die maakt voor elke nieuwe boeker een clients-rij.
  // De no-show-opvraging (10e) loopt onder de stop TEGELIJK met deze controle:
  // anders deed een geblokkeerde klant er één databaseronde langer over dan
  // een nieuwe boeker, en verried de responstijd wie klant is.
  const noShowThreshold = parseInt(salon.auto_block_no_show_threshold) || 0;
  // ilike: \ % en _ in het adres letterlijk nemen (een adres op "\" gaf 22025).
  const noShowQuery = () => supabase
    .from("client_no_shows")
    .select("client_email, blocked")
    .eq("owner_id", salon.id)
    .ilike("client_email", email.replace(/[\\%_]/g, "\\$&"));
  let noShowRes: any = null;
  if (stopApplies) {
    // Eén ronde: salonbrede controle (alleen als die stop aan staat), de
    // no-show-opvraging en één client_may_book_staff per meetellende stylist.
    // Welke aanroepen er gaan hangt alleen af van verzoek + config.
    const [ks, ns, ...perStylist]: any[] = await Promise.all([
      salon.new_clients_paused === true
        ? supabase.rpc("salon_has_client", { p_owner: salon.id, p_email: email, p_phone: phone })
        : Promise.resolve(null),
      noShowThreshold > 0 ? noShowQuery() : Promise.resolve(null),
      ...ksStylisten.map((sid) =>
        supabase.rpc("client_may_book_staff", { p_owner: salon.id, p_staff: sid, p_email: email, p_phone: phone })
      ),
    ]);
    if (ks?.error || perStylist.some((r: any) => r?.error)) return err(500, "db_error_client_check", origin);
    const magBij = new Map<string, boolean>(ksStylisten.map((sid, i) => [sid, perStylist[i]?.data === true]));
    const allowed =
      (salon.new_clients_paused !== true || ks?.data === true) &&
      dichteStylisten.every((sid) => magBij.get(sid) === true) &&
      dichteLosseDelen.every((kanHet) => kanHet.some((sid) => magBij.get(sid) === true));
    if (!allowed) return ksWeiger();
    noShowRes = ns;
  }

  // ---------- 10e. No-show blokkade (was 1b) ----------
  // Sinds 25-11-2026 hier, ná alle invoercontroles en de klantenstop. Vooraan
  // was hij met willekeurige onzin-invoer uit te proberen: "client_blocked"
  // tegenover bijvoorbeeld "invalid_service" verraadde dat een adres een
  // geblokkeerde klant van deze salon is. Nu komt client_blocked alleen nog
  // waar iemand anders een echte boeking (met mail naar dat adres) zou krijgen.
  // Staat de klantenstop aan, dan krijgt een geblokkeerde klant hetzelfde
  // antwoord als een nieuwe boeker; anders zou client_blocked tegenover
  // new_clients_paused zonder boeking laten zien wie klant is.
  // Een geweigerde boeking houdt ook zo geen slot bezet: dit staat vóór stap 11.
  // Instellingen belooft: "Klanten die bij jouw salon dit aantal no-shows hebben
  // worden automatisch geblokkeerd." Die belofte werd nergens waargemaakt — de
  // drempel en de client_no_shows-tellers bestonden alleen in het dashboard, dus
  // een geblokkeerde klant boekte gewoon opnieuw. We toetsen het hier, vóór er
  // iets wordt weggeschreven.
  // Drempel 0 (de default) betekent: functie uit, dan kijken we nergens naar —
  // ook niet naar oude blocked-rijen, want de eigenaar heeft de blokkade juist
  // uitgezet.
  if (noShowThreshold > 0) {
    // De teller staat per salon op (owner_id, client_email); record_no_show
    // schrijft het adres in kleine letters weg en `email` hierboven is al
    // lowercase. We matchen tóch hoofdletterongevoelig voor oudere rijen, maar
    // vergelijken daarna alsnog exact in JS: ilike ziet een '_' in een adres als
    // jokerteken, en dat mag nooit iemand anders zijn no-shows aanrekenen.
    const { data: noShowRows, error: nsErr } = noShowRes ?? await noShowQuery();
    if (nsErr) return err(500, "db_error_no_shows", origin);
    const row = (noShowRows || []).find(
      (r: any) => String(r.client_email || "").trim().toLowerCase() === email,
    );
    // We leunen UITSLUITEND op blocked=true — het oordeel dat record_no_show zelf
    // velde toen de eigenaar de no-show aanvinkte (die RPC zet blocked + blocked_at
    // zodra no_show_count de drempel haalt). Zelf hier op de teller blokkeren lijkt
    // logisch, maar maakt de klant onzichtbaar: de lijst "Geblokkeerd" in
    // Instellingen toont alleen rijen met blocked=true, dus bij een rij met
    // blocked=false zou de eigenaar wél de boeking geweigerd zien worden zonder dat
    // er iemand geblokkeerd in beeld staat — en dus zonder Deblokkeer-knop. Concreet:
    // TTNB Den Haag heeft drempel 3 en een klant op 2 no-shows (blocked=false);
    // verlaagt de eigenaar de drempel naar 2, dan zat die klant klem en was de enige
    // uitweg de drempel weer omhoog zetten. Verlaagt de eigenaar de drempel, dan
    // blokkeert de eerstvolgende geregistreerde no-show die klant alsnog, en dan
    // staat hij ook netjes in de lijst.
    // Onder een klantenstop (salonbreed of per medewerker, stopApplies) krijgt
    // een geblokkeerde klant exact de weigering van een nieuwe boeker, ook met
    // dezelfde staff_ids.
    if (row?.blocked) return stopApplies ? ksWeiger() : err(403, "client_blocked", origin);
  }

  // ---------- 11. Upsert client ----------
  // Klantrijen zijn per salon (clients.owner_id, 12-11-2026): alleen de rij van
  // DEZE salon zoeken en een nieuwe rij aan deze salon hangen. Een andere salon
  // met hetzelfde adres houdt haar eigen rij en merkt van deze boeking niets.
  let clientId: string | null = null;
  const findClient = () => supabase
    .from("clients")
    .select("id, first_name, last_name, phone, allergies, birthday")
    .eq("owner_id", salon.id)
    .eq("email", email) // alle adressen staan in kleine letters (hier en in client_for_salon)
    .limit(1)
    .maybeSingle();
  let { data: existingClient } = await findClient();
  if (existingClient) {
    clientId = existingClient.id;
    // Deze boeking is anoniem: niets bewijst dat de boeker dat adres bezit. Dus
    // alleen LEGE velden aanvullen, nooit een bekende naam, telefoon, allergie of
    // verjaardag overschrijven (of wissen met een leeg veld). Wat de klant nu
    // invulde staat gewoon op de afspraak zelf (client_phone, client_allergies).
    const leeg = (v: unknown) => v == null || String(v).trim() === "";
    const aanvulling: Record<string, unknown> = { last_visit: new Date().toISOString() };
    if (leeg(existingClient.first_name) && firstName) aanvulling.first_name = firstName;
    if (leeg(existingClient.last_name) && lastName) aanvulling.last_name = lastName;
    if (leeg(existingClient.phone) && phone) aanvulling.phone = phone;
    if (leeg(existingClient.allergies) && allergies) aanvulling.allergies = allergies;
    if (leeg(existingClient.birthday) && birthday) aanvulling.birthday = birthday;
    await supabase.from("clients").update(aanvulling).eq("id", clientId);
  } else {
    const { data: newClient, error: nErr } = await supabase.from("clients").insert({
      owner_id: salon.id,
      email: email,
      first_name: firstName,
      last_name: lastName,
      phone: phone,
      allergies: allergies,
      birthday: birthday,
      last_visit: new Date().toISOString(),
    }).select("id").single();
    if (newClient) {
      clientId = newClient.id;
    } else if (nErr?.code === "23505") {
      // Twee boekingen tegelijk met hetzelfde adres: de andere maakte de rij net
      // aan (unieke index owner_id + e-mail). Die rij gebruiken.
      ({ data: existingClient } = await findClient());
      if (!existingClient) return err(500, "client_create_failed", origin);
      clientId = existingClient.id;
    } else {
      return err(500, "client_create_failed", origin);
    }
  }

  // ---------- 12. Build combined service name ----------
  const combinedName = serviceNameParts.join(" · ") + (appliedDiscount ? ` [${appliedDiscount.code}]` : "");
  // Dezelfde naam in de salontaal, alleen voor de melding aan de eigenaar/stylist.
  const combinedNameOwner = ownerNameParts.join(" · ") + (appliedDiscount ? ` [${appliedDiscount.code}]` : "");

  // Primary staff id for the staff_id column (first service's staff)
  const primaryStaffIdCol = staff_ids_per_service?.[servicesOrdered[0].id] || null;
  // Elke stylist één keer: doet Lady zowel nagels als tenen, dan staat er
  // "Lady" en niet "Lady, Lady".
  const allStaffNames = [...new Set(servicesOrdered
    .map((s: any) => {
      const stid = staff_ids_per_service?.[s.id];
      return stid ? staffById[stid]?.name : null;
    })
    .filter(Boolean))];

  // ---------- 13. Insert appointment ----------
  const { data: appt, error: aErr } = await supabase.from("appointments").insert({
    owner_id: salon.id,
    service_id: servicesOrdered[0].id,
    client_id: clientId,
    service_name: combinedName,
    service_price: totalPrice,
    service_duration: totalDuration,
    date,
    time,
    client_name: `${firstName} ${lastName}`,
    client_email: email,
    client_phone: phone,
    payment_method: prepay ? "prepay" : payment_method === "online" ? "online" : "on-arrival",
    status: prepay ? "pending_payment" : "confirmed",
    payment_due_at: dueAt ? dueAt.toISOString() : null,
    invoice_sent: false,
    staff_id: primaryStaffIdCol,
    staff_name: allStaffNames.length > 0 ? allStaffNames.join(", ") : null,
    // Full per-service staff map so agenda filters and staff dashboards can
    // find combined bookings where a stylist owns only ONE of the services.
    staff_assignments: Object.fromEntries(
      servicesOrdered
        .map((s: any) => [s.id, staff_ids_per_service?.[s.id] || null])
        .filter(([, v]: any) => !!v)
    ),
    // Ordered per-service breakdown — enables the agenda to show each
    // stylist's own sub-slot at the correct start time.
    service_breakdown: serviceBreakdown,
    // Structured product order — the label/price above already include them.
    products: orderedProducts.length > 0 ? orderedProducts : null,
    client_allergies: allergies,
    location_id: location_id || null,
    // Client's chosen UI language — lets send-reminders localize the reminder
    // (nl/en/es); null falls back to the salon's country language.
    lang: ["nl", "en", "es"].includes(lang) ? lang : null,
  }).select("id, created_at").single();

  if (aErr || !appt) return err(500, "appointment_create_failed", origin);

  // ---------- 13a. Race-check na de insert ----------
  // Stap 10 en de insert zijn twee losse stappen: twee klanten die tegelijk
  // hetzelfde slot boeken, komen allebei door stap 10. Daarom hier dezelfde
  // toets nog eens, nu met onze eigen rij in de database, maar alleen tegen
  // afspraken die EERDER zijn aangemaakt dan de onze (created_at, bij gelijke
  // tijd het id). Van twee gelijktijdige boekingen ziet de latere de eerdere en
  // trekt zich terug; de eerdere negeert de latere en blijft staan. Dat sluit
  // vrijwel alle races, maar niet allemaal: created_at is het begin van de
  // transactie en een rij is pas na de commit zichtbaar. Commit de eerdere pas
  // nadat de latere deze toets al deed, dan blijven ze allebei staan (venster
  // van milliseconden). Alleen een slot in de database (advisory lock of
  // exclusion constraint) sluit dat helemaal. Vóór codes, voorraad, token en
  // mails, dus er valt niets terug te draaien behalve de rij zelf. Lukt dat
  // verwijderen niet, dan laten we de boeking staan (het oude gedrag) in plaats
  // van een spookafspraak te maken.
  {
    const { data: naInsert, error: naErr } = await haalBestaande();
    if (naErr) {
      console.error("post-insert conflict check failed:", naErr);
    } else {
      const eigenT = new Date(appt.created_at).getTime();
      const eerder = (naInsert || []).filter((e: any) => {
        if (e.id === appt.id) return false;
        const t = new Date(e.created_at).getTime();
        return t < eigenT || (t === eigenT && String(e.id) < String(appt.id));
      });
      if (botstMet(eerder)) {
        const { error: delErr } = await supabase.from("appointments").delete().eq("id", appt.id);
        if (!delErr) return err(409, "slot_conflict", origin);
        console.error("post-insert conflict: delete failed, booking kept:", appt.id, delErr);
      }
    }
  }

  // Verjaardag ook op de eigen klantrij van de salon (manual_clients), als die
  // er is en nog geen verjaardag heeft: die rij is de waarde van de salon en
  // wint in de app en bij de verjaardagsmail. Nooit een rij aanmaken, nooit een
  // bekende verjaardag overschrijven. Best-effort.
  if (birthday) {
    try {
      const { data: mRows } = await supabase
        .from("manual_clients")
        .select("id, email")
        .eq("owner_id", salon.id)
        .is("birthday", null)
        .ilike("email", email.replace(/[\\%_]/g, (m) => `\\${m}`));
      const ids = (mRows || [])
        .filter((r: any) => String(r.email || "").trim().toLowerCase() === email)
        .map((r: any) => r.id);
      if (ids.length > 0) {
        await supabase.from("manual_clients").update({ birthday }).in("id", ids).is("birthday", null);
      }
    } catch (e) { console.error("manual_clients birthday sync failed:", e); }
  }

  // Verjaardagscode stempelen — pas NA de geslaagde insert hierboven. Mislukt
  // de boeking om een andere reden, dan is de code nooit aangeraakt en kan de
  // klant het gewoon opnieuw proberen. Race van twee gelijktijdige boekingen
  // met dezelfde code: het .is("used_at", null)-filter zorgt dat maar één van
  // beide updates een rij raakt. Raakt onze update níéts (de parallelle
  // boeking was ons voor), dan accepteren we dat stilzwijgend: de korting is
  // dan in dit extreme randgeval twee keer gegeven, maar een 500 teruggeven
  // voor een afspraak die al in de agenda staat (met mails onderweg) is
  // erger — de klant zou opnieuw boeken en er een dubbele afspraak van maken.
  if (appliedDiscount?.source === "birthday") {
    const { data: stamped, error: stampErr } = await supabase
      .from("birthday_discount_codes")
      .update({ used_at: new Date().toISOString(), used_by_appointment: appt.id })
      .eq("owner_id", salon.id)
      .eq("code", appliedDiscount.code)
      .is("used_at", null)
      .select("code");
    if (stampErr || !stamped || stamped.length === 0) {
      // Alleen loggen: de boeking zelf is geslaagd en blijft geslaagd.
      console.error("birthday code stamp skipped:", appliedDiscount.code, stampErr || "already stamped by a parallel booking");
    }
  }

  // Best-effort stock decrement — only for products that track stock
  // (stock != null). Never blocks the booking; floor at 0 (overselling a
  // retail product is a shop-counter problem, not a booking blocker).
  // Atomisch via adjust_product_stock (stock = stock - qty in de database):
  // een absolute waarde uit onze eerdere lezing overschreef een gelijktijdige
  // kassaverkoop of tweede bestelling.
  for (const it of orderedProducts) {
    const p = productsById[it.id];
    if (!p || p.stock == null) continue;
    const { error: stockErr } = await supabase.rpc("adjust_product_stock", { p_product_id: it.id, p_delta: -it.qty });
    if (stockErr) console.error("stock decrement failed:", it.id, stockErr);
  }

  // ---------- 14. Create cancellation token ----------
  const cancelToken = generateToken();
  // Verloopt op het STARTMOMENT van de afspraak zelf (salontijd → UTC), niet
  // 24 uur ervoor. Die vaste 24 uur was een tweede, onzichtbare annuleertermijn
  // bovenop cancel_deadline_hours: cancel-appointment kijkt eerst naar
  // expires_at en pas daarna naar de termijn van de salon, dus bij de drie
  // salons die op 0 staan ("altijd annuleerbaar") kreeg de klant binnen een dag
  // voor de afspraak toch "verlopen" te zien. De termijn hoort op één plek
  // afgedwongen te worden, en cancel-appointment doet dat al goed.
  const expiresAt = new Date(apptStart.getTime());
  await supabase.from("cancellation_tokens").insert({
    appointment_id: appt.id,
    token: cancelToken,
    expires_at: expiresAt.toISOString(),
  });

  // ---------- 15. Send booking emails + SMS SERVER-SIDE ----------
  // send-emails / send-sms do their own auth (internal-secret or a user JWT)
  // and are deployed verify_jwt=false, so the anonymous customer's browser
  // CANNOT call them (its anon key 401s). We fire everything here with the
  // internal secret so every real booking actually reaches people.
  // Best-effort: a messaging hiccup must never fail an otherwise-valid booking.
  const ownerEmail = salon.salon_email || salon.email || null;
  const staffEmails = Object.values(staffById).map((s: any) => s.email).filter(Boolean);
  const emailLang = lang === "es" ? "es" : (lang === "en" ? "en" : "nl");
  const isOnline = payment_method === "online";
  const emailBase = {
    client_name: `${firstName} ${lastName}`,
    client_email: email,
    client_phone: phone,
    service_name: combinedName,
    date,
    time,
    price: totalPrice,
    salon_name: salon.business_name,
    salon_accent: salon.accent_color || "",
    salon_logo: salon.logo_url || "",
    // Reply-To for the client-facing emails: a customer replying to their
    // confirmation reaches the salon's inbox, not the dead noreply@ box.
    salon_email: ownerEmail || "",
    // Currency symbol from the salon's country (mirrors shared.jsx CURRENCIES) —
    // so a Bonaire client's confirmation shows $ instead of €. send-emails
    // defaults to € when this is absent.
    // CW/SX = "XCG " (Caribische gulden): die verving op 31 maart 2025 de
    // Antilliaanse gulden (NAf./ANG) op Curaçao en Sint Maarten. Niet
    // terugzetten naar "NAf." — dat geld bestaat niet meer. Vellu toont de
    // ISO-code "XCG", niet het CBCS-symbool "Cg" (Faisal, 24-09-2026) —
    // gelijk houden met shared.jsx, send-reminders en prepay-watch.
    currency: ({ BQ: "$", AW: "Afl. ", CW: "XCG ", SX: "XCG ", GB: "£", US: "$" } as Record<string, string>)[salon.country_code] || "€",
    // Land en zone van de salon: send-emails schrijft daarmee de VS-opmaak
    // ($1,234.50, 2:30 PM, maand eerst); elk ander land blijft zoals het was.
    country_code: salon.country_code || null,
    timezone: salon.timezone || null,
    lang: emailLang,
  };
  // ownerLang (salontaal voor de eigenaarsmail) staat al bij stap 6.
  // Vooruitbetalen: de betaalgegevens gaan naar de mail (send-emails bouwt er
  // hetzelfde betaalblok van als op de factuur) én terug naar de boekingspagina,
  // zodat de klant meteen kan betalen zonder eerst haar mail te openen. De
  // termijn wordt in SALONTIJD geschreven, in de taal van de lezer.
  const fmtDue = (d: Date, l: string) => {
    try {
      // VS: maand eerst en 12-uursklok ("Thursday, November 19 at 2:30 PM").
      if (isUsCc(salon.country_code)) {
        // Nederlands/Spaans: Intl schrijft daar "2:30 p.m."; eerst 24-uurs en
        // dan dezelfde "2:30 PM" als overal in de VS (fase 3, 16-11-2026).
        if (l === "nl" || l === "es") {
          return usTimesIn(d.toLocaleString(usDateLoc(l, salon.country_code),
            { timeZone: salonTz, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }), salon.country_code);
        }
        return d.toLocaleString(usDateLoc(l, salon.country_code),
          { timeZone: salonTz, weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", hour12: true }).replace(/\u202f/g, " ");
      }
      return d.toLocaleString(l === "es" ? "es-ES" : l === "en" ? "en-GB" : "nl-NL",
        { timeZone: salonTz, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
    } catch { return d.toISOString(); }
  };
  const prepayInfo = (() => {
    if (!prepay || !dueAt) return null;
    const amount = Number(totalPrice);
    const isEur = emailBase.currency === "€";
    // Rekening van het teamlid op de boeking als zij eigen gegevens heeft,
    // anders die van de salon (payDetails, stap 12a).
    const ibanP = payDetails.iban.replace(/\s+/g, "");
    const holder = payDetails.iban_holder;
    const reference = `${salon.business_name} ${date} ${time}`.slice(0, 100);
    // bunq.me / PayPal.Me nemen het bedrag als padsegment (zelfde regel als
    // getPaymentLinkWithAmount in shared.jsx en het betaalblok in send-emails).
    const link = (() => {
      const base = payDetails.payment_link.trim().replace(/\/+$/, "");
      if (!base) return "";
      try {
        const u = new URL(base);
        if (u.protocol !== "https:" && u.protocol !== "http:") return "";
        const host = u.hostname.toLowerCase().replace(/^www\./, "");
        const segs = u.pathname.split("/").filter(Boolean);
        if (isEur && (host === "bunq.me" || host === "paypal.me") && segs.length === 1) return `${base}/${amount.toFixed(2)}`;
        return base;
      } catch { return ""; }
    })();
    const qr_url = (ibanP && isEur)
      ? `${SUPABASE_URL}/functions/v1/payment-qr?iban=${encodeURIComponent(ibanP)}&name=${encodeURIComponent(holder.slice(0, 70))}&amount=${amount.toFixed(2)}&ref=${encodeURIComponent(reference)}&currency=EUR`
      : "";
    return {
      method: "prepay", amount, currency: emailBase.currency,
      due_at: dueAt.toISOString(), due_text: fmtDue(dueAt, emailLang),
      link, iban: ibanP, iban_holder: holder, reference, qr_url,
    };
  })();
  let emailsSent = false;
  try {
    const internalHeaders = { "Content-Type": "application/json", "x-internal-secret": SUPABASE_SERVICE_KEY };
    const sendMail = (type: string, extra: Record<string, unknown>) =>
      fetch(`${SUPABASE_URL}/functions/v1/send-emails`, {
        method: "POST",
        headers: internalHeaders,
        body: JSON.stringify({ type, booking: { ...emailBase, ...extra } }),
      });
    const cancelBits = {
      cancel_url: `https://vellu.cc/cancel/${cancelToken}`,
      // De termijn die de mail noemt moet dezelfde zijn die cancel-appointment
      // straks handhaaft — anders staat er een getal in de mail waar de
      // annuleerknop zich niets van aantrekt.
      cancel_deadline_hours: salon.cancel_deadline_hours ?? 0,
    };
    const jobs = [
      prepayInfo
        // Reservering: "betaal vóór … om te bevestigen", met betaalblok.
        ? sendMail("booking_pending_payment", {
            ...cancelBits,
            // Zelfde rekening als het betaalblok op de boekingspagina (stap 12a).
            payment_link: payDetails.payment_link,
            salon_iban: payDetails.iban,
            iban_holder: payDetails.iban_holder,
            payment_ref: prepayInfo.reference,
            due_text: prepayInfo.due_text,
            salon_slug,
          })
        // Confirmation to the client (with the cancel link).
        : sendMail("booking_confirmation", {
            payment: isOnline ? "online" : "on-arrival",
            ...cancelBits,
          }),
    ];
    // Notification to the owner (+ any assigned staff). The owner reads this
    // in the SALON's language (mirrors DUTCH_COUNTRIES in send-reminders),
    // not the client's booking language.
    if (ownerEmail) {
      jobs.push(sendMail("booking_notification", {
        owner_email: ownerEmail,
        staff_emails: staffEmails,
        owner_lang: ownerLang,
        // Behandelnamen in de salontaal, net als de rest van deze melding.
        service_name: combinedNameOwner,
        staff_view_revenue: salon.staff_view_revenue,
        staff_view_client_contact: salon.staff_view_client_contact,
        pending_payment: !!prepayInfo,
        due_text: prepayInfo && dueAt ? fmtDue(dueAt, ownerLang) : "",
      }));
    }
    // NOTE: no invoice at booking time anymore. "online" now means "payment
    // request afterwards": the price can still change during the visit, so
    // the invoice (with the pay link + SEPA QR block) is sent by the owner
    // from the dashboard once the appointment is completed. The confirmation
    // above already tells the client payment happens after the visit.
    // Confirmation SMS to the client. send-sms silently no-ops for non-Pro
    // salons / invalid phones, so it's safe to always fire when a phone exists.
    // Niet bij een reservering: die SMS zegt "bevestigd", en dat is hij nog niet.
    if (phone && !prepayInfo) {
      jobs.push(fetch(`${SUPABASE_URL}/functions/v1/send-sms`, {
        method: "POST",
        headers: internalHeaders,
        body: JSON.stringify({
          type: "booking_confirmation",
          booking: {
            client_name: `${firstName} ${lastName}`,
            client_phone: phone,
            service_name: combinedName,
            date, time,
            price: totalPrice,
            salon_name: salon.business_name,
            owner_id: salon.id,
            // Zelfde symbool als de e-mails hierboven, zodat de bevestigings-SMS
            // van een Bonaire-salon niet alsnog € zegt waar de mail $ toont.
            currency: emailBase.currency,
            lang: emailLang,
          },
        }),
      }));
    }
    // Push-melding op de telefoon/browser van de eigenaar (sinds 2026-08-22,
    // zie send-push-notification + OwnerApp Instellingen → Meldingen). De
    // functie doet niets als de eigenaar geen abonnement heeft; fire-and-forget
    // net als de mails — een mislukte push mag de boeking nooit raken.
    {
      // Pushteksten bestaan in NL en EN; een Spaanstalige salon krijgt Engels.
      const ownerNl = ownerLang === "nl";
      // Zelfde opmaak als de app (shared.jsx fmtAmt): altijd een komma
      // ("€45,00", "XCG 45,00" — Faisal 24-09-2026), duizendtallen met een
      // punt ("$1.500,00" — 28-09-2026). Totaal is hier nooit negatief.
      const [pInt, pDec] = Math.abs(Number(totalPrice) || 0).toFixed(2).split(".");
      // VS: "$1,234.50" (usAmt); elk ander land precies zoals hier stond.
      const priceStr = isUsCc(salon.country_code)
        ? usAmt(emailBase.currency, Math.abs(Number(totalPrice) || 0), salon.country_code)
        : `${emailBase.currency}${pInt.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${pDec}`;
      jobs.push(fetch(`${SUPABASE_URL}/functions/v1/send-push-notification`, {
        method: "POST",
        headers: internalHeaders,
        body: JSON.stringify({
          user_id: salon.id,
          title: prepayInfo
            ? (ownerNl ? "Nieuwe reservering, wacht op betaling" : "New reservation, awaiting payment")
            : (ownerNl ? "Nieuwe boeking" : "New booking"),
          body: `${firstName} ${lastName} · ${usNumDate(date, salon.country_code)} ${usTime(time, salon.country_code)} · ${combinedNameOwner} · ${priceStr}`,
          // Tik op de melding opent deze afspraak in de agenda (src/pushLink.js).
          url: `/owner?appt=${appt.id}&date=${date}`,
          tag: `booking-${appt.id}`,
        }),
      }));
    }
    await Promise.allSettled(jobs);
    // We attempted the server-side sends; tell the client not to run its
    // (auth-doomed) fallback regardless of each message's per-provider outcome.
    emailsSent = true;
  } catch (e) {
    console.error("booking messaging failed:", e);
  }

  return ok({
    success: true,
    appointment_id: appt.id,
    cancel_token: cancelToken,
    service_name: combinedName,
    service_price: totalPrice,
    service_duration: totalDuration,
    // Geen owner_email/staff_emails meer in dit (anonieme) antwoord: de pagina
    // gebruikte ze niet, en zo kreeg elke boeker het privé-adres van de stylist
    // en soms het loginadres van de eigenaar. De mails gaan hierboven al
    // server-side.
    salon_name: salon.business_name,
    emails_sent: emailsSent,
    // Vooruitbetalen: null bij een gewone boeking; anders bedrag, termijn en
    // betaalgegevens voor het scherm na het boeken (zie ClientApp).
    status: prepayInfo ? "pending_payment" : "confirmed",
    payment: prepayInfo,
  }, origin);
});
