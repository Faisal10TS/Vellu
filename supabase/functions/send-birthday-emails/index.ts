// supabase/functions/send-birthday-emails/index.ts
//
// Runs once a day and sends a birthday wish + discount code to every client
// whose birthday (month + day) matches "today", scoped per salon.
//
// Gates:
//   1. Salon has profiles.birthday_email_enabled = true.
//   2. Client has clients.birthday OR manual_clients.birthday set and today's
//      month + day match. Year is ignored so a 2005-06-30 birthday triggers
//      every year on June 30.
//   3. We haven't already logged a send for (owner, client_email, today) —
//      the birthday_email_log UNIQUE constraint enforces this even if the
//      cron overlaps itself.
//   4. De salon heeft "Geen verjaardagsbericht" niet aangezet op de klantkaart
//      (manual_clients.birthday_off), ook niet voor een datum uit een boeking.
//
// Discount code format:
//   {prefix or "BDAY"}-{pct}-{5 willekeurige tekens}, bijv. BDAY-15-K7QM4.
//   Prefix komt uit profiles.birthday_email_code_prefix. De staart is bewust
//   willekeurig en niet uit het e-mailadres afgeleid — zie makeCode.
//
// De code werd alleen in birthday_email_log gezet en nergens anders. Boeken met
// die code liep daardoor gegarandeerd stuk: book-appointment accepteert alleen
// codes die het als geldig herkent en gaf "invalid_discount".
//
// WAAR DE CODE NU STAAT — en waarom niet meer in profiles.discount_codes:
// De vorige ronde schreef hem in profiles.discount_codes met active = true. Dat
// ging op drie manieren mis:
//   1. de view public_salons levert álle actieve codes uit aan anonieme
//      bezoekers, dus de code was door iedereen inwisselbaar én lekte de eerste
//      zes tekens van het e-mailadres van een klant;
//   2. twee klanten met dezelfde eerste zes tekens vóór de @ kregen exact
//      dezelfde code, en botste hij met een code van de eigenaar dan bleef die
//      van de eigenaar staan terwijl de klant de mail al had;
//   3. de eigenaar overschrijft die kolom in één keer vanuit de state van zijn
//      instellingenpagina (src/OwnerApp.jsx: `discount_codes: salonData.
//      discount_codes || []`), dus wie 's ochtends die pagina openhad en daarna
//      iets opsloeg, wiste alle verjaardagscodes van die dag.
// Daarom leeft elke code nu als eigen rij in birthday_discount_codes: één
// schrijver (deze functie), een UNIQUE (owner_id, code) die botsingen echt
// tegenhoudt, client_email als NOT NULL-kolom zodat book-appointment de code aan
// één persoon kan binden, en buiten bereik van zowel de publieke view als de
// overschrijvende opslag van de eigenaar.
//
// Auth: cron secret via x-cron-secret header (Vercel cron), or internal
// service-role secret for manual invocation.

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

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET") || "";
const FROM_ADDRESS = "noreply@vellu.cc";

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

function esc(s: unknown): string {
  if (s === null || s === undefined) return "";
  return String(s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function safeImg(url: unknown): string | null {
  if (!url || typeof url !== "string") return null;
  try { const u = new URL(url); return (u.protocol === "https:" || u.protocol === "http:") ? u.toString() : null; }
  catch { return null; }
}

// Zelfde eenregelige taalkiezer als txt() in send-emails: nl is de terugval,
// zodat een onbekende of lege taal nooit een halve mail oplevert.
function txt(lang: string, nl: string, en: string, es: string) {
  return lang === "en" ? en : lang === "es" ? es : nl;
}

// Taal per ontvanger. clients en manual_clients hebben geen lang-kolom, maar
// appointments wel: de taal waarin de klant boekte. Sinds 05-10-2026 (E2-06)
// krijgt de jarige de taal van haar LAATSTE afspraak bij deze salon (met een
// taal); pas zonder zo'n afspraak beslist het salon-land, zoals bij de
// owner-mails in send-reminders/send-followups. Daarvoor kreeg elke klant van
// een salon op Bonaire Nederlands, terwijl bij Eydy driekwart in het Engels boekt.
// NL/BE/AW/CW/BQ is de vaste DUTCH_COUNTRIES-lijst; SX doet hier mee.
const DUTCH_COUNTRIES = new Set(["NL", "BE", "AW", "CW", "BQ", "SX"]);
// Sinds 12-11-2026 gaat de taal die de salon zelf koos (profiles.salon_lang)
// vóór het land.
function langFor(salon: any): string {
  const own = String(salon?.salon_lang || "").toLowerCase();
  if (own === "nl" || own === "en" || own === "es") return own;
  return DUTCH_COUNTRIES.has(String(salon?.country_code || "NL").toUpperCase()) ? "nl" : "en";
}

// Elke run landt in cron_health; cron-watchdog bewaakt 'send-birthday-emails'
// sinds 05-10-2026 (E2-09). Daarvoor schreef deze functie niets en viel een
// stilstand niemand op.
async function recordHealth(status: string, ms: number, processed: number, err: unknown) {
  try {
    await supabase.from("cron_health").insert({
      job_name: "send-birthday-emails",
      status, duration_ms: ms, items_processed: processed,
      error_message: err ? String(err).slice(0, 500) : null,
    });
  } catch { /* monitoring mag de job nooit laten vallen */ }
}

// Alle rijen, niet de eerste 1000 (PostgREST-limiet, E2-12): pagina voor pagina
// met een vaste volgorde, zoals fetchAllRows in de app. build() levert elke
// keer een NIEUWE query met .order("id").
async function fetchAll(build: () => any, pageSize = 1000): Promise<{ data: any[]; error: any }> {
  const out: any[] = [];
  for (let page = 0; page < 200; page++) {
    const { data, error } = await build().range(page * pageSize, page * pageSize + pageSize - 1);
    if (error) return { data: out, error };
    out.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return { data: out, error: null };
}

// Geen Math.random(): hier hangt een korting aan, dus dezelfde crypto-bron als
// de annuleertokens in book-appointment.
const SUFFIX_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // zonder I/O/0/1
function randomSuffix(len = 3): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => SUFFIX_ALPHABET[b % SUFFIX_ALPHABET.length]).join("");
}

// De code was eerst afgeleid van het e-mailadres (BDAY-ESTHER-15). Dat leest
// prettig, maar het is te raden: wie het adres van een klant kent, kan de code
// uitrekenen en via validate_birthday_discount bevestigd krijgen dat die persoon
// deze maand een verjaardagskorting bij deze salon heeft. Het geld lag niet open
// — book-appointment bindt de code aan één adres en weigert de rest met
// discount_not_yours — maar het lekte wel wie er klant is, en dat is precies wat
// een boekingspagina niet hoort te vertellen. Daarom nu een willekeurige staart.
//
// Het percentage blijft leesbaar in de code staan (BDAY-15-K7QM4): dat is geen
// geheim, het staat groot in dezelfde mail, en het maakt de code herkenbaar voor
// de eigenaar als een klant hem aan de telefoon voorleest. 32^5 = ruim 33
// miljoen mogelijkheden per salon per percentage, dus raden is geen route meer.
function makeCode(prefix: string, pct: number): string {
  const p = (prefix || "BDAY").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "BDAY";
  return `${p}-${pct}-${randomSuffix(5)}`;
}

// Opbouw (08-12-2026) zoals de klantmails uit send-emails, via
// _shared/clientMail.ts: logo, rond cadeau-icoon, titel, één zin, de code groot
// in een eigen kaart, knop naar de boekingspagina. Geen emoji meer (die toonde
// elk toestel anders); alleen de teksten wisselen per taal (nl/en/es).
function renderHtml({ salonName, logo, accent, firstName, code, pct, slug, lang, validUntil }: {
  salonName: string;
  logo: string | null;
  accent: string;
  firstName: string;
  code: string;
  pct: number;
  slug: string;
  lang: string;
  validUntil: string; // "31 oktober" / "31 October" / "31 de octubre" (uitDatum)
}) {
  const k = clientKit(accent);
  const eS = esc(salonName);
  const eF = esc(firstName);
  const link = slug ? `https://vellu.cc/${slug}` : "";
  const heading = firstName
    ? txt(lang, `Gefeliciteerd, ${eF}!`, `Happy birthday, ${eF}!`, `¡Feliz cumpleaños, ${eF}!`)
    : txt(lang, "Gefeliciteerd!", "Happy birthday!", "¡Feliz cumpleaños!");
  const pre = txt(lang,
    `Een kadootje van ${salonName}: ${pct}% korting op je volgende afspraak.`,
    `A little gift from ${salonName}: ${pct}% off your next appointment.`,
    `Un regalo de ${salonName}: ${pct}% de descuento en tu próxima cita.`);
  return k.doc({ pre, logo, name: salonName },
    k.head("hgift", heading, txt(lang,
      `Van iedereen bij <strong>${eS}</strong> een fijne verjaardag toegewenst. Als kadootje krijg je ${pct}% korting op je volgende afspraak.`,
      `Wishing you a wonderful birthday from everyone at <strong>${eS}</strong>. As a little gift, enjoy ${pct}% off your next appointment.`,
      `De parte de todos en <strong>${eS}</strong>, te deseamos un feliz cumpleaños. Como regalo, ${pct}% de descuento en tu próxima cita.`))
    + k.codeBox(txt(lang, "Jouw code", "Your code", "Tu código"), code,
      txt(lang, `${pct}% korting · geldig t/m ${esc(validUntil)}`, `${pct}% off · valid until ${esc(validUntil)}`, `${pct}% de descuento · válido hasta el ${esc(validUntil)}`))
    + k.para(txt(lang,
      "Vul de code in bij het boeken (bij 'Heb je een kortingscode?') of noem hem in de salon.",
      "Enter the code when booking (under 'Have a discount code?') or mention it in the salon.",
      "Introduce el código al reservar (en '¿Tienes un código de descuento?') o dilo en el salón."))
    + (link ? k.btn(link, txt(lang, "Boek nu", "Book now", "Reservar ahora")) : "")
    + k.foot(txt(lang, "Nog een fijne dag, van ons allemaal!", "Have a lovely day, from all of us!", "¡Que tengas un día precioso, de parte de todos!")));
}

// Laatste dag van de maand waarin de mail de deur uit ging: de standaard
// ("Deze maand", profiles.birthday_code_days leeg).
function endOfMonth(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  return last.toISOString().slice(0, 10);
}

// Vervaldatum van een nieuwe code (sinds 15-10-2026 kiest de salon zelf hoe
// lang, TTNB). Leeg = t/m het einde van de maand; anders dagen vanaf vandaag,
// dezelfde rekenregel als create_birthday_code en de stempelkaart
// (current_date + dagen), begrensd op 7 t/m 365.
function expiryFor(sentOn: string, days: unknown): string {
  const n = Number(days);
  if (days == null || !Number.isFinite(n)) return endOfMonth(sentOn);
  const d = new Date(`${sentOn}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Math.max(7, Math.min(365, Math.round(n))));
  return d.toISOString().slice(0, 10);
}

// "31 oktober" in de taal van de mail; het jaar erbij als de code pas in een
// ander jaar verloopt dan vandaag.
function uitDatum(ymd: string, lang: string, sentOn: string, cc?: unknown): string {
  // Buiten de VS precies nl-NL / es-ES / en-GB; de VS schrijft de maand eerst.
  const locale = usDateLoc(lang, cc);
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", timeZone: "UTC" };
  if (ymd.slice(0, 4) !== sentOn.slice(0, 4)) opts.year = "numeric";
  try { return new Date(`${ymd}T12:00:00Z`).toLocaleDateString(locale, opts); } catch { return ymd; }
}

// Legt de code vast VOORDAT de mail de deur uit gaat, en geeft terug wat er
// daadwerkelijk in de database staat — de mail verstuurt exact die string. Dat is
// de enige volgorde waarin een botsing niet stilletjes de verkeerde korting kan
// opleveren: schreven we pas achteraf weg, dan had de klant al een mail met een
// code die van iemand anders bleek te zijn.
//
// Botsingen worden op twee niveaus afgevangen:
//   - `taken` bevat de codes die de eigenaar zelf in profiles.discount_codes heeft
//     staan. book-appointment kijkt daar eerst; een verjaardagscode met dezelfde
//     naam zou dus nooit gelezen worden en de klant zou de korting van de eigenaar
//     (of een uitgezette code) krijgen. Die naam slaan we meteen over.
//   - UNIQUE (owner_id, code) in de database vangt de rest, inclusief twee runs
//     die elkaar overlappen. Op 23505 proberen we opnieuw met een andere staart.
// Dezelfde klant die opnieuw jarig is (of een tweede keer in dezelfde maand in de
// lijst belandt) krijgt haar bestaande code terug met een verlengde geldigheid —
// een tweede rij zou een tweede code betekenen voor één verjaardag.
async function reserveCode(
  ownerId: string,
  email: string,
  prefix: string,
  pct: number,
  expiresOn: string,
  taken: Set<string>,
): Promise<{ code: string; created: boolean; expiresOn: string } | null> {
  // Heeft deze klant bij deze salon al een lopende code? Dan die hergebruiken en
  // de geldigheid oprekken tot de nieuwe vervaldatum (nooit inkorten). limit(1) in plaats van
  // maybeSingle(): een afgebroken run uit het verleden kan meer dan één rij
  // hebben achtergelaten en daar mag de mail van vandaag niet op stuklopen.
  // Alleen een ONGEBRUIKTE VERJAARDAGScode (O1-08): zonder kind-filter kon
  // hier een stempelkaartcode van dezelfde klant worden hergebruikt (en ingekort
  // tot het eind van de maand), en zonder used_at-filter een al ingewisselde code.
  const { data: mine } = await supabase
    .from("birthday_discount_codes")
    .select("id, code, discount_pct, expires_on")
    .eq("owner_id", ownerId)
    .eq("client_email", email)
    .eq("kind", "birthday")
    .is("used_at", null)
    .order("expires_on", { ascending: false })
    .limit(1);
  const existing = (mine || [])[0];
  // Alleen hergebruiken als de bestaande code bij het HUIDIGE percentage hoort.
  // Heeft de eigenaar zijn percentage inmiddels gewijzigd, dan zou de mail "20%
  // korting" zeggen boven een code die op 15 staat. Dan liever een nieuwe code.
  // We toetsen op de kolom discount_pct en niet meer op de code-tekst: sinds de
  // code willekeurig is, valt het percentage er niet meer betrouwbaar uit te
  // lezen (een oude code van vóór deze wijziging heeft een ander formaat).
  const reusable = existing != null && Number(existing.discount_pct) === Number(pct);
  if (existing?.code && reusable) {
    // Nooit inkorten (sinds 15-10-2026): liep de bestaande code al langer
    // (eerder langere instelling), dan blijft die datum staan en noemt de mail
    // die. ISO-datums vergelijken als tekst is veilig.
    const keep = String(existing.expires_on || "") > expiresOn ? String(existing.expires_on) : expiresOn;
    const { error: extErr } = await supabase.from("birthday_discount_codes")
      .update({ discount_pct: pct, expires_on: keep }).eq("id", existing.id);
    if (!extErr) return { code: String(existing.code), created: false, expiresOn: keep };
    console.error("Extend existing birthday code failed:", extErr);
  }

  for (let attempt = 0; attempt < 6; attempt++) {
    // Elke poging is een verse trekking. `taken` bevat de codes die de eigenaar
    // zelf al gebruikt, zodat een verjaardagscode nooit een bestaande code van de
    // salon kaapt.
    const code = makeCode(prefix, pct);
    if (taken.has(code)) continue;
    const { error } = await supabase.from("birthday_discount_codes").insert({
      owner_id: ownerId,
      code,
      client_email: email,
      discount_pct: pct,
      expires_on: expiresOn,
    });
    if (!error) { taken.add(code); return { code, created: true, expiresOn }; }
    if (error.code !== "23505") { console.error("Reserve code failed:", error); return null; }
    // 23505 = de naam was al bezet (andere klant, of een parallelle run).
    taken.add(code);
  }
  console.error(`Kon geen unieke verjaardagscode maken voor ${email} (salon ${ownerId})`);
  return null;
}

// Mail niet aangekomen? Dan hoort de code ook niet inwisselbaar te zijn. Alleen
// rijen die we in deze run zelf hebben aangemaakt worden teruggedraaid — een
// hergebruikte bestaande code van dezelfde klant blijft staan.
async function releaseCode(ownerId: string, code: string) {
  const { error } = await supabase
    .from("birthday_discount_codes").delete().eq("owner_id", ownerId).eq("code", code);
  if (error) console.error("Release code failed:", error);
}

// Opruimen in een APARTE pas over álle salons, buiten de opt-in-filters om.
// Waarom los: het opruimen hing vast aan dezelfde query die salons filtert op
// birthday_email_enabled + een ingevuld kortingspercentage + een actief
// abonnement. Zette een salon de verjaardagsmail uit, of liep zijn abonnement af,
// dan kwam hij nooit meer door die filters en bleven zijn oude codes voor altijd
// actief staan — precies de salons waar niemand nog meekijkt.
async function purgeExpiredCodes(today: string) {
  let removed = 0;

  // 1. De eigen tabel: één delete over alle eigenaren heen, geen filter op wie
  //    dan ook. expires_on is de laatste dag waarop de code geldig is (de mail
  //    noemt die datum: "geldig t/m …"), dus pas weg vanaf de dag erna.
  //    ALLEEN verjaardagscodes (12-12-2026): de stempelkaart-trigger telt de
  //    uitgegeven codes per klant aan de hand van de rijen. Verdween een
  //    verlopen (of al gebruikte) stempelkaartcode, dan zakte die telling en
  //    gaf het volgende bezoek meteen weer een nieuwe beloning. Een verlopen
  //    stempelkaartcode werkt toch niet meer (book-appointment kijkt naar
  //    expires_on), dus laten staan is veilig.
  const { data: gone, error: delErr } = await supabase
    .from("birthday_discount_codes").delete().eq("kind", "birthday").lt("expires_on", today).select("id");
  if (delErr) console.error("Purge birthday_discount_codes failed:", delErr);
  else removed += (gone || []).length;

  // 1b. Verlopen stempelkaartcodes die nooit gemaild zijn: uit de mailrij van
  //     loyalty-notify halen (die pakt notified_at = null, oudste eerst, 25 per
  //     keer, zonder vervaldatumfilter). Tot 12-12-2026 deed het weggooien dat;
  //     nu blijven de rijen staan, dus anders bleef zo'n code eeuwig in de rij
  //     (onbezorgbaar adres) of ging er alsnog een mail uit met een verlopen
  //     "geldig t/m".
  const { error: retireErr } = await supabase
    .from("birthday_discount_codes").update({ notified_at: new Date().toISOString() })
    .eq("kind", "loyalty").is("notified_at", null).lt("expires_on", today);
  if (retireErr) console.error("Retire expired loyalty codes failed:", retireErr);

  // 2. Restanten in profiles.discount_codes van vóór de eigen tabel. De migratie
  //    haalt ze eenmalig weg; deze pas is het vangnet als er ergens nog een oude
  //    versie van deze functie draait. Codes van de eigenaar zelf hebben geen
  //    source-veld en blijven dus gegarandeerd staan.
  //    Let op: .contains() moet hier een JSON-STRING krijgen. Geef je een array
  //    mee, dan maakt postgrest-js er `cs.{...}` van (de vorm voor Postgres-
  //    arrays) en matcht een jsonb-kolom nooit.
  const { data: legacy, error: legErr } = await supabase
    .from("profiles").select("id, discount_codes")
    .contains("discount_codes", JSON.stringify([{ source: "birthday" }]));
  if (legErr) { console.error("Load legacy birthday codes failed:", legErr); return removed; }

  for (const p of legacy || []) {
    const current: any[] = Array.isArray(p.discount_codes) ? p.discount_codes : [];
    const kept = current.filter((c: any) =>
      c?.source !== "birthday" || String(c?.expires_at || "") >= today);
    if (kept.length === current.length) continue;
    const { error: upErr } = await supabase
      .from("profiles").update({ discount_codes: kept }).eq("id", p.id);
    if (upErr) console.error("Purge legacy birthday codes failed:", upErr);
    else removed += current.length - kept.length;
  }

  return removed;
}

async function sendEmail(to: string, subject: string, html: string, salonName: string, replyTo?: string) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: `${salonName} <${FROM_ADDRESS}>`,
      to: [to],
      subject,
      html,
      ...(replyTo ? { reply_to: replyTo } : {}),
    }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`Resend ${res.status}: ${txt}`);
  }
  return res.json().catch(() => ({}));
}

serve(async (req) => {
  if (req.method !== "POST" && req.method !== "GET") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), { status: 405 });
  }
  if (!RESEND_API_KEY) return new Response(JSON.stringify({ error: "email_not_configured" }), { status: 500 });

  // Auth: cron secret (Vercel) OR internal service-role secret.
  const cronHeader = req.headers.get("x-cron-secret") || req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  const isCron = !!CRON_SECRET && cronHeader === CRON_SECRET;
  const isInternal = cronHeader && cronHeader === SUPABASE_SERVICE_KEY;
  if (!isCron && !isInternal) {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
  }

  const t0 = Date.now();
  const today = new Date();
  const mm = String(today.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(today.getUTCDate()).padStart(2, "0");
  const sentOn = today.toISOString().slice(0, 10);
  // 29 februari bestaat drie van de vier jaar niet; wie dan jarig is, krijgt de
  // mail op 28 februari (E2-20). Daarvoor kreeg zo iemand drie jaar lang niets.
  const yr = today.getUTCFullYear();
  const isLeap = (yr % 4 === 0 && yr % 100 !== 0) || yr % 400 === 0;
  const alsoFeb29 = !isLeap && mm === "02" && dd === "28";

  // Eerst opruimen, dan pas versturen — en bewust vóór (en buiten) de gefilterde
  // salon-query hieronder, zodat ook salons die de verjaardagsmail hebben
  // uitgezet of geen lopend abonnement meer hebben van hun verlopen codes af
  // komen. Zie purgeExpiredCodes.
  const totalPurged = await purgeExpiredCodes(sentOn);

  // Only salons that have opted in and have a discount % configured.
  // discount_codes komt mee om naambotsingen met de eigen codes van de eigenaar
  // te vermijden (zie reserveCode) — we schrijven die kolom niet meer.
  // Twee losse opties per salon: de mail naar de klant (birthday_email_enabled +
  // percentage) en/of een melding naar de eigenaar (birthday_notify_owner).
  // Een salon met alleen de melding aan wil géén mails — daarom pas in de lus
  // beslissen wat er per salon gebeurt.
  const { data: salons, error: salonErr } = await supabase
    .from("profiles")
    .select("id, business_name, email, salon_email, accent_color, logo_url, slug, birthday_email_enabled, birthday_email_discount_pct, birthday_email_code_prefix, birthday_code_days, birthday_notify_owner, subscription_status, discount_codes, country_code, salon_lang")
    // Hoofdschakelaar: staat de verjaardagsactie uit, dan doet deze functie
    // voor die salon niets — ook niet als de deelvlaggen nog aan staan.
    .eq("birthday_feature_enabled", true)
    .or("birthday_email_enabled.eq.true,birthday_notify_owner.eq.true")
    // Gedeactiveerde salon (23-10-2026): geen klantmails en geen push.
    .is("deactivated_at", null);
  if (salonErr) {
    console.error("Load salons failed:", salonErr);
    await recordHealth("error", Date.now() - t0, 0, `load salons: ${salonErr.message}`);
    return new Response(JSON.stringify({ error: "db_error" }), { status: 500 });
  }

  let totalSent = 0;
  let totalSkipped = 0;
  let totalErrors = 0;
  let totalCodes = 0;

  for (const salon of salons || []) {
    // Skip inactive subscriptions so a cancelled account doesn't keep spending
    // our email quota / Twilio credits (once we wire that in).
    if (salon.subscription_status && !["active", "trialing"].includes(String(salon.subscription_status))) {
      continue;
    }
    const pct = salon.birthday_email_discount_pct as number;
    const prefix = String(salon.birthday_email_code_prefix || "BDAY");
    const salonName = String(salon.business_name || "Vellu");
    const accent = /^#[0-9a-fA-F]{6}$/.test(String(salon.accent_color || "")) ? String(salon.accent_color) : "#c9a96e";
    const logo = safeImg(salon.logo_url);
    const replyTo = String(salon.salon_email || salon.email || "") || undefined;
    const slug = String(salon.slug || "");
    // Terugvaltaal (salontaal of salon-land) voor jarigen zonder afspraak met een taal. Zie langFor.
    const countryLang = langFor(salon);

    // Collect all birthday-matching client contacts this salon has ever seen.
    // Manual clients live under manual_clients; appointment-derived contacts
    // live indirectly via the clients table joined by email in appointments.
    // We just take the union and dedupe by email.

    // Manual clients: filter server-side using extract() to keep the payload small.
    // Alle pagina's (E2-12), niet alleen de eerste 1000.
    const { data: manuals, error: manErr } = await fetchAll(() => supabase
      .from("manual_clients")
      .select("id, email, name, birthday")
      .eq("owner_id", salon.id)
      .eq("hidden", false)
      .not("email", "is", null)
      .not("birthday", "is", null)
      .order("id"));

    // Appointment-derived: appointments hold a client_email + client_name and
    // a client_id linking to public.clients where we now store birthday too.
    // Ook hier alle pagina's; date/time/lang erbij voor de taal van de klant.
    const { data: apptRows, error: apptErr } = await fetchAll(() => supabase
      .from("appointments")
      .select("id, client_email, client_name, date, time, lang, clients(first_name, last_name, birthday)")
      .eq("owner_id", salon.id)
      .not("client_email", "is", null)
      .order("id"));
    // Klanten met "Geen verjaardagsbericht" (O2-10): geen mail, geen code en
    // niet in de melding aan de eigenaar, welke datum er ook staat.
    const { data: offRows, error: offErr } = await fetchAll(() => supabase
      .from("manual_clients")
      .select("id, email")
      .eq("owner_id", salon.id)
      .eq("birthday_off", true)
      .not("email", "is", null)
      .order("id"));
    if (manErr || apptErr || offErr) {
      // Een halve lijst zou jarigen stil overslaan (of een uitgezette klant
      // tóch mailen): tel het als fout en ga door met de volgende salon.
      console.error("Load birthday contacts failed:", salon.id, manErr?.message || apptErr?.message || offErr?.message);
      totalErrors++;
      continue;
    }
    const offEmails = new Set(
      (offRows || []).map((r: any) => String(r.email || "").trim().toLowerCase()).filter(Boolean),
    );

    // Taal van de klant: die van haar laatste afspraak bij deze salon die een
    // taal heeft (E2-06).
    const langByEmail: Record<string, { at: string; lang: string }> = {};
    for (const a of apptRows) {
      const l = String(a.lang || "").toLowerCase();
      if (l !== "nl" && l !== "en" && l !== "es") continue;
      const em = String(a.client_email || "").trim().toLowerCase();
      if (!em) continue;
      const at = `${a.date || ""} ${String(a.time || "").slice(0, 5)}`;
      if (!langByEmail[em] || at > langByEmail[em].at) langByEmail[em] = { at, lang: l };
    }

    // De verjaardag die de salon ZELF in haar klantenlijst heeft staan
    // (manual_clients) wint van de gedeelde clients-rij (O2-10). Heeft een
    // klant hier een eigen verjaardag, dan telt de clients-verjaardag niet mee —
    // anders stuurde een verbeterde datum in de klantkaart alsnog een mail op
    // de oude, verkeerde dag.
    const manualBdayEmails = new Set(
      manuals.map((m: any) => String(m.email || "").trim().toLowerCase()).filter(Boolean),
    );

    type Contact = { email: string; name: string; birthday: string };
    const byEmail: Record<string, Contact> = {};
    const takeIfBdayToday = (email: string, name: string, birthday: string | null | undefined) => {
      if (!email || !birthday) return;
      const em = email.trim().toLowerCase();
      if (!em || offEmails.has(em)) return;
      const bstr = String(birthday);
      if (bstr.length < 10) return;
      const bmm = bstr.slice(5, 7);
      const bdd = bstr.slice(8, 10);
      const isToday = (bmm === mm && bdd === dd) || (alsoFeb29 && bmm === "02" && bdd === "29");
      if (!isToday) return;
      if (!byEmail[em]) byEmail[em] = { email: em, name: name || "", birthday: bstr };
    };
    for (const m of manuals) takeIfBdayToday(String(m.email), String(m.name || ""), m.birthday as string);
    for (const a of apptRows) {
      const cliRow = a as { client_email: string; client_name?: string; clients?: { first_name?: string; last_name?: string; birthday?: string } };
      const email = String(cliRow.client_email || "");
      if (manualBdayEmails.has(email.trim().toLowerCase())) continue;
      const client = cliRow.clients;
      const fullName = cliRow.client_name || [client?.first_name, client?.last_name].filter(Boolean).join(" ");
      takeIfBdayToday(email, fullName, client?.birthday);
    }

    const targets = Object.values(byEmail);
    // Geen jarige klanten vandaag: niets te doen. Het opruimen van verlopen codes
    // gebeurt niet meer hier maar in purgeExpiredCodes, buiten deze lus om.
    if (targets.length === 0) continue;

    // Melding voor de eigenaar (optie): één push per salon per dag met de namen.
    // Fire-and-forget richting send-push-notification (x-internal-secret, net
    // als book-appointment); geen abonnement = de functie doet gewoon niets.
    if (salon.birthday_notify_owner === true) {
      const names = targets.map((t) => t.name || t.email).join(", ");
      const nlOwner = countryLang === "nl";
      try {
        await fetch(`${SUPABASE_URL}/functions/v1/send-push-notification`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-internal-secret": SUPABASE_SERVICE_KEY },
          body: JSON.stringify({
            user_id: salon.id,
            title: nlOwner ? "🎂 Jarige klant" : "🎂 Client birthday",
            body: nlOwner ? `Vandaag jarig: ${names}` : `Birthday today: ${names}`,
            url: "/owner",
            tag: `bday-${sentOn}`,
          }),
        });
      } catch (e) {
        console.error("Birthday push failed:", e);
      }
    }
    // Zonder de mail-optie (of zonder percentage) stopt het hier voor deze salon.
    if (salon.birthday_email_enabled !== true || !Number.isFinite(pct) || pct < 1) continue;

    // Filter out any (owner, email, today) rows already logged so a re-run
    // doesn't double-send.
    const emails = targets.map(t => t.email);
    const { data: alreadyLogged } = await supabase
      .from("birthday_email_log")
      .select("client_email")
      .eq("owner_id", salon.id)
      .eq("sent_on", sentOn)
      .in("client_email", emails);
    const doneSet = new Set((alreadyLogged || []).map(r => String(r.client_email).toLowerCase()));

    // Namen die de eigenaar zelf al gebruikt. book-appointment kijkt eerst in
    // deze lijst, dus een verjaardagscode met dezelfde naam zou nooit als
    // verjaardagscode gelezen worden. Eén keer per salon opbouwen.
    const ownerCodeNames = new Set(
      (Array.isArray(salon.discount_codes) ? salon.discount_codes : [])
        .map((c: any) => String(c?.code || "").toUpperCase())
        .filter(Boolean),
    );
    const expiresOn = expiryFor(sentOn, salon.birthday_code_days);

    for (const t of targets) {
      if (doneSet.has(t.email)) { totalSkipped++; continue; }
      const lang = langByEmail[t.email]?.lang || countryLang;
      const firstName = String(t.name || "").split(/\s+/)[0] || "";
      // Eerst de code vastleggen, dan pas mailen: de mail moet exact de string
      // bevatten die in de database staat. Andersom kon de klant een code in
      // handen krijgen die uiteindelijk van iemand anders bleek te zijn.
      const reserved = await reserveCode(salon.id, t.email, prefix, pct, expiresOn, ownerCodeNames);
      if (!reserved) { totalErrors++; continue; }
      const code = reserved.code;
      const html = renderHtml({ salonName, logo, accent, firstName, code, pct, slug, lang, validUntil: uitDatum(reserved.expiresOn, lang, sentOn, salon.country_code) });
      const subject = txt(lang,
        `🎉 Gefeliciteerd van ${salonName}`,
        `🎉 Happy birthday from ${salonName}`,
        `🎉 Feliz cumpleaños de parte de ${salonName}`);
      try {
        await sendEmail(t.email, subject, html, salonName, replyTo);
        // Insert log row — the UNIQUE constraint guarantees we only ever
        // record one send per (owner, email, day).
        const { error: logErr } = await supabase.from("birthday_email_log").insert({
          owner_id: salon.id,
          client_email: t.email,
          sent_on: sentOn,
          discount_code: code,
        });
        if (logErr && logErr.code !== "23505") {
          // Any error other than a duplicate key is worth surfacing but
          // shouldn't stop the loop.
          console.error("Log insert failed:", logErr);
        }
        totalCodes++;
        totalSent++;
      } catch (e) {
        console.error(`Birthday email failed for ${t.email}:`, e);
        // De mail is niet aangekomen, dus de code hoort niet inwisselbaar te
        // blijven. Alleen terugdraaien wat we hier zelf hebben aangemaakt.
        if (reserved.created) await releaseCode(salon.id, code);
        totalErrors++;
      }
    }
  }

  // Alles mislukt = 'error' (cron-watchdog mailt), een deel = 'degraded'.
  const attempts = totalSent + totalErrors;
  await recordHealth(
    attempts > 0 && totalErrors === attempts ? "error" : totalErrors > 0 ? "degraded" : "success",
    Date.now() - t0,
    totalSent,
    totalErrors > 0 ? `${totalErrors} van ${attempts} verjaardagsmails mislukt` : null,
  );

  return new Response(JSON.stringify({
    success: true,
    sent: totalSent,
    skipped_already_sent: totalSkipped,
    codes_activated: totalCodes,
    codes_purged: totalPurged,
    errors: totalErrors,
    date: sentOn,
  }), { headers: { "Content-Type": "application/json" } });
});
