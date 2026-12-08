// supabase/functions/admin-password-reset/index.ts
//
// Supporthulp in vellu.cc/admin (08-12-2026). Een salon kan niet inloggen en
// zegt dat "Wachtwoord vergeten?" niets oplevert (Get Niq'd Up: ze typte haar
// Gmail-adres zonder puntje; Supabase Auth vergelijkt exact). De beheerder ziet
// in het salonpaneel het exacte login-adres (RPC admin_salon_logins) en kan met
// deze functie de gewone herstelmail van Supabase naar PRECIES dat adres sturen.
//
// POST { owner_id, expect_email } met een beheerders-JWT.
//  - owner_id: de salon (profiles.id = auth-user van de eigenaar). Een
//    e-mailadres in het verzoek wordt nooit gebruikt als bestemming: de mail
//    gaat altijd naar het adres dat auth.users voor dit account heeft.
//  - expect_email: het adres dat de beheerder in het bevestigvenster zag. Is
//    het login-adres intussen anders, dan gaat er niets weg (409 login_changed)
//    en ververst de pagina, zodat er nooit iets naar een ander adres gaat dan
//    wat er bevestigd is.
//
// Weigert: geen beheerder (401), de demosalon (400 demo, *.example bounced),
// een gedeactiveerde salon (409 deactivated: die login is geblokkeerd), een
// login die op een andere manier geblokkeerd is (409 banned), een account
// zonder login-adres (404 no_login).
//
// Versturen = dezelfde aanvraag als "Wachtwoord vergeten?" in de app (anon key,
// implicit flow, link naar www.vellu.cc/owner), dus dezelfde Team Vellu-mail.
// Auth staat één herstelmail per minuut per account toe: dan 429 too_soon.
// Daarna leest de functie recovery_sent_at opnieuw: is die niet bijgewerkt,
// dan heeft Auth niets verstuurd (502 not_sent) en zegt de pagina dat ook.
//
// LOGS: alleen de uitkomst (status/code), nooit een e-mailadres of account-id.
// Auth: verify_jwt=false (config.toml); de functie controleert zelf of de
// aanroeper in app_admins staat, zoals admin-salon.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const ALLOWED_ORIGINS = ["https://vellu.cc", "https://www.vellu.cc", "http://localhost:5173", "http://localhost:4173", "http://localhost:4175"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Salons loggen in op /owner; www is het echte adres (sessies en de PWA).
const REDIRECT_TO = "https://www.vellu.cc/owner";
const CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_SERVICE_KEY && SUPABASE_ANON_KEY);

// admin: service role (beheerderscheck, profiel, login-adres). pub: anon key,
// voor de gewone herstelaanvraag; implicit flow zoals de browser en
// request-password-reset (een PKCE-link kan de browser niet inwisselen).
const admin = CONFIGURED
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;
const pub = CONFIGURED
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, flowType: "implicit" } })
  : null;

function cors(origin: string | null) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : "https://vellu.cc";
  return { "Access-Control-Allow-Origin": allow, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
}
const json = (status: number, body: unknown, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json" } });

// Foutteksten zonder iets dat op een e-mailadres of id lijkt, en kort.
const scrub = (s: unknown) => String(s ?? "")
  .replace(/[^\s@"'<>]+@[^\s@"'<>]+/g, "[email]")
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "[id]")
  .slice(0, 160);
const norm = (s: unknown) => String(s ?? "").trim().toLowerCase();

// Ingelogde beheerder? Geeft het user-id terug, anders null (kopie uit admin-salon).
async function adminId(req: Request): Promise<string | null> {
  if (!admin) return null;
  const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt || jwt.length < 20) return null;
  const { data, error } = await admin.auth.getUser(jwt);
  if (error || !data?.user?.id) return null;
  const { data: adm } = await admin.from("app_admins").select("user_id").eq("user_id", data.user.id).maybeSingle();
  return adm ? data.user.id : null;
}

serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, origin);
  if (!CONFIGURED || !admin || !pub) return json(500, { error: "not_configured" }, origin);

  const me = await adminId(req);
  if (!me) return json(401, { error: "unauthorized" }, origin);

  let body: { owner_id?: string; expect_email?: string };
  try { body = (await req.json()) || {}; } catch { body = {}; }
  const ownerId = String(body.owner_id || "");
  if (!UUID_RE.test(ownerId)) return json(400, { error: "bad_owner_id" }, origin);
  if (ownerId === me) return json(400, { error: "cannot_target_self" }, origin);

  const { data: p, error: pErr } = await admin.from("profiles")
    .select("id, is_demo, deactivated_at").eq("id", ownerId).maybeSingle();
  if (pErr) return json(500, { error: "db_error", detail: scrub(pErr.message) }, origin);
  if (!p) return json(404, { error: "not_found" }, origin);
  if (p.is_demo) return json(400, { error: "demo" }, origin);
  if (p.deactivated_at) return json(409, { error: "deactivated" }, origin);

  const { data: u, error: uErr } = await admin.auth.admin.getUserById(ownerId);
  if (uErr && !/not.?found/i.test(String(uErr.message))) return json(500, { error: "db_error", detail: scrub(uErr.message) }, origin);
  const login = u?.user?.email || "";
  if (!login) return json(404, { error: "no_login" }, origin);
  // Geblokkeerde login (ook zonder deactiveren): de link zou niet werken.
  const bannedUntil = (u?.user as { banned_until?: string } | undefined)?.banned_until;
  if (bannedUntil && new Date(bannedUntil).getTime() > Date.now()) return json(409, { error: "banned" }, origin);
  // Alleen naar het adres dat de beheerder bevestigde.
  if (!norm(body.expect_email) || norm(body.expect_email) !== norm(login)) {
    return json(409, { error: "login_changed", login_email: login }, origin);
  }
  const before = u?.user?.recovery_sent_at || null;

  const { error: rErr } = await pub.auth.resetPasswordForEmail(login, { redirectTo: REDIRECT_TO });
  if (rErr) {
    const status = (rErr as { status?: number }).status ?? null;
    const code = scrub((rErr as { code?: string }).code) || null;
    console.error("admin-password-reset:", JSON.stringify({ ok: false, status, code }));
    if (status === 429) return json(429, { error: "too_soon" }, origin);
    return json(502, { error: "send_failed", status, code }, origin);
  }

  // Heeft Auth echt verstuurd? Dan staat recovery_sent_at nu later dan ervoor.
  const { data: u2 } = await admin.auth.admin.getUserById(ownerId);
  const after = u2?.user?.recovery_sent_at || null;
  const sent = !!after && (!before || new Date(after).getTime() > new Date(before).getTime());
  console.log("admin-password-reset:", JSON.stringify({ ok: sent, status: 200 }));
  if (!sent) return json(502, { error: "not_sent", recovery_sent_at: after }, origin);
  return json(200, { ok: true, sent_to: login, recovery_sent_at: after }, origin);
});
