// Platform admin dashboard. Gated by the `is_admin()` SQL function — every
// admin_* RPC it calls (zie `calls` in loadAll) raises 'forbidden' unless
// auth.uid() is in the app_admins table. So the frontend route check is
// just a UX fast-fail; security sits in the DB.
//
// Lazy-loaded from App.jsx so the ~10KB of admin-only code isn't in the
// bundle a regular owner or customer downloads.

import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { placeOf, useTabHistory } from "./tabHistory.js";
import { supabase } from "./supabase.js";
import { useTheme, ACCENT, AT, Layout, NavIcon, useDashboardScrollbars, currencyForCountry, onAccentInk, selRing,
  setFormatRegion, tzFor,
} from "./shared.jsx";
import { useAppFonts } from "./appFonts.js";
import { SetProvider, SetSection, SetRow, SetMore, SetSwitch, SetChips, SetNote, SetButton, useSetUI } from "./settingsUI.jsx";
import { AdminShell, StatusPill, StatusBar, Tile, Tiles, RevenueLines, ArrowRight, ChevronRight, DISP, MONO } from "./adminUI.jsx";
import { Star } from "./RateVellu.jsx";

const fmtEur = (n) => `€${Math.round(Number(n) || 0).toLocaleString("nl-NL")}`;
// Omzet van salons staat in hun eigen munt (NL €, Bonaire $, Curaçao XCG …):
// nooit bij elkaar optellen, nooit als euro tonen (review 12-11-2026: de
// homepage-kaart telde €19.737 + $13.132 + XCG 50 op tot "€32.919").
const fmtCur = (countryCode, n) => `${currencyForCountry(countryCode).symbol}${Math.round(Number(n) || 0).toLocaleString("nl-NL")}`;
// Bedragen per munt: [{ code, symbol, total }], euro eerst, daarna de grootste.
function totalsByCurrency(rows, amountOf) {
  const m = new Map();
  for (const r of rows) {
    const cur = currencyForCountry(r.country_code);
    const t = m.get(cur.code) || { code: cur.code, symbol: cur.symbol, total: 0 };
    t.total += Number(amountOf(r)) || 0;
    m.set(cur.code, t);
  }
  return [...m.values()].sort((a, b) => (b.code === "EUR") - (a.code === "EUR") || b.total - a.total);
}
const localIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
// Spiegel van NO_BOOKINGS_AFTER_DAYS in supabase/functions/send-activation-nudges
// (samen wijzigen; stond hier tot 01-01-2027 nog op 4). Zelfde telling ook:
// kalenderdagen op de klok van de salon, niet blokken van 24 uur. De eigen
// tijdzone van een salon in de VS zit niet in deze gegevens, dan geldt Eastern.
const NO_BOOKINGS_AFTER_DAYS = 3;
const daysSinceSignup = (o, now) => {
  if (!o.created_at) return 0;
  const day = (x) => Date.parse(new Date(x).toLocaleDateString("en-CA", { timeZone: tzFor(o.country_code), year: "numeric", month: "2-digit", day: "2-digit" }) + "T12:00:00Z");
  return Math.round((day(now) - day(o.created_at)) / 864e5);
};

// Cron health: na hoeveel uur zonder hartslag een job als "gestopt" telt.
// Spiegel van MONITORED in supabase/functions/cron-watchdog/index.ts (daar
// mailt de waakhond); cron-watchdog zelf wordt door api/cron-health-check.js
// bewaakt, ook op 25 uur. Een job die hier ontbreekt telt 25 uur. Nieuwe job
// in MONITORED? Zet hem hier ook neer, dan valt hij op als hij nooit draaide.
const CRON_MAX_AGE_H = {
  "send-reminders": 25, "send-reminders-digest": 25, "send-followups": 25, "send-rebook-nudge": 25,
  "db-backup": 25, "check-pending-payments": 3, "prepay-watch": 3, "send-renewal-reminder": 25,
  "vercel-cron-health-check": 25, "send-birthday-emails": 25, "send-activation-nudges": 25, "cron-watchdog": 25,
  "past-blocks-cleanup": 3, "send-followups-early": 2, "newsletter-parts": 3,
  "check-mail-delivery": 3,
};
// Stand van één job: "down" (rood: laatste run faalde, te lang stil of nooit
// gedraaid), "recovered" (oranje: fout of gedeeltelijk mislukt in de laatste 7
// dagen, laatste run ok) of "ok".
// `at` = het moment waarop de cijfers zijn opgehaald, NIET de klok van nu.
// 13-11-2026: een dashboard dat sinds 10:30 openstond kleurde om 14:30 vier
// jobs rood ("no run for 3 hours") terwijl ze elk uur gewoon draaiden: de
// klok liep door, de cijfers niet. Oude cijfers kunnen alleen zeggen wat er
// op het moment van ophalen waar was.
function cronState(j, at) {
  const maxH = CRON_MAX_AGE_H[j.job_name] ?? 25;
  const ageH = j.last_ran_at ? Math.max(0, at - new Date(j.last_ran_at).getTime()) / 3_600_000 : Infinity;
  const stale = ageH > maxH;
  const failed = j.last_status === "error";
  const level = j.missing || stale || failed ? "down" : (j.last_status === "degraded" || j.errors_last_7d > 0) ? "recovered" : "ok";
  return { level, stale, failed, ageH, maxH };
}
// Op de cent, voor de boekhouding (factuurlijst, btw-kaart).
const fmtEur2 = (n) => `€${(Number(n) || 0).toLocaleString("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
// Periodesleutel uit een factuurdatum "YYYY-MM-DD".
const periodKeyOf = (kind, iso) => {
  const s = String(iso || "");
  const yy = s.slice(0, 4), mm = Number(s.slice(5, 7)) || 1;
  return kind === "month" ? `${yy}-${String(mm).padStart(2, "0")}` : kind === "quarter" ? `${yy}-Q${Math.floor((mm - 1) / 3) + 1}` : yy;
};
const periodLabelOf = (kind, key) => {
  if (kind === "month") { const [yy, mm] = key.split("-"); return new Date(Number(yy), Number(mm) - 1, 1).toLocaleDateString("en-US", { month: "short", year: "numeric" }); }
  if (kind === "quarter") { const [yy, q] = key.split("-"); return `${q} ${yy}`; }
  return key;
};
// Opzegredenen: dezelfde sleutels als CANCEL_REASON_OPTIONS (OwnerApp) en de
// check op subscription_cancellations.reason.
const CANCEL_REASON_LABEL = {
  too_expensive: "Too expensive",
  not_enough_bookings: "Not enough clients or bookings yet",
  missing_feature: "Missing a feature",
  other_app: "Switching to another app",
  closing_business: "Closing or pausing the business",
  other: "Something else",
};
const cancelReasonLabel = (r) => (r ? CANCEL_REASON_LABEL[r] || r : "No reason given");
const isNlVat = (inv) => inv.vat_treatment === "nl_vat";
const treatmentLabel = (inv) => isNlVat(inv) ? "NL btw 21% (rubriek 1a)" : "Buiten de EU (niet in de aangifte)";

// Excel (eigen schrijver src/xlsx.js) en CSV van de facturen van één periode.
async function downloadInvoicesXlsx(invoices, periodLabel, fileKey) {
  const { buildXlsx, saveXlsx } = await import("./xlsx.js");
  const head = ["Factuurdatum", "Factuurnummer", "Salon", "Land", "Btw-nummer salon", "KvK salon", "Plan", "Interval", "Periode van", "Periode tot", "Omzet excl. btw", "Btw-tarief", "Btw", "Totaal", "Btw-behandeling", "Mollie-betaling"].map((v) => ({ v, s: "header" }));
  const body = invoices.map((i) => [
    { d: i.issued_on }, i.invoice_number || "", i.business_name || "", i.country_code || "", i.salon_btw_id || "", i.salon_kvk || "",
    i.plan || "", i.billing_interval || "", i.period_start ? { d: i.period_start } : "", i.period_end ? { d: i.period_end } : "",
    { v: r2(i.amount_excl_vat), s: "money" }, isNlVat(i) ? `${Math.round((Number(i.vat_rate) || 0) * 100)}%` : "—",
    { v: r2(i.vat_amount), s: "money" }, { v: r2(i.total_eur), s: "money" }, treatmentLabel(i), i.mollie_payment_id || "",
  ]);
  const last = body.length + 1;
  const sum = (col, v) => (body.length ? { f: `SUM(${col}2:${col}${last})`, v: r2(v), s: "moneyTotal" } : { v: 0, s: "moneyTotal" });
  const tot = (k) => invoices.reduce((s, i) => s + (Number(i[k]) || 0), 0);
  const totalRow = [null, null, null, null, null, null, null, null, null, { v: "Totaal", s: "textTotal" }, sum("K", tot("amount_excl_vat")), null, sum("M", tot("vat_amount")), sum("N", tot("total_eur")), null, null];
  const nl = invoices.filter(isNlVat), out = invoices.filter((i) => !isNlVat(i));
  const nlEx = r2(nl.reduce((s, i) => s + (Number(i.amount_excl_vat) || 0), 0));
  const nlVat = r2(nl.reduce((s, i) => s + (Number(i.vat_amount) || 0), 0));
  const outTot = r2(out.reduce((s, i) => s + (Number(i.total_eur) || 0), 0));
  const summary = [
    [{ v: "Btw-aangifte — abonnementsomzet Vellu", s: "title" }],
    ["Periode", null, periodLabel],
    [],
    [{ v: "Rubriek", s: "header" }, { v: "", s: "header" }, { v: "Omzet", s: "header" }, { v: "Btw", s: "header" }, { v: "Facturen", s: "header" }],
    ["1a Leveringen/diensten belast met hoog tarief", null, { v: nlEx, s: "money" }, { v: nlVat, s: "money" }, { v: nl.length, s: "int" }],
    ["Afgerond in hele euro's (in je voordeel)", null, { v: Math.floor(nlEx), s: "int" }, { v: Math.floor(nlVat), s: "int" }],
    [],
    ["Buiten de EU — niet in de aangifte", null, { v: outTot, s: "money" }, null, { v: out.length, s: "int" }],
    [],
    [{ v: "Rubriek 4a/4b en 5b komen uit je inkoopfacturen (Vercel, Supabase, Resend, Anthropic e.d.), niet uit Vellu.", s: "muted" }],
    [{ v: "Facturen naar een salon buiten Nederland mét btw erop: die btw staat op de factuur en moet je afdragen (art. 37 Wet OB).", s: "muted" }],
    [{ v: "Vellu geeft geen fiscaal advies; laat de aangifte zo nodig controleren door een boekhouder.", s: "muted" }],
  ];
  const sheets = [
    { name: "Btw-aangifte", cols: [44, 4, 14, 12, 10], rows: summary, landscape: false },
    { name: "Facturen", cols: [12, 15, 24, 6, 18, 11, 12, 9, 12, 12, 14, 9, 11, 12, 30, 24], rows: [head, ...body, totalRow], freeze: true, filter: Math.max(1, last), printTitleRow: 1, header: `Facturen Vellu · ${periodLabel}`, footer: "Pagina &P / &N" },
  ];
  saveXlsx(`vellu-facturen-${fileKey}.xlsx`, buildXlsx({ sheets, currencySymbol: "€" }));
}
function downloadInvoicesCsv(invoices, fileKey) {
  const money = (n) => r2(n).toFixed(2).replace(".", ",");
  const esc = (v) => { const s = String(v ?? ""); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [
    ["Factuurdatum", "Factuurnummer", "Salon", "Land", "Btw-nummer salon", "KvK salon", "Plan", "Interval", "Periode van", "Periode tot", "Omzet excl. btw", "Btw-tarief", "Btw", "Totaal", "Btw-behandeling", "Mollie-betaling"],
    ...invoices.map((i) => [i.issued_on, i.invoice_number, i.business_name, i.country_code, i.salon_btw_id, i.salon_kvk, i.plan, i.billing_interval, i.period_start, i.period_end,
      money(i.amount_excl_vat), isNlVat(i) ? `${Math.round((Number(i.vat_rate) || 0) * 100)}%` : "", money(i.vat_amount), money(i.total_eur), treatmentLabel(i), i.mollie_payment_id]),
  ].map((row) => row.map(esc).join(";")).join("\r\n");
  const blob = new Blob(["﻿" + lines], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = `vellu-facturen-${fileKey}.csv`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—";
// Wat er naast "done" en "upcoming" nog in het afsprakentotaal zit, zodat de
// regel optelt (admin_salons_list, 19-12-2026): geannuleerd, no-show, en
// voorbije afspraken die nog op bevestigd staan. Een rest die daar niet in
// past (nieuwe status) komt als "other". Leeg als er niets bij hoeft.
const apptRestOf = (s) => {
  const parts = [
    [s.cancelled_count || 0, "cancelled"],
    [s.no_show_count || 0, "no-show"],
    [s.past_open_count || 0, "not marked"],
  ];
  const counted = (s.completed_count || 0) + (s.upcoming_count || 0) + parts.reduce((t, [n]) => t + n, 0);
  const other = (s.appt_count || 0) - counted;
  if (other > 0) parts.push([other, "other"]);
  // Getal en woord aan elkaar (harde spatie): de regel breekt nooit tussen "1" en "no-show".
  return parts.filter(([n]) => n > 0).map(([n, label]) => `${n}\u00a0${label}`).join(" · ");
};
const APPT_REST_TITLE = "Not marked: in the past, but not set to done or no-show.";
const fmtDateTime = (iso) => iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
// `base`: waartegen "geleden" gerekend wordt (standaard nu; de cron-tab geeft
// het ophaalmoment mee). Nooit negatief bij een paar seconden klokverschil.
const relTime = (iso, base = Date.now()) => {
  if (!iso) return "—";
  const ms = Math.max(0, base - new Date(iso).getTime());
  const h = ms / 3_600_000;
  if (h < 1) return `${Math.round(h * 60)}m ago`;
  if (h < 24) return `${Math.round(h)}h ago`;
  const d = h / 24;
  if (d < 30) return `${Math.round(d)}d ago`;
  return fmtDate(iso);
};

// Coloured pill for a salon's subscription state. `churning` (cancel at period
// end) overrides — a still-paying-but-leaving customer is the one to chase.
// `everPaid`: de salon heeft ooit een factuur betaald. past_due zonder ooit te
// betalen = de proef is afgelopen zonder dat er een plan gekozen werd (de
// win-back-lijst); past_due na eerdere betalingen = een afschrijving mislukte.
function statusBadge(classification, churning, c, accent, everPaid = false) {
  if (churning) return { label: "leaving", color: c.danger };
  switch (classification) {
    case "paying": return { label: "paying", color: c.success };
    case "trialing": return { label: "trial", color: accent };
    case "comped": return { label: "free", color: c.textSub };
    case "cancelled": return { label: "cancelled", color: c.danger };
    case "expired": return { label: "expired", color: c.danger };
    case "past_due": return everPaid ? { label: "payment failed", color: c.danger } : { label: "trial ended", color: c.warning };
    case "none": return { label: "no trial", color: c.textMuted };
    default: return { label: classification || "none", color: c.textMuted };
  }
}
// Zelfde woorden als statusBadge, voor een kale subscription_status.
const statusText = (status, everPaid) => status === "past_due" ? (everPaid ? "payment failed" : "trial ended") : status === "trialing" ? "trial" : status || "no trial";
// Automatische mails over het account (admin_lifecycle_emails): soort → tekst.
const EMAIL_KIND_LABEL = {
  no_services: "Activation: add your services",
  no_bookings: "Activation: get your first bookings",
  halfway: "Activation: halfway through the trial",
  trial_ending: "Trial ends in 3 days",
  trial_expired: "Trial has ended",
  trial_autopay_ending: "Auto-pay starts in 3 days",
  trial_autopay_today: "Auto-pay charged today",
  renewal: "Yearly plan: renew now",
};
const emailKindLabel = (k) => EMAIL_KIND_LABEL[k] || k;
// Lange lijsten (Revenue: abonnementen, Payments, Pay links; tab Salons):
// eerst 10 regels, Show more geeft er 10 bij. Zoeken en sorteren werken op
// de hele lijst, het afknippen komt pas daarna.
const ROWS_STEP = 10;
// Betaallinks (admin_pay_links): mail waar de link in stond → tekst.
const PAY_LINK_LABEL = {
  payment_failed: "Payment failed",
  renewal_reminder: EMAIL_KIND_LABEL.renewal,
  trial_ending: EMAIL_KIND_LABEL.trial_ending,
  trial_expired: EMAIL_KIND_LABEL.trial_expired,
};
// Sinds send-emails v86 (08-12-2026 16:21 UTC) krijgen deze herinneringen
// (renewal_reminder_log-soort → pay_links.purpose) altijd een betaallink.
// payment_failed staat niet in een log, die kan hier niet gecontroleerd worden.
const PAY_LINKS_SINCE = Date.parse("2026-12-08T16:21:00Z");
const PAY_LINK_OF_KIND = { renewal: "renewal_reminder", trial_ending: "trial_ending", trial_expired: "trial_expired" };
// Salons-tab: eerste klik op een kolom sorteert tekst/status oplopend, getallen en datums aflopend.
const SORT_DEFAULT_DIR = { name: 1, status: 1, staff: -1, appts: -1, revenue: -1, seen: -1, booking: -1, created: -1 };
const EMAIL_KIND_SHORT = {
  no_services: "Add services", no_bookings: "First bookings", halfway: "Halfway", trial_ending: "Trial ends soon", trial_expired: "Trial ended",
  trial_autopay_ending: "Auto-pay soon", trial_autopay_today: "Auto-pay today", renewal: "Renew (yearly)",
};
// Mollie-gebeurtenis → { label, tone } in gewone woorden.
function paymentLabel(e) {
  const zero = Number(e.amount_eur) === 0;
  switch (e.event_type) {
    case "first_payment.created": return { label: "Checkout opened, no result yet", tone: "muted" };
    case "first.paid": return zero ? { label: "Auto-pay set up (card linked, €0)", tone: "ok" } : { label: "First payment", tone: "ok" };
    case "first.expired": return { label: "Checkout not finished", tone: "warn" };
    case "oneoff.paid": return { label: "Yearly payment", tone: "ok" };
    case "oneoff.expired": return { label: "Yearly checkout not finished", tone: "warn" };
    case "recurring.paid": return { label: "Monthly charge", tone: "ok" };
    case "recurring.failed": return { label: "Charge failed", tone: "bad" };
    case "subscription.changed": return { label: "Subscription changed", tone: "muted" };
    default: return { label: e.event_type, tone: e.status === "paid" ? "ok" : e.status === "failed" ? "bad" : e.status === "expired" ? "warn" : "muted" };
  }
}
// De "checkout geopend"-regel van een betaling die daarna betaald of
// verlopen is, zegt niets extra: weg. Wat overblijft staat echt nog open.
function collapsePayments(events) {
  const settled = new Set(events.filter(e => e.event_type !== "first_payment.created" && e.mollie_payment_id).map(e => e.mollie_payment_id));
  return events.filter(e => !(e.event_type === "first_payment.created" && e.mollie_payment_id && settled.has(e.mollie_payment_id)));
}
// Supporthulp bij inloggen (08-12-2026, na Get Niq'd Up: login get.niqdup@gmail.com,
// ze typte getniqdup@gmail.com). Spiegel van public.gmail_canon (migratie
// 20261208133314): Gmail negeert puntjes en +label en googlemail.com = gmail.com,
// Supabase Auth niet. Alleen strikte ASCII gmail-adressen, anders null.
const gmailCanon = (e) => {
  const m = String(e || "").trim().toLowerCase().match(/^([a-z0-9.]+)(\+[a-z0-9._-]*)?@(gmail|googlemail)\.com$/);
  const local = m ? m[1].replace(/\./g, "") : "";
  return local ? `${local}@gmail.com` : null;
};
// Hoe staat een ander adres tegenover het login-adres? none (leeg), same,
// gmail_variant (zelfde inbox, andere schrijfwijze) of different.
function addrRelation(login, other) {
  const a = String(login || "").trim().toLowerCase(), b = String(other || "").trim().toLowerCase();
  if (!b) return "none";
  if (a === b) return "same";
  const ca = gmailCanon(a);
  return ca && ca === gmailCanon(b) ? "gmail_variant" : "different";
}
const RESET_ERROR_TEXT = {
  too_soon: "Supabase refused for now: too many emails (one per minute per account, and a limit for all of Vellu). Nothing new was sent; try again in a minute.",
  deactivated: "This salon is deactivated, so its login is blocked. Nothing was sent; reactivate the salon first.",
  banned: "This login is blocked, so a reset link would not work. Nothing was sent.",
  demo: "The demo salon cannot receive emails. Nothing was sent.",
  no_login: "This salon has no login address. Nothing was sent.",
  not_found: "This salon no longer exists. Nothing was sent.",
  unauthorized: "You are not signed in as admin (refresh the page). Nothing was sent.",
  not_sent: "Supabase accepted the request but did not record a sent email. Check the Auth logs in Supabase before trying again.",
};

// Balk "Where the salons are" (Revenue): status → woorden en kleur.
const STATUS_ORDER = [
  ["paying", "Paying", c => c.success], ["trial", "Trial", (c, accent) => accent], ["payment failed", "Payment failed", c => c.danger], ["leaving", "Leaving", c => `${c.danger}99`],
  ["trial ended", "Trial ended", c => c.warning], ["free", "Free", c => c.textMuted], ["active", "Active", c => c.textSub], ["cancelled", "Cancelled", c => c.inputBorder], ["expired", "Expired", c => c.inputBorder], ["no trial", "No trial", c => c.inputBorder], ["deactivated", "Deactivated", c => c.inputBorder],
];
// Blok in het salonpaneel. Buiten AdminDashboard: daarbinnen is het bij elke
// keer tekenen een nieuw onderdeel en verliest een tekstvak na elke letter de focus.
function PanelSection({ title, n, children }) {
  const { c } = useSetUI();
  return (
    <section style={{ marginTop: 12, background: c.bgCard, border: `1px solid ${c.border}`, borderRadius: 12, padding: "14px 16px" }}>
      <h3 style={{ margin: "0 0 9px", fontFamily: DISP, fontSize: 21, fontWeight: 400, lineHeight: 1.1 }}>{title}{n ? <span style={{ color: c.textMuted }}> {n}</span> : ""}</h3>
      {children}
    </section>
  );
}
// Hoe een salon Vellu vond (admin_salon_found_via kent dezelfde sleutels).
const FOUND_VIA = [["instagram", "Instagram"], ["facebook", "Facebook"], ["tiktok", "TikTok"], ["google", "Google"], ["salon", "Another salon"], ["outreach", "We contacted them"], ["other", "Other"]];
const REV_VIEWS = [["month", "Monthly"], ["quarter", "Quarterly"], ["year", "Yearly"]].map(([value, label]) => ({ value, label, attrs: { "data-rev-view": value } }));
// Automatische taken in gewone woorden: [naam, wat hij doet]. Een nieuwe taak
// zonder regel hier staat er met zijn technische naam.
const CRON_LABEL = {
  "send-reminders": ["Appointment reminders", "Reminds clients about their appointment"],
  "send-reminders-digest": ["Tomorrow's agenda", "Emails each salon its agenda for the next day"],
  "send-followups": ["Review requests", "Asks clients for a review after their visit"],
  "send-followups-early": ["Review requests at a chosen time", "For salons that picked their own moment"],
  "send-rebook-nudge": ["We miss you emails", "For clients who have not been back for a while"],
  "send-birthday-emails": ["Birthday emails", "A birthday wish with a discount code"],
  "send-activation-nudges": ["Getting started emails", "Helps new salons that have not really started"],
  "send-renewal-reminder": ["Trial and renewal emails", "Warns salons before their trial or yearly plan ends"],
  "check-pending-payments": ["Payment check", "Catches payments Mollie did not report"],
  "prepay-watch": ["Prepayments", "Reminds clients and frees unpaid reservations"],
  "newsletter-parts": ["Newsletters in parts", "Sends the next part of a large newsletter"],
  "check-mail-delivery": ["Email delivery check", "Looks up which emails did not arrive"],
  "past-blocks-cleanup": ["Old blocked times", "Removes past blocked times for salons that want that"],
  "db-backup": ["Backup", "Saves a copy of all data every night"],
  "cron-watchdog": ["Daily check of all jobs", "Emails you when a job stops"],
  "vercel-cron-health-check": ["Check on the daily check", "Makes sure the daily check itself runs"],
};
const num = (x) => Number(x || 0).toLocaleString("nl-NL");

// Welk adres van de salon zelf werkt niet (admin_mail_problems: "salon,login").
const OWN_MAIL = { salon: "salon address", account: "account address", login: "login address" };
const ownMail = (m) => String(m.salon_mail || "").split(",").map((k) => OWN_MAIL[k]).filter(Boolean).join(" and ");

const NEWS_PAUSE = { bounces: "too many came back", complaints: "spam complaints", quota: "Resend limit reached", blocked: "Resend refuses the emails", check: "could not check delivery" };
// Nieuwsbrieven (29-12-2026, admin_newsletters): per nieuwsbrief hoeveel er
// verstuurd is, hoeveel er terugkwam en of hij stilstaat. Resend staat hooguit
// 4% bounces en 0,08% spamklachten toe, over alle mails van Vellu samen.
const NEWS_MAX_BOUNCE = 4;
function newsletterFigures(n) {
  const pct = n.sent ? (100 * n.bounced) / n.sent : 0;
  return { pct, high: pct > NEWS_MAX_BOUNCE, badge: { sending: "sending", paused: "paused", done: "sent", stopped: "stopped" }[n.status] || n.status };
}

export default function AdminDashboard({ onLogout }) {
  setFormatRegion(null); // VS fase 2: admin schrijft altijd zoals Vellu, ook na een Amerikaanse salonpagina
  const { colors: c, theme } = useTheme();
  useAppFonts();
  useDashboardScrollbars();
  // Goud is op de lichte pagina te bleek voor tekst: daar het aardebruin.
  const accent = theme === "dark" ? ACCENT : AT.EARTH;
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 900);
  useEffect(() => {
    const onSize = () => setIsMobile(window.innerWidth < 900);
    window.addEventListener("resize", onSize);
    return () => window.removeEventListener("resize", onSize);
  }, []);
  const navigate = useNavigate();

  const [isAdmin, setIsAdmin] = useState(null); // null = loading, false = denied, true = ok
  const [loadErrors, setLoadErrors] = useState([]); // [{ fn, message }] van RPC's die faalden
  const [loaded, setLoaded] = useState(false); // alle RPC's teruggekomen (goed of fout)
  const [loadedAt, setLoadedAt] = useState(null); // tijdstip van de laatste volledige lading
  // Wanneer de cron-cijfers zijn opgevraagd (alleen als admin_cron_summary
  // lukte; anders blijven de vorige cijfers mét hun eigen tijdstip staan).
  const [cronAt, setCronAt] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const loadSeq = useRef(0);
  const lastLoadStart = useRef(0); // voor het automatisch herladen hieronder
  const [overview, setOverview] = useState(null);
  const [salons, setSalons] = useState([]);
  // Salon deactiveren / verwijderen (23-10-2026): { kind, salon } of null.
  const [salonAction, setSalonAction] = useState(null);
  const [salonActionBusy, setSalonActionBusy] = useState(false);
  const [salonActionMsg, setSalonActionMsg] = useState(null); // { id, bad, text }: hoort bij één salon
  const [salonReason, setSalonReason] = useState("");
  // Notities per salon + hoe ze Vellu vonden, en nieuwe boekingen t.o.v. normaal
  // (29-12-2026). Een half getypte notitie blijft per salon bewaard.
  const [notes, setNotes] = useState([]);
  const [activity, setActivity] = useState([]);
  const [sources, setSources] = useState([]); // bezoeken boekingspagina + wie de afspraak maakte
  const [allPages, setAllPages] = useState(false);
  const [noteDraft, setNoteDraft] = useState({});
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteErr, setNoteErr] = useState(null); // { id, text }
  const [noteDel, setNoteDel] = useState(null); // notitie die om bevestiging vraagt
  const notesAt = useRef(0); // laatste wijziging: een oudere lading mag die niet terugdraaien
  const [salonConfirm, setSalonConfirm] = useState("");
  const [recent, setRecent] = useState([]);
  const [cron, setCron] = useState([]);
  const [timeline, setTimeline] = useState([]);
  const [billing, setBilling] = useState(null);
  const [subs, setSubs] = useState([]);
  // Abonnementsomzet per maand/kwartaal/jaar (admin_subscription_revenue,
  // 06-10-2026: "how much I make a month, a year and quarterly off Vellu
  // subscriptions") — echt geïnde facturen, demo's uitgesloten.
  // 12-10-2026: per factuur (admin_subscription_invoices) voor de boekhouding;
  // de periodesommen rekent het blok zelf, met de splitsing btw-omzet / buiten
  // de EU, een factuurlijst per periode, een btw-aangiftekaart en Excel/CSV.
  const [subInvoices, setSubInvoices] = useState([]);
  const [revView, setRevView] = useState("quarter"); // month | quarter | year
  const [revSel, setRevSel] = useState(null); // gekozen periode (sleutel), null = automatisch
  // Opzeggingen met de optionele reden uit het opzegvenster (14-10-2026,
  // admin_subscription_cancellations), nieuwste eerst.
  const [cancellations, setCancellations] = useState([]);
  // "Beoordeel Vellu" (16-09-2026): cijfers + toelichting van saloneigenaren,
  // met de knop om een citaat op vellu.cc te zetten (alleen als de salon dat
  // toestond). Zie RateVellu.jsx en migratie beoordeel_vellu.
  const [ratings, setRatings] = useState([]);
  // Uitnodigingen voor de beoordelingsmail: wie is gemaild, wie opende de
  // pagina, wie antwoordde (admin_rating_invites).
  const [invites, setInvites] = useState([]);
  const [sendBusy, setSendBusy] = useState(false);
  const [sendMsg, setSendMsg] = useState("");
  const [me, setMe] = useState(null); // e-mail van de ingelogde beheerder (voor de testmail)
  // Schakelaar: staat het gemiddelde (+ gepubliceerde citaten) op vellu.cc?
  // Standaard uit — antwoorden zijn nooit publiek, alleen hier te lezen.
  const [siteOn, setSiteOn] = useState(false);
  const [siteBusy, setSiteBusy] = useState(false);
  const [tab, setTab] = useState("overview"); // overview | salons | billing | onboarding | ratings | system
  const [money, setMoney] = useState("subs"); // Revenue: subs | invoices | payments | cancel
  const [salonFilter, setSalonFilter] = useState("all"); // Salons: all | paying | trial | risk | new | other
  // Naar een pagina, eventueel meteen op het juiste onderdeel; altijd bovenaan.
  const go = (k, to = {}) => {
    if (to.money) setMoney(to.money);
    if (to.pay) { setPayFilter(to.pay); setPayShown(ROWS_STEP); }
    if (to.filter) { setSalonFilter(to.filter); setSearch(""); setSalonShown(ROWS_STEP); if (to.filter === "new") setSalonSort({ key: "created", dir: -1 }); }
    setTab(k);
    window.scrollTo(0, 0);
  };
  // Terugpijl van de browser: vorige pagina of onderdeel, zie tabHistory.js.
  useTabHistory({
    app: "admin",
    place: isAdmin ? placeOf(tab, tab === "billing" ? money : "") : null,
    allowed: () => true,
    go: (k, part) => { if (part) setMoney(part); setTab(k); window.scrollTo(0, 0); return true; },
  });
  // Onboarding (24-10-2026): salons die vastlopen (geen diensten / geen
  // boekingen) en de geüploade prijslijsten (parse-price-list).
  const [onboarding, setOnboarding] = useState([]);
  const [priceImports, setPriceImports] = useState([]);
  // Ronde 3 (12-11-2026): Mollie-gebeurtenissen (admin_payment_events, 120
  // dagen) en de automatische mails over het account (admin_lifecycle_emails).
  const [payEvents, setPayEvents] = useState([]);
  const [lifeEmails, setLifeEmails] = useState([]);
  const [payFilter, setPayFilter] = useState("all"); // all | problems
  const [payShown, setPayShown] = useState(ROWS_STEP);
  // Betaallinks uit de betaalmails (08-12-2026, admin_pay_links): per link de
  // salon, de mail, geopend / checkout gestart / betaald.
  const [payLinks, setPayLinks] = useState([]);
  const [linkShown, setLinkShown] = useState(ROWS_STEP);
  const [subsShown, setSubsShown] = useState(ROWS_STEP); // Revenue: abonnementen per salon
  const [salonShown, setSalonShown] = useState(ROWS_STEP); // tab Salons
  const [newsletters, setNewsletters] = useState([]);
  const [newsShown, setNewsShown] = useState(5);
  // Mails die niet aankomen, per salon (admin_mail_problems): alleen aantallen.
  const [mailMisses, setMailMisses] = useState([]);
  const [missShown, setMissShown] = useState(5);
  // Salons-tab sorteren en het detailpaneel (salon-id of null).
  const [salonSort, setSalonSort] = useState({ key: "created", dir: -1 });
  const [detailId, setDetailId] = useState(null);
  // Supporthulp bij inloggen (08-12-2026): per salon het exacte login-adres
  // uit auth.users (admin_salon_logins) en de knop voor een herstellink
  // (edge function admin-password-reset). resetFor = { id, name, login } zolang
  // het bevestigvenster open is; resetMsg = uitkomst, per salon.
  const [logins, setLogins] = useState([]);
  const [resetFor, setResetFor] = useState(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetMsg, setResetMsg] = useState(null); // { id, ok, text }
  const [copied, setCopied] = useState("");
  const resetOpen = useRef(false);
  resetOpen.current = !!resetFor;
  const resetBusyRef = useRef(false);
  resetBusyRef.current = resetBusy;
  const actionRef = useRef(null);
  actionRef.current = { open: !!salonAction, busy: salonActionBusy };
  const [fileBusy, setFileBusy] = useState("");
  const [search, setSearch] = useState("");
  // Het peilmoment waar de trial-window tegen afgerekend wordt. Staat bewust in
  // state en niet los in de JSX: met Date.now() midden in de render schoof de
  // 14-dagengrens mee met elke willekeurige re-render — heen en weer klikken
  // tussen de tabs volstond — zodat dezelfde onveranderde `subs` twee keer een
  // andere lijst kon opleveren.
  const [now, setNow] = useState(() => Date.now());

  // Alle cijfers in één keer (parallel) ophalen. Bij het openen en via de knop
  // Refresh (12-11-2026: daarvoor laadde de pagina alleen bij openen, dus wie
  // hem de hele dag open had keek naar cijfers van vanochtend). Een RPC die
  // faalt laat zijn vorige gegevens staan en komt in de foutbalk; alleen bij
  // de eerste lading is dat deel dan leeg. loadSeq: een latere lading (of het
  // sluiten van de pagina) maakt het antwoord van een eerdere ongeldig.
  const loadAll = useCallback(async () => {
    const seq = ++loadSeq.current;
    // Het verzendmoment, niet het antwoordmoment: de cijfers zijn op z'n
    // vroegst van nu, dus een job is daartegen nooit "te lang stil" gerekend.
    const sentAt = Date.now();
    lastLoadStart.current = sentAt;
    setRefreshing(true);
    try {
      const calls = [
        ["admin_overview"],
        ["admin_salons_list"],
        ["admin_recent_signups", { p_days: 30 }],
        ["admin_cron_summary"],
        ["admin_revenue_timeline", { p_days: 30 }],
        ["admin_billing_overview"],
        ["admin_subscriptions_list"],
        ["admin_app_ratings"],
        ["admin_rating_invites"],
        ["admin_rating_site_visibility"],
        ["admin_subscription_invoices"],
        ["admin_subscription_cancellations"],
        ["admin_onboarding"],
        ["admin_price_list_imports"],
        ["admin_payment_events", { p_days: 120 }],
        ["admin_lifecycle_emails"],
        ["admin_salon_logins"],
        ["admin_pay_links"],
        ["admin_newsletters"],
        ["admin_salon_notes_list"],
        ["admin_salon_activity"],
        ["admin_booking_sources"],
        ["admin_mail_problems"],
      ];
      const results = await Promise.all(calls.map(([fn, args]) => supabase.rpc(fn, args).then(r => r, e => ({ data: null, error: { message: String(e?.message || e) } }))));
      if (seq !== loadSeq.current) return;
      const [ov, sl, rs, cr, tl, bo, sb, ar, ai, sv, sr, sc, ob, pi, pe, le, lg, pl, nl, nt, ac, bs, mp] = results;
      // Een kapotte RPC gaf vroeger alleen een lege tab (augustus 2026: drie
      // tabs wekenlang leeg zonder melding). Nu staat bovenaan wat niet laadde.
      setLoadErrors(results.map((r, i) => r.error ? { fn: calls[i][0], message: r.error.message || String(r.error.code || "error") } : null).filter(Boolean));
      const put = (r, set, pick = (d) => d || []) => { if (!r.error) set(pick(r.data)); };
      put(ov, setOverview, d => d?.[0] || null);
      put(sl, setSalons);
      put(rs, setRecent);
      put(cr, setCron);
      if (!cr.error) setCronAt(sentAt);
      put(tl, setTimeline);
      put(bo, setBilling, d => d?.[0] || null);
      put(sb, setSubs);
      put(sr, setSubInvoices);
      put(sc, setCancellations);
      put(ar, setRatings);
      put(ai, setInvites);
      put(sv, setSiteOn, d => !!d);
      put(ob, setOnboarding);
      put(pi, setPriceImports);
      put(pe, setPayEvents);
      put(le, setLifeEmails);
      put(lg, setLogins);
      put(pl, setPayLinks);
      put(nl, setNewsletters);
      if (notesAt.current < sentAt) put(nt, setNotes);
      put(ac, setActivity);
      put(bs, setSources);
      put(mp, setMailMisses);
      setLoaded(true);
      setLoadedAt(Date.now());
      setNow(Date.now());
    } finally {
      if (seq === loadSeq.current) setRefreshing(false);
    }
  }, []);

  // Gate on is_admin(), dan alles laden.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: adminCheck, error: adminErr } = await supabase.rpc("is_admin");
      if (cancelled) return;
      if (adminErr || !adminCheck) {
        setIsAdmin(false);
        return;
      }
      setIsAdmin(true);
      loadAll();
    })();
    return () => { cancelled = true; loadSeq.current++; };
  }, [loadAll]);

  // Het peilmoment één keer vastzetten bij het laden zou een dashboard dat de
  // hele dag openstaat laten stilstaan: een trial die vanmiddag de
  // 14-dagengrens binnenkomt verschijnt dan pas na F5 — precies de
  // conversiekans die het blok hieronder moet opvangen. Vandaar een uurtik,
  // ruim fijn genoeg voor een venster van veertien dagen. Geen renderlus: de
  // dependencies (isAdmin, loadAll) veranderen niet door setNow.
  //
  // Sinds 13-11-2026 haalt die tik ook alles opnieuw op, en ook bij terugkomen
  // op de pagina (ander tabblad of ander venster). Daarvoor bleef een open
  // dashboard op de cijfers van het openen staan terwijl de klok doorliep — de
  // Cron health-tab zag daardoor 's middags vier jobs "gestopt" die gewoon
  // elk uur draaiden. Alleen als de pagina zichtbaar is (een tabblad op de
  // achtergrond vraagt niets op) en de laatste lading minstens 10 minuten oud
  // is (geen dubbele lading vlak na Refresh of na een ander venster).
  // Zeventien RPC's per uur per open dashboard: verwaarloosbaar.
  useEffect(() => {
    if (!isAdmin) return;
    const STALE_MS = 10 * 60_000;
    const reloadIfStale = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastLoadStart.current < STALE_MS) return;
      loadAll();
    };
    const id = setInterval(() => { setNow(Date.now()); reloadIfStale(); }, 3_600_000);
    document.addEventListener("visibilitychange", reloadIfStale);
    window.addEventListener("focus", reloadIfStale);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", reloadIfStale);
      window.removeEventListener("focus", reloadIfStale);
    };
  }, [isAdmin, loadAll]);
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setMe(data?.user?.email || null)).catch(() => {});
  }, []);
  // Detailpaneel sluit met Escape. Staat het bevestigvenster voor de
  // herstellink open, dan sluit Escape eerst alleen dat venster.
  useEffect(() => {
    if (!detailId) return;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (resetOpen.current) { setResetFor(f => (resetBusyRef.current ? f : null)); return; }
      if (actionRef.current.open) { if (!actionRef.current.busy) setSalonAction(null); return; }
      setDetailId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [detailId]);

  // Beoordelingsmail versturen (edge function send-rating-request, met de
  // JWT van de beheerder). mode: "test" (naar mijn eigen adres), "send"
  // (alle salons die 'm nog niet kregen), of "send" met only = [owner_id]
  // (één salon, ook opnieuw). Daarna de uitnodigingslijst verversen.
  const toggleSite = async () => {
    if (siteBusy) return;
    const next = !siteOn;
    if (next && !window.confirm("Show the average rating (and any quotes you published) on vellu.cc? Individual answers stay private either way.")) return;
    setSiteBusy(true);
    try {
      const { data, error } = await supabase.rpc("admin_set_rating_site_visibility", { p_on: next });
      if (error) { window.alert(error.message); return; }
      setSiteOn(!!data);
    } finally { setSiteBusy(false); }
  };

  // Salon deactiveren / heractiveren / definitief verwijderen (23-10-2026,
  // edge function admin-salon). Eerst deactiveren (terug te draaien); verwijderen
  // kan pas daarna en vraagt de salonnaam of slug ter bevestiging.
  const runSalonAction = async () => {
    if (!salonAction || salonActionBusy) return;
    const { kind, salon } = salonAction;
    setSalonActionBusy(true); setSalonActionMsg(null);
    const name = salon.business_name || salon.slug;
    try {
      const { data, error } = await supabase.functions.invoke("admin-salon", {
        body: { action: kind, owner_id: salon.id, reason: kind === "deactivate" ? salonReason : undefined, confirm: kind === "delete" ? salonConfirm : undefined },
      });
      let res = data;
      if (error) { try { res = await error.context?.json?.(); } catch { res = null; } }
      if (error || res?.error) {
        const code = res?.error || error?.message || "unknown";
        const why = {
          mollie_failed: `Mollie could not be stopped (${(res?.detail || []).join(", ")}). Nothing was changed in Vellu (some Mollie items may already be stopped); try again or stop it in the Mollie dashboard.`,
          unban_failed: `Logins could not be unblocked (${(res?.detail || []).join(", ")}). The salon is still deactivated; try again.`,
          confirm_mismatch: "The name you typed does not match this salon. Nothing was deleted.",
          not_deactivated: "Deactivate the salon first.",
          demo: "The demo salon cannot be changed here.",
          unauthorized: "You are not signed in as admin (refresh the page).",
          delete_failed: `Deleting failed: ${res?.detail || ""}. The salon's data is still there.`,
          owner_is_staff_elsewhere: "This login is also a team member at another salon, so it cannot be deleted here. Nothing was deleted.",
        }[code] || `Failed: ${code}${res?.detail ? ` (${typeof res.detail === "string" ? res.detail : JSON.stringify(res.detail)})` : ""}`;
        // Venster dicht, anders staat de melding erachter.
        setSalonActionMsg({ id: salon.id, bad: true, text: `${name}: ${why}` }); setSalonAction(null);
        return;
      }
      const warn = res?.warnings?.length ? ` Warnings: ${res.warnings.join("; ")}` : "";
      setSalonActionMsg({ id: salon.id, bad: false, text: kind === "deactivate"
        ? `${name} is deactivated${res?.already ? " (already was)" : ""}. Billing stopped, booking page closed, ${res?.logins_blocked ?? 1} login(s) blocked.${warn}`
        : kind === "reactivate"
        ? `${name} is active again. If their paid period is over, they choose a plan in the app.${warn}`
        : `${name} is deleted: ${res?.removed?.appointments ?? 0} appointments, ${res?.removed?.services ?? 0} services, ${res?.removed?.files ?? 0} files, ${res?.removed?.staff_logins ?? 0} staff logins. Kept: ${res?.invoices_kept ?? 0} invoice(s) for your bookkeeping.${warn}` });
      setSalonAction(null); setSalonReason(""); setSalonConfirm("");
      if (kind === "delete") { setDetailId(null); window.scrollTo(0, 0); }
      // Alles opnieuw: de salon verdwijnt ook uit onboarding, aandacht e.d.
      await loadAll();
    } finally { setSalonActionBusy(false); }
  };

  // Alleen de login-gegevens opnieuw (na een herstellink: recovery_sent_at).
  const noteCall = async (id, fn, args) => {
    setNoteBusy(true); setNoteErr(null);
    try {
      const { data, error } = await supabase.rpc(fn, args).then(r => r, e => ({ error: e }));
      if (error || !data) { setNoteErr({ id, text: `${fn === "admin_salon_note_delete" ? "Not deleted" : "Not saved"}: ${error?.message || "no answer"}. Try again.` }); return false; }
      notesAt.current = Date.now();
      const { data: list, error: listErr } = await supabase.rpc("admin_salon_notes_list").then(r => r, e => ({ error: e }));
      if (!listErr) setNotes(list || []);
      notesAt.current = Date.now();
      return true;
    } finally { setNoteBusy(false); }
  };
  const addNote = async (id) => {
    const body = String(noteDraft[id] || "").trim();
    if (body && await noteCall(id, "admin_salon_note_add", { p_owner: id, p_body: body })) setNoteDraft(d => ({ ...d, [id]: "" }));
  };
  const reloadLogins = async () => {
    const { data, error } = await supabase.rpc("admin_salon_logins");
    if (!error) setLogins(data || []);
  };
  // Herstellink naar het exacte login-adres (edge function admin-password-reset).
  // Gaat pas na het bevestigvenster, en de functie stuurt alleen als het
  // login-adres nog gelijk is aan wat daar stond (expect_email).
  const runReset = async () => {
    if (!resetFor || resetBusy) return;
    const { id, login } = resetFor;
    setResetBusy(true);
    try {
      let res = null, error = null;
      try {
        const r = await supabase.functions.invoke("admin-password-reset", { body: { owner_id: id, expect_email: login } });
        res = r.data; error = r.error;
      } catch (e) { error = e; }
      if (error) { try { res = await error.context?.json?.(); } catch { res = null; } }
      if (error || !res?.ok) {
        const code = res?.error || error?.message || "unknown";
        const text = code === "login_changed"
          ? `The login address changed since this page loaded${res?.login_email ? ` (now ${res.login_email})` : ""}. Nothing was sent; check the address and try again.`
          : code === "send_failed"
          ? `Supabase could not send it (${[res?.status, res?.code].filter(Boolean).join(" ") || "unknown error"}). Nothing was sent.`
          : RESET_ERROR_TEXT[code] || `Failed: ${code}. Nothing was sent.`;
        setResetMsg({ id, ok: false, text });
      } else {
        setResetMsg({ id, ok: true, text: `Reset link sent to ${res.sent_to} at ${new Date(res.recovery_sent_at || Date.now()).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}. Ask them to check spam too; the email comes from Vellu.` });
      }
      setResetFor(null);
      await reloadLogins();
    } finally { setResetBusy(false); }
  };
  const copyText = async (key, text) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(k => (k === key ? "" : k)), 1500); } catch { /* geen klembord */ }
  };

  const sendInvites = async (mode, only, testLang = "en") => {
    if (sendBusy) return;
    if (mode === "send") {
      const n = only ? only.length : invites.filter(i => !i.sent_at).length;
      if (n === 0) { setSendMsg("Nothing to send: every salon already received it. Use Resend per salon."); return; }
      const who = only ? (invites.find(i => i.owner_id === only[0])?.business_name || "this salon") : `${n} salon${n === 1 ? "" : "s"} that did not get it yet`;
      if (!window.confirm(`Send the rating email to ${who} now?`)) return;
    }
    setSendBusy(true); setSendMsg("");
    try {
      const { data, error } = await supabase.functions.invoke("send-rating-request", { body: { mode, only_owners: only || null, test_to: mode === "test" ? me : null, test_lang: testLang } });
      if (error || data?.error) { setSendMsg(`Failed: ${error?.message || data?.error}`); return; }
      if (mode === "test") setSendMsg(`Test (${testLang.toUpperCase()}) sent to ${me}.`);
      else {
        const failed = (data?.results || []).filter(r => !r.ok);
        setSendMsg(`Sent ${data?.sent ?? 0}${failed.length ? `, failed ${failed.length}: ${failed.map(f => f.salon).join(", ")}` : ""}${data?.skipped?.length ? ` · skipped ${data.skipped.length} (already sent)` : ""}.`);
      }
      const { data: ai } = await supabase.rpc("admin_rating_invites");
      setInvites(ai || []);
    } finally { setSendBusy(false); }
  };

  // Trials die binnen 14 dagen aflopen. Stond twee keer letterlijk in de JSX
  // (één keer voor de `.length > 0`-check, één keer voor de rijen); met een
  // peilmoment dat per aanroep verschilde konden die twee het in theorie
  // oneens zijn — een kop zonder rijen eronder. Nu delen ze één berekening.
  // De voorwaarde spiegelt bewust die van trials_ending_14d in
  // admin_billing_overview (status trialing, trial_ends_at gezet en <= nu + 14
  // dagen — óók als die datum al verstreken is), zodat kaart en lijst bij het
  // laden hetzelfde zeggen. Verschuif je de grens hier, verschuif hem daar mee.
  const endingTrials = useMemo(
    () => subs.filter(s =>
      s.classification === "trialing" &&
      s.trial_ends_at &&
      new Date(s.trial_ends_at).getTime() <= now + 14 * 864e5
    ),
    [subs, now],
  );
  // Laatste opzegging per salon (de lijst komt nieuwste eerst binnen).
  const lastCancelByOwner = useMemo(() => {
    const m = new Map();
    for (const x of cancellations) if (!m.has(x.owner_id)) m.set(x.owner_id, x);
    return m;
  }, [cancellations]);

  if (isAdmin === null) {
    return (
      <Layout accent={accent}>
        <div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", color: c.textLabel, fontSize: 13, fontFamily: "var(--body-font, 'DM Sans', sans-serif)" }}>
          Loading admin…
        </div>
      </Layout>
    );
  }

  if (isAdmin === false) {
    return (
      <Layout accent={accent}>
        <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", color: c.text, gap: 16, padding: 24, textAlign: "center", fontFamily: "var(--body-font, 'DM Sans', sans-serif)" }}>
          <div style={{ fontFamily: DISP, fontSize: 36, fontWeight: 400 }}>Not authorised</div>
          <div style={{ fontSize: 13, color: c.textSub, maxWidth: 360 }}>
            You don't have admin access.
          </div>
          <button className="btn-ghost" style={{ marginTop: 8 }} onClick={() => navigate("/")}>Back to home</button>
        </div>
      </Layout>
    );
  }

  // Login-gegevens per salon (admin_salon_logins).
  const loginById = new Map(logins.map(l => [l.owner_id, l]));
  // Filtered salons (client-side search so small dataset is fine). Zoekt ook
  // op het login-adres, en een Gmail-adres vindt ook zijn schrijfwijzen met of
  // zonder puntjes (08-12-2026: wat de salon intypt is niet altijd haar login).
  const q = search.trim().toLowerCase();
  const qCanon = gmailCanon(q);
  const visibleSalons = q
    ? salons.filter(s => {
      const lg = loginById.get(s.id);
      return (s.business_name || "").toLowerCase().includes(q) || (s.email || "").toLowerCase().includes(q) || (s.slug || "").toLowerCase().includes(q) || (s.city || "").toLowerCase().includes(q)
        || (lg?.login_email || "").toLowerCase().includes(q)
        || (!!qCanon && [s.email, lg?.login_email, lg?.salon_email].some(e => gmailCanon(e) === qCanon));
    })
    : salons;

  // Onboarding: wie loopt vast? Geen zichtbare diensten (boekingspagina leeg),
  // of drie dagen na aanmelden hooguit één afspraak: dezelfde regel als de
  // activatiemail (send-activation-nudges, NO_BOOKINGS_AFTER_DAYS). Tot
  // 12-11-2026 stond hier "0 afspraken na drie dagen", zodat Aura Glow Nails
  // en Bee Bare de mail kregen maar hier niet als vastgelopen stonden.
  // Verschil dat blijft: de mail telt kassaverkopen niet mee, appts wel (op
  // 12-11 scheelde dat voor geen enkele salon onder de grens).
  const stuck = onboarding
    .map(o => ({ ...o, why: !o.visible_services ? "no_services" : ((o.appts || 0) <= 1 && daysSinceSignup(o, now) >= NO_BOOKINGS_AFTER_DAYS) ? "no_bookings" : null }))
    .filter(o => o.why);
  // Getekende link (10 min) naar een geüploade prijslijst in de privébucket.
  const openPriceFile = async (path) => {
    if (fileBusy) return;
    setFileBusy(path);
    // Tabblad meteen bij de klik openen (anders houdt de pop-upblokker hem
    // tegen na het wachten), daarna de link erin zetten.
    const w = window.open("about:blank", "_blank");
    try {
      const { data, error } = await supabase.storage.from("price-lists").createSignedUrl(path, 600);
      if (error || !data?.signedUrl) { w?.close(); window.alert(`Could not open the file: ${error?.message || "unknown"}`); return; }
      if (w) { w.opener = null; w.location.href = data.signedUrl; } else window.open(data.signedUrl, "_blank");
    } finally { setFileBusy(""); }
  };

  // Salons die ooit een factuur betaalden. past_due betekent bij hen een
  // mislukte afschrijving, bij de rest een proef die afliep zonder plan.
  const paidOwners = new Set(subInvoices.filter(i => Number(i.total_eur) > 0).map(i => i.salon_id).filter(Boolean));
  const liveSalons = salons.filter(s => !s.deactivated_at);
  const trialEnded = liveSalons.filter(s => s.subscription_status === "past_due" && !paidOwners.has(s.id));
  const paymentFailed = liveSalons.filter(s => s.subscription_status === "past_due" && paidOwners.has(s.id));
  // Stand van een salon in de aanmeldlijsten (12-11-2026): daar stond het
  // plan, en sinds de automatische proef heeft iedereen "professional".
  // Bron = admin_subscriptions_list (betalend vs. comped), anders de kale
  // subscription_status uit de salonlijst.
  const subById = new Map(subs.map(s => [s.id, s]));
  const notesOf = (id) => notes.filter(n => n.owner_id === id && n.kind === "note");
  const foundViaOf = (s) => notes.find(n => n.owner_id === s.id && n.kind === "found_via")?.body || (s.referred_by ? "salon" : null);
  const obById = new Map(onboarding.map(o => [o.id, o]));
  const activityById = new Map(activity.map(a => [a.owner_id, a]));
  // Betalende salon die stiller wordt: niets nieuws in 14 dagen, of minder dan
  // de helft van normaal (pas vanaf 4 per 14 dagen, daaronder zegt het niets).
  // Op de cijfers van aug-dec 2026: Honeysets viel zo een week vóór de opzegging op.
  const quietOf = (s) => {
    const a = activityById.get(s.id), sub = subById.get(s.id);
    if (!a || s.deactivated_at || sub?.classification !== "paying" || sub.churning || Date.now() - new Date(s.created_at).getTime() < 28 * 864e5) return null;
    const usual = Math.round(Number(a.usual_14d) || 0);
    return a.new_14d === 0 || (Number(a.usual_14d) >= 4 && a.new_14d < Number(a.usual_14d) / 2) ? { now: a.new_14d, usual } : null;
  };
  const quietText = (q) => `${q.now || "no"} new booking${q.now === 1 ? "" : "s"} in 14 days${q.usual ? `, usually ${q.usual}` : ""}`;
  // Salonnaam die het detailpaneel opent (Salons, Signups, Onboarding, Revenue, aandacht).
  const salonBtn = (id, label, style = {}) => (
    <button type="button" data-salon-open={id} onClick={() => setDetailId(id)}
      style={{ background: "none", border: "none", padding: 0, font: "inherit", color: c.text, cursor: "pointer", textAlign: "left", textDecoration: "underline", textDecorationColor: c.borderHover, textDecorationThickness: 1, textUnderlineOffset: 3, overflowWrap: "anywhere", ...style }}>{label}</button>
  );
  // Kleine regels onder een salonnaam: ander login-adres (dan weet de salon
  // vaak niet waarmee ze inlogt), uitgezet, nooit teruggekomen na het
  // aanmelden (het signaal om te bellen), en door wie ze zijn aangebracht.
  const salonHints = (s) => {
    const lg = loginById.get(s.id), rel = lg?.login_email ? addrRelation(lg.login_email, s.email) : "same";
    const via = salonFilter === "new" && recent.find(r => r.id === s.id)?.referred_by_name;
    const line = (key, color, text) => <span key={key} {...{ [key]: "" }} style={{ display: "block", fontSize: 12, color, marginTop: 2, overflowWrap: "anywhere" }}>{text}</span>;
    return <>
      {(rel === "different" || rel === "gmail_variant") && line("data-salon-login-differs", c.warning, `Logs in with ${lg.login_email}`)}
      {s.deactivated_at && line("data-salon-deactivated", c.danger, `Deactivated ${fmtDate(s.deactivated_at)}${s.deactivated_reason ? ` · ${s.deactivated_reason}` : ""}`)}
      {s.last_seen && s.created_at && new Date(s.last_seen).getTime() - new Date(s.created_at).getTime() < 3_600_000 && now - new Date(s.created_at).getTime() > 864e5 && line("data-salon-only-signup", c.warning, "Not seen since signing up")}
      {quietOf(s) && line("data-salon-quiet", c.warning, quietText(quietOf(s)))}
      {via && line("data-salon-via", accent, `Via ${via}`)}
    </>;
  };
  const payTone = { ok: c.success, warn: c.warning, bad: c.danger, muted: c.textMuted };
  const payChips = (n) => <SetChips size="sm" ariaLabel="Which payments" value={payFilter} onChange={(k) => { setPayFilter(k); setPayShown(ROWS_STEP); }} options={[["all", `All ${payFeed.length}`], ["problems", `Not finished ${n}`]].map(([value, label]) => ({ value, label, attrs: { "data-pay-filter": value } }))} />;
  // Opgezegd (loopt af of al gestopt): de laatste opzegging met reden.
  const cancelNote = (s) => {
    const lc = s.churning || s.classification === "cancelled" ? lastCancelByOwner.get(s.id) : null;
    return lc && <div data-sub-cancel-reason style={{ fontSize: 12, color: c.textMuted, marginTop: 2, lineHeight: 1.45, maxWidth: 380 }}>Cancelled {fmtDate(lc.created_at)} · {cancelReasonLabel(lc.reason)}{lc.note && <span style={{ color: c.textSub }}> “{lc.note}”</span>}</div>;
  };
  const salonById = new Map(salons.map(s => [s.id, s]));
  const signupStatus = (id) => {
    const everPaid = paidOwners.has(id);
    if (salonById.get(id)?.deactivated_at) return { badge: { label: "deactivated", color: c.textMuted }, note: null };
    const s = subById.get(id);
    if (s) {
      const note = s.churning ? (s.plan_expires_at ? `ends ${fmtDate(s.plan_expires_at)}` : null)
        : s.classification === "trialing" ? (s.trial_ends_at ? `until ${fmtDate(s.trial_ends_at)}` : null)
        : s.classification === "past_due" && !everPaid ? (s.trial_ends_at ? `ended ${fmtDate(s.trial_ends_at)}` : null)
        : s.classification === "cancelled" ? (s.plan_expires_at ? `ended ${fmtDate(s.plan_expires_at)}` : null)
        : null;
      return { badge: statusBadge(s.classification, s.churning, c, accent, everPaid), note };
    }
    return { badge: { label: statusText(salonById.get(id)?.subscription_status, everPaid), color: c.textMuted }, note: null };
  };
  // Omzet van salons (voltooide afspraken), per munt.
  const salonRevenue = totalsByCurrency(salons, s => s.total_revenue).filter(t => Math.round(t.total) !== 0);

  // Cron: elke job uit de lijst plus de bewaakte jobs die nog nooit een
  // hartslag schreven; rood bovenaan. Alleen als de RPC echt laadde, anders
  // zou een mislukte lading alles als "nooit gedraaid" tonen.
  const cronLoaded = loaded && !loadErrors.some(e => e.fn === "admin_cron_summary");
  const cronRank = { down: 0, recovered: 1, ok: 2 };
  const cronRows = [
    ...cron,
    ...(cronLoaded ? Object.keys(CRON_MAX_AGE_H).filter(n => !cron.some(j => j.job_name === n)).map(n => ({ job_name: n, missing: true, runs_last_7d: 0, errors_last_7d: 0, total_items_processed_7d: 0 })) : []),
  ].map(j => ({ ...j, st: cronState(j, cronAt ?? now) }))
    .sort((a, b) => cronRank[a.st.level] - cronRank[b.st.level] || a.job_name.localeCompare(b.job_name));
  const cronDown = cronRows.filter(j => j.st.level === "down").length;

  // "Needs attention" (12-11-2026): alles waar een actie bij hoort op één
  // plek bovenaan Overview, ernstigste eerst. Elke regel verwijst naar de tab
  // met de details. Een salon met een afgelopen proef of mislukte betaling
  // staat niet nóg eens onder "stuck in onboarding".
  const nameOf = (s) => String(s.business_name || s.slug || "").trim() || "(no name)";
  const dayOf = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const within = (iso, days) => !!iso && new Date(iso).getTime() <= now + days * 864e5;
  const subsLive = subs.filter(s => !salonById.get(s.id)?.deactivated_at);

  // Betalingen (ronde 3): feed zonder de overbodige "checkout geopend"-regels,
  // en per salon de laatste echte poging (feed = nieuwste eerst).
  const payFeed = collapsePayments(payEvents);
  // Afgebroken/mislukt maar daarna toch betaald ("paid later"). Gerekend vanaf
  // het openen van de checkout: Get Niq'd Up opende op 24-10 twee checkouts,
  // betaalde de tweede en de eerste verliep pas daarna.
  const openedAt = new Map(payEvents.filter(e => e.event_type === "first_payment.created" && e.mollie_payment_id).map(e => [e.mollie_payment_id, e.created_at]));
  const paidLaterOf = (e) => {
    if (e.status !== "expired" && e.status !== "failed") return false;
    const from = openedAt.get(e.mollie_payment_id) || e.created_at;
    return payFeed.some(x => x.owner_id === e.owner_id && x.status === "paid" && Number(x.amount_eur) > 0 && x.created_at > from);
  };
  const lastTry = new Map();
  for (const e of payFeed) {
    if (!e.owner_id || e.event_type === "subscription.changed" || e.event_type === "first_payment.created") continue;
    if (!lastTry.has(e.owner_id)) lastTry.set(e.owner_id, e);
  }
  // Wilde betalen maar het lukte niet (laatste 14 dagen): een afgebroken
  // checkout bij een salon die nu niet betaalt, of een mislukte afschrijving.
  const unfinished = [...lastTry.values()].filter(e =>
    now - new Date(e.created_at).getTime() <= 14 * 864e5 &&
    !salonById.get(e.owner_id)?.deactivated_at &&
    !paidLaterOf(e) &&
    (e.status === "failed" || (e.status === "expired" && subById.get(e.owner_id)?.classification !== "paying")));
  // Automatische mails per salon, nieuwste eerst (zo komen ze uit de RPC).
  const emailsByOwner = new Map();
  for (const m of lifeEmails) { const a = emailsByOwner.get(m.owner_id) || []; a.push(m); emailsByOwner.set(m.owner_id, a); }
  const lastNudge = (id) => (emailsByOwner.get(id) || []).find(m => m.kind === "no_services" || m.kind === "no_bookings" || m.kind === "halfway");

  // Elke regel: items { id, name, extra }; met id opent de naam het detailpaneel.
  const unfinishedIds = new Set(unfinished.map(e => e.owner_id));
  const listedBilling = new Set([...trialEnded, ...paymentFailed].map(s => s.id));
  const it = (s, extra) => ({ id: s.id, name: nameOf(s), extra });
  const attention = [
    { key: "cron", tone: "danger", tab: "system", tabLabel: "System", title: "Automatic job stopped or failing",
      items: cronRows.filter(j => j.st.level === "down").map(j => ({ name: CRON_LABEL[j.job_name]?.[0] || j.job_name, extra: j.missing ? "never ran" : `${j.st.failed ? "failed" : "last ran"} ${relTime(j.last_ran_at, cronAt ?? now)}` })) },
    { key: "newsletter_paused", tone: "danger", tab: "system", tabLabel: "System", title: "Newsletter paused",
      items: newsletters.filter(n => n.status === "paused").map(n => ({ id: n.owner_id, name: n.business_name || "(no name)", extra: NEWS_PAUSE[n.paused_reason] || null })) },
    { key: "payment_failed", tone: "danger", tab: "billing", to: { money: "payments", pay: "problems" }, tabLabel: "Payments", title: "Payment failed",
      items: paymentFailed.map(s => it(s, s.plan_expires_at ? `unpaid since ${dayOf(s.plan_expires_at)}` : null)) },
    { key: "unfinished", tone: "warning", tab: "billing", to: { money: "payments", pay: "problems" }, tabLabel: "Payments", title: "Tried to pay, did not finish",
      items: unfinished.map(e => it(salonById.get(e.owner_id) || { id: e.owner_id, business_name: e.business_name, slug: e.slug }, `${paymentLabel(e).label.toLowerCase()}, ${dayOf(e.created_at)}`)) },
    { key: "leaving", tone: "warning", tab: "billing", to: { money: "cancel" }, tabLabel: "Cancellations", title: "Cancelled, access still running",
      items: subsLive.filter(s => s.churning).map(s => it(s, s.plan_expires_at ? `ends ${dayOf(s.plan_expires_at)}` : null)) },
    { key: "quiet", tone: "warning", tab: "salons", to: { filter: "risk" }, tabLabel: "Salons", title: "Fewer new bookings than usual",
      items: salons.map(s => [s, quietOf(s)]).filter(([, q]) => q).sort((a, b) => (a[1].now / (a[1].usual || 1)) - (b[1].now / (b[1].usual || 1))).map(([s, q]) => {
        const n = notesOf(s.id)[0]; // net nog gesproken? dan staat dat erbij
        return it(s, `${quietText(q)}${n && now - new Date(n.created_at).getTime() < 30 * 864e5 ? `, note ${dayOf(n.created_at)}` : ""}`);
      }) },
    { key: "salon_mail", tone: "warning", tab: "system", tabLabel: "System", title: "Email address of a salon doesn't work",
      items: mailMisses.filter(m => m.salon_mail).map(m => ({ id: m.owner_id, name: m.business_name || "(no name)", extra: `${ownMail(m)}, call or WhatsApp` })) },
    { key: "trial_ended", tone: "warning", tab: "salons", to: { filter: "risk" }, tabLabel: "Salons", title: "Trial ended without a plan",
      items: trialEnded.filter(s => !unfinishedIds.has(s.id)).map(s => { const t = subById.get(s.id)?.trial_ends_at; return it(s, t ? dayOf(t) : null); }) },
    { key: "stuck", tone: "warning", tab: "onboarding", tabLabel: "Onboarding", title: "Stuck in onboarding",
      items: stuck.filter(o => !listedBilling.has(o.id) && !unfinishedIds.has(o.id)).map(o => {
        const n = lastNudge(o.id);
        return it(o, `${o.why === "no_services" ? "no services" : o.appts ? "1 booking" : "no bookings"}${n ? `, emailed ${dayOf(n.sent_at)}` : ""}`);
      }) },
    { key: "trial_ending", tone: "info", tab: "billing", to: { money: "subs" }, tabLabel: "Revenue", title: "Trial ends within 7 days",
      items: subsLive.filter(s => s.classification === "trialing" && within(s.trial_ends_at, 7)).map(s => { const n = obById.get(s.id)?.appts; return it(s, `${dayOf(s.trial_ends_at)}${n == null ? "" : `, ${n || "no"} booking${n === 1 ? "" : "s"}`}`); }) },
    { key: "renewing", tone: "quiet", tab: "billing", to: { money: "subs" }, tabLabel: "Revenue", title: "Renews within 7 days",
      items: subsLive.filter(s => s.classification === "paying" && !s.churning && within(s.plan_expires_at, 7))
        .sort((a, b) => new Date(a.plan_expires_at) - new Date(b.plan_expires_at))
        .map(s => it(s, `${dayOf(s.plan_expires_at)}${s.billing_interval === "yearly" ? ", yearly: pays by link" : ""}`)) },
  ].filter(a => a.items.length);
  const toneColor = { danger: c.danger, warning: c.warning, info: accent, quiet: c.textSub };

  // Salons-tab sorteren (ronde 3). Status: problemen bovenaan.
  const STATUS_RANK = { "payment failed": 0, "trial ended": 1, leaving: 2, trial: 3, "no trial": 4, free: 5, paying: 6, deactivated: 7 };
  const ts = (iso) => (iso ? new Date(iso).getTime() : 0);
  const sortVal = {
    name: s => nameOf(s).toLowerCase(),
    status: s => STATUS_RANK[signupStatus(s.id).badge.label] ?? 8,
    staff: s => s.staff_count || 0,
    appts: s => s.appt_count || 0,
    revenue: s => Number(s.total_revenue) || 0,
    seen: s => ts(s.last_seen),
    booking: s => ts(s.last_activity),
    created: s => ts(s.created_at),
  };
  const sortedSalons = [...visibleSalons].sort((a, b) => {
    const f = sortVal[salonSort.key] || sortVal.created;
    const va = f(a), vb = f(b);
    return (va < vb ? -1 : va > vb ? 1 : 0) * salonSort.dir || ts(b.created_at) - ts(a.created_at);
  });

  // Omzet van salons per dag, één lijn per munt (bedragen niet omgerekend).
  // Vaste as van 30 dagen t/m vandaag; dagen zonder afspraken tellen als 0.
  // Toekomstige dagen vallen weg: de RPC gaf tot 12-11-2026 ook afspraken tot
  // maanden vooruit mee, waardoor de lijn na vandaag naar nul zakte.
  const sparkline = (() => {
    if (!timeline.length) return null;
    const days = [];
    for (let i = 29; i >= 0; i--) { const d = new Date(now); d.setDate(d.getDate() - i); days.push(localIso(d)); }
    const idx = new Map(days.map((d, i) => [d, i]));
    const series = new Map();
    for (const r of timeline) {
      const i = idx.get(String(r.day).slice(0, 10));
      if (i == null) continue;
      const cur = currencyForCountry(r.country_code);
      const s = series.get(cur.code) || { code: cur.code, symbol: cur.symbol, vals: days.map(() => 0), total: 0 };
      s.vals[i] += Number(r.revenue) || 0;
      s.total += Number(r.revenue) || 0;
      series.set(cur.code, s);
    }
    const list = [...series.values()].filter(s => s.total > 0).sort((a, b) => (b.code === "EUR") - (a.code === "EUR") || b.total - a.total);
    if (!list.length) return null;
    return { days, lines: list };
  })();

  // ── Opmaak (29-12-2026): zelfde vormtaal als de nieuwe salon-app ──
  const px = isMobile ? 16 : 20;
  const tabNow = tab;
  const pausedNews = newsletters.filter(n => n.status === "paused").length;
  const jobsOk = cronRows.length - cronDown;
  const nav = [
    { key: "overview", icon: "dashboard", label: "Overview", badge: attention.filter(a => a.tone === "danger").length, tone: "danger" },
    { key: "salons", icon: "team", label: "Salons" },
    { key: "billing", icon: "creditcard", label: "Revenue", badge: paymentFailed.length, tone: "danger" },
    { key: "onboarding", icon: "target", label: "Onboarding", badge: stuck.length },
    { key: "ratings", icon: "salon", label: "Ratings" },
    { key: "system", icon: "instellingen", label: "System", badge: cronDown + pausedNews, tone: "danger" },
  ];
  const head = {
    overview: ["Overview", new Date(now).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })],
    salons: ["Salons", "Every salon on Vellu. Open one to see everything about it."],
    billing: ["Revenue", "What Vellu earns from subscriptions, always in euro."],
    onboarding: ["Onboarding", "New salons that need a hand, and the price lists they uploaded."],
    ratings: ["Ratings", "What salons think of Vellu."],
    system: ["System", "Newsletters and the automatic jobs."],
  }[tabNow];

  // Nog niet (of niet) geladen: een streepje, nooit "€0" of "alles goed".
  const eur = (n) => (n == null ? "—" : fmtEur(n));
  const failedLoad = (fn) => loadErrors.some(e => e.fn === fn);
  const jobsText = cronRows.length ? (cronDown ? `${cronDown} of ${cronRows.length} not working` : `All ${jobsOk} working`) : loaded ? "Could not load" : "Loading…";
  const newsText = pausedNews ? `${pausedNews} paused` : newsletters.length ? (newsletters.some(n => n.status === "sending") ? "Sending now" : "Nothing waiting") : failedLoad("admin_newsletters") ? "Could not load" : loaded ? "Nothing waiting" : "Loading…";
  const empty = (text) => <div style={{ color: c.textMuted, fontSize: 13, padding: `6px ${px}px 20px` }}>{text}</div>;
  // Eén regel in een kaart: links de inhoud, rechts een bedrag, status of knop.
  const lineStyle = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 14, padding: `12px ${px}px`, borderTop: `1px solid ${c.border}`, fontSize: 13 };
  const small = { fontSize: 12, color: c.textMuted, lineHeight: 1.5 };
  const amount = { fontFamily: DISP, fontSize: 19, lineHeight: 1.1, whiteSpace: "nowrap" };
  const cronCount = (j) => <>{num(j.runs_last_7d)} runs, {num(j.total_items_processed_7d)} handled{j.errors_last_7d > 0 && <span style={{ color: j.last_status === "success" ? c.warning : c.danger }}>, {j.errors_last_7d} error{j.errors_last_7d === 1 ? "" : "s"}</span>}</>;
  const more = (n, shown, onMore, attrs) => n > shown && (
    <div style={{ padding: `12px ${px}px`, borderTop: `1px solid ${c.border}` }}><SetButton {...attrs} onClick={onMore}>Show more ({n - shown})</SetButton></div>
  );
  const th = (label, { right, tip, key } = {}) => <th key={key || label} title={tip} style={{ padding: "10px 12px", textAlign: right ? "right" : "left", fontSize: 12, fontWeight: 500, color: c.textMuted, whiteSpace: "nowrap", borderBottom: `1px solid ${c.border}` }}>{label}</th>;
  const td = { padding: "12px 12px", color: c.textSub, verticalAlign: "middle", borderBottom: `1px solid ${c.border}` };
  const tdR = { ...td, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };
  const table = { width: "100%", borderCollapse: "collapse", fontSize: 13 };

  // Salons in groepen, voor de keuzeknoppen en de statusbalk.
  const groupOf = (id) => { const l = signupStatus(id).badge.label; return l === "paying" ? "paying" : l === "trial" ? "trial" : l === "payment failed" || l === "trial ended" || l === "leaving" ? "risk" : "other"; };
  // Faalde de abonnementenlijst, dan is de stand van elke salon onbekend: dan
  // alleen "All" en "New", in plaats van iedereen onder "Free or stopped".
  const groupsKnown = subs.length > 0;
  const newInfo = new Map(recent.map(s => [s.id, s]));
  const inGroup = (s, g) => g === "all" || (!groupsKnown && g !== "new") || (g === "new" ? newInfo.has(s.id) : groupOf(s.id) === g || (g === "risk" && !!quietOf(s)));
  const shownSalons = sortedSalons.filter(s => inGroup(s, salonFilter));
  const countIn = (g) => visibleSalons.filter(s => inGroup(s, g)).length;
  const subLineOf = (s) => {
    const everPaid = paidOwners.has(s.id);
    if (s.churning) return s.plan_expires_at ? `Access ends ${fmtDate(s.plan_expires_at)}` : "Ends after this period";
    if (s.classification === "paying") return s.plan_expires_at ? `Renews ${fmtDate(s.plan_expires_at)}` : "Active";
    if (s.classification === "trialing") return s.trial_ends_at ? `Trial ends ${fmtDate(s.trial_ends_at)}` : "Trial";
    if (s.classification === "past_due") return everPaid ? (s.plan_expires_at ? `Unpaid since ${fmtDate(s.plan_expires_at)}` : "Unpaid") : (s.trial_ends_at ? `Trial ended ${fmtDate(s.trial_ends_at)}` : "Trial ended");
    if (s.classification === "cancelled" && s.plan_expires_at) return `Ended ${fmtDate(s.plan_expires_at)}`;
    return "—";
  };
  const planOf = (s, interval) => [s.plan, interval].filter(Boolean).map(x => x.charAt(0).toUpperCase() + x.slice(1)).join(" · ") || "—";

  // Proefperiodes (29-12-2026): wie loopt er nu, en wie ging daarna betalen.
  // Betaald = minstens één betaalde factuur, ook als ze later opzegden.
  const trialSection = () => {
    const running = subsLive.filter(s => s.classification === "trialing").sort((a, b) => ts(a.trial_ends_at) - ts(b.trial_ends_at));
    const known = loaded && !failedLoad("admin_subscription_invoices") && !failedLoad("admin_subscriptions_list") && !failedLoad("admin_salons_list");
    const over = salons.filter(s => { const sub = subById.get(s.id); return paidOwners.has(s.id) || (sub?.trial_ends_at && sub.classification !== "trialing" && sub.classification !== "comped" && new Date(sub.trial_ends_at).getTime() < now); });
    const lost = over.filter(s => !paidOwners.has(s.id)), few = lost.filter(s => (s.appt_count || 0) <= 1).length;
    const months = new Map();
    const inMonth = (iso) => { const k = String(iso).slice(0, 7); if (!months.has(k)) months.set(k, { key: k, paid: [], lost: [], running: 0 }); return months.get(k); };
    over.forEach(s => inMonth(s.created_at)[paidOwners.has(s.id) ? "paid" : "lost"].push(s));
    running.forEach(s => { const x = salonById.get(s.id); if (x) inMonth(x.created_at).running++; });
    const list = [...months.values()].sort((a, b) => b.key.localeCompare(a.key)).slice(0, 12), max = Math.max(1, ...list.map(m => m.paid.length + m.lost.length + m.running));
    return (
      <SetSection data-trials icon="clock" title="Trials" sub={known ? `${running.length} running now. ${over.length - lost.length} of ${over.length} finished trials became paying.` : undefined}>
        {!known ? empty(loaded ? "Could not load." : "Loading…") : <>
          {running.map(s => {
            const o = obById.get(s.id), left = Math.ceil((ts(s.trial_ends_at) - now) / 864e5);
            const st = !o ? null : !o.visible_services ? ["No services yet", c.warning] : !o.appts ? ["No bookings yet", c.warning] : o.appts === 1 ? ["Only 1 booking", c.warning] : ["On track", c.success];
            return (
              <div key={s.id} data-trial-row={st?.[0] || ""} style={lineStyle}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "4px 9px", flexWrap: "wrap" }}>{salonBtn(s.id, nameOf(s), { fontWeight: 600 })}{st && <StatusPill badge={{ label: st[0], color: st[1] }} />}</div>
                  {o && <div style={{ ...small, marginTop: 2 }}>{o.visible_services} service{o.visible_services === 1 ? "" : "s"} · {o.appts} booking{o.appts === 1 ? "" : "s"} · seen {relTime(o.last_seen)}</div>}
                </div>
                <div style={{ textAlign: "right", flexShrink: 0 }}><div style={{ fontWeight: 600, color: left <= 3 ? c.warning : c.text }}>{!s.trial_ends_at ? "no end date" : left <= 0 ? "ends today" : `${left} day${left === 1 ? "" : "s"} left`}</div>{s.trial_ends_at && <div style={small}>until {dayOf(s.trial_ends_at)}</div>}</div>
              </div>
            );
          })}
          {list.length > 0 && (
            <div data-trial-months style={{ borderTop: `1px solid ${c.border}`, padding: `14px ${px}px 16px` }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>What happened after the trial</div>
              <div style={{ ...small, margin: "2px 0 6px" }}>{!lost.length ? "Every finished trial became paying." : few ? `${few === lost.length ? (few === 1 ? "The 1" : `All ${few}`) : `${few} of the ${lost.length}`} that did not pay had at most 1 booking.` : `${lost.length} did not pay.`}</div>
              {list.map(m => (
                <div key={m.key} data-trial-month={m.key} style={{ display: "grid", gridTemplateColumns: isMobile ? "minmax(0, 1fr) auto" : "96px minmax(0, 220px) minmax(0, 1fr)", gap: isMobile ? "5px 10px" : "4px 16px", alignItems: "center", padding: "9px 0", fontSize: 13 }}>
                  <span>{new Date(`${m.key}-15T12:00:00`).toLocaleDateString("en-GB", { month: "short", year: "numeric" })}</span>
                  <span aria-hidden="true" style={{ display: "flex", gap: 3, ...(isMobile ? { gridColumn: "1 / -1", order: 3 } : {}) }}>
                    {[...m.paid.map(() => accent), ...m.lost.map(() => c.inputBorder), ...Array(m.running).fill(null)].map((col, k) => <span key={k} style={{ height: 10, width: `calc(${100 / max}% - 3px)`, maxWidth: 34, borderRadius: 3, boxSizing: "border-box", background: col || "transparent", border: col ? "none" : `1.5px dashed ${c.textMuted}` }} />)}
                  </span>
                  <span style={{ textAlign: isMobile ? "right" : "left" }}>{m.paid.length + m.lost.length > 0 && <>{m.paid.length} of {m.paid.length + m.lost.length} paid</>}{m.running > 0 && <span style={{ color: c.textMuted }}>{m.paid.length + m.lost.length > 0 ? ", " : ""}{m.running} still in trial</span>}</span>
                  {m.lost.length > 0 && <span style={{ ...small, gridColumn: isMobile ? "1 / -1" : "3", order: 4 }}>Did not pay: {m.lost.map((s, k) => <span key={s.id}>{k > 0 && ", "}{salonBtn(s.id, nameOf(s), { color: c.textSub })}</span>)}</span>}
                </div>
              ))}
              <div style={{ display: "flex", gap: "6px 16px", flexWrap: "wrap", ...small, marginTop: 6 }}>
                {[["Paid", accent], ["Did not pay", c.inputBorder], ["Still in trial", null]].map(([t, col]) => <span key={t} style={{ display: "inline-flex", alignItems: "center", gap: 7 }}><span aria-hidden="true" style={{ width: 11, height: 10, borderRadius: 3, boxSizing: "border-box", background: col || "transparent", border: col ? "none" : `1.5px dashed ${c.textMuted}` }} />{t}</span>)}
              </div>
            </div>
          )}
          <div style={{ padding: `4px ${px}px 14px`, borderTop: `1px solid ${c.border}` }}>
            <SetMore label="How is this counted?">Per month in which the salon signed up. Paid means at least one paid invoice, also if they cancelled later. Deleted salons, free accounts and the demo are not counted.</SetMore>
          </div>
        </>}
      </SetSection>
    );
  };
  // Boekingspagina's, laatste 30 dagen: hoe vaak geopend, en wie de nieuwe
  // afspraken maakte. Het percentage pas vanaf 10 bezoeken, daaronder zegt het niets.
  const pagesSection = () => {
    const rows = sources.map(r => ({ ...r, salon: salonById.get(r.owner_id) })).filter(r => r.salon && !r.salon.deactivated_at);
    const used = rows.filter(r => r.visits_30d + r.online_30d + r.salon_30d > 0).sort((a, b) => b.visits_30d - a.visits_30d || (b.online_30d + b.salon_30d) - (a.online_30d + a.salon_30d));
    const unseen = rows.filter(r => !r.visits_30d && ["paying", "trialing"].includes(subById.get(r.owner_id)?.classification));
    const sum = (k) => rows.reduce((t, r) => t + r[k], 0), since = sources.find(r => r.since)?.since;
    const max = Math.max(1, ...used.map(r => r.online_30d + r.salon_30d)), shown = allPages ? used : used.slice(0, 8);
    const cols = "minmax(0, 1.1fr) 74px minmax(0, 1.5fr) 132px", head = { ...small, padding: `0 ${px}px 9px`, display: "grid", gridTemplateColumns: cols, gap: 16 };
    const bar = (w, col) => w > 0 && <span style={{ height: 10, width: `${(w / max) * 100}%`, minWidth: 4, borderRadius: 3, background: col }} />;
    const total = (label, n) => <div key={label} data-pages-total={label} style={{ padding: `13px ${px}px` }}><div style={{ fontSize: 12.5, color: c.textSub }}>{isMobile ? label.replace("Added by the", "By the") : label}</div><div style={{ fontFamily: DISP, fontSize: 28, lineHeight: 1.15, marginTop: 3 }}>{num(n)}</div></div>;
    return (
      <SetSection data-booking-pages icon="eye" title="Booking pages" sub={`Last 30 days.${since && now - new Date(`${since}T12:00:00`).getTime() < 29 * 864e5 ? ` Counted since ${dayOf(`${since}T12:00:00`)}, so not a full month yet.` : ""}`}>
        {!loaded || failedLoad("admin_booking_sources") ? empty(loaded ? "Could not load." : "Loading…") : !used.length ? empty("Nothing counted yet. This fills in by itself.") : <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", borderTop: `1px solid ${c.border}`, borderBottom: `1px solid ${c.border}`, marginBottom: isMobile ? 0 : 12 }}>
            {total("Page visits", sum("visits_30d"))}{total("Booked online", sum("online_30d"))}{total("Added by the salon", sum("salon_30d"))}
          </div>
          {!isMobile && <div style={head}><span>Salon</span><span>Visits</span><span>New bookings</span><span style={{ textAlign: "right" }}>Visits that booked</span></div>}
          {shown.map((r, k) => {
            const pct = r.visits_30d >= 10 && r.online_30d <= r.visits_30d ? `${Math.round((r.online_30d / r.visits_30d) * 100)}%` : null;
            return (
              <div key={r.owner_id} data-page-row={r.owner_id} style={{ borderTop: isMobile && !k ? "none" : `1px solid ${c.border}`, padding: `11px ${px}px`, fontSize: 13, display: "grid", gridTemplateColumns: isMobile ? "minmax(0, 1fr) auto" : cols, gap: isMobile ? "7px 12px" : 16, alignItems: "center" }}>
                <span style={{ minWidth: 0 }}>{salonBtn(r.owner_id, nameOf(r.salon), { fontWeight: 600 })}</span>
                <span>{num(r.visits_30d)}{isMobile && ` visit${r.visits_30d === 1 ? "" : "s"}`}</span>
                <span style={{ minWidth: 0, gridColumn: isMobile ? "1 / -1" : undefined }}>
                  <span aria-hidden="true" style={{ display: "flex", gap: 2, marginBottom: 5 }}>{bar(r.online_30d, accent)}{bar(r.salon_30d, c.inputBorder)}</span>
                  <span style={small}>{r.online_30d} online, {r.salon_30d} by the salon{isMobile && pct ? `. ${pct} of visits booked` : ""}</span>
                </span>
                {!isMobile && <span style={{ textAlign: "right", color: pct ? c.text : c.textMuted }}>{pct || "—"}</span>}
              </div>
            );
          })}
          <div style={{ borderTop: `1px solid ${c.border}`, padding: `12px ${px}px 14px`, ...small }}>
            {used.length > 8 && <SetButton data-pages-all onClick={() => setAllPages(o => !o)} style={{ marginBottom: 10 }}>{allPages ? "Show fewer" : `Show all ${used.length}`}</SetButton>}
            <div style={{ display: "flex", gap: "6px 16px", flexWrap: "wrap" }}>
              {[["Booked online by the client", accent], ["Added by the salon", c.inputBorder]].map(([t, col]) => <span key={t} style={{ display: "inline-flex", alignItems: "center", gap: 7 }}><span aria-hidden="true" style={{ width: 11, height: 10, borderRadius: 3, background: col }} />{t}</span>)}
            </div>
            {unseen.length > 0 && <div data-pages-unseen style={{ marginTop: 9 }}>No visits in this period: {unseen.map((r, k) => <span key={r.owner_id}>{k > 0 && ", "}{salonBtn(r.owner_id, nameOf(r.salon), { color: c.textSub })}</span>)}</div>}
            <SetMore label="How is this counted?">One visit is one time the page was opened, so somebody who comes back counts again. Salons that are logged in and the demo are not counted, and nothing about the visitor is stored. Till sales and imported appointments are left out. Bookings that were cancelled later still count, and when a salon books for a client through its own booking page, that counts as online.</SetMore>
          </div>
        </>}
      </SetSection>
    );
  };
  // Hoe vonden de salons Vellu (invullen in het paneel van de salon).
  const foundSection = () => {
    const rows = [...FOUND_VIA, [null, "Not filled in"]].map(([key, text]) => ({ key, text, list: salons.filter(s => foundViaOf(s) === key) })).filter(r => r.list.length);
    const max = Math.max(1, ...rows.map(r => r.list.length));
    return (
      <SetSection data-found icon="share" title="How they found Vellu" sub="Open a salon to fill this in, under Notes.">
        {!loaded || failedLoad("admin_salon_notes_list") ? empty(loaded ? "Could not load." : "Loading…") : rows.length === 0 ? empty("No salons yet.") : rows.map(r => (
          <div key={r.key || "none"} data-found-row={r.key || "none"} style={{ borderTop: `1px solid ${c.border}`, padding: `11px ${px}px`, fontSize: 13, display: "grid", gridTemplateColumns: isMobile ? "minmax(0, 1fr) auto" : "150px minmax(0, 220px) minmax(0, 1fr)", gap: isMobile ? "4px 10px" : "4px 16px", alignItems: "center" }}>
            <span style={{ color: r.key ? c.text : c.textMuted }}>{r.text}</span>
            <span style={{ display: "flex", alignItems: "center", gap: 9 }}>{!isMobile && <span aria-hidden="true" style={{ height: 10, width: `${Math.round((r.list.length / max) * 80)}%`, minWidth: 8, borderRadius: 3, background: r.key ? accent : c.inputBorder }} />}<strong style={{ fontWeight: 700 }}>{r.list.length}</strong></span>
            <span style={{ ...small, gridColumn: isMobile ? "1 / -1" : undefined }}>{r.list.slice(0, 12).map((s, k) => <span key={s.id}>{k > 0 && ", "}{salonBtn(s.id, nameOf(s), { color: c.textSub })}</span>)}{r.list.length > 12 && ` and ${r.list.length - 12} more`}</span>
          </div>
        ))}
      </SetSection>
    );
  };

  const TONE_GROUP = [["danger", "Do this now"], ["warning", "Follow up"], ["info", "Coming up"]];
  const ATTENTION_ICON = { cron: "alerttri", newsletter_paused: "mail", payment_failed: "creditcard", unfinished: "creditcard", leaving: "logout", quiet: "analytics", salon_mail: "mail", trial_ended: "clock", stuck: "target", trial_ending: "clock", renewing: "repeat" };
  const salonMsg = salonActionMsg && (
    <SetNote data-salon-action-msg role="status" tone={salonActionMsg.bad ? "danger" : "ok"} style={{ marginBottom: 14 }}
      action={<button type="button" onClick={() => setSalonActionMsg(null)} aria-label="Close" style={{ background: "none", border: "none", color: c.textMuted, cursor: "pointer", padding: 4, display: "inline-flex" }}><NavIcon name="xmark" size={14} /></button>}>{salonActionMsg.text}</SetNote>
  );
  // In het paneel van díe salon, anders bovenaan de pagina: nooit bij een andere.
  const msgInPanel = !!salonActionMsg && salonActionMsg.id === detailId && salonById.has(detailId);

  return (
    <Layout accent={accent} maxWidth="100%" appRing>
      <SetProvider value={{ accent, isMobile, lang: "en" }}>
      <style>{`.vl-tiles-odd>:last-child{grid-column:1/-1}.vl-admin-tile{transition:border-color .15s,background .15s}.vl-admin-tile:hover{border-color:${c.borderHover}!important;background:${c.bgCardHover}!important}.vl-admin-row{cursor:pointer}.vl-admin-row:hover>td{background:${c.bgCardHover}}.vl-admin-row:last-child>td{border-bottom:none!important}`}</style>
      <AdminShell nav={nav} tab={tabNow} onTab={(k) => go(k)} title={head[0]} sub={head[1]} onLogout={onLogout}
        updated={refreshing ? "Loading…" : loadedAt ? `Updated ${new Date(loadedAt).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}` : ""}
        updatedTitle={loadedAt ? new Date(loadedAt).toLocaleString("nl-NL") : undefined} refreshing={refreshing} onRefresh={() => loadAll()}>

        {loadErrors.length > 0 && (
          <SetNote data-admin-load-errors role="alert" tone="danger" style={{ marginBottom: 14 }} action={<SetButton onClick={() => loadAll()} disabled={refreshing}>{refreshing ? "Loading…" : "Try again"}</SetButton>}>
            <strong style={{ fontWeight: 600 }}>Some data did not load, so parts of this page may be empty or out of date.</strong>
            <div style={{ fontFamily: MONO, fontSize: 11, color: c.textSub, marginTop: 4, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{loadErrors.map(e => `${e.fn}: ${e.message}`).join("\n")}</div>
          </SetNote>
        )}

        {/* Uitslag van deactiveren/verwijderen: in het paneel zelf, of hier als dat dicht is. */}
        {!msgInPanel && salonMsg}

        {/* ── OVERZICHT ── */}
        {tabNow === "overview" && (
          <>
            <Tiles>
              <Tile label="Monthly income" value={eur(billing?.mrr_eur)} sub={billing ? `${billing.paying_count} paying salon${Number(billing.paying_count) === 1 ? "" : "s"}` : " "} onClick={() => go("billing", { money: "subs" })} />
              <Tile label="Received, last 30 days" value={eur(billing?.collected_30d_eur)} sub={billing ? `${eur(billing.collected_total_eur)} in total` : " "} onClick={() => go("billing", { money: "invoices" })} />
              <Tile label="Trials running" value={billing?.trialing_count ?? "—"} sub={subs.length ? `${subsLive.filter(s => s.classification === "trialing" && within(s.trial_ends_at, 7)).length} end within 7 days` : " "} onClick={() => go("salons", { filter: "trial" })} />
              <Tile label="Salons" value={overview?.total_salons ?? "—"} sub={overview ? `${overview.salons_last_7d ?? 0} new this week` : " "} onClick={() => go("salons", { filter: "all" })} />
            </Tiles>

            <div style={{ display: "grid", gridTemplateColumns: isMobile ? "minmax(0, 1fr)" : "minmax(0, 1.65fr) minmax(0, 1fr)", gap: isMobile ? 0 : 14, alignItems: "start" }}>
              {/* Pas na de eerste lading, anders flitst "niets". */}
              {loaded ? (
                <SetSection data-needs-attention icon="alerttri" title="Needs attention" tone={undefined}>
                  {attention.length === 0 && empty("Nothing right now: no failed payments, stuck salons or stopped jobs.")}
                  {TONE_GROUP.map(([tone, label]) => {
                    const rows = attention.filter(a => (a.tone === "quiet" ? "info" : a.tone) === tone);
                    return rows.length > 0 && (
                      <div key={tone} data-attention-group={tone}>
                        <div style={{ padding: `9px ${px}px`, borderTop: `1px solid ${c.border}`, background: c.inputBg, fontSize: 12, fontWeight: 600, color: tone === "danger" ? c.danger : c.textSub, display: "flex", alignItems: "center", gap: 8 }}>
                          <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 2, background: toneColor[tone] }} />{label}<span style={{ fontWeight: 500, color: c.textMuted }}>{rows.reduce((n, a) => n + a.items.length, 0)}</span>
                        </div>
                        {rows.map((a) => (
                          <div key={a.key} data-attention={a.key} style={{ display: "flex", gap: 13, padding: `13px ${px}px`, borderTop: `1px solid ${c.border}` }}>
                            <span aria-hidden="true" style={{ width: 32, height: 32, borderRadius: 8, background: c.bgCardHover, color: toneColor[a.tone], display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><NavIcon name={ATTENTION_ICON[a.key]} size={15} /></span>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, minHeight: 20 }}>
                                <div style={{ fontSize: 13.5, fontWeight: 600 }}>{a.title}</div>
                                <button type="button" onClick={() => go(a.tab, a.to)} style={{ fontSize: 12, color: accent, background: "none", border: "none", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5, whiteSpace: "nowrap", padding: "3px 0", flexShrink: 0, fontFamily: "inherit" }}>{a.tabLabel}<ArrowRight /></button>
                              </div>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                                {a.items.map((x) => {
                                  const inner = <><strong style={{ fontWeight: 600, color: c.text }}>{x.name}</strong>{x.extra && <span style={{ color: c.textMuted }}>{x.extra}</span>}</>;
                                  const st = { background: c.bg, border: `1px solid ${c.border}`, borderRadius: 8, padding: "6px 10px", fontSize: 12, lineHeight: 1.35, fontFamily: "inherit", display: "inline-flex", flexWrap: "wrap", columnGap: 7, textAlign: "left", maxWidth: "100%", overflowWrap: "anywhere" };
                                  return x.id ? <button key={x.id} type="button" data-salon-open={x.id} onClick={() => setDetailId(x.id)} style={{ ...st, cursor: "pointer" }}>{inner}</button> : <span key={x.name} style={st}>{inner}</span>;
                                })}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </SetSection>
              ) : <SetSection icon="alerttri" title="Needs attention">{empty("Loading…")}</SetSection>}

              <div>
                <SetSection data-recent-signups icon="sparkle" title="New salons" action={<SetButton onClick={() => go("salons", { filter: "new" })}>See all</SetButton>}>
                  {recent.length === 0 && empty("No signups in the last 30 days.")}
                  {recent.slice(0, 5).map(s => (
                    <div key={s.id} style={lineStyle}>
                      <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                        <div style={{ fontWeight: 600 }}>{salonBtn(s.id, s.business_name || "(no name)")}</div>
                        <div style={small}>{[s.city, relTime(s.created_at), s.referred_by_name && `via ${s.referred_by_name}`].filter(Boolean).join(" · ")}</div>
                      </div>
                      <span data-signup-status><StatusPill badge={signupStatus(s.id).badge} /></span>
                    </div>
                  ))}
                </SetSection>
                <SetSection data-system-summary icon="instellingen" title="System" action={<SetButton onClick={() => go("system")}>Open</SetButton>}>
                  {[["Automatic jobs", jobsText, cronDown > 0], ["Newsletters", newsText, pausedNews > 0]].map(([label, text, bad]) => (
                    <div key={label} style={lineStyle}><span>{label}</span><span style={{ display: "inline-flex", alignItems: "center", gap: 8, color: bad ? c.danger : c.textSub, fontWeight: bad ? 600 : 400, fontSize: 12.5 }}>
                      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: bad ? c.danger : /^(Loading|Could)/.test(text) ? c.inputBorder : c.success }} />{text}</span></div>
                  ))}
                </SetSection>
              </div>
            </div>

            {pagesSection()}

            <SetSection icon="analytics" title="What the salons do" sub="Appointments and revenue of all salons together." style={{ marginTop: 0 }}>
              <div style={{ display: "grid", gridTemplateColumns: `repeat(${isMobile ? 2 : 4}, minmax(0, 1fr))`, borderTop: `1px solid ${c.border}` }}>
                {[["Appointments", overview?.total_appointments, `${num(overview?.appointments_last_30d)} in the last 30 days`], ["Clients", overview?.total_clients, "unique"], ["Staff accounts", overview?.total_staff, "with their own login"], ["Average per salon", overview?.avg_appointments_per_salon, "appointments"]].map(([label, v, sub], i) => (
                  <div key={label} style={{ padding: `14px ${px}px`, borderLeft: i % (isMobile ? 2 : 4) ? `1px solid ${c.border}` : "none", borderTop: isMobile && i > 1 ? `1px solid ${c.border}` : "none" }}>
                    <div style={{ fontSize: 12.5, color: c.textSub }}>{label}</div>
                    <div style={{ fontFamily: DISP, fontSize: 28, lineHeight: 1.15, margin: "3px 0 1px" }}>{v == null ? "—" : num(v)}</div>
                    <div style={small}>{sub}</div>
                  </div>
                ))}
              </div>
              {sparkline && <div style={{ padding: `16px ${px}px 14px`, borderTop: `1px solid ${c.border}` }}>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Salon revenue per day</div>
                <RevenueLines data={sparkline} />
              </div>}
              <div data-salon-revenue style={{ padding: `13px ${px}px`, borderTop: `1px solid ${c.border}`, display: "flex", flexWrap: "wrap", gap: "6px 18px", alignItems: "baseline", fontSize: 13, color: c.textSub }}>
                <span>Revenue so far</span>
                {salonRevenue.length ? salonRevenue.map(t => <span key={t.code} style={{ ...amount, color: c.text }}>{t.symbol}{Math.round(t.total).toLocaleString("nl-NL")}</span>) : "—"}
                <span style={small}>Completed appointments. Each currency on its own, never converted.</span>
              </div>
            </SetSection>
          </>
        )}

        {/* ── SALONS ── (aanmeldingen van de laatste 30 dagen = knop "New") */}
        {tabNow === "salons" && (
          <>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", marginBottom: 14 }}>
              <input className="input-field" type="search" data-salon-search placeholder="Search name, email, login or city" title="A Gmail address also finds the same inbox spelled with or without dots."
                value={search} onChange={e => setSearch(e.target.value)} style={{ fontSize: 13, padding: "10px 14px", borderRadius: 8, width: isMobile ? "100%" : 300 }} />
              <SetChips ariaLabel="Which salons" value={salonFilter} onChange={(v) => { setSalonFilter(v); setSalonShown(ROWS_STEP); }}
                options={[["all", "All"], ["paying", "Paying"], ["trial", "Trial"], ["risk", "At risk"], ["new", "New (30 days)"], ["other", "Free or stopped"]].filter(([k]) => groupsKnown || k === "all" || k === "new").map(([value, label]) => ({ value, label: `${label} ${countIn(value)}`, attrs: { "data-salon-filter": value } }))} />
            </div>
            <SetSection>
              {isMobile ? (
                <>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, padding: `0 ${px}px 12px`, marginTop: 12, fontSize: 12.5, color: c.textSub }}><span style={{ flex: 1 }}>Sort by</span>
                    <select data-salon-sort-select aria-label="Sort by" className="input-field" value={salonSort.key} onChange={e => setSalonSort({ key: e.target.value, dir: SORT_DEFAULT_DIR[e.target.value] })} style={{ width: "auto", padding: "8px 10px", borderRadius: 8 }}>
                      {[["created", "Newest"], ["name", "Name"], ["status", "Status"], ["seen", "Last seen"], ["booking", "Last booking"], ["appts", "Appointments"], ["revenue", "Revenue"], ["staff", "Staff"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                    <button type="button" data-salon-sort-dir className="btn-ghost" onClick={() => setSalonSort(s => ({ ...s, dir: -s.dir }))} aria-label="Reverse the order" title="Reverse the order" style={{ width: "auto", padding: 10, display: "inline-flex", borderRadius: 8 }}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 4v16M4.5 7.5L8 4l3.5 3.5" opacity={salonSort.dir > 0 ? 1 : 0.4} /><path d="M16 20V4M12.5 16.5L16 20l3.5-3.5" opacity={salonSort.dir < 0 ? 1 : 0.4} /></svg>
                    </button>
                  </div>
                  {shownSalons.slice(0, salonShown).map(s => (
                    <button key={s.id} type="button" data-salon-row={s.slug} data-salon-open={s.id} onClick={() => setDetailId(s.id)}
                      style={{ ...lineStyle, width: "100%", background: "none", borderLeft: "none", borderRight: "none", borderBottom: "none", textAlign: "left", font: "inherit", fontSize: 13, color: c.text, cursor: "pointer", opacity: s.deactivated_at ? 0.7 : 1 }}>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                          <span style={{ fontWeight: 600, fontSize: 14, minWidth: 0, overflowWrap: "anywhere" }}>{nameOf(s)}</span>
                          <span data-salon-status><StatusPill badge={signupStatus(s.id).badge} /></span>
                        </span>
                        <span style={{ ...small, display: "block", overflowWrap: "anywhere" }}>{[s.city, planOf(s, subById.get(s.id)?.billing_interval)].filter(Boolean).join(" · ")}</span>
                        <span style={{ ...small, display: "block", color: c.textSub, marginTop: 3 }}>{num(s.appt_count)} {Number(s.appt_count) === 1 ? "appointment" : "appointments"} · {fmtCur(s.country_code, s.total_revenue)} · seen {relTime(s.last_seen)}</span>
                        {salonHints(s)}
                      </span>
                      <span style={{ color: c.textMuted, display: "inline-flex" }}><ChevronRight /></span>
                    </button>
                  ))}
                </>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table style={table}>
                    <thead><tr>
                      {[
                        ["Salon", null, "name"], ["Status", "Same words as on the Revenue page, with the plan below.", "status"], ["Staff", null, "staff"], ["Appointments", null, "appts"],
                        ["Revenue", "Completed appointments, in the salon's own currency. Sorting compares the numbers as they are, without converting currencies.", "revenue"],
                        ["Last seen", "Last time the owner had Vellu open (login or session refresh, about hourly while the app is open). Staff accounts not counted.", "seen"],
                        ["Last booking", "Last time a new appointment was made, by a client online or by the salon.", "booking"],
                        ["Signed up", null, "created"],
                      ].map(([h, tip, key], i) => {
                        const active = salonSort.key === key, right = key === "staff" || key === "appts" || key === "revenue";
                        return (
                          <th key={key} title={tip || undefined} aria-sort={active ? (salonSort.dir > 0 ? "ascending" : "descending") : undefined} style={{ padding: "13px 12px", paddingLeft: i ? 12 : px, textAlign: right ? "right" : "left", borderBottom: `1px solid ${c.border}` }}>
                            <button type="button" data-salon-sort={key} onClick={() => setSalonSort(s => s.key === key ? { key, dir: -s.dir } : { key, dir: SORT_DEFAULT_DIR[key] })}
                              style={{ background: "none", border: "none", padding: 0, fontFamily: "inherit", fontSize: 12, fontWeight: active ? 700 : 500, color: active ? accent : c.textMuted, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5, whiteSpace: "nowrap" }}>
                              {h}
                              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ opacity: active ? 1 : 0.35 }}>{active && salonSort.dir > 0 ? <polyline points="6 15 12 9 18 15" /> : <polyline points="6 9 12 15 18 9" />}</svg>
                            </button>
                          </th>
                        );
                      })}
                      <th aria-hidden="true" style={{ borderBottom: `1px solid ${c.border}` }} />
                    </tr></thead>
                    <tbody>
                      {shownSalons.slice(0, salonShown).map(s => (
                        <tr key={s.id} className="vl-admin-row" data-salon-row={s.slug} onClick={() => setDetailId(s.id)} style={{ opacity: s.deactivated_at ? 0.7 : 1 }}>
                          <td style={{ ...td, paddingLeft: px }}>
                            {salonBtn(s.id, nameOf(s), { fontWeight: 600, fontSize: 13.5, textDecoration: "none" })}
                            <div style={{ ...small, overflowWrap: "anywhere" }}>{s.email}{s.city ? ` · ${s.city}` : ""}</div>
                            {salonHints(s)}
                          </td>
                          <td data-salon-status style={{ ...td, whiteSpace: "nowrap" }}>
                            <StatusPill badge={signupStatus(s.id).badge} />
                            <div style={{ ...small, marginTop: 3 }}>{planOf(s, subById.get(s.id)?.billing_interval)}</div>
                          </td>
                          <td style={tdR}>{s.staff_count}</td>
                          <td style={tdR}>{num(s.appt_count)}{s.upcoming_count > 0 && <div style={small}>{num(s.upcoming_count)} upcoming</div>}</td>
                          <td data-salon-revenue-cell style={{ ...tdR, color: c.text }}><span style={amount}>{fmtCur(s.country_code, s.total_revenue)}</span></td>
                          <td data-last-seen style={{ ...td, whiteSpace: "nowrap" }} title={s.last_seen ? fmtDateTime(s.last_seen) : undefined}>{relTime(s.last_seen)}</td>
                          <td style={{ ...td, whiteSpace: "nowrap" }} title={s.last_activity ? fmtDateTime(s.last_activity) : undefined}>{relTime(s.last_activity)}</td>
                          <td style={{ ...td, whiteSpace: "nowrap" }}>{fmtDate(s.created_at)}</td>
                          <td style={{ ...td, color: c.textMuted, paddingRight: px }}><ChevronRight /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {shownSalons.length === 0 && <div style={{ color: c.textMuted, fontSize: 13, padding: 24, textAlign: "center" }}>{loaded ? "No salons match." : "Loading…"}</div>}
              {more(shownSalons.length, salonShown, () => setSalonShown(n => n + ROWS_STEP), { "data-salons-more": "" })}
            </SetSection>
          </>
        )}

        {/* ── OMZET: het inkomen van Vellu zelf, in vier korte pagina's ── */}
        {tabNow === "billing" && (
          <>
            <SetChips ariaLabel="Part of revenue" value={money} onChange={setMoney} style={{ marginBottom: 14 }}
              options={[["subs", "Subscriptions"], ["invoices", "Invoices and VAT"], ["payments", "Payments"], ["cancel", `Cancellations${cancellations.length ? ` ${cancellations.length}` : ""}`]].map(([value, label]) => ({ value, label, attrs: { "data-money-tab": value } }))} />

            {money === "subs" && (
              <>
                <Tiles cols={3}>
                  <Tile label="Per month (MRR)" value={eur(billing?.mrr_eur)} sub={billing ? `${billing.paying_count} paying salon${Number(billing.paying_count) === 1 ? "" : "s"}` : " "} />
                  <Tile label="Per year (ARR)" value={eur(billing?.arr_eur)} sub="at this pace" />
                  <Tile label="Received so far" value={eur(billing?.collected_total_eur)} sub={billing ? `${billing.invoices_count ?? 0} invoices, ${eur(billing.collected_30d_eur)} in the last 30 days` : " "} />
                </Tiles>
                <SetSection data-sub-status icon="analytics" title="Where the salons are" pad>
                  {!groupsKnown ? <div style={small}>{loaded ? "Could not load the subscriptions." : "Loading…"}</div> : <StatusBar parts={STATUS_ORDER.map(([label, text, tint]) => ({ key: label, label: text, color: tint(c, accent), n: salons.filter(s => signupStatus(s.id).badge.label === label).length, onClick: () => go("salons", { filter: label === "paying" ? "paying" : label === "trial" ? "trial" : ["payment failed", "trial ended", "leaving"].includes(label) ? "risk" : "other" }) }))} />}
                  <SetMore label="How is this counted?">
                    MRR counts salons with an active Mollie subscription, plus yearly customers with a paid invoice covering today (the yearly flow is a one-off payment, no Mollie subscription). Yearly counts at its monthly equivalent (price ÷ 12). Trials and free or demo accounts contribute €0 until they convert. "Leaving" means cancelled, while access runs until the end of the paid period. All amounts in euro: Vellu always bills in euro, whatever currency the salon itself uses.
                  </SetMore>
                </SetSection>

                {/* Proeven die binnen 14 dagen aflopen: het moment om te helpen. */}
                {endingTrials.length > 0 && (
                  <SetSection data-ending-trials icon="clock" title="Trials ending soon" sub="Within 14 days: the moment to help them choose a plan." pad>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {[...endingTrials].sort((a, b) => new Date(a.trial_ends_at) - new Date(b.trial_ends_at)).map(s => (
                        <button key={s.id} type="button" data-salon-open={s.id} onClick={() => setDetailId(s.id)} style={{ background: c.bg, border: `1px solid ${c.border}`, borderRadius: 8, padding: "7px 11px", fontSize: 12.5, fontFamily: "inherit", cursor: "pointer", color: c.textMuted, display: "inline-flex", gap: 7, flexWrap: "wrap" }}>
                          <strong style={{ fontWeight: 600, color: c.text }}>{nameOf(s)}</strong>{dayOf(s.trial_ends_at)}
                        </button>
                      ))}
                    </div>
                  </SetSection>
                )}

                <SetSection data-subs icon="team" title="Per salon">
                  {isMobile ? subs.slice(0, subsShown).map(s => (
                    <div key={s.id} data-sub-row style={{ ...lineStyle, alignItems: "flex-start" }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600 }}>{salonBtn(s.id, nameOf(s))}</div>
                        <div style={small}>{planOf(s, s.billing_interval)}</div><div style={small}>{subLineOf(s)}</div>{cancelNote(s)}
                      </div>
                      <div style={{ textAlign: "right", flexShrink: 0 }}><StatusPill badge={statusBadge(s.classification, s.churning, c, accent, paidOwners.has(s.id))} />{Number(s.mrr_eur) > 0 && <div style={{ ...amount, marginTop: 6 }}>{fmtEur(s.mrr_eur)}</div>}</div>
                    </div>
                  )) : (
                    <div style={{ overflowX: "auto" }}>
                      <table style={table}>
                        <thead><tr><th style={{ padding: `10px 12px 10px ${px}px`, textAlign: "left", fontSize: 12, fontWeight: 500, color: c.textMuted, borderBottom: `1px solid ${c.border}` }}>Salon</th>{th("Status")}{th("Plan")}{th("Next")}{th("Per month", { right: true })}<th aria-hidden="true" style={{ borderBottom: `1px solid ${c.border}`, width: px - 12 }} /></tr></thead>
                        <tbody>
                          {subs.slice(0, subsShown).map(s => (
                            <tr key={s.id} data-sub-row className="vl-admin-row" onClick={() => setDetailId(s.id)}>
                              <td style={{ ...td, paddingLeft: px }}>{salonBtn(s.id, nameOf(s), { fontWeight: 600, fontSize: 13.5, textDecoration: "none" })}{cancelNote(s)}</td>
                              <td style={td}><StatusPill badge={statusBadge(s.classification, s.churning, c, accent, paidOwners.has(s.id))} /></td>
                              <td style={td}>{planOf(s, s.billing_interval)}</td>
                              <td style={{ ...td, whiteSpace: "nowrap" }}>{subLineOf(s)}</td>
                              <td style={{ ...tdR, color: Number(s.mrr_eur) > 0 ? c.text : c.textMuted }}><span style={amount}>{fmtEur(s.mrr_eur)}</span></td>
                              <td style={{ borderBottom: `1px solid ${c.border}` }} />
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {subs.length === 0 && empty("No subscriptions yet.")}
                  {more(subs.length, subsShown, () => setSubsShown(n => n + ROWS_STEP), { "data-subs-more": "" })}
                </SetSection>
              </>
            )}

            {/* Abonnementsomzet per maand/kwartaal/jaar (06-10-2026), voor de
                boekhouding (12-10-2026): per periode de splitsing btw-omzet /
                buiten de EU, een factuurlijst, een btw-aangiftekaart (kwartaal)
                en Excel/CSV. Bron: echt geïnde facturen, demo's uitgesloten. */}
            {money === "invoices" && (() => {
              const nowIso = localIso(new Date(now));
              const y = nowIso.slice(0, 4);
              const prevIso = (() => {
                const d = new Date(now), yy = d.getFullYear(), mm = d.getMonth();
                return localIso(revView === "month" ? new Date(yy, mm - 1, 1) : revView === "quarter" ? new Date(yy, mm - 3, 1) : new Date(yy - 1, 0, 1));
              })();
              // Periodesommen uit de facturen.
              const groups = new Map();
              for (const inv of subInvoices) {
                const key = periodKeyOf(revView, inv.issued_on);
                const g = groups.get(key) || { key, invoices: [], salons: new Set(), nlEx: 0, nlVat: 0, nlCount: 0, outTotal: 0, outCount: 0, total: 0 };
                g.invoices.push(inv);
                g.salons.add(inv.salon_id);
                g.total += Number(inv.total_eur) || 0;
                if (isNlVat(inv)) { g.nlEx += Number(inv.amount_excl_vat) || 0; g.nlVat += Number(inv.vat_amount) || 0; g.nlCount++; }
                else { g.outTotal += Number(inv.total_eur) || 0; g.outCount++; }
                groups.set(key, g);
              }
              const rows = [...groups.values()].sort((a, b) => b.key.localeCompare(a.key));
              const curKey = periodKeyOf(revView, nowIso);
              const prevKey = periodKeyOf(revView, prevIso);
              const cur = groups.get(curKey), prev = groups.get(prevKey);
              const ytdInv = subInvoices.filter((i) => String(i.issued_on || "").startsWith(y));
              const ytdTotal = ytdInv.reduce((s, i) => s + (Number(i.total_eur) || 0), 0);
              // Gekozen periode: zelf aangeklikt, anders de huidige als die
              // facturen heeft, anders de meest recente met facturen.
              const selKey = (revSel && groups.has(revSel)) ? revSel : (cur ? curKey : rows[0]?.key || null);
              const sel = selKey ? groups.get(selKey) : null;
              const selInvoices = sel ? sel.invoices.slice().sort((a, b) => String(a.issued_on).localeCompare(String(b.issued_on)) || String(a.invoice_number).localeCompare(String(b.invoice_number))) : [];
              // Btw op een factuur aan een salon buiten Nederland: staat erop,
              // dus wel afdragen (art. 37 Wet OB) — apart melden.
              const vatAbroad = selInvoices.filter((i) => isNlVat(i) && i.country_code && i.country_code !== "NL");
              const unit = revView;
              const maxTot = Math.max(1, ...rows.map((r) => r.total));
              const count = (n) => `${n} invoice${n === 1 ? "" : "s"}`;
              const selLabel = selKey ? periodLabelOf(revView, selKey) : "";
              const nlEx = sel ? r2(sel.nlEx) : 0, nlVat = sel ? r2(sel.nlVat) : 0;
              const bar = (r) => (
                <div aria-hidden="true" style={{ height: 8, borderRadius: 3, background: c.bgCardHover, overflow: "hidden", display: "flex", gap: r.nlEx && r.outTotal ? 2 : 0 }}>
                  <div style={{ height: "100%", width: `${((r.nlEx + r.nlVat) / maxTot) * 100}%`, background: accent }} />
                  <div style={{ height: "100%", width: `${(r.outTotal / maxTot) * 100}%`, background: `${accent}66` }} />
                </div>
              );
              const legend = (col, text) => <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}><span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: 3, background: col }} />{text}</span>;
              const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
              const vatPill = (i) => <StatusPill badge={{ label: isNlVat(i) ? "NL VAT 21%" : "Outside EU", color: isNlVat(i) ? accent : c.textSub }} />;
              return (
                <div data-sub-revenue>
                  <Tiles cols={3}>
                    <Tile label={`This ${unit}`} value={fmtEur(cur?.total)} sub={`${periodLabelOf(revView, curKey)}, ${count(cur?.invoices.length ?? 0)}`} />
                    <Tile label={`Last ${unit}`} value={fmtEur(prev?.total)} sub={`${periodLabelOf(revView, prevKey)}, ${count(prev?.invoices.length ?? 0)}`} />
                    <Tile label="This year so far" value={fmtEur(ytdTotal)} sub={`${y}, ${count(ytdInv.length)}`} />
                  </Tiles>

                  <SetSection icon="money" title="Received per period" sub={isMobile ? "Tap a period to see its invoices below." : "Click a period to see its invoices below."}
                    action={!isMobile && <SetChips size="sm" ariaLabel="Per month, quarter or year" value={revView} onChange={(k) => { setRevView(k); setRevSel(null); }} options={REV_VIEWS} />}>
                    {isMobile && <SetChips size="sm" ariaLabel="Per month, quarter or year" value={revView} onChange={(k) => { setRevView(k); setRevSel(null); }} options={REV_VIEWS} style={{ padding: `0 ${px}px 12px` }} />}
                    {rows.length === 0 ? empty("No paid invoices yet.") : isMobile ? (
                      <div data-rev-table>
                        {rows.map((r) => { const on = r.key === selKey; return (
                          <button key={r.key} type="button" data-rev-row={r.key} aria-pressed={on} onClick={() => setRevSel(r.key)} style={{ display: "block", width: "100%", textAlign: "left", border: "none", borderTop: `1px solid ${c.border}`, background: on ? `${accent}14` : "transparent", padding: `12px ${px}px`, font: "inherit", color: c.text, cursor: "pointer" }}>
                            <span style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 7 }}><strong style={{ fontSize: 13.5, fontWeight: 600, color: on ? accent : c.text }}>{periodLabelOf(revView, r.key)}</strong><span style={amount}>{fmtEur2(r.total)}</span></span>
                            {bar(r)}
                            <span style={{ ...small, display: "block", marginTop: 6 }}>{count(r.invoices.length)}, {r.salons.size} salon{r.salons.size === 1 ? "" : "s"} · {fmtEur2(r.nlEx)} + {fmtEur2(r.nlVat)} VAT · {fmtEur2(r.outTotal)} outside EU</span>
                          </button>
                        ); })}
                      </div>
                    ) : (
                      <div style={{ overflowX: "auto" }}>
                        <table data-rev-table style={table}>
                          <thead><tr>
                            <th style={{ padding: `10px 12px 10px ${px}px`, textAlign: "left", fontSize: 12, fontWeight: 500, color: c.textMuted, borderBottom: `1px solid ${c.border}` }}>Period</th>
                            {th("Invoices", { right: true })}{th("Salons", { right: true })}{th("Taxable (excl. VAT)", { right: true })}{th("VAT 21%", { right: true })}{th("Outside EU (no VAT)", { right: true })}{th("Total", { right: true })}{th("", { key: "bar" })}
                          </tr></thead>
                          <tbody>
                            {rows.map((r) => { const on = r.key === selKey; return (
                              <tr key={r.key} className="vl-admin-row" data-rev-row={r.key} onClick={() => setRevSel(r.key)} title="Show the invoices of this period" style={{ background: on ? `${accent}14` : "transparent" }}>
                                <td style={{ ...td, paddingLeft: px, whiteSpace: "nowrap" }}><button type="button" aria-pressed={on} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontWeight: on ? 700 : 500, color: on ? accent : c.text, cursor: "pointer" }}>{periodLabelOf(revView, r.key)}</button></td>
                                <td style={tdR}>{r.invoices.length}</td><td style={tdR}>{r.salons.size}</td><td style={tdR}>{fmtEur2(r.nlEx)}</td><td style={tdR}>{fmtEur2(r.nlVat)}</td><td style={tdR}>{fmtEur2(r.outTotal)}</td>
                                <td style={{ ...tdR, color: c.text }}><span style={amount}>{fmtEur2(r.total)}</span></td>
                                <td style={{ ...td, width: "22%", paddingRight: px }}>{bar(r)}</td>
                              </tr>
                            ); })}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <div style={{ padding: `12px ${px}px 14px`, borderTop: isMobile ? `1px solid ${c.border}` : "none" }}>
                      <div style={{ ...small, display: "flex", flexWrap: "wrap", gap: "4px 16px" }}>{legend(accent, "With Dutch VAT")}{legend(`${accent}66`, "Outside the EU")}</div>
                      <SetMore label="How is this counted?">
                        Based on invoices actually paid via Mollie (invoice date, Dutch time), demo salons excluded. Taxable = invoices with 21% Dutch VAT; outside EU = invoices without VAT to salons in the Caribbean Netherlands, Aruba, Curaçao or Sint Maarten. A yearly subscription lands in full in the month it was paid; MRR spreads it over twelve months. Mollie pays out net of its fees: those fees are a cost on Mollie's own invoices.
                      </SetMore>
                    </div>
                  </SetSection>

                  {sel && (
                    <>
                      {/* Btw-aangifte (per kwartaal): rubriek 1a direct af te lezen. */}
                      {revView === "quarter" ? (
                        <SetSection data-vat-return icon="clipboardText" title={`Btw-aangifte ${selLabel}`} sub="Alleen de omzet uit abonnementen." pad>
                          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto auto", gap: `9px ${isMobile ? 14 : 28}px`, fontSize: 13, alignItems: "baseline", maxWidth: 720 }}>
                            <div style={small}>Rubriek</div><div style={{ ...small, textAlign: "right" }}>Omzet</div><div style={{ ...small, textAlign: "right" }}>Btw</div>
                            <div style={{ fontWeight: 600 }}>1a Leveringen/diensten belast met hoog tarief</div>
                            <div data-vat-1a-omzet style={{ textAlign: "right", fontFamily: DISP, fontSize: 26, lineHeight: 1, whiteSpace: "nowrap" }}>€ {Math.floor(nlEx).toLocaleString("nl-NL")}</div>
                            <div data-vat-1a-btw style={{ textAlign: "right", fontFamily: DISP, fontSize: 26, lineHeight: 1, whiteSpace: "nowrap" }}>€ {Math.floor(nlVat).toLocaleString("nl-NL")}</div>
                            <div style={small}>precies, {count(sel.nlCount)}</div><div style={{ ...small, textAlign: "right" }}>{fmtEur2(nlEx)}</div><div style={{ ...small, textAlign: "right" }}>{fmtEur2(nlVat)}</div>
                            <div style={{ color: c.textSub }}>Buiten de EU, niet opgeven ({count(sel.outCount)})</div><div style={{ textAlign: "right", color: c.textSub }}>{fmtEur2(sel.outTotal)}</div><div style={{ textAlign: "right", color: c.textMuted }}>—</div>
                          </div>
                          {vatAbroad.length > 0 && (
                            <SetNote data-vat-abroad tone="warn" style={{ marginTop: 14 }}>
                              {vatAbroad.length === 1 ? "1 invoice" : `${vatAbroad.length} invoices`} to a salon outside the Netherlands carried 21% VAT ({vatAbroad.map((i) => `${i.invoice_number} ${i.business_name} ${i.country_code}`).join(", ")}). The VAT is on the invoice, so it is included in 1a and must be paid (art. 37 Wet OB).
                            </SetNote>
                          )}
                          <SetMore label="Uitleg bij de aangifte">
                            Afgerond in hele euro's in je voordeel. De rest van rubriek 1 en rubriek 2 en 3 blijven leeg voor de abonnementen. Rubriek 4a/4b en 5b komen uit je inkoopfacturen (Vercel, Supabase, Resend, Anthropic, Mollie-kosten e.d.), niet uit Vellu. Vellu geeft geen fiscaal advies.
                          </SetMore>
                        </SetSection>
                      ) : <SetNote style={{ marginBottom: 14 }} action={<SetButton onClick={() => { setRevView("quarter"); setRevSel(null); }}>Show quarters</SetButton>}>The VAT return is per quarter.</SetNote>}

                      <SetSection data-rev-period icon="facturen" title={`Invoices ${selLabel}`} sub={`${count(selInvoices.length)}, ${fmtEur2(sel.total)}`}
                        action={<div style={{ display: "flex", gap: 6 }}>
                          <SetButton data-rev-xlsx icon={isMobile ? undefined : "download"} aria-label="Download Excel" onClick={() => downloadInvoicesXlsx(selInvoices, selLabel, selKey)}>Excel</SetButton>
                          <SetButton data-rev-csv icon={isMobile ? undefined : "download"} aria-label="Download CSV" onClick={() => downloadInvoicesCsv(selInvoices, selKey)}>CSV</SetButton>
                        </div>}>
                        {isMobile ? (
                          <div data-rev-invoices>
                            {selInvoices.map((i) => (
                              <div key={i.invoice_number} style={lineStyle}>
                                <div style={{ minWidth: 0 }}><div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{i.business_name || "—"}</div><div style={small}>{day(i.issued_on)} · {i.country_code || "—"}</div><div style={small}>{planOf(i, i.billing_interval)}</div><div style={{ ...small, fontFamily: MONO, fontSize: 11, overflowWrap: "anywhere" }}>{i.invoice_number}<span style={{ display: "block", fontSize: 10 }}>{i.mollie_payment_id}</span></div></div>
                                <div style={{ textAlign: "right", flexShrink: 0 }}><div style={{ ...amount, marginBottom: 5 }}>{fmtEur2(i.total_eur)}</div>{vatPill(i)}{isNlVat(i) && <div style={{ ...small, fontSize: 11, marginTop: 4 }}>{fmtEur2(i.amount_excl_vat)} + {fmtEur2(i.vat_amount)} VAT</div>}</div>
                              </div>
                            ))}
                            <div data-rev-total style={{ ...lineStyle, fontWeight: 700 }}><span>Total {selLabel}</span><span style={{ textAlign: "right" }}><span style={{ ...amount, display: "block" }}>{fmtEur2(sel.total)}</span><span style={{ ...small, fontWeight: 400 }}>{fmtEur2(selInvoices.reduce((s, i) => s + (Number(i.amount_excl_vat) || 0), 0))} + {fmtEur2(selInvoices.reduce((s, i) => s + (Number(i.vat_amount) || 0), 0))} VAT</span></span></div>
                          </div>
                        ) : (
                          <div style={{ overflowX: "auto" }}>
                            <table data-rev-invoices style={{ ...table, fontSize: 12.5 }}>
                              <thead><tr>
                                <th style={{ padding: `10px 12px 10px ${px}px`, textAlign: "left", fontSize: 12, fontWeight: 500, color: c.textMuted, borderBottom: `1px solid ${c.border}` }}>Date</th>
                                {th("Invoice")}{th("Salon")}{th("Country")}{th("Plan")}{th("Excl. VAT", { right: true })}{th("VAT", { right: true })}{th("Total", { right: true })}{th("VAT treatment")}{th("Mollie")}
                              </tr></thead>
                              <tbody>
                                {selInvoices.map((i) => (
                                  <tr key={i.invoice_number}>
                                    <td style={{ ...td, padding: `9px 12px 9px ${px}px`, whiteSpace: "nowrap" }}>{day(i.issued_on)}</td>
                                    <td style={{ ...td, padding: "9px 12px", fontFamily: MONO, fontSize: 11.5, color: c.text, whiteSpace: "nowrap" }}>{i.invoice_number}</td>
                                    <td style={{ ...td, padding: "9px 12px", color: c.text, fontWeight: 500 }}>{i.business_name || "—"}</td>
                                    <td style={{ ...td, padding: "9px 12px" }}>{i.country_code || "—"}</td>
                                    <td style={{ ...td, padding: "9px 12px", whiteSpace: "nowrap" }}>{planOf(i, i.billing_interval)}</td>
                                    <td style={{ ...tdR, padding: "9px 12px" }}>{fmtEur2(i.amount_excl_vat)}</td>
                                    <td style={{ ...tdR, padding: "9px 12px" }}>{isNlVat(i) ? fmtEur2(i.vat_amount) : "—"}</td>
                                    <td style={{ ...tdR, padding: "9px 12px", color: c.text, fontWeight: 600 }}>{fmtEur2(i.total_eur)}</td>
                                    <td style={{ ...td, padding: "9px 12px" }}>{vatPill(i)}</td>
                                    <td style={{ ...td, padding: `9px ${px}px 9px 12px`, fontFamily: MONO, fontSize: 10.5, color: c.textMuted }}>{i.mollie_payment_id || "—"}</td>
                                  </tr>
                                ))}
                                <tr>
                                  <td colSpan={5} style={{ padding: `12px 12px 14px ${px}px`, fontWeight: 700 }}>Total {selLabel}</td>
                                  {["amount_excl_vat", "vat_amount"].map(k => <td key={k} style={{ ...tdR, border: "none", fontWeight: 700, color: c.text }}>{fmtEur2(selInvoices.reduce((s, i) => s + (Number(i[k]) || 0), 0))}</td>)}
                                  <td style={{ ...tdR, border: "none", fontWeight: 700, color: c.text }}>{fmtEur2(sel.total)}</td><td colSpan={2} />
                                </tr>
                              </tbody>
                            </table>
                          </div>
                        )}
                      </SetSection>
                    </>
                  )}
                </div>
              );
            })()}

            {/* Betalingen (ronde 3, 12-11-2026): alles wat Mollie meldde, ook
                checkouts die een salon opende maar niet afmaakte. Tot dan toe
                zag niemand dat Brilliant Beauty op 10-09 vijf keer begon. */}
            {money === "payments" && (() => {
              const problems = payFeed.filter(e => e.status === "expired" || e.status === "failed");
              const list = payFilter === "problems" ? problems : payFeed;
              return (
                <SetSection data-payments icon="creditcard" title="Payments" sub="Everything Mollie reported in the last 120 days, also checkouts a salon opened but did not finish."
                  action={!isMobile && payChips(problems.length)}>
                  {isMobile && <div style={{ padding: `0 ${px}px 12px` }}>{payChips(problems.length)}</div>}
                  {list.length === 0 && empty("Nothing here.")}
                  {list.slice(0, payShown).map(e => {
                    const p = paymentLabel(e);
                    // Afgebroken of mislukt, maar daarna toch betaald: geen probleem meer.
                    const paidLater = paidLaterOf(e);
                    return (
                      <div key={e.id} data-pay-row={p.tone} style={lineStyle}>
                        <div style={{ display: "flex", alignItems: "flex-start", gap: 11, minWidth: 0 }}>
                          <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: paidLater ? c.textMuted : payTone[p.tone], marginTop: 6, flexShrink: 0 }} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600 }}>{salonById.has(e.owner_id) ? salonBtn(e.owner_id, nameOf(e), { fontWeight: 600 }) : (e.business_name || "(deleted salon)")}</div>
                            <div style={{ ...small, color: p.tone === "ok" || p.tone === "muted" || paidLater ? c.textMuted : payTone[p.tone] }}>{p.label}{paidLater && <span data-paid-later style={{ marginLeft: 8 }}><StatusPill badge={{ label: "paid later", color: c.success }} /></span>}</div>
                            {e.description && <div style={small}>{e.description}</div>}
                          </div>
                        </div>
                        <div style={{ whiteSpace: "nowrap", textAlign: "right" }}><div style={{ ...amount, color: p.tone === "ok" ? c.text : c.textMuted }}>{fmtEur2(e.amount_eur)}</div><div style={small}>{fmtDateTime(e.created_at)}</div></div>
                      </div>
                    );
                  })}
                  {more(list.length, payShown, () => setPayShown(n => n + ROWS_STEP), { "data-pay-more": "" })}
                </SetSection>
              );
            })()}

            {/* Betaallinks (08-12-2026): de knop "Nu betalen" in de betaalmails
                (vellu.cc/pay, betalen zonder inloggen). Per link: welke salon,
                welke mail, geopend, checkout gestart, betaald. Plus de
                herinneringen die sinds de invoering zonder link de deur uit
                gingen (het maken van de link mislukte: oude dashboardknop). */}
            {money === "payments" && (() => {
              const toneCol = { ...payTone, sub: c.textSub };
              const OPEN = new Set(["open", "pending", "authorized"]);
              const stateOf = (l) => {
                const n = Number(l.payments_created) || 0;
                if (l.used_at || l.last_payment_status === "paid") return { label: "Paid", tone: "ok", note: l.used_at ? `paid ${fmtDateTime(l.used_at)}` : "paid" };
                if (n > 0 && (!l.last_payment_status || OPEN.has(l.last_payment_status))) return { label: "Checkout open", tone: "warn", note: n > 1 ? `${n} checkouts` : "1 checkout" };
                if (n > 0) return { label: "Checkout not finished", tone: "warn", note: `${n > 1 ? `${n} checkouts` : "1 checkout"}, last ${l.last_payment_status}` };
                const expired = new Date(l.expires_at).getTime() < now;
                if (l.opened_at) return { label: "Opened, not paid", tone: "sub", note: `opened ${fmtDateTime(l.opened_at)}${expired ? ", link expired" : ""}` };
                return expired ? { label: "Not opened, expired", tone: "muted", note: `expired ${fmtDate(l.expires_at)}` } : { label: "Not opened yet", tone: "muted", note: `works until ${fmtDate(l.expires_at)}` };
              };
              const rows = payLinks.map(l => ({ l, s: stateOf(l) }));
              const nOpened = payLinks.filter(l => l.opened_at).length;
              const nPaid = rows.filter(r => r.s.tone === "ok").length;
              // Herinneringen sinds de invoering (laatste 30 dagen: links worden 30
              // dagen na verlopen opgeruimd) zonder link van dezelfde salon en soort
              // binnen een paar minuten na het versturen.
              const missing = lifeEmails.filter(m => {
                const purpose = PAY_LINK_OF_KIND[m.kind];
                const t = new Date(m.sent_at).getTime();
                if (!purpose || t < PAY_LINKS_SINCE || now - t > 30 * 864e5) return false;
                return !payLinks.some(l => l.owner_id === m.owner_id && l.purpose === purpose && Math.abs(new Date(l.created_at).getTime() - t) <= 15 * 60e3);
              });
              const salonOf = (id, fallback) => salonById.has(id) ? salonBtn(id, nameOf(salonById.get(id)), { fontWeight: 600 }) : (fallback || "(deleted salon)");
              return (
                <SetSection data-pay-links icon="link" title="Pay links" sub={`${payLinks.length} sent, ${nOpened} opened, ${nPaid} paid with the link${missing.length ? `, ${missing.length} mail${missing.length === 1 ? "" : "s"} without a link` : ""}.`}>
                  {missing.length > 0 && (
                    <div style={{ padding: `0 ${px}px 14px` }}>
                      <SetNote data-pay-links-missing tone="danger">
                        <strong style={{ fontWeight: 600 }}>{missing.length === 1 ? "1 mail went out without a pay link" : `${missing.length} mails went out without a pay link`}</strong>
                        <div style={{ color: c.textSub }}>Making the link failed, so the mail had the old "log in to your dashboard" button (or it did not go out at all). The send-emails logs say why ("betaallink").</div>
                        {missing.map((m, i) => (
                          <div key={i} style={{ padding: "5px 0", borderTop: `1px solid ${c.border}`, marginTop: i ? 0 : 6, display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                            <span>{salonOf(m.owner_id)} <span style={{ color: c.textMuted }}>· {emailKindLabel(m.kind)}</span></span><span style={small}>{fmtDateTime(m.sent_at)}</span>
                          </div>
                        ))}
                      </SetNote>
                    </div>
                  )}
                  {rows.length === 0 && empty("No pay links yet. The first one appears here when a payment mail goes out.")}
                  {rows.slice(0, linkShown).map(({ l, s }) => (
                    <div key={l.id} data-pay-link-row={s.tone} style={lineStyle}>
                      <div style={{ minWidth: 0 }}>
                        <div>{salonOf(l.owner_id, l.business_name || l.slug)}</div>
                        <div style={small}>{PAY_LINK_LABEL[l.purpose] || l.purpose} · {planOf(l, l.billing_interval)}</div><div style={small}>sent {fmtDateTime(l.created_at)}</div>
                      </div>
                      <div style={{ textAlign: "right" }}><div style={{ color: toneCol[s.tone], fontWeight: 600, fontSize: 12.5 }}>{s.label}</div><div style={small}>{s.note}</div></div>
                    </div>
                  ))}
                  {more(rows.length, linkShown, () => setLinkShown(n => n + ROWS_STEP), { "data-pay-links-more": "" })}
                  <div style={{ padding: `4px ${px}px 14px`, borderTop: `1px solid ${c.border}` }}>
                    <SetMore label="What is a pay link?">
                      Since 8 Dec 2026 the mails Payment failed, Trial ends in 3 days, Trial has ended and Yearly plan: renew now have a "Pay now" button, so the owner can pay without logging in. Every mail makes one link; it works 7 days. "Opened" can also be a mail scanner that opens links. Links disappear 30 days after they expire. Payment-failed mails are not logged on their own, so only the reminder mails are checked for a missing link.
                    </SetMore>
                  </div>
                </SetSection>
              );
            })()}

            {/* Opzeggingen met reden (14-10-2026): de salon kiest in het
                opzegvenster optioneel een reden en kan iets toelichten. Elke
                opzegging staat hier, ook zonder reden. */}
            {money === "cancel" && (() => {
              const tally = new Map();
              for (const x of cancellations) { const k = x.reason || ""; tally.set(k, (tally.get(k) || 0) + 1); }
              const tallyRows = [...tally.entries()].sort((a, b) => b[1] - a[1] || (a[0] ? 0 : 1) - (b[0] ? 0 : 1));
              return (
                <SetSection data-cancellations icon="logout" title="Why salons leave" sub="The reason is optional, so it can be empty.">
                  {cancellations.length === 0 ? empty("No cancellations yet.") : (
                    <>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: `0 ${px}px 14px` }}>
                        {tallyRows.map(([k, n]) => (
                          <span key={k || "none"} style={{ fontSize: 12.5, padding: "6px 11px", borderRadius: 8, border: `1px solid ${c.border}`, color: k ? c.text : c.textMuted }}>{cancelReasonLabel(k || null)} <strong style={{ marginLeft: 4, color: c.text }}>{n}</strong></span>
                        ))}
                      </div>
                      <div data-cancellations-table>
                        {cancellations.map(x => (
                          <div key={x.id} style={{ ...lineStyle, alignItems: "flex-start" }}>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 600 }}>{salonById.has(x.owner_id) ? salonBtn(x.owner_id, nameOf(x)) : (x.business_name || "—")}</div>
                              <div style={{ color: x.reason ? c.textSub : c.textMuted, marginTop: 2 }}>{cancelReasonLabel(x.reason)}</div>
                              {x.note && <div style={{ color: c.textSub, marginTop: 4, whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxWidth: 560 }}>“{x.note}”</div>}
                            </div>
                            <div style={{ ...small, textAlign: "right", flexShrink: 0 }}><div style={{ color: c.text }}>{fmtDate(x.created_at)}</div><div>{planOf(x, x.billing_interval)}</div><div>{x.mode === "immediate" ? "ended at once" : x.access_until ? `access until ${fmtDate(x.access_until)}` : "until period end"}</div></div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                  <div style={{ padding: `4px ${px}px 14px`, borderTop: `1px solid ${c.border}` }}>
                    <SetMore label="What is listed here?">Cancellations from before 14 Oct 2026 have no reason. Turning off automatic payment during a trial is not a cancellation and is not listed.</SetMore>
                  </div>
                </SetSection>
              );
            })()}
          </>
        )}

        {/* ── ONBOARDING (24-10-2026): wie loopt vast + geüploade prijslijsten ── */}
        {tabNow === "onboarding" && (
          <>
            {trialSection()}
            <SetSection data-onboarding-stuck icon="target" title="Needs a nudge" sub={stuck.length ? `${stuck.length} salon${stuck.length === 1 ? "" : "s"} with an empty booking page, or at most one booking three days after signing up.` : undefined}>
              {stuck.length === 0 && empty(loaded ? "Everyone is up and running." : "Loading…")}
              {stuck.map(o => {
                const st = signupStatus(o.id), mails = emailsByOwner.get(o.id) || [], badImport = o.last_import_status === "failed" || o.last_import_status === "empty";
                return (
                  <div key={o.id} data-onboarding-row={o.slug} style={{ borderTop: `1px solid ${c.border}`, padding: `15px ${px}px` }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap" }}>{salonBtn(o.id, o.business_name || "(no name)", { fontWeight: 600, fontSize: 14 })}<StatusPill badge={{ label: o.why === "no_services" ? "No services" : o.appts ? "Only 1 booking" : "No bookings yet", color: c.warning }} /></div>
                        <div style={{ ...small, marginTop: 2, overflowWrap: "anywhere" }}><a href={`mailto:${o.email}`} style={{ color: "inherit" }}>{o.email}</a> · {o.country_code || "—"}</div>
                      </div>
                      <div style={{ textAlign: isMobile ? "left" : "right" }}><StatusPill badge={st.badge} />{st.note && <div style={{ ...small, marginTop: 3 }}>{st.note}</div>}</div>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: `repeat(${isMobile ? 2 : 6}, minmax(0, 1fr))`, gap: "10px 14px", marginTop: 12 }}>
                      {[["Signed up", fmtDate(o.created_at)], ["Last seen", relTime(o.last_seen)], ["Services", `${o.visible_services}${o.services !== o.visible_services ? ` (of ${o.services})` : ""}`], ["Bookings", o.appts],
                        ["Emails sent", mails.length ? <span data-onboarding-emails>{mails.map((m, k) => <span key={k} title={emailKindLabel(m.kind)} style={{ display: "block" }}>{EMAIL_KIND_SHORT[m.kind] || m.kind}, {dayOf(m.sent_at)}</span>)}</span> : "none"],
                        ["Price list", o.last_import_at ? <span style={{ color: badImport ? c.danger : undefined }}>{o.last_import_status}{o.last_import_found != null ? `, ${o.last_import_found} found` : ""}{o.last_import_added != null ? `, ${o.last_import_added} added` : ""}</span> : "none"]].map(([k, v]) => (
                        <div key={k} style={{ minWidth: 0 }}><div style={small}>{k}</div><div style={{ fontSize: 13, marginTop: 1, overflowWrap: "anywhere" }}>{v}</div></div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </SetSection>

            <div style={{ margin: `-4px 4px 16px` }}><SetMore label="Who is listed here?">Salons with an empty booking page, or at most one booking three days after signing up: the same rule as the activation email. Deactivated salons and the demo are left out.</SetMore></div>

            {foundSection()}
            <SetSection data-price-imports icon="upload" title="Uploaded price lists" sub="When reading failed, open the photo and help the salon.">
              {priceImports.length === 0 && empty("No price lists uploaded yet.")}
              {priceImports.map(p => {
                const bad = p.status === "failed" || p.status === "empty";
                return (
                  <div key={p.id} data-price-import-admin={p.status} style={{ ...lineStyle, flexWrap: "wrap" }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{salonById.has(p.owner_id) ? salonBtn(p.owner_id, nameOf(p)) : (p.business_name || "(no name)")} <span style={{ ...small, fontWeight: 400 }}>· {fmtDateTime(p.created_at)}</span></div>
                      <div style={{ fontSize: 12.5, color: bad ? c.danger : c.textSub, marginTop: 2 }}>
                        {p.status === "ok" ? `${p.services_found} found${p.applied_at ? ` · ${p.services_added} added` : " · not added (yet)"}` : p.status === "empty" ? "Nothing recognised" : p.status === "processing" ? "Still reading (or stopped halfway)" : `Failed${p.error ? `: ${String(p.error).slice(0, 120)}` : ""}`}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {(Array.isArray(p.files) ? p.files : []).map((f, i) => (
                        <SetButton key={f.path} icon="eye" disabled={!!fileBusy} onClick={() => openPriceFile(f.path)}>{fileBusy === f.path ? "Opening…" : `${f.type === "application/pdf" ? "PDF" : "Photo"} ${i + 1}`}</SetButton>
                      ))}
                    </div>
                  </div>
                );
              })}
              <div style={{ padding: `4px ${px}px 14px`, borderTop: `1px solid ${c.border}` }}><SetMore label="More about these files">Every "read my price list" attempt is listed. The files stay private: a link to a file works for 10 minutes.</SetMore></div>
            </SetSection>
          </>
        )}

        {/* ── BEOORDELINGEN: "Beoordeel Vellu", wat saloneigenaren vinden ── */}
        {tabNow === "ratings" && (() => {
          const real = ratings.filter(r => !r.is_demo);
          const avg = real.length ? real.reduce((s, r) => s + Number(r.rating), 0) / real.length : 0;
          const togglePublished = async (r) => {
            const { data, error } = await supabase.rpc("admin_set_app_rating_published", { p_owner_id: r.owner_id, p_published: !r.published });
            if (error) { window.alert(error.message); return; }
            setRatings(list => list.map(x => x.owner_id === r.owner_id ? { ...x, published: !!data } : x));
          };
          const stars = (n) => (
            <span role="img" style={{ display: "inline-flex", gap: 2, verticalAlign: "middle" }} aria-label={`${n} of 5`}>
              {[1, 2, 3, 4, 5].map(i => <Star key={i} size={14} filled={i <= n} color={accent} stroke={i <= n ? accent : c.textMuted} />)}
            </span>
          );
          const notYet = invites.filter(i => !i.sent_at).length;
          return (
            <>
              <Tiles>
                <Tile label="Average" value={real.length ? avg.toFixed(1) : "—"} sub={`${real.length} rating${real.length === 1 ? "" : "s"}, demo not counted`} />
                <Tile label="5 stars" value={real.filter(r => Number(r.rating) === 5).length} sub={`${real.filter(r => Number(r.rating) <= 3).length} at 3 or lower`} />
                <Tile label="May be public" value={real.filter(r => r.allow_public).length} sub="the salon ticked the box" />
                <Tile label="On vellu.cc" value={real.filter(r => r.published).length} sub="quotes you published" />
              </Tiles>

              <SetSection icon="salon" title="Answers" sub="Private: only you see them, here.">
                {ratings.length === 0 && empty("No ratings yet.")}
                {ratings.map(r => (
                  <div key={r.owner_id} data-admin-rating style={{ padding: `16px ${px}px`, borderTop: `1px solid ${c.border}`, display: "grid", gridTemplateColumns: isMobile ? "minmax(0, 1fr)" : "minmax(0, 1fr) minmax(0, 2.4fr) 170px", gap: isMobile ? 10 : 20, alignItems: "start" }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>{salonById.has(r.owner_id) ? salonBtn(r.owner_id, nameOf(r)) : nameOf(r)}{r.is_demo && <span style={{ ...small, marginLeft: 6, fontWeight: 400 }}>demo</span>}</div>
                      <div style={{ marginTop: 5 }}>{stars(Number(r.rating))}</div>
                      <div style={{ ...small, marginTop: 5 }}>{[(r.city || "").trim(), r.country_code, relTime(r.updated_at)].filter(Boolean).join(" · ")}</div>
                    </div>
                    <div style={{ fontSize: 13, lineHeight: 1.55, minWidth: 0, overflowWrap: "anywhere" }}>
                      <div style={small}>What they think of Vellu</div><div style={{ color: r.liked ? c.text : c.textMuted }}>{r.liked || "—"}</div>
                      <div style={{ ...small, marginTop: 9 }}>Missing or would change</div><div style={{ color: r.missing ? c.text : c.textMuted }}>{r.missing || "—"}</div>
                    </div>
                    <div style={{ display: "flex", flexDirection: isMobile ? "row" : "column", alignItems: isMobile ? "center" : "flex-end", gap: 9 }}>
                      <StatusPill badge={{ label: r.published ? "on vellu.cc" : r.allow_public ? "may be public" : "private", color: r.published || r.allow_public ? c.success : c.textMuted }} />
                      {r.allow_public && <SetButton data-admin-publish tone={r.published ? "danger" : "primary"} onClick={() => togglePublished(r)}>{r.published ? "Unpublish" : "Publish on vellu.cc"}</SetButton>}
                    </div>
                  </div>
                ))}
              </SetSection>

              {/* Schakelaar voor de website: standaard uit. */}
              <SetSection data-admin-site-toggle icon="eye" title="On the website">
                <SetRow label="Show the average on the homepage" hint={siteOn ? "On: vellu.cc shows the average, from 3 ratings." : "Off: vellu.cc shows nothing."}
                  control={<SetSwitch on={siteOn} disabled={siteBusy} label="Show the average on the homepage" onChange={toggleSite} />}
                  moreLabel="What becomes public?" more="Salons rate Vellu on the page behind the personal link in the rating email (vellu.cc/beoordeel/…, the same link also lets them change their answer later). Their answers are private. Nothing appears on vellu.cc unless you switch it on here, and even then only the average (from 3 ratings) plus quotes a salon allowed and you published." />
              </SetSection>

              {/* De mail: eerst een test naar jezelf, dan naar de salons die
                  'm nog niet kregen; per salon opnieuw sturen kan altijd
                  (zelfde link). */}
              <SetSection data-admin-invites icon="mail" title="Rating email" sub={`${invites.filter(i => i.sent_at).length} of ${invites.length} sent, ${invites.filter(i => i.opened_at).length} opened the link, ${invites.filter(i => i.answered_at).length} answered.`}>
                <div style={{ padding: `0 ${px}px 14px` }}>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <SetButton tone="solid" data-admin-send-all disabled={sendBusy || !notYet} onClick={() => sendInvites("send")} style={{ opacity: notYet ? 1 : 0.5, color: onAccentInk(accent, c.btnOnDark) }}>{notYet ? `Send to ${notYet} not yet invited` : "Everyone is invited"}</SetButton>
                    <SetButton data-admin-send-test disabled={sendBusy || !me} onClick={() => sendInvites("test", null, "en")}>{sendBusy ? "Working…" : "Send me a test"}</SetButton>
                    <SetButton data-admin-send-test-nl disabled={sendBusy || !me} onClick={() => sendInvites("test", null, "nl")}>Dutch test</SetButton>
                  </div>
                  {me && <div style={{ ...small, marginTop: 8, overflowWrap: "anywhere" }}>A test goes to {me}.</div>}
                  {sendMsg && <SetNote data-admin-send-msg role="status" tone={/^Failed/.test(sendMsg) ? "danger" : "ok"} style={{ marginTop: 12 }}>{sendMsg}</SetNote>}
                  <SetMore label="What do they get?">
                    Every salon gets the English mail, subject "How is Vellu working for you? Rate it in one minute", sent as "Vellu" and signed Team Vellu (no personal name), replies go to mirahventures@vellu.cc. The page behind the link opens in English with a Dutch switch. A test is one mail. Each salon gets its own link vellu.cc/beoordeel/… that also lets them change their answer later. Resend sends the same link again. "Opened the link" means they clicked the link in the mail and saw the page; whether they opened the mail itself is not tracked.
                  </SetMore>
                </div>
                {invites.length === 0 && empty("No active salons.")}
                {invites.map(i => (
                  <div key={i.owner_id} data-admin-invite style={lineStyle}>
                    <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                      <div style={{ fontWeight: 600 }}>{i.business_name || "(no name)"}</div>
                      <div style={small}>{i.sent_at ? `Sent ${relTime(i.sent_at)}${i.sent_count > 1 ? ` (${i.sent_count}x)` : ""}` : "Not sent"}{isMobile ? <span style={{ display: "block" }}>{i.email}</span> : ` · ${i.email}`}</div>
                    </div>
                    <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row", alignItems: isMobile ? "flex-end" : "center", gap: isMobile ? 6 : 12, flexShrink: 0 }}>
                      {/* 16-10-2026 ("i cant see if they opened the link"): het is
                          de link, niet de mail (app_rating_invite zet opened_at bij
                          het openen van de pagina). */}
                      <span data-invite-status title={i.opened_at ? `Link opened ${fmtDateTime(i.opened_at)}${i.answered_at ? ` · answered ${fmtDateTime(i.answered_at)}` : ""}` : undefined}
                        style={{ fontSize: 12.5, textAlign: "right", color: i.answered_at ? c.success : i.opened_at ? accent : c.textMuted }}>
                        {i.answered_at ? `answered ${relTime(i.answered_at)}` : i.opened_at ? `opened link ${relTime(i.opened_at)}` : i.sent_at ? "link not opened" : ""}
                      </span>
                      <SetButton disabled={sendBusy} onClick={() => sendInvites("send", [i.owner_id])}>{i.sent_at ? "Resend" : "Send"}</SetButton>
                    </div>
                  </div>
                ))}
              </SetSection>
            </>
          );
        })()}

        {/* ── SYSTEEM: nieuwsbrieven + de automatische taken ── */}
        {tabNow === "system" && (
          <>
            {/* Nieuwsbrieven: verstuurd, teruggekomen, stilgezet */}
            <SetSection data-newsletters icon="mail" title="Newsletters" sub="Sent by the salons in the last 90 days.">
              {newsletters.length === 0 && empty(failedLoad("admin_newsletters") ? "Could not load." : loaded ? "No newsletters yet." : "Loading…")}
              {/* Gepauzeerd eerst: daar moet iets mee gebeuren. */}
              {[...newsletters].sort((a, b) => (b.status === "paused") - (a.status === "paused")).slice(0, newsShown).map((n) => {
                const f = newsletterFigures(n);
                const color = n.status === "paused" ? c.danger : n.status === "sending" ? accent : n.status === "done" ? c.success : c.textMuted;
                const extra = [
                  n.suppressed > 0 && `${num(n.suppressed)} held back by Resend (bounced before)`,
                  n.complained > 0 && `${num(n.complained)} spam complaint${n.complained === 1 ? "" : "s"}`,
                  n.failed > 0 && `${num(n.failed)} not sent`,
                  n.skipped > 0 && `${num(n.skipped)} skipped beforehand`,
                  n.status === "paused" && (NEWS_PAUSE[n.paused_reason] || "paused"),
                  n.status === "sending" && n.next_part_at && `next part ${fmtDateTime(n.next_part_at)}`,
                ].filter(Boolean).join(" · ");
                return (
                  <div key={n.id} data-newsletter-row={n.status} style={{ ...lineStyle, display: "block" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                      <div style={{ minWidth: 0, overflowWrap: "anywhere" }}><div style={{ fontWeight: 600 }}>{salonBtn(n.owner_id, n.business_name || "(no name)")}</div><div style={small}>{n.subject}</div></div>
                      <div style={{ textAlign: "right", flexShrink: 0 }}><StatusPill badge={{ label: f.badge, color }} /><div style={{ ...small, marginTop: 3 }}>{fmtDate(n.created_at)}</div></div>
                    </div>
                    <div aria-hidden="true" style={{ height: 6, borderRadius: 3, background: c.bgCardHover, overflow: "hidden", margin: "9px 0 8px" }}><div style={{ height: "100%", width: `${n.total ? Math.min(100, (100 * n.sent) / n.total) : 0}%`, background: color }} /></div>
                    <div style={{ fontSize: 12.5, color: c.text }}>
                      {num(n.sent)} of {num(n.total)} sent · {n.checked_at
                        ? <span data-newsletter-bounced style={{ color: f.high ? c.danger : c.text, fontWeight: f.high ? 600 : 400 }}>{num(n.bounced)} came back ({f.pct.toLocaleString("nl-NL", { maximumFractionDigits: 1 })}%)</span>
                        : <span style={{ color: c.textMuted }}>bounces not counted yet</span>}
                    </div>
                    {extra && <div style={{ ...small, marginTop: 2 }}>{extra}</div>}
                  </div>
                );
              })}
              {more(newsletters.length, newsShown, () => setNewsShown(k => k + ROWS_STEP), { "data-newsletters-more": "" })}
              {newsletters.length > 0 && <div style={{ padding: `4px ${px}px 14px`, borderTop: `1px solid ${c.border}` }}>
                <SetMore label="How many may come back?">Resend allows at most {NEWS_MAX_BOUNCE}% of all Vellu emails together to come back. Counted every few hours until 4 days after the last part, because a full mailbox is only reported hours later.</SetMore>
              </div>}
            </SetSection>

            {/* Mails die niet aankomen: bij klanten van een salon, of bij de salon zelf */}
            <SetSection data-mail-misses icon="mail" title="Emails that don't arrive" sub="Confirmations, reminders and other emails, per salon.">
              {mailMisses.length === 0 && empty(failedLoad("admin_mail_problems") ? "Could not load." : loaded ? "Every email arrived." : "Loading…")}
              {mailMisses.slice(0, missShown).map((m) => (
                <div key={m.owner_id} data-mail-miss-row style={lineStyle}>
                  <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                    <div style={{ fontWeight: 600 }}>{salonBtn(m.owner_id, m.business_name || "(no name)")}</div>
                    <div style={small}>{m.clients ? `${num(m.clients)} client${m.clients === 1 ? "" : "s"} with an address that doesn't work` : "All client addresses work"}</div>
                    {m.salon_mail && <div data-mail-miss-salon style={{ ...small, color: c.warning }}>Emails to the salon itself don't arrive ({ownMail(m)})</div>}
                  </div>
                  {m.upcoming > 0 && <div style={{ textAlign: "right", flexShrink: 0 }}><div style={amount}>{num(m.upcoming)}</div><div style={small}>upcoming appointment{m.upcoming === 1 ? "" : "s"}</div></div>}
                </div>
              ))}
              {more(mailMisses.length, missShown, () => setMissShown(k => k + ROWS_STEP), { "data-mail-miss-more": "" })}
              {mailMisses.length > 0 && <div style={{ padding: `4px ${px}px 14px`, borderTop: `1px solid ${c.border}` }}>
                <SetMore label="What does the salon see?">The clients with an upcoming appointment who won't get a reminder. They are on the salon's dashboard and on the appointment, with a WhatsApp button. Checked every hour. An address leaves this list as soon as an email arrives there again.</SetMore>
              </div>}
            </SetSection>

            {/* Drie standen: rood = nu stuk (laatste run faalde, of de taak is
                stil: geen hartslag binnen zijn interval, of nog nooit), oranje
                = hersteld (fout in het 7-dagenvenster, laatste run ok), groen
                = schoon. Tot 12-11-2026 keek de stip alleen naar fouten: een
                taak die gewoon stopte bleef groen. */}
            <SetSection data-cron icon="repeat" title="Automatic jobs" sub={cronRows.length ? (cronDown ? `${jobsText}, ${jobsOk} fine.` : `${jobsText}.`) : undefined}
              action={cronAt && <span data-cron-checked style={small} title="Times here are counted from this moment. The page reloads every hour and when you come back to it.">Checked {new Date(cronAt).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}</span>}>
              {cronRows.length === 0 && empty(failedLoad("admin_cron_summary") ? "Could not load." : loaded ? "No runs logged yet." : "Loading…")}
              {cronRows.map(j => {
                const { level, stale, failed, ageH, maxH } = j.st;
                const lastOk = j.last_status === "success";
                const dotColor = level === "down" ? c.danger : level === "recovered" ? c.warning : c.success;
                const age = ageH < 48 ? `${Math.round(ageH)} hours` : `${Math.round(ageH / 24)} days`;
                const [label, what] = CRON_LABEL[j.job_name] || [j.job_name, ""];
                return (
                  <div key={j.job_name} data-cron-row={j.job_name} data-cron-level={level} style={{ ...lineStyle, display: "block" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 14 }}>
                      <div style={{ display: "flex", gap: 11, minWidth: 0 }}>
                        <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: "50%", background: dotColor, marginTop: 5, flexShrink: 0 }} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600 }}>{label}</div>
                          <div style={small}>{what}{isMobile && !j.missing && <span style={{ display: "block" }}>{cronCount(j)}</span>}{what && <span style={{ fontFamily: MONO, fontSize: 10.5, display: isMobile ? "block" : "inline" }}>{isMobile ? "" : " · "}{j.job_name}</span>}</div>
                        </div>
                      </div>
                      <div style={{ ...small, textAlign: "right", flexShrink: 0 }}>
                        <div style={{ color: level === "down" ? c.danger : c.text, fontWeight: level === "down" ? 600 : 400 }}>{j.missing ? "never ran" : relTime(j.last_ran_at, cronAt ?? now)}</div>
                        {!isMobile && !j.missing && <div>{cronCount(j)}</div>}
                      </div>
                    </div>
                    {(j.missing || stale) && <SetNote data-cron-stale tone="danger" style={{ marginTop: 10 }}>{j.missing ? `No run recorded. It should run at least every ${maxH} hours.` : `Stopped: no run for ${age}. It should run at least every ${maxH} hours.`}</SetNote>}
                    {failed && j.last_error && <SetNote data-cron-error tone="danger" style={{ marginTop: 10 }}><span style={{ fontFamily: MONO, fontSize: 11, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{j.last_error}</span></SetNote>}
                    {/* Hersteld: toon wél wat er mis was (en wanneer), zodat een
                        oranje stip zichzelf verklaart zonder database-duik. */}
                    {lastOk && j.errors_last_7d > 0 && j.last_error_7d && <SetNote data-cron-recovered tone="warn" style={{ marginTop: 10 }}>Works again. Last error {relTime(j.last_error_at_7d, cronAt ?? now)}: <span style={{ fontFamily: MONO, fontSize: 11, overflowWrap: "anywhere" }}>{j.last_error_7d}</span></SetNote>}
                    {j.last_status === "degraded" && <SetNote data-cron-degraded tone="warn" style={{ marginTop: 10 }}>The last run worked only in part.</SetNote>}
                  </div>
                );
              })}
              <div style={{ padding: `4px ${px}px 14px`, borderTop: `1px solid ${c.border}` }}><SetMore label="What do the colors mean?">Red: the last run failed, or the job stopped (no run within its interval: 3 hours for the hourly payment checks, 25 hours for the rest, the same limits as the watchdog email). Orange: an error in the last 7 days, but the latest run succeeded. Numbers are from the last 7 days.</SetMore></div>
            </SetSection>
          </>
        )}
      </AdminShell>

      {/* Bevestigen: deactiveren (reden optioneel), heractiveren, of
          definitief verwijderen (salonnaam of slug overtikken). */}
      {salonAction && (() => {
        const { kind, salon } = salonAction;
        const name = salon.business_name || salon.slug;
        const norm = (v) => String(v || "").trim().toLowerCase();
        const typedOk = kind !== "delete" || [norm(salon.slug), norm(salon.business_name)].includes(norm(salonConfirm));
        return (
          <div onClick={() => !salonActionBusy && setSalonAction(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", backdropFilter: "blur(6px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, zIndex: 450 }}>
            <div onClick={e => e.stopPropagation()} data-salon-action-modal={kind} role="dialog" aria-modal="true"
              style={{ fontFamily: "var(--body-font, 'DM Sans', sans-serif)", background: c.bg, border: `1px solid ${c.border}`, borderRadius: 12, padding: 24, maxWidth: 480, width: "100%", color: c.text, maxHeight: "calc(100vh - 48px)", overflowY: "auto" }}>
              <div style={{ fontFamily: DISP, fontSize: 28, fontWeight: 400, lineHeight: 1.15, marginBottom: 10 }}>
                {kind === "deactivate" ? `Deactivate ${name}?` : kind === "reactivate" ? `Reactivate ${name}?` : `Delete ${name} permanently?`}
              </div>
              <div style={{ fontSize: 13, color: c.textSub, lineHeight: 1.6, marginBottom: 14 }}>
                {kind === "deactivate" && <>
                  <div>This can be undone. What happens:</div>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                    <li>Billing stops: every Mollie subscription and mandate of this salon is cancelled.</li>
                    <li>The booking page shows "no longer taking online bookings" and the salon disappears from vellu.cc.</li>
                    <li>The owner and staff can no longer sign in; they see that the account is deactivated.</li>
                    <li>No more automatic emails to their clients (reminders, reviews, birthdays …).</li>
                    <li>All data stays: appointments, clients, services, photos, invoices.</li>
                  </ul>
                </>}
                {kind === "reactivate" && <>
                  Logins work again, the booking page opens and the salon shows on vellu.cc again. Billing does not restart by itself: if their paid period is over, they choose a plan in the app.
                </>}
                {kind === "delete" && <>
                  <div style={{ color: c.danger, fontWeight: 600 }}>This cannot be undone.</div>
                  <div style={{ marginTop: 6 }}>Removed: the account and staff logins, all appointments, clients, services, photos, reviews and settings, and the Mollie customer.</div>
                  <div style={{ marginTop: 6 }}>Kept: your invoices to this salon, with their name and details, for the 7-year tax retention. Nightly backups keep a copy for up to 30 days.</div>
                </>}
              </div>
              {kind === "deactivate" && (
                <div style={{ marginBottom: 14 }}>
                  <label style={{ display: "block", fontSize: 12, color: c.textSub, marginBottom: 6 }}>Reason (optional, only for you)</label>
                  <input className="input-field" data-salon-reason value={salonReason} maxLength={300} onChange={e => setSalonReason(e.target.value)} placeholder="e.g. requested by the owner" style={{ width: "100%", fontSize: 13, padding: "10px 12px" }} />
                </div>
              )}
              {kind === "delete" && (
                <div style={{ marginBottom: 14 }}>
                  <label style={{ display: "block", fontSize: 11, color: c.textSub, marginBottom: 6 }}>Type <strong style={{ color: c.text }}>{salon.slug}</strong> to confirm</label>
                  <input className="input-field" data-salon-confirm value={salonConfirm} onChange={e => setSalonConfirm(e.target.value)} autoComplete="off" style={{ width: "100%", fontSize: 13, padding: "10px 12px", fontFamily: MONO }} />
                </div>
              )}
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="btn-ghost" disabled={salonActionBusy} onClick={() => setSalonAction(null)} style={{ flex: 1 }}>Cancel</button>
                <button type="button" className="btn-primary" data-salon-action-go disabled={salonActionBusy || !typedOk} onClick={runSalonAction}
                  style={{ flex: 1, opacity: salonActionBusy || !typedOk ? 0.5 : 1, ...(kind === "reactivate" ? {} : { background: c.danger, color: "#fff", boxShadow: selRing(c.danger, c.bg, false) }) }}>
                  {salonActionBusy ? "Working…" : kind === "deactivate" ? "Deactivate" : kind === "reactivate" ? "Reactivate" : "Delete permanently"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── SALON DETAIL (ronde 3, 12-11-2026): alles over één salon op één
          plek. Opent vanuit elke salonnaam; sluit met Escape, X of ernaast
          klikken. Alleen lezen, uit data die de pagina al heeft. ── */}
      {detailId && (() => {
        const s = salonById.get(detailId);
        if (!s) return null;
        const sub = subById.get(detailId);
        const ob = onboarding.find(o => o.id === detailId), act = activityById.get(detailId), src = sources.find(r => r.owner_id === detailId);
        const st = signupStatus(detailId);
        const everPaid = paidOwners.has(detailId);
        const invs = subInvoices.filter(i => i.salon_id === detailId);
        const pays = payFeed.filter(e => e.owner_id === detailId);
        const mails = emailsByOwner.get(detailId) || [];
        const cancel = lastCancelByOwner.get(detailId);
        const imports = priceImports.filter(p => p.owner_id === detailId);
        const referrer = s.referred_by ? salonById.get(s.referred_by) : null;
        const referred = salons.filter(x => x.referred_by === detailId);
        const subLine = !sub ? null
          : sub.churning ? (sub.plan_expires_at ? `Cancelled, access ends ${fmtDate(sub.plan_expires_at)}` : "Cancelled")
          : sub.classification === "paying" ? (sub.plan_expires_at ? `Renews ${fmtDate(sub.plan_expires_at)}` : "Active")
          : sub.classification === "trialing" ? (sub.trial_ends_at ? `Trial ends ${fmtDate(sub.trial_ends_at)}` : "Trial")
          : sub.classification === "past_due" ? (everPaid ? (sub.plan_expires_at ? `Unpaid since ${fmtDate(sub.plan_expires_at)}` : "Unpaid") : (sub.trial_ends_at ? `Trial ended ${fmtDate(sub.trial_ends_at)}` : "Trial ended"))
          : sub.classification === "cancelled" ? (sub.plan_expires_at ? `Cancelled, access ended ${fmtDate(sub.plan_expires_at)}` : "Cancelled")
          : null;
        const label = { fontSize: 12, color: c.textMuted };
        const Section = PanelSection;
        const row = (key, left, right, sub2) => (
          <div key={key} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, padding: "9px 0", borderTop: `1px solid ${c.border}`, fontSize: 13 }}>
            <div style={{ minWidth: 0 }}>{left}{sub2 && <div style={{ fontSize: 12, color: c.textMuted, marginTop: 2, lineHeight: 1.45 }}>{sub2}</div>}</div>
            <div style={{ color: c.textMuted, fontSize: 12, textAlign: "right", flexShrink: 0, maxWidth: "62%" }}>{right}</div>
          </div>
        );
        const facts = [
          ["Signed up", s.created_at ? `${fmtDate(s.created_at)}, ${new Date(s.created_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : "—"],
          ["Last seen", s.last_seen ? relTime(s.last_seen) : "—"],
          ["Last booking", s.last_activity ? relTime(s.last_activity) : "—"],
          ["New bookings, 14 days", act ? <span data-salon-new14 style={{ color: quietOf(s) ? c.warning : undefined }}>{act.new_14d}{act.usual_14d != null ? ` (usually ${Math.round(Number(act.usual_14d))})` : ""}</span> : "—"],
          ["Page visits, 30 days", src ? <span data-salon-visits>{num(src.visits_30d)}</span> : "—"],
          ["Booked online, 30 days", src && src.online_30d + src.salon_30d > 0 ? <span data-salon-online>{src.online_30d} of {src.online_30d + src.salon_30d}</span> : "—"],
          ["Plan", [s.plan, sub?.billing_interval].filter(Boolean).join(" · ") || "—"],
          ["MRR", fmtEur(sub?.mrr_eur)],
          ["Appointments", <>{`${s.appt_count || 0} · ${s.completed_count || 0}\u00a0done · ${s.upcoming_count || 0}\u00a0upcoming${apptRestOf(s) ? ` · ${apptRestOf(s)}` : ""}`}{s.past_open_count > 0 && <span data-appt-rest style={{ display: "block", fontSize: 11, color: c.textMuted, marginTop: 2, lineHeight: 1.4 }}>{APPT_REST_TITLE}</span>}</>],
          ["Revenue", fmtCur(s.country_code, s.total_revenue)],
          ["Services on booking page", ob ? `${ob.visible_services}${ob.services !== ob.visible_services ? ` (of ${ob.services})` : ""}` : "—"],
          ["Staff accounts", s.staff_count],
          ["Google Calendar", s.google_connected ? "connected" : "—"],
          ["Referral code", s.referral_code || "—"],
        ];
        const toneCol = payTone;
        // Login (08-12-2026): exact adres uit auth.users en hoe het zich
        // verhoudt tot het profieladres (owner-mails) en het salonadres
        // (boekingspagina). Wijkt een van beide af, dan valt dat op.
        const lg = loginById.get(detailId);
        const notesFailed = failedLoad("admin_salon_notes_list");
        const loginsFailed = loadErrors.some(e => e.fn === "admin_salon_logins");
        const relProfile = lg?.login_email ? addrRelation(lg.login_email, lg.profile_email) : "none";
        const relSalon = lg?.login_email ? addrRelation(lg.login_email, lg.salon_email) : "none";
        const loginDiffers = [relProfile, relSalon].some(r => r === "different" || r === "gmail_variant");
        const blocked = !!s.deactivated_at || (!!lg?.banned_until && new Date(lg.banned_until).getTime() > Date.now());
        const addrNote = (key, what, addr, rel) => (rel === "different" || rel === "gmail_variant") && (
          <div key={key} data-login-note={key} data-login-rel={rel} style={{ marginTop: 8, fontSize: 12, lineHeight: 1.5, color: c.text, background: `${c.warning}14`, border: `1px solid ${c.warning}55`, borderRadius: 8, padding: "8px 10px" }}>
            <span style={{ color: c.warning, fontWeight: 600 }}>{what}: </span>
            <span style={{ fontFamily: MONO, overflowWrap: "anywhere" }}>{addr}</span>
            <div style={{ color: c.textSub, fontSize: 11, marginTop: 3 }}>
              {rel === "gmail_variant"
                ? "Same Gmail inbox, different spelling. Gmail ignores dots, the Vellu login does not: they must sign in with the exact login address above."
                : key === "profile"
                ? "Not the login address. Vellu's emails to the owner go here, but they sign in with the login address above."
                : "Not the login address. This is the contact address on the booking page; they sign in with the login address above."}
            </div>
          </div>
        );
        return (
          <div onClick={() => setDetailId(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 400, display: "flex", justifyContent: "flex-end" }}>
            <aside data-salon-detail={s.slug} role="dialog" aria-modal="true" aria-label={`${nameOf(s)} details`} onClick={e => e.stopPropagation()}
              style={{ width: "min(600px, 100%)", fontFamily: "var(--body-font, 'DM Sans', sans-serif)", height: "100%", overflowY: "auto", overscrollBehavior: "contain", background: c.bg, borderLeft: `1px solid ${c.border}`, color: c.text, padding: "22px 24px 48px", boxSizing: "border-box" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ ...label, marginBottom: 4 }}>{[s.city, s.country_code].filter(Boolean).join(", ") || "Salon"}</div>
                  <div style={{ fontFamily: DISP, fontSize: 36, fontWeight: 400, lineHeight: 1.05, overflowWrap: "anywhere" }}>{nameOf(s)}</div>
                </div>
                <button type="button" data-salon-detail-close aria-label="Close" onClick={() => setDetailId(null)}
                  style={{ width: 36, height: 36, borderRadius: 8, border: `1px solid ${c.border}`, background: "transparent", color: c.textSub, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                </button>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
                <StatusPill badge={st.badge} />
                {subLine && <span style={{ fontSize: 12, color: c.textSub }}>{subLine}</span>}
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
                <a href={`/${s.slug}`} target="_blank" rel="noreferrer" className="btn-ghost" style={{ fontSize: 11, padding: "7px 12px", display: "inline-flex", alignItems: "center", gap: 6, textDecoration: "none" }}>
                  Booking page
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" /></svg>
                </a>
                {s.email && (
                  <a href={`mailto:${s.email}`} className="btn-ghost" style={{ fontSize: 11, padding: "7px 12px", display: "inline-flex", alignItems: "center", gap: 6, textDecoration: "none", textTransform: "none", letterSpacing: 0, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis" }}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}><rect x="3" y="5" width="18" height="14" rx="2" /><polyline points="3 7 12 13 21 7" /></svg>
                    {s.email}
                  </a>
                )}
              </div>
              {s.deactivated_at && (
                <div style={{ marginTop: 14, fontSize: 12, color: c.danger, background: `${c.danger}14`, border: `1px solid ${c.danger}44`, borderRadius: 8, padding: "9px 12px" }}>
                  Deactivated {fmtDate(s.deactivated_at)}{s.deactivated_reason ? ` · ${s.deactivated_reason}` : ""}
                </div>
              )}

              <div data-salon-facts style={{ display: "grid", gridTemplateColumns: `repeat(${isMobile ? 2 : 3}, minmax(0, 1fr))`, gap: "14px 18px", marginTop: 18, background: c.bgCard, border: `1px solid ${c.border}`, borderRadius: 12, padding: 16 }}>
                {facts.map(([k, v]) => (
                  <div key={k}>
                    <div style={label}>{k}</div>
                    <div style={{ fontSize: 13, marginTop: 3, overflowWrap: "anywhere", textTransform: k === "Plan" ? "capitalize" : undefined }}>{v}</div>
                  </div>
                ))}
              </div>
              {(referrer || referred.length > 0) && (
                <div style={{ fontSize: 12, color: c.textSub, marginTop: 14, lineHeight: 1.6 }}>
                  {referrer && <div>Came via {salonBtn(referrer.id, nameOf(referrer), { color: c.textSub })}</div>}
                  {referred.length > 0 && <div>Brought in {referred.map((x, k) => <span key={x.id}>{k > 0 && ", "}{salonBtn(x.id, nameOf(x), { color: c.textSub })}</span>)}</div>}
                </div>
              )}

              {notesFailed ? <Section title="Notes"><div style={{ fontSize: 12, color: c.danger }}>Notes did not load (see the error at the top).</div></Section> : (
                <Section title="Notes" n={notesOf(detailId).length || null}>
                  <div data-salon-notes>
                    <div style={label}>How did they find Vellu?{!notes.some(n => n.owner_id === detailId && n.kind === "found_via") && referrer ? ` Came via ${nameOf(referrer)}.` : ""}</div>
                    <SetChips size="sm" ariaLabel="How did they find Vellu?" disabled={noteBusy} value={foundViaOf(s)} style={{ marginTop: 7 }}
                      onChange={(k) => noteCall(detailId, "admin_salon_found_via", { p_owner: detailId, p_source: notes.some(n => n.owner_id === detailId && n.kind === "found_via" && n.body === k) ? null : k })}
                      options={FOUND_VIA.map(([value, text]) => ({ value, label: text, attrs: { "data-found-via": value } }))} />
                    <textarea className="input-field" data-note-text rows={2} maxLength={2000} aria-label="New note" placeholder="Called, promised, asked for…" value={noteDraft[detailId] || ""}
                      onChange={e => setNoteDraft(d => ({ ...d, [detailId]: e.target.value }))} style={{ width: "100%", fontSize: 13, padding: "10px 12px", borderRadius: 8, marginTop: 14, resize: "vertical", fontFamily: "inherit", lineHeight: 1.5 }} />
                    <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 10, flexWrap: "wrap" }}>
                      <SetButton tone="solid" data-note-add disabled={noteBusy || !String(noteDraft[detailId] || "").trim()} onClick={() => addNote(detailId)} style={{ opacity: noteBusy || !String(noteDraft[detailId] || "").trim() ? 0.5 : 1, color: onAccentInk(accent, c.btnOnDark) }}>{noteBusy ? "Saving…" : "Save note"}</SetButton>
                      <span style={{ fontSize: 12, color: c.textMuted }}>Only you see this.</span>
                    </div>
                    {noteErr?.id === detailId && <SetNote data-note-error role="alert" tone="danger" style={{ marginTop: 10 }}>{noteErr.text}</SetNote>}
                    {notesOf(detailId).map((n, k) => (
                      <div key={n.id} data-salon-note={n.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, padding: "10px 0", marginTop: k ? 0 : 14, borderTop: `1px solid ${c.border}` }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13, lineHeight: 1.5, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{n.body}</div>
                          <div style={{ fontSize: 12, color: c.textMuted, marginTop: 2 }}>{fmtDateTime(n.created_at)}</div>
                        </div>
                        {noteDel === n.id ? (
                          <span style={{ display: "inline-flex", gap: 6, flexShrink: 0 }}>
                            <SetButton tone="danger" data-note-delete-yes disabled={noteBusy} onClick={async () => { if (await noteCall(detailId, "admin_salon_note_delete", { p_id: n.id })) setNoteDel(null); }}>Delete</SetButton>
                            <SetButton onClick={() => setNoteDel(null)}>Keep</SetButton>
                          </span>
                        ) : (
                          <button type="button" data-note-delete aria-label="Delete this note" title="Delete this note" onClick={() => setNoteDel(n.id)} style={{ background: "none", border: "none", color: c.textMuted, cursor: "pointer", padding: 6, display: "inline-flex", flexShrink: 0 }}><NavIcon name="xmark" size={14} /></button>
                        )}
                      </div>
                    ))}
                  </div>
                </Section>
              )}

              <Section title="Login">
                {!lg ? (
                  <div style={{ fontSize: 12, color: loginsFailed ? c.danger : c.textMuted }}>
                    {loginsFailed ? "Login details did not load (see the error at the top)." : loaded ? "No login account found for this salon." : "Loading…"}
                  </div>
                ) : (
                  <div data-salon-login>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "9px 12px", borderRadius: 8, border: `1px solid ${loginDiffers ? `${c.warning}88` : c.border}`, background: loginDiffers ? `${c.warning}0d` : c.bgCard }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={label}>Login address (exact)</div>
                        <div data-login-email style={{ fontFamily: MONO, fontSize: 13, marginTop: 3, overflowWrap: "anywhere" }}>{lg.login_email || "—"}</div>
                      </div>
                      {lg.login_email && (
                        <button type="button" className="btn-ghost" data-login-copy onClick={() => copyText(`login-${detailId}`, lg.login_email)} style={{ fontSize: 11, padding: "7px 11px", display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
                          {copied === `login-${detailId}` ? "Copied" : "Copy"}
                        </button>
                      )}
                    </div>
                    {addrNote("profile", "Profile email", lg.profile_email, relProfile)}
                    {addrNote("salon", "Salon email", lg.salon_email, relSalon)}
                    <div style={{ marginTop: 6 }}>
                      {row("signin", "Last sign-in", lg.last_sign_in_at ? <span title={fmtDateTime(lg.last_sign_in_at)}>{relTime(lg.last_sign_in_at)}</span> : "never")}
                      {row("session", "Still signed in", lg.sessions_30d > 0
                        ? <span title={lg.session_last_at ? `Last active ${fmtDateTime(lg.session_last_at)}` : undefined}>{`${lg.sessions_30d} session${lg.sessions_30d === 1 ? "" : "s"}, last active ${relTime(lg.session_last_at)}`}</span>
                        : "no session in 30 days",
                        lg.sessions_30d > 0 ? "If they cannot sign in on a new device, they may still be signed in on another one." : null)}
                      {row("recovery", "Reset link last sent", <span data-login-recovery>{!lg.recovery_sent_at ? "never"
                        : Date.now() - new Date(lg.recovery_sent_at).getTime() < 60_000 ? `${fmtDateTime(lg.recovery_sent_at)} (just now)`
                        : Date.now() - new Date(lg.recovery_sent_at).getTime() < 30 * 864e5 ? `${fmtDateTime(lg.recovery_sent_at)} (${relTime(lg.recovery_sent_at)})`
                        : fmtDate(lg.recovery_sent_at)}</span>)}
                      {!lg.email_confirmed_at && row("confirmed", <span style={{ color: c.warning }}>Email address not confirmed</span>, "")}
                      {blocked && row("blocked", <span style={{ color: c.danger }}>{s.deactivated_at ? "Login blocked (salon deactivated)" : "Login blocked"}</span>, lg.banned_until ? `until ${fmtDate(lg.banned_until)}` : "")}
                    </div>
                    {resetMsg?.id === detailId && (
                      <div data-reset-msg={resetMsg.ok ? "ok" : "error"} role="status" style={{ marginTop: 10, fontSize: 12, lineHeight: 1.5, color: resetMsg.ok ? c.success : c.danger, background: `${resetMsg.ok ? c.success : c.danger}14`, border: `1px solid ${resetMsg.ok ? c.success : c.danger}44`, borderRadius: 8, padding: "8px 10px" }}>
                        {resetMsg.text}
                      </div>
                    )}
                    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginTop: 12 }}>
                      <button type="button" className="btn-ghost" data-reset-open disabled={!lg.login_email || blocked}
                        onClick={() => setResetFor({ id: detailId, name: nameOf(s), login: lg.login_email, openedAt: Date.now() })}
                        style={{ fontSize: 11, padding: "8px 14px", display: "inline-flex", alignItems: "center", gap: 7, opacity: !lg.login_email || blocked ? 0.45 : 1 }}>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                        Send reset link
                      </button>
                      <span style={{ fontSize: 11, color: c.textMuted, lineHeight: 1.5, flex: "1 1 220px" }}>
                        Emails the normal Vellu "reset your password" link to the login address. Asks to confirm first.
                      </span>
                    </div>
                  </div>
                )}
              </Section>

              {cancel && (
                <Section title="Cancellation">
                  <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.6 }}>
                    Cancelled {fmtDate(cancel.created_at)}{cancel.access_until ? `, access until ${fmtDate(cancel.access_until)}` : ""} · {cancelReasonLabel(cancel.reason)}
                    {cancel.note && <div style={{ color: c.text }}>“{cancel.note}”</div>}
                  </div>
                </Section>
              )}

              <Section title="Emails Vellu sent" n={mails.length}>
                {mails.length === 0
                  ? <div style={{ fontSize: 13, color: c.textMuted }}>No account emails (activation or trial) yet.</div>
                  : mails.map((m, k) => row(k, emailKindLabel(m.kind), fmtDateTime(m.sent_at)))}
              </Section>

              <Section title="Payments, last 120 days" n={pays.length}>
                {pays.length === 0
                  ? <div style={{ fontSize: 13, color: c.textMuted }}>Nothing from Mollie.</div>
                  : pays.map(e => {
                    const p = paymentLabel(e);
                    const paidLater = paidLaterOf(e);
                    return row(e.id, <><span style={{ color: paidLater ? c.textSub : toneCol[p.tone], fontWeight: 600 }}>{p.label}</span>{paidLater && <span style={{ marginLeft: 8, fontSize: 10, color: c.success }}>paid later</span>}</>, <>{fmtEur2(e.amount_eur)}<div style={{ fontSize: 10 }}>{fmtDateTime(e.created_at)}</div></>, e.description);
                  })}
              </Section>

              <Section title="Invoices" n={invs.length}>
                {invs.length === 0
                  ? <div style={{ fontSize: 13, color: c.textMuted }}>No invoices.</div>
                  : invs.map(i => row(i.invoice_number, <span style={{ fontFamily: MONO, fontSize: 11 }}>{i.invoice_number}</span>, <>{fmtEur2(i.total_eur)}<div style={{ fontSize: 10 }}>{fmtDate(i.issued_on)}</div></>, planOf(i, i.billing_interval)))}
              </Section>

              {imports.length > 0 && (
                <Section title="Price lists uploaded" n={imports.length}>
                  {imports.map(p => row(p.id, p.status === "ok" ? `${p.services_found} found${p.applied_at ? `, ${p.services_added} added` : ", not added"}` : p.status, fmtDateTime(p.created_at)))}
                </Section>
              )}

              {/* Tot 29-12-2026 een rode knop in elke regel van de lijst. */}
              <Section title="Account">
                {msgInPanel && salonMsg}
                {!s.deactivated_at ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                    <span style={{ flex: "1 1 240px", fontSize: 12, color: c.textSub, lineHeight: 1.5 }}>Deactivating stops billing, closes the booking page and blocks the logins. All data stays, and you can undo it.</span>
                    <SetButton data-salon-deactivate tone="danger" onClick={() => { setSalonReason(""); setSalonAction({ kind: "deactivate", salon: s }); }}>Deactivate</SetButton>
                  </div>
                ) : (
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <span style={{ flex: "1 1 240px", fontSize: 12, color: c.textSub, lineHeight: 1.5 }}>Deleting removes everything except your invoices to this salon, and cannot be undone.</span>
                    <SetButton data-salon-reactivate onClick={() => setSalonAction({ kind: "reactivate", salon: s })}>Reactivate</SetButton>
                    <SetButton data-salon-delete tone="danger" onClick={() => { setSalonConfirm(""); setSalonAction({ kind: "delete", salon: s }); }}>Delete</SetButton>
                  </div>
                )}
              </Section>
            </aside>
          </div>
        );
      })()}

      {/* Bevestigen vóór de herstellink: het is een mail aan een klant. Toont
          het exacte adres; de functie stuurt alleen als dat nog klopt. Boven
          het salonpaneel; Escape of ernaast klikken sluit alleen dit venster. */}
      {resetFor && (
        <div onClick={() => !resetBusy && setResetFor(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", backdropFilter: "blur(6px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, zIndex: 450 }}>
          <div onClick={e => e.stopPropagation()} data-reset-modal role="dialog" aria-modal="true" aria-label="Send reset link"
            style={{ fontFamily: "var(--body-font, 'DM Sans', sans-serif)", background: c.bg, border: `1px solid ${c.border}`, borderRadius: 12, padding: 24, maxWidth: 480, width: "100%", color: c.text, maxHeight: "calc(100vh - 48px)", overflowY: "auto", boxSizing: "border-box" }}>
            <div style={{ fontFamily: DISP, fontSize: 28, fontWeight: 400, lineHeight: 1.15, marginBottom: 10 }}>Send a reset link to {resetFor.name}?</div>
            <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.6 }}>The normal Vellu password reset email goes to this exact login address:</div>
            <div data-reset-to style={{ fontFamily: MONO, fontSize: 14, margin: "10px 0 12px", padding: "10px 12px", borderRadius: 8, border: `1px solid ${c.border}`, background: c.bgCard, overflowWrap: "anywhere" }}>{resetFor.login}</div>
            <ul style={{ margin: "0 0 16px", paddingLeft: 18, fontSize: 12, color: c.textSub, lineHeight: 1.6 }}>
              <li>This emails the salon. Only send it when they asked for help.</li>
              <li>The link opens vellu.cc/owner, where they choose a new password. Their current password keeps working until then.</li>
              <li>Supabase allows one email per minute per account.</li>
            </ul>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="btn-ghost" data-reset-cancel disabled={resetBusy} onClick={() => setResetFor(null)} style={{ flex: 1 }}>Cancel</button>
              {/* Op laptopschermen ligt deze knop soms precies onder "Send reset
                  link" in het paneel: de tweede klik van een dubbelklik telt
                  dan niet als bevestiging (review 08-12). */}
              <button type="button" className="btn-primary" data-reset-go disabled={resetBusy}
                onClick={(e) => { if (e.detail > 1 || Date.now() - (resetFor.openedAt || 0) < 600) return; runReset(); }}
                style={{ flex: 1, opacity: resetBusy ? 0.5 : 1 }}>
                {resetBusy ? "Sending…" : "Send email"}
              </button>
            </div>
          </div>
        </div>
      )}
      </SetProvider>
    </Layout>
  );
}
