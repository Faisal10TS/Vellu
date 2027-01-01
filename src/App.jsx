import { useState, useEffect, useLayoutEffect, useRef, Component, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate, useParams, useNavigate, useLocation, useNavigationType } from "react-router-dom";
import { supabase, rememberStaffInviteFromUrl, readStaffInvite, claimStaffInvite, requestPasswordReset } from "./supabase.js";
import {
  ThemeProvider, useTheme, AppSplash, useSEO, ACCENT, T, NavIcon, DEFAULT_HOURS, fmt, parseDate, Layout, curSym, fmtAmt,
  AT, AT_COLORS, AT_RADIUS, AtelierSkin, salonNow, ToastContainer,
  dateLocale, setFormatRegion, fmtTime, readableAccent, accentTextOn,
} from "./shared.jsx";
import { planIsActive } from "./autopay.js";
import { clearApptLink, startApptLinks } from "./pushLink.js";
import { toFirstStep } from "./tabHistory.js";
import { countPageVisit } from "./pageVisit.js";
import { useSiteFonts } from "./appFonts.js";
import { SITE_ZOOM_90_CLASS, SITE_ZOOM_CSS } from "./siteZoom.js";
import { passwordOk, passwordRefused, passwordRule } from "./passwordRule.js";
import { lazyPart } from "./lazyPart.js";
import PartNotice from "./PartNotice.jsx";
import { langFromBrowser, salonNamePlace, sortServicesForPage } from "./salonPage.js";

// ─── LAZY ROUTE CHUNKS ────────────────────────────────────────
// Op deze branch (landing-atelier) draait de "Atelier"-richting: ivoor
// redactioneel, ter vergelijking naast de Signature-branch. OwnerAuth blijft
// gewoon uit LandingScreen.jsx komen.
const LandingScreen = lazyPart(() => import("./LandingAtelier.jsx"), "LandingScreen");
const OwnerAuth = lazyPart(() => import("./LandingScreen.jsx"), "OwnerAuth");
const ClientApp = lazyPart(() => import("./ClientApp.jsx"));
const OwnerApp = lazyPart(() => import("./OwnerApp.jsx"));
const PlanSelection = lazyPart(() => import("./OwnerApp.jsx"), "PlanSelection");
const StaffApp = lazyPart(() => import("./StaffApp.jsx"));
// Admin-only dashboard (app_admins table gating). Lazy so non-admin users
// never download the code.
const AdminDashboard = lazyPart(() => import("./AdminDashboard.jsx"));
const PrivacyPage = lazyPart(() => import("./LegalPages.jsx"), "PrivacyPage");
const TermsPage = lazyPart(() => import("./LegalPages.jsx"), "TermsPage");
const ContactPage = lazyPart(() => import("./LegalPages.jsx"), "ContactPage");
const DpaPage = lazyPart(() => import("./LegalPages.jsx"), "DpaPage");
const GoogleIntegrationPage = lazyPart(() => import("./LegalPages.jsx"), "GoogleIntegrationPage");
// Beoordeel Vellu: de pagina achter de link in de beoordelingsmail aan salons
// (token in de URL is de toegang, geen inlog). Zie src/RateVellu.jsx.
const RateVelluPage = lazyPart(() => import("./RateVellu.jsx"));
// Betaallink zonder inloggen (08-12-2026): vellu.cc/pay/<token> uit de
// betaalmails. Token = toegang, geen login. Zie src/PayLink.jsx.
const PayLinkPage = lazyPart(() => import("./PayLink.jsx"));
// Stempelkaart voor de klant (12-12-2026): vellu.cc/card/<token> uit de
// klantmails en de deelknop in de salon-app. Zie src/LoyaltyCard.jsx.
const LoyaltyCardPage = lazyPart(() => import("./LoyaltyCard.jsx"));

// ─── PLAN-TOEGANG ─────────────────────────────────────────────
// planIsActive (incl. verlengingscoulance en de speling voor automatisch
// betalen na de proef) staat sinds 10-10-2026 in src/autopay.js: daar is hij
// zonder JSX met node te testen, en de proefregels staan op één plek.

// Poortje vóór het "Kies een plan"-scherm. Het founder/beheerdersaccount heeft
// GEEN salonprofiel (het ís geen salon) en viel op /owner daardoor door alle
// checks heen op de plan-muur — een doodlopende weg, want de beheerder hoort op
// /admin (27-08-2026). Eén rpc-check vóór we de muur tonen: beheerders gaan
// door naar /admin, iedereen anders ziet gewoon de plannen. De rpc draait
// alleen op dit pad, dus salons met een geldig plan merken er niets van.
function PlanSelectionGate(props) {
  useSiteFonts(); // Vellu-website: DM Sans, Oswald alleen voor titels/prijzen (11-12-2026)
  const navigate = useNavigate();
  const [showPlans, setShowPlans] = useState(false);
  useEffect(() => {
    let alive = true;
    supabase.rpc("is_admin")
      .then(({ data }) => {
        if (!alive) return;
        if (data === true) navigate("/admin", { replace: true });
        else setShowPlans(true);
      })
      .catch(() => { if (alive) setShowPlans(true); });
    return () => { alive = false; };
  }, [navigate]);
  if (!showPlans) return null;
  return <PlanSelection {...props} />;
}

// ─── GEDEACTIVEERD ACCOUNT ───────────────────────────────────
// Gedeactiveerde salon (23-10-2026): Vellu zette profiles.deactivated_at
// (edge function admin-salon). De eigenaar kan de app dan niet gebruiken; alle
// gegevens blijven bewaard. Dit scherm staat VÓÓR de plan-muur: anders kon een
// gedeactiveerde salon zich via "Kies een plan" zelf weer inkopen. Nooit een
// persoonsnaam noemen, alleen Vellu.
function AccountDeactivated({ lang, onLogout }) {
  useSiteFonts(); // Vellu-website: DM Sans, Oswald alleen voor titels/prijzen (11-12-2026)
  const c = AT_COLORS;
  const [busy, setBusy] = useState(false);
  const T3 = (nl, es, en) => (lang === "nl" ? nl : lang === "es" ? es : en);
  const mail = "mirahventures@vellu.cc";
  return (
    <Layout accent={AT.EARTH}>
      <AtelierSkin />
      <style>{SITE_ZOOM_CSS}</style>
      <div className="atelier" style={{ minHeight: "100dvh", background: c.bg, color: c.text, fontFamily: "var(--body-font, 'Jost', sans-serif)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
        <div style={{ width: "100%", maxWidth: 400 }} className={`fade-up ${SITE_ZOOM_90_CLASS}`}>
          <div style={{ textAlign: "center", marginBottom: 28 }}>
            <div style={{ fontFamily: "var(--app-display-font, 'Cormorant Garamond', serif)", fontSize: 30, fontWeight: 300 }}>
              {T3("Je account is gedeactiveerd", "Tu cuenta ha sido desactivada", "Your account has been deactivated")}
            </div>
          </div>
          <div style={{ background: c.bgCard, border: "1px solid " + c.border, borderRadius: 24, padding: 28 }}>
            <div style={{ fontSize: 13.5, lineHeight: 1.6, color: c.textSub, marginBottom: 16 }}>
              {T3("Je salon is gedeactiveerd, daarom kun je Vellu nu niet gebruiken. Wil je dit terugdraaien? Neem contact op met Vellu via ",
                  "Tu salón ha sido desactivado, por eso ahora no puedes usar Vellu. ¿Quieres revertirlo? Ponte en contacto con Vellu en ",
                  "Your salon has been deactivated, so you can't use Vellu right now. Want to undo this? Contact Vellu at ")}
              <a href={`mailto:${mail}`} style={{ color: "inherit", textDecoration: "underline", wordBreak: "break-all" }}>{mail}</a>.
            </div>
            <button className="btn-primary" style={{ width: "100%" }} disabled={busy}
              onClick={async () => { setBusy(true); try { await onLogout?.(); } finally { setBusy(false); } }}>
              {busy ? "…" : T3("Uitloggen", "Cerrar sesión", "Log out")}
            </button>
          </div>
        </div>
      </div>
    </Layout>
  );
}

// ─── ROLE RESOLUTION ─────────────────────────────────────────
// Figure out whether a logged-in auth user is a SALON OWNER or a STAFF member.
//
// The staff-link flow works like this:
//   1. Owner creates a staff_members row with an `email` field (but no user_id yet).
//   2. Vellu mails that address an invite link: /owner?invite=<token>
//      (create-staff-account, action 'invite'). OwnerEntryPage keeps the
//      token in sessionStorage (src/supabase.js).
//   3. The stylist signs up or logs in; with a stored token we call
//      claim_staff_invite, which binds the row to session.user.id in the
//      database. Subsequent logins match by user_id.
//   Matching on e-mail alone is gone (R-02): signup is auto-confirmed, so an
//   e-mail address proves nothing — anyone who knew a pending stylist's
//   address could take her place. The owner-created login ("Login aanmaken")
//   still links the row server-side and matches by user_id here.
//
// Precedence: a staff link to ANOTHER salon wins over the owner path — that
// catches the invite race where handle_new_user leaves a ghost profile behind
// before staff_members.user_id is set. But a staff row where
// owner_id === user.id is the owner listing themselves as staff of their own
// team-account salon (very common); that must stay routed to the owner app.
// inviteOutcome: uitkomst van een claim met een bewaard uitnodigingstoken
// ('claimed' | 'invalid_or_expired' | 'has_salon' | 'failed'), of null als er
// niets te claimen viel. OwnerEntryPage toont bij de laatste twee echte
// weigeringen een melding.
// role 'staff_inactive': teamlid van een andere salon zonder salonprofiel
// (gedeactiveerd, of de salon was niet te laden; zie reason) en zonder eigen
// salon. OwnerEntryPage logt dan uit met een melding.
async function resolveUserRole(user) {
  if (!user) return { role: null, inviteOutcome: null };
  const [{ data: staffByUserId }, { data: ownerProfile }] = await Promise.all([
    supabase.from("staff_members").select("*").eq("user_id", user.id).maybeSingle(),
    supabase.from("profiles").select("id, business_name").eq("id", user.id).maybeSingle()
  ]);

  let staffMember = staffByUserId;
  let inviteOutcome = null;
  if (!staffMember) {
    // Uitnodiging uit de mail (token in sessionStorage, zie supabase.js):
    // de database koppelt de rij aan deze login, daarna lezen we hem gewoon
    // op user_id. Geen token = geen koppeling meer op e-mailadres.
    const invite = readStaffInvite();
    if (invite) {
      inviteOutcome = await claimStaffInvite(invite);
      if (inviteOutcome === "claimed") {
        const { data: claimed } = await supabase.from("staff_members").select("*").eq("user_id", user.id).maybeSingle();
        if (claimed) staffMember = claimed;
      }
    }
  }
  // Self-staff (owner_id === user.id) means the owner added themselves to
  // their own team-account roster — don't hijack their owner dashboard.
  if (staffMember && staffMember.owner_id !== user.id) {
    // Salonprofiel via de rpc staff_salon_profile: hetzelfde object als de
    // profielrij, maar zonder geheimen (agenda-feedtoken, Google-token,
    // Mollie-id's, facturatieprofielen…). Een medewerker mag de profielrij
    // van de salon niet meer zelf lezen (S1-12).
    let { data: salonProfile, error: profileErr } = await supabase.rpc("staff_salon_profile");
    if (profileErr) {
      // Uitrolvangnet: staat deze frontend live vóór de migratie met de rpc
      // (PGRST202/404), dan nog één keer de oude rechtstreekse lezing. Die
      // policy verdwijnt pas ná deze deploy; daarna geeft dit gewoon niets.
      const { data: legacy } = await supabase.from("profiles").select("*").eq("id", staffMember.owner_id).maybeSingle();
      salonProfile = legacy || null;
    }
    // Gedeactiveerde salon (23-10-2026): de rpc geeft deactivated_at gewoon
    // mee (hele profielrij minus geheimen). Teamleden van zo'n salon mogen de
    // app niet gebruiken; heeft ze een eigen salon, dan gaat ze daar heen.
    const salonDeactivated = !!salonProfile?.deactivated_at;
    if (salonProfile && !salonDeactivated) {
      return { role: "staff", staffUser: { staffMember, profile: salonProfile, email: user.email }, inviteOutcome };
    }
    if (salonDeactivated && !ownerProfile) {
      return { role: "staff_inactive", reason: "salon_deactivated", inviteOutcome };
    }
    // Geen salonprofiel: de rpc geeft alleen een ACTIEF teamlid haar salon
    // (gedeactiveerd), of de salon was niet te laden. Niet doorvallen naar het
    // eigenaarspad zonder profiel: dan zag ze ingelogd het inlogscherm of
    // "kies een plan". Heeft ze daarnaast een eigen salon, dan gaat ze daar
    // gewoon heen (hieronder).
    if (!ownerProfile) {
      return { role: "staff_inactive", reason: staffMember.active === false ? "inactive" : "unavailable", inviteOutcome };
    }
  }

  // No cross-salon staff link → owner path. Any profile row is enough to
  // route into the owner app; PlanSelection / onboarding handle the
  // empty-profile case.
  if (ownerProfile) return { role: "owner", inviteOutcome };
  return { role: null, inviteOutcome };
}

// ─── PUSH BIJ UITLOGGEN ──────────────────────────────────────
// Uitloggen = dit apparaat krijgt geen pushmeldingen van dit account meer
// (O8-21). Voorheen bleef een baliecomputer of -iPad na uitloggen
// boekingsmeldingen (klantnaam, dienst, tijd, bedrag) tonen, en zag een
// volgende eigenaar op hetzelfde apparaat "aan" terwijl de pushes nog naar
// de vorige gingen. Eerst de eigen rij weg (kan alleen nog met de sessie),
// dan het abonnement in de browser opzeggen; dat laatste maakt het endpoint
// ook ongeldig voor een rij die niet van ons is. Altijd best effort en met
// een tijdslimiet: uitloggen mag hier nooit op blijven hangen.
async function forgetPushOnThisDevice() {
  const limit = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);
  const run = async () => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    // getRegistration i.p.v. .ready: .ready wacht eeuwig als er geen
    // service worker is.
    const reg = await limit(navigator.serviceWorker.getRegistration(), 1500);
    const sub = reg?.pushManager ? await limit(reg.pushManager.getSubscription(), 1500) : null;
    if (!sub) return;
    await limit(supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint), 2000);
    // Opzeggen in de browser heeft de sessie niet nodig: niet op wachten, dan
    // hangt de uitlogknop alleen nog op het wissen van de rij.
    sub.unsubscribe().catch(() => {});
  };
  try { await limit(run().catch(() => {}), 3500); } catch { /* uitloggen gaat altijd door */ }
}

function OwnerEntryPage({ lang, setLang }) {
  const navigate = useNavigate();
  const [owner, setOwner] = useState(null);
  const [staffUser, setStaffUser] = useState(null); // { staffMember, salonData }
  const [loading, setLoading] = useState(true);
  // Meldingen als een uitnodiging niet (meer) kan of een teamaccount geen
  // salon (meer) heeft. Eigen lijst i.p.v. useToast: die verdwijnt na 3
  // seconden, te kort voor deze zinnen, en dit is het enige teken dat er iets
  // niet doorging. Eén keer zolang hij in beeld staat, ook al lopen de
  // sessie-check en het inlogformulier tegelijk.
  // Alleen refs en de (stabiele) state-setter: de sessie-check hieronder
  // draait in een effect dat maar één keer wordt opgezet en houdt dus de
  // versie van de eerste render vast; de taal komt daarom uit een ref.
  const [notices, setNotices] = useState([]);
  const noticesShown = useRef(new Set());
  const langRef = useRef(lang);
  useEffect(() => { langRef.current = lang; });
  const notify = (key, msg) => {
    if (noticesShown.current.has(key)) return;
    noticesShown.current.add(key);
    setNotices(prev => [...prev, { id: key, message: msg, type: "error" }]);
    setTimeout(() => {
      noticesShown.current.delete(key);
      setNotices(prev => prev.filter(n => n.id !== key));
    }, 10000);
  };
  const noteInvite = (outcome) => {
    if (!["invalid_or_expired", "has_salon", "already_staff", "not_own_row"].includes(outcome)) return;
    const lang = langRef.current;
    const msg = outcome === "has_salon"
      ? (lang === "nl" ? "Dit account heeft al een eigen salon. Gebruik een ander e-mailadres voor je teamaccount."
        : lang === "es" ? "Esta cuenta ya tiene su propio salón. Usa otro correo electrónico para tu cuenta de equipo."
        : "This account already has its own salon. Use a different email address for your team account.")
      : outcome === "already_staff"
      ? (lang === "nl" ? "Dit account is al gekoppeld aan een salonteam."
        : lang === "es" ? "Esta cuenta ya está vinculada a un equipo de salón."
        : "This account is already linked to a salon team.")
      : outcome === "not_own_row"
      ? (lang === "nl" ? "Deze uitnodiging is voor een teamlid. Log uit en laat haar de link zelf openen om haar account aan te maken."
        : lang === "es" ? "Esta invitación es para un miembro del equipo. Cierra sesión y deja que ella abra el enlace para crear su cuenta."
        : "This invitation is for a team member. Log out and let her open the link herself to create her account.")
      : (lang === "nl" ? "Deze uitnodiging is verlopen of al gebruikt."
        : lang === "es" ? "Esta invitación ha caducado o ya se ha usado."
        : "This invitation has expired or was already used.");
    notify("invite_" + outcome, msg);
  };
  // Teamlid zonder salonprofiel (resolveUserRole 'staff_inactive'): uitloggen
  // met uitleg, i.p.v. ingelogd op het inlogscherm of bij "kies een plan".
  const noteStaffInactive = (reason) => {
    const lang = langRef.current;
    const msg = reason === "inactive"
      ? (lang === "nl" ? "Je teamaccount is gedeactiveerd. Neem contact op met je salon."
        : lang === "es" ? "Tu cuenta de equipo ha sido desactivada. Ponte en contacto con tu salón."
        : "Your team account has been deactivated. Please contact your salon.")
      // Gedeactiveerde salon (23-10-2026): de hele salon staat uit, niet alleen het teamlid.
      : reason === "salon_deactivated"
      ? (lang === "nl" ? "Deze salon is gedeactiveerd. Neem contact op met je salon."
        : lang === "es" ? "Este salón ha sido desactivado. Ponte en contacto con tu salón."
        : "This salon has been deactivated. Please contact your salon.")
      : (lang === "nl" ? "Je salon kon niet worden geladen. Log opnieuw in."
        : lang === "es" ? "No se pudo cargar tu salón. Vuelve a iniciar sesión."
        : "Your salon could not be loaded. Please sign in again.");
    notify("staff_" + reason, msg);
  };

  // Wachtwoord-herstel. De reset-mail landt hier met een hash: bij een geldig
  // token #access_token=…&type=recovery, bij een verlopen of al gebruikt token
  // #error_code=otp_expired. Beide werden genegeerd: supabase-js maakte bij een
  // geldig token stil een sessie aan (ingelogd zonder ooit een nieuw wachtwoord
  // te vragen) en bij een verlopen token zag de gebruiker gewoon het inlogscherm
  // — zonder wachtwoord, zonder uitleg. Let op: het token is eenmalig, en
  // Gmail's linkscanner opent de link soms vóór de gebruiker; dan telt de echte
  // klik als "al gebruikt". Daarom verdient juist dat pad een nette uitleg.
  // De hash synchroon bij de eerste render lezen, vóór supabase-js hem opruimt.
  const [recovery, setRecovery] = useState(() => {
    try { return new URLSearchParams((window.location.hash || "").replace(/^#/, "")).get("type") === "recovery"; }
    catch { return false; }
  });
  const [recoveryError, setRecoveryError] = useState(() => {
    try {
      const h = new URLSearchParams((window.location.hash || "").replace(/^#/, ""));
      return h.get("error_code") || h.get("error") ? (h.get("error_description") || h.get("error_code") || "error") : "";
    } catch { return ""; }
  });

  // Tik op een melding: de link opvangen, ook tijdens laden of inloggen.
  useEffect(() => startApptLinks(), []);

  // Check for existing session on mount (and on auth state changes so password-reset
  // callbacks / magic links don't race the initial mount).
  useEffect(() => {
    let cancelled = false;
    // Uitnodigingslink (?invite=<token>, R-02): bewaren vóór de sessie-check
    // hieronder, die hem bij een bestaande sessie meteen gebruikt. Het
    // inlogformulier verschijnt pas ná die check, dus ziet hem ook.
    rememberStaffInviteFromUrl();
    // Hard stop on the spinner. Every exit path below must clear `loading`,
    // including the ones nobody plans for: a throw, or a supabase call that
    // neither resolves nor rejects (a hung request leaves the finally-block
    // unreached, which is exactly how this screen used to spin forever).
    // Falling through to the login form is recoverable; an endless spinner
    // is not.
    const watchdog = setTimeout(() => { if (!cancelled) setLoading(false); }, 12000);
    const hydrate = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (cancelled) return;
        if (session?.user) {
          const resolved = await resolveUserRole(session.user);
          if (cancelled) return;
          noteInvite(resolved.inviteOutcome);
          if (resolved.role === "staff") { setStaffUser(resolved.staffUser); return; }
          if (resolved.role === "staff_inactive") {
            noteStaffInactive(resolved.reason);
            // SIGNED_OUT draait hydrate opnieuw: zonder sessie het inlogscherm.
            await supabase.auth.signOut();
            return;
          }
          if (resolved.role === "owner") {
            // Rebuild the owner view-model from the full profile.
            const { data: profile } = await supabase.from("profiles").select("*").eq("id", session.user.id).maybeSingle();
            if (cancelled) return;
            if (profile) {
              setOwner({
                name: profile.business_name || "Mijn Salon",
                email: session.user.email,
                slug: profile.slug || session.user.email.split("@")[0],
                city: profile.city || "",
                id: session.user.id,
                accent: profile.accent_color,
                plan: profile.plan || null,
                plan_expires_at: profile.plan_expires_at || null,
                // Nodig voor de verlengingscoulance in planIsActive().
                subscription_status: profile.subscription_status || null,
                mollie_subscription_id: profile.mollie_subscription_id || null,
                account_type: profile.account_type || "joint",
                // Gedeactiveerde salon (23-10-2026): toont AccountDeactivated.
                deactivated_at: profile.deactivated_at || null
              });
            } else {
              // Sessie mét owner-rol maar zónder profielrij: het founder-
              // account. Zonder deze tak bleef owner null en toonde /owner het
              // INLOGscherm terwijl je al ingelogd was. Beheerder → /admin.
              const { data: adm } = await supabase.rpc("is_admin");
              if (!cancelled && adm === true) { navigate("/admin", { replace: true }); return; }
            }
          }
        }
      } catch (e) {
        console.error("owner hydrate failed:", e);
      } finally {
        if (!cancelled) { clearTimeout(watchdog); setLoading(false); }
      }
    };
    hydrate();
    const { data: authSub } = supabase.auth.onAuthStateChange((_event, _session) => {
      // Vangnet naast de hash-check hierboven: supabase-js meldt het herstel
      // ook als event, mocht de hash al opgeruimd zijn vóór onze eerste render.
      if (_event === "PASSWORD_RECOVERY") setRecovery(true);
      hydrate();
    });
    return () => { cancelled = true; clearTimeout(watchdog); authSub?.subscription?.unsubscribe?.(); };
  }, []);

  const handleLogin = async (u) => {
    // Het aanmeldformulier claimt een uitnodiging zelf en geeft de uitkomst
    // mee (u.inviteOutcome); bij inloggen claimt resolveUserRole hieronder.
    noteInvite(u?.inviteOutcome);
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user) {
      const resolved = await resolveUserRole(session.user);
      noteInvite(resolved.inviteOutcome);
      if (resolved.role === "staff") { setStaffUser(resolved.staffUser); return; }
      if (resolved.role === "staff_inactive") {
        noteStaffInactive(resolved.reason);
        await supabase.auth.signOut();
        return;
      }
      if (resolved.role === "owner") { setOwner(u); return; }
    }
    setOwner(u);
  };

  const handleLogout = async () => {
    await forgetPushOnThisDevice();
    await supabase.auth.signOut();
    clearApptLink();
    setOwner(null);
    setStaffUser(null);
  };

  // Zelfde opstartscherm als index.html en RouteFallback (AppSplash in
  // shared.jsx): openen en verversen = één scherm in het juiste thema, geen
  // wissel tussen licht en donker (Faisal 10-12-2026).
  if (loading) return <AppSplash />;

  // Herstel-modus gaat vóór alles, óók vóór een actieve sessie: het hele punt
  // is dat de gebruiker eerst een nieuw wachtwoord kiest voordat hij verder mag.
  if (recovery || recoveryError) {
    return (
      <SetPasswordScreen
        lang={lang} c={AT_COLORS}
        expired={!!recoveryError}
        email={owner?.email || staffUser?.email || ""}
        onDone={() => {
          try { window.history.replaceState(window.history.state, "", window.location.pathname); } catch { /* hash blijft dan staan */ }
          setRecovery(false); setRecoveryError("");
        }}
      />
    );
  }

  // Staff member — redirect to /staff
  if (staffUser) return <Navigate to="/staff" replace />;

  // Gedeactiveerde salon (23-10-2026): vóór de plan-muur, zie AccountDeactivated.
  if (owner?.deactivated_at) {
    return <><AccountDeactivated lang={lang} onLogout={handleLogout} /><ToastContainer toasts={notices} /></>;
  }

  // Check if plan is active (incl. verlengingscoulance — zie planIsActive).
  const hasPlan = planIsActive(owner);

  if (owner && !hasPlan) {
    return <><PlanSelectionGate user={owner} lang={lang} setLang={setLang} onLogout={handleLogout} /><ToastContainer toasts={notices} /></>;
  }

  if (owner) {
    return <><OwnerApp user={owner} lang={lang} setLang={setLang} salons={{}} onSalonUpdate={() => {}} onLogout={handleLogout} /><ToastContainer toasts={notices} /></>;
  }

  return <><OwnerAuth lang={lang} setLang={setLang} onBack={() => navigate("/")} onLogin={handleLogin} /><ToastContainer toasts={notices} /></>;
}

// ─── NIEUW WACHTWOORD INSTELLEN (herstel-link uit de mail) ──────────────────
// Twee gezichten: het formulier (geldig herstel-token, sessie staat al klaar)
// en de verlopen-uitleg mét een veld om direct een verse link aan te vragen —
// want "log maar opnieuw in" is precies wat iemand zonder wachtwoord niet kan.
// Login-adres (08-12-2026): een salon meldde zich aan met een Gmail-adres mét
// puntje en typte bij "Wachtwoord vergeten?" dat adres zonder puntje. Supabase
// antwoordt dan gewoon 200 en er komt niets. Daarom toont het formulier het
// echte login-adres (en geeft het aan wachtwoordbeheerders mee), en vraagt de
// verlopen-tak een link aan via requestPasswordReset (src/supabase.js), die ook
// een Gmail-variant vindt. De teksten verraden nooit of een adres een account
// heeft.
function SetPasswordScreen({ lang, c, expired, email, onDone }) {
  useSiteFonts(); // Vellu-website: DM Sans, Oswald alleen voor titels/prijzen (11-12-2026)
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [klaar, setKlaar] = useState(false);
  const [toonExpired, setToonExpired] = useState(expired);
  const [mail, setMail] = useState(() => {
    try { return localStorage.getItem("vellu_remember_email") || email || ""; } catch { return email || ""; }
  });
  // Adres waarvoor net een link is aangevraagd ("" = nog niets verstuurd).
  const [mailVerstuurd, setMailVerstuurd] = useState("");
  // 60 s wachttijd per genormaliseerd adres; een ander adres kan meteen.
  const [wachtTot, setWachtTot] = useState({});
  const [nu, setNu] = useState(() => Date.now());
  // Login-adres uit de sessie, als de ouder het niet meegaf.
  const [sessieMail, setSessieMail] = useState("");
  const T3 = (nl, es, en) => (lang === "nl" ? nl : lang === "es" ? es : en);
  const loginMail = email || sessieMail;

  useEffect(() => {
    if (email) return;
    let alive = true;
    supabase.auth.getUser()
      .then(({ data }) => { if (alive && data?.user?.email) setSessieMail(data.user.email); })
      .catch(() => {});
    return () => { alive = false; };
  }, [email]);

  // Aftellen zolang er voor een adres nog een wachttijd loopt.
  useEffect(() => {
    const actief = () => Object.values(wachtTot).some(t => t > Date.now());
    if (!actief()) return;
    const id = setInterval(() => { setNu(Date.now()); if (!actief()) clearInterval(id); }, 1000);
    return () => clearInterval(id);
  }, [wachtTot]);

  const opslaan = async () => {
    if (busy) return;
    setErr("");
    if (!passwordOk(pw)) { setErr(passwordRule(lang)); return; }
    if (pw !== pw2) { setErr(T3("De wachtwoorden komen niet overeen.", "Las contraseñas no coinciden.", "The passwords don't match.")); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) {
      // "Auth session missing" = het token was al verbruikt (vaak door de
      // linkscanner van de mailbox) — dan is de verlopen-uitleg het eerlijke
      // antwoord, niet een kale foutcode.
      if (/session/i.test(error.message || "")) { setToonExpired(true); return; }
      setErr(passwordRefused(error, lang) || error.message);
      return;
    }
    setKlaar(true);
    // Iets langer in beeld als er een adres te lezen staat.
    setTimeout(onDone, loginMail ? 2600 : 1600);
  };

  const normMail = mail.trim().toLowerCase();
  const wachtSec = Math.max(0, Math.ceil(((wachtTot[normMail] || 0) - nu) / 1000));

  const nieuweLink = async () => {
    if (busy) return;
    setErr("");
    const adres = normMail;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adres)) { setErr(T3("Vul je e-mailadres in.", "Introduce tu correo.", "Enter your email address.")); return; }
    if ((wachtTot[adres] || 0) > Date.now()) return;
    setBusy(true);
    let res;
    try { res = await requestPasswordReset(adres); } catch { res = { ok: false }; }
    setBusy(false);
    if (res?.ok || res?.rateLimited) {
      setWachtTot(p => ({ ...p, [adres]: Date.now() + 60000 }));
      setNu(Date.now());
    }
    if (res?.ok) { setMailVerstuurd(adres); return; }
    // Nooit de kale foutmelding: die kan verraden of een adres bestaat.
    if (res?.rateLimited) {
      setErr(T3("Er is net al een link aangevraagd. Wacht een minuut en probeer het opnieuw.",
                "Ya se ha pedido un enlace hace un momento. Espera un minuto y vuelve a intentarlo.",
                "A link was requested a moment ago. Wait a minute and try again."));
      return;
    }
    if (res?.error === "invalid_email") { setErr(T3("Vul een geldig e-mailadres in.", "Introduce un correo válido.", "Enter a valid email address.")); return; }
    setErr(T3("Versturen lukte niet. Probeer het zo nog eens.", "No se pudo enviar. Inténtalo de nuevo en un momento.", "Sending didn't work. Please try again in a moment."));
  };

  // Zin met {email}: het adres als eigen stuk, zodat het mag afbreken.
  const metAdres = (zin, adres, stijl) => {
    const [voor, na = ""] = zin.split("{email}");
    return <>{voor}<span style={stijl}>{adres}</span>{na}</>;
  };
  const veld = { width: "100%", marginBottom: 12 };
  return (
    <Layout accent={AT.EARTH}>
      <AtelierSkin />
      <style>{SITE_ZOOM_CSS}</style>
      <div className="atelier" style={{ minHeight: "100dvh", background: c.bg, color: c.text, fontFamily: "var(--body-font, 'Jost', sans-serif)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
        <div style={{ width: "100%", maxWidth: 400 }} className={`fade-up ${SITE_ZOOM_90_CLASS}`}>
          <div style={{ textAlign: "center", marginBottom: 28 }}>
            {/* -8: de lege rand boven in het icoon telt niet mee voor het midden. */}
            <div style={{ margin: "-8px 0 12px" }}><NavIcon name="crown" size={36} color={AT.EARTH} /></div>
            <div style={{ fontFamily: "var(--app-display-font, 'Cormorant Garamond', serif)", fontSize: 30, fontWeight: 300 }}>
              {toonExpired
                ? T3("Link verlopen", "Enlace caducado", "Link expired")
                : T3("Nieuw wachtwoord instellen", "Establecer nueva contraseña", "Set a new password")}
            </div>
          </div>
          <div style={{ background: c.bgCard, border: "1px solid " + c.border, borderRadius: 24, padding: 28 }}>
            {toonExpired ? (
              mailVerstuurd ? (
                <>
                  <div style={{ fontSize: 13.5, lineHeight: 1.6, color: c.textSub, marginBottom: 16 }}>
                    {metAdres(T3(
                      "Als er een Vellu-account is voor {email}, staat er binnen een paar minuten een nieuwe herstellink in die inbox. Open hem het liefst op dit apparaat. Niets ontvangen? Kijk in je spam en controleer of dit precies het adres is waarmee je je aanmeldde.",
                      "Si hay una cuenta de Vellu para {email}, en unos minutos tendrás un nuevo enlace de restablecimiento en esa bandeja de entrada. Ábrelo preferiblemente en este dispositivo. ¿No te ha llegado nada? Revisa tu carpeta de spam y comprueba que sea exactamente la dirección con la que te registraste.",
                      "If there is a Vellu account for {email}, a new reset link will arrive in that inbox within a few minutes. Open it on this device if you can. Nothing arrived? Check your spam folder and make sure this is exactly the address you signed up with."
                    ), mailVerstuurd, { color: c.text, fontWeight: 500, wordBreak: "break-all" })}
                  </div>
                  <button type="button" className="btn-ghost" style={{ width: "100%" }} onClick={() => { setMailVerstuurd(""); setErr(""); }}>
                    {T3("Ander adres proberen", "Probar otra dirección", "Try another address")}
                  </button>
                </>
              ) : (
                <>
                  <div style={{ fontSize: 13.5, lineHeight: 1.6, color: c.textSub, marginBottom: 16 }}>
                    {T3("Deze herstellink is verlopen of al gebruikt. Dat kan buiten jou om gebeuren: sommige mailprogramma's openen links alvast uit voorzorg, en de link werkt maar één keer. Vraag hieronder een nieuwe aan.",
                        "Este enlace ha caducado o ya se ha usado. Puede pasar sin que hagas nada: algunos correos abren los enlaces por seguridad, y el enlace solo funciona una vez. Pide uno nuevo aquí.",
                        "This reset link has expired or was already used. That can happen without you doing anything: some mail apps pre-open links as a safety check, and the link only works once. Request a fresh one below.")}
                  </div>
                  <input className="input-field" type="email" name="email" autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false}
                    style={veld} placeholder={T3("Je e-mailadres", "Tu correo", "Your email address")}
                    value={mail} onChange={e => setMail(e.target.value)} onKeyDown={e => e.key === "Enter" && nieuweLink()} />
                  {err && <div style={{ color: "#a8564a", fontSize: 12.5, marginBottom: 10 }}>{err}</div>}
                  <button type="button" className="btn-primary" style={{ width: "100%" }} disabled={busy || wachtSec > 0} onClick={nieuweLink}>
                    {busy ? "…" : wachtSec > 0
                      ? T3(`Nieuwe link over ${wachtSec} s`, `Nuevo enlace en ${wachtSec} s`, `New link in ${wachtSec} s`)
                      : T3("Stuur nieuwe herstellink", "Enviar enlace nuevo", "Send new reset link")}
                  </button>
                </>
              )
            ) : klaar ? (
              <div style={{ fontSize: 14, lineHeight: 1.5, textAlign: "center", color: c.textSub, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                <NavIcon name="check" size={16} color={AT.EARTH} />
                <span>
                  {T3("Wachtwoord opgeslagen.", "Contraseña guardada.", "Password saved.")}
                  {loginMail && <> {metAdres(T3("Je logt voortaan in met {email}.", "A partir de ahora inicias sesión con {email}.", "From now on you sign in with {email}."),
                    loginMail, { color: c.text, wordBreak: "break-all" })}</>}
                </span>
              </div>
            ) : (
              <>
                <div style={{ fontSize: 13.5, lineHeight: 1.6, color: c.textSub, marginBottom: loginMail ? 12 : 16 }}>
                  {T3("Kies een nieuw wachtwoord voor je Vellu-account.", "Elige una nueva contraseña para tu cuenta de Vellu.", "Choose a new password for your Vellu account.")}
                </div>
                {loginMail && (
                  <div style={{ fontSize: 12, lineHeight: 1.5, color: c.textLabel, marginBottom: 16 }}>
                    <div style={{ fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase" }}>{T3("Je Vellu-login", "Tu acceso a Vellu", "Your Vellu login")}</div>
                    <div style={{ fontSize: 12, color: c.textLabel, wordBreak: "break-all", fontWeight: 500 }}>{loginMail}</div>
                    <div>{T3("Hiermee log je voortaan in.", "Con esta dirección inicias sesión a partir de ahora.", "This is the address you sign in with from now on.")}</div>
                  </div>
                )}
                {/* Een echt formulier met het login-adres erin: zo bewaart een
                    wachtwoordbeheerder het nieuwe wachtwoord onder het juiste adres. */}
                <form noValidate onSubmit={e => { e.preventDefault(); opslaan(); }}>
                  {loginMail && (
                    <input type="email" name="email" autoComplete="username" value={loginMail} readOnly tabIndex={-1} aria-hidden="true"
                      style={{ position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" }} />
                  )}
                  <input className="input-field" type="password" name="new-password" autoComplete="new-password" style={veld} placeholder={T3("Nieuw wachtwoord", "Nueva contraseña", "New password")}
                    value={pw} onChange={e => setPw(e.target.value)} />
                  {/* De regel vooraf, niet pas na een geweigerde poging. */}
                  {err !== passwordRule(lang) && <div data-password-rule style={{ fontSize: 11.5, color: c.textMuted, lineHeight: 1.45, margin: "-4px 0 10px", textAlign: "left" }}>{passwordRule(lang)}</div>}
                  <input className="input-field" type="password" name="new-password-repeat" autoComplete="new-password" style={veld} placeholder={T3("Herhaal wachtwoord", "Repite la contraseña", "Repeat password")}
                    value={pw2} onChange={e => setPw2(e.target.value)} />
                  {err && <div style={{ color: "#a8564a", fontSize: 12.5, marginBottom: 10 }}>{err}</div>}
                  <button type="submit" className="btn-primary" style={{ width: "100%" }} disabled={busy}>
                    {busy ? "…" : T3("Opslaan en inloggen", "Guardar e iniciar sesión", "Save and sign in")}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </Layout>
  );
}

// ─── STAFF ENTRY PAGE (vellu.cc/staff) ──────────────────────
function StaffEntryPage({ lang, setLang, staffUser: propStaffUser, onLogout: propOnLogout }) {
  const navigate = useNavigate();
  const [staffUser, setStaffUser] = useState(propStaffUser || null);
  const [loading, setLoading] = useState(!propStaffUser);

  // Wat merkte de gebruiker hiervan? Niets — dit was alleen een waarschuwing.
  // Toch niet blind de dependency erbij, want navigate is hier géén stabiele
  // referentie: zonder data-router (wij draaien <BrowserRouter>) geeft
  // useNavigate() de variant terug die op de pathname gememoïseerd is, dus de
  // referentie wisselt zodra de URL wijzigt.
  // Een échte lus wordt het niet, ook niet als je navigate wél toevoegt: dit
  // scherm navigeert naar /owner en is dan al ontkoppeld, en de setStaffUser
  // hieronder verandert de pathname niet, dus daar hertriggert niets van.
  // Het probleem is minder luid en daarom makkelijker over het hoofd te zien:
  // komt er ooit een subroute bij (/staff/agenda), dan wordt bij élke
  // URL-wijziging de supabase-auth-subscription afgebroken en opnieuw
  // aangemeld en start er een verse hydrate() — een database-ronde per klik,
  // terwijl deze effect bedoeld is als eenmalige sessiecontrole.
  // Een ref is dan de kleinste ingreep: de effect blijft eenmalig, de aanroep
  // blijft de actuele navigate. useCallback kan niet, want navigate komt uit
  // react-router en die definitie is niet van ons. En een eslint-disable zou
  // óók de propStaffUser-melding hieronder doven — precies het deel dat wél
  // een echte fout is en zichtbaar moet blijven.
  const navigateRef = useRef(navigate);
  useEffect(() => { navigateRef.current = navigate; });

  useEffect(() => {
    if (propStaffUser) return;
    let cancelled = false;
    // Same watchdog as the owner entry — never leave a bare spinner up.
    const watchdog = setTimeout(() => { if (!cancelled) { setLoading(false); navigateRef.current("/owner", { replace: true }); } }, 12000);
    const hydrate = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (cancelled) return;
        if (session?.user) {
          const resolved = await resolveUserRole(session.user);
          if (cancelled) return;
          if (resolved.role === "staff") { setStaffUser(resolved.staffUser); setLoading(false); clearTimeout(watchdog); return; }
        }
      } catch (e) {
        console.error("staff hydrate failed:", e);
      }
      // Not a staff member (or the lookup failed) — fall back to /owner.
      if (cancelled) return;
      clearTimeout(watchdog);
      setLoading(false);
      navigateRef.current("/owner", { replace: true });
    };
    hydrate();
    const { data: authSub } = supabase.auth.onAuthStateChange((_event, _session) => { if (!propStaffUser) hydrate(); });
    return () => { cancelled = true; clearTimeout(watchdog); authSub?.subscription?.unsubscribe?.(); };
    // propStaffUser hoort er wél in. Eerlijk: vandaag merkt niemand hier iets
    // van, want geen enkele aanroeper geeft de prop mee — <Route path="/staff">
    // rendert dit scherm kaal, dus propStaffUser is altijd undefined. Dit is de
    // sluimerende variant van de fout, niet een klacht die binnenkomt. Zodra een
    // ouder de medewerker-sessie wél doorgeeft, bevriest een lege array de keuze
    // "de ouder regelt het" op de eerste render: logt de medewerker daarna uit
    // (prop valt terug naar null), dan blijft dit scherm op de oude sessie staan
    // en begint het nooit aan zijn eigen sessiecontrole. Toevoegen kan geen lus
    // geven — de effect leest de prop alleen, schrijft hem niet, en zolang hij
    // gevuld is doet de body niets. Eerlijk erbij: dit repareert alleen de
    // sessiecontrole. Het lokale staffUser-veld wordt uit de eerste prop
    // geïnitialiseerd en volgt latere prop-wijzigingen niet, dus wie de prop
    // ooit wél gaat meegeven moet die initialisatie meenemen.
  }, [propStaffUser]);

  const handleLogout = propOnLogout || (async () => {
    await toFirstStep("staff");
    await supabase.auth.signOut();
    navigate("/owner", { replace: true });
  });

  if (loading) return <AppSplash />;

  if (!staffUser) return null;

  return <StaffApp staffUser={staffUser} lang={lang} setLang={setLang} onLogout={handleLogout} />;
}

// ─── SALON ROUTE WRAPPER ─────────────────────────────────────
// Elke nieuwe pagina opent bovenaan (Faisal 17-09-2026). Op de iPhone stond
// een boekingspagina die je vanaf de homepage opende halverwege, bij
// "Services": de router wisselt alleen de inhoud, dus niets zet de scrollstand
// terug, en iOS Safari laat het scherm bovendien verschoven achter als het
// zoekveld van "Vind een salon" nog focus heeft (toetsenbord open) op het
// moment dat zijn pagina verdwijnt. Chrome op de computer knijpt de stand
// toevallig wél naar 0 (de laadpagina is maar één scherm hoog), daarom viel
// het daar niet op.
//
// scrollTopAfterNav: focus weghalen (klapt het toetsenbord dicht), dan naar
// boven — meteen, één frame later, en nog twee keer ná de toetsenbordanimatie
// van iOS. Niet als de bezoeker zelf al scrolde, niet bij een #anker, en niet
// bij terug/vooruit in de browser (POP): daar hoort de vorige stand terug te
// komen. Gebruikt door ScrollToTop (elke routewissel) en door SalonRoute
// (nog één keer zodra de boekingspagina echt is neergezet).
function scrollTopAfterNav() {
  if (typeof window === "undefined" || window.location.hash) return () => {};
  try { const a = document.activeElement; if (a && a !== document.body && typeof a.blur === "function") a.blur(); } catch { /* geen focus */ }
  let touched = false;
  const mark = () => { touched = true; };
  window.addEventListener("touchstart", mark, { passive: true, once: true });
  window.addEventListener("wheel", mark, { passive: true, once: true });
  const top = () => { if (!touched && (window.scrollY !== 0 || document.documentElement.scrollTop !== 0)) window.scrollTo(0, 0); };
  window.scrollTo(0, 0);
  const raf = requestAnimationFrame(top);
  const t1 = setTimeout(top, 120);
  const t2 = setTimeout(top, 420);
  return () => {
    cancelAnimationFrame(raf); clearTimeout(t1); clearTimeout(t2);
    window.removeEventListener("touchstart", mark); window.removeEventListener("wheel", mark);
  };
}
function ScrollToTop() {
  const { pathname } = useLocation();
  const navType = useNavigationType();
  useEffect(() => {
    if (navType === "POP") return;
    return scrollTopAfterNav();
  }, [pathname, navType]);
  return null;
}

function SalonRouteWrapper({ lang, setLang }) {
  const { colors: c } = useTheme();
  const { slug } = useParams();
  // Reserved routes go to main app — pass lang/setLang down so the Landing/Legal pages
  // inside AppInner don't receive undefined and crash on T[lang].
  if (slug === "owner" || slug === "staff" || slug === "login" || slug === "admin" || slug === "privacy" || slug === "terms" || slug === "voorwaarden" || slug === "contact" || slug === "dpa") {
    return <AppInner lang={lang} setLang={setLang} />;
  }
  return <SalonRoute lang={lang} setLang={setLang} />;
}

// Vellu's eigen schermen op een salonadres (niet gevonden, gesloten): het
// eigen thema van de bezoeker terug. ThemeProvider begint op /<slug> in het
// thema van die salon (opstartscherm, 11-12-2026) en alleen ClientApp zet dat
// bij weggaan terug; zonder dit bleef het salonthema hangen tot in /owner.
function useVisitorThemeBack() {
  const { set: setThemeMode } = useTheme();
  useLayoutEffect(() => {
    let stored = null; try { stored = localStorage.getItem("vellu-theme"); } catch { stored = null; }
    setThemeMode(stored === "light" || stored === "dark" ? stored : "dark");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

// ─── NIET GEVONDEN ───────────────────────────────────────────
// Onbekende salon (/bestaat-niet) én elke URL die geen route heeft
// (/bloomstudio/extra/pad gaf een helemaal leeg scherm, L3-11). Binnen
// <Layout>, anders had de knop geen stijl. En noindex (L3-05): de SPA geeft
// hier status 200, dus zonder deze regel zag Google een "soft 404" als
// gewone pagina met de canonical van de homepage.
function NotFoundView({ lang, path }) {
  useSiteFonts(); // Vellu-website: DM Sans, Oswald alleen voor titels/prijzen (11-12-2026)
  useVisitorThemeBack();
  const { colors: c } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const shown = path || location.pathname.replace(/^\/+/, "");
  useSEO({ title: lang === "nl" ? "Niet gevonden | Vellu" : lang === "es" ? "No encontrado | Vellu" : "Not found | Vellu" });
  useEffect(() => {
    let el = document.querySelector('meta[name="robots"]');
    const prev = el ? el.getAttribute("content") : null;
    const created = !el;
    if (created) { el = document.createElement("meta"); el.setAttribute("name", "robots"); document.head.appendChild(el); }
    el.setAttribute("content", "noindex");
    return () => { if (created) el.remove(); else el.setAttribute("content", prev || "index, follow"); };
  }, []);
  return (
    <Layout accent={ACCENT}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: "100dvh", background: c.bg, color: c.text, fontFamily: "var(--body-font, 'Jost', sans-serif)", gap: 16, padding: 24, textAlign: "center" }}>
        <div style={{ fontFamily: "var(--app-display-font, 'Cormorant Garamond', serif)", fontSize: 32, fontWeight: 300 }}>{lang === "nl" ? "Salon niet gevonden" : lang === "es" ? "Salón no encontrado" : "Salon not found"}</div>
        <div style={{ fontSize: 12, color: c.textLabel, wordBreak: "break-all" }}>vellu.cc/{shown} {lang === "nl" ? "bestaat niet" : lang === "es" ? "no existe" : "does not exist"}</div>
        <button className="btn-ghost" style={{ display: "inline-flex", alignItems: "center", gap: 8 }} onClick={() => navigate("/")}>
          <ArrowLeft /> {lang === "nl" ? "Terug naar home" : lang === "es" ? "Volver al inicio" : "Back to home"}
        </button>
      </div>
    </Layout>
  );
}

// ─── SALON GESLOTEN ──────────────────────────────────────────
// Gedeactiveerde salon (23-10-2026): public_salons.deactivated = true. Geen
// boekingspagina meer, wel een nette uitleg i.p.v. "niet gevonden" (de link
// kan nog in een bio of oude mail staan). noindex, net als NotFoundView.
function SalonClosedView({ lang, name }) {
  useSiteFonts(); // Vellu-website: DM Sans, Oswald alleen voor titels/prijzen (11-12-2026)
  useVisitorThemeBack();
  const { colors: c } = useTheme();
  const navigate = useNavigate();
  useSEO({ title: name ? `${name} | Vellu` : "Vellu" });
  useEffect(() => {
    let el = document.querySelector('meta[name="robots"]');
    const prev = el ? el.getAttribute("content") : null;
    const created = !el;
    if (created) { el = document.createElement("meta"); el.setAttribute("name", "robots"); document.head.appendChild(el); }
    el.setAttribute("content", "noindex");
    return () => { if (created) el.remove(); else el.setAttribute("content", prev || "index, follow"); };
  }, []);
  return (
    <Layout accent={ACCENT}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: "100dvh", background: c.bg, color: c.text, fontFamily: "var(--body-font, 'Jost', sans-serif)", gap: 16, padding: 24, textAlign: "center" }}>
        {name && <div style={{ fontFamily: "var(--app-display-font, 'Cormorant Garamond', serif)", fontSize: 32, fontWeight: 300 }}>{name}</div>}
        <div style={{ fontSize: 14, color: c.textSub, maxWidth: 360, lineHeight: 1.6 }}>
          {lang === "nl" ? "Deze salon neemt geen online boekingen meer aan." : lang === "es" ? "Este salón ya no acepta reservas en línea." : "This salon is no longer taking online bookings."}
        </div>
        <button className="btn-ghost" style={{ display: "inline-flex", alignItems: "center", gap: 8 }} onClick={() => navigate("/")}>
          <ArrowLeft /> {lang === "nl" ? "Terug naar home" : lang === "es" ? "Volver al inicio" : "Back to home"}
        </button>
      </div>
    </Layout>
  );
}

// Pijl naar links als inline SVG (currentColor), i.p.v. het teken "←".
function ArrowLeft({ size = 12 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" style={{ flexShrink: 0 }}>
      <line x1="19" y1="12" x2="5" y2="12" /><polyline points="12 19 5 12 12 5" />
    </svg>
  );
}

// ─── SALON ROUTE (vellu.cc/salon-naam) ───────────────────────
function SalonRoute({ lang, setLang }) {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [salon, setSalon] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  // Gedeactiveerde salon (23-10-2026): naam van de salon, of null.
  const [closedName, setClosedName] = useState(null);
  // "owner" | "staff" | null — is de ingelogde bezoeker de eigenaar of een
  // medewerker van DIT salon? Bepaalt of de terug-naar-dashboard-pill toont.
  const [previewRole, setPreviewRole] = useState(null);
  // Boekingspagina opent bovenaan (zie scrollTopAfterNav): nog één keer zodra
  // de pagina echt is neergezet. Tussen de routewissel en dit moment staat er
  // alleen een laadscherm van één scherm hoog; iOS Safari kan in die tussentijd
  // de oude stand terugzetten zodra de pagina weer lang wordt.
  const navType = useNavigationType();
  useEffect(() => {
    if (loading || navType === "POP") return;
    return scrollTopAfterNav();
  }, [loading, navType]);

  useEffect(() => countPageVisit(salon?.slug), [salon?.slug]);

  useEffect(() => {
    if (!salon?.owner_id) return;
    let alive = true;
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const uid = session?.user?.id;
        if (!uid) return;
        if (uid === salon.owner_id) { if (alive) setPreviewRole("owner"); return; }
        // Medewerker? Eigen staff-rij lezen mag via de self-select-RLS; de
        // publieke views exposen user_id bewust niet, dus dit is de enige route.
        const { data: st } = await supabase.from("staff_members").select("owner_id").eq("user_id", uid).maybeSingle();
        if (st && st.owner_id === salon.owner_id && alive) setPreviewRole("staff");
      } catch { /* geen (geldige) sessie = gewone bezoeker, geen pill */ }
    })();
    return () => { alive = false; };
  }, [salon?.owner_id]);

  useEffect(() => {
    const load = async () => {
      // public_salons is a column-safe VIEW over profiles: the anon key can no
      // longer read the base table, so financial/private columns never reach
      // the wire. discount_codes arrives pre-filtered to active codes and
      // payment_configured is already a boolean.
      // Producten komen NIET meer als embed uit public_salons: de tabel
      // products is niet meer publiek leesbaar (inkoopprijs, voorraad,
      // leverancier en barcode lagen open, audit L4-01). De view
      // public_products hieronder geeft alleen actieve, online zichtbare
      // producten van Professional-salons, met alleen de kolommen die de
      // boekingspagina toont — dezelfde regel als book-appointment (E1-27).
      // services.visible: een eigenaar kan een dienst verbergen. Een
      // dienst "on hold" (nog niet gestart, seizoenspauze, verlof) blijft in de
      // agenda en de rapporten van de eigenaar staan, maar hoort niet op de
      // boekingspagina. Ook dit filter zit in de query zelf, zodat een verborgen
      // dienst niet eens over de lijn gaat. De echte grens staat in
      // book-appointment: die weigert een verborgen service_id.
      const { data, error } = await supabase.from("public_salons").select("*, services(*, service_variants(*), service_extras(*, staff_extra_exclusions(staff_id)), service_photos(*))").eq("slug", slug).eq("services.visible", true).single();
      if (error || !data) { setNotFound(true); setLoading(false); return; }
      // Gedeactiveerde salon (23-10-2026): de view houdt de rij (anders leek
      // de slug vrij bij aanmelden), maar boeken kan niet meer. Gesloten-
      // scherm tonen en de vervolgqueries hieronder overslaan.
      if (data.deactivated === true) {
        setClosedName(data.business_name || data.owner_name || "");
        setLoading(false);
        return;
      }
      // Ondergrens voor de eenmalige blokkades: GISTEREN op de klok van de
      // salon. Met de datum van het apparaat viel bij een bezoeker die verder
      // in de tijd zit (NL 's nachts, salon op Bonaire nog 's avonds) de
      // blokkade van de salon-dag van vandaag weg, en leken geblokkeerde
      // tijden vrij (C1-13). Een dag extra kost niets: de boekingsmotor kijkt
      // toch alleen naar vandaag en later.
      const salonToday = salonNow(data);
      const blocksFrom = fmt(new Date(salonToday.getFullYear(), salonToday.getMonth(), salonToday.getDate() - 1));
      // Uitrolvangnet voor de twee nieuwe views: staat deze frontend live
      // vóór de migratie (view bestaat nog niet), dan nog één keer de oude
      // tabel met dezelfde filters, zoals de pagina die vandaag leest. Die
      // publieke policies verdwijnen pas ná deze deploy; daarna wordt de
      // terugval niet meer gebruikt (en zou hij niets opleveren).
      const viewOr = async (query, legacy) => { const r = await query; return r.error ? legacy() : r; };
      // Load related data in parallel for faster page load
      const [
        { data: reviews },
        { data: staffData },
        { data: categories },
        { data: locData },
        { data: staffBlocksData },
        { data: productsData },
        { data: categoryGroupsData }
      ] = await Promise.all([
        // public_reviews is een kolom-veilige VIEW over reviews. select("*") op
        // de tabel zelf stuurde client_email en appointment_id mee naar iedere
        // bezoeker, terwijl de pagina alleen de voornaam, sterren, tekst en
        // datum toont. De view levert client_name al als voornaam; hier staan
        // de kolommen nog eens expliciet zodat een latere kolom in de view niet
        // stilzwijgend in de publieke payload belandt. owner_id hoeft niet in
        // de select: PostgREST filtert er ook op zonder hem terug te geven.
        // `anonymous`: de view geeft dan al geen naam terug; de vlag laat de
        // pagina een vertaald "Anoniem" tonen in plaats van een lege regel.
        // `staff`: sterren per medewerker [{id, rating}]; null bij anoniem of als de salon het uit heeft.
        supabase.from("public_reviews").select("id, client_name, rating, comment, created_at, anonymous, staff").eq("owner_id", data.id).order("created_at", { ascending: false }),
        // public_staff view: name/role/bio/avatar/hours only — freelancer
        // billing data and emails never reach the anon wire.
        supabase.from("public_staff").select("*, staff_services(service_id), staff_service_prices(service_id, variant_id, price)").eq("owner_id", data.id).eq("active", true).order("position"),
        supabase.from("service_categories").select("*").eq("owner_id", data.id).order("position"),
        supabase.from("locations").select("*").eq("owner_id", data.id).eq("active", true).order("position"),
        // public_staff_day_overrides is een VIEW zonder de vrije-tekstkolom
        // reason ("Prive", "tandarts", klantnamen…): die las iedere bezoeker
        // mee uit de tabel zelf (C1-07). De boekingsmotor gebruikt alleen
        // datum, weekdag, soort en tijden.
        // Ook terugkerende blokkades (weekday gezet) meenemen — hun anker-
        // datum kan in het verleden liggen en zou anders uit de gte vallen.
        viewOr(
          supabase.from("public_staff_day_overrides").select("*").eq("owner_id", data.id).or(`date.gte.${blocksFrom},weekday.not.is.null`),
          () => supabase.from("staff_day_overrides").select("id, owner_id, staff_id, service_id, date, weekday, kind, block_time_start, block_time_end").eq("owner_id", data.id).or(`date.gte.${blocksFrom},weekday.not.is.null`)
        ),
        // Winkelproducten (Professional): zie de uitleg bij public_salons hierboven.
        viewOr(
          supabase.from("public_products").select("*").eq("owner_id", data.id).order("position"),
          () => supabase.from("products").select("id, owner_id, name_nl, name_en, name_es, description_nl, description_en, description_es, price, photo_url, position, created_at").eq("owner_id", data.id).eq("active", true).eq("visible_online", true).order("position")
        ),
        // Hoofdcategorieën (05-12-2026): alleen namen, publiek leesbaar zoals
        // service_categories. Mislukt het, dan gewoon de knoppen van vroeger.
        supabase.from("service_category_groups").select("id, name_nl, name_en, name_es, position").eq("owner_id", data.id).order("position").then(r => r, () => ({ data: [] })),
      ]);
      setSalon({
        id: data.slug,
        slug: data.slug,
        owner_id: data.id,
        // Naam en plaats zonder spaties eromheen, en een straat die in het
        // plaatsveld stond naar het adres (salonNamePlace, salonPage.js; ook
        // api/og.js).
        ...salonNamePlace(data),
        country_code: data.country_code || "NL",
        // Eigen tijdzone (alleen VS, 15-11-2026; public_salons.timezone).
        timezone: data.timezone || null,
        // Demosalon (Bloom Studio): verzonnen reviews, dus niet in Google
        // (noindex hieronder, geen JSON-LD in ClientApp, noindex in api/og.js).
        is_demo: data.is_demo === true,
        accent: data.accent_color || "#c9a96e",
        // NOTE: the owner's login email is deliberately NOT exposed here. The
        // public page only ever shows `salon_email` (a separate, owner-chosen
        // contact address). Booking confirmation/notification emails to the
        // owner are sent server-side by the book-appointment edge function
        // (salon_email || login email), so the public payload never needs it.
        business_hours: data.business_hours || DEFAULT_HOURS,
        account_type: data.account_type || "joint",
        page_font: data.page_font || "classic",
        // Boekingspagina opent in dark (oude gedrag) | light | auto (apparaat).
        booking_theme: data.booking_theme || "dark",
        // Duur voor klanten: "minutes" (90 min) of "hours" (1 uur 30 min).
        duration_display: data.duration_display || "minutes",
        // Uitnodigingscode van de salon: de "Powered by Vellu"-link onderaan
        // de pagina draagt hem mee (zie ClientApp, profile-footer). De view
        // geeft NULL voor de demo-salon, dan gaat de link zonder code.
        referral_code: data.referral_code || null,
        // Annuleringstermijn in uren (0 = altijd annuleerbaar): de
        // bevestigingsstap noemt de echte termijn van de salon.
        cancel_deadline_hours: data.cancel_deadline_hours ?? 0,
        slot_interval_minutes: data.slot_interval_minutes || 30,
        show_owner_on_booking: !!data.show_owner_on_booking,
        // Diensten-chips per teamlid (teamkaart + venster). Standaard aan;
        // ontbreekt de kolom nog, dan ook aan (30-11-2026).
        show_staff_services_on_booking: data.show_staff_services_on_booking !== false,
        booking_policy: data.booking_policy || "",
        booking_policy_en: data.booking_policy_en || "",
        booking_policy_es: data.booking_policy_es || "",
        salon_phone: data.salon_phone || "",
        salon_instagram: data.salon_instagram || "",
        salon_email: data.salon_email || "",
        whatsapp_number: data.whatsapp_number || "",

        phone_required: data.phone_required || false,
        waitlist_enabled: data.waitlist_enabled !== false,
        // Klantenstop (25-11-2026): alleen bestaande klanten boeken online. De
        // server (book-appointment) beslist; de pagina toont het alleen vooraf.
        new_clients_paused: data.new_clients_paused === true,
        // Whether the "pay afterwards via payment request" option makes sense:
        // the salon set up a pay link and/or an IBAN for the invoice email.
        // Boolean only — the actual details never enter the public payload.
        payment_configured: !!data.payment_configured,
        // Vooruitbetalen: de view zet dit alleen op true als de salon het aanzet
        // én een betaallink of IBAN heeft.
        prepay_enabled: !!data.prepay_enabled,
        // No-show-vergoeding: de view geeft 0 zolang de salon het uit heeft staan.
        no_show_fee_pct: parseInt(data.no_show_fee_pct) || 0,
        // Late annulering (03-12-2026): zelfde percentage, alleen > 0 als de
        // salon het aanzet en een annuleertermijn heeft (de view beslist).
        late_cancel_fee_pct: parseInt(data.late_cancel_fee_pct) || 0,
        break_minutes: data.break_minutes || 0,
        logo_url: data.logo_url || "",
        cover_image_url: data.cover_image_url || "",
        cover_focal_y: data.cover_focal_y ?? 50,
        cover_focal_x: data.cover_focal_x ?? 50,
        cover_zoom: Number(data.cover_zoom) || 1,
        // Optioneel verjaardagsveld in de boekingsflow (salon-instelling).
        ask_birthday_on_booking: !!data.ask_birthday_on_booking,
        // Stempelkaart: alleen deze drie zitten in de view — genoeg voor de badge.
        loyalty_enabled: !!data.loyalty_enabled,
        loyalty_visits: parseInt(data.loyalty_visits) || 10,
        loyalty_discount_pct: parseInt(data.loyalty_discount_pct) || 10,
        discount_codes: (data.discount_codes || []).filter(d => d.active),
        day_overrides: data.day_overrides || {},
        min_advance_hours: data.min_advance_hours || 0,
        max_advance_days: data.max_advance_days || 60,
        // Sort by `position` (the owner's drag-drop order) so the public page
        // renders services in the same order as the owner dashboard.
        // Fall back to created_at for rows that predate the position column.
        // Volgorde, naamterugval en variantvolgorde: sortServicesForPage
        // (salonPage.js, ook api/og.js).
        services: sortServicesForPage(data.services)
          .map(s => ({
            ...s,
            photos: (s.service_photos || []).map(p => ({ id: p.id, url: p.storage_path, focal_x: p.focal_x ?? 50, focal_y: p.focal_y ?? 50, zoom: p.zoom ?? null })),
            // excluded_staff_ids: medewerkers die deze extra NIET uitvoeren
            // (geen rijen = iedereen doet hem, net als service_ids leeg = alles).
            extras: (s.service_extras || []).sort((a, b) => (a.position || 0) - (b.position || 0)).map(e => ({ ...e, excluded_staff_ids: (e.staff_extra_exclusions || []).map(x => x.staff_id) }))
          })),
        // Retail products (Professional plan). public_products levert alleen
        // actieve, online zichtbare rijen; sort mirrors the owner's list order.
        products: (productsData || [])
          .slice()
          .sort((a, b) => ((a.position ?? 0) - (b.position ?? 0)) || ((a.created_at || "") < (b.created_at || "") ? -1 : 1)),
        appointments: [],
        reviews: reviews || [],
        // Owner first, then the rest in their drag/position order — the salon
        // owner should lead the team list and the staff picker.
        staff: (staffData || [])
          .slice()
          .sort((a, b) => ((b.is_owner === true) - (a.is_owner === true)) || ((a.position ?? 0) - (b.position ?? 0)))
          .map(s => ({ ...s, service_ids: (s.staff_services || []).map(ss => ss.service_id), price_overrides: s.staff_service_prices || [], working_hours: s.working_hours || null })),
        // One table, two meanings: kind='block' rows make a stylist (or the
        // whole salon) unavailable; kind='exception' rows are EXTRA open
        // windows (block_time_start/end double as open/close). Split here so
        // the booking engine never confuses the two.
        staff_blocks: (staffBlocksData || []).filter(r => (r.kind || "block") !== "exception"),
        staff_exceptions: (staffBlocksData || []).filter(r => r.kind === "exception"),
        categories: categories || [],
        categoryGroups: categoryGroupsData || [],
        locations: locData || []
      });
      setLoading(false);
    };
    load();
  }, [slug]);

  // Dynamic SEO for salon pages
  useSEO({
    title: salon ? `${salon.name} | Vellu` : undefined,
    description: salon ? `${lang === "nl" ? "Boek een afspraak bij" : lang === "es" ? "Reserva una cita en" : "Book an appointment at"} ${salon.name}${salon.city ? ` in ${salon.city}` : ""}. ${lang === "nl" ? "Online boeken, geen commissie." : lang === "es" ? "Reserva online, sin comisión." : "Book online, no commission."}` : undefined,
    ogImage: salon?.cover_image_url || salon?.logo_url || undefined,
    // De canonieke link is altijd de echte slug, ook als de pagina via een
    // oude of anders geschreven link werd geopend.
    url: `https://www.vellu.cc/${salon?.slug || slug}`
  });
  // Demosalon: noindex, zelfde patroon als NotFoundView. Bloom Studio staat
  // al niet in de sitemap, maar is via links op de homepage wel te vinden.
  const isDemo = !!salon?.is_demo;
  useEffect(() => {
    if (!isDemo) return;
    let el = document.querySelector('meta[name="robots"]');
    const prev = el ? el.getAttribute("content") : null;
    const created = !el;
    if (created) { el = document.createElement("meta"); el.setAttribute("name", "robots"); document.head.appendChild(el); }
    el.setAttribute("content", "noindex");
    return () => { if (created) el.remove(); else el.setAttribute("content", prev || "index, follow"); };
  }, [isDemo]);

  if (loading) return <AppSplash />;

  if (notFound) return <NotFoundView lang={lang} path={slug} />;
  if (closedName !== null) return <SalonClosedView lang={lang} name={closedName} />;

  // Security: never trust an ?email= URL param for reviews — anyone can craft a URL to
  // impersonate a victim. Die identiteit komt nu uit het token in ?review=…, dat
  // ClientApp zelf uit de URL leest en aan submit_review geeft; de prop
  // reviewEmail bestond daar niet meer en is daarom hier ook weg. reviewMode
  // blijft alleen voor de oude ?review=true-links uit al verstuurde mails.
  return (<>
    <ClientApp salon={salon} lang={lang} setLang={setLang} onBack={() => navigate("/")} reviewMode={new URLSearchParams(window.location.search).get("review") === "true"} />
    {/* Preview-ontsnapping: wie ingelogd is als eigenaar of medewerker van DIT
        salon en de eigen publieke pagina bekijkt (Preview page in de PWA opent
        in hetzelfde venster — terug kán dan niet), krijgt een vaste pill terug
        naar het dashboard. Klanten hebben geen sessie en zien dus nooit iets;
        de detectie is puur sessie-gebaseerd, geen URL-param die kan lekken.
        Bewust een los <style>-blok en neutrale donkere kleuren: dit is een
        app-control bóven de salonpagina, geen onderdeel van de salon-huisstijl. */}
    {previewRole && (<>
      <style>{`
        .vl-preview-back {
          position: fixed; left: 14px; bottom: calc(16px + env(safe-area-inset-bottom, 0px)); z-index: 360;
          display: inline-flex; align-items: center; gap: 7px;
          padding: 11px 16px; border-radius: 8px; text-decoration: none;
          background: rgba(22,19,16,0.92); color: #f6f2ec;
          border: 1px solid rgba(255,255,255,0.18);
          backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
          font-family: 'Jost', sans-serif; font-size: 11px; font-weight: 600;
          letter-spacing: 0.06em; text-transform: uppercase;
          box-shadow: 0 6px 24px rgba(0,0,0,0.35);
        }
        /* Op telefoons zit bottom-center de "View & book"-pill en tijdens het
           boeken een sticky doorgaan-balk — til de terugknop daarboven uit. */
        @media (max-width: 640px) {
          .vl-preview-back { bottom: calc(92px + env(safe-area-inset-bottom, 0px)); }
        }
      `}</style>
      <a className="vl-preview-back" href="/owner">
        <ArrowLeft /> {lang === "nl" ? "Terug naar dashboard" : lang === "es" ? "Volver al panel" : "Back to dashboard"}
      </a>
    </>)}
  </>);
}

// ─── CANCEL ROUTE (vellu.cc/cancel/TOKEN) ─────────────────────
function CancelRoute({ lang }) {
  const { colors: c, theme, set: setThemeMode } = useTheme();
  const navigate = useNavigate();
  const { token } = useParams();
  const t = T[lang];
  const [status, setStatus] = useState("loading");
  const [appointment, setAppointment] = useState(null);
  // VS fase 2: 12-uursklok, maand-eerst en "$1,234.50" voor een VS-salon.
  setFormatRegion(appointment?.country_code);
  const [reason, setReason] = useState("");
  // Binnen de annuleringstermijn van de salon: uren + telefoonnummer voor de
  // "bel de salon"-uitleg, gevuld door het check-antwoord of door een 403 op
  // het annuleren zelf (pagina stond al open toen de grens verstreek).
  const [lateInfo, setLateInfo] = useState(null);
  // Naam en slug van de salon (uit het check- en cancel-antwoord): de pagina
  // noemt de salon en "terug" gaat naar haar boekingspagina i.p.v. naar de
  // Vellu-homepage.
  const [salonInfo, setSalonInfo] = useState({ name: "", slug: "" });
  // Bezig met annuleren: de knop staat dan uit, zodat een dubbele tik niet
  // twee keer annuleert (en twee keer mailt).
  const [cancelling, setCancelling] = useState(false);
  const noteSalon = (d) => {
    if (d && (d.salon_name || d.salon_slug)) setSalonInfo({ name: d.salon_name || "", slug: d.salon_slug || "" });
  };
  // Uitstraling van de salon (17-11): de pagina komt uit haar mail, dus knop,
  // iconen en bedrag in haar accent en licht/donker zoals op haar
  // boekingspagina (booking_theme, zelfde regel als ClientApp), niet het
  // Vellu-goud met een rode knop op zwart. Uit de publieke view; lukt dat
  // niet, dan blijft het zoals het was. Zelfde leesbaarheidsregels als de
  // boekingspagina. Het thema wordt niet bewaard; bij weggaan terug naar de
  // eigen voorkeur van de bezoeker.
  const [salonAccent, setSalonAccent] = useState(null);
  const loadSalonLook = async (slug) => {
    if (!slug) return;
    try {
      const { data: s } = await supabase.from("public_salons").select("accent_color, booking_theme").eq("slug", slug).maybeSingle();
      if (s?.accent_color) setSalonAccent(s.accent_color);
      const pref = s?.booking_theme;
      let wanted = null;
      if (pref === "light" || pref === "dark") wanted = pref;
      else if (pref === "auto") { try { wanted = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; } catch { wanted = null; } }
      if (wanted) setThemeMode(wanted);
    } catch { /* blijft zoals het was */ }
  };
  useEffect(() => () => {
    let stored = null; try { stored = localStorage.getItem("vellu-theme"); } catch { stored = null; }
    setThemeMode(stored === "light" || stored === "dark" ? stored : "dark");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const accent = readableAccent(salonAccent || ACCENT, theme);
  const accentText = accentTextOn(accent, c.bg);
  const backTo = salonInfo.slug ? `/${salonInfo.slug}` : "/";
  const backLabel = salonInfo.slug
    ? (lang === "nl" ? `Naar ${salonInfo.name || "de salon"}` : lang === "es" ? `Ir a ${salonInfo.name || "el salón"}` : `Go to ${salonInfo.name || "the salon"}`)
    : (lang === "nl" ? "Terug naar home" : lang === "es" ? "Volver al inicio" : "Back to home");
  // "dinsdag 6 oktober" i.p.v. de kale ISO-datum.
  const dateLabel = (ds) => {
    try {
      const d = parseDate(ds);
      if (isNaN(d.getTime())) return ds || "";
      return d.toLocaleDateString(dateLocale(lang), { weekday: "long", day: "numeric", month: "long" });
    } catch { return ds || ""; }
  };

  useEffect(() => {
    const checkToken = async () => {
      // Look up token via edge function — cancellation_tokens table is
      // locked down to service_role only, no direct client access.
      const { data, error } = await supabase.functions.invoke("cancel-appointment", {
        body: { action: "check", token },
      });
      if (error || !data) {
        // De afspraak is al geweest of als no-show afgesloten (410
        // not_cancellable): dezelfde uitleg als een verlopen link.
        let body = null;
        try { body = await error?.context?.json?.(); } catch { /* geen json-body */ }
        if (body?.error === "not_cancellable" || body?.error === "expired") { setStatus("expired"); return; }
        setStatus("error");
        return;
      }
      noteSalon(data);
      // Eerst de uitstraling van de salon, dan pas tonen: anders flitst de
      // pagina van goud op zwart naar haar kleur en thema.
      await loadSalonLook(data.salon_slug);
      // Al geannuleerd (door de klant zelf, door de salon, of een niet op tijd
      // betaalde reservering): een eigen scherm, zonder te beloven dat er nu
      // een bevestigingsmail komt.
      if (data.status === "already_cancelled") {
        if (data.appointment) setAppointment({ ...data.appointment, country_code: data.country_code || "NL" });
        setStatus("already_cancelled");
        return;
      }
      if (data.status === "expired") { setStatus("expired"); return; }
      if (data.status === "too_late") {
        setLateInfo({ hours: data.deadline_hours, phone: data.salon_phone || "", salon: data.salon_name || "" });
        if (data.appointment) setAppointment({ ...data.appointment, country_code: data.country_code || "NL" });
        setStatus("too_late");
        return;
      }
      if (data.status === "valid" && data.appointment) {
        setAppointment({ ...data.appointment, country_code: data.country_code || "NL" });
        setStatus("confirm");
        return;
      }
      setStatus("error");
    };
    checkToken();
    // Eén keer per link; loadSalonLook gebruikt alleen setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleCancel = async () => {
    if (cancelling) return;
    setCancelling(true);
    try {
      const { data, error } = await supabase.functions.invoke("cancel-appointment", {
        body: { action: "cancel", token, reason: reason || null },
      });
      if (error) {
        // Race met de termijn: de pagina stond al open vóór de grens, de klik
        // kwam erna. De server weigert dan met 403 too_late_to_cancel — toon
        // dezelfde uitleg als wanneer de pagina meteen te laat was geopend.
        let body = null;
        try { body = await error.context?.json?.(); } catch { /* geen json-body */ }
        if (body?.error === "too_late_to_cancel") {
          setLateInfo({ hours: body.deadline_hours, phone: body.salon_phone || "", salon: body.salon_name || "" });
          setStatus("too_late");
          return;
        }
        // Link intussen al gebruikt (tweede tabblad, of een eerdere tik die
        // net klaar was): de afspraak ís geannuleerd, geen "Link ongeldig".
        if (body?.error === "already_used") { setStatus("already_cancelled"); return; }
        if (body?.error === "expired" || body?.error === "not_cancellable") { setStatus("expired"); return; }
        throw new Error(body?.error || error.message || "cancel_failed");
      }
      noteSalon(data);
      // De server annuleert atomair: was de afspraak al geannuleerd, dan
      // verstuurt hij niets en zegt hij dat. Dan ook hier geen belofte van
      // een bevestigingsmail.
      if (data?.status === "already_cancelled") { setStatus("already_cancelled"); return; }
      if (!data || data.status !== "cancelled") {
        throw new Error(data?.error || "cancel_failed");
      }

      // All cancellation messaging is now sent SERVER-SIDE inside the
      // cancel-appointment edge function: the client's "afspraak geannuleerd"
      // email + SMS, and the owner/staff notification. This page is used by the
      // anonymous customer, whose browser can't authenticate to send-emails/
      // send-sms (they 401), so doing it here never worked. Nothing to send
      // client-side anymore. Ook de Google Agenda-aanroep is weg: die functie
      // accepteert alleen nog server-aanroepen (R-06).

      setStatus("cancelled");
    } catch (err) {
      console.error("Cancel error:", err);
      setStatus("error");
    } finally {
      setCancelling(false);
    }
  };

  return (
    <Layout accent={accent} rawAccent={salonAccent || ACCENT} textAccent={accentText} appRing>
    <div style={{ minHeight: "100dvh", background: c.bg, fontFamily: "'Jost',sans-serif", color: c.text, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>

      <div style={{ maxWidth: 420, width: "100%", textAlign: "center" }}>
        {status === "loading" && (
          <div style={{ color: c.textLabel }}>{lang === "nl" ? "laden..." : lang === "es" ? "cargando..." : "loading..."}</div>
        )}
        
        {status === "confirm" && appointment && (
          <div className="fade-up">
            <div style={{ marginBottom: 20 }}><NavIcon name="calendar" size={48} color={accentText} /></div>
            <h1 style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: 28, fontWeight: 300, marginBottom: 10 }}>
              {t.cancelBooking}
            </h1>
            <p style={{ color: c.textSub, marginBottom: 30 }}>{t.cancelBookingDesc}</p>
            
            <div style={{ background: c.bgCard, border: "1px solid " + c.border, borderRadius: 16, padding: 20, marginBottom: 24, textAlign: "left" }}>
              {salonInfo.name && (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: c.textLabel }}>{lang === "es" ? "Salón" : "Salon"}</div>
                  <div style={{ fontWeight: 500 }}>{salonInfo.name}</div>
                </div>
              )}
              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: c.textLabel }}>{t.treatment}</div>
                <div style={{ fontWeight: 500 }}>{appointment.service_name}</div>
              </div>
              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: c.textLabel }}>{t.date}</div>
                <div style={{ fontWeight: 500 }}>{dateLabel(appointment.date)} {lang === "nl" ? "om" : lang === "es" ? "a las" : "at"} {fmtTime(appointment.time)}</div>
              </div>
              <div>
                <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: c.textLabel }}>{t.total}</div>
                <div style={{ fontWeight: 500, color: accentText }}>{fmtAmt(curSym(appointment.country_code), appointment.service_price)}</div>
              </div>
            </div>
            
            <textarea 
              className="input-field" 
              placeholder={t.cancellationReason}
              value={reason}
              onChange={e => setReason(e.target.value)}
              style={{ minHeight: 80, marginBottom: 16, resize: "none" }}
            />
            
            {/* Uit tijdens het verzoek: de server wacht op alle mails voor hij
                antwoordt, en een tweede tik annuleerde vroeger nog een keer. */}
            <button className="btn-primary" style={{ width: "100%", opacity: cancelling ? 0.7 : 1, cursor: cancelling ? "wait" : "pointer" }} onClick={handleCancel} disabled={cancelling} aria-busy={cancelling}>
              {cancelling ? "…" : t.confirmCancel}
            </button>

            <button className="btn-ghost" style={{ width: "100%", marginTop: 10 }} onClick={() => navigate(backTo)} disabled={cancelling}>
              {t.back}
            </button>
          </div>
        )}

        {status === "cancelled" && (
          <div className="fade-up">
            <div style={{ marginBottom: 20 }}><NavIcon name="check" size={48} color={accentText} /></div>
            <h1 style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: 28, fontWeight: 300, marginBottom: 10 }}>
              {t.bookingCancelled}
            </h1>
            <p style={{ color: c.textSub, marginBottom: 30 }}>
              {lang === "nl" ? "Je ontvangt een bevestiging per e-mail." : lang === "es" ? "Recibirás un correo de confirmación." : "You will receive a confirmation email."}
            </p>
            <button className="btn-ghost" onClick={() => navigate(backTo)}>
              {backLabel}
            </button>
          </div>
        )}

        {/* Link opnieuw geopend, of de afspraak was al geannuleerd (door de
            salon, of een niet op tijd betaalde reservering): geen nieuwe
            belofte van een mail, en ook niet "jij hebt geannuleerd". */}
        {status === "already_cancelled" && (
          <div className="fade-up">
            <div style={{ marginBottom: 20 }}><NavIcon name="check" size={48} color={c.textLabel} /></div>
            <h1 style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: 28, fontWeight: 300, marginBottom: 10 }}>
              {lang === "nl" ? "Deze afspraak is al geannuleerd" : lang === "es" ? "Esta cita ya está cancelada" : "This appointment has already been cancelled"}
            </h1>
            <p style={{ color: c.textSub, marginBottom: appointment ? 12 : 30 }}>
              {lang === "nl" ? "Je hoeft niets meer te doen." : lang === "es" ? "No tienes que hacer nada más." : "There's nothing more you need to do."}
            </p>
            {appointment && (
              <p style={{ color: c.textLabel, fontSize: 12, marginBottom: 24 }}>
                {[salonInfo.name, appointment.service_name].filter(Boolean).join(" · ")} · {dateLabel(appointment.date)} {lang === "nl" ? "om" : lang === "es" ? "a las" : "at"} {fmtTime(appointment.time)}
              </p>
            )}
            <button className="btn-ghost" onClick={() => navigate(backTo)}>
              {backLabel}
            </button>
          </div>
        )}

        {status === "expired" && (
          <div className="fade-up">
            <div style={{ marginBottom: 20 }}><NavIcon name="clock" size={48} color={accentText} /></div>
            <h1 style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: 28, fontWeight: 300, marginBottom: 10 }}>
              {t.cannotCancel}
            </h1>
            <p style={{ color: c.textSub, marginBottom: 30 }}>{t.cancelBeforeTime}</p>
            <button className="btn-ghost" onClick={() => navigate(backTo)}>
              {backLabel}
            </button>
          </div>
        )}

        {status === "too_late" && (
          <div className="fade-up">
            <div style={{ marginBottom: 20 }}><NavIcon name="clock" size={48} color={accentText} /></div>
            <h1 style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: 28, fontWeight: 300, marginBottom: 10 }}>
              {lang === "nl" ? "Online annuleren kan niet meer" : lang === "es" ? "Ya no se puede cancelar en línea" : "Online cancellation has closed"}
            </h1>
            <p style={{ color: c.textSub, marginBottom: 12 }}>
              {lang === "nl"
                ? `${lateInfo?.salon || "Deze salon"} hanteert een annuleringstermijn van ${lateInfo?.hours || ""} uur. Neem contact op met de salon om je afspraak te verplaatsen of te annuleren.`
                : lang === "es"
                ? `${lateInfo?.salon || "Este salón"} aplica un plazo de cancelación de ${lateInfo?.hours || ""} horas. Ponte en contacto con el salón para cambiar o cancelar tu cita.`
                : `${lateInfo?.salon || "This salon"} has a ${lateInfo?.hours || ""}-hour cancellation policy. Please contact the salon to move or cancel your appointment.`}
            </p>
            {appointment && (
              <p style={{ color: c.textLabel, fontSize: 12, marginBottom: 24 }}>
                {appointment.service_name} · {dateLabel(appointment.date)} {lang === "nl" ? "om" : lang === "es" ? "a las" : "at"} {fmtTime(appointment.time)}
              </p>
            )}
            {lateInfo?.phone && (
              <a className="btn-primary" href={`tel:${String(lateInfo.phone).replace(/[^+\d]/g, "")}`}
                style={{ display: "block", width: "100%", textDecoration: "none", textAlign: "center", boxSizing: "border-box", marginBottom: 10 }}>
                {lang === "nl" ? `Bel ${lateInfo.salon || "de salon"}` : lang === "es" ? `Llamar a ${lateInfo.salon || "el salón"}` : `Call ${lateInfo.salon || "the salon"}`}
              </a>
            )}
            <button className="btn-ghost" style={{ width: "100%" }} onClick={() => navigate(backTo)}>
              {backLabel}
            </button>
          </div>
        )}
        
        {status === "error" && (
          <div className="fade-up">
            <div style={{ marginBottom: 20 }}><NavIcon name="xmark" size={48} color="#f87171" /></div>
            <h1 style={{ fontFamily: "'Cormorant Garamond',serif", fontSize: 28, fontWeight: 300, marginBottom: 10 }}>
              {lang === "nl" ? "Link ongeldig" : lang === "es" ? "Enlace no válido" : "Invalid link"}
            </h1>
            <p style={{ color: c.textSub, marginBottom: 30 }}>
              {lang === "nl" ? "Deze annuleringslink is niet geldig." : lang === "es" ? "Este enlace de cancelación no es válido." : "This cancellation link is not valid."}
            </p>
            <button className="btn-ghost" onClick={() => navigate(backTo)}>
              {backLabel}
            </button>
          </div>
        )}
      </div>
    </div>
    </Layout>
  );
}

// ─── ADMIN ROUTE GUARD ───────────────────────────────────────
// Quick auth check: if no session, bounce to /owner (the login page).
// Otherwise render AdminDashboard, which does the real is_admin() check
// via RPC. Keeps anonymous visitors from seeing the admin chrome even
// briefly.
function AdminRoute() {
  const [authed, setAuthed] = useState(null); // null = loading, false = no session
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      setAuthed(!!data.session);
      if (!data.session) navigate("/owner", { replace: true });
    });
    return () => { cancelled = true; };
  }, [navigate]);

  if (!authed) return null; // either still loading or already bouncing away
  return <AdminDashboard onLogout={async () => { await toFirstStep("admin"); await supabase.auth.signOut(); navigate("/", { replace: true }); }} />;
}

// ─── ROOT ─────────────────────────────────────────────────────
function AppInner({ lang, setLang }) {
  const { colors: c } = useTheme();
  const [screen, setScreen] = useState("landing");
  const [salon, setSalon] = useState(null);
  const [owner, setOwner] = useState(null);
  const [salons, setSalons] = useState({});

  const updateSalon = (updated) => setSalons(prev => ({ ...prev, [updated.id]: updated }));
  const handleSelectSalon = (s) => { setSalon(salons[s.id] || s); setScreen("client"); };

  return (
    <>
      {screen === "landing" && <LandingScreen lang={lang} setLang={setLang} salons={salons} onSelectSalon={handleSelectSalon} onOwnerEnter={() => setScreen("ownerAuth")} />}
      {screen === "client" && <ClientApp salon={salon} lang={lang} setLang={setLang} onBack={() => setScreen("landing")} />}
      {screen === "ownerAuth" && <OwnerAuth lang={lang} setLang={setLang} onBack={() => setScreen("landing")} onLogin={u => { setOwner(u); setScreen("owner"); }} />}
      {screen === "owner" && (() => {
        const logout = async () => { await forgetPushOnThisDevice(); await supabase.auth.signOut(); setOwner(null); setScreen("landing"); };
        // Gedeactiveerde salon (23-10-2026): vóór de plan-muur, net als in OwnerEntryPage.
        if (owner?.deactivated_at) return <AccountDeactivated lang={lang} onLogout={logout} />;
        // Zelfde regel als in OwnerEntryPage, incl. verlengingscoulance.
        const hasPlan = planIsActive(owner);
        if (!hasPlan) return <PlanSelectionGate user={owner} lang={lang} setLang={setLang} onLogout={logout} />;
        return <OwnerApp user={owner} lang={lang} setLang={setLang} salons={salons} onSalonUpdate={updateSalon} onLogout={logout} />;
      })()}
    </>
  );
}

// ─── COOKIES ─────────────────────────────────────────────────
// Geen cookiebanner meer (11-11-2026). Vellu zet alleen functionele opslag
// (taal, thema, inloggen) en geen analytics of advertenties; daarvoor is geen
// toestemming nodig. De Google-kaart op een salonpagina laadt pas na een klik
// op "Kaart tonen" (ClickToMap in ClientApp.jsx), dus ook daar is geen banner
// meer nodig. De privacyverklaring informeert. Eerder: de homepage op 11-11
// (edf71a9), salonpagina's in deze ronde.

// Route-level Suspense fallback. Was eerst `null` (leeg scherm = leek een
// crash), daarna een spinner die altijd donker was, ook bij een licht thema:
// bij openen flitste het scherm donker-licht-donker (10-12-2026). Nu het
// gedeelde opstartscherm, dat naadloos aansluit op dat van index.html.
function RouteFallback() {
  return <AppSplash />;
}

class ErrorBoundary extends Component {
  state = { hasError: false };
  static getDerivedStateFromError() { return { hasError: true }; }
  componentDidCatch(err, info) { console.error("ErrorBoundary caught:", err, info); }
  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#0d0b0a", color: "#ede8e0", fontFamily: "system-ui, sans-serif", padding: 32, textAlign: "center" }}>
        <div>
          <div style={{ fontSize: 20, fontWeight: 300, marginBottom: 8 }}>Er ging iets mis</div>
          <div style={{ fontSize: 13, opacity: 0.5, marginBottom: 24 }}>Something went wrong</div>
          <button onClick={() => window.location.reload()} style={{ padding: "10px 24px", borderRadius: 8, border: "1px solid rgba(237,232,224,0.15)", background: "transparent", color: "#ede8e0", cursor: "pointer", fontSize: 13 }}>
            Herlaad pagina / Reload
          </button>
        </div>
      </div>
    );
  }
}

export default function VelluApp() {
  // Language priority: (1) explicit user choice saved to localStorage on any
  // pill flip, (2) browser preference (nl-* → nl, es-* → es, otherwise en),
  // (3) nl default. Spaans kwam er later bij en viel hier eerst op Engels
  // terug (L3-10).
  const [lang, setLang] = useState(() => {
    try {
      const saved = localStorage.getItem("vellu_lang");
      if (saved === "nl" || saved === "en" || saved === "es") return saved;
    } catch { /* private mode */ }
    // Zelfde regel als api/og.js met Accept-Language (langFromBrowser).
    if (typeof navigator !== "undefined") {
      const fromNav = langFromBrowser(navigator.language || navigator.languages?.[0] || "");
      if (fromNav) return fromNav;
    }
    return "nl";
  });
  const setLangPersist = (next) => {
    setLang(next);
    try { localStorage.setItem("vellu_lang", next); } catch { /* private mode */ }
  };
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <BrowserRouter>
          <ScrollToTop />
          <PartNotice lang={lang} />
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<AppInner lang={lang} setLang={setLangPersist} />} />
              <Route path="/owner" element={<OwnerEntryPage lang={lang} setLang={setLangPersist} />} />
              <Route path="/staff" element={<StaffEntryPage lang={lang} setLang={setLangPersist} />} />
              <Route path="/cancel/:token" element={<CancelRoute lang={lang} />} />
              <Route path="/privacy" element={<PrivacyPage lang={lang} setLang={setLangPersist} />} />
              <Route path="/terms" element={<TermsPage lang={lang} setLang={setLangPersist} />} />
              {/* Dutch alias — Vellu is NL-first so /voorwaarden must work */}
              <Route path="/voorwaarden" element={<TermsPage lang={lang} setLang={setLangPersist} />} />
              <Route path="/contact" element={<ContactPage lang={lang} setLang={setLangPersist} />} />
              <Route path="/dpa" element={<DpaPage lang={lang} setLang={setLangPersist} />} />
              {/* Google OAuth verification wants a dedicated public page; this
                  describes the Google Calendar integration + Limited Use. */}
              <Route path="/integrations/google" element={<GoogleIntegrationPage lang={lang} setLang={setLangPersist} />} />
              <Route path="/beoordeel/:token" element={<RateVelluPage />} />
              <Route path="/rate/:token" element={<RateVelluPage />} />
              <Route path="/pay/:token" element={<PayLinkPage />} />
              <Route path="/card/:token" element={<LoyaltyCardPage lang={lang} />} />
              {/* Admin route — rendered for anyone, but the component itself
                  calls is_admin() via RPC and shows "Not authorised" for
                  non-admins. Real enforcement sits in the DB (app_admins). */}
              <Route path="/admin" element={<AdminRoute />} />
              <Route path="/:slug" element={<SalonRouteWrapper lang={lang} setLang={setLangPersist} />} />
              {/* Alles wat hierboven niet past (bijv. /salon/extra/pad): de
                  niet-gevonden-pagina i.p.v. een leeg scherm (L3-11). */}
              <Route path="*" element={<NotFoundView lang={lang} />} />
            </Routes>
          </Suspense>
          </BrowserRouter>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
