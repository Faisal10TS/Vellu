// supabase/functions/request-password-reset/index.ts
//
// "Wachtwoord vergeten?" op vellu.cc/owner (08-12-2026). Waarom deze functie:
// een salon meldde zich aan als get.salon@gmail.com en typte bij "Wachtwoord
// vergeten?" getsalon@gmail.com. Gmail bezorgt die twee in dezelfde inbox
// (puntjes tellen niet, +label en googlemail.com ook niet), maar Supabase Auth
// zoekt het adres exact op. Er bestond dus geen account voor wat ze typte, Auth
// antwoordde toch 200 (zodat niet te raden valt wie een account heeft), er kwam
// geen mail en het scherm zei "Reset link verstuurd".
//
// Wat deze functie doet:
//  1. Bestaat het getypte adres exact, dan gaat de herstelmail daarheen, net als
//     vroeger. Bestaat het niet, maar heeft precies één account dezelfde
//     Gmail-vorm (RPC reset_target_for_email, alleen voor de service role), dan
//     gaat de mail naar het OPGESLAGEN adres van dat account. De mail zelf noemt
//     dat adres, zodat de salon ziet waarmee ze inlogt.
//  2. HET ANTWOORD VERRAADT NIETS. Wel of geen account, wel of geen variant:
//     altijd dezelfde 200 { ok: true }, en meteen: het opzoeken en de aanvraag
//     bij Auth lopen op de achtergrond (EdgeRuntime.waitUntil), zodat ook de
//     responstijd niets zegt. Alleen een ongeldig adres (400) en de limieten
//     (429) wijken af, en die hangen niet af van een account.
//  3. LIMIETEN: per IP 5 aanvragen per minuut, per adres één per minuut (ook
//     als er geen account bij hoort, dus ook dat zegt niets).
//  4. LOGS: alleen of het een variant was en of Auth het aannam (status/code).
//     Nooit een e-mailadres of account-id.
//
// Auth: bezoeker zonder sessie, dus verify_jwt = false (zie config.toml).
// De frontend (requestPasswordReset in src/supabase.js) valt bij een netwerk-
// of 5xx-fout terug op de gewone resetPasswordForEmail met het exacte adres.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const ALLOWED_ORIGINS = [
  "https://vellu.cc", "https://www.vellu.cc", "https://vellu.io", "https://www.vellu.io",
  "http://localhost:5173", "http://localhost:5174", "http://localhost:5175", "http://localhost:5176",
];
const CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_SERVICE_KEY && SUPABASE_ANON_KEY);

// admin: service role, voor de RPC en getUserById. pub: anon key, voor de
// gewone herstelaanvraag (dezelfde mail en link als vanuit de browser). De
// browser gebruikt de implicit flow (#access_token=...&type=recovery in de
// link); die zetten we hier vast, anders kon een nieuwere supabase-js@2 met PKCE
// een link maken die de browser niet kan inwisselen.
const admin = CONFIGURED
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;
const pub = CONFIGURED
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, flowType: "implicit" } })
  : null;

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

// Waar de link in de herstelmail heen gaat. Alleen bekende adressen; al het
// andere (ook vellu.io) gaat naar het echte adres www.vellu.cc (sessies en de
// PWA horen bij www).
function redirectFor(origin: string | null): string {
  if (origin === "https://vellu.cc" || origin === "https://www.vellu.cc") return "https://www.vellu.cc/owner";
  if (origin && /^http:\/\/localhost:517[3-6]$/.test(origin)) return origin + "/owner";
  return "https://www.vellu.cc/owner";
}

// Limiet per IP (in het geheugen, per isolate), zoals request-review-link.
const IP_HITS: Map<string, { count: number; resetAt: number }> = new Map();
const IP_WINDOW_MS = 60_000;
const IP_MAX = 5;
function rateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = IP_HITS.get(ip);
  if (!entry || entry.resetAt < now) {
    IP_HITS.set(ip, { count: 1, resetAt: now + IP_WINDOW_MS });
    return true;
  }
  if (entry.count >= IP_MAX) return false;
  entry.count++;
  return true;
}
// IP: eerst de headers die de gateway zelf zet, pas daarna het eerste
// x-forwarded-for-veld (zelfde helper als request-review-link).
function clientIp(req: Request): string {
  const h = req.headers;
  const ip = h.get("cf-connecting-ip") || h.get("x-real-ip") || (h.get("x-forwarded-for") || "").split(",")[0];
  return (String(ip || "").trim() || "unknown").slice(0, 64);
}

// Limiet per adres: hetzelfde (genormaliseerde) adres hooguit één keer per
// minuut, of er nu een account bij hoort of niet.
const ADDR_LAST: Map<string, number> = new Map();
const ADDR_WINDOW_MS = 60_000;
function addressAllowed(email: string, now: number): boolean {
  const last = ADDR_LAST.get(email);
  if (last !== undefined && now - last < ADDR_WINDOW_MS) return false;
  ADDR_LAST.set(email, now);
  return true;
}

// Opruimen van beide limiet-tabellen, hooguit één keer per minuut.
const SWEEP_EVERY_MS = 60_000;
let lastSweep = 0;
function sweep(now: number) {
  if (now - lastSweep < SWEEP_EVERY_MS) return;
  lastSweep = now;
  for (const [ip, entry] of IP_HITS) if (entry.resetAt < now) IP_HITS.delete(ip);
  for (const [addr, at] of ADDR_LAST) if (now - at >= ADDR_WINDOW_MS) ADDR_LAST.delete(addr);
}

// Foutteksten gaan pas naar de log zonder iets dat op een e-mailadres of een
// id lijkt, en kort.
const scrub = (s: unknown) => String(s ?? "")
  .replace(/[^\s@"'<>]+@[^\s@"'<>]+/g, "[email]")
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "[id]")
  .slice(0, 160);

serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, origin);
  if (!CONFIGURED || !admin || !pub) return json(500, { error: "not_configured" }, origin);

  const now = Date.now();
  sweep(now);
  if (!rateLimit(clientIp(req))) return json(429, { error: "rate_limited" }, origin);

  let body: any = null;
  try { body = await req.json(); } catch { body = null; }
  const email = String(body?.email ?? "").trim().toLowerCase();
  // Lengte eerst: de regex loopt kwadratisch op een lange reeks puntjes, en dit
  // is een publieke functie.
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(400, { error: "invalid_email" }, origin);
  if (!addressAllowed(email, now)) return json(429, { error: "rate_limited" }, origin);

  // Vanaf hier is elk antwoord hetzelfde (regel 2), en het komt meteen. Zonder
  // EdgeRuntime.waitUntil (lokaal) wachten we gewoon.
  const redirectTo = redirectFor(origin);
  const taak = verwerk(email, redirectTo).catch((e) => console.error("password reset task failed:", scrub((e as any)?.message || e)));
  const rt = (globalThis as any).EdgeRuntime;
  if (rt && typeof rt.waitUntil === "function") rt.waitUntil(taak);
  else await taak;
  return json(200, { ok: true }, origin);
});

async function verwerk(email: string, redirectTo: string) {
  if (!admin || !pub) return;
  let target = email;
  let variant = false;

  // Alleen als het getypte adres zelf geen account heeft en precies één
  // account dezelfde Gmail-vorm heeft, geeft de RPC dat account-id terug.
  const { data: id, error } = await admin.rpc("reset_target_for_email", { p_email: email });
  if (error) {
    // Opzoeken mislukt: gewoon doorgaan met het exacte adres (zoals vroeger).
    console.error("reset_target_for_email failed:", scrub(error.code), scrub(error.message));
  } else if (typeof id === "string" && id) {
    const { data, error: uErr } = await admin.auth.admin.getUserById(id);
    if (uErr) console.error("getUserById failed:", (uErr as any)?.status ?? "", scrub((uErr as any)?.code));
    const e = data?.user?.email;
    if (e) { target = e; variant = true; }
  }

  const { error: rErr } = await pub.auth.resetPasswordForEmail(target, { redirectTo });
  if (rErr) {
    console.error("password reset request:", JSON.stringify({
      variant,
      ok: false,
      status: (rErr as any)?.status ?? null,
      code: scrub((rErr as any)?.code) || null,
    }));
  } else {
    console.log("password reset request:", JSON.stringify({ variant, ok: true }));
  }
}
