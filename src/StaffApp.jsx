import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { supabase, supabaseUrl, catalogWriteBusy, sessionUserId } from "./supabase.js";
import { staleEditors, editClosedMessage, STAFF_EDIT_FIELDS, tieByPrevious } from "./catalogSync.js";
import {
  useTheme, useToast, ToastContainer, useConfirm, ConfirmModal,
  Skeleton, DashboardSkeleton,
  compressImage, uploadErrorText, sendEmails, confirmStatusLine, createCancellationToken, ACCENT,
  getGoogleCalUrl, getWhatsAppUrl, getWhatsAppBookingMsg, getWhatsAppReminderMsg,
  getPaymentLinkWithAmount,
  fmt, parseDate, getDays,
  TIMES, DAY_NL, DAY_EN, DAY_ES, DAY_FULL_NL, DAY_FULL_EN, DAY_FULL_ES, MON_NL, MON_EN, MON_ES,
  DEFAULT_HOURS, T, Layout, NavIcon, PTitle, SL, ThemeToggle, LangToggle, Header, isSaleRow, curSym, fmtAmt, variantFromPrice, taxForCountry, resolveTax, salonLangOf, readableAccent, onAccentInk, blockAppliesOn, PullToRefresh, useVisualBottomLock, markAppShell, staffShareOf,
  paidAmountOf, outstandingOf, isLateCancel, feeOfAppt, emailErrorCodeOf, paymentPatchForPrice, OPEN_PAY_METHODS, getWhatsAppRefundMsg, partPricesOf, partLabelOf, useDashboardScrollbars,
  salonNow, tzFor, fetchAllRows,
  EmailTypoHint,
  setFormatRegion, fmtTime, fmtTimesIn, dateLocale, fmtNumDate, fmtPrice,
  formatRegion, ServiceIcon, serviceIconKeyOf,
  selRing,
} from "./shared.jsx";
import { useAppFonts } from "./appFonts.js";
import WhatsNewModal from "./WhatsNewModal.jsx";
import GreetingModal from "./GreetingModal.jsx";
import { greetingDue, greetingSeen } from "./greeting.js";
import { unseenReleases, LATEST_RELEASE_ID, seenKey } from "./releaseNotes.js";
import { VariantAdder, ExtraAdder, RevenueReportBlock, hertaalNaBewerken } from "./OwnerApp.jsx";
import InstallAppPrompt from "./InstallAppPrompt.jsx";
import WeekTimeGrid, { buildStaffWeekDays } from "./WeekTimeGrid.jsx";
import { BreakRow, dayWithValidBreak } from "./staffBreak.jsx";
import DurationInput from "./DurationInput.jsx";
import { placeOf, stepHere, useTabHistory } from "./tabHistory.js";

// Ophaalvenster van de agenda: 90 dagen terug, op de klok van de salon.
const windowStartFor = (countryCode) => { const d = salonNow(countryCode); d.setDate(d.getDate() - 90); return fmt(d); };

// Herladen opent weer het scherm waar je was, met het tabblad in
// Instellingen (11-12-2026). Alleen binnen dezelfde sessie (sessionStorage);
// Facturen zonder factuurrecht valt via het bestaande effect terug op het
// dashboard.
const STAFF_VIEW_MEMORY = "vellu_staff_view";
const STAFF_VIEWS = new Set(["dashboard", "agenda", "klanten", "facturen", "instellingen"]);
const STAFF_SETTINGS_TABS = new Set(["werktijden", "diensten", "facturatie"]);
function readStaffViewMemory() {
  try {
    const m = JSON.parse(sessionStorage.getItem(STAFF_VIEW_MEMORY) || "null"), step = stepHere("staff");
    return { ...(m && typeof m === "object" ? m : {}), ...(step && { view: step.view }), ...(step?.view === "instellingen" && { settingsTab: step.tab }) };
  } catch { return {}; }
}

// Diensten zoals de medewerkers-app ze in het geheugen houdt. De hoofdlading en
// de prijslijst-inhaalslag (zie "Prijslijst bijwerken bij terugkeer")
// gebruiken allebei deze ene vorm, zodat ze niet uit elkaar groeien.
const STAFF_SERVICES_SELECT = "*, service_variants(*), service_extras(*, staff_extra_exclusions(staff_id)), service_photos(*)";
function shapeStaffServices(svcs, prev, ownPrev) {
  // Vaste volgorde, dezelfde als bij de eigenaar (sleepvolgorde, dan
  // aanmaakdatum). De vraag heeft geen ORDER BY: zonder deze sortering kon een
  // dienst na een wijziging bij het bijwerken van plek verspringen. prev: de
  // vorige volledige lijst (shareCat), ownPrev: haar eigen lijst in beeld. Bij
  // gelijke stand houden diensten hun plek uit prev; foto's, opties en extra's
  // die uit haar eigen lijst (daar komen haar eigen nieuwe foto's in).
  const tie = tieByPrevious(prev);
  const prevById = new Map([...(prev || []), ...(ownPrev || [])].map(s => [s.id, s]));
  return (svcs || []).slice().sort((a, b) => {
    const pa = a.position ?? 9999;
    const pb = b.position ?? 9999;
    if (pa !== pb) return pa - pb;
    const ca = a.created_at || "", cb = b.created_at || "";
    if (ca !== cb) return ca < cb ? -1 : 1;
    return tie(a, b);
  }).map(({ service_variants, service_extras, service_photos, ...s }) => {
    // De ruwe ingebedde lijsten gaan eruit (niemand leest ze; in
    // databasevolgorde zouden ze bij elke verversing als wijziging tellen).
    const was = prevById.get(s.id);
    const tieVar = tieByPrevious(was?.variants);
    const tieExtra = tieByPrevious(was?.extras);
    return {
      ...s, name_nl: s.name_nl || s.name || "", name_en: s.name_en || "",
      variants: (service_variants || []).slice().sort((a, b) => ((a.position || 0) - (b.position || 0)) || tieVar(a, b)),
      extras: (service_extras || []).slice().sort((a, b) => ((a.position || 0) - (b.position || 0)) || tieExtra(a, b)).map(({ staff_extra_exclusions, ...e }) => ({ ...e, excluded_staff_ids: (staff_extra_exclusions || []).map(x => x.staff_id).sort() })),
      photos: (service_photos || []).slice().sort(tieByPrevious(was?.photos)).map(p => ({ id: p.id, url: p.storage_path }))
    };
  });
}
// Teamprijzen per medewerker, in de vorm die staffShareOf/partPricesOf lezen.
function staffOverridesOf(rows) {
  const perStaff = {};
  // Vaste volgorde: de database levert deze rijen zonder ORDER BY, en een
  // andere volgorde mag bij het bijwerken niet als wijziging tellen.
  const keyOf = o => `${o.staff_id}|${o.service_id}|${o.variant_id || ""}`;
  const sorted = (rows || []).slice().sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0));
  for (const o of sorted) (perStaff[o.staff_id] = perStaff[o.staff_id] || []).push({ service_id: o.service_id, variant_id: o.variant_id, price: o.price });
  return Object.entries(perStaff).map(([id, price_overrides]) => ({ id, price_overrides }));
}

function StaffApp({ staffUser, lang, setLang, onLogout }) {
  useAppFonts();
  const { colors: themeC, theme } = useTheme();
  useDashboardScrollbars();
  const t = T[lang];
  const DAY = lang === "nl" ? DAY_NL : lang === "es" ? DAY_ES : DAY_EN;
  const { staffMember, profile: salonProfile } = staffUser;
  // VS fase 2: schrijfwijze van het land van de salon (zie shared.setFormatRegion).
  setFormatRegion(salonProfile.country_code);
  // "Wat is er nieuw" — zelfde regels als in OwnerApp (releaseNotes.js), met
  // de punten voor medewerkers. Sleutel per account, per apparaat.
  const [whatsNew, setWhatsNew] = useState(null);
  const whatsNewId = staffMember?.user_id || staffMember?.id;
  const [greeting, setGreeting] = useState(false);
  useEffect(() => {
    if (!whatsNewId) return;
    if (greetingDue(whatsNewId, staffMember?.created_at)) { // groet eerst, zie OwnerApp
      const t = setTimeout(() => setGreeting(true), 800);
      return () => clearTimeout(t);
    }
    let lastSeen = null;
    try { lastSeen = localStorage.getItem(seenKey(whatsNewId)); } catch { /* private mode */ }
    const unseen = unseenReleases({ lastSeenId: lastSeen, userCreatedAt: staffMember?.created_at, audience: "staff" });
    if (unseen.length === 0) {
      try { if (lastSeen !== LATEST_RELEASE_ID) localStorage.setItem(seenKey(whatsNewId), LATEST_RELEASE_ID); } catch { /* private mode */ }
      return;
    }
    const t = setTimeout(() => setWhatsNew(unseen), 800);
    return () => clearTimeout(t);
  }, [whatsNewId]);
  const closeWhatsNew = () => {
    setWhatsNew(null);
    try { localStorage.setItem(seenKey(whatsNewId), LATEST_RELEASE_ID); } catch { /* private mode */ }
  };
  const accent = readableAccent(salonProfile.accent_color, theme);
  const c = { ...themeC, btnOnDark: onAccentInk(accent, themeC.btnOnDark) };
  // Currency symbol from the salon's country_code — all amounts staff see (their
  // revenue, service prices, client spend) show this instead of a hardcoded €.
  const cur = curSym(salonProfile.country_code);
  // Labels voor het fiscale nummer en de belasting zelf. tax_region moet mee:
  // één landcode (BQ) dekt Bonaire, Saba én Sint Eustatius.
  const tax = taxForCountry(salonProfile.country_code, salonProfile.tax_region);
  // De volledige belastingconfig van de SALON. Een medewerker factureert onder
  // de fiscale regels van de zaak waar hij werkt, niet onder die van Nederland;
  // hier komen dus het dienstentarief en de vraag of het bedrag überhaupt op een
  // klantdocument mag staan (op Aruba niet) vandaan.
  const salonTax = resolveTax(salonProfile);
  // Buiten de SEPA-zone bestaat er geen IBAN: banken op Bonaire/Aruba/Curaçao
  // geven gewone rekeningnummers uit. Dan past het label noch het NL-voorbeeld.
  const isSepa = ["NL", "BE"].includes(salonProfile.country_code || "NL");
  // Sturen op de landcode en niet op de labeltekst: België heeft "BTW-nr." en
  // viel daardoor in de generieke tak, met een hulptekst over "belasting" in
  // plaats van over BTW. Een label is bedoeld om gelezen te worden, niet om
  // logica op te bouwen.
  const isVatCountry = ["NL", "BE"].includes(salonProfile.country_code || "NL");
  // When the owner enabled "team sees each other's agenda", the dashboard +
  // agenda show the whole salon with a per-stylist filter; otherwise only
  // this stylist's own appointments (the default).
  const seeAll = salonProfile.staff_see_all === true;
  // Het kanaal roept de inhaalslag aan zodra het (opnieuw) verbonden is; die
  // functie bestaat pas in een later effect, vandaar de ref.
  const resyncApptsRef = useRef(null);
  // Owner-configurable visibility (Instellingen → Team): hide revenue/prices
  // and client contact details from staff. Missing column (older rows) or
  // true = current behaviour, everything visible.
  const showMoney = salonProfile.staff_view_revenue !== false;
  const showContact = salonProfile.staff_view_client_contact !== false;
  // Mag deze medewerker factureren / de prijslijst bewerken? Uit = de eigenaar
  // doet dat zelf (personeel in loondienst). Server-side afgedwongen via RLS
  // (catalogus) en send-emails (facturen); sinds 06-12-2026 ook in de database
  // (factuurgegevens, factuurnummer). Verse stand: zie checkStaffRightsLive.
  const [invoicingAllowedLive, setInvoicingAllowedLive] = useState(null);
  const canInvoice = invoicingAllowedLive ?? (salonProfile.staff_can_invoice !== false);
  const canEditServices = salonProfile.staff_can_edit_services !== false;
  // Zelf tijd blokkeren (06-12-2026): de eigenaar kan het uitzetten en blokkeert
  // dan zelf voor het teamlid. De database (RLS op staff_day_overrides) handhaaft
  // het; dit is de bijpassende UI. Extra werkdagen vallen er niet onder.
  // Eigen werktijden instellen (06-12-2026): uit = de eigenaar stelt haar
  // werktijden en extra werkdagen in. De database handhaaft het (guard op
  // staff_members, RLS op staff_day_overrides).
  // Het salonprofiel is van het laatste auth-event; zet de eigenaar een
  // schakelaar om terwijl deze tab openstaat, dan vragen we de actuele stand
  // aan de database (bij een geweigerde wijziging en bij het openen van
  // Werktijden). null = geen verse stand, dan geldt het profiel. Een nieuw
  // profiel (auth-event, ook de token-verversing) wist de verse stand weer,
  // zodat het slot ook weer open kan.
  const [blockAllowedLive, setBlockAllowedLive] = useState(null);
  const [hoursAllowedLive, setHoursAllowedLive] = useState(null);
  useEffect(() => { setBlockAllowedLive(null); setHoursAllowedLive(null); setInvoicingAllowedLive(null); }, [salonProfile]);
  const canBlock = blockAllowedLive ?? (salonProfile.staff_can_block !== false);
  const canSetHours = hoursAllowedLive ?? (salonProfile.staff_can_set_hours !== false);
  // Vraagt de schakelaars op bij de database. Kan dat niet (geen netwerk,
  // of de functie bestaat nog niet), dan blijft alles zoals het was.
  const checkStaffRightsLive = async () => {
    const [blk, hrs, inv] = await Promise.all([
      supabase.rpc("staff_block_allowed", { p_owner: salonProfile.id }),
      supabase.rpc("staff_hours_allowed", { p_owner: salonProfile.id }),
      supabase.rpc("staff_invoicing_allowed", { p_owner: salonProfile.id }),
    ]);
    if (!blk.error && typeof blk.data === "boolean") setBlockAllowedLive(blk.data);
    if (!hrs.error && typeof hrs.data === "boolean") setHoursAllowedLive(hrs.data);
    if (!inv.error && typeof inv.data === "boolean") setInvoicingAllowedLive(inv.data);
  };
  const L3 = (nl, en, es) => lang === "nl" ? nl : lang === "es" ? es : en;
  const blockByOwnerText = L3("Tijd blokkeren doet de salon voor je.", "Your salon blocks time for you.", "El salón bloquea el tiempo por ti.");
  const hoursByOwnerText = L3("Je werktijden en extra werkdagen stelt de salon voor je in.", "Your salon sets your working hours and extra workdays.", "El salón fija tu horario y tus días extra.");
  const salonManagesText = L3("Dit regelt de salon. Vraag het aan de eigenaar.", "Your salon manages this. Ask the owner.", "Esto lo gestiona el salón. Pregúntaselo al propietario.");
  // Blokkade die ze zelf maakte (created_by). Staat werktijden instellen uit,
  // dan mag ze alleen die wijzigen of weghalen; die van de salon (en oude
  // rijen zonder created_by) niet, anders wordt die tijd weer boekbaar.
  const ownBlock = (b) => canSetHours || (!!b?.created_by && b.created_by === staffMember.user_id);
  // "Vandaag" en "nu" op de klok van de SALON, niet op die van het toestel:
  // een medewerker van een Bonaire-salon met de telefoon nog op NL-tijd zag na
  // 20:00 de afspraken van morgen onder "Vandaag" (audit S1-24).
  const salonToday = () => salonNow(salonProfile);
  // Betaalstand zoals staff_list_appointments hem meestuurt (pay_state) als
  // omzet verborgen is; hier uit een volledige rij (realtime, eigen insert).
  const payStateOf = (r) => {
    const price = parseFloat(r?.service_price || 0) || 0;
    const paid = paidAmountOf(r);
    if ((paid > 0 || r?.paid_at) && paid >= price - 0.005) return "paid";
    return paid > 0 ? "partial" : "open";
  };
  // Zelfde velden als de RPC wegstript als de eigenaar omzet of klantgegevens
  // voor het team uit heeft gezet. Realtime en de eigen insert leveren de
  // volle rij (RLS geeft eigen rijen), dus die gaan hier eerst doorheen.
  const stripRow = (row) => {
    if (!row || (showMoney && showContact)) return row;
    const r = { ...row };
    if (!showMoney) {
      r.pay_state = payStateOf(row);
      for (const k of ["service_price", "amount_paid", "cash_received", "discount_amount", "discount_reason", "no_show_fee", "late_cancel_fee", "tax_snapshot", "invoice_sent_amount"]) delete r[k];
      const noPrice = (list) => Array.isArray(list) ? list.map(x => { if (!x || typeof x !== "object") return x; const y = { ...x }; delete y.price; return y; }) : list;
      r.products = noPrice(r.products);
      r.service_breakdown = noPrice(r.service_breakdown);
    }
    if (!showContact) for (const k of ["client_email", "client_phone", "client_allergies"]) delete r[k];
    return r;
  };
  // Het realtime-kanaal leeft langer dan één render; via de ref gebruikt het
  // altijd de actuele schakelaars van de eigenaar.
  const stripRowRef = useRef(stripRow);
  useEffect(() => { stripRowRef.current = stripRow; });
  // Mag er een mail naar de klant? Met klantgegevens zichtbaar weten we of er
  // een adres is; staan ze uit, dan zoekt send-emails de ontvanger zelf op via
  // appointment_id en is een klant op de afspraak genoeg (audit S1-07).
  const mayMailClient = (a) => showContact ? !!String(a?.client_email || "").trim() : !!(a?.client_id || a?.client_name);
  // Sleutel van een klant die niet alleen op het e-mailadres leunt (dat stript
  // de RPC als klantgegevens uit staan): adres zoals altijd, anders klant-id,
  // anders (alleen voor de klantenlijst) de naam.
  const clientKeyOf = (a, withName = true) => {
    const mail = String(a?.client_email || "").trim().toLowerCase();
    if (mail) return `mail:${mail}`;
    if (a?.client_id) return `id:${a.client_id}`;
    const name = String(a?.client_name || "").trim().toLowerCase();
    return withName && name ? `name:${name}` : "";
  };
  // Factuurvoorvoegsel: drie gekoppelde stylisten gebruikten "INV", net als de
  // salon, en de unieke index (owner_id, invoice_number) weigerde dan het
  // nummer pas NA het mailen (audit S1-11). Leeg of gelijk aan dat van de
  // salon = een eigen voorvoegsel uit de eerste letters van haar naam.
  const salonPrefix = String(salonProfile.invoice_prefix || "INV").trim().toUpperCase();
  const derivedPrefix = (() => {
    const letters = String(staffMember.name || "").normalize("NFD").replace(/[^A-Za-z]/g, "").toUpperCase();
    const p = letters.slice(0, 3) || "TM";
    return p === salonPrefix ? `${p}2` : p;
  })();
  const effectivePrefix = (p) => {
    const v = String(p || "").trim();
    return (!v || v.toUpperCase() === salonPrefix) ? derivedPrefix : v;
  };
  const { confirmState, confirm: showConfirm, handleYes: confirmYes, handleNo: confirmNo } = useConfirm();
  const toast = useToast();
  // Mailplafond per salon bereikt (send-emails 429 mail_limit): zelfde melding
  // als in OwnerApp, hooguit één per minuut.
  const mailLimitToastRef = useRef(null);
  mailLimitToastRef.current = () => toast.show(lang === "nl" ? "Te veel e-mails in korte tijd: deze mail is niet verstuurd. Probeer het over een uur opnieuw." : lang === "es" ? "Demasiados correos en poco tiempo: este correo no se envió. Inténtalo de nuevo en una hora." : "Too many emails in a short time: this email was not sent. Try again in an hour.", "error");
  useEffect(() => {
    let last = 0;
    const onLimit = () => { if (Date.now() - last < 60000) return; last = Date.now(); mailLimitToastRef.current?.(); };
    window.addEventListener("vellu:mail-limit", onLimit);
    return () => window.removeEventListener("vellu:mail-limit", onLimit);
  }, []);

  // Weggaan uit Instellingen met iets niet opgeslagen gaat langs leaveGuardRef
  // (verderop gezet, bij saveWorkingHours); setViewRaw wisselt zonder vraag.
  const [view, setViewRaw] = useState(() => {
    const was = readStaffViewMemory().view;
    return STAFF_VIEWS.has(was) ? was : "dashboard";
  });
  const leaveGuardRef = useRef(null);
  // false = er wordt eerst iets gevraagd, het scherm wisselt (nog) niet.
  const setView = (next) => { if (leaveGuardRef.current?.(next)) return false; setViewRaw(next); return true; };
  // Scroll-nudge na iOS-toetsenbord-dismiss voor overgebleven fixed elementen;
  // de onderbalk zelf is sinds de app-shell-ombouw een flex-sibling.
  useVisualBottomLock();
  const [calDate, setCalDate] = useState(() => fmt(salonToday()));
  const [staffWeekOffset, setStaffWeekOffset] = useState(0);
  const [appointments, setAppointments] = useState([]);
  // Active salon staff (for the filter chips + naming whose appointment it is)
  // and the current chip selection. Default to self, so turning the feature on
  // doesn't change a stylist's normal view — they opt into seeing colleagues.
  const [salonStaff, setSalonStaff] = useState([]);
  const [staffFilter, setStaffFilter] = useState(staffMember.id);
  const [services, setServices] = useState([]);
  // Categorieën alleen voor het automatische dienst-icoon (serviceIconKeyOf),
  // zodat de medewerker hetzelfde icoon ziet als de eigenaar en de klant.
  const [svcCategories, setSvcCategories] = useState([]);
  // Eigen beoordelingen (reviews per medewerker, 02-12-2026): rpc
  // staff_my_reviews geeft alleen haar eigen sterren, bij een anonieme review
  // alleen de maand. Open = lijst uitgeklapt, all = meer dan de eerste 5.
  const [myReviews, setMyReviews] = useState([]);
  const [myReviewsOpen, setMyReviewsOpen] = useState(false);
  const [myReviewsAll, setMyReviewsAll] = useState(false);
  // Catalogus voor het aandeel in een gecombineerde boeking: ALLE diensten van
  // de salon (niet alleen de eigen, zoals `services`) plus de teamprijzen. Het
  // deel van de collega moet ook te prijzen zijn, anders is de boeking niet te
  // verdelen en telt de hele prijs mee — bij TTNB doet Lady de pedicure en
  // Esther de BIAB, dus geen van beiden had het deel van de ander in haar
  // eigen dienstenlijst (30-09-2026).
  const [shareCat, setShareCat] = useState({ services: [], staff: [] });
  const [myStaff, setMyStaff] = useState(staffMember);
  const [saved, setSaved] = useState(false);
  const [editingWH, setEditingWH] = useState(false);
  const [whForm, setWhForm] = useState(staffMember.working_hours || {});
  // Klantenstop per medewerker (26-11-2026): haar eigen keuze
  // (staff_members.new_clients_mode: open / salon / own). Of ze die zelf mag
  // zetten bepaalt de salon (profiles.staff_may_set_client_stop); het
  // salonprofiel van een teamlid (rpc staff_salon_profile) kent die vlag niet,
  // dus lezen we hem uit public_salons, samen met new_clients_paused (de
  // salonbrede stop gaat altijd voor). null = nog niet geladen. Lukt het lezen
  // niet, dan laten we de knoppen staan: de guard op staff_members beslist en
  // een weigering (42501) geeft een melding.
  const [clientStopCfg, setClientStopCfg] = useState(null);
  const [clientModeSaving, setClientModeSaving] = useState(false);
  const clientModeSavingRef = useRef(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase.from("public_salons").select("staff_may_set_client_stop, new_clients_paused").eq("id", salonProfile.id).maybeSingle();
        if (cancelled) return;
        if (error || !data) { setClientStopCfg({ maySet: true, salonPaused: false }); return; }
        setClientStopCfg({ maySet: data.staff_may_set_client_stop !== false, salonPaused: data.new_clients_paused === true });
      } catch {
        if (!cancelled) setClientStopCfg({ maySet: true, salonPaused: false });
      }
    })();
    return () => { cancelled = true; };
  }, [salonProfile.id]);
  const [invoiceForm, setInvoiceForm] = useState({
    address: staffMember.address || "",
    kvk_number: staffMember.kvk_number || "",
    btw_id: staffMember.btw_id || "",
    iban: staffMember.iban || "",
    iban_holder: staffMember.iban_holder || "",
    payment_link: staffMember.payment_link || "",
    invoice_prefix: effectivePrefix(staffMember.invoice_prefix),
    next_invoice_number: staffMember.next_invoice_number || 1
  });
  const [invoiceSaved, setInvoiceSaved] = useState(false);
  const [editingSvc, setEditingSvc] = useState(null);
  const [editSvcForm, setEditSvcForm] = useState({ name_nl: "", name_en: "", price: "", duration: "" });
  const [editingVar, setEditingVar] = useState(null);
  const [editVarForm, setEditVarForm] = useState({ name_nl: "", name_en: "", price: "", duration: "", description_nl: "", description_en: "" });
  const [editingExtra, setEditingExtra] = useState(null);
  const [editExtraForm, setEditExtraForm] = useState({ name_nl: "", name_en: "", price: "" });
  const [gallery, setGallery] = useState(null);
  const [showAddAppt, setShowAddAppt] = useState(false);
  // lang = taal van de KLANT (bevestiging en latere mails), standaard de
  // markttaal van de salon — niet de schermtaal van de medewerker (S1-21).
  const [addApptForm, setAddApptForm] = useState(() => ({ service_id: "", variant_id: "", date: fmt(salonToday()), time: "", client_name: "", client_email: "", client_phone: "", client_birthday: "", notify_client: true, lang: salonLangOf(salonProfile) }));
  const [addApptLoading, setAddApptLoading] = useState(false);
  const [addApptDone, setAddApptDone] = useState(false);
  // Wat de klant kreeg na + Afspraak (zie confirmStatusLine in shared.jsx).
  const [addApptConf, setAddApptConf] = useState(null);
  const [newSvc, setNewSvc] = useState({ name_nl: "", name_en: "", price: "", duration: "60" });
  const [svcError, setSvcError] = useState("");
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  const [staffSettingsTab, setStaffSettingsTab] = useState(() => {
    const was = readStaffViewMemory().settingsTab;
    return STAFF_SETTINGS_TABS.has(was) ? was : "werktijden";
  });
  // Onthoud scherm + tabblad voor na herladen (zie STAFF_VIEW_MEMORY).
  useEffect(() => {
    try { sessionStorage.setItem(STAFF_VIEW_MEMORY, JSON.stringify({ view, settingsTab: staffSettingsTab })); } catch { /* privémodus */ }
  }, [view, staffSettingsTab]);
  // Elk tabblad opent bovenaan: de inhoud wisselt binnen hetzelfde
  // scrollvak, dus zonder reset opende Klanten halverwege (audit S1-18).
  const scrollPaneRef = useRef(null);
  useEffect(() => {
    try { if (scrollPaneRef.current) scrollPaneRef.current.scrollTop = 0; window.scrollTo(0, 0); } catch { /* oude browsers */ }
  }, [view, staffSettingsTab]);
  const [calViewMode, setCalViewMode] = useState("week");
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const [invoiceFilter, setInvoiceFilter] = useState("all");
  // Facturenlijst (21-09-2026, Faisal: "do the same with the invoices"): eerst
  // 6, daarna "Toon meer" (+25), "Toon alles", "Toon minder"; uitgeklapt schuift
  // de lijst op desktop binnen een vak met een zichtbare balk, op de telefoon
  // blijft het gewone paginascroll (onder de lijst staat niets meer). Was:
  // eerst 10 en daarna in één keer alles.
  const INVOICES_FOLD = 6, INVOICES_STEP = 25;
  const [invoicesShown, setInvoicesShown] = useState(INVOICES_FOLD);
  const [expandedStaffSvc, setExpandedStaffSvc] = useState(null);
  // Client-notes keyed by lowercase email — same shape as OwnerApp's
  // salonData.client_notes so ApptCard and the new Klanten tab share a lookup.
  const [clientNotes, setClientNotes] = useState({});
  const [clientView, setClientView] = useState(null); // selected client for the Klanten detail modal
  const [clientSearch, setClientSearch] = useState("");
  // Staff blocks — rows in staff_day_overrides scoped to this staff member.
  // Whole-day blocks have null block_time_start/end; time-window blocks fill both.
  const [staffBlocks, setStaffBlocks] = useState([]);
  const [blockModalOpen, setBlockModalOpen] = useState(false);
  const [blockSaving, setBlockSaving] = useState(false);
  const [blockForm, setBlockForm] = useState(() => ({ mode: "time", from: fmt(salonToday()), to: "", time_start: "09:00", time_end: "17:00", reason: "" }));
  // When set, the block modal edits an existing time-block row (UPDATE).
  const [blockEditId, setBlockEditId] = useState(null);
  // Telefoon-agenda-abonnement (iCal-feed): eigen token per medewerker, de
  // tegenhanger van de eigenaars-feed in OwnerApp → Instellingen → Planning.
  const [calFeedBusy, setCalFeedBusy] = useState(false);
  const [calFeedCopied, setCalFeedCopied] = useState(false);
  const [calHelpOpen, setCalHelpOpen] = useState(false);
  // Own exception days (extra werkdagen) — kind='exception' rows in the same
  // table; block_time_start/end double as open/close. Each stylist manages
  // her own, so two teammates can add one for the SAME date independently.
  const [staffExceptions, setStaffExceptions] = useState([]);
  // Salonbrede rijen (staff_id leeg) en, met teamzicht, die van collega's, uit
  // de publieke view (zonder reden), alleen voor het weekrooster (30-11-2026).
  const [teamOverrides, setTeamOverrides] = useState([]);
  const [excModalOpen, setExcModalOpen] = useState(false);
  const [excSaving, setExcSaving] = useState(false);
  const [excForm, setExcForm] = useState(() => ({ date: fmt(salonToday()), open: "09:00", close: "17:00" }));
  const [copied, setCopied] = useState(false);
  const copyLink = async () => {
    const url = `${window.location.origin}/${salonProfile.slug || ""}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Non-secure contexts or old Safari — leave the toast to fill in.
      toast.show(lang === "nl" ? "Kopiëren mislukt" : lang === "es" ? "No se pudo copiar" : "Copy failed", "error");
    }
  };
  useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);

  // Load data
  //
  // Deze laadronde is bewust NIET eenmalig meer. Het staffUser-object wordt
  // door StaffEntryPage bij élk auth-event (token-refresh, opnieuw inloggen)
  // vers uit de database gehaald en als nieuwe prop doorgegeven, zónder dat dit
  // scherm opnieuw aangemaakt wordt. Zowel wie er ingelogd is als de
  // teamzichtbaarheid van de salon kan dus wijzigen terwijl de medewerker hier
  // gewoon staat te kijken. Met een lege dep-array draaide de effect dan niet
  // opnieuw: zette de eigenaar "team ziet elkaars agenda" uit, dan bleven de
  // afspraken van collega's in de lijst staan — en omdat de filterchips
  // tegelijk verdwijnen, kon de medewerker ze niet eens meer wegfilteren.
  // Andersom zag hij na het aanzetten niets van het team tot hij de pagina
  // herlaadde. Deps toevoegen is hier veilig: geen van deze waarden komt uit
  // state die deze effect zelf zet, dus een hertrigger-lus kan niet ontstaan.
  // "Mijn diensten" komt uit staff_services (staff_members heeft geen kolom
  // service_ids; die filter stond daardoor altijd op "alles", audit S1-10).
  useEffect(() => {
    // Nu de effect opnieuw kan starten, kunnen er twee laadrondes tegelijk
    // lopen. Zonder deze vlag mag een trage oude ronde de verse uitkomst
    // overschrijven — dan staat de oude lijst er alsnog, precies het probleem
    // dat we hierboven repareren.
    let cancelled = false;
    const load = async () => {
      try {
        // Load ALL salon appointments (staff RLS allows it) so combined bookings
        // where this stylist owns only a non-primary service still surface in
        // their own agenda. We filter to "mine" client-side against staff_id,
        // staff_assignments and service_breakdown.
        const [{ data: apptsAll }, { data: svcs }, { data: manual }, { data: blocks }, { data: staffRows }, { data: myLinks }, { data: svcCats }, { data: teamRows }, { data: myRevRows }] = await Promise.all([
          // Server-side gefilterd: staff_list_appointments (SECURITY DEFINER)
          // stript prijs- en contactvelden volgens de owner-toggles vóórdat
          // er iets over de lijn gaat — de UI-gating hieronder is dus geen
          // enige verdedigingslinie meer. Reshape naar { data } zodat de
          // destructuring hieronder gelijk blijft. Gepagineerd (fetchAllRows;
          // de RPC sorteert op datum, id): PostgREST geeft per keer hooguit
          // 1000 rijen en een drukke salon met teamzicht zit daar snel boven.
          fetchAllRows(() => supabase.rpc("staff_list_appointments", { p_from: windowStartFor(salonProfile) }))
            .then(r => ({ data: (r.data || []).sort((a, b) => String(b.date).localeCompare(String(a.date))), error: r.error })),
          supabase.from("services").select(STAFF_SERVICES_SELECT).eq("owner_id", salonProfile.id),
          fetchAllRows(() => supabase.from("manual_clients").select("email, notes").eq("owner_id", salonProfile.id).not("notes", "is", null).order("id")),
          supabase.from("staff_day_overrides").select("*").eq("staff_id", staffMember.id).order("date"),
          // Team roster for the filter chips — only needed when the feature is on.
          // public_staff: de rijen van collega's zelf (IBAN, adres, agendatoken)
          // zijn voor medewerkers niet meer leesbaar (audit S1-12).
          // working_hours: voor de lichte arcering buiten werktijd in de week (30-11-2026).
          seeAll ? supabase.from("public_staff").select("id, name, position, working_hours").eq("owner_id", salonProfile.id).eq("active", true).order("position") : Promise.resolve({ data: [] }),
          supabase.from("staff_services").select("service_id").eq("staff_id", staffMember.id),
          // Mislukt dit, dan gokt het icoon alleen op de dienstnaam.
          supabase.from("service_categories").select("id, name_nl, name_en, name_es").eq("owner_id", salonProfile.id).then(r => r, () => ({ data: [] })),
          // Weekrooster: salonbrede blokkades/extra dagen en die van collega's
          // (zelfde publieke view en venster als de boekingspagina, zonder
          // reden). Mislukt dit, dan alleen haar eigen rijen, zoals vroeger.
          fetchAllRows(() => supabase.from("public_staff_day_overrides").select("*").eq("owner_id", salonProfile.id)
            .or(`date.gte.${windowStartFor(salonProfile)},weekday.not.is.null`).order("id"))
            .then(r => r, () => ({ data: [] })),
          // Eigen reviews (02-12-2026). Mislukt dit, dan staan er gewoon geen
          // sterren: het dashboard mag hier nooit op stuklopen.
          supabase.rpc("staff_my_reviews").then(r => r, () => ({ data: [] })),
        ]);
        if (cancelled) return;
        const isMine = (a) => {
          if (a.staff_id === staffMember.id) return true;
          const assignments = a.staff_assignments || {};
          if (Object.values(assignments).includes(staffMember.id)) return true;
          const breakdown = Array.isArray(a.service_breakdown) ? a.service_breakdown : [];
          if (breakdown.some(p => p.staff_id === staffMember.id)) return true;
          return false;
        };
        // Keep the WHOLE salon set when the feature is on (client-side filter
        // chips scope it); otherwise only this stylist's own appointments.
        setAppointments(seeAll ? (apptsAll || []) : (apptsAll || []).filter(isMine));
        // Owner-first, then position order — matches the owner dashboard.
        setSalonStaff((staffRows || []).slice().sort((a, b) => ((b.id === staffMember.id && staffMember.user_id === salonProfile.id) - (a.id === staffMember.id && staffMember.user_id === salonProfile.id)) || ((a.position ?? 0) - (b.position ?? 0))));
        setStaffBlocks((blocks || []).filter(r => (r.kind || "block") !== "exception"));
        setStaffExceptions((blocks || []).filter(r => r.kind === "exception"));
        // Eigen rijen komen hierboven (met reden, bewerkbaar). Collega's alleen met
        // teamzicht en alleen ACTIEVE (een uitgezette stylist houdt haar rijen;
        // zonder naam zou haar blokkade als "Iedereen" in de week staan).
        const activeIds = new Set((staffRows || []).map(s => s.id));
        setTeamOverrides((teamRows || []).filter(r => r.staff_id !== staffMember.id && (!r.staff_id || (seeAll && activeIds.has(r.staff_id)))));
        const notesMap = {};
        for (const m of manual || []) {
          if (m.email && m.notes) notesMap[m.email.toLowerCase()] = m.notes;
        }
        setClientNotes(notesMap);
        // Geen koppelingen = alle diensten (zelfde regel als de boekingspagina).
        const mySvcIds = (myLinks || []).map(r => r.service_id);
        const mapped = shapeStaffServices(svcs);
        setServices(mapped.filter(s => mySvcIds.length === 0 || mySvcIds.includes(s.id)));
        setSvcCategories(svcCats || []);
        setMyReviews(Array.isArray(myRevRows) ? myRevRows : []);
        // Aandeel-catalogus: alle diensten meteen, de teamprijzen erachteraan
        // (losse vraag; mislukt die, dan rekenen we met de standaardprijzen —
        // de delen worden toch naar rato op het totaal geschaald).
        setShareCat({ services: mapped, staff: [] });
        try {
          const ids = mapped.map(s => s.id);
          if (ids.length) {
            const { data: ov } = await supabase.from("staff_service_prices").select("staff_id, service_id, variant_id, price").in("service_id", ids);
            if (cancelled) return;
            setShareCat({ services: mapped, staff: staffOverridesOf(ov) });
          }
        } catch (e) { console.error("Teamprijzen laden mislukt:", e); }
      } catch (e) {
        console.error("Staff dashboard load error:", e);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [salonProfile.id, salonProfile.country_code, staffMember.id, staffMember.user_id, seeAll]);

  // Real-time subscription for staff appointments
  // seeAll bepaalt het server-side filter van dit kanaal: de hele salon of
  // alleen de eigen afspraken. Zonder seeAll in de deps hield het kanaal na een
  // wissel van de schakelaar het oude filter vast. Wat de medewerker daarvan
  // merkte: zette de eigenaar teamzicht uit, dan bleven nieuwe afspraken van
  // collega's live binnendruppelen en belandden ze — zonder filterchips —
  // rechtstreeks in zijn agenda; zette de eigenaar het aan, dan kwam er juist
  // niets van het team binnen tot een herlaadbeurt. Toevoegen kan hier veilig:
  // seeAll komt uit de props en niet uit de appointments-state die deze effect
  // zelf bijwerkt, dus het kanaal wordt alleen heropgezet als de schakelaar
  // écht omgaat.
  //
  // Daarbij hoort wél dat de kanaalNAAM het filter meedraagt, en dat is geen
  // cosmetica. supabase.channel(naam) maakt geen nieuw kanaal als er al één met
  // die naam in de lijst staat — het geeft het bestaande terug. En
  // removeChannel() is asynchroon: het zet het oude kanaal op "leaving" en haalt
  // het pas uit die lijst als de server de afmelding bevestigt. React draait de
  // opruiming en de nieuwe effect in dezelfde tick, dus met één vaste naam kreeg
  // de tweede ronde precies dat wegvallende kanaal terug; .subscribe() slaat de
  // join dan over (die doet alleen iets vanuit status "closed"), en zodra de
  // afmelding binnenkomt wist supabase alles met die naam uit de lijst — óók het
  // "nieuwe" kanaal — waarna removeChannel de websocket sluit omdat er nul
  // kanalen over lijken. Wat de medewerker daarvan merkte: na het omzetten van
  // de teamschakelaar kwam er geen enkele live update meer binnen — geen nieuwe
  // boeking, geen annulering, niets — tot hij de pagina herlaadde. Precies het
  // euvel dat de dep hierboven moest verhelpen, alleen erger. Met een naam per
  // filter is het tweede kanaal echt nieuw en meldt het zich netjes aan.
  //
  // Omzet of klantgegevens voor het team uit: dan GEEN realtime op
  // appointments. Dat kanaal levert altijd de volle rij (prijzen, betaald
  // bedrag, e-mail, telefoon) aan het toestel; stripRow verborg ze alleen op
  // het scherm, in het netwerkverkeer stonden ze er gewoon (audit 05-10,
  // zwakke plek 1). Restrisico: de UPDATE-rechten van een medewerker leunen
  // op leesrecht op de EIGEN afspraken, dus met een zelfgebouwd verzoek zijn
  // die rijen nog te lezen. Dichtzetten vraagt dat alle wijzigingen van
  // medewerkers via RPC's lopen. In plaats daarvan elke 30 seconden de inhaalslag
  // via staff_list_appointments, die de velden op de server al weglaat. Het
  // scherm loopt hooguit een halve minuut achter; terugkeren naar de app
  // haalt meteen op (zie het inhaal-effect hieronder).
  const liveRows = showMoney && showContact;
  useEffect(() => {
    if (!staffMember.id || !salonProfile.id) return;
    if (!liveRows) {
      const iv = setInterval(() => resyncApptsRef.current?.(), 30000);
      return () => clearInterval(iv);
    }
    const channel = supabase
      .channel(`staff-appointments-${seeAll ? `all-${salonProfile.id}` : staffMember.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "appointments", filter: seeAll ? `owner_id=eq.${salonProfile.id}` : `staff_id=eq.${staffMember.id}` }, (payload) => {
        // Dit kanaal draait alleen als alles zichtbaar is (liveRows), dus
        // stripRow laat de rij hier ongemoeid; hij blijft als vangnet staan.
        const row = stripRowRef.current(payload.new);
        if (payload.eventType === "INSERT") {
          // Tijdens het omzetten van de schakelaar leeft het oude kanaal nog even
          // naast het nieuwe (de afmelding kost een netwerkrondje, en een
          // vertrekkend kanaal blijft zijn callbacks aanroepen). Een boeking die
          // precies in dat gaatje binnenkomt stond er anders twee keer in. Op id
          // ontdubbelen is goedkoper dan die race dichttimmeren.
          setAppointments(a => a.some(x => x.id === row.id) ? a : [row, ...a]);
        } else if (payload.eventType === "UPDATE") {
          setAppointments(a => a.map(x => x.id === row.id ? row : x));
        } else if (payload.eventType === "DELETE") {
          setAppointments(a => a.filter(x => x.id !== payload.old.id));
        }
      })
      // Bij (her)verbinden inhalen wat tijdens de onderbreking langskwam —
      // zie het inhaal-effect hieronder.
      .subscribe((status) => { if (status === "SUBSCRIBED") resyncApptsRef.current?.(); });
    return () => { supabase.removeChannel(channel); };
  }, [staffMember.id, salonProfile.id, seeAll, liveRows]);

  // ── Inhaalslag na afwezigheid ────────────────────────────────
  // Zelfde gat als in OwnerApp (daar uitgebreid toegelicht): het kanaal
  // hierboven is de enige route naar een al geopend scherm, en die websocket
  // valt weg zodra de telefoon in slaap gaat. Gemiste INSERTs worden niet
  // ingehaald, dus miste een medewerker een boeking tot hij herlaadde.
  useEffect(() => {
    if (!staffMember.id || !salonProfile.id) return;
    let alive = true;
    let busy = false;
    let lastSync = Date.now(); // eerste SUBSCRIBED volgt vlak op het laden
    // Wie er bij het openen ingelogd was; logt in een ander tabblad iemand
    // anders in, dan niet met diens sessie deze agenda vullen.
    let firstApptUid = null;
    sessionUserId().then(u => { if (!firstApptUid) firstApptUid = u; });
    let missedNoSession = false; // overgeslagen zonder sessie: inhalen zodra die terug is
    const isMine = (a) => {
      if (a.staff_id === staffMember.id) return true;
      if (Object.values(a.staff_assignments || {}).includes(staffMember.id)) return true;
      const breakdown = Array.isArray(a.service_breakdown) ? a.service_breakdown : [];
      return breakdown.some(p => p.staff_id === staffMember.id);
    };
    const resync = async () => {
      if (!alive || busy || document.visibilityState !== "visible") return;
      if (Date.now() - lastSync < 10000) return;
      busy = true;
      // Zonder sessie (verversen mislukt na het wakker worden) geen vraag met
      // de publieke sleutel: die gaf een lege lijst en dan liep de agenda leeg.
      const uid = await sessionUserId();
      if (!alive || !uid) { missedNoSession = true; busy = false; return; }
      if (!firstApptUid) firstApptUid = uid;
      if (uid !== firstApptUid) { busy = false; return; }
      // Zelfde RPC en venster als de hoofdlading — die stript serverzijde de
      // velden die deze medewerker niet mag zien. Ook gepagineerd.
      const { data, error } = await fetchAllRows(() => supabase.rpc("staff_list_appointments", {
        p_from: windowStartFor(salonProfile),
      }));
      busy = false;
      if (!alive || error || !data) return;
      lastSync = Date.now();
      const rows = (seeAll ? data : data.filter(isMine))
        .slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
      setAppointments(rows);
    };
    resyncApptsRef.current = resync;
    const onVisible = () => { if (document.visibilityState === "visible") resync(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", resync);
    // Sessie weer terug na een mislukte verversing (tablet die nooit de focus
    // verliest; met geld/contact in beeld is het kanaal de enige andere
    // aanleiding): inhalen wat zonder sessie is overgeslagen. Alleen dan:
    // auth-js meldt SIGNED_IN ook bij elke terugkeer naar het tabblad.
    const { data: authSub } = supabase.auth.onAuthStateChange((event) => {
      if ((event !== "TOKEN_REFRESHED" && event !== "SIGNED_IN") || !missedNoSession) return;
      missedNoSession = false;
      setTimeout(() => resync(), 0);
    });
    return () => {
      alive = false;
      resyncApptsRef.current = null;
      authSub?.subscription?.unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", resync);
    };
  }, [staffMember.id, staffMember.user_id, salonProfile.id, salonProfile.country_code, seeAll]);

  // ── Prijslijst bijwerken bij terugkeer (18-12-2026) ──────────
  // Zelfde gat als in OwnerApp (daar uitgebreid toegelicht): de diensten, de
  // categorieën en de teamprijzen worden bij het openen één keer geladen. Stond
  // deze app open terwijl de eigenaar (of wij, in de database) de prijzen
  // aanpaste, dan rekende "+ Afspraak" met de oude prijs en schreef het
  // bewaren van een dienst hier de oude prijs terug. Opnieuw ophalen bij
  // terugkeer naar het scherm (hooguit eens per 30 s), elke 10 minuten zolang
  // het scherm in beeld is, en bij het openen van "+ Afspraak". Per onderdeel
  // alleen overnemen als het echt anders is én hier intussen niet lokaal is
  // gewijzigd (nog dezelfde array als toen de vraag vertrok); niet zolang een
  // eigen schrijfactie op deze tabellen loopt of net klaar is, en niet zolang
  // een bewerkvenster van een dienst, optie of extra open én in beeld is (een
  // venster dat open bleef staan terwijl ze naar de agenda ging, hield de
  // inhaalslag anders voorgoed tegen; "+ Afspraak" opent nooit vanuit
  // Instellingen). Bleef zo'n venster buiten beeld open en veranderde precies
  // die rij, dan gaat het dicht met een melding (catalogSync.js).
  // Overgeslagen of mislukt = de volgende aanleiding probeert het opnieuw.
  const catalogNowRef = useRef(null);
  catalogNowRef.current = { services, svcCategories, shareCat };
  const catalogEditOpenRef = useRef(false);
  // Optie- en extra-vensters staan in het uitgeklapte dienstblok: alleen als
  // dat blok open is staan ze in beeld. Een venster dat zo buiten beeld is
  // blijft open met wat er getypt is, maar houdt de inhaalslag niet op;
  // veranderde juist die rij, dan gaat het dicht.
  const expandedStaffRow = expandedStaffSvc ? services.find(sv => sv.id === expandedStaffSvc) : null;
  const subEditorOnScreen = !!expandedStaffRow && (
    (!!editingVar && (expandedStaffRow.variants || []).some(v => v.id === editingVar)) ||
    (!!editingExtra && (expandedStaffRow.extras || []).some(e => e.id === editingExtra)));
  catalogEditOpenRef.current = view === "instellingen" && staffSettingsTab === "diensten" && !!(editingSvc || subEditorOnScreen);
  const catalogUiRef = useRef(null);
  catalogUiRef.current = { toast, lang, editing: { service: editingSvc, variant: editingVar, extra: editingExtra } };
  const resyncCatalogRef = useRef(null);
  useEffect(() => {
    if (!staffMember.id || !salonProfile.id) return;
    let alive = true;
    let busy = false;
    let lastSync = Date.now(); // de lijst is net geladen
    let firstUid = null; // wie er bij het openen ingelogd was
    sessionUserId().then(u => { if (!firstUid) firstUid = u; });
    let missedNoSession = false; // overgeslagen zonder sessie: inhalen zodra die terug is
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    // Een vraag die nooit antwoordt mag de inhaalslag niet voorgoed op "bezig"
    // laten staan (supabase-js heeft zelf geen time-out). AbortSignal.timeout
    // ontbreekt op oudere iPhones (iOS < 16), dan zelf afbreken.
    const timed = (q) => {
      if (typeof AbortController === "undefined") return q;
      const ac = new AbortController();
      setTimeout(() => ac.abort(), 20000);
      return q.abortSignal(ac.signal);
    };
    const holdOff = () => catalogWriteBusy() || catalogEditOpenRef.current;
    const resync = async (minGap = 30000) => {
      if (!alive || busy || document.visibilityState !== "visible") return;
      if (Date.now() - lastSync < minGap || holdOff()) return;
      busy = true;
      try {
        // Zonder sessie zou de vraag met de publieke sleutel gaan en een
        // andere (kleinere) lijst teruggeven; een andere gebruiker (ander
        // tabblad) hoort niet bij dit teamlid.
        const uid = await sessionUserId();
        if (!alive || !uid) { missedNoSession = true; return; }
        if (!firstUid) firstUid = uid;
        if (uid !== firstUid) return;
        const snap = catalogNowRef.current || {};
        const [svcRes, linkRes, catRes] = await Promise.all([
          timed(supabase.from("services").select(STAFF_SERVICES_SELECT).eq("owner_id", salonProfile.id)),
          timed(supabase.from("staff_services").select("service_id").eq("staff_id", staffMember.id)),
          timed(supabase.from("service_categories").select("id, name_nl, name_en, name_es").eq("owner_id", salonProfile.id)),
        ]);
        const ids = !svcRes.error && Array.isArray(svcRes.data) ? svcRes.data.map(s => s.id) : [];
        const ovRes = ids.length
          ? await timed(supabase.from("staff_service_prices").select("staff_id, service_id, variant_id, price").in("service_id", ids))
          : { data: [], error: null };
        if (!alive || holdOff()) return;
        const mapped = !svcRes.error && Array.isArray(svcRes.data) ? shapeStaffServices(svcRes.data, snap.shareCat?.services?.length ? snap.shareCat.services : snap.services, snap.services) : null;
        // Geen koppelingen = alle diensten (zelfde regel als de hoofdlading). Een
        // MISLUKTE vraag is iets anders dan "geen koppelingen": dan dezelfde
        // diensten als nu houden, wel met de nieuwe prijzen.
        const mySvcIds = !linkRes.error && Array.isArray(linkRes.data)
          ? linkRes.data.map(r => r.service_id)
          : null;
        const nowIds = new Set((snap.services || []).map(s => s.id));
        const mine = mapped
          ? mapped.filter(s => (mySvcIds ? (mySvcIds.length === 0 || mySvcIds.includes(s.id)) : nowIds.has(s.id)))
          : null;
        const cats = !catRes.error && Array.isArray(catRes.data) ? catRes.data : null;
        const share = mapped
          ? { services: mapped, staff: !ovRes.error && Array.isArray(ovRes.data) ? staffOverridesOf(ovRes.data) : (snap.shareCat?.staff || []) }
          : null;
        // Is de eigen lijst intussen lokaal gewijzigd (bewaarde dienst), dan
        // ook de teamprijzen-kopie niet overnemen: die kan van vóór die
        // wijziging zijn. De volgende beurt haalt hem bij.
        const svcLocalEdit = (catalogNowRef.current || {}).services !== snap.services;
        // supabase-js gooit niet bij netwerkfouten of een time-out maar geeft
        // { error }. Alleen een volledig geslaagde én overgenomen beurt telt
        // voor de 30 s-grens: mislukte de dienstenvraag, of ging een eigen
        // wijziging voor, dan moet de volgende terugkeer (of "+ Afspraak") het
        // meteen opnieuw proberen.
        if (mapped && cats && !linkRes.error && !ovRes.error && !svcLocalEdit) lastSync = Date.now();
        const svcApply = !!mine && !same(mine, snap.services || []) && !svcLocalEdit;
        // Bewerkvenster buiten beeld waarvan precies die rij elders veranderde
        // of verdween: dicht, met een melding (zie catalogSync.js).
        if (svcApply) {
          const ui = catalogUiRef.current || {};
          const hits = staleEditors(snap.services, mine, ui.editing, STAFF_EDIT_FIELDS);
          if (hits.length) {
            if (hits.some(h => h.kind === "service")) setEditingSvc(null);
            if (hits.some(h => h.kind === "variant")) setEditingVar(null);
            if (hits.some(h => h.kind === "extra")) setEditingExtra(null);
            ui.toast?.show(editClosedMessage(hits[0], ui.lang, { ownList: true }), "info");
          }
        }
        if (svcApply) setServices(prev => (prev === snap.services ? mine : prev));
        // Categorieën worden alleen op id opgezocht: een andere volgorde uit de
        // database is geen wijziging.
        const byId = list => (list || []).slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        if (cats && !same(byId(cats), byId(snap.svcCategories))) setSvcCategories(prev => (prev === snap.svcCategories ? cats : prev));
        if (share && !svcLocalEdit && !same(share, snap.shareCat || {})) setShareCat(prev => (prev === snap.shareCat ? share : prev));
      } catch {
        // Onverwachte fout: de volgende aanleiding probeert het opnieuw.
      } finally {
        busy = false;
      }
    };
    resyncCatalogRef.current = resync;
    const onVisible = () => { if (document.visibilityState === "visible") resync(); };
    const onFocus = () => resync();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    const every = setInterval(() => resync(), 10 * 60 * 1000);
    // Sessie weer terug na een mislukte verversing: de prijslijst inhalen die
    // zonder sessie is overgeslagen (de afspraken hebben een eigen luisteraar).
    // Die beurt kan van "+ Afspraak" zijn (10 s-grens): eenmalig zonder wachttijd.
    // Alleen als er zonder sessie is overgeslagen: auth-js meldt SIGNED_IN ook
    // bij elke terugkeer naar het tabblad, en TOKEN_REFRESHED bij elke verlenging.
    const { data: authSub } = supabase.auth.onAuthStateChange((event) => {
      if ((event !== "TOKEN_REFRESHED" && event !== "SIGNED_IN") || !missedNoSession) return;
      missedNoSession = false;
      setTimeout(() => resync(0), 0);
    });
    return () => {
      alive = false;
      resyncCatalogRef.current = null;
      clearInterval(every);
      authSub?.subscription?.unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
    };
  }, [staffMember.id, salonProfile.id]);

  // "+ Afspraak" open: eerst de prijslijst bijwerken (al na 10 s), precies
  // waar de prijs telt.
  useEffect(() => {
    if (showAddAppt) resyncCatalogRef.current?.(10000);
  }, [showAddAppt]);

  // Does appointment `a` involve staff member `id` (primary, assignment map or
  // any breakdown part)? Same rule the owner agenda/dashboard use.
  const involvesStaff = (a, id) => {
    if (a.staff_id === id) return true;
    if (Object.values(a.staff_assignments || {}).includes(id)) return true;
    const bd = Array.isArray(a.service_breakdown) ? a.service_breakdown : [];
    return bd.some(p => p.staff_id === id);
  };
  const isMineAppt = (a) => involvesStaff(a, staffMember.id);
  // Personal set (this stylist's own) — powers the Facturen tab + earnings,
  // which stay personal regardless of the dashboard/agenda filter.
  const myAppts = seeAll ? appointments.filter(isMineAppt) : appointments;
  // Scoped set — dashboard + agenda follow the chip (Everyone or one stylist).
  // Agenda-tak: kassa-verkopen van de salon horen niet in de agenda van een
  // medewerker. Omzet/facturen lopen via myAppts en blijven dus intact.
  const scopedAppts = (!seeAll ? appointments : (staffFilter ? appointments.filter(a => involvesStaff(a, staffFilter)) : appointments)).filter(a => !isSaleRow(a));

  // The staff filter scopes the appointment LISTS (dashboard today + agenda).
  // Earnings/analytics and the whole Facturen tab stay PERSONAL — a stylist
  // sees the team's schedule, not the team's income.
  const activeAppts = scopedAppts.filter(a => a.status !== "cancelled" && a.status !== "no_show");
  // Op tijd gesorteerd: de RPC levert op datum, de volgorde binnen een dag was willekeurig.
  // Salondatum één keer per render: salonNow bouwt een Intl-formatter, dus niet per rij.
  const todayStr = fmt(salonToday());
  const todayAppts = activeAppts.filter(a => a.date === todayStr).sort((a, b) => (a.time || "").localeCompare(b.time || ""));
  const completedAppts = myAppts.filter(a => a.status === "completed");
  // Eigen aandeel in een gecombineerde boeking (staffShareOf): doet een
  // collega een ander deel, dan telt alleen wat déze stylist deed. Zonder
  // prijzen per deel (oudere boekingen) is dat gewoon de hele prijs.
  // Met de catalogus erbij: ook oudere boekingen zonder opgeslagen deelprijs
  // krijgen haar echte aandeel (gereconstrueerd uit dienst/variant/extra's).
  const myShare = (a) => staffShareOf(a, staffMember.id, shareCat.services, shareCat.staff);
  // Voor de door de chip bepaalde set (dashboard vandaag, agenda-balk): één
  // stylist gekozen → haar aandeel; "Iedereen" → de hele prijs.
  const scopedShareId = !seeAll ? staffMember.id : staffFilter;
  // Mét de catalogus, net als myShare: anders telt een boeking zonder
  // opgeslagen deelprijzen voor de hele prijs mee (TTNB, 30-09-2026).
  const scopedPrice = (a) => scopedShareId ? staffShareOf(a, scopedShareId, shareCat.services, shareCat.staff) : parseFloat(a.service_price || 0);
  const totalEarnings = completedAppts.reduce((s, a) => s + myShare(a), 0);
  const calAppts = scopedAppts.filter(a => a.status !== "cancelled" && a.date === calDate);
  // Hele bedragen op de tegels en grafieken, maar wel via fmtAmt (duizendtallen-
  // punt, zelfde symbool als overal): "€1.234" i.p.v. "€1234" (audit S1-17).
  const fmtWhole = (n) => fmtPrice(cur, Math.round(Number(n) || 0));
  // Pijltjes als inline SVG: tekens als ↑ ↓ → ▲ ▼ ↻ tekent iOS als emoji (S1-20).
  const glyph = (kind, size = 10) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.1em", flexShrink: 0 }}>
      {kind === "up" ? (<><line x1="12" y1="19" x2="12" y2="5" /><polyline points="5 12 12 5 19 12" /></>)
        : kind === "down" ? (<><line x1="12" y1="5" x2="12" y2="19" /><polyline points="19 12 12 19 5 12" /></>)
        : kind === "right" ? (<><line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" /></>)
        : kind === "chevUp" ? <polyline points="6 15 12 9 18 15" />
        : kind === "chevDown" ? <polyline points="6 9 12 15 18 9" />
        : (<><polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" /></>)}
    </svg>
  );
  // Betaalstand van een kaart. Met omzet verborgen stript de RPC de bedragen
  // en stuurt hij pay_state mee; anders rekenen we het zoals altijd uit.
  const isFullyPaid = (a) => showMoney ? (paidAmountOf(a) > 0 && outstandingOf(a) <= 0.005) : a.pay_state === "paid";
  const isPartlyPaid = (a) => showMoney ? (paidAmountOf(a) > 0 && outstandingOf(a) > 0.005) : a.pay_state === "partial";
  // Haar teamprijs (staff_service_prices) voor een dienst/variant, anders de
  // catalogusprijs — zelfde regel als de boekingspagina (staffPriceFor).
  const myPriceOf = (svc, variant) => {
    const ov = (shareCat.staff.find(s => s.id === staffMember.id)?.price_overrides || [])
      .find(o => o.service_id === svc?.id && (o.variant_id || null) === (variant?.id || null));
    const p = ov ? parseFloat(ov.price) : NaN;
    return Number.isFinite(p) ? p : (parseFloat(variant ? variant.price : svc?.price) || 0);
  };
  const svcNameOf = (s) => lang === "nl" ? (s?.name_nl || s?.name || "") : lang === "es" ? (s?.name_es || s?.name_en || s?.name_nl || s?.name || "") : (s?.name_en || s?.name_nl || s?.name || "");

  // Everyone/<stylist> chips — only when the owner enabled team visibility and
  // there's more than one active stylist. Shared by the dashboard + agenda.
  const staffChips = seeAll && salonStaff.length > 1 ? (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
      <div onClick={() => setStaffFilter(null)} style={{
        padding: "6px 14px", borderRadius: 8, cursor: "pointer", fontSize: 10, fontWeight: 600,
        letterSpacing: "0.06em", textTransform: "uppercase", transition: "all 0.2s",
        background: !staffFilter ? accent : "transparent",
        color: !staffFilter ? c.btnOnDark : c.textSub,
        border: `1px solid ${!staffFilter ? accent : c.inputBorder}`, boxShadow: !staffFilter ? selRing(accent, c.bg) : "none",
      }}>{lang === "nl" ? "Iedereen" : lang === "es" ? "Todos" : "Everyone"}</div>
      {salonStaff.map(m => (
        <div key={m.id} onClick={() => setStaffFilter(staffFilter === m.id ? null : m.id)} style={{
          padding: "6px 14px", borderRadius: 8, cursor: "pointer", fontSize: 10, fontWeight: 600,
          letterSpacing: "0.06em", textTransform: "uppercase", transition: "all 0.2s",
          background: staffFilter === m.id ? accent : "transparent",
          color: staffFilter === m.id ? c.btnOnDark : c.textSub,
          border: `1px solid ${staffFilter === m.id ? accent : c.inputBorder}`, boxShadow: staffFilter === m.id ? selRing(accent, c.bg) : "none",
        }}>{m.id === staffMember.id ? (lang === "nl" ? "Ik" : lang === "es" ? "Yo" : "Me") : m.name}</div>
      ))}
    </div>
  ) : null;
  const days = getDays();

  const [processingApptId, setProcessingApptId] = useState(null);
  // Afspraak-id waarvoor de "Hoe is er betaald?"-kiezer openstaat (Voltooid).
  const [completeFor, setCompleteFor] = useState(null);
  // Notities per bezoek (16-09): welke kaart wordt bewerkt + welke tab open staat.
  const [adviceEdit, setAdviceEdit] = useState(null); // { id, text }
  const [noteTab, setNoteTab] = useState({}); // afspraak-id → "note" | "prev"
  const payMethodLabel = (pm) => ({
    nl: { pin: "Pin", cash: "Contant", transfer: "Overschrijving", online: "Betaalverzoek", account: "Op rekening", prepay: "Vooruitbetaling", prepaid: "Vooruitbetaald" },
    en: { pin: "Card", cash: "Cash", transfer: "Bank transfer", online: "Payment request", account: "On account", prepay: "Prepayment", prepaid: "Paid in advance" },
    es: { pin: "Tarjeta", cash: "Efectivo", transfer: "Transferencia", online: "Solicitud de pago", account: "A cuenta", prepay: "Pago por adelantado", prepaid: "Pagado por adelantado" },
  }[lang === "es" ? "es" : lang === "en" ? "en" : "nl"][pm] || "");
  // Statuslabel op de kaarten; "Wacht op betaling" = reservering met vooruitbetaling.
  const statusLabelOf = (s) => s === "confirmed" ? (lang === "nl" ? "Bevestigd" : lang === "es" ? "Confirmada" : "Confirmed")
    : s === "completed" ? (lang === "nl" ? "Voltooid" : lang === "es" ? "Hecho" : "Done")
    : s === "cancelled" ? (lang === "nl" ? "Geannuleerd" : lang === "es" ? "Cancelada" : "Cancelled")
    : s === "no_show" ? "No-show"
    : s === "pending_payment" ? (lang === "nl" ? "Wacht op betaling" : lang === "es" ? "Pendiente de pago" : "Awaiting payment")
    : s;
  const fmtDueShort = (iso) => {
    try { return new Date(iso).toLocaleString(dateLocale(lang), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: tzFor(salonProfile) }); }
    catch { return String(iso || ""); }
  };
  // Alle wijzigingen aan afspraken lopen via de server (staff_update_appointment
  // en de andere staff_-functies). Die controleren of deze medewerker de
  // afspraak mag behandelen, laten alleen bepaalde velden toe (bedragen alleen
  // met zichtbare omzet) en geven de afspraak terug zoals zij hem mag zien:
  // dezelfde regels als staff_list_appointments. Rechtstreeks schrijven in
  // appointments kan een medewerker niet meer; daarvoor moest ze haar eigen
  // afspraken ook rechtstreeks kunnen lezen, prijzen inbegrepen.
  const staffUpdate = async (id, patch) => {
    const { data, error } = await supabase.rpc("staff_update_appointment", { p_id: id, p_patch: patch });
    if (error || !data) return { row: null, error: error || { message: "no_row" } };
    return { row: data, error: null };
  };
  // Voltooien mét betaalwijze (zelfde als de eigenaars-app): cash/pin/
  // overschrijving = nu betaald; method null = later via factuur.
  const markComplete = async (id, method = null) => {
    if (processingApptId) return;
    setProcessingApptId(id);
    try {
      // Altijd via staff_complete_appointment: de database zet amount_paid op
      // de echte prijs (nooit client-side een bedrag, audit S1-06), zet
      // "on-arrival" bij "later / factuur" op null, boekt bij een deels
      // vooruitbetaalde afspraak alleen het restant als client_payments-rij,
      // en laat een al volledig betaalde afspraak haar betaalwijze houden.
      const { data: res, error } = await supabase.rpc("staff_complete_appointment", { p_id: id, p_method: method });
      if (error || !res) { toast.show(lang === "nl" ? "Fout bij voltooien" : lang === "es" ? "Error al completar" : "Error completing", "error"); return; }
      const patch = res;
      setAppointments(a => a.map(x => x.id === id ? {...x, ...patch} : x));
      setCompleteFor(null);
      toast.show((lang === "nl" ? "Afspraak voltooid" : lang === "es" ? "Cita completada" : "Appointment completed") + (method ? ` · ${payMethodLabel(method)}` : ""));
      // Stempelkaart (zie OwnerApp.markComplete): de trigger maakte misschien
      // net een code; loyalty-notify mailt hem, pusht de eigenaar en zegt voor wie.
      if (salonProfile.loyalty_enabled) {
        const appt = appointments.find(x => x.id === id);
        const mail = String(appt?.client_email || "").trim().toLowerCase();
        supabase.functions.invoke("loyalty-notify", { body: { client_email: mail || null } }).then(({ data }) => {
          const hit = (data?.sent || []).find(s => String(s.client_email || "").toLowerCase() === mail);
          if (hit) toast.show(lang === "nl"
            ? `Stempelkaart${hit.staff_name ? ` bij ${hit.staff_name}` : ""} vol: ${hit.client_name || "Klant"} krijgt ${hit.pct}% korting — code is gemaild`
            : lang === "es"
              ? `Tarjeta${hit.staff_name ? ` con ${hit.staff_name}` : ""} completa: ${hit.client_name || "Cliente"} recibe ${hit.pct}% de descuento — código enviado`
              : `Loyalty card${hit.staff_name ? ` with ${hit.staff_name}` : ""} full: ${hit.client_name || "Client"} gets ${hit.pct}% off — code emailed`);
        }).catch(e => console.error("loyalty-notify:", e));
      }
    } finally { setProcessingApptId(null); }
  };
  // Vooruitbetalen: geld binnen → bevestigde afspraak + bevestigingsmail naar
  // de klant ("Vooruitbetaald"). Claim op status, zodat een intussen vervallen
  // of geannuleerde reservering niet stilletjes weer tot leven komt.
  const markPrepaid = async (a) => {
    if (processingApptId) return;
    setProcessingApptId(a.id);
    try {
      // Eerste betaling: reservering → bevestigd. Restbetaling (behandeling werd
      // duurder na de vooruitbetaling): alleen het bedrag bijwerken.
      const first = a.status === "pending_payment";
      // Altijd via de database: die zet amount_paid op de echte prijs (met
      // verborgen omzet kent deze app die niet, audit S1-06) en claimt op de
      // status, zodat een vervallen of geannuleerde reservering niet stilletjes
      // terugkomt (dan een fout en "ververs de pagina").
      const { data: patch, error } = await supabase.rpc("staff_mark_prepaid", { p_id: a.id });
      if (error || !patch) {
        toast.show(lang === "nl" ? "Kon de betaling niet vastleggen; ververs de pagina" : lang === "es" ? "No se pudo registrar el pago; recarga la página" : "Could not record the payment; refresh the page", "error");
        return;
      }
      setAppointments(list => list.map(x => x.id === a.id ? { ...x, ...patch } : x));
      toast.show(first
        ? (lang === "nl" ? "Betaling vastgelegd, afspraak bevestigd" : lang === "es" ? "Pago registrado, cita confirmada" : "Payment recorded, appointment confirmed")
        : (lang === "nl" ? "Restbetaling vastgelegd, alles is betaald" : lang === "es" ? "Pago restante registrado, todo pagado" : "Remaining payment recorded, fully paid"));
      // Geen client_email-poort meer: staan klantgegevens uit, dan stript de
      // RPC het adres en zoekt send-emails de ontvanger op via appointment_id.
      if (first && patch.status === "confirmed" && mayMailClient(a)) {
        // Annuleerlink: zoekt send-emails zelf op (05-12-2026). Annuleertokens
        // zijn alleen nog voor de eigenaar leesbaar; met een token gaf
        // cancel-appointment prijs en e-mailadres van de klant terug.
        sendEmails("booking_confirmation", {
          appointment_id: a.id,
          client_name: a.client_name, client_email: a.client_email || "", client_phone: a.client_phone || null,
          service_name: a.service_name, date: a.date, time: (a.time || "").slice(0, 5),
          // Omzet verborgen: deze app kent de prijs dan niet (de RPC stript hem)
          // en stuurt geen price mee. send-emails vult hem (nog) NIET uit de
          // afspraakrij, dus de mail toont dan Totaal 0; dat moet server-side
          // (send-emails, user-JWT-tak: service_price uit de rij als b.price ontbreekt).
          payment: "prepaid", ...(showMoney ? { price: a.service_price } : {}),
          salon_name: salonProfile.business_name, owner_email: null, salon_email: salonProfile.salon_email || "",
          salon_accent: salonProfile.accent_color || "", salon_logo: salonProfile.logo_url || "",
          lang: a.lang || salonLangOf(salonProfile), currency: cur,
          cancel_url: null, cancel_deadline_hours: salonProfile.cancel_deadline_hours ?? 0,
        }).catch(e => console.error("bevestiging na vooruitbetaling:", e));
      }
    } finally { setProcessingApptId(null); }
  };
  // Prijs aanpassen op een eigen afspraak (andere behandeling in de salon).
  // Zelfde afhandeling als Bewerk in de eigenaars-app: bij een vooruitbetaling
  // krijgt de klant alleen het verschil als betaalverzoek (appointment_updated,
  // betaalgegevens van de medewerker zelf of anders van de salon).
  const [priceFor, setPriceFor] = useState(null);
  const [priceInput, setPriceInput] = useState("");
  const savePrice = async (a) => {
    // Prijs bewerken bestaat alleen met zichtbare omzet (de knop is er anders niet).
    if (processingApptId || !showMoney) return;
    // Leeg of onleesbaar = weigeren. Was parseFloat("") || 0: een leeg veld
    // (of een komma-bedrag dat type=number als "" teruggeeft) zette de prijs op
    // 0 en mailde de klant "prijs gewijzigd naar €0,00" (audit S1-13). Een 0
    // die bewust is ingetypt mag wel.
    const raw = String(priceInput ?? "").trim().replace(",", ".");
    const parsed = raw === "" ? NaN : Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) { toast.show(lang === "nl" ? "Ongeldige prijs" : lang === "es" ? "Precio no válido" : "Invalid price", "error"); return; }
    const newPrice = Math.round(parsed * 100) / 100;
    const oldPrice = parseFloat(a.service_price || 0) || 0;
    if (Math.abs(newPrice - oldPrice) < 0.005) { setPriceFor(null); return; }
    setProcessingApptId(a.id);
    try {
      const { row, error } = await staffUpdate(a.id, { service_price: newPrice, ...paymentPatchForPrice(a, newPrice) });
      if (error) { toast.show(lang === "nl" ? "Opslaan mislukt" : lang === "es" ? "Error al guardar" : "Save failed", "error"); return; }
      setAppointments(list => list.map(x => x.id === a.id ? { ...x, ...row } : x));
      setPriceFor(null);
      toast.show(lang === "nl" ? `Prijs aangepast naar ${fmtAmt(cur, newPrice)}` : lang === "es" ? `Precio ajustado a ${fmtAmt(cur, newPrice)}` : `Price changed to ${fmtAmt(cur, newPrice)}`);
      if (mayMailClient(a) && a.status !== "cancelled" && a.status !== "no_show") {
        // Annuleerlink (zonder link geen agendaknoppen in de mail): zoekt
        // send-emails zelf op als het token nog open is (05-12-2026).
        sendEmails("appointment_updated", {
          appointment_id: a.id,
          client_name: a.client_name, client_email: a.client_email || "", client_phone: a.client_phone || null,
          service_name: a.service_name, date: a.date, time: (a.time || "").slice(0, 5),
          price: newPrice, old_price: oldPrice,
          salon_name: salonProfile.business_name, salon_accent: salonProfile.accent_color || "", salon_logo: salonProfile.logo_url || "",
          salon_slug: salonProfile.slug || "", salon_email: salonProfile.salon_email || "", owner_id: salonProfile.id,
          currency: cur, lang: a.lang || salonLangOf(salonProfile),
          amount_paid: paidAmountOf(a),
          payment_link: invoiceForm.payment_link || salonProfile.payment_link || "",
          salon_iban: invoiceForm.iban || salonProfile.iban || "",
          iban_holder: invoiceForm.iban_holder || salonProfile.iban_holder || salonProfile.business_name || "",
          payment_ref: `${salonProfile.business_name} ${a.date} ${(a.time || "").slice(0, 5)}`.slice(0, 100),
          cancel_url: null,
        }).catch(e => console.error("appointment_updated:", e));
      }
    } finally { setProcessingApptId(null); }
  };
  // Te veel betaald (prijs omlaag na een vooruitbetaling) en teruggestort:
  // vastleggen (niets meer open) + bevestigingsmail. Zie OwnerApp.recordRefund.
  const recordRefund = async (a) => {
    // Met omzet verborgen kent deze app geen bedragen; dan schreef dit
    // amount_paid = 0 en mailde het een valse terugbetaling (audit S1-06).
    if (processingApptId || !showMoney) return;
    const price = parseFloat(a.service_price || 0) || 0;
    const refund = Math.round((paidAmountOf(a) - price) * 100) / 100;
    if (refund <= 0) return;
    const msg = lang === "nl"
      ? `Terugbetaling van ${fmtAmt(cur, refund)} aan ${a.client_name} vastleggen? De klant krijgt een bevestiging per e-mail.`
      : lang === "es"
      ? `¿Registrar la devolución de ${fmtAmt(cur, refund)} a ${a.client_name}? El cliente recibe una confirmación por correo.`
      : `Record the refund of ${fmtAmt(cur, refund)} to ${a.client_name}? The client gets a confirmation by email.`;
    // Neutrale knop: de standaard is de rode "Verwijderen" en dat klopt hier niet.
    if (!(await showConfirm(msg, { tone: "primary", confirmText: lang === "nl" ? "Terugbetaald" : lang === "es" ? "Devuelto" : "Refunded" }))) return;
    setProcessingApptId(a.id);
    try {
      const paidBefore = paidAmountOf(a);
      const { row, error } = await staffUpdate(a.id, { amount_paid: price, paid_at: a.paid_at || new Date().toISOString() });
      if (error) { toast.show(lang === "nl" ? "Kon de terugbetaling niet vastleggen" : lang === "es" ? "No se pudo registrar la devolución" : "Could not record the refund", "error"); return; }
      setAppointments(list => list.map(x => x.id === a.id ? { ...x, ...row } : x));
      toast.show(lang === "nl" ? `Terugbetaling van ${fmtAmt(cur, refund)} vastgelegd` : lang === "es" ? `Devolución de ${fmtAmt(cur, refund)} registrada` : `Refund of ${fmtAmt(cur, refund)} recorded`);
      if (mayMailClient(a)) {
        sendEmails("refund_sent", {
          appointment_id: a.id,
          client_name: a.client_name, client_email: a.client_email || "",
          service_name: a.service_name, date: a.date, time: (a.time || "").slice(0, 5),
          price, amount_paid: paidBefore, refund,
          salon_name: salonProfile.business_name, salon_email: salonProfile.salon_email || "",
          salon_accent: salonProfile.accent_color || "", salon_logo: salonProfile.logo_url || "",
          lang: a.lang || salonLangOf(salonProfile), currency: cur,
        }).catch(e => console.error("refund_sent:", e));
      }
    } finally { setProcessingApptId(null); }
  };
  // Notitie voor de volgende keer (appointments.visit_advice) en, bij het
  // volgende bezoek, of de klant het gedaan heeft (advice_followed op de VORIGE rij).
  const saveAdvice = async (id, text) => {
    const clean = String(text || "").trim().slice(0, 600) || null;
    const { error } = await staffUpdate(id, { visit_advice: clean });
    if (error) { toast.show(lang === "nl" ? "Opslaan mislukt" : lang === "es" ? "Error al guardar" : "Save failed", "error"); return; }
    setAppointments(list => list.map(x => x.id === id ? { ...x, visit_advice: clean } : x));
    setAdviceEdit(null);
    toast.show(clean ? (lang === "nl" ? "Notitie opgeslagen" : lang === "es" ? "Nota guardada" : "Note saved") : (lang === "nl" ? "Notitie verwijderd" : lang === "es" ? "Nota eliminada" : "Note removed"));
  };
  const setAdviceFollowed = async (id, val) => {
    const { error } = await staffUpdate(id, { advice_followed: val });
    if (error) { toast.show(lang === "nl" ? "Opslaan mislukt" : lang === "es" ? "Error al guardar" : "Save failed", "error"); return; }
    setAppointments(list => list.map(x => x.id === id ? { ...x, advice_followed: val } : x));
  };
  // No-show kan pas vanaf de starttijd (klok van de salon), zoals in de
  // eigenaars-app. Begin = de hele boeking (_baseTime bij een deelblok).
  const noShowOpenOf = (a) => {
    const now = salonNow(salonProfile);
    const today = fmt(now);
    const clock = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const start = String(a?._baseTime || a?.time || "").slice(0, 5);
    return !!a && (a.date < today || (a.date === today && start <= clock));
  };
  const markNoShow = async (id) => {
    if (processingApptId) return;
    const cur0 = appointments.find(x => x.id === id);
    if (!cur0) return;
    // Sinds de vergoedingsmail (03-12-2026) kan één mis-tik een mail naar de
    // klant sturen: eerst de starttijd, dan bevestigen (zelfde als de eigenaar).
    if (!noShowOpenOf(cur0)) {
      toast.show(L3("No-show kan pas vanaf de starttijd", "No-show is available from the start time", "La ausencia se puede marcar desde la hora de inicio"), "info");
      return;
    }
    const who = cur0.client_name || L3("deze klant", "this client", "este cliente");
    // Bedrag bekend? Dan alleen als er na een vooruitbetaling nog iets openstaat.
    // Zonder zicht op bedragen: pay_state "paid" = niets meer te betalen (pct <= 100).
    const p0 = parseFloat(cur0.service_price) || 0, pct0 = Number(salonProfile.no_show_fee_pct) || 0;
    const feeDue0 = showMoney ? (p0 > 0 && Math.round(p0 * pct0) / 100 - paidAmountOf(cur0) > 0.005) : cur0.pay_state !== "paid";
    const mailNote = salonProfile.fee_email_enabled && salonProfile.no_show_fee_enabled && pct0 > 0 && mayMailClient(cur0) && feeDue0
      ? L3(" De klant krijgt een mail over de no-show-vergoeding.", " The client will get an email about the no-show fee.", " El cliente recibirá un correo sobre el cargo por ausencia.")
      : "";
    const vraag = L3(
      `${who} markeren als niet verschenen (no-show)? Dit telt mee voor de no-show-teller van deze klant en kan niet ongedaan worden gemaakt.`,
      `Mark ${who} as a no-show? This counts toward this client's no-show total and can't be undone.`,
      `¿Marcar a ${who} como ausente (no-show)? Cuenta para el total de ausencias de este cliente y no se puede deshacer.`) + mailNote;
    if (!(await showConfirm(vraag, { tone: "primary", confirmText: "No-show" }))) return;
    setProcessingApptId(id);
    try {
      // Alleen de status wordt gezet: het ophogen van de no-show-teller van de
      // klant gebeurt server-side via een database-trigger op statuswissel naar
      // no_show. Client-side meetellen zou dubbel tellen — en zou de teller
      // missen zodra de status ergens anders (eigenaar, edge-functie) wijzigt.
      // De server geeft de rij ná de triggers terug, mét het vastgelegde
      // no_show_fee (no-show-vergoeding), anders stond het pas na herladen op de kaart.
      const { row: fresh, error } = await staffUpdate(id, { status: "no_show" });
      if (error) { toast.show(lang === "nl" ? "Fout bij markeren" : lang === "es" ? "Error al marcar como no presentado" : "Error marking no-show", "error"); return; }
      // Omzet verborgen: ook de vergoeding is een bedrag (de server laat hem dan weg).
      const noShowFee = showMoney ? (fresh?.no_show_fee ?? null) : null;
      setAppointments(a => a.map(x => x.id === id ? {...x, status: "no_show", no_show_fee: noShowFee} : x));
      // Mail over de vergoeding (03-12-2026): de server beslist of er iets te
      // betalen is; zonder vergoeding antwoordt hij no_fee_due en gebeurt er niets.
      if (salonProfile.fee_email_enabled) {
        const appt = appointments.find(x => x.id === id);
        if (appt) await staffSendFeeEmail(appt);
      }
    } finally { setProcessingApptId(null); }
  };
  // Mail aan de klant over de no-show- of late-annuleringsvergoeding. Alles
  // (bedrag, adres, rekening) bepaalt de server; hooguit één keer per afspraak.
  const staffSendFeeEmail = async (a, { quiet = false } = {}) => {
    const res = await sendEmails("fee_request", { appointment_id: a.id, lang: a.lang || salonLangOf(salonProfile) });
    if (res?.success) {
      setAppointments(list => list.map(x => x.id === a.id ? { ...x, fee_email_sent_at: new Date().toISOString() } : x));
      if (!quiet) toast.show(L3(`Betaalverzoek gemaild naar ${a.client_name}`, `Payment request emailed to ${a.client_name}`, `Solicitud de pago enviada por correo a ${a.client_name}`));
      return true;
    }
    // Code uit het antwoord (error.context is de ruwe Response). already_sent =
    // iemand anders was net eerder: de klant heeft de mail, dus geslaagd.
    const code = await emailErrorCodeOf(res);
    if (code === "already_sent") {
      setAppointments(list => list.map(x => x.id === a.id ? { ...x, fee_email_sent_at: x.fee_email_sent_at || new Date().toISOString() } : x));
      return true;
    }
    // no_fee_due / no_client_email / fee_email_off zijn geen fouten om te melden.
    if (!/^(no_fee_due|no_client_email|fee_email_off)$/.test(code)) console.error("fee_request mail mislukt:", code || res?.error);
    return false;
  };
  // Werktijden zoals ze nu in de database staan. Zet de eigenaar ze (Team >
  // Bewerk), dan kende deze tab ze nog niet: bij het openen van het tabblad
  // Werktijden lezen we haar eigen rij opnieuw.
  // force: ook een formulier met niet-opgeslagen wijzigingen vervangen (alleen
  // als ze haar werktijden niet meer mag instellen; dan telt dat formulier niet).
  const refreshMyHours = async (force = false) => {
    const before = JSON.stringify(myStaff.working_hours || {});
    const { data } = await supabase.from("staff_members").select("working_hours").eq("id", staffMember.id).maybeSingle();
    if (data && data.working_hours) {
      setMyStaff(s => ({ ...s, working_hours: data.working_hours }));
      // Begon ze intussen iets aan te passen, dan laten we dat staan.
      setWhForm(cur => force || JSON.stringify(cur || {}) === before ? data.working_hours : cur);
    }
  };
  const saveWorkingHours = async () => {
    if (!canSetHours) { toast.show(salonManagesText, "error"); return; }
    const { error } = await supabase.from("staff_members").update({ working_hours: whForm }).eq("id", staffMember.id).eq("owner_id", salonProfile.id);
    if (error && error.code === "42501") {
      // Alleen werktijden gaan mee, dus 42501 = de salon stelt ze in.
      setHoursAllowedLive(false);
      toast.show(salonManagesText, "error");
      refreshMyHours(true);
      return;
    }
    if (error) { toast.show(lang === "nl" ? "Opslaan mislukt" : lang === "es" ? "Error al guardar" : "Save failed", "error"); return; }
    setMyStaff(s => ({...s, working_hours: whForm}));
    setSaved(true); setTimeout(() => setSaved(false), 2000);
    return true;
  };
  // Facturatie > Opslaan (sinds 06-12-2026 een eigen functie, zodat ook de
  // vraag "Wijzigingen opslaan?" hem kan gebruiken). true = opgeslagen.
  const saveInvoiceDetails = async () => {
    // Zonder next_invoice_number: die teller hoogt alleen de RPC op.
    // Uit de (mogelijk verouderde) formulierkopie zette hij de reeks
    // na verzendingen op een ander toestel terug (audit S1-11).
    const fields = {
      address: invoiceForm.address || null, kvk_number: invoiceForm.kvk_number || null,
      btw_id: invoiceForm.btw_id || null, iban: invoiceForm.iban || null,
      iban_holder: invoiceForm.iban_holder || null, payment_link: invoiceForm.payment_link || null,
      invoice_prefix: effectivePrefix(invoiceForm.invoice_prefix),
    };
    const { error } = await supabase.from("staff_members").update(fields).eq("id", staffMember.id).eq("owner_id", salonProfile.id);
    // 42501: factureren staat intussen uit; de verse stand haalt dit tabblad weg.
    if (error?.code === "42501") { toast.show(salonManagesText, "error"); checkStaffRightsLive(); return; }
    if (error) { toast.show(lang === "nl" ? "Opslaan mislukt" : lang === "es" ? "Error al guardar" : "Save failed", "error"); return; }
    setMyStaff(s => ({ ...s, ...fields }));
    setInvoiceForm(f => ({ ...f, invoice_prefix: fields.invoice_prefix }));
    setInvoiceSaved(true); setTimeout(() => setInvoiceSaved(false), 2000);
    return true;
  };

  // ─── Niet-opgeslagen instellingen (06-12-2026, zoals bij de eigenaar) ───
  // Werktijden en Facturatie hebben een eigen Opslaan-knop. De opgeslagen stand
  // is myStaff (bijgewerkt na elk Opslaan); wijkt het formulier daarvan af, dan
  // vraagt "Wijzigingen opslaan?" bij weggaan. We vergelijken wat ze ZIET: een
  // dag zonder gegevens staat in het formulier aan, 09:00-17:30. Nieuwe klanten
  // en Diensten slaan direct op en tellen niet mee.
  const hoursViewOf = (wh) => [0, 1, 2, 3, 4, 5, 6].map(day => {
    const d = (wh || {})[day];
    return d && d.closed ? "-" : `${d?.open || "09:00"}-${d?.close || "17:30"}${d?.break_start && d?.break_end ? ` ${d.break_start}-${d.break_end}` : ""}`;
  }).join("|");
  const INVOICE_TEXT_KEYS = ["address", "kvk_number", "btw_id", "iban", "iban_holder", "payment_link"];
  const invoiceViewOf = (f) => [...INVOICE_TEXT_KEYS.map(k => String(f[k] || "")), effectivePrefix(f.invoice_prefix)].join("\n");
  const inStaffSettings = view === "instellingen";
  const staffDirtyTabs = !inStaffSettings ? [] : [
    // Stelt de salon haar werktijden in, dan valt er niets op te slaan.
    ...(canSetHours && hoursViewOf(whForm) !== hoursViewOf(myStaff.working_hours) ? ["werktijden"] : []),
    ...(canInvoice && invoiceViewOf(invoiceForm) !== invoiceViewOf(myStaff) ? ["facturatie"] : []),
  ];
  const staffSettingsDirty = staffDirtyTabs.length > 0;
  // Pagina sluiten of herladen met iets niet opgeslagen: de vraag van de browser.
  const allowUnloadRef = useRef(false);
  useEffect(() => { if (inStaffSettings) allowUnloadRef.current = false; }, [inStaffSettings]);
  useEffect(() => {
    if (!staffSettingsDirty) return;
    const onUnload = (e) => { if (allowUnloadRef.current) return; e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [staffSettingsDirty]);
  // { target: een view of "__logout" } zolang "Wijzigingen opslaan?" openstaat.
  const [leaveAsk, setLeaveAsk] = useState(null);
  const [leaveSaving, setLeaveSaving] = useState(false);
  useEffect(() => {
    if (!leaveAsk) return;
    const onKey = (e) => { if (e.key === "Escape" && !leaveSaving) setLeaveAsk(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [leaveAsk, leaveSaving]);
  leaveGuardRef.current = (next) => {
    if (!inStaffSettings || typeof next !== "string" || next === "instellingen" || !staffSettingsDirty) return false;
    setLeaveAsk({ target: next });
    return true;
  };
  const logoutGuarded = () => {
    if (staffSettingsDirty) { setLeaveAsk({ target: "__logout" }); return; }
    onLogout();
  };
  // Terugpijl van de browser: vorige scherm of tabblad, zie tabHistory.js.
  const leaveApp = useTabHistory({
    app: "staff",
    place: placeOf(view, view === "instellingen" ? staffSettingsTab : ""),
    allowed: (v, tab) => STAFF_VIEWS.has(v) && (canInvoice || (v !== "facturen" && tab !== "facturatie")) && (canEditServices || tab !== "diensten"),
    go: (v, tab) => {
      if (v === "instellingen" && STAFF_SETTINGS_TABS.has(tab)) setStaffSettingsTab(tab);
      return setView(v);
    },
    asking: !!leaveAsk,
    leaving: () => { if (staffSettingsDirty) setLeaveAsk({ target: "__back" }); return !staffSettingsDirty; },
  });
  const finishLeave = (target) => {
    setLeaveAsk(null);
    if (target === "__logout") { allowUnloadRef.current = true; onLogout(); return; }
    if (target === "__back") { leaveApp(); return; }
    setViewRaw(target);
  };
  // Niet opslaan: terug naar de opgeslagen stand (het volgnummer blijft).
  const revertStaffSettings = () => {
    setWhForm(myStaff.working_hours || {});
    setInvoiceForm(f => ({ ...f, ...Object.fromEntries(INVOICE_TEXT_KEYS.map(k => [k, myStaff[k] || ""])), invoice_prefix: effectivePrefix(myStaff.invoice_prefix) }));
  };
  // Opslaan vanuit de vraag: elk gewijzigd tabblad met zijn eigen Opslaan.
  // Mislukt er een, dan blijft ze op dat tabblad; de melding zegt waarom.
  const saveStaffSettings = async () => {
    for (const tab of staffDirtyTabs) {
      const ok = tab === "werktijden" ? await saveWorkingHours() : await saveInvoiceDetails();
      if (!ok) { setStaffSettingsTab(tab); return false; }
    }
    return true;
  };

  // Klantenstop per medewerker (26-11-2026): slaat direct op, op haar eigen
  // rij, net als de werktijden. Mag de salon dit niet (staff_may_set_client_stop
  // uit), dan weigert de guard met 42501: melding en de knoppen op alleen-lezen.
  const myClientMode = ["salon", "own"].includes(myStaff.new_clients_mode) ? myStaff.new_clients_mode : "open";
  const saveClientMode = async (mode) => {
    if (clientModeSavingRef.current || mode === myClientMode) return;
    clientModeSavingRef.current = true;
    setClientModeSaving(true);
    try {
      const { data: savedRows, error } = await supabase.from("staff_members").update({ new_clients_mode: mode }).eq("id", staffMember.id).eq("owner_id", salonProfile.id).select("id");
      if (error && error.code === "42501") {
        setClientStopCfg(cfg => ({ ...(cfg || { salonPaused: false }), maySet: false }));
        toast.show(lang === "nl" ? "Je salon bepaalt dit. Vraag het aan de eigenaar." : lang === "es" ? "Tu salón decide esto. Pregúntaselo al propietario." : "Your salon decides this. Ask the owner.", "error");
        return;
      }
      if (error || !savedRows || savedRows.length === 0) { toast.show(lang === "nl" ? "Opslaan mislukt" : lang === "es" ? "Error al guardar" : "Save failed", "error"); return; }
      setMyStaff(s => ({ ...s, new_clients_mode: mode }));
      toast.show(mode === "salon"
        ? (lang === "nl" ? "Je neemt online alleen klanten van de salon aan" : lang === "es" ? "Online solo aceptas clientes del salón" : "Online you now only take salon clients")
        : mode === "own"
        ? (lang === "nl" ? "Je neemt online alleen je eigen klanten aan" : lang === "es" ? "Online solo aceptas tus clientes propios" : "Online you now only take your own clients")
        : (lang === "nl" ? "Je bent weer open voor nieuwe klanten" : lang === "es" ? "Vuelves a estar abierta a clientes nuevos" : "You're open to new clients again"), "success");
    } finally {
      clientModeSavingRef.current = false;
      setClientModeSaving(false);
    }
  };

  // Live telefoon-agenda: de feed-URL met het eigen token van deze medewerker.
  // calendar-feed herkent een staff-token en filtert dan op staff_id, dus de
  // feed bevat alleen haar eigen afspraken. https:// om te plakken
  // (Google/Outlook), webcal:// voor de directe Apple-abonneer-prompt.
  const calFeedHttpUrl = myStaff.calendar_feed_token
    ? `${supabaseUrl}/functions/v1/calendar-feed?token=${myStaff.calendar_feed_token}`
    : "";
  const calFeedWebcalUrl = calFeedHttpUrl.replace(/^https?:\/\//, "webcal://");

  // Lazily mint the feed token on first activation — the token is a bearer
  // secret, so it's long and random; rotating invalidates old subscriptions.
  const mintCalendarToken = async () => {
    setCalFeedBusy(true);
    try {
      const rnd = () => (crypto?.randomUUID?.() || Math.random().toString(36).slice(2)).replace(/-/g, "");
      const token = (rnd() + rnd()).slice(0, 48);
      const { error } = await supabase.from("staff_members").update({ calendar_feed_token: token }).eq("id", staffMember.id);
      if (error) throw error;
      setMyStaff(s => ({ ...s, calendar_feed_token: token }));
      return true;
    } catch {
      toast.show(lang === "nl" ? "Kon de agenda-link niet aanmaken" : lang === "es" ? "No se pudo crear el enlace del calendario" : "Could not create the calendar link", "error");
      return false;
    } finally {
      setCalFeedBusy(false);
    }
  };

  const rotateCalendarToken = async () => {
    if (!await showConfirm(lang === "nl"
      ? "Nieuwe link maken? De oude agenda-link stopt dan met werken op alle apparaten."
      : lang === "es"
      ? "¿Crear un enlace nuevo? El enlace de agenda anterior dejará de funcionar en todos los dispositivos."
      : "Create a new link? The old calendar link will stop working on all devices.",
      // Geen verwijderactie: neutrale knop met de echte handeling (S1-23).
      { tone: "primary", confirmText: L3("Nieuwe link maken", "Create new link", "Crear enlace nuevo") })) return;
    if (await mintCalendarToken()) {
      toast.show(lang === "nl" ? "Nieuwe agenda-link aangemaakt" : lang === "es" ? "Nuevo enlace de calendario creado" : "New calendar link created");
    }
  };

  const copyCalFeed = () => {
    navigator.clipboard.writeText(calFeedHttpUrl).catch(() => {});
    setCalFeedCopied(true);
    setTimeout(() => setCalFeedCopied(false), 2000);
  };

  const [staffPhotoUploading, setStaffPhotoUploading] = useState(null);

  const staffAddPhoto = async (serviceId, file) => {
    setStaffPhotoUploading(serviceId);
    // Zelfde maat en cache-termijn als de eigenaarsupload in OwnerApp (addPhoto).
    const uploadFile = await compressImage(file, 1400);
    const fileName = `${salonProfile.id}/${serviceId}/${Date.now()}_${uploadFile.name}`;
    const { error: uploadError } = await supabase.storage.from("service-photos").upload(fileName, uploadFile, { cacheControl: "31536000", upsert: false });
    if (uploadError) { console.error("Upload error:", uploadError); toast.show(uploadErrorText(lang, uploadError), "error"); setStaffPhotoUploading(null); return; }
    const { data: { publicUrl } } = supabase.storage.from("service-photos").getPublicUrl(fileName);
    const { data: photoData, error: dbError } = await supabase.from("service_photos").insert({
      service_id: serviceId, owner_id: salonProfile.id, storage_path: publicUrl
    }).select().single();
    if (dbError) {
      console.error("DB error:", dbError);
      // Clean up orphaned file from storage
      await supabase.storage.from("service-photos").remove([fileName]);
      setStaffPhotoUploading(null);
      return;
    }
    setServices(svcs => svcs.map(s => s.id === serviceId ? {...s, photos: [...(s.photos || []), { id: photoData.id, url: publicUrl }]} : s));
    setStaffPhotoUploading(null);
  };

  const staffDeletePhoto = async (serviceId, photoId, photoUrl) => {
    // Bevestiging vóór de database-actie: verwijderen is definitief (storage-bestand gaat ook weg).
    if (!await showConfirm(lang === "nl" ? "Deze foto verwijderen?" : lang === "es" ? "¿Eliminar esta foto?" : "Delete this photo?")) return;
    const { error } = await supabase.from("service_photos").delete().eq("id", photoId).eq("owner_id", salonProfile.id);
    if (error) { toast.show(lang === "nl" ? "Verwijderen mislukt" : lang === "es" ? "Error al eliminar" : "Delete failed", "error"); return; }
    const urlParts = photoUrl.split("/service-photos/");
    if (urlParts[1]) await supabase.storage.from("service-photos").remove([urlParts[1]]);
    setServices(svcs => svcs.map(s => s.id === serviceId ? {...s, photos: (s.photos||[]).filter(p => p.id !== photoId)} : s));
  };

  const staffSendInvoice = async (id) => {
    // Omzet verborgen (05-12-2026): de app kent de bedragen dan niet; send-emails
    // rekent haar factuur zelf uit met dezelfde regels als hieronder
    // (supabase/functions/send-emails/staffShare.ts). Tot die dag stond hier
    // "met omzet verborgen verstuurt de salon hem" (audit S1-06), waardoor
    // "Facturen versturen" aan bij Tammy Taylor Bonaire niets deed.
    if (processingApptId) return;
    const a = appointments.find(x => x.id === id);
    if (!a) return;
    // Klantgegevens zichtbaar en geen adres: er is niemand om naar te mailen.
    // Vroeger ging de mail dan "naar niemand" en stond hij toch op Verstuurd.
    if (!mayMailClient(a)) {
      toast.show(L3("Geen e-mailadres bij deze afspraak — factuur niet verstuurd", "No email address on this appointment — invoice not sent", "Esta cita no tiene correo electrónico — factura no enviada"), "error");
      return;
    }
    setProcessingApptId(id);
    try {
      // Eigen voorvoegsel (zie effectivePrefix). Stond er nog niets of dat van
      // de salon in haar instellingen, dan bewaren we het afgeleide meteen,
      // zodat de reeks vanaf nu vastligt.
      const prefix = effectivePrefix(invoiceForm.invoice_prefix);
      const stored = String(myStaff.invoice_prefix || "").trim();
      if (!stored || stored.toUpperCase() === salonPrefix) {
        const { error: pErr } = await supabase.from("staff_members").update({ invoice_prefix: prefix }).eq("id", staffMember.id).eq("owner_id", salonProfile.id);
        if (!pErr) {
          setMyStaff(s => ({ ...s, invoice_prefix: prefix }));
          setInvoiceForm(f => ({ ...f, invoice_prefix: prefix }));
        }
      }
      // Een eerder mislukte verzending hield haar nummer al vast: dat nummer
      // opnieuw gebruiken in plaats van er nog een te verbranden.
      let invoiceNumber = (a.invoice_number && !a.invoice_sent && String(a.invoice_number).startsWith(`${prefix}-`)) ? a.invoice_number : null;
      if (!invoiceNumber) {
        // Nummer uit de database in plaats van uit invoiceForm: die laatste is een
        // gecachte waarde, en twee tabbladen stuurden zo twee facturen met
        // hetzelfde nummer. De RPC hoogt op en geeft terug in één ondeelbare stap.
        const { data: rpcNum, error: numErr } = await supabase.rpc("next_staff_invoice_number", {
          p_staff: staffMember.id,
        });
        // 42501: de eigenaar zette "Facturen versturen" uit; de salon factureert.
        if (numErr?.code === "42501") { toast.show(salonManagesText, "error"); checkStaffRightsLive(); return; }
        if (numErr || !rpcNum) {
          // Zonder gegarandeerd uniek nummer gaat er geen factuur uit.
          console.error("factuurnummer ophalen mislukt:", numErr);
          toast.show(lang === "nl" ? "Factuurnummer ophalen mislukt — factuur niet verstuurd"
                   : lang === "es" ? "No se pudo obtener el número de factura — no se envió"
                   : "Could not get an invoice number — invoice not sent", "error");
          return;
        }
        invoiceNumber = `${prefix}-${String(rpcNum).padStart(4, "0")}`;
        // Eerst het nummer bij de afspraak vastleggen, pas dan mailen. De unieke
        // index (owner_id, invoice_number) weigert een nummer dat de salon al
        // gebruikte; vroeger gebeurde dat pas NA de mail, zodat de klant een
        // factuur kreeg die in Vellu niet bestond (audit S1-11).
        const { error: resErr } = await staffUpdate(id, { invoice_number: invoiceNumber });
        // De teller is al opgehoogd door de RPC; alleen de lokale kopie bijtrekken
        // zodat het scherm het volgende nummer klopt toont.
        setInvoiceForm(f => ({ ...f, next_invoice_number: rpcNum + 1 }));
        if (resErr) {
          console.error("factuurnummer vastleggen mislukt:", resErr);
          toast.show(resErr.code === "23505"
            ? L3(`Factuurnummer ${invoiceNumber} bestaat al in de salon — kies een eigen voorvoegsel onder Instellingen, Facturatie`, `Invoice number ${invoiceNumber} already exists in the salon — choose your own prefix under Settings, Invoicing`, `El número de factura ${invoiceNumber} ya existe en el salón — elige tu propio prefijo en Ajustes, Facturación`)
            : L3("Factuur niet verstuurd — probeer het opnieuw", "Invoice not sent — please try again", "Factura no enviada — inténtalo de nuevo"), "error");
          return;
        }
        setAppointments(prev => prev.map(ap => ap.id === id ? { ...ap, invoice_number: invoiceNumber } : ap));
      }
      // De bedragen van de factuur. Alleen als ze voor haar zichtbaar zijn: met
      // omzet verborgen heeft de app service_price en amount_paid niet (de rpc
      // stript ze) en rekent send-emails dit zelf uit, met dezelfde regels
      // (staffShare.ts). Wijzig je hier iets, dan daar ook.
      let money = {};
      if (showMoney) {
        // Gedeelde boeking: haar deel van wat er al betaald is, naar rato en nooit
        // meer dan haar deel. Met paidAmountOf(a) (de hele boeking) beloofde haar
        // factuur van €58 anders een terugbetaling van €67 (audit S1-03).
        const total = parseFloat(a.service_price || 0) || 0;
        const share = myShare(a);
        const paidAll = paidAmountOf(a);
        const myPaid = total > 0 ? Math.min(share, Math.round((paidAll * share / total) * 100) / 100) : 0;
        const pm = a.payment_method ?? null;
        // "Vooruitbetaald" alleen bij een echte vooruitbetaling, deelbetalingen
        // op een open post, of als er na een betaling nog iets open staat / te
        // veel betaald is (prijs later gewijzigd); pin/contant aan de balie
        // volledig betaald = "Betaald" (paid_in_full). Zelfde regel als de
        // eigenaarsfactuur (audit O4-06); client_payments is voor medewerkers
        // niet leesbaar, dus "open post met betaling" staat daarvoor in.
        const openAll = outstandingOf(a);
        const sendPaid = pm === "prepaid" || (paidAll > 0 && (OPEN_PAY_METHODS.has(pm) || Math.abs(openAll) > 0.005));
        money = {
          // Gedeelde boeking: alleen háár behandelingen en haar bedrag; met
          // meerdere eigen behandelingen elk als regel met eigen prijs.
          service_name: myInvoiceName(a), price: share,
          items: (() => { const sl = mySlots(a); return sl.length >= 2 && sl.every(s => s.price != null) ? sl.map(s => ({ name: s.label, staff: staffMember.name, price: s.price })) : null; })(),
          // Betaalblok zodra de post nog open staat ("Later / factuur" = method
          // null, of een betaalverzoek/op rekening); de klantkeuze bij het boeken
          // bestaat sinds 25-09-2026 niet meer. Loopt naar de gegevens van DEZE
          // medewerker.
          payment_request: OPEN_PAY_METHODS.has(pm),
          // Al (vooruit)betaald: de factuur trekt het af en vraagt alleen het restant.
          amount_paid: sendPaid ? myPaid : 0,
          paid_in_full: !sendPaid && !OPEN_PAY_METHODS.has(pm) && openAll <= 0.005,
          // Exact OPEN amount (van háár deel) appended for bunq.me/PayPal.Me links.
          payment_link: getPaymentLinkWithAmount(invoiceForm.payment_link || "", Math.max(0, Math.round((share - myPaid) * 100) / 100)),
        };
      }
      const mail = await sendEmails("invoice", {
        appointment_id: a.id,
        client_name: a.client_name, client_email: a.client_email || "",
        service_name: a.service_name, date: a.date,
        salon_name: `${salonProfile.business_name} — ${myStaff.name}`,
        invoice_number: invoiceNumber,
        salon_address: invoiceForm.address || salonProfile.address || "",
        salon_kvk: invoiceForm.kvk_number || salonProfile.kvk_number || "",
        salon_btw: invoiceForm.btw_id || salonProfile.btw_id || "",
        salon_iban: invoiceForm.iban || salonProfile.iban || "",
        iban_holder: invoiceForm.iban_holder || myStaff.name || "",
        ...money,
        salon_accent: salonProfile.accent_color || "",
        // Het dienstentarief van de salon. Nooit hardcoded 21: dat is het
        // NL-BTW-tarief en op een eilandsalon (ABB 6%/4%, BBO 7%) simpelweg
        // fout. resolveTax valt netjes terug op het tarief van de jurisdictie.
        // 0 zodra het bedrag niet op een klantdocument mag: dan laat óók een nog
        // niet bijgewerkte factuurmail de regel weg. De deploy van de
        // edge-functie mag nooit de enige beveiliging zijn.
        salon_btw_rate: salonTax.showTax ? salonTax.serviceRate : 0,
        // Mag het belastingbedrag op een document voor de KLANT staan? Op Aruba
        // niet — daar mag het BBO/BAVP/BAZV-bedrag sinds 1-1-2019 niet apart op
        // de factuur. De factuurmail beslist hiermee of hij de regel toont.
        show_tax_line: salonTax.showTax,
        salon_logo: salonProfile.logo_url || "",
        currency: cur, tax_label: tax.label, tax_id_label: tax.idLabel,
        // Taal van de KLANT (vastgelegd bij het boeken), niet de schermtaal
        // van de medewerker (audit S1-21).
        lang: a.lang || salonLangOf(salonProfile),
      });
      // sendEmails gooit niet maar geeft { success: false }: zonder deze
      // controle stond een mislukte factuur op Verstuurd (audit S1-07). Het
      // nummer blijft bij de afspraak; opnieuw versturen gebruikt hetzelfde.
      if (!mail?.success) {
        // Met klantgegevens verborgen kan de app niet vooraf zien of er een
        // adres is; send-emails zegt het dan (no_client_email, 05-12-2026).
        const code = await emailErrorCodeOf(mail);
        toast.show(code === "no_client_email"
          ? L3("Geen e-mailadres bij deze afspraak — factuur niet verstuurd", "No email address on this appointment — invoice not sent", "Esta cita no tiene correo electrónico — factura no enviada")
          : L3("Factuur niet verstuurd — probeer het opnieuw", "Invoice not sent — please try again", "Factura no enviada — inténtalo de nuevo"), "error");
        return;
      }
      const { error: sentErr } = await staffUpdate(id, { invoice_sent: true, invoice_number: invoiceNumber });
      if (sentErr) {
        console.error("factuurstatus opslaan mislukt:", sentErr);
        toast.show(L3("De factuur is gemaild, maar de status kon niet worden opgeslagen. Ververs de pagina.", "The invoice was emailed, but its status could not be saved. Refresh the page.", "La factura se envió por correo, pero no se pudo guardar el estado. Recarga la página."), "error");
        return;
      }
      setAppointments(prev => prev.map(ap => ap.id === id ? {...ap, invoice_sent: true, invoice_number: invoiceNumber} : ap));
      toast.show(lang === "nl" ? "Factuur verstuurd" : lang === "es" ? "Factura enviada" : "Invoice sent");
    } finally { setProcessingApptId(null); }
  };

  // Eerste passende klant op de wachtlijst laten weten dat er een plek vrijkomt
  // — zelfde regel als OwnerApp.notifyWaitlistSpot en cancel-appointment: de
  // oudste wachtende inschrijving voor die datum die bij een stylist van de
  // vrijgekomen afspraak hoort (of bij niemand in het bijzonder) en waarvan de
  // behandelingen in de vrijgekomen tijd passen. Past er niemand, dan gaat er
  // geen mail uit. Eerst claimen (status notified), dan mailen; send-emails
  // accepteert alleen een rij die net zo geclaimd is (waitlist_id).
  // Retourneert de naam van de gemailde klant, of null.
  const notifyWaitlistSpot = async (a) => {
    try {
      if (salonProfile.waitlist_enabled === false) return null;
      if (!a?.date || a.date < fmt(salonToday())) return null;
      // Via de server (05-12-2026): de wachtlijst zelf is alleen nog voor de
      // eigenaar leesbaar (er staan e-mailadres en telefoonnummer van de klant
      // in, ook met "Klantgegevens" uit). staff_waitlist_open geeft de
      // wachtende rijen van deze datum (oudste eerst, max. 50) zonder
      // contactgegevens; has_email zegt of er een adres is.
      let { data: entries, error } = await supabase.rpc("staff_waitlist_open", {
        p_owner: salonProfile.id, p_date: a.date,
      });
      // OVERGANG: database nog zonder staff_waitlist_open (PGRST202 = functie
      // onbekend; migratie staff_waitlist_via_rpc nog niet toegepast). Dan de
      // oude directe weg, die de policies dan nog toestaan. Die migratie pas
      // een dag NA deze frontend toepassen (oude open tabbladen lezen de
      // wachtlijst nog direct). Weghalen zodra de migratie live is.
      const legacy = error?.code === "PGRST202";
      if (legacy) {
        const res = await supabase
          .from("waitlist").select("id, staff_id, service_ids, client_name, client_email, lang, created_at")
          .eq("owner_id", salonProfile.id)
          .eq("date", a.date)
          .eq("status", "waiting")
          .order("created_at", { ascending: true })
          .limit(50);
        error = res.error;
        entries = (res.data || []).map(({ client_email, ...e }) => ({ ...e, has_email: !!client_email }));
      }
      if (error || !Array.isArray(entries) || !entries.length) return null;
      const freedStaff = new Set([
        a.staff_id,
        ...Object.values(a.staff_assignments || {}),
        ...(Array.isArray(a.service_breakdown) ? a.service_breakdown.map(p => p?.staff_id) : []),
      ].filter(Boolean));
      const freedMin = parseInt(a.service_duration) || 60;
      const durationOf = (ids) => (Array.isArray(ids) ? ids : [])
        .reduce((s, sid) => s + (parseInt(shareCat.services.find(x => x.id === sid)?.duration) || 0), 0);
      const passend = entries.filter(e => e.has_email && (!e.staff_id || freedStaff.has(e.staff_id)) && durationOf(e.service_ids) <= freedMin);
      if (passend.length === 0) return null;
      // Klantenstop (25-11-2026): het salonprofiel van een teamlid kent
      // new_clients_paused niet, dus altijd even vragen. waitlist_entries_allowed
      // geeft bij een salon zonder stop alle rijen terug; met de stop alleen wie
      // klant is (zelfde regels als book-appointment). Een niet-klant die zich
      // vóór de stop aanmeldde slaan we zo over; haar rij blijft 'waiting'.
      // Lukt de controle niet: niemand mailen.
      // Klantenstop per medewerker (26-11-2026): p_staff = de stylisten van de
      // vrijgekomen afspraak (zelfde lijst als hierboven), leeg = null; zo telt
      // ook hun eigen keuze (alleen klanten van de salon / alleen eigen klanten).
      const { data: mag, error: magErr } = await supabase.rpc("waitlist_entries_allowed", {
        p_ids: passend.map(e => e.id),
        // Alleen uuid-vormige id's: één rare waarde laat de uuid[]-cast
        // mislukken en dan mailt niemand.
        p_staff: (() => {
          const ids = [...freedStaff].filter(s => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s));
          return ids.length > 0 ? ids : null;
        })(),
      });
      if (magErr || !Array.isArray(mag)) return null;
      const toegestaan = new Set(mag.map(String));
      const entry = passend.find(e => toegestaan.has(String(e.id)));
      if (!entry) return null;
      // Claimen (waiting -> notified) ook via de server; false = een ander
      // (eigenaar, collega, cancel-appointment) was ons voor.
      const { data: claimed, error: updErr } = legacy
        ? await supabase.from("waitlist")
            .update({ status: "notified", notified_at: new Date().toISOString() })
            .eq("id", entry.id).eq("status", "waiting").select("id")
            .then(r => ({ data: !r.error && r.data?.length > 0, error: r.error }))
        : await supabase.rpc("staff_claim_waitlist", { p_id: entry.id });
      if (updErr || claimed !== true) return null;
      // Ontvanger (adres en naam) zoekt send-emails zelf op via waitlist_id.
      const mail = await sendEmails("waitlist_spot_open", {
        waitlist_id: entry.id,
        client_name: entry.client_name,
        salon_name: salonProfile.business_name,
        salon_accent: salonProfile.accent_color || "",
        salon_logo: salonProfile.logo_url || "",
        salon_slug: salonProfile.slug || "",
        date: a.date,
        // Taal van de inschrijving; oudere rijen hebben er geen.
        lang: entry.lang || salonLangOf(salonProfile),
      });
      if (!mail?.success) { console.error("wachtlijstmail niet verstuurd:", mail?.error); return null; }
      return entry.client_name || "";
    } catch (e) {
      // Best effort: de annulering zelf is al gelukt.
      console.error("wachtlijst waarschuwen mislukt:", e);
      return null;
    }
  };

  // Annuleren vanuit de medewerkers-app: zelfde nasleep als OwnerApp.cancelAppt
  // (audit S1-04). Eerst schreef dit alleen status = cancelled: de klant hoorde
  // niets en kwam gewoon opdagen, de annuleerlink bleef werken en de wachtlijst
  // hoorde nooit dat er plek was.
  const cancelAppt = async (id) => {
    if (processingApptId) return;
    const a = appointments.find(x => x.id === id);
    if (!a) return;
    const msg = L3(
      `Afspraak van ${a.client_name} annuleren? De klant krijgt hier bericht van en het tijdslot komt weer vrij.`,
      `Cancel ${a.client_name}'s appointment? The client is notified and the time slot frees up again.`,
      `¿Cancelar la cita de ${a.client_name}? El cliente recibirá un aviso y el horario vuelve a quedar libre.`);
    // Knop met de echte handeling i.p.v. de standaard "Verwijderen" (S1-23).
    // Terug-knop met eigen tekst: "Annuleren" naast "Afspraak annuleren" was
    // dubbelzinnig (audit S1-04); zelfde teksten als de eigenaars-app.
    // Late annulering (03-12-2026): zelfde vinkje als in de eigenaars-app,
    // standaard UIT (de salon zegt soms zelf af; een mail is niet terug te halen).
    // Zonder zicht op omzet is de prijs weggehaald: dan beslist de server
    // (gratis afspraak = geen vergoeding, en dan gaat de gewone annuleringsmail).
    const hoursLate = Number(salonProfile.cancel_deadline_hours) || 0;
    const pctLate = Number(salonProfile.no_show_fee_pct) || 0;
    const lateOn = !!salonProfile.no_show_fee_enabled && !!salonProfile.late_cancel_fee_enabled && hoursLate > 0 && pctLate > 0;
    const inWindow = (() => {
      const start = String(a._baseTime || a.time || "").slice(0, 5) || "00:00";
      const ms = new Date(`${a.date}T${start}:00`).getTime();
      return Number.isFinite(ms) && ms - salonNow(salonProfile).getTime() < hoursLate * 3600000;
    })();
    const price = parseFloat(a.service_price) || 0;
    const amt = showMoney && price > 0 ? `, ${fmtAmt(cur, Math.round(price * pctLate) / 100)}` : "";
    // Mail alleen beloven als hij ook echt kan gaan: e-mailadres bekend, en
    // (met zicht op bedragen) niet al helemaal gedekt door een vooruitbetaling.
    const mailNote = !!salonProfile.fee_email_enabled && mayMailClient(a)
      && (showMoney ? Math.round(price * pctLate) / 100 - paidAmountOf(a) > 0.005 : a.pay_state !== "paid");
    const check = lateOn && inWindow && (!showMoney || price > 0) ? {
      checked: false,
      label: L3(
        `Late annulering (minder dan ${hoursLate} uur van tevoren): ${pctLate}% vergoeding${amt}${mailNote ? ". De klant krijgt een mail met het bedrag." : ""}`,
        `Late cancellation (less than ${hoursLate} hours in advance): ${pctLate}% fee${amt}${mailNote ? ". The client gets an email with the amount." : ""}`,
        `Cancelación tardía (menos de ${hoursLate} horas antes): cargo del ${pctLate}%${amt}${mailNote ? ". El cliente recibe un correo con el importe." : ""}`),
    } : null;
    if (!await showConfirm(msg, { tone: "danger", confirmText: L3("Afspraak annuleren", "Cancel appointment", "Cancelar cita"), cancelText: L3("Terug", "Back", "Volver"), check })) return;
    const late = !!check?.checked;
    setProcessingApptId(id);
    try {
      const { row: fresh, error } = await staffUpdate(id, late ? { status: "cancelled", cancellation_reason: "late_cancel" } : { status: "cancelled" });
      if (error && /already_cancelled/.test(String(error.message || ""))) {
        // De klant (of iemand anders) had al geannuleerd; dit scherm liep achter.
        setAppointments(list => list.map(x => x.id === id ? { ...x, status: "cancelled" } : x));
        toast.show(L3("Deze afspraak was al geannuleerd", "This appointment was already cancelled", "Esta cita ya estaba cancelada"), "info");
        return;
      }
      if (error && /status_changed/.test(String(error.message || ""))) {
        toast.show(L3("Deze afspraak is intussen gewijzigd. Ververs de pagina.", "This appointment has changed in the meantime. Please refresh the page.", "Esta cita ha cambiado mientras tanto. Recarga la página."), "info");
        return;
      }
      if (error) { toast.show(lang === "nl" ? "Annuleren mislukt" : lang === "es" ? "No se pudo cancelar" : "Cancel failed", "error"); return; }
      const lateFee = late && showMoney ? (fresh?.late_cancel_fee ?? null) : null;
      setAppointments(list => list.map(x => x.id === id ? {...x, status: "cancelled", ...(late ? { cancellation_reason: "late_cancel", late_cancel_fee: lateFee } : {})} : x));
      // Late annulering + mail aan: alleen de vergoedingsmail (de server weet of
      // er een vergoeding is, ook als deze medewerker geen bedragen ziet).
      const feeMailed = late && salonProfile.fee_email_enabled ? await staffSendFeeEmail(a, { quiet: true }) : false;
      // Bericht in de taal van de KLANT; de salon zegt af, niet de klant.
      // send-emails zoekt ontvanger en huisstijl zelf op via appointment_id.
      if (mayMailClient(a) && !feeMailed) {
        const mail = await sendEmails("booking_cancelled", {
          appointment_id: a.id,
          client_name: a.client_name,
          client_email: a.client_email || "",
          service_name: a.service_name,
          date: a.date,
          time: (a.time || "").slice(0, 5),
          salon_name: salonProfile.business_name,
          salon_accent: salonProfile.accent_color || "",
          salon_logo: salonProfile.logo_url || "",
          salon_email: salonProfile.salon_email || "",
          salon_slug: salonProfile.slug || "",
          cancelled_by: "salon",
          owner_id: salonProfile.id,
          lang: a.lang || salonLangOf(salonProfile),
        });
        if (!mail?.success) console.error("booking_cancelled bericht mislukt:", mail?.error);
      }
      // De annuleerlink gaat dicht in de database: de trigger
      // appointments_cancel_token_used zet het token op used zodra de afspraak
      // op cancelled staat (05-12-2026; tokens zijn alleen nog voor de eigenaar).
      const notified = await notifyWaitlistSpot(a);
      toast.show(notified !== null
        ? L3(`Afspraak geannuleerd — ${notified || "iemand"} van de wachtlijst is gemaild`,
             `Appointment cancelled — ${notified || "someone"} on the waitlist has been emailed`,
             `Cita cancelada — se ha avisado por correo a ${notified || "alguien"} de la lista de espera`)
        : L3("Afspraak geannuleerd", "Appointment cancelled", "Cita cancelada"));
    } finally { setProcessingApptId(null); }
  };

  // Open the block modal to edit an existing time-block row.
  const openBlockEdit = (b) => {
    // Blokkeren staat uit: een tik op een blokkade opent geen bewerkscherm.
    if (!canBlock) { toast.show(blockByOwnerText, "info"); return; }
    // Werktijden alleen door de eigenaar: een blokkade van de salon blijft staan.
    if (!ownBlock(b)) { toast.show(salonManagesText, "info"); return; }
    setBlockEditId(b.id);
    // Rijen zonder tijden (hele-dag- of dienst-blokkades) openen in dag-modus
    // zodat opslaan er geen tijdvak aan vastplakt.
    setBlockForm({ mode: b.block_time_start ? "time" : "day", variant: b.service_id ? "service" : "generic", from: b.date, to: "", time_start: b.block_time_start || "09:00", time_end: b.block_time_end || "17:00", reason: b.reason || "", service_id: b.service_id || "", repeat: b.weekday != null });
    setBlockModalOpen(true);
  };

  // Save a staff block. Time-window mode inserts a single row on the chosen
  // date; whole-day mode inserts one row per date in the from→to range so
  // filtering (and later deletion) can act per-day.
  const saveStaffBlock = async () => {
    if (!blockForm.from) return;
    if (blockForm.mode === "time" && !(blockForm.time_end > blockForm.time_start)) {
      toast.show(lang === "nl" ? "Eindtijd moet ná starttijd zijn" : lang === "es" ? "La hora de fin debe ser posterior a la hora de inicio" : "End time must be after start time", "error");
      return;
    }
    // Behandeling-variant zonder keuze zou stilletjes alles blokkeren.
    if (blockForm.variant === "service" && !blockForm.service_id) {
      toast.show(lang === "nl" ? "Kies eerst een behandeling" : lang === "es" ? "Elige primero un tratamiento" : "Choose a treatment first", "error");
      return;
    }
    setBlockSaving(true);
    try {
      const reason = blockForm.reason?.trim() || null;
      // Wekelijkse herhaling: weekday van de gekozen datum; NULL = eenmalig.
      const repeatWeekday = blockForm.repeat && blockForm.from ? parseDate(blockForm.from).getDay() : null;
      // Editing an existing time-block row → UPDATE in place.
      if (blockEditId) {
        // Dag-modus (rij zonder tijden) mag bij bewerken geen tijdvak krijgen.
        const { data: updated, error } = await supabase.from("staff_day_overrides")
          .update({ date: blockForm.from, block_time_start: blockForm.mode === "time" ? blockForm.time_start : null, block_time_end: blockForm.mode === "time" ? blockForm.time_end : null, reason, service_id: blockForm.variant === "service" ? (blockForm.service_id || null) : null, weekday: repeatWeekday })
          .eq("id", blockEditId).eq("staff_id", staffMember.id).select("*").maybeSingle();
        // 0 rijen (RLS) of 42501: de salon regelt deze blokkade.
        // Rij opnieuw lezen: maakte de eigenaar hem intussen van de salon, dan
        // verdwijnen Bewerk/Deblokkeer; was hij weg, dan verdwijnt hij hier ook.
        if ((!error && !updated) || error?.code === "42501") { const id = blockEditId; setBlockModalOpen(false); setBlockEditId(null); await refreshBlockRow(id); toast.show(salonManagesText, "error"); checkStaffRightsLive(); return; }
        if (error || !updated) { toast.show(lang === "nl" ? "Opslaan mislukt" : lang === "es" ? "Error al guardar" : "Save failed", "error"); return; }
        setStaffBlocks(prev => prev.map(x => x.id === blockEditId ? updated : x));
        setBlockModalOpen(false);
        setBlockEditId(null);
        toast.show(lang === "nl" ? "Blokkade bijgewerkt" : lang === "es" ? "Bloqueo actualizado" : "Block updated");
        return;
      }
      const rows = [];
      // Dienst-specifiek ("maandag geen brows, pedicures wél"): alleen in de
      // behandeling-variant; de gewone blokkade raakt altijd de hele agenda.
      const svcId = blockForm.variant === "service" ? (blockForm.service_id || null) : null;
      if (blockForm.mode === "time") {
        rows.push({
          owner_id: salonProfile.id, staff_id: staffMember.id, date: blockForm.from,
          service_id: svcId, weekday: repeatWeekday,
          block_time_start: blockForm.time_start, block_time_end: blockForm.time_end, reason
        });
      } else if (repeatWeekday != null) {
        // Wekelijks: één rij (date = anker, weekday = dag) — geen losse datums.
        rows.push({
          owner_id: salonProfile.id, staff_id: staffMember.id, date: blockForm.from,
          service_id: svcId, weekday: repeatWeekday,
          block_time_start: null, block_time_end: null, reason
        });
      } else {
        const endDate = blockForm.to || blockForm.from;
        // parseDate: de datumvelden leveren "YYYY-MM-DD" en new Date() maakt daar
        // UTC-middernacht van, terwijl fmt() hieronder met LOKALE componenten
        // terugschrijft. Ten westen van UTC (Bonaire, UTC-4) blokkeerde een
        // medewerker daardoor de dag ervoor i.p.v. de gekozen dag.
        let cur = parseDate(blockForm.from);
        const end = parseDate(endDate);
        while (cur <= end) {
          rows.push({
            owner_id: salonProfile.id, staff_id: staffMember.id, date: fmt(cur),
            service_id: svcId,
            block_time_start: null, block_time_end: null, reason
          });
          cur.setDate(cur.getDate() + 1);
        }
      }
      const { data, error } = await supabase.from("staff_day_overrides").insert(rows).select("*");
      if (error?.code === "42501") { setBlockModalOpen(false); toast.show(salonManagesText, "error"); checkStaffRightsLive(); return; }
      if (error) { toast.show(lang === "nl" ? "Opslaan mislukt" : lang === "es" ? "Error al guardar" : "Save failed", "error"); return; }
      setStaffBlocks(prev => [...prev, ...(data || [])]);
      setBlockModalOpen(false);
      toast.show(blockForm.mode === "time"
        ? (lang === "nl" ? "Tijdvak geblokkeerd" : lang === "es" ? "Franja horaria bloqueada" : "Time window blocked")
        : (lang === "nl" ? "Dag(en) geblokkeerd" : lang === "es" ? "Día(s) bloqueado(s)" : "Day(s) blocked"));
    } finally {
      setBlockSaving(false);
    }
  };

  // Bestaat deze rij nog (en mag ze hem lezen)? Na een delete met 0 rijen:
  // ja = de database weigerde het, nee = hij was al weg.
  const overrideStillThere = async (id) => {
    const { data } = await supabase.from("staff_day_overrides").select("id").eq("id", id).maybeSingle();
    return !!data;
  };
  // Na een geweigerde blokkade-wijziging: haal de rij opnieuw op en zet hem
  // terug zoals hij nu is (of haal hem weg als hij al weg is). Geeft de rij of null.
  const refreshBlockRow = async (id) => {
    const { data } = await supabase.from("staff_day_overrides").select("*").eq("id", id).maybeSingle();
    setStaffBlocks(prev => data ? prev.map(x => x.id === id ? data : x) : prev.filter(x => x.id !== id));
    return data || null;
  };
  const removeStaffBlock = async (id) => {
    const rij = staffBlocks.find(x => x.id === id);
    const weekly = rij && rij.weekday != null;
    if (!await showConfirm(weekly
      ? (lang === "nl" ? "Dit is een wekelijkse blokkade — verwijderen stopt hem voor álle komende weken. Doorgaan?" : lang === "es" ? "Este bloqueo es semanal — al quitarlo desaparece para todas las semanas. ¿Continuar?" : "This is a weekly block — removing it stops it for all future weeks. Continue?")
      : (lang === "nl" ? "Blokkade verwijderen?" : lang === "es" ? "¿Quitar el bloqueo?" : "Remove block?"))) return false;
    // .select("id"): RLS die het weghalen weigert geeft 0 rijen en geen fout.
    const { data: gone, error } = await supabase.from("staff_day_overrides").delete().eq("id", id).select("id");
    if (error) { toast.show(lang === "nl" ? "Verwijderen mislukt" : lang === "es" ? "Error al eliminar" : "Delete failed", "error"); return false; }
    // 0 rijen: al weg (de salon haalde hem weg) of de salon regelt hem.
    if ((!gone || gone.length === 0) && await refreshBlockRow(id)) { setBlockModalOpen(false); setBlockEditId(null); toast.show(salonManagesText, "error"); checkStaffRightsLive(); return false; }
    setStaffBlocks(prev => prev.filter(b => b.id !== id));
    toast.show(lang === "nl" ? "Blokkade verwijderd" : lang === "es" ? "Bloqueo eliminado" : "Block removed");
    return true;
  };

  // Save an exception day (extra werkdag) for THIS staff member. Immediately
  // bookable by clients for this stylist's services, independent of the
  // weekly schedule and of any teammate's exception on the same date.
  const saveStaffException = async () => {
    if (!canSetHours) { setExcModalOpen(false); toast.show(salonManagesText, "error"); return; }
    if (!excForm.date) return;
    if (!(excForm.close > excForm.open)) {
      toast.show(lang === "nl" ? "Eindtijd moet ná starttijd zijn" : lang === "es" ? "La hora de fin debe ser posterior a la hora de inicio" : "End time must be after start time", "error");
      return;
    }
    setExcSaving(true);
    try {
      const { data, error } = await supabase.from("staff_day_overrides").insert({
        owner_id: salonProfile.id, staff_id: staffMember.id, date: excForm.date,
        kind: "exception", block_time_start: excForm.open, block_time_end: excForm.close,
        reason: staffMember.name || null,
      }).select("*").single();
      if (error?.code === "42501") { setHoursAllowedLive(false); checkStaffRightsLive(); setExcModalOpen(false); toast.show(salonManagesText, "error"); return; }
      if (error || !data) { toast.show(lang === "nl" ? "Opslaan mislukt" : lang === "es" ? "Error al guardar" : "Save failed", "error"); return; }
      setStaffExceptions(prev => [...prev, data]);
      setExcModalOpen(false);
      toast.show(lang === "nl" ? "Extra werkdag toegevoegd" : lang === "es" ? "Día de trabajo extra añadido" : "Extra workday added");
    } finally {
      setExcSaving(false);
    }
  };

  const removeStaffException = async (id) => {
    if (!canSetHours) { toast.show(salonManagesText, "error"); return; }
    if (!await showConfirm(lang === "nl" ? "Extra werkdag verwijderen?" : lang === "es" ? "¿Quitar el día de trabajo extra?" : "Remove extra workday?")) return;
    const { data: gone, error } = await supabase.from("staff_day_overrides").delete().eq("id", id).select("id");
    if (error) { toast.show(lang === "nl" ? "Verwijderen mislukt" : lang === "es" ? "Error al eliminar" : "Delete failed", "error"); return; }
    if ((!gone || gone.length === 0) && await overrideStillThere(id)) { setHoursAllowedLive(false); checkStaffRightsLive(); toast.show(salonManagesText, "error"); return; }
    setStaffExceptions(prev => prev.filter(b => b.id !== id));
    toast.show(lang === "nl" ? "Extra werkdag verwijderd" : lang === "es" ? "Día de trabajo extra eliminado" : "Extra workday removed");
  };

  // Compute this staff member's own time-window inside a combined booking.
  // Only the sub-slot(s) this staff owns are shown, at the correct offset.
  const mySlots = (a) => {
    const breakdown = Array.isArray(a.service_breakdown) ? a.service_breakdown : [];
    const mine = breakdown.filter(p => p.staff_id === staffMember.id);
    if (mine.length === 0) return [{ time: a.time, duration: a.service_duration, label: a.service_name }];
    const [h, m] = (a.time || "0:0").split(":").map(Number);
    const baseMin = h * 60 + (m || 0);
    const pad = n => String(n).padStart(2, "0");
    // Prijs per deel (alleen zinvol bij meerdere delen): opgeslagen of uit de
    // catalogus; de klant rekent per stylist af, dus elk deel zijn bedrag.
    const prices = breakdown.length >= 2 ? partPricesOf(a, shareCat.services, shareCat.staff) : null;
    return breakdown.map((p, i) => ({ p, i })).filter(({ p }) => p.staff_id === staffMember.id).map(({ p, i }) => {
      const startMin = baseMin + (p.offset_min || 0);
      return {
        time: `${pad(Math.floor(startMin / 60))}:${pad(startMin % 60)}`,
        duration: p.duration || a.service_duration,
        // Mét extra's (partLabelOf): het opgeslagen deel-label verzweeg ze.
        label: partLabelOf(a, i, [myStaff, ...salonStaff]),
        price: prices ? prices[i] : null,
      };
    });
  };
  // Factuur vanuit de medewerkers-app: bij een gedeelde boeking alleen háár
  // behandelingen en haar bedrag, niet de hele boeking van de collega erbij.
  const myInvoiceName = (a) => {
    const total = parseFloat(a.service_price || 0) || 0;
    if (Math.abs(myShare(a) - total) < 0.005) return a.service_name;
    const labels = mySlots(a).map(s => s.label).filter(Boolean);
    return labels.length ? labels.join(" · ") : a.service_name;
  };

  // Gewone functie-aanroep, géén component: een component die in de render
  // wordt gedefinieerd krijgt bij elke state-wissel een nieuwe identiteit en
  // wordt dan opnieuw gemount — daardoor verloor de notitie-textarea na elke
  // letter haar cursor (tekst kwam omgekeerd binnen). Geen hooks hierin.
  const renderApptCard = (a) => {
    const note = showContact ? clientNotes[(a.client_email || "").toLowerCase()] : null;
    const phoneDigits = (a.client_phone || "").replace(/\D/g, "");
    const mine = isMineAppt(a);
    // When viewing the team (Everyone or a colleague), show whose appointment
    // this is. mySlots() falls back to the full appointment for others.
    const slots = mySlots(a);
    const showStaffChip = seeAll && a.staff_name && (!mine || staffFilter === null);
    return (
    <div key={a._slotKey || a.id} data-appt-id={a.id} className="appt-card" style={{ marginBottom: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 500, fontSize: 14 }}>{a.client_name}</div>
          {showStaffChip && (
            <div style={{ fontSize: 9, display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 8px", borderRadius: 6, background: `${accent}18`, color: accent, border: `1px solid ${accent}33`, fontWeight: 700, letterSpacing: "0.04em", marginTop: 4 }}>
              <NavIcon name="user" size={8} color={accent} /> {a.staff_name}
            </div>
          )}
          {slots.map((s, i) => (
            <div key={i} style={{ fontSize: 11, color: c.textLabel, marginTop: 3 }}>{fmtTime(s.time)} · {s.label}{showMoney && s.price != null && slots.length > 1 ? <span style={{ color: c.text, fontWeight: 600, whiteSpace: "nowrap" }}> · {fmtAmt(cur, s.price)}</span> : null}</div>
          ))}
          {showContact && <div style={{ fontSize: 10, color: c.textMuted, marginTop: 2, wordBreak: "break-word" }}>{a.client_email}</div>}
          {showContact && a.client_phone && (
            <a href={`tel:${a.client_phone}`} style={{ fontSize: 10, color: c.textMuted, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 4, marginTop: 2 }}>
              <NavIcon name="phone" size={9} color={c.textMuted} /> {a.client_phone}
            </a>
          )}
          {/* Private client notes surfaced so staff walk in prepared. Owner-only
              in the DB; staff read them via a scoped SELECT policy. */}
          {note && (
            <div style={{ marginTop: 8, padding: "6px 10px", background: `${accent}0c`, borderLeft: `2px solid ${accent}55`, borderRadius: 4 }}>
              <div style={{ fontSize: 9, color: c.textMuted, letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: 2 }}>{lang === "nl" ? "Notitie" : lang === "es" ? "Nota" : "Note"}</div>
              <div style={{ fontSize: 11, color: c.textSub, lineHeight: 1.45, whiteSpace: "pre-wrap" }}>{note}</div>
            </div>
          )}
        </div>
        <div style={{ textAlign: "right", flexShrink: 0, marginLeft: 8 }}>
          <span className={`badge badge-${a.status}`}>{statusLabelOf(a.status)}</span>
          {/* No-show-vergoeding: bij de statuswissel door de database vastgelegd. */}
          {/* Late annulering (03-12-2026): zelfde regel, met late_cancel_fee. */}
          {showMoney && (a.status === "no_show" || isLateCancel(a)) && feeOfAppt(a) > 0 && (
            <div data-no-show-fee style={{ fontSize: 10, color: c.danger, marginTop: 3 }}>
              {isLateCancel(a) ? L3("late annulering", "late cancellation", "cancelación tardía") + " · " : ""}{lang === "nl" ? "vergoeding" : lang === "es" ? "tarifa" : "fee"} {fmtAmt(cur, feeOfAppt(a))}
            </div>
          )}
          {a.fee_email_sent_at && (a.status === "no_show" || isLateCancel(a)) && (
            <div data-fee-mail-sent style={{ fontSize: 10, color: c.textSub, marginTop: 2 }}>
              {L3("betaalverzoek gemaild", "payment request emailed", "solicitud de pago enviada")}
            </div>
          )}
          {/* Gecombineerde boeking met een collega: JOUW bedrag groot (dat
              rekent de klant bij jou af), het totaal van de boeking klein. */}
          {showMoney && (() => {
            const total = parseFloat(a.service_price || 0);
            const share = mine ? myShare(a) : total;
            const split = mine && Math.abs(share - total) >= 0.005;
            return (<>
              <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 18, color: accent, marginTop: 2 }}>{fmtAmt(cur, (split ? share : total))}</div>
              {split && <div style={{ fontSize: 9, color: c.textMuted, letterSpacing: "0.04em", textTransform: "uppercase", marginTop: 1 }}>{lang === "nl" ? "jouw deel · totaal" : lang === "es" ? "tu parte · total" : "your part · total"} {fmtAmt(cur, total)}</div>}
            </>);
          })()}
        </div>
      </div>
      {/* Notities per bezoek (16-09, verzoek TTNB via Faisal, "als een notes-tab"):
          tab Notitie = wat je de klant deze keer hebt meegegeven; tab Vorige keer =
          de notitie van het vorige bezoek met "Gedaan? Ja/Nee" (schrijft naar die
          VORIGE afspraak), zodat je bij binnenkomst weet wat je toen zei. */}
      {(() => {
        const L = (nl, en, es) => lang === "nl" ? nl : lang === "es" ? es : en;
        const canEdit = mine && (a.status === "confirmed" || a.status === "completed" || a.status === "pending_payment");
        // Op klant-sleutel i.p.v. alleen e-mail: met klantgegevens uit stript
        // de RPC het adres en vond "Vorige keer" nooit iets (audit S1-07).
        const ck = clientKeyOf(a, false);
        const prev = ck ? (appointments || [])
          .filter(x => x.id !== a.id && clientKeyOf(x, false) === ck && x.visit_advice && x.status !== "cancelled" && x.status !== "no_show" && (x.date < a.date || (x.date === a.date && (x.time || "") < (a.time || ""))))
          .sort((x, y) => (y.date + (y.time || "")).localeCompare(x.date + (x.time || "")))[0] : null;
        if (!prev && !a.visit_advice && !canEdit) return null;
        const editing = adviceEdit && adviceEdit.id === a.id;
        const fmtD = (ds) => { const d = parseDate(ds); return `${d.getDate()} ${(lang === "nl" ? MON_NL : lang === "es" ? MON_ES : MON_EN)[d.getMonth()]}`; };
        // Standaard open op "Vorige keer" zolang deze afspraak nog geen notitie heeft.
        const tab = editing ? "note" : (noteTab[a.id] || (prev && !a.visit_advice ? "prev" : "note"));
        const tabBtn = (key, label, extra) => (
          <button type="button" data-note-tab={key} onClick={() => setNoteTab(s => ({ ...s, [a.id]: key }))} aria-selected={tab === key}
            style={{ background: "transparent", border: "none", borderBottom: `2px solid ${tab === key ? accent : "transparent"}`, padding: "7px 10px", fontSize: 9.5, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: tab === key ? accent : c.textLabel, cursor: "pointer", fontFamily: "var(--body-font, 'Jost', sans-serif)", display: "inline-flex", alignItems: "center", gap: 6, marginBottom: -1 }}>
            {label}{extra}
          </button>
        );
        const chip = (on, label, onClick, tone) => (
          <button type="button" onClick={onClick} disabled={!mine} style={{ fontSize: 9, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", padding: "4px 9px", borderRadius: 6, cursor: mine ? "pointer" : "default", border: `1px solid ${on ? tone : c.inputBorder}`, background: on ? `${tone}1f` : "transparent", color: on ? tone : c.textSub, fontFamily: "var(--body-font, 'Jost', sans-serif)" }}>{label}</button>
        );
        return (
          <div data-visit-notes style={{ marginBottom: 8, border: `1px solid ${c.border}`, borderRadius: 10, overflow: "hidden", background: c.bg }}>
            <div style={{ display: "flex", alignItems: "center", gap: 2, padding: "0 4px", background: c.inputBg, borderBottom: `1px solid ${c.border}` }}>
              <NavIcon name="note" size={11} color={c.textLabel} />
              {tabBtn("note", L("Notitie", "Note", "Nota"), a.visit_advice ? <span aria-hidden="true" style={{ width: 5, height: 5, borderRadius: "50%", background: accent, display: "inline-block" }} /> : null)}
              {prev && tabBtn("prev", `${L("Vorige keer", "Last time", "La última vez")} · ${fmtD(prev.date)}`, prev.advice_followed === true ? <NavIcon name="check" size={9} color={c.success} /> : prev.advice_followed === false ? <NavIcon name="xmark" size={9} color={c.danger} /> : null)}
            </div>
            <div style={{ padding: "8px 10px" }}>
              {tab === "prev" && prev ? (
                <div data-prev-advice={prev.id}>
                  <div style={{ fontSize: 11, color: c.text, lineHeight: 1.45, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{prev.visit_advice}</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 10, color: c.textMuted }}>{L("Gedaan?", "Done?", "¿Lo hizo?")}</span>
                    {chip(prev.advice_followed === true, L("Ja", "Yes", "Sí"), () => setAdviceFollowed(prev.id, prev.advice_followed === true ? null : true), c.success)}
                    {chip(prev.advice_followed === false, L("Nee", "No", "No"), () => setAdviceFollowed(prev.id, prev.advice_followed === false ? null : false), c.danger)}
                  </div>
                </div>
              ) : editing ? (
                <div data-advice-editor>
                  <textarea className="input-field" autoFocus rows={2} maxLength={600} value={adviceEdit.text} onChange={e => setAdviceEdit(s => ({ ...s, text: e.target.value }))}
                    placeholder={L("Wat heb je meegegeven? Bijv. elke dag nagelriemolie, over 3 weken terug", "What did you advise? e.g. cuticle oil every day, back in 3 weeks", "¿Qué le aconsejaste? p. ej. aceite de cutículas a diario, volver en 3 semanas")}
                    style={{ width: "100%", fontSize: 12, padding: "8px 10px", resize: "vertical", minHeight: 56, fontFamily: "var(--body-font, 'Jost', sans-serif)" }} />
                  <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                    <button type="button" className="btn-primary" data-advice-save style={{ fontSize: 10, padding: "8px 14px", flex: 1 }} onClick={() => saveAdvice(a.id, adviceEdit.text)}>{L("Opslaan", "Save", "Guardar")}</button>
                    <button type="button" className="btn-ghost" style={{ fontSize: 10, padding: "8px 12px" }} onClick={() => setAdviceEdit(null)}>{L("Annuleer", "Cancel", "Cancelar")}</button>
                  </div>
                </div>
              ) : a.visit_advice ? (
                <div data-advice-text role={canEdit ? "button" : undefined} tabIndex={canEdit ? 0 : undefined} onClick={canEdit ? () => setAdviceEdit({ id: a.id, text: a.visit_advice || "" }) : undefined} onKeyDown={canEdit ? (e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setAdviceEdit({ id: a.id, text: a.visit_advice || "" }); } }) : undefined}
                  title={canEdit ? L("Tik om te bewerken", "Tap to edit", "Toca para editar") : undefined}
                  style={{ fontSize: 11, color: c.text, lineHeight: 1.45, whiteSpace: "pre-wrap", wordBreak: "break-word", cursor: canEdit ? "pointer" : "default", display: "flex", gap: 8, alignItems: "flex-start" }}>
                  <span style={{ flex: 1, minWidth: 0 }}>{a.visit_advice}</span>
                  {canEdit && <NavIcon name="edit" size={10} color={c.textMuted} />}
                </div>
              ) : canEdit ? (
                <button type="button" data-advice-add onClick={() => setAdviceEdit({ id: a.id, text: "" })} style={{ width: "100%", background: "transparent", border: `1px dashed ${c.inputBorder}`, borderRadius: 8, padding: "8px 10px", fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: c.textSub, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, fontFamily: "var(--body-font, 'Jost', sans-serif)" }}>
                  <NavIcon name="plus" size={11} color="currentColor" /> {L("Notitie toevoegen", "Add a note", "Añadir nota")}
                </button>
              ) : null}
            </div>
          </div>
        );
      })()}
      {a.status === "confirmed" && mine && (() => {
        // Restyle 16-09 (zoals de eigenaarsapp): één rij tekstknoppen —
        // Voltooid getint in het accent + Prijs / No-show / Annuleer — en de
        // icoonknoppen (Google Agenda, WhatsApp) als vierkantjes rechts
        // eronder. Op de telefoon Voltooid op volle breedte, de rest in één rij.
        const dis = !!processingApptId;
        const cel = { width: "100%", minWidth: 0, fontSize: 10, padding: "9px 4px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", opacity: dis ? 0.5 : 1 };
        const icoon = { width: 32, height: 32, flexShrink: 0, borderRadius: 8, background: "transparent", cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", opacity: dis ? 0.5 : 1, padding: 0, textDecoration: "none" };
        const n = showMoney ? 3 : 2;
        return (
          <div data-appt-actions style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
            <div data-appt-grid style={{ display: "grid", gridTemplateColumns: isMobile ? `repeat(${n}, minmax(0, 1fr))` : `1.5fr ${Array(n).fill("1fr").join(" ")}`, gap: 6 }}>
              <button className="btn-ghost" data-appt-primary style={{ ...cel, gridColumn: isMobile ? "1 / -1" : "auto", color: accent, borderColor: completeFor === a.id ? accent : `${accent}55`, background: `${accent}12`, fontWeight: 600 }} disabled={dis} onClick={() => isFullyPaid(a) ? markComplete(a.id, null) : setCompleteFor(v => v === a.id ? null : a.id)}>{processingApptId === a.id ? "..." : (lang === "nl" ? "Voltooid" : lang === "es" ? "Finalizar" : "Complete")}</button>
              {showMoney && (
                <button className="btn-ghost" style={{ ...cel, ...(priceFor === a.id ? { color: accent, borderColor: accent } : {}) }} disabled={dis}
                  title={lang === "nl" ? "Prijs aanpassen (bv. andere behandeling)" : lang === "es" ? "Ajustar el precio (p. ej. otro tratamiento)" : "Adjust the price (e.g. a different treatment)"}
                  onClick={() => { setPriceInput(String(parseFloat(a.service_price || 0) || 0)); setPriceFor(v => v === a.id ? null : a.id); }}>{lang === "nl" ? "Prijs" : lang === "es" ? "Precio" : "Price"}</button>
              )}
              <button className="btn-ghost" style={{ ...cel, color: c.danger, borderColor: `${c.danger}33`, ...(noShowOpenOf(a) ? {} : { opacity: 0.4 }) }} disabled={dis} aria-disabled={!noShowOpenOf(a) || undefined} onClick={() => markNoShow(a.id)}>{processingApptId === a.id ? "..." : "No-show"}</button>
              <button className="btn-ghost" style={{ ...cel, color: c.danger, borderColor: `${c.danger}33` }} disabled={dis} onClick={() => cancelAppt(a.id)}>{lang === "nl" ? "Annuleer" : lang === "es" ? "Cancelar" : "Cancel"}</button>
            </div>
            <div data-appt-tools style={{ display: "flex", gap: 6, alignItems: "center", justifyContent: "flex-end" }}>
              <button type="button" aria-label={t.addToGoogleCal} title={t.addToGoogleCal} style={{ ...icoon, border: `1px solid ${c.border}`, color: c.textSub }} disabled={dis} onClick={() => {
                const dur = parseInt(a.service_duration || a.duration || 60);
                window.open(getGoogleCalUrl({
                  title: `${a.client_name} — ${a.service_name}`,
                  date: a.date, time: a.time, duration: dur,
                  description: `${a.service_name}\n${a.client_name}${showMoney ? `\n${fmtAmt(cur, a.service_price)}` : ""}`,
                  location: salonProfile.business_name || "",
                  // Tijdzone van de salon (ctz), niet die van het toestel (S1-24).
                  tz: tzFor(salonProfile),
                }), "_blank");
              }}><NavIcon name="calendar" size={13} color="currentColor" /></button>
              {showContact && phoneDigits && (
                <a href={getWhatsAppUrl(a.client_phone, getWhatsAppReminderMsg(lang, { salonName: salonProfile.business_name, clientName: a.client_name, serviceName: a.service_name, date: a.date, time: a.time, countryCode: salonProfile.country_code, timezone: salonProfile.timezone }), salonProfile.country_code)} target="_blank" rel="noopener noreferrer"
                  aria-label="WhatsApp" title="WhatsApp" style={{ ...icoon, border: "1px solid #25D36655", color: "#25a55c" }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893A11.821 11.821 0 0020.885 3.488"/></svg>
                </a>
              )}
            </div>
          </div>
        );
      })()}
      {/* Prijs aanpassen (eigen afspraak): inline veldje, zelfde plek als de
          betaalwijze-kiezer. */}
      {a.status === "confirmed" && mine && priceFor === a.id && (
        <div style={{ marginTop: 8, padding: "10px 12px", borderRadius: 12, background: `${accent}0d`, border: `1px solid ${accent}33` }}>
          <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: c.textLabel, marginBottom: 8 }}>{lang === "nl" ? `Nieuwe prijs (${cur})` : lang === "es" ? `Nuevo precio (${cur})` : `New price (${cur})`}</div>
          <div style={{ display: "flex", gap: 6 }}>
            <input className="input-field" type="number" step="0.01" min="0" inputMode="decimal" value={priceInput} onChange={e => setPriceInput(e.target.value)} style={{ flex: 1, minWidth: 0, fontSize: 13, padding: "8px 10px" }} />
            <button className="btn-primary" style={{ fontSize: 10, padding: "8px 14px", opacity: processingApptId ? 0.5 : 1 }} disabled={!!processingApptId} onClick={() => savePrice(a)}>{processingApptId === a.id ? "..." : (lang === "nl" ? "Opslaan" : lang === "es" ? "Guardar" : "Save")}</button>
            <button className="btn-ghost" style={{ fontSize: 10, padding: "8px 12px" }} onClick={() => setPriceFor(null)}>{lang === "nl" ? "Annuleer" : lang === "es" ? "Cancelar" : "Cancel"}</button>
          </div>
          {paidAmountOf(a) > 0 && (
            <div style={{ fontSize: 10, color: c.textMuted, marginTop: 6, lineHeight: 1.45 }}>
              {lang === "nl" ? `Al betaald: ${fmtAmt(cur, paidAmountOf(a))}. Bij een hogere prijs krijgt de klant alleen het verschil als betaalverzoek.` : lang === "es" ? `Ya pagado: ${fmtAmt(cur, paidAmountOf(a))}. Con un precio más alto, el cliente solo recibe la diferencia como solicitud de pago.` : `Already paid: ${fmtAmt(cur, paidAmountOf(a))}. With a higher price the client only gets the difference as a payment request.`}
            </div>
          )}
        </div>
      )}
      {/* Vooruitbetalen: reservering tot het geld er is. "Betaling ontvangen"
          bevestigt de afspraak en mailt de klant (zie OwnerApp.markPrepaid). */}
      {a.status === "pending_payment" && mine && (
        <div style={{ marginTop: 8 }}>
          <div style={{ fontSize: 11, color: c.warning, marginBottom: 6, lineHeight: 1.45, display: "flex", alignItems: "center", gap: 5 }}>
            <NavIcon name="alerttri" size={11} color={c.warning} />
            {lang === "nl" ? "Vooruitbetaling" : lang === "es" ? "Pago por adelantado" : "Prepayment"}{showMoney ? ` ${fmtAmt(cur, parseFloat(a.service_price || 0))}` : ""}
            {a.payment_due_at ? ` · ${lang === "nl" ? "vervalt" : lang === "es" ? "caduca" : "expires"} ${fmtDueShort(a.payment_due_at)}` : ""}
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button className="btn-ghost" style={{ flex: 1, minWidth: 120, fontSize: 10, padding: "8px", color: accent, borderColor: accent, opacity: processingApptId ? 0.5 : 1 }} disabled={!!processingApptId} onClick={() => markPrepaid(a)}>{processingApptId === a.id ? "..." : (lang === "nl" ? "Betaling ontvangen" : lang === "es" ? "Pago recibido" : "Payment received")}</button>
            <button className="btn-ghost" style={{ fontSize: 10, padding: "8px 12px", color: c.textMuted, borderColor: c.inputBorder /* was `${c.textMuted}33`: hex-alfa achter een rgba() = ongeldige kleur */, opacity: processingApptId ? 0.5 : 1 }} disabled={!!processingApptId} onClick={() => cancelAppt(a.id)}>{lang === "nl" ? "Annuleer" : lang === "es" ? "Cancelar" : "Cancel"}</button>
          </div>
        </div>
      )}
      {/* Betaalwijze-kiezer bij Voltooid — de afspraak wordt pas na de keuze
          echt afgerond. */}
      {a.status === "confirmed" && mine && completeFor === a.id && (
        <div style={{ marginTop: 8, padding: "10px 12px", borderRadius: 12, background: `${accent}0d`, border: `1px solid ${accent}33` }}>
          <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: c.textLabel, marginBottom: 8 }}>{isPartlyPaid(a) ? (lang === "nl" ? `Nog ${showMoney ? `${fmtAmt(cur, outstandingOf(a))} ` : "een bedrag "}open. Hoe is de rest betaald?` : lang === "es" ? `${showMoney ? `Quedan ${fmtAmt(cur, outstandingOf(a))}` : "Queda un resto"}. ¿Cómo se pagó el resto?` : `${showMoney ? `${fmtAmt(cur, outstandingOf(a))} still open` : "Remainder open"}. How was the rest paid?`) : (lang === "nl" ? "Hoe is er betaald?" : lang === "es" ? "¿Cómo se pagó?" : "How was it paid?")}</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            {[
              ["cash", payMethodLabel("cash")],
              ["pin", payMethodLabel("pin")],
              ["transfer", payMethodLabel("transfer")],
              [null, lang === "nl" ? "Later / factuur" : lang === "es" ? "Después / factura" : "Later / invoice"],
            ].map(([pm, label]) => (
              <button key={pm || "later"} className="btn-ghost" style={{ padding: "8px 6px", fontSize: 10, display: "inline-flex", alignItems: "center", justifyContent: "center", whiteSpace: "nowrap", opacity: processingApptId ? 0.5 : 1, ...(pm ? { color: accent, borderColor: `${accent}55` } : {}) }} disabled={!!processingApptId} onClick={() => markComplete(a.id, pm)}>{label}</button>
            ))}
          </div>
        </div>
      )}
      {/* Betaalstand (zie OwnerApp): deels betaald → open bedrag + "Restbetaling
          ontvangen"; te veel betaald → terugbetalen; anders "Betaald · wijze". */}
      {(a.status === "completed" || a.status === "confirmed") && (() => {
        // Omzet verborgen: geen bedragen, geen terugbetaal-blok (dat werd bij
        // elke betaalde afspraak "te veel betaald", audit S1-06). Alleen de
        // stand die de RPC als pay_state meestuurt.
        if (!showMoney) {
          if (a.pay_state === "partial") return (
            <div style={{ marginTop: 8 }}>
              <div style={{ fontSize: 11, color: c.warning, display: "flex", alignItems: "center", gap: 5, marginBottom: 6 }}>
                <NavIcon name="alerttri" size={11} color={c.warning} />
                {L3("Vooruitbetaald, restbetaling open", "Paid in advance, remainder open", "Pagado por adelantado, resto pendiente")}
              </div>
              {mine && <button className="btn-ghost" style={{ fontSize: 10, padding: "8px 14px", color: accent, borderColor: accent, opacity: processingApptId ? 0.5 : 1 }} disabled={!!processingApptId} onClick={() => markPrepaid(a)}>{processingApptId === a.id ? "..." : L3("Restbetaling ontvangen", "Remainder received", "Resto recibido")}</button>}
            </div>
          );
          if (a.pay_state !== "paid") return null;
          return (
            <div style={{ fontSize: 11, color: c.success, marginTop: 8, display: "inline-flex", alignItems: "center", gap: 5 }}>
              <NavIcon name="check" size={11} color={c.success} />
              {L3("Betaald", "Paid", "Pagado")}{payMethodLabel(a.payment_method) ? ` · ${payMethodLabel(a.payment_method)}` : ""}
            </div>
          );
        }
        const paid = paidAmountOf(a), open = outstandingOf(a);
        if (paid <= 0) return null;
        const amt = (n) => showMoney ? `${fmtAmt(cur, n)}` : "";
        if (open > 0.005) return (
          <div style={{ marginTop: 8 }}>
            <div style={{ fontSize: 11, color: c.warning, display: "flex", alignItems: "center", gap: 5, marginBottom: 6 }}>
              <NavIcon name="alerttri" size={11} color={c.warning} />
              {showMoney
                ? (lang === "nl" ? `Vooruitbetaald ${amt(paid)} · nog ${amt(open)} open` : lang === "es" ? `Pagado por adelantado ${amt(paid)} · quedan ${amt(open)}` : `Paid in advance ${amt(paid)} · ${amt(open)} still open`)
                : (lang === "nl" ? "Vooruitbetaald, restbetaling open" : lang === "es" ? "Pagado por adelantado, resto pendiente" : "Paid in advance, remainder open")}
            </div>
            {mine && <button className="btn-ghost" style={{ fontSize: 10, padding: "8px 14px", color: accent, borderColor: accent, opacity: processingApptId ? 0.5 : 1 }} disabled={!!processingApptId} onClick={() => markPrepaid(a)}>{processingApptId === a.id ? "..." : (lang === "nl" ? "Restbetaling ontvangen" : lang === "es" ? "Resto recibido" : "Remainder received")}</button>}
          </div>
        );
        if (open < -0.005) return (
          <div style={{ marginTop: 8 }}>
            <div style={{ fontSize: 11, color: c.warning, display: "flex", alignItems: "center", gap: 5, marginBottom: 6 }}>
              <NavIcon name="alerttri" size={11} color={c.warning} />
              {showMoney
                ? (lang === "nl" ? `Te veel betaald: ${amt(-open)} terug te betalen` : lang === "es" ? `Pagado de más: devolver ${amt(-open)}` : `Overpaid: ${amt(-open)} to refund`)
                : (lang === "nl" ? "Te veel betaald, terugbetalen" : lang === "es" ? "Pagado de más, devolver" : "Overpaid, refund due")}
            </div>
            {mine && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <button className="btn-ghost" style={{ fontSize: 10, padding: "8px 14px", color: accent, borderColor: accent, opacity: processingApptId ? 0.5 : 1 }} disabled={!!processingApptId} onClick={() => recordRefund(a)}>{processingApptId === a.id ? "..." : (lang === "nl" ? "Terugbetaald" : lang === "es" ? "Devuelto" : "Refunded")}</button>
                {showContact && phoneDigits && (
                  <a href={getWhatsAppUrl(a.client_phone, getWhatsAppRefundMsg(lang, { clientName: a.client_name, salonName: salonProfile.business_name, amount: -open, countryCode: salonProfile.country_code }), salonProfile.country_code)} target="_blank" rel="noopener noreferrer"
                    className="btn-ghost" style={{ fontSize: 10, padding: "8px 12px", color: "#25D366", borderColor: "#25D36633", textDecoration: "none" }}
                    title={lang === "nl" ? "Rekeningnummer vragen via WhatsApp" : lang === "es" ? "Pedir el número de cuenta por WhatsApp" : "Ask for the account number via WhatsApp"}>WhatsApp</a>
                )}
              </div>
            )}
          </div>
        );
        if (!a.paid_at) return null;
        return (
          <div style={{ fontSize: 11, color: c.success, marginTop: 8, display: "inline-flex", alignItems: "center", gap: 5 }}>
            <NavIcon name="check" size={11} color={c.success} />
            {lang === "nl" ? "Betaald" : lang === "es" ? "Pagado" : "Paid"}{payMethodLabel(a.payment_method) ? ` · ${payMethodLabel(a.payment_method)}` : ""}
          </div>
        );
      })()}
    </div>
  );
  };

  // Staat de medewerker op een scherm dat de eigenaar zojuist heeft
  // afgeschermd? Val terug op een zichtbaar scherm i.p.v. een lege pagina.
  useEffect(() => {
    if (!canInvoice && view === "facturen") setView("dashboard");
    if (!canInvoice && staffSettingsTab === "facturatie") setStaffSettingsTab("werktijden");
    if (!canEditServices && staffSettingsTab === "diensten") setStaffSettingsTab("werktijden");
  }, [canInvoice, canEditServices, view, staffSettingsTab]);

  // Tabblad Werktijden open: de actuele stand van de schakelaars en haar
  // werktijden opnieuw lezen, zodat ze ziet wat de eigenaar instelde. Een
  // aanpassing die ze nog niet opsloeg laten we staan, behalve als ze haar
  // werktijden niet meer mag instellen (dan toont de kaart alleen de database).
  // Facturen en Facturatie vragen de stand ook op ("Facturen versturen").
  useEffect(() => {
    const opent = view === "facturen" || (view === "instellingen" && (staffSettingsTab === "werktijden" || staffSettingsTab === "facturatie"));
    if (!opent) return;
    checkStaffRightsLive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, staffSettingsTab]);
  useEffect(() => {
    if (view !== "instellingen" || staffSettingsTab !== "werktijden") return;
    if (canSetHours && JSON.stringify(whForm || {}) !== JSON.stringify(myStaff.working_hours || {})) return;
    refreshMyHours(!canSetHours);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, staffSettingsTab, canSetHours]);

  // Nieuwe afspraak: kop-knop op desktop, snelle-actie-tegel (restyle 16-09) en
  // sinds 06-12-2026 ook in de agenda op de telefoon. Vanuit de agenda komt de
  // gekozen dag mee (een dag in het verleden wordt vandaag); een klik-event als
  // argument telt niet als datum.
  const openAddAppt = (day) => { const today = fmt(salonToday()); setShowAddAppt(true); setAddApptDone(false); setAddApptForm({ service_id: "", variant_id: "", date: typeof day === "string" && day > today ? day : today, time: "", client_name: "", client_email: "", client_phone: "", client_birthday: "", notify_client: true, lang: salonLangOf(salonProfile) }); };

  const navItems = [
    ["dashboard", "dashboard", t.dashboard],
    ["agenda", "planning", t.agenda], // zelfde icoon als Planning in Instellingen (11-12-2026)
    ["klanten", "user", t.customers || (lang === "nl" ? "Klanten" : lang === "es" ? "Clientes" : "Clients")],
    ...(canInvoice ? [["facturen", "facturen", t.invoices]] : []),
    ["instellingen", "instellingen", t.settings]
  ];

  // Installeerbalk: op mobiel als eerste rij BINNEN de app-schil (zoals
  // OwnerApp sinds 25-09): ervoor maakte hij in Safari de pagina hoger dan de
  // 100dvh-schil, waardoor de hele schil kon verschuiven.
  const installPrompt = (
    <InstallAppPrompt
      dismissKey="vellu_install_dismissed_staff"
      title={lang === "nl" ? "Installeer Vellu" : lang === "es" ? "Instalar Vellu" : "Install Vellu"}
      subtitle={lang === "nl" ? "Snelle toegang tot je agenda" : lang === "es" ? "Acceso rápido a tu agenda" : "Quick access to your agenda"}
      lang={lang} c={c}
    />
  );

  return (
    <Layout accent={accent} rawAccent={salonProfile.accent_color} appRing>
      <PullToRefresh lang={lang} accent={accent} />

      <ToastContainer toasts={toast.toasts} />
      <ConfirmModal state={confirmState} onYes={confirmYes} onNo={confirmNo} lang={lang} ring />
      {greeting && <GreetingModal lang={lang} c={c} accent={accent} country={salonProfile.country_code} region={salonProfile.tax_region} onClose={() => { setGreeting(false); greetingSeen(whatsNewId); }} />}
      {whatsNew && <WhatsNewModal releases={whatsNew} lang={lang} c={c} accent={accent} onClose={closeWhatsNew} />}
      {/* Mobile-only PWA install banner — staff are Vellu users just like
          owners (they open their agenda daily), so they get the same install
          nudge. Deliberately NOT shown to salon clients (see ClientApp). */}
      {!isMobile && installPrompt}
      {/* Wrapper: on desktop, use fixed 100dvh + overflow:hidden so the sidebar
          stays put while only the main pane scrolls. On mobile, use natural page
          scroll — nesting a scroll container inside 100dvh prevents iOS Safari
          from collapsing its URL bar (see also ClientApp mobile booking flow). */}
      {/* Mobiel = app-shell-kolom met vaste hoogte: content scrolt in een eigen
          gebied en de onderbalk is een gewone flex-sibling — geen fixed meer,
          dus de iOS zwevende-balk-bug heeft niets meer om te raken (30-08). */}
      <div ref={isMobile ? markAppShell : undefined} data-app-shell={isMobile ? "" : undefined} style={{ display: "flex", ...(isMobile ? { height: "100dvh", overflow: "hidden", flexDirection: "column" } : { height: "100dvh", overflow: "hidden" }), background: c.bg, fontFamily: "var(--body-font, 'Jost', sans-serif)", color: c.text }}>
        {isMobile && <div style={{ flexShrink: 0 }}>{installPrompt}</div>}
        {/* Bovenbalk op de telefoon (30-12-2026), dezelfde als in OwnerApp. Taal en
            licht/donker stonden alleen in de zijbalk, en die is er op een telefoon
            niet. data-app-header: geen paginaveeg, zie makeCSS. */}
        {isMobile && (
          <div data-app-header style={{ flexShrink: 0, zIndex: 50, padding: "max(8px, env(safe-area-inset-top, 8px)) 14px 8px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, background: c.bg, borderBottom: `1px solid ${c.border}` }}>
            <div style={{ flex: 1, minWidth: 0, fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 18, fontWeight: 400, letterSpacing: "0.06em", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{salonProfile.business_name}</div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
              <ThemeToggle /><LangToggle lang={lang} setLang={setLang} />
            </div>
          </div>
        )}
        {/* Desktop Sidebar */}
        {!isMobile && (
          <aside style={{
            width: 260,
            borderRight: "1px solid " + c.border,
            display: "flex",
            flexDirection: "column",
            position: "fixed",
            top: 0, left: 0, bottom: 0,
            background: c.bg,
            zIndex: 50,
            flexShrink: 0
          }}>
            {/* Sidebar Header */}
            <div style={{ padding: "18px 24px 14px", borderBottom: "1px solid " + c.border, flexShrink: 0 }}>
              <div style={{ fontFamily: "var(--body-font, 'Jost', sans-serif)", fontSize: 22, fontWeight: 300, letterSpacing: "0.18em" }}>vellu</div>
            </div>

            {/* Medewerkerskaart (restyle 16-09, zoals de salonkaart in de
                eigenaarsapp): foto of initiaal, naam + salon · rol, en de
                boekingslink met oog (bekijken) en schakel (kopiëren). */}
            {(() => {
              const iconBtn = { width: 28, height: 28, borderRadius: 6, border: `1px solid ${c.border}`, background: c.bgCard, color: c.textSub, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: 0, flexShrink: 0 };
              const initiaal = (myStaff.name || "?").trim().charAt(0).toUpperCase();
              return (
                <div style={{ padding: "12px 12px 0", flexShrink: 0 }}>
                  <div className="vl-card" data-staff-card style={{ padding: 12 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: salonProfile.slug ? 10 : 0 }}>
                      {myStaff.avatar_url
                        ? <img src={myStaff.avatar_url} alt="" style={{ width: 38, height: 38, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />
                        : <div aria-hidden="true" style={{ width: 38, height: 38, borderRadius: 10, background: `${accent}18`, color: accent, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 19, flexShrink: 0 }}>{initiaal}</div>}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 500, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{myStaff.name}</div>
                        <div style={{ fontSize: 10, color: c.textLabel, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{salonProfile.business_name}{myStaff.role ? ` · ${myStaff.role}` : ""}</div>
                      </div>
                    </div>
                    {salonProfile.slug && (
                      <div data-staff-link style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 5px 5px 10px", borderRadius: 8, background: c.inputBg, border: `1px solid ${c.border}` }}>
                        <span style={{ flex: 1, minWidth: 0, fontSize: 10, color: c.textSub, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>vellu.cc/{salonProfile.slug}</span>
                        <button type="button" aria-label={lang === "nl" ? "Bekijk boekingspagina" : lang === "es" ? "Ver página de reservas" : "View booking page"} title={lang === "nl" ? "Open de boekingspagina in een nieuw tabblad" : lang === "es" ? "Abrir la página de reservas en una pestaña nueva" : "Open the booking page in a new tab"}
                          onClick={() => window.open(`/${salonProfile.slug}`, "_blank", "noopener,noreferrer")} style={iconBtn}><NavIcon name="eye" size={13} color="currentColor" /></button>
                        <button type="button" aria-label={lang === "nl" ? "Kopieer boekingslink" : lang === "es" ? "Copiar enlace de reservas" : "Copy booking link"} title={copied ? (lang === "nl" ? "Gekopieerd" : lang === "es" ? "Copiado" : "Copied") : (lang === "nl" ? "Kopieer boekingslink" : lang === "es" ? "Copiar enlace de reservas" : "Copy booking link")}
                          onClick={copyLink} style={{ ...iconBtn, borderColor: copied ? c.success : c.border, color: copied ? c.success : c.textSub }}><NavIcon name={copied ? "check" : "link"} size={13} color="currentColor" /></button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Navigation */}
            <nav style={{ flex: 1, minHeight: 0, padding: "12px 12px", overflowY: "auto" }}>
              {navItems.map(([k, icon, label]) => (
                <div key={k} className="nav-item" role="tab" tabIndex={0} aria-selected={view === k} onClick={() => setView(k)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setView(k); } }} style={{
                  display: "flex", alignItems: "center", gap: 14, padding: "11px 16px", borderRadius: 8,
                  cursor: "pointer", marginBottom: 3,
                  background: view === k ? `${accent}12` : "transparent",
                  border: `1px solid ${view === k ? `${accent}22` : "transparent"}`,
                  transition: "all 0.2s"
                }}>
                  <NavIcon name={icon} size={18} color={view === k ? accent : c.textLabel} />
                  <span style={{ fontSize: 13, fontWeight: view === k ? 600 : 400, color: view === k ? accent : c.textSub, letterSpacing: "0.02em" }}>{label}</span>
                </div>
              ))}
            </nav>

            {/* Sidebar Footer */}
            <div style={{ padding: "12px 20px", borderTop: "1px solid " + c.border, flexShrink: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <ThemeToggle /><LangToggle lang={lang} setLang={setLang} />
              </div>
              <button className="btn-ghost" style={{ width: "100%", marginTop: 4, fontSize: 11, color: c.textLabel, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }} onClick={logoutGuarded}>
                <NavIcon name="logout" size={14} color={c.textLabel} />{t.logout}
              </button>
            </div>
          </aside>
        )}

        {/* Main content — desktop uses its own scroll pane so the fixed sidebar
            stays put; mobile inherits the body's natural scroll. */}
        <div ref={scrollPaneRef} style={{ flex: 1, marginLeft: isMobile ? 0 : 260, padding: isMobile ? "16px 14px 100px" : "30px 40px", overflowX: "hidden", ...(isMobile ? { minHeight: 0, overflowY: "auto", WebkitOverflowScrolling: "touch", overscrollBehavior: "contain" } : { overflowY: "auto", WebkitOverflowScrolling: "touch", overscrollBehavior: "contain" }) }}>
          <div style={{ maxWidth: isMobile ? "100%" : 960, margin: "0 auto" }}>
          {!isMobile && (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 28, gap: 16, flexWrap: "wrap" }}>
              <div>
                <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 28, fontWeight: 300 }}>{view === "dashboard" ? t.dashboard : view === "agenda" ? t.agenda : view === "klanten" ? (t.customers || (lang === "nl" ? "Klanten" : lang === "es" ? "Clientes" : "Clients")) : view === "facturen" ? t.invoices : t.settings}</div>
                <div style={{ fontSize: 12, color: c.textSub }}>{t.staffWelcome}, {myStaff.name}</div>
              </div>
              {(view === "dashboard" || view === "agenda") && (
                <button className="btn-primary" data-header-add style={{ width: "auto", fontSize: 11, padding: "11px 18px", display: "inline-flex", alignItems: "center", gap: 8 }} onClick={openAddAppt}>
                  <NavIcon name="plus" size={14} color={c.btnOnDark} /> {t.addAppointment}
                </button>
              )}
            </div>
          )}
          {/* DASHBOARD */}
          {view === "dashboard" && (() => {
            const now = salonToday();
            const weekAgo = new Date(now); weekAgo.setDate(now.getDate() - 7);
            const monthAgo = new Date(now); monthAgo.setDate(now.getDate() - 30);
            const prevWeekStart = new Date(now); prevWeekStart.setDate(now.getDate() - 14);
            const weekRevenue = completedAppts.filter(a => parseDate(a.date) >= weekAgo).reduce((s, a) => s + myShare(a), 0);
            const prevWeekRevenue = completedAppts.filter(a => parseDate(a.date) >= prevWeekStart && parseDate(a.date) < weekAgo).reduce((s, a) => s + myShare(a), 0);
            const monthRevenue = completedAppts.filter(a => parseDate(a.date) >= monthAgo).reduce((s, a) => s + myShare(a), 0);
            const weekChange = prevWeekRevenue > 0 ? Math.round(((weekRevenue - prevWeekRevenue) / prevWeekRevenue) * 100) : 0;
            const todayRevenue = todayAppts.reduce((s, a) => s + scopedPrice(a), 0);
            const todayDate = now.toLocaleDateString(lang === "nl" ? "nl-NL" : lang === "es" ? "es-ES" : "en-US", { weekday: "long", day: "numeric", month: "long" });

            // Daily revenue for sparklines
            const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
            const revByDay = {};
            completedAppts.forEach(a => {
              const d = parseDate(a.date);
              revByDay[dayKey(d)] = (revByDay[dayKey(d)] || 0) + myShare(a);
            });
            const weekDaily = [];
            for (let i = 6; i >= 0; i--) {
              const d = new Date(now); d.setDate(now.getDate() - i);
              weekDaily.push(revByDay[dayKey(d)] || 0);
            }
            const monthDaily = [];
            for (let i = 29; i >= 0; i--) {
              const d = new Date(now); d.setDate(now.getDate() - i);
              monthDaily.push(revByDay[dayKey(d)] || 0);
            }
            const sparkline = (data, color) => {
              if (!data || data.length < 2) return null;
              const W = 200, H = 80, pad = 4;
              const max = Math.max(...data, 1);
              const min = Math.min(...data);
              const range = max - min || 1;
              const pts = data.map((v, i) => {
                const x = pad + (i / (data.length - 1)) * (W - pad * 2);
                const y = pad + (H - pad * 2) - ((v - min) / range) * (H - pad * 2);
                return { x, y };
              });
              const linePath = pts.reduce((acc, p, i) => {
                if (i === 0) return `M${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                const prev = pts[i - 1];
                const cx1 = prev.x + (p.x - prev.x) / 2;
                const cy1 = prev.y;
                const cx2 = prev.x + (p.x - prev.x) / 2;
                const cy2 = p.y;
                return `${acc} C${cx1.toFixed(1)},${cy1.toFixed(1)} ${cx2.toFixed(1)},${cy2.toFixed(1)} ${p.x.toFixed(1)},${p.y.toFixed(1)}`;
              }, "");
              const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${H - pad} L${pts[0].x.toFixed(1)},${H - pad} Z`;
              const lastPt = pts[pts.length - 1];
              const gradId = "staff-spark-" + color.replace(/[^a-z0-9]/gi, "") + "-" + data.length;
              return (
                <svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ display: "block" }}>
                  <defs>
                    <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={color} stopOpacity="0.28" />
                      <stop offset="100%" stopColor={color} stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path d={areaPath} fill={`url(#${gradId})`} />
                  <path d={linePath} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                  <circle cx={lastPt.x} cy={lastPt.y} r="3" fill={color} vectorEffect="non-scaling-stroke" />
                </svg>
              );
            };

            return (
            <div className="fade-up">
              {isMobile && <PTitle sub={`${t.staffWelcome}, ${myStaff.name}`}>{t.dashboard}</PTitle>}
              {staffChips}

              {/* KPI-tegels bovenaan (restyle 16-09, zelfde taal als de
                  eigenaarsapp): week, maand en totaal — alleen als de eigenaar
                  omzet voor het team aan heeft staan. */}
              {showMoney && (() => {
                const tile = ({ key, icon, label, sub, value, chip, body, valueColor, style }) => (
                  <div key={key} className="vl-card" style={{ padding: isMobile ? 14 : "16px 18px", display: "flex", flexDirection: "column", gap: 10, minWidth: 0, ...style }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                      <span className="vl-ico-tile"><NavIcon name={icon} size={15} color="currentColor" /></span>
                      <div style={{ textAlign: "right", minWidth: 0 }}>
                        <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: c.textLabel }}>{label}</div>
                        {sub && <div style={{ fontSize: 9, color: c.textMuted, letterSpacing: "0.06em", textTransform: "uppercase" }}>{sub}</div>}
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                      <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: isMobile ? 24 : 28, fontWeight: 300, color: valueColor || accent, lineHeight: 1 }}>{value}</div>
                      {chip}
                    </div>
                    {body}
                  </div>
                );
                const weekChip = weekChange !== 0 ? (
                  <div style={{ fontSize: 10, color: weekChange > 0 ? c.success : c.danger, display: "inline-flex", alignItems: "center", gap: 3, padding: "2px 8px", borderRadius: 6, background: weekChange > 0 ? `${c.success}18` : `${c.danger}18`, border: `1px solid ${weekChange > 0 ? c.success : c.danger}33`, whiteSpace: "nowrap" }}>
                    {glyph(weekChange > 0 ? "up" : "down", 10)} {Math.abs(weekChange)}%
                  </div>
                ) : null;
                const behandelingen = lang === "nl" ? "behandelingen" : lang === "es" ? "tratamientos" : "treatments";
                return (
                  <div data-dash-tiles style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(3, minmax(0, 1fr))", gap: isMobile ? 10 : 14, marginBottom: isMobile ? 14 : 18 }}>
                    {tile({ key: "week", icon: "money", label: lang === "nl" ? "Deze week" : lang === "es" ? "Esta semana" : "This week", sub: lang === "nl" ? "7 dagen" : lang === "es" ? "7 días" : "7 days", value: fmtWhole(weekRevenue), chip: weekChip, body: <div style={{ height: 44 }}>{sparkline(weekDaily, accent)}</div> })}
                    {tile({ key: "month", icon: "analytics", label: lang === "nl" ? "Deze maand" : lang === "es" ? "Este mes" : "This month", sub: lang === "nl" ? "30 dagen" : lang === "es" ? "30 días" : "30 days", value: fmtWhole(monthRevenue), body: <div style={{ height: 44 }}>{sparkline(monthDaily, accent)}</div> })}
                    {/* De app laadt 90 dagen terug; "Tot nu toe" beloofde meer (S1-15). */}
                    {tile({ key: "total", icon: "star2", label: t.totalEarnings, sub: lang === "nl" ? "Laatste 90 dagen" : lang === "es" ? "Últimos 90 días" : "Last 90 days", value: fmtWhole(totalEarnings), valueColor: c.text, style: isMobile ? { gridColumn: "1 / -1" } : undefined,
                      body: <div style={{ height: 44, display: "flex", alignItems: "flex-end", fontSize: 10, color: c.textMuted }}>{completedAppts.length} {behandelingen}</div> })}
                  </div>
                );
              })()}

              {/* Mijn beoordeling (02-12-2026): haar eigen sterren uit
                  staff_my_reviews. Buiten showMoney (sterren zijn geen omzet) en
                  los van de teamchips: hier staat altijd alleen haar eigen
                  beoordeling. */}
              {(() => {
                const STAR = "M10 1l2.39 4.84 5.34.78-3.87 3.77.91 5.32L10 13.28l-4.77 2.43.91-5.32L2.27 6.62l5.34-.78L10 1z";
                const n = myReviews.length;
                const avg = n > 0 ? myReviews.reduce((s, r) => s + (Number(r.rating) || 0), 0) / n : 0;
                const avgLabel = n > 0 ? avg.toLocaleString(dateLocale(lang), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : "—";
                const countLabel = `${n} ${n === 1 ? L3("beoordeling", "review", "reseña") : L3("beoordelingen", "reviews", "reseñas")}`;
                // Anoniem: alleen maand + jaar, nooit een dag. De server levert dan
                // de 1e van de maand; lees jaar en maand uit de tekst zelf, anders
                // valt hij in een zone ten westen van UTC in de vorige maand.
                const dateOf = (r) => {
                  try {
                    if (r.anonymous) {
                      const m = /^(\d{4})-(\d{2})/.exec(String(r.created_at || ""));
                      return m ? new Date(Date.UTC(+m[1], +m[2] - 1, 15)).toLocaleDateString(dateLocale(lang), { month: "long", year: "numeric", timeZone: "UTC" }) : "";
                    }
                    return new Date(r.created_at).toLocaleDateString(dateLocale(lang), { day: "numeric", month: "short", year: "numeric", timeZone: tzFor(salonProfile) });
                  } catch { return ""; }
                };
                const visible = myReviewsAll ? myReviews : myReviews.slice(0, 5);
                return (
                  <div className="vl-card" data-dash-rating style={{ padding: isMobile ? 14 : "16px 18px", marginBottom: isMobile ? 14 : 18 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                      <span className="vl-ico-tile"><NavIcon name="star2" size={15} color="currentColor" /></span>
                      <div style={{ flex: "1 1 160px", minWidth: 0 }}>
                        <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: c.textLabel }}>{L3("Mijn beoordeling", "My rating", "Mi valoración")}</div>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 6, flexWrap: "wrap" }}>
                          <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: isMobile ? 24 : 28, fontWeight: 300, color: c.text, lineHeight: 1, display: "flex", alignItems: "center", gap: 6 }}>
                            {avgLabel}
                            <svg width={16} height={16} viewBox="0 0 20 20" fill={accent} aria-hidden="true"><path d={STAR} /></svg>
                          </div>
                          <div style={{ fontSize: 11, color: c.textMuted }}>{n > 0 ? countLabel : L3("Nog geen beoordelingen", "No reviews yet", "Aún no hay reseñas")}</div>
                        </div>
                      </div>
                      {n > 0 && (
                        <button type="button" className="btn-ghost" data-my-reviews-toggle aria-expanded={myReviewsOpen} onClick={() => { setMyReviewsOpen(v => !v); setMyReviewsAll(false); }}
                          style={{ fontSize: 11, padding: "10px 14px", display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                          {glyph(myReviewsOpen ? "chevUp" : "chevDown", 12)}
                          {myReviewsOpen ? L3("Verberg reviews", "Hide reviews", "Ocultar reseñas") : `${L3("Toon reviews", "Show reviews", "Ver reseñas")} (${n})`}
                        </button>
                      )}
                    </div>
                    {myReviewsOpen && n > 0 && (
                      <div style={{ marginTop: 14 }}>
                        {visible.map(r => {
                          const noName = r.anonymous || !String(r.client_name || "").trim();
                          return (
                            <div key={r.id} style={{ padding: "12px 0", borderTop: `1px solid ${c.border}` }}>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 4 }}>
                                <span style={{ fontWeight: 500, fontSize: 13, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", ...(noName ? { fontStyle: "italic", color: c.textSub } : {}) }}>{noName ? t.anonymousClient : r.client_name}</span>
                                <span role="img" aria-label={`${r.rating}/5`} style={{ color: accent, display: "inline-flex", gap: 1, flexShrink: 0 }}>
                                  {[1, 2, 3, 4, 5].map(i => (
                                    <svg key={i} width="12" height="12" viewBox="0 0 20 20" fill={i <= r.rating ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true"><path d={STAR} /></svg>
                                  ))}
                                </span>
                              </div>
                              {r.comment && <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.5, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{r.comment}</div>}
                              <div style={{ fontSize: 10, color: c.textMuted, marginTop: 4 }}>{dateOf(r)}</div>
                            </div>
                          );
                        })}
                        {n > 5 && (
                          <div style={{ display: "flex", justifyContent: "center", paddingTop: 10, borderTop: `1px solid ${c.border}` }}>
                            <button type="button" className="btn-ghost" onClick={() => setMyReviewsAll(v => !v)}
                              style={{ fontSize: 11, padding: "10px 18px", display: "flex", alignItems: "center", gap: 8 }}>
                              {glyph(myReviewsAll ? "chevUp" : "chevDown", 12)}
                              {myReviewsAll ? L3("Toon minder", "Show less", "Mostrar menos") : L3(`Toon meer (nog ${n - 5})`, `Show more (${n - 5} left)`, `Mostrar más (quedan ${n - 5})`)}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Vandaag (links) naast snelle acties + populairste behandelingen
                  (rechts); de kolommen rekken tot dezelfde hoogte. */}
              <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1.45fr 1fr", gap: isMobile ? 14 : 18, marginBottom: 22, alignItems: "stretch" }}>
                {/* Vandaag — de hoofdkaart */}
                <div className="vl-card" data-dash-today style={{ padding: isMobile ? "16px 14px" : "20px 22px", position: "relative", overflow: "hidden", display: "flex", flexDirection: "column" }}>
                  <div style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse 60% 80% at 100% 0%, ${accent}10 0%, transparent 55%)`, pointerEvents: "none" }} />
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14, position: "relative" }}>
                    <div>
                      <div style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel, marginBottom: 4 }}>{t.today}</div>
                      <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 26, fontWeight: 300, color: c.text, lineHeight: 1.15 }}>
                        {todayAppts.length} {todayAppts.length === 1 ? (lang === "nl" ? "afspraak" : lang === "es" ? "cita" : "appointment") : (lang === "nl" ? "afspraken" : lang === "es" ? "citas" : "appointments")}
                      </div>
                      <div style={{ fontSize: 11, color: c.textMuted, marginTop: 3, textTransform: "capitalize" }}>{todayDate}</div>
                    </div>
                    {showMoney && todayAppts.length > 0 && (
                      <div style={{ textAlign: "right" }}>
                        <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: c.textLabel, marginBottom: 4 }}>{lang === "nl" ? "Verwacht" : lang === "es" ? "Previsto" : "Expected"}</div>
                        <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 22, fontWeight: 300, color: accent }}>{fmtWhole(todayRevenue)}</div>
                      </div>
                    )}
                  </div>
                  {todayAppts.length === 0 ? (
                    <div style={{ textAlign: "center", padding: "18px 0 6px", color: c.textMuted, position: "relative", flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center" }}>
                      <div style={{ marginBottom: 10, opacity: 0.5 }}><NavIcon name="calendar" size={28} color={c.textMuted} /></div>
                      <div style={{ fontSize: 12 }}>{t.noTodayAppts}</div>
                      <div style={{ fontSize: 11, color: accent, cursor: "pointer", marginTop: 10, display: "inline-flex", alignItems: "center", gap: 4 }} onClick={() => setView("agenda")}>{lang === "nl" ? "Bekijk agenda" : lang === "es" ? "Ver agenda" : "View agenda"} {glyph("right", 10)}</div>
                    </div>
                  ) : (
                    <div style={{ position: "relative" }}>
                      {todayAppts.slice(0, 3).map(a => renderApptCard(a))}
                      {todayAppts.length > 3 && (
                        <div style={{ fontSize: 11, color: accent, cursor: "pointer", marginTop: 8, display: "flex", alignItems: "center", justifyContent: "center", gap: 4 }} onClick={() => setView("agenda")}>
                          + {todayAppts.length - 3} {lang === "nl" ? "meer · Bekijk alles" : lang === "es" ? "más · Ver todo" : "more · View all"} {glyph("right", 10)}
                        </div>
                      )}
                    </div>
                  )}
                </div>


                {/* Rechts: snelle acties als tegels — + Afspraak op volle breedte,
                    daaronder Bekijk/Kopieer boekingslink, Exporteer agenda en
                    Koppel telefoon-agenda. */}
                <div data-dash-right style={{ display: "flex", flexDirection: "column", gap: isMobile ? 14 : 18, minWidth: 0 }}>
                  {(() => {
                    const L = (nl, en, es) => lang === "nl" ? nl : lang === "es" ? es : en;
                    const acties = [
                      { key: "add", primary: true, icon: "plus", label: t.addAppointment, onClick: openAddAppt },
                      ...(salonProfile.slug ? [
                        { key: "preview", icon: "eye", label: isMobile ? L("Bekijk", "Preview", "Ver") : L("Bekijk boekingspagina", "View booking page", "Ver página de reservas"), title: L("Open de boekingspagina in een nieuw tabblad", "Open the booking page in a new tab", "Abre la página de reservas en una pestaña nueva"), onClick: () => window.open(`/${salonProfile.slug}`, "_blank", "noopener,noreferrer") },
                        { key: "copy", icon: copied ? "check" : "link", label: copied ? L("Gekopieerd", "Copied", "Copiado") : (isMobile ? L("Kopieer link", "Copy link", "Copiar enlace") : L("Kopieer boekingslink", "Copy booking link", "Copiar enlace de reservas")), title: L("Kopieer de link naar de boekingspagina", "Copy the link to the booking page", "Copiar el enlace a la página de reservas"), onClick: copyLink },
                      ] : []),
                      { key: "phone", icon: "planning", label: isMobile ? L("Telefoon-agenda", "Phone calendar", "Calendario móvil") : L("Koppel telefoon-agenda", "Link phone calendar", "Calendario del móvil"), title: L("Abonneer je telefoon-agenda — nieuwe afspraken verschijnen er vanzelf", "Subscribe your phone's calendar — new appointments appear automatically", "Suscribe el calendario de tu teléfono — las citas nuevas aparecen solas"),
                        onClick: () => { setView("instellingen"); setStaffSettingsTab("werktijden"); setTimeout(() => { try { document.getElementById("staff-cal-feed-card")?.scrollIntoView({ behavior: "smooth", block: "start" }); } catch { /* older browsers */ } }, 400); } },
                    ];
                    return (
                      <div className="vl-card" data-quick-actions style={{ padding: isMobile ? 14 : 18 }}>
                        <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 22, fontWeight: 300, marginBottom: 12 }}>{L("Snelle acties", "Quick actions", "Acciones rápidas")}</div>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
                          {acties.map(x => (
                            <button key={x.key} type="button" className={`vl-tile${x.primary ? " primary" : ""}`} title={x.title} onClick={x.onClick} style={x.primary ? { gridColumn: "1 / -1" } : undefined}>
                              <span className="vl-tile-ico"><NavIcon name={x.icon} size={15} color="currentColor" /></span>
                              <span className="vl-tile-label">{x.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                  {showMoney && (<>
                  {/* Populairste behandelingen — onder de snelle acties, zodat de
                      rechterkolom even hoog wordt als de Vandaag-kaart. */}
                  <div className="vl-card" data-dash-popular style={{ padding: isMobile ? "16px 14px" : 18, display: "flex", flexDirection: "column", flex: 1 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 16 }}>
                      <div style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel }}>{t.popularServices || (lang === "nl" ? "Populaire diensten" : lang === "es" ? "Servicios populares" : "Popular services")}</div>
                      <div style={{ fontSize: 9, color: c.textMuted, letterSpacing: "0.06em", textTransform: "uppercase" }}>Top 5</div>
                    </div>
                    {(() => {
                      const svcStats = {};
                      completedAppts.forEach(a => {
                        const n = a.service_name?.split(" — ")[0] || "?";
                        if (!svcStats[n]) svcStats[n] = { count: 0, revenue: 0, serviceId: a.service_id };
                        svcStats[n].count += 1;
                        svcStats[n].revenue += myShare(a);
                      });
                      const sorted = Object.entries(svcStats).sort((a, b) => b[1].count - a[1].count).slice(0, 5);
                      if (sorted.length === 0) return (
                        <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", color: c.textMuted, gap: 10 }}>
                          <div style={{ opacity: 0.4 }}><NavIcon name="chart" size={32} color={c.textMuted} /></div>
                          <div style={{ fontSize: 12 }}>{t.noAppts}</div>
                        </div>
                      );
                      const max = sorted[0][1].count;
                      return (
                        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
                          {sorted.map(([name, stats]) => {
                            const svc = services.find(s => s.id === stats.serviceId || (lang === "nl" ? s.name_nl : lang === "es" ? (s.name_es || s.name_en || s.name_nl) : (s.name_en || s.name_nl)) === name);
                            const thumb = svc?.photos?.[0]?.url;
                            // Geen foto: het icoon van de dienst; "none" = lege ruimte (geen vakje),
                            // zodat namen en balken in deze top 5 gelijk blijven.
                            const ik = thumb ? null : serviceIconKeyOf(svc || { name }, svcCategories);
                            return (
                              <div key={name} style={{ display: "flex", alignItems: "center", gap: 12 }}>
                                {ik === "none" ? <div aria-hidden="true" style={{ width: 40, height: 40, flexShrink: 0 }} /> : (
                                <div style={{ width: 40, height: 40, borderRadius: 10, background: c.inputBg, border: `1px solid ${c.border}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, overflow: "hidden", position: "relative" }}>
                                  {thumb ? (
                                    <img src={thumb} alt="" loading="lazy" onError={e => { e.target.style.display = "none"; }} style={{ width: "100%", height: "100%", objectFit: "cover", position: "relative", zIndex: 1 }} />
                                  ) : null}
                                  {!thumb && <ServiceIcon name={ik} size={16} color={c.textMuted} />}
                                </div>
                                )}
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 6 }}>
                                    <span style={{ fontSize: 13, fontWeight: 500, color: c.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</span>
                                    <span style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 15, color: accent, flexShrink: 0, lineHeight: 1 }}>{fmtWhole(stats.revenue)}</span>
                                  </div>
                                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                    <div style={{ flex: 1, height: 5, borderRadius: 4, background: c.inputBg, overflow: "hidden" }}>
                                      <div style={{ height: "100%", borderRadius: 4, background: accent, width: `${(stats.count / max) * 100}%`, transition: "width 0.6s cubic-bezier(0.16,1,0.3,1)" }} />
                                    </div>
                                    <span style={{ fontSize: 10, color: c.textMuted, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{stats.count}×</span>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                  </>)}
                </div>
              </div>

              {/* Omzetgrafiek over de volle breedte — verdwijnt als de eigenaar
                  omzet voor het team uit heeft gezet. */}
              {showMoney && <div style={{ marginBottom: 22 }}>
                {/* Revenue area chart — 8 weeks */}
                {(() => {
                  const weeks = [];
                  for (let w = 7; w >= 0; w--) {
                    const weekStart = new Date(now);
                    weekStart.setDate(now.getDate() - (w * 7 + now.getDay()));
                    weekStart.setHours(0,0,0,0);
                    const weekEnd = new Date(weekStart);
                    weekEnd.setDate(weekStart.getDate() + 7);
                    const rev = completedAppts
                      .filter(a => parseDate(a.date) >= weekStart && parseDate(a.date) < weekEnd)
                      .reduce((s, a) => s + myShare(a), 0);
                    const label = formatRegion() === "US" ? `${weekStart.getMonth() + 1}/${weekStart.getDate()}` : `${weekStart.getDate()}/${weekStart.getMonth() + 1}`; // VS: maand eerst
                    weeks.push({ label, revenue: rev });
                  }
                  const total8w = weeks.reduce((s, w) => s + w.revenue, 0);
                  const maxRev = Math.max(...weeks.map(w => w.revenue), 1);
                  const avgWeek = total8w / weeks.length;
                  const peakIdx = weeks.reduce((best, w, i) => w.revenue > weeks[best].revenue ? i : best, 0);
                  const firstHalfAvg = weeks.slice(0, 4).reduce((s, w) => s + w.revenue, 0) / 4;
                  const secondHalfAvg = weeks.slice(4).reduce((s, w) => s + w.revenue, 0) / 4;
                  const trendPct = firstHalfAvg > 0 ? Math.round(((secondHalfAvg - firstHalfAvg) / firstHalfAvg) * 100) : 0;
                  const W = 560, H = 220, PAD_L = 16, PAD_R = 16, PAD_TOP = 32, PAD_BOT = 30;
                  const innerW = W - PAD_L - PAD_R;
                  const innerH = H - PAD_TOP - PAD_BOT;
                  const pts = weeks.map((w, i) => {
                    const x = PAD_L + (i / (weeks.length - 1)) * innerW;
                    const y = PAD_TOP + innerH - (w.revenue / maxRev) * innerH;
                    return { x, y, ...w };
                  });
                  const smoothPath = pts.reduce((acc, p, i) => {
                    if (i === 0) return `M${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                    const prev = pts[i - 1];
                    const cx1 = prev.x + (p.x - prev.x) / 2;
                    const cy1 = prev.y;
                    const cx2 = prev.x + (p.x - prev.x) / 2;
                    const cy2 = p.y;
                    return `${acc} C${cx1.toFixed(1)},${cy1.toFixed(1)} ${cx2.toFixed(1)},${cy2.toFixed(1)} ${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                  }, "");
                  const areaPath = `${smoothPath} L${pts[pts.length - 1].x.toFixed(1)},${PAD_TOP + innerH} L${pts[0].x.toFixed(1)},${PAD_TOP + innerH} Z`;
                  const gradId = "staff-rev-grad-" + Math.abs(accent.charCodeAt(1) * 7).toString(16);
                  return (
                    <div className="vl-card" data-dash-chart style={{ padding: isMobile ? "16px 14px" : "20px 22px", display: "flex", flexDirection: "column" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 6 }}>
                        <div>
                          <div style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel, marginBottom: 6 }}>{t.revenueOverTime || (lang === "nl" ? "Omzet over tijd" : lang === "es" ? "Ingresos a lo largo del tiempo" : "Revenue over time")}</div>
                          <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 28, fontWeight: 300, color: c.text, lineHeight: 1 }}>{fmtWhole(total8w)}</div>
                          <div style={{ fontSize: 11, color: c.textMuted, marginTop: 4 }}>{lang === "nl" ? "afgelopen 8 weken" : lang === "es" ? "últimas 8 semanas" : "last 8 weeks"}</div>
                        </div>
                      </div>
                      <div style={{ flex: 1, display: "flex", alignItems: "stretch", marginTop: 14, minHeight: 180 }}>
                        <svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" style={{ display: "block", overflow: "visible" }}>
                          <defs>
                            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={accent} stopOpacity="0.35" />
                              <stop offset="100%" stopColor={accent} stopOpacity="0" />
                            </linearGradient>
                          </defs>
                          {[0.25, 0.5, 0.75].map(pct => (
                            <line key={pct} x1={PAD_L} y1={PAD_TOP + innerH * pct} x2={W - PAD_R} y2={PAD_TOP + innerH * pct} stroke={c.border} strokeWidth="1" strokeDasharray="2 4" opacity="0.5" />
                          ))}
                          <line x1={PAD_L} y1={PAD_TOP + innerH} x2={W - PAD_R} y2={PAD_TOP + innerH} stroke={c.border} strokeWidth="1" />
                          {maxRev > 0 && <path d={areaPath} fill={`url(#${gradId})`} />}
                          {maxRev > 0 && <path d={smoothPath} fill="none" stroke={accent} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
                          {pts[peakIdx].revenue > 0 && (
                            <g>
                              <rect x={pts[peakIdx].x - 28} y={pts[peakIdx].y - 26} width="56" height="18" rx="9" fill={c.bg} stroke={accent} strokeWidth="1" />
                              <text x={pts[peakIdx].x} y={pts[peakIdx].y - 13} fontSize="11" fill={accent} textAnchor="middle" style={{ fontFamily: "var(--body-font, 'Jost', sans-serif)" }} fontWeight="600">
                                {fmtWhole(pts[peakIdx].revenue)}
                              </text>
                            </g>
                          )}
                          {pts.map((p, i) => (
                            <g key={i}>
                              <circle cx={p.x} cy={p.y} r={i === pts.length - 1 ? 5 : 3} fill={c.bg} stroke={accent} strokeWidth={i === pts.length - 1 ? 2.5 : 1.8}>
                                <title>{p.label} · {fmtWhole(p.revenue)}</title>
                              </circle>
                              {i === pts.length - 1 && (
                                <circle cx={p.x} cy={p.y} r="10" fill={accent} opacity="0.15">
                                  <animate attributeName="r" values="8;14;8" dur="2s" repeatCount="indefinite" />
                                  <animate attributeName="opacity" values="0.25;0;0.25" dur="2s" repeatCount="indefinite" />
                                </circle>
                              )}
                            </g>
                          ))}
                          {[0, Math.floor(pts.length / 2), pts.length - 1].map(i => (
                            <text key={i} x={pts[i].x} y={H - 10} fontSize="11" fill={c.textMuted} textAnchor={i === 0 ? "start" : i === pts.length - 1 ? "end" : "middle"} style={{ fontFamily: "var(--body-font, 'Jost', sans-serif)" }}>
                              {pts[i].label}
                            </text>
                          ))}
                        </svg>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginTop: 16, paddingTop: 14, borderTop: `1px solid ${c.border}` }}>
                        <div>
                          <div style={{ fontSize: 9, letterSpacing: "0.08em", textTransform: "uppercase", color: c.textLabel, marginBottom: 3 }}>{lang === "nl" ? "Beste week" : lang === "es" ? "Mejor semana" : "Best week"}</div>
                          <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 16, color: c.text }}>{fmtWhole(pts[peakIdx].revenue)}</div>
                        </div>
                        <div>
                          <div style={{ fontSize: 9, letterSpacing: "0.08em", textTransform: "uppercase", color: c.textLabel, marginBottom: 3 }}>{lang === "nl" ? "Gemiddeld" : lang === "es" ? "Promedio" : "Average"}</div>
                          <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 16, color: c.text }}>{fmtWhole(avgWeek)}</div>
                        </div>
                        <div>
                          <div style={{ fontSize: 9, letterSpacing: "0.08em", textTransform: "uppercase", color: c.textLabel, marginBottom: 3 }}>Trend</div>
                          <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 16, color: trendPct > 0 ? c.success : trendPct < 0 ? c.danger : c.text, display: "inline-flex", alignItems: "center", gap: 4 }}>
                            {trendPct > 0 ? glyph("up", 11) : trendPct < 0 ? glyph("down", 11) : "—"} {Math.abs(trendPct)}%
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

              </div>}
            </div>
            );
          })()}

          {/* AGENDA */}
          {view === "agenda" && (() => {
            const MON_SHORT = lang === "nl" ? MON_NL : lang === "es" ? MON_ES : MON_EN;
            const MON_FULL_NL = ["Januari","Februari","Maart","April","Mei","Juni","Juli","Augustus","September","Oktober","November","December"];
            const MON_FULL_EN = ["January","February","March","April","May","June","July","August","September","October","November","December"];
            const MON_FULL_ES = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
            const MON_FULL = lang === "nl" ? MON_FULL_NL : lang === "es" ? MON_FULL_ES : MON_FULL_EN;
            const DAY_HEADERS = lang === "nl" ? ["Ma","Di","Wo","Do","Vr","Za","Zo"] : lang === "es" ? ["Lu","Ma","Mi","Ju","Vi","Sá","Do"] : ["Mo","Tu","We","Th","Fr","Sa","Su"];
            const todayFmt = fmt(salonToday());
            const todayDate = salonToday();

            // Agenda follows the staff-filter chip (scopedAppts); off = own only.
            const filteredAppts = scopedAppts.filter(a => a.status !== "cancelled" && a.status !== "no_show");

            let periodAppts = [];
            let periodLabel = "";

            if (calViewMode === "week") {
              const base = new Date(todayDate);
              base.setDate(base.getDate() + staffWeekOffset * 7);
              const weekStart = new Date(base);
              weekStart.setDate(base.getDate() - ((base.getDay() + 6) % 7));
              const weekEnd = new Date(weekStart);
              weekEnd.setDate(weekStart.getDate() + 6);
              const ws = fmt(weekStart);
              const we = fmt(weekEnd);
              periodAppts = filteredAppts.filter(a => a.date >= ws && a.date <= we);
              const sameMonth = weekStart.getMonth() === weekEnd.getMonth();
              // VS fase 2: maand eerst ("Nov 9 – 15, 2026").
              periodLabel = formatRegion() === "US"
                ? (sameMonth
                  ? `${MON_SHORT[weekStart.getMonth()]} ${weekStart.getDate()} – ${weekEnd.getDate()}, ${weekEnd.getFullYear()}`
                  : `${MON_SHORT[weekStart.getMonth()]} ${weekStart.getDate()} – ${MON_SHORT[weekEnd.getMonth()]} ${weekEnd.getDate()}, ${weekEnd.getFullYear()}`)
                : sameMonth
                ? `${weekStart.getDate()} – ${weekEnd.getDate()} ${MON_SHORT[weekEnd.getMonth()]} ${weekEnd.getFullYear()}`
                : `${weekStart.getDate()} ${MON_SHORT[weekStart.getMonth()]} – ${weekEnd.getDate()} ${MON_SHORT[weekEnd.getMonth()]} ${weekEnd.getFullYear()}`;
            } else if (calViewMode === "month") {
              const target = new Date(todayDate.getFullYear(), todayDate.getMonth() + staffWeekOffset, 1);
              const prefix = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, "0")}`;
              periodAppts = filteredAppts.filter(a => a.date?.startsWith(prefix));
              periodLabel = `${MON_FULL[target.getMonth()]} ${target.getFullYear()}`;
            } else {
              const yr = todayDate.getFullYear() + staffWeekOffset;
              periodAppts = filteredAppts.filter(a => a.date?.startsWith(String(yr)));
              periodLabel = String(yr);
            }
            const periodRevenue = periodAppts.filter(a => a.status === "completed").reduce((s, a) => s + scopedPrice(a), 0);
            const periodDone = periodAppts.filter(a => a.status === "completed").length;

            return (
            <div className="fade-up">
              {isMobile && <PTitle sub={t.myAgenda}>{t.agenda}</PTitle>}
              {staffChips}

              {/* Top toolbar — view toggle + export + period navigator */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 14, flexWrap: "wrap" }}>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <div style={{ display: "flex", gap: 4, padding: 3, background: c.inputBg, borderRadius: 8, border: `1px solid ${c.inputBorder}` }}>
                    {["week", "month", "year"].map(mode => (
                      <div key={mode} onClick={() => { setCalViewMode(mode); setStaffWeekOffset(0); }} style={{
                        padding: "6px 14px", borderRadius: 6, cursor: "pointer", fontSize: 10, fontWeight: 600,
                        letterSpacing: "0.06em", textTransform: "uppercase", transition: "all 0.2s",
                        background: calViewMode === mode ? accent : "transparent",
                        color: calViewMode === mode ? c.btnOnDark : c.textSub, boxShadow: calViewMode === mode ? selRing(accent, c.bg, false) : "none",
                      }}>{mode === "week" ? (lang === "nl" ? "Week" : lang === "es" ? "Semana" : "Week") : mode === "month" ? (lang === "nl" ? "Maand" : lang === "es" ? "Mes" : "Month") : (lang === "nl" ? "Jaar" : lang === "es" ? "Año" : "Year")}</div>
                    ))}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end", width: isMobile ? "100%" : "auto" }}>
                  {/* Telefoon: gelijke knoppen in een raster (vier = 2x2) en daaronder de
                      periode-navigatie (restyle 16-09); desktop alles op één rij. */}
                  <div data-agenda-tools style={{ display: isMobile ? "grid" : "flex", gridTemplateColumns: (() => { const n = (isMobile ? 1 : 0) + (canSetHours ? 1 : 0) + (canBlock ? 1 + ((services || []).length > 0 ? 1 : 0) : 0); return `repeat(${n === 4 ? 2 : n}, minmax(0, 1fr))`; })(), gap: 8, alignItems: "center", flexWrap: "wrap", width: isMobile ? "100%" : "auto" }}>
                  {/* Telefoon: afspraak toevoegen kon alleen vanaf het dashboard
                      (TTNB, 06-12-2026). Desktop heeft de knop al in de kop. Met
                      vier knoppen wordt het een raster van 2x2. */}
                  {isMobile && (
                  <button
                    type="button"
                    data-agenda-add
                    onClick={() => openAddAppt(calDate)}
                    style={{ padding: "9px 6px", borderRadius: 8, cursor: "pointer", fontSize: 10, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", background: `${accent}12`, color: accent, border: `1px solid ${accent}55`, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5, fontFamily: "var(--body-font, 'Jost', sans-serif)", width: "100%", whiteSpace: "nowrap" }}
                    title={t.addAppointment.replace(/^\+\s*/, "")}
                  >
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
                    {lang === "nl" ? "Afspraak" : lang === "es" ? "Cita" : "Appointment"}
                  </button>
                  )}
                  {canBlock && (
                  <button
                    onClick={() => {
                      setBlockEditId(null);
                      setBlockForm({ mode: "time", variant: "generic", from: calDate || todayFmt, to: "", time_start: "09:00", time_end: "17:00", reason: "", service_id: "", repeat: false });
                      setBlockModalOpen(true);
                    }}
                    style={{ padding: "7px 14px", borderRadius: 8, cursor: "pointer", fontSize: 10, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", background: c.bgCard, color: c.textSub, border: `1px solid ${c.inputBorder}`, display: "inline-flex", alignItems: "center", gap: 5, fontFamily: "var(--body-font, 'Jost', sans-serif)", ...(isMobile ? { width: "100%", justifyContent: "center", padding: "9px 6px", whiteSpace: "nowrap" } : {}) }}
                    title={lang === "nl" ? "Blokkeer een dag of tijdvak" : lang === "es" ? "Bloquear un día o una franja horaria" : "Block a day or time window"}
                  >
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><circle cx="12" cy="12" r="10" /><line x1="4.93" y1="4.93" x2="19.07" y2="19.07" /></svg>
                    {isMobile ? (lang === "nl" ? "Blokkeer" : lang === "es" ? "Bloquear" : "Block") : (lang === "nl" ? "Blokkeer tijd" : lang === "es" ? "Bloquear hora" : "Block time")}
                  </button>
                  )}
                  {/* Eigen ingang voor "die dag doe ik geen <behandeling>" —
                      zelfde modal, maar in de behandeling-variant. */}
                  {canBlock && (services || []).length > 0 && (
                  <button
                    onClick={() => {
                      setBlockEditId(null);
                      setBlockForm({ mode: "day", variant: "service", from: calDate || todayFmt, to: "", time_start: "09:00", time_end: "17:00", reason: "", service_id: "", repeat: false });
                      setBlockModalOpen(true);
                    }}
                    style={{ padding: "7px 14px", borderRadius: 8, cursor: "pointer", fontSize: 10, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", background: c.bgCard, color: c.textSub, border: `1px solid ${c.inputBorder}`, display: "inline-flex", alignItems: "center", gap: 5, fontFamily: "var(--body-font, 'Jost', sans-serif)", ...(isMobile ? { width: "100%", justifyContent: "center", padding: "9px 6px", whiteSpace: "nowrap" } : {}) }}
                    title={lang === "nl" ? "Blokkeer één behandeling op een dag, evt. elke week" : lang === "es" ? "Bloquear un tratamiento en un día, o cada semana" : "Block one treatment on a day, optionally weekly"}
                  >
                    <NavIcon name="scissors" size={11} color="currentColor" />
                    {isMobile ? (lang === "nl" ? "Behandeling" : lang === "es" ? "Tratamiento" : "Treatment") : (lang === "nl" ? "Blokkeer behandeling" : lang === "es" ? "Bloquear tratamiento" : "Block treatment")}
                  </button>
                  )}
                  {/* Extra werkdag: alleen als ze haar eigen werktijden instelt
                      (staff_can_set_hours); anders doet de eigenaar het. */}
                  {canSetHours && (
                  <button
                    onClick={() => {
                      setExcForm({ date: calDate || todayFmt, open: "09:00", close: "17:00" });
                      setExcModalOpen(true);
                    }}
                    style={{ padding: "7px 14px", borderRadius: 8, cursor: "pointer", fontSize: 10, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", background: c.bgCard, color: c.textSub, border: `1px solid ${c.inputBorder}`, display: "inline-flex", alignItems: "center", gap: 5, fontFamily: "var(--body-font, 'Jost', sans-serif)", ...(isMobile ? { width: "100%", justifyContent: "center", padding: "9px 6px", whiteSpace: "nowrap" } : {}) }}
                    title={lang === "nl" ? "Werk eenmalig op een dag die normaal vrij is" : lang === "es" ? "Trabaja una vez en un día que normalmente libras" : "Work once on a day you're normally off"}
                  >
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
                    {isMobile ? (lang === "nl" ? "Extra dag" : lang === "es" ? "Día extra" : "Extra day") : (lang === "nl" ? "Extra werkdag" : lang === "es" ? "Día de trabajo extra" : "Extra workday")}
                  </button>
                  )}
                  {(!canBlock || !canSetHours) && (
                    <div data-block-by-owner={!canBlock ? "" : undefined} data-hours-by-owner={!canSetHours ? "" : undefined} style={{ gridColumn: "1 / -1", fontSize: 11, color: c.textMuted, lineHeight: 1.4, ...(isMobile ? {} : { maxWidth: 220 }) }}>
                      {!canBlock && !canSetHours
                        ? L3("Tijd blokkeren en je werktijden regelt de salon voor je.", "Your salon blocks time and sets your working hours for you.", "El salón bloquea el tiempo y fija tu horario por ti.")
                        : !canBlock ? blockByOwnerText : hoursByOwnerText}
                    </div>
                  )}
                  </div>
                  <div data-agenda-nav style={{ display: "flex", gap: 8, alignItems: "center", width: isMobile ? "100%" : "auto" }}>
                  {staffWeekOffset !== 0 && (
                    <div onClick={() => { setStaffWeekOffset(0); setCalDate(todayFmt); }} style={{
                      padding: "7px 14px", borderRadius: 8, cursor: "pointer", fontSize: 10, fontWeight: 600,
                      letterSpacing: "0.06em", textTransform: "uppercase",
                      background: `${accent}14`, color: accent, border: `1px solid ${accent}33`
                    }}>{lang === "nl" ? "Vandaag" : lang === "es" ? "Hoy" : "Today"}</div>
                  )}
                  <div onClick={() => setStaffWeekOffset(o => o - 1)} style={{ width: 36, height: 36, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", border: `1px solid ${c.inputBorder}`, color: c.textSub, background: c.bgCard }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><polyline points="15 18 9 12 15 6" /></svg>
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 500, color: c.text, padding: "0 8px", minWidth: 140, flex: isMobile ? 1 : "none", textAlign: "center", textTransform: "capitalize" }}>{periodLabel}</div>
                  <div onClick={() => setStaffWeekOffset(o => o + 1)} style={{ width: 36, height: 36, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", border: `1px solid ${c.inputBorder}`, color: c.textSub, background: c.bgCard }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><polyline points="9 18 15 12 9 6" /></svg>
                  </div>
                  </div>
                </div>
              </div>

              {/* Period summary strip */}
              <div className="vl-card" data-period-strip style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 10, marginBottom: 16, padding: "14px 18px" }}>
                <div>
                  <div style={{ fontSize: 9, letterSpacing: "0.08em", textTransform: "uppercase", color: c.textLabel, marginBottom: 4 }}>{lang === "nl" ? "Totaal" : "Total"}</div>
                  <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 22, fontWeight: 300, color: c.text, lineHeight: 1 }}>{periodAppts.length}</div>
                </div>
                <div>
                  <div style={{ fontSize: 9, letterSpacing: "0.08em", textTransform: "uppercase", color: c.textLabel, marginBottom: 4 }}>{lang === "nl" ? "Bevestigd" : lang === "es" ? "Confirmada" : "Confirmed"}</div>
                  <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 22, fontWeight: 300, color: c.text, lineHeight: 1 }}>{periodAppts.filter(a => a.status === "confirmed").length}</div>
                </div>
                <div>
                  <div style={{ fontSize: 9, letterSpacing: "0.08em", textTransform: "uppercase", color: c.textLabel, marginBottom: 4 }}>{lang === "nl" ? "Voltooid" : lang === "es" ? "Completada" : "Completed"}</div>
                  <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 22, fontWeight: 300, color: c.text, lineHeight: 1 }}>{periodDone}</div>
                </div>
                {showMoney && <div>
                  <div style={{ fontSize: 9, letterSpacing: "0.08em", textTransform: "uppercase", color: c.textLabel, marginBottom: 4 }}>{lang === "nl" ? "Omzet" : lang === "es" ? "Ingresos" : "Revenue"}</div>
                  <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 22, fontWeight: 300, color: accent, lineHeight: 1 }}>{fmtWhole(periodRevenue)}</div>
                </div>}
              </div>

              {/* WEEK VIEW — tijdrooster, net als de eigenaar (30-11-2026; TTNB: "Mane un
                  day agenda pero e day agenda pone den week"). Zie WeekTimeGrid.jsx. Vroeger
                  2 (telefoon) of 4 afspraken per dag plus "+3". Nu staat alles op z'n tijd.
                  Tik op een dag = die dag hieronder; op een afspraak = naar haar kaart
                  hieronder; op een eigen blokkade = bewerken. */}
              {calViewMode === "week" && (() => {
                const base = salonToday();
                base.setDate(base.getDate() + staffWeekOffset * 7);
                const dayOfWeek = (base.getDay() + 6) % 7;
                const weekStart = new Date(base);
                weekStart.setDate(base.getDate() - dayOfWeek);
                const dates = Array.from({ length: 7 }, (_, i) => { const d = new Date(weekStart); d.setDate(weekStart.getDate() + i); return fmt(d); });
                // Wiens week: zonder teamzicht altijd de eigen; anders volgt hij de chip (null = iedereen).
                const days = buildStaffWeekDays({ dates, salonProfile, myStaff: { ...myStaff, id: staffMember.id }, salonStaff, viewStaff: seeAll ? staffFilter : staffMember.id,
                  // Blokkades die ze niet mag wijzigen (blokkeren uit, of van de salon
                  // terwijl de salon haar werktijden instelt): niet aanklikbaar.
                  staffBlocks: staffBlocks.map(b => canBlock && ownBlock(b) ? b : { ...b, _readonly: true }),
                  staffExceptions, teamOverrides, appts: filteredAppts, todayStr: todayFmt, c, accent });
                const nowSalon = salonToday();
                // Afspraak in het rooster = die dag kiezen en naar de kaart in de lijst eronder.
                const jumpToAppt = (a) => {
                  setCalDate(a.date);
                  setTimeout(() => {
                    const el = document.querySelector(`[data-appt-id="${a.id}"]`);
                    if (!el) return;
                    el.scrollIntoView({ behavior: "smooth", block: "center" });
                    el.animate?.([{ boxShadow: `0 0 0 2px ${accent}` }, { boxShadow: "0 0 0 2px transparent" }], { duration: 1600, easing: "ease-out" });
                  }, 80);
                };
                return (
                  <WeekTimeGrid days={days} c={c} accent={accent} lang={lang} isMobile={isMobile}
                    nowDs={fmt(nowSalon)} nowMin={nowSalon.getHours() * 60 + nowSalon.getMinutes()}
                    todayInk={onAccentInk(accent, c.btnOnDark)} selectedDs={calDate}
                    onDayClick={(ds) => {
                      // De dag staat onder het rooster: op de telefoon ver onder
                      // beeld, dus er naartoe; staat hij al in beeld, dan niets.
                      setCalDate(ds);
                      setTimeout(() => document.querySelector("[data-staff-day-list]")?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 80);
                    }}
                    onApptClick={jumpToAppt}
                    onBlockClick={(row) => openBlockEdit(row)} />
                );
              })()}

              {/* MONTH VIEW */}
              {calViewMode === "month" && (() => {
                const base = salonToday();
                const targetMonth = new Date(base.getFullYear(), base.getMonth() + staffWeekOffset, 1);
                const year = targetMonth.getFullYear();
                const month = targetMonth.getMonth();
                const firstOfMonth = new Date(year, month, 1);
                const lastOfMonth = new Date(year, month + 1, 0);
                const startDay = (firstOfMonth.getDay() + 6) % 7;
                const daysInMonth = lastOfMonth.getDate();
                const cells = [];
                const prevMonthLast = new Date(year, month, 0).getDate();
                for (let i = startDay - 1; i >= 0; i--) {
                  const d = prevMonthLast - i;
                  const prevMonth = month === 0 ? 11 : month - 1;
                  const prevYear = month === 0 ? year - 1 : year;
                  cells.push({ day: d, month: prevMonth, year: prevYear, muted: true });
                }
                for (let d = 1; d <= daysInMonth; d++) cells.push({ day: d, month, year, muted: false });
                const totalCells = Math.ceil(cells.length / 7) * 7;
                const needed = totalCells - cells.length;
                for (let d = 1; d <= needed; d++) {
                  const nextMonth = month === 11 ? 0 : month + 1;
                  const nextYear = month === 11 ? year + 1 : year;
                  cells.push({ day: d, month: nextMonth, year: nextYear, muted: true });
                }
                const rows = cells.length / 7;
                return (
                  <div className="vl-card" data-month-grid style={{ marginBottom: 20, overflow: "hidden" }}>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", borderBottom: `1px solid ${c.border}`, background: c.inputBg }}>
                      {DAY_HEADERS.map((dh, i) => (
                        <div key={dh} style={{ textAlign: "center", fontSize: isMobile ? 9 : 10, fontWeight: 600, color: c.textLabel, padding: isMobile ? "8px 0" : "10px 0", letterSpacing: "0.12em", textTransform: "uppercase", borderRight: i < 6 ? `1px solid ${c.border}` : "none" }}>{dh}</div>
                      ))}
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))" }}>
                      {cells.map((cell, i) => {
                        const ds = `${cell.year}-${String(cell.month + 1).padStart(2, "0")}-${String(cell.day).padStart(2, "0")}`;
                        const isSel = calDate === ds;
                        const isToday = ds === todayFmt;
                        const count = filteredAppts.filter(a => a.date === ds).length;
                        const dayAppts = filteredAppts.filter(a => a.date === ds).slice(0, isMobile ? 1 : 3);
                        const col = i % 7;
                        const row = Math.floor(i / 7);
                        return (
                          <div key={i} onClick={() => {
                            setCalDate(ds);
                            setCalViewMode("week");
                            // Calculate week offset: find Monday of clicked week vs Monday of current week
                            const clickedDate = new Date(ds + "T12:00:00");
                            const today = salonToday();
                            const clickedMonday = new Date(clickedDate);
                            clickedMonday.setDate(clickedDate.getDate() - ((clickedDate.getDay() + 6) % 7));
                            const todayMonday = new Date(today);
                            todayMonday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
                            const weekDiff = Math.round((clickedMonday - todayMonday) / (7 * 24 * 60 * 60 * 1000));
                            setStaffWeekOffset(weekDiff);
                          }} style={{
                            minHeight: isMobile ? 48 : 92, padding: isMobile ? "6px 4px" : "8px 8px 6px", cursor: "pointer", position: "relative",
                            background: isSel ? `${accent}22` : isToday ? `${accent}10` : "transparent",
                            borderRight: col < 6 ? `1px solid ${c.border}` : "none",
                            borderBottom: row < rows - 1 ? `1px solid ${c.border}` : "none",
                            transition: "background 0.15s",
                            opacity: cell.muted ? 0.35 : 1,
                            display: "flex", flexDirection: "column", gap: 3, alignItems: isMobile ? "center" : "stretch"
                          }}>
                            <div style={{
                              fontSize: isMobile ? 12 : 12, fontWeight: isToday ? 700 : 500,
                              color: isToday ? c.btnOnDark : isSel ? accent : c.text,
                              width: isToday ? 24 : "auto", height: isToday ? 24 : "auto",
                              borderRadius: isToday ? "50%" : 0,
                              background: isToday ? accent : "transparent",
                              display: "flex", alignItems: "center", justifyContent: "center"
                            }}>{cell.day}</div>
                            {!cell.muted && count > 0 && isMobile && (
                              <div style={{ display: "flex", gap: 2, justifyContent: "center" }}>
                                {Array.from({ length: Math.min(count, 3) }).map((_, di) => (
                                  <div key={di} style={{ width: 5, height: 5, borderRadius: "50%", background: accent }} />
                                ))}
                                {count > 3 && <div style={{ fontSize: 9, color: accent, fontWeight: 700, lineHeight: "5px" }}>+</div>}
                              </div>
                            )}
                            {!cell.muted && !isMobile && (<>
                              {dayAppts.length > 0 && (
                                <div style={{ display: "flex", flexDirection: "column", gap: 2, overflow: "hidden" }}>
                                  {dayAppts.map((a, ai) => (
                                    <div key={ai} style={{
                                      fontSize: 9, padding: "1px 5px", borderRadius: 3,
                                      background: `${accent}1a`, color: c.textSub,
                                      borderLeft: `2px solid ${accent}`,
                                      whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis"
                                    }}>
                                      {fmtTime(a.time)} {a.client_name?.split(" ")[0] || ""}
                                    </div>
                                  ))}
                                  {count > 3 && <div style={{ fontSize: 9, color: c.textMuted, paddingLeft: 2 }}>+{count - 3}</div>}
                                </div>
                              )}
                              {count > 0 && (
                                <div style={{ fontSize: 9, fontWeight: 700, padding: "1px 6px", borderRadius: 6, background: `${accent}22`, color: accent, alignSelf: "flex-end" }}>{count}</div>
                              )}
                            </>)}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* YEAR VIEW */}
              {calViewMode === "year" && (() => {
                const baseYear = salonToday().getFullYear() + staffWeekOffset;
                const currentMonth = salonToday().getMonth();
                const currentYear = salonToday().getFullYear();
                const monthCounts = Array.from({ length: 12 }, (_, mi) => {
                  const monthPrefix = `${baseYear}-${String(mi + 1).padStart(2, "0")}`;
                  return filteredAppts.filter(a => a.date?.startsWith(monthPrefix)).length;
                });
                const maxMonthCount = Math.max(...monthCounts, 1);
                return (
                  <div style={{ marginBottom: 20, display: "grid", gridTemplateColumns: isMobile ? "repeat(2, 1fr)" : "repeat(4, 1fr)", gap: 10 }}>
                    {MON_FULL.map((monthName, mi) => {
                      const isCurrent = baseYear === currentYear && mi === currentMonth;
                      const count = monthCounts[mi];
                      const pct = (count / maxMonthCount) * 100;
                      return (
                        <div key={mi} onClick={() => {
                          setCalViewMode("month");
                          const now = salonToday();
                          setStaffWeekOffset((baseYear - now.getFullYear()) * 12 + mi - now.getMonth());
                        }} style={{
                          padding: "16px 18px", borderRadius: 14, cursor: "pointer",
                          background: isCurrent ? `${accent}12` : c.bgCard,
                          border: `1px solid ${isCurrent ? `${accent}55` : c.border}`,
                          transition: "all 0.2s",
                          display: "flex", flexDirection: "column", gap: 10
                        }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                            <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 18, fontWeight: 400, color: c.text }}>{monthName}</div>
                            {isCurrent && <div style={{ fontSize: 9, padding: "2px 7px", borderRadius: 6, background: `${accent}22`, color: accent, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>{lang === "nl" ? "Nu" : lang === "es" ? "Ahora" : "Now"}</div>}
                          </div>
                          <div>
                            <div style={{ height: 4, borderRadius: 3, background: c.inputBg, overflow: "hidden" }}>
                              <div style={{ height: "100%", width: `${pct}%`, background: accent, borderRadius: 3, transition: "width 0.6s cubic-bezier(0.16,1,0.3,1)" }} />
                            </div>
                            <div style={{ fontSize: 10, color: count > 0 ? c.textSub : c.textMuted, marginTop: 6 }}>
                              {count > 0 ? `${count} ${lang === "nl" ? "afspraken" : lang === "es" ? "citas" : "appointments"}` : (lang === "nl" ? "Geen afspraken" : lang === "es" ? "Sin citas" : "No appointments")}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {/* De gekozen dag: blokkades, extra werkdag en afspraken (doel van een tik op een dag in de week). */}
              <div data-staff-day-list style={{ scrollMarginTop: 12, scrollMarginBottom: 12 }}>
              {/* Blocked-day banner — surfaces this staff member's own blocks on
                  the selected date with a one-tap Deblokkeer button. */}
              {calViewMode !== "year" && staffBlocks
                .filter(b => blockAppliesOn(b, calDate))
                .map(b => {
                  const isTimeBlock = !!b.block_time_start;
                  const svcRow = b.service_id ? (services || []).find(sv => sv.id === b.service_id) : null;
                  const svcLabel = svcRow ? svcNameOf(svcRow) : null;
                  // De gekozen dag, niet altijd "vandaag" (S1-19).
                  const dayLbl = calDate === todayFmt
                    ? L3("vandaag", "today", "hoy")
                    : (() => { const d = parseDate(calDate); return L3(`op ${d.getDate()} ${MON_SHORT[d.getMonth()]}`, `on ${d.getDate()} ${MON_SHORT[d.getMonth()]}`, `el ${d.getDate()} ${MON_SHORT[d.getMonth()]}`); })();
                  return (
                    <div key={b.id} style={{ marginBottom: 12, padding: "12px 14px", background: `${c.danger}0f`, border: `1px solid ${c.danger}44`, borderRadius: 14, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 32, height: 32, borderRadius: "50%", background: `${c.danger}22`, flexShrink: 0 }}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={c.danger} strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="12" r="10" /><line x1="4.93" y1="4.93" x2="19.07" y2="19.07" /></svg>
                      </div>
                      <div style={{ flex: 1, minWidth: 180 }}>
                        <div style={{ fontSize: 11, fontWeight: 700, color: c.danger, letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 3 }}>
                          {svcLabel
                            ? (isTimeBlock
                                ? (lang === "nl" ? `Geen ${svcLabel} ${fmtTime(b.block_time_start)}–${fmtTime(b.block_time_end)}` : lang === "es" ? `Sin ${svcLabel} ${fmtTime(b.block_time_start)}–${fmtTime(b.block_time_end)}` : `No ${svcLabel} ${fmtTime(b.block_time_start)}–${fmtTime(b.block_time_end)}`)
                                : (lang === "nl" ? `Geen ${svcLabel} ${dayLbl}` : lang === "es" ? `Sin ${svcLabel} ${dayLbl}` : `No ${svcLabel} ${dayLbl}`))
                            : isTimeBlock
                            ? (lang === "nl" ? `Geblokkeerd ${fmtTime(b.block_time_start)}–${fmtTime(b.block_time_end)}` : lang === "es" ? `Bloqueado ${fmtTime(b.block_time_start)}–${fmtTime(b.block_time_end)}` : `Blocked ${fmtTime(b.block_time_start)}–${fmtTime(b.block_time_end)}`)
                            : (lang === "nl" ? "Dag geblokkeerd" : lang === "es" ? "Día bloqueado" : "Day blocked")}
                        </div>
                        {b.weekday != null && (
                          <div style={{ fontSize: 10, fontWeight: 700, color: c.danger, letterSpacing: "0.04em", marginBottom: 2, display: "flex", alignItems: "center", gap: 4 }}>
                            {glyph("repeat", 10)}
                            {lang === "nl" ? `elke ${["zondag","maandag","dinsdag","woensdag","donderdag","vrijdag","zaterdag"][b.weekday]}` : lang === "es" ? `cada ${["domingo","lunes","martes","miércoles","jueves","viernes","sábado"][b.weekday]}` : `every ${["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"][b.weekday]}`}
                          </div>
                        )}
                        <div style={{ fontSize: 11, color: c.textSub, lineHeight: 1.4 }}>
                          {b.reason || (lang === "nl" ? "Geen reden opgegeven" : lang === "es" ? "Sin motivo indicado" : "No reason given")}
                        </div>
                      </div>
                      {canBlock && ownBlock(b) && (
                      <div style={{ display: "flex", gap: 6 }}>
                        <button className="btn-ghost" onClick={() => openBlockEdit(b)}
                          style={{ fontSize: 10, padding: "8px 12px", letterSpacing: "0.06em", textTransform: "uppercase", fontWeight: 600, color: accent, borderColor: `${accent}55` }}>
                          {lang === "nl" ? "Bewerk" : lang === "es" ? "Editar" : "Edit"}
                        </button>
                        <button className="btn-ghost" onClick={() => removeStaffBlock(b.id)}
                          style={{ fontSize: 10, padding: "8px 14px", letterSpacing: "0.06em", textTransform: "uppercase", fontWeight: 600, color: c.danger, borderColor: `${c.danger}55` }}>
                          {lang === "nl" ? "Deblokkeer" : lang === "es" ? "Desbloquear" : "Unblock"}
                        </button>
                      </div>
                      )}
                    </div>
                  );
                })}
              {/* Extra-workday banner — this stylist's own exception windows
                  on the selected date, with a one-tap remove. */}
              {calViewMode !== "year" && staffExceptions
                .filter(b => b.date === calDate)
                .map(b => (
                  <div key={b.id} style={{ marginBottom: 12, padding: "12px 14px", background: `${accent}0f`, border: `1px solid ${accent}44`, borderRadius: 14, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 32, height: 32, borderRadius: "50%", background: `${accent}22`, flexShrink: 0 }}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2.2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
                    </div>
                    <div style={{ flex: 1, minWidth: 180 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: accent, letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 3 }}>
                        {lang === "nl" ? `Extra werkdag ${fmtTime(b.block_time_start)}–${fmtTime(b.block_time_end)}` : lang === "es" ? `Día extra ${fmtTime(b.block_time_start)}–${fmtTime(b.block_time_end)}` : `Extra workday ${fmtTime(b.block_time_start)}–${fmtTime(b.block_time_end)}`}
                      </div>
                      <div style={{ fontSize: 11, color: c.textSub, lineHeight: 1.4 }}>
                        {lang === "nl" ? "Klanten kunnen je op deze tijden boeken." : lang === "es" ? "Los clientes pueden reservar contigo en este horario." : "Clients can book you during these hours."}
                      </div>
                    </div>
                    {canSetHours && (
                    <button className="btn-ghost" onClick={() => removeStaffException(b.id)}
                      style={{ fontSize: 10, padding: "8px 14px", letterSpacing: "0.06em", textTransform: "uppercase", fontWeight: 600, color: c.danger, borderColor: `${c.danger}55` }}>
                      {lang === "nl" ? "Verwijder" : lang === "es" ? "Quitar" : "Remove"}
                    </button>
                    )}
                  </div>
                ))}
              {/* Appointments list + export (week/month views) */}
              {calViewMode !== "year" && (<>
                {calAppts.length === 0 ? (
                  <div className="vl-card" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: "36px 20px" }}>
                    <div style={{ opacity: 0.4 }}><NavIcon name="calendar" size={32} color={c.textMuted} /></div>
                    <div style={{ fontSize: 12, color: c.textSub }}>{calDate === todayFmt ? t.noTodayAppts : (lang === "nl" ? "Geen afspraken op deze dag" : lang === "es" ? "No hay citas este día" : "No appointments on this day")}</div>
                  </div>
                ) : (
                  calAppts.map(a => renderApptCard(a))
                )}
              </>)}
              </div>
            </div>
            );
          })()}

          {/* KLANTEN — read-only client list scoped to this staff member's own
              appointments. Owner tab has manual add + CSV import + edit; those
              stay owner-only because clients are a salon-wide resource. */}
          {view === "klanten" && (() => {
            const MON = lang === "nl" ? MON_NL : lang === "es" ? MON_ES : MON_EN;
            // parseDate i.p.v. new Date(ds): "YYYY-MM-DD" wordt door new Date als
            // UTC-middernacht gelezen, waardoor een salon op Bonaire (UTC-4) bij
            // elke klant de VORIGE dag als laatste bezoek zag staan.
            const fmtDate = (ds) => { if (!ds) return ""; const d = parseDate(ds); return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`; };
            // Aggregate by lowercase email so a repeat client with different
            // display names still collapses to one row. Zonder adres (klant-
            // gegevens uit: de RPC stript het) op klant-id of naam; eerst sloeg
            // de lus elke rij over en bleef de lijst leeg (audit S1-07).
            const byEmail = new Map();
            // Salonklok, net als de afspraaktijden zelf (S1-24).
            const nowMs = salonToday().getTime();
            // Personal (myAppts) — "your clients" stays your own even when the
            // team-agenda feature is on.
            for (const a of myAppts) {
              const email = String(a.client_email || "").toLowerCase();
              const key = clientKeyOf(a);
              if (!key) continue;
              let agg = byEmail.get(key);
              if (!agg) {
                agg = { key, email, name: a.client_name || email, phone: a.client_phone || "", appts: [], totalSpent: 0, visitCount: 0, lastVisit: null, next: null };
                byEmail.set(key, agg);
              }
              if (!agg.phone && a.client_phone) agg.phone = a.client_phone;
              if (a.client_name && a.client_name.length > (agg.name?.length || 0)) agg.name = a.client_name;
              agg.appts.push(a);
              if (a.status === "completed") {
                // Haar aandeel bij een gedeelde boeking, net als het dashboard (S1-16).
                agg.totalSpent += myShare(a);
                agg.visitCount++;
                if (!agg.lastVisit || a.date > agg.lastVisit) agg.lastVisit = a.date;
              }
            }
            for (const cl of byEmail.values()) {
              const upcoming = cl.appts
                .filter(a => a.status !== "cancelled" && a.status !== "no_show" && new Date(`${a.date}T${a.time || "00:00"}:00`).getTime() >= nowMs)
                .sort((a, b) => `${a.date}T${a.time || ""}`.localeCompare(`${b.date}T${b.time || ""}`));
              cl.next = upcoming[0] || null;
            }
            const q = clientSearch.trim().toLowerCase();
            const ini = (name) => { const parts = String(name || "?").trim().split(/\s+/); return parts.length >= 2 ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase() : parts[0].slice(0, 2).toUpperCase(); };
            const list = Array.from(byEmail.values())
              .filter(cl => !q || cl.name.toLowerCase().includes(q) || (showContact && (cl.email.toLowerCase().includes(q) || (cl.phone || "").toLowerCase().includes(q))))
              .sort((a, b) => (b.next ? 1 : 0) - (a.next ? 1 : 0) || a.name.localeCompare(b.name));

            return (
              <div className="fade-up">
                {isMobile && <PTitle sub={lang === "nl" ? "Klanten die jij hebt behandeld" : lang === "es" ? "Clientes que has atendido" : "Clients you've served"}>{lang === "nl" ? "Klanten" : lang === "es" ? "Clientes" : "Clients"}</PTitle>}
                {/* Tegels met icoontegel (restyle 16-09). */}
                <div data-client-tiles style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(3, minmax(0, 1fr))", gap: 10, marginBottom: 16 }}>
                  {[
                    ["user", lang === "nl" ? "Totaal klanten" : lang === "es" ? "Total de clientes" : "Total clients", byEmail.size, c.text],
                    ["team", lang === "nl" ? "Terugkerend" : lang === "es" ? "Recurrentes" : "Returning", Array.from(byEmail.values()).filter(cl => cl.visitCount > 1).length, c.text],
                    ...(!isMobile ? [["calendar", lang === "nl" ? "Komende afspraken" : lang === "es" ? "Próxima" : "Upcoming", Array.from(byEmail.values()).filter(cl => cl.next).length, accent]] : []),
                  ].map(([icon, label, value, color]) => (
                    <div key={label} className="vl-card" style={{ padding: "12px 14px", display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                      <span className="vl-ico-tile"><NavIcon name={icon} size={15} color="currentColor" /></span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 9, letterSpacing: "0.08em", textTransform: "uppercase", color: c.textLabel, marginBottom: 3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</div>
                        <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 22, fontWeight: 300, color, lineHeight: 1 }}>{value}</div>
                      </div>
                    </div>
                  ))}
                </div>

                <div style={{ position: "relative", marginBottom: 12 }}>
                  <input className="input-field" placeholder={showContact ? (lang === "nl" ? "Zoek op naam, e-mail of telefoon" : lang === "es" ? "Buscar por nombre, correo o teléfono" : "Search by name, email or phone") : (lang === "nl" ? "Zoek op naam" : lang === "es" ? "Buscar por nombre" : "Search by name")}
                    value={clientSearch} onChange={e => setClientSearch(e.target.value)}
                    style={{ width: "100%", padding: "12px 40px 12px 16px", fontSize: 12 }} />
                  {clientSearch && (
                    <button onClick={() => setClientSearch("")} style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", background: "transparent", border: "none", color: c.textMuted, cursor: "pointer", padding: 6, display: "flex", alignItems: "center" }} aria-label={L3("Wissen", "Clear", "Borrar")}>
                      <NavIcon name="xmark" size={12} color={c.textMuted} />
                    </button>
                  )}
                </div>

                {list.length === 0 ? (
                  <div className="vl-card" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: "36px 20px" }}>
                    <div style={{ opacity: 0.4 }}><NavIcon name="user" size={32} color={c.textMuted} /></div>
                    <div style={{ fontSize: 12, color: c.textSub }}>
                      {q ? (lang === "nl" ? `Geen klant gevonden voor "${clientSearch}"` : lang === "es" ? `No se encontró ningún cliente para "${clientSearch}"` : `No client found for "${clientSearch}"`)
                         : (lang === "nl" ? "Je hebt nog geen klanten behandeld." : lang === "es" ? "Todavía no has atendido a ningún cliente." : "You haven't served any clients yet.")}
                    </div>
                  </div>
                ) : (
                  <div data-client-list style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {list.map((cl, i) => {
                      const note = showContact ? clientNotes[cl.email] : null;
                      return (
                        <div key={cl.key} onClick={() => setClientView(cl)}
                          data-client-row style={{ display: "grid", gridTemplateColumns: isMobile ? "auto 1fr auto" : "auto 1fr 1fr auto", gap: 12, padding: "12px 14px", borderRadius: 12, background: c.bgCard, border: `1px solid ${c.border}`, boxShadow: "0 10px 22px -18px rgba(0,0,0,0.35)", cursor: "pointer", alignItems: "center" }}>
                          <div aria-hidden="true" style={{ width: 36, height: 36, borderRadius: 10, background: `${accent}14`, border: `1px solid ${accent}22`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 600, color: accent, flexShrink: 0, letterSpacing: "0.04em" }}>{ini(cl.name)}</div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 500, color: c.text, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                              {cl.name}
                              {cl.visitCount >= 3 && (
                                <span style={{ fontSize: 9, padding: "1px 6px", borderRadius: 6, background: `${accent}18`, color: accent, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                                  {lang === "nl" ? "Vaste klant" : lang === "es" ? "Habitual" : "Regular"}
                                </span>
                              )}
                              {note && (
                                <span title={note} style={{ fontSize: 9, padding: "1px 6px", borderRadius: 6, background: `${c.warning}18`, color: c.warning, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                                  {lang === "nl" ? "Notitie" : lang === "es" ? "Nota" : "Note"}
                                </span>
                              )}
                            </div>
                            {showContact && <div style={{ fontSize: 10, color: c.textMuted, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{cl.email}</div>}
                          </div>
                          {!isMobile && (
                            <div style={{ fontSize: 11, color: c.textLabel }}>
                              {cl.visitCount > 0 ? `${cl.visitCount} ${cl.visitCount === 1 ? (lang === "nl" ? "bezoek" : lang === "es" ? "visita" : "visit") : (lang === "nl" ? "bezoeken" : lang === "es" ? "visitas" : "visits")}${showMoney ? ` · ${fmtWhole(cl.totalSpent)}` : ""}` : (lang === "nl" ? "Nog geen bezoeken" : lang === "es" ? "Sin visitas todavía" : "No visits yet")}
                              {cl.lastVisit && <div style={{ fontSize: 10, color: c.textMuted }}>{lang === "nl" ? "Laatste: " : lang === "es" ? "Última: " : "Last: "}{fmtDate(cl.lastVisit)}</div>}
                            </div>
                          )}
                          <div style={{ textAlign: "right" }}>
                            {cl.next ? (
                              <div style={{ fontSize: 10, padding: "3px 8px", borderRadius: 6, background: `${accent}18`, color: accent, fontWeight: 600, whiteSpace: "nowrap" }}>
                                {fmtDate(cl.next.date)} · {fmtTime(cl.next.time)}
                              </div>
                            ) : (
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={c.textMuted} strokeWidth="2"><polyline points="9 18 15 12 9 6" /></svg>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Detail modal */}
                {clientView && (
                  <div onClick={() => setClientView(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
                    <div onClick={e => e.stopPropagation()} style={{ background: c.bg, border: `1px solid ${c.border}`, borderRadius: 14, padding: 22, maxWidth: 520, width: "100%", maxHeight: "80vh", overflowY: "auto", color: c.text }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14 }}>
                        <div>
                          <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 24, fontWeight: 300 }}>{clientView.name}</div>
                          {showContact && <div style={{ fontSize: 12, color: c.textMuted, marginTop: 2 }}>{clientView.email}</div>}
                          {showContact && clientView.phone && (
                            <a href={`tel:${clientView.phone}`} style={{ fontSize: 12, color: c.textMuted, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 4, marginTop: 3 }}>
                              <NavIcon name="phone" size={11} color={c.textMuted} /> {clientView.phone}
                            </a>
                          )}
                        </div>
                        <button onClick={() => setClientView(null)} style={{ background: "transparent", border: "none", color: c.textMuted, cursor: "pointer", padding: 4, display: "flex" }}><NavIcon name="xmark" size={16} color={c.textMuted} /></button>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 14 }}>
                        <div style={{ padding: "8px 10px", background: c.bgCard, border: `1px solid ${c.border}`, borderRadius: 10, textAlign: "center" }}>
                          <div style={{ fontSize: 9, letterSpacing: "0.08em", textTransform: "uppercase", color: c.textLabel }}>{lang === "nl" ? "Bezoeken" : lang === "es" ? "Visitas" : "Visits"}</div>
                          <div style={{ fontSize: 18, fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", color: c.text }}>{clientView.visitCount}</div>
                        </div>
                        {showMoney && <div style={{ padding: "8px 10px", background: c.bgCard, border: `1px solid ${c.border}`, borderRadius: 10, textAlign: "center" }}>
                          <div style={{ fontSize: 9, letterSpacing: "0.08em", textTransform: "uppercase", color: c.textLabel }}>{lang === "nl" ? "Besteed" : lang === "es" ? "Gastado" : "Spent"}</div>
                          <div style={{ fontSize: 18, fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", color: accent }}>{fmtWhole(clientView.totalSpent)}</div>
                        </div>}
                        <div style={{ padding: "8px 10px", background: c.bgCard, border: `1px solid ${c.border}`, borderRadius: 10, textAlign: "center" }}>
                          <div style={{ fontSize: 9, letterSpacing: "0.08em", textTransform: "uppercase", color: c.textLabel }}>{lang === "nl" ? "Laatste" : lang === "es" ? "Última" : "Last"}</div>
                          <div style={{ fontSize: 12, color: c.text, marginTop: 3 }}>{clientView.lastVisit ? fmtDate(clientView.lastVisit) : "—"}</div>
                        </div>
                      </div>
                      {showContact && clientNotes[clientView.email] && (
                        <div style={{ padding: "10px 14px", background: `${accent}0c`, borderLeft: `3px solid ${accent}`, borderRadius: 4, marginBottom: 14 }}>
                          <div style={{ fontSize: 9, letterSpacing: "0.08em", textTransform: "uppercase", color: c.textLabel, marginBottom: 4 }}>{lang === "nl" ? "Notitie (alleen jullie zien dit)" : lang === "es" ? "Nota (solo para el personal)" : "Note (staff-only)"}</div>
                          <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{clientNotes[clientView.email]}</div>
                        </div>
                      )}
                      <div style={{ fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: c.textLabel, marginBottom: 8 }}>{lang === "nl" ? "Afspraken" : lang === "es" ? "Citas" : "Appointments"}</div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        {clientView.appts
                          .slice()
                          .sort((a, b) => `${b.date}T${b.time || ""}`.localeCompare(`${a.date}T${a.time || ""}`))
                          .map(a => (
                            <div key={a.id} style={{ padding: "10px 12px", background: c.bgCard, border: `1px solid ${c.border}`, borderRadius: 10, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontSize: 12, color: c.text }}>{fmtDate(a.date)} · {fmtTime(a.time)}</div>
                                <div style={{ fontSize: 11, color: c.textMuted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{a.service_name}</div>
                              </div>
                              <div style={{ textAlign: "right", flexShrink: 0 }}>
                                <span className={`badge badge-${a.status}`} style={{ fontSize: 9 }}>{statusLabelOf(a.status)}</span>
                                {showMoney && <div style={{ fontSize: 12, color: accent, marginTop: 2 }}>{fmtAmt(cur, myShare(a))}</div>}
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* FACTUREN */}
          {view === "facturen" && canInvoice && (() => {
            const unsent = completedAppts.filter(a => !a.invoice_sent);
            const sent = completedAppts.filter(a => a.invoice_sent);
            // Eigen aandeel (myShare): de factuur die zij verstuurt bevat ook
            // alleen haar deel van een gecombineerde boeking.
            const unsentTotal = unsent.reduce((s, a) => s + myShare(a), 0);
            const thisMonthPrefix = fmt(salonToday()).slice(0, 7);
            const thisMonthAppts = completedAppts.filter(a => a.date?.startsWith(thisMonthPrefix));
            const thisMonthTotal = thisMonthAppts.reduce((s, a) => s + myShare(a), 0);

            const formatDate = (ds) => {
              if (!ds) return "";
              // Zie fmtDate hierboven: date-only strings moeten lokaal geparsed
              // worden, anders staat er op een factuurregel een dag te vroeg.
              const d = parseDate(ds);
              const MON = lang === "nl" ? MON_NL : lang === "es" ? MON_ES : MON_EN;
              return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`;
            };
            const initials = (name) => {
              if (!name) return "?";
              const parts = name.trim().split(/\s+/);
              return parts.length >= 2 ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase() : parts[0].slice(0, 2).toUpperCase();
            };

            return (
            <div className="fade-up" style={{ maxWidth: 960, margin: "0 auto" }}>
              {isMobile && <PTitle sub={t.completedTreatments}>{t.invoices}</PTitle>}

              {completedAppts.length > 0 && (<>
                {/* Stat cards — money tiles drop out when revenue is hidden;
                    the unsent/sent counters stay (staff still send invoices). */}
                <div data-invoice-tiles style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : showMoney ? "repeat(4, minmax(0, 1fr))" : "repeat(2, minmax(0, 1fr))", gap: 10, marginBottom: 14 }}>
                  {[
                    ...(showMoney ? [
                      // Laatste 90 dagen: verder terug laadt de app niet (S1-15).
                      ["money", t.totalEarnings, fmtWhole(totalEarnings), `${completedAppts.length} ${t.treatments} · ${L3("laatste 90 dagen", "last 90 days", "últimos 90 días")}`, accent],
                      ["calendar", lang === "nl" ? "Deze maand" : lang === "es" ? "Este mes" : "This month", fmtWhole(thisMonthTotal), `${thisMonthAppts.length} ${t.treatments}`, c.text],
                    ] : []),
                    ["send", lang === "nl" ? "Te versturen" : lang === "es" ? "Sin enviar" : "Unsent", unsent.length, showMoney ? fmtWhole(unsentTotal) : "", unsent.length > 0 ? c.warning : c.text],
                    ["check", lang === "nl" ? "Verstuurd" : lang === "es" ? "Enviado" : "Sent", sent.length, `${completedAppts.length > 0 ? Math.round((sent.length / completedAppts.length) * 100) : 0}%`, c.success],
                  ].map(([icon, label, value, sub, color]) => (
                    <div key={label} data-invoice-tile className="vl-card" style={{ padding: isMobile ? 14 : "16px 18px", display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                        <span className="vl-ico-tile"><NavIcon name={icon} size={15} color="currentColor" /></span>
                        <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: c.textLabel, textAlign: "right", minWidth: 0 }}>{label}</div>
                      </div>
                      <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 26, fontWeight: 300, color, lineHeight: 1 }}>{value}</div>
                      {sub ? <div style={{ fontSize: 10, color: c.textMuted }}>{sub}</div> : null}
                    </div>
                  ))}
                </div>

                {/* Own revenue report — appointments here are already scoped to
                    this stylist (isMine), so fixedStaffName just stamps their
                    name on the PDF and hides the team chips. salonProfile is
                    the raw profiles row, which carries the company block
                    fields (business_name, address, kvk, btw, iban).
                    fetchRange: het rapport haalt zijn HELE periode op; de app
                    zelf houdt maar 90 dagen vast, dus "Dit jaar" begon anders
                    in juli zonder dat iemand het zag (S1-05). companyOverride:
                    haar eigen factuurgegevens, per veld met de salon als
                    terugval — dezelfde regel als op haar facturen (S1-27). */}
                {showMoney && <RevenueReportBlock
                  salonData={salonProfile}
                  completedAppts={completedAppts}
                  lang={lang}
                  c={c}
                  accent={accent}
                  toast={toast}
                  fixedStaffName={myStaff.name}
                  fixedStaffId={staffMember.id}
                  services={shareCat.services}
                  staff={shareCat.staff}
                  staffEmail={myStaff.email || staffMember.email || ""}
                  fetchRange={async (from, to) => {
                    const r = await fetchAllRows(() => supabase.rpc("staff_list_appointments", { p_from: from, p_to: to }));
                    return r.error ? null : (r.data || []).filter(isMineAppt);
                  }}
                  companyOverride={{
                    // Ruwe eigen waarden: RevenueReportBlock valt zelf per veld
                    // terug op de salon. Vooraf invullen telde het salonadres als
                    // "eigen adres" en liet dan postcode en plaats weg.
                    name: myStaff.name,
                    address: invoiceForm.address || "",
                    kvk_number: invoiceForm.kvk_number || "",
                    btw_id: invoiceForm.btw_id || "",
                    iban: invoiceForm.iban || "",
                  }}
                />}

                {/* Search + filter toolbar */}
                <div style={{ display: "flex", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
                  <div style={{ position: "relative", flex: 1, minWidth: 200 }}>
                    <div style={{ position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)", color: c.textMuted, pointerEvents: "none", display: "flex" }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                    </div>
                    <input className="input-field" placeholder={t.searchPlaceholder || (lang === "nl" ? "Zoek op naam of dienst..." : lang === "es" ? "Buscar por nombre o servicio..." : "Search by name or service...")} value={invoiceSearch} onChange={e => setInvoiceSearch(e.target.value)}
                      style={{ width: "100%", fontSize: 12, padding: "11px 14px 11px 38px" }} />
                    {invoiceSearch && (
                      <button onClick={() => setInvoiceSearch("")} style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", width: 22, height: 22, borderRadius: "50%", background: c.inputBorder, border: "none", color: c.textMuted, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: 0 }}>
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                      </button>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 4, padding: 3, background: c.inputBg, borderRadius: 8, border: `1px solid ${c.inputBorder}` }}>
                    {[
                      ["all", lang === "nl" ? "Alles" : lang === "es" ? "Todos" : "All", completedAppts.length],
                      ["unsent", lang === "nl" ? "Open" : lang === "es" ? "Sin enviar" : "Unsent", unsent.length],
                      ["sent", lang === "nl" ? "Verstuurd" : lang === "es" ? "Enviado" : "Sent", sent.length]
                    ].map(([key, label, count]) => (
                      <div key={key} onClick={() => setInvoiceFilter(key)} style={{
                        padding: "6px 14px", borderRadius: 6, cursor: "pointer", fontSize: 10, fontWeight: 600,
                        letterSpacing: "0.06em", textTransform: "uppercase", transition: "all 0.2s",
                        background: invoiceFilter === key ? accent : "transparent",
                        color: invoiceFilter === key ? c.btnOnDark : c.textSub, boxShadow: invoiceFilter === key ? selRing(accent, c.bg, false) : "none",
                        display: "inline-flex", alignItems: "center", gap: 6
                      }}>
                        {label}
                        <span style={{ fontSize: 9, padding: "1px 6px", borderRadius: 6, background: invoiceFilter === key ? `${c.btnOnDark}22` : c.inputBorder, color: invoiceFilter === key ? c.btnOnDark : c.textMuted, fontWeight: 700 }}>{count}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </>)}

              {/* Invoice list */}
              {(() => {
                const searchLower = invoiceSearch.toLowerCase();
                const filtered = completedAppts.filter(a => {
                  if (invoiceFilter === "sent" && !a.invoice_sent) return false;
                  if (invoiceFilter === "unsent" && a.invoice_sent) return false;
                  if (searchLower && !a.client_name?.toLowerCase().includes(searchLower) && !a.service_name?.toLowerCase().includes(searchLower)) return false;
                  return true;
                });
                if (completedAppts.length === 0) return (
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 14, padding: "60px 20px", background: c.bgCard, border: `1px dashed ${c.border}`, borderRadius: 14 }}>
                    <div style={{ opacity: 0.4 }}><NavIcon name="facturen" size={36} color={c.textMuted} /></div>
                    <div style={{ fontSize: 13, color: c.textSub, textAlign: "center" }}>{lang === "nl" ? "Nog geen voltooide afspraken" : lang === "es" ? "Aún no hay citas completadas" : "No completed appointments yet"}</div>
                    <div style={{ fontSize: 11, color: c.textMuted, textAlign: "center", maxWidth: 320 }}>{lang === "nl" ? "Facturen verschijnen hier zodra je een afspraak als voltooid markeert." : lang === "es" ? "Las facturas aparecen aquí una vez que marcas una cita como completada." : "Invoices appear here once you mark an appointment as completed."}</div>
                  </div>
                );
                if (filtered.length === 0) return (
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: "40px 20px", background: c.bgCard, border: `1px dashed ${c.border}`, borderRadius: 14 }}>
                    <div style={{ opacity: 0.4 }}><NavIcon name="eye" size={30} color={c.textMuted} /></div>
                    <div style={{ fontSize: 12, color: c.textSub }}>{lang === "nl" ? "Geen resultaten voor deze filter" : lang === "es" ? "No hay resultados para este filtro" : "No results for this filter"}</div>
                    {(invoiceSearch || invoiceFilter !== "all") && (
                      <button className="btn-ghost" style={{ padding: "8px 16px" }} onClick={() => { setInvoiceSearch(""); setInvoiceFilter("all"); }}>
                        {lang === "nl" ? "Filter wissen" : lang === "es" ? "Borrar filtro" : "Clear filter"}
                      </button>
                    )}
                  </div>
                );
                const visible = filtered.slice(0, invoicesShown);
                const hidden = filtered.length - visible.length;
                const open = invoicesShown > INVOICES_FOLD;
                const box = open && !isMobile;
                return <>
                <div data-invoice-list className={box ? "vl-scroll" : undefined} style={{ display: "flex", flexDirection: "column", gap: 8, ...(box ? { maxHeight: "clamp(360px, calc(100vh - 330px), 760px)", overflowY: "auto", paddingRight: 6, paddingBottom: 10 } : {}) }}>
                  {visible.map(a => {
                    const isSending = processingApptId === a.id;
                    return (
                      <div key={a.id} data-invoice-row style={{
                        display: "flex", alignItems: "center", flexShrink: 0, gap: 14,
                        padding: "14px 18px", background: c.bgCard,
                        border: `1px solid ${a.invoice_sent ? c.border : `${c.warning}33`}`,
                        borderRadius: 12, boxShadow: "0 10px 22px -18px rgba(0,0,0,0.35)", transition: "border-color 0.15s"
                      }}>
                        {/* Avatar */}
                        <div style={{
                          width: 40, height: 40, borderRadius: 10,
                          background: `${accent}14`, border: `1px solid ${accent}22`,
                          display: "flex", alignItems: "center", justifyContent: "center",
                          fontSize: 12, fontWeight: 600, color: accent, flexShrink: 0,
                          letterSpacing: "0.04em"
                        }}>{initials(a.client_name)}</div>

                        {/* Client + service */}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 3 }}>
                            <span style={{ fontSize: 13, fontWeight: 500, color: c.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{a.client_name}</span>
                            {!a.invoice_sent && (
                              <span style={{ fontSize: 9, fontWeight: 700, padding: "2px 7px", borderRadius: 6, background: `${c.warning}1f`, color: c.warning, border: `1px solid ${c.warning}44`, letterSpacing: "0.06em", textTransform: "uppercase", whiteSpace: "nowrap" }}>
                                {lang === "nl" ? "Open" : lang === "es" ? "Sin enviar" : "Unsent"}
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 11, color: c.textMuted, display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <span>{formatDate(a.date)}</span>
                            <span>·</span>
                            <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{a.service_name}</span>
                          </div>
                        </div>

                        {/* Price */}
                        {showMoney && <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 20, color: accent, flexShrink: 0, lineHeight: 1 }}>{fmtAmt(cur, myShare(a))}</div>}

                        {/* Action */}
                        <div style={{ flexShrink: 0, minWidth: 90, display: "flex", justifyContent: "flex-end" }}>
                          {a.invoice_sent ? (
                            <span style={{ fontSize: 10, color: c.success, display: "inline-flex", alignItems: "center", gap: 5, padding: "6px 12px", borderRadius: 8, background: `${c.success}14`, border: `1px solid ${c.success}33`, fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase" }}>
                              <NavIcon name="check" size={10} color={c.success} /> {t.sent}
                            </span>
                          ) : (
                            // Ook met omzet verborgen (05-12-2026): dan vult
                            // send-emails de bedragen in; zij ziet ze niet.
                            <button className="btn-ghost" style={{ padding: "8px 16px", display: "inline-flex", alignItems: "center", gap: 6, opacity: processingApptId ? 0.5 : 1 }} disabled={!!processingApptId} onClick={() => staffSendInvoice(a.id)}>
                              {isSending ? (
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" style={{ animation: "spin 1s linear infinite" }}>
                                  <path d="M21 12a9 9 0 11-6.219-8.56" />
                                </svg>
                              ) : (
                                <NavIcon name="send" size={11} color="currentColor" />
                              )}
                              {isSending ? "..." : t.send}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {(hidden > 0 || open) && (
                  <div data-invoices-more-row style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                    {hidden > 0 && (
                      <button type="button" className="btn-ghost" data-invoices-more onClick={() => setInvoicesShown(v => v + INVOICES_STEP)}
                        style={{ flex: "1 1 160px", fontSize: 11, padding: "11px 14px", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9" /></svg>
                        {lang === "nl" ? `Toon meer (nog ${hidden})` : lang === "es" ? `Mostrar más (quedan ${hidden})` : `Show more (${hidden} left)`}
                      </button>
                    )}
                    {hidden > INVOICES_STEP && (
                      <button type="button" className="btn-ghost" data-invoices-all onClick={() => setInvoicesShown(filtered.length)}
                        style={{ flex: "0 1 auto", fontSize: 11, padding: "11px 14px" }}>
                        {lang === "nl" ? "Toon alles" : lang === "es" ? "Mostrar todo" : "Show all"}
                      </button>
                    )}
                    {open && (
                      <button type="button" className="btn-ghost" data-invoices-less onClick={() => setInvoicesShown(INVOICES_FOLD)}
                        style={{ flex: "0 1 auto", fontSize: 11, padding: "11px 14px", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="6 15 12 9 18 15" /></svg>
                        {lang === "nl" ? "Toon minder" : lang === "es" ? "Mostrar menos" : "Show less"}
                      </button>
                    )}
                  </div>
                )}
                </>;
              })()}
            </div>
            );
          })()}

          {/* SETTINGS — tabbed like owner dashboard */}
          {view === "instellingen" && (
            <div className="fade-up">
              {isMobile && <PTitle sub={t.mySettings}>{t.settings}</PTitle>}

              {/* Tab bar */}
              <div style={{ display: "flex", justifyContent: "center", marginBottom: 20 }}>
                <div style={{ display: "flex", gap: 4, padding: 3, background: c.inputBg, borderRadius: 8, border: `1px solid ${c.inputBorder}`, maxWidth: "100%", overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
                  {[
                    ["werktijden", "planning", lang === "nl" ? "Werktijden" : lang === "es" ? "Horario" : "Hours"],
                    ...(canInvoice ? [["facturatie", "facturen", lang === "nl" ? "Facturatie" : lang === "es" ? "Facturación" : "Invoicing"]] : []),
                    ...(canEditServices ? [["diensten", "diensten", lang === "nl" ? "Diensten" : lang === "es" ? "Servicios" : "Services"]] : []),
                  ].map(([key, icon, label]) => (
                    <div key={key} onClick={() => setStaffSettingsTab(key)} style={{
                      padding: isMobile ? "8px 12px" : "8px 18px", borderRadius: 6, cursor: "pointer", fontSize: isMobile ? 10 : 11, fontWeight: 600,
                      letterSpacing: "0.06em", textTransform: "uppercase", transition: "all 0.2s",
                      background: staffSettingsTab === key ? accent : "transparent",
                      color: staffSettingsTab === key ? c.btnOnDark : c.textSub, boxShadow: staffSettingsTab === key ? selRing(accent, c.bg, false) : "none",
                      display: "flex", alignItems: "center", gap: 5, whiteSpace: "nowrap", flexShrink: 0
                    }}>
                      <NavIcon name={icon} size={13} color={staffSettingsTab === key ? c.btnOnDark : c.textSub} /> {label}
                    </div>
                  ))}
                </div>
              </div>

              {/* WERKTIJDEN TAB */}
              {staffSettingsTab === "werktijden" && (<>
                <div className="vl-card" style={{ padding: 18 }}>
                  <div style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel, marginBottom: 14 }}>{t.myWorkingHours}</div>
                  {/* Werktijden alleen door de eigenaar (06-12-2026): alleen-lezen,
                      uit de database (myStaff), zonder schakelaars of Opslaan.
                      Een dag zonder gegevens tonen we eerlijk als "niet ingesteld". */}
                  {!canSetHours ? (
                    <div data-staff-hours-readonly>
                      {[0,1,2,3,4,5,6].map(day => {
                        const DAY_FULL = lang === "nl" ? DAY_FULL_NL : lang === "es" ? DAY_FULL_ES : DAY_FULL_EN;
                        const d = (myStaff.working_hours || {})[day];
                        const isOn = !!d && !d.closed && !!d.open && !!d.close;
                        return (
                          <div key={day} style={{
                            display: "flex", alignItems: "center", gap: 10, marginBottom: 8, padding: "10px 12px",
                            background: isOn ? `${accent}08` : c.bgCard,
                            border: `1px solid ${isOn ? `${accent}22` : c.border}`,
                            borderRadius: 12, opacity: isOn ? 1 : 0.6
                          }}>
                            <div style={{ width: 85, fontSize: 12, fontWeight: 500 }}>{DAY_FULL[day]}</div>
                            {isOn ? (
                              <div style={{ fontSize: 12, color: c.text }}>{fmtTime(d.open)} – {fmtTime(d.close)}{d.break_start && d.break_end ? <span style={{ color: c.textMuted }}>{` · ${L3("pauze", "break", "pausa")} ${fmtTime(d.break_start)} – ${fmtTime(d.break_end)}`}</span> : null}</div>
                            ) : d ? (
                              <div style={{ fontSize: 11, color: c.textLabel, fontStyle: "italic" }}>{t.closed}</div>
                            ) : (
                              <div style={{ fontSize: 11, color: c.textLabel, fontStyle: "italic" }}>{L3("Niet ingesteld", "Not set", "Sin definir")}</div>
                            )}
                          </div>
                        );
                      })}
                      <div style={{ fontSize: 11, color: c.textMuted, marginTop: 10, lineHeight: 1.5 }}>{hoursByOwnerText}</div>
                    </div>
                  ) : (<>
                  {[0,1,2,3,4,5,6].map(day => {
                    const DAY_FULL = lang === "nl" ? DAY_FULL_NL : lang === "es" ? DAY_FULL_ES : DAY_FULL_EN;
                    const staffDay = whForm[day];
                    const isOn = staffDay ? !staffDay.closed : true;
                    const openTime = staffDay?.open || "09:00";
                    const closeTime = staffDay?.close || "17:30";
                    // Eigen pauze per dag (06-12-2026), zie staffBreak.jsx.
                    const shownDay = { ...(staffDay || {}), closed: false, open: openTime, close: closeTime };
                    const setDay = (nd) => setWhForm(wh => ({ ...wh, [day]: dayWithValidBreak(nd) }));
                    return (
                      <div key={day} style={{
                        display: "flex", alignItems: "center", gap: 10, marginBottom: 8, padding: "10px 12px", flexWrap: "wrap",
                        background: isOn ? `${accent}08` : c.bgCard,
                        border: `1px solid ${isOn ? `${accent}22` : c.border}`,
                        borderRadius: 12, opacity: isOn ? 1 : 0.6, transition: "all 0.2s"
                      }}>
                        <div style={{ width: 85, fontSize: 12, fontWeight: 500 }}>{DAY_FULL[day]}</div>
                        <div onClick={() => {
                          setWhForm(wh => {
                            const next = {...wh};
                            if (isOn) next[day] = { closed: true };
                            else next[day] = { closed: false, open: openTime, close: closeTime };
                            return next;
                          });
                        }} style={{ width: 36, height: 20, borderRadius: 10, background: isOn ? accent : c.toggleInactive, cursor: "pointer", position: "relative", transition: "all 0.2s", flexShrink: 0 }}>
                          <div style={{ position: "absolute", top: 2, left: isOn ? 18 : 2, width: 16, height: 16, borderRadius: "50%", background: "#fff", transition: "left 0.2s" }} />
                        </div>
                        {isOn ? (
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flex: 1 }}>
                            <select value={openTime} onChange={e => setWhForm(wh => ({...wh, [day]: dayWithValidBreak({...wh[day], closed: false, open: e.target.value, close: wh[day]?.close || closeTime})}))} style={{ background: c.bgCardHover, border: "1px solid " + c.inputBorder, borderRadius: 8, padding: "6px 8px", color: c.text, fontSize: 11, fontFamily: "var(--body-font, 'Jost', sans-serif)", cursor: "pointer" }}>
                              {TIMES.map(tt => <option key={tt} value={tt} style={{ background: c.selectBg }}>{fmtTime(tt)}</option>)}
                            </select>
                            <span style={{ fontSize: 11, color: c.textLabel }}>—</span>
                            <select value={closeTime} onChange={e => setWhForm(wh => ({...wh, [day]: dayWithValidBreak({...wh[day], closed: false, open: wh[day]?.open || openTime, close: e.target.value})}))} style={{ background: c.bgCardHover, border: "1px solid " + c.inputBorder, borderRadius: 8, padding: "6px 8px", color: c.text, fontSize: 11, fontFamily: "var(--body-font, 'Jost', sans-serif)", cursor: "pointer" }}>
                              {TIMES.map(tt => <option key={tt} value={tt} style={{ background: c.selectBg }}>{fmtTime(tt)}</option>)}
                            </select>
                          </div>
                        ) : (
                          <div style={{ fontSize: 11, color: c.textLabel, fontStyle: "italic" }}>{t.closed}</div>
                        )}
                        {isOn && <BreakRow day={shownDay} onChange={setDay} lang={lang} c={c} accent={accent} style={{ flexBasis: "100%", paddingLeft: isMobile ? 0 : 141 }} />}
                      </div>
                    );
                  })}
                  <button className="btn-primary" style={{ marginTop: 14, padding: "12px 24px", fontSize: 12 }} onClick={saveWorkingHours}>
                    {saved ? <><NavIcon name="check" size={13} color={c.btnOnDark} /> {lang === "nl" ? "Opgeslagen" : lang === "es" ? "Guardado" : "Saved"}</> : t.saveChanges}
                  </button>
                  </>)}
                </div>

                {/* Klantenstop per medewerker (26-11-2026): wie mag haar online
                    boeken. Zelfde drie keuzes als bij de eigenaar (Team-tab);
                    slaat direct op (saveClientMode). Mag de salon dit niet,
                    dan alleen-lezen met "Je salon bepaalt dit". Verborgen tot
                    de kolom bestaat (oude rij zonder new_clients_mode). */}
                {staffMember.new_clients_mode !== undefined && (() => {
                  const maySet = clientStopCfg ? clientStopCfg.maySet : null;
                  const label = (mode) => mode === "salon"
                    ? (lang === "nl" ? "Alleen klanten van de salon" : lang === "es" ? "Solo clientes del salón" : "Salon clients only")
                    : mode === "own"
                    ? (lang === "nl" ? "Alleen eigen klanten" : lang === "es" ? "Solo clientes propios" : "Own clients only")
                    : (lang === "nl" ? "Open voor nieuwe klanten" : lang === "es" ? "Abierta a clientes nuevos" : "Open to new clients");
                  return (
                    <div className="vl-card" data-staff-client-mode={myClientMode} style={{ padding: 18, marginTop: 12 }}>
                      <div style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel, marginBottom: 8 }}>
                        {lang === "nl" ? "Nieuwe klanten" : lang === "es" ? "Clientes nuevos" : "New clients"}
                      </div>
                      <div style={{ fontSize: 11, color: c.textLabel, marginBottom: 12, lineHeight: 1.5 }}>
                        {lang === "nl"
                          ? "Wie mag jou online boeken? In je eigen agenda plan je altijd iedereen in."
                          : lang === "es"
                          ? "¿Quién puede reservarte online? En tu propia agenda siempre puedes agendar a cualquiera."
                          : "Who can book you online? In your own agenda you can always book anyone."}
                      </div>
                      {maySet === false ? (
                        <div data-staff-client-mode-readonly style={{ fontSize: 12, color: c.text }}>
                          <div style={{ fontWeight: 500 }}>{label(myClientMode)}</div>
                          <div style={{ fontSize: 11, color: c.textMuted, marginTop: 4 }}>{lang === "nl" ? "Je salon bepaalt dit." : lang === "es" ? "Tu salón decide esto." : "Your salon decides this."}</div>
                        </div>
                      ) : (
                        <div role="radiogroup" aria-label={lang === "nl" ? "Wie mag jou online boeken" : lang === "es" ? "Quién puede reservarte online" : "Who can book you online"} style={{ display: "flex", flexDirection: isMobile ? "column" : "row", flexWrap: "wrap", gap: 6 }}>
                          {["open", "salon", "own"].map(mode => {
                            const aan = myClientMode === mode;
                            const uit = maySet === null || clientModeSaving;
                            return (
                              <button key={mode} type="button" role="radio" aria-checked={aan} data-mode={mode}
                                disabled={maySet === null}
                                aria-disabled={uit || undefined}
                                onClick={() => saveClientMode(mode)}
                                style={{ fontSize: 11, padding: "9px 14px", borderRadius: 8, cursor: uit ? "wait" : "pointer", border: `1px solid ${aan ? accent : c.inputBorder}`, background: aan ? `${accent}18` : "transparent", color: aan ? accent : c.textSub, fontWeight: aan ? 600 : 400, opacity: uit && !aan ? 0.6 : 1, transition: "all 0.2s", fontFamily: "inherit", textAlign: isMobile ? "left" : "center", ...(isMobile ? {} : { flex: "1 1 auto" }) }}>
                                {label(mode)}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      <div style={{ fontSize: 10, color: c.textMuted, lineHeight: 1.5, marginTop: 10 }}>
                        {lang === "nl"
                          ? "Eigen klanten = wie een afspraak bij jou heeft of had (wie bij jou alleen geannuleerde afspraken had, telt niet), of wie de salon zelf in Klanten zette en nog nooit een afspraak had. Klanten van de salon = iedereen in de klantenlijst van de salon."
                          : lang === "es"
                          ? "Clientes propios = quien tiene o tuvo una cita contigo (no cuenta quien solo tuvo citas canceladas contigo), o a quien el salón añadió en Clientes y aún no tuvo ninguna cita. Clientes del salón = cualquiera de la lista de clientes del salón."
                          : "Own clients = anyone who has or had an appointment with you (clients whose only appointments with you were cancelled don't count), or whom the salon added to Clients and who has never had an appointment. Salon clients = anyone in the salon's client list."}
                        {clientStopCfg?.salonPaused && (
                          <span data-staff-client-mode-salon-paused>{" "}{lang === "nl" ? "De salon neemt op dit moment online alleen bestaande klanten aan; dat gaat voor." : lang === "es" ? "Ahora mismo el salón solo acepta clientes existentes online; eso tiene prioridad." : "Right now the salon only takes existing clients online; that comes first."}</span>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Telefoon-agenda (iCal-abonnement) — de medewerkers-versie van
                    de eigenaars-kaart: alleen haar eigen afspraken, en nieuwe
                    of gewijzigde afspraken verschijnen vanzelf in de agenda-app. */}
                <div id="staff-cal-feed-card" className="vl-card" style={{ padding: 18, marginTop: 12 }}>
                  <div style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel, marginBottom: 8 }}>
                    {lang === "nl" ? "Agenda in je telefoon" : lang === "es" ? "Calendario en tu teléfono" : "Calendar on your phone"}
                  </div>
                  <div style={{ fontSize: 11, color: c.textLabel, marginBottom: 14, lineHeight: 1.5 }}>
                    {lang === "nl"
                      ? "Abonneer je telefoon-agenda op jouw Vellu-afspraken. Nieuwe en gewijzigde afspraken verschijnen er vanzelf — alleen die van jou."
                      : lang === "es"
                      ? "Suscribe el calendario de tu teléfono a tus citas de Vellu. Las citas nuevas y modificadas aparecen solas — solo las tuyas."
                      : "Subscribe your phone's calendar to your Vellu appointments. New and changed appointments appear automatically — only yours."}
                  </div>
                  {!myStaff.calendar_feed_token ? (
                    <button className="btn-ghost" style={{ width: "100%", fontSize: 12, borderColor: `${accent}33`, color: accent }}
                      disabled={calFeedBusy}
                      onClick={mintCalendarToken}>
                      <NavIcon name="calendar" size={14} color={accent} /> {calFeedBusy
                        ? (lang === "nl" ? "Bezig..." : lang === "es" ? "Procesando..." : "Working...")
                        : (lang === "nl" ? "Telefoon-agenda activeren" : lang === "es" ? "Activar calendario del teléfono" : "Enable phone calendar")}
                    </button>
                  ) : (
                    <div>
                      <div style={{ display: "flex", gap: 8, alignItems: "stretch", marginBottom: 8 }}>
                        <div style={{
                          flex: 1, minWidth: 0, padding: "10px 12px", background: c.inputBg,
                          border: `1px solid ${c.inputBorder}`, borderRadius: 12, fontSize: 11,
                          fontFamily: "monospace", color: c.textSub, whiteSpace: "nowrap",
                          overflow: "hidden", textOverflow: "ellipsis",
                        }} title={calFeedHttpUrl}>{calFeedHttpUrl}</div>
                        <button className="btn-ghost" style={{
                          padding: "0 14px", fontSize: 11, whiteSpace: "nowrap",
                          color: calFeedCopied ? c.success : accent,
                          borderColor: calFeedCopied ? `${c.success}55` : `${accent}33`,
                        }} onClick={copyCalFeed}>
                          <NavIcon name="link" size={13} color={calFeedCopied ? c.success : accent} />{" "}
                          {calFeedCopied ? (lang === "nl" ? "Gekopieerd" : lang === "es" ? "Copiado" : "Copied") : (lang === "nl" ? "Kopieer" : lang === "es" ? "Copiar" : "Copy")}
                        </button>
                      </div>
                      <a href={calFeedWebcalUrl}
                        style={{
                          display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                          width: "100%", padding: "11px 14px", borderRadius: 12, boxSizing: "border-box",
                          background: `${accent}14`, border: `1px solid ${accent}33`, color: accent,
                          fontSize: 12, fontWeight: 600, textDecoration: "none", marginBottom: 8,
                        }}>
                        <NavIcon name="calendar" size={14} color={accent} />
                        {lang === "nl" ? "Openen in Apple / iPhone agenda" : lang === "es" ? "Abrir en Calendario de Apple / iPhone" : "Open in Apple / iPhone Calendar"}
                      </a>
                      <button className="btn-ghost" style={{ width: "100%", fontSize: 11, color: c.textSub, borderColor: c.border, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
                        onClick={() => setCalHelpOpen(o => !o)}>
                        {calHelpOpen
                          ? (lang === "nl" ? "Uitleg verbergen" : lang === "es" ? "Ocultar instrucciones" : "Hide instructions")
                          : (lang === "nl" ? "Hoe koppel ik dit?" : lang === "es" ? "¿Cómo conecto esto?" : "How do I connect this?")}
                        {glyph(calHelpOpen ? "chevUp" : "chevDown", 11)}
                      </button>
                      {calHelpOpen && (
                        <div style={{ marginTop: 12, fontSize: 11, color: c.textSub, lineHeight: 1.6 }}>
                          <div style={{ marginBottom: 12 }}>
                            <div style={{ fontWeight: 600, color: c.text, marginBottom: 4 }}>iPhone / iPad</div>
                            {lang === "nl"
                              ? "Tik hierboven op \"Openen in Apple / iPhone agenda\" en bevestig met Abonneren. Klaar."
                              : lang === "es"
                              ? "Pulsa arriba en «Abrir en Calendario de Apple / iPhone» y confirma con Suscribirse. Listo."
                              : "Tap \"Open in Apple / iPhone Calendar\" above and confirm with Subscribe. Done."}
                          </div>
                          <div style={{ marginBottom: 12 }}>
                            <div style={{ fontWeight: 600, color: c.text, marginBottom: 4 }}>Android</div>
                            {lang === "nl"
                              ? "Ga op een computer naar calendar.google.com, klik naast \"Andere agenda's\" op +, kies Via URL en plak de gekopieerde link. De afspraken verschijnen daarna vanzelf in de Agenda-app op je Android-telefoon."
                              : lang === "es"
                              ? "Desde un ordenador entra en calendar.google.com, pulsa + junto a «Otros calendarios», elige Desde una URL y pega el enlace copiado. Las citas aparecerán solas en la app Calendario de tu Android."
                              : "On a computer go to calendar.google.com, click + next to \"Other calendars\", choose From URL and paste the copied link. The appointments then show up automatically in the Calendar app on your Android phone."}
                          </div>
                          <div style={{ padding: "8px 10px", background: c.inputBg, borderRadius: 10, color: c.textMuted, fontSize: 10 }}>
                            {lang === "nl"
                              ? "Let op: dit is alleen-lezen en wordt meestal elk uur ververst. Deel deze link niet; iedereen met de link kan jouw afspraken zien."
                              : lang === "es"
                              ? "Ojo: esto es solo lectura y suele actualizarse cada hora. No compartas este enlace; cualquiera que lo tenga puede ver tus citas."
                              : "Note: this is read-only and usually refreshes hourly. Don't share this link; anyone with it can see your appointments."}
                          </div>
                          <button className="btn-ghost" style={{ width: "100%", fontSize: 10, marginTop: 10, color: c.danger, borderColor: `${c.danger}33` }}
                            disabled={calFeedBusy}
                            onClick={rotateCalendarToken}>
                            {lang === "nl" ? "Nieuwe link maken (oude stopt)" : lang === "es" ? "Crear un enlace nuevo (el anterior deja de funcionar)" : "Create a new link (old one stops)"}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>)}

              {/* FACTURATIE TAB */}
              {staffSettingsTab === "facturatie" && canInvoice && (
                <div className="vl-card" style={{ padding: 18 }}>
                  <div style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel, marginBottom: 4 }}>{t.invoiceDetails}</div>
                  <div style={{ fontSize: 11, color: c.textMuted, marginBottom: 14 }}>{t.invoiceSettings}</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    <div>
                      <div style={{ fontSize: 9, color: c.textLabel, marginBottom: 5, letterSpacing: "0.06em", textTransform: "uppercase" }}>{t.address}</div>
                      <input className="input-field" placeholder="Haarlemmerdijk 95, Amsterdam" value={invoiceForm.address} onChange={e => setInvoiceForm(f => ({...f, address: e.target.value}))} style={{ width: "100%" }} />
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                      <div>
                        <div style={{ fontSize: 9, color: c.textLabel, marginBottom: 5, letterSpacing: "0.06em", textTransform: "uppercase" }}>{t.kvkNumber}</div>
                        <input className="input-field" placeholder="12345678" value={invoiceForm.kvk_number} onChange={e => setInvoiceForm(f => ({...f, kvk_number: e.target.value}))} style={{ width: "100%" }} />
                      </div>
                      <div>
                        <div style={{ fontSize: 9, color: c.textLabel, marginBottom: 5, letterSpacing: "0.06em", textTransform: "uppercase" }}>{isVatCountry ? t.btwId : tax.idLabel}</div>
                        <input className="input-field" placeholder={salonProfile.country_code === "NL" ? "NL123456789B01" : ""} value={invoiceForm.btw_id} onChange={e => setInvoiceForm(f => ({...f, btw_id: e.target.value}))} style={{ width: "100%" }} />
                        <div style={{ fontSize: 10, color: c.textMuted, marginTop: 5, lineHeight: 1.5 }}>{isVatCountry
                          ? (lang === "nl" ? "Je eigen BTW-identificatienummer (optioneel)." : lang === "es" ? "Tu propio número de IVA (opcional)." : "Your own VAT ID (optional).")
                          : salonProfile.country_code === "BQ"
                            ? (lang === "nl" ? "Je eigen CRIB-nummer van de Belastingdienst Caribisch Nederland (optioneel). Laat leeg als je geen ABB in rekening brengt." : lang === "es" ? "Tu propio número CRIB de la oficina tributaria del Caribe Neerlandés (opcional). Déjalo en blanco si no cobras ABB." : "Your own CRIB number from the Caribbean Netherlands tax office (optional). Leave blank if you don't charge ABB.")
                            : (lang === "nl" ? `Je eigen ${tax.idLabel} (optioneel). Laat leeg als je geen belasting in rekening brengt.` : lang === "es" ? `Tu propio ${tax.idLabel} (opcional). Déjalo en blanco si no cobras impuestos.` : `Your own ${tax.idLabel} (optional). Leave blank if you don't charge tax.`)}</div>
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 9, color: c.textLabel, marginBottom: 5, letterSpacing: "0.06em", textTransform: "uppercase" }}>{isSepa ? t.ibanNumber : (lang === "nl" ? "Rekeningnummer" : lang === "es" ? "Número de cuenta" : "Account number")}</div>
                      <input className="input-field" placeholder={isSepa ? "NL00 RABO 0000 0000 00" : (lang === "nl" ? "Je rekeningnummer" : lang === "es" ? "Tu número de cuenta" : "Your account number")} value={invoiceForm.iban} onChange={e => setInvoiceForm(f => ({...f, iban: e.target.value}))} style={{ width: "100%", fontFamily: "monospace", letterSpacing: "0.04em" }} />
                      <div style={{ fontSize: 10, color: c.textMuted, marginTop: 5, lineHeight: 1.5 }}>{isSepa
                        ? (lang === "nl" ? "Je IBAN (optioneel) — komt op jouw factuur en wordt gebruikt voor de betaal-QR." : lang === "es" ? "Tu IBAN (opcional) — se muestra en tu factura y se usa para el QR de pago." : "Your IBAN (optional) — shown on your invoice and used for the payment QR.")
                        : (lang === "nl" ? "Je lokale bankrekeningnummer (optioneel) — komt op jouw factuur zodat klanten kunnen overmaken." : lang === "es" ? "Tu número de cuenta bancaria local (opcional) — se muestra en tu factura para que los clientes puedan transferir." : "Your local bank account number (optional) — shown on your invoice so clients can transfer.")}</div>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                      <div>
                        <div style={{ fontSize: 9, color: c.textLabel, marginBottom: 5, letterSpacing: "0.06em", textTransform: "uppercase" }}>{t.invoicePrefix}</div>
                        <input className="input-field" value={invoiceForm.invoice_prefix} onChange={e => setInvoiceForm(f => ({...f, invoice_prefix: e.target.value}))} style={{ width: "100%", fontFamily: "monospace", textTransform: "uppercase" }} />
                        {effectivePrefix(invoiceForm.invoice_prefix) !== String(invoiceForm.invoice_prefix || "").trim() && (
                          <div style={{ fontSize: 10, color: c.textMuted, marginTop: 5, lineHeight: 1.5 }}>
                            {L3(`Leeg of gelijk aan dat van de salon (${salonPrefix}) kan niet; jouw facturen krijgen ${derivedPrefix}.`, `It can't be empty or the salon's own (${salonPrefix}); your invoices get ${derivedPrefix}.`, `No puede estar vacío ni ser el del salón (${salonPrefix}); tus facturas llevan ${derivedPrefix}.`)}
                          </div>
                        )}
                      </div>
                      <div>
                        <div style={{ fontSize: 9, color: c.textLabel, marginBottom: 5, letterSpacing: "0.06em", textTransform: "uppercase" }}>{lang === "nl" ? "Volgend nummer" : lang === "es" ? "Siguiente número" : "Next number"}</div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 14px", background: c.inputBg, borderRadius: 14, border: `1px solid ${c.inputBorder}` }}>
                          <span style={{ fontFamily: "monospace", fontSize: 13, color: accent, fontWeight: 600 }}>{effectivePrefix(invoiceForm.invoice_prefix)}-{String(invoiceForm.next_invoice_number || 1).padStart(4, "0")}</span>
                        </div>
                      </div>
                    </div>
                    {/* Payment requests — own sub-section: only rendered in
                        the invoice email when the item is still open ("Later /
                        factuur" at completion), and it routes to THIS worker's
                        own account. */}
                    <div style={{ borderTop: `1px solid ${c.border}`, paddingTop: 14, marginTop: 4 }}>
                      <div style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel, marginBottom: 4 }}>{lang === "nl" ? "Betaalverzoeken" : lang === "es" ? "Solicitudes de pago" : "Payment requests"}</div>
                      <div style={{ fontSize: 11, color: c.textMuted, marginBottom: 12, lineHeight: 1.5 }}>
                        {isSepa
                          ? (lang === "nl"
                            ? "Rond je een afspraak af met “Later / factuur”, dan krijgt jouw factuur-mail een betaalblok met het exacte openstaande bedrag: een scan-en-betaal QR-code op basis van jouw IBAN (bedrag + omschrijving voor-ingevuld) en optioneel een knop via je eigen bunq.me- of PayPal.Me-link, zónder bedrag — dat wordt er per factuur automatisch achter gezet. Leest de bank-app van de klant de QR niet? IBAN, bedrag en kenmerk staan eronder, dus ze kan het ook zelf overmaken."
                            : "Complete an appointment with “Later / invoice” and your invoice email gets a pay block with the exact open amount: a scan-to-pay QR code based on your IBAN (amount + reference pre-filled) and optionally a button via your own bunq.me or PayPal.Me link, without an amount — it's appended automatically per invoice. Can't the client's banking app read the QR? The IBAN, amount and reference are printed under it, so she can transfer it herself.")
                          : (lang === "nl"
                            ? "Rond je een afspraak af met “Later / factuur”, dan krijgt jouw factuur-mail een betaalblok met jouw bankgegevens (rekeninghouder + rekeningnummer), het exacte openstaande bedrag in jouw valuta en een betaalkenmerk, plus optioneel een knop via je eigen betaallink. De automatische betaal-QR werkt alleen met SEPA/euro-banken, dus buiten de eurozone tonen we die niet."
                            : "Complete an appointment with “Later / invoice” and your invoice email gets a pay block with your bank details (account holder + account number), the exact open amount in your currency and a payment reference, plus optionally a button via your own payment link. The automatic pay-QR only works with SEPA/euro banks, so we don't show it outside the eurozone.")}
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                        <div>
                          <div style={{ fontSize: 9, color: c.textLabel, marginBottom: 5, letterSpacing: "0.06em", textTransform: "uppercase" }}>{lang === "nl" ? "Tenaamstelling rekening" : lang === "es" ? "Nombre del titular de la cuenta" : "Account holder name"}</div>
                          <input className="input-field" placeholder={myStaff.name || ""} value={invoiceForm.iban_holder} onChange={e => setInvoiceForm(f => ({...f, iban_holder: e.target.value}))} style={{ width: "100%" }} />
                        </div>
                        <div>
                          <div style={{ fontSize: 9, color: c.textLabel, marginBottom: 5, letterSpacing: "0.06em", textTransform: "uppercase" }}>{lang === "nl" ? "Betaallink (optioneel)" : lang === "es" ? "Enlace de pago (opcional)" : "Payment link (optional)"}</div>
                          <input className="input-field" placeholder="https://bunq.me/jouwnaam" value={invoiceForm.payment_link} onChange={e => setInvoiceForm(f => ({...f, payment_link: e.target.value}))} style={{ width: "100%" }} />
                        </div>
                      </div>
                    </div>
                  </div>
                  <button className="btn-primary" style={{ marginTop: 14, padding: "12px 24px", fontSize: 12 }} onClick={saveInvoiceDetails}>{invoiceSaved ? <><NavIcon name="check" size={13} color={c.btnOnDark} /> {lang === "nl" ? "Opgeslagen" : lang === "es" ? "Guardado" : "Saved"}</> : t.saveChanges}</button>
                </div>
              )}

              {/* DIENSTEN TAB — collapsible cards like owner */}
              {staffSettingsTab === "diensten" && canEditServices && (
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 12 }}>
                    <div style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel }}>{t.myServices}</div>
                    <div style={{ fontSize: 10, color: c.textMuted }}>{services.length} {lang === "nl" ? "diensten" : lang === "es" ? "servicios" : "services"}</div>
                  </div>
                  {services.length === 0 && (
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: "36px 20px", background: c.bgCard, border: `1px dashed ${c.border}`, borderRadius: 14 }}>
                      <div style={{ opacity: 0.4 }}><NavIcon name="diensten" size={32} color={c.textMuted} /></div>
                      <div style={{ fontSize: 12, color: c.textSub }}>{t.noServices || L3("Je hebt nog geen diensten", "No services yet", "Todavía no hay servicios")}</div>
                    </div>
                  )}
                  {services.map(s => {
                    const isExp = expandedStaffSvc === s.id;
                    const isEdit = editingSvc === s.id;
                    const heroPhoto = s.photos?.[0]?.url;
                    const varCount = (s.variants || []).length;
                    const extCount = (s.extras || []).length;
                    const photoCount = (s.photos || []).length;
                    return (
                      <div key={s.id} style={{ background: c.bgCard, border: `1px solid ${isExp ? `${accent}44` : c.border}`, borderRadius: 14, marginBottom: 10, overflow: "hidden", transition: "border-color 0.2s" }}>
                        {isEdit ? (
                          <div style={{ padding: 18 }}>
                            <div style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel, marginBottom: 12 }}>{lang === "nl" ? "Dienst bewerken" : lang === "es" ? "Editar servicio" : "Edit service"}</div>
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
                              <div>
                                <div style={{ fontSize: 9, color: c.textLabel, marginBottom: 4, letterSpacing: "0.06em", textTransform: "uppercase" }}>{lang === "nl" ? "Naam (NL)" : lang === "es" ? "Nombre (NL)" : "Name (NL)"}</div>
                                <input className="input-field" value={editSvcForm.name_nl} onChange={e => setEditSvcForm(f => ({...f, name_nl: e.target.value}))} style={{ fontSize: 13, padding: "10px 12px", width: "100%" }} />
                              </div>
                              <div>
                                <div style={{ fontSize: 9, color: c.textLabel, marginBottom: 4, letterSpacing: "0.06em", textTransform: "uppercase" }}>{lang === "nl" ? "Naam (EN)" : lang === "es" ? "Nombre (EN)" : "Name (EN)"}</div>
                                <input className="input-field" value={editSvcForm.name_en} onChange={e => setEditSvcForm(f => ({...f, name_en: e.target.value}))} style={{ fontSize: 13, padding: "10px 12px", width: "100%" }} />
                              </div>
                              <div>
                                <div style={{ fontSize: 9, color: c.textLabel, marginBottom: 4, letterSpacing: "0.06em", textTransform: "uppercase" }}>{lang === "nl" ? `Prijs (${cur})` : lang === "es" ? `Precio (${cur})` : `Price (${cur})`}</div>
                                <input className="input-field" type="number" value={editSvcForm.price} onChange={e => setEditSvcForm(f => ({...f, price: e.target.value}))} style={{ fontSize: 13, padding: "10px 12px", width: "100%" }} />
                              </div>
                              <div>
                                <div style={{ fontSize: 9, color: c.textLabel, marginBottom: 4, letterSpacing: "0.06em", textTransform: "uppercase" }}>{lang === "nl" ? "Duur" : lang === "es" ? "Duración" : "Duration"}</div>
                                <DurationInput lang={lang} value={editSvcForm.duration} onChange={v => setEditSvcForm(f => ({...f, duration: v}))} style={{ fontSize: 13, padding: "10px 12px", width: "100%" }} />
                              </div>
                            </div>
                            <div style={{ display: "flex", gap: 8 }}>
                              <button className="btn-primary" style={{ flex: 1, padding: "11px 18px", fontSize: 11, display: "inline-flex", alignItems: "center", gap: 8, justifyContent: "center" }} onClick={async () => {
                                const n = await hertaalNaBewerken(editSvcForm, s, [{ nl: "name_nl", en: "name_en" }], lang);
                                const naamNl = n.name_nl || n.name_en;
                                const { error } = await supabase.from("services").update({ name_nl: naamNl, name_en: n.name_en, name_es: n.name_es || null, name: naamNl, price: parseFloat(editSvcForm.price), duration: parseInt(editSvcForm.duration) }).eq("id", s.id).eq("owner_id", salonProfile.id);
                                if (error) { toast.show(lang === "nl" ? "Opslaan mislukt" : lang === "es" ? "Error al guardar" : "Save failed", "error"); return; }
                                setServices(svcs => svcs.map(sv => sv.id === s.id ? {...sv, name_nl: naamNl, name_en: n.name_en, name_es: n.name_es || null, price: editSvcForm.price, duration: editSvcForm.duration} : sv));
                                setEditingSvc(null);
                              }}><NavIcon name="check" size={12} color={c.btnOnDark} /> {t.saveChanges}</button>
                              <button className="btn-ghost" style={{ padding: "11px 18px" }} onClick={() => setEditingSvc(null)}><NavIcon name="xmark" size={12} /></button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div style={{ display: "flex", alignItems: "center", gap: 14, padding: 16, cursor: "pointer", background: isExp ? `${accent}08` : "transparent", transition: "background 0.15s" }}
                              onClick={() => setExpandedStaffSvc(isExp ? null : s.id)}>
                              {(heroPhoto || serviceIconKeyOf(s, svcCategories) !== "none") && (
                              <div style={{ width: 48, height: 48, borderRadius: 12, background: heroPhoto ? "transparent" : c.inputBg, border: `1px solid ${c.border}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, overflow: "hidden", position: "relative" }}>
                                {heroPhoto ? (
                                  <img src={heroPhoto} alt="" loading="lazy" onError={e => { e.target.style.display = "none"; }} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                                ) : null}
                                {!heroPhoto && <ServiceIcon name={serviceIconKeyOf(s, svcCategories)} size={18} color={c.textMuted} />}
                              </div>
                              )}
                              <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
                                <div style={{ fontSize: 14, fontWeight: 500, color: c.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{lang === "nl" ? s.name_nl : lang === "es" ? (s.name_es || s.name_en || s.name_nl) : (s.name_en || s.name_nl)}</div>
                                <div style={{ fontSize: 11, color: c.textMuted, marginTop: 3, display: "flex", gap: 8, flexWrap: "wrap" }}>
                                  <span>{s.duration} {t.min}</span>
                                  {varCount > 0 && <><span>·</span><span>{varCount} {lang === "nl" ? "varianten" : lang === "es" ? "variantes" : "variants"}</span></>}
                                  {extCount > 0 && <><span>·</span><span>{extCount} extras</span></>}
                                  {photoCount > 0 && <><span>·</span><span>{photoCount} {lang === "nl" ? "foto's" : lang === "es" ? "fotos" : "photos"}</span></>}
                                </div>
                              </div>
                              <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 22, fontWeight: 400, color: accent, flexShrink: 0, lineHeight: 1, whiteSpace: "nowrap" }}>
                                {varCount > 0 ? `${t.from} ${fmtAmt(cur, variantFromPrice(s.variants))}` : `${fmtAmt(cur, parseFloat(s.price))}`}
                              </div>
                              <div style={{ display: "flex", gap: 6, flexShrink: 0 }} onClick={e => e.stopPropagation()}>
                                <button onClick={() => { setEditingSvc(s.id); setEditSvcForm({ name_nl: s.name_nl, name_en: s.name_en || "", price: s.price, duration: s.duration }); setExpandedStaffSvc(null); }}
                                  style={{ width: 32, height: 32, borderRadius: 10, border: `1px solid ${c.inputBorder}`, background: "transparent", color: c.textSub, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                                  <NavIcon name="edit" size={13} color="currentColor" />
                                </button>
                                <div style={{ width: 32, height: 32, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", color: c.textMuted, transform: isExp ? "rotate(180deg)" : "none", transition: "transform 0.2s" }}>
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><polyline points="6 9 12 15 18 9" /></svg>
                                </div>
                              </div>
                            </div>

                            {isExp && (
                              <div style={{ padding: "0 16px 18px", borderTop: `1px solid ${c.border}` }}>
                                {/* Variants */}
                                <div style={{ marginTop: 18 }}>
                                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
                                    <div style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel, fontWeight: 600 }}>{t.variants}</div>
                                    <div style={{ fontSize: 10, color: c.textMuted }}>{varCount}</div>
                                  </div>
                                  {(s.variants || []).map(v => editingVar === v.id ? (
                                    <div key={v.id} style={{ background: c.bg, border: `1px solid ${accent}44`, borderRadius: 12, padding: 12, marginBottom: 6 }}>
                                      {(() => { const lbl = { fontSize: 9, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: c.textLabel, marginBottom: 4, display: "block" }; return (
                                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 8 }}>
                                        <div><label style={lbl}>{lang === "nl" ? "Naam (Nederlands)" : lang === "es" ? "Nombre (neerlandés)" : "Name (Dutch)"}</label><input className="input-field" value={editVarForm.name_nl} onChange={ev => setEditVarForm(f => ({...f, name_nl: ev.target.value}))} style={{ fontSize: 12, padding: "9px 11px", width: "100%" }} /></div>
                                        <div><label style={lbl}>{lang === "nl" ? "Naam (Engels)" : lang === "es" ? "Nombre (inglés)" : "Name (English)"}</label><input className="input-field" value={editVarForm.name_en} onChange={ev => setEditVarForm(f => ({...f, name_en: ev.target.value}))} style={{ fontSize: 12, padding: "9px 11px", width: "100%" }} /></div>
                                        <div><label style={lbl}>{lang === "nl" ? `Prijs (${cur})` : lang === "es" ? `Precio (${cur})` : `Price (${cur})`}</label><input className="input-field" type="number" value={editVarForm.price} onChange={ev => setEditVarForm(f => ({...f, price: ev.target.value}))} style={{ fontSize: 12, padding: "9px 11px", width: "100%" }} /></div>
                                        <div><label style={lbl}>{lang === "nl" ? "Duur" : lang === "es" ? "Duración" : "Duration"}</label><DurationInput lang={lang} value={editVarForm.duration} onChange={v => setEditVarForm(f => ({...f, duration: v}))} style={{ fontSize: 12, padding: "9px 11px", width: "100%" }} /></div>
                                      </div>
                                      ); })()}
                                      {(() => { const lbl2 = { fontSize: 9, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: c.textLabel, marginBottom: 4, display: "block" }; return (
                                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 8 }}>
                                        <div><label style={lbl2}>{lang === "nl" ? "Omschrijving (NL)" : lang === "es" ? "Descripción (NL)" : "Description (NL)"}</label><input className="input-field" value={editVarForm.description_nl} onChange={ev => setEditVarForm(f => ({...f, description_nl: ev.target.value}))} style={{ fontSize: 12, padding: "9px 11px", width: "100%" }} /></div>
                                        <div><label style={lbl2}>{lang === "nl" ? "Omschrijving (EN)" : lang === "es" ? "Descripción (EN)" : "Description (EN)"}</label><input className="input-field" value={editVarForm.description_en} onChange={ev => setEditVarForm(f => ({...f, description_en: ev.target.value}))} style={{ fontSize: 12, padding: "9px 11px", width: "100%" }} /></div>
                                      </div>
                                      ); })()}
                                      <div style={{ display: "flex", gap: 6 }}>
                                        <button className="btn-ghost" style={{ flex: 1, padding: "9px 14px", display: "inline-flex", alignItems: "center", gap: 6, justifyContent: "center", color: accent, borderColor: `${accent}55` }} onClick={async () => {
                                          const price = parseFloat(editVarForm.price);
                                          const duration = parseInt(editVarForm.duration);
                                          if (!editVarForm.name_nl || !Number.isFinite(price) || !Number.isFinite(duration)) { toast.show(lang === "nl" ? "Vul alle velden in" : lang === "es" ? "Completa todos los campos" : "Fill in all fields", "error"); return; }
                                          const n = await hertaalNaBewerken(editVarForm, v, [{ nl: "name_nl", en: "name_en" }, { nl: "description_nl", en: "description_en" }], lang);
                                          const velden = { name_nl: n.name_nl || n.name_en, name_en: n.name_en || null, name_es: n.name_es || null, description_nl: n.description_nl || null, description_en: n.description_en || null, description_es: n.description_es || null };
                                          const { error } = await supabase.from("service_variants").update({ ...velden, price, duration }).eq("id", v.id);
                                          if (error) { toast.show(lang === "nl" ? "Opslaan mislukt" : lang === "es" ? "Error al guardar" : "Save failed", "error"); return; }
                                          setServices(svcs => svcs.map(sv => sv.id === s.id ? {...sv, variants: sv.variants.map(vr => vr.id === v.id ? {...vr, ...velden, price, duration} : vr)} : sv));
                                          setEditingVar(null);
                                        }}><NavIcon name="check" size={12} color="currentColor" /> {lang === "nl" ? "Opslaan" : lang === "es" ? "Guardar" : "Save"}</button>
                                        <button className="btn-ghost" style={{ padding: "9px 14px" }} onClick={() => setEditingVar(null)}><NavIcon name="xmark" size={12} color="currentColor" /></button>
                                      </div>
                                    </div>
                                  ) : (
                                    <div key={v.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", background: c.bg, border: `1px solid ${c.border}`, borderRadius: 12, marginBottom: 6 }}>
                                      <div style={{ flex: 1, minWidth: 0 }}>
                                        <div style={{ fontSize: 12, fontWeight: 500, color: c.text }}>{v.name_nl}</div>
                                        {(lang === "nl" ? v.description_nl : lang === "es" ? (v.description_es || v.description_en || v.description_nl) : (v.description_en || v.description_nl)) && (
                                          <div style={{ fontSize: 10, color: c.textMuted, marginTop: 2 }}>{lang === "nl" ? v.description_nl : lang === "es" ? (v.description_es || v.description_en || v.description_nl) : (v.description_en || v.description_nl)}</div>
                                        )}
                                        <div style={{ fontSize: 10, color: c.textLabel, marginTop: 2 }}>{v.duration} {t.min}</div>
                                      </div>
                                      <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 18, color: accent }}>{fmtAmt(cur, parseFloat(v.price))}</div>
                                      <div style={{ display: "flex", gap: 4 }}>
                                        <button onClick={() => { setEditingVar(v.id); setEditVarForm({ name_nl: v.name_nl, name_en: v.name_en || "", price: v.price, duration: v.duration, description_nl: v.description_nl || "", description_en: v.description_en || "" }); }}
                                          style={{ width: 28, height: 28, borderRadius: 8, border: `1px solid ${c.inputBorder}`, background: "transparent", color: c.textSub, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                                          <NavIcon name="edit" size={11} color="currentColor" />
                                        </button>
                                        <button onClick={async () => { if (!await showConfirm(lang === "nl" ? "Deze variant verwijderen?" : lang === "es" ? "¿Eliminar esta variante?" : "Delete this variant?")) return; const { error } = await supabase.from("service_variants").delete().eq("id", v.id).eq("service_id", s.id); if (error) { toast.show(lang === "nl" ? "Verwijderen mislukt" : lang === "es" ? "Error al eliminar" : "Delete failed", "error"); return; } setServices(svcs => svcs.map(sv => sv.id === s.id ? {...sv, variants: sv.variants.filter(vr => vr.id !== v.id)} : sv)); }}
                                          style={{ width: 28, height: 28, borderRadius: 8, border: `1px solid ${c.danger}26`, background: "transparent", color: c.danger, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                                          <NavIcon name="xmark" size={11} color="currentColor" />
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                  <VariantAdder serviceId={s.id} lang={lang} t={t} accent={accent} cur={cur} nextPosition={(s.variants || []).reduce((m, x) => Math.max(m, x.position ?? -1), -1) + 1} onAdd={(variant) => {
                                    setServices(svcs => svcs.map(sv => sv.id === s.id ? {...sv, variants: [...(sv.variants||[]), variant]} : sv));
                                  }} />
                                </div>

                                {/* Extras */}
                                <div style={{ marginTop: 18 }}>
                                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
                                    <div style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel, fontWeight: 600 }}>{t.extras}</div>
                                    <div style={{ fontSize: 10, color: c.textMuted }}>{extCount}</div>
                                  </div>
                                  {(s.extras || []).map(e => editingExtra === e.id ? (
                                    <div key={e.id} style={{ background: c.bg, border: `1px solid ${accent}44`, borderRadius: 12, padding: 12, marginBottom: 6 }}>
                                      {(() => { const lbl = { fontSize: 9, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: c.textLabel, marginBottom: 4, display: "block" }; return (
                                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 8 }}>
                                        <div><label style={lbl}>{lang === "nl" ? "Naam (Nederlands)" : lang === "es" ? "Nombre (neerlandés)" : "Name (Dutch)"}</label><input className="input-field" value={editExtraForm.name_nl} onChange={ev => setEditExtraForm(f => ({...f, name_nl: ev.target.value}))} style={{ fontSize: 12, padding: "9px 11px", width: "100%" }} /></div>
                                        <div><label style={lbl}>{lang === "nl" ? "Naam (Engels)" : lang === "es" ? "Nombre (inglés)" : "Name (English)"}</label><input className="input-field" value={editExtraForm.name_en} onChange={ev => setEditExtraForm(f => ({...f, name_en: ev.target.value}))} style={{ fontSize: 12, padding: "9px 11px", width: "100%" }} /></div>
                                        <div style={{ gridColumn: "span 2" }}><label style={lbl}>{lang === "nl" ? `Prijs (${cur})` : lang === "es" ? `Precio (${cur})` : `Price (${cur})`}</label><input className="input-field" type="number" value={editExtraForm.price} onChange={ev => setEditExtraForm(f => ({...f, price: ev.target.value}))} style={{ fontSize: 12, padding: "9px 11px", width: "100%" }} /></div>
                                      </div>
                                      ); })()}
                                      <div style={{ display: "flex", gap: 6 }}>
                                        <button className="btn-ghost" style={{ flex: 1, padding: "9px 14px", display: "inline-flex", alignItems: "center", gap: 6, justifyContent: "center", color: accent, borderColor: `${accent}55` }} onClick={async () => {
                                          const price = parseFloat(editExtraForm.price);
                                          if (!editExtraForm.name_nl || !Number.isFinite(price)) { toast.show(lang === "nl" ? "Vul alle velden in" : lang === "es" ? "Completa todos los campos" : "Fill in all fields", "error"); return; }
                                          const { error } = await supabase.from("service_extras").update({ name_nl: editExtraForm.name_nl, name_en: editExtraForm.name_en || null, price }).eq("id", e.id);
                                          if (error) { toast.show(lang === "nl" ? "Opslaan mislukt" : lang === "es" ? "Error al guardar" : "Save failed", "error"); return; }
                                          setServices(svcs => svcs.map(sv => sv.id === s.id ? {...sv, extras: sv.extras.map(ex => ex.id === e.id ? {...ex, name_nl: editExtraForm.name_nl, name_en: editExtraForm.name_en || null, price} : ex)} : sv));
                                          setEditingExtra(null);
                                        }}><NavIcon name="check" size={12} color="currentColor" /> {lang === "nl" ? "Opslaan" : lang === "es" ? "Guardar" : "Save"}</button>
                                        <button className="btn-ghost" style={{ padding: "9px 14px" }} onClick={() => setEditingExtra(null)}><NavIcon name="xmark" size={12} color="currentColor" /></button>
                                      </div>
                                    </div>
                                  ) : (
                                    <div key={e.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", background: c.bg, border: `1px solid ${c.border}`, borderRadius: 12, marginBottom: 6 }}>
                                      <span style={{ fontSize: 16, color: accent, lineHeight: 1 }}>+</span>
                                      <div style={{ flex: 1, fontSize: 12, fontWeight: 500, color: c.text }}>{e.name_nl}</div>
                                      <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 16, color: accent }}>+{fmtAmt(cur, parseFloat(e.price))}</div>
                                      <div style={{ display: "flex", gap: 4 }}>
                                        <button onClick={() => { setEditingExtra(e.id); setEditExtraForm({ name_nl: e.name_nl, name_en: e.name_en || "", price: e.price }); }}
                                          style={{ width: 28, height: 28, borderRadius: 8, border: `1px solid ${c.inputBorder}`, background: "transparent", color: c.textSub, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                                          <NavIcon name="edit" size={11} color="currentColor" />
                                        </button>
                                        <button onClick={async () => { if (!await showConfirm(lang === "nl" ? "Deze extra verwijderen?" : lang === "es" ? "¿Eliminar este extra?" : "Delete this extra?")) return; const { error } = await supabase.from("service_extras").delete().eq("id", e.id).eq("service_id", s.id); if (error) { toast.show(lang === "nl" ? "Verwijderen mislukt" : lang === "es" ? "Error al eliminar" : "Delete failed", "error"); return; } setServices(svcs => svcs.map(sv => sv.id === s.id ? {...sv, extras: sv.extras.filter(ex => ex.id !== e.id)} : sv)); }}
                                          style={{ width: 28, height: 28, borderRadius: 8, border: `1px solid ${c.danger}26`, background: "transparent", color: c.danger, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                                          <NavIcon name="xmark" size={11} color="currentColor" />
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                  <ExtraAdder serviceId={s.id} lang={lang} t={t} accent={accent} cur={cur} nextPosition={(s.extras || []).reduce((m, x) => Math.max(m, x.position ?? -1), -1) + 1} onAdd={(extra) => {
                                    setServices(svcs => svcs.map(sv => sv.id === s.id ? {...sv, extras: [...(sv.extras||[]), extra]} : sv));
                                  }} />
                                </div>

                                {/* Photos */}
                                <div style={{ marginTop: 18 }}>
                                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
                                    <div style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel, fontWeight: 600 }}>{lang === "nl" ? "Foto's" : lang === "es" ? "Fotos" : "Photos"}</div>
                                    <div style={{ fontSize: 10, color: c.textMuted }}>{photoCount}</div>
                                  </div>
                                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                                    {(s.photos || []).map(p => (
                                      <div key={p.id} style={{ position: "relative", flexShrink: 0 }}>
                                        <img src={p.url} loading="lazy" style={{ width: 72, height: 72, borderRadius: 10, objectFit: "cover", border: `1px solid ${c.border}` }} />
                                        <button onClick={() => staffDeletePhoto(s.id, p.id, p.url)}
                                          style={{ position: "absolute", top: -6, right: -6, width: 20, height: 20, borderRadius: "50%", background: c.danger, color: "#fff", border: `2px solid ${c.bgCard}`, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0 }}>
                                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                                        </button>
                                      </div>
                                    ))}
                                    <label style={{ width: 72, height: 72, borderRadius: 10, border: `1.5px dashed ${accent}55`, background: `${accent}06`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", cursor: "pointer", gap: 2, flexShrink: 0, opacity: staffPhotoUploading === s.id ? 0.5 : 1 }}>
                                      {staffPhotoUploading === s.id ? (
                                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" style={{ animation: "spin 1s linear infinite" }}>
                                          <path d="M21 12a9 9 0 11-6.219-8.56" />
                                        </svg>
                                      ) : (
                                        <>
                                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="16" /><line x1="8" y1="12" x2="16" y2="12" /></svg>
                                          <span style={{ fontSize: 9, color: accent, letterSpacing: "0.04em", textTransform: "uppercase", fontWeight: 600 }}>{lang === "nl" ? "Foto" : lang === "es" ? "Foto" : "Photo"}</span>
                                        </>
                                      )}
                                      <input accept="image/*" multiple type="file" style={{ display: "none" }}
                                        onChange={e => Array.from(e.target.files).forEach(f => staffAddPhoto(s.id, f))} />
                                    </label>
                                  </div>
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                  <div style={{ marginTop: 12, textAlign: "center", fontSize: 11, color: c.textMuted, padding: "12px 0" }}>{t.contactOwnerServices}</div>
                </div>
              )}

              <button className="btn-ghost" style={{ width: "100%", marginTop: 16, display: isMobile ? "block" : "none" }} onClick={logoutGuarded}>{t.logout}</button>
            </div>
          )}
          </div>
        </div>

        {/* Instellingen verlaten met iets niet opgeslagen (06-12-2026), zoals
            bij de eigenaar: opslaan, niet opslaan (terug naar hoe het was) of
            verder aanpassen. De tabbladnamen springen naar de wijziging. */}
        {leaveAsk && (() => {
          const tabName = (k) => k === "werktijden" ? (lang === "nl" ? "Werktijden" : lang === "es" ? "Horario" : "Hours") : (lang === "nl" ? "Facturatie" : lang === "es" ? "Facturación" : "Invoicing");
          const target = leaveAsk.target;
          return (
            <div role="dialog" aria-modal="true" aria-labelledby="unsaved-settings-title" data-unsaved-settings
              onClick={() => { if (!leaveSaving) setLeaveAsk(null); }}
              style={{ position: "fixed", inset: 0, background: c.overlay, backdropFilter: "blur(12px)", zIndex: 400, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
              <div onClick={e => e.stopPropagation()} style={{ background: c.bg, border: "1px solid " + c.border, borderRadius: 16, padding: isMobile ? "24px 20px 16px" : "28px 26px 18px", maxWidth: 380, width: "100%", textAlign: "center" }}>
                <div id="unsaved-settings-title" style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 24, fontWeight: 300, color: c.text, marginBottom: 8, lineHeight: 1.2 }}>
                  {lang === "nl" ? "Wijzigingen opslaan?" : lang === "es" ? "¿Guardar los cambios?" : "Save your changes?"}
                </div>
                <div style={{ fontSize: 13, color: c.textSub, lineHeight: 1.55, marginBottom: staffDirtyTabs.length ? 12 : 20 }}>
                  {lang === "nl" ? "Je hebt iets aangepast in je instellingen, maar nog niet opgeslagen."
                    : lang === "es" ? "Cambiaste algo en tus ajustes, pero aún no lo has guardado."
                    : "You changed something in your settings but haven't saved it yet."}
                </div>
                {staffDirtyTabs.length > 0 && (
                  <div data-unsaved-tabs style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "center", alignItems: "center", marginBottom: 20 }}>
                    <span style={{ fontSize: 11, color: c.textMuted }}>{lang === "nl" ? "Gewijzigd in" : lang === "es" ? "Cambios en" : "Changed in"}</span>
                    {staffDirtyTabs.map(k => (
                      <button key={k} type="button" data-unsaved-tab={k} disabled={leaveSaving}
                        onClick={() => { setLeaveAsk(null); setStaffSettingsTab(k); }}
                        title={lang === "nl" ? "Bekijk dit tabblad" : lang === "es" ? "Ver esta pestaña" : "View this tab"}
                        style={{ fontSize: 11, fontWeight: 600, padding: "5px 10px", borderRadius: 8, border: `1px solid ${accent}44`, background: `${accent}12`, color: accent, cursor: "pointer", fontFamily: "var(--body-font, 'Jost', sans-serif)" }}>
                        {tabName(k)}
                      </button>
                    ))}
                  </div>
                )}
                <div style={{ display: "flex", flexDirection: isMobile ? "column" : "row-reverse", gap: 8 }}>
                  <button type="button" className="btn-primary" data-unsaved-save autoFocus disabled={leaveSaving}
                    onClick={async () => {
                      setLeaveSaving(true);
                      const ok = await saveStaffSettings();
                      setLeaveSaving(false);
                      // Mislukt: blijven, de melding zegt wat er mis is.
                      if (ok) finishLeave(target); else setLeaveAsk(null);
                    }}
                    style={{ flex: 1, borderRadius: 8, opacity: leaveSaving ? 0.6 : 1 }}>
                    {leaveSaving ? (lang === "nl" ? "Bezig…" : lang === "es" ? "Guardando…" : "Saving…") : (lang === "nl" ? "Opslaan" : lang === "es" ? "Guardar" : "Save")}
                  </button>
                  <button type="button" className="btn-ghost" data-unsaved-discard disabled={leaveSaving}
                    onClick={() => { revertStaffSettings(); finishLeave(target); }}
                    style={{ flex: 1, borderRadius: 8 }}>
                    {lang === "nl" ? "Niet opslaan" : lang === "es" ? "No guardar" : "Don't save"}
                  </button>
                </div>
                <button type="button" data-unsaved-stay disabled={leaveSaving} onClick={() => setLeaveAsk(null)}
                  style={{ marginTop: 10, background: "none", border: "none", color: c.textSub, fontSize: 12, cursor: "pointer", padding: "8px 12px", fontFamily: "var(--body-font, 'Jost', sans-serif)", textDecoration: "underline", textUnderlineOffset: 3 }}>
                  {lang === "nl" ? "Verder aanpassen" : lang === "es" ? "Seguir editando" : "Keep editing"}
                </button>
              </div>
            </div>
          );
        })()}

        {/* Add Appointment Modal */}
        {showAddAppt && (
          <div style={{ position: "fixed", inset: 0, background: c.overlay, backdropFilter: "blur(12px)", zIndex: 300, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }} onClick={() => !addApptLoading && setShowAddAppt(false)}>
            <div style={{ background: c.bg, border: "1px solid " + c.border, borderRadius: 16, padding: 28, maxWidth: 460, width: "100%", maxHeight: "90vh", overflowY: "auto" }} onClick={e => e.stopPropagation()}>
              {!addApptDone ? (<>
                <div style={{ textAlign: "center", marginBottom: 20 }}>
                  <div style={{ marginBottom: 10 }}><NavIcon name="calendar" size={32} color={accent} /></div>
                  <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 22, fontWeight: 300 }}>{t.addAppointment}</div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div>
                    <SL>{t.selectServiceFor}</SL>
                    <select className="input-field" value={addApptForm.service_id} onChange={e => setAddApptForm(f => ({...f, service_id: e.target.value, variant_id: ""}))} style={{ fontSize: 12 }}>
                      <option value="" style={{ background: c.selectBg }}>—</option>
                      {/* Haar teamprijs, zoals de boekingspagina rekent (S1-14). */}
                      {services.map(s => <option key={s.id} value={s.id} style={{ background: c.selectBg }}>{svcNameOf(s)} — {fmtAmt(cur, myPriceOf(s, null))}</option>)}
                    </select>
                  </div>
                  {(() => {
                    const selSvc = services.find(s => s.id === addApptForm.service_id);
                    if (!selSvc?.variants?.length) return null;
                    return (
                      <div>
                        <SL>{lang === "nl" ? "Variant" : lang === "es" ? "Variante" : "Variant"}</SL>
                        <select className="input-field" value={addApptForm.variant_id || ""} onChange={e => setAddApptForm(f => ({...f, variant_id: e.target.value}))} style={{ fontSize: 12 }}>
                          <option value="" style={{ background: c.selectBg }}>—</option>
                          {selSvc.variants.map(v => <option key={v.id} value={v.id} style={{ background: c.selectBg }}>{v.name_nl} — {fmtAmt(cur, myPriceOf(selSvc, v))}</option>)}
                        </select>
                      </div>
                    );
                  })()}
                  <div>
                    <SL>{t.selectDateFor}</SL>
                    <div style={{ display: "flex", gap: 8 }}>
                      <input type="date" className="input-field" value={addApptForm.date} onChange={e => setAddApptForm(f => ({...f, date: e.target.value}))} style={{ fontSize: 12, flex: 1 }} />
                      <select className="input-field" value={addApptForm.time} onChange={e => setAddApptForm(f => ({...f, time: e.target.value}))} style={{ fontSize: 12, flex: 1 }}>
                        <option value="" style={{ background: c.selectBg }}>—</option>
                        {TIMES.map(tt => <option key={tt} value={tt} style={{ background: c.selectBg }}>{fmtTime(tt)}</option>)}
                      </select>
                    </div>
                  </div>
                  <div>
                    <SL>{t.clientDetails}</SL>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <input className="input-field" placeholder={t.name} value={addApptForm.client_name} onChange={e => setAddApptForm(f => ({...f, client_name: e.target.value}))} style={{ fontSize: 12 }} />
                      <input className="input-field" placeholder={t.email} type="email" value={addApptForm.client_email} onChange={e => setAddApptForm(f => ({...f, client_email: e.target.value}))} style={{ fontSize: 12 }} />
                      <EmailTypoHint value={addApptForm.client_email} onFix={v => setAddApptForm(f => ({ ...f, client_email: v }))} lang={lang} c={c} accent={accent} style={{ margin: "-2px 0 0" }} />
                      <input className="input-field" placeholder={`${t.phone} (${t.optional})`} value={addApptForm.client_phone} onChange={e => setAddApptForm(f => ({...f, client_phone: e.target.value}))} style={{ fontSize: 12 }} />
                      {/* Verjaardag — alleen als de salon de verjaardagsactie
                          aan heeft staan; zelfde veld als in de eigenaars-app. */}
                      {salonProfile.birthday_feature_enabled && (
                        <div>
                          <div style={{ fontSize: 9, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: c.textLabel, marginBottom: 4 }}>
                            {t.birthday} ({t.allergiesOptional})
                          </div>
                          <input className="input-field" type="date" max={fmt(salonToday())} value={addApptForm.client_birthday || ""} onChange={e => setAddApptForm(f => ({...f, client_birthday: e.target.value}))} style={{ fontSize: 12, width: "100%" }} />
                        </div>
                      )}
                    </div>
                    {/* Opt-out for the client's confirmation email — useful when
                        back-filling a booking the client already knows about. */}
                    <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12, cursor: "pointer", fontSize: 12, color: c.textSub, userSelect: "none" }}>
                      <input type="checkbox" checked={addApptForm.notify_client !== false} onChange={e => setAddApptForm(f => ({...f, notify_client: e.target.checked}))} style={{ accentColor: accent, width: 15, height: 15, flexShrink: 0 }} />
                      {lang === "nl" ? "Stuur bevestiging naar de klant" : lang === "es" ? "Enviar confirmación al cliente" : "Send confirmation to the client"}
                    </label>
                    {/* Taal van de klant: bevestiging nu en herinneringen/annuleringen
                        later gaan in deze taal, niet in de schermtaal (S1-21). */}
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 12, color: c.textSub }}>{L3("Taal van de klant", "Client's language", "Idioma del cliente")}</span>
                      <div role="radiogroup" aria-label={L3("Taal van de klant", "Client's language", "Idioma del cliente")} style={{ display: "flex", gap: 4, padding: 3, background: c.inputBg, borderRadius: 8, border: `1px solid ${c.inputBorder}` }}>
                        {[["nl", "NL"], ["en", "EN"], ["es", "ES"]].map(([code, label]) => {
                          const on = (addApptForm.lang || salonLangOf(salonProfile)) === code;
                          return (
                            <button key={code} type="button" role="radio" aria-checked={on} onClick={() => setAddApptForm(f => ({ ...f, lang: code }))}
                              style={{ padding: "5px 12px", borderRadius: 6, border: "none", cursor: "pointer", fontSize: 10, fontWeight: 600, letterSpacing: "0.06em", fontFamily: "var(--body-font, 'Jost', sans-serif)", background: on ? accent : "transparent", color: on ? c.btnOnDark : c.textSub, boxShadow: on ? selRing(accent, c.bg, false) : "none" }}>{label}</button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
                <button className="btn-primary" style={{ marginTop: 16 }} disabled={addApptLoading || !addApptForm.service_id || !addApptForm.date || !addApptForm.time || !addApptForm.client_name || !addApptForm.client_email}
                  onClick={async () => {
                    setAddApptLoading(true);
                    const svc = services.find(s => s.id === addApptForm.service_id);
                    const variant = svc?.variants?.find(v => v.id === addApptForm.variant_id);
                    // De prijslijst ververst ook terwijl dit venster open is. Is
                    // de gekozen dienst of optie intussen verwijderd, dan niet
                    // boeken met een prijs van 0 of zonder optie: opnieuw laten kiezen.
                    if (!svc || (addApptForm.variant_id && !variant)) {
                      toast.show(lang === "nl" ? "De gekozen dienst of optie staat niet meer in je lijst. Kies opnieuw." : lang === "es" ? "El servicio u opción elegido ya no está en tu lista. Vuelve a elegir." : "The chosen service or option is no longer in your list. Please choose again.", "error");
                      // De verdwenen keuze uit het formulier halen, zodat het
                      // scherm toont wat opnieuw gekozen moet worden (geen dienst
                      // = knop uit tot er een gekozen is).
                      setAddApptForm(f => (svc ? { ...f, variant_id: "" } : { ...f, service_id: "", variant_id: "" }));
                      setAddApptLoading(false);
                      return;
                    }
                    const svcLabel = svc ? svcNameOf(svc) + (variant ? " — " + variant.name_nl : "") + ` (${myStaff.name})` : "";
                    // Haar teamprijs als de eigenaar die heeft ingesteld (S1-14).
                    const price = svc ? myPriceOf(svc, variant) : 0;
                    const apptLang = addApptForm.lang || salonLangOf(salonProfile);
                    const duration = variant ? variant.duration : (svc?.duration || 60);
                    const email = addApptForm.client_email.toLowerCase().trim();
                    // Vorm-check: een "." of "geen" als adres ging tot nu toe door
                    // en liet daarna elke mail bij Resend stuklopen (zie OwnerApp).
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                      toast.show(lang === "nl" ? "Ongeldig e-mailadres" : lang === "es" ? "Dirección de correo no válida" : "Invalid email address", "error");
                      setAddApptLoading(false); return;
                    }
                    const nameTrim = addApptForm.client_name.trim();
                    const nameParts = nameTrim.split(" ");
                    // Via de server (staff_create_appointment): altijd op haar
                    // eigen naam, en de klantrij van DEZE salon zoekt of maakt de
                    // server zelf. Terug komt de afspraak zoals zij hem mag zien.
                    const { data: appt, error: apptError } = await supabase.rpc("staff_create_appointment", { p_appt: {
                      owner_id: salonProfile.id, service_id: svc?.id || null,
                      service_name: svcLabel, service_price: price, service_duration: duration,
                      date: addApptForm.date, time: addApptForm.time,
                      client_name: nameTrim, client_email: email, client_phone: addApptForm.client_phone || null,
                      client_first: nameParts[0] || nameTrim, client_last: nameParts.slice(1).join(" ") || "",
                      client_birthday: (addApptForm.client_birthday || "").trim() || null,
                      lang: apptLang,
                      // Zonder klantmail ook geen annuleertoken (de server maakt het).
                      notify_client: addApptForm.notify_client !== false,
                    } });
                    if (apptError || !appt) {
                      toast.show(lang === "nl" ? "Fout bij het toevoegen van afspraak" : lang === "es" ? "Error al añadir la cita" : "Error adding appointment", "error");
                      setAddApptLoading(false);
                      return;
                    }
                    // Het annuleertoken maakt staff_create_appointment (in de
                    // tijdzone van de salon) en meldt dat met cancel_token_made;
                    // send-emails zet de link in de mail. Tokens zijn sinds
                    // 05-12-2026 alleen nog voor de eigenaar leesbaar.
                    // OVERGANG: draait de database nog de oude functie (veld
                    // ontbreekt), dan maakt deze app het token zelf, zoals
                    // voorheen. Weghalen zodra migratie cancel_tokens_owner_only
                    // live is.
                    const serverToken = appt.cancel_token_made === true;
                    const apptRow = { ...appt };
                    delete apptRow.cancel_token_made;
                    // Dezelfde velden eraf als de RPC wegstript (schakelaars van de eigenaar).
                    setAppointments(a => [stripRow(apptRow), ...a]);
                    // Client confirmation — skipped when "notify client" is
                    // unticked (e.g. back-filling a phone booking).
                    let conf = { status: "off" };
                    if (addApptForm.notify_client !== false) {
                      const cancelUrl = serverToken ? null
                        : await createCancellationToken(appt.id, addApptForm.date, addApptForm.time, salonProfile);
                      const mailRes = await sendEmails("booking_confirmation", {
                        appointment_id: appt.id,
                        client_name: addApptForm.client_name, client_email: email,
                        service_name: svcLabel, date: addApptForm.date, time: addApptForm.time,
                        payment: "on-arrival", price, salon_name: salonProfile.business_name, owner_email: null,
                        salon_accent: salonProfile.accent_color || "", salon_logo: salonProfile.logo_url || "", lang: apptLang, currency: cur,
                        cancel_url: cancelUrl || null,
                        // Zelfde termijn als cancel-appointment handhaaft.
                        cancel_deadline_hours: salonProfile.cancel_deadline_hours ?? 0
                      });
                      // Het e-mailadres is hier verplicht (zie de knop), dus geen "no_contact".
                      conf = mailRes?.success ? { status: "sent", to: [email] } : { status: "failed" };
                    }
                    // Notify owner about new booking. Geen owner_email meer: het
                    // adres van de eigenaar vult send-emails zelf in (en
                    // staff_salon_profile levert het niet meer).
                    await sendEmails("booking_notification", {
                      appointment_id: appt.id,
                      staff_emails: [],
                      client_name: addApptForm.client_name, client_phone: addApptForm.client_phone || null,
                      service_name: svcLabel, date: addApptForm.date, time: addApptForm.time,
                      price, salon_name: salonProfile.business_name,
                      salon_accent: salonProfile.accent_color || "", salon_logo: salonProfile.logo_url || "", lang, currency: cur,
                      owner_lang: salonLangOf(salonProfile)
                    });
                    setAddApptConf(conf);
                    setAddApptDone(true);
                    setAddApptLoading(false);
                  }}>
                  {addApptLoading ? "..." : t.confirm}
                </button>
                <button className="btn-ghost" style={{ width: "100%", marginTop: 10 }} onClick={() => setShowAddAppt(false)}>{t.cancelEdit}</button>
              </>) : (
                <div style={{ textAlign: "center", padding: "20px 0" }}>
                  <div style={{ marginBottom: 16 }}><NavIcon name="check" size={48} color={c.success} /></div>
                  <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 22, fontWeight: 300, marginBottom: 8 }}>{t.appointmentAdded}</div>
                  {confirmStatusLine(lang, addApptConf) && (
                    <div style={{ fontSize: 13, lineHeight: 1.5, color: addApptConf?.status === "failed" ? c.danger : c.textMuted, overflowWrap: "anywhere" }}>{confirmStatusLine(lang, addApptConf)}</div>
                  )}
                  <button className="btn-primary" style={{ marginTop: 16 }} onClick={() => setShowAddAppt(false)}>{t.close}</button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Mobile bottom nav */}
        {blockModalOpen && createPortal((
          <div onClick={() => { if (!blockSaving) { setBlockModalOpen(false); setBlockEditId(null); } }}
               style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", backdropFilter: "blur(6px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, zIndex: 320, fontFamily: "var(--body-font, 'Jost', sans-serif)", color: c.text }}>
            <div onClick={e => e.stopPropagation()}
                 style={{ background: c.bg, border: `1px solid ${c.border}`, borderRadius: 14, padding: 24, maxWidth: 440, width: "100%", maxHeight: "88dvh", overflowY: "auto", color: c.text }}>
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 4 }}>
                <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 24, fontWeight: 400 }}>
                  {blockEditId
                    ? (lang === "nl" ? "Blokkade bewerken" : lang === "es" ? "Editar bloqueo" : "Edit block")
                    : blockForm.variant === "service"
                    ? (lang === "nl" ? "Blokkeer behandeling" : lang === "es" ? "Bloquear tratamiento" : "Block treatment")
                    : (lang === "nl" ? "Blokkeer tijd of dag" : lang === "es" ? "Bloquear horario o día" : "Block time or day")}
                </div>
                <button type="button" data-block-close disabled={blockSaving} onClick={() => { setBlockModalOpen(false); setBlockEditId(null); }}
                  aria-label={lang === "nl" ? "Sluiten" : lang === "es" ? "Cerrar" : "Close"}
                  style={{ background: "transparent", border: `1px solid ${c.border}`, borderRadius: 8, width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: c.textSub, flexShrink: 0, padding: 0 }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                </button>
              </div>
              <div style={{ fontSize: 12, color: c.textSub, marginBottom: 18 }}>
                {blockForm.variant === "service"
                  ? (lang === "nl"
                    ? "Eén behandeling is dan tijdelijk niet bij jou boekbaar — de rest van je agenda gaat gewoon door."
                    : lang === "es"
                    ? "Un tratamiento deja de ser reservable contigo temporalmente — el resto de tu agenda sigue abierta."
                    : "One treatment becomes temporarily unbookable with you — the rest of your agenda stays open.")
                  : (lang === "nl"
                    ? "Klanten kunnen dan geen afspraak bij jou boeken in dit tijdvak of op deze dag."
                    : lang === "es"
                    ? "Los clientes no podrán reservar contigo en esta franja horaria ni en este día."
                    : "Clients won't be able to book you during this window or on this day.")}
              </div>
              {!blockEditId && (
              <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
                {[
                  { key: "time", nl: "Tijdvak", en: "Time window", es: "Franja horaria" },
                  { key: "day", nl: "Hele dag", en: "Whole day", es: "Todo el día" },
                ].map(opt => {
                  const active = blockForm.mode === opt.key;
                  return (
                    <button key={opt.key} type="button"
                      onClick={() => setBlockForm(f => ({ ...f, mode: opt.key }))}
                      style={{
                        flex: 1, padding: "9px 12px", borderRadius: 10, cursor: "pointer",
                        fontSize: 11, fontWeight: 600, letterSpacing: "0.04em",
                        background: active ? `${c.danger}1f` : "transparent",
                        color: active ? c.danger : c.textSub,
                        border: `1px solid ${active ? `${c.danger}4d` : c.inputBorder}`,
                        fontFamily: "var(--body-font, 'Jost', sans-serif)",
                      }}
                    >{lang === "nl" ? opt.nl : lang === "es" ? opt.es : opt.en}</button>
                  );
                })}
              </div>
              )}
              {(() => { const lbl = { fontSize: 9, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: c.textLabel, marginBottom: 4, display: "block" }; return (
              <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 18 }}>
                {blockForm.mode === "time" ? (
                  <>
                    <div><label style={lbl}>{lang === "nl" ? "Datum" : lang === "es" ? "Fecha" : "Date"}</label>
                      <input className="input-field" type="date" value={blockForm.from} onChange={e => setBlockForm(f => ({ ...f, from: e.target.value }))} style={{ width: "100%" }} />
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                      <div><label style={lbl}>{lang === "nl" ? "Van" : lang === "es" ? "Desde" : "From"}</label>
                        <select className="input-field" value={blockForm.time_start} onChange={e => setBlockForm(f => ({ ...f, time_start: e.target.value }))} style={{ width: "100%", fontFamily: "var(--body-font, 'Jost', sans-serif)" }}>
                          {TIMES.map(tt => <option key={tt} value={tt}>{fmtTime(tt)}</option>)}
                        </select>
                      </div>
                      <div><label style={lbl}>{lang === "nl" ? "Tot" : lang === "es" ? "Hasta" : "To"}</label>
                        <select className="input-field" value={blockForm.time_end} onChange={e => setBlockForm(f => ({ ...f, time_end: e.target.value }))} style={{ width: "100%", fontFamily: "var(--body-font, 'Jost', sans-serif)" }}>
                          {TIMES.map(tt => <option key={tt} value={tt}>{fmtTime(tt)}</option>)}
                        </select>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className={"vl-datepair" + (blockForm.repeat ? " single" : "")}>
                    <div><label style={lbl}>{blockForm.repeat ? (lang === "nl" ? "Vanaf" : lang === "es" ? "Desde" : "Starting") : (lang === "nl" ? "Van" : lang === "es" ? "Desde" : "From")}</label>
                      <input className="input-field" type="date" value={blockForm.from} onChange={e => setBlockForm(f => ({ ...f, from: e.target.value }))} style={{ width: "100%" }} />
                    </div>
                    {!blockForm.repeat && (
                    <div><label style={lbl}>{lang === "nl" ? "Tot (optioneel)" : lang === "es" ? "Hasta (opcional)" : "To (optional)"}</label>
                      <input className="input-field" type="date" value={blockForm.to} onChange={e => setBlockForm(f => ({ ...f, to: e.target.value }))} style={{ width: "100%" }} />
                    </div>
                    )}
                  </div>
                )}
                {(() => {
                  const WD = lang === "nl"
                    ? ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"]
                    : lang === "es"
                    ? ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"]
                    : ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
                  const wd = blockForm.from ? WD[parseDate(blockForm.from).getDay()] : null;
                  return (
                    <div><label style={lbl}>{lang === "nl" ? "Herhalen?" : lang === "es" ? "¿Repetir?" : "Repeat?"}</label>
                      <select className="input-field" value={blockForm.repeat ? "weekly" : "once"} onChange={e => setBlockForm(f => ({ ...f, repeat: e.target.value === "weekly" }))} style={{ width: "100%", fontFamily: "var(--body-font, 'Jost', sans-serif)" }}>
                        <option value="once">{lang === "nl" ? "Eenmalig" : lang === "es" ? "Una vez" : "One time"}</option>
                        <option value="weekly">{wd ? (lang === "nl" ? `Elke ${wd}` : lang === "es" ? `Cada ${wd}` : `Every ${wd}`) : (lang === "nl" ? "Elke week op deze dag" : lang === "es" ? "Cada semana este día" : "Every week on this day")}</option>
                      </select>
                      {blockForm.repeat && wd && (
                        <div style={{ fontSize: 10, color: c.textMuted, marginTop: 4, lineHeight: 1.4 }}>
                          {lang === "nl" ? `Geldt elke ${wd} vanaf de gekozen datum, totdat je de blokkade verwijdert.` : lang === "es" ? `Se aplica cada ${wd} desde la fecha elegida, hasta que elimines el bloqueo.` : `Applies every ${wd} from the chosen date until you remove the block.`}
                        </div>
                      )}
                    </div>
                  );
                })()}
                {blockForm.variant === "service" && (services || []).length > 0 && (
                  <div><label style={lbl}>{lang === "nl" ? "Welke behandeling?" : lang === "es" ? "¿Qué tratamiento?" : "Which treatment?"}</label>
                    <select className="input-field" value={blockForm.service_id || ""} onChange={e => setBlockForm(f => ({ ...f, service_id: e.target.value }))} style={{ width: "100%", fontFamily: "var(--body-font, 'Jost', sans-serif)" }}>
                      <option value="">{lang === "nl" ? "Kies een behandeling…" : lang === "es" ? "Elige un tratamiento…" : "Choose a treatment…"}</option>
                      {(services || []).map(sv => (
                        <option key={sv.id} value={sv.id}>{svcNameOf(sv)}</option>
                      ))}
                    </select>
                    {blockForm.service_id && (
                      <div style={{ fontSize: 10, color: c.textMuted, marginTop: 4, lineHeight: 1.4 }}>
                        {lang === "nl" ? "Alleen déze behandeling wordt dan geblokkeerd — je andere behandelingen blijven gewoon boekbaar." : lang === "es" ? "Solo se bloquea este tratamiento — tus demás tratamientos siguen disponibles." : "Only this treatment gets blocked — your other treatments stay bookable."}
                      </div>
                    )}
                  </div>
                )}
                <div><label style={lbl}>{lang === "nl" ? "Reden (optioneel)" : lang === "es" ? "Motivo (opcional)" : "Reason (optional)"}</label>
                  <input className="input-field" value={blockForm.reason} onChange={e => setBlockForm(f => ({ ...f, reason: e.target.value }))} placeholder={lang === "nl" ? "bijv. Privé-afspraak, vakantie" : lang === "es" ? "p. ej. Cita privada, vacaciones" : "e.g. Private appointment, vacation"} style={{ width: "100%" }} />
                </div>
              </div>
              ); })()}
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn-primary" disabled={blockSaving} onClick={saveStaffBlock} style={{ flex: 1 }}>
                  {blockSaving ? (lang === "nl" ? "Bezig…" : lang === "es" ? "Guardando…" : "Saving…") : (blockEditId ? (lang === "nl" ? "Opslaan" : lang === "es" ? "Guardar" : "Save") : (lang === "nl" ? "Blokkeer" : lang === "es" ? "Bloquear" : "Block"))}
                </button>
                <button className="btn-ghost" disabled={blockSaving} onClick={() => { setBlockModalOpen(false); setBlockEditId(null); }} style={{ padding: "0 18px" }}>
                  {lang === "nl" ? "Annuleer" : lang === "es" ? "Cancelar" : "Cancel"}
                </button>
              </div>
              {/* Bewerken én weghalen in hetzelfde venster (29-11, zoals de salonapp). */}
              {blockEditId && (
                <button type="button" className="btn-ghost" data-block-unblock disabled={blockSaving}
                  onClick={async () => {
                    setBlockSaving(true);
                    const gone = await removeStaffBlock(blockEditId);
                    setBlockSaving(false);
                    if (gone) { setBlockModalOpen(false); setBlockEditId(null); }
                  }}
                  style={{ width: "100%", marginTop: 10, padding: "11px 14px", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: c.danger, borderColor: `${c.danger}55` }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><line x1="4.93" y1="4.93" x2="19.07" y2="19.07" /></svg>
                  {lang === "nl" ? "Deblokkeer" : lang === "es" ? "Desbloquear" : "Unblock"}
                </button>
              )}
            </div>
          </div>
        ), document.body)}

        {/* Extra-workday (exception) modal — the stylist's own counterpart to
            the owner's Uitzonderingsdagen. Stored as its own row, so it never
            collides with a teammate's exception on the same date. */}
        {excModalOpen && createPortal((
          <div onClick={() => !excSaving && setExcModalOpen(false)}
               style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", backdropFilter: "blur(6px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, zIndex: 320, fontFamily: "var(--body-font, 'Jost', sans-serif)", color: c.text }}>
            <div onClick={(e) => e.stopPropagation()}
                 style={{ background: c.bg, border: "1px solid " + c.border, borderRadius: 14, padding: 24, maxWidth: 400, width: "100%", color: c.text }}>
              <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 24, fontWeight: 400, marginBottom: 4 }}>
                {lang === "nl" ? "Extra werkdag" : lang === "es" ? "Día de trabajo extra" : "Extra workday"}
              </div>
              <div style={{ fontSize: 12, color: c.textSub, marginBottom: 18, lineHeight: 1.5 }}>
                {lang === "nl"
                  ? "Werk eenmalig op een dag (of tijden) buiten je vaste rooster. Klanten kunnen je dan gewoon boeken — ook als een collega diezelfde dag een eigen uitzondering heeft."
                  : lang === "es"
                  ? "Trabaja una vez fuera de tu horario semanal. Los clientes pueden reservar contigo con normalidad — aunque una compañera tenga su propia excepción ese mismo día."
                  : "Work once outside your weekly schedule. Clients can book you as normal — even if a teammate has her own exception that same day."}
              </div>
              {(() => { const lbl = { fontSize: 9, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: c.textLabel, marginBottom: 4, display: "block" }; return (
              <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 18 }}>
                <div><label style={lbl}>{lang === "nl" ? "Datum" : lang === "es" ? "Fecha" : "Date"}</label>
                  <input className="input-field" type="date" value={excForm.date} onChange={e => setExcForm(f => ({ ...f, date: e.target.value }))} style={{ width: "100%" }} />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div><label style={lbl}>{lang === "nl" ? "Van" : lang === "es" ? "Desde" : "From"}</label>
                    <select className="input-field" value={excForm.open} onChange={e => setExcForm(f => ({ ...f, open: e.target.value }))} style={{ width: "100%", fontFamily: "var(--body-font, 'Jost', sans-serif)" }}>
                      {TIMES.map(tt => <option key={tt} value={tt}>{fmtTime(tt)}</option>)}
                    </select>
                  </div>
                  <div><label style={lbl}>{lang === "nl" ? "Tot" : lang === "es" ? "Hasta" : "To"}</label>
                    <select className="input-field" value={excForm.close} onChange={e => setExcForm(f => ({ ...f, close: e.target.value }))} style={{ width: "100%", fontFamily: "var(--body-font, 'Jost', sans-serif)" }}>
                      {TIMES.map(tt => <option key={tt} value={tt}>{fmtTime(tt)}</option>)}
                    </select>
                  </div>
                </div>
              </div>
              ); })()}
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn-primary" disabled={excSaving} onClick={saveStaffException} style={{ flex: 1 }}>
                  {excSaving ? (lang === "nl" ? "Bezig…" : lang === "es" ? "Guardando…" : "Saving…") : (lang === "nl" ? "Toevoegen" : lang === "es" ? "Añadir" : "Add")}
                </button>
                <button className="btn-ghost" disabled={excSaving} onClick={() => setExcModalOpen(false)} style={{ padding: "0 18px" }}>
                  {lang === "nl" ? "Annuleer" : lang === "es" ? "Cancelar" : "Cancel"}
                </button>
              </div>
            </div>
          </div>
        ), document.body)}

        {/* Mobile Bottom Nav — flex-sibling in de app-shell-kolom (niet meer
            fixed/geportald), dus immuun voor de iOS zwevende-balk-bug. */}
        {isMobile && (
          <div data-mobile-nav style={{ flexShrink: 0, background: c.bg, borderTop: "1px solid " + c.border, display: "flex", padding: "8px 4px 6px", paddingBottom: "max(10px, calc(env(safe-area-inset-bottom) + 4px))" }}>
            {navItems.map(([k, icon, label]) => {
              const actief = view === k;
              return (
                <div key={k} className="nav-item" role="tab" tabIndex={0} aria-selected={actief} onClick={() => setView(k)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setView(k); } }} style={{ gap: 3, flex: 1, minWidth: 0 }}>
                  <span style={{ width: 36, height: 26, borderRadius: 8, background: actief ? `${accent}18` : "transparent", display: "flex", alignItems: "center", justifyContent: "center", transition: "background 0.2s" }}><NavIcon name={icon} size={18} color={actief ? accent : c.textMuted} /></span>
                  <span style={{ fontSize: 9, fontWeight: 600, letterSpacing: "0.03em", textTransform: "uppercase", color: actief ? accent : c.textMuted, transition: "color 0.2s", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%" }}>{label}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Layout>
  );
}

// ─── OWNER ENTRY PAGE (vellu.cc/owner) ───────────────────────

export { StaffApp };
export default StaffApp;
