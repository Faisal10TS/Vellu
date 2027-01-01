// Verzonnen gegevens voor de beheerpagina (vellu.cc/admin): alles wat de
// admin_*-functies teruggeven. Geen echte salons, geen echte adressen.
const NU = Date.now(), uur = (n) => new Date(NU + n * 36e5).toISOString(), dag = (n) => uur(n * 24), datum = (n) => dag(n).slice(0, 10);
const id = (n) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;

// [naam, plaats, land, stand, plan, interval, dagen geleden, afspraken, omzet, medewerkers, laatst gezien (uur)]
const LIJST = [
  ["Studio Magnolia", "Den Haag", "NL", "paying", "professional", "monthly", 210, 1840, 61200, 4, -1],
  ["Coral Nails", "Kralendijk", "BQ", "paying", "professional", "monthly", 160, 1122, 40150, 3, -3],
  ["Salon Lavendel", "Utrecht", "NL", "paying", "starter", "yearly", 142, 655, 21890, 1, -26],
  ["Island Glow", "Oranjestad", "AW", "paying", "professional", "monthly", 120, 512, 23100, 2, -5],
  ["Brows by Mila", "Rotterdam", "NL", "paying", "starter", "monthly", 96, 301, 9800, 1, -9],
  ["Zeezicht Beauty", "Willemstad", "CW", "leaving", "professional", "monthly", 88, 188, 7400, 2, -70],
  ["Huid & Haar Atelier", "Leiden", "NL", "failed", "starter", "monthly", 75, 144, 5230, 1, -30],
  ["Lash Lounge", "Almere", "NL", "trial_ended", "professional", null, 41, 12, 420, 1, -310],
  ["Pure Skin Studio", "Philipsburg", "SX", "trialing", "professional", null, 9, 26, 1180, 2, -2],
  ["Nagelstudio Noor", "Delft", "NL", "trialing", "professional", null, 6, 1, 0, 1, -28],
  ["Bella Vista Spa", "Kralendijk", "BQ", "trialing", "professional", null, 12, 0, 0, 1, -286],
  ["Atelier Jasmijn", "Haarlem", "NL", "trialing", "professional", null, 2, 4, 90, 1, -4],
  ["Demo Salon", "Amsterdam", "NL", "comped", "professional", null, 230, 320, 12000, 3, -50],
  ["Oude Studio", "Breda", "NL", "cancelled", "starter", "monthly", 180, 77, 2900, 1, -900],
];
const MRR = { starter: 19, professional: 35 }, KLASSE = { leaving: "paying", failed: "past_due", trial_ended: "past_due" };
const STATUS = { paying: "active", leaving: "active", comped: "active", trialing: "trialing", failed: "past_due", trial_ended: "past_due", cancelled: "cancelled" };
const mail = (naam) => naam.toLowerCase().replace(/[^a-z]+/g, "") + "@example.test", slug = (naam) => naam.toLowerCase().replace(/[^a-z]+/g, "-");
const S = LIJST.map(([naam, plaats, land, stand, plan, interval, oud, afspraken, omzet, team, gezien], i) => ({ id: id(i), i, naam, plaats, land, stand, plan, interval, oud, afspraken, omzet, team, gezien }));
const basis = (s) => ({ id: s.id, business_name: s.naam, slug: slug(s.naam) });

const facturen = [];
for (const s of S.filter((x) => ["paying", "leaving", "failed", "cancelled"].includes(x.stand))) {
  const jaar = s.interval === "yearly", prijs = MRR[s.plan] * (jaar ? 10 : 1), nl = s.land === "NL";
  for (let d = s.oud - 14; d > (s.stand === "cancelled" ? 60 : 0); d -= jaar ? 400 : 30) facturen.push({ d, s, prijs, nl });
}
facturen.sort((a, b) => b.d - a.d);
const invoices = facturen.map(({ d, s, prijs, nl }, i) => ({
  invoice_number: `VEL-2026-${String(i + 1).padStart(4, "0")}`, issued_on: datum(-d), salon_id: s.id, business_name: s.naam, country_code: s.land, plan: s.plan, billing_interval: s.interval,
  amount_excl_vat: nl ? +(prijs / 1.21).toFixed(2) : prijs, vat_amount: nl ? +(prijs - prijs / 1.21).toFixed(2) : 0, total_eur: prijs, vat_treatment: nl ? "nl_vat" : "outside_eu", mollie_payment_id: `tr_voorbeeld${i}`,
})).reverse();

const betalend = S.filter((s) => s.stand === "paying"), mrr = betalend.reduce((t, s) => t + (s.interval === "yearly" ? (MRR[s.plan] * 10) / 12 : MRR[s.plan]), 0);
const TAKEN = ["newsletter-parts", "check-mail-delivery", "send-reminders", "send-reminders-digest", "send-followups", "send-rebook-nudge", "db-backup", "check-pending-payments", "prepay-watch", "send-renewal-reminder", "vercel-cron-health-check", "send-birthday-emails", "send-activation-nudges", "cron-watchdog", "past-blocks-cleanup", "send-followups-early"];

// Notities: een kleine nagebouwde tabel, zodat bewaren en wissen echt werkt.
const notitieTabel = () => {
  let n = 9, rijen = [{ id: "nt1", owner_id: id(4), kind: "note", body: "Belde maandag: twee weken dicht, begint daarna weer.", created_at: dag(-2) }, { id: "nt2", owner_id: id(0), kind: "found_via", body: "instagram", created_at: dag(-40) }, { id: "nt3", owner_id: id(2), kind: "found_via", body: "instagram", created_at: dag(-39) }, { id: "nt4", owner_id: id(1), kind: "found_via", body: "outreach", created_at: dag(-38) }];
  const nieuw = (r) => { rijen.unshift({ id: `nt${++n}`, created_at: new Date().toISOString(), ...r }); return rijen[0].id; };
  return {
    admin_salon_notes_list: () => rijen.map((r) => ({ ...r })),
    admin_salon_note_add: (a) => nieuw({ owner_id: a.p_owner, kind: "note", body: a.p_body }),
    admin_salon_note_delete: (a) => { const voor = rijen.length; rijen = rijen.filter((r) => !(r.id === a.p_id && r.kind === "note")); return rijen.length < voor; },
    admin_salon_found_via: (a) => { rijen = rijen.filter((r) => !(r.owner_id === a.p_owner && r.kind === "found_via")); if (a.p_source) nieuw({ owner_id: a.p_owner, kind: "found_via", body: a.p_source }); return true; },
  };
};

export const beheerGegevens = ({ storing = false } = {}) => ({
  ...notitieTabel(),
  // Alleen Brows by Mila (4) is stiller dan normaal: 3 in plaats van 11.
  admin_salon_activity: S.map((s) => { const normaal = Math.round((s.afspraken / s.oud) * 14); return { owner_id: s.id, new_14d: s.i === 4 ? 3 : ["trial_ended", "cancelled"].includes(s.stand) ? 0 : normaal, usual_14d: s.oud < 28 ? null : s.i === 4 ? 11 : normaal }; }),
  // Bezoeken en wie de afspraak maakte; Bella Vista Spa (10) heeft nog niets.
  admin_booking_sources: S.map((s) => { const stil = ["trial_ended", "cancelled"].includes(s.stand), n = stil ? 0 : Math.round((s.afspraken / s.oud) * 30), online = Math.round(n * [0.7, 0.4, 0.9, 0.2][s.i % 4]); return { owner_id: s.id, visits_30d: s.i === 9 ? 6 : online * [5, 9, 4, 12][s.i % 4], online_30d: online, salon_30d: n - online, since: datum(-12) }; }),
  admin_overview: [{ total_salons: S.length, salons_last_7d: 2, total_appointments: 5202, appointments_last_30d: 611, total_staff: 23, total_clients: 2140, avg_appointments_per_salon: 371 }],
  admin_salons_list: S.map((s) => ({ ...basis(s), email: mail(s.naam), city: s.plaats, country_code: s.land, plan: s.plan, subscription_status: STATUS[s.stand], deactivated_at: null, deactivated_reason: null,
    total_revenue: s.omzet, staff_count: s.team, appt_count: s.afspraken, completed_count: Math.round(s.afspraken * 0.86), upcoming_count: Math.round(s.afspraken * 0.05), cancelled_count: Math.round(s.afspraken * 0.05), no_show_count: Math.round(s.afspraken * 0.02),
    last_seen: uur(s.gezien), last_activity: s.afspraken ? uur(s.gezien - 6) : null, created_at: dag(-s.oud), google_connected: s.i % 3 === 0, referral_code: `CODE${s.i}`, referred_by: s.i === 8 ? id(1) : null })),
  admin_recent_signups: S.filter((s) => s.oud <= 30).sort((a, b) => a.oud - b.oud).map((s) => ({ ...basis(s), email: mail(s.naam), city: s.plaats, created_at: dag(-s.oud), referred_by_name: s.i === 8 ? "Coral Nails" : null })),
  admin_cron_summary: TAKEN.map((job_name, i) => ({ job_name, last_ran_at: uur(storing && job_name === "db-backup" ? -52 : /check-|prepay|past-|early|parts/.test(job_name) ? -0.6 : -7 - (i % 5)), last_status: "success", runs_last_7d: /check-|prepay|past-|early/.test(job_name) ? 168 : 7,
    errors_last_7d: job_name === "send-followups" ? 1 : 0, total_items_processed_7d: (i * 37) % 260, last_error: null, last_error_7d: job_name === "send-followups" ? "timeout after 30s" : null, last_error_at_7d: job_name === "send-followups" ? dag(-3) : null })),
  admin_revenue_timeline: Array.from({ length: 30 }, (_, i) => i).flatMap((i) => [["NL", 900], ["BQ", 620], ["CW", 180]].map(([country_code, m]) => ({ day: datum(-i), country_code, revenue: (new Date(NU - i * 864e5).getDay() ? 1 : 0.1) * Math.round(m * (0.6 + ((i * 7 + m) % 11) / 12)) }))),
  admin_billing_overview: [{ mrr_eur: mrr, arr_eur: mrr * 12, paying_count: betalend.length, churning_count: 1, trialing_count: 4, comped_count: 1, trials_ending_14d: 4, collected_total_eur: invoices.reduce((t, f) => t + f.total_eur, 0), collected_30d_eur: invoices.filter((f) => f.issued_on >= datum(-30)).reduce((t, f) => t + f.total_eur, 0), invoices_count: invoices.length }],
  admin_subscriptions_list: S.map((s) => ({ ...basis(s), plan: s.plan, classification: KLASSE[s.stand] || s.stand, churning: s.stand === "leaving", billing_interval: s.interval, mrr_eur: s.stand === "paying" ? (s.interval === "yearly" ? (MRR[s.plan] * 10) / 12 : MRR[s.plan]) : 0,
    plan_expires_at: s.stand === "failed" ? dag(-3) : s.stand === "cancelled" ? dag(-40) : s.interval ? dag(((s.i * 5) % 26) + 3) : null, trial_ends_at: s.interval ? null : s.stand === "trial_ended" ? dag(-27) : s.stand === "comped" ? null : dag(14 - s.oud) })),
  admin_app_ratings: [[0, 5, "Fijn dat alles op één plek staat.", "Een overzicht per medewerker.", true, true], [1, 5, "My clients book by themselves now.", null, true, false], [4, 4, "Duidelijk en rustig.", "Kleinere knoppen in de agenda.", false, false]].map(([i, rating, liked, missing, allow_public, published]) => ({ owner_id: id(i), slug: slug(S[i].naam), business_name: S[i].naam, is_demo: false, city: S[i].plaats, country_code: S[i].land, updated_at: dag(-10 - i), rating, liked, missing, allow_public, published })),
  admin_rating_invites: S.slice(0, 9).map((s) => ({ owner_id: s.id, business_name: s.naam, email: mail(s.naam), sent_at: s.i < 6 ? dag(-20) : null, opened_at: s.i < 5 ? dag(-19) : null, answered_at: [0, 1, 4].includes(s.i) ? dag(-10 - s.i) : null, sent_count: 1 })),
  admin_rating_site_visibility: true,
  admin_subscription_invoices: invoices,
  admin_subscription_cancellations: [{ id: "c1", owner_id: id(5), business_name: S[5].naam, plan: "professional", billing_interval: "monthly", reason: "too_expensive", note: "We gaan verhuizen en beginnen later opnieuw.", mode: "period_end", access_until: dag(28), created_at: dag(-4) }, { id: "c2", owner_id: id(13), business_name: S[13].naam, plan: "starter", billing_interval: "monthly", reason: null, note: null, mode: "period_end", access_until: dag(-40), created_at: dag(-66) }],
  admin_onboarding: S.filter((s) => s.oud <= 45 || s.i < 2).map((s) => ({ ...basis(s), email: mail(s.naam), country_code: s.land, created_at: dag(-s.oud), last_seen: uur(s.gezien), visible_services: s.i === 10 ? 0 : 12, services: s.i === 10 ? 3 : 12, appts: s.afspraken, last_import_status: s.i === 10 ? "failed" : null, last_import_at: s.i === 10 ? dag(-11) : null, last_import_found: s.i === 10 ? 0 : null, last_import_added: null })),
  admin_price_list_imports: [{ id: "p1", owner_id: id(10), business_name: S[10].naam, status: "failed", services_found: 0, services_added: 0, applied_at: null, created_at: dag(-11), files: [{ path: "x/1.jpg", type: "image/jpeg" }] }, { id: "p2", owner_id: id(8), business_name: S[8].naam, status: "ok", services_found: 24, services_added: 22, applied_at: dag(-8), created_at: dag(-8), files: [{ path: "x/2.pdf", type: "application/pdf" }] }],
  admin_payment_events: [[6, "recurring.failed", "failed", 19, -3], [7, "first.expired", "expired", 0, -5], ...[0, 1, 3, 4, 0, 1, 3, 4, 0, 1, 3, 4].map((i, k) => [i, "recurring.paid", "paid", MRR[S[i].plan], -6 - k * 7]), [2, "oneoff.paid", "paid", 190, -100]].map(([i, event_type, status, amount_eur, d], k) => ({ id: `e${k}`, owner_id: id(i), ...basis(S[i]), id_: undefined, event_type, status, amount_eur, mollie_payment_id: `tr_gebeurtenis${k}`, description: null, created_at: dag(d) })).map(({ id_, ...e }, k) => ({ ...e, id: `e${k}` })),
  admin_lifecycle_emails: [[10, "halfway", -3], [10, "no_services", -10], [9, "no_bookings", -2], [7, "trial_expired", -27], [7, "trial_ending", -30]].map(([i, kind, d]) => ({ owner_id: id(i), kind, sent_at: dag(d) })),
  admin_salon_logins: S.map((s) => ({ owner_id: s.id, login_email: s.i === 4 ? "mila.brows@example.test" : mail(s.naam), profile_email: mail(s.naam), salon_email: mail(s.naam), last_sign_in_at: uur(s.gezien - 40), sessions_30d: s.gezien > -200 ? 1 : 0, session_last_at: uur(s.gezien), recovery_sent_at: null, email_confirmed_at: dag(-s.oud), banned_until: null })),
  admin_pay_links: [{ id: "l1", owner_id: id(6), purpose: "payment_failed", plan: "starter", billing_interval: "monthly", created_at: dag(-3), expires_at: dag(4), opened_at: dag(-2), used_at: null, payments_created: 0, last_payment_status: null }, { id: "l2", owner_id: id(2), purpose: "renewal_reminder", plan: "starter", billing_interval: "yearly", created_at: dag(-12), expires_at: dag(-5), opened_at: dag(-12), used_at: dag(-11), payments_created: 1, last_payment_status: "paid" }],
  // Coral Nails: 3 komende afspraken; Pure Skin Studio krijgt zelf ook geen mail.
  admin_mail_problems: [[8, 0, 1, "salon"], [1, 3, 41, null], [0, 1, 6, null], [3, 0, 2, null]].map(([i, upcoming, clients, salon_mail]) => ({ owner_id: id(i), business_name: S[i].naam, upcoming, clients, salon_mail })),
  admin_newsletters: [{ id: "n1", owner_id: id(1), business_name: S[1].naam, subject: "Openingstijden in januari", status: storing ? "paused" : "sending", paused_reason: storing ? "bounces" : null, sent: 500, total: 1180, bounced: storing ? 31 : 9, suppressed: 4, complained: 0, failed: 0, skipped: 12, checked_at: uur(-2), next_part_at: uur(16), created_at: dag(-1) }, { id: "n2", owner_id: id(0), business_name: S[0].naam, subject: "Nieuwe behandelingen", status: "done", paused_reason: null, sent: 412, total: 412, bounced: 6, suppressed: 0, complained: 0, failed: 0, skipped: 3, checked_at: dag(-12), next_part_at: null, created_at: dag(-15) }],
});

// Rare gevallen: een salon waar nog niets is ingevuld, een betaling en een
// opzegging van een verwijderde salon, en taken die mislukten of nooit draaiden.
export const rareGegevens = () => {
  const G = beheerGegevens(), leeg = id(90), weg = id(91), basisLeeg = { id: leeg, business_name: null, slug: "zonder-naam" };
  const eerste = (k) => G[k][0], niets = (r) => Object.fromEntries(Object.keys(r).map((k) => [k, null]));
  G.admin_salons_list.push({ ...niets(eerste("admin_salons_list")), ...basisLeeg, email: "leeg@example.test", created_at: dag(-1), staff_count: 0, appt_count: 0, total_revenue: 0 });
  G.admin_subscriptions_list.push({ ...niets(eerste("admin_subscriptions_list")), ...basisLeeg, classification: "none", churning: false, mrr_eur: 0 });
  G.admin_recent_signups.push({ ...niets(eerste("admin_recent_signups")), ...basisLeeg, email: "leeg@example.test", created_at: dag(-1) });
  G.admin_onboarding.push({ ...niets(eerste("admin_onboarding")), ...basisLeeg, email: "leeg@example.test", created_at: dag(-1), visible_services: 0, services: 0, appts: 0 });
  G.admin_payment_events.push({ ...eerste("admin_payment_events"), id: "e90", owner_id: weg, business_name: null, slug: null, amount_eur: null });
  G.admin_subscription_cancellations.push({ ...niets(eerste("admin_subscription_cancellations")), id: "c90", owner_id: weg, created_at: dag(-9) });
  G.admin_salon_activity = [...G.admin_salon_activity.slice(2), { owner_id: leeg, new_14d: 0, usual_14d: null }, { owner_id: id(3), new_14d: 0, usual_14d: null }];
  G.admin_booking_sources = [{ owner_id: weg, visits_30d: 9, online_30d: 1, salon_30d: 0, since: null }, { owner_id: leeg, visits_30d: 0, online_30d: 0, salon_30d: 1, since: null }, { owner_id: id(3), visits_30d: 12, online_30d: 40, salon_30d: 0, since: null }];
  G.admin_salon_logins = G.admin_salon_logins.slice(1);
  const taak = (naam, o) => Object.assign(G.admin_cron_summary.find((j) => j.job_name === naam), o);
  taak("send-reminders", { last_status: "error", last_error: "geen verbinding", errors_last_7d: 1 }); taak("prepay-watch", { last_status: "degraded" }); taak("db-backup", { last_ran_at: uur(-60) });
  G.admin_cron_summary = G.admin_cron_summary.filter((j) => j.job_name !== "send-birthday-emails");
  return G;
};
