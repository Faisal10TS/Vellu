// supabase/functions/send-followups/index.ts
//
// Vraagt de klant om een review NA het bezoek. Cron: dagelijks 10:30 UTC.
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

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY")!;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// Elke run landt in cron_health; de cron-watchdog kijkt daarnaar en slaat alarm
// als een job stilvalt. Nooit weghalen — dit is de enige manier waarop een
// stilgevallen cron opvalt zonder dat iemand het toevallig merkt.
async function recordHealth(status: string, ms: number, processed: number, err?: unknown) {
  try {
    await supabase.from("cron_health").insert({
      job_name: "send-followups",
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
    hi: (n: string) => n ? `Hoi ${n},` : "Hoi,",
    intro: (s: string) => `Je was onlangs bij <strong>${s}</strong>:`,
    ask: "We horen graag hoe het was — het kost je een halve minuut.",
    cta: "Beoordeel je afspraak",
    ctaDay: "Beoordeel je bezoek",
    ctaGoogle: "Ook op Google",
    googleHint: (s: string) => `Een review op Google helpt ${s} nog meer`,
    rebook: "Opnieuw boeken →",
    at: "om",
  },
  en: {
    subject: (s: string) => `How was your visit to ${s}?`,
    subjectDay: (s: string) => `How was your visit to ${s}?`,
    hi: (n: string) => n ? `Hi ${n},` : "Hi,",
    intro: (s: string) => `You recently visited <strong>${s}</strong>:`,
    ask: "We'd love to hear how it went — it takes half a minute.",
    cta: "Rate your appointment",
    ctaDay: "Rate your visit",
    ctaGoogle: "Also on Google",
    googleHint: (s: string) => `A Google review helps ${s} even more`,
    rebook: "Book again →",
    at: "at",
  },
  es: {
    subject: (s: string) => `¿Cómo fue tu cita en ${s}?`,
    subjectDay: (s: string) => `¿Cómo fue tu visita a ${s}?`,
    hi: (n: string) => n ? `Hola ${n},` : "Hola,",
    intro: (s: string) => `Estuviste hace poco en <strong>${s}</strong>:`,
    ask: "Nos encantaría saber cómo fue — te lleva medio minuto.",
    cta: "Valora tu cita",
    ctaDay: "Valora tu visita",
    ctaGoogle: "También en Google",
    googleHint: (s: string) => `Una reseña en Google ayuda aún más a ${s}`,
    rebook: "Reservar de nuevo →",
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

serve(async (req) => {
  if (!(await cronAuthorized(req))) {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: { "Content-Type": "application/json" } });
  }
  const t0 = Date.now();
  try {
    const todayStr = ymd(new Date());
    const fromStr = ymd(shiftDays(-GRACE_DAYS));
    const untilStr = ymd(shiftDays(-1));

    const { data: appointments, error } = await supabase
      .from("appointments")
      .select("id, owner_id, date, time, service_name, client_name, client_email, lang, status, is_sale, service_id, service_duration, products, staff_id, service_breakdown, profiles(business_name, slug, accent_color, country_code, salon_lang, google_place_id, loyalty_enabled, loyalty_visits, loyalty_discount_pct, loyalty_since, loyalty_per_staff, deactivated_at)")
      // IS NOT TRUE: de kolom mag NULL zijn (default false).
      .not("followup_sent", "is", true)
      .gte("date", fromStr)
      .lte("date", untilStr)
      .not("status", "in", '("cancelled","no_show")');

    if (error) {
      console.error("Error fetching appointments:", error);
      await recordHealth("error", Date.now() - t0, 0, error.message);
      return new Response(JSON.stringify({ error: error.message }), { status: 500 });
    }

    let sent = 0, skipped = 0, failed = 0;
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
      if (!appt.date || appt.date >= todayStr) { skipped++; continue; }
      if (isSaleRow(appt)) { skipped++; continue; }
      // Gedeactiveerde salon (23-10-2026): geen reviewmail, en overslaan vóór
      // de claim zodat followup_sent niet op true gaat.
      if ((appt.profiles as any)?.deactivated_at) { skipped++; continue; }

      const dayKey = `${appt.owner_id}|${appt.date}|${mailKey(appt.client_email)}|${nameKey(appt.client_name)}`;
      const list = days.get(dayKey);
      if (list) list.push(appt); else days.set(dayKey, [appt]);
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
      // Zonder geldig token geen knop: een link die gegarandeerd op een foutmelding
      // uitkomt is slechter dan geen link. De uitnodigende zin gaat dan mee weg.
      const reviewBlock = reviewUrl
        ? `<p style="font-size: 14px; color: #555; line-height: 1.6;">${t.ask}</p>
                <div style="text-align: center; margin: 24px 0;">
                  <a href="${esc(reviewUrl)}" style="display: inline-block; background: ${accent}; color: #0d0b0a; padding: 14px 32px; border-radius: 100px; text-decoration: none; font-weight: 600; font-size: 13px; letter-spacing: 0.06em; text-transform: uppercase;">${multi ? t.ctaDay : t.cta}</a>
                </div>`
        : "";
      // Heeft de salon een Google-vestiging gekoppeld, dan komt daar een TWEEDE
      // knop bij. Niet in plaats van de eigen review: die komt op de
      // boekingspagina te staan en werkt ook voor salons zonder Google-profiel.
      const googleBlock = p.google_place_id
        ? `<div style="text-align:center;margin:12px 0 24px;"><a href="https://search.google.com/local/writereview?placeid=${encodeURIComponent(p.google_place_id)}" style="display:inline-block;border:1px solid #4285f4;color:#4285f4;padding:12px 28px;border-radius:100px;text-decoration:none;font-weight:500;font-size:12px;letter-spacing:0.06em;text-transform:uppercase;">${t.ctaGoogle}</a><div style="font-size:11px;color:#999;margin-top:8px;">${t.googleHint(eSalon)}</div></div>`
        : "";
      // Stempelkaart: de klant ziet na elk bezoek waar ze staat. Zelfde telling
      // als de trigger appointments_loyalty_stamp (afgerond, geen kassaverkoop,
      // sinds loyalty_since). Vol = de code is al apart gemaild (loyalty-notify).
      let loyaltyBlock = "";
      // Afgeronde afspraken van deze dag (bij een bezoekdag met meer afspraken
      // telt elke afgeronde mee voor wie er een stempel bij krijgt).
      const doneAppts = appts.filter((a: any) => a.status === "completed");
      if (p.loyalty_enabled && (parseInt(p.loyalty_visits) || 0) > 0 && doneAppts.length > 0) {
        const need = parseInt(p.loyalty_visits);
        const pct = parseInt(p.loyalty_discount_pct) || 0;
        // Alle afgeronde bezoeken van deze klant (zelfde regels als de trigger),
        // in JS geteld: per teamlid moet er in de breakdown gekeken worden en
        // dat is via de REST-filter niet uit te drukken. Het adres gaat als
        // ilike-patroon mee precies zoals het op de afspraak staat (zoals vóór
        // 03-12): getrimd vond het een adres met een spatie erachter niet terug.
        const mailPattern = likeEscape(String(doneAppts[0].client_email));
        // Ingangsdatum per klant (manual_clients.loyalty_since, 06-10-2026):
        // de online kaart van deze klant begint dan, niet op de salondatum —
        // zelfde regel als de trigger (laatste datum wint bij dubbele rijen).
        let since: string | null = p.loyalty_since || null;
        const { data: mcRows } = await supabase.from("manual_clients").select("loyalty_since")
          .eq("owner_id", appt.owner_id).ilike("email", mailPattern).not("loyalty_since", "is", null);
        const own = (mcRows || []).map((m: any) => String(m.loyalty_since || "")).filter(Boolean).sort().pop();
        if (own) since = own;
        let vq = supabase.from("appointments").select("id, staff_id, service_breakdown")
          .eq("owner_id", appt.owner_id).ilike("client_email", mailPattern)
          .eq("status", "completed").or("is_sale.is.null,is_sale.eq.false");
        if (since) vq = vq.gte("date", since);
        const { data: visitRows } = await vq;
        const rows = visitRows || [];
        const involves = (a: any, sid: string) => a.staff_id === sid || (Array.isArray(a.service_breakdown) && a.service_breakdown.some((q: any) => q?.staff_id === sid));
        // Per teamlid: één regel per stylist die in DIT bezoek iets deed.
        let cards: { name: string; visits: number }[] = [];
        if (p.loyalty_per_staff) {
          const ids = Array.from(new Set(doneAppts.flatMap((d: any) => [...(Array.isArray(d.service_breakdown) ? d.service_breakdown.map((q: any) => q?.staff_id) : []), d.staff_id]).filter((x: any) => typeof x === "string" && x.length === 36)));
          if (ids.length > 0) {
            const { data: staffRows } = await supabase.from("staff_members").select("id, name").in("id", ids);
            cards = ids.map((sid: string) => ({ name: String((staffRows || []).find((s: any) => s.id === sid)?.name || ""), visits: rows.filter((a: any) => involves(a, sid)).length }));
          }
        } else {
          cards = [{ name: "", visits: rows.length }];
        }
        // 0 bezoeken gevonden = de telling klopt niet (een afgeronde afspraak
        // van vandaag hoort er altijd bij); dan liever geen kaart dan "vol".
        cards = cards.filter((k) => k.visits > 0);
        const blocks = cards.map(({ name, visits }) => {
          const inCycle = visits % need; // 0 = zojuist vol
          const bij = name ? (lang === "nl" ? ` bij ${esc(name)}` : lang === "es" ? ` con ${esc(name)}` : ` with ${esc(name)}`) : "";
          const line = inCycle === 0
            ? (lang === "nl" ? `Je stempelkaart${bij} is vol — je code voor ${pct}% korting staat in je mail.` : lang === "es" ? `Tu tarjeta de fidelidad${bij} está completa: tu código de ${pct}% de descuento está en tu correo.` : `Your loyalty card${bij} is full — your ${pct}% code is in your inbox.`)
            : (lang === "nl" ? `Stempelkaart${bij}: ${inCycle} van ${need} bezoeken — nog ${need - inCycle} tot ${pct}% korting.` : lang === "es" ? `Tarjeta de fidelidad${bij}: ${inCycle} de ${need} visitas — faltan ${need - inCycle} para ${pct}% de descuento.` : `Loyalty card${bij}: ${inCycle} of ${need} visits — ${need - inCycle} more to ${pct}% off.`);
          const stamps = Array.from({ length: need }, (_, i) => `<span style="display:inline-block;width:14px;height:14px;border-radius:50%;margin:0 3px;border:1.5px solid ${accent};background:${i < (inCycle === 0 ? need : inCycle) ? accent : "transparent"};"></span>`).join("");
          return `<div style="background:#f8f7f5;border-radius:12px;padding:14px 16px;margin:16px 0;text-align:center;"><div style="margin-bottom:8px;line-height:1;">${stamps}</div><div style="font-size:13px;color:#555;">${line}</div></div>`;
        });
        loyaltyBlock = blocks.join("");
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
            html: `
              <div style="font-family: 'Helvetica Neue', Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 32px 24px; color: #1a1714;">
                <div style="text-align: center; margin-bottom: 32px;">
                  <div style="font-size: 24px; font-weight: 300; letter-spacing: 0.18em; color: ${accent};">vellu</div>
                </div>

                <p style="font-size: 16px; margin-bottom: 8px;">${t.hi(esc((appts.find((a: any) => String(a.client_name || "").trim())?.client_name || "").trim().split(" ")[0] || ""))}</p>

                <p style="font-size: 14px; color: #555; line-height: 1.6;">${t.intro(eSalon)}</p>

                <div style="background: #f8f7f5; border-radius: 12px; padding: 16px; margin: 16px 0;">
                  ${appts.map((a: any, i: number) => `<div style="font-weight: 500;${i > 0 ? " margin-top: 12px;" : ""}">${esc(a.service_name || "")}</div>
                  <div style="font-size: 13px; color: #888; margin-top: 4px;">${esc(usNumDate(a.date, p.country_code))} ${t.at} ${esc(usTime(a.time || "", p.country_code))}</div>`).join("\n                  ")}
                </div>

                ${loyaltyBlock}
                ${reviewBlock}
                ${googleBlock}
                <div style="text-align: center; margin: 16px 0;">
                  <a href="${esc(rebookUrl)}" style="display: inline-block; border: 1px solid ${accent}; color: ${accent}; padding: 12px 28px; border-radius: 100px; text-decoration: none; font-weight: 500; font-size: 12px; letter-spacing: 0.06em; text-transform: uppercase;">
                    ${t.rebook}
                  </a>
                </div>

                <hr style="border: none; border-top: 1px solid #eee; margin: 32px 0;" />

                <p style="font-size: 11px; color: #bbb; text-align: center;">
                  ${eSalon} via Vellu · <a href="https://vellu.cc" style="color: ${accent}; text-decoration: none;">vellu.cc</a>
                </p>
              </div>
            `,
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
    try {
      const r = await fetch(`${SUPABASE_URL}/functions/v1/loyalty-notify`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-internal-secret": SUPABASE_SERVICE_KEY },
        body: "{}",
      });
      if (!r.ok) console.error("loyalty-notify sweep:", r.status, await r.text().catch(() => ""));
    } catch (e) { console.error("loyalty-notify sweep failed:", e); }

    // Alles mislukt = 'error' (cron-watchdog mailt), een deel = 'degraded'
    // (E2-09). Tot 05-10-2026 altijd 'success', ook als Resend alles weigerde.
    const attempts = sent + failed;
    await recordHealth(
      attempts > 0 && failed === attempts ? "error" : failed > 0 ? "degraded" : "success",
      Date.now() - t0,
      sent,
      failed > 0 ? `${failed} van ${attempts} reviewmails mislukt` : null,
    );
    return new Response(
      JSON.stringify({ success: true, sent, skipped, failed, window: `${fromStr}..${untilStr}`, total: appointments?.length || 0 }),
      { headers: { "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("Function error:", err);
    await recordHealth("error", Date.now() - t0, 0, err);
    return new Response(JSON.stringify({ error: String(err) }), { status: 500 });
  }
});
