// supabase/functions/send-source-request/index.ts
// WELKOMSTMAIL van Team Vellu aan elke nieuwe salon (Faisal 24-09-2026).
// Sinds 07-12-2026 in de nieuwe mailopmaak (../_shared/teamMail.ts, Faisal:
// "nowadays people dont really like to read"): kop "Welcome to Vellu", de
// boekingslink groot, "Get started in 3 steps" (behandelingen erop met een foto
// van de prijslijst, de eigen afspraken van de komende dagen, link delen), een
// kaart "Invite a salon" met de echte beloning (zie promoSpan/render) en de
// eigen uitnodigingscode, afsluiting Team Vellu. De hoofdknop opent sinds
// 01-01-2027 Prijslijst inlezen: de boekingspagina is op dat moment nog leeg,
// dus die openen hielp haar niet. Taal: wat de salon zelf koos
// (profiles.salon_lang), anders de landregel (langOf). Tot 07-12 was het het sjabloon
// van 24-09 10:37 (drie tips + P.S.). Geen vraag hoe ze Vellu vonden
// (dat was de eerste opzet, "dat vraag stukje kan weg"). Afzender altijd
// "Vellu", ondertekening "Team Vellu" — nooit een persoonsnaam
// (feedback_no_faisal_name). Reply-to mirahventures@vellu.cc.
//
// Automatisch: start-trial maakt na een geslaagde proefstart een opdrachtrij
// (mode send, only_owners = de nieuwe eigenaar) en roept deze functie aan —
// "send it whenever a new salon signs up". De naam "source-request" stamt uit
// de eerste opzet; tabellen heten app_source_*.
//
// Zelfde opzet en beveiliging als send-rating-request (verify_jwt=false in
// config.toml, de functie controleert zelf):
//   1. vellu.cc/admin (beheerder, app_admins): Authorization = gebruikers-JWT;
//      body { mode, only_owners?, test_to?, test_lang? }. Opdrachtrij = logboek.
//   2. Opdracht via SQL: insert in app_source_send_jobs → POST { job_id,
//      secret }. Alleen een bestaande, nog niet gestarte opdracht met kloppend
//      geheim wordt uitgevoerd.
// Modi:
//   test    → één voorbeeldmail (demo-salon als voorbeeld) naar test_to
//             (meerdere adressen met komma) in test_lang (nl, en of es)
//   dry_run → alleen de ontvangerslijst
//   send    → echt versturen; zonder only_owners alle actieve niet-demo salons
//             die de mail nog niet kregen, met only_owners precies die salons.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { btn, card, esc, foot, head, kicker, lab, linkBox, sub, subLink, teamMail, tileIcon, tileNum, val } from "../_shared/teamMail.ts";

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
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const SITE = "https://vellu.cc";
const FROM_ADDRESS = "noreply@vellu.cc";
const REPLY_TO = "mirahventures@vellu.cc";
const ALLOWED_ORIGINS = ["https://vellu.cc", "https://www.vellu.cc", "http://localhost:5173", "http://localhost:4173"];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Taal van de salon: zelf gekozen bij het aanmelden (profiles.salon_lang), anders
// het land; zelfde regel als send-renewal-reminder en send-activation-nudges. Van
// 24-09-2026 tot 01-01-2027 kreeg iedereen Engels.
type Lang = "nl" | "en" | "es";
const DUTCH = new Set(["NL", "BE", "AW", "CW", "BQ", "SX"]);
const langOf = (s: { salon_lang?: string | null; country_code?: string | null }): Lang => {
  const own = String(s?.salon_lang || "").toLowerCase();
  if (own === "nl" || own === "en" || own === "es") return own;
  return DUTCH.has(String(s?.country_code || "NL").toUpperCase()) ? "nl" : "en";
};
const testLangOf = (v: unknown): Lang => v === "en" || v === "es" ? v : "nl";

function cors(origin: string | null) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : "https://vellu.cc";
  return { "Access-Control-Allow-Origin": allow, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

type Promo = { until: Date; days: number } | null;
// login: het loginadres uit Supabase Auth, alleen gezet als de mail naar precies
// dat adres gaat (zie loginFor); dan staat er een regel "Your Vellu login" in.
type Salon = { salon: string; slug: string; code: string; promo: Promo; cc?: string | null; login?: string };

// Uitnodigingsbeloning (sinds 07-12-2026, migratie referral_eerste_maand_gratis;
// Faisal: "they get their 1st month free, you get 2 weeks free for every salon
// that joins using your referral link", en "Ja, maak het echt"):
//   - de nieuwe salon krijgt haar 1e maand gratis ALS PROEF: 30 dagen (of de
//     actieduur als die langer is), geen tegoed erbovenop, dus de eerste
//     betaling pas na een maand (redeem_referral_code zet new_salon_trial_days,
//     start-trial leest het);
//   - de uitnodigende salon krijgt per salon 14 dagen tegoed (tijdens een actie
//     de actieduur) zodra die salon voor het eerst betaalt
//     (grant_referral_credit vanuit mollie-webhook).
// Zelfde regels in src/shared.jsx (referralNewSalonDays/referralReferrerDays).
// Verandert een van die regels, dan deze zinnen mee.
const promoSpan = (days: number, lang: Lang) =>
  days >= 28 && days <= 31 ? { nl: "een maand", en: "a month", es: "un mes" }[lang]
  : days === 7 ? { nl: "een week", en: "a week", es: "una semana" }[lang]
  : days % 7 === 0 ? { nl: `${days / 7} weken`, en: `${days / 7} weeks`, es: `${days / 7} semanas` }[lang]
  : { nl: `${days} dagen`, en: `${days} days`, es: `${days} días` }[lang];

// Opmaak sinds 07-12-2026 (Faisal: "nowadays people dont really like to read"):
// zelfde bouwstenen als de klant- en salonmails (../_shared/teamMail.ts), de
// boekingslink groot, drie genummerde stappen, een kaart met "Make it yours"
// (Faisal 07-12: "something about them going ahead and personalizing their
// booking site"; icoon image, link ?tab=salon&look=1) en de uitnodiging, en een
// eigen voorvertoningsregel voor de inbox. Geen persoonsnaam, alleen Team Vellu.
function render(lang: Lang, o: Salon) {
  const eCode = esc(o.code);
  const pageUrl = `${SITE}/${o.slug}`;
  const pageLabel = pageUrl.replace("https://", "");
  const refLink = `${SITE}/?ref=${encodeURIComponent(o.code)}`;
  const refLabel = refLink.replace("https://", "");
  const importUrl = `${SITE}/owner?tab=services&pricelist=1`;
  // Opent het venster Afspraak toevoegen (OwnerApp, ?tab=addappt, 01-01-2027).
  const addUrl = `${SITE}/owner?tab=addappt`;
  // Opent Instellingen → Salon bij merkkleur, stijl, logo en cover (OwnerApp, ?tab=salon&look=1).
  const lookUrl = `${SITE}/owner?tab=salon&look=1`;
  // VS: maand eerst ("November 30"); elk ander land zoals het was.
  const promoDate = o.promo ? new Intl.DateTimeFormat(usDateLoc(lang, o.cc), { timeZone: "Europe/Amsterdam", day: "numeric", month: "long" }).format(o.promo.until) : "";
  const span = o.promo ? promoSpan(o.promo.days, lang) : "";
  // Nieuwe salon: 1e maand gratis, of de actieduur als die langer is.
  const newLong = o.promo && o.promo.days > 30 ? promoSpan(Math.min(90, o.promo.days), lang) : ""; // max 90: zie redeem_referral_code
  // steps = [titel, linktekst (leeg = geen link), adres, rest van de zin].
  const t = lang === "nl" ? {
    subject: `Welkom bij Vellu, ${o.salon}`,
    pre: "Begin met een foto van je prijslijst. Daarna je eigen afspraken.",
    title: "Welkom bij Vellu",
    intro: "Je boekingspagina staat klaar. Zet je behandelingen erop en klanten kunnen dag en nacht bij je boeken.",
    kick: "Je boekingspagina",
    caption: "Deze link deel je straks met je klanten.",
    start: "Zet je behandelingen erop",
    stepsTitle: "In 3 stappen aan de slag",
    steps: [
      ["Zet je behandelingen erop", "Upload een foto van je prijslijst", importUrl, ", of voeg ze toe onder Instellingen."],
      ["Zet je eigen afspraken erin", "Begin met die van de komende dagen", addUrl, ", dan klopt je agenda meteen."],
      ["Deel je link", "", "", "Instagram-bio, WhatsApp-status, overal waar klanten je vinden."],
    ],
    look: "Maak hem van jou",
    lookTitle: "Je logo, merkkleur en een coverafbeelding",
    lookSub: "Geef je boekingspagina de uitstraling van je salon.",
    lookLink: "Mijn boekingspagina aanpassen",
    invite: "Nodig een salon uit",
    reward: o.promo
      ? `${newLong ? `Zij krijgen ${newLong} gratis` : "Zij krijgen hun 1e maand gratis"}, jij ${span} gratis voor elke salon die zich tot en met ${promoDate} aanmeldt via jouw uitnodigingslink`
      : "Zij krijgen hun 1e maand gratis, jij 2 weken gratis voor elke salon die zich aanmeldt via jouw uitnodigingslink",
    rewardWhen: o.promo ? "Jij krijgt de jouwe na de eerste betaling van elke salon." : "Jouw 2 weken komen erbij na hun eerste betaling.",
    codeLine: (c: string, l: string) => `Code ${c} of ${l}`,
    loginLab: "Je Vellu-login",
    loginSub: "Log altijd in met precies dit adres.",
    questions: "Vragen? Reageer gewoon op deze mail, of vraag het de helpchat.",
  } : lang === "es" ? {
    subject: `Te damos la bienvenida a Vellu, ${o.salon}`,
    pre: "Empieza con una foto de tu lista de precios. Después, tus propias citas.",
    title: "Te damos la bienvenida a Vellu",
    intro: "Tu página de reservas está lista. Agrega tus tratamientos y tus clientes reservan día y noche.",
    kick: "Tu página de reservas",
    caption: "Pronto compartirás este enlace con tus clientes.",
    start: "Agrega tus tratamientos",
    stepsTitle: "Empieza en 3 pasos",
    steps: [
      ["Agrega tus tratamientos", "Sube una foto de tu lista de precios", importUrl, ", o agrégalos en Ajustes."],
      ["Agrega tus propias citas", "Empieza con las de los próximos días", addUrl, " y tu agenda estará al día enseguida."],
      ["Comparte tu enlace", "", "", "Bio de Instagram, estado de WhatsApp, donde te encuentren tus clientes."],
    ],
    look: "Hazla tuya",
    lookTitle: "Tu logo, tu color de marca y una imagen de portada",
    lookSub: "Dale a tu página de reservas el estilo de tu salón.",
    lookLink: "Personalizar mi página de reservas",
    invite: "Invita a un salón",
    reward: o.promo
      ? `${newLong ? `Ellos reciben ${newLong} gratis` : "Ellos reciben su primer mes gratis"} y tú ${span} gratis por cada salón que se registre con tu enlace de invitación hasta el ${promoDate}`
      : "Ellos reciben su primer mes gratis y tú 2 semanas gratis por cada salón que se registre con tu enlace de invitación",
    rewardWhen: o.promo ? "Tú recibes lo tuyo después del primer pago de cada salón." : "Tus 2 semanas se suman después de su primer pago.",
    codeLine: (c: string, l: string) => `Código ${c} o ${l}`,
    loginLab: "Tu acceso a Vellu",
    loginSub: "Inicia sesión siempre con exactamente esta dirección.",
    questions: "¿Preguntas? Responde a este correo o pregunta en el chat de ayuda.",
  } : {
    subject: `Welcome to Vellu, ${o.salon}`,
    pre: "Start with a photo of your price list. Then your own appointments.",
    title: "Welcome to Vellu",
    intro: "Your booking page is ready. Add your treatments and clients can book with you day and night.",
    kick: "Your booking page",
    caption: "You'll share this link with your clients soon.",
    start: "Add your treatments",
    stepsTitle: "Get started in 3 steps",
    steps: [
      ["Add your treatments", "Upload a photo of your price list", importUrl, ", or add them under Settings."],
      ["Add your own appointments", "Start with the next few days", addUrl, ", so your calendar is correct right away."],
      ["Share your link", "", "", "Instagram bio, WhatsApp status, anywhere clients find you."],
    ],
    look: "Make it yours",
    lookTitle: "Your logo, brand color and a cover image",
    lookSub: "Give your booking page the look of your salon.",
    lookLink: "Personalize my booking page",
    invite: "Invite a salon",
    reward: o.promo
      ? `${newLong ? `They get ${newLong} free` : "They get their 1st month free"}, you get ${span} free for every salon that joins using your referral link by ${promoDate}`
      : "They get their 1st month free, you get 2 weeks free for every salon that joins using your referral link",
    rewardWhen: o.promo ? "You get yours after each salon's first payment." : "Your 2 weeks are added after their first payment.",
    codeLine: (c: string, l: string) => `Code ${c} or ${l}`,
    loginLab: "Your Vellu login",
    loginSub: "Always sign in with exactly this address.",
    questions: "Questions? Just reply to this email, or ask the help chat.",
  };
  const stepSub = (s: string[]) => (s[1] ? subLink(s[2], esc(s[1])) : "") + esc(s[3]);
  const inner =
    head("check", esc(t.title), esc(t.intro)) +
    linkBox(pageUrl, esc(pageLabel), esc(t.kick), esc(t.caption)) +
    btn(importUrl, esc(t.start)) +
    `<div style="height:14px;line-height:14px;font-size:0;">&nbsp;</div>` +
    kicker(esc(t.stepsTitle)) +
    card(t.steps.map((s, i) => [tileNum(i + 1), val(esc(s[0])) + sub(stepSub(s))] as [string, string])) +
    card([
      [tileIcon("image"), lab(esc(t.look)) + val(esc(t.lookTitle)) + sub(esc(t.lookSub)) + sub(subLink(lookUrl, esc(t.lookLink)))],
      [tileIcon("tag"), lab(esc(t.invite)) + val(esc(t.reward)) + sub(esc(t.rewardWhen)) + sub(t.codeLine(`<strong class="vl-t" style="color:#1a1a1a;">${eCode}</strong>`, subLink(refLink, esc(refLabel), true)))],
    ]) +
    // Loginadres (08-12-2026), alleen als de mail naar dat adres gaat. Lang adres mag afbreken.
    (o.login ? card([[tileIcon("user"), lab(esc(t.loginLab)) + val(`<span style="word-break:break-word;overflow-wrap:anywhere;">${esc(o.login)}</span>`) + sub(esc(t.loginSub))]]) : "") +
    foot(esc(t.questions));
  const html = teamMail(t.pre, inner);
  // Link op een eigen regel: ") ," direct achter een URL nemen sommige
  // mailprogramma's mee in de link.
  const steps = t.steps.map((s, i) => `${i + 1}. ${s[0]}: ${s[1]}${s[3]}${s[1] ? `\n   ${s[2]}` : ""}`).join("\n");
  const text = `${lang === "es" ? "¡" : ""}${t.title}!\n\n${t.intro}\n${pageUrl}\n\n${t.stepsTitle}:\n${steps}\n\n${t.look}: ${t.lookTitle}. ${t.lookSub}\n${lookUrl}\n\n${t.invite}: ${t.reward}. ${t.rewardWhen} ${t.codeLine(o.code, refLink)}\n\n${o.login ? `${t.loginLab}: ${o.login}. ${t.loginSub}\n\n` : ""}${t.questions}\n\nTeam Vellu\nvellu.cc`;
  return { subject: t.subject, fromName: "Vellu", html, text };
}

async function sendResend(to: string[], fromName: string, subject: string, html: string, text: string) {
  if (!RESEND_API_KEY) return { ok: false, status: 0, body: "RESEND_API_KEY ontbreekt" };
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: `${fromName} <${FROM_ADDRESS}>`, to, reply_to: REPLY_TO, subject, html, text }),
  });
  const body = await res.text().catch(() => "");
  return { ok: res.ok, status: res.status, body: body.slice(0, 300) };
}

// Lopende referral-actie (referral_promos), anders de standaard van twee weken.
async function activePromo(): Promise<Promo> {
  const now = new Date().toISOString();
  const { data } = await supabase.from("referral_promos").select("ends_at, reward_days").lte("starts_at", now).gte("ends_at", now).order("ends_at", { ascending: false }).limit(1).maybeSingle();
  return data?.ends_at ? { until: new Date(data.ends_at), days: Number(data.reward_days) || 30 } : null;
}

async function stateFor(ownerId: string): Promise<{ sent_at: string | null; sent_count: number }> {
  const { data } = await supabase.from("app_source_requests").select("sent_at, sent_count").eq("owner_id", ownerId).maybeSingle();
  if (data) return data;
  await supabase.from("app_source_requests").insert({ owner_id: ownerId });
  return { sent_at: null, sent_count: 0 };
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

async function callerIsAdmin(req: Request): Promise<boolean> {
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt || jwt.length < 20) return false;
  const { data, error } = await supabase.auth.getUser(jwt);
  if (error || !data?.user?.id) return false;
  const { data: adm } = await supabase.from("app_admins").select("user_id").eq("user_id", data.user.id).maybeSingle();
  return !!adm;
}

async function runJob(job: any): Promise<{ result: any; status: number }> {
  const promo = await activePromo();
  if (job.mode === "test") {
    const to = String(job.test_to || "delivered@resend.dev").split(",").map((x) => x.trim().toLowerCase()).filter((x) => EMAIL_RE.test(x));
    if (!to.length) return { result: { error: "invalid_test_to" }, status: 400 };
    const lang = testLangOf(job.test_lang);
    // Tijd in het onderwerp: elke testmail een eigen conversatie in Gmail.
    const stamp = new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit" }).format(new Date());
    // Voorbeeldsalon = de demo-salon, zodat naam, link en code echt zijn maar
    // niemands klantgegevens in een testmail belanden.
    let sample: Salon = { salon: { nl: "Jouw Salon", en: "Your Salon", es: "Tu Salón" }[lang], slug: "jouw-salon", code: "VOORBEELD", promo };
    const { data: demo } = await supabase.from("profiles").select("business_name, slug, referral_code").eq("is_demo", true).order("created_at").limit(1).maybeSingle();
    if (demo?.business_name) sample = { salon: String(demo.business_name).trim(), slug: String(demo.slug || "jouw-salon"), code: String(demo.referral_code || "VOORBEELD"), promo };
    // Voorbeeld van de loginregel: het (eerste) testadres, zoals bij een echte salon.
    sample.login = to[0];
    const m = render(lang, sample);
    const r = await sendResend(to, m.fromName, `[TEST ${lang} ${stamp}] ${m.subject}`, m.html, m.text);
    return { result: { mode: "test", to, lang, sent: r.ok ? 1 : 0, results: [{ lang, to, subject: m.subject, ok: r.ok, status: r.status, body: r.ok ? undefined : r.body, html: m.html, text: m.text }] }, status: 200 };
  }

  const only: string[] = Array.isArray(job.only_owners) ? job.only_owners.map((x: unknown) => String(x)) : [];
  const { data: salons, error } = await supabase
    .from("profiles")
    .select("id, business_name, slug, email, salon_email, country_code, salon_lang, referral_code, subscription_status, is_demo")
    .eq("is_demo", false)
    .in("subscription_status", ["active", "trialing"]);
  if (error) return { result: { error: error.message }, status: 500 };

  const list: any[] = [];
  const skipped: any[] = [];
  for (const s of (salons || []).filter((x: any) => only.length === 0 || only.includes(x.id))) {
    const to = String(s.salon_email || s.email || "").trim().toLowerCase();
    if (!EMAIL_RE.test(to)) { skipped.push({ id: s.id, salon: s.business_name || "", reason: "geen geldig e-mailadres" }); continue; }
    if (!s.slug) { skipped.push({ id: s.id, salon: s.business_name || "", reason: "geen slug (boekingspagina)" }); continue; }
    const st = await stateFor(s.id);
    if (job.mode === "send" && only.length === 0 && st.sent_at) { skipped.push({ id: s.id, salon: s.business_name || "", reason: "al verstuurd", sent_at: st.sent_at }); continue; }
    list.push({ id: s.id, salon: String(s.business_name || "").trim(), slug: String(s.slug), code: String(s.referral_code || ""), to, lang: langOf(s), cc: s.country_code || null, sent_count: st.sent_count || 0 });
  }

  if (job.mode === "dry_run") return { result: { mode: "dry_run", count: list.length, recipients: list, skipped }, status: 200 };

  const results: any[] = [];
  for (const r of list) {
    const login = await loginFor(r.id, r.to);
    const m = render(r.lang, { salon: r.salon, slug: r.slug, code: r.code, promo, cc: r.cc, login });
    const sent = await sendResend([r.to], m.fromName, m.subject, m.html, m.text);
    if (sent.ok) await supabase.from("app_source_requests").update({ sent_at: new Date().toISOString(), sent_count: r.sent_count + 1 }).eq("owner_id", r.id);
    results.push({ id: r.id, salon: r.salon, to: r.to, lang: r.lang, ok: sent.ok, status: sent.status, body: sent.ok ? undefined : sent.body });
    await new Promise((res) => setTimeout(res, 400));
  }
  return { result: { mode: "send", sent: results.filter((x) => x.ok).length, results, skipped }, status: 200 };
}

serve(async (req) => {
  const headers = { ...cors(req.headers.get("origin")), "Content-Type": "application/json" };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req.headers.get("origin")) });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }

  let job: any = null;
  if (body?.job_id) {
    const jobId = String(body.job_id || "");
    const secret = String(body.secret || "");
    if (!UUID_RE.test(jobId) || secret.length < 20) return json({ error: "unauthorized" }, 401);
    const { data: found } = await supabase.from("app_source_send_jobs").select("*").eq("id", jobId).is("started_at", null).maybeSingle();
    if (!found || found.secret !== secret) return json({ error: "unauthorized" }, 401);
    const { data: claimed } = await supabase.from("app_source_send_jobs").update({ started_at: new Date().toISOString() }).eq("id", jobId).is("started_at", null).select("*").maybeSingle();
    if (!claimed) return json({ error: "already_started" }, 409);
    job = claimed;
  } else {
    if (!(await callerIsAdmin(req))) return json({ error: "unauthorized" }, 401);
    const mode = ["test", "dry_run", "send"].includes(body?.mode) ? body.mode : null;
    if (!mode) return json({ error: "invalid_mode" }, 400);
    const testTo = mode === "test" ? String(body?.test_to || "").trim().toLowerCase() : null;
    if (mode === "test" && !testTo!.split(",").every((x) => EMAIL_RE.test(x.trim()))) return json({ error: "invalid_test_to" }, 400);
    const only = Array.isArray(body?.only_owners) ? body.only_owners.map((x: unknown) => String(x)).filter((x: string) => UUID_RE.test(x)) : [];
    const testLang = testLangOf(body?.test_lang);
    const { data: made, error } = await supabase.from("app_source_send_jobs")
      .insert({ mode, test_to: testTo, test_lang: testLang, only_owners: only.length ? only : null, started_at: new Date().toISOString() })
      .select("*").single();
    if (error || !made) return json({ error: error?.message || "job_failed" }, 500);
    job = made;
  }

  const { result, status } = await runJob(job);
  await supabase.from("app_source_send_jobs").update({ finished_at: new Date().toISOString(), result }).eq("id", job.id);
  if (result?.results && job.mode === "test" && !body?.job_id) result.results = result.results.map((r: any) => ({ ...r, html: undefined, text: undefined }));
  return json(result, status);
});
