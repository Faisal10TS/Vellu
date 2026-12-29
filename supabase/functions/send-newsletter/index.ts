// supabase/functions/send-newsletter/index.ts
//
// Lets a salon owner send a newsletter to their own clients.
//
// "Clients of this salon" = every distinct client_email that has an
// appointment with this owner, PLUS every imported / manually-added client
// (manual_clients) — so a salon that just imported its list can reach them
// even before they've booked. The recipient list is derived SERVER-SIDE from
// the owner's own data — the client never sends a recipient list, so an owner
// can only ever email their own clients.
//
// Each recipient gets an INDIVIDUAL email (no BCC) so client addresses are
// never exposed to each other. Sent in batches via Resend's batch endpoint.
//
// IN DELEN (27-12-2026, Tammy Taylor Bonaire met 1.944 adressen). Meer dan
// PART_SIZE ontvangers gaat niet meer in één keer weg. Resend kan het hele
// account pauzeren boven 4% bounces of 0,08% spamklachten, en dan liggen de
// bevestigingen en herinneringen van ALLE salons stil. Dus:
//   - de salon drukt één keer op versturen; het eerste deel gaat meteen;
//   - de rest gaat vanzelf, elke dag om 10:00 salontijd één deel (pg_cron
//     newsletter-parts-hourly, POST { action: "parts" } met x-cron-secret);
//   - vóór elk volgend deel tellen we bij Resend de bounces en klachten van
//     deze nieuwsbrief; te veel = gepauzeerd + mail aan de beheerder;
//   - domeinen zonder mailserver (gmail.con) slaan we vooraf over;
//   - wie hem heeft staat in newsletter_recipients, en elke groep van 100 gaat
//     met een vaste Idempotency-Key: na een storing nooit dubbel.
// Lijsten tot en met PART_SIZE gaan nog precies zoals eerst: in één keer.
//
// NIET AANGEKOMEN (29-12-2026). Elke nieuwsbrief, ook een kleine, staat in
// newsletter_campaigns. Tot FOLLOW_MS na het laatste deel kijkt de planner bij
// Resend na wat er met elke mail gebeurde (newsletter_recipients.delivery). De
// salon ziet die klanten met telefoonnummer (RPC newsletter_undelivered), de
// beheerder de aantallen (admin_newsletters).
//
// Na een pauze, in newsletter_campaigns: toch doorgaan = skip_check true en
// status 'sending'; stoppen = status 'stopped'.
//
// Auth: requires a valid Supabase JWT (the owner). Alleen action "parts" loopt
// op het cron-geheim.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { clientKit } from "../_shared/clientMail.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY")!;
const FROM_ADDRESS = "noreply@vellu.cc";
const CRON_SECRET = Deno.env.get("CRON_SECRET") || "";
const ADMIN = Deno.env.get("ADMIN_ALERT_EMAIL") || "mirahventures@vellu.cc";

const PART_SIZE = 500;          // ontvangers per dag
const CHUNK = 100;              // grens van Resends batch-adres
const PART_HOUR = 10;           // salontijd waarop een volgend deel gaat
const MAX_BOUNCE_RATE = 0.04;   // grens van Resend zelf
const MAX_COMPLAINTS = 2;       // 0,08% is bij deze aantallen al 2 klachten
const CLAIM_MS = 10 * 60_000;
const KEY_VALID_MS = 23 * 3600_000;   // Idempotency-Key leeft 24 uur
const CHECK_GIVE_UP_MS = 3 * 3600_000;
const FOLLOW_MS = 4 * 864e5;          // zo lang na het laatste deel nog nakijken
const FOLLOW_EVERY_MS = 5.5 * 3600_000; // en hoe vaak (een volle mailbox meldt zich pas na uren)

const ALLOWED_ORIGINS = [
  "https://vellu.cc",
  "https://www.vellu.cc",
  "https://vellu.io",
  "https://www.vellu.io",
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:5175",
  "http://localhost:5176",
];

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

function corsHeaders(origin: string | null) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : "https://vellu.cc";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(status: number, body: unknown, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json" },
  });
}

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

// Alle rijen, niet de eerste 1000 (E2-03). PostgREST geeft per verzoek hooguit
// 1000 rijen; Tammy Taylor Bonaire heeft er bijna 2000 in manual_clients, dus
// "Alle klanten" bereikte de helft en de teller zei 1000. Pagina voor pagina
// met een vaste volgorde, zoals fetchAllRows in de app. build() levert elke
// keer een NIEUWE query met een .order().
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

// Afmeldtoken: 32 willekeurige bytes, hex. Geen e-mailadres in de link.
function newToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}
const UNSUB_URL = (token: string) => `https://vellu.cc/api/unsubscribe?t=${token}`;

// Afmeldingen van deze salon: e-mail (kleine letters) → token + afgemeld-sinds.
async function loadOptOuts(ownerId: string) {
  const { data, error } = await fetchAll(() => supabase
    .from("newsletter_opt_outs")
    .select("email, token, opted_out_at")
    .eq("owner_id", ownerId)
    .order("token"));
  const map = new Map<string, { token: string; opted_out_at: string | null }>();
  for (const r of data || []) {
    const em = String(r.email || "").trim().toLowerCase();
    if (em) map.set(em, { token: String(r.token), opted_out_at: r.opted_out_at || null });
  }
  return { map, error };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── Tijdzone van de salon (zelfde regel als tzFor in de andere functies) ──
const TZ_BY_COUNTRY: Record<string, string> = {
  NL: "Europe/Amsterdam", BE: "Europe/Brussels", GB: "Europe/London",
  AW: "America/Curacao", CW: "America/Curacao", BQ: "America/Curacao", SX: "America/Curacao",
  US: "America/New_York",
};
const SALON_TZS: Record<string, string[]> = {
  US: ["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu"],
};
const tzFor = (code?: string | null, tz?: string | null) => {
  const cc = String(code || "").toUpperCase();
  if (tz && (SALON_TZS[cc] || []).includes(tz)) return tz;
  return TZ_BY_COUNTRY[cc] || "Europe/Amsterdam";
};
function tzOffsetMs(at: Date, tz: string) {
  const p: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at)) p[part.type] = part.value;
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(at.getTime() / 1000) * 1000;
}
const localDay = (at: Date, tz: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
// Morgen om PART_HOUR in de zone van de salon.
function nextPartAt(tz: string, now = new Date()): string {
  const naive = Date.parse(`${addDays(localDay(now, tz), 1)}T${String(PART_HOUR).padStart(2, "0")}:00:00Z`);
  return new Date(naive - tzOffsetMs(new Date(naive - tzOffsetMs(new Date(naive), tz)), tz)).toISOString();
}

// ── Opmaak van één nieuwsbrief ────────────────────────────────────────────
// Opbouw sinds 08-12-2026 (_shared/clientMail.ts), zoals de andere
// klantmails: logo van de salon op een wit kaartje (anders de naam), lijntje
// in het accent van de salon (stond vast op Vellu-goud), het onderwerp als
// titel, de tekst van de salon in een kaart, onderaan de afmeldregels.
function mailer(profile: any, subject: string, message: string) {
  const salonName = profile.business_name || "Vellu";
  // Het eerste geldige adres: met een tikfout in het salonadres weigert Resend elke mail.
  const replyTo = [profile.salon_email, profile.email].map((x) => String(x || "").trim()).find((x) => /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(x)) || undefined;
  const logo = safeImg(profile.logo_url);
  const k = clientKit(profile.accent_color);
  const bodyHtml = esc(message).replace(/\r?\n/g, "<br>");
  // Per ontvanger een eigen afmeldlink in de voettekst (nl/en/es).
  const htmlFor = (token: string) => {
    const u = esc(UNSUB_URL(token));
    const off = (label: string) => `<a class="vl-m" href="${u}" style="color:#8a837a;text-decoration:underline;">${label}</a>`;
    return k.doc({ pre: "", logo, name: salonName },
      k.head("", esc(subject), "")
      + k.textCard(bodyHtml)
      + k.foot("", `${esc(salonName)}${profile.slug ? ` &middot; <a class="vl-ac" href="https://vellu.cc/${esc(profile.slug)}" style="color:${k.AC};text-decoration:none;">vellu.cc/${esc(profile.slug)}</a>` : ""}<br>
      Je ontvangt deze e-mail omdat je klant bent bij ${esc(salonName)}. ${off("Afmelden voor deze nieuwsbrief")}<br>
      You're receiving this because you're a client of ${esc(salonName)}. ${off("Unsubscribe")}<br>
      Recibes este correo porque eres cliente de ${esc(salonName)}. ${off("Darse de baja")}`));
  };
  // List-Unsubscribe met een https-link + One-Click (RFC 8058): Gmail en Yahoo
  // eisen dat sinds 2024 voor bulkmail, en hun "Afmelden"-knop roept dan
  // rechtstreeks api/unsubscribe aan. Daarvoor stond hier een mailto naar de
  // salon, en wie zo afmeldde bleef gewoon mail krijgen.
  return (to: string, token: string) => ({
    from: `${salonName} <${FROM_ADDRESS}>`,
    to: [to],
    subject,
    html: htmlFor(token),
    ...(replyTo ? { reply_to: replyTo } : {}),
    headers: {
      "List-Unsubscribe": `<${UNSUB_URL(token)}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  });
}

// Elke ontvanger zonder token krijgt er een. Daarna opnieuw lezen: een
// gelijktijdige verzending kan intussen zelf een token hebben gemaakt (de
// unieke index op (owner_id, lower(email)) houdt dan de eerste), en iemand kan
// zich net hebben afgemeld.
async function ensureTokens(ownerId: string, emails: string[], known: Map<string, unknown>) {
  const missing = emails.filter((em) => !known.has(em));
  for (let i = 0; i < missing.length; i += 500) {
    const rows = missing.slice(i, i + 500).map((em) => ({ owner_id: ownerId, email: em, token: newToken() }));
    const { error: insErr } = await supabase.from("newsletter_opt_outs").insert(rows);
    if (insErr) {
      // Eén botsing laat de hele partij vallen; dan per rij, botsingen negeren.
      for (const r of rows) {
        const { error: oneErr } = await supabase.from("newsletter_opt_outs").insert(r);
        if (oneErr && oneErr.code !== "23505") console.error("afmeldtoken aanmaken mislukt:", oneErr.message);
      }
    }
  }
  return await loadOptOuts(ownerId);
}
const TOKEN_RE = /^[0-9a-f]{64}$/;

// ── Domeinen die geen mail kunnen ontvangen ───────────────────────────────
// Alleen het domein gaat naar de DNS-dienst, nooit het adres. Twijfel (time-out,
// storing) = gewoon versturen. Lijkt ineens een vijfde van de lijst dood, dan
// ligt het aan de DNS-dienst en slaan we niets over.
const KNOWN_GOOD = new Set(["gmail.com", "hotmail.com", "outlook.com", "icloud.com", "yahoo.com", "live.nl", "live.com", "msn.com", "hotmail.nl", "me.com", "ziggo.nl"]);
async function domainIsDead(domain: string): Promise<boolean> {
  try {
    const r = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=MX`, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return false;
    const j = await r.json();
    if (j.Status === 3) return true;                       // domein bestaat niet
    if (j.Status !== 0) return false;
    const mx = (j.Answer || []).filter((a: any) => a.type === 15);
    if (!mx.length) return true;                           // geen mailserver
    return mx.every((a: any) => /^\d+\s+\.$/.test(String(a.data || "").trim())); // "0 ." = neemt geen mail aan
  } catch { return false; }
}
async function dropDead(emails: string[]): Promise<string[]> {
  const domainOf = (em: string) => em.slice(em.lastIndexOf("@") + 1);
  const queue = [...new Set(emails.map(domainOf))].filter((d) => !KNOWN_GOOD.has(d));
  const dead = new Set<string>();
  await Promise.all(Array.from({ length: 20 }, async () => {
    for (let d = queue.pop(); d; d = queue.pop()) if (await domainIsDead(d)) dead.add(d);
  }));
  const kept = emails.filter((em) => !dead.has(domainOf(em)));
  return kept.length < emails.length * 0.8 ? emails : kept;
}

// ── Eén aanroep naar Resend, met herhaling en zonder kans op dubbel ───────
type Outcome =
  | { kind: "ok"; ids: string[] }
  | { kind: "invalid"; detail: string }   // een adres deugt niet
  | { kind: "quota" | "blocked" | "retry"; detail: string };
async function postResend(path: string, payload: unknown, key: string): Promise<Outcome> {
  let detail = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await sleep(1000 * 2 ** (attempt - 1));
    let res: Response;
    try {
      res = await fetch(`https://api.resend.com${path}`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify(payload),
      });
    } catch (e) { detail = String(e).slice(0, 200); continue; }
    const text = await res.text();
    let j: any = {};
    try { j = JSON.parse(text); } catch { /* geen JSON */ }
    if (res.ok) return { kind: "ok", ids: Array.isArray(j?.data) ? j.data.map((x: any) => String(x?.id || "")) : [String(j?.id || "")] };
    detail = `${res.status} ${text.slice(0, 300)}`;
    const name = String(j?.name || "");
    // Dezelfde sleutel met een andere inhoud: de eerste poging is al verstuurd.
    if (res.status === 409 && name === "invalid_idempotent_request") return { kind: "ok", ids: [] };
    if (res.status === 409) continue;                                   // eerste poging loopt nog
    if (res.status === 429 && /quota/.test(name)) return { kind: "quota", detail };
    if (res.status === 429 || res.status >= 500) continue;
    if (res.status === 401 || res.status === 403) return { kind: "blocked", detail };
    return { kind: "invalid", detail };
  }
  return { kind: "retry", detail };
}

// ── Bounces en klachten van deze nieuwsbrief ──────────────────────────────
// GET /emails geeft de verzonden mails van het account, nieuwste eerst, met de
// laatste gebeurtenis. We bladeren tot alles van deze nieuwsbrief gezien is.
// Weigert Resend een losse mail om het adres van de klant? De melding noemt dan
// het veld: "Invalid `to` field. ...". Elke andere weigering ligt niet aan de klant.
const badAddress = (text: string) => /`to`/.test(text);
const NOT_DELIVERED = ["bounced", "suppressed", "failed"];
// `pace` = pauze tussen twee bladzijden; de aanvragen tellen mee voor de grens
// per seconde van het hele account.
async function checkDelivery(campaign: any, pace = 120): Promise<{ ok: boolean; bounced: number; complained: number; seen: number; detail?: string }> {
  const { data, error } = await fetchAll(() => supabase
    .from("newsletter_recipients").select("id, resend_id, delivery")
    .eq("campaign_id", campaign.id).eq("status", "sent").not("resend_id", "is", null).order("pos"));
  if (error) return { ok: false, bounced: 0, complained: 0, seen: 0, detail: "database" };
  const want = new Map<string, any>((data || []).map((r: any) => [String(r.resend_id), r]));
  const n = want.size;
  // Wat er per ontvanger verandert: nieuwe uitkomst → rij-id's.
  const changed = new Map<string | null, string[]>();
  let bounced = 0, complained = 0, seen = 0, after = "";
  const since = Date.parse(campaign.created_at) - 5 * 60_000;
  for (let page = 0; page < 80 && want.size; page++) {
    let res: Response | null = null;
    for (let i = 0; i < 4; i++) {
      if (i) await sleep(1000 * i);
      try {
        res = await fetch(`https://api.resend.com/emails?limit=100${after ? `&after=${after}` : ""}`, { headers: { "Authorization": `Bearer ${RESEND_API_KEY}` } });
      } catch { res = null; continue; }
      if (res.status !== 429 && res.status < 500) break;
    }
    if (!res || !res.ok) return { ok: false, bounced, complained, seen, detail: res ? `${res.status} ${(await res.text()).slice(0, 200)}` : "netwerk" };
    const j = await res.json();
    const rows: any[] = j.data || [];
    for (const m of rows) {
      const r = want.get(String(m.id));
      if (!r) continue;
      want.delete(String(m.id));
      seen++;
      const now = NOT_DELIVERED.includes(m.last_event) ? m.last_event : null;
      if (now !== (r.delivery || null)) changed.set(now, [...(changed.get(now) || []), r.id]);
      if (m.last_event === "bounced") bounced++;
      if (m.last_event === "complained") complained++;
    }
    const last = rows[rows.length - 1];
    if (!last || !j.has_more) break;
    const at = Date.parse(String(last.created_at).replace(" ", "T").replace(/\+00$/, "Z"));
    if (Number.isFinite(at) && at < since) break;
    after = String(last.id);
    await sleep(pace);
  }
  // Per ontvanger vastleggen. Lukt dat niet, dan telt de controle nog wel: de
  // volgende keer proberen we het opnieuw.
  for (const [delivery, ids] of changed) {
    for (let i = 0; i < ids.length; i += 100) {
      const { error: e } = await supabase.from("newsletter_recipients").update({ delivery }).in("id", ids.slice(i, i + 100));
      if (e) console.error("nieuwsbrief: uitkomst per ontvanger vastleggen mislukt:", e.message);
    }
  }
  // Te weinig teruggevonden = geen oordeel; dan niet blind doorsturen.
  if (n && seen < n * 0.9) return { ok: false, bounced, complained, seen, detail: `${seen} van ${n} mails teruggevonden` };
  return { ok: true, bounced, complained, seen };
}

async function alertAdmin(subject: string, lines: string[]) {
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: `Vellu Monitoring <${FROM_ADDRESS}>`, to: [ADMIN], subject,
        html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;font-size:14px;line-height:1.6;color:#222;">${lines.map((l) => `<p style="margin:0 0 12px;">${esc(l)}</p>`).join("")}</div>`,
      }),
    });
    if (!r.ok) console.error("nieuwsbrief: beheerdersmail mislukt:", r.status);
  } catch (e) { console.error("nieuwsbrief: beheerdersmail mislukt:", e); }
}

const NOTE: Record<string, string> = {
  bounces: "Te veel mails zijn niet aangekomen.",
  complaints: "Er zijn spamklachten binnengekomen.",
  quota: "De limiet van Resend is bereikt.",
  blocked: "Resend weigert de mails.",
  check: "Vellu kan bij Resend niet nakijken hoeveel mails zijn aangekomen.",
};
async function pause(c: any, salon: string, reason: string, extra: Record<string, unknown> = {}, detail = "") {
  const { data } = await supabase.from("newsletter_campaigns")
    .update({ status: "paused", paused_reason: reason, claimed_at: null, ...extra })
    .eq("id", c.id).eq("status", "sending").select("*");
  const row = data?.[0];
  if (!row) return; // intussen gestopt door de salon
  await alertAdmin(`Nieuwsbrief van ${salon} is gepauzeerd`, [
    `De nieuwsbrief van ${salon} is automatisch gepauzeerd. ${NOTE[reason] || ""} Er gaat niets meer uit.`,
    `Verstuurd: ${row.sent} van ${row.total}. Niet aangekomen: ${row.bounced}${row.sent ? ` (${(100 * row.bounced / row.sent).toFixed(1).replace(".", ",")}%)` : ""}. Spamklachten: ${row.complained}.`,
    "Resend staat hooguit 4% bounces en 0,08% spamklachten toe voor het hele account. Kijk op resend.com/metrics.",
    `Toch doorgaan of helemaal stoppen gaat via de tabel newsletter_campaigns, rij ${row.id}: skip_check op true en status op sending, of status op stopped.`,
    ...(detail ? [`Technisch: ${detail}`] : []),
  ]);
}

async function countStatus(campaignId: string, statuses: string[], from?: number, to?: number): Promise<number> {
  let q = supabase.from("newsletter_recipients").select("id", { count: "exact", head: true })
    .eq("campaign_id", campaignId).in("status", statuses);
  if (from !== undefined && to !== undefined) q = q.gte("pos", from).lt("pos", to);
  const { count, error } = await q;
  if (error) throw new Error(`tellen mislukt: ${error.message}`);
  return count || 0;
}

// Slot pakken: één UPDATE met alle voorwaarden, dus nooit twee verzenders.
async function claim(id: string): Promise<any | null> {
  const now = new Date();
  const { data, error } = await supabase.from("newsletter_campaigns")
    .update({ claimed_at: now.toISOString() })
    .eq("id", id).eq("status", "sending").lte("next_part_at", now.toISOString())
    .or(`claimed_at.is.null,claimed_at.lt.${new Date(now.getTime() - CLAIM_MS).toISOString()}`)
    .select("*");
  if (error) throw new Error(`claimen mislukt: ${error.message}`);
  return data?.[0] || null;
}

// Het eerstvolgende deel van een geclaimde nieuwsbrief versturen.
async function sendPart(c: any, profile: any): Promise<{ sent: number; left: number }> {
  const salon = profile.business_name || "Vellu";
  const tz = tzFor(profile.country_code, profile.timezone);
  const from = c.parts_done * c.part_size;
  const to = from + c.part_size;
  const build = mailer(profile, c.subject, c.message);

  const { data: rows, error } = await fetchAll(() => supabase
    .from("newsletter_recipients").select("id, campaign_id, email, pos, status, attempted_at")
    .eq("campaign_id", c.id).gte("pos", from).lt("pos", to).in("status", ["pending", "sending"]).order("pos"));
  if (error) throw new Error(`ontvangers lezen mislukt: ${error.message}`);
  // Afmeldingen van NU: wie zich na deel 1 afmeldde, krijgt niets meer.
  const { map: tokens, error: tokErr } = await loadOptOuts(c.owner_id);
  if (tokErr) throw new Error(`afmeldingen lezen mislukt: ${tokErr.message}`);

  const groups = new Map<number, any[]>();
  for (const r of rows) {
    const g = Math.floor((r.pos - from) / CHUNK);
    groups.set(g, [...(groups.get(g) || []), r]);
  }
  const setStatus = async (list: any[], patch: Record<string, unknown>) => {
    if (!list.length) return;
    const { error: e } = await supabase.from("newsletter_recipients").update(patch).in("id", list.map((r) => r.id));
    if (e) throw new Error(`ontvangers bijwerken mislukt: ${e.message}`);
  };

  let sent = 0, stop: { reason: string; detail: string } | null = null;
  for (const group of groups.values()) {
    // Een groep die al eens is aangeboden gaat precies zo opnieuw, met dezelfde
    // sleutel. Is die sleutel verlopen, dan weten we niet of de mail weg is: dan
    // liever niet dan dubbel.
    let batch = group.filter((r) => r.status === "sending");
    if (batch.length) {
      if (Date.now() - Date.parse(batch[0].attempted_at) > KEY_VALID_MS) { await setStatus(batch, { status: "failed" }); continue; }
    } else {
      const out = group.filter((r) => tokens.get(r.email)?.opted_out_at);
      const noToken = group.filter((r) => !out.includes(r) && !TOKEN_RE.test(tokens.get(r.email)?.token || ""));
      await setStatus(out, { status: "opted_out" });
      await setStatus(noToken, { status: "failed" }); // zonder afmeldlink sturen we niet
      batch = group.filter((r) => !out.includes(r) && !noToken.includes(r));
      if (!batch.length) continue;
      await setStatus(batch, { status: "sending", attempted_at: new Date().toISOString() });
    }
    const mail = (r: any) => build(r.email, tokens.get(r.email)?.token || "");
    const res = await postResend("/emails/batch", batch.map(mail), `nl-${c.id}-${batch[0].id}-${batch.length}`);
    if (res.kind === "ok") {
      const at = new Date().toISOString();
      const { error: e } = await supabase.from("newsletter_recipients").upsert(batch.map((r, i) => ({
        id: r.id, campaign_id: c.id, email: r.email, pos: r.pos, status: "sent", resend_id: res.ids[i] || null, attempted_at: at,
      })), { onConflict: "id" });
      if (e) throw new Error(`verzonden vastleggen mislukt: ${e.message}`);
      sent += batch.length;
    } else if (res.kind === "invalid") {
      // Eén onmogelijk adres laat de hele groep weigeren: dan stuk voor stuk.
      console.error("nieuwsbrief: groep geweigerd, los versturen:", res.detail);
      for (const r of batch) {
        const one = await postResend("/emails", mail(r), `nl-${c.id}-r-${r.id}`);
        if (one.kind === "quota" || one.kind === "blocked") {
          await setStatus(batch.slice(batch.indexOf(r)), { status: "pending", attempted_at: null });
          stop = { reason: one.kind, detail: one.detail };
          break;
        }
        await setStatus([r], one.kind === "ok" ? { status: "sent", resend_id: one.ids[0] || null }
          : one.kind === "invalid" && badAddress(one.detail) ? { status: "failed", delivery: "unusable" } : { status: "failed" });
        if (one.kind === "ok") sent++;
        await sleep(120);
      }
    } else if (res.kind === "retry") {
      // Resend even onbereikbaar: de groep blijft op 'sending' staan en de
      // volgende run (binnen een uur) biedt hem opnieuw aan.
      console.error("nieuwsbrief: Resend onbereikbaar:", res.detail);
      break;
    } else {
      await setStatus(batch, { status: "pending", attempted_at: null }); // zeker niet verstuurd
      stop = { reason: res.kind, detail: res.detail };
    }
    if (stop) break;
  }

  const totals = { sent: await countStatus(c.id, ["sent"]), failed: await countStatus(c.id, ["failed"], 0, c.total), last_part_at: new Date().toISOString() };
  // Los van de status: ook als de salon intussen op stoppen drukte klopt de teller.
  await supabase.from("newsletter_campaigns").update({ ...totals, claimed_at: null }).eq("id", c.id);
  if (stop) { await pause(c, salon, stop.reason, {}, stop.detail); return { sent, left: 1 }; }
  const left = await countStatus(c.id, ["pending", "sending"], from, to);
  if (left) return { sent, left };

  const partsDone = c.parts_done + 1;
  const done = partsDone >= c.parts_total;
  const { error: upErr } = await supabase.from("newsletter_campaigns").update(done
    ? { status: "done", parts_done: partsDone, finished_at: new Date().toISOString(), next_part_at: null }
    : { parts_done: partsDone, next_part_at: nextPartAt(tz), ends_on: addDays(localDay(new Date(), tz), c.parts_total - partsDone) })
    .eq("id", c.id).eq("status", "sending");
  if (upErr) throw new Error(`nieuwsbrief bijwerken mislukt: ${upErr.message}`);
  return { sent, left: 0 };
}

const PROFILE_COLS = "id, business_name, email, salon_email, logo_url, accent_color, slug, deactivated_at, country_code, timezone";

// ── Planner: elk uur kijken of er ergens een deel aan de beurt is ─────────
async function cronAuthorized(req: Request): Promise<boolean> {
  const cs = req.headers.get("x-cron-secret") || "";
  if (!cs) return false;
  if (CRON_SECRET && cs === CRON_SECRET) return true;
  try {
    const { data, error } = await supabase.rpc("cron_secret_ok", { p_secret: cs });
    return !error && data === true;
  } catch { return false; }
}
// Nakijken wat er met de verstuurde mails gebeurde, ook na het laatste deel (de
// controle hierboven loopt alleen vóór een volgend deel). Verandert nooit iets
// aan het versturen zelf en telt niet als storing: lukt het niet, dan over een
// uur weer.
async function followUp(t0: number) {
  const now = Date.now();
  const { data, error } = await supabase.from("newsletter_campaigns").select("*")
    .gt("sent", 0)
    .gt("last_part_at", new Date(now - FOLLOW_MS).toISOString())
    .lt("last_part_at", new Date(now - 20 * 60_000).toISOString())
    .or(`checked_at.is.null,checked_at.lt.${new Date(now - FOLLOW_EVERY_MS).toISOString()}`)
    .order("checked_at", { ascending: true, nullsFirst: true }).limit(5);
  if (error) { console.error("nieuwsbrief: nakijken mislukt:", error.message); return; }
  for (const c of data || []) {
    if (Date.now() - t0 > 60_000) break;
    const h = await checkDelivery(c, 400);
    if (!h.ok) { console.error(`nieuwsbrief ${c.id}: nakijken mislukt:`, h.detail); continue; }
    const { error: e } = await supabase.from("newsletter_campaigns")
      .update({ bounced: h.bounced, complained: h.complained, checked_at: new Date().toISOString() }).eq("id", c.id);
    if (e) console.error("nieuwsbrief: aantallen vastleggen mislukt:", e.message);
  }
}

async function runDueParts() {
  const t0 = Date.now();
  const problems: string[] = [];
  let sent = 0;
  try {
    const { data: due, error } = await supabase.from("newsletter_campaigns").select("id")
      .eq("status", "sending").lte("next_part_at", new Date().toISOString()).order("next_part_at").limit(20);
    if (error) throw new Error(error.message);
    for (const { id } of due || []) {
      if (Date.now() - t0 > 90_000) break; // de rest over een uur
      try {
        const { data: row } = await supabase.from("newsletter_campaigns").select("owner_id").eq("id", id).maybeSingle();
        const { data: profile, error: pErr } = await supabase.from("profiles").select(PROFILE_COLS).eq("id", row?.owner_id).maybeSingle();
        if (pErr) throw new Error(pErr.message);
        // Gedeactiveerde salon: vóór het claimen afvangen en niets meer sturen.
        if (!profile || profile.deactivated_at) {
          await supabase.from("newsletter_campaigns").update({ status: "stopped", finished_at: new Date().toISOString() }).eq("id", id);
          continue;
        }
        const c = await claim(id);
        if (!c) continue;
        const salon = profile.business_name || "Vellu";
        if (c.sent > 0 && !c.skip_check) {
          const h = await checkDelivery(c);
          if (!h.ok) {
            // Niet blind doorsturen. Eerst een paar uur opnieuw proberen.
            problems.push(`${salon}: controle mislukt (${h.detail})`);
            if (Date.now() - Date.parse(c.next_part_at) > CHECK_GIVE_UP_MS) await pause(c, salon, "check", {}, h.detail);
            else await supabase.from("newsletter_campaigns").update({ claimed_at: null }).eq("id", c.id);
            continue;
          }
          const nums = { bounced: h.bounced, complained: h.complained, checked_at: new Date().toISOString() };
          const why = h.complained >= MAX_COMPLAINTS ? "complaints" : h.bounced > c.sent * MAX_BOUNCE_RATE ? "bounces" : "";
          if (why) { await pause(c, salon, why, nums); continue; }
          await supabase.from("newsletter_campaigns").update(nums).eq("id", c.id);
        }
        const r = await sendPart(c, profile);
        sent += r.sent;
        if (r.left) problems.push(`${salon}: deel niet af`);
      } catch (e) { problems.push(`${id}: ${String((e as Error)?.message || e)}`); }
    }
    try { await followUp(t0); } catch (e) { console.error("nieuwsbrief: nakijken mislukt:", e); }
    // Opruimen: een half weggeschreven start, en ontvangers van oude nieuwsbrieven.
    await supabase.from("newsletter_campaigns").delete().eq("status", "preparing").lt("created_at", new Date(Date.now() - 30 * 60_000).toISOString());
    // Nieuwste eerst: elke nieuwsbrief komt zo aan de beurt zodra hij oud genoeg is
    // (de rij zelf blijft staan, dus oudste eerst zou steeds dezelfde pakken).
    const { data: old } = await supabase.from("newsletter_campaigns").select("id").in("status", ["done", "stopped"])
      .lt("created_at", new Date(Date.now() - 60 * 864e5).toISOString()).order("created_at", { ascending: false }).limit(100);
    if (old?.length) await supabase.from("newsletter_recipients").delete().in("campaign_id", old.map((o: any) => o.id));
  } catch (e) { problems.push(String((e as Error)?.message || e)); }
  try {
    await supabase.from("cron_health").insert({
      job_name: "newsletter-parts", status: problems.length ? "degraded" : "success",
      duration_ms: Date.now() - t0, items_processed: sent,
      error_message: problems.length ? problems.join("; ").slice(0, 500) : null,
    });
  } catch { /* logtabel mag de run nooit laten falen */ }
  return { ok: problems.length === 0, sent, problems };
}

// Grote lijst: vastleggen wie hem krijgt en het eerste deel meteen versturen.
async function startCampaign(profile: any, subject: string, message: string, segment: string, emails: string[], optOuts: Map<string, unknown>) {
  const ownerId = profile.id;
  const kept = await dropDead(emails);
  // Door elkaar: dan zegt deel 1 iets over de hele lijst, en krijgt niet één
  // mailprovider alles tegelijk.
  const list = [...kept];
  const rnd = new Uint32Array(list.length || 1);
  for (let i = 0; i < rnd.length; i += 16384) crypto.getRandomValues(rnd.subarray(i, i + 16384));
  for (let i = list.length - 1; i > 0; i--) { const j = rnd[i] % (i + 1); [list[i], list[j]] = [list[j], list[i]]; }

  const { error: tokErr } = await ensureTokens(ownerId, list, optOuts);
  if (tokErr) return { status: 500, body: { error: "db_error" } };
  const parts = Math.ceil(list.length / PART_SIZE);
  const tz = tzFor(profile.country_code, profile.timezone);
  await supabase.from("newsletter_campaigns").delete().eq("owner_id", ownerId).eq("status", "preparing").lt("created_at", new Date(Date.now() - 5 * 60_000).toISOString());
  const { data: made, error: cErr } = await supabase.from("newsletter_campaigns").insert({
    owner_id: ownerId, subject, message, segment, status: "preparing",
    total: list.length, skipped: emails.length - list.length,
    part_size: PART_SIZE, parts_total: parts, ends_on: addDays(localDay(new Date(), tz), parts - 1),
  }).select("*").single();
  if (cErr || !made) return cErr?.code === "23505" ? { status: 409, body: { error: "campaign_active" } } : { status: 500, body: { error: "db_error" } };
  for (let i = 0; i < list.length; i += 500) {
    const { error } = await supabase.from("newsletter_recipients").insert(list.slice(i, i + 500).map((email, n) => ({ campaign_id: made.id, email, pos: i + n })));
    if (error) {
      console.error("nieuwsbrief: ontvangers wegschrijven mislukt:", error.message);
      await supabase.from("newsletter_campaigns").delete().eq("id", made.id);
      return { status: 500, body: { error: "db_error" } };
    }
  }
  // Overgeslagen adressen (geen mailserver) staan achteraan in dezelfde lijst, op
  // 'failed': sendPart pakt ze nooit, maar de salon ziet wie ze miste. Lukt dit
  // niet, dan gaat de nieuwsbrief gewoon door.
  const going = new Set(list);
  const dropped = emails.filter((em) => !going.has(em));
  for (let i = 0; i < dropped.length; i += 500) {
    const { error } = await supabase.from("newsletter_recipients").insert(dropped.slice(i, i + 500).map((email, n) => ({
      campaign_id: made.id, email, pos: list.length + i + n, status: "failed", delivery: "unusable",
    })));
    if (error) console.error("nieuwsbrief: overgeslagen adressen vastleggen mislukt:", error.message);
  }
  const { error: goErr } = await supabase.from("newsletter_campaigns").update({ status: "sending", next_part_at: new Date().toISOString() }).eq("id", made.id);
  if (goErr) { await supabase.from("newsletter_campaigns").delete().eq("id", made.id); return { status: 500, body: { error: "db_error" } }; }
  // Vanaf hier is hij gestart: gaat er iets mis, dan pakt de planner hem op.
  try {
    const c = await claim(made.id);
    if (c) await sendPart(c, profile);
  } catch (e) {
    console.error("nieuwsbrief: eerste deel niet af:", e);
    await supabase.from("newsletter_campaigns").update({ claimed_at: null }).eq("id", made.id);
  }
  const { data: now } = await supabase.from("newsletter_campaigns").select("*").eq("id", made.id).maybeSingle();
  return { status: 200, body: { campaign: now || made } };
}

// Kleine nieuwsbrief (in één keer verstuurd) achteraf vastleggen, zodat ook
// daarvan te zien is wie hem niet kreeg. De mails zijn dan al weg: mislukt dit,
// dan merkt de salon daar niets van.
type Result = { email: string; status: "sent" | "failed"; id: string | null; unusable?: boolean };
async function recordSmall(ownerId: string, subject: string, message: string, segment: string, startedAt: string, results: Result[]) {
  const sent = results.filter((r) => r.status === "sent").length;
  if (!sent) return; // niets verstuurd: de tekst staat nog op het scherm van de salon
  try {
    const at = new Date().toISOString();
    const { data: made, error } = await supabase.from("newsletter_campaigns").insert({
      owner_id: ownerId, subject, message, segment, status: "done",
      total: results.length, sent, failed: results.length - sent,
      part_size: PART_SIZE, parts_total: 1, parts_done: 1,
      created_at: startedAt, last_part_at: at, finished_at: at,
    }).select("id").single();
    if (error || !made) throw new Error(error?.message || "geen rij");
    const { error: rErr } = await supabase.from("newsletter_recipients").insert(results.map((r, pos) => ({
      campaign_id: made.id, email: r.email, pos, status: r.status, resend_id: r.id, attempted_at: at, delivery: r.unusable ? "unusable" : null,
    })));
    if (rErr) throw new Error(rErr.message);
  } catch (e) { console.error("nieuwsbrief: vastleggen mislukt:", String((e as Error)?.message || e)); }
}

serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, origin);
  if (!RESEND_API_KEY) return json(500, { error: "email_not_configured" }, origin);

  // Planner (pg_cron): het JWT is dan de publieke sleutel, het geheim telt.
  if (req.headers.get("x-cron-secret")) {
    if (!(await cronAuthorized(req))) return json(401, { error: "unauthorized" }, origin);
    return json(200, await runDueParts(), origin);
  }

  // Auth — owner JWT
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json(401, { error: "no_auth" }, origin);
  const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
  if (userErr || !userData?.user) return json(401, { error: "invalid_auth" }, origin);
  const ownerId = userData.user.id;

  // Parse + validate
  let body: { subject?: string; message?: string; segment?: string; preview_only?: boolean; action?: string };
  try { body = await req.json(); } catch { return json(400, { error: "invalid_json" }, origin); }
  if (body.action === "stop") {
    const { data: stopped, error: stopErr } = await supabase.from("newsletter_campaigns")
      .update({ status: "stopped", finished_at: new Date().toISOString() })
      .eq("owner_id", ownerId).in("status", ["sending", "paused"]).select("*");
    if (stopErr) return json(500, { error: "db_error" }, origin);
    return json(200, { campaign: stopped?.[0] || null }, origin);
  }
  const subject = String(body.subject || "").trim().slice(0, 200);
  const message = String(body.message || "").trim().slice(0, 5000);
  const segment = String(body.segment || "all").toLowerCase();
  const previewOnly = body.preview_only === true;
  if (!["all", "loyal", "new", "dormant"].includes(segment)) return json(400, { error: "invalid_segment" }, origin);
  // Subject + message are only required when actually sending; a preview
  // just needs the segment so the client can display an accurate count.
  if (!previewOnly) {
    if (!subject) return json(400, { error: "missing_subject" }, origin);
    if (!message) return json(400, { error: "missing_message" }, origin);
  }

  // Owner profile (for branding + reply-to)
  const { data: profile } = await supabase
    .from("profiles")
    .select(PROFILE_COLS)
    .eq("id", ownerId)
    .maybeSingle();
  if (!profile) return json(404, { error: "no_profile" }, origin);
  // Gedeactiveerde salon (23-10-2026): geen nieuwsbrief, ook niet met een nog
  // geldige login.
  if (profile.deactivated_at) return json(403, { error: "salon_deactivated" }, origin);

  // Recipients = distinct client emails from this owner's appointments.
  // We now also fetch date + status because segments key off appointment
  // history (visit count, first-seen, last-seen).
  const { data: appts, error: apptErr } = await fetchAll(() => supabase
    .from("appointments")
    .select("id, client_email, date, status")
    .eq("owner_id", ownerId)
    .order("id"));
  if (apptErr) return json(500, { error: "db_error" }, origin);

  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  // Aggregate per client: first seen, last seen, and how many completed visits
  // count toward "loyal". Cancelled / no-show rows still contribute to the
  // "ever booked" set (so a dormant client with 3 cancellations still shows
  // up in dormant), but only completed visits count for loyalty tier.
  type Agg = { first: string; last: string; completed: number };
  const byEmail: Record<string, Agg> = {};
  for (const a of appts || []) {
    const em = String(a.client_email || "").trim().toLowerCase();
    // Also require ASCII: Resend's batch endpoint rejects the ENTIRE batch with
    // a 422 if any single "to" has a non-ASCII char (e.g. an accented import
    // like "guísela@…"), so one bad address would silently sink all recipients.
    if (!em || !validEmail.test(em) || /[^\x00-\x7F]/.test(em)) continue;
    const d = String(a.date || "");
    if (!d) continue;
    const agg = byEmail[em] || { first: d, last: d, completed: 0 };
    if (d < agg.first) agg.first = d;
    if (d > agg.last) agg.last = d;
    if (a.status === "completed") agg.completed++;
    byEmail[em] = agg;
  }

  const today = new Date().toISOString().slice(0, 10);

  // Also include imported / manually-added clients (manual_clients). A salon
  // that just imported its client list — whose clients haven't booked through
  // Vellu yet — must still be able to reach them (e.g. to announce the new
  // booking page). These have no appointment history, so we treat their import
  // date as both first-seen and last-seen, with 0 completed visits. Result:
  // they're always in "all", never in "loyal", and count as "new" when
  // recently imported. Hidden (soft-deleted) rows are skipped.
  const { data: manual, error: manErr } = await fetchAll(() => supabase
    .from("manual_clients")
    .select("id, email, created_at, hidden")
    .eq("owner_id", ownerId)
    .order("id"));
  if (manErr) return json(500, { error: "db_error" }, origin);
  for (const m of manual || []) {
    if (m.hidden) continue;
    const em = String(m.email || "").trim().toLowerCase();
    // Also require ASCII: Resend's batch endpoint rejects the ENTIRE batch with
    // a 422 if any single "to" has a non-ASCII char (e.g. an accented import
    // like "guísela@…"), so one bad address would silently sink all recipients.
    if (!em || !validEmail.test(em) || /[^\x00-\x7F]/.test(em)) continue;
    const d = String(m.created_at || "").slice(0, 10) || today;
    if (byEmail[em]) {
      // Client also booked — keep the richer appointment history, but let an
      // earlier import date widen the "first seen" window.
      if (d && d < byEmail[em].first) byEmail[em].first = d;
    } else {
      byEmail[em] = { first: d, last: d, completed: 0 };
    }
  }

  const daysAgo = (n: number) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - n);
    return d.toISOString().slice(0, 10);
  };
  const cutoffLoyal = 5; // completed visits
  const cutoffNewDays = 30; // first-seen within last N days
  const cutoffDormantDays = 60; // last-seen more than N days ago
  const newCutoff = daysAgo(cutoffNewDays);
  const dormantCutoff = daysAgo(cutoffDormantDays);

  const passes = (agg: Agg) => {
    if (segment === "all") return true;
    if (segment === "loyal") return agg.completed >= cutoffLoyal;
    if (segment === "new") return agg.first >= newCutoff;
    if (segment === "dormant") return agg.last < dormantCutoff && agg.last <= today;
    return false;
  };

  const segmentEmails = Object.entries(byEmail)
    .filter(([, agg]) => passes(agg))
    .map(([em]) => em);

  // AFMELDEN (E2-08). De voettekst beloofde "reageer om je af te melden", maar
  // er bestond nergens een afmeldlijst: wie ooit boekte, kreeg alles opnieuw.
  // Nu krijgt elke ontvanger per salon een eigen token in newsletter_opt_outs;
  // de link in de mail (api/unsubscribe) zet opted_out_at en vanaf dan valt dat
  // adres hier af — ook als het uit een afspraak komt.
  const { map: optOuts, error: optErr } = await loadOptOuts(ownerId);
  if (optErr) {
    console.error("newsletter_opt_outs lezen mislukt:", optErr.message || optErr);
    // Versturen zonder te weten wie zich afmeldde kan niet; alleen de telling
    // mag zonder (dan telt een afgemeld adres nog even mee).
    if (!previewOnly) return json(500, { error: "db_error" }, origin);
  }
  const emails = segmentEmails.filter((em) => !optOuts.get(em)?.opted_out_at);

  // Preview mode: just return the count without touching Resend. The client
  // uses this to update the recipient badge next to the segment selector.
  if (previewOnly) {
    const parts = Math.ceil(emails.length / PART_SIZE);
    return json(200, {
      sent: 0,
      total: emails.length,
      segment,
      preview: true,
      // Meer dan één deel: het scherm zegt vooraf tot welke dag het duurt.
      parts,
      ends_on: parts > 1 ? addDays(localDay(new Date(), tzFor(profile.country_code, profile.timezone)), parts - 1) : null,
    }, origin);
  }

  if (emails.length === 0) return json(200, { sent: 0, total: 0, segment }, origin);

  // Loopt er nog een nieuwsbrief in delen, dan eerst die.
  const { data: active, error: actErr } = await supabase.from("newsletter_campaigns").select("id")
    .eq("owner_id", ownerId).in("status", ["sending", "paused"]).limit(1);
  if (actErr) return json(500, { error: "db_error" }, origin);
  if (active?.length) return json(409, { error: "campaign_active" }, origin);

  if (emails.length > PART_SIZE) {
    const r = await startCampaign(profile, subject, message, segment, emails, optOuts);
    return json(r.status, r.body, origin);
  }

  const { map: tokens, error: tokErr } = await ensureTokens(ownerId, emails, optOuts);
  if (tokErr) return json(500, { error: "db_error" }, origin);
  // Zonder token geen afmeldlink, en dan sturen we niet.
  const recipients = emails
    .filter((em) => !tokens.get(em)?.opted_out_at)
    .map((em) => ({ to: em, token: tokens.get(em)?.token || "" }))
    .filter((r) => TOKEN_RE.test(r.token));
  const optedNow = emails.filter((em) => !!tokens.get(em)?.opted_out_at).length;
  const total = emails.length - optedNow;
  const noToken = total - recipients.length;
  if (noToken > 0) console.error(`newsletter: ${noToken} ontvanger(s) zonder afmeldtoken overgeslagen`);

  const mailFor = mailer(profile, subject, message);

  // Send in batches of 100 via Resend's batch endpoint. Each entry is an
  // individual email (single recipient) so addresses stay private.
  let sent = 0;
  const startedAt = new Date().toISOString();
  const results: Result[] = [];
  const errors: { status: number; body: string }[] = [];
  for (let i = 0; i < recipients.length; i += CHUNK) {
    const chunk = recipients.slice(i, i + CHUNK);
    const payload = chunk.map(({ to, token }) => mailFor(to, token));
    try {
      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { "Authorization": `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        sent += chunk.length;
        const made = await res.json().catch(() => null);
        chunk.forEach(({ to }, n) => results.push({ email: to, status: "sent", id: made?.data?.[n]?.id || null }));
      } else {
        const errText = await res.text();
        errors.push({ status: res.status, body: errText.slice(0, 400) });
        console.error("Resend batch error:", res.status, errText);
        // Batch is all-or-nothing — a single invalid address rejects the whole
        // batch. Fall back to individual sends so the good addresses still get
        // the email and only the bad one is dropped.
        for (const { to, token } of chunk) {
          const one: Result = { email: to, status: "failed", id: null };
          results.push(one);
          try {
            const r = await fetch("https://api.resend.com/emails", {
              method: "POST",
              headers: { "Authorization": `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
              body: JSON.stringify(mailFor(to, token)),
            });
            if (r.ok) { sent++; one.status = "sent"; one.id = (await r.json().catch(() => null))?.id || null; }
            else one.unusable = badAddress(await r.text().catch(() => ""));
          } catch { /* skip this recipient */ }
        }
      }
    } catch (e) {
      errors.push({ status: 0, body: String(e).slice(0, 400) });
      console.error("Resend batch exception:", e);
      const known = new Set(results.map((r) => r.email));
      for (const { to } of chunk) if (!known.has(to)) results.push({ email: to, status: "failed", id: null });
    }
  }
  await recordSmall(ownerId, subject, message, segment, startedAt, results);

  // Report the real outcome so the dashboard can show a failure instead of a
  // false "sent!" — a 200 with sent:0 + errors means Resend rejected the batch.
  return json(200, { sent, total, failed: total - sent, segment, errors: errors.slice(0, 3) }, origin);
});
