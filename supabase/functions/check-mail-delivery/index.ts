// supabase/functions/check-mail-delivery/index.ts
//
// Komen de mails van Vellu aan? (29-12-2026). Elk uur (pg_cron
// check-mail-delivery-hourly, x-cron-secret) lezen we bij Resend de mails van de
// laatste dagen terug met hun laatste stand, en leggen per adres vast of de
// nieuwste mail aankwam (RPC record_mail_outcomes, tabel mail_problems).
// Zo hoeft geen van de functies die mails versturen iets te weten: een nieuwe
// soort mail telt vanzelf mee.
//
// De salon ziet het bij de afspraak en op het dashboard (my_mail_problems), de
// beheerder de aantallen (admin_mail_problems). Deze functie verstuurt zelf niets.
//
// Drie dagen terug: een volle mailbox meldt zich pas na uren. Eerste keer verder
// terug: POST { "days": 30 }.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { addPage, countFailed, parseAt, type Outcome } from "./outcomes.ts";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") || "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") || "";
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const DAYS = 3;
const MAX_PAGES = 120;   // 100 mails per bladzijde
const PACE_MS = 400;     // rustig: versturen gaat voor, en deelt de grens per seconde van het account
const FAILED_ALERT = 3;  // zoveel mails in twee uur niet verstuurd = storing, dan een melding
const MAX_MS = 100_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function cronAuthorized(req: Request): Promise<boolean> {
  const cs = req.headers.get("x-cron-secret") || "";
  if (!cs) return false;
  if (CRON_SECRET && cs === CRON_SECRET) return true;
  try {
    const { data, error } = await supabase.rpc("cron_secret_ok", { p_secret: cs });
    return !error && data === true;
  } catch { return false; }
}

async function readPage(after: string): Promise<{ data?: any[]; has_more?: boolean }> {
  let detail = "geen antwoord";
  for (let i = 0; i < 4; i++) {
    if (i) await sleep(1000 * i);
    try {
      const res = await fetch(`https://api.resend.com/emails?limit=100${after ? `&after=${encodeURIComponent(after)}` : ""}`, {
        headers: { "Authorization": `Bearer ${RESEND_API_KEY}` }, signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return await res.json();
      detail = `${res.status} ${(await res.text()).slice(0, 200)}`;
      if (res.status !== 429 && res.status < 500) break;
    } catch (e) { detail = String((e as Error)?.message || e); }
  }
  throw new Error(`Resend: ${detail}`);
}

serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  if (!(await cronAuthorized(req))) return json(401, { error: "unauthorized" });
  const t0 = Date.now();
  const body = await req.json().catch(() => ({}));
  const days = Math.min(60, Math.max(1, Number(body?.days) || DAYS));
  const since = t0 - days * 864e5;
  const seen = new Map<string, Outcome>();
  let problem = "", mails = 0, failed = 0, open: number | null = null;
  try {
    if (!RESEND_API_KEY) throw new Error("RESEND_API_KEY ontbreekt");
    let after = "";
    for (let page = 0; ; page++) {
      if (page >= MAX_PAGES || Date.now() - t0 > MAX_MS) { problem = `niet alles bekeken, gestopt na ${mails} mails`; break; }
      const j = await readPage(after);
      const rows = j.data || [];
      mails += rows.length;
      addPage(seen, rows);
      failed += countFailed(rows, t0 - 2 * 3600_000);
      const last = rows[rows.length - 1];
      if (!last || !j.has_more || parseAt(last.created_at) < since) break;
      after = String(last.id);
      await sleep(PACE_MS);
    }
  } catch (e) { problem = String((e as Error)?.message || e); }
  if (failed >= FAILED_ALERT) problem = [problem, `Resend kon ${failed} mails niet versturen in de laatste twee uur`].filter(Boolean).join("; ");
  // Ook na een storing halverwege: wat we wel zagen klopt, nieuwste eerst.
  if (seen.size) {
    const { data, error } = await supabase.rpc("record_mail_outcomes", { p_rows: [...seen.values()] });
    if (error) problem = [problem, `vastleggen: ${error.message}`].filter(Boolean).join("; ");
    else open = data;
  }
  try {
    await supabase.from("cron_health").insert({
      job_name: "check-mail-delivery", status: problem ? "degraded" : "success",
      duration_ms: Date.now() - t0, items_processed: mails, error_message: problem ? problem.slice(0, 500) : null,
    });
  } catch { /* logtabel mag de run nooit laten falen */ }
  return json(200, { ok: !problem, mails, addresses: seen.size, open, problem: problem || undefined });
});
