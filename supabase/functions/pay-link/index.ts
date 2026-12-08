// supabase/functions/pay-link/index.ts
//
// Betaallink zonder inloggen (08-12-2026). Aanleiding: Get Niq'd Up kon niet
// inloggen (ze typte haar Gmail-adres zonder puntje), en de mail "je betaling is
// niet gelukt" stuurde haar naar vellu.cc/owner?tab=billing, waar je eerst moet
// inloggen. Nu staat in de betaalmails (payment_failed, renewal_reminder,
// trial_expired, trial_ending) een persoonlijke link www.vellu.cc/pay/<token>.
//
// Hoe het werkt:
//  - send-emails maakt per mail een token (32 willekeurige bytes, hex) en
//    bewaart alleen de sha256 ervan in public.pay_links, met eigenaar, plan,
//    interval en een vervaldatum (7 dagen).
//  - De pagina /pay/<token> (src/PayLink.jsx) vraagt hier eerst wat er te
//    betalen is (action "check"). Pas als de salon op de knop tikt (action
//    "pay") maakt deze functie een Mollie-checkout en stuurt de pagina door.
//    BEWUST GEEN checkout bij het openen van de link: virusscanners van
//    mailprogramma's openen links vooraf, en een checkout die niemand afmaakt
//    verloopt en geeft via mollie-webhook weer een mail "je betaling is niet
//    gelukt" (met een nieuwe link: een lus).
//
// Wat de link NIET kan: inloggen, iets aan het account wijzigen, of iets anders
// betalen dan het abonnement van deze eigenaar. Het antwoord noemt geen naam,
// e-mailadres of salongegevens; alleen plan, bedrag en (bij automatisch betalen)
// de eerste afschrijvingsdatum, die ook in de mail staan. Ongeldig, verlopen,
// al betaald of niets meer te betalen geven allemaal hetzelfde antwoord
// ("closed"); de pagina stuurt dan door naar /owner. Alleen direct na de terugkeer
// van Mollie (returned: true) zegt het antwoord of de betaling gelukt is.
//
// Wat er betaald wordt, volgt dezelfde regels als create-subscription (gewoon
// pad en "trial_autopay"), en de betaling zelf is hetzelfde: zelfde bedragen,
// sequenceType, methodes, omschrijving en metadata (plus via: "pay_link"), dus
// mollie-webhook verwerkt hem precies zoals een betaling vanuit de app.
// Verandert daar iets aan de prijzen of de betaalregels, dan hier ook.
//  - Proef loopt nog, zonder automatisch betalen: "autopay" (machtiging,
//    creditcard EUR 0,00 of iDEAL EUR 0,01 alleen in NL, zoals de app).
//  - Proef loopt nog met automatisch betalen, of de proef is voorbij terwijl
//    automatisch betalen afschrijft: niets te betalen.
//  - Actief met een Mollie-abonnement: niets te betalen.
//  - Actief en opgezegd: niets (in de app kan ze kosteloos hervatten; een
//    nieuwe betaling zou haar nu laten betalen).
//  - Actief zonder abonnement (jaarlijks eenmalig betaald): alleen als de
//    toegang binnen 35 dagen afloopt. Zo betaalt niemand met een oude
//    verlengingsmail per ongeluk nog een jaar terwijl ze al verlengd heeft.
//    Actief zonder einddatum (gratis toegang, demosalon): niets.
//  - Anders (past_due, cancelled, proef voorbij zonder plan): betalen voor het
//    plan van het profiel (anders dat uit de link) en het interval uit de link
//    (waar de mail over ging).
//
// Nooit twee betalingen tegelijk: zolang de vorige checkout via deze link nog
// kan lukken (open, pending, authorized) krijgt de salon die checkout terug of
// "even wachten", nooit een nieuwe. Weet Mollie even niet hoe die ervoor staat,
// dan ook geen nieuwe. Een slot op de rij voorkomt dat twee tikken tegelijk
// allebei een checkout maken.
//
// Terug van Mollie: de redirectUrl is /pay/<id van de link>, niet het token
// (Mollie bewaart die URL en hij komt via het betaalobject in
// payment_events.raw_payload). Met dat id kan de pagina alleen vragen hoe de
// betaling ging ("status"). Het token zelf staat alleen in de mail en, tijdens
// het betalen, in sessionStorage van dat ene tabblad.
//
// Auth: geen; het token is de toegang. verify_jwt = false (zie config.toml).

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const MOLLIE_API_KEY = Deno.env.get("MOLLIE_API_KEY") || "";
const MOLLIE_BASE_URL = "https://api.mollie.com/v2";
const CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_SERVICE_KEY && MOLLIE_API_KEY);

const ALLOWED_ORIGINS = [
  "https://vellu.cc", "https://www.vellu.cc", "https://vellu.io", "https://www.vellu.io",
  "http://localhost:5173", "http://localhost:5174", "http://localhost:5175", "http://localhost:5176",
];

// Zelfde tabel als create-subscription en change-plan (server is de bron).
const PLAN_PRICES: Record<string, { monthly: number; yearly: number }> = {
  starter: { monthly: 19.0, yearly: 190.0 },
  professional: { monthly: 35.0, yearly: 350.0 },
};

const DAY_MS = 86_400_000;
// Actief zonder abonnement (jaarlijks eenmalig): alleen betalen als de toegang
// binnen deze tijd afloopt. De verlengingsmail gaat een week vooraf.
const PAY_AHEAD_MAX_MS = 35 * DAY_MS;
// Plafond per link: daarna moet ze inloggen of ons mailen. Een gewone salon
// heeft er één of twee nodig.
const MAX_PAYMENTS_PER_LINK = 5;
// Slot tijdens het aanmaken van een checkout (Mollie-aanroepen stoppen na 15 s).
const LOCK_MS = 40_000;
const MOLLIE_TIMEOUT_MS = 15_000;
// pay_links.id (gen_random_uuid): het terugkeer-id in de redirectUrl.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// ── AUTOPAY-DATUMREGELS, letterlijk uit create-subscription ──────────────
const AMS = "Europe/Amsterdam";
function ymdIn(tz: string, d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
function amsMidnightMs(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  const base = Date.UTC(y, m - 1, d);
  for (const h of [1, 2]) {
    const t = base - h * 3600000;
    if (ymdIn(AMS, new Date(t)) === ymd && ymdIn(AMS, new Date(t - 1)) !== ymd) return t;
  }
  return base - 3600000;
}
function autopayFirstYmd(end: Date): string {
  const d = ymdIn(AMS, end);
  if (amsMidnightMs(d) >= end.getTime()) return d;
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dd + 1)).toISOString().slice(0, 10);
}
function autopayChargeYmd(trialEndsAt: unknown, now = new Date()): string {
  const end = new Date(String(trialEndsAt || "")); const today = ymdIn(AMS, now);
  if (isNaN(end.getTime())) return today;
  const d = autopayFirstYmd(end); return d > today ? d : today;
}
// Zelfde landenlijst als create-subscription: omschrijving bij Mollie in de
// taal van de salon.
const DUTCH_COUNTRIES = new Set(["NL", "BE", "AW", "CW", "BQ", "SX"]);

const supabase = CONFIGURED
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

function corsHeaders(origin: string | null) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : "https://www.vellu.cc";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
    // Antwoorden horen bij één token: nergens bewaren.
    "Cache-Control": "no-store",
  };
}
const json = (status: number, body: unknown, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), "Content-Type": "application/json" } });

// Limiet per IP (in het geheugen, per isolate), zoals request-password-reset.
// Ruim genoeg voor een salon die de pagina een paar keer ververst.
const IP_HITS: Map<string, { count: number; resetAt: number }> = new Map();
const IP_WINDOW_MS = 60_000;
const IP_MAX = 30;
let lastSweep = 0;
function rateLimit(ip: string, now: number): boolean {
  if (now - lastSweep > IP_WINDOW_MS) {
    lastSweep = now;
    for (const [k, e] of IP_HITS) if (e.resetAt < now) IP_HITS.delete(k);
  }
  const entry = IP_HITS.get(ip);
  if (!entry || entry.resetAt < now) { IP_HITS.set(ip, { count: 1, resetAt: now + IP_WINDOW_MS }); return true; }
  if (entry.count >= IP_MAX) return false;
  entry.count++;
  return true;
}
function clientIp(req: Request): string {
  const h = req.headers;
  const ip = h.get("cf-connecting-ip") || h.get("x-real-ip") || (h.get("x-forwarded-for") || "").split(",")[0];
  return (String(ip || "").trim() || "unknown").slice(0, 64);
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

type MolliePayment = {
  id: string;
  status?: string;
  amount?: { value?: string; currency?: string };
  metadata?: Record<string, unknown> | null;
  _links?: { checkout?: { href?: string } };
};
async function mollieFetch(path: string, init?: RequestInit) {
  const ac = new AbortController();
  const tm = setTimeout(() => ac.abort(), MOLLIE_TIMEOUT_MS);
  try {
    const r = await fetch(`${MOLLIE_BASE_URL}${path}`, {
      ...init,
      signal: ac.signal,
      headers: { "Authorization": `Bearer ${MOLLIE_API_KEY}`, "Content-Type": "application/json", ...(init?.headers || {}) },
    });
    const text = await r.text();
    let data: unknown = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* ruw laten */ }
    return { status: r.status, ok: r.ok, data, raw: text };
  } finally { clearTimeout(tm); }
}
async function molliePayment(id: string): Promise<MolliePayment | null> {
  if (!/^tr_[A-Za-z0-9]+$/.test(id)) return null;
  const r = await mollieFetch(`/payments/${id}`);
  return r.ok && r.data && typeof r.data === "object" ? r.data as MolliePayment : null;
}

type LinkRow = {
  id: string;
  owner_id: string;
  purpose: string;
  plan: string;
  billing_interval: string;
  expires_at: string;
  opened_at: string | null;
  used_at: string | null;
  mollie_payment_id: string | null;
  payments_created: number;
};
type Profile = {
  id: string;
  business_name: string | null;
  email: string | null;
  country_code: string | null;
  salon_lang: string | null;
  plan: string | null;
  subscription_status: string | null;
  trial_ends_at: string | null;
  plan_expires_at: string | null;
  cancel_at_period_end: boolean | null;
  mollie_customer_id: string | null;
  mollie_subscription_id: string | null;
  deactivated_at: string | null;
};

// Wat er nu te betalen valt. Zelfde volgorde als create-subscription.
type Due =
  | { mode: "pay"; plan: string; interval: "monthly" | "yearly"; amount: number }
  | { mode: "autopay"; plan: string; amount: number; firstChargeDate: string; methods: string[] };
function dueFor(p: Profile, link: LinkRow, now: number): Due | null {
  if (p.deactivated_at) return null;
  const st = String(p.subscription_status || "");
  if (st === "trialing") {
    const endMs = p.trial_ends_at ? new Date(String(p.trial_ends_at)).getTime() : NaN;
    if (Number.isFinite(endMs) && endMs > now) {
      if (p.mollie_subscription_id) return null; // automatisch betalen staat al aan
      const plan = PLAN_PRICES[String(p.plan || "")] ? String(p.plan) : "starter";
      // iDEAL vraagt een Nederlandse rekening (zelfde regel als de app).
      const methods = String(p.country_code || "").toUpperCase() === "NL" ? ["ideal", "creditcard"] : ["creditcard"];
      return { mode: "autopay", plan, amount: PLAN_PRICES[plan].monthly, firstChargeDate: autopayChargeYmd(p.trial_ends_at, new Date(now)), methods };
    }
    // Proef voorbij terwijl automatisch betalen al afschrijft (create-subscription:
    // autopay_charging).
    if (p.mollie_subscription_id) return null;
  } else if (st === "active") {
    if (p.mollie_subscription_id) return null;
    if (p.cancel_at_period_end === true) return null;
    // Actief zonder einddatum = toegang zonder betaaltermijn (bijv. een salon die
    // we gratis toegang gaven, of de demosalon): niets te betalen.
    const expMs = p.plan_expires_at ? new Date(String(p.plan_expires_at)).getTime() : NaN;
    if (!Number.isFinite(expMs) || expMs - now > PAY_AHEAD_MAX_MS) return null;
  }
  // Plan zoals het NU op het profiel staat (koos ze na de mail in de app een
  // ander plan, dan dat; de pagina toont het); interval uit de link (waar de
  // mail over ging: de verlengingsmail is jaarlijks).
  const plan = PLAN_PRICES[String(p.plan || "")] ? String(p.plan) : PLAN_PRICES[link.plan] ? link.plan : "starter";
  const interval = link.billing_interval === "yearly" ? "yearly" : "monthly";
  return { mode: "pay", plan, interval, amount: PLAN_PRICES[plan][interval] };
}

// De betaling die bij `due` hoort, gelijk aan create-subscription.
function expectedKind(due: Due): string {
  return due.mode === "autopay" ? "trial_autopay_mandate" : due.interval === "yearly" ? "yearly_oneoff" : "subscription_first_payment";
}
function expectedAmount(due: Due, method: string): number {
  return due.mode === "autopay" ? (method === "ideal" ? 0.01 : 0) : due.amount;
}

const PROFILE_COLS = "id, business_name, email, country_code, salon_lang, plan, subscription_status, trial_ends_at, plan_expires_at, cancel_at_period_end, mollie_customer_id, mollie_subscription_id, deactivated_at";
const LINK_COLS = "id, owner_id, purpose, plan, billing_interval, expires_at, opened_at, used_at, mollie_payment_id, payments_created";

serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, origin);
  if (!CONFIGURED || !supabase) {
    console.error("pay-link: niet ingesteld (SUPABASE_URL/SERVICE_ROLE_KEY/MOLLIE_API_KEY)");
    return json(500, { error: "config_error" }, origin);
  }
  const now = Date.now();
  if (!rateLimit(clientIp(req), now)) return json(429, { error: "rate_limited" }, origin);

  let body: { token?: unknown; rid?: unknown; action?: unknown; method?: unknown; returned?: unknown; lang?: unknown };
  try { body = await req.json(); } catch { return json(400, { error: "invalid_json" }, origin); }
  const action = body?.action === "pay" ? "pay" : body?.action === "status" ? "status" : "check";
  const token = String(body?.token || "");
  const returned = body?.returned === true;
  const closed = () => json(200, { state: "closed" }, origin);
  const kindOf = (p: MolliePayment | null) => String(p?.metadata?.kind || "") === "trial_autopay_mandate" ? "autopay" : "pay";
  // Open = Mollie kan hem nog afronden (ook pending/authorized: dan is er geen
  // checkout meer, maar de betaling kan nog lukken).
  const stateOf = (p: MolliePayment) => p.status === "paid" ? "paid"
    : (p.status === "open" || p.status === "pending" || p.status === "authorized") ? "open" : "failed";
  const markUsed = async (id: string) => {
    await supabase.from("pay_links").update({ used_at: new Date(now).toISOString() }).eq("id", id).is("used_at", null);
  };

  try {
    // ── action "status": terug van Mollie ─────────────────────────────────
    // De redirectUrl naar Mollie bevat NIET het token (Mollie bewaart en toont
    // die URL, en mollie-webhook en deze functie zetten het betaalobject in
    // payment_events.raw_payload), maar het id van de link: /pay/<uuid>. Dat
    // id kan alleen zeggen hoe de laatste betaling via die link ging: betaald,
    // bezig of niet gelukt. Betalen kan er niet mee.
    if (action === "status") {
      const rid = String(body?.rid || "").toLowerCase();
      if (!UUID_RE.test(rid)) return closed();
      const { data: rData, error: rErr } = await supabase.from("pay_links").select(LINK_COLS).eq("id", rid).maybeSingle();
      if (rErr) { console.error("pay-link: link lezen mislukt:", rErr.message); return json(500, { error: "db_error" }, origin); }
      const rLink = rData as LinkRow | null;
      if (!rLink?.mollie_payment_id) return closed();
      const p = await molliePayment(rLink.mollie_payment_id);
      // Mollie even niet bereikbaar: niet "niet gelukt" zeggen.
      if (!p) return json(200, { state: "processing", kind: "pay" }, origin);
      const st = stateOf(p);
      if (st === "paid") { if (!rLink.used_at) await markUsed(rLink.id); return json(200, { state: "paid", kind: kindOf(p) }, origin); }
      return json(200, { state: st === "open" ? "processing" : "failed", kind: kindOf(p) }, origin);
    }

    if (!/^[0-9a-f]{64}$/.test(token)) return closed();
    const hash = await sha256Hex(token);
    const { data: linkData, error: linkErr } = await supabase.from("pay_links").select(LINK_COLS).eq("token_hash", hash).maybeSingle();
    let link = linkData as LinkRow | null;
    if (linkErr) { console.error("pay-link: link lezen mislukt:", linkErr.message); return json(500, { error: "db_error" }, origin); }
    if (!link) return closed();

    if (action === "check") {
      // De laatste checkout via deze link. Betaald = de link is gebruikt.
      let last: MolliePayment | null = null;
      if (link.mollie_payment_id) {
        last = await molliePayment(link.mollie_payment_id);
        if (last?.status === "paid" && !link.used_at) { await markUsed(link.id); link.used_at = new Date(now).toISOString(); }
      }
      // Er is een betaling, maar Mollie zegt even niets: niet doen alsof er
      // nooit betaald is (de knop zou dan een tweede checkout maken).
      const lookupFailed = !!link.mollie_payment_id && !last;
      const lastState = last ? stateOf(last) : null;

      // Net terug van Mollie: zeg hoe het ging (ook als de link intussen
      // verlopen of gebruikt is). Verder nooit.
      if (returned) {
        if (lastState === "paid") return json(200, { state: "paid", kind: kindOf(last) }, origin);
        if (lastState === "open" || lookupFailed) return json(200, { state: "processing", kind: kindOf(last) }, origin);
      }
      if (link.used_at) return closed();
      if (new Date(link.expires_at).getTime() <= now) return closed();
      const { data: profileData, error: pErr } = await supabase.from("profiles").select(PROFILE_COLS).eq("id", link.owner_id).maybeSingle();
      const profile = profileData as Profile | null;
      if (pErr) { console.error("pay-link: profiel lezen mislukt:", pErr.message); return json(500, { error: "db_error" }, origin); }
      if (!profile) return closed();
      const due = dueFor(profile, link, now);
      if (!due) return closed();
      if (!link.opened_at) await supabase.from("pay_links").update({ opened_at: new Date(now).toISOString() }).eq("id", link.id).is("opened_at", null);
      // De salonnaam (08-12-2026, Faisal: "hoe weet ze voor welk account ze
      // betaalt?"): alleen bij "ready", dus alleen met een geldig token en als
      // er echt iets te betalen is. De naam staat toch al op de boekingspagina.
      // Bewust NIET in de Mollie-omschrijving: die wordt de naam van het
      // abonnement en staat dan op elke maandelijkse afschrijving, anders dan
      // bij salons die in de app betalen.
      const salon = String(profile.business_name || "").trim().slice(0, 80) || null;
      return json(200, due.mode === "autopay"
        ? { state: "ready", mode: "autopay", salon, plan: due.plan, interval: "monthly", amount: due.amount, first_charge_date: due.firstChargeDate, methods: due.methods, last: returned ? lastState : null }
        : { state: "ready", mode: "pay", salon, plan: due.plan, interval: due.interval, amount: due.amount, last: returned ? lastState : null },
      origin);
    }

    // ── action "pay" ─────────────────────────────────────────────────────
    if (link.used_at || new Date(link.expires_at).getTime() <= now) return closed();

    // Kort slot op deze link: twee tikken (of twee tabbladen) tegelijk maken
    // niet twee checkouts. Het UPDATE ... RETURNING geeft de rij zoals hij NU
    // is; alles hieronder beslist op die verse rij, niet op wat we vóór het
    // slot lazen (een andere aanvraag kan net een betaling hebben gemaakt).
    const nowIso = new Date(now).toISOString();
    const lockUntil = new Date(now + LOCK_MS).toISOString();
    const { data: locked, error: lockErr } = await supabase.from("pay_links")
      .update({ locked_until: lockUntil })
      .eq("id", link.id)
      .or(`locked_until.is.null,locked_until.lt."${nowIso}"`)
      .select(LINK_COLS);
    if (lockErr) { console.error("pay-link: slot mislukt:", lockErr.message); return json(500, { error: "db_error" }, origin); }
    if (!locked?.length) return json(200, { state: "busy" }, origin);
    link = locked[0] as LinkRow;

    try {
      if (link.used_at || new Date(link.expires_at).getTime() <= now) return closed();

      let last: MolliePayment | null = null;
      if (link.mollie_payment_id) {
        last = await molliePayment(link.mollie_payment_id);
        // Niet weten hoe de vorige betaling ervoor staat = geen nieuwe maken.
        if (!last) return json(503, { error: "mollie_unavailable" }, origin);
        if (last.status === "paid") { await markUsed(link.id); return closed(); }
      }

      const { data: profileData, error: pErr } = await supabase.from("profiles").select(PROFILE_COLS).eq("id", link.owner_id).maybeSingle();
      const profile = profileData as Profile | null;
      if (pErr) { console.error("pay-link: profiel lezen mislukt:", pErr.message); return json(500, { error: "db_error" }, origin); }
      if (!profile) return closed();
      const due = dueFor(profile, link, now);
      if (!due) return closed();

      let method = "";
      if (due.mode === "autopay") {
        method = String(body?.method || "");
        if (!due.methods.includes(method)) return json(400, { error: "invalid_method" }, origin);
      }
      const kind = expectedKind(due);
      const amount = expectedAmount(due, method);

      // Kan de vorige betaling via deze link nog lukken, dan NOOIT een tweede:
      //  - nog open met een checkout voor precies dit bedrag (en deze methode):
      //    die checkout opnieuw openen;
      //  - anders (pending/authorized, bijv. een kaart of overschrijving die nog
      //    verwerkt wordt, of open voor een andere methode): wachten.
      if (last && stateOf(last) === "open") {
        const href = last.status === "open" ? last._links?.checkout?.href : "";
        const same = String(last.metadata?.kind || "") === kind
          && String(last.amount?.value || "") === amount.toFixed(2)
          && (due.mode !== "autopay" || String(last.metadata?.method || "") === method);
        if (href && same) return json(200, { state: "checkout", checkout_url: href, return_id: link.id }, origin);
        return json(200, { state: "processing", kind: kindOf(last) }, origin);
      }

      if ((link.payments_created || 0) >= MAX_PAYMENTS_PER_LINK) return json(200, { state: "limit" }, origin);

      // Mollie-klant: bestaande, anders aanmaken (zoals create-subscription).
      let customerId = String(profile.mollie_customer_id || "");
      if (!customerId) {
        const cRes = await mollieFetch("/customers", {
          method: "POST",
          body: JSON.stringify({
            name: profile.business_name || "Vellu Customer",
            ...(profile.email ? { email: profile.email } : {}),
            metadata: { owner_id: profile.id },
          }),
        });
        if (!cRes.ok || !cRes.data || typeof cRes.data !== "object") {
          console.error("pay-link: Mollie-klant aanmaken mislukt:", cRes.status);
          return json(502, { error: "mollie_customer_failed" }, origin);
        }
        customerId = (cRes.data as { id: string }).id;
        // Alleen invullen als er intussen niet al een klant staat.
        await supabase.from("profiles").update({ mollie_customer_id: customerId }).eq("id", profile.id).is("mollie_customer_id", null);
        const { data: again } = await supabase.from("profiles").select("mollie_customer_id").eq("id", profile.id).maybeSingle();
        if (again?.mollie_customer_id) customerId = String(again.mollie_customer_id);
      }

      // Terug van Mollie naar /pay/<link-id> (NIET het token, zie "status").
      // De pagina zoekt het token dan in sessionStorage van hetzelfde tabblad.
      const lang = ["nl", "en", "es"].includes(String(body?.lang)) ? String(body?.lang) : "";
      const pageOrigin = origin && ALLOWED_ORIGINS.includes(origin) ? origin : "https://www.vellu.cc";
      const redirectUrl = `${pageOrigin}/pay/${link.id}${lang ? `?l=${lang}` : ""}`;
      const webhookUrl = `${SUPABASE_URL}/functions/v1/mollie-webhook`;
      const planLabel = due.plan === "professional" ? "Professional" : "Starter";

      let paymentBody: Record<string, unknown>;
      if (due.mode === "autopay") {
        // Letterlijk het pad "trial_autopay" van create-subscription.
        const dutch = profile.salon_lang ? profile.salon_lang === "nl"
          : DUTCH_COUNTRIES.has(String(profile.country_code || "NL").toUpperCase());
        paymentBody = {
          amount: { currency: "EUR", value: amount.toFixed(2) },
          customerId,
          sequenceType: "first",
          method,
          description: dutch ? `Vellu ${planLabel}: automatisch betalen na proef` : `Vellu ${planLabel}: automatic payment after trial`,
          redirectUrl,
          webhookUrl,
          metadata: { owner_id: profile.id, plan: due.plan, billing_interval: "monthly", kind, method, via: "pay_link" },
        };
      } else {
        // Letterlijk het gewone pad van create-subscription: maandelijks een
        // machtiging (iDEAL/creditcard), jaarlijks een eenmalige betaling met
        // elke methode.
        const isYearly = due.interval === "yearly";
        paymentBody = {
          amount: { currency: "EUR", value: amount.toFixed(2) },
          customerId,
          sequenceType: isYearly ? "oneoff" : "first",
          description: `Vellu ${planLabel} (${due.interval}) — ${isYearly ? "yearly payment" : "first payment"}`,
          redirectUrl,
          webhookUrl,
          metadata: { owner_id: profile.id, plan: due.plan, billing_interval: due.interval, kind, via: "pay_link" },
        };
        if (!isYearly) paymentBody.method = ["ideal", "creditcard"];
      }

      const pRes = await mollieFetch("/payments", { method: "POST", body: JSON.stringify(paymentBody) });
      if (!pRes.ok || !pRes.data || typeof pRes.data !== "object") {
        console.error("pay-link: Mollie-betaling aanmaken mislukt:", pRes.status);
        return json(502, { error: "mollie_payment_failed" }, origin);
      }
      const payment = pRes.data as MolliePayment;
      const checkoutUrl = payment._links?.checkout?.href || "";

      await supabase.from("pay_links")
        .update({ mollie_payment_id: payment.id, payments_created: (link.payments_created || 0) + 1 })
        .eq("id", link.id);
      // Zelfde gebeurtenis als create-subscription: check-pending-payments en
      // de terugkeer in de app (last_payment_status) zien deze betaling ook.
      await supabase.from("payment_events").insert({
        owner_id: profile.id,
        mollie_payment_id: payment.id,
        mollie_customer_id: customerId,
        event_type: "first_payment.created",
        status: "pending",
        amount_eur: amount,
        description: String(paymentBody.description),
        raw_payload: payment as unknown as Record<string, unknown>,
      });
      if (!checkoutUrl) return json(502, { error: "mollie_no_checkout" }, origin);
      return json(200, { state: "checkout", checkout_url: checkoutUrl, return_id: link.id }, origin);
    } finally {
      // Alleen ons eigen slot vrijgeven (liep dit langer dan LOCK_MS, dan kan
      // een andere aanvraag het intussen hebben).
      await supabase.from("pay_links").update({ locked_until: null }).eq("id", link.id).eq("locked_until", lockUntil);
    }
  } catch (e) {
    console.error("pay-link: fout:", e instanceof Error ? e.message : String(e));
    return json(500, { error: "internal" }, origin);
  }
});
