// create-staff-account
// verify_jwt:false because Supabase's gateway rejects ES256 user tokens.
// Custom auth happens inside: validate Bearer via Supabase Auth API + check
// that the caller actually owns the profile they're attaching staff to.
//
// Rate limited at 5 requests/min per IP — creating auth users + sending
// emails is expensive, so we don't want a runaway script (or attacker)
// burning quota.
//
// REPO-SYNC 2026-08-22: dit bestand is gelijkgetrokken met de DEPLOYDE v17
// (21-04-2026). De repo-kopie was blijven steken op de versie van 16-04 —
// zonder rate limit, zonder JWT-controle, zonder naam-fallback — en had bij
// een herdeploy die beveiliging stilletjes weggehaald. Zie memory
// "edge_function_source_drift": altijd eerst get_edge_function vergelijken.
//
// 05-10-2026, twee acties:
//  - body { action: "invite", staff_id, lang }: mailt het teamlid een
//    uitnodigingslink (https://vellu.cc/owner?invite=<token>, 7 dagen geldig).
//    In de database staat alleen de sha256 van het token; claim_staff_invite
//    koppelt het account dat die link opent. Zo bewijst het teamlid dat ze de
//    mailbox heeft; koppelen op alleen een gelijk e-mailadres bestaat niet meer.
//    Hooguit INVITES_PER_DAY uitnodigingen per salon per dag (429 too_many_invites).
//  - zonder action (knop "Uitnodigen" bij "Maak een login aan"): de eigenaar
//    maakt zelf een login met wachtwoord. Vereist nu staff_id, controleert de
//    rij VOOR het aanmaken, en ruimt het account weer op als koppelen mislukt.
//    user_metadata.staff_invite = true laat handle_new_user geen eigen
//    salonprofiel voor dit account aanmaken.
//
// 30-12-2026, een teamlid dat AL een login heeft. Een ander adres in het
// teamformulier veranderde alleen de teamrij, niet de login: "Wachtwoord
// vergeten?" op het nieuwe adres gaf niets, en opnieuw uitnodigen kon niet.
//  - { action: "change_login", staff_id, email }: ze logt voortaan in met dit
//    adres (login en teamrij samen).
//  - { action: "resend_login", staff_id, to? }: mail haar een nieuwe link.
// Is de login nog NOOIT gebruikt, dan halen we hem weg (kind "unlinked") en gaat
// de app verder met de gewone uitnodiging hierboven: ze kiest zelf een wachtwoord.
// Is hij wel gebruikt, dan blijft het account: zelfde wachtwoord, ze blijft
// ingelogd. Zie loginActie.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || SERVICE_KEY;

const AO = [
  "https://vellu.cc",
  "https://www.vellu.cc",
  "https://vellu.io",
  "https://www.vellu.io",
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:5175",
  "http://localhost:5176",
];

function corsHeaders(origin: string | null) {
  const a = origin && AO.includes(origin) ? origin : "https://vellu.cc";
  return {
    "Access-Control-Allow-Origin": a,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

const RATE_LIMIT = new Map<string, { count: number; resetAt: number }>();
const RATE_WINDOW_MS = 60000;
// Was 5. Een teamlid met een nooit gebruikte login kost twee aanroepen (login weg,
// dan uitnodigen), en een salon loopt soms haar hele team na. De echte rem is de
// inlogcontrole en de dagteller (INVITES_PER_DAY).
const RATE_MAX = 30;
function rateLimit(ip: string) {
  const now = Date.now();
  const e = RATE_LIMIT.get(ip);
  if (!e || e.resetAt < now) { RATE_LIMIT.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS }); return true; }
  if (e.count >= RATE_MAX) return false;
  e.count++;
  return true;
}

// IP van de bezoeker zoals het platform het doorgeeft. Niet de rechtse hop uit
// X-Forwarded-For raden: dan kan iedereen in dezelfde emmer belanden.
function clientIp(req: Request): string {
  const h = req.headers;
  const ip = (h.get("cf-connecting-ip") || h.get("x-real-ip") || (h.get("x-forwarded-for") || "").split(",")[0] || "").trim();
  return ip ? ip.slice(0, 64) : "unknown";
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const norm = (s: unknown) => String(s ?? "").trim().toLowerCase();
// Foutteksten van Auth zonder iets dat op een e-mailadres of id lijkt.
const scrub = (s: unknown) => String(s ?? "")
  .replace(/[^\s@"'<>]+@[^\s@"'<>]+/g, "[email]")
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "[id]")
  .slice(0, 160);

const INVITE_DAYS = 7;
// Uitnodigingsmails per salon per (UTC-)dag, geteld in de database
// (bump_staff_invite_usage). Ruim genoeg voor een heel team plus opnieuw mailen.
const INVITES_PER_DAY = 20;

async function verifyUserToken(tok: string): Promise<string | null> {
  if (!tok) return null;
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { "Authorization": `Bearer ${tok}`, "apikey": ANON_KEY },
    });
    if (!r.ok) return null;
    const u = await r.json();
    return u?.id || null;
  } catch { return null; }
}

// Hoort dit account (ook) bij iets anders dan de teamrij `rijId`? Een uitnodiging
// kan ook geopend zijn door iemand met een eigen salon, door een teamlid van een
// andere salon of door een beheerder van Vellu.
// Een leeg profiel telt niet als salon: dat krijgt een stylist die zich eerst gewoon
// aanmeldde. Een salon in proef of met een abonnement wel, ook zonder diensten.
// null = een opzoeking mislukte: dan niets doen.
async function accountElders(supabase: any, id: string, rijId: string): Promise<{ profiel: boolean; elders: boolean } | null> {
  const r = await Promise.all([
    supabase.from("profiles").select("id, plan, trial_used, mollie_customer_id").eq("id", id).maybeSingle(),
    supabase.from("app_admins").select("user_id").eq("user_id", id).maybeSingle(),
    supabase.from("staff_members").select("id").eq("user_id", id).neq("id", rijId).limit(1),
    supabase.from("services").select("id").eq("owner_id", id).limit(1),
    supabase.from("appointments").select("id").eq("owner_id", id).limit(1),
  ]);
  if (r.some((x: any) => x.error)) return null;
  const [prof, beheer, team, diensten, afspraken] = r.map((x: any) => x.data);
  return {
    profiel: !!prof,
    elders: !!beheer || !!prof?.plan || !!prof?.trial_used || !!prof?.mollie_customer_id
      || [team, diensten, afspraken].some((x: any) => (x || []).length > 0),
  };
}

// Teamlid met een login: ander adres, of een nieuwe link (zie bovenaan).
// Antwoord bij succes: { success, kind, email }
//   unlinked  = nooit gebruikte login weggehaald; de app nodigt haar gewoon uit
//   changed   = zelfde account, ander adres
//   same      = dit was al haar login-adres
//   contact   = het account is niet van deze salon (eigen salon, ander team,
//               beheerder): alleen het adres in de teamrij is aangepast
//   link_sent = link om een wachtwoord te kiezen verstuurd (email null: niet
//               zeggen waarheen, zie contact)
async function loginActie(supabase: any, callerId: string, body: any): Promise<[number, Record<string, unknown>]> {
  const wijzig = body.action === "change_login";
  if (!body.staff_id) return [400, { error: "missing_fields" }];
  const { data: row, error: rowErr } = await supabase.from("staff_members")
    .select("id, owner_id, email, user_id, active").eq("id", body.staff_id).maybeSingle();
  if (rowErr) return [500, { error: "lookup_failed" }];
  if (!row || row.owner_id !== callerId) return [403, { error: "forbidden" }];
  // Intussen losgekoppeld (ander apparaat): de app doet dan een gewone uitnodiging.
  if (!row.user_id) return [409, { error: "not_linked" }];
  // Haar eigen login wijzigt de eigenaar bij Instellingen, Account.
  if (row.user_id === callerId) return [400, { error: "own_row" }];
  // Inactief = geen toegang, dus ook geen link.
  if (!wijzig && row.active === false) return [400, { error: "not_invitable" }];
  const uid = row.user_id, rijMail = norm(row.email);
  const nieuw = wijzig ? norm(body.email) : "";
  if (wijzig && (nieuw.length > 254 || !EMAIL_RE.test(nieuw))) return [400, { error: "invalid_email" }];
  const zetRij = (wat: Record<string, unknown>) => supabase.from("staff_members").update(wat)
    .eq("id", row.id).eq("owner_id", callerId).eq("user_id", uid).select("id").maybeSingle();

  // Lukt een van deze vragen niet, dan niets doen: liever een foutmelding dan
  // aan de verkeerde login zitten.
  const [u, salon, van] = await Promise.all([
    supabase.auth.admin.getUserById(uid),
    supabase.from("profiles").select("plan, account_type").eq("id", callerId).maybeSingle(),
    accountElders(supabase, uid, row.id),
  ]);
  const weg = !!u.error && (u.error.status === 404 || u.error.code === "user_not_found");
  if ((u.error && !weg) || salon.error || !salon.data || !van) return [500, { error: "lookup_failed" }];
  // Het account bestaat niet meer: loskoppelen, dan kan ze weer uitgenodigd worden.
  if (weg || !u.data?.user) {
    const { error } = await zetRij({ user_id: null });
    return error ? [500, { error: "save_failed" }] : [409, { error: "not_linked" }];
  }
  const acc = u.data.user, login = norm(acc.email);

  // Hoort het account ook ergens anders bij, dan mag deze eigenaar het login-adres
  // niet verzetten: met een link naar het nieuwe adres kwam ze in dat andere account.
  if (wijzig && van.elders) {
    const { error } = await zetRij({ email: nieuw });
    return error ? [500, { error: "save_failed" }] : [200, { success: true, kind: "contact", email: nieuw }];
  }
  // Alleen de teamrij liep uit de pas: niets aan de login veranderen.
  if (wijzig && nieuw === login) {
    const { error } = await zetRij({ email: nieuw });
    return error ? [500, { error: "save_failed" }] : [200, { success: true, kind: "same", email: nieuw }];
  }

  // Nog nooit gebruikt, en voor een team gemaakt: weg ermee, dan kan ze gewoon
  // worden uitgenodigd. Alleen als de app haar daarna ook echt kan uitnodigen
  // (Professional, teamsalon, actief), anders zou ze zonder login zitten.
  if (!acc.last_sign_in_at && acc.user_metadata?.staff_invite === true && !van.profiel && !van.elders
    && salon.data.plan !== "starter" && salon.data.account_type === "team" && row.active !== false) {
    const doel = nieuw || rijMail || login;
    // Eerst kijken of die uitnodiging straks ook kan, anders is ze haar login kwijt
    // en krijgt ze niets: het adres hoort al bij een collega, een andere salon of de
    // eigenaar zelf, of er zijn vandaag al te veel uitnodigingen verstuurd.
    const [{ data: ander, error: anderErr }, { data: teller, error: tellerErr }] = await Promise.all([
      supabase.rpc("login_id_by_email", { p_email: doel }),
      supabase.from("staff_invite_usage").select("count").eq("owner_id", callerId)
        .eq("day", new Date().toISOString().slice(0, 10)).maybeSingle(),
    ]);
    const vanAnder = ander && ander !== uid ? await accountElders(supabase, ander, row.id) : { elders: false };
    if (anderErr || tellerErr || !vanAnder) return [500, { error: "lookup_failed" }];
    if (ander === callerId || vanAnder.elders) return [409, { error: "email_taken" }];
    if (Number(teller?.count || 0) >= INVITES_PER_DAY) return [429, { error: "too_many_invites" }];
    const { data: los, error: losErr } = await zetRij({ user_id: null, email: doel });
    if (losErr || !los) { console.error("staff unlink failed:", scrub(losErr?.message)); return [500, { error: "change_failed" }]; }
    // Logde ze net op dit moment voor het eerst in, of lukt verwijderen niet: terug.
    const { data: nu, error: nuErr } = await supabase.auth.admin.getUserById(uid);
    const stop = nuErr || !nu?.user || nu.user.last_sign_in_at || (await supabase.auth.admin.deleteUser(uid)).error;
    if (stop) {
      console.error("unused staff login not removed:", scrub((stop as any)?.message || "in use"));
      const { error } = await supabase.from("staff_members").update({ user_id: uid, email: row.email })
        .eq("id", row.id).is("user_id", null);
      if (error) console.error("staff relink failed:", scrub(error.message));
      return [500, { error: "change_failed" }];
    }
    return [200, { success: true, kind: "unlinked", email: doel }];
  }

  // Staat er in de teamrij een ander adres dan waarmee ze inlogt, dan kiest de
  // eigenaar waar de link heen gaat. Nooit stil haar login verzetten, en nooit
  // stil mailen naar een adres dat ze niet op haar scherm heeft.
  const anders = !wijzig && !van.elders && !!rijMail && rijMail !== login;
  if (anders && body.to !== "row" && body.to !== "login") return [409, { error: "other_address", login }];
  const doel = wijzig ? nieuw : anders && body.to === "row" ? rijMail : login;
  if (!EMAIL_RE.test(doel)) return [400, { error: "invalid_email" }];

  // Zelfde dagteller als de uitnodigingen.
  const { data: vandaag, error: capErr } = await supabase.rpc("bump_staff_invite_usage", { p_owner_id: callerId });
  if (capErr) { console.error("staff invite counter error:", capErr); return [500, { error: "change_failed" }]; }
  if (Number(vandaag) > INVITES_PER_DAY) return [429, { error: "too_many_invites" }];

  if (doel !== login) {
    // Auth zelf zegt bij een bezet adres alleen "Error updating user" (500), dus
    // eerst zelf kijken.
    const { data: bezet, error: bezetErr } = await supabase.rpc("login_id_by_email", { p_email: doel });
    if (bezetErr) { console.error("login_id_by_email failed:", scrub(bezetErr.message)); return [500, { error: "lookup_failed" }]; }
    if (bezet && bezet !== uid) return [409, { error: "email_taken" }];
    const { error } = await supabase.auth.admin.updateUserById(uid, { email: doel, email_confirm: true });
    if (error) {
      console.error("staff login change failed:", (error as any).status ?? "", scrub(error.message));
      // Auth keurt een adres strenger dan EMAIL_RE ("naam@salon.nl;").
      return (error as any).status === 400 ? [400, { error: "invalid_email" }] : [500, { error: "change_failed" }];
    }
    const { data: ok, error: rijErr } = await zetRij({ email: doel });
    if (rijErr || !ok) {
      console.error("staff row e-mail failed:", scrub(rijErr?.message));
      const { error: terug } = await supabase.auth.admin.updateUserById(uid, { email: login, email_confirm: true });
      if (terug) console.error("staff login rollback failed:", scrub(terug.message));
      return [500, { error: "save_failed" }];
    }
  }
  if (wijzig) return [200, { success: true, kind: "changed", email: doel }];

  // Dezelfde mail als "Wachtwoord vergeten?" (implicit flow, zie request-password-reset).
  const pub = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, flowType: "implicit" } });
  const { error: mailErr } = await pub.auth.resetPasswordForEmail(doel, { redirectTo: "https://www.vellu.cc/owner" });
  if (mailErr) {
    console.error("staff login link failed:", (mailErr as any).status ?? "", scrub((mailErr as any).code));
    // Haar login-adres kan al wel veranderd zijn: dat moet de eigenaar weten.
    const erbij = doel !== login ? { changed: true, email: doel } : {};
    return (mailErr as any).status === 429 ? [429, { error: "too_soon", ...erbij }] : [502, { error: "mail_failed", ...erbij }];
  }
  return [200, { success: true, kind: "link_sent", email: van.elders ? null : doel, changed: doel !== login }];
}

serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return new Response("method not allowed", { status: 405, headers: corsHeaders(origin) });

  const jh = { ...corsHeaders(origin), "Content-Type": "application/json" };

  const ip = clientIp(req);
  if (!rateLimit(ip)) return new Response(JSON.stringify({ error: "rate_limited" }), { status: 429, headers: jh });
  const reply = (status: number, obj: Record<string, unknown>) =>
    new Response(JSON.stringify(obj), { status, headers: jh });

  try {
    const authHeader = req.headers.get("authorization") || "";
    const tok = authHeader.replace(/^Bearer\s+/i, "");
    const callerId = await verifyUserToken(tok);
    if (!callerId) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: jh });

    const body = await req.json();
    const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

    // ── Teamlid dat al een login heeft (30-12-2026) ─────────────────────
    if (body?.action === "change_login" || body?.action === "resend_login") {
      return reply(...await loginActie(supabase, callerId, body));
    }

    // ── Uitnodiging per mail (R-02) ─────────────────────────────────────
    if (body?.action === "invite") {
      const staffId = body.staff_id;
      const lang = ["nl", "en", "es"].includes(body.lang) ? body.lang : "nl";
      if (!staffId) return reply(400, { error: "missing_fields" });
      const { data: row, error: rowErr } = await supabase.from("staff_members")
        .select("id, owner_id, name, email, user_id, active")
        .eq("id", staffId)
        .maybeSingle();
      if (rowErr) return reply(500, { error: "lookup_failed" });
      if (!row || row.owner_id !== callerId) return reply(403, { error: "forbidden" });
      // Eigen login per medewerker is Professional (12-11-2026), ook via de
      // uitnodiging; zelfde regel als "Login aanmaken" hieronder. Bestaande
      // logins blijven werken: dit raakt alleen nieuwe uitnodigingen.
      const { data: inviter } = await supabase.from("profiles").select("plan").eq("id", callerId).maybeSingle();
      if (inviter?.plan === "starter") return reply(403, { error: "plan_required" });
      const inviteEmail = String(row.email || "").trim().toLowerCase();
      // Een inactief teamlid krijgt geen uitnodiging: inactief = geen toegang.
      if (!inviteEmail || row.user_id || row.active === false) return reply(400, { error: "not_invitable" });

      // Daglimiet per salon: elke uitnodiging is een Vellu-mail met de salonnaam
      // erin, naar een adres dat de eigenaar zelf invult.
      const { data: sentToday, error: capErr } = await supabase.rpc("bump_staff_invite_usage", { p_owner_id: callerId });
      if (capErr) {
        console.error("staff invite counter error:", capErr);
        return reply(500, { error: "invite_failed" });
      }
      if (Number(sentToday) > INVITES_PER_DAY) return reply(429, { error: "too_many_invites" });

      // 32 willekeurige bytes als hex; in de database alleen de sha256 ervan.
      const token = Array.from(crypto.getRandomValues(new Uint8Array(32)))
        .map((b) => b.toString(16).padStart(2, "0")).join("");
      const { data: saved, error: saveErr } = await supabase.from("staff_members")
        .update({
          invite_token_hash: await sha256Hex(token),
          invite_expires_at: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000).toISOString(),
        })
        .eq("id", row.id)
        .eq("owner_id", callerId)
        .is("user_id", null)
        .select("id")
        .maybeSingle();
      if (saveErr || !saved) {
        console.error("staff invite token save failed:", saveErr);
        return reply(500, { error: "invite_failed" });
      }

      const { data: prof } = await supabase.from("profiles")
        .select("business_name, logo_url, accent_color, salon_email, email")
        .eq("id", callerId)
        .maybeSingle();
      let mailOk = false;
      try {
        const r = await fetch(`${SUPABASE_URL}/functions/v1/send-emails`, {
          method: "POST",
          headers: { "x-internal-secret": SERVICE_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "staff_invite",
            booking: {
              client_email: inviteEmail,
              staff_name: row.name,
              salon_name: prof?.business_name || "",
              salon_logo: prof?.logo_url || null,
              salon_accent: prof?.accent_color || null,
              salon_email: prof?.salon_email || prof?.email || null,
              invite_url: `https://vellu.cc/owner?invite=${token}`,
              lang,
            },
          }),
        });
        mailOk = r.ok;
        if (!r.ok) console.error("staff_invite mail failed:", r.status, await r.text().catch(() => ""));
      } catch (e) { console.error("staff_invite mail error:", e); }
      return mailOk ? reply(200, { success: true }) : reply(502, { error: "mail_failed" });
    }

    // ── Login met wachtwoord, aangemaakt door de eigenaar ────────────────
    const { staff_id, email, password, owner_id } = body || {};
    if (!email || !owner_id || !staff_id) return new Response(JSON.stringify({ error: "missing_fields" }), { status: 400, headers: jh });
    if (callerId !== owner_id) return new Response(JSON.stringify({ error: "forbidden" }), { status: 403, headers: jh });

    // De rij moet van deze salon zijn en nog geen login hebben, VOORDAT er een
    // account komt. Tot 05-10-2026 werd het account eerst aangemaakt en bleef
    // het bij een verkeerde staff_id als wees achter (e-mailadres "bezet").
    const { data: staffRow, error: staffErr } = await supabase.from("staff_members")
      .select("id, user_id, active")
      .eq("id", staff_id)
      .eq("owner_id", owner_id)
      .maybeSingle();
    if (staffErr) return reply(500, { error: "lookup_failed" });
    if (!staffRow) return reply(403, { error: "forbidden" });
    if (staffRow.user_id) return reply(409, { error: "already_linked" });
    // Geen login voor een inactief teamlid (zelfde regel als de uitnodiging).
    if (staffRow.active === false) return reply(400, { error: "not_invitable" });
    // Professional-functie; de app toont dit blok niet aan Starter-salons.
    const { data: ownerProfile } = await supabase.from("profiles").select("plan").eq("id", owner_id).maybeSingle();
    if (ownerProfile?.plan === "starter") return reply(403, { error: "plan_required" });

    const cleanEmail = String(email).toLowerCase().trim();
    const userPassword = password || Array.from(crypto.getRandomValues(new Uint8Array(16)))
      .map((b) => b.toString(16).padStart(2, "0")).join("");

    const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
      email: cleanEmail,
      password: userPassword,
      email_confirm: true,
      // handle_new_user maakt voor dit account geen eigen salonprofiel aan.
      user_metadata: { staff_invite: true },
    });

    if (authError) {
      // Bestaand adres: GoTrue geeft code "email_exists" (422); oudere versies
      // alleen de tekst "already been registered".
      const authCode = (authError as any).code;
      const authMsg = authError.message || "";
      if (authCode === "email_exists"
        || ((authError as any).status === 422 && /already/i.test(authMsg))
        || authMsg.includes("already been registered")) {
        return new Response(JSON.stringify({ error: "email_taken" }), { status: 409, headers: jh });
      }
      return new Response(JSON.stringify({ error: authError.message }), { status: 500, headers: jh });
    }

    const userId = authUser.user.id;
    const { data: linked, error: linkErr } = await supabase.from("staff_members")
      .update({ user_id: userId, email: cleanEmail, invite_token_hash: null, invite_expires_at: null })
      .eq("id", staff_id)
      .eq("owner_id", owner_id)
      .is("user_id", null)
      .select("id")
      .maybeSingle();
    if (linkErr || !linked) {
      // Koppelen mislukt: het nieuwe account weer weghalen, anders blijft het
      // e-mailadres bezet door een account zonder salon.
      console.error("staff link failed, removing new auth user:", userId, linkErr);
      const { error: delErr } = await supabase.auth.admin.deleteUser(userId);
      if (delErr) console.error("orphan auth user cleanup failed:", userId, delErr);
      return reply(500, { error: linkErr?.message || "link_failed" });
    }

    return new Response(JSON.stringify({ success: true, user_id: userId }), { headers: jh });
  } catch (err) {
    return new Response(JSON.stringify({ error: "internal_error" }), { status: 500, headers: jh });
  }
});
