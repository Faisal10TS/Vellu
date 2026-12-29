// cron-watchdog — draait één keer per dag en controleert of elke bewaakte cron
// in de afgelopen N uur een geslaagde hartslag heeft gemeld. Mailt de beheerder
// zodra er één ontbreekt. Het alarmadres komt uit de ADMIN_ALERT_EMAIL-secret.
//
// 2026-08-18:
//  - send-reminders-digest toegevoegd. Die schreef al netjes naar cron_health
//    (bewezen: 4 hartslagen, laatste 3,4 uur geleden) maar werd door niemand
//    bewaakt, dus een stilstand was onzichtbaar.
//  - het privé-mailadres dat hier als vaste terugval in stond is eruit. Stond
//    ADMIN_ALERT_EMAIL niet ingesteld, dan ging de waarschuwing daarheen; nu
//    valt hij terug op een adres dat in de repo mag staan.
//
// 2026-08-22: eerste vals alarm van precies die digest-bewaking. De rij werd
//  door send-reminders alleen geschreven bij ≥1 verstuurde digest, dus op een
//  dag zonder afspraken voor morgen (zaterdag → zondag) was er geen hartslag en
//  meldde dit script "stale, 27.0h" terwijl alles gewoon draaide. Opgelost aan
//  de bron: send-reminders v17 schrijft de rij bij elke run in het 09/10-UTC-
//  venster, ook met nul digests. Hier alleen het verwachtingslabel aangescherpt.
//
// BEKENDE BEPERKING, sinds 2026-08-22 AFGEDEKT: deze functie kan zichzelf niet
// bewaken. Valt hij stil, dan is er ook niemand die dat constateert — precies
// wat er vier maanden lang gebeurd is toen pg_net ontbrak. Zichzelf aan
// MONITORED toevoegen lost dat niet op: een functie die niet draait, kan ook
// niet klagen dat hij niet draait. Daarom draait er nu op Vercel (andere
// infrastructuur, andere scheduler) api/cron-health-check.js: die kijkt
// dagelijks of ónze hartslag er is, trapt deze functie anders direct aan en
// schrijft zelf de hartslag 'vercel-cron-health-check' — die wij hier op onze
// beurt bewaken. De twee houden elkaar in de gaten; alleen als Supabase én
// Vercel tegelijk stil zijn, hoort niemand iets.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const ADMIN = Deno.env.get("ADMIN_ALERT_EMAIL") || "mirahventures@vellu.cc";

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

const MONITORED = [
  { name: "send-reminders", schedule: "daily 10:00", maxAgeHours: 25 },
  // Geschreven door send-reminders in het digest-venster (UTC-uur 9 en 10),
  // sinds v17 ook bij nul verstuurde digests — dus een ontbrekende rij betekent
  // echt dat de digest-code niet gedraaid heeft.
  { name: "send-reminders-digest", schedule: "daily 09:00-10:59 UTC (digest window)", maxAgeHours: 25 },
  { name: "send-followups", schedule: "daily 10:30", maxAgeHours: 25 },
  { name: "send-rebook-nudge", schedule: "daily 11:00", maxAgeHours: 25 },
  { name: "db-backup", schedule: "daily 03:00", maxAgeHours: 25 },
  // Draait elk uur, dus een gat van meer dan drie uur betekent dat er iets mis
  // is. Deze staat er nadrukkelijk bij: hij is zelf het vangnet onder de
  // betaal-webhook, en een vangnet zonder toezicht is geen vangnet.
  { name: "check-pending-payments", schedule: "hourly at :20", maxAgeHours: 3 },
  // Vooruitbetalen (sinds 2026-09-07): laat onbetaalde reserveringen vervallen
  // en herinnert vooraf. Stilstand = slots die eeuwig bezet blijven.
  { name: "prepay-watch", schedule: "hourly at :25", maxAgeHours: 3 },
  { name: "send-renewal-reminder", schedule: "daily", maxAgeHours: 25 },
  // De waakhond voor de waakhond (Vercel-cron, zie api/cron-health-check.js).
  // Hij schrijft 'error' als hij ónze hartslag stilgevallen vond — die rij
  // komt dan via de "errored"-tak hieronder in de mail die hij zelf heeft
  // afgedwongen. Vercel Hobby plant op het uur, niet de minuut: 11:30 kan tot
  // ~12:29 uitlopen, maar blijft binnen 25 uur.
  { name: "vercel-cron-health-check", schedule: "daily 11:30 UTC (Vercel)", maxAgeHours: 25 },
  // Verjaardagsmails (Vercel-cron 09:10 UTC, api/send-birthday-emails.js).
  // Schreef tot 05-10-2026 geen hartslag en stond hier niet: een stilstand
  // was onzichtbaar (E2-09). Vercel plant op het uur, dus ±09:10-09:59.
  { name: "send-birthday-emails", schedule: "daily 09:10 UTC (Vercel)", maxAgeHours: 25 },
  // Activatiemails (sinds 01-11-2026, pg_cron send-activation-nudges-daily
  // 14:00 UTC): schrijft bij elke run een hartslag, ook met 0 verstuurd, en
  // 'degraded' als een deel van de mails mislukte. Faisal: "add that it
  // alerts me". De waakhond draait om 12:00, dus de vorige run is dan 22 uur
  // oud — binnen de 25.
  { name: "send-activation-nudges", schedule: "daily 14:00 UTC", maxAgeHours: 25 },
  // Voorbije blokkades opruimen (sinds 02-12-2026, pg_cron
  // past-blocks-cleanup-hourly op :40 → purge_past_blocks_cron): schrijft elk
  // uur een hartslag, ook als geen salon de schakelaar aan heeft; 'degraded'
  // als het bij een deel van de salons mislukte (salon-id's in error_message).
  { name: "past-blocks-cleanup", schedule: "hourly at :40 (pg_cron)", maxAgeHours: 3 },
  // Vroege reviewmails (sinds 12-12-2026, pg_cron send-followups-early op
  // :07/:22/:37/:52): elke run een hartslag, ook zonder salons met een eigen
  // moment. Ligt hij stil, dan gaan die mails pas de dag erna (de dagrun).
  // Fouten zoeken we 24 uur terug (badLookbackHours): de waakhond draait één
  // keer per dag, en met 2 uur zag hij alleen de runs van 10:00-12:00 UTC.
  { name: "send-followups-early", schedule: "every 15 min at :07/:22/:37/:52 (pg_cron)", maxAgeHours: 2, badLookbackHours: 24 },
  // Nieuwsbrief in delen (sinds 27-12-2026, pg_cron newsletter-parts-hourly op
  // :10 → send-newsletter): elke run een hartslag, ook als er niets loopt.
  // Ligt hij stil, dan krijgt de rest van een grote klantenlijst niets.
  { name: "newsletter-parts", schedule: "hourly at :10 (pg_cron)", maxAgeHours: 3, badLookbackHours: 24 },
  // Komen de mails aan? (sinds 29-12-2026, pg_cron check-mail-delivery-hourly op
  // :50): elke run een hartslag. Ligt hij stil, dan ziet een salon niet meer dat
  // een klant geen bevestiging of herinnering kreeg.
  { name: "check-mail-delivery", schedule: "hourly at :50 (pg_cron)", maxAgeHours: 3, badLookbackHours: 24 },
];

// Alleen de planner (pg_cron met x-cron-secret uit de vault, of Vercel's
// api/cron-health-check.js met de CRON_SECRET-env) of een handmatige aanroep met
// x-internal-secret mag dit starten (audit E2-04). Zelfde check als de andere
// cron-functies.
const CRON_SECRET = Deno.env.get("CRON_SECRET") || "";
async function cronAuthorized(req) {
  const internal = req.headers.get("x-internal-secret") || "";
  if (internal && SUPABASE_SERVICE_KEY && internal === SUPABASE_SERVICE_KEY) return true;
  const cs = req.headers.get("x-cron-secret") || "";
  if (!cs) return false;
  if (CRON_SECRET && cs === CRON_SECRET) return true;
  try {
    const { data, error } = await supabase.rpc("cron_secret_ok", { p_secret: cs });
    return !error && data === true;
  } catch { return false; }
}

async function emailAdmin(subject, html) {
  if (!RESEND_API_KEY) return;
  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: "Vellu Monitoring <noreply@vellu.cc>",
      to: [ADMIN], subject, html,
    }),
  });
}

serve(async (req) => {
  if (!(await cronAuthorized(req))) {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: { "Content-Type": "application/json" } });
  }
  const issues = [];
  const nowMs = Date.now();

  for (const job of MONITORED) {
    const { data: last } = await supabase
      .from("cron_health")
      .select("ran_at, status, error_message, duration_ms, items_processed")
      .eq("job_name", job.name)
      .order("ran_at", { ascending: false })
      .limit(1);

    const lastRow = last?.[0];
    if (!lastRow) {
      issues.push({ job: job.name, type: "never_ran", detail: "No heartbeat ever recorded. Is the cron scheduled?" });
      continue;
    }
    const ageHours = (nowMs - new Date(lastRow.ran_at).getTime()) / 3_600_000;
    if (ageHours > job.maxAgeHours) {
      issues.push({
        job: job.name,
        type: "stale",
        detail: `Last heartbeat ${ageHours.toFixed(1)}h ago (threshold ${job.maxAgeHours}h). Expected: ${job.schedule}.`,
      });
      continue;
    }
    if (lastRow.status === "error") {
      issues.push({
        job: job.name,
        type: "errored",
        detail: `Last run failed: ${lastRow.error_message || "(no error message)"}`,
      });
      continue;
    }
    // Niet alleen de laatste rij: send-reminders draait elk uur, en een run om
    // 10:00 waarin elke herinnering mislukte verdween achter een latere run
    // zonder werk ('success', 0 verstuurd). Daarom ook een fout of gedeeltelijke
    // fout ('degraded') ergens in het bewaakte venster melden (E2-09).
    // Een job kan een eigen, ruimer venster voor fouten hebben (badLookbackHours).
    const badHours = (job as { badLookbackHours?: number }).badLookbackHours ?? job.maxAgeHours;
    const sinceIso = new Date(nowMs - badHours * 3_600_000).toISOString();
    const { data: bad } = await supabase
      .from("cron_health")
      .select("ran_at, status, error_message")
      .eq("job_name", job.name)
      .in("status", ["error", "degraded"])
      .gte("ran_at", sinceIso)
      .order("ran_at", { ascending: false })
      .limit(1);
    const badRow = bad?.[0];
    if (badRow) {
      issues.push({
        job: job.name,
        type: badRow.status === "error" ? "errored" : "degraded",
        detail: `${badRow.status === "error" ? "A run failed" : "A run partly failed"} at ${badRow.ran_at}: ${badRow.error_message || "(no error message)"}`,
      });
    }
  }

  try {
    await supabase.from("cron_health").insert({
      job_name: "cron-watchdog",
      status: "success",
      items_processed: issues.length,
    });
  } catch {}

  if (issues.length === 0) {
    return new Response(JSON.stringify({ ok: true, issues: [] }), { headers: { "Content-Type": "application/json" } });
  }

  const rowsHtml = issues.map(i =>
    `<tr><td style="padding:6px 12px;border-bottom:1px solid #eee;font-family:monospace;">${i.job}</td>` +
    `<td style="padding:6px 12px;border-bottom:1px solid #eee;color:#d32f2f;">${i.type}</td>` +
    `<td style="padding:6px 12px;border-bottom:1px solid #eee;">${i.detail}</td></tr>`
  ).join("");

  const html = `<div style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;padding:24px;">
    <h2 style="margin:0 0 8px;">⚠️ Vellu cron issues</h2>
    <p style="color:#666;margin:0 0 16px;">One or more scheduled jobs haven't reported a recent healthy heartbeat.</p>
    <table style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead><tr style="background:#f5f5f5;"><th style="text-align:left;padding:8px 12px;">Job</th><th style="text-align:left;padding:8px 12px;">Issue</th><th style="text-align:left;padding:8px 12px;">Detail</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <p style="color:#888;font-size:12px;margin-top:16px;">Check Supabase → Edge Functions → Logs for the affected function. Heartbeats are in the <code>cron_health</code> table.</p>
  </div>`;

  await emailAdmin(`⚠️ Vellu: ${issues.length} cron issue${issues.length > 1 ? "s" : ""}`, html);
  return new Response(JSON.stringify({ ok: false, issues }), { headers: { "Content-Type": "application/json" } });
});
