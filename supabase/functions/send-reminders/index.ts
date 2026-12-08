// send-reminders — hourly cron (pg_cron '0 * * * *', elk uur op :00 UTC) plus
// de Vercel /api/send-reminders-proxy die rond 09:07-09:47 UTC vuurt: reminds
// clients about their upcoming appointment (moment per salon instelbaar, zie
// v13) and sends each salon a digest of tomorrow's agenda (alleen in het
// 09/10-UTC-venster, zie DIGEST_UTC_HOURS).
//
// v12: client emails now go through send-emails (appointment_reminder
// template: salon branding, Reply-To, plain-text part) instead of bare Resend
// HTML; adds the client SMS (send-sms no-ops for non-Professional salons);
// and adds the NEW salon digest email ("Je afspraken voor morgen"). The
// digest only went out in a run that newly reminded ≥1 appointment for that
// owner — bedoeld als bescherming tegen de dubbele planning (Vercel 09:00 +
// pg_cron 10:00), maar die bescherming bleek niet waterdicht: zie v14.
//
// v13: profiles.reminder_hours wordt eindelijk gerespecteerd. Tot nu toe kreeg
// ELKE bevestigde afspraak van morgen een herinnering, ook bij een salon die in
// Instellingen "geen herinnering" had gekozen — de kolom werd nergens gelezen.
// Zie de uitleg bij RUN_TIMES_UTC_MIN / nextRun() hieronder voor hoe een
// instelling van 1 tot 48 uur samengaat met een cron die twee keer per dag draait.
//
// v14: vier problemen die pas zichtbaar werden toen v13 het venster verbreedde.
//   1. De digest ging twee keer per dag uit. Opgelost met een dagelijkse
//      dedupe-check op cron_health (digestAlreadySentToday, inmiddels in v16
//      vervangen door de per-eigenaar-claim in salon_digest_log).
//   2. De digest verdween bij "geen herinnering", omdat de lijst met eigenaren
//      werd gevuld ná de reminder_hours-check. Die instelling gaat over de mail
//      aan de KLANT, niet over de agenda-mail aan de salon zelf; de digest wordt
//      nu volledig los van reminder_hours opgebouwd.
//   3. De begintijd werd als UTC gelezen terwijl het lokale salontijd is. Nu het
//      venster ook afspraken van VANDAAG oppakt (reminder_hours 1, 2, 4, 12) is
//      dat geen afronding meer maar een echte fout: in Nederland ging er een
//      herinnering uit voor een afspraak die al liep. Zie TZ_BY_COUNTRY /
//      localToUtc.
//   4. De mailtekst zei altijd "morgen". Opgelost in send-emails; deze functie
//      geeft daarvoor booking.today mee (de datum van vandaag in SALONTIJD).
//
// v15: het venster koos systematisch de verkeerde run.
//   1. De oude regel ("verstuur als het gewenste moment binnen 24 uur valt")
//      pakte de EERSTE run die eraan voldeed in plaats van de LAATSTE run vóór
//      dat moment. Omdat er twee runs per dag zijn, ging er dan een hele dag te
//      vroeg een herinnering uit — bij reminder_hours=24 tot 47 uur van tevoren,
//      en daarna nooit meer, want reminder_sent stond al op true. Zie
//      RUN_TIMES_UTC_MIN / nextRun() en de afweging bij de skip-regel zelf.
//   2. De SMS zei nog altijd "morgen" (send-sms), terwijl de e-mail sinds v14
//      wél meebeweegt. Die gebruikt nu dezelfde booking.today-vergelijking.
//   3. De digest-dedupe leunde op "er was vandaag een geslaagde run" en blokkeerde
//      daardoor de digest na elke handmatige aanroep. Zie DIGEST_JOB_NAME.
//
// v16: de cron gaat van twee runs per dag naar ELK UUR, en de digest-dedupe
// verhuist van één globale hartslag-rij naar salon_digest_log per eigenaar.
//   1. reminder_hours 1/2/4/12 beloofden uur-precisie, maar met alleen de runs
//      van 09:00/10:00 UTC kon een herinnering tot ~23 uur te vroeg vertrekken.
//      RUN_TIMES_UTC_MIN is nu een uurlijst; zie de toelichting daar voor
//      waarom de Vercel-run daar niet apart in hoeft.
//   2. De hartslag-dedupe ('send-reminders-digest' in cron_health) was
//      alles-of-niets per dag: na de eerste run die ≥1 digest verstuurde kreeg
//      een salon wiens éérste afspraak-van-morgen pas daarna geboekt werd die
//      dag helemaal niets meer. Nu claimt elke eigenaar zijn eigen rij in
//      salon_digest_log (insert, on conflict do nothing) en wordt alleen bij
//      een geslaagde claim verstuurd; de hartslag blijft puur als telemetrie.
//   3. De digest blijft in het vertrouwde venster (UTC-uur 9 of 10) — zonder
//      die grens zou de uurlijkse cron hem om 00:00 UTC versturen, midden in
//      de nacht voor alle markten. Zie DIGEST_UTC_HOURS.
//
// v17 (2026-08-22): de digest-hartslag ('send-reminders-digest' in cron_health)
//   wordt nu bij ÉLKE run in het 09/10-venster geschreven, ook bij nul digests.
//   cron-watchdog bewaakt die rij sinds 18-08 met een 25-uursgrens, en "alleen
//   een rij bij ≥1 digest" gaf daardoor vals alarm op elke dag zonder afspraken
//   voor morgen (zaterdag 22-08: nul afspraken voor zondag → geen rij → mail
//   "stale, 27.0h"). Zie DIGEST_JOB_NAME.
//
// 01-12-2026: de herinnering geeft de annuleerlink mee (agendaknoppen), en er
//   is een optionele TWEEDE herinnering (profiles.reminder_hours_2, vlag
//   appointments.reminder_2_sent; een trigger zet beide vlaggen terug bij
//   verzetten of als er een e-mailadres bijkomt). Zie de lus: nooit twee in
//   één ronde, een eerste vervalt als de afspraak pas na zijn moment geboekt
//   is (appointments.reminders_from) of als hij vlak vóór de tweede zou komen.
//   Een mislukte of gemiste ronde gaat alsnog, tenzij de tweede dan binnen
//   anderhalf uur volgt (4 + 2, 2 + 1 uur: dan alleen de tweede).

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
// Team Vellu-opmaak voor het dagoverzicht (08-12-2026). Spaties rond from (CLI-bundelvalkuil).
import { teamMail, head as tmHead, val as tmVal, sub as tmSub, timeCard, foot as tmFoot } from "../_shared/teamMail.ts";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// Salons in these countries get Dutch-language emails, everyone else English.
// Keep in sync with COUNTRIES (defaultLang: "nl") in SRC/shared.jsx — Aruba,
// Curacao and Bonaire are Dutch-language markets too. Unset country = Dutch.
const DUTCH_COUNTRIES = new Set(["NL", "BE", "AW", "CW", "BQ", "SX"]);
const langFor = (code?: string | null) => (DUTCH_COUNTRIES.has(code || "NL") ? "nl" : "en");
// Taal van de salon: zelf gekozen (profiles.salon_lang, sinds 12-11-2026),
// anders het land.
const salonLangOf = (p: any): string => (["nl", "en", "es"].includes(p?.salon_lang) ? p.salon_lang : langFor(p?.country_code));

// Currency symbol per country (mirrors shared.jsx CURRENCIES). Unset = €.
// CW/SX = "XCG " (Caribische gulden): die verving op 31 maart 2025 de
// Antilliaanse gulden (NAf./ANG) op Curaçao en Sint Maarten. Niet terugzetten
// naar "NAf." — dat geld bestaat niet meer. Vellu toont de ISO-code "XCG", niet
// het CBCS-symbool "Cg" (Faisal, 24-09-2026) — gelijk houden met shared.jsx.
const CUR_SYM: Record<string, string> = { BQ: "$", AW: "Afl. ", CW: "XCG ", SX: "XCG ", GB: "£", US: "$" };
const curFor = (code?: string | null) => CUR_SYM[code || ""] || "€";

// Tijdzone per land, zelfde soort tabel als DUTCH_COUNTRIES en CUR_SYM hierboven.
// appointments.date/.time staan zónder offset in de database: dat is de lokale
// klok van de salon. Zonder deze tabel leest Deno die stempel als UTC en zit een
// Nederlandse salon er in de zomer 2 uur naast en Bonaire 4 uur de andere kant op.
// De ABC/BES-eilanden delen America/Curacao — allemaal UTC-4 en géén zomertijd,
// dus dat is voor Aruba en Bonaire exact goed. Onbekend land = Europe/Amsterdam,
// de thuismarkt, net als bij langFor() waar onbekend "nl" oplevert.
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

// Offset van een tijdzone op een concreet moment, in ms. Bewust via Intl en niet
// via een vaste tabel met uren: Amsterdam is +1 in de winter en +2 in de zomer,
// en die grens ligt elk jaar ergens anders. Intl kent die regels wél.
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

// "2026-08-13" + "09:30" op de klok van de salon → het echte UTC-moment. We lezen
// de stempel eerst als UTC, trekken er de offset van dát moment vanaf (eerste
// schatting) en rekenen daarna opnieuw met de offset op die schatting. Met één
// stap zat het uur 01:00-02:00 in de nacht dat de zomertijd eindigt (Amsterdam,
// 25-10-2026) een uur te laat: de herinnering kwam een uur na het gewenste
// moment, bij reminder_hours=1 pas op de starttijd zelf (R-09, nagerekend met
// een simulatie van alle uurruns 24-27 okt en 28-30 mrt). Het dubbele uur
// 02:00-03:00 kiest de tweede keer (wintertijd); een tijd die in het voorjaar
// niet bestaat (02:30) wordt 03:30 zomertijd.
function localToUtc(dateStr: string, timeStr: string, tz: string) {
  const naive = new Date(`${dateStr}T${timeStr}:00Z`);
  if (isNaN(naive.getTime())) return null;
  const guess = new Date(naive.getTime() - tzOffsetMs(naive, tz));
  return new Date(naive.getTime() - tzOffsetMs(guess, tz));
}

// Vandaag volgens de klok van de salon (YYYY-MM-DD). Gaat mee in de payload naar
// send-emails, dat daarmee bepaalt of de mail "vandaag", "morgen" of de datum
// zelf moet zeggen. en-CA levert precies het ISO-formaat.
function localDateStr(at: Date, tz: string) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    }).format(at);
  } catch { return at.toISOString().split("T")[0]; }
}

const DAY_MS = 24 * 60 * 60 * 1000;

// De echte kloktijden waarop deze functie draait, in UTC-minuten na middernacht.
// Sinds v16 draait de pg_cron send-daily-reminders ELK UUR ('0 * * * *'),
// punctueel op :00:0x — vandaar de uurlijst [0, 60, …, 1380]. Het element 540
// (09:00) is daarmee vanzelf terug: de Vercel-cron (vercel.json →
// /api/send-reminders) bestaat namelijk nog steeds en Vercel garandeert alleen
// het uur, niet de minuut — in cron_health staat die run tussen 09:07 en 09:47
// UTC, dus TUSSEN de geplande runs van 09:00 en 10:00 in. Die Vercel-run hoeft
// hier niet apart in de lijst: voor de planning is hij gewoon "een run van
// 09:00 die iets te laat is". nextRun() kijkt vanuit dat moment vooruit naar
// 10:00, dus hij beslist over precies dezelfde afspraken als een punctuele
// 09:xx-run. Dubbel versturen kan niet — elke run claimt een afspraak eerst
// (reminder_sent op true, alleen als hij nog niet true was) en mailt pas
// daarna, dus wat de Vercel-run verstuurt ziet de 10:00-run niet meer (en andersom).
// En er valt ook niets tussen wal en schip: alles wat de Vercel-run
// doorschuift, voldoet aan next.by < start en wordt dus gegarandeerd nog vóór
// de starttijd door de punctuele run van 10:00 opgepakt.
const RUN_TIMES_UTC_MIN = Array.from({ length: 24 }, (_, h) => h * 60);

// Marge waarna de eerstvolgende geplande run er gegarandeerd geweest is. De
// uurlijkse pg_cron is punctueel (elke keer :00:0x), dus "eerstvolgende run +
// 10 minuten" is een veilige harde grens. v15 had hiervoor nog een vast
// 10:10-tijdstip nodig, omdat de enige andere run (Vercel 09:00) tot 09:47 kon
// uitlopen en dus niet als vangnet mocht dienen; met een punctuele run per uur
// is dat onderscheid vervallen.
const RUN_BACKSTOP_MARGIN_MS = 10 * 60 * 1000;

// Alleen van belang met een tweede herinnering (zie de lus).
// LATE_FIRST_MARGIN_MS: hoe ver `now` voorbij het moment van de eerste mag
//   liggen voordat die als "te laat" geldt. Ruim genoeg voor een run die een
//   paar seconden na het hele uur start.
// LATE_FIRST_GAP_MS: een te late eerste vervalt als de tweede binnen deze tijd
//   volgt (bij 4 + 2 uur zouden ze anders een uur na elkaar komen).
// OFF_SCHEDULE_GAP_MS: elke eerste vervalt als de tweede binnen deze tijd
//   volgt. Een punctuele uurronde heeft altijd minstens 59:55 tot de ronde van
//   de tweede, dus dit raakt alleen de Vercel-run (09:07-09:47) bij 2 + 1 uur.
const HOUR_MS = 60 * 60 * 1000;
const LATE_FIRST_MARGIN_MS = 2 * 60 * 1000;
const LATE_FIRST_GAP_MS = 90 * 60 * 1000;
const OFF_SCHEDULE_GAP_MS = 55 * 60 * 1000;

// Hoogste instelbare reminder_hours (48) + ruime marge. Het grootste gat
// tussen twee runs is met de uurlijst nog maar één uur, dus dit MAG krapper —
// maar de query filtert op de LOKALE datumkolom van de salon en die kan tot
// een dag afwijken van onze UTC-klok. Een volle dag slack is goedkoop (het
// scheelt hooguit wat opgehaalde rijen die verderop toch afvallen) en bewezen
// correct, dus die laten we staan.
const REMINDER_MAX_LOOKAHEAD_MS = 48 * 60 * 60 * 1000 + DAY_MS;

// De eerstvolgende geplande run ná `now`, met twee tijdstempels die allebei
// nodig zijn om een afspraak te mogen doorschuiven:
//   at — wanneer die run er volgens de planning is. Hiermee beantwoorden we
//        "komt er nog een run vóór het gewenste moment?" — zo ja, dan ligt die
//        run dichter bij het moment dan deze en is doorschuiven beter.
//   by — wanneer die run er hoe dan ook geweest is: `at` plus
//        RUN_BACKSTOP_MARGIN_MS, want de uurlijkse pg_cron is punctueel. Dit is
//        de harde grens. Doorschuiven mag alleen als zelfs dát moment nog vóór
//        de afspraak ligt; anders zou de klant nooit meer iets horen. Bij
//        reminder_hours ≥ 1 en een uurlijst is die grens in de praktijk altijd
//        gehaald (het gewenste moment ligt minstens een uur vóór de afspraak en
//        de marge is maar 10 minuten), maar hij blijft staan als vangnet voor
//        als de lijst ooit weer grover wordt.
// Een run die op dit moment zelf bezig is telt niet mee (`at <= nu`), anders
// zou een punctuele run werk voor zichzelf parkeren en nooit iets versturen.
// De Vercel-run (09:07-09:47) staat bewust NIET in de lijst: vanuit dat moment
// gezien is de eerstvolgende geplande run gewoon die van 10:00, precies wat we
// willen (zie de toelichting bij RUN_TIMES_UTC_MIN).
function nextRun(now: Date) {
  const t = now.getTime();
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  for (let day = 0; day <= 1; day++) {
    for (const min of RUN_TIMES_UTC_MIN) {
      const at = midnight + day * DAY_MS + min * 60000;
      if (at <= t) continue;
      return { at, by: at + RUN_BACKSTOP_MARGIN_MS };
    }
  }
  // Onbereikbaar (het eerste uur van morgen ligt altijd in de toekomst), maar
  // TypeScript wil een uitweg — val terug op "over een etmaal".
  return { at: t + DAY_MS, by: t + DAY_MS };
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const INTERNAL_HEADERS = {
  "Content-Type": "application/json",
  "x-internal-secret": SUPABASE_SERVICE_KEY!,
};

// Alleen de planner mag deze functie starten (audit E2-04, 05-10-2026). Tot dan
// draaide hij voor elke anonieme aanroeper, en tien gelijktijdige aanroepen
// stuurden dezelfde klant tien herinneringen. Toegestaan:
//   - x-internal-secret = de service-role-sleutel (handmatig/server);
//   - x-cron-secret = de CRON_SECRET-env (Vercel, api/send-reminders.js);
//   - x-cron-secret dat de database bevestigt via cron_secret_ok() (pg_cron
//     leest het uit de vault).
// Anders 401 zonder iets te doen. LET OP bij een deploy: eerst de migratie
// (vault + cron-jobs met de header), dan pas deze functie, en daarna de
// eerstvolgende uurrun controleren (net._http_response 200, cron_health).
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

// Zelfde adresvorm-check als send-followups: "." of een half adres (Eydy tikt
// "." voor inloopklanten) zou bij Resend sowieso weigeren en elk uur opnieuw
// als mislukte herinnering tellen.
const VALID_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function recordHealth(status: string, ms: number, processed: number, err: unknown) {
  try {
    await supabase.from("cron_health").insert({
      job_name: "send-reminders",
      status,
      duration_ms: ms,
      items_processed: processed,
      error_message: err ? String(err).slice(0, 500) : null,
    });
  } catch { /* don't let monitoring errors fail the job */ }
}

function esc(s: unknown) {
  if (s === null || s === undefined) return "";
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function fmtDate(dateStr: string, lang: string, cc?: unknown) {
  try {
    const d = new Date(dateStr + "T12:00:00");
    if (lang === "en") {
      const dy = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
      const mo = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      // VS: maand eerst ("Thursday, November 19").
      if (isUsCc(cc)) return `${dy[d.getDay()]}, ${mo[d.getMonth()]} ${d.getDate()}`;
      return `${dy[d.getDay()]} ${d.getDate()} ${mo[d.getMonth()]}`;
    }
    const dy = ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"];
    const mo = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
    return `${dy[d.getDay()]} ${d.getDate()} ${mo[d.getMonth()]}`;
  } catch { return dateStr; }
}

// De digest ("Je afspraken voor morgen") vertrekt alléén in runs waarvan het
// UTC-uur 9 of 10 is. Dat is exact het venster waarin hij vóór v16 al verstuurd
// werd (Vercel ±09:07-09:47 + pg_cron 10:00), dus voor de eigenaar verandert er
// niets aan het tijdstip. Zonder deze grens zou de uurlijkse cron de digest in
// de run van 00:00 UTC versturen — midden in de nacht voor Europa én 20:00 de
// avond ervoor op de Cariben, en dat wil niemand in zijn inbox.
const DIGEST_UTC_HOURS = new Set([9, 10]);

// VS (fase 3, 16-11-2026): het UTC-venster hierboven valt in de VS midden in
// de nacht (New York 04:00-05:00, Los Angeles 01:00-02:00, Hawaï middernacht).
// Een salon in de VS krijgt het overzicht daarom om 9 of 10 uur 's ochtends op
// zijn EIGEN klok, met de lokale datum als dedupe-sleutel. Elk ander land blijft
// precies op het UTC-venster. Twee uren, net als hierboven: mislukt de mail in
// het eerste uur, dan geeft de claim zich terug en probeert het tweede uur het
// opnieuw.
const US_DIGEST_LOCAL_HOURS = new Set([9, 10]);
function localHour(at: Date, tz: string) {
  try {
    return Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", hour: "2-digit" }).format(at)) % 24;
  } catch { return -1; }
}
const addDaysYmd = (ymd: string, n: number) => {
  const d = new Date(ymd + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Hartslag-rij voor de digest in cron_health — sinds v16 puur TELEMETRIE, niet
// langer de dedupe. De dedupe zelf leeft per eigenaar in salon_digest_log (zie
// de digest-lus in serve): de oude ene-rij-per-dag-aanpak was alles-of-niets,
// waardoor een salon wiens eerste afspraak-van-morgen pas ná de eerste
// digest-run geboekt werd, die dag geen agenda-mail meer kreeg.
//
// Sinds v17 schrijven we deze rij bij ELKE run in het 09/10-venster, ook als er
// nul digests uitgingen (items_processed = 0). cron-watchdog heeft de naam op
// 18-08-2026 in zijn MONITORED-lijst gezet (25 uur), en met de oude regel
// "alleen een rij bij ≥1 digest" betekende een dag zonder afspraken voor morgen
// (een zaterdag, een feestdag) automatisch een vals "stale"-alarm. De rij zegt
// nu "de digest-code heeft gedraaid"; items_processed zegt hoeveel mails er
// daadwerkelijk uitgingen. Niet in het venster → geen rij, dat is dan ook geen
// digest-run.
const DIGEST_JOB_NAME = "send-reminders-digest";

async function recordDigestSent(count: number) {
  try {
    await supabase.from("cron_health").insert({
      job_name: DIGEST_JOB_NAME,
      status: "success",
      items_processed: count,
    });
  } catch { /* monitoring mag de job nooit laten vallen */ }
}

// Eén regel uit het dagoverzicht van morgen, inclusief de gejoinde salon.
type DigestRow = {
  owner_id: string;
  date: string;
  time: string;
  client_name: string;
  service_name: string;
  staff_name?: string | null;
  profiles?: Record<string, string | null> | null;
};

// Salon-facing digest: tomorrow's agenda in one email. Sent directly via
// Resend (it's Vellu → salon, not salon → client, so no send-emails template).
// `reminderHours` = profiles.reminder_hours. De slotzin zei "Alle klanten hebben
// zojuist automatisch een herinnering ontvangen", terwijl de uurlijkse cron in
// déze run alleen de afspraken van het eerstvolgende uur herinnert (de middag
// komt uren later aan de beurt, klanten zonder e-mail nooit) — en de eigenaar
// liet daarop haar eigen belrondje vallen (E2-17). Nu staat er wat er werkelijk
// gebeurt: "{n} uur van tevoren". Bij 0 (geen herinneringen) geen zin.
async function sendOwnerDigest(owner: {
  email: string; salon_name: string; lang: string; date: string; reminderHours: number; reminderHours2?: number;
  country_code?: string | null;
  appts: { time: string; client_name: string; service_name: string; staff_name?: string | null }[];
}) {
  if (!RESEND_API_KEY || !owner.email || owner.appts.length === 0) return false;
  const nl = owner.lang !== "en";
  const dateLabel = fmtDate(owner.date, owner.lang, owner.country_code);
  // NIEUWE OPMAAK (08-12-2026, Faisal: "do them all"): Team Vellu-opmaak uit
  // _shared/teamMail.ts (woordmerk, voorvertoningsregel, donkere modus), zoals de
  // abonnementsmails. Zelfde inhoud: per afspraak tijd, klant, behandeling en
  // medewerker; de herinneringszin onderaan. Onderwerp en tekstversie gelijk.
  const sorted = owner.appts.slice().sort((a, b) => (a.time || "").localeCompare(b.time || ""));
  const timeOf = (a: { time: string }) => usTime((a.time || "").slice(0, 5), owner.country_code);
  const rows: [string, string][] = sorted.map((a) => [esc(timeOf(a)), tmVal(esc(a.client_name)) + tmSub(`${esc(a.service_name)}${a.staff_name ? " · " + esc(a.staff_name) : ""}`)]);
  const n = owner.appts.length;
  const dagCap = dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1);
  const intro = nl
    ? `${esc(dagCap)}: ${n} ${n === 1 ? "afspraak" : "afspraken"} bij <strong>${esc(owner.salon_name)}</strong>.`
    : `${esc(dagCap)}: ${n} appointment${n === 1 ? "" : "s"} at <strong>${esc(owner.salon_name)}</strong>.`;
  // Voorvertoning in de inbox: eerste en laatste tijd (teamMail escapet zelf).
  const first = timeOf(sorted[0]), lastT = timeOf(sorted[sorted.length - 1]);
  const pre = n === 1
    ? (nl ? `Om ${first}: ${sorted[0].client_name}.` : `At ${first}: ${sorted[0].client_name}.`)
    : (nl ? `Eerste afspraak om ${first}, laatste om ${lastT}.` : `First appointment at ${first}, last at ${lastT}.`);
  const reminderLine = owner.reminderHours > 0 ? `${(owner.reminderHours2 || 0) > 0
      ? (owner.lang === "es"
        ? `Tus clientes reciben automáticamente un recordatorio ${owner.reminderHours} horas antes y otro ${owner.reminderHours2} ${owner.reminderHours2 === 1 ? "hora" : "horas"} antes.`
        : nl
        ? `Je klanten krijgen automatisch een herinnering ${owner.reminderHours} uur en nog een ${owner.reminderHours2} uur van tevoren.`
        : `Your clients automatically get a reminder ${owner.reminderHours} hours and another ${owner.reminderHours2} ${owner.reminderHours2 === 1 ? "hour" : "hours"} in advance.`)
      : owner.lang === "es"
      ? `Tus clientes reciben automáticamente un recordatorio ${owner.reminderHours} ${owner.reminderHours === 1 ? "hora" : "horas"} antes.`
      : nl
      ? `Je klanten krijgen automatisch een herinnering ${owner.reminderHours} uur van tevoren.`
      : `Your clients automatically get a reminder ${owner.reminderHours} ${owner.reminderHours === 1 ? "hour" : "hours"} in advance.`}` : "";
  const html = teamMail(pre, `${tmHead("hcalendar", nl ? "Je afspraken voor morgen" : "Your appointments for tomorrow", intro)}${timeCard(rows)}${tmFoot(reminderLine)}`);
  const text = owner.appts.map((a) => `${usTime((a.time || "").slice(0, 5), owner.country_code)} — ${a.client_name} — ${a.service_name}${a.staff_name ? " (" + a.staff_name + ")" : ""}`).join("\n");
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": "Bearer " + RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "Vellu <noreply@vellu.cc>",
        to: owner.email,
        subject: nl
          ? `Morgen: ${owner.appts.length} ${owner.appts.length === 1 ? "afspraak" : "afspraken"} (${dateLabel})`
          : `Tomorrow: ${owner.appts.length} appointment${owner.appts.length === 1 ? "" : "s"} (${dateLabel})`,
        html,
        text,
      }),
    });
    return r.ok;
  } catch { return false; }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!(await cronAuthorized(req))) {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
  const t0 = Date.now();
  try {
    const now = new Date();
    // "Morgen" voor de digest mag in UTC: de digest gaat alleen uit in runs in
    // het DIGEST_UTC_HOURS-venster (09/10 UTC) en op die uren staat elke
    // salontijd die we bedienen (UTC-4 t/m UTC+2) op dezelfde kalenderdag als
    // wij. Alleen de starttijd van een afspraak moet per salon omgerekend
    // worden — daar gaat het om uren, niet om dagen.
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowStr = tomorrow.toISOString().split("T")[0];

    // Kandidaten zijn niet langer alleen "morgen": met reminder_hours=48 komt een
    // afspraak van overmorgen vandaag al aan de beurt, en met reminder_hours=1 een
    // afspraak van vandaag. We halen dus alles op van vandaag t/m de horizon en
    // beslissen per afspraak — op datum filteren houdt de query wél smal. De
    // ondergrens ligt een dag terug omdat appointments.date de LOKALE datum van de
    // salon is: die kan een dag achterlopen op onze UTC-klok. Rijen die echt voorbij
    // zijn vallen verderop af op de starttijd, dus dat kost alleen wat extra rijen.
    const todayStr = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().split("T")[0];
    const horizonStr = new Date(now.getTime() + REMINDER_MAX_LOOKAHEAD_MS).toISOString().split("T")[0];

    // Sinds 01-12-2026 twee herinneringen per afspraak (profiles.reminder_hours
    // en reminder_hours_2): kandidaat is elke afspraak waarvan de eerste OF de
    // tweede nog niet weg is. reminder_sent mag NULL zijn (IS NOT TRUE),
    // reminder_2_sent is NOT NULL. Per 1000 rijen ophalen (PostgREST-plafond),
    // anders zou een drukke dag stilletjes herinneringen missen.
    const appointments: any[] = [];
    for (let from = 0; ; from += 1000) {
      const { data: page, error } = await supabase
        .from("appointments")
        .select("*, profiles!owner_id(business_name, slug, accent_color, logo_url, email, salon_email, country_code, timezone, salon_lang, reminder_hours, reminder_hours_2, deactivated_at)")
        .gte("date", todayStr)
        .lte("date", horizonStr)
        .eq("status", "confirmed")
        .or("reminder_sent.not.is.true,reminder_2_sent.eq.false")
        .is("cancelled_at", null)
        .order("id")
        .range(from, from + 999);
      if (error) throw error;
      appointments.push(...(page || []));
      if (!page || page.length < 1000) break;
    }

    let sentCount = 0;
    // Verzendpogingen per e-mail en hoeveel daarvan mislukten. Alles mislukt =
    // status 'error' in cron_health (cron-watchdog mailt), een deel = 'degraded'.
    // Tot 05-10-2026 stond hier altijd 'success', ook toen send-emails elke
    // aanroep weigerde — precies de stille storing van de zomer (E2-09).
    let emailAttempts = 0;
    let emailFailures = 0;
    // Afspraken die we overslaan omdat de salon "geen herinnering" heeft gekozen —
    // puur voor de logging/health, zodat zichtbaar is dát er bewust niets ging.
    let skippedOff = 0;
    // Eerste herinneringen die vervielen omdat ze te laat waren en er nog een
    // tweede volgt (zie hieronder). Alleen voor de logging.
    let skippedLateFirst = 0;
    // Eén keer bepalen, niet per afspraak: de planning hangt alleen van `now` af.
    const next = nextRun(now);
    for (const apt of appointments || []) {
      const p = apt.profiles || {};

      // Gedeactiveerde salon (23-10-2026): niets versturen en NIET claimen —
      // reminder_sent blijft staan, zodat herinneringen voor afspraken die nog
      // komen na heractiveren gewoon weer meelopen.
      if (p.deactivated_at) continue;

      // "Geen herinnering" (0) is een echte keuze van de eigenaar, geen lege
      // waarde: die salon hoort niets te versturen. Null behandelen we hetzelfde —
      // liever zwijgen dan een klant mailen namens een salon die er niet om vroeg.
      const reminderHours = Number(p.reminder_hours);
      if (!Number.isFinite(reminderHours) || reminderHours <= 0) { skippedOff++; continue; }
      // Tweede herinnering (01-12-2026, Beauty by Eydy: "24 uur van tevoren en
      // nog een op de dag zelf"). Optioneel en altijd korter van tevoren dan de
      // eerste (bijv. 24 + 2 uur). Leeg, 0 of niet korter dan de eerste = uit;
      // de app laat geen andere keuze toe, maar de server vertrouwt daar niet op.
      const h2raw = Number(p.reminder_hours_2);
      const reminderHours2 = Number.isFinite(h2raw) && h2raw > 0 && h2raw < reminderHours ? h2raw : 0;
      const firstPending = apt.reminder_sent !== true;
      const secondPending = reminderHours2 > 0 && apt.reminder_2_sent !== true;
      if (!firstPending && !secondPending) continue;

      // De afspraaktijd staat zonder tijdzone in de database: dat is de klok van
      // de salon, niet UTC. Sinds het venster ook afspraken van VANDAAG oppakt
      // (reminder_hours 1, 2, 4 of 12) telt dat verschil echt mee. Nederland,
      // 's zomers UTC+2: een afspraak van 11:00 begint in werkelijkheid om 09:00
      // UTC, maar de oude code las "11:00" als UTC en dacht dus dat hij nog moest
      // komen — de klant kreeg om 10:00 UTC nog een herinnering terwijl hij al in
      // de stoel zat. Op Bonaire (UTC-4) kantelt dezelfde fout de andere kant op:
      // daar leek 08:00 lokaal al voorbij en bleef de herinnering juist uit.
      const tz = tzFor(p.country_code, p.timezone);
      const start = localToUtc(apt.date, String(apt.time || "").slice(0, 5), tz);
      if (!start) continue;
      // Al begonnen of voorbij: een herinnering heeft geen zin meer.
      if (start.getTime() <= now.getTime()) continue;

      // Het gewenste moment: precies reminder_hours vóór de afspraak. Dat moment
      // valt vrijwel nooit samen met een run, dus we kiezen de run die er het
      // dichtst vóór ligt. Doorschuiven naar een latere run mag alleen als aan
      // twee voorwaarden is voldaan:
      //   next.at <= dueAt — die run komt nog vóór het gewenste moment en ligt
      //     er dus dichterbij dan deze run. De oude regel keek naar "nu + 24 uur"
      //     en verstuurde daarmee in de EERSTE run die eraan voldeed. Met twee
      //     runs per dag betekende dat: alles wat de run van morgenochtend nog
      //     prima op tijd kon doen, ging vandaag al de deur uit. Bij
      //     reminder_hours=24 kwam de herinnering zo tot 47 uur van tevoren, en
      //     daarna nooit meer omdat reminder_sent al op true stond.
      //   next.by < start — zelfs als die volgende run te laat komt of overslaat,
      //     staat vast dat het vangnet (pg_cron 10:00) nog vóór de afspraak
      //     draait. Zonder deze voorwaarde kan een afspraak tussen twee runs door
      //     vallen: de volgende run ziet hem dan als "al begonnen" en er gaat
      //     helemaal niets uit. Dat is de reden dat een afspraak die kort na de
      //     run van 10:00 begint zijn herinnering al een dag eerder krijgt.
      // Omdat reminderHours > 0 geldt altijd dueAt < start, dus de eerste
      // voorwaarde kan nooit tot een mail ná de starttijd leiden.
      // Dezelfde regel geldt voor de tweede herinnering, met haar eigen uren.
      const dueAtOf = (h: number) => start.getTime() - h * 60 * 60 * 1000;
      const isDue = (h: number) => !(next.at <= dueAtOf(h) && next.by < start.getTime());
      const firstDue = firstPending && isDue(reminderHours);
      const secondDue = secondPending && isDue(reminderHours2);
      if (!firstDue && !secondDue) continue;

      // Welke herinnering nu? Nooit twee in één ronde, en geen twee vlak na
      // elkaar:
      //  - Is de tweede aan de beurt, dan alleen de tweede. Staat de eerste dan
      //    nog open, dan vervalt die; beide vlaggen gaan in één update om.
      //  - Is alleen de eerste aan de beurt en volgt er nog een tweede, dan
      //    vervalt de eerste in drie gevallen:
      //    a. De afspraak staat pas sinds NA het moment van de eerste in deze
      //       vorm (geboekt, verzet, e-mailadres erbij of vooruitbetaling
      //       bevestigd; reminders_from, anders created_at). Dan was er nooit
      //       een eerste te versturen: iemand die vandaag om 15:00 boekt voor
      //       morgen 10:30 krijgt bij 24 + 2 uur alleen die van 2 uur.
      //    b. De tweede volgt binnen anderhalf uur en de eerste is al te laat
      //       (now voorbij zijn moment + LATE_FIRST_MARGIN_MS). Anders kreeg
      //       iemand die om 09:05 boekt voor 13:10 (4 + 2 uur) om 10:00 én om
      //       11:00 een herinnering.
      //    c. De tweede volgt binnen 55 minuten (alleen de Vercel-run kan dat).
      //    Een eerste die alleen te laat is omdat de vorige ronde mislukte
      //    (claim teruggezet) of gemist werd, valt niet onder a: die gaat
      //    alsnog, zoals zonder tweede herinnering, tenzij b of c geldt (bij
      //    4 + 2 en 2 + 1 uur dus niet: dan alleen de tweede). Het eerste
      //    ontwerp liet hem altijd vallen, en dan kreeg de klant bij 24 + 2 uur
      //    na één Resend-storing niets tot 2 uur van tevoren (review 01-12-2026).
      //  - Zonder tweede herinnering gaat een late eerste gewoon, zoals altijd.
      // De ronde die de tweede verstuurt is de uurronde op of vóór haar moment
      // (zie isDue; RUN_TIMES_UTC_MIN = elk heel uur).
      const which: 1 | 2 = secondDue ? 2 : 1;
      if (which === 1 && secondPending) {
        const dueAt1 = dueAtOf(reminderHours);
        const secondRunAt = Math.floor(dueAtOf(reminderHours2) / HOUR_MS) * HOUR_MS;
        const gapToSecond = secondRunAt - now.getTime();
        const fromMs = Date.parse(String(apt.reminders_from || apt.created_at || ""));
        const bookedAfterMoment = Number.isFinite(fromMs) && fromMs > dueAt1;
        const late = now.getTime() > dueAt1 + LATE_FIRST_MARGIN_MS;
        if (bookedAfterMoment || (late && gapToSecond < LATE_FIRST_GAP_MS) || gapToSecond < OFF_SCHEDULE_GAP_MS) {
          // Bewust NIET opgeslagen: de eerste blijft open. Zolang de
          // instellingen gelijk blijven worden a/b/c alleen maar sterker
          // (reminders_from schuift alleen naar later, `late` blijft waar, het
          // gat wordt kleiner), dus deze eerste gaat nooit alsnog zolang de
          // tweede nog komt; de claim van de tweede zet hem mee dicht. Zet de
          // salon de tweede uit (of de eerste korter), dan valt de rij terug op
          // de gewone weg en gaat de eerste alsnog. Met reminder_sent=true kon
          // dat niet: een overgeslagen eerste leek dan verstuurd en de klant
          // kreeg niets (review 01-12-2026). Telt dus per ronde opnieuw.
          skippedLateFirst++;
          continue;
        }
      }

      // Prefer the client's chosen booking language (stored on the appointment);
      // fall back to the salon's country language for older/legacy rows.
      const lang = ["nl", "en", "es"].includes(apt.lang) ? apt.lang : salonLangOf(p);
      const booking = {
        client_name: apt.client_name,
        client_email: apt.client_email,
        service_name: apt.service_name,
        date: apt.date,
        time: apt.time,
        price: apt.service_price,
        salon_name: p.business_name || "de salon",
        salon_slug: p.slug || "",
        salon_accent: p.accent_color || "",
        salon_logo: p.logo_url || "",
        // Reply-To: client replies land at the salon, not our noreply.
        salon_email: p.salon_email || p.email || "",
        // Currency symbol so a Bonaire client's reminder shows $ not € (send-emails defaults to €).
        currency: curFor(p.country_code),
        // Land en zone: send-emails en send-sms schrijven daarmee de VS-opmaak.
        country_code: p.country_code || null,
        timezone: p.timezone || null,
        // Vandaag volgens de klok van de salon. send-emails vergelijkt dit met
        // date en schrijft "vandaag", "morgen" of de datum zelf — die mail zei
        // altijd "morgen", terwijl reminder_hours 1 t/m 12 over vandaag gaat en
        // 48 over overmorgen. Salontijd en niet UTC, anders staat er rond
        // middernacht in Nederland alsnog de verkeerde dag.
        today: localDateStr(now, tz),
        owner_id: apt.owner_id,
        lang,
      };
      // EERST CLAIMEN, DAN VERSTUREN (E2-04). De vlag ging pas na een geslaagde
      // verzending om; twee runs die elkaar overlapten (of tien aanroepen
      // tegelijk) lazen dezelfde rij en stuurden allebei. Nu zet deze run de
      // vlag zelf en alleen wie hem omzette mag mailen — dat is het slot tegen
      // dubbele herinneringen, ook tussen de uurlijkse pg_cron en de Vercel-run
      // van ±09:07-09:47. Mislukt de mail, dan gaat de vlag terug (zie onder).
      // Tweede herinnering: claimen op reminder_2_sent, en een eerste die nog
      // openstond (zie hierboven) gaat in dezelfde update mee dicht.
      // De claim eist ook dezelfde datum en tijd als gelezen. Verzet de salon
      // de afspraak terwijl deze ronde nog bezig is, dan zet de trigger de
      // vlaggen terug en zou de claim anders alsnog lukken: de klant kreeg dan
      // de OUDE tijd gemaild en de herinnering voor de nieuwe tijd was op.
      const claimPatch: Record<string, boolean> = which === 2
        ? { reminder_2_sent: true, ...(firstPending ? { reminder_sent: true } : {}) }
        : { reminder_sent: true };
      const rollbackPatch: Record<string, boolean> = which === 2
        ? { reminder_2_sent: false, ...(firstPending ? { reminder_sent: false } : {}) }
        : { reminder_sent: false };
      const claimQ = supabase.from("appointments").update(claimPatch)
        .eq("id", apt.id).eq("date", apt.date).eq("time", apt.time);
      const { data: claimed, error: claimErr } = await (which === 2
        ? claimQ.eq("reminder_2_sent", false)
        : claimQ.not("reminder_sent", "is", true)
      ).select("id");
      if (claimErr) { console.error("reminder claim failed:", apt.id, claimErr.message); continue; }
      if (!claimed || claimed.length === 0) continue; // een andere run was eerder

      const emailValid = VALID_EMAIL.test(String(apt.client_email || "").trim());
      let emailOk = false;
      if (emailValid) {
        emailAttempts++;
        // Annuleerlink meesturen als er nog een open token is (zelfde regel als
        // reschedule-appointment). send-emails bouwt daaruit de knoppen Google
        // Agenda en Apple / Outlook (calBlock); zonder token bleef dat blok in
        // de herinnering altijd leeg (01-12-2026). Mislukt het opzoeken, dan
        // gaat de herinnering gewoon zonder knoppen.
        let cancelUrl: string | null = null;
        try {
          const { data: tok } = await supabase.from("cancellation_tokens")
            .select("token")
            .eq("appointment_id", apt.id)
            .not("used", "is", true)
            .gt("expires_at", now.toISOString())
            .limit(1)
            .maybeSingle();
          if (tok?.token) cancelUrl = `https://vellu.cc/cancel/${tok.token}`;
        } catch (e) {
          console.error("reminder cancel token lookup failed:", apt.id, e);
        }
        try {
          const res = await fetch(`${SUPABASE_URL}/functions/v1/send-emails`, {
            method: "POST",
            headers: INTERNAL_HEADERS,
            body: JSON.stringify({ type: "appointment_reminder", booking: { ...booking, cancel_url: cancelUrl } }),
          });
          emailOk = res.ok;
          if (!res.ok) console.error("reminder email failed:", apt.id, res.status, await res.text().catch(() => ""));
        } catch (e) {
          console.error("reminder email failed:", apt.id, e);
        }
        if (!emailOk) emailFailures++;
      }
      // SMS los van de e-mail (E2-13): ook als de mail mislukt of de klant geen
      // bruikbaar e-mailadres heeft. send-sms slaat zichzelf over bij een salon
      // zonder Professional of zonder geldig nummer, en zegt sent:false zolang
      // er geen SMS-provider is ingesteld. Een SMS-fout telt nooit als
      // mislukte e-mailherinnering.
      let smsSent = false;
      if (apt.client_phone) {
        try {
          const r = await fetch(`${SUPABASE_URL}/functions/v1/send-sms`, {
            method: "POST",
            headers: INTERNAL_HEADERS,
            body: JSON.stringify({ type: "appointment_reminder", booking: { ...booking, client_phone: apt.client_phone } }),
          });
          const j = await r.json().catch(() => null);
          smsSent = r.ok && j?.sent === true;
        } catch (e) {
          console.error("reminder SMS failed:", apt.id, e);
        }
      }
      if (emailOk || smsSent) {
        sentCount++;
      } else if (emailValid) {
        // Niets aangekomen: claim teruggeven, dan probeert de volgende uurrun
        // het opnieuw (zolang de afspraak nog niet begonnen is). Ook met een
        // tweede herinnering: een eerste die zo te laat raakt gaat alsnog,
        // tenzij de tweede binnen anderhalf uur volgt (zie hierboven).
        await supabase.from("appointments").update(rollbackPatch).eq("id", apt.id);
      }
      // Geen bruikbaar adres en geen SMS: de vlag blijft staan. Opnieuw proberen
      // levert elk uur dezelfde weigering op en verder niets.
    }

    // Salon digests — het VOLLEDIGE dagoverzicht van morgen, per eigenaar één
    // mail. Bewust helemaal los van de reminder-lus hierboven: die lus slaat
    // salons met reminder_hours=0 over, en zolang de digest-lijst dáár gevuld
    // werd raakte zo'n salon ook zijn eigen agenda-mail kwijt. "Geen
    // herinnering" gaat over de mail aan de KLANT; de eigenaar wil zijn dag nog
    // steeds weten. Eén query voor alle salons tegelijk, daarna groeperen —
    // scheelt een query per eigenaar. Ook al-gemailde afspraken horen erbij:
    // het is een agenda, geen verzendlijst.
    //
    // Dedupe per EIGENAAR via salon_digest_log (pk owner_id + sent_on): elke
    // run in het venster probeert per eigenaar een rij te claimen; alleen een
    // geslaagde insert geeft het recht de mail te sturen. Zo krijgt een salon
    // wiens eerste afspraak-van-morgen pas tussen twee runs in geboekt wordt,
    // zijn digest alsnog in de volgende run — het oude ene-vlag-per-dag-model
    // sloot die salon de rest van de dag buiten.
    let digests = 0;
    const inDigestWindow = DIGEST_UTC_HOURS.has(now.getUTCHours());
    // VS: staat er nu ergens een Amerikaanse zone op 9 of 10 uur 's ochtends?
    const usDigestZones = SALON_TZS.US.filter((z) => US_DIGEST_LOCAL_HOURS.has(localHour(now, z)));
    const usDigestWindow = usDigestZones.length > 0;
    if (inDigestWindow || usDigestWindow) {
      // Sleutel is de UTC-dag, consequent met tomorrowStr hierboven: binnen
      // het 9/10-venster valt elke salontijd die we bedienen (UTC-4 t/m UTC+2)
      // toch op dezelfde kalenderdag als UTC. Een VS-salon gebruikt zijn eigen
      // lokale dag (zie hieronder).
      const todayUtcStr = now.toISOString().split("T")[0];
      // Welke "morgen"-datums deze run nodig heeft: de UTC-morgen voor het
      // gewone venster, plus de lokale morgen van elke VS-zone die nu in zijn
      // ochtendvenster zit (in de praktijk dezelfde datum, maar zo hangt het
      // daar niet van af).
      const digestDates = new Set<string>();
      if (inDigestWindow) digestDates.add(tomorrowStr);
      for (const z of usDigestZones) digestDates.add(addDaysYmd(localDateStr(now, z), 1));
      const { data: dayAppts } = await supabase
        .from("appointments")
        .select("owner_id, date, time, client_name, service_name, staff_name, profiles!owner_id(business_name, email, salon_email, country_code, timezone, salon_lang, reminder_hours, reminder_hours_2, deactivated_at)")
        .in("date", [...digestDates])
        .eq("status", "confirmed")
        .is("cancelled_at", null);

      const byOwner = new Map<string, DigestRow[]>();
      for (const a of (dayAppts || []) as DigestRow[]) {
        if (!a.owner_id) continue;
        const list = byOwner.get(a.owner_id) || [];
        list.push(a);
        byOwner.set(a.owner_id, list);
      }
      for (const [ownerId, appts] of byOwner) {
        // Gedeactiveerde salon (23-10-2026): geen agenda-mail aan de eigenaar,
        // en ook geen salon_digest_log-rij — overslaan vóór de claim.
        if (appts[0].profiles?.deactivated_at) continue;
        const pz = appts[0].profiles || {};
        const salonTz = tzFor(pz.country_code, pz.timezone);
        let sentOn: string;
        let forDate: string;
        if (isUsCc(pz.country_code)) {
          // VS (fase 3): alleen om 9 of 10 uur 's ochtends op de klok van de
          // salon, en "vandaag"/"morgen" volgens die klok.
          if (!US_DIGEST_LOCAL_HOURS.has(localHour(now, salonTz))) continue;
          sentOn = localDateStr(now, salonTz);
          forDate = addDaysYmd(sentOn, 1);
        } else {
          if (!inDigestWindow) continue;
          // Een salon die om 09:00 UTC nog op gisteren staat zou anders
          // overmorgen als "morgen" krijgen; de claim hieronder is per UTC-dag.
          if (localDateStr(now, salonTz) !== todayUtcStr) continue;
          sentOn = todayUtcStr;
          forDate = tomorrowStr;
        }
        const mine = appts.filter((a) => a.date === forDate);
        if (mine.length === 0) continue;
        // Claim eerst de rij; ignoreDuplicates + select() gedraagt zich als
        // "insert … on conflict do nothing returning": bestond de rij al
        // (eerdere run vandaag), dan komt er een lege lijst terug en zwijgen
        // we. Bij een query-fout sturen we NIET — zonder claim kan elke
        // volgende uurrun in het venster dezelfde mail nogmaals sturen.
        const { data: claim, error: claimErr } = await supabase
          .from("salon_digest_log")
          .upsert(
            { owner_id: ownerId, sent_on: sentOn },
            { onConflict: "owner_id,sent_on", ignoreDuplicates: true },
          )
          .select("owner_id");
        if (claimErr) { console.error("digest claim failed:", ownerId, claimErr.message); continue; }
        if (!claim || claim.length === 0) continue; // vandaag al gedaan

        const p = pz;
        const ok = await sendOwnerDigest({
          email: p.salon_email || p.email || "",
          salon_name: p.business_name || "je salon",
          // Het overzicht bestaat in NL en EN (sendOwnerDigest: alles behalve
          // "en" wordt Nederlands), dus een Spaanstalige salon krijgt Engels.
          lang: salonLangOf(p) === "nl" ? "nl" : "en",
          date: forDate,
          reminderHours: Number(p.reminder_hours) || 0,
          // Tweede herinnering alleen als die echt meedoet (korter dan de eerste).
          reminderHours2: (Number(p.reminder_hours_2) > 0 && Number(p.reminder_hours_2) < (Number(p.reminder_hours) || 0)) ? Number(p.reminder_hours_2) : 0,
          country_code: p.country_code || null,
          appts: mine,
        });
        if (ok) digests++;
        else {
          // Mail mislukt: geef de claim terug, anders is dit voor deze salon
          // de laatste poging van vandaag en komt de agenda nooit meer aan.
          await supabase
            .from("salon_digest_log")
            .delete()
            .eq("owner_id", ownerId)
            .eq("sent_on", sentOn);
        }
      }
      // Hartslag zoals altijd in het UTC-venster; in een VS-run alleen als er
      // echt iets uitging (anders zou elk uur 13-20 UTC een rij geven).
      if (inDigestWindow || digests > 0) await recordDigestSent(digests);
    }

    const healthStatus = emailAttempts > 0 && emailFailures === emailAttempts
      ? "error"
      : emailFailures > 0 ? "degraded" : "success";
    await recordHealth(
      healthStatus,
      Date.now() - t0,
      sentCount,
      emailFailures > 0 ? `${emailFailures} van ${emailAttempts} herinneringsmails mislukt` : null,
    );
    return new Response(
      JSON.stringify({
        success: true,
        reminders_sent: sentCount,
        reminder_emails_failed: emailFailures,
        reminders_off: skippedOff,
        late_first_skipped: skippedLateFirst,
        owner_digests: digests,
        // Zichtbaar in de logs waaróm er nul digests waren: buiten het
        // 09/10-UTC-venster proberen we het niet eens; binnen het venster
        // betekent nul "niets te melden of alle eigenaren al geclaimd vandaag".
        digest_window: inDigestWindow,
        us_digest_window: usDigestWindow,
        date: tomorrowStr,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error) {
    await recordHealth("error", Date.now() - t0, 0, (error as Error).message);
    return new Response(
      JSON.stringify({ error: (error as Error).message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
