// supabase/functions/send-followups/index.ts
//
// Vraagt de klant om een review NA het bezoek. Cron: dagelijks 10:30 UTC
// (send-daily-followups) en sinds 12-12-2026 elk kwartier een vroege run
// (send-followups-early, body {"mode":"early"}) voor salons die zelf een
// moment kozen (profiles.review_request_delay). Zie "VROEGE RUN" hieronder.
//
// Deze functie heeft sinds haar bestaan nog nooit één mail verstuurd (0 van 309
// afspraken): de cron-opdracht riep net.http_post aan met 'application/json' als
// DERDE positionele argument, en dat is `params jsonb` — geen content-type. Elke
// run eindigde in "invalid input syntax for type json". De cron is inmiddels op
// named arguments gezet, net als send-daily-reminders die wél werkte.
//
// Drie regels die de opzet bepalen:
//
//  1. NOOIT VÓÓR DE AFSPRAAK. De selectie kijkt alleen naar datums die al
//     voorbij zijn, en er staat een tweede check per rij. Een review-verzoek dat
//     binnenkomt voordat de klant geweest is, is erger dan geen review-verzoek.
//
//  2. GEEN KASSAVERKOPEN. Een losse verkoop is een 0-minuten "afspraak" met
//     is_sale = true. "Hoe was je afspraak?" over een fles shampoo slaat nergens
//     op. Oude rijen missen de vlag, vandaar ook de structurele check.
//
//  3. LOSSTAAND VAN DE FACTUUR. Dit is bewust een aparte mail: de factuur gaat
//     bij het afrekenen de deur uit, dit verzoek pas de dag erna. Zo staat de
//     review-vraag niet in de weg van een betaalverzoek, en andersom.
//
// Het venster is drie dagen breed zodat één mislukte cron-run de mail niet laat
// verdampen; followup_sent voorkomt dat iemand hem twee keer krijgt.
//
// EÉN MAIL PER BEZOEKDAG (03-12-2026). Een klant die op één dag bij twee
// teamleden kwam, heeft vaak twee losse afspraken (09:00 bij de een, 11:30 bij
// de ander). Ze kreeg dan twee mails met elk een eigen link, en haar review
// telde alleen voor het teamlid van de link waarop ze tikte. Nu krijgen alle
// afspraken van één salon + datum + e-mailadres + voornaam samen één mail en
// één link (de voornaam houdt een moeder en dochter onder één adres apart).
// De link hangt aan één afspraak (unieke index); welke afspraken er nog meer
// bij die dag horen, rekent de database zelf uit (review_day_all en
// review_day_appointments, zelfde regels als hier): het formulier vraagt
// sterren voor iedereen van die dag en één review sluit de hele dag af.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { clientKit } from "../_shared/clientMail.ts";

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
// Bezoek in de mail (08-12-2026): "Maandag 7 december om 10:30" in de taal van
// de klant (VS: "Monday, December 7 at 2:30 PM"). Tot dan stond er de kale
// databasevorm "2026-12-07 om 10:30:00".
const visitDay = (ymd: unknown, lang: string, cc?: unknown) => {
  const s = String(ymd ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return usNumDate(s, cc);
  try {
    const d = new Date(`${s}T12:00:00Z`).toLocaleDateString(usDateLoc(lang, cc), { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
    return d.charAt(0).toUpperCase() + d.slice(1);
  } catch { return usNumDate(s, cc); }
};
const clock = (t: unknown, cc?: unknown) => usTime(String(t ?? "").replace(/^(\s*\d{1,2}:\d{2}):\d{2}\s*$/, "$1"), cc);

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY")!;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// Elke run landt in cron_health; de cron-watchdog kijkt daarnaar en slaat alarm
// als een job stilvalt. Nooit weghalen — dit is de enige manier waarop een
// stilgevallen cron opvalt zonder dat iemand het toevallig merkt.
async function recordHealth(status: string, ms: number, processed: number, err?: unknown, job = "send-followups") {
  try {
    await supabase.from("cron_health").insert({
      job_name: job,
      status, duration_ms: ms, items_processed: processed,
      error_message: err ? String(err).slice(0, 500) : null,
    });
  } catch { /* health-logging mag de mail nooit tegenhouden */ }
}

// Alleen de planner mag deze functie starten (audit E2-04): pg_cron stuurt
// x-cron-secret uit de vault (bevestigd door cron_secret_ok()), Vercel de
// CRON_SECRET-env, een handmatige aanroep x-internal-secret (service-role).
// Anders 401 zonder werk. Zelfde check als send-reminders.
const CRON_SECRET = Deno.env.get("CRON_SECRET") || "";
async function cronAuthorized(req: Request): Promise<boolean> {
  const internal = req.headers.get("x-internal-secret") || "";
  if (internal && SUPABASE_SERVICE_KEY && internal === SUPABASE_SERVICE_KEY) return true;
  const cs = req.headers.get("x-cron-secret") || "";
  if (!cs) return false;
  if (CRON_SECRET && cs === CRON_SECRET) return true;
  try {
    const { data, error } = await supabase.rpc("cron_secret_ok", { p_secret: cs });
    return !error && data === true;
  } catch { return false; }
}

// Alles wat de klant zelf intikte (naam bij het boeken) of de salon (naam,
// dienst, teamleden) gaat ge-escapet de HTML in, net als in send-emails. Een
// voornaam als <a href=…> werd anders een klikbare phishinglink in een mail
// van Vellu (E2-10).
function esc(s: unknown): string {
  if (s === null || s === undefined) return "";
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// Hoeveel dagen terug we kijken. 1 = alleen gisteren; meer is puur inhaalmarge
// voor een dag dat de cron niet liep.
const GRACE_DAYS = 3;

const ymd = (d: Date) => d.toISOString().split("T")[0];
const shiftDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };

// De klant leest de mail in de taal waarin hij geboekt heeft; valt die weg, dan
// de taal van het land van de salon (zelfde regel als de rest van de mails).
const DUTCH_COUNTRIES = ["NL", "BE", "AW", "CW", "BQ", "SX"];
// Zonder afspraaktaal: de taal die de salon zelf koos (profiles.salon_lang,
// sinds 12-11-2026), anders het land.
const langFor = (apptLang: string | null, salon: any) => {
  for (const cand of [apptLang, salon?.salon_lang]) {
    const l = String(cand || "").toLowerCase();
    if (l === "nl" || l === "en" || l === "es") return l;
  }
  return DUTCH_COUNTRIES.includes(String(salon?.country_code || "NL").toUpperCase()) ? "nl" : "en";
};

const T = {
  nl: {
    subject: (s: string) => `Hoe was je afspraak bij ${s}?`,
    subjectDay: (s: string) => `Hoe was je bezoek bij ${s}?`,
    // Opbouw van de mail sinds 08-12-2026 (_shared/clientMail.ts): titel, één
    // zin, kaart met de afspraken, stempelkaart, knoppen. pre = de regel die de
    // inbox onder het onderwerp toont.
    title: "Hoe was je afspraak?",
    titleDay: "Hoe was je bezoek?",
    intro: (n: string, s: string) => `${n ? `Hoi ${n}, je` : "Je"} was onlangs bij <strong>${s}</strong>.`,
    pre: "Laat in een halve minuut weten hoe het was.",
    preThanks: (s: string) => `Bedankt voor je bezoek aan ${s}.`,
    ask: "We horen graag hoe het was. Het kost je een halve minuut.",
    cta: "Beoordeel je afspraak",
    ctaDay: "Beoordeel je bezoek",
    ctaGoogle: "Ook op Google",
    googleHint: (s: string) => `Een review op Google helpt ${s} nog meer`,
    rebookQ: "Zin in een nieuwe afspraak?",
    rebook: "Opnieuw boeken",
    at: "om",
  },
  en: {
    subject: (s: string) => `How was your visit to ${s}?`,
    subjectDay: (s: string) => `How was your visit to ${s}?`,
    title: "How was your appointment?",
    titleDay: "How was your visit?",
    intro: (n: string, s: string) => `${n ? `Hi ${n}, you` : "You"} recently visited <strong>${s}</strong>.`,
    pre: "Let us know how it went, in half a minute.",
    preThanks: (s: string) => `Thank you for visiting ${s}.`,
    ask: "We'd love to hear how it went. It takes half a minute.",
    cta: "Rate your appointment",
    ctaDay: "Rate your visit",
    ctaGoogle: "Also on Google",
    googleHint: (s: string) => `A Google review helps ${s} even more`,
    rebookQ: "Fancy another appointment?",
    rebook: "Book again",
    at: "at",
  },
  es: {
    subject: (s: string) => `¿Cómo fue tu cita en ${s}?`,
    subjectDay: (s: string) => `¿Cómo fue tu visita a ${s}?`,
    title: "¿Qué tal tu cita?",
    titleDay: "¿Qué tal tu visita?",
    intro: (n: string, s: string) => `${n ? `Hola ${n}, estuviste` : "Estuviste"} hace poco en <strong>${s}</strong>.`,
    pre: "Cuéntanos cómo fue, en medio minuto.",
    preThanks: (s: string) => `Gracias por tu visita a ${s}.`,
    ask: "Nos encantaría saber cómo fue. Te lleva medio minuto.",
    cta: "Valora tu cita",
    ctaDay: "Valora tu visita",
    ctaGoogle: "También en Google",
    googleHint: (s: string) => `Una reseña en Google ayuda aún más a ${s}`,
    rebookQ: "¿Te apetece otra cita?",
    rebook: "Reservar de nuevo",
    at: "a las",
  },
} as const;

// Zelfde bron en lengte als het annuleertoken in book-appointment: 32 bytes uit
// crypto.getRandomValues, hex. Geen Math.random() — dit token is het enige
// bewijs dat iemand écht bij deze salon is geweest.
function generateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Hoe lang een review-uitnodiging geldig blijft. Ruim, want mensen laten zo'n
// mail weken staan; korter dan "voor altijd", want een slingerend token in een
// oude mailbox hoort een keer te verlopen.
const REVIEW_TOKEN_DAYS = 60;

// Een kassaverkoop herkennen, ook als de is_sale-vlag ontbreekt (rijen van vóór
// die kolom): geen dienst, geen duur, wel productregels.
const isSaleRow = (a: any) =>
  a?.is_sale === true ||
  (!a?.service_id && (parseInt(a?.service_duration) || 0) === 0 &&
    Array.isArray(a?.products) && a.products.length > 0);

// Sorteersleutel voor de tijd ("9:00" -> "09:00"; zonder tijd achteraan), net
// als de volgorde in review_day_appointments.
const hmKey = (time: unknown) => {
  const m = /^\s*(\d{1,2}):(\d{2})/.exec(String(time ?? ""));
  return m ? m[1].padStart(2, "0") + ":" + m[2] : "99:99";
};
// ilike-patroon: `_` en `%` zijn jokers, en `_` komt in e-mailadressen voor.
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);
// Wie is "dezelfde klant" op een bezoekdag: zelfde adres (getrimd, kleine
// letters) én zelfde voornaam (eerste woord, kleine letters). Zo blijven een
// moeder en dochter onder één adres twee klanten. Zelfde regel als
// review_day_mail_key/review_day_name_key in de database.
const mailKey = (s: unknown) => String(s ?? "").trim().toLowerCase();
const nameKey = (s: unknown) => String(s ?? "").trim().replace(/\s+/g, " ").split(" ")[0].toLowerCase();

// Stempelkaart in de mail (12-12-2026, Get Niq'd Up): zelfde regels als de
// trigger tg_appointments_loyalty_stamp en de klantkaart (stampState in
// OwnerApp). Eerder telde de mail "bezoeken % nodig" en miste drie regels:
// alleen gekozen klanten (loyalty_scope 'selected' + loyalty_opt_in), per
// teamlid uitgezet (loyalty_staff_off) en de codes die al zijn uitgegeven.
// Een klant die niet meedoet zag dan toch een kaart, en na een wijziging van
// het aantal bezoeken zag de klant een andere stand dan de salon.
// Adressen zoals de trigger: getrimd en kleine letters (mailKey). De REST-
// filter zoekt ruim (ilike met %) en daarna vergelijken we exact, zodat een
// spatie voor of achter het adres geen bezoeken of klantrijen laat vallen.
// Leeg resultaat = geen blok in de mail.
type StampCard = { name: string; filled: number; need: number; left: number; state: "progress" | "code" | "full"; codePct: number };
// deno-lint-ignore no-explicit-any
async function loyaltyStampCards(sb: any, p: any, ownerId: string, email: string, doneAppts: any[], todayStr: string): Promise<StampCard[]> {
  const need = parseInt(p?.loyalty_visits) || 0;
  const pct = parseInt(p?.loyalty_discount_pct) || 0;
  // Zonder percentage geeft de trigger geen codes, dus ook geen kaart tonen.
  if (!p?.loyalty_enabled || need < 1 || pct < 1 || doneAppts.length === 0) return [];
  const mail = mailKey(email);
  if (!mail) return [];
  const loose = `%${likeEscape(mail)}%`;
  const { data: mcRows, error: mcErr } = await sb.from("manual_clients")
    .select("email, loyalty_since, loyalty_opt_in, loyalty_staff_off")
    .eq("owner_id", ownerId).ilike("email", loose);
  if (mcErr) throw mcErr;
  const mine = (mcRows || []).filter((m: any) => mailKey(m.email) === mail);
  // Alleen gekozen klanten: zonder vinkje op de klantkaart geen stempels.
  if (String(p.loyalty_scope || "all") === "selected" && !mine.some((m: any) => m.loyalty_opt_in === true)) return [];
  // Ingangsdatum van de klant (laatste wint bij dubbele rijen), anders de salondatum.
  const own = mine.map((m: any) => String(m.loyalty_since || "")).filter(Boolean).sort().pop();
  const since: string | null = own || p.loyalty_since || null;
  // Per teamlid: iedereen met een deel in de afgeronde afspraken van deze dag;
  // zonder breakdown telt de vaste stylist. Uitgezette stylisten vallen af.
  let staffIds: (string | null)[] = [null];
  if (p.loyalty_per_staff) {
    const isId = (x: unknown) => typeof x === "string" && /^[0-9a-fA-F-]{36}$/.test(x);
    const ids = new Set<string>();
    for (const d of doneAppts) {
      const bd = Array.isArray(d.service_breakdown) ? d.service_breakdown.map((q: any) => q?.staff_id).filter(isId) : [];
      if (bd.length > 0) bd.forEach((x: string) => ids.add(x));
      else if (isId(d.staff_id)) ids.add(d.staff_id);
    }
    const off = new Set<string>(mine.flatMap((m: any) => Array.isArray(m.loyalty_staff_off) ? m.loyalty_staff_off : []));
    staffIds = [...ids].filter((x) => !off.has(x));
    if (staffIds.length === 0) return [];
  }
  let vq = sb.from("appointments").select("id, client_email, staff_id, service_breakdown")
    .eq("owner_id", ownerId).ilike("client_email", loose)
    .eq("status", "completed").or("is_sale.is.null,is_sale.eq.false");
  if (since) vq = vq.gte("date", since);
  const { data: visitRows, error: vErr } = await vq;
  if (vErr) throw vErr;
  const rows = (visitRows || []).filter((a: any) => mailKey(a.client_email) === mail);
  // Alle stempelkaartcodes van deze klant. Als uitgegeven tellen alleen codes
  // vanaf de ingangsdatum (eerdere horen bij de vorige kaart; zelfde regel als
  // de trigger en issuedSince in OwnerApp). Een open code telt altijd, net als
  // op de klantkaart (loyaltyCodes).
  // Dag van uitgifte op de klok van de salon (zoals loyalty_card_counts).
  const issueFmt = new Intl.DateTimeFormat("en-CA", { timeZone: tzFor(p?.country_code, p?.timezone), year: "numeric", month: "2-digit", day: "2-digit" });
  const issueDay = (ts: any) => (ts ? issueFmt.format(new Date(ts)) : "");
  const { data: codeRows, error: cErr } = await sb.from("birthday_discount_codes")
    .select("staff_id, created_at, used_at, expires_on, discount_pct")
    .eq("owner_id", ownerId).eq("client_email", mail).eq("kind", "loyalty");
  if (cErr) throw cErr;
  // Stempels met de hand (papieren kaart, +1/-1; 12-12-2026): tellen mee vanaf
  // de ingangsdatum (created_on is een salondatum), per kaart (null = salon).
  // Zelfde regel als loyalty_card_counts in de database.
  const { data: adjRows, error: aErr } = await sb.from("loyalty_stamp_adjustments")
    .select("staff_id, delta, created_on")
    .eq("owner_id", ownerId).eq("client_email", mail);
  if (aErr) throw aErr;
  const adjOf = (sid: string | null) => (adjRows || [])
    .filter((d: any) => (d.staff_id || null) === sid && (!since || String(d.created_on || "") >= since))
    .reduce((n: number, d: any) => n + (Number(d.delta) || 0), 0);
  const names: Record<string, string> = {};
  const realIds = staffIds.filter((x): x is string => !!x);
  if (realIds.length > 0) {
    const { data: staffRows } = await sb.from("staff_members").select("id, name").in("id", realIds);
    for (const s of staffRows || []) names[s.id] = String(s.name || "");
  }
  const involves = (a: any, sid: string) => a.staff_id === sid || (Array.isArray(a.service_breakdown) && a.service_breakdown.some((q: any) => q?.staff_id === sid));
  const cards: StampCard[] = [];
  for (const sid of staffIds) {
    const visits = sid ? rows.filter((a: any) => involves(a, sid)).length : rows.length;
    // 0 bezoeken = de telling klopt niet (een afgeronde afspraak van deze dag
    // hoort er altijd bij); dan liever geen kaart dan een verkeerde.
    if (visits < 1) continue;
    // Stempels op de kaart: bezoeken + met de hand, nooit onder nul.
    const total = Math.max(0, visits + adjOf(sid));
    const codes = (codeRows || []).filter((b: any) => (b.staff_id || null) === sid);
    const issued = codes.filter((b: any) => !since || issueDay(b.created_at) >= since).length;
    // Open code met de laatste vervaldatum, zoals de klantkaart (loyaltyCodes).
    const openCode = codes.filter((b: any) => !b.used_at && b.expires_on && String(b.expires_on) >= todayStr)
      .sort((a: any, b: any) => String(b.expires_on).localeCompare(String(a.expires_on)))[0] || null;
    const open = !!openCode;
    const name = sid ? (names[sid] || "") : "";
    // stampState uit OwnerApp: vol zonder code = de code komt bij het volgende
    // afgeronde bezoek; met een open code op een volle kaart = code in de mail.
    if (Math.floor(total / need) > issued) { cards.push({ name, filled: need, need, left: 0, state: "full", codePct: 0 }); continue; }
    const left = Math.max(1, (issued + 1) * need - total);
    const justFull = open && total > 0 && total % need === 0;
    // De code noemt zijn eigen percentage (de salon kan het intussen hebben gewijzigd).
    cards.push({ name, filled: justFull ? need : Math.max(0, need - left), need, left, state: justFull ? "code" : "progress", codePct: justFull ? (parseInt(openCode?.discount_pct) || 0) : 0 });
  }
  return cards;
}

// ── VROEGE RUN (12-12-2026, feedback van een salon) ──────────────────────
// Een salon kan kiezen: de dag erna (NULL, zoals altijd), direct na het bezoek
// (0), 2 uur later (120) of een eigen aantal hele uren (60-720, "Anders" in de
// app), in profiles.review_request_delay (minuten; database 0-720). De
// vroege run stuurt ALLEEN voor een bezoek waarvan elke afspraak op Voltooid
// staat (appointments.completed_at, gezet door een trigger): zo krijgt een
// no-show nooit "hoe was het?" en telt de stempel van vandaag al mee. Het
// moment = het laatste van (einde afspraak, Voltooid gezet) + de gekozen
// minuten, dus ook nooit tijdens de behandeling als de salon vooraf op
// Voltooid tikt. Tussen 21:00 en 08:00 (salontijd) gaat er niets uit; dan
// volgt de mail de ochtend erna. Wat de vroege run niet verstuurt (niet op
// Voltooid gezet, of later afgerond dan gisteren), stuurt de dagrun de dag
// erna, precies zoals voorheen; followup_sent voorkomt dubbel.
// De dagrun (10:30 UTC) valt op de eilanden om 06:30 en in de VS 's nachts.
// Een afgerond bezoek van een salon met een eigen moment laat hij dan liggen
// voor de vroege run (vanaf 08:00), anders kwam het toch in de stille uren.
// Ligt de vroege run stil, dan neemt de dagrun van de dag erna het mee.
const QUIET_FROM_HOUR = 21;
const QUIET_UNTIL_HOUR = 8;
// Zelfde tijdzones als tzFor() in book-appointment en src/shared.jsx (samen
// wijzigen).
const TZ_BY_COUNTRY: Record<string, string> = {
  NL: "Europe/Amsterdam", BE: "Europe/Brussels", GB: "Europe/London",
  AW: "America/Curacao", CW: "America/Curacao", BQ: "America/Curacao", SX: "America/Curacao",
  US: "America/New_York",
};
const SALON_TZS: Record<string, string[]> = {
  US: ["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu"],
};
const tzFor = (code?: string | null, tz?: string | null) => {
  const cc = String(code || "").toUpperCase();
  if (tz && (SALON_TZS[cc] || []).includes(tz)) return tz;
  return TZ_BY_COUNTRY[cc] || "Europe/Amsterdam";
};
// De wandklok van de salon als minuten (Date.UTC over de lokale onderdelen):
// zo vergelijken en tellen we op zonder tijdzonerekenen.
const wallParts = (d: Date, tz: string) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d);
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { y: g("year"), m: g("month"), d: g("day"), h: g("hour") % 24, mi: g("minute") };
};
const wallMin = (d: Date, tz: string) => { const p = wallParts(d, tz); return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) / 60000; };
const wallYmd = (d: Date, tz: string) => { const p = wallParts(d, tz); return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`; };
// Datum + "HH:MM" als wandklokminuten.
const slotMin = (date: string, hm: string) => {
  const [y, m, d] = String(date).split("-").map(Number);
  const mm = /^(\d{2}):(\d{2})$/.exec(hm);
  return Date.UTC(y, m - 1, d, mm ? Number(mm[1]) : 0, mm ? Number(mm[2]) : 0) / 60000;
};
// Duur zoals book-appointment rekent: 0 of leeg telt als 60 minuten.
const durMin = (v: unknown) => { const n = parseInt(String(v ?? "")); return n > 0 ? n : 60; };

serve(async (req) => {
  if (!(await cronAuthorized(req))) {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: { "Content-Type": "application/json" } });
  }
  const t0 = Date.now();
  // Vroege run of de gewone dagrun: de cron stuurt {"mode":"early"} mee.
  let early = false;
  try { const b = await req.json(); early = b?.mode === "early"; } catch { /* lege body = dagrun */ }
  const job = early ? "send-followups-early" : "send-followups";
  try {
    const todayStr = ymd(new Date());
    const fromStr = ymd(shiftDays(-GRACE_DAYS));
    const untilStr = ymd(shiftDays(-1));

    // Salons met een eigen moment, met hun tijdzone en de wandklok van nu
    // (datum, uur en minuten van de salon). De vroege run werkt alleen voor
    // hen; de dagrun gebruikt de lijst om stille uren te respecteren.
    const earlyBy = new Map<string, { delay: number; tz: string; today: string; yesterday: string; now: number; hour: number }>();
    {
      const { data: es, error: esErr } = await supabase.from("profiles")
        .select("id, review_request_delay, country_code, timezone")
        .not("review_request_delay", "is", null)
        .is("deactivated_at", null);
      if (esErr) {
        console.error("Error fetching early salons:", esErr);
        if (early) {
          await recordHealth("error", Date.now() - t0, 0, esErr.message, job);
          return new Response(JSON.stringify({ error: esErr.message }), { status: 500 });
        }
        // Dagrun: zonder de lijst gewoon versturen zoals altijd.
      }
      const nowD = new Date();
      for (const s of es || []) {
        const delay = Number(s.review_request_delay);
        if (!Number.isFinite(delay) || delay < 0) continue;
        const tz = tzFor(s.country_code, s.timezone);
        earlyBy.set(s.id, {
          delay: Math.min(delay, 720), tz,
          today: wallYmd(nowD, tz),
          yesterday: wallYmd(new Date(nowD.getTime() - 24 * 60 * 60 * 1000), tz),
          now: wallMin(nowD, tz),
          hour: wallParts(nowD, tz).h,
        });
      }
      if (early && earlyBy.size === 0) {
        await recordHealth("success", Date.now() - t0, 0, undefined, job);
        return new Response(JSON.stringify({ success: true, mode: "early", sent: 0, salons: 0 }), { headers: { "Content-Type": "application/json" } });
      }
    }

    const SELECT = "id, owner_id, date, time, service_name, client_name, client_email, lang, status, is_sale, service_id, service_duration, products, staff_id, service_breakdown, completed_at, profiles(business_name, slug, accent_color, logo_url, country_code, salon_lang, google_place_id, loyalty_enabled, loyalty_visits, loyalty_discount_pct, loyalty_since, loyalty_per_staff, loyalty_scope, deactivated_at, timezone)";
    // IS NOT TRUE: de kolom mag NULL zijn (default false).
    let apptQuery: any = supabase.from("appointments").select(SELECT).not("followup_sent", "is", true);
    apptQuery = early
      // Ruim venster in UTC-datums; de echte grens (gisteren of vandaag in
      // salontijd) staat per rij hieronder.
      ? apptQuery.in("owner_id", [...earlyBy.keys()]).eq("status", "completed").not("completed_at", "is", null)
          .gte("date", ymd(shiftDays(-2))).lte("date", ymd(shiftDays(1)))
      : apptQuery.gte("date", fromStr).lte("date", untilStr).not("status", "in", '("cancelled","no_show")');
    const { data: appointments, error } = await apptQuery;

    if (error) {
      console.error("Error fetching appointments:", error);
      await recordHealth("error", Date.now() - t0, 0, error.message, job);
      return new Response(JSON.stringify({ error: error.message }), { status: 500 });
    }

    let sent = 0, skipped = 0, failed = 0, waiting = 0;
    // Noemt een reviewmail "je code staat in je mail"? Dan ook in de vroege
    // run het vangnet van loyalty-notify draaien (zie onderaan).
    let codeInMail = false;
    // Eerst per afspraak de deurchecks, dan groeperen per bezoekdag:
    // salon + datum + e-mailadres (zonder hoofdletters/spaties) + voornaam.
    const days = new Map<string, any[]>();
    for (const appt of appointments || []) {
      if (!appt.client_email) { skipped++; continue; }
      // Geen adres-vorm (Eydy zette "." in het e-mailveld, 02-09): Resend
      // weigert met 422, followup_sent blijft false en dezelfde rij kwam drie
      // dagen lang terug — de tweede keer zonder reviewknop, want de token
      // bestond al. Overslaan, net als een leeg adres.
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(appt.client_email).trim())) { skipped++; continue; }
      // Tweede slot op de deur: nooit op of na de dag van de afspraak zelf.
      // De vroege run heeft een eigen slot: alleen gisteren of vandaag in
      // salontijd, overdag, en pas als het hele bezoek voorbij en afgerond is
      // (zie de controle na het groeperen).
      if (!appt.date) { skipped++; continue; }
      if (early) {
        const e = earlyBy.get(appt.owner_id);
        if (!e || (appt.date !== e.today && appt.date !== e.yesterday)) { skipped++; continue; }
        if (e.hour >= QUIET_FROM_HOUR || e.hour < QUIET_UNTIL_HOUR) { waiting++; continue; }
      } else if (appt.date >= todayStr) { skipped++; continue; }
      if (isSaleRow(appt)) { skipped++; continue; }
      // Gedeactiveerde salon (23-10-2026): geen reviewmail, en overslaan vóór
      // de claim zodat followup_sent niet op true gaat.
      if ((appt.profiles as any)?.deactivated_at) { skipped++; continue; }

      const dayKey = `${appt.owner_id}|${appt.date}|${mailKey(appt.client_email)}|${nameKey(appt.client_name)}`;
      const list = days.get(dayKey);
      if (list) list.push(appt); else days.set(dayKey, [appt]);
    }

    // Vroege run: een bezoek gaat pas mee als ELKE afspraak van die klant op
    // die dag (niet geannuleerd of no-show) op Voltooid staat, en het moment
    // voorbij is: het laatste van (einde afspraak, Voltooid gezet) + de
    // gekozen minuten. Komt er die dag nog een afspraak, dan wachten we; zet
    // de salon die nooit op Voltooid, dan neemt de dagrun het morgen over.
    // Een kassaverkoop (duur 0, telt als 60) hoort niet bij het bezoek: een
    // shampoo die bij het afrekenen wordt aangeslagen schoof de mail anders
    // een uur op. Mislukt de dagcontrole, dan wacht het bezoek (vroege run:
    // 'degraded') of gaat het gewoon mee (dagrun).
    const dayCache = new Map<string, any[] | null>();
    let checkFailed = 0;
    // deno-lint-ignore no-explicit-any
    const earlyDue = async (a0: any, e: { delay: number; tz: string }): Promise<number> => {
      const ck = `${a0.owner_id}|${a0.date}`;
      if (!dayCache.has(ck)) {
        const { data: dr, error: drErr } = await supabase.from("appointments")
          .select("id, client_email, client_name, status, completed_at, time, service_duration, is_sale, service_id, products")
          .eq("owner_id", a0.owner_id).eq("date", a0.date);
        if (drErr) { console.error("early day check failed:", ck, drErr.message); checkFailed++; }
        dayCache.set(ck, drErr ? null : (dr || []));
      }
      const rows = dayCache.get(ck);
      const visit = (rows || []).filter((r: any) =>
        mailKey(r.client_email) === mailKey(a0.client_email) && nameKey(r.client_name) === nameKey(a0.client_name) &&
        !["cancelled", "no_show"].includes(String(r.status || "")) && !isSaleRow(r));
      const ready = !!rows && visit.length > 0 && visit.every((r: any) => r.status === "completed" && r.completed_at);
      return ready
        ? Math.max(...visit.map((r: any) => Math.max(
            // Zonder tijd geen eindmoment: dan telt alleen Voltooid.
            hmKey(r.time) === "99:99" ? -Infinity : slotMin(a0.date, hmKey(r.time)) + durMin(r.service_duration),
            wallMin(new Date(r.completed_at), e.tz),
          ))) + e.delay
        : Infinity;
    };
    if (early) {
      for (const [key, group] of [...days.entries()]) {
        const e = earlyBy.get(group[0].owner_id)!;
        if (!(e.now >= (await earlyDue(group[0], e)))) { days.delete(key); waiting += group.length; }
      }
    } else if (earlyBy.size > 0) {
      // Dagrun in de stille uren van de salon (06:30 op de eilanden): een
      // afgerond bezoek van gisteren of vandaag gaat naar de vroege run.
      for (const [key, group] of [...days.entries()]) {
        const a0 = group[0];
        const e = earlyBy.get(a0.owner_id);
        if (!e || !(e.hour >= QUIET_FROM_HOUR || e.hour < QUIET_UNTIL_HOUR)) continue;
        if (a0.date !== e.today && a0.date !== e.yesterday) continue;
        if ((await earlyDue(a0, e)) === Infinity) continue;
        days.delete(key); waiting += group.length;
      }
    }

    for (const group of days.values()) {
      group.sort((x: any, y: any) => hmKey(x.time).localeCompare(hmKey(y.time)) || String(x.id).localeCompare(String(y.id)));

      // Eerst claimen, dan pas mailen (E2-04): twee runs tegelijk lazen
      // dezelfde rij en stuurden allebei. Alleen wie de vlag omzet, mailt; een
      // mislukte mail geeft de claim verderop terug. Sinds 03-12 de hele dag
      // in één update.
      const { data: claimedRows, error: claimErr } = await supabase
        .from("appointments")
        .update({ followup_sent: true })
        .in("id", group.map((a: any) => a.id))
        .not("followup_sent", "is", true)
        .select("id");
      if (claimErr) { console.error("followup claim failed:", group.map((a: any) => a.id).join(","), claimErr.message); skipped += group.length; continue; }
      const claimedSet = new Set((claimedRows || []).map((r: any) => r.id));
      const appts = group.filter((a: any) => claimedSet.has(a.id));
      skipped += group.length - appts.length;
      if (appts.length === 0) continue;
      const claimedIds: string[] = appts.map((a: any) => a.id);
      const appt = appts[0];
      const clientEmail = String(appt.client_email).trim();
      const releaseClaim = () => supabase.from("appointments").update({ followup_sent: false }).in("id", claimedIds);

      // Alle afspraken van deze bezoekdag, welke status ook (zelfde regel als
      // review_day_all in de database). Per salon per dag een handvol rijen;
      // adres en voornaam vergelijken we hier, niet met ilike, zodat een
      // opgeslagen adres met spaties eromheen ook meetelt.
      const { data: dayRows, error: dayErr } = await supabase
        .from("appointments")
        .select("id, client_email, client_name, status, followup_sent, followup_sent_at")
        .eq("owner_id", appt.owner_id)
        .eq("date", appt.date);
      if (dayErr) {
        console.error("followup day check failed:", claimedIds.join(","), dayErr.message);
        await releaseClaim();
        skipped += appts.length;
        continue;
      }
      const sameDay = (dayRows || []).filter((r: any) =>
        mailKey(r.client_email) === mailKey(appt.client_email) && nameKey(r.client_name) === nameKey(appt.client_name));
      const dayAllIds: string[] = Array.from(new Set([...claimedIds, ...sameDay.map((r: any) => r.id)]));
      // Kreeg deze dag al een reviewmail? Bv. een afspraak die de salon pas
      // later voor die dag invoerde. Dan geen tweede mail: de link van die
      // eerste mail dekt deze afspraak ook. Alleen een ECHT verstuurde mail
      // telt (followup_sent_at); followup_sent zonder tijdstip is de claim
      // van een run die op dit moment mailt. Dan geven we onze claim terug en
      // kijkt de volgende run (binnen GRACE_DAYS) opnieuw, anders konden twee
      // runs elkaars claim voor een mail aanzien en mailde niemand.
      const others = sameDay.filter((r: any) => !claimedSet.has(r.id) && r.followup_sent === true &&
        !["cancelled", "no_show"].includes(String(r.status || "")));
      if (others.some((r: any) => !r.followup_sent_at)) {
        await releaseClaim();
        skipped += appts.length;
        continue;
      }
      if (others.length > 0) {
        await supabase.from("appointments").update({ followup_sent_at: new Date().toISOString() }).in("id", claimedIds);
        skipped += appts.length;
        continue;
      }

      const p: any = appt.profiles || {};
      const salonName = p.business_name || "de salon";
      // Ge-escapete varianten voor in de HTML (E2-10).
      const eSalon = esc(salonName);
      const slug = p.slug || "";
      const accent = /^#[0-9a-f]{6}$/i.test(String(p.accent_color || "")) ? p.accent_color : "#c9a96e";
      const lang = langFor(appts.find((a: any) => a.lang)?.lang ?? null, p);
      const t = T[lang as keyof typeof T];
      const multi = appts.length > 1;

      // ?review=true kón nooit werken: de app geeft bewust een leeg e-mailadres
      // door (een ?email=-parameter is te vervalsen) terwijl de RLS-regel op
      // reviews een niet-leeg adres én een afgeronde afspraak eist. Elke insert
      // liep dus stuk. Nu krijgt elke uitnodiging een eigen token; submit_review
      // wisselt dat token in voor de identiteit die wij hier vastleggen.
      let reviewUrl = "";
      try {
        // Eén link voor de hele dag. Eén token per afspraak (unique index):
        // staat er van een vorige run (mail mislukt ná het aanmaken) of van
        // request-review-link al een geldige link bij een van de afspraken,
        // dan die hergebruiken; anders een nieuwe bij de eerste afspraak
        // zonder link; hebben ze allemaal al een verlopen link, dan de eerste
        // daarvan verversen. Is de dag al beoordeeld (bv. via "Schrijf een
        // review" op de boekingspagina), dan geen knop.
        // "Al beoordeeld" kijkt naar ALLE afspraken van de dag (ook een
        // geannuleerde of een die niet in deze run zit), net als
        // review_day_reviewed; hergebruiken alleen een link van onze eigen.
        const nowMs = Date.now();
        const [{ data: tokRows, error: tokErr }, { data: revRows, error: revErr }] = await Promise.all([
          supabase.from("review_tokens").select("token, appointment_id, used_at, expires_at").in("appointment_id", dayAllIds),
          supabase.from("reviews").select("id").in("appointment_id", dayAllIds).limit(1),
        ]);
        if (tokErr) throw tokErr;
        if (revErr) throw revErr;
        const dayToks: any[] = tokRows || [];
        const toks: any[] = dayToks.filter((r) => claimedSet.has(r.appointment_id));
        const dayReviewed = (revRows || []).length > 0 || dayToks.some((r) => r.used_at);
        if (!dayReviewed) {
          let token = toks.find((r) => !r.used_at && new Date(r.expires_at).getTime() > nowMs)?.token as string | undefined;
          if (!token) {
            token = generateToken();
            const expiresAt = new Date(nowMs + REVIEW_TOKEN_DAYS * 24 * 60 * 60 * 1000).toISOString();
            const free = appts.find((a: any) => !toks.some((r) => r.appointment_id === a.id));
            if (free) {
              const { error: tokenError } = await supabase.from("review_tokens").insert({
                token,
                appointment_id: free.id,
                owner_id: free.owner_id,
                client_email: free.client_email,
                expires_at: expiresAt,
              });
              if (tokenError) throw tokenError;
            } else {
              const { data: refreshed, error: refreshErr } = await supabase.from("review_tokens")
                .update({ token, expires_at: expiresAt, created_at: new Date(nowMs).toISOString() })
                .eq("token", toks[0].token)
                .is("used_at", null)
                .select("token");
              if (refreshErr) throw refreshErr;
              if (!refreshed || refreshed.length === 0) throw new Error("review token refresh: niets bijgewerkt");
            }
          }
          reviewUrl = `https://vellu.cc/${slug}?review=${token}`;
        }
      } catch (tokenErr) {
        // Bewuste keuze: de mail gaat wél de deur uit, zonder reviewknop. De
        // rest (bedankje, Google-review, opnieuw boeken) heeft op zichzelf
        // waarde, en followup_sent gaat daarna op true — dus de klant krijgt
        // deze mail niet alsnog dubbel. Wel loggen, want structureel falen hier
        // betekent stilzwijgend geen enkele eigen review meer.
        console.error("Review token aanmaken mislukt (mail gaat zonder reviewknop):", claimedIds.join(","), tokenErr);
      }
      const rebookUrl = `https://vellu.cc/${slug}`;
      const k = clientKit(accent);
      // Zonder geldig token geen knop: een link die gegarandeerd op een foutmelding
      // uitkomt is slechter dan geen link. De uitnodigende zin gaat dan mee weg.
      const reviewBlock = reviewUrl
        ? k.para(t.ask) + k.btn(reviewUrl, multi ? t.ctaDay : t.cta)
        : "";
      // Heeft de salon een Google-vestiging gekoppeld, dan komt daar een TWEEDE
      // knop bij. Niet in plaats van de eigen review: die komt op de
      // boekingspagina te staan en werkt ook voor salons zonder Google-profiel.
      const googleBlock = p.google_place_id
        ? (reviewUrl ? k.space(4) : "") + k.btn2(`https://search.google.com/local/writereview?placeid=${encodeURIComponent(p.google_place_id)}`, t.ctaGoogle) + k.note(t.googleHint(eSalon))
        : "";
      // Stempelkaart: de klant ziet na elk bezoek waar ze staat (regels: zie
      // loyaltyStampCards). Vol = de code is al apart gemaild (loyalty-notify).
      // Lukt het tellen niet, dan gaat de mail zonder kaart de deur uit.
      let loyaltyBlock = "";
      try {
        // Afgeronde afspraken van deze dag (bij een bezoekdag met meer
        // afspraken telt elke afgeronde mee voor wie er een stempel bij krijgt).
        const doneAppts = appts.filter((a: any) => a.status === "completed");
        const cards = await loyaltyStampCards(supabase, p, appt.owner_id, String(doneAppts[0]?.client_email || ""), doneAppts, todayStr);
        if (cards.some((c) => c.state === "code")) codeInMail = true;
        const pct = parseInt(p.loyalty_discount_pct) || 0;
        loyaltyBlock = cards.map(({ name, filled, need, left, state, codePct }) => {
          const bij = name ? (lang === "nl" ? ` bij ${esc(name)}` : lang === "es" ? ` con ${esc(name)}` : ` with ${esc(name)}`) : "";
          const line = state === "code"
            ? (lang === "nl" ? `Je stempelkaart${bij} is vol. Je code voor ${codePct || pct}% korting staat in je mail.` : lang === "es" ? `Tu tarjeta de fidelidad${bij} está completa. Tu código de ${codePct || pct}% de descuento está en tu correo.` : `Your loyalty card${bij} is full. Your ${codePct || pct}% code is in your inbox.`)
            : state === "full"
            ? (lang === "nl" ? `Je stempelkaart${bij} is vol. Je code voor ${pct}% korting komt na je volgende bezoek.` : lang === "es" ? `Tu tarjeta de fidelidad${bij} está completa. Tu código de ${pct}% de descuento llega después de tu próxima visita.` : `Your loyalty card${bij} is full. Your ${pct}% code comes after your next visit.`)
            : (lang === "nl" ? `Stempelkaart${bij}: ${filled} van ${need} bezoeken. Nog ${left} tot ${pct}% korting.` : lang === "es" ? `Tarjeta de fidelidad${bij}: ${filled} de ${need} visitas. ${left === 1 ? "Falta" : "Faltan"} ${left} para ${pct}% de descuento.` : `Loyalty card${bij}: ${filled} of ${need} visits. ${left} more to ${pct}% off.`);
          return k.stampCard(filled, need, line);
        }).join("");
        // Knop naar de eigen stempelkaart (12-12-2026). Lukt de link niet,
        // dan gaat de kaart zonder knop mee.
        if (cards.length > 0) {
          const { data: cardTok, error: tokErr } = await supabase.rpc("loyalty_card_token_for", { p_owner: appt.owner_id, p_email: mailKey(String(doneAppts[0]?.client_email || "")) });
          if (tokErr) console.error("Stempelkaartlink overgeslagen:", claimedIds.join(","), tokErr);
          else if (/^[0-9a-f]{64}$/.test(String(cardTok || ""))) {
            loyaltyBlock += k.btn2(`https://www.vellu.cc/card/${cardTok}?l=${lang}`, lang === "nl" ? "Bekijk je stempelkaart" : lang === "es" ? "Ver tu tarjeta de fidelidad" : "View your loyalty card");
          }
        }
      } catch (loyaltyErr) {
        console.error("Stempelkaart in de mail overgeslagen:", claimedIds.join(","), loyaltyErr);
        loyaltyBlock = "";
      }

      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${RESEND_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: "Vellu <noreply@vellu.cc>",
            to: [clientEmail],
            subject: multi ? t.subjectDay(salonName) : t.subject(salonName),
            // Logo van de salon bovenaan (anders de naam), afspraken als kaart
            // met een schaartje per regel, opnieuw boeken als link in de
            // slotzin, onderaan "salon via Vellu".
            html: k.doc({
              pre: reviewUrl ? t.pre : t.preThanks(salonName),
              logo: /^https?:\/\//i.test(String(p.logo_url || "")) ? String(p.logo_url) : null,
              name: salonName,
            },
              k.head("hstar", multi ? t.titleDay : t.title, t.intro(esc((appts.find((a: any) => String(a.client_name || "").trim())?.client_name || "").trim().split(" ")[0] || ""), eSalon))
              + k.card(appts.map((a: any) => ["scissors", k.val(esc(a.service_name || "")) + k.sub(`${esc(visitDay(a.date, lang, p.country_code))} ${t.at} ${esc(clock(a.time, p.country_code))}`)] as [string, string]))
              + loyaltyBlock
              + reviewBlock
              + googleBlock
              + k.foot(`${t.rebookQ} ${k.link(rebookUrl, t.rebook)}`,
                `${eSalon} via Vellu · <a class="vl-ac" href="https://vellu.cc" style="color:${k.AC};text-decoration:none;">vellu.cc</a>`)),
          }),
        });

        if (res.ok) {
          await supabase
            .from("appointments")
            .update({ followup_sent: true, followup_sent_at: new Date().toISOString() })
            .in("id", claimedIds);
          sent++;
        } else {
          console.error("Resend error:", await res.text());
          failed++;
          // Claim teruggeven: de volgende run (binnen GRACE_DAYS) probeert opnieuw.
          await releaseClaim();
        }
      } catch (emailError) {
        console.error("Email send error:", emailError);
        failed++;
        await releaseClaim();
      }
    }

    // Vangnet voor de stempelkaart: codes die de trigger maakte maar die de
    // app niet heeft laten mailen (verbinding weg, oude bundle) gaan nu alsnog.
    // In de dagrun altijd; in de vroege run alleen als een mail net "je code
    // staat in je mail" zei (vroeger liep het vangnet seconden na de
    // reviewmail, nu moet dat zo blijven). Niet elk kwartier zonder reden:
    // mislukte mails worden zo niet 96 keer per dag opnieuw geprobeerd.
    if (!early || codeInMail) try {
      const r = await fetch(`${SUPABASE_URL}/functions/v1/loyalty-notify`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-internal-secret": SUPABASE_SERVICE_KEY },
        body: "{}",
      });
      if (!r.ok) console.error("loyalty-notify sweep:", r.status, await r.text().catch(() => ""));
    } catch (e) { console.error("loyalty-notify sweep failed:", e); }

    // Alles mislukt = 'error' (cron-watchdog mailt), een deel = 'degraded'
    // (E2-09). Tot 05-10-2026 altijd 'success', ook als Resend alles weigerde.
    // Vroege run: een mislukte dagcontrole houdt mails tegen zonder fout te
    // geven, dus ook dat is 'degraded' (de dagrun stuurt ze dan morgen).
    const attempts = sent + failed;
    const checkBad = early && checkFailed > 0;
    await recordHealth(
      attempts > 0 && failed === attempts ? "error" : failed > 0 || checkBad ? "degraded" : "success",
      Date.now() - t0,
      sent,
      [failed > 0 ? `${failed} van ${attempts} reviewmails mislukt` : "", checkBad ? `${checkFailed} dagcontrole(s) mislukt` : ""].filter(Boolean).join("; ") || null,
      job,
    );
    return new Response(
      JSON.stringify(early
        ? { success: true, mode: "early", sent, skipped, waiting, failed, salons: earlyBy.size, total: appointments?.length || 0 }
        : { success: true, sent, skipped, waiting, failed, window: `${fromStr}..${untilStr}`, total: appointments?.length || 0 }),
      { headers: { "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("Function error:", err);
    await recordHealth("error", Date.now() - t0, 0, err, job);
    return new Response(JSON.stringify({ error: String(err) }), { status: 500 });
  }
});
