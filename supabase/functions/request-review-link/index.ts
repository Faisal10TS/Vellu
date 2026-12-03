// supabase/functions/request-review-link/index.ts
//
// "Schrijf een review" op de boekingspagina liep dood: een review kan alleen
// met de token uit de uitnodigingsmail (send-followups), dus de knop toonde
// enkel de mededeling dat het niet kon. Nu vraagt de pagina om het e-mailadres
// waarmee de klant heeft geboekt, en sturen wij die klant haar persoonlijke
// reviewlink — precies dezelfde token-flow als de follow-upmail, dus een review
// blijft het bewijs van een écht bezoek.
//
// Drie regels:
//  1. HET ANTWOORD VERRAADT NIETS. Onbekend adres, geen geweest bezoek,
//     alles al beoordeeld of gethrottled: altijd dezelfde 200 { ok: true }.
//     Anders kon iemand met deze functie uitvinden wie klant is bij een salon.
//     Sinds 05-10-2026 ook niet via de TIJD: het antwoord gaat meteen na de
//     invoercontrole terug en het opzoeken + mailen loopt daarna op de
//     achtergrond (EdgeRuntime.waitUntil).
//  2. ALLEEN GEWEEST BEZOEKEN: datum vóór vandaag in de tijdzone van de salon
//     en status completed of confirmed (zelfde regel als de uitnodiging van
//     send-followups; veel salons zetten een geweest bezoek niet op afgerond),
//     geen kassaverkopen. De jongste afspraak zonder review wint; een nog
//     geldige, ongebruikte token voor die afspraak wordt hergebruikt.
//  3. VERZENDINGEN TELLEN, NIET TOKENS (review_tokens.last_sent_at): dezelfde
//     link gaat hooguit één keer per 8 uur de deur uit (dus hooguit 3 keer per
//     24 uur), en per adres per salon zijn er hooguit 3 verschillende links per
//     24 uur in omloop. Hiervoor telde de limiet alleen NIEUWE tokens, dus een
//     hergebruikte token kon eindeloos gemaild worden; met een wachttijd van
//     één uur kon dat nog 24 keer per dag. Plus een limiet per IP, zoals de
//     andere publieke functies.
//
// Auth: publieke pagina zonder sessie → verify_jwt = false (zie config.toml).

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY")!;
const ALLOWED_ORIGINS = [
  "https://vellu.cc", "https://www.vellu.cc", "https://vellu.io", "https://www.vellu.io",
  "http://localhost:5173", "http://localhost:5174", "http://localhost:5175", "http://localhost:5176",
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
const json = (status: number, body: unknown, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), "Content-Type": "application/json" } });

// Zelfde bron en lengte als in send-followups/book-appointment.
function generateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}
const REVIEW_TOKEN_DAYS = 60;
const MAX_PER_DAY = 3;
// Dezelfde link hooguit 1x per 8 uur: zo blijft ook het opnieuw mailen van één
// hergebruikte token binnen MAX_PER_DAY verzendingen per 24 uur.
const RESEND_AFTER_MS = 8 * 60 * 60 * 1000;

// Limiet per IP (in het geheugen, per isolate), zoals book-appointment en
// waitlist-notify.
const RATE_LIMIT: Map<string, { count: number; resetAt: number }> = new Map();
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 10;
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
// IP: eerst de headers die de gateway zelf zet, pas daarna het eerste
// x-forwarded-for-veld (zelfde helper als book-appointment).
function clientIp(req: Request): string {
  const h = req.headers;
  const ip = h.get("cf-connecting-ip") || h.get("x-real-ip") || (h.get("x-forwarded-for") || "").split(",")[0];
  return String(ip || "").trim() || "unknown";
}

// HTML-escape voor alles wat een boeker zelf intypte (naam) of wat de salon
// invulde (dienst, salonnaam) — zelfde als esc() in send-emails. Zonder dit kon
// een naam als <a href=...> als echte link in een Vellu-mail belanden.
const esc = (s: unknown) => String(s ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// "Vandaag" in de tijdzone van de salon: op Bonaire is het om 21:00 lokaal in
// UTC al morgen, en dan telde een afspraak van vanavond al als geweest.
const TZ_BY_COUNTRY: Record<string, string> = {
  NL: "Europe/Amsterdam", BE: "Europe/Brussels", GB: "Europe/London",
  AW: "America/Curacao", CW: "America/Curacao", BQ: "America/Curacao", SX: "America/Curacao",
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
const salonToday = (country: string | null, tz?: string | null) => {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tzFor(country, tz), year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch { return new Date().toISOString().slice(0, 10); }
};

// Kassaverkoop herkennen, ook zonder is_sale-vlag (zelfde als send-followups).
const isSaleRow = (a: any) =>
  a?.is_sale === true ||
  (!a?.service_id && (parseInt(a?.service_duration) || 0) === 0 && Array.isArray(a?.products) && a.products.length > 0);

// ilike-patroon: `_` en `%` zijn jokers, en `_` komt in e-mailadressen voor.
// (`*` is bij PostgREST óók een joker en valt niet te escapen: zo'n adres
// weigeren we hieronder al.)
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);
// Zelfde klant op een bezoekdag: adres (getrimd, kleine letters) én voornaam
// (eerste woord, kleine letters), zoals send-followups en de database.
const mailKey = (s: unknown) => String(s ?? "").trim().toLowerCase();
const nameKey = (s: unknown) => String(s ?? "").trim().replace(/\s+/g, " ").split(" ")[0].toLowerCase();
const hmKey = (time: unknown) => {
  const m = /^\s*(\d{1,2}):(\d{2})/.exec(String(time ?? ""));
  return m ? m[1].padStart(2, "0") + ":" + m[2] : "99:99";
};
// Hoeveel bezoekdagen we hooguit langslopen op zoek naar een die nog open is.
const MAX_DAYS_CHECKED = 10;

const DUTCH_COUNTRIES = ["NL", "BE", "AW", "CW", "BQ", "SX"];
// Laatste terugval: de taal die de salon zelf koos (profiles.salon_lang, sinds
// 12-11-2026), anders de landregel.
const langFor = (reqLang: unknown, apptLang: string | null, salon: any) => {
  for (const cand of [reqLang, apptLang, salon?.salon_lang]) {
    const l = String(cand || "").toLowerCase();
    if (l === "nl" || l === "en" || l === "es") return l;
  }
  return DUTCH_COUNTRIES.includes(String(salon?.country_code || "NL").toUpperCase()) ? "nl" : "en";
};

const T = {
  nl: {
    subject: (s: string) => `Je reviewlink voor ${s}`,
    hi: (n: string) => n ? `Hoi ${n},` : "Hoi,",
    intro: (s: string) => `Je vroeg op de pagina van <strong>${s}</strong> om je reviewlink. Dit is 'm — hij hoort bij je laatste bezoek:`,
    ask: "Beoordelen kost je een halve minuut. Je kunt je review ook anoniem plaatsen.",
    cta: "Beoordeel je afspraak",
    ctaDay: "Beoordeel je bezoek",
    note: "Niet zelf aangevraagd? Dan kun je deze mail gewoon negeren; zonder de knop gebeurt er niets.",
    at: "om",
  },
  en: {
    subject: (s: string) => `Your review link for ${s}`,
    hi: (n: string) => n ? `Hi ${n},` : "Hi,",
    intro: (s: string) => `You asked for your review link on the page of <strong>${s}</strong>. Here it is — it belongs to your most recent visit:`,
    ask: "It takes half a minute. You can also post your review anonymously.",
    cta: "Rate your appointment",
    ctaDay: "Rate your visit",
    note: "Didn't request this? Just ignore this email — nothing happens without the button.",
    at: "at",
  },
  es: {
    subject: (s: string) => `Tu enlace para dejar una reseña en ${s}`,
    hi: (n: string) => n ? `Hola ${n},` : "Hola,",
    intro: (s: string) => `Pediste tu enlace de reseña en la página de <strong>${s}</strong>. Aquí lo tienes — corresponde a tu última visita:`,
    ask: "Te lleva medio minuto. También puedes publicar tu reseña de forma anónima.",
    cta: "Valora tu cita",
    ctaDay: "Valora tu visita",
    note: "¿No lo pediste tú? Ignora este correo; sin el botón no pasa nada.",
    at: "a las",
  },
} as const;

serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, origin);
  if (!RESEND_API_KEY) return json(500, { error: "email_not_configured" }, origin);
  if (!rateLimit(clientIp(req))) return json(429, { error: "rate_limited" }, origin);

  let body: any = {};
  try { body = await req.json(); } catch { return json(400, { error: "invalid_json" }, origin); }
  const slug = String(body?.salon_slug || "").trim().toLowerCase();
  const email = String(body?.email || "").trim().toLowerCase();
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return json(400, { error: "invalid_salon" }, origin);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) return json(400, { error: "invalid_email" }, origin);
  // `*` werkt in een ilike-filter van PostgREST als joker (net als %): met
  // "*@*.**" vond de functie elke klant van de salon. Geen echt adres heeft
  // een `*`, dus weigeren; verderop vergelijken we bovendien exact.
  if (email.includes("*")) return json(400, { error: "invalid_email" }, origin);

  // Vanaf hier is elk antwoord hetzelfde (regel 1), en het komt meteen: het
  // opzoeken en mailen gebeurt op de achtergrond, zodat ook de responstijd
  // niet verraadt of het adres klant is. Zonder EdgeRuntime.waitUntil (lokaal)
  // wachten we gewoon, zoals vroeger.
  const taak = verwerk(slug, email, body?.lang).catch((e) => console.error("review link task failed:", e));
  const rt = (globalThis as any).EdgeRuntime;
  if (rt && typeof rt.waitUntil === "function") rt.waitUntil(taak);
  else await taak;
  return json(200, { ok: true }, origin);
});

async function verwerk(slug: string, email: string, reqLang: unknown) {
  const { data: salon } = await supabase
    .from("profiles")
    .select("id, business_name, slug, accent_color, country_code, timezone, salon_lang, deactivated_at")
    .eq("slug", slug)
    .maybeSingle();
  if (!salon) return;
  // Gedeactiveerde salon (23-10-2026): stil niets mailen; het HTTP-antwoord
  // blijft hetzelfde 200 (regel 1).
  if (salon.deactivated_at) return;

  // Regel 3: verzendingen tellen. Hooguit MAX_PER_DAY verschillende links per
  // adres per salon in 24 uur, geteld op last_sent_at (niet op created_at: een
  // hergebruikte token telde daar nooit mee). Hoe vaak één en dezelfde link
  // opnieuw mag, regelt RESEND_AFTER_MS hieronder.
  const pattern = likeEscape(email);
  const now = Date.now();
  const since = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const { count: recent } = await supabase
    .from("review_tokens")
    .select("token", { count: "exact", head: true })
    .eq("owner_id", salon.id)
    .ilike("client_email", pattern)
    .gte("last_sent_at", since);
  if ((recent || 0) >= MAX_PER_DAY) { console.log("throttled", salon.id); return; }

  // Geweest bezoeken: datum vóór vandaag in de tijdzone van de salon, status
  // completed of confirmed (zoals send-followups). Jongste eerst.
  const todayStr = salonToday(salon.country_code, salon.timezone);
  const { data: appts, error: apptErr } = await supabase
    .from("appointments")
    .select("id, date, time, service_name, client_name, client_email, lang, status, is_sale, service_id, service_duration, products")
    .eq("owner_id", salon.id)
    .ilike("client_email", pattern)
    .lt("date", todayStr)
    .in("status", ["completed", "confirmed"])
    .order("date", { ascending: false })
    .order("time", { ascending: false })
    .limit(25);
  if (apptErr) { console.error("appointments lookup:", apptErr); return; }
  // Exact hetzelfde adres (ilike is hoofdletterongevoelig, maar een joker of
  // een ander adres mag hier nooit doorheen: de mail noemt de afspraken).
  const candidates = (appts || []).filter((a) => !isSaleRow(a) && mailKey(a.client_email) === email);
  if (candidates.length === 0) return;

  // Een review hoort sinds 03-12-2026 bij een BEZOEKDAG: alle afspraken van
  // deze klant (adres + voornaam) bij deze salon op één datum, zie
  // send-followups. Een dag is al beoordeeld als er bij een van ALLE
  // afspraken van die dag (ook een geannuleerde, of een die buiten de 25
  // hierboven valt) een review staat, óf als een link van die dag ooit is
  // ingewisseld (used_at). Dat tweede vangt een review die de eigenaar daarna
  // heeft verwijderd: die krijgt de klant niet via deze weg een tweede keer.
  // Zelfde regel als review_day_reviewed(review_day_all(..)) in de database,
  // dus de link die we mailen zegt nooit meteen "al beoordeeld". De jongste
  // dag die nog open is, wint.
  const units: { date: string; nk: string }[] = [];
  for (const a of candidates) {
    const nk = nameKey(a.client_name);
    if (!units.some((u) => u.date === a.date && u.nk === nk)) units.push({ date: a.date, nk });
  }
  let dayAppts: any[] = [];
  let dayToks: any[] = [];
  for (const u of units.slice(0, MAX_DAYS_CHECKED)) {
    const { data: dayRows, error: dayErr } = await supabase
      .from("appointments")
      .select("id, date, time, service_name, client_name, client_email, lang, status, is_sale, service_id, service_duration, products")
      .eq("owner_id", salon.id)
      .eq("date", u.date);
    if (dayErr) { console.error("day lookup:", dayErr); return; }
    const all = (dayRows || []).filter((r: any) => mailKey(r.client_email) === email && nameKey(r.client_name) === u.nk);
    const ids = all.map((r: any) => r.id);
    if (ids.length === 0) continue;
    const [{ data: done, error: revErr }, { data: toks, error: tokErr }] = await Promise.all([
      supabase.from("reviews").select("appointment_id").in("appointment_id", ids).limit(1),
      supabase.from("review_tokens").select("appointment_id, token, used_at, expires_at, last_sent_at").in("appointment_id", ids),
    ]);
    if (revErr || tokErr) { console.error("day review lookup:", revErr || tokErr); return; }
    if ((done || []).length > 0 || (toks || []).some((t: any) => t.used_at)) continue;
    // De afspraken die meetellen (zoals review_day_appointments): geen
    // kassaverkoop, niet geannuleerd of no-show; op tijd.
    dayAppts = all
      .filter((r: any) => !isSaleRow(r) && !["cancelled", "no_show"].includes(String(r.status || "")))
      .sort((x: any, y: any) => hmKey(x.time).localeCompare(hmKey(y.time)) || String(x.id).localeCompare(String(y.id)));
    if (dayAppts.length === 0) continue;
    // Op volgorde van de dag (de eerste afspraak eerst), zoals vóór 03-12.
    dayToks = dayAppts.map((r: any) => (toks || []).find((t: any) => t.appointment_id === r.id)).filter(Boolean);
    break;
  }
  if (dayAppts.length === 0) return;
  // De eerste afspraak van die dag geeft naam en taal.
  const appt = dayAppts[0];

  // Eén link voor de hele dag, en één token per afspraak (unique index
  // review_tokens_appointment_uniq): een geldige link van een van de
  // afspraken → hergebruiken; anders een verlopen link van die dag → die rij
  // verversen met een nieuwe token en einddatum; nog geen rij → aanmaken bij
  // de eerste afspraak. Elke verzending stempelt last_sent_at; dezelfde link
  // gaat hooguit één keer per 8 uur weg. Het stempel bij hergebruik is
  // voorwaardelijk (claim), zodat twee gelijktijdige aanvragen niet allebei
  // mailen.
  const nowIso = new Date(now).toISOString();
  const resendCutoff = new Date(now - RESEND_AFTER_MS).toISOString();
  const expiresAt = new Date(now + REVIEW_TOKEN_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const existing =dayToks.find((t) => new Date(t.expires_at).getTime() > now) || dayToks[0];
  let token: string;
  if (existing && new Date(existing.expires_at).getTime() > now) {
    token = String(existing.token);
    const { data: claimed, error: claimErr } = await supabase.from("review_tokens")
      .update({ last_sent_at: nowIso })
      .eq("token", existing.token)
      .or(`last_sent_at.is.null,last_sent_at.lt."${resendCutoff}"`)
      .select("token");
    if (claimErr) { console.error("review token claim:", claimErr); return; }
    if (!claimed || claimed.length === 0) { console.log("resend too soon", salon.id); return; }
  } else if (existing) {
    if (existing.last_sent_at && new Date(existing.last_sent_at).getTime() > now - RESEND_AFTER_MS) return;
    token = generateToken();
    const { data: refreshed, error: updErr } = await supabase.from("review_tokens")
      .update({ token, expires_at: expiresAt, created_at: nowIso, last_sent_at: nowIso })
      .eq("token", existing.token)
      .select("token");
    if (updErr) { console.error("review token refresh:", updErr); return; }
    if (!refreshed || refreshed.length === 0) return; // een parallelle aanvraag was ons voor
  } else {
    token = generateToken();
    const { error: tokErr } = await supabase.from("review_tokens").insert({
      token, appointment_id: appt.id, owner_id: salon.id, client_email: appt.client_email, expires_at: expiresAt, last_sent_at: nowIso,
    });
    if (tokErr) { console.error("review token insert:", tokErr); return; }
  }

  const salonName = String(salon.business_name || "de salon");
  const eSalon = esc(salonName);
  const accent = /^#[0-9a-f]{6}$/i.test(String(salon.accent_color || "")) ? String(salon.accent_color) : "#c9a96e";
  const lang = langFor(reqLang, appt.lang, salon) as keyof typeof T;
  const t = T[lang];
  const reviewUrl = `https://vellu.cc/${encodeURIComponent(String(salon.slug || ""))}?review=${token}`;
  const firstName = esc(String(appt.client_name || "").split(/\s+/)[0] || "");

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "Vellu <noreply@vellu.cc>",
        to: [String(appt.client_email).trim()],
        subject: t.subject(salonName.replace(/[\r\n]+/g, " ")),
        html: `
          <div style="font-family: 'Helvetica Neue', Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 32px 24px; color: #1a1714;">
            <div style="text-align: center; margin-bottom: 32px;">
              <div style="font-size: 24px; font-weight: 300; letter-spacing: 0.18em; color: ${accent};">vellu</div>
            </div>
            <p style="font-size: 16px; margin-bottom: 8px;">${t.hi(firstName)}</p>
            <p style="font-size: 14px; color: #555; line-height: 1.6;">${t.intro(eSalon)}</p>
            <div style="background: #f8f7f5; border-radius: 12px; padding: 16px; margin: 16px 0;">
              ${dayAppts.map((a, i) => `<div style="font-weight: 500;${i > 0 ? " margin-top: 12px;" : ""}">${esc(a.service_name || "")}</div>
              <div style="font-size: 13px; color: #888; margin-top: 4px;">${esc(usNumDate(a.date, salon.country_code))} ${t.at} ${esc(usTime(a.time || "", salon.country_code))}</div>`).join("\n              ")}
            </div>
            <p style="font-size: 14px; color: #555; line-height: 1.6;">${t.ask}</p>
            <div style="text-align: center; margin: 24px 0;">
              <a href="${esc(reviewUrl)}" style="display: inline-block; background: ${accent}; color: #0d0b0a; padding: 14px 32px; border-radius: 100px; text-decoration: none; font-weight: 600; font-size: 13px; letter-spacing: 0.06em; text-transform: uppercase;">${dayAppts.length > 1 ? t.ctaDay : t.cta}</a>
            </div>
            <p style="font-size: 12px; color: #999; line-height: 1.6;">${t.note}</p>
            <hr style="border: none; border-top: 1px solid #eee; margin: 32px 0;" />
            <p style="font-size: 11px; color: #bbb; text-align: center;">
              ${eSalon} via Vellu · <a href="https://vellu.cc" style="color: ${accent}; text-decoration: none;">vellu.cc</a>
            </p>
          </div>`,
      }),
    });
    if (!res.ok) console.error("Resend error:", res.status, await res.text().catch(() => ""));
  } catch (e) {
    console.error("Email send error:", e);
  }
}
