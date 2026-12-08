// supabase/functions/send-activation-nudges/index.ts
// ACTIVATIEMAILS van Team Vellu (Faisal 01-11-2026, "Automatic emails"). De
// analyse die dag: 7 van de 14 salons liepen vast, op twee plekken.
//   no_services  2 dagen na aanmelden nog geen zichtbare dienst → mail "zet je
//                behandelingen erop met één foto", knop naar Prijslijst
//                inlezen (vellu.cc/owner?tab=services&pricelist=1).
//   no_bookings  3 dagen na aanmelden wél diensten, maar hooguit één afspraak
//                (was 4 dagen; Faisal 07-12-2026: "change ... to 3 days")
//                (vaak een eigen test) → de boekingslink groot, waar hij moet
//                staan, knop "Share on WhatsApp" en knop naar de eigen
//                boekingspagina (opmaak sinds 07-12-2026, zie render()).
// Regels:
//   - elke soort hooguit één keer per salon (activation_nudges, PK owner+kind);
//   - alleen tijdens een lopende proef of een actief abonnement: na een
//     verlopen proef staat het dashboard op pauze en kan de salon er niets mee;
//   - alleen salons die korter dan 30 dagen geleden zijn aangemeld, dus geen
//     inhaalronde voor oude accounts;
//   - nooit demo of gedeactiveerd, altijd een geldig adres en een slug.
// Geen proefverlenging (Faisal 01-11: "we are not extending the trial unless
// i say so"). Engels voor iedereen, net als de welkomstmail (MAIL_LANG).
// Afzender "Vellu", ondertekening "Team Vellu", nooit een persoonsnaam;
// reply-to mirahventures@vellu.cc.
//
// Aanroepen (verify_jwt=false in config.toml, de functie controleert zelf):
//   1. pg_cron-job send-activation-nudges-daily met x-cron-secret (vault, via
//      rpc cron_secret_ok) → mode send. Die job komt pas na Faisals akkoord.
//   2. Opdracht via SQL: insert into activation_nudge_jobs (mode, test_to |
//      only_owners) returning id, secret → POST { job_id, secret }.
// Modi:
//   test    → beide mails (demo-salon als voorbeeld) naar test_to
//   dry_run → wie nu welke mail zou krijgen, en waarom de rest niet
//   send    → echt versturen; met only_owners precies die salons, zonder de
//             dagelijkse regels (proef, leeftijd, dag 2/3) maar nog steeds
//             hooguit één keer per soort

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { btn, btn2, card, chips, esc, foot, head, kicker, lab, linkBox, note, para, sub, teamMail, tileIcon, tileNum, val } from "../_shared/teamMail.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") || "";
const SITE = "https://vellu.cc";
const FROM_ADDRESS = "noreply@vellu.cc";
const REPLY_TO = "mirahventures@vellu.cc";
const MAIL_LANG: "nl" | "en" = "en";

const DAY_MS = 24 * 60 * 60 * 1000;
const NO_SERVICES_AFTER_DAYS = 2;
const NO_BOOKINGS_AFTER_DAYS = 3;
const MAX_ACCOUNT_AGE_DAYS = 30;
const KINDS = ["no_services", "no_bookings"] as const;
type Kind = typeof KINDS[number];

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

// waLang: taal van het WhatsApp-bericht dat de salon naar haar KLANTEN stuurt.
// Los van de mailtaal (MAIL_LANG, voor de eigenaar): de klantentaal van de
// salon, dus wat ze zelf koos (profiles.salon_lang), anders de landregel.
// login: het loginadres uit Supabase Auth, alleen gezet als de mail naar precies
// dat adres gaat (zie loginFor); dan staat er een regel "Your Vellu login" in.
type Salon = { salon: string; slug: string; waLang?: "nl" | "en" | "es"; login?: string };
const DUTCH_COUNTRIES = new Set(["NL", "BE", "AW", "CW", "BQ", "SX"]);
const salonLangOf = (p: { salon_lang?: string | null; country_code?: string | null }): "nl" | "en" | "es" => {
  const own = String(p?.salon_lang || "").toLowerCase();
  if (own === "nl" || own === "en" || own === "es") return own;
  return DUTCH_COUNTRIES.has(String(p?.country_code || "NL").toUpperCase()) ? "nl" : "en";
};
const WA_TEXT = {
  nl: (url: string) => `Je kunt nu online een afspraak bij ons boeken: ${url}`,
  en: (url: string) => `You can now book your appointment with us online: ${url}`,
  es: (url: string) => `Ya puedes reservar tu cita con nosotros online: ${url}`,
};

// trialEnded: de proef is voorbij en er is geen abonnement, dus de knop komt
// eerst op het abonnementsscherm uit. Dan één eerlijke zin erbij (Faisal
// 01-11: "do the added text if their trial has ended"); de boekingspagina zelf
// blijft na de proef werken (book-appointment kijkt niet naar het abonnement).
// Opmaak sinds 07-12-2026 (Faisal: "nowadays people dont really like to read"):
// zelfde bouwstenen als de klant- en salonmails (../_shared/teamMail.ts), korte
// kopjes met één regel eronder, genummerde stappen of chips in plaats van
// alinea's, en een eigen voorvertoningsregel voor de inbox.
//   no_services  kop hreceipt, "One photo, all your treatments", 3 stappen,
//                knop naar Prijslijst inlezen.
//   no_bookings  kop hlink, de boekingslink groot, chips "Put it here", twee
//                regels (iemand vraagt een tijd / bestaande afspraken), knop
//                "Share on WhatsApp" (wa.me met een kant-en-klaar bericht aan de
//                KLANTEN van de salon, in de klantentaal van de salon (waLang,
//                nl/en/es); de salon verstuurt het zelf, Vellu nooit)
//                en "View my booking page". Onderwerp met de salonnaam.
export function render(kind: Kind, lang: "nl" | "en", o: Salon, trialEnded = false) {
  const pageUrl = `${SITE}/${o.slug}`;
  const pageLabel = pageUrl.replace("https://", "");
  const nl = lang === "nl";
  const questions = nl ? "Vragen? Reageer gewoon op deze mail, of vraag het de helpchat." : "Questions? Just reply to this email, or ask the help chat.";
  const ended = !trialEnded ? "" : nl
    ? "Je gratis proefperiode is afgelopen, dus Vellu vraagt je eerst een abonnement te kiezen. Je boekingspagina blijft intussen gewoon online."
    : "Your free trial has ended, so Vellu will first ask you to choose a plan. Your booking page stays online in the meantime.";
  const sign = `${questions}\n\nTeam Vellu\nvellu.cc`;
  // Loginadres (08-12-2026), alleen als de mail naar dat adres gaat; in beide
  // soorten vlak boven de afsluiting. Lang adres mag afbreken.
  const loginLab = nl ? "Je Vellu-login" : "Your Vellu login";
  const loginSub = nl ? "Log altijd in met precies dit adres." : "Always sign in with exactly this address.";
  const loginHtml = o.login ? `<div style="height:14px;line-height:14px;font-size:0;">&nbsp;</div>` + card([[tileIcon("user"), lab(esc(loginLab)) + val(`<span style="word-break:break-word;overflow-wrap:anywhere;">${esc(o.login)}</span>`) + sub(esc(loginSub))]]) : "";
  const loginText = o.login ? `${loginLab}: ${o.login}. ${loginSub}\n\n` : "";
  if (kind === "no_services") {
    const importUrl = `${SITE}/owner?tab=services&pricelist=1`;
    const t = nl ? {
      subject: "Zet je behandelingen op Vellu met één foto",
      pre: "Maak een foto van je prijslijst en Vellu zet je behandelingen erop.",
      title: "Eén foto, al je behandelingen",
      intro: "Klanten kunnen nog niet boeken: er staan nog geen behandelingen op je boekingspagina.",
      steps: [["Maak een foto", "Van je prijslijst, of kies een pdf."], ["Controleer", "Vellu leest de prijzen en tijden. Jij controleert ze."], ["Klaar", "Alles staat in één keer op je boekingspagina."]],
      btn: "Prijslijst uploaden",
      after: "Liever één voor één? Instellingen, Diensten.",
    } : {
      subject: "Put your treatments on Vellu with one photo",
      pre: "Snap your price list and Vellu fills in your treatments for you.",
      title: "One photo, all your treatments",
      intro: "Clients can't book yet: your booking page has no treatments on it.",
      steps: [["Take a photo", "Of your price list, or pick a PDF."], ["Check it", "Vellu reads the prices and times. You check them."], ["Done", "Everything goes on your booking page in one go."]],
      btn: "Upload my price list",
      after: "Prefer one by one? Settings, Services.",
    };
    const inner =
      head("hreceipt", esc(t.title), esc(t.intro)) +
      card(t.steps.map((s, i) => [tileNum(i + 1), val(esc(s[0])) + sub(esc(s[1]))] as [string, string])) +
      (ended ? para(esc(ended)) : "") +
      btn(importUrl, esc(t.btn)) +
      note(esc(t.after)) +
      loginHtml +
      foot(esc(questions));
    const steps = t.steps.map((s, i) => `${i + 1}. ${s[0]}: ${s[1]}`).join("\n");
    const text = `${t.title}\n\n${t.intro}\n\n${steps}\n\n${ended ? ended + "\n\n" : ""}${t.btn}: ${importUrl}\n\n${t.after}\n\n${loginText}${sign}`;
    return { subject: t.subject, html: teamMail(t.pre, inner), text };
  }
  // no_bookings
  const salon = String(o.salon || "").trim();
  const waText = WA_TEXT[o.waLang || lang](pageUrl);
  const waUrl = `https://wa.me/?text=${encodeURIComponent(waText)}`;
  const t = nl ? {
    subject: salon ? `${salon}, je boekingspagina staat klaar om te delen` : "Je boekingspagina staat klaar om te delen",
    pre: "Zet deze link waar klanten je vinden, dan boeken ze zelf.",
    title: "Deel nu je link",
    intro: "Je behandelingen staan op Vellu. Nu nog zorgen dat klanten je pagina vinden.",
    kick: "Je boekingspagina",
    caption: "Eén keer plakken, klanten boeken zelf.",
    where: "Zet hem hier",
    chips: ["Instagram-bio", "TikTok-bio", "WhatsApp-status", "Facebook-pagina", "Google-profiel", "Je website"],
    rows: [["chat", "Vraagt iemand om een tijd?", "Stuur de link, dan hoef je niet heen en weer."], ["calendar", "Heb je al afspraken?", "Zet ze in Vellu. Met het e-mailadres van de klant krijgt die vanzelf een herinnering."]],
    wa: "Deel via WhatsApp",
    view: "Bekijk mijn boekingspagina",
  } : {
    subject: salon ? `${salon}, your booking page is ready to share` : "Your booking page is ready to share",
    pre: "Put this link where clients find you, and they book by themselves.",
    title: "Now share your link",
    intro: "Your treatments are on Vellu. Next: let clients find your page.",
    kick: "Your booking page",
    caption: "Paste it once, clients book by themselves.",
    where: "Put it here",
    chips: ["Instagram bio", "TikTok bio", "WhatsApp status", "Facebook page", "Google profile", "Your website"],
    rows: [["chat", "Someone asks for a time?", "Send the link instead of going back and forth."], ["calendar", "Already have appointments?", "Add them to Vellu. With the client's email, they get a reminder automatically."]],
    wa: "Share on WhatsApp",
    view: "View my booking page",
  };
  const inner =
    head("hlink", esc(t.title), esc(t.intro)) +
    linkBox(pageUrl, esc(pageLabel), esc(t.kick), esc(t.caption)) +
    kicker(esc(t.where)) +
    chips(t.chips.map(esc)) +
    card(t.rows.map((r) => [tileIcon(r[0]), val(esc(r[1])) + sub(esc(r[2]))] as [string, string])) +
    (ended ? para(esc(ended)) : "") +
    btn(waUrl, esc(t.wa)) +
    btn2(pageUrl, esc(t.view)) +
    loginHtml +
    foot(esc(questions));
  const rows = t.rows.map((r) => `- ${r[1]} ${r[2]}`).join("\n");
  const text = `${t.title}\n\n${t.intro}\n${pageUrl}\n\n${t.where}: ${t.chips.join(", ")}.\n\n${rows}\n\n${ended ? ended + "\n\n" : ""}${t.wa}: ${waUrl}\n${t.view}: ${pageUrl}\n\n${loginText}${sign}`;
  return { subject: t.subject, html: teamMail(t.pre, inner), text };
}

async function sendResend(to: string[], subject: string, html: string, text: string) {
  if (!RESEND_API_KEY) return { ok: false, status: 0, body: "RESEND_API_KEY ontbreekt" };
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: `Vellu <${FROM_ADDRESS}>`, to, reply_to: REPLY_TO, subject, html, text }),
  });
  const body = await res.text().catch(() => "");
  return { ok: res.ok, status: res.status, body: body.slice(0, 300) };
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

// Welke salon krijgt nu welke mail? Eén lijst met kandidaten en één met wie
// (en waarom) niet, zodat een dry_run precies laat zien wat send zou doen.
async function plan(only: string[]) {
  const now = Date.now();
  // Met only_owners (een opdracht voor met naam gekozen salons, zoals de
  // eenmalige ronde van 01-11 naar bestaande accounts) gelden de dagelijkse
  // regels niet — lopende proef, leeftijd van het account, dag 2/4 — wel
  // een geldig adres, de soort en "nog niet verstuurd".
  const manual = only.length > 0;
  const since = new Date(now - MAX_ACCOUNT_AGE_DAYS * DAY_MS).toISOString();
  let q = supabase
    .from("profiles")
    .select("id, business_name, slug, email, salon_email, created_at, subscription_status, trial_ends_at, trial_used, is_demo, deactivated_at, salon_lang, country_code")
    .eq("is_demo", false)
    .is("deactivated_at", null);
  q = manual ? q.in("id", only) : q.gte("created_at", since);
  const { data: salons, error } = await q;
  if (error) throw new Error(error.message);
  const list = (salons || []).filter((s: any) => only.length === 0 || only.includes(s.id));
  const ids = list.map((s: any) => s.id);
  const sentRows = ids.length ? (await supabase.from("activation_nudges").select("owner_id, kind").in("owner_id", ids)).data || [] : [];
  const sent = new Set(sentRows.map((r: any) => `${r.owner_id}:${r.kind}`));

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
    const ageDays = (now - new Date(s.created_at).getTime()) / DAY_MS;
    if (!manual && ageDays < NO_SERVICES_AFTER_DAYS) { skip(`te nieuw (${ageDays.toFixed(1)} dagen)`); continue; }
    const { count: svcCount } = await supabase.from("services").select("id", { count: "exact", head: true }).eq("owner_id", s.id).eq("visible", true);
    let kind: Kind | null = null;
    if ((svcCount || 0) === 0) {
      kind = "no_services";
    } else if (manual || ageDays >= NO_BOOKINGS_AFTER_DAYS) {
      // Kassaverkopen tellen niet; een eigen testboeking op dag één wel als
      // afspraak, vandaar "hooguit één".
      const { count: apptCount } = await supabase.from("appointments").select("id", { count: "exact", head: true }).eq("owner_id", s.id).or("is_sale.is.null,is_sale.eq.false");
      if ((apptCount || 0) <= 1) kind = "no_bookings";
      else { skip(`in gebruik (${apptCount} afspraken)`); continue; }
    } else { skip(`diensten staan erop, boekingsmail pas na ${NO_BOOKINGS_AFTER_DAYS} dagen`); continue; }
    if (sent.has(`${s.id}:${kind}`)) { skip(`${kind} al verstuurd`); continue; }
    due.push({ id: s.id, salon: name, slug: String(s.slug), to, kind, trial_ended: trialEnded, wa_lang: salonLangOf(s), age_days: Math.round(ageDays * 10) / 10 });
  }
  return { due, skipped };
}

async function runJob(job: any): Promise<{ result: any; status: number }> {
  if (job.mode === "test") {
    const to = String(job.test_to || "delivered@resend.dev").split(",").map((x) => x.trim().toLowerCase()).filter((x) => EMAIL_RE.test(x));
    if (!to.length) return { result: { error: "invalid_test_to" }, status: 400 };
    const lang: "nl" | "en" = job.test_lang === "nl" ? "nl" : "en";
    const stamp = new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit" }).format(new Date());
    // Voorbeeldsalon = de demo-salon: echte naam en link, geen klantgegevens.
    let sample: Salon = { salon: "Your Salon", slug: "jouw-salon" };
    const { data: demo } = await supabase.from("profiles").select("business_name, slug").eq("is_demo", true).order("created_at").limit(1).maybeSingle();
    if (demo?.business_name) sample = { salon: String(demo.business_name).trim(), slug: String(demo.slug || "jouw-salon") };
    // Voorbeeld van de loginregel: het (eerste) testadres, zoals bij een echte salon.
    sample.login = to[0];
    const results: any[] = [];
    for (const kind of KINDS) {
      const m = render(kind, lang, sample);
      const r = await sendResend(to, `[TEST ${kind} ${stamp}] ${m.subject}`, m.html, m.text);
      results.push({ kind, lang, to, subject: m.subject, ok: r.ok, status: r.status, body: r.ok ? undefined : r.body });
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
    const { error: claimErr } = await supabase.from("activation_nudges").insert({ owner_id: d.id, kind: d.kind });
    if (claimErr) { results.push({ ...d, ok: false, reason: "al geclaimd" }); continue; }
    const login = await loginFor(d.id, d.to);
    const m = render(d.kind, MAIL_LANG, { salon: d.salon, slug: d.slug, waLang: d.wa_lang, login }, d.trial_ended);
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
