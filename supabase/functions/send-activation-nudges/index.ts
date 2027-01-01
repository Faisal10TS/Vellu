// supabase/functions/send-activation-nudges/index.ts
// ACTIVATIEMAILS van Team Vellu (Faisal 01-11-2026, "Automatic emails"). Sinds
// 01-01-2027 sturen ze op het INVULLEN van de agenda in plaats van op het delen
// van de link: salons die in hun eerste weken zelf 4 afspraken invoerden bleven
// klant, wie na 0 of 1 afspraak stopte kwam niet terug.
//   no_services  1 dag na aanmelden nog geen zichtbare dienst → "zet je
//                behandelingen erop met één foto", knop naar Prijslijst inlezen,
//                eronder een link om ze zelf toe te voegen.
//   no_bookings  3 dagen na aanmelden wél diensten, maar hooguit één afspraak
//                (vaak een eigen test) → "zet je eigen afspraken erin", knop naar
//                Afspraak toevoegen, daaronder importeren, dan pas de boekingslink
//                met "Deel via WhatsApp".
//   halfway      halverwege de proef (14 dagen: dag 7, 30 dagen: dag 15) doet de
//                salon nog weinig: minder dan 4 afspraken, of niets vanaf vandaag.
//                De inhoud hangt af van wat er mist (missing): services,
//                appointments of planned. Staan haar meldingen al aan, dan geen
//                regel "Zet Vellu op je telefoon"; heeft ze nog geen klanten
//                (hooguit één afspraak), dan ook haar boekingslink.
// "De komende dagen" en niet "deze week": de taak draait elke dag, ook op zondag.
// Een afspraak met e-mailadres stuurt de klant meteen een bevestiging (vinkje in
// het formulier, staat standaard aan); dat zeggen de mails erbij, anders mailt een
// salon die haar agenda overneemt ongemerkt al haar klanten.
// Regels:
//   - elke soort hooguit één keer per salon (activation_nudges, PK owner+kind),
//     hooguit één mail per dag, en no_services/no_bookings gaan voor;
//   - dagen zijn KALENDERDAGEN op de klok van de salon, want de taak draait één
//     keer per dag (14:00 UTC): met blokken van 24 uur kwam "na 1 dag" bij wie
//     zich 's avonds aanmeldt pas op dag 2;
//   - echte afspraken: geen kassaverkoop en niet geannuleerd;
//   - no_services en no_bookings: alleen tijdens een lopende proef of een actief
//     abonnement (na een verlopen proef staat het dashboard op pauze) en korter
//     dan 30 dagen na aanmelden, dus geen inhaalronde voor oude accounts;
//   - halfway: alleen bij een lopende proef, tot 4 dagen voor het einde (daarna
//     komt de proefmail van send-renewal-reminder) en minstens 2 dagen na een
//     ander duwtje. Deze regels gelden ook met only_owners, want de tekst klopt
//     alleen dan;
//   - nooit demo of gedeactiveerd, altijd een geldig adres en een slug.
// Geen proefverlenging (Faisal 01-11: "we are not extending the trial unless
// i say so"). Taal: wat de salon zelf koos (profiles.salon_lang), anders de
// landregel (salonLangOf). Afzender "Vellu", ondertekening "Team Vellu", nooit
// een persoonsnaam; reply-to mirahventures@vellu.cc.
//
// Aanroepen (verify_jwt=false in config.toml, de functie controleert zelf):
//   1. pg_cron-job send-activation-nudges-daily met x-cron-secret (vault, via
//      rpc cron_secret_ok) → mode send.
//   2. Opdracht via SQL: insert into activation_nudge_jobs (mode, test_to |
//      only_owners) returning id, secret → POST { job_id, secret }.
// Modi:
//   test    → alle soorten (halfway in drie standen) naar test_to, met de
//             demo-salon en voorbeeldaantallen, in test_lang (nl, en of es)
//   dry_run → wie nu welke mail zou krijgen, en waarom de rest niet
//   send    → echt versturen; met only_owners precies die salons, zonder de
//             dagelijkse regels (proef, leeftijd, dag 1/3) maar nog steeds
//             hooguit één keer per soort

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { btn, btn2, card, esc, foot, head, lab, linkBox, note, para, sub, subLink, teamMail, tileIcon, tileNum, val } from "../_shared/teamMail.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") || "";
const SITE = "https://vellu.cc";
const FROM_ADDRESS = "noreply@vellu.cc";
const REPLY_TO = "mirahventures@vellu.cc";

const DAY_MS = 24 * 60 * 60 * 1000;
const NO_SERVICES_AFTER_DAYS = 1;
// Gelijk aan NO_BOOKINGS_AFTER_DAYS in src/AdminDashboard.jsx.
const NO_BOOKINGS_AFTER_DAYS = 3;
const MAX_ACCOUNT_AGE_DAYS = 30;
// Halverwege de proef: onder dit aantal afspraken draait een salon nog niet
// echt, en deze mail gaat alleen met meer dan HALFWAY_STOP_DAYS dagen te gaan.
const ENOUGH_APPTS = 4;
const HALFWAY_STOP_DAYS = 4;
const HALFWAY_GAP_DAYS = 2;
const KINDS = ["no_services", "no_bookings", "halfway"] as const;
type Kind = typeof KINDS[number];
// Wat er mist in de mail halverwege.
const MISSING = ["services", "appointments", "planned"] as const;
type Missing = typeof MISSING[number];
type Lang = "nl" | "en" | "es";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// Zelfde controle als send-renewal-reminder c.s.
async function cronAuthorized(req: Request): Promise<boolean> {
  const internal = req.headers.get("x-internal-secret") || "";
  if (internal && internal === SUPABASE_SERVICE_KEY) return true;
  const cron = req.headers.get("x-cron-secret") || "";
  if (!cron) return false;
  if (CRON_SECRET && cron === CRON_SECRET) return true;
  try {
    const { data, error } = await supabase.rpc("cron_secret_ok", { p_secret: cron });
    return !error && data === true;
  } catch { return false; }
}

// Taal van de salon: zelf gekozen (profiles.salon_lang), anders het land. Tot
// 01-01-2027 gingen deze mails naar iedereen in het Engels. Het WhatsApp-bericht
// aan haar klanten staat in dezelfde taal.
const DUTCH_COUNTRIES = new Set(["NL", "BE", "AW", "CW", "BQ", "SX"]);
const salonLangOf = (p: { salon_lang?: string | null; country_code?: string | null }): Lang => {
  const own = String(p?.salon_lang || "").toLowerCase();
  if (own === "nl" || own === "en" || own === "es") return own;
  return DUTCH_COUNTRIES.has(String(p?.country_code || "NL").toUpperCase()) ? "nl" : "en";
};

// Tijdzone per land, zelfde tabellen als tzFor in send-renewal-reminder en
// shared.jsx (samen wijzigen). Onbekend land = Amsterdam; een salon in de VS
// kiest er zelf een (profiles.timezone).
const TZ_BY_COUNTRY: Record<string, string> = { NL: "Europe/Amsterdam", BE: "Europe/Brussels", GB: "Europe/London", AW: "America/Curacao", CW: "America/Curacao", BQ: "America/Curacao", SX: "America/Curacao", US: "America/New_York" };
const SALON_TZS: Record<string, string[]> = {
  US: ["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu"],
};
const tzFor = (code?: unknown, tz?: string | null) => {
  const cc = String(code || "").toUpperCase();
  if (tz && (SALON_TZS[cc] || []).includes(tz)) return tz;
  return TZ_BY_COUNTRY[cc] || "Europe/Amsterdam";
};
// Kalenderdag (YYYY-MM-DD) op een klok, en het verschil in kalenderdagen.
const ymdIn = (tz: string, d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY_MS);
// "Vrijdag 15 januari" op de klok van de salon; VS met de maand eerst.
const dayLabel = (iso: string, lang: Lang, cc?: string | null, tz?: string | null) => {
  const us = String(cc || "").toUpperCase() === "US";
  const loc = lang === "nl" ? "nl-NL" : lang === "es" ? (us ? "es-US" : "es-ES") : us ? "en-US" : "en-GB";
  const s = new Intl.DateTimeFormat(loc, { timeZone: tzFor(cc, tz), weekday: "long", day: "numeric", month: "long" }).format(new Date(iso));
  return s.charAt(0).toUpperCase() + (lang === "es" ? s.slice(1).replace(",", "") : s.slice(1));
};

// login: het loginadres uit Supabase Auth, alleen gezet als de mail naar precies
// dat adres gaat (zie loginFor); dan staat er een regel "Je Vellu-login" in.
// services en appts zijn echte aantallen uit de database. missing, trialEnds en
// autopay horen bij halfway (autopay = er loopt al een Mollie-abonnement, dus
// dan beloven we niet dat er niets wordt afgeschreven; late = meer dan een dag
// over de helft van de proef; push = haar meldingen staan al aan).
type Salon = {
  salon: string; slug: string; login?: string; cc?: string | null; tz?: string | null;
  services?: number; appts?: number; missing?: Missing; trialEnds?: string | null; autopay?: boolean; late?: boolean; push?: boolean;
};
const WA_TEXT: Record<Lang, (url: string) => string> = {
  nl: (url) => `Je kunt nu online een afspraak bij ons boeken: ${url}`,
  en: (url) => `You can now book your appointment with us online: ${url}`,
  es: (url) => `Ya puedes reservar tu cita con nosotros online: ${url}`,
};
// Zinnen die in meer soorten terugkomen.
const COMMON = {
  nl: {
    questions: "Vragen? Reageer gewoon op deze mail, of vraag het de helpchat.",
    ended: "Je gratis proefperiode is afgelopen, dus Vellu vraagt je eerst een abonnement te kiezen. Je boekingspagina blijft intussen gewoon online.",
    login: "Je Vellu-login", loginSub: "Log altijd in met precies dit adres.",
    upload: "Prijslijst uploaden", add: "Afspraak toevoegen",
    importAsk: "Heb je ze in een ander boekingssysteem?", importLink: "Importeer ze",
    confirm: "Vul je een e-mailadres in, dan krijgt je klant meteen een bevestiging. Die kun je uitvinken.",
    noClients: "Nog geen klanten? Deel dan je link",
  },
  en: {
    questions: "Questions? Just reply to this email, or ask the help chat.",
    ended: "Your free trial has ended, so Vellu will first ask you to choose a plan. Your booking page stays online in the meantime.",
    login: "Your Vellu login", loginSub: "Always sign in with exactly this address.",
    upload: "Upload my price list", add: "Add an appointment",
    importAsk: "Are they in another booking system?", importLink: "Import them",
    confirm: "If you fill in an email address, your client gets a confirmation right away. You can untick that.",
    noClients: "No clients yet? Share your link",
  },
  es: {
    questions: "¿Preguntas? Responde a este correo o pregunta en el chat de ayuda.",
    ended: "Tu prueba gratis ha terminado, así que Vellu te pedirá primero que elijas un plan. Mientras tanto, tu página de reservas sigue en línea.",
    login: "Tu acceso a Vellu", loginSub: "Inicia sesión siempre con exactamente esta dirección.",
    upload: "Subir lista de precios", add: "Agregar cita",
    importAsk: "¿Las tienes en otro sistema de reservas?", importLink: "Impórtalas",
    confirm: "Si pones un correo, tu cliente recibe enseguida una confirmación. Puedes desmarcarla.",
    noClients: "¿Todavía no tienes clientes? Comparte tu enlace",
  },
};
const NO_SERVICES = {
  nl: {
    subject: "Zet je behandelingen op Vellu met één foto",
    pre: "Maak een foto van je prijslijst en Vellu zet je behandelingen erop.",
    title: "Eén foto, al je behandelingen",
    intro: "Klanten kunnen nog niet boeken: er staan nog geen behandelingen op je boekingspagina.",
    steps: [["Maak een foto", "Van je prijslijst, of kies een pdf."], ["Controleer", "Vellu leest de prijzen en vult de tijden in. Jij kijkt alles na."], ["Klaar", "Alles staat in één keer op je boekingspagina."]],
    oneAsk: "Liever één voor één?", oneLink: "Voeg ze zelf toe",
  },
  en: {
    subject: "Put your treatments on Vellu with one photo",
    pre: "Snap your price list and Vellu fills in your treatments for you.",
    title: "One photo, all your treatments",
    intro: "Clients can't book yet: your booking page has no treatments on it.",
    steps: [["Take a photo", "Of your price list, or pick a PDF."], ["Check it", "Vellu reads the prices and fills in the times. You check everything."], ["Done", "Everything goes on your booking page in one go."]],
    oneAsk: "Prefer one by one?", oneLink: "Add them yourself",
  },
  es: {
    subject: "Agrega tus tratamientos a Vellu con una foto",
    pre: "Toma una foto de tu lista de precios y Vellu agrega tus tratamientos.",
    title: "Una foto, todos tus tratamientos",
    intro: "Los clientes todavía no pueden reservar: tu página de reservas aún no tiene tratamientos.",
    steps: [["Toma una foto", "De tu lista de precios, o elige un PDF."], ["Revisa", "Vellu lee los precios y completa la duración. Tú lo revisas todo."], ["Listo", "Todo queda en tu página de reservas de una vez."]],
    oneAsk: "¿Prefieres uno por uno?", oneLink: "Agrégalos a mano",
  },
};
const NO_BOOKINGS = {
  nl: {
    subject: (s: string) => s ? `${s}, zet je eigen afspraken erin` : "Zet je eigen afspraken in Vellu",
    pre: "Begin met die van de komende dagen, dan werkt je agenda meteen.",
    title: "Zet je eigen afspraken erin",
    intro: (n: number) => `${n === 1 ? "Je behandeling staat" : n > 1 ? `Je ${n} behandelingen staan` : "Je behandelingen staan"} op Vellu. Nu de afspraken die je al hebt, te beginnen met de komende dagen.`,
    rows: [["calendar", "Geen dubbele afspraken", "Klanten kunnen online niet boeken op een tijd die al bezet is."], ["mail", "Je klant krijgt een mail", "Vul je een e-mailadres in, dan krijgt je klant meteen een bevestiging en later een herinnering. Liever geen bevestiging? Haal het vinkje weg."]],
    kick: "Daarna: deel je link",
    caption: "Klanten boeken zelf, op tijden die nog vrij zijn.",
    wa: "Deel via WhatsApp",
  },
  en: {
    subject: (s: string) => s ? `${s}, add your own appointments` : "Add your own appointments to Vellu",
    pre: "Start with the next few days, and your calendar works right away.",
    title: "Add your own appointments",
    intro: (n: number) => `${n === 1 ? "Your treatment is" : n > 1 ? `Your ${n} treatments are` : "Your treatments are"} on Vellu. Now add the appointments you already have, starting with the next few days.`,
    rows: [["calendar", "No double bookings", "Clients can't book online at a time that is already taken."], ["mail", "Your client gets an email", "If you fill in an email address, your client gets a confirmation right away and a reminder later. Don't want to send a confirmation? Untick the box."]],
    kick: "Then share your link",
    caption: "Clients book themselves, at times that are still free.",
    wa: "Share on WhatsApp",
  },
  es: {
    subject: (s: string) => s ? `${s}, agrega tus propias citas` : "Agrega tus propias citas a Vellu",
    pre: "Empieza con las de los próximos días y tu agenda funciona enseguida.",
    title: "Agrega tus propias citas",
    intro: (n: number) => `${n === 1 ? "Tu tratamiento ya está" : n > 1 ? `Tus ${n} tratamientos ya están` : "Tus tratamientos ya están"} en Vellu. Ahora agrega las citas que ya tienes para los próximos días.`,
    rows: [["calendar", "Sin citas dobles", "Los clientes no pueden reservar en línea a una hora que ya está ocupada."], ["mail", "Tu cliente recibe un correo", "Si pones su correo, recibe enseguida una confirmación y más tarde un recordatorio. ¿Prefieres que no reciba la confirmación? Desmarca la casilla."]],
    kick: "Después: comparte tu enlace",
    caption: "Los clientes reservan solos, en las horas que siguen libres.",
    wa: "Compartir por WhatsApp",
  },
};
// Halverwege de proef (01-01-2027). sv = aantal zichtbare diensten, ap = aantal
// echte afspraken; bij appointments is ap 0 tot en met 3, bij planned minstens 4.
// Elke inleiding begint met half of, als de mail later komt, met late.
type HalfwayText = { subject: (s: string) => string; pre: string; title: string; intro: (sv: number, ap: number) => string };
const HALFWAY: Record<Lang, Record<Missing, HalfwayText> & { half: string; late: string; trial: string; free: string; autopay: string; phone: string; phoneSub: string; phoneLink: string; stuck: string; stuckSub: string; chat: string }> = {
  nl: {
    services: {
      subject: (s) => s ? `${s}, je behandelingen staan nog niet op Vellu` : "Je behandelingen staan nog niet op Vellu",
      pre: "Met een foto van je prijslijst staan ze er in een paar minuten op.",
      title: "Eerst je behandelingen",
      intro: () => "Je boekingspagina is nog leeg. Maak een foto van je prijslijst, dan zet Vellu je behandelingen klaar.",
    },
    appointments: {
      subject: (s) => s ? `${s}, zet je komende afspraken in Vellu` : "Zet je komende afspraken in Vellu",
      pre: "Daarna zie je pas echt hoe Vellu voor jou werkt.",
      title: "Nu je eigen afspraken",
      intro: (sv, ap) => `${sv === 1 ? "Je behandeling staat klaar" : `Je ${sv} behandelingen staan klaar`}, ${ap === 0 ? "maar je agenda is nog leeg. Begin met de afspraken van de komende dagen." : `maar er ${ap === 1 ? "staat pas 1 afspraak" : `staan pas ${ap} afspraken`} in je agenda. Zet die van de komende dagen erbij.`}`,
    },
    planned: {
      subject: (s) => s ? `${s}, er staat niets meer gepland` : "Er staat niets meer gepland in je agenda",
      pre: "Zet je volgende afspraken erin, dan klopt je agenda weer.",
      title: "Niets gepland vanaf vandaag",
      intro: (_sv, ap) => `Er staan ${ap} afspraken in Vellu, maar niets vanaf vandaag. Zet de volgende erin.`,
    },
    half: "Je proef is halverwege.", late: "Je proef is al over de helft.",
    trial: "Je proef eindigt op", free: "Er wordt niets vanzelf afgeschreven.", autopay: "Automatisch betalen staat aan.",
    phone: "Zet Vellu op je telefoon", phoneSub: "Dan krijg je een seintje als iemand boekt.", phoneLink: "Meldingen aanzetten",
    stuck: "Loop je ergens op vast?", stuckSub: "Antwoord op deze mail, dan helpen we je.", chat: "Liever meteen antwoord? Vraag het de helpchat in Vellu.",
  },
  en: {
    services: {
      subject: (s) => s ? `${s}, your treatments aren't on Vellu yet` : "Your treatments aren't on Vellu yet",
      pre: "With a photo of your price list, they're on there in a few minutes.",
      title: "Your treatments first",
      intro: () => "Your booking page is still empty. Take a photo of your price list and Vellu sets up your treatments.",
    },
    appointments: {
      subject: (s) => s ? `${s}, add your upcoming appointments to Vellu` : "Add your upcoming appointments to Vellu",
      pre: "That's when you really see how Vellu works for you.",
      title: "Now your own appointments",
      intro: (sv, ap) => `${sv === 1 ? "Your treatment is ready" : `Your ${sv} treatments are ready`}, ${ap === 0 ? "but your calendar is still empty. Start with the appointments for the next few days." : `but there ${ap === 1 ? "is only 1 appointment" : `are only ${ap} appointments`} in your calendar. Add the ones for the next few days too.`}`,
    },
    planned: {
      subject: (s) => s ? `${s}, there's nothing planned in your calendar` : "There's nothing planned in your calendar",
      pre: "Add your next appointments and your calendar is up to date again.",
      title: "Nothing planned from today on",
      intro: (_sv, ap) => `There are ${ap} appointments in Vellu, but nothing from today on. Add your next appointments.`,
    },
    half: "You're halfway through your trial.", late: "You're more than halfway through your trial.",
    trial: "Your trial ends on", free: "Nothing is charged automatically.", autopay: "Automatic payment is on.",
    phone: "Put Vellu on your phone", phoneSub: "You'll get an alert when someone books.", phoneLink: "Turn on notifications",
    stuck: "Stuck on something?", stuckSub: "Reply to this email and we'll help you.", chat: "Want an answer right away? Ask the help chat in Vellu.",
  },
  es: {
    services: {
      subject: (s) => s ? `${s}, tus tratamientos todavía no están en Vellu` : "Tus tratamientos todavía no están en Vellu",
      pre: "Con una foto de tu lista de precios quedan listos en unos minutos.",
      title: "Primero tus tratamientos",
      intro: () => "Tu página de reservas sigue vacía. Toma una foto de tu lista de precios y Vellu prepara tus tratamientos.",
    },
    appointments: {
      subject: (s) => s ? `${s}, agrega tus próximas citas a Vellu` : "Agrega tus próximas citas a Vellu",
      pre: "Así ves de verdad cómo funciona Vellu para ti.",
      title: "Ahora tus propias citas",
      intro: (sv, ap) => `${sv === 1 ? "Tu tratamiento está listo" : `Tus ${sv} tratamientos están listos`}, ${ap === 0 ? "pero tu agenda sigue vacía. Empieza con las citas de los próximos días." : `pero solo hay ${ap === 1 ? "1 cita" : `${ap} citas`} en tu agenda. Agrega también las de los próximos días.`}`,
    },
    planned: {
      subject: (s) => s ? `${s}, no tienes próximas citas en tu agenda` : "No tienes próximas citas en tu agenda",
      pre: "Agrega tus próximas citas y tu agenda vuelve a estar al día.",
      title: "No tienes próximas citas",
      intro: (_sv, ap) => `Hay ${ap} citas en Vellu, pero ninguna a partir de hoy. Agrega las próximas.`,
    },
    half: "Vas por la mitad de tu prueba.", late: "Ya pasaste la mitad de tu prueba.",
    trial: "Tu prueba termina el", free: "No se cobra nada automáticamente.", autopay: "El pago automático está activado.",
    phone: "Pon Vellu en tu teléfono", phoneSub: "Así recibes un aviso cuando alguien reserva.", phoneLink: "Activar los avisos",
    stuck: "¿Necesitas ayuda con algo?", stuckSub: "Responde a este correo y te ayudamos.", chat: "¿Quieres una respuesta enseguida? Pregunta en el chat de ayuda de Vellu.",
  },
};

// trialEnded: de proef is voorbij en er is geen abonnement, dus de knop komt
// eerst op het abonnementsscherm uit. Dan één eerlijke zin erbij (Faisal
// 01-11: "do the added text if their trial has ended"); de boekingspagina zelf
// blijft na de proef werken (book-appointment kijkt niet naar het abonnement).
// Opmaak sinds 07-12-2026 (Faisal: "nowadays people dont really like to read"):
// zelfde bouwstenen als de klant- en salonmails (../_shared/teamMail.ts), één
// hoofdknop, en een eigen voorvertoningsregel voor de inbox.
export function render(kind: Kind, lang: Lang, o: Salon, trialEnded = false) {
  const pageUrl = `${SITE}/${o.slug}`;
  const pageLabel = pageUrl.replace("https://", "");
  const pricelistUrl = `${SITE}/owner?tab=services&pricelist=1`;
  const servicesUrl = `${SITE}/owner?tab=services`;
  const addUrl = `${SITE}/owner?tab=addappt`;
  const importUrl = `${SITE}/owner?tab=import`;
  const phoneUrl = `${SITE}/owner?tab=meldingen`;
  const c = COMMON[lang];
  const salon = String(o.salon || "").trim();
  const ended = trialEnded ? c.ended : "";
  const gap = (px: number) => `<div style="height:${px}px;line-height:${px}px;font-size:0;">&nbsp;</div>`;
  // Loginadres (08-12-2026), alleen als de mail naar dat adres gaat; in elke
  // soort vlak boven de afsluiting. Lang adres mag afbreken.
  const loginHtml = o.login ? gap(14) + card([[tileIcon("user"), lab(esc(c.login)) + val(`<span style="word-break:break-word;overflow-wrap:anywhere;">${esc(o.login)}</span>`) + sub(esc(c.loginSub))]]) : "";
  const loginText = o.login ? `${c.login}: ${o.login}. ${c.loginSub}\n\n` : "";
  const sign = "Team Vellu\nvellu.cc";
  const importHtml = note(`${esc(c.importAsk)} ${subLink(importUrl, esc(c.importLink), true)}`);

  if (kind === "no_services") {
    const t = NO_SERVICES[lang];
    const inner =
      head("hreceipt", esc(t.title), esc(t.intro)) +
      card(t.steps.map((s, i) => [tileNum(i + 1), val(esc(s[0])) + sub(esc(s[1]))] as [string, string])) +
      (ended ? para(esc(ended)) : "") +
      btn(pricelistUrl, esc(c.upload)) +
      note(`${esc(t.oneAsk)} ${subLink(servicesUrl, esc(t.oneLink), true)}`) +
      loginHtml +
      foot(esc(c.questions));
    const steps = t.steps.map((s, i) => `${i + 1}. ${s[0]}: ${s[1]}`).join("\n");
    const text = `${t.title}\n\n${t.intro}\n\n${steps}\n\n${ended ? ended + "\n\n" : ""}${c.upload}: ${pricelistUrl}\n${t.oneAsk} ${t.oneLink}: ${servicesUrl}\n\n${loginText}${c.questions}\n\n${sign}`;
    return { subject: t.subject, html: teamMail(t.pre, inner), text };
  }

  if (kind === "halfway") {
    const h = HALFWAY[lang], t = h[o.missing || "appointments"];
    const needServices = o.missing === "services";
    const url = needServices ? pricelistUrl : addUrl, label = needServices ? c.upload : c.add;
    const intro = `${o.late ? h.late : h.half} ${t.intro(o.services || 0, o.appts || 0)}`;
    const ends = o.trialEnds ? dayLabel(o.trialEnds, lang, o.cc, o.tz) : "";
    // Midden in een zin in de platte tekst: de dag klein (nl en es).
    const endsLow = lang === "en" ? ends : ends.charAt(0).toLowerCase() + ends.slice(1);
    const charge = o.autopay ? h.autopay : h.free;
    // Niets in de agenda, of alleen een eigen test: misschien heeft ze nog geen
    // klanten om over te nemen. Dan is haar link de stap die wel kan.
    const shareLink = o.missing === "appointments" && (o.appts || 0) <= 1;
    const inner =
      head(needServices ? "hreceipt" : "hcalendar", esc(t.title), esc(intro)) +
      btn(url, esc(label)) +
      (needServices ? "" : importHtml + note(esc(c.confirm))) +
      gap(20) +
      card([
        ends ? [tileIcon("clock"), lab(esc(h.trial)) + val(esc(ends)) + sub(esc(charge))] : [],
        shareLink ? [tileIcon("link"), val(esc(c.noClients)) + sub(`<span style="word-break:break-word;overflow-wrap:anywhere;">${subLink(pageUrl, esc(pageLabel))}</span>`)] : [],
        o.push ? [] : [tileIcon("chat"), val(esc(h.phone)) + sub(esc(h.phoneSub)) + sub(subLink(phoneUrl, esc(h.phoneLink)))],
        [tileIcon("mail"), val(esc(h.stuck)) + sub(esc(h.stuckSub))],
      ].filter((r) => r.length)) +
      loginHtml.replace(gap(14), "") +
      foot(esc(h.chat));
    const text = `${t.title}\n\n${intro}\n\n${label}: ${url}\n${needServices ? "" : `${c.importAsk} ${c.importLink}: ${importUrl}\n${c.confirm}\n`}\n${ends ? `${h.trial} ${endsLow}. ${charge}\n\n` : ""}${shareLink ? `${c.noClients}: ${pageUrl}\n\n` : ""}${o.push ? "" : `${h.phone}. ${h.phoneSub}\n${h.phoneLink}: ${phoneUrl}\n\n`}${h.stuck} ${h.stuckSub}\n\n${loginText}${h.chat}\n\n${sign}`;
    return { subject: t.subject(salon), html: teamMail(t.pre, inner), text };
  }

  // no_bookings: eerst haar eigen afspraken, dan pas de link. De knop "Deel via
  // WhatsApp" opent wa.me met een kant-en-klaar bericht aan de KLANTEN van de
  // salon; zij verstuurt het zelf, Vellu nooit.
  const t = NO_BOOKINGS[lang];
  const intro = t.intro(o.services || 0);
  const waUrl = `https://wa.me/?text=${encodeURIComponent(WA_TEXT[lang](pageUrl))}`;
  const inner =
    head("hcalendar", esc(t.title), esc(intro)) +
    card(t.rows.map((r) => [tileIcon(r[0]), val(esc(r[1])) + sub(esc(r[2]))] as [string, string])) +
    (ended ? para(esc(ended)) : "") +
    btn(addUrl, esc(c.add)) +
    importHtml +
    gap(24) +
    linkBox(pageUrl, esc(pageLabel), esc(t.kick), esc(t.caption)) +
    btn2(waUrl, esc(t.wa)) +
    loginHtml +
    foot(esc(c.questions));
  const rows = t.rows.map((r) => `- ${r[1]}. ${r[2]}`).join("\n");
  const text = `${t.title}\n\n${intro}\n\n${rows}\n\n${ended ? ended + "\n\n" : ""}${c.add}: ${addUrl}\n${c.importAsk} ${c.importLink}: ${importUrl}\n\n${t.kick}\n${pageUrl}\n${t.caption}\n${t.wa}: ${waUrl}\n\n${loginText}${c.questions}\n\n${sign}`;
  return { subject: t.subject(salon), html: teamMail(t.pre, inner), text };
}

// Gooit nooit: een netwerkfout bij één salon mag de rest van de ronde niet stoppen.
async function sendResend(to: string[], subject: string, html: string, text: string) {
  if (!RESEND_API_KEY) return { ok: false, status: 0, body: "RESEND_API_KEY ontbreekt" };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: `Vellu <${FROM_ADDRESS}>`, to, reply_to: REPLY_TO, subject, html, text }),
    });
    const body = await res.text().catch(() => "");
    return { ok: res.ok, status: res.status, body: body.slice(0, 300) };
  } catch (e) { return { ok: false, status: 0, body: String((e as Error)?.message || e).slice(0, 300) }; }
}

// Loginadres uit Supabase Auth (niet profiles.email), alleen als de mail naar
// precies dat adres gaat; gaat hij naar een los salonadres, dan noemen we de
// login niet. Elke fout = geen regel, de mail gaat gewoon uit.
async function loginFor(ownerId: string, to: string): Promise<string | undefined> {
  try {
    const e = String((await supabase.auth.admin.getUserById(ownerId)).data?.user?.email || "").trim().toLowerCase();
    return e && e === String(to || "").trim().toLowerCase() ? e : undefined;
  } catch { return undefined; }
}

async function recordHealth(status: string, ms: number, processed: number, err: string | null) {
  try {
    await supabase.from("cron_health").insert({
      job_name: "send-activation-nudges",
      status, duration_ms: ms, items_processed: processed,
      error_message: err ? String(err).slice(0, 500) : null,
    });
  } catch { /* logtabel mag de run nooit laten falen */ }
}

// Waar staat de proef, in kalenderdagen op de klok van de salon? Begin =
// current_period_start (start-trial zet hem op de proefstart); een salon die
// haar proef pas later startte telt dus vanaf die dag. Anders het aanmelden.
function trialDays(s: any, tz: string, today: string) {
  const end = new Date(s.trial_ends_at);
  const cps = new Date(s.current_period_start || "");
  const start = !isNaN(cps.getTime()) && cps.getTime() < end.getTime() ? cps : new Date(s.created_at);
  const from = ymdIn(tz, start), to = ymdIn(tz, end);
  return { total: daysBetween(from, to), day: daysBetween(from, today), left: daysBetween(today, to) };
}

// Welke salon krijgt nu welke mail? Eén lijst met kandidaten en één met wie
// (en waarom) niet, zodat een dry_run precies laat zien wat send zou doen.
async function plan(only: string[]) {
  const now = Date.now();
  // Met only_owners (een opdracht voor met naam gekozen salons, zoals de
  // eenmalige ronde van 01-11 naar bestaande accounts) gelden de dagelijkse
  // regels niet — lopende proef, leeftijd van het account, dag 1/3 — wel
  // een geldig adres, de soort en "nog niet verstuurd".
  const manual = only.length > 0;
  const since = new Date(now - (MAX_ACCOUNT_AGE_DAYS + 1) * DAY_MS).toISOString();
  let q = supabase
    .from("profiles")
    .select("id, business_name, slug, email, salon_email, created_at, subscription_status, trial_ends_at, trial_used, current_period_start, mollie_subscription_id, is_demo, deactivated_at, salon_lang, country_code, timezone")
    .eq("is_demo", false)
    .is("deactivated_at", null);
  // Een lopende proef telt ook als het account ouder is (proef later gestart, of
  // een actie van langer dan 30 dagen): daar kan halfway nog voor gelden.
  q = manual ? q.in("id", only) : q.or(`created_at.gte."${since}",and(subscription_status.eq.trialing,trial_ends_at.gt."${new Date(now).toISOString()}")`);
  const { data: salons, error } = await q;
  if (error) throw new Error(error.message);
  const list = (salons || []).filter((s: any) => only.length === 0 || only.includes(s.id));
  const ids = list.map((s: any) => s.id);
  // Lezen mislukt = de hele ronde stopt: liever morgen dan twee keer mailen.
  const rows = async (table: string, cols: string): Promise<any[]> => {
    if (!ids.length) return [];
    const { data, error: e } = await supabase.from(table).select(cols).in("owner_id", ids);
    if (e) throw new Error(`${table}: ${e.message}`);
    return data || [];
  };
  const nudged = await rows("activation_nudges", "owner_id, kind, sent_at");
  const sent = new Set(nudged.map((r: any) => `${r.owner_id}:${r.kind}`));
  // Andere mails van Vellu aan deze salons (welkom, proef): hooguit één per dag.
  const others = manual ? [] : [...await rows("app_source_requests", "owner_id, sent_at"), ...await rows("renewal_reminder_log", "owner_id, sent_at")];
  const count = async (table: string, narrow: (q: any) => any): Promise<number> => {
    const { count: n, error: e } = await narrow(supabase.from(table).select("id", { count: "exact", head: true }));
    if (e || typeof n !== "number") throw new Error(`${table} tellen: ${e?.message || "geen antwoord"}`);
    return n;
  };

  const due: any[] = [];
  const skipped: any[] = [];
  for (const s of list) {
    const name = String(s.business_name || "").trim();
    const skip = (reason: string) => skipped.push({ id: s.id, salon: name, reason });
    // Het eerste GELDIGE adres: ÉLANÉ had een salonadres met een tikfout en een
    // goed inlogadres; "salon_email || email" sloeg haar dan over.
    const to = [s.salon_email, s.email].map((x) => String(x || "").trim().toLowerCase()).find((x) => EMAIL_RE.test(x)) || "";
    if (!to) { skip("geen geldig e-mailadres"); continue; }
    if (!s.slug) { skip("geen slug (boekingspagina)"); continue; }
    const trialRunning = !!(s.subscription_status === "trialing" && s.trial_ends_at && new Date(s.trial_ends_at).getTime() > now);
    const usable = s.subscription_status === "active" || trialRunning;
    // Proef gehad en voorbij, geen abonnement: de mail krijgt de extra zin.
    // Nooit een proef gestart (Hair by Lina): die start bij de volgende login.
    const trialEnded = !usable && s.trial_used === true;
    if (!manual && !usable) { skip(`geen lopende proef of abonnement (${s.subscription_status || "geen"})`); continue; }
    const tz = tzFor(s.country_code, s.timezone);
    const today = ymdIn(tz, new Date(now));
    const ageDays = daysBetween(ymdIn(tz, new Date(s.created_at)), today);
    if (!manual && ageDays < NO_SERVICES_AFTER_DAYS) { skip("te nieuw (vandaag aangemeld)"); continue; }
    const sentDays = nudged.filter((r: any) => r.owner_id === s.id).map((r: any) => daysBetween(ymdIn(tz, new Date(r.sent_at)), today));
    if (!manual && [...sentDays, ...others.filter((r: any) => r.owner_id === s.id && r.sent_at).map((r: any) => daysBetween(ymdIn(tz, new Date(r.sent_at)), today))].some((d) => d <= 0)) { skip("kreeg vandaag al een mail van Vellu"); continue; }

    let services = 0, appts = 0, upcoming = 0;
    try {
      const real = (q2: any) => q2.eq("owner_id", s.id).neq("status", "cancelled").or("is_sale.is.null,is_sale.eq.false");
      services = await count("services", (q2) => q2.eq("owner_id", s.id).eq("visible", true));
      appts = await count("appointments", real);
      upcoming = await count("appointments", (q2) => real(q2).gte("date", today));
    } catch (e) { skip(`tellen mislukt: ${String((e as Error)?.message || e).slice(0, 120)}`); continue; }

    const young = manual || ageDays <= MAX_ACCOUNT_AGE_DAYS;
    const first: Kind | null = services === 0 ? "no_services" : appts <= 1 ? "no_bookings" : null;
    let kind: Kind | null = null, missing: Missing | undefined, late = false;
    let why = "";
    if (!first) why = `in gebruik (${appts} afspraken, ${upcoming} vanaf vandaag)`;
    else if (sent.has(`${s.id}:${first}`)) why = `${first} al verstuurd`;
    else if (!young) why = `${first} alleen de eerste ${MAX_ACCOUNT_AGE_DAYS} dagen`;
    else if (first === "no_bookings" && !manual && ageDays < NO_BOOKINGS_AFTER_DAYS) why = `diensten staan erop, afsprakenmail pas na ${NO_BOOKINGS_AFTER_DAYS} dagen`;
    else kind = first;

    // Halverwege de proef: pas als een van de twee hierboven niet (meer) gaat.
    // Zonder (zichtbare) behandelingen maar wel druk bezig, dan niets: zij werkt ermee.
    if (!kind && trialRunning && (appts < ENOUGH_APPTS || upcoming === 0)) {
      const t = trialDays(s, tz, today);
      const last = sentDays.length ? Math.min(...sentDays) : Infinity;
      if (sent.has(`${s.id}:halfway`)) why += "; halfway al verstuurd";
      else if (t.day * 2 < t.total) why += `; halfway pas halverwege (dag ${t.day} van ${t.total})`;
      else if (t.left <= HALFWAY_STOP_DAYS) why += `; halfway te laat (nog ${t.left} dagen)`;
      else if (last < HALFWAY_GAP_DAYS) why += `; halfway pas ${HALFWAY_GAP_DAYS} dagen na de vorige mail`;
      else { kind = "halfway"; late = t.day * 2 > t.total + 2; missing = appts >= ENOUGH_APPTS ? "planned" : services === 0 ? "services" : "appointments"; }
    }
    if (!kind) { skip(why); continue; }
    // Staan haar meldingen al aan (op welk apparaat dan ook), dan vraagt halfway daar
    // niet meer om. Lukt tellen niet, dan blijft de regel gewoon staan.
    const push = kind === "halfway" && await count("push_subscriptions", (q2) => q2.eq("user_id", s.id)).then((n) => n > 0, () => false);
    due.push({
      id: s.id, salon: name, slug: String(s.slug), to, kind, ...(missing ? { missing, late, push } : {}), lang: salonLangOf(s), trial_ended: trialEnded, age_days: ageDays,
      services, appts, upcoming, trial_ends_at: s.trial_ends_at || null, autopay: !!s.mollie_subscription_id, country_code: s.country_code || null, timezone: s.timezone || null,
    });
  }
  return { due, skipped };
}

async function runJob(job: any): Promise<{ result: any; status: number }> {
  if (job.mode === "test") {
    const to = String(job.test_to || "delivered@resend.dev").split(",").map((x) => x.trim().toLowerCase()).filter((x) => EMAIL_RE.test(x));
    if (!to.length) return { result: { error: "invalid_test_to" }, status: 400 };
    const lang: Lang = job.test_lang === "nl" || job.test_lang === "es" ? job.test_lang : "en";
    const stamp = new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit" }).format(new Date());
    // Voorbeeldsalon = de demo-salon: echte naam en link, geen klantgegevens.
    let sample: Salon = { salon: lang === "nl" ? "Jouw Salon" : lang === "es" ? "Tu Salón" : "Your Salon", slug: "jouw-salon" };
    const { data: demo } = await supabase.from("profiles").select("business_name, slug").eq("is_demo", true).order("created_at").limit(1).maybeSingle();
    if (demo?.business_name) sample = { salon: String(demo.business_name).trim(), slug: String(demo.slug || "jouw-salon") };
    // Voorbeeld van de loginregel: het (eerste) testadres, zoals bij een echte salon.
    sample.login = to[0];
    // Voorbeeldaantallen: een proef die over een week afloopt.
    sample.trialEnds = new Date(Date.now() + 7 * DAY_MS).toISOString();
    const shots: [Kind, Partial<Salon>][] = [
      ["no_services", {}], ["no_bookings", { services: 12 }],
      ["halfway", { missing: "services" }], ["halfway", { missing: "appointments", services: 12, appts: 1 }], ["halfway", { missing: "planned", services: 12, appts: 6 }],
    ];
    const results: any[] = [];
    for (const [kind, extra] of shots) {
      const m = render(kind, lang, { ...sample, ...extra });
      const r = await sendResend(to, `[TEST ${kind}${extra.missing ? ` ${extra.missing}` : ""} ${stamp}] ${m.subject}`, m.html, m.text);
      results.push({ kind, ...(extra.missing ? { missing: extra.missing } : {}), lang, to, subject: m.subject, ok: r.ok, status: r.status, body: r.ok ? undefined : r.body });
      await new Promise((res) => setTimeout(res, 400));
    }
    return { result: { mode: "test", sent: results.filter((x) => x.ok).length, results }, status: 200 };
  }

  const only: string[] = Array.isArray(job.only_owners) ? job.only_owners.map((x: unknown) => String(x)) : [];
  const { due, skipped } = await plan(only);
  if (job.mode === "dry_run") return { result: { mode: "dry_run", count: due.length, due, skipped }, status: 200 };

  const results: any[] = [];
  for (const d of due) {
    // Eerst claimen (PK owner+kind): botst de insert, dan heeft een parallelle
    // run hem al; mislukt de mail, dan de claim weer weg zodat morgen opnieuw kan.
    // Een andere fout (bijv. een soort die de database nog niet kent) is een
    // echte fout: die salon overslaan, de rest gaat door.
    const { error: claimErr } = await supabase.from("activation_nudges").insert({ owner_id: d.id, kind: d.kind });
    if (claimErr) { results.push({ ...d, ok: false, reason: claimErr.code === "23505" ? "al geclaimd" : `claim mislukt: ${String(claimErr.message || claimErr.code).slice(0, 200)}` }); continue; }
    const login = await loginFor(d.id, d.to);
    const m = render(d.kind, d.lang, { salon: d.salon, slug: d.slug, login, services: d.services, appts: d.appts, missing: d.missing, late: d.late, push: d.push, trialEnds: d.trial_ends_at, autopay: d.autopay, cc: d.country_code, tz: d.timezone }, d.trial_ended);
    const r = await sendResend([d.to], m.subject, m.html, m.text);
    if (!r.ok) await supabase.from("activation_nudges").delete().eq("owner_id", d.id).eq("kind", d.kind);
    results.push({ ...d, ok: r.ok, status: r.status, body: r.ok ? undefined : r.body });
    await new Promise((res) => setTimeout(res, 400));
  }
  return { result: { mode: "send", sent: results.filter((x) => x.ok).length, results, skipped }, status: 200 };
}

serve(async (req) => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }

  // Opdracht uit activation_nudge_jobs (test / dry_run / send via SQL).
  if (body?.job_id) {
    const jobId = String(body.job_id || "");
    const secret = String(body.secret || "");
    if (!UUID_RE.test(jobId) || secret.length < 20) return json({ error: "unauthorized" }, 401);
    const { data: found } = await supabase.from("activation_nudge_jobs").select("*").eq("id", jobId).is("started_at", null).maybeSingle();
    if (!found || found.secret !== secret) return json({ error: "unauthorized" }, 401);
    const { data: job } = await supabase.from("activation_nudge_jobs").update({ started_at: new Date().toISOString() }).eq("id", jobId).is("started_at", null).select("*").maybeSingle();
    if (!job) return json({ error: "already_started" }, 409);
    let out: { result: any; status: number };
    try { out = await runJob(job); } catch (e) { out = { result: { error: String((e as Error)?.message || e) }, status: 500 }; }
    await supabase.from("activation_nudge_jobs").update({ finished_at: new Date().toISOString(), result: out.result }).eq("id", job.id);
    return json(out.result, out.status);
  }

  // Dagelijkse cron: altijd mode send.
  if (!(await cronAuthorized(req))) return json({ error: "unauthorized" }, 401);
  const t0 = Date.now();
  try {
    const { result } = await runJob({ mode: "send" });
    const failed = (result.results || []).filter((r: any) => !r.ok && r.reason !== "al geclaimd").length;
    await recordHealth(failed ? "degraded" : "success", Date.now() - t0, result.sent || 0, failed ? `${failed} mail(s) mislukt` : null);
    return json(result);
  } catch (e) {
    await recordHealth("error", Date.now() - t0, 0, String((e as Error)?.message || e));
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
