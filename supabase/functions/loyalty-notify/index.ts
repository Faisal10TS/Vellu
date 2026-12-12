// supabase/functions/loyalty-notify/index.ts
//
// Stempelkaart, stap 2. Stap 1 is de database-trigger appointments_loyalty_stamp:
// die maakt bij de N-de afronding een persoonlijke code aan (kind = 'loyalty',
// notified_at = null). Deze functie maakt het af: mail naar de klant, push naar
// de eigenaar, notified_at zetten. Twee aanroepers:
//   - de app, direct na "Voltooid" (user-JWT van de eigenaar of een medewerker
//     van die salon) — het antwoord vertelt of er voor déze klant net iets is
//     uitgedeeld, zodat de app een toast kan tonen;
//   - send-followups, dagelijks als vangnet (x-internal-secret), voor alle salons.
// Idempotent: alleen rijen met notified_at = null worden aangeraakt.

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
const ALLOWED_ORIGINS = [
  "https://vellu.cc", "https://www.vellu.cc", "https://vellu.io", "https://www.vellu.io",
  "http://localhost:5173", "http://localhost:5174", "http://localhost:5175", "http://localhost:5176",
];
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

function corsHeaders(origin: string | null) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : "https://vellu.cc";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-internal-secret",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
const json = (status: number, body: unknown, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), "Content-Type": "application/json" } });

function esc(s: unknown): string {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function safeImg(url: unknown): string | null {
  if (!url || typeof url !== "string") return null;
  try { const u = new URL(url); return (u.protocol === "https:" || u.protocol === "http:") ? u.toString() : null; } catch { return null; }
}
const DUTCH_COUNTRIES = new Set(["NL", "BE", "AW", "CW", "BQ", "SX"]);
// Taal van de salon: zelf gekozen (profiles.salon_lang, sinds 12-11-2026),
// anders de landregel.
const salonLangOf = (salon: any) => {
  const own = String(salon?.salon_lang || "").toLowerCase();
  if (own === "nl" || own === "en" || own === "es") return own;
  return DUTCH_COUNTRIES.has(String(salon?.country_code || "NL").toUpperCase()) ? "nl" : "en";
};
const langFor = (apptLang: unknown, salon: any) => {
  const l = String(apptLang || "").toLowerCase();
  if (l === "nl" || l === "en" || l === "es") return l;
  return salonLangOf(salon);
};
const txt = (lang: string, nl: string, en: string, es: string) => lang === "en" ? en : lang === "es" ? es : nl;
const ordinal = (lang: string, n: number) => lang === "en" ? `${n}${[, "st", "nd", "rd"][(n % 10 > 3 || Math.floor(n % 100 / 10) === 1) ? 0 : n % 10] || "th"}` : lang === "es" ? `${n}.ª` : `${n}e`;
const fmtDate = (lang: string, iso: string, cc?: unknown) => {
  try { return new Date(`${iso}T12:00:00Z`).toLocaleDateString(isUsCc(cc) ? usDateLoc(lang, cc) : (lang === "en" ? "en-GB" : lang === "es" ? "es-ES" : "nl-NL"), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }); }
  catch { return iso; }
};

// manual: de code ontstond met stempels met de hand erbij (papieren kaart,
// +1; 12-12-2026). Dan zegt de kop niet "je 10e bezoek" (zoveel bezoeken
// waren het niet) maar dat de kaart vol is, en de stempels tonen één volle
// kaart (need). cardUrl: de knop naar de eigen stempelkaart (null = geen knop).
function renderHtml(o: { salonName: string; logo: string | null; accent: string; firstName: string; code: string; pct: number; visits: number; expires: string; slug: string; lang: string; staffName?: string; manual?: boolean; need?: number; cardUrl?: string | null }) {
  const { salonName, logo, accent, firstName, code, pct, visits, expires, slug, lang, staffName, manual, need, cardUrl } = o;
  // Per teamlid: de kaart én de korting horen bij één stylist.
  const bij = staffName ? txt(lang, ` bij ${esc(staffName)}`, ` with ${esc(staffName)}`, ` con ${esc(staffName)}`) : "";
  // Opbouw (08-12-2026) via _shared/clientMail.ts, zoals de klantmails uit
  // send-emails: logo, cadeau-icoon, titel, één zin, en de code in een eigen
  // kaart met de volle stempelkaart erboven (tot 12 stempels, anders te breed).
  const k = clientKit(accent);
  const eS = esc(salonName);
  const link = slug ? `https://vellu.cc/${slug}` : "";
  const heading = manual
    ? txt(lang,
      `Je stempelkaart is vol${firstName ? `, ${esc(firstName)}` : ""}!`,
      `Your loyalty card is full${firstName ? `, ${esc(firstName)}` : ""}!`,
      `¡Tu tarjeta está completa${firstName ? `, ${esc(firstName)}` : ""}!`)
    : txt(lang,
      `Je ${ordinal(lang, visits)} bezoek${firstName ? `, ${esc(firstName)}` : ""}!`,
      `Your ${ordinal(lang, visits)} visit${firstName ? `, ${esc(firstName)}` : ""}!`,
      `¡Tu ${ordinal(lang, visits)} visita${firstName ? `, ${esc(firstName)}` : ""}!`);
  const dots = manual ? (need || 0) : visits;
  const plainBij = staffName ? txt(lang, ` bij ${staffName}`, ` with ${staffName}`, ` con ${staffName}`) : "";
  const pre = txt(lang,
    `${pct}% korting op je volgende afspraak${plainBij}. Je code staat erin.`,
    `${pct}% off your next appointment${plainBij}. Your code is inside.`,
    `${pct}% de descuento en tu próxima cita${plainBij}. Dentro tienes tu código.`);
  return k.doc({ pre, logo, name: salonName },
    k.head("hgift", heading, txt(lang,
      `Je stempelkaart${bij} bij <strong>${eS}</strong> is vol. Als dank: ${pct}% korting op je volgende afspraak${bij}.`,
      `Your loyalty card${bij} at <strong>${eS}</strong> is full. As a thank-you: ${pct}% off your next appointment${bij}.`,
      `Tu tarjeta de fidelidad${bij} en <strong>${eS}</strong> está completa. Como agradecimiento: ${pct}% de descuento en tu próxima cita${bij}.`))
    + k.codeBox(txt(lang, "Jouw code", "Your code", "Tu código"), code,
      txt(lang, `${pct}% korting · geldig tot ${expires}`, `${pct}% off · valid until ${expires}`, `${pct}% de descuento · válido hasta ${expires}`),
      dots > 0 && dots <= 12 ? k.stamps(dots, dots) : "")
    + k.para(txt(lang,
      "Vul de code in bij het boeken (bij 'Heb je een kortingscode?') of noem hem in de salon.",
      "Enter the code when booking (under 'Have a discount code?') or mention it in the salon.",
      "Introduce el código al reservar (en '¿Tienes un código de descuento?') o dilo en el salón."))
    + (link ? k.btn(link, txt(lang, "Boek nu", "Book now", "Reservar ahora")) : "")
    + (cardUrl ? (link ? k.space(4) : "") + k.btn2(cardUrl, txt(lang, "Bekijk je stempelkaart", "View your loyalty card", "Ver tu tarjeta de fidelidad")) : "")
    + k.foot(txt(lang, "Bedankt dat je steeds terugkomt. Tot snel!", "Thank you for coming back. See you soon!", "Gracias por volver siempre. ¡Hasta pronto!")));
}

serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, origin);
  if (!RESEND_API_KEY) return json(500, { error: "email_not_configured" }, origin);

  // ── Wie roept? ──
  let ownerScope: string | null = null; // null = alle salons (alleen intern)
  const internal = req.headers.get("x-internal-secret");
  if (internal && internal === SUPABASE_SERVICE_KEY) {
    ownerScope = null;
  } else {
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!jwt) return json(401, { error: "unauthorized" }, origin);
    const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
    const uid = userData?.user?.id;
    if (userErr || !uid) return json(401, { error: "unauthorized" }, origin);
    const { data: prof } = await supabase.from("profiles").select("id").eq("id", uid).maybeSingle();
    if (prof) ownerScope = prof.id;
    else {
      const { data: st } = await supabase.from("staff_members").select("owner_id").eq("user_id", uid).limit(1);
      if (!st || st.length === 0) return json(403, { error: "forbidden" }, origin);
      ownerScope = st[0].owner_id;
    }
  }

  // Gedeactiveerde salon (23-10-2026): geen stempelkaartmail en geen push.
  // Al in de query uitfilteren, dus vóór de claim — notified_at blijft null en
  // de code gaat na heractiveren alsnog uit. In de query en niet in de lus,
  // anders vullen 25 codes van zo'n salon de limit en blokkeren ze de rest.
  const { data: deact, error: deactErr } = await supabase
    .from("profiles").select("id").not("deactivated_at", "is", null);
  if (deactErr) { console.error("loyalty deactivated:", deactErr); return json(500, { error: "db_error" }, origin); }
  const deactIds = (deact || []).map((d: any) => String(d.id));
  if (ownerScope && deactIds.includes(ownerScope)) return json(403, { error: "salon_deactivated" }, origin);

  let q = supabase
    .from("birthday_discount_codes")
    .select("id, owner_id, code, client_email, discount_pct, expires_on, visits_at, reward_no, staff_id, stamps_manual")
    .eq("kind", "loyalty")
    .is("notified_at", null)
    .order("created_at", { ascending: true })
    .limit(25);
  if (ownerScope) q = q.eq("owner_id", ownerScope);
  else if (deactIds.length > 0) q = q.not("owner_id", "in", `(${deactIds.join(",")})`);
  const { data: rows, error: rowsErr } = await q;
  if (rowsErr) { console.error("loyalty rows:", rowsErr); return json(500, { error: "db_error" }, origin); }

  const sent: any[] = [];
  const salonCache = new Map<string, any>();
  for (const row of rows || []) {
    // Eerst claimen, dan mailen (E2-15). De app roept deze functie bij elke
    // "Voltooid" aan en send-followups veegt dagelijks: twee aanroepen die
    // elkaar overlapten, mailden dezelfde code twee keer. Alleen de aanroep die
    // notified_at zelf zet, mag versturen; mislukt de mail, dan gaat hij terug
    // op null. Een "adres" dat geen adres is (Eydy's "." voor inloopklanten)
    // weigert Resend altijd — die rij markeren we als afgehandeld, anders
    // blokkeren 25 zulke rijen voorgoed elke nieuwere code van de salon.
    const { data: claimed, error: claimErr } = await supabase.from("birthday_discount_codes")
      .update({ notified_at: new Date().toISOString() })
      .eq("id", row.id).is("notified_at", null)
      .select("id");
    if (claimErr) { console.error("loyalty claim:", claimErr.message); continue; }
    if (!claimed || claimed.length === 0) continue; // een andere aanroep was eerder
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(row.client_email || "").trim())) continue;
    let salon = salonCache.get(row.owner_id);
    if (!salon) {
      const { data } = await supabase.from("profiles")
        .select("id, business_name, slug, accent_color, logo_url, country_code, salon_lang, email, salon_email, loyalty_visits, loyalty_discount_pct")
        .eq("id", row.owner_id).maybeSingle();
      salon = data; salonCache.set(row.owner_id, data);
    }
    if (!salon) continue;
    // Naam + taal van de klant: uit haar laatste afgeronde afspraak.
    const { data: appts } = await supabase.from("appointments")
      .select("client_name, lang")
      .eq("owner_id", row.owner_id).ilike("client_email", row.client_email.replace(/[\\%_]/g, (m: string) => `\\${m}`))
      .eq("status", "completed").order("date", { ascending: false }).order("time", { ascending: false }).limit(1);
    const appt: any = appts?.[0] || {};
    const lang = langFor(appt.lang, salon);
    const salonName = String(salon.business_name || "de salon");
    const accent = /^#[0-9a-fA-F]{6}$/.test(String(salon.accent_color || "")) ? String(salon.accent_color) : "#c9a96e";
    const firstName = String(appt.client_name || "").split(/\s+/)[0] || "";
    const pct = Number(row.discount_pct) || 0;
    const visits = Number(row.visits_at) || Number(salon.loyalty_visits) || 0;
    const expires = fmtDate(lang, String(row.expires_on), salon.country_code);
    let staffName = "";
    if (row.staff_id) {
      const { data: st } = await supabase.from("staff_members").select("name").eq("id", row.staff_id).maybeSingle();
      staffName = String(st?.name || "");
    }
    const bijKort = staffName ? txt(lang, ` bij ${staffName}`, ` with ${staffName}`, ` con ${staffName}`) : "";
    const manual = row.stamps_manual !== null && row.stamps_manual !== undefined && Number(row.stamps_manual) !== 0;
    // Knop naar de eigen stempelkaart (12-12-2026). Lukt de link niet, dan
    // gaat de codemail zonder die knop.
    let cardUrl: string | null = null;
    try {
      const { data: tok, error: tokErr } = await supabase.rpc("loyalty_card_token_for", { p_owner: row.owner_id, p_email: String(row.client_email || "") });
      if (tokErr) console.error("loyalty card link:", tokErr.message);
      else if (/^[0-9a-f]{64}$/.test(String(tok || ""))) cardUrl = `https://www.vellu.cc/card/${tok}?l=${lang}`;
    } catch (e) { console.error("loyalty card link:", e); }

    let mailed = false;
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { "Authorization": `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: `${salonName} <noreply@vellu.cc>`,
          to: [row.client_email],
          ...(salon.salon_email || salon.email ? { reply_to: salon.salon_email || salon.email } : {}),
          subject: txt(lang, `Je stempelkaart${bijKort} bij ${salonName} is vol — ${pct}% korting`, `Your loyalty card${bijKort} at ${salonName} is full — ${pct}% off`, `Tu tarjeta${bijKort} en ${salonName} está completa — ${pct}% de descuento`),
          html: renderHtml({ salonName, logo: safeImg(salon.logo_url), accent, firstName, code: row.code, pct, visits, expires, slug: String(salon.slug || ""), lang, staffName, manual, need: Number(salon.loyalty_visits) || 0, cardUrl }),
        }),
      });
      if (res.ok) mailed = true;
      else console.error("Resend error:", res.status, await res.text().catch(() => ""));
    } catch (e) { console.error("Loyalty mail failed:", e); }
    if (!mailed) {
      // Claim teruggeven: volgende keer opnieuw (send-followups veegt dagelijks).
      await supabase.from("birthday_discount_codes").update({ notified_at: null }).eq("id", row.id);
      continue;
    }

    // Eigenaar melden (push; geen abonnement = de functie doet niets).
    const nlOwner = salonLangOf(salon) === "nl";
    const who = appt.client_name || row.client_email;
    try {
      await fetch(`${SUPABASE_URL}/functions/v1/send-push-notification`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-internal-secret": SUPABASE_SERVICE_KEY },
        body: JSON.stringify({
          user_id: row.owner_id,
          title: nlOwner ? "Stempelkaart vol" : "Loyalty card full",
          body: nlOwner ? `${who} verdiende ${pct}% korting${staffName ? ` bij ${staffName}` : ""} (code ${row.code}) — gemaild` : `${who} earned ${pct}% off${staffName ? ` with ${staffName}` : ""} (code ${row.code}) — emailed`,
          url: "/owner",
          tag: `loyalty-${row.id}`,
        }),
      });
    } catch (e) { console.error("Loyalty push failed:", e); }

    sent.push({ code: row.code, client_email: row.client_email, client_name: appt.client_name || "", pct, visits, expires_on: row.expires_on, staff_name: staffName || null });
  }
  return json(200, { sent }, origin);
});
