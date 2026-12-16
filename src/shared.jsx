import { useState, useEffect, useMemo, createContext, useContext, useRef, useId } from "react";
import { supabase } from "./supabase.js";
import { isUsCountry, dateLocaleFor, moneyLocaleFor, amountLabel, timeLabel, timesInText, numDateLabel } from "./regionFormat.js";

// ─── THEME SYSTEM ─────────────────────────────────────────────
const THEMES = {
  dark: {
    bg: "#0d0b0a",
    bgCard: "rgba(237,232,224,0.03)",
    bgCardHover: "rgba(237,232,224,0.06)",
    border: "rgba(237,232,224,0.08)",
    borderHover: "rgba(237,232,224,0.15)",
    text: "#ede8e0",
    textSub: "rgba(237,232,224,0.6)",
    textMuted: "rgba(237,232,224,0.55)",
    textLabel: "rgba(237,232,224,0.58)",
    inputBg: "rgba(237,232,224,0.04)",
    inputBorder: "rgba(237,232,224,0.1)",
    overlay: "rgba(0,0,0,0.95)",
    navBg: "rgba(13,11,10,1)",
    selectBg: "#1a1a1a",
    toggleInactive: "rgba(237,232,224,0.15)",
    btnOnDark: "#0d0b0a",
    success: "#86efac",
    danger: "#f87171",
    warning: "#f59e0b",
  },
  light: {
    bg: "#faf9f7",
    bgCard: "rgba(13,11,10,0.03)",
    bgCardHover: "rgba(13,11,10,0.06)",
    border: "rgba(13,11,10,0.12)",
    borderHover: "rgba(13,11,10,0.22)",
    text: "#1a1714",
    textSub: "rgba(13,11,10,0.7)",
    textMuted: "rgba(13,11,10,0.6)",
    textLabel: "rgba(13,11,10,0.65)",
    inputBg: "rgba(13,11,10,0.04)",
    inputBorder: "rgba(13,11,10,0.15)",
    overlay: "rgba(255,255,255,0.95)",
    navBg: "rgba(250,249,247,1)",
    selectBg: "#f0efed",
    toggleInactive: "rgba(13,11,10,0.2)",
    btnOnDark: "#1a1714",
    success: "#16a34a",
    danger: "#dc2626",
    warning: "#d97706",
  }
};

const ThemeContext = createContext({ theme: "dark", colors: THEMES.dark, toggle: () => {}, set: () => {} });

// ─── OPSTARTSCHERM: welke pagina, welk salonthema ────────────
// Zelfde regel als het inline script in index.html; wijzig ze samen.
const BOOT_ATELIER_SEG = /^(privacy|terms|voorwaarden|contact|dpa|integrations|beoordeel|rate|pay)$/;
const BOOT_APP_SEG = /^(owner|staff|admin)$/;
const bootSegOf = (pathname) => String(pathname || "/").split("/")[1] || "";
// Thema van de boekingspagina van de salon op dit adres: bewaard van een
// vorig bezoek (ClientApp zet vellu-boot:<slug>), of bij een eerste bezoek
// wat index.html net van /api/boot-theme kreeg (data-boot-salon). null op
// Vellu's eigen pagina's, op diepere adressen (/<slug>/x = niet gevonden,
// /cancel/<token>) en als het onbekend is.
function salonBootTheme(pathname) {
  const parts = String(pathname || "/").split("/");
  if (parts.length > 3 || (parts.length === 3 && parts[2] !== "")) return null;
  const seg = parts[1] || "";
  if (seg === "" || BOOT_ATELIER_SEG.test(seg) || BOOT_APP_SEG.test(seg)) return null;
  const slug = seg.toLowerCase();
  let t = null;
  try { t = localStorage.getItem(`vellu-boot:${slug}`); } catch { t = null; }
  if (t !== "light" && t !== "dark" && typeof document !== "undefined") {
    const [s, v] = String(document.documentElement.getAttribute("data-boot-salon") || "").split(":");
    if (s === slug) t = v;
  }
  return t === "light" || t === "dark" ? t : null;
}

function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(() => {
    // Salonpagina (11-12-2026): meteen in het thema van de salon, net als het
    // opstartscherm. Anders kleurden achtergrond en Safari-balk achter het
    // laadscherm eerst naar het eigen thema van de bezoeker (nieuwe klant:
    // donker) en bij het tonen van een lichte boekingspagina weer terug.
    // Niet bewaren: ClientApp zet bij weggaan de eigen voorkeur terug.
    const salon = typeof window !== "undefined" ? salonBootTheme(window.location.pathname) : null;
    if (salon) return salon;
    try { return localStorage.getItem("vellu-theme") || "dark"; } catch { return "dark"; }
  });
  const toggle = () => {
    // Functional setState avoids a stale-closure on `theme` if toggle is called
    // rapidly (multi-click on slow renders).
    setTheme(prev => {
      const next = prev === "dark" ? "light" : "dark";
      try { localStorage.setItem("vellu-theme", next); } catch {}
      return next;
    });
  };
  useEffect(() => {
    const bg = THEMES[theme].bg;
    document.documentElement.style.background = bg;
    document.body.style.background = bg;
    // Zonder color-scheme tekent de browser native onderdelen (het uitklaplijstje
    // van een <select>, de kalender van een datumveld, scrollbalken) altijd in
    // LICHTE stijl, terwijl de app de tekst al donker-thema-licht kleurt. Op de
    // kassa gaf dat witte medewerkersnamen op een wit dropdown-lijstje —
    // onleesbaar. Met color-scheme volgt de browser het thema van de app.
    //
    // Android, donkere modus aan (Faisal 17-09-2026, TTNB): Samsung Internet en
    // Chrome verdonkeren zélf elke pagina die niet zegt dat ze donker
    // ondersteunt — witte kaarten werden bijna zwart en TTNB's lichtroze accent
    // donkerpaars, terwijl de salon licht had gekozen. Eerste poging ("only
    // light" op <html>) hielp in Chrome maar niet in Samsung Internet: die kijkt
    // of de pagina donker ONDERSTEUNT, en "only light" zegt juist van niet.
    // Daarom meldt <html> op telefoons en tablets "light dark" (de app hééft
    // beide thema's en kiest zelf), zodat geen enkele browser gaat verdonkeren;
    // <body> pint het échte thema vast voor alles wat de browser zelf tekent
    // (color-scheme erft over). Achtergrond en tekstkleur staan expliciet, dus
    // het donkere "canvas" van <html> komt nergens door. Op de computer (muis)
    // blijft <html> het echte thema zeggen: daar kleurt het de schuifbalk van
    // het venster, en "only light" houdt Chrome's eigen verdonkering daar al
    // tegen. Zie ook de meta-regel en het stijlblok in index.html.
    const pinned = theme === "dark" ? "dark" : "only light";
    let touchDevice = false;
    try { touchDevice = window.matchMedia("(pointer: coarse)").matches; } catch { touchDevice = false; }
    document.documentElement.style.colorScheme = touchDevice ? "light dark" : pinned;
    document.body.style.colorScheme = pinned;
    document.body.style.color = THEMES[theme].text;
    // color-scheme alleen bleek niet genoeg: heeft een <select> eigen opmaak
    // (en dat hebben ze hier allemaal), dan tekent Chrome op Windows het
    // uitklaplijstje alsnog licht. De opties zelf expliciet kleuren honoreert
    // hij wél. Eén injected stylesheet die met het thema meebeweegt; selectBg
    // is bewust ondoorzichtig (de rgba-kaarttinten zouden op het witte lijstje
    // wegvallen en het probleem juist terugbrengen).
    let nativeStyle = document.getElementById("vellu-native-theme");
    if (!nativeStyle) {
      nativeStyle = document.createElement("style");
      nativeStyle.id = "vellu-native-theme";
      document.head.appendChild(nativeStyle);
    }
    nativeStyle.textContent = `select, input, textarea { color-scheme: ${theme}; }
select option { background-color: ${THEMES[theme].selectBg}; color: ${THEMES[theme].text}; }`;
    const root = document.getElementById("root");
    if (root) root.style.background = bg;
    // Keep Safari's URL-bar tint in sync with the current theme so the URL bar area
    // blends with the page instead of showing as a dark bar on top of a light page.
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", bg);
  }, [theme]);
  return (
    <ThemeContext.Provider value={{ theme, colors: THEMES[theme], toggle,
      // Zetten ZONDER te bewaren: de boekingspagina opent in het thema dat de
      // salon koos (profiles.booking_theme); de voorkeur van de bezoeker in
      // localStorage blijft onaangeroerd en geldt weer zodra ze terug is in
      // het dashboard of zelf het zonnetje/maantje aantikt.
      set: (t) => { if (t === "light" || t === "dark") setTheme(t); } }}>
      {children}
    </ThemeContext.Provider>
  );
}

function useTheme() { return useContext(ThemeContext); }

// ─── OPSTARTSCHERM ───────────────────────────────────────────
// Zelfde regel als het inline script in index.html; wijzig ze samen. Hier
// volgt light/dark het actuele thema (een salonpagina kan dat net hebben gezet).
function bootModeFor(pathname, theme) {
  const seg = bootSegOf(pathname);
  let session = false;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      if (/^sb-.+-auth-token$/.test(localStorage.key(i) || "")) { session = true; break; }
    }
  } catch { session = false; }
  const atelierPage = seg === "" || BOOT_ATELIER_SEG.test(seg);
  const appPage = BOOT_APP_SEG.test(seg);
  // Salonpagina: het thema van de salon gaat voor (salonBootTheme).
  const wanted = salonBootTheme(pathname) || theme;
  const mode = atelierPage || (appPage && !session) ? "atelier" : wanted === "light" ? "light" : "dark";
  return { mode };
}

// Vervangt het statische opstartscherm uit index.html (stijl staat daar) en
// toont hetzelfde bij elk laadmoment daarna. De vertragingen worden één keer
// per mount op de paginaklok gezet, zodat een wissel tussen twee exemplaren
// de animatie niet laat verspringen.
function AppSplash() {
  const { theme } = useTheme();
  const [now] = useState(() => (typeof performance !== "undefined" ? performance.now() : 0));
  const { mode } = bootModeFor(typeof window !== "undefined" ? window.location.pathname : "/", theme);
  return (
    <div className="vl-boot" data-mode={mode} aria-busy="true" aria-label="Vellu">
      <div className="vl-boot-mark" style={{ animationDelay: `${Math.round(150 - now)}ms` }}>vellu</div>
      <div className="vl-boot-bar"><span style={{ animationDelay: `${-Math.round(now % 1400)}ms` }} /></div>
    </div>
  );
}

// ─── UITNODIGINGSCODE ONTHOUDEN (alleen dit bezoek) ──────────
// "Powered by Vellu" onderaan elke boekingspagina linkt naar de homepage met
// de uitnodigingscode van die salon (?ref=CODE, 21-09-2026). De homepage is
// de verkooppagina; aanmelden gebeurt pas een paar klikken later op /owner,
// en onderweg raakt een queryparameter zoek. Daarom onthouden — maar alleen
// voor DIT bezoek in DIT tabblad (sessionStorage). Eerst was het 30 dagen op
// het apparaat; Faisal zag daardoor dagen later op vellu.cc/owner nog
// "Invited by TTNB Den Haag" terwijl hij gewoon het adres had ingetypt
// ("it still says invited by ttnb"). Wie later terugkomt zonder link is dus
// een gewone bezoeker. De oude 30-dagen-sleutel wordt opgeruimd.
const REF_KEY = "vellu_ref";
const REF_RE = /^[A-Za-z0-9]{4,16}$/;
function rememberRef(code) {
  const clean = String(code || "").trim().toUpperCase();
  try { localStorage.removeItem(REF_KEY); } catch { /* private mode */ }
  if (!REF_RE.test(clean)) return "";
  try { sessionStorage.setItem(REF_KEY, clean); } catch { /* private mode */ }
  return clean;
}
function storedRef() {
  try { localStorage.removeItem(REF_KEY); } catch { /* private mode */ }
  try {
    const code = sessionStorage.getItem(REF_KEY) || "";
    return REF_RE.test(code) ? code : "";
  } catch { return ""; }
}

// ─── REFERRAL-ACTIE ──────────────────────────────────────────
// Sinds 07-12-2026: de nieuwe salon krijgt haar 1e maand gratis als proef
// (REFERRAL_NEW_SALON_DAYS, de eerste betaling pas na een maand), de
// uitnodiger 14 dagen tegoed na hun eerste betaling. Tijdens een actie (rij in
// referral_promos, bijv. 21-09 t/m 05-10-2026: 30 dagen) krijgt de uitnodiger
// de actieduur, en de nieuwe salon die ook als die langer is dan een maand
// (referralNewSalonDays / referralReferrerDays hieronder). De server
// (redeem_referral_code) bepaalt de echte beloning; dit is alleen voor de
// teksten en de actiekaart. Eén keer ophalen per sessie, gedeeld via een
// module-cache. Geeft { days, endsAt, promo } — promo=false = geen actie.
// De cache verloopt met de actie zelf: een dashboard dat de nacht openblijft
// bleef anders na het einde "1 maand gratis" beloven terwijl de server al
// 14 dagen gaf. Op endsAt rendert de hook opnieuw en vraagt hij de actie
// opnieuw op (er kan direct een volgende actie lopen).
const REFERRAL_BASE_DAYS = 14;
let referralPromoCache = null;
const referralPromoEnded = (v) => !!(v && v.promo && v.endsAt && !(new Date(v.endsAt).getTime() > Date.now()));
const referralPromoResolved = () => (referralPromoCache && typeof referralPromoCache.then !== "function") ? referralPromoCache : null;
const referralPromoBase = () => ({ days: REFERRAL_BASE_DAYS, endsAt: null, promo: false, loaded: true });
function useReferralPromo() {
  const [state, setState] = useState(() => {
    const v = referralPromoResolved();
    if (!v) return { days: REFERRAL_BASE_DAYS, endsAt: null, promo: false, loaded: false };
    return referralPromoEnded(v) ? referralPromoBase() : v;
  });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let off = false;
    if (referralPromoEnded(referralPromoResolved())) referralPromoCache = null;
    if (!referralPromoCache) {
      referralPromoCache = Promise.resolve(supabase.rpc("active_referral_promo"))
        .then(({ data }) => {
          const row = Array.isArray(data) ? data[0] : data;
          const ok = row && Number(row.reward_days) > 0 && new Date(row.ends_at).getTime() > Date.now();
          referralPromoCache = ok
            ? { days: Number(row.reward_days), endsAt: row.ends_at, promo: true, loaded: true }
            : { days: REFERRAL_BASE_DAYS, endsAt: null, promo: false, loaded: true };
          return referralPromoCache;
        })
        .catch(() => { referralPromoCache = { days: REFERRAL_BASE_DAYS, endsAt: null, promo: false, loaded: true }; return referralPromoCache; });
    }
    Promise.resolve(referralPromoCache).then((v) => { if (!off) setState(referralPromoEnded(v) ? referralPromoBase() : v); });
    return () => { off = true; };
  }, [tick]);
  // Wekker op het einde van de actie (setTimeout kan hooguit ~24,8 dagen;
  // gaat hij eerder af, dan plant de volgende ronde hem opnieuw).
  useEffect(() => {
    if (!state.promo || !state.endsAt) return;
    const ms = new Date(state.endsAt).getTime() - Date.now();
    if (!Number.isFinite(ms)) return;
    const id = setTimeout(() => {
      setState((s) => (referralPromoEnded(s) ? referralPromoBase() : s));
      setTick((n) => n + 1);
    }, Math.min(Math.max(0, ms) + 1000, 2147483000));
    return () => clearTimeout(id);
  }, [state.promo, state.endsAt, tick]);
  return state;
}
// "1 maand" / "2 weken" / "10 dagen" in de taal van het scherm.
function rewardLabel(days, lang) {
  const d = Number(days) || REFERRAL_BASE_DAYS;
  const L = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  if (d % 30 === 0) { const n = d / 30; return L(n === 1 ? "1 maand" : `${n} maanden`, n === 1 ? "1 month" : `${n} months`, n === 1 ? "1 mes" : `${n} meses`); }
  if (d % 7 === 0) { const n = d / 7; return L(n === 1 ? "1 week" : `${n} weken`, n === 1 ? "1 week" : `${n} weeks`, n === 1 ? "1 semana" : `${n} semanas`); }
  return L(`${d} dagen`, `${d} days`, `${d} días`);
}
// Wat krijgt wie? Zelfde regels als redeem_referral_code (07-12-2026): de
// nieuwe salon minstens een maand proef, de uitnodiger 14 dagen of de actieduur.
// `promo` = livePromo/useReferralPromo-resultaat ({ promo, days }).
const REFERRAL_NEW_SALON_DAYS = 30;
// Tot 90 dagen: zelfde grens als redeem_referral_code, de CHECK op
// referral_redemptions.new_salon_trial_days en start-trial.
const referralNewSalonDays = (promo) => (promo && promo.promo ? Math.min(90, Math.max(REFERRAL_NEW_SALON_DAYS, Number(promo.days) || 0)) : REFERRAL_NEW_SALON_DAYS);
const referralReferrerDays = (promo) => (promo && promo.promo && Number(promo.days) > 0 ? Number(promo.days) : REFERRAL_BASE_DAYS);
// "hun 1e maand" bij de vaste maand, anders de duur ("6 weken").
const newSalonRewardLabel = (days, lang) => (Number(days) === REFERRAL_NEW_SALON_DAYS
  ? (lang === "nl" ? "hun 1e maand" : lang === "es" ? "su primer mes" : "their 1st month")
  : rewardLabel(days, lang));
// "5 oktober" — einddatum van de actie in Nederlandse tijd.
function promoEndLabel(endsAt, lang) {
  try { return new Date(endsAt).toLocaleDateString(dateLocale(lang), { day: "numeric", month: "long", timeZone: "Europe/Amsterdam" }); }
  catch { return ""; }
}

// ─── LOADING SKELETON ────────────────────────────────────────
function Skeleton({ width = "100%", height = 16, radius = 8, style = {} }) {
  const { colors: c } = useTheme();
  return (
    <div style={{ width, height, borderRadius: radius, background: c.bgCardHover, animation: "pulse 1.5s ease-in-out infinite", ...style }} />
  );
}

function DashboardSkeleton() {
  const { colors: c } = useTheme();
  return (
    <div style={{ padding: "32px 40px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 10, marginBottom: 22 }}>
        {[0,1,2,3].map(i => (
          <div key={i} className="stat-card">
            <Skeleton width={80} height={10} style={{ marginBottom: 12 }} />
            <Skeleton width={60} height={28} style={{ marginBottom: 6 }} />
            <Skeleton width={50} height={10} />
          </div>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 8, marginBottom: 22 }}>
        {[0,1,2,3].map(i => <Skeleton key={i} height={42} radius={100} />)}
      </div>
      <Skeleton width={120} height={10} style={{ marginBottom: 14 }} />
      {[0,1,2].map(i => <Skeleton key={i} height={90} radius={20} style={{ marginBottom: 10 }} />)}
    </div>
  );
}

// ─── TOAST SYSTEM ────────────────────────────────────────────
let _toastId = 0;
function useToast() {
  const [toasts, setToasts] = useState([]);
  const show = (message, type = "success") => {
    // Monotonic counter — Date.now() collides when two toasts fire in the same
    // millisecond (filter-by-id then wipes the wrong one).
    const id = ++_toastId;
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 3000);
  };
  return { toasts, show };
}

// Kleuren uit het thema (c.success / c.danger): de vaste lichtgroen/lichtrood
// tekst van het donkere thema was op het lichte thema bijna onleesbaar
// (≈1,3:1). Nu draagt het icoon, de rand en de tint de kleur van de melding en
// staat de tekst zelf in c.text (ook het groen van het lichte thema haalt als
// tekst geen 4,5:1). De tint ligt op een DICHTE themaondergrond (c.bg), anders
// schemert de pagina erdoorheen. De role=status-container blijft altijd
// gemonteerd (ook leeg), zodat schermlezers de eerste melding ook echt
// voorlezen. Bovenaan rekening houden met de statusbalk van de iPhone-app
// (viewport-fit=cover); op een smal scherm nooit breder dan het scherm.
function ToastContainer({ toasts }) {
  const { colors: c } = useTheme();
  return (
    <div role="status" aria-live="polite" style={{ position: "fixed", top: "calc(env(safe-area-inset-top, 0px) + 12px)", right: 16, left: "auto", maxWidth: "calc(100vw - 32px)", zIndex: 9999, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 8, pointerEvents: "none" }}>
      {toasts.map(t => {
        const tone = t.type === "success" ? c.success : t.type === "error" ? c.danger : null;
        return (
          <div key={t.id} style={{
            padding: "12px 18px", borderRadius: 14, fontSize: 13, fontWeight: 500,
            fontFamily: "var(--body-font, 'Jost', sans-serif)", animation: "fadeUp 0.3s ease",
            display: "flex", alignItems: "center", gap: 8, maxWidth: "100%", boxSizing: "border-box",
            overflowWrap: "anywhere", pointerEvents: "auto",
            background: tone ? `linear-gradient(${tone}1f, ${tone}1f), ${c.bg}` : c.bg,
            color: c.text,
            border: `1px solid ${tone ? `${tone}59` : c.border}`,
            boxShadow: "0 4px 20px rgba(0,0,0,0.3)"
          }}>
            {tone && <span style={{ display: "inline-flex", flexShrink: 0, color: tone }}><NavIcon name={t.type === "success" ? "check" : "xmark"} size={15} color="currentColor" /></span>}
            <span>{t.message}</span>
          </div>
        );
      })}
    </div>
  );
}

// ─── CONFIRM MODAL ───────────────────────────────────────────
function useConfirm() {
  const [state, setState] = useState(null); // { message, resolve, tone?, confirmText?, cancelText? }
  // Tweede argument is optioneel en backward-compatibel: zonder opts blijft het
  // gedrag exact zoals vroeger (rode knop met t.delete). tone "primary" is voor
  // niet-destructieve vragen (regiowissel e.d.) zodat er geen "Verwijderen" staat.
  // cancelText geeft de terug-knop een eigen tekst ("Terug"), voor vragen waarin
  // "Annuleren" zelf de actie is (afspraak annuleren).
  // opts.check (03-12-2026, late annulering): { label, checked } toont een
  // vinkje onder de vraag. De modal schrijft de keuze terug in hetzelfde object,
  // dus de aanroeper leest opts.check.checked na een "ja".
  const confirm = (message, opts = {}) => new Promise((resolve) => setState({ message, resolve, tone: opts.tone || "danger", confirmText: opts.confirmText, cancelText: opts.cancelText, check: opts.check || null }));
  const handleYes = () => { state?.resolve(true); setState(null); };
  const handleNo = () => { state?.resolve(false); setState(null); };
  return { confirmState: state, confirm, handleYes, handleNo };
}

// ring: de bevestigknop krijgt de Opslaan-ring net als .btn-primary op
// dezelfde pagina: salon-app (Layout appRing) en sinds 11-12-2026 ook het
// abonnementskeuzescherm (Atelier-huid).
function ConfirmModal({ state, onYes, onNo, lang, ring = false }) {
  const { colors: c } = useTheme();
  const trapRef = useRef(null);
  const t = T[lang];
  // Het vinkje leest rechtstreeks uit state.check; tick laat de modal opnieuw tekenen.
  const [, setTick] = useState(0);
  useFocusTrap(trapRef, !!state);
  if (!state) return null;
  // Standaard (en bij oude aanroepen zonder opts) blijft dit de rode verwijder-knop;
  // "primary" krijgt een neutrale themaknop omdat "Verwijderen" daar misleidend is.
  const isDanger = (state.tone || "danger") === "danger";
  const confirmLabel = state.confirmText || (isDanger
    ? t.delete
    : (lang === "nl" ? "Doorgaan" : lang === "es" ? "Continuar" : "Continue"));
  return (
    <div role="dialog" aria-modal="true" aria-label={t.confirmation} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", backdropFilter: "blur(6px)", zIndex: 10000, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }} onClick={onNo} onKeyDown={e => e.key === "Escape" && onNo()}>
      <div ref={trapRef} style={{ background: c.bg, border: "1px solid " + c.border, borderRadius: 20, padding: "28px 24px", maxWidth: 340, width: "100%", textAlign: "center", animation: "scaleIn 0.2s ease" }} onClick={e => e.stopPropagation()}>
        <div style={{ fontSize: 14, fontWeight: 500, color: c.text, marginBottom: 20, lineHeight: 1.5, fontFamily: "var(--body-font, 'Jost', sans-serif)" }}>{state.message}</div>
        {state.check && (
          <label data-confirm-check style={{ display: "flex", gap: 10, alignItems: "flex-start", textAlign: "left", margin: "-6px 0 20px", padding: "10px 12px", border: "1px solid " + c.border, borderRadius: 8, cursor: "pointer", fontSize: 13, lineHeight: 1.45, color: c.textSub, fontFamily: "var(--body-font, 'Jost', sans-serif)" }}>
            <input type="checkbox" checked={!!state.check.checked} onChange={e => { state.check.checked = e.target.checked; setTick(n => n + 1); }} style={{ marginTop: 2, width: 16, height: 16, flexShrink: 0, accentColor: c.text }} />
            <span>{state.check.label}</span>
          </label>
        )}
        <div style={{ display: "flex", gap: 10 }}>
          <button onClick={onNo} style={{ flex: 1, padding: "12px", borderRadius: 12, border: "1px solid " + c.border, background: "transparent", color: c.textSub, fontSize: 13, fontWeight: 500, cursor: "pointer", fontFamily: "var(--body-font, 'Jost', sans-serif)" }}>
            {state.cancelText || t.cancel}
          </button>
          <button onClick={onYes} style={{ flex: 1, padding: "12px", borderRadius: 12, border: "none", background: isDanger ? "#f87171" : c.text, color: isDanger ? "#fff" : c.bg, boxShadow: ring ? selRing(isDanger ? "#f87171" : c.text, c.bg, false) : "none", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "var(--body-font, 'Jost', sans-serif)" }}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── FOCUS TRAP HOOK ────────────────────────────────────────
function useFocusTrap(ref, isActive) {
  useEffect(() => {
    if (!isActive || !ref.current) return;
    const el = ref.current;
    const focusable = el.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const prevFocus = document.activeElement;
    if (first) first.focus();
    const handler = (e) => {
      if (e.key !== "Tab") return;
      if (e.shiftKey) { if (document.activeElement === first) { e.preventDefault(); last?.focus(); } }
      else { if (document.activeElement === last) { e.preventDefault(); first?.focus(); } }
    };
    el.addEventListener("keydown", handler);
    return () => { el.removeEventListener("keydown", handler); prevFocus?.focus(); };
  }, [isActive, ref]);
}

// ─── SEO HELPER ─────────────────────────────────────────────
function useSEO({ title, description, ogImage, url }) {
  useEffect(() => {
    if (title) document.title = title;
    const setMeta = (property, content) => {
      if (!content) return;
      let el = document.querySelector(`meta[property="${property}"]`) || document.querySelector(`meta[name="${property}"]`);
      if (el) { el.setAttribute("content", content); }
      else { el = document.createElement("meta"); el.setAttribute(property.startsWith("og:") || property.startsWith("twitter:") ? "property" : "name", property); el.setAttribute("content", content); document.head.appendChild(el); }
    };
    if (description) { setMeta("description", description); setMeta("og:description", description); setMeta("twitter:description", description); }
    if (title) { setMeta("og:title", title); setMeta("twitter:title", title); }
    if (ogImage) { setMeta("og:image", ogImage); setMeta("twitter:image", ogImage); }
    if (url) { setMeta("og:url", url); }
    // Canonical volgt de pagina. index.html zette hem vast op de homepage,
    // en daarmee verklaarde elke salon- en juridische pagina zichzelf een
    // kopie van de homepage (Google vouwde ze daarin op). Sinds 11-11-2026
    // staat er in index.html geen canonical meer; deze hook maakt hem aan.
    // Altijd met www (https://www.vellu.cc/...): vellu.cc verwijst daarheen.
    // Bij het verlaten van de pagina gaat de vorige waarde terug.
    let canon = null;
    let prevCanon = null;
    let createdCanon = false;
    if (url && /^https:\/\//.test(url)) {
      canon = document.querySelector('link[rel="canonical"]');
      if (canon) prevCanon = canon.getAttribute("href");
      else { canon = document.createElement("link"); canon.setAttribute("rel", "canonical"); document.head.appendChild(canon); createdCanon = true; }
      canon.setAttribute("href", url);
    }
    return () => {
      document.title = "Vellu - Beauty Booking Platform | 0% Commissie";
      if (canon) {
        if (createdCanon) canon.remove();
        else if (prevCanon != null) canon.setAttribute("href", prevCanon);
      }
    };
  }, [title, description, ogImage, url]);
}

// ─── WEB PUSH ─────────────────────────────────────────────────
// Publieke VAPID-sleutel (P-256, base64url). Hoort publiek te zijn: de browser
// gebruikt hem alleen om het push-abonnement aan onze server te binden. De
// privésleutel staat als Supabase-secret VAPID_KEYS_JWK (edge function
// send-push-notification); back-up buiten de repo. Nieuwe sleutel = alle
// bestaande abonnementen ongeldig, dus niet zomaar vervangen.
const VAPID_PUBLIC_KEY = "BCeiyrqKda2DOs06mTkRNehQtW9xOvon8eP6L-AAKr_SZz800Jfh29VTqWXthFap4IvI5ks8_U7-2JJ-x_BrH1k";

// ─── SHARED IMAGE COMPRESSION ────────────────────────────────
// Elke upload naar Storage gaat hierdoorheen. Tot 2026-08-22 bleef alles onder
// 1 MB ongemoeid en gingen logo, cover en teamfoto's er helemaal omheen. Gevolg:
// een logo van 1,5 MB op élke weergave van de boekingspagina, servicefoto's van
// 400-550 kB in tegels van 300 px, ~6 MB per paginaweergave — en een
// overschreden egress-quotum bij Supabase. Nu: altijd schalen naar maxDim en
// opnieuw coderen, tenzij het bestand al klein genoeg is (≤ COMPRESS_SKIP_BYTES
// én binnen maxDim). Een PNG blijft alleen PNG als er écht transparantie in zit
// (logo's); anders wordt het JPEG, voor foto's 5-10× kleiner. De aanroeper
// bepaalt maxDim naar gebruik: logo/teamfoto 512, product 800, servicefoto
// 1400, cover 1600.
const COMPRESS_SKIP_BYTES = 150 * 1024;

async function compressImage(file, maxDim = 1600, { quality = 0.8 } = {}) {
  if (!file || !file.type?.startsWith("image/")) return file;
  try {
    // EXIF-rotatie toepassen vóór het tekenen, anders komt een telefoonfoto
    // soms gedraaid terug; een browser die de optie niet kent negeert hem.
    const img = await createImageBitmap(file, { imageOrientation: "from-image" });
    const fits = img.width <= maxDim && img.height <= maxDim;
    if (fits && file.size <= COMPRESS_SKIP_BYTES) { img.close?.(); return file; }
    const scale = Math.min(maxDim / img.width, maxDim / img.height, 1);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    img.close?.();
    const keepPng = file.type === "image/png" && canvasHasAlpha(ctx, canvas.width, canvas.height);
    const mime = keepPng ? "image/png" : "image/jpeg";
    const blob = await new Promise(r => canvas.toBlob(r, mime, keepPng ? undefined : quality));
    if (!blob) return file;
    // Paste het al en valt de hercodering groter uit, dan is het origineel beter.
    if (fits && blob.size >= file.size) return file;
    const base = file.name.replace(/\.[^.]+$/, "") || "image";
    return new File([blob], base + (keepPng ? ".png" : ".jpg"), { type: mime });
  } catch (e) {
    return file; // fallback to original
  }
}

// Melding bij een mislukte upload naar Storage. Sinds 05-10-2026 nemen de
// buckets business-images en service-photos alleen foto's aan (jpeg, png, webp,
// avif, gif, heic, heif) tot 10 MB. Een SVG-logo, of een HEIC zonder bestandstype
// (Chrome op Windows), krijgt dan 415; "Er ging iets mis" zei niet wat wél kan.
function uploadErrorText(lang, error) {
  const code = String(error?.statusCode ?? error?.status ?? "");
  const msg = String(error?.message || "").toLowerCase();
  const pick = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  if (code === "415" || msg.includes("mime type")) {
    return pick("Dit bestandstype kan niet. Kies een foto als JPG of PNG.", "This file type is not supported. Choose a JPG or PNG photo.", "Este tipo de archivo no es compatible. Elige una foto en JPG o PNG.");
  }
  if (code === "413" || msg.includes("maximum allowed size") || msg.includes("too large")) {
    return pick("Deze foto is te groot (maximaal 10 MB).", "This photo is too large (10 MB at most).", "Esta foto es demasiado grande (máximo 10 MB).");
  }
  return pick("Uploaden mislukt. Probeer het opnieuw.", "Upload failed. Please try again.", "No se pudo subir. Inténtalo de nuevo.");
}

// Steekproef op het alpha-kanaal (elke ~7e pixel): alleen een PNG met échte
// transparantie verdient het om PNG te blijven — een JPEG zou de doorzichtige
// achtergrond zwart maken. Bij twijfel (getImageData faalt) niets kapotmaken.
function canvasHasAlpha(ctx, w, h) {
  try {
    const d = ctx.getImageData(0, 0, w, h).data;
    for (let i = 3; i < d.length; i += 4 * 7) if (d[i] < 250) return true;
  } catch { return true; }
  return false;
}

// ─── EMAIL HELPER ─────────────────────────────────────────────
async function sendEmails(type, booking) {
  try {
    const { data, error } = await supabase.functions.invoke("send-emails", {
      body: { type, booking }
    });
    if (error) {
      console.error("Email error:", error);
      // Mailplafond per salon bereikt (send-emails 429 mail_limit, sinds
      // 12-11-2026): OwnerApp en StaffApp tonen dan één melding. Een losse
      // aanroeper hoeft daar niets voor te doen.
      try {
        if (error.context?.status === 429 && typeof window !== "undefined") window.dispatchEvent(new CustomEvent("vellu:mail-limit"));
      } catch { /* melding is bijzaak */ }
      return { success: false, error };
    }
    return { success: true, data };
  } catch (e) {
    console.error("Email error:", e);
    return { success: false, error: e };
  }
}
// Foutcode uit het antwoord van send-emails ({error:"already_sent"} enz.).
// error.context is de ruwe Response; clone() zodat een tweede lezer niet faalt.
export const emailErrorCodeOf = async (res) => {
  const ctx = res?.error?.context;
  if (!ctx || typeof ctx.json !== "function") return "";
  try { const body = await (typeof ctx.clone === "function" ? ctx.clone() : ctx).json(); return String(body?.error || ""); }
  catch { return ""; }
};

// Tijdzone per land — één op één de tabel uit de edge-functies
// (book-appointment, send-reminders), zodat frontend en server nooit uit elkaar
// lopen. Via Intl en niet met een vaste offset-tabel, want Amsterdam wisselt
// tussen +1 en +2 en die grens ligt elk jaar ergens anders; de Caribische
// eilanden (AW/CW/BQ/SX) staan het hele jaar op UTC-4.
const TZ_BY_COUNTRY = {
  NL: "Europe/Amsterdam",
  BE: "Europe/Brussels",
  GB: "Europe/London",
  AW: "America/Curacao",
  CW: "America/Curacao",
  BQ: "America/Curacao",
  SX: "America/Curacao",
  // VS zonder eigen keuze: Eastern (de meeste inwoners). Een Amerikaanse salon
  // kiest zelf (profiles.timezone, zie US_TIMEZONES).
  US: "America/New_York",
};
// Landen met meer dan één tijdzone: de salon kiest er zelf een
// (profiles.timezone, 15-11-2026). Zelfde lijst als de check-constraint
// profiles_timezone_check en SALON_TZS in de edge-functies; samen wijzigen.
// Arizona apart: geen zomertijd (behalve het Navajo-gebied).
const US_TIMEZONES = [
  { id: "America/New_York",    nl: "Eastern (New York, Miami, Atlanta)",      en: "Eastern (New York, Miami, Atlanta)",      es: "Este (Nueva York, Miami, Atlanta)" },
  { id: "America/Chicago",     nl: "Central (Chicago, Houston, Dallas)",      en: "Central (Chicago, Houston, Dallas)",      es: "Centro (Chicago, Houston, Dallas)" },
  { id: "America/Denver",      nl: "Mountain (Denver, Salt Lake City)",       en: "Mountain (Denver, Salt Lake City)",       es: "Montaña (Denver, Salt Lake City)" },
  { id: "America/Phoenix",     nl: "Arizona (Phoenix, geen zomertijd)",       en: "Arizona (Phoenix, no daylight saving)",   es: "Arizona (Phoenix, sin horario de verano)" },
  { id: "America/Los_Angeles", nl: "Pacific (Los Angeles, Seattle, Las Vegas)", en: "Pacific (Los Angeles, Seattle, Las Vegas)", es: "Pacífico (Los Ángeles, Seattle, Las Vegas)" },
  { id: "America/Anchorage",   nl: "Alaska (Anchorage)",                      en: "Alaska (Anchorage)",                      es: "Alaska (Anchorage)" },
  { id: "Pacific/Honolulu",    nl: "Hawaï (Honolulu)",                        en: "Hawaii (Honolulu)",                       es: "Hawái (Honolulu)" },
];
const TIMEZONES_BY_COUNTRY = { US: US_TIMEZONES };
// De zone van een salon. Geef de salonrij mee (tzFor(salonData)) of
// land + zone los (tzFor("US", "America/Chicago")). Een eigen zone telt alleen
// als die bij het land hoort: verhuist een salon van de VS naar Nederland, dan
// wint de landregel en niet de oude Amerikaanse zone. Onbekend of ontbrekend
// land valt terug op Amsterdam, net als tzFor() in de edge-functies: de meeste
// salons staan in Nederland.
const tzFor = (code, tz) => {
  if (code && typeof code === "object") { tz = code.timezone; code = code.country_code; }
  const own = tz && (TIMEZONES_BY_COUNTRY[code || ""] || []).some((z) => z.id === tz) ? tz : null;
  return own || TZ_BY_COUNTRY[code || ""] || "Europe/Amsterdam";
};
// Welke zone uit US_TIMEZONES past bij de klok van dit apparaat? Om de keuze
// bij het aanmelden alvast in te vullen. Vergelijkt de afwijking van UTC in
// januari en juli, zodat ook "America/Detroit" of
// "America/Indiana/Indianapolis" Eastern wordt. Geen match (bijv. een eigenaar
// die vanuit Nederland aanmeldt): "", dan kiest ze zelf.
function guessUsTimezone() {
  try {
    const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!own) return "";
    if (US_TIMEZONES.some((z) => z.id === own)) return own;
    const y = new Date().getUTCFullYear();
    const at = [new Date(Date.UTC(y, 0, 15, 12)), new Date(Date.UTC(y, 6, 15, 12))];
    const sig = (tz) => at.map((d) => tzOffsetMs(d, tz)).join("/");
    const mine = sig(own);
    const hit = US_TIMEZONES.find((z) => sig(z.id) === mine);
    return hit ? hit.id : "";
  } catch { return ""; }
}

// Hoeveel de opgegeven zone op dát moment van UTC afwijkt, in ms. We laten Intl
// de datum in de doelzone formatteren en lezen het verschil met de UTC-waarde
// terug; zo hoeven we zomertijd nergens zelf te berekenen.
function tzOffsetMs(at, tz) {
  try {
    const p = {};
    for (const part of new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(at)) p[part.type] = part.value;
    const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
    return asUtc - at.getTime();
  } catch { return 0; } // onbekende zone: liever de oude UTC-aanname dan crashen
}

// "2026-08-18" + "14:30" in zone tz → het echte UTC-moment. Null bij onleesbare
// invoer, zodat de caller de knop kan weglaten in plaats van een Invalid Date
// door te geven aan toISOString() (dat gooit).
// Twee rondes (R-09, zomertijdcontrole 05-10): de afwijking wordt eerst op het
// "naïeve" moment gemeten en daarna nog eens op de eerste schatting. Met één
// ronde lag 01:00-02:00 op de wisselnacht (25-10, eind maart) een uur verkeerd,
// omdat het naïeve moment al ná de wissel valt terwijl de echte tijd ervóór
// ligt. Overdag geven beide rondes hetzelfde; de Caribische zones wisselen niet.
function localToUtc(dateStr, timeStr, tz) {
  const naive = new Date(`${dateStr}T${timeStr}:00Z`);
  if (isNaN(naive.getTime())) return null;
  const guess = new Date(naive.getTime() - tzOffsetMs(naive, tz));
  return new Date(naive.getTime() - tzOffsetMs(guess, tz));
}

// Create a cancellation token for a manually-booked appointment so the
// client's confirmation email carries the same cancel button a self-booked
// client gets (book-appointment creates these server-side; dashboard bookings
// insert directly, allowed by the owner/staff RLS policy on the table).
// Same shape as the edge function: 64-char hex token, dat verloopt op het
// STARTMOMENT van de afspraak zelf.
//
// WAAROM niet meer 24 uur ervoor: die vaste marge was een tweede, onzichtbare
// annuleertermijn bovenop de cancel_deadline_hours van de salon, en erger nog:
// bij een afspraak binnen 24 uur lag de vervaldatum al in het verleden, dus gaf
// deze functie null terug en kreeg de klant een bevestigingsmail ZONDER
// annuleerknop. Juist bij een afspraak van morgen wil je die knop. De termijn
// hoort op één plek te wonen — cancel-appointment toetst cancel_deadline_hours
// al — dus geven we nu altijd een token uit, net als book-appointment.
//
// TIJDZONE: het startmoment hoort in de tijdzone van de SALON gelezen te
// worden, niet in die van de browser. `${date}T${time}:00` zonder achtervoegsel
// leest de browser namelijk als LOKALE tijd, en dat klopt alleen zolang de
// eigenaar fysiek in haar eigen tijdzone zit. Klopt ze vanuit Nederland een
// afspraak in voor een Bonaire-salon (of zit ze op reis), dan zat de
// vervaldatum er tot vier uur naast. We rekenen daarom precies zoals
// supabase/functions/book-appointment/index.ts: tzFor(country_code) +
// localToUtc(), zodat client en server hetzelfde moment uitrekenen.
//
// Retourneert de cancel-URL, of null als de datum/tijd onleesbaar is of de
// insert faalt — dan is er domweg geen geldige link en laat de caller de knop
// weg (een dode link is erger dan geen knop).
// Vierde argument: de salonrij (land + eigen tijdzone) of alleen de landcode.
async function createCancellationToken(appointmentId, date, time, salon) {
  try {
    const expiresAt = localToUtc(date, time, tzFor(salon));
    if (!expiresAt) { console.error("cancellation token: ongeldige datum/tijd", date, time); return null; }
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    const token = Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
    const { error } = await supabase.from("cancellation_tokens").insert({
      appointment_id: appointmentId,
      token,
      expires_at: expiresAt.toISOString(),
    });
    if (error) { console.error("cancellation token insert failed:", error); return null; }
    return `https://vellu.cc/cancel/${token}`;
  } catch (e) {
    console.error("cancellation token error:", e);
    return null;
  }
}

// SMS counterpart to sendEmails. The edge function silently no-ops when the
// salon is not on the Professional plan or the client has no phone number,
// so callers can safely fire this alongside sendEmails without duplicating
// the gate logic here. Errors are logged and swallowed — a failed SMS never
// blocks the flow, because the email path is already covering the essential
// notification. + Afspraak (OwnerApp) waits at most 4 s for the answer, only
// to say on the success screen whether the client got it (data.sent === true).
async function sendSMS(type, booking) {
  try {
    const { data, error } = await supabase.functions.invoke("send-sms", {
      body: { type, booking }
    });
    if (error) {
      console.error("SMS error:", error);
      return { success: false, error };
    }
    return { success: true, data };
  } catch (e) {
    console.error("SMS error:", e);
    return { success: false, error: e };
  }
}

// Regel onder "Afspraak toegevoegd!" (+ Afspraak in de eigenaar- en
// medewerkers-app): wat de klant werkelijk kreeg. Er stond altijd "Bevestiging
// verstuurd", ook zonder e-mailadres of met het vinkje "klant informeren" uit
// (16-12-2026). `conf.status`: "sent" (to = adres en/of nummer dat hem kreeg),
// "off" (uitgevinkt), "no_contact" (geen e-mailadres en geen sms verstuurd) of
// "failed" (versturen mislukt).
function confirmStatusLine(lang, conf) {
  const L = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  const st = conf?.status;
  if (st === "sent") {
    const to = (conf.to || []).filter(Boolean);
    const lijst = to.length > 1 ? `${to.slice(0, -1).join(", ")} ${L("en", "and", "y")} ${to[to.length - 1]}` : to[0] || "";
    return lijst ? L(`Bevestiging verstuurd naar ${lijst}.`, `Confirmation sent to ${lijst}.`, `Confirmación enviada a ${lijst}.`)
      : L("Bevestiging verstuurd.", "Confirmation sent.", "Confirmación enviada.");
  }
  if (st === "off") return L("Er is geen bevestiging naar de klant gestuurd.", "No confirmation was sent to the client.", "No se envió ninguna confirmación al cliente.");
  if (st === "no_contact") return L("Geen bevestiging verstuurd: deze klant heeft geen e-mailadres.", "No confirmation sent: this client has no email address.", "No se envió confirmación: este cliente no tiene correo electrónico.");
  if (st === "failed") return L("De bevestiging kon niet worden verstuurd.", "The confirmation couldn't be sent.", "No se pudo enviar la confirmación.");
  return "";
}

const ACCENT = "#c9a96e";

// ─── GOOGLE CALENDAR HELPER ──────────────────────────────────
// `tz` (optioneel, bijv. tzFor(country_code)): de tijd is de wandklok van de
// SALON. Dan nemen we de cijfers letterlijk over uit date/time (geen Date-parse
// in de zone van het apparaat) en zeggen we Google met &ctz= in welke zone ze
// staan. Een bezoeker in NL die een Bonaire-salon om 14:00 boekt kreeg anders
// een afspraak om 08:00 Bonaire-tijd in zijn agenda. Zonder tz: als vroeger
// (zwevende tijd in de zone van het apparaat).
function getGoogleCalUrl({ title, date, time, duration, description, location, tz }) {
  const pad = (n) => String(n).padStart(2, "0");
  let dates;
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ""));
  const tm = /^(\d{1,2}):(\d{2})/.exec(String(time || ""));
  if (tz && dm && tm) {
    // Rekenen op een "naïeve" UTC-klok: alleen de wandklokcijfers, geen zone.
    const s = new Date(Date.UTC(+dm[1], +dm[2] - 1, +dm[3], +tm[1], +tm[2], 0));
    const e = new Date(s.getTime() + (duration || 60) * 60000);
    const fmtNaive = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00`;
    dates = `${fmtNaive(s)}/${fmtNaive(e)}&ctz=${encodeURIComponent(tz)}`;
  } else {
    const start = new Date(date + "T" + time + ":00");
    const end = new Date(start.getTime() + (duration || 60) * 60000);
    const fmtCal = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    dates = `${fmtCal(start)}/${fmtCal(end)}`;
  }
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${dates}&details=${encodeURIComponent(description || "")}&location=${encodeURIComponent(location || "")}`;
}

// ─── ALLE RIJEN OPHALEN ──────────────────────────────────────
// PostgREST geeft per verzoek hooguit 1000 rijen terug. Een salon die haar
// klantenbestand importeert zit daar snel boven (Tammy Taylor Bonaire: 1965),
// en dan zag ze stilletjes "1000 clients". build() moet elke keer een NIEUWE
// query teruggeven (inclusief een vaste .order, anders schuiven de pagina's).
// Geeft { data, error } terug zoals een gewone supabase-query.
export async function fetchAllRows(build, pageSize = 1000) {
  const out = [];
  for (let page = 0; page < 50; page++) {
    const { data, error } = await build().range(page * pageSize, page * pageSize + pageSize - 1);
    if (error) return { data: out.length ? out : null, error };
    out.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return { data: out, error: null };
}

// ─── TIKFOUTEN IN E-MAILADRESSEN (19-10-2026) ────────────────
// Een klant van Beauty_By_Eydy boekte met "…@gmail.vom": Resend gaf "Bounced"
// en ze kreeg geen enkele mail, ook geen bevestiging. emailTypoSuggestion geeft
// bij een waarschijnlijke tikfout in het domein het verbeterde adres terug
// (anders null); EmailTypoHint zet daaronder "Bedoelde je …?" met een tik om
// het over te nemen. Alleen een HINT, nooit blokkeren: een echt maar onbekend
// domein (eigen bedrijfsdomein) moet gewoon kunnen.
const EMAIL_DOMAINS = [
  "gmail.com", "googlemail.com", "hotmail.com", "hotmail.nl", "hotmail.be", "hotmail.co.uk", "hotmail.fr",
  "hotmail.de", "hotmail.es", "hotmail.it", "outlook.com", "outlook.be", "outlook.de", "outlook.es", "outlook.fr",
  "outlook.it", "live.com", "live.nl", "live.be", "live.de", "live.fr", "live.co.uk", "msn.com", "icloud.com",
  "me.com", "mac.com", "yahoo.com", "yahoo.nl", "yahoo.co.uk", "yahoo.de", "yahoo.fr", "yahoo.es", "ymail.com",
  "aol.com", "aol.nl", "aol.de", "mail.com", "gmx.com", "gmx.net", "gmx.de", "gmx.at", "gmx.ch", "web.de", "t-online.de",
  "proton.me", "protonmail.com", "ziggo.nl", "kpnmail.nl", "kpnplanet.nl", "planet.nl", "home.nl",
  "xs4all.nl", "upcmail.nl", "chello.nl", "casema.nl", "quicknet.nl", "telfort.nl", "hetnet.nl",
  "online.nl", "tele2.nl", "zeelandnet.nl", "caiway.nl", "solcon.nl", "telenet.be", "skynet.be", "setarnet.aw",
];
const EMAIL_DOMAIN_SET = new Set(EMAIL_DOMAINS);
// Echte landversies van grote providers (yahoo.be, hotmail.pt, gmx.it,
// hotmail.co.za …) zijn geen tikfout, ook al staan ze niet in de lijst: die
// nooit naar een ander land "verbeteren" (reviewbevinding 19-10-2026).
const EMAIL_PROVIDER_REGIONAL = /^(hotmail|outlook|live|windowslive|yahoo|ymail|gmx|aol|msn)\.((co|com)\.)?(nl|be|de|fr|es|pt|it|at|ch|uk|ie|dk|no|se|fi|is|pl|cz|sk|hu|ro|bg|gr|tr|ru|ua|lt|lv|ee|lu|si|hr|rs|us|ca|mx|br|ar|cl|co|pe|ve|uy|ec|sr|aw|cw|jp|kr|cn|tw|hk|sg|my|th|id|ph|vn|in|pk|au|nz|za|eg|ma|ng|ke|il|ae|sa|qa)$/;
// Eindstukken die niet bestaan maar wel vaak getikt worden.
const EMAIL_TLD_FIX = { vom: "com", con: "com", cpm: "com", xom: "com", comm: "com", coom: "com", ocm: "com", cmo: "com", cim: "com", c0m: "com", nll: "nl", nlk: "nl" };
// Afstand met verwisselde buren als één fout (gmial ↔ gmail).
function emailEditDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}
export function emailTypoSuggestion(raw) {
  const s = String(raw || "").trim();
  const at = s.lastIndexOf("@");
  if (at < 1 || at === s.length - 1) return null;
  const local = s.slice(0, at);
  const typed = s.slice(at + 1).toLowerCase();
  // Komma i.p.v. punt ("gmail,com") telt als punt.
  if (!/^[a-z0-9.,-]+$/.test(typed)) return null;
  const domain = typed.replace(/,/g, ".").replace(/\.{2,}/g, ".").replace(/^\.+|\.+$/g, "");
  if (!domain.includes(".")) return null;
  if (EMAIL_DOMAIN_SET.has(domain)) return domain === typed ? null : `${local}@${domain}`;
  // Rommel achter een bekend domein geplakt ("gmail.comthert",
  // "gmail.commail.com"). Niet bij een extra punt-deel (gmail.com.au), en
  // alleen de lange namen: "me.company.nl" begint ook met "me.com".
  const glued = EMAIL_DOMAINS.find((k) => k.length >= 9 && domain.startsWith(k) && domain.length > k.length && domain[k.length] !== ".");
  if (glued) return `${local}@${glued}`;
  // Dichtstbijzijnde bekende provider: één fout, of twee bij lange namen
  // mét hetzelfde eindstuk. Twee providers even dichtbij (ail.com: aol of
  // mail?) = geen hint. Echte landversies overslaan, en providers met een
  // naam van 3 letters of minder (aol, msn, me, gmx, web): één letter verschil
  // raakt daar echte bedrijven (bol.com, msd.com, gm.com). Hun eindstuk-
  // tikfouten (aol.con) vangt EMAIL_TLD_FIX hieronder nog wel.
  if (!EMAIL_PROVIDER_REGIONAL.test(domain)) {
    let best = null, bestD = Infinity, tie = false;
    for (const k of EMAIL_DOMAINS) {
      if (Math.abs(k.length - domain.length) > 2) continue;
      const dd = emailEditDistance(domain, k);
      if (dd < bestD) { bestD = dd; best = k; tie = false; } else if (dd === bestD) tie = true;
    }
    // Korte namen tellen mee voor "twijfel", maar worden nooit voorgesteld.
    const shortName = best && best.split(".")[0].length <= 3;
    const tTld = domain.split(".").pop(), bTld = best ? best.split(".").pop() : "";
    const sameTld = bTld === tTld || bTld.startsWith(tTld); // ".co" = afgekapte ".com"
    if (best && !tie && !shortName && (bestD <= 1 || (bestD === 2 && best.length >= 10 && sameTld))) return `${local}@${best}`;
  }
  const parts = domain.split(".");
  const fix = EMAIL_TLD_FIX[parts[parts.length - 1]];
  if (fix && parts.length > 1) return `${local}@${parts.slice(0, -1).join(".")}.${fix}`;
  return domain === typed ? null : `${local}@${domain}`;
}
// Pas een poos na het laatste toetsaanslag tonen, anders flitst er bij
// "gmail.co" al "Bedoelde je gmail.com?" terwijl de m nog komt.
export function EmailTypoHint({ value, onFix, lang = "nl", c, accent = ACCENT, style }) {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const id = setTimeout(() => setSettled(value), 700); return () => clearTimeout(id); }, [value]);
  const sug = settled === value ? emailTypoSuggestion(value) : null;
  if (!sug) return null;
  const L = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  return (
    <div role="status" data-email-typo style={{ fontSize: 12, lineHeight: 1.4, color: c?.textSub || "inherit", margin: "6px 0 2px", overflowWrap: "anywhere", ...style }}>
      {L("Bedoelde je ", "Did you mean ", "¿Quisiste decir ")}
      <button type="button" data-email-typo-fix onClick={() => onFix(sug)}
        style={{ background: "none", border: "none", padding: 0, margin: 0, font: "inherit", fontWeight: 600, color: accent, textDecoration: "underline", cursor: "pointer", overflowWrap: "anywhere", textAlign: "left" }}>{sug}</button>
      {L("?", "?", "?")}
    </div>
  );
}

// ─── WHATSAPP HELPER ─────────────────────────────────────────
// Telefoonnummer → cijfers zoals wa.me ze wil (landcode, geen + of 0).
// Zonder landcode is het land van de salon leidend: "06 12345678" bij een
// Nederlandse salon wordt 31612345678, "7951501" bij een Bonairiaanse
// 5997951501. Onbekend land: NL-aanname, zoals dit altijd al deed.
// Curaçao deelt +599 met Bonaire, maar daar hoort een vaste 9 achter: +599 9
// en dan 7 cijfers. Lokaal schrijft men alleen die 7 ("510 1234"), soms met de
// 9 ervoor ("9 510 1234"); allebei worden ze 59995101234. Zonder die 9 kwam
// het 7-cijferige nummer uit op 5995101234, en dat bestaat niet op WhatsApp.
// Caribische nummers hebben geen 0 vooraan. Een "06 12345678" (0 + 9 cijfers,
// het Nederlandse formaat) bij een salon op Bonaire, Curaçao, Aruba of Sint
// Maarten is dus een Nederlandse toerist of bewoner: +31, niet +599 6…
// Sint Maarten valt onder +1: een 10-cijferig "721 542 1234" krijgt de 1 ervoor
// (anders las wa.me het als +7).
// VS (15-11-2026): een lokaal nummer is 10 cijfers ("(305) 555-1234") en
// krijgt de 1 ervoor; met de 1 erbij (11 cijfers) blijft het zoals het is.
// Internationaal bellen gaat daar met 011 in plaats van 00.
const WA_COUNTRY_PREFIX = { NL: "31", BE: "32", BQ: "599", CW: "599", AW: "297", SX: "1721", ES: "34", DE: "49", GB: "44", SR: "597", US: "1" };
const WA_CARIBBEAN = new Set(["BQ", "CW", "AW", "SX"]);
export function waDigits(phone, countryCode) {
  let d = String(phone || "").replace(/[^0-9]/g, "");
  if (!d) return "";
  const country = String(countryCode || "NL").toUpperCase();
  const cc = WA_COUNTRY_PREFIX[country] || "31";
  if (d.startsWith("00")) return d.slice(2);
  if (country === "US") {
    if (d.startsWith("011") && d.length > 10) return d.slice(3);
    if (d.length === 10 && /^[2-9]/.test(d)) return "1" + d;
    if (d.length === 11 && d.startsWith("1")) return d;
  }
  if (d.startsWith("0") && WA_CARIBBEAN.has(country) && d.length === 10) return "31" + d.slice(1);
  if (d.startsWith("0")) return cc + d.slice(1);
  if (country === "SX" && d.length === 10 && d.startsWith("721")) return "1" + d;
  if (country === "CW") {
    if (d.length === 7) return "5999" + d;
    if (d.length === 8 && d.startsWith("9")) return "599" + d;
  }
  // Korte lokale nummers (Caribisch: 7 cijfers) hebben nog geen landcode.
  if (d.length <= 8 && !d.startsWith(cc)) return cc + d;
  return d;
}
function getWhatsAppUrl(phone, message, countryCode) {
  const clean = waDigits(phone, countryCode);
  return `https://wa.me/${clean}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
}

// Datum voor in een WhatsApp-tekst: "dinsdag 6 oktober" in de taal van het
// bericht. Alleen een kale ISO-datum (YYYY-MM-DD) wordt opgemaakt; een datum
// die de aanroeper al heeft opgemaakt gaat ongewijzigd door.
function waDateLabel(lang, date) {
  const s = String(date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return parseDate(s).toLocaleDateString(lang === "nl" ? "nl-NL" : lang === "es" ? "es-ES" : "en-US", { weekday: "long", day: "numeric", month: "long" });
}

function getWhatsAppBookingMsg(lang, { clientName, salonName, date, time, serviceName, price, countryCode }) {
  time = timeLabel(time, countryCode);
  if (lang === "nl") {
    return `Hoi ${clientName}! ✨\n\nJe afspraak bij ${salonName} is bevestigd:\n📅 ${date}\n🕐 ${time}\n💅 ${serviceName}\n💰 ${fmtMoney(price, countryCode)}\n\nTot dan! 🙏`;
  }
  if (lang === "es") {
    return `¡Hola ${clientName}! ✨\n\nTu cita en ${salonName} está confirmada:\n📅 ${date}\n🕐 ${time}\n💅 ${serviceName}\n💰 ${fmtMoney(price, countryCode)}\n\n¡Hasta entonces! 🙏`;
  }
  return `Hi ${clientName}! ✨\n\nYour appointment at ${salonName} is confirmed:\n📅 ${date}\n🕐 ${time}\n💅 ${serviceName}\n💰 ${fmtMoney(price, countryCode)}\n\nSee you then! 🙏`;
}

// Bericht van de KLANT aan de salon, voor de WhatsApp-knop op het scherm na het
// boeken. Die knop gebruikte tot 05-10-2026 de salontekst hierboven ("Hoi
// Firdaouss! Je afspraak bij TTNB is bevestigd") maar opent de chat náár het
// salonnummer: de klant stuurde de salon dus een bericht dat aan haarzelf
// gericht was, en bij TTNB leek het alsof zíj de bevestiging kregen in plaats
// van verstuurden. getWhatsAppBookingMsg blijft voor salon → klant (OwnerApp).
function getWhatsAppClientBookedMsg(lang, { clientName, salonName, date, time, serviceName, price, countryCode }) {
  time = timeLabel(time, countryCode);
  const lines = `📅 ${date}\n🕐 ${time}\n💅 ${serviceName}\n💰 ${fmtMoney(price, countryCode)}`;
  const who = String(clientName || "").trim();
  if (lang === "nl") return `Hoi ${salonName}! Ik heb zojuist online een afspraak geboekt:\n${lines}${who ? `\n\nGroetjes, ${who}` : ""}`;
  if (lang === "es") return `¡Hola ${salonName}! Acabo de reservar una cita en línea:\n${lines}${who ? `\n\nSaludos, ${who}` : ""}`;
  return `Hi ${salonName}! I just booked an appointment online:\n${lines}${who ? `\n\nBest, ${who}` : ""}`;
}

// bunq.me and PayPal.Me accept the amount as a path segment
// (bunq.me/name/48.50, paypal.me/name/48.50), so a salon's static link can
// still request the EXACT amount of each invoice. Unknown providers get the
// link untouched — the client types the amount, which the email/WhatsApp text
// states right next to it.
function getPaymentLinkWithAmount(link, price) {
  const clean = String(link || "").trim().replace(/\/+$/, "");
  if (!clean) return "";
  const amount = parseFloat(price || 0);
  if (!(amount > 0)) return clean;
  try {
    const u = new URL(clean);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    // Only append when the link is the bare profile (no amount segment yet).
    const segs = u.pathname.split("/").filter(Boolean);
    if ((host === "bunq.me" || host === "paypal.me") && segs.length === 1) {
      return `${clean}/${amount.toFixed(2)}`;
    }
    return clean;
  } catch {
    return clean;
  }
}

// Payment request — sent manually by the owner from an appointment. Includes
// the pay link when the salon has one, otherwise the IBAN transfer details.
// Drie momenten, elk met een eigen tekst. Tot 05-10-2026 kreeg alles de tekst
// van ná het bezoek ("Bedankt voor je bezoek… Het totaalbedrag is…"), ook een
// reservering die nog op haar vooruitbetaling wachtte:
//   kind "visit"     (standaard) na het bezoek: bedankt + totaalbedrag;
//   kind "prepay"    reservering die op de vooruitbetaling wacht
//                    (pending_payment): welke afspraak, welk bedrag;
//   kind "remainder" het verschil na een vooruitbetaling: `price` is wat er
//                    nog openstaat, `paid` wat er al binnen is, `visited` of
//                    de afspraak al is afgerond.
// `date` is de ISO-datum van de afspraak (alleen prepay/remainder).
function getWhatsAppPaymentMsg(lang, { clientName, salonName, price, paymentLink, iban, ibanHolder, countryCode, kind = "visit", date, time, paid, visited }) {
  time = timeLabel(time, countryCode);
  const firstName = (clientName || "").split(" ")[0] || clientName || "";
  const amount = fmtMoney(price, countryCode);
  const linkWithAmount = getPaymentLinkWithAmount(paymentLink, price);
  const payVia = linkWithAmount
    ? (lang === "nl" ? `Je kunt betalen via: ${linkWithAmount}` : lang === "es" ? `Puedes pagar aquí: ${linkWithAmount}` : `You can pay via: ${linkWithAmount}`)
    : (lang === "nl"
      ? `Je kunt het overmaken naar ${iban}${ibanHolder ? ` t.n.v. ${ibanHolder}` : ""}.`
      : lang === "es"
      ? `Puedes transferirlo a ${iban}${ibanHolder ? ` (a nombre de ${ibanHolder})` : ""}.`
      : `You can transfer it to ${iban}${ibanHolder ? ` (${ibanHolder})` : ""}.`);
  const day = waDateLabel(lang, date);
  if (kind === "prepay") {
    if (lang === "nl") {
      return `Hoi ${firstName}! 💛\n\nJe reservering bij ${salonName}${day ? ` voor ${day}${time ? ` om ${time}` : ""}` : ""} wacht nog op de vooruitbetaling van ${amount}. Zodra die binnen is, bevestigen we je afspraak.\n\n${payVia}\n\nTot dan! ✨`;
    }
    if (lang === "es") {
      return `¡Hola ${firstName}! 💛\n\nTu reserva en ${salonName}${day ? ` para el ${day}${time ? ` a las ${time}` : ""}` : ""} sigue pendiente del pago por adelantado de ${amount}. En cuanto lo recibamos, confirmaremos tu cita.\n\n${payVia}\n\n¡Hasta entonces! ✨`;
    }
    return `Hi ${firstName}! 💛\n\nYour reservation at ${salonName}${day ? ` for ${day}${time ? ` at ${time}` : ""}` : ""} is still waiting for the prepayment of ${amount}. As soon as we receive it, we will confirm your appointment.\n\n${payVia}\n\nSee you then! ✨`;
  }
  if (kind === "remainder") {
    const got = parseFloat(paid || 0) > 0 ? fmtMoney(paid, countryCode) : "";
    if (lang === "nl") {
      return visited
        ? `Hoi ${firstName}! 💛\n\nBedankt voor je bezoek bij ${salonName}. Er staat nog ${amount} open${got ? `; je hebt al ${got} betaald` : ""}.\n\n${payVia}\n\nTot de volgende keer! ✨`
        : `Hoi ${firstName}! 💛\n\nVoor je afspraak bij ${salonName}${day ? ` op ${day}${time ? ` om ${time}` : ""}` : ""} staat nog ${amount} open${got ? `; je hebt al ${got} betaald` : ""}.\n\n${payVia}\n\nAlvast bedankt! ✨`;
    }
    if (lang === "es") {
      return visited
        ? `¡Hola ${firstName}! 💛\n\nGracias por tu visita a ${salonName}. Quedan ${amount} por pagar${got ? `; ya has pagado ${got}` : ""}.\n\n${payVia}\n\n¡Hasta la próxima! ✨`
        : `¡Hola ${firstName}! 💛\n\nPara tu cita en ${salonName}${day ? ` el ${day}${time ? ` a las ${time}` : ""}` : ""} quedan ${amount} por pagar${got ? `; ya has pagado ${got}` : ""}.\n\n${payVia}\n\n¡Gracias de antemano! ✨`;
    }
    return visited
      ? `Hi ${firstName}! 💛\n\nThank you for visiting ${salonName}. ${amount} is still outstanding${got ? `; you have already paid ${got}` : ""}.\n\n${payVia}\n\nSee you next time! ✨`
      : `Hi ${firstName}! 💛\n\nFor your appointment at ${salonName}${day ? ` on ${day}${time ? ` at ${time}` : ""}` : ""}, ${amount} is still outstanding${got ? `; you have already paid ${got}` : ""}.\n\n${payVia}\n\nThank you in advance! ✨`;
  }
  if (lang === "nl") {
    return `Hoi ${firstName}! 💛\n\nBedankt voor je bezoek bij ${salonName}. Het totaalbedrag is ${amount}.\n\n${payVia}\n\nTot de volgende keer! ✨`;
  }
  if (lang === "es") {
    return `¡Hola ${firstName}! 💛\n\nGracias por tu visita a ${salonName}. El importe total es ${amount}.\n\n${payVia}\n\n¡Hasta la próxima! ✨`;
  }
  return `Hi ${firstName}! 💛\n\nThank you for visiting ${salonName}. The total is ${amount}.\n\n${payVia}\n\nSee you next time! ✨`;
}

// No-show-vergoeding (16-09): betaalverzoek voor het bedrag dat bij de
// statuswissel op de afspraak is vastgelegd. Verwijst naar het boekingsbeleid,
// want dat is de grond waarop de salon dit mag rekenen.
function getWhatsAppNoShowFeeMsg(lang, { clientName, salonName, amount, pct, paymentLink, iban, ibanHolder, countryCode, late, hours }) {
  const firstName = (clientName || "").split(" ")[0] || clientName || "";
  const money = fmtMoney(amount, countryCode);
  const linkWithAmount = getPaymentLinkWithAmount(paymentLink, amount);
  const payVia = linkWithAmount
    ? (lang === "nl" ? `Je kunt betalen via: ${linkWithAmount}` : lang === "es" ? `Puedes pagar aquí: ${linkWithAmount}` : `You can pay via: ${linkWithAmount}`)
    : (lang === "nl"
      ? `Je kunt het overmaken naar ${iban}${ibanHolder ? ` t.n.v. ${ibanHolder}` : ""}.`
      : lang === "es"
      ? `Puedes transferirlo a ${iban}${ibanHolder ? ` (a nombre de ${ibanHolder})` : ""}.`
      : `You can transfer it to ${iban}${ibanHolder ? ` (${ibanHolder})` : ""}.`);
  // Late annulering (03-12-2026): zelfde verzoek, andere aanleiding.
  if (late) {
    const h = Number(hours) || 0;
    if (lang === "nl") return `Hoi ${firstName},\n\nJe afspraak bij ${salonName} is ${h > 0 ? `minder dan ${h} uur van tevoren` : "kort van tevoren"} afgezegd. Volgens ons boekingsbeleid rekenen we daarvoor ${pct}% van het afspraakbedrag: ${money}.\n\n${payVia}\n\nBedankt voor je begrip.`;
    if (lang === "es") return `Hola ${firstName}:\n\nTu cita en ${salonName} se canceló ${h > 0 ? `con menos de ${h} horas de antelación` : "con poca antelación"}. Según nuestra política de reservas, cobramos por ello el ${pct}% del importe de la cita: ${money}.\n\n${payVia}\n\nGracias por tu comprensión.`;
    return `Hi ${firstName},\n\nYour appointment at ${salonName} was cancelled ${h > 0 ? `less than ${h} hours in advance` : "at short notice"}. As stated in our booking policy we charge ${pct}% of the appointment price for this: ${money}.\n\n${payVia}\n\nThank you for your understanding.`;
  }
  if (lang === "nl") {
    return `Hoi ${firstName},\n\nJe afspraak bij ${salonName} is helaas niet doorgegaan zonder afmelding. Volgens ons boekingsbeleid rekenen we daarvoor ${pct}% van het afspraakbedrag: ${money}.\n\n${payVia}\n\nBedankt voor je begrip.`;
  }
  if (lang === "es") {
    return `Hola ${firstName}:\n\nLamentablemente no acudiste a tu cita en ${salonName} y no la cancelaste. Según nuestra política de reservas, cobramos por ello el ${pct}% del importe de la cita: ${money}.\n\n${payVia}\n\nGracias por tu comprensión.`;
  }
  return `Hi ${firstName},\n\nUnfortunately your appointment at ${salonName} was missed without cancelling. As stated in our booking policy we charge ${pct}% of the appointment price for this: ${money}.\n\n${payVia}\n\nThank you for your understanding.`;
}

// Te veel betaald (prijs omlaag na een vooruitbetaling): Vellu kent het
// rekeningnummer van de klant niet, dus de salon vraagt het via WhatsApp en
// maakt het verschil zelf terug over. Daarna "Terugbetaald" op de kaart.
function getWhatsAppRefundMsg(lang, { clientName, salonName, amount, countryCode } = {}) {
  const firstName = (clientName || "").split(" ")[0] || clientName || "";
  const bedrag = fmtMoney(amount, countryCode);
  if (lang === "nl") {
    return `Hoi ${firstName}! 💛\n\nJe hebt ${bedrag} te veel betaald voor je afspraak bij ${salonName}. Stuur me even je rekeningnummer (IBAN), dan maak ik het terug over.\n\nTot snel! ✨`;
  }
  if (lang === "es") {
    return `¡Hola ${firstName}! 💛\n\nPagaste ${bedrag} de más por tu cita en ${salonName}. Envíame tu número de cuenta (IBAN) y te lo devuelvo.\n\n¡Hasta pronto! ✨`;
  }
  return `Hi ${firstName}! 💛\n\nYou paid ${bedrag} too much for your appointment at ${salonName}. Send me your account number (IBAN) and I will transfer it back.\n\nSee you soon! ✨`;
}

// De default `= {}` is een vangnet: deze helper draait tijdens render van een
// afspraakkaart, en een aanroep die het tweede argument vergeet liet het
// destructureren op undefined klappen — een TypeError in render trekt via de
// ErrorBoundary de HELE app naar "Er ging iets mis". Liever een bericht met
// "undefined" erin dan een salon die niet meer bij haar agenda kan.
//
// `date` is de ISO-datum van de afspraak. De knop staat op ELKE bevestigde
// afspraak, niet alleen die van morgen: de tekst zei tot 05-10-2026 altijd
// "morgen" met de kale ISO-datum erachter. Nu vandaag / morgen / de datum
// voluit, gerekend op de klok van de salon (salonNow). Is de afspraak al
// begonnen of geweest, dan is een herinnering onzin en blijft alleen de aanhef
// over, zodat de medewerker zelf verder typt.
function getWhatsAppReminderMsg(lang, { clientName, salonName, date, time, serviceName, countryCode, timezone } = {}) {
  const firstName = (clientName || "").split(" ")[0] || clientName || "";
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(String(date || "")) ? String(date) : "";
  const now = salonNow(countryCode, timezone);
  const today = fmt(now);
  const tomorrow = fmt(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const clock = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  if (iso && (iso < today || (iso === today && time && String(time).slice(0, 5) <= clock))) {
    return lang === "nl" ? `Hoi ${firstName}! ` : lang === "es" ? `¡Hola ${firstName}! ` : `Hi ${firstName}! `;
  }
  const when = iso === today ? "today" : iso === tomorrow ? "tomorrow" : "date";
  const details = `📅 ${waDateLabel(lang, date)}\n🕐 ${timeLabel(time, countryCode)}\n💅 ${serviceName}`;
  if (lang === "nl") {
    const zin = when === "today" ? `je hebt vandaag een afspraak bij ${salonName}` : when === "tomorrow" ? `je hebt morgen een afspraak bij ${salonName}` : `je hebt een afspraak bij ${salonName}`;
    return `Hoi ${firstName}! 👋\n\nHerinnering: ${zin}.\n${details}\n\n${when === "today" ? "Tot straks!" : when === "tomorrow" ? "Tot morgen!" : "Tot dan!"} ✨`;
  }
  if (lang === "es") {
    const frase = when === "today" ? `hoy tienes una cita en ${salonName}` : when === "tomorrow" ? `mañana tienes una cita en ${salonName}` : `tienes una cita en ${salonName}`;
    return `¡Hola ${firstName}! 👋\n\nRecordatorio: ${frase}.\n${details}\n\n${when === "today" ? "¡Hasta luego!" : when === "tomorrow" ? "¡Hasta mañana!" : "¡Hasta entonces!"} ✨`;
  }
  const line = when === "today" ? `you have an appointment at ${salonName} today` : when === "tomorrow" ? `you have an appointment at ${salonName} tomorrow` : `you have an appointment at ${salonName}`;
  return `Hi ${firstName}! 👋\n\nReminder: ${line}.\n${details}\n\n${when === "today" ? "See you later!" : when === "tomorrow" ? "See you tomorrow!" : "See you then!"} ✨`;
}

const getToday = () => new Date();
// "Nu" op de klok van de SALON, waar de bezoeker ook zit — hergebruikt de
// bestaande TZ_BY_COUNTRY/tzFor hierboven. Een bezoeker op Curaçao zag een
// Rijswijkse salon om 20:57 NL-tijd nog "Open · sluit 16:00" staan, en
// vandaag-sloten klopten in beide richtingen niet (29-08). De
// toLocaleString-round-trip projecteert de salon-wandklok in de lokale Date;
// minuut-precies, en bij een exotische fout valt hij terug op de apparaatklok.
// Geef de salonrij mee (salonNow(salonData)) of land + zone, zie tzFor.
export const salonNow = (countryCode, tz) => {
  try { return new Date(new Date().toLocaleString("en-US", { timeZone: tzFor(countryCode, tz) })); }
  catch { return new Date(); }
};
// IMPORTANT: use LOCAL date components. `d.toISOString()` converts to UTC which can
// shift the date by a day for users east of UTC in the early hours and west of UTC
// in the late hours — causing bookings to save on the wrong day.
const fmt = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};
// Inverse of fmt: parse "YYYY-MM-DD" as LOCAL midnight. `new Date("YYYY-MM-DD")`
// parses as UTC midnight, so formatting it back with toLocaleDateString shows
// the PREVIOUS day for every user in a timezone behind UTC (e.g. Caribbean
// Netherlands, UTC-4). Always use this before displaying a date-only string.
const parseDate = (ds) => {
  const [y, m, d] = (ds || "").split("-").map(Number);
  return (y && m && d) ? new Date(y, m - 1, d) : new Date(ds);
};
// `from` (optioneel): de eerste dag van de strip. De boekingspagina geeft
// salonNow(country_code) mee, zodat de datumstrip op de klok van de SALON
// begint en niet op die van het apparaat (bezoeker in NL, salon op Bonaire).
// Zonder `from` precies als vroeger (apparaatklok, tijd van nu op elke dag).
const getDays = (n = 14, from = getToday()) => { const t = from instanceof Date && !isNaN(from.getTime()) ? from : getToday(); return Array.from({ length: n }, (_, i) => { const d = new Date(t); d.setDate(t.getDate() + i); return d; }); };
const TIMES = ["08:00","08:30","09:00","09:30","10:00","10:30","11:00","11:30","12:00","12:30","13:00","13:30","14:00","14:30","15:00","15:30","16:00","16:30","17:00","17:30","18:00","18:30","19:00","19:30","20:00","20:30","21:00"];
// Candidate appointment START times on the salon's own slot grid
// (profiles.slot_interval_minutes, default 30). Wider range than TIMES —
// the salon's open/close bounds filter it down, so early birds (05:00)
// and late-night salons (until 23:30) both work.
// `anchor` ("HH:MM", optioneel): het raster loopt door dat tijdstip, meestal de
// openingstijd van die dag. Zonder anker begon elk raster op 06:00, waardoor
// een salon met 45-minutenslots die om 10:00 opent pas 10:30 aanbood (en met
// 60 minuten en opening 09:30 pas 10:00). Zonder anker blijft het raster
// hetzelfde als vroeger (door 06:00), alleen het bereik is ruimer.
const genTimes = (intervalMin = 30, startHour = 5, endHour = 23.5, anchor = null) => {
  const step = Math.max(5, parseInt(intervalMin) || 30);
  const lo = Math.round(startHour * 60);
  const hi = Math.round(endHour * 60);
  const am = /^(\d{1,2}):(\d{2})/.exec(String(anchor || ""));
  const base = am ? parseInt(am[1]) * 60 + parseInt(am[2]) : 6 * 60;
  // Eerste minuut >= lo die op het raster van `base` ligt.
  const first = lo + ((((base - lo) % step) + step) % step);
  const out = [];
  for (let m = first; m <= hi; m += step) {
    out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  }
  return out;
};
const SLOT_INTERVALS = [10, 15, 20, 30, 45, 60];
const DAY_NL = ["zo","ma","di","wo","do","vr","za"];
const DAY_EN = ["su","mo","tu","we","th","fr","sa"];
const DAY_FULL_NL = ["Zondag","Maandag","Dinsdag","Woensdag","Donderdag","Vrijdag","Zaterdag"];
const DAY_FULL_EN = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const MON_NL = ["jan","feb","mrt","apr","mei","jun","jul","aug","sep","okt","nov","dec"];
const MON_EN = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
const DAY_ES = ["do","lu","ma","mi","ju","vi","sa"];
const DAY_FULL_ES = ["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"];
const MON_ES = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];

// Default business hours - all days 09:00-17:30, Sunday closed
const DEFAULT_HOURS = {
  0: { open: "09:00", close: "17:30", closed: true },  // Sunday
  1: { open: "09:00", close: "17:30", closed: false }, // Monday
  2: { open: "09:00", close: "17:30", closed: false }, // Tuesday
  3: { open: "09:00", close: "17:30", closed: false }, // Wednesday
  4: { open: "09:00", close: "17:30", closed: false }, // Thursday
  5: { open: "09:00", close: "17:30", closed: false }, // Friday
  6: { open: "09:00", close: "17:30", closed: true },  // Saturday
};

// ─── LANGUAGE REGISTRY ───────────────────────────────────────
// Add a new language in 2 steps:
//   1. Append a row here (e.g. { code: "de", label: "DE", name: "Deutsch" })
//   2. Add a matching `T.de = { ... }` object below
// The Proxy wrapper on T falls back to English if a language is selected
// but its translation table hasn't shipped yet — so you can roll out a UI
// language before 100% of strings are translated without crashing the app.
const LANGUAGES = [
  { code: "nl", label: "NL", name: "Nederlands" },
  { code: "en", label: "EN", name: "English" },
  { code: "es", label: "ES", name: "Español" },
];

// ─── COUNTRY REGISTRY ────────────────────────────────────────
// `defaultLang` is a suggestion used when the salon picks a country at
// signup — they can still flip the language toggle. "launched" controls
// whether a country shows up in the signup dropdown — flip to true as you
// formally go live there. Tax lives in TAX_RULES below, never here: a rate
// in two places is a rate that will disagree with itself.
const COUNTRIES = [
  { code: "NL", name: "Nederland / Netherlands", defaultLang: "nl", currency: "EUR", launched: true },
  { code: "BE", name: "België / Belgium",        defaultLang: "nl", currency: "EUR", launched: true },
  // Dutch Caribbean. `currency` IS read (see currencyForCountry / fmtMoney
  // below) so prices show in the local currency.
  { code: "AW", name: "Aruba",                   defaultLang: "nl", currency: "AWG", launched: true },
  { code: "CW", name: "Curaçao",                 defaultLang: "nl", currency: "XCG", launched: true },
  { code: "SX", name: "Sint Maarten",            defaultLang: "nl", currency: "XCG", launched: true },
  { code: "BQ", name: "Bonaire, Saba, Sint Eustatius", defaultLang: "nl", currency: "USD", launched: true },
  // Sinds 15-11-2026. Meerdere tijdzones: de salon kiest er een
  // (US_TIMEZONES, profiles.timezone).
  { code: "US", name: "United States",           defaultLang: "en", currency: "USD", launched: true },
  { code: "DE", name: "Deutschland / Germany",   defaultLang: "en", currency: "EUR", launched: false },
  { code: "FR", name: "France",                  defaultLang: "en", currency: "EUR", launched: false },
  { code: "GB", name: "United Kingdom",          defaultLang: "en", currency: "GBP", launched: false },
  { code: "ES", name: "España / Spain",          defaultLang: "en", currency: "EUR", launched: false },
  { code: "IT", name: "Italia / Italy",          defaultLang: "en", currency: "EUR", launched: false },
];

// ─── CURRENCY & TAX (per country) ────────────────────────────
// One place that maps a salon's profiles.country_code to how money and tax are
// shown. Existing NL/BE salons are unaffected (EUR + BTW); Bonaire salons get
// USD + ABB, etc. All amounts on the booking page, dashboard, invoices and PDF
// reports flow through these helpers instead of a hardcoded "€".
// `locale` bepaalt hoe fmtMoney (WhatsApp-teksten) en de PDF-rapporten het
// getal schrijven. Overal nl-NL — Faisal 24-09-2026: "everywhere a , instead
// of a ." — dus "$1.234,50" op Bonaire en "XCG 1.234,50" op Curaçao, niet de
// Amerikaanse schrijfwijze. In de app zelf: fmtAmt hieronder (komma, zonder
// duizendtalpunt).
// ─── REGIO-OPMAAK (VS fase 2, 15-11-2026) ─────────────────────
// Eén schakelaar per scherm: het land van de salon waar het scherm over gaat
// (boekingspagina, eigenaars- en medewerkersapp zetten hem bij het tekenen;
// landingspagina en admin zetten hem leeg). fmtAmt, fmtPrice, fmtTime,
// dateLocale en fmtNumDate volgen hem, zodat de ~170 bestaande fmtAmt-aanroepen
// niets hoeven mee te geven. Alleen "US" schrijft Amerikaans; de regels staan
// in regionFormat.js.
let FORMAT_REGION = "";
function setFormatRegion(countryCode) { FORMAT_REGION = isUsCountry(countryCode) ? "US" : ""; }
const formatRegion = () => FORMAT_REGION;
// "14:30" → "2:30 PM" in de VS, anders ongewijzigd.
const fmtTime = (hm) => timeLabel(hm, FORMAT_REGION);
// Kloktijden in een tekst ("10:00 – 17:30") → 12-uurs in de VS.
const fmtTimesIn = (text) => timesInText(text, FORMAT_REGION);
// Locale voor toLocaleDateString: de taal kiest de woorden, het land de volgorde.
const dateLocale = (lang) => dateLocaleFor(lang, FORMAT_REGION);
// "2026-11-19" → "19-11-2026", VS "11/19/2026".
const fmtNumDate = (d, withYear = true) => numDateLabel(d, FORMAT_REGION, withYear);

const CURRENCIES = {
  EUR: { code: "EUR", symbol: "€",     locale: "nl-NL" },
  USD: { code: "USD", symbol: "$",     locale: "nl-NL" },
  GBP: { code: "GBP", symbol: "£",     locale: "nl-NL" },
  AWG: { code: "AWG", symbol: "Afl. ", locale: "nl-NL" }, // Aruban florin
  // Caribische gulden — verving op 31 maart 2025 de Antilliaanse gulden (ANG)
  // op Curaçao en Sint Maarten, 1:1. De centrale bank (CBCS) schrijft "Cg", maar
  // Vellu toont bewust de ISO-code "XCG" (Faisal, 24-09-2026): eenduidig voor
  // klanten, banken en boekhouders. Zelfde waarde in de edge functions
  // (book-appointment, send-reminders, prepay-watch) — samen wijzigen.
  XCG: { code: "XCG", symbol: "XCG ",  locale: "nl-NL" },
};

// The language the SALON OWNER receives system emails in, derived from the
// salon's country (mirrors DUTCH_COUNTRIES/langFor in the edge functions):
// NL/BE/AW/CW/BQ → nl, everything else → en. Distinct from the CLIENT's
// browsing language — a Dutch owner shouldn't get an English "new booking"
// email just because their client booked in English.
function ownerLangFor(countryCode) {
  const country = COUNTRIES.find((c) => c.code === (countryCode || "NL"));
  return (country && country.defaultLang) || "nl";
}
// De taal van de salon: wat de eigenaar zelf koos (profiles.salon_lang, bij het
// aanmelden en in Instellingen, sinds 12-11-2026), anders de landregel hierboven.
// Daarin krijgt de eigenaar haar mails van Vellu, en het is de standaardtaal voor
// afspraken die de salon zelf invoert. Curaçao viel zo op Nederlands terwijl die
// salons in het Engels werken. Zelfde regel als salonLangOf in de edge functions.
const SALON_LANGS = ["nl", "en", "es"];
function salonLangOf(profile) {
  const own = profile && profile.salon_lang;
  return SALON_LANGS.includes(own) ? own : ownerLangFor(profile && profile.country_code);
}
// Resolve a salon's currency from its country_code (fallback EUR for anything
// unknown/missing, so existing behaviour is preserved).
function currencyForCountry(countryCode) {
  const country = COUNTRIES.find((c) => c.code === countryCode);
  const cur = (country && CURRENCIES[country.currency]) || CURRENCIES.EUR;
  // VS fase 2: een Amerikaanse salon schrijft $1,234.50 (ook in de PDF- en
  // Excel-rapporten, die moneyLocale hieruit halen). Bonaire blijft nl-NL.
  return isUsCountry(countryCode) ? { ...cur, locale: moneyLocaleFor(countryCode) } : cur;
}
// Just the currency symbol — the minimal swap for display spots that keep their
// own number formatting (e.g. `${curSym(cc)}${price}` replacing `€${price}`).
function curSym(countryCode) {
  return currencyForCountry(countryCode).symbol;
}
// Full money format: symbol + locale-grouped number ($1,234.50 vs €1.234,50).
// `decimals` defaults to 2; pass null to keep the number as-is (with grouping).
function fmtMoney(amount, countryCode, decimals = 2) {
  const cur = currencyForCountry(countryCode);
  const n = Number(amount) || 0;
  const opts = decimals == null ? {} : { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
  return cur.symbol + n.toLocaleString(cur.locale, opts);
}
// Symbool + bedrag met twee decimalen en een KOMMA, zoals de apps het overal
// tonen: fmtAmt("€", 45) → "€45,00", fmtAmt("XCG ", 1234.5) → "XCG 1234,50".
// Faisal 24-09-2026: "everywhere a , instead of a ." — voor élke munt, dus ook
// "$45,00" op Bonaire. Geen duizendtalpunt (was er ook niet). Vervanger van het
// oude `{cur}{x.toFixed(2)}`; invoervelden (type=number), betaallinks, de
// SEPA-QR en CSV houden .toFixed(2) — daar hoort een punt.
// Duizendtallen met een punt: "$80.458,53" i.p.v. "$80458,53" (Faisal 28-09).
// VS fase 2: in een Amerikaanse salon (setFormatRegion) "$1,234.50" en "-$12.50".
function fmtAmt(sym, n) {
  return amountLabel(sym, n, FORMAT_REGION);
}
// Prijzen op de boekingspagina (boekingspagina-ronde 12-11-2026, punt 8): een
// rond bedrag zonder ",00" ("€38", "$1.250"), met centen precies als fmtAmt
// ("€37,50"). Alleen voor wat de klant ziet; rapporten, facturen en de apps
// van salon en team houden fmtAmt.
function fmtPrice(sym, n) {
  const s = fmtAmt(sym, n);
  return s.endsWith(FORMAT_REGION === "US" ? ".00" : ",00") ? s.slice(0, -3) : s;
}

// "Vanaf"-prijs van een dienst met varianten: de laagste prijs, maar zonder
// varianten van €0. Beauty By Eydy (11-11-2026) had bij drie diensten een
// variant "Extra time" van €0, en de boekingspagina toonde "Vanaf $0,00"
// terwijl de behandeling gewoon geld kost. Alleen als élke variant €0 is,
// blijft het 0. Eén plek voor boekingspagina, eigenaars- en medewerkersapp.
function variantFromPrice(variants) {
  const prices = (variants || []).map((v) => parseFloat(v.price)).filter((p) => Number.isFinite(p));
  if (!prices.length) return 0;
  const paid = prices.filter((p) => p > 0);
  return Math.min(...(paid.length ? paid : prices));
}

// ─── TAX RULES (per jurisdictie) ─────────────────────────────
// De ENIGE plek waar een belastingtarief mag ontstaan. Gekeyed op country_code,
// of op profiles.tax_region wanneer één landcode meerdere stelsels bevat: BQ
// dekt Bonaire, Saba én Sint Eustatius, met verschillende ABB-tarieven.
//
// Wat je moet weten om dit te lezen: alleen NL/BE hebben een echte BTW met
// aftrek van voorbelasting. ABB (BES), BBO/BAVP/BAZV (Aruba) en OB (Curaçao)
// zijn CUMULATIEVE omzetbelastingen — elke schakel betaalt over de eigen omzet,
// er is geen aftrekketen. Twee gevolgen die je hieronder terugziet:
//
//   • BES-eilanden: goederen worden belast bij INVOER of bij de lokale
//     producent. Een salon die ingekochte shampoo doorverkoopt is geen
//     producent en brengt daar dus GEEN ABB over in rekening
//     (productsTaxable: false). Behandelingen zijn wél belast.
//
//   • Aruba: het BEDRAG aan BBO/BAVP/BAZV mag sinds 1-1-2019 niet apart op de
//     factuur staan (showTaxLine: false). Het omzetrapport toont het wél —
//     dat is een intern document voor de eigenaar en de boekhouder.
//
// Prijzen zijn overal belasting-INCLUSIEF. Op de eilanden is dat niet alleen
// gewoonte maar voorschrift: er mag nooit een percentage bovenop de prijs die
// de klant in de zaak ziet staan. Tel hier dus nooit iets bij op — reken terug.
const TAX_RULES = {
  NL:        { label: "BTW",           idLabel: "BTW-id",      serviceRate: 21,   productsTaxable: true,  showTaxLine: true },
  BE:        { label: "BTW",           idLabel: "BTW-nr.",     serviceRate: 21,   productsTaxable: true,  showTaxLine: true },
  "BQ-BON":  { label: "ABB",           idLabel: "CRIB",        serviceRate: 6,    productsTaxable: false, showTaxLine: true,  island: "Bonaire" },
  "BQ-SAB":  { label: "ABB",           idLabel: "CRIB",        serviceRate: 4,    productsTaxable: false, showTaxLine: true,  island: "Saba" },
  "BQ-EUX":  { label: "ABB",           idLabel: "CRIB",        serviceRate: 4,    productsTaxable: false, showTaxLine: true,  island: "Sint Eustatius" },
  // 7% = BBO 2,5% + BAVP 1,5% + BAZV 3%, samengevoegd sinds 1 januari 2023.
  AW:        { label: "BBO/BAVP/BAZV", idLabel: "Fiscaal nr.", serviceRate: 7,    productsTaxable: true,  showTaxLine: false },
  // ToT (turnover tax) 5%. Drukt op de omzet van de ondernemer; prijzen zijn
  // inclusief en het bedrag staat gebruikelijk NIET op de klantbon — zelfde
  // weergaveregel als Aruba (wel zichtbaar in interne rapporten). Tarief bij
  // de eerste echte Sint-Maartense salon door de accountant laten bevestigen.
  SX:        { label: "ToT",           idLabel: "CRIB",        serviceRate: 5,    productsTaxable: true,  showTaxLine: false },
  // Het algemene OB-tarief is 6%, maar er bestaan ook 0/7/9% en het is niet
  // vastgesteld waar salondiensten onder vallen. Vellu vult daarom niets in en
  // vraagt de eigenaar het bij zijn boekhouder op te halen.
  CW:        { label: "OB",            idLabel: "Fiscaal nr.", serviceRate: null, productsTaxable: true,  showTaxLine: true,  rateUnknown: true, suggestedRate: 6 },
  // VS (15-11-2026): sales tax hangt af van staat, county en stad, en Vellu kan
  // niet vaststellen wat voor salondiensten geldt. Geen tarief, geen
  // suggestie: de eigenaar vult in wat haar accountant opgeeft. Let op: Vellu
  // rekent overal INCLUSIEF (terugrekenen), terwijl Amerikaanse prijzen meestal
  // exclusief zijn. De instellingen zeggen dat er daarom met zoveel woorden bij.
  US:        { label: "Sales tax",     idLabel: "Tax ID",      serviceRate: null, productsTaxable: true,  showTaxLine: true,  rateUnknown: true },
};
// Eilandkeuzes die de instellingen aanbieden zodra het land BQ is.
const TAX_REGIONS_BY_COUNTRY = {
  BQ: [
    { value: "BQ-BON", label: "Bonaire" },
    { value: "BQ-SAB", label: "Saba" },
    { value: "BQ-EUX", label: "Sint Eustatius" },
  ],
};
const DEFAULT_TAX_RULE = TAX_RULES.NL;
// tax_region wint van country_code, zodat een salon op Saba niet stilletjes het
// Bonaire-tarief krijgt. Zonder regio valt BQ terug op Bonaire (verreweg het
// grootste eiland, en wat bestaande rijen zijn).
function taxRuleFor(countryCode, taxRegion) {
  if (taxRegion && TAX_RULES[taxRegion]) return TAX_RULES[taxRegion];
  if (countryCode === "BQ") return TAX_RULES["BQ-BON"];
  return TAX_RULES[countryCode] || DEFAULT_TAX_RULE;
}
// Backwards-compatible: geeft alleen het label/idLabel terug (signup-scherm,
// StaffApp). Voor alles wat rekent: gebruik resolveTax.
function taxForCountry(countryCode, taxRegion) {
  const r = taxRuleFor(countryCode, taxRegion);
  return { label: r.label, idLabel: r.idLabel, defaultRate: r.serviceRate ?? 0 };
}

// Alles wat een bon, factuur of rapport nodig heeft om belasting te tonen,
// afgeleid uit één profielrij. Consumenten lezen NOOIT btw_rate rechtstreeks.
// Tarieven komen er als PERCENTAGE uit (21, niet 0.21).
function resolveTax(profile) {
  const p = profile || {};
  const rule = taxRuleFor(p.country_code, p.tax_region);
  // Het instellingenveld zet "" bij wissen; parseFloat("") is NaN, en zonder
  // deze guard wordt dat stilletjes 0% op een bon.
  const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) && n >= 0 ? n : null; };
  const serviceRate = num(p.btw_rate) ?? rule.serviceRate ?? 0;
  const productsTaxable = p.products_taxable === undefined || p.products_taxable === null
    ? rule.productsTaxable
    : !!p.products_taxable;
  const productRate = productsTaxable ? (num(p.product_tax_rate) ?? serviceRate) : 0;
  // Belastingplichtig? De expliciete kolom wint; een rij van vóór de migratie
  // valt terug op "heeft een fiscaal nummer", precies het oude gedrag.
  const registered = (p.tax_registered === undefined || p.tax_registered === null)
    ? !!String(p.btw_id || "").trim()
    : !!p.tax_registered;
  const anyRate = serviceRate > 0 || productRate > 0;
  return {
    label: rule.label,
    idLabel: rule.idLabel,
    island: rule.island || null,
    registered,
    serviceRate,
    productRate,
    productsTaxable,
    defaultServiceRate: rule.serviceRate,
    suggestedRate: rule.suggestedRate ?? rule.serviceRate ?? null,
    rateUnknown: !!rule.rateUnknown,
    // Mag het BEDRAG op een document voor de KLANT staan? Op Aruba niet.
    mayShowOnCustomerDoc: rule.showTaxLine !== false,
    // Bon en factuur.
    showTax: registered && anyRate && rule.showTaxLine !== false,
    // Omzet-/productrapport: interne stukken, daar mag het altijd.
    showTaxInternal: registered && anyRate,
  };
}

// ─── PUBLIC-PAGE FONT STYLES ─────────────────────────────────
// The salon picks one of these for their booking page; it swaps the DISPLAY
// font (salon name, section titles, prices — everything currently in Cormorant
// Garamond). Body text stays Jost everywhere. `google` is the Google Fonts
// css2 `family=` value: the client page injects a stylesheet link for the
// chosen font on load (classic is already in index.html, so it's skipped).
// `preview` is the sample glyphs shown in the owner's picker.
// Keep the keys in sync with profiles.page_font (see the add_page_font migration).
const PAGE_FONTS = {
  classic:     { label_nl: "Klassiek",    label_en: "Classic",     label_es: "Clásico",   family: "'Cormorant Garamond', serif",  google: "Cormorant+Garamond:ital,wght@0,300;0,400;0,500;1,300", preview: "Aa" },
  modern:      { label_nl: "Modern",      label_en: "Modern",      label_es: "Moderno",        family: "'Poppins', sans-serif",        google: "Poppins:wght@400;500;600",                            preview: "Aa" },
  elegant:     { label_nl: "Elegant",     label_en: "Elegant",     label_es: "Elegante",       family: "'Playfair Display', serif",    google: "Playfair+Display:wght@400;500;600",                   preview: "Aa" },
  bold:        { label_nl: "Bold",        label_en: "Bold",        label_es: "Bold",           family: "'Archivo Black', sans-serif",  google: "Archivo+Black",                                       preview: "Aa" },
  playful:     { label_nl: "Speels",      label_en: "Playful",     label_es: "Juguetón",  family: "'Fredoka', sans-serif",        google: "Fredoka:wght@400;500;600",                            preview: "Aa" },
  handwriting: { label_nl: "Handschrift", label_en: "Handwriting", label_es: "Manuscrito",     family: "'Dancing Script', cursive",    google: "Dancing+Script:wght@500;600;700",                     preview: "Aa" },
};
// Resolve a stored key to a font config, always falling back to classic so a
// bad/empty value can never leave the page with no display font.
const getPageFont = (key) => {
  // "custom:<Name>" — a Professional salon's own Google Fonts pick. Sanitised
  // here (quotes/braces stripped) so the name is safe both as a CSS family
  // and inside the fonts.googleapis.com URL.
  if (typeof key === "string" && key.startsWith("custom:")) {
    const name = key.slice(7).trim().replace(/["'<>;{}()\\]/g, "").slice(0, 60);
    if (name) return {
      label_nl: name, label_en: name, label_es: name,
      family: `'${name}', sans-serif`,
      google: encodeURIComponent(name).replace(/%20/g, "+"),
      preview: "Aa", custom: true,
    };
  }
  return PAGE_FONTS[key] || PAGE_FONTS.classic;
};
// Injects (once) the Google Fonts stylesheet for a chosen font. No-op for
// classic (already loaded in index.html) and if the link is already present.
function ensurePageFontLoaded(key) {
  try {
    const f = getPageFont(key);
    if (key === "classic" || !f.google) return;
    const id = `page-font-${String(key).replace(/[^a-zA-Z0-9_-]/g, "-")}`;
    if (document.getElementById(id)) return;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href = `https://fonts.googleapis.com/css2?family=${f.google}&display=swap`;
    document.head.appendChild(link);
  } catch { /* SSR / no document */ }
}

// Raw translation tables. Access via the `T` export (Proxy-wrapped below)
// so missing languages fall back to English instead of returning undefined.
const _T_RAW = {
  nl: {
    book:"Boeken", myAppts:"Afspraken", dashboard:"Dashboard", agenda:"Agenda", from:"Vanaf",
    invoices:"Facturen", settings:"Instellingen", selectService:"Kies een Behandeling",
    selectServiceSub:"Kies de behandeling die je wilt", selectDate:"Kies een Datum",
    selectDateSub:"Kies een datum en tijd", selectTime:"Kies een Tijd",
    yourDetails:"Jouw Gegevens", yourDetailsSub:"Vul je gegevens in",
    confirmBooking:"Bevestig je afspraak", confirmSub:"Controleer je gegevens",
    firstName:"Voornaam", lastName:"Achternaam", email:"E-mailadres",
    phone:"Telefoonnummer", optional:"optioneel",
    payMethod:"Betaalmethode", payOnline:"Betaalverzoek na afloop", payArrival:"Betalen bij Afspraak", payPrepay:"Vooruitbetalen",
    next:"Volgende", confirm:"Bevestigen", newBooking:"Nieuwe Afspraak",
    treatment:"Behandeling", date:"Datum", time:"Tijd", name:"Naam", payment:"Betaling",
    total:"Totaal", confirmedSub:"We zien je op", at:"om",
    confirmationSent:"Bevestiging verstuurd naar", noAppts:"Nog geen afspraken",
    welcomeBack:"Welkom terug", todayAppts:"Afspraken vandaag",
    noTodayAppts:"Geen afspraken vandaag", markComplete:"Markeer Voltooid",
    sendInvoice:"Factuur Sturen", invoiceSent:"Factuur verstuurd",
    completedTreatments:"Voltooide behandelingen", totalEarnings:"Totale inkomsten",
    noCompleted:"Nog geen voltooide afspraken", manageSalon:"Beheer je bedrijf",
    profile:"Profiel", brandColor:"Merkkleur", services:"Diensten", save:"Opslaan",
    saved:"Opgeslagen", logout:"Uitloggen", businessName:"Bedrijfsnaam", city:"Stad",
    deleteService:"Verwijder",
    ownerLogin:"Eigenaar Login", ownerSub:"Inloggen als ondernemer",
    emailField:"E-mailadres", passwordField:"Wachtwoord", login:"Inloggen",
    signUp:"Registreren", signUpTitle:"Account Aanmaken",
    businessNameField:"Je salon (bijv. Studio Rosa)",
    slugField:"Jouw link (bijv. studio-rosa)",
    createAccount:"Account Aanmaken", signIn:"Inloggen",
    manageAppts:"Beheer je afspraken", earnings:"Inkomsten",
    appts:"afspraken", treatments:"behandelingen", sent:"Verstuurd", send:"Sturen",
    min:"min", photos:"Foto's", addPhoto:"Foto toevoegen", noPhotos:"Nog geen foto's",
    deletePhoto:"Verwijder", salonLink:"Jouw link", copyLink:"Kopieer",
    copied:"Gekopieerd!", serviceName:"Dienst naam (NL)", serviceNameEn:"Dienst naam (EN)",
    price:"Prijs (€)", duration:"Duur (min)", fillRequired:"Vul naam en prijs in",
    bookAt:"Boek bij", enterSalon:"Voer link in", goToSalon:"Naar pagina",
    salonNotFound:"Niet gevonden. Probeer een andere naam.",
    orEnterSlug:"Of voer een link in:",
    availableSalons:"Beschikbare studios (demo)",
    variants:"Varianten", extras:"Extra's", addVariant:"+ Variant toevoegen", addExtra:"+ Extra toevoegen",
    variantName:"Variant naam (NL)", variantNameEn:"Variant naam (EN)", variantDesc:"Omschrijving (NL)", variantDescEn:"Omschrijving (EN)",
    extraName:"Extra naam (NL)", extraNameEn:"Extra naam (EN)",
    selectVariant:"Kies een variant", selectExtras:"Extra's toevoegen",
    noVariants:"Geen varianten", noExtras:"Geen extra's",
    addToCalendar:"Toevoegen aan agenda", googleCalendar:"Google Agenda", appleCalendar:"Apple / Outlook",
    invoiceDetails:"Factuurgegevens", address:"Adres", kvkNumber:"KVK-nummer", btwId:"BTW-id", ibanNumber:"IBAN",
    invoicePrefix:"Factuur prefix", invoiceSettings:"Vul je factuurgegevens in om wettelijk correcte facturen te sturen",
    reviews:"Reviews", writeReview:"Review schrijven", rating:"Beoordeling", reviewComment:"Hoe was je ervaring?",
    submitReview:"Verstuur review", reviewSubmitted:"Bedankt voor je review!", noReviews:"Nog geen reviews",
    analytics:"Analytics", weeklyRevenue:"Omzet deze week", monthlyRevenue:"Omzet deze maand", yearlyRevenue:"Omzet dit jaar",
    totalRevenue:"Omzet (90 dagen)", totalAppts:"Afspraken (90 dagen)", avgRating:"Gem. beoordeling",
    popularServices:"Populairste behandelingen", busiestDays:"Drukste dagen",
    revenueOverTime:"Omzet verloop", bookings:"boekingen",
    staff:"Team", addStaff:"+ Medewerker toevoegen", staffName:"Naam medewerker", staffBio:"Korte bio (zichtbaar voor klanten)",
    staffRole:"Functie (bijv. Nagelstyliste)", selectStaff:"Kies een medewerker",
    anyStaff:"Geen voorkeur", noStaff:"Nog geen medewerkers",
    businessHours:"Openingstijden", openTime:"Open", closeTime:"Sluit",
    businessHoursDesc:"Stel je werkdagen en -uren in", closedOnDay:"Gesloten op deze dag",
    pushTitle:"Meldingen op je telefoon", pushDesc:"Krijg direct een melding bij een nieuwe boeking of annulering — ook als Vellu niet open staat.",
    pushEnable:"Meldingen aanzetten", pushDisable:"Uitzetten op dit apparaat", pushOn:"Aan op dit apparaat", pushOff:"Uit op dit apparaat",
    pushTest:"Stuur testmelding", pushTestSent:"Testmelding verstuurd — kijk op je vergrendelscherm of in de meldingen.",
    pushDenied:"Meldingen zijn geblokkeerd in je browser. Zet ze aan via de site-instellingen van je browser en probeer opnieuw.",
    pushUnsupported:"Deze browser ondersteunt geen meldingen.",
    pushIosHint:"Op iPhone werkt dit alleen vanuit de app op je beginscherm: tik in Safari op Delen en kies 'Zet op beginscherm', open Vellu daarna vanaf je beginscherm en zet meldingen hier aan.",
    pushDevices:"Actief op {n} apparaat/apparaten", pushBusy:"Bezig…",
    // New customization translations
    bookingPolicy:"Boekingsvoorwaarden", bookingPolicyDesc:"Voorwaarden waar klanten mee akkoord moeten gaan",
    salonContact:"Contactgegevens salon", salonContactDesc:"Zichtbaar op je salonpagina voor klanten",
    salonPhone:"Telefoonnummer salon", salonInstagram:"Instagram (bijv. @jouwnaam)", salonEmail:"E-mail salon (zichtbaar voor klanten)",
    bookingPolicyPlaceholder:"Bijv. Annuleren kan tot 24 uur van tevoren...",
    agreeToPolicy:"Ik ga akkoord met de voorwaarden",
    phoneRequired:"Telefoonnummer verplicht", phoneRequiredDesc:"Maak telefoonnummer verplicht voor klanten",
    appearance:"Uiterlijk", logo:"Logo", coverImage:"Cover afbeelding",
    uploadCover:"Cover uploaden", removeLogo:"Verwijder logo", removeCover:"Verwijder cover",
    logoDesc:"Wordt getoond in de header (aanbevolen: vierkant, max 500x500px)",
    coverDesc:"Wordt getoond bovenaan je pagina (aanbevolen: 1200x400px)",
    discountCodes:"Kortingscodes", addDiscountCode:"+ Kortingscode toevoegen",
    discountCode:"Code", discountAmount:"Korting", discountType:"Type",
    discountPercent:"Percentage (%)", discountFixed:"Vast bedrag (€)",
    discountActive:"Actief", deleteCode:"Verwijder", applyCode:"Toepassen",
    invalidCode:"Ongeldige kortingscode", codeApplied:"Kortingscode toegepast!",
    discount:"Korting", enterDiscountCode:"Kortingscode invoeren",
    required:"verplicht",
    // Categories
    categories:"Categorieën", addCategory:"+ Categorie toevoegen", categoryName:"Categorienaam (NL)",
    categoryNameEn:"Categorienaam (EN)", noCategory:"Geen categorie", allCategories:"Alle behandelingen",
    manageCategories:"Categorieën beheren",
    // Client accounts
    welcomeBackClient:"Welkom terug", foundYourDetails:"We hebben je gegevens van de vorige keer ingevuld.", notYouClient:"Niet jij?",
    // Waitlist
    joinWaitlist:"Zet me op wachtlijst", waitlistTitle:"Op de wachtlijst",
    waitlistSub:"Laat je gegevens achter. We nemen contact op als er een plek vrijkomt.",
    waitlistNotes:"Voorkeur / opmerking", waitlistNotesPh:"Bijv. liefst 's ochtends",
    waitlistJoined:"Je staat op de wachtlijst!",
    waitlistJoinedSub:"We laten je weten zodra er een plek vrijkomt.",
    waitlistNoDate:"Kies eerst een datum", waitlistSubmitError:"Er ging iets mis, probeer opnieuw",
    // Cancellation
    cancelBooking:"Afspraak annuleren", cancelBookingDesc:"Weet je zeker dat je wilt annuleren?",
    cancellationReason:"Reden voor annulering (optioneel)", confirmCancel:"Ja, annuleren",
    bookingCancelled:"Je afspraak is geannuleerd", cannotCancel:"Annuleren niet meer mogelijk",
    // Deze tekst hoort bij status "expired": het annuleertoken verloopt op het
    // STARTMOMENT van de afspraak, dus die is dan al geweest. Er stond "tot 24
    // uur van tevoren", een termijn die nergens gehandhaafd wordt — de echte
    // termijn is profiles.cancel_deadline_hours en die heeft zijn eigen scherm
    // ("too_late", mét het juiste aantal uur en een belknop).
    cancelBeforeTime:"Deze link is verlopen — de afspraak is inmiddels geweest. Neem contact op met de salon als je nog iets wilt regelen.",
    // Pagination & Timeline
    showMore:"Meer laden", showLess:"Minder tonen", showing:"Getoond", of:"van",
    todaySchedule:"Schema vandaag", nextUp:"Volgende", inProgress:"Nu bezig", upcoming:"Straks",
    noMoreToday:"Geen afspraken meer vandaag", freeDay:"Vrije dag!",
    startsIn:"Start over", minutesShort:"min", hoursShort:"u",
    // Subscriptions
    choosePlan:"Kies een abonnement", choosePlanSub:"Selecteer het plan dat bij jou past",
    planStarter:"Starter", planProfessional:"Professional",
    planStarterPrice:"19", planProfessionalPrice:"35",
    planStarterDesc:"Perfect om te beginnen", planProfessionalDesc:"Voor de groeiende salon",
    planFeatureBookings:"Online boekingen", planFeatureStaff:"Team beheer", planFeatureAnalytics:"Analytics dashboard",
    planFeatureReviews:"Reviews systeem", planFeatureEmail:"Email bevestigingen", planFeatureReminders:"24u herinneringen",
    planFeatureCustomBranding:"Eigen branding", planFeatureDiscounts:"Kortingscodes", planFeaturePriority:"Prioriteit support",
    planFeatureUnlimited:"Onbeperkt medewerkers", planFeatureCategories:"Categorieën",
    planFeatureAllStarter:"Alles van Starter +", planFeatureTeamLogins:"Team accounts (eigen login)",
    planFeatureNewsletter:"Nieuwsbrief", planFeatureLocations:"Meerdere locaties",
    selectPlan:"Plan kiezen", currentPlan:"Huidig plan", activePlan:"Actief", planExpires:"Verloopt op",
    billing:"Abonnement", billingDesc:"Beheer je abonnement", noPlan:"Geen actief abonnement",
    contactSupport:"Neem contact op om je plan te wijzigen", paymentComingSoon:"Betaling via iDEAL komt binnenkort beschikbaar",
    planActive:"Je abonnement is actief", upgradePlan:"Upgraden",
    // Break times & no-show & allergies
    breakMinutes:"Pauzetijd tussen afspraken", breakMinutesDesc:"Buffer na elke afspraak",
    breakNone:"Geen pauze", breakMin:"min pauze",
    noShow:"Niet verschenen", markNoShow:"No-show", noShowWarning:"Let op: deze klant is eerder niet verschenen",
    noShowCount:"keer niet verschenen",
    slotInterval:"Tijdslot interval", slotIntervalDesc:"Om de hoeveel minuten kunnen klanten (en jijzelf) een starttijd kiezen?", slotIntervalMin:"min",
    allergies:"Allergieën / bijzonderheden", allergiesPlaceholder:"Bijv. latex allergie, gevoelige huid...",
    allergiesOptional:"optioneel", clientAllergies:"Allergie-info",
    birthday:"Verjaardag", birthdayHint:"Optioneel — dan kunnen we je verrassen op je verjaardag.",
    // Multi-service booking
    addService:"+ Behandeling toevoegen", removeService:"Verwijder", selectedServices:"Geselecteerde behandelingen",
    servicesSelected:"behandelingen geselecteerd", serviceSelected:"behandeling geselecteerd",
    yourServices:"Jouw behandelingen", noServicesSelected:"Kies minimaal 1 behandeling",
    totalDuration:"Totale duur",
    // Theme
    darkMode:"Donker", lightMode:"Licht",
    // Calendar month view
    monthView:"Maand", weekView:"Week", prevWeek:"Vorige", nextWeek:"Volgende", prevMonth:"Vorige maand", nextMonth:"Volgende maand", backToToday:"Vandaag", yearView:"Jaar",
    // Client selector
    selectClient:"Kies een bestaande klant", searchClients:"Zoek klant op naam of e-mail...", newClient:"Nieuwe klant", orNewClient:"Of vul nieuwe gegevens in:",
    // Time blocking
    blockTime:"Tijd blokkeren", blockWholeDay:"Hele dag", blockTimeSlot:"Tijdslot", blockFrom:"Van", blockTo:"Tot",
    // Custom color
    customColor:"Eigen kleur",
    // Follow-up
    followupRate:"Follow-up response rate",
    // Reminder timing
    reminderTiming:"Herinnering timing", reminderTimingDesc:"Wanneer krijgen klanten een herinnering voor hun afspraak?",
    rebookNudge:"Herboek herinnering", rebookNudgeDesc:"Na hoeveel weken krijgen klanten een 'we missen je' e-mail?", rebookNudgeOff:"Uit", rebookNudgeWeeks:"weken",
    reminderBefore:"vooraf", reminderNone:"Geen herinnering",
    // Onboarding
    onboardingWelcome:"Welkom bij Vellu!", onboardingWelcomeSub:"Laten we je salon instellen. Dit duurt maar 2 minuten.",
    onboardingStep1:"Salon gegevens", onboardingStep1Sub:"Hoe heet je salon?",
    onboardingStep2:"Eerste behandeling", onboardingStep2Sub:"Voeg je eerste behandeling toe",
    onboardingStep3:"Openingstijden", onboardingStep3Sub:"Wanneer ben je open?",
    onboardingDone:"Je salon is klaar!", onboardingDoneSub:"Je kunt nu je link delen en boekingen ontvangen.",
    onboardingNext:"Volgende stap", onboardingSkip:"Later instellen", onboardingFinish:"Naar je dashboard",
    onboardingServiceName:"Behandeling naam", onboardingServicePrice:"Prijs", onboardingServiceDuration:"Duur (min)",
    // Google Calendar
    googleCalendarDesc:"Synchroniseer afspraken automatisch met je Google Agenda",
    googleCalendarConnect:"Google Agenda koppelen", googleCalendarConnected:"Google Agenda gekoppeld",
    googleCalendarDisconnect:"Ontkoppelen", googleCalendarConnecting:"Verbinden...",
    addToGoogleCal:"Google Agenda", exportDayToCal:"Dag exporteren naar Google Agenda",
    // WhatsApp
    whatsappNumber:"WhatsApp nummer salon", whatsappEnabled:"WhatsApp notificaties",
    whatsappEnabledDesc:"Toon WhatsApp knoppen voor klanten en in het dashboard",
    sendWhatsApp:"WhatsApp sturen", whatsappBookingConfirm:"Stuur de salon een WhatsApp",
    whatsappReminder:"Herinnering sturen via WhatsApp",
    // Auto-translate
    autoTranslateBtn:"Vertalen", translating:"Vertalen...", translateFailed:"Vertaling mislukt",
    // Locations
    locations:"Locaties", addLocation:"+ Locatie toevoegen", locationName:"Locatienaam",
    locationAddress:"Adres", locationCity:"Stad", locationPhone:"Telefoon",
    selectLocation:"Kies een locatie", selectLocationSub:"Bij welke vestiging wil je boeken?",
    mainLocation:"Hoofdvestiging", noLocations:"Nog geen locaties",
    allLocations:"Alle locaties", filterByLocation:"Filter op locatie",
    // Edit & manual appointments
    edit:"Bewerken", editService:"Dienst bewerken", editStaff:"Medewerker bewerken", editLocation:"Locatie bewerken",
    saveChanges:"Wijzigingen opslaan", cancelEdit:"Annuleren",
    addAppointment:"+ Afspraak toevoegen", addAppointmentDesc:"Voeg handmatig een afspraak toe",
    selectServiceFor:"Kies een dienst", selectDateFor:"Kies datum en tijd", clientDetails:"Klantgegevens",
    appointmentAdded:"Afspraak toegevoegd!",
    // Exception days & vacation
    exceptionDays:"Uitzonderingsdagen", addException:"+ Uitzonderingsdag",
    exceptionDesc:"Eenmalig open op een dag die normaal dicht is",
    blockedDays:"Blokkeer dagen of tijden", addBlocked:"+ Blokkeren",
    blockedDesc:"Blokkeer een hele dag (bv. vakantie) of alleen een tijdvak (bv. lunch of privé-afspraak van 15:00–16:00) zonder je vaste openingstijden te wijzigen.",
    blockedReason:"Reden (optioneel)", vacation:"Vakantie", blocked:"Geblokkeerd",
    dateFrom:"Van", dateTo:"Tot",
    // Staff availability
    staffAvailability:"Beschikbaarheid", staffDays:"Werkdagen",
    staffAvailabilityDesc:"Stel per medewerker in op welke dagen ze werken",
    // Team accounts
    accountType:"Account type", jointAccount:"Gedeeld account", teamAccount:"Team account",
    jointDesc:"Eén login voor de hele salon", teamDesc:"Elke medewerker heeft een eigen login",
    jointInfo:"Kies dit als jij (of jullie samen) alles beheert vanaf één account. Iedereen ziet dezelfde agenda en dezelfde inloggegevens. Ideaal voor een solo-onderneming of een klein team dat samen werkt.",
    teamInfo:"Kies dit als elke medewerker een eigen login krijgt. Zij zien hun eigen agenda, klanten en verdiensten. Handig voor grotere teams waar iedereen zelfstandig zijn planning bijhoudt. Alleen op het Professional-plan.",
    inviteStaff:"Uitnodigen", inviteStaffDesc:"Maak een login aan voor deze medewerker",
    staffEmail:"E-mail medewerker", staffPassword:"Wachtwoord", inviteSent:"Login aangemaakt!",
    emailTaken:"Dit e-mailadres is al in gebruik", staffLoginInfo:"Logt in op vellu.cc/owner",
    myAgenda:"Mijn agenda", mySettings:"Mijn instellingen", myWorkingHours:"Mijn werktijden",
    myServices:"Mijn diensten", staffWelcome:"Welkom", noAccessPage:"Je hebt geen toegang tot deze pagina",
    bookingWindow:"Boekingsvenster", bookingWindowDesc:"Hoe ver van tevoren klanten kunnen boeken",
    minAdvance:"Minimaal van tevoren", maxAdvance:"Maximaal van tevoren",
    hours:"uur", days:"dagen",
    // Profile page
    profileServices:"Diensten", profileTeam:"Team", profileGallery:"Galerij",
    profileReviews:"Reviews", profileContact:"Contact",
    bookAppointment:"Boek een afspraak", bookNow:"Boek nu",
    openNow:"Open", closedNow:"Gesloten", closedToday:"Gesloten vandaag",
    closesAt:"Sluit om", opensAt:"Opent om",
    viewOnMap:"Bekijk op kaart", contactUs:"Contact opnemen",
    poweredBy:"Aangedreven door", noCommission:"0% commissie boekingsplatform",
    writeAReview:"Schrijf een review", sortBy:"Sorteer op", highestRated:"Hoogst beoordeeld",
    mostRecent:"Meest recent", openingHours:"Openingstijden",
    backToProfile:"Terug naar profiel",
    nDaysAgo:"dagen geleden", nWeeksAgo:"weken geleden", nMonthsAgo:"maanden geleden",
    gallery:"Galerij", noGallery:"Nog geen foto's in de galerij",
    // Landing page
    heroTag:"Voor nail techs, lash artists, kappers & meer",
    heroTitle:"Jouw salon.", heroTitle2:"Jouw regels.", heroBrand:"Jouw omzet.",
    heroSub:"Je eigen boekingspagina met jouw naam, jouw kleuren en jouw diensten. Vast tarief, 0% commissie. Live binnen 10 minuten.",
    startFree:"Probeer 14 dagen gratis", howItWork:"Hoe werkt het?",
    findSalonNav:"Klant? Vind een salon",
    createPageNav:"Maak je pagina",
    findSalonTitle:"Vind een salon of studio",
    findSalonSub:"Van nagelstudio tot kapper — zoek op naam, plaats of behandeling en boek direct online.",
    findSalonPh:"Zoek op naam, plaats of behandeling…",
    findSalonNoRes:"Niets gevonden.",
    findSalonNoResHint:"Heb je een vellu.cc-link? Vul de naam in:",
    findSalonCta:"Jouw zaak hier?",
    findSalonCtaSub:"Je eigen boekingspagina, live binnen 10 minuten.",
    findSalonBook:"Bekijk & boek",
    searchLabel:"Al een afspraak? Ga naar je salon",
    calcTitle:"Bereken je besparing",
    calcSub:"Vellu is een vast tarief. De meeste booking platformen rekenen commissie per boeking. Schuif hieronder hoeveel jij gemiddeld doet.",
    calcBookings:"Boekingen per maand",
    calcAvgPrice:"Gemiddelde behandelprijs",
    calcRevenue:"Maandomzet",
    calcTreatwellCost:"Andere platformen (~8% commissie)",
    calcVelluCost:"Vellu (vast tarief)",
    calcSavingsYear:"Je houdt extra per jaar",
    calcFootnote:"Commissie-tarief is een marktindicatie (5–10%) van vergelijkbare booking platformen. Vellu = €19/maand of €15,83/maand bij jaarlijks. Geen verborgen kosten.",
    yearlyEquivalent:"= €{m}/maand",
    trustOrigin:"Gemaakt in Den Haag",
    backToTop:"Naar boven",
    liveIn3:"In 3 stappen live",
    step1:"Maak je pagina", step1d:"Zet je behandelingen erin, of upload een foto of pdf van je prijslijst en Vellu leest hem voor je in. Kies je kleuren; je eigen link: vellu.cc/jouw-naam.",
    step2:"Neem je klanten mee", step2d:"Zet je klanten en je komende afspraken over uit je oude systeem, met een CSV- of Excel-bestand. Niemand hoeft opnieuw te beginnen.",
    step3:"Deel je link, ontvang boekingen", step3d:"Zet je link in je Instagram-bio, WhatsApp-status of op je visitekaartje. Klanten boeken direct bij jou; bevestigingen en herinneringen gaan vanzelf.",
    everythingNeeded:"Alles wat je salon nodig heeft",
    whatUsersSay:"Wat onze gebruikers zeggen",
    simplePricing:"Simpele maandprijzen", simplePricingYearly:"Simpele jaarprijzen", perMonth:"/maand", perYear:"/jaar", getStarted:"Beginnen",
    billingMonthly:"Maandelijks", billingYearly:"Jaarlijks", twoMonthsFree:"2 maanden gratis", billedYearly:"jaarlijks gefactureerd",
    popular:"Populair", faqTitle:"Veelgestelde vragen",
    ctaTitle:"Begin vandaag met je eigen boekingspagina",
    ctaSub:"Live binnen 10 minuten. Geen commissie. Geen gedoe.",
    closed:"gesloten",
    back:"Terug", close:"Sluiten", cancel:"Annuleren", delete:"Verwijderen",
    terms:"Algemene voorwaarden", dpa:"Verwerkingsovereenkomst", privacy:"Privacy",
    noTreatments:"Geen behandelingen beschikbaar", noTreatmentsCat:"Geen behandelingen in deze categorie",
    noTimesAvailable:"Geen beschikbare tijden op deze dag",
    forgotPassword:"Wachtwoord vergeten?", resetSent:"Reset link verstuurd! Check je inbox.",
    fillAllFields:"Vul alle velden in", fillEmail:"Vul je e-mailadres in", fillBusinessName:"Vul je bedrijfsnaam in",
    wrongCredentials:"Verkeerd e-mail of wachtwoord",
    resetSentTo:"Als er een Vellu-account is voor {email}, staat er binnen een paar minuten een herstellink in die inbox. Niets ontvangen? Kijk in je spam en controleer of dit precies het adres is waarmee je je aanmeldde.",
    resetWait:"Er is net al een link aangevraagd. Wacht een minuut en probeer het opnieuw.",
    resetFailed:"Versturen lukte niet. Probeer het zo nog eens.",
    resetCooldown:"Opnieuw versturen kan over {s} s",
    loginRateLimited:"Te veel pogingen achter elkaar. Wacht even en probeer het dan opnieuw.",
    networkError:"Geen verbinding met Vellu. Controleer je internet en probeer het opnieuw.",
    loginHint:"Lukt het niet? Gebruik precies het e-mailadres waarmee je je aanmeldde. Bij Gmail telt een puntje in je adres hier wel mee. In de mail met de herstellink zie je met welk adres je inlogt.",
    sendResetLink:"Stuur me een herstellink",
    accountExistsGmail:"Er is al een Vellu-account voor dit Gmail-adres. Gmail ziet adressen met en zonder puntjes als hetzelfde adres. Log in met het adres waarmee je je eerder aanmeldde, of vraag een herstellink aan.",
    accountExists:"Er is al een Vellu-account voor dit e-mailadres. Log in, of vraag een herstellink aan als je je wachtwoord niet meer weet.",
    goToLogin:"Naar inloggen",
    bookingError:"Er ging iets mis bij het boeken. Ververs de pagina en probeer het opnieuw.",
    galleryPhoto:"Galerij foto", goodToKnow:"Goed om te weten",
    yourBooking:"Jouw boeking", chooseVariant:"Kies een variant voor: ",
    howWasAppt:"Hoe was je afspraak?", today:"vandaag",
    reviewAnonymous:"Anoniem plaatsen — je naam wordt niet getoond", anonymousClient:"Anoniem",
    reviewRequestIntro:"Reviews komen alleen van klanten die echt geweest zijn. Vul het e-mailadres in waarmee je hebt geboekt, dan sturen we je je persoonlijke reviewlink.",
    reviewRequestEmail:"Je e-mailadres", reviewRequestSend:"Stuur mijn reviewlink",
    reviewRequestSent:"Als we een afspraak op dat adres vinden, staat je link binnen een paar minuten in je inbox (kijk ook bij spam).",
    reviewRequestFailed:"Versturen mislukt — probeer het zo nog eens.",
    welcomeVellu:"Welkom bij Vellu", followSteps:"Volg deze stappen om je eerste boeking te ontvangen:",
    addServices:"Voeg je behandelingen toe", setHours:"Stel je openingstijden in",
    uploadLogo:"Upload je logo", shareLink:"Deel je link: ",
    contactOwnerServices:"Neem contact op met de saloneigenaar om diensten toe te voegen of te verwijderen.",
    add:"Toevoegen", preview:"Preview", owner:"eigenaar", ownerDashboard:"EIGENAAR DASHBOARD",
    salonInsight:"Inzicht in je salon", vsLastWeek:"vs vorige week", previewPage:"Bekijk pagina",
    exportCalendar:"Exporteer agenda", viewMore:"Bekijk meer", everyone:"Iedereen",
    confirmed:"Bevestigd", cancelled:"Geannuleerd", completed:"Voltooid",
    apptCompleted:"Afspraak voltooid", errorCompleting:"Fout bij voltooien",
    client:"Klant",
    searchPlaceholder:"Zoek op naam of dienst...",
    reviewSaveFailed:"Kon review niet opslaan. Probeer het opnieuw.",
    somethingWrong:"Er ging iets mis.", confirmation:"Bevestiging",
    allergyDisclaimer:"Door allergie-informatie in te vullen geef je toestemming voor het verwerken van deze gezondheidsgegevens, uitsluitend om een veilige behandeling te waarborgen (Art. 9 AVG). Je kunt dit veld leeg laten.",
    bookingLegalNotice:"Door te bevestigen bevestig je dat je 16 jaar of ouder bent (of toestemming hebt van een ouder), ga je akkoord met ons",
    bookingLegalNoticeAnd:"en",
    bookingLegalNoticeRefund:"Voltooide behandelingen kunnen niet worden terugbetaald; annuleren kan tot je afspraak via de link in je bevestigingsmail.",
    bookingLegalNoticeRefundHours:"Voltooide behandelingen kunnen niet worden terugbetaald; annuleren kan tot {n} uur voor je afspraak via de link in je bevestigingsmail.",
    noTreatmentsCatYet:"Nog geen behandelingen beschikbaar",
  },
  en: {
    book:"Book", myAppts:"Appointments", dashboard:"Dashboard", agenda:"Calendar", from:"From",
    invoices:"Invoices", settings:"Settings", selectService:"Select a Service",
    selectServiceSub:"Choose the treatment you'd like", selectDate:"Select a Date",
    selectDateSub:"Pick a date and time", selectTime:"Select a Time",
    yourDetails:"Your Details", yourDetailsSub:"Fill in your information",
    confirmBooking:"Confirm Booking", confirmSub:"Review your details",
    firstName:"First name", lastName:"Last name", email:"Email address",
    phone:"Phone number", optional:"optional",
    payMethod:"Payment Method", payOnline:"Payment request afterwards", payArrival:"Pay at Appointment", payPrepay:"Pay in advance",
    next:"Next", confirm:"Confirm", newBooking:"New Booking",
    treatment:"Treatment", date:"Date", time:"Time", name:"Name", payment:"Payment",
    total:"Total", confirmedSub:"We'll see you on", at:"at",
    confirmationSent:"Confirmation sent to", noAppts:"No appointments yet",
    welcomeBack:"Welcome back", todayAppts:"Today's appointments",
    noTodayAppts:"No appointments today", markComplete:"Mark Complete",
    sendInvoice:"Send Invoice", invoiceSent:"Invoice sent",
    completedTreatments:"Completed treatments", totalEarnings:"Total earnings",
    noCompleted:"No completed appointments yet", manageSalon:"Manage your business",
    profile:"Profile", brandColor:"Brand color", services:"Services", save:"Save",
    saved:"Saved", logout:"Log out", businessName:"Business name", city:"City",
    deleteService:"Delete",
    ownerLogin:"Owner Login", ownerSub:"Sign in as business owner",
    emailField:"Email address", passwordField:"Password", login:"Sign In",
    signUp:"Sign Up", signUpTitle:"Create Account",
    businessNameField:"Your salon, e.g. Studio Rosa",
    slugField:"Your link (e.g. studio-rosa)",
    createAccount:"Create Account", signIn:"Sign In",
    manageAppts:"Manage your appointments", earnings:"Earnings",
    appts:"appointments", treatments:"treatments", sent:"Sent", send:"Send",
    min:"min", photos:"Photos", addPhoto:"Add photo", noPhotos:"No photos yet",
    deletePhoto:"Delete", salonLink:"Your link", copyLink:"Copy",
    copied:"Copied!", serviceName:"Service name (NL)", serviceNameEn:"Service name (EN)",
    price:"Price (€)", duration:"Duration (min)", fillRequired:"Fill in name and price",
    bookAt:"Book at", enterSalon:"Enter link", goToSalon:"Go to page",
    salonNotFound:"Not found. Try a different name.",
    orEnterSlug:"Or enter a link:",
    availableSalons:"Available studios (demo)",
    variants:"Variants", extras:"Extras", addVariant:"+ Add variant", addExtra:"+ Add extra",
    variantName:"Variant name (NL)", variantNameEn:"Variant name (EN)", variantDesc:"Description (NL)", variantDescEn:"Description (EN)",
    extraName:"Extra name (NL)", extraNameEn:"Extra name (EN)",
    selectVariant:"Choose a variant", selectExtras:"Add extras",
    noVariants:"No variants", noExtras:"No extras",
    addToCalendar:"Add to calendar", googleCalendar:"Google Calendar", appleCalendar:"Apple / Outlook",
    invoiceDetails:"Invoice details", address:"Address", kvkNumber:"Chamber of Commerce", btwId:"VAT ID", ibanNumber:"IBAN",
    invoicePrefix:"Invoice prefix", invoiceSettings:"Fill in your invoice details to send legally compliant invoices",
    reviews:"Reviews", writeReview:"Write a review", rating:"Rating", reviewComment:"How was your experience?",
    submitReview:"Submit review", reviewSubmitted:"Thank you for your review!", noReviews:"No reviews yet",
    analytics:"Analytics", weeklyRevenue:"Revenue this week", monthlyRevenue:"Revenue this month", yearlyRevenue:"Revenue this year",
    totalRevenue:"Revenue (90 days)", totalAppts:"Appointments (90 days)", avgRating:"Avg. rating",
    popularServices:"Most popular services", busiestDays:"Busiest days",
    revenueOverTime:"Revenue over time", bookings:"bookings",
    staff:"Team", addStaff:"+ Add staff member", staffName:"Staff name", staffBio:"Short bio (visible to clients)",
    staffRole:"Role (e.g. Nail technician)", selectStaff:"Choose a staff member",
    anyStaff:"No preference", noStaff:"No staff members yet",
    businessHours:"Business Hours", openTime:"Open", closeTime:"Close",
    businessHoursDesc:"Set your working days and hours", closedOnDay:"Closed on this day",
    pushTitle:"Notifications on your phone", pushDesc:"Get an instant notification for every new booking or cancellation — even when Vellu isn't open.",
    pushEnable:"Enable notifications", pushDisable:"Turn off on this device", pushOn:"On for this device", pushOff:"Off on this device",
    pushTest:"Send test notification", pushTestSent:"Test notification sent — check your lock screen or notification tray.",
    pushDenied:"Notifications are blocked in your browser. Allow them in your browser's site settings and try again.",
    pushUnsupported:"This browser doesn't support notifications.",
    pushIosHint:"On iPhone this only works from the home-screen app: in Safari tap Share and choose 'Add to Home Screen', open Vellu from your home screen and enable notifications here.",
    pushDevices:"Active on {n} device(s)", pushBusy:"Working…",
    // New customization translations
    bookingPolicy:"Booking Policy", bookingPolicyDesc:"Terms clients must agree to before booking",
    salonContact:"Salon contact details", salonContactDesc:"Visible on your salon page for clients",
    salonPhone:"Salon phone number", salonInstagram:"Instagram (e.g. @yourname)", salonEmail:"Salon email (visible to clients)",
    bookingPolicyPlaceholder:"E.g. Cancellations must be made 24 hours in advance...",
    agreeToPolicy:"I agree to the booking policy",
    phoneRequired:"Phone number required", phoneRequiredDesc:"Make phone number mandatory for clients",
    appearance:"Appearance", logo:"Logo", coverImage:"Cover image",
    uploadCover:"Upload cover", removeLogo:"Remove logo", removeCover:"Remove cover",
    logoDesc:"Shown in the header (recommended: square, max 500x500px)",
    coverDesc:"Shown at the top of your page (recommended: 1200x400px)",
    discountCodes:"Discount Codes", addDiscountCode:"+ Add discount code",
    discountCode:"Code", discountAmount:"Discount", discountType:"Type",
    discountPercent:"Percentage (%)", discountFixed:"Fixed amount (€)",
    discountActive:"Active", deleteCode:"Delete", applyCode:"Apply",
    invalidCode:"Invalid discount code", codeApplied:"Discount code applied!",
    discount:"Discount", enterDiscountCode:"Enter discount code",
    required:"required",
    // Categories
    categories:"Categories", addCategory:"+ Add category", categoryName:"Category name (NL)",
    categoryNameEn:"Category name (EN)", noCategory:"No category", allCategories:"All treatments",
    manageCategories:"Manage categories",
    // Client accounts
    welcomeBackClient:"Welcome back", foundYourDetails:"We filled in your details from last time.", notYouClient:"Not you?",
    // Waitlist
    joinWaitlist:"Add me to the waitlist", waitlistTitle:"Join the waitlist",
    waitlistSub:"Leave your details. We'll reach out as soon as a spot opens up.",
    waitlistNotes:"Preference / note", waitlistNotesPh:"e.g. mornings preferred",
    waitlistJoined:"You're on the waitlist!",
    waitlistJoinedSub:"We'll let you know as soon as a spot opens up.",
    waitlistNoDate:"Pick a date first", waitlistSubmitError:"Something went wrong, please try again",
    // Cancellation
    cancelBooking:"Cancel booking", cancelBookingDesc:"Are you sure you want to cancel?",
    cancellationReason:"Reason for cancellation (optional)", confirmCancel:"Yes, cancel",
    bookingCancelled:"Your booking has been cancelled", cannotCancel:"Cancellation no longer possible",
    cancelBeforeTime:"This link has expired — the appointment has already passed. Please contact the salon if there is still something to arrange.",
    // Pagination & Timeline
    showMore:"Load more", showLess:"Show less", showing:"Showing", of:"of",
    todaySchedule:"Today's schedule", nextUp:"Next up", inProgress:"In progress", upcoming:"Upcoming",
    noMoreToday:"No more appointments today", freeDay:"Day off!",
    startsIn:"Starts in", minutesShort:"min", hoursShort:"h",
    // Subscriptions
    choosePlan:"Choose a plan", choosePlanSub:"Select the plan that fits you",
    planStarter:"Starter", planProfessional:"Professional",
    planStarterPrice:"19", planProfessionalPrice:"35",
    planStarterDesc:"Perfect to get started", planProfessionalDesc:"For the growing salon",
    planFeatureBookings:"Online bookings", planFeatureStaff:"Team management", planFeatureAnalytics:"Analytics dashboard",
    planFeatureReviews:"Reviews system", planFeatureEmail:"Email confirmations", planFeatureReminders:"24h reminders",
    planFeatureCustomBranding:"Custom branding", planFeatureDiscounts:"Discount codes", planFeaturePriority:"Priority support",
    planFeatureUnlimited:"Unlimited staff", planFeatureCategories:"Categories",
    planFeatureAllStarter:"Everything in Starter +", planFeatureTeamLogins:"Team accounts (own login)",
    planFeatureNewsletter:"Newsletter", planFeatureLocations:"Multiple locations",
    selectPlan:"Choose plan", currentPlan:"Current plan", activePlan:"Active", planExpires:"Expires on",
    billing:"Subscription", billingDesc:"Manage your subscription", noPlan:"No active subscription",
    contactSupport:"Contact us to change your plan", paymentComingSoon:"iDEAL payment coming soon",
    planActive:"Your subscription is active", upgradePlan:"Upgrade",
    // Break times & no-show & allergies
    breakMinutes:"Break time between appointments", breakMinutesDesc:"Buffer after each appointment",
    breakNone:"No break", breakMin:"min break",
    noShow:"No-show", markNoShow:"No-show", noShowWarning:"Note: this client has missed appointments before",
    noShowCount:"times no-show",
    slotInterval:"Time slot interval", slotIntervalDesc:"How many minutes apart can clients (and you) pick a start time?", slotIntervalMin:"min",
    allergies:"Allergies / notes", allergiesPlaceholder:"E.g. latex allergy, sensitive skin...",
    allergiesOptional:"optional", clientAllergies:"Allergy info",
    birthday:"Birthday", birthdayHint:"Optional — so we can surprise you on your birthday.",
    // Multi-service booking
    addService:"+ Add treatment", removeService:"Remove", selectedServices:"Selected treatments",
    servicesSelected:"treatments selected", serviceSelected:"treatment selected",
    yourServices:"Your treatments", noServicesSelected:"Select at least 1 treatment",
    totalDuration:"Total duration",
    // Theme
    darkMode:"Dark", lightMode:"Light",
    // Calendar month view
    monthView:"Month", weekView:"Week", prevWeek:"Previous", nextWeek:"Next", prevMonth:"Previous month", nextMonth:"Next month", backToToday:"Today", yearView:"Year",
    // Client selector
    selectClient:"Select existing client", searchClients:"Search client by name or email...", newClient:"New client", orNewClient:"Or enter new details:",
    // Time blocking
    blockTime:"Block time", blockWholeDay:"Whole day", blockTimeSlot:"Time slot", blockFrom:"From", blockTo:"To",
    // Custom color
    customColor:"Custom color",
    // Follow-up
    followupRate:"Follow-up response rate",
    // Reminder timing
    reminderTiming:"Reminder timing", reminderTimingDesc:"When should clients receive a reminder for their appointment?",
    rebookNudge:"Rebook reminder", rebookNudgeDesc:"After how many weeks should clients get a 'we miss you' email?", rebookNudgeOff:"Off", rebookNudgeWeeks:"weeks",
    reminderBefore:"before", reminderNone:"No reminder",
    // Onboarding
    onboardingWelcome:"Welcome to Vellu!", onboardingWelcomeSub:"Let's set up your salon. This only takes 2 minutes.",
    onboardingStep1:"Salon details", onboardingStep1Sub:"What's your salon called?",
    onboardingStep2:"First treatment", onboardingStep2Sub:"Add your first treatment",
    onboardingStep3:"Opening hours", onboardingStep3Sub:"When are you open?",
    onboardingDone:"Your salon is ready!", onboardingDoneSub:"You can now share your link and receive bookings.",
    onboardingNext:"Next step", onboardingSkip:"Set up later", onboardingFinish:"Go to dashboard",
    onboardingServiceName:"Treatment name", onboardingServicePrice:"Price", onboardingServiceDuration:"Duration (min)",
    // Google Calendar
    googleCalendarDesc:"Automatically sync appointments to your Google Calendar",
    googleCalendarConnect:"Connect Google Calendar", googleCalendarConnected:"Google Calendar connected",
    googleCalendarDisconnect:"Disconnect", googleCalendarConnecting:"Connecting...",
    addToGoogleCal:"Google Calendar", exportDayToCal:"Export day to Google Calendar",
    // WhatsApp
    whatsappNumber:"Salon WhatsApp number", whatsappEnabled:"WhatsApp notifications",
    whatsappEnabledDesc:"Show WhatsApp buttons for clients and in the dashboard",
    sendWhatsApp:"Send WhatsApp", whatsappBookingConfirm:"Message the salon on WhatsApp",
    whatsappReminder:"Send reminder via WhatsApp",
    // Auto-translate
    autoTranslateBtn:"Translate", translating:"Translating...", translateFailed:"Translation failed",
    // Locations
    locations:"Locations", addLocation:"+ Add location", locationName:"Location name",
    locationAddress:"Address", locationCity:"City", locationPhone:"Phone",
    selectLocation:"Choose a location", selectLocationSub:"Which location would you like to visit?",
    mainLocation:"Main location", noLocations:"No locations yet",
    allLocations:"All locations", filterByLocation:"Filter by location",
    // Edit & manual appointments
    edit:"Edit", editService:"Edit service", editStaff:"Edit staff member", editLocation:"Edit location",
    saveChanges:"Save changes", cancelEdit:"Cancel",
    addAppointment:"+ Add appointment", addAppointmentDesc:"Manually add an appointment",
    selectServiceFor:"Choose a service", selectDateFor:"Choose date and time", clientDetails:"Client details",
    appointmentAdded:"Appointment added!",
    // Exception days & vacation
    exceptionDays:"Exception days", addException:"+ Exception day",
    exceptionDesc:"One-time open on a day that is normally closed",
    blockedDays:"Block days or times", addBlocked:"+ Block",
    blockedDesc:"Block a whole day (e.g. vacation) or just a time window (e.g. lunch or private appointment 15:00–16:00) without changing your regular hours.",
    blockedReason:"Reason (optional)", vacation:"Vacation", blocked:"Blocked",
    dateFrom:"From", dateTo:"To",
    // Staff availability
    staffAvailability:"Availability", staffDays:"Working days",
    staffAvailabilityDesc:"Set working days per staff member",
    // Team accounts
    accountType:"Account type", jointAccount:"Shared account", teamAccount:"Team account",
    jointDesc:"One login for the entire salon", teamDesc:"Each staff member has their own login",
    jointInfo:"Pick this if you (or you together) run everything from a single account. Everyone sees the same schedule and shares one login. Ideal for a solo business or a small team working side by side.",
    teamInfo:"Pick this if every staff member should have their own login. They see their own schedule, clients and earnings. Great for larger teams where each person manages their own bookings. Professional plan only.",
    inviteStaff:"Invite", inviteStaffDesc:"Create a login for this staff member",
    staffEmail:"Staff email", staffPassword:"Password", inviteSent:"Login created!",
    emailTaken:"This email is already in use", staffLoginInfo:"Logs in at vellu.cc/owner",
    myAgenda:"My agenda", mySettings:"My settings", myWorkingHours:"My working hours",
    myServices:"My services", staffWelcome:"Welcome", noAccessPage:"You don't have access to this page",
    bookingWindow:"Booking Window", bookingWindowDesc:"How far in advance clients can book",
    minAdvance:"Minimum in advance", maxAdvance:"Maximum in advance",
    hours:"hours", days:"days",
    // Profile page
    profileServices:"Services", profileTeam:"Team", profileGallery:"Gallery",
    profileReviews:"Reviews", profileContact:"Contact",
    bookAppointment:"Book an appointment", bookNow:"Book now",
    openNow:"Open", closedNow:"Closed", closedToday:"Closed today",
    closesAt:"Closes at", opensAt:"Opens at",
    viewOnMap:"View on map", contactUs:"Contact us",
    poweredBy:"Powered by", noCommission:"0% commission booking platform",
    writeAReview:"Write a review", sortBy:"Sort by", highestRated:"Highest rated",
    mostRecent:"Most recent", openingHours:"Opening hours",
    backToProfile:"Back to profile",
    nDaysAgo:"days ago", nWeeksAgo:"weeks ago", nMonthsAgo:"months ago",
    gallery:"Gallery", noGallery:"No photos in gallery yet",
    // Landing page
    heroTag:"For nail techs, lash artists, hairdressers & more",
    heroTitle:"Your salon.", heroTitle2:"Your rules.", heroBrand:"Your revenue.",
    heroSub:"Your own booking page with your name, your colors and your services. Fixed price, 0% commission. Live within 10 minutes.",
    startFree:"Try 14 days free", howItWork:"How does it work?",
    findSalonNav:"Customer? Find a salon",
    createPageNav:"Create your page",
    findSalonTitle:"Find a salon or studio",
    findSalonSub:"From nail studio to hairdresser — search by name, city or treatment and book online.",
    findSalonPh:"Search by name, city or treatment…",
    findSalonNoRes:"Nothing found.",
    findSalonNoResHint:"Got a vellu.cc link? Enter the name:",
    findSalonCta:"Your business here?",
    findSalonCtaSub:"Your own booking page, live within 10 minutes.",
    findSalonBook:"View & book",
    searchLabel:"Have an appointment? Go to your salon",
    calcTitle:"Calculate your savings",
    calcSub:"Vellu is a flat fee. Most booking platforms take commission per booking. Slide below to match your volume.",
    calcBookings:"Bookings per month",
    calcAvgPrice:"Average treatment price",
    calcRevenue:"Monthly revenue",
    calcTreatwellCost:"Other platforms (~8% commission)",
    calcVelluCost:"Vellu (flat fee)",
    calcSavingsYear:"You keep extra per year",
    calcFootnote:"Commission rate is a market indication (5–10%) of comparable booking platforms. Vellu = €19/month or €15,83/month billed yearly. No hidden fees.",
    yearlyEquivalent:"= €{m}/month",
    trustOrigin:"Made in The Hague",
    backToTop:"Back to top",
    liveIn3:"Live in 3 steps",
    step1:"Create your page", step1d:"Add your treatments, or upload a photo or PDF of your price list and Vellu reads it in for you. Choose your colours; your own link: vellu.cc/your-name.",
    step2:"Bring your clients along", step2d:"Move your clients and upcoming appointments over from your old system with a CSV or Excel file. Nobody has to start from scratch.",
    step3:"Share your link, get booked", step3d:"Put your link in your Instagram bio, WhatsApp status or on your business card. Clients book directly with you; confirmations and reminders go out on their own.",
    everythingNeeded:"Everything your salon needs",
    whatUsersSay:"What our users say",
    simplePricing:"Simple monthly pricing", simplePricingYearly:"Simple yearly pricing", perMonth:"/month", perYear:"/year", getStarted:"Get started",
    billingMonthly:"Monthly", billingYearly:"Yearly", twoMonthsFree:"2 months free", billedYearly:"billed yearly",
    popular:"Popular", faqTitle:"Frequently asked questions",
    ctaTitle:"Start your own booking page today",
    ctaSub:"Live within 10 minutes. No commission. No hassle.",
    closed:"closed",
    back:"Back", close:"Close", cancel:"Cancel", delete:"Delete",
    terms:"Terms & Conditions", dpa:"Data Processing Agreement", privacy:"Privacy",
    noTreatments:"No treatments available", noTreatmentsCat:"No treatments in this category",
    noTimesAvailable:"No available times on this day",
    forgotPassword:"Forgot password?", resetSent:"Reset link sent! Check your inbox.",
    fillAllFields:"Fill in all fields", fillEmail:"Enter your email", fillBusinessName:"Enter your business name",
    wrongCredentials:"Incorrect email or password",
    resetSentTo:"If there is a Vellu account for {email}, a reset link will be in that inbox within a few minutes. Nothing there? Check your spam folder and make sure this is exactly the address you signed up with.",
    resetWait:"A link was just requested. Wait a minute and try again.",
    resetFailed:"Sending didn't work. Please try again in a moment.",
    resetCooldown:"You can resend in {s} s",
    loginRateLimited:"Too many attempts in a row. Wait a moment and then try again.",
    networkError:"Can't reach Vellu. Check your internet connection and try again.",
    loginHint:"Still not working? Use exactly the email address you signed up with. With Gmail, a dot in your address does count here. The reset link email shows which address you sign in with.",
    sendResetLink:"Send me a reset link",
    accountExistsGmail:"There is already a Vellu account for this Gmail address. Gmail treats addresses with and without dots as the same address. Sign in with the address you signed up with before, or request a reset link.",
    accountExists:"There is already a Vellu account for this email address. Sign in, or request a reset link if you no longer remember your password.",
    goToLogin:"Go to sign in",
    bookingError:"Something went wrong while booking. Please refresh the page and try again.",
    galleryPhoto:"Gallery photo", goodToKnow:"Good to know",
    yourBooking:"Your booking", chooseVariant:"Choose a variant for: ",
    howWasAppt:"How was your appointment?", today:"today",
    reviewAnonymous:"Post anonymously — your name won't be shown", anonymousClient:"Anonymous",
    reviewRequestIntro:"Reviews only come from clients who have actually visited. Enter the email address you booked with and we'll send you your personal review link.",
    reviewRequestEmail:"Your email address", reviewRequestSend:"Send my review link",
    reviewRequestSent:"If we find an appointment on that address, your link will be in your inbox within a few minutes (check spam too).",
    reviewRequestFailed:"Sending failed — please try again in a moment.",
    welcomeVellu:"Welcome to Vellu", followSteps:"Follow these steps to get your first booking:",
    addServices:"Add your services", setHours:"Set your business hours",
    uploadLogo:"Upload your logo", shareLink:"Share your link: ",
    contactOwnerServices:"Contact the salon owner to add or remove services.",
    add:"Add", preview:"Preview", owner:"owner", ownerDashboard:"OWNER DASHBOARD",
    salonInsight:"Insight into your salon", vsLastWeek:"vs last week", previewPage:"Preview page",
    exportCalendar:"Export calendar", viewMore:"View more", everyone:"Everyone",
    confirmed:"Confirmed", cancelled:"Cancelled", completed:"Completed",
    apptCompleted:"Appointment completed", errorCompleting:"Error completing",
    client:"Client",
    searchPlaceholder:"Search by name or service...",
    reviewSaveFailed:"Could not save review. Please try again.",
    somethingWrong:"Something went wrong.", confirmation:"Confirmation",
    allergyDisclaimer:"By entering allergy information you consent to processing this health data solely to ensure a safe treatment (GDPR Art. 9). You may leave this field blank.",
    bookingLegalNotice:"By confirming you confirm you are 16 or older (or have parental consent), and you agree to our",
    bookingLegalNoticeAnd:"and",
    bookingLegalNoticeRefund:"Completed treatments are non-refundable; you may cancel up until your appointment via the link in your confirmation email.",
    bookingLegalNoticeRefundHours:"Completed treatments are non-refundable; you may cancel up to {n} hours before your appointment via the link in your confirmation email.",
    noTreatmentsCatYet:"No treatments available yet",
  },
  es: {
    book:"Reservar", myAppts:"Citas", dashboard:"Panel", agenda:"Calendario", from:"Desde",
    invoices:"Facturas", settings:"Ajustes", selectService:"Elige un servicio",
    selectServiceSub:"Elige el tratamiento que deseas", selectDate:"Elige una fecha",
    selectDateSub:"Elige fecha y hora", selectTime:"Elige una hora",
    yourDetails:"Tus datos", yourDetailsSub:"Completa tu información",
    confirmBooking:"Confirmar reserva", confirmSub:"Revisa tus datos",
    firstName:"Nombre", lastName:"Apellido", email:"Correo electrónico",
    phone:"Número de teléfono", optional:"opcional",
    payMethod:"Método de pago", payOnline:"Solicitud de pago después", payArrival:"Pagar en la cita", payPrepay:"Pagar por adelantado",
    next:"Siguiente", confirm:"Confirmar", newBooking:"Nueva reserva",
    treatment:"Tratamiento", date:"Fecha", time:"Hora", name:"Nombre", payment:"Pago",
    total:"Total", confirmedSub:"Te esperamos el", at:"a las",
    confirmationSent:"Confirmación enviada a", noAppts:"Aún no hay citas",
    welcomeBack:"Bienvenida de nuevo", todayAppts:"Citas de hoy",
    noTodayAppts:"No hay citas hoy", markComplete:"Marcar como completada",
    sendInvoice:"Enviar factura", invoiceSent:"Factura enviada",
    completedTreatments:"Tratamientos completados", totalEarnings:"Ingresos totales",
    noCompleted:"Aún no hay citas completadas", manageSalon:"Gestiona tu negocio",
    profile:"Perfil", brandColor:"Color de marca", services:"Servicios", save:"Guardar",
    saved:"Guardado", logout:"Cerrar sesión", businessName:"Nombre del negocio", city:"Ciudad",
    deleteService:"Eliminar",
    ownerLogin:"Acceso para dueños", ownerSub:"Inicia sesión como dueño del negocio",
    emailField:"Correo electrónico", passwordField:"Contraseña", login:"Iniciar sesión",
    signUp:"Registrarse", signUpTitle:"Crear cuenta",
    businessNameField:"Tu salón (ej. Studio Rosa)",
    slugField:"Tu enlace (p. ej. studio-rosa)",
    createAccount:"Crear cuenta", signIn:"Iniciar sesión",
    manageAppts:"Gestiona tus citas", earnings:"Ingresos",
    appts:"citas", treatments:"tratamientos", sent:"Enviado", send:"Enviar",
    min:"min", photos:"Fotos", addPhoto:"Agregar foto", noPhotos:"Aún no hay fotos",
    deletePhoto:"Eliminar", salonLink:"Tu enlace", copyLink:"Copiar",
    copied:"¡Copiado!", serviceName:"Nombre del servicio (NL)", serviceNameEn:"Nombre del servicio (EN)",
    price:"Precio (€)", duration:"Duración (min)", fillRequired:"Completa el nombre y el precio",
    bookAt:"Reserva en", enterSalon:"Ingresa el enlace", goToSalon:"Ir a la página",
    salonNotFound:"No encontrado. Prueba con otro nombre.",
    orEnterSlug:"O ingresa un enlace:",
    availableSalons:"Estudios disponibles (demo)",
    variants:"Variantes", extras:"Extras", addVariant:"+ Agregar variante", addExtra:"+ Agregar extra",
    variantName:"Nombre de la variante (NL)", variantNameEn:"Nombre de la variante (EN)", variantDesc:"Descripción (NL)", variantDescEn:"Descripción (EN)",
    extraName:"Nombre del extra (NL)", extraNameEn:"Nombre del extra (EN)",
    selectVariant:"Elige una variante", selectExtras:"Agregar extras",
    noVariants:"Sin variantes", noExtras:"Sin extras",
    addToCalendar:"Agregar al calendario", googleCalendar:"Google Calendar", appleCalendar:"Apple / Outlook",
    invoiceDetails:"Datos de facturación", address:"Dirección", kvkNumber:"Cámara de Comercio", btwId:"Núm. de IVA", ibanNumber:"IBAN",
    invoicePrefix:"Prefijo de factura", invoiceSettings:"Completa tus datos de facturación para enviar facturas legalmente válidas",
    reviews:"Reseñas", writeReview:"Escribir una reseña", rating:"Calificación", reviewComment:"¿Cómo fue tu experiencia?",
    submitReview:"Enviar reseña", reviewSubmitted:"¡Gracias por tu reseña!", noReviews:"Aún no hay reseñas",
    analytics:"Estadísticas", weeklyRevenue:"Ingresos de esta semana", monthlyRevenue:"Ingresos de este mes", yearlyRevenue:"Ingresos de este año",
    totalRevenue:"Ingresos (90 días)", totalAppts:"Citas (90 días)", avgRating:"Calificación media",
    popularServices:"Servicios más populares", busiestDays:"Días de más movimiento",
    revenueOverTime:"Ingresos en el tiempo", bookings:"reservas",
    staff:"Equipo", addStaff:"+ Agregar miembro del equipo", staffName:"Nombre del miembro", staffBio:"Biografía breve (visible para clientes)",
    staffRole:"Puesto (p. ej. Manicurista)", selectStaff:"Elige un miembro del equipo",
    anyStaff:"Sin preferencia", noStaff:"Aún no hay miembros del equipo",
    businessHours:"Horario de atención", openTime:"Apertura", closeTime:"Cierre",
    businessHoursDesc:"Define tus días y horas de trabajo", closedOnDay:"Cerrado este día",
    pushTitle:"Notificaciones en tu teléfono", pushDesc:"Recibe un aviso al instante con cada reserva o cancelación, aunque Vellu no esté abierto.",
    pushEnable:"Activar notificaciones", pushDisable:"Desactivar en este dispositivo", pushOn:"Activadas en este dispositivo", pushOff:"Desactivadas en este dispositivo",
    pushTest:"Enviar notificación de prueba", pushTestSent:"Prueba enviada: mira la pantalla de bloqueo o el centro de notificaciones.",
    pushDenied:"Las notificaciones están bloqueadas en tu navegador. Actívalas en los ajustes del sitio e inténtalo de nuevo.",
    pushUnsupported:"Este navegador no admite notificaciones.",
    pushIosHint:"En iPhone solo funciona desde la app de la pantalla de inicio: en Safari toca Compartir y elige 'Añadir a pantalla de inicio', abre Vellu desde ahí y activa las notificaciones aquí.",
    pushDevices:"Activo en {n} dispositivo(s)", pushBusy:"Un momento…",
    // New customization translations
    bookingPolicy:"Política de reservas", bookingPolicyDesc:"Condiciones que los clientes deben aceptar antes de reservar",
    salonContact:"Datos de contacto del salón", salonContactDesc:"Visibles en tu página para los clientes",
    salonPhone:"Teléfono del salón", salonInstagram:"Instagram (p. ej. @tunombre)", salonEmail:"Correo del salón (visible para clientes)",
    bookingPolicyPlaceholder:"P. ej. Las cancelaciones deben hacerse con 24 horas de anticipación...",
    agreeToPolicy:"Acepto la política de reservas",
    phoneRequired:"Teléfono obligatorio", phoneRequiredDesc:"Hacer el teléfono obligatorio para los clientes",
    appearance:"Apariencia", logo:"Logo", coverImage:"Imagen de portada",
    uploadCover:"Subir portada", removeLogo:"Quitar logo", removeCover:"Quitar portada",
    logoDesc:"Se muestra en el encabezado (recomendado: cuadrado, máx. 500x500px)",
    coverDesc:"Se muestra en la parte superior de tu página (recomendado: 1200x400px)",
    discountCodes:"Códigos de descuento", addDiscountCode:"+ Agregar código de descuento",
    discountCode:"Código", discountAmount:"Descuento", discountType:"Tipo",
    discountPercent:"Porcentaje (%)", discountFixed:"Monto fijo (€)",
    discountActive:"Activo", deleteCode:"Eliminar", applyCode:"Aplicar",
    invalidCode:"Código de descuento no válido", codeApplied:"¡Código de descuento aplicado!",
    discount:"Descuento", enterDiscountCode:"Ingresa el código de descuento",
    required:"obligatorio",
    // Categories
    categories:"Categorías", addCategory:"+ Agregar categoría", categoryName:"Nombre de la categoría (NL)",
    categoryNameEn:"Nombre de la categoría (EN)", noCategory:"Sin categoría", allCategories:"Todos los tratamientos",
    manageCategories:"Gestionar categorías",
    // Client accounts
    welcomeBackClient:"¡Hola de nuevo", foundYourDetails:"Rellenamos tus datos de la última vez.", notYouClient:"¿No eres tú?",
    // Waitlist
    joinWaitlist:"Agregarme a la lista de espera", waitlistTitle:"Únete a la lista de espera",
    waitlistSub:"Déjanos tus datos. Te avisaremos en cuanto se libere un lugar.",
    waitlistNotes:"Preferencia / nota", waitlistNotesPh:"p. ej. preferible por las mañanas",
    waitlistJoined:"¡Estás en la lista de espera!",
    waitlistJoinedSub:"Te avisaremos en cuanto se libere un lugar.",
    waitlistNoDate:"Primero elige una fecha", waitlistSubmitError:"Algo salió mal, inténtalo de nuevo",
    // Cancellation
    cancelBooking:"Cancelar reserva", cancelBookingDesc:"¿Seguro que quieres cancelar?",
    cancellationReason:"Motivo de la cancelación (opcional)", confirmCancel:"Sí, cancelar",
    bookingCancelled:"Tu reserva ha sido cancelada", cannotCancel:"Ya no es posible cancelar",
    cancelBeforeTime:"Este enlace ha caducado — la cita ya ha pasado. Ponte en contacto con el salón si aún necesitas resolver algo.",
    // Pagination & Timeline
    showMore:"Cargar más", showLess:"Mostrar menos", showing:"Mostrando", of:"de",
    todaySchedule:"Agenda de hoy", nextUp:"A continuación", inProgress:"En curso", upcoming:"Próximas",
    noMoreToday:"No hay más citas hoy", freeDay:"¡Día libre!",
    startsIn:"Empieza en", minutesShort:"min", hoursShort:"h",
    // Subscriptions
    choosePlan:"Elige un plan", choosePlanSub:"Selecciona el plan que mejor te queda",
    planStarter:"Starter", planProfessional:"Professional",
    planStarterPrice:"19", planProfessionalPrice:"35",
    planStarterDesc:"Perfecto para empezar", planProfessionalDesc:"Para el salón en crecimiento",
    planFeatureBookings:"Reservas en línea", planFeatureStaff:"Gestión del equipo", planFeatureAnalytics:"Panel de estadísticas",
    planFeatureReviews:"Sistema de reseñas", planFeatureEmail:"Confirmaciones por correo", planFeatureReminders:"Recordatorios 24h",
    planFeatureCustomBranding:"Marca personalizada", planFeatureDiscounts:"Códigos de descuento", planFeaturePriority:"Soporte prioritario",
    planFeatureUnlimited:"Personal ilimitado", planFeatureCategories:"Categorías",
    planFeatureAllStarter:"Todo lo de Starter +", planFeatureTeamLogins:"Cuentas de equipo (acceso propio)",
    planFeatureNewsletter:"Boletín", planFeatureLocations:"Varias ubicaciones",
    selectPlan:"Elegir plan", currentPlan:"Plan actual", activePlan:"Activo", planExpires:"Vence el",
    billing:"Suscripción", billingDesc:"Gestiona tu suscripción", noPlan:"Sin suscripción activa",
    contactSupport:"Contáctanos para cambiar tu plan", paymentComingSoon:"Pago con iDEAL próximamente",
    planActive:"Tu suscripción está activa", upgradePlan:"Mejorar plan",
    // Break times & no-show & allergies
    breakMinutes:"Descanso entre citas", breakMinutesDesc:"Tiempo de margen después de cada cita",
    breakNone:"Sin descanso", breakMin:"min de descanso",
    noShow:"Ausencia", markNoShow:"Ausencia", noShowWarning:"Nota: este cliente ha faltado a citas anteriormente",
    noShowCount:"veces sin presentarse",
    slotInterval:"Intervalo entre horarios", slotIntervalDesc:"¿Cada cuántos minutos pueden los clientes (y tú) elegir una hora de inicio?", slotIntervalMin:"min",
    allergies:"Alergias / notas", allergiesPlaceholder:"P. ej. alergia al látex, piel sensible...",
    allergiesOptional:"opcional", clientAllergies:"Información de alergias",
    birthday:"Cumpleaños", birthdayHint:"Opcional — así podemos sorprenderte en tu cumpleaños.",
    // Multi-service booking
    addService:"+ Agregar tratamiento", removeService:"Quitar", selectedServices:"Tratamientos seleccionados",
    servicesSelected:"tratamientos seleccionados", serviceSelected:"tratamiento seleccionado",
    yourServices:"Tus tratamientos", noServicesSelected:"Selecciona al menos 1 tratamiento",
    totalDuration:"Duración total",
    // Theme
    darkMode:"Oscuro", lightMode:"Claro",
    // Calendar month view
    monthView:"Mes", weekView:"Semana", prevWeek:"Anterior", nextWeek:"Siguiente", prevMonth:"Mes anterior", nextMonth:"Mes siguiente", backToToday:"Hoy", yearView:"Año",
    // Client selector
    selectClient:"Seleccionar cliente existente", searchClients:"Buscar cliente por nombre o correo...", newClient:"Cliente nuevo", orNewClient:"O ingresa nuevos datos:",
    // Time blocking
    blockTime:"Bloquear horario", blockWholeDay:"Día completo", blockTimeSlot:"Franja horaria", blockFrom:"Desde", blockTo:"Hasta",
    // Custom color
    customColor:"Color personalizado",
    // Follow-up
    followupRate:"Tasa de respuesta de seguimiento",
    // Reminder timing
    reminderTiming:"Momento del recordatorio", reminderTimingDesc:"¿Cuándo deben recibir los clientes un recordatorio de su cita?",
    rebookNudge:"Recordatorio para volver a reservar", rebookNudgeDesc:"¿Después de cuántas semanas deben recibir los clientes un correo de '¡te extrañamos!'?", rebookNudgeOff:"Desactivado", rebookNudgeWeeks:"semanas",
    reminderBefore:"antes", reminderNone:"Sin recordatorio",
    // Onboarding
    onboardingWelcome:"¡Bienvenida a Vellu!", onboardingWelcomeSub:"Configuremos tu salón. Solo toma 2 minutos.",
    onboardingStep1:"Datos del salón", onboardingStep1Sub:"¿Cómo se llama tu salón?",
    onboardingStep2:"Primer tratamiento", onboardingStep2Sub:"Agrega tu primer tratamiento",
    onboardingStep3:"Horario de apertura", onboardingStep3Sub:"¿Cuándo abres?",
    onboardingDone:"¡Tu salón está listo!", onboardingDoneSub:"Ya puedes compartir tu enlace y recibir reservas.",
    onboardingNext:"Siguiente paso", onboardingSkip:"Configurar más tarde", onboardingFinish:"Ir al panel",
    onboardingServiceName:"Nombre del tratamiento", onboardingServicePrice:"Precio", onboardingServiceDuration:"Duración (min)",
    // Google Calendar
    googleCalendarDesc:"Sincroniza automáticamente las citas con tu Google Calendar",
    googleCalendarConnect:"Conectar Google Calendar", googleCalendarConnected:"Google Calendar conectado",
    googleCalendarDisconnect:"Desconectar", googleCalendarConnecting:"Conectando...",
    addToGoogleCal:"Google Calendar", exportDayToCal:"Exportar el día a Google Calendar",
    // WhatsApp
    whatsappNumber:"Número de WhatsApp del salón", whatsappEnabled:"Notificaciones por WhatsApp",
    whatsappEnabledDesc:"Mostrar botones de WhatsApp para clientes y en el panel",
    sendWhatsApp:"Enviar WhatsApp", whatsappBookingConfirm:"Escribir al salón por WhatsApp",
    whatsappReminder:"Enviar recordatorio por WhatsApp",
    // Auto-translate
    autoTranslateBtn:"Traducir", translating:"Traduciendo...", translateFailed:"Error de traducción",
    // Locations
    locations:"Ubicaciones", addLocation:"+ Agregar ubicación", locationName:"Nombre de la ubicación",
    locationAddress:"Dirección", locationCity:"Ciudad", locationPhone:"Teléfono",
    selectLocation:"Elige una ubicación", selectLocationSub:"¿Qué ubicación te gustaría visitar?",
    mainLocation:"Ubicación principal", noLocations:"Aún no hay ubicaciones",
    allLocations:"Todas las ubicaciones", filterByLocation:"Filtrar por ubicación",
    // Edit & manual appointments
    edit:"Editar", editService:"Editar servicio", editStaff:"Editar miembro del equipo", editLocation:"Editar ubicación",
    saveChanges:"Guardar cambios", cancelEdit:"Cancelar",
    addAppointment:"+ Agregar cita", addAppointmentDesc:"Agregar una cita manualmente",
    selectServiceFor:"Elige un servicio", selectDateFor:"Elige fecha y hora", clientDetails:"Datos del cliente",
    appointmentAdded:"¡Cita agregada!",
    // Exception days & vacation
    exceptionDays:"Días de excepción", addException:"+ Día de excepción",
    exceptionDesc:"Abrir por única vez en un día que normalmente está cerrado",
    blockedDays:"Bloquear días u horarios", addBlocked:"+ Bloquear",
    blockedDesc:"Bloquea un día completo (p. ej. vacaciones) o solo una franja horaria (p. ej. almuerzo o cita privada 15:00–16:00) sin cambiar tu horario habitual.",
    blockedReason:"Motivo (opcional)", vacation:"Vacaciones", blocked:"Bloqueado",
    dateFrom:"Desde", dateTo:"Hasta",
    // Staff availability
    staffAvailability:"Disponibilidad", staffDays:"Días laborables",
    staffAvailabilityDesc:"Define los días laborables de cada miembro del equipo",
    // Team accounts
    accountType:"Tipo de cuenta", jointAccount:"Cuenta compartida", teamAccount:"Cuenta de equipo",
    jointDesc:"Un solo acceso para todo el salón", teamDesc:"Cada miembro del equipo tiene su propio acceso",
    jointInfo:"Elige esta opción si tú (o ustedes juntos) manejan todo desde una sola cuenta. Todos ven la misma agenda y comparten un acceso. Ideal para un negocio individual o un equipo pequeño que trabaja en conjunto.",
    teamInfo:"Elige esta opción si cada miembro del equipo debe tener su propio acceso. Cada quien ve su propia agenda, clientes e ingresos. Ideal para equipos grandes donde cada persona gestiona sus reservas. Solo en el plan Professional.",
    inviteStaff:"Invitar", inviteStaffDesc:"Crea un acceso para este miembro del equipo",
    staffEmail:"Correo del miembro", staffPassword:"Contraseña", inviteSent:"¡Acceso creado!",
    emailTaken:"Este correo ya está en uso", staffLoginInfo:"Inicia sesión en vellu.cc/owner",
    myAgenda:"Mi agenda", mySettings:"Mis ajustes", myWorkingHours:"Mi horario de trabajo",
    myServices:"Mis servicios", staffWelcome:"Bienvenido", noAccessPage:"No tienes acceso a esta página",
    bookingWindow:"Ventana de reservas", bookingWindowDesc:"Con cuánta anticipación pueden reservar los clientes",
    minAdvance:"Mínimo de anticipación", maxAdvance:"Máximo de anticipación",
    hours:"horas", days:"días",
    // Profile page
    profileServices:"Servicios", profileTeam:"Equipo", profileGallery:"Galería",
    profileReviews:"Reseñas", profileContact:"Contacto",
    bookAppointment:"Reservar una cita", bookNow:"Reservar ahora",
    openNow:"Abierto", closedNow:"Cerrado", closedToday:"Cerrado hoy",
    closesAt:"Cierra a las", opensAt:"Abre a las",
    viewOnMap:"Ver en el mapa", contactUs:"Contáctanos",
    poweredBy:"Con tecnología de", noCommission:"Plataforma de reservas con 0% de comisión",
    writeAReview:"Escribir una reseña", sortBy:"Ordenar por", highestRated:"Mejor calificadas",
    mostRecent:"Más recientes", openingHours:"Horario de apertura",
    backToProfile:"Volver al perfil",
    nDaysAgo:"días atrás", nWeeksAgo:"semanas atrás", nMonthsAgo:"meses atrás",
    gallery:"Galería", noGallery:"Aún no hay fotos en la galería",
    // Landing page
    heroTag:"Para manicuristas, lashistas, peluqueros y más",
    heroTitle:"Tu salón.", heroTitle2:"Tus reglas.", heroBrand:"Tus ingresos.",
    heroSub:"Tu propia página de reservas con tu nombre, tus colores y tus servicios. Precio fijo, 0% de comisión. En línea en 10 minutos.",
    startFree:"Prueba 14 días gratis", howItWork:"¿Cómo funciona?",
    findSalonNav:"¿Eres cliente? Encuentra un salón",
    createPageNav:"Crea tu página",
    findSalonTitle:"Encuentra un salón o estudio",
    findSalonSub:"De estudio de uñas a peluquería — busca por nombre, ciudad o tratamiento y reserva online.",
    findSalonPh:"Busca por nombre, ciudad o tratamiento…",
    findSalonNoRes:"No se encontró nada.",
    findSalonNoResHint:"¿Tienes un enlace de vellu.cc? Escribe el nombre:",
    findSalonCta:"¿Tu negocio aquí?",
    findSalonCtaSub:"Tu propia página de reservas, en línea en 10 minutos.",
    findSalonBook:"Ver y reservar",
    searchLabel:"¿Tienes una cita? Ve a tu salón",
    calcTitle:"Calcula tu ahorro",
    calcSub:"Vellu es una tarifa fija. La mayoría de las plataformas de reservas cobran comisión por reserva. Desliza abajo para ajustar a tu volumen.",
    calcBookings:"Reservas por mes",
    calcAvgPrice:"Precio promedio del tratamiento",
    calcRevenue:"Ingresos mensuales",
    calcTreatwellCost:"Otras plataformas (~8% de comisión)",
    calcVelluCost:"Vellu (tarifa fija)",
    calcSavingsYear:"Ahorras de más al año",
    calcFootnote:"La tasa de comisión es una referencia de mercado (5–10%) de plataformas de reservas comparables. Vellu = €19/mes o €15,83/mes con facturación anual. Sin costos ocultos.",
    yearlyEquivalent:"= €{m}/mes",
    trustOrigin:"Hecho en La Haya",
    backToTop:"Volver arriba",
    liveIn3:"En línea en 3 pasos",
    step1:"Crea tu página", step1d:"Añade tus tratamientos, o sube una foto o un PDF de tu lista de precios y Vellu la lee por ti. Elige tus colores; tu propio enlace: vellu.cc/tu-nombre.",
    step2:"Trae a tus clientes", step2d:"Pasa tus clientes y tus próximas citas desde tu sistema anterior con un archivo CSV o Excel. Nadie tiene que empezar de cero.",
    step3:"Comparte tu enlace y recibe reservas", step3d:"Pon tu enlace en tu bio de Instagram, tu estado de WhatsApp o tu tarjeta de visita. Tus clientes reservan directamente contigo; las confirmaciones y los recordatorios se envían solos.",
    everythingNeeded:"Todo lo que tu salón necesita",
    whatUsersSay:"Lo que dicen nuestros usuarios",
    simplePricing:"Precios mensuales sencillos", simplePricingYearly:"Precios anuales sencillos", perMonth:"/mes", perYear:"/año", getStarted:"Comenzar",
    billingMonthly:"Mensual", billingYearly:"Anual", twoMonthsFree:"2 meses gratis", billedYearly:"facturado anualmente",
    popular:"Popular", faqTitle:"Preguntas frecuentes",
    ctaTitle:"Crea tu propia página de reservas hoy",
    ctaSub:"En línea en 10 minutos. Sin comisiones. Sin complicaciones.",
    closed:"cerrado",
    back:"Atrás", close:"Cerrar", cancel:"Cancelar", delete:"Eliminar",
    terms:"Términos y condiciones", dpa:"Acuerdo de tratamiento de datos", privacy:"Privacidad",
    noTreatments:"No hay tratamientos disponibles", noTreatmentsCat:"No hay tratamientos en esta categoría",
    noTimesAvailable:"No hay horarios disponibles este día",
    forgotPassword:"¿Olvidaste tu contraseña?", resetSent:"¡Enlace de restablecimiento enviado! Revisa tu bandeja de entrada.",
    fillAllFields:"Completa todos los campos", fillEmail:"Ingresa tu correo", fillBusinessName:"Ingresa el nombre de tu negocio",
    wrongCredentials:"Correo o contraseña incorrectos",
    resetSentTo:"Si hay una cuenta de Vellu para {email}, en unos minutos tendrás un enlace en esa bandeja de entrada. ¿No te llega? Revisa el correo no deseado y comprueba que sea exactamente la dirección con la que te registraste.",
    resetWait:"Se acaba de solicitar un enlace. Espera un minuto e inténtalo de nuevo.",
    resetFailed:"No se pudo enviar. Inténtalo de nuevo en un momento.",
    resetCooldown:"Podrás reenviar en {s} s",
    loginRateLimited:"Demasiados intentos seguidos. Espera un momento y vuelve a intentarlo.",
    networkError:"No hay conexión con Vellu. Revisa tu conexión a internet e inténtalo de nuevo.",
    loginHint:"¿Sigue sin funcionar? Usa exactamente la dirección con la que te registraste. En Gmail, un punto en tu dirección sí cuenta aquí. El correo con el enlace de restablecimiento muestra con qué dirección inicias sesión.",
    sendResetLink:"Envíame un enlace",
    accountExistsGmail:"Ya hay una cuenta de Vellu para esta dirección de Gmail. Gmail trata las direcciones con y sin puntos como la misma dirección. Inicia sesión con la dirección con la que te registraste antes o solicita un enlace de restablecimiento.",
    accountExists:"Ya hay una cuenta de Vellu para este correo. Inicia sesión o solicita un enlace de restablecimiento si no recuerdas tu contraseña.",
    goToLogin:"Ir a iniciar sesión",
    bookingError:"Algo salió mal al reservar. Recarga la página e inténtalo de nuevo.",
    galleryPhoto:"Foto de la galería", goodToKnow:"Bueno saber",
    yourBooking:"Tu reserva", chooseVariant:"Elige una variante para: ",
    howWasAppt:"¿Cómo estuvo tu cita?", today:"hoy",
    reviewAnonymous:"Publicar de forma anónima — no se mostrará tu nombre", anonymousClient:"Anónimo",
    reviewRequestIntro:"Las reseñas solo vienen de clientes que realmente han venido. Introduce el correo con el que reservaste y te enviaremos tu enlace personal para dejar una reseña.",
    reviewRequestEmail:"Tu correo electrónico", reviewRequestSend:"Enviar mi enlace",
    reviewRequestSent:"Si encontramos una cita con ese correo, tu enlace llegará a tu bandeja en unos minutos (mira también en spam).",
    reviewRequestFailed:"No se pudo enviar — inténtalo de nuevo en un momento.",
    welcomeVellu:"Bienvenida a Vellu", followSteps:"Sigue estos pasos para conseguir tu primera reserva:",
    addServices:"Agrega tus servicios", setHours:"Configura tu horario de atención",
    uploadLogo:"Sube tu logo", shareLink:"Comparte tu enlace: ",
    contactOwnerServices:"Contacta al dueño del salón para agregar o quitar servicios.",
    add:"Agregar", preview:"Vista previa", owner:"dueño", ownerDashboard:"PANEL DEL DUEÑO",
    salonInsight:"Información sobre tu salón", vsLastWeek:"vs semana pasada", previewPage:"Vista previa de la página",
    exportCalendar:"Exportar calendario", viewMore:"Ver más", everyone:"Todos",
    confirmed:"Confirmada", cancelled:"Cancelada", completed:"Completada",
    apptCompleted:"Cita completada", errorCompleting:"Error al completar",
    client:"Cliente",
    searchPlaceholder:"Buscar por nombre o servicio...",
    reviewSaveFailed:"No se pudo guardar la reseña. Inténtalo de nuevo.",
    somethingWrong:"Algo salió mal.", confirmation:"Confirmación",
    allergyDisclaimer:"Al ingresar información sobre alergias, aceptas el tratamiento de estos datos de salud únicamente para garantizar un tratamiento seguro (RGPD Art. 9). Puedes dejar este campo en blanco.",
    bookingLegalNotice:"Al confirmar, declaras que tienes 16 años o más (o cuentas con consentimiento parental) y aceptas nuestros",
    bookingLegalNoticeAnd:"y",
    bookingLegalNoticeRefund:"Los tratamientos completados no son reembolsables; puedes cancelar hasta el momento de tu cita mediante el enlace en tu correo de confirmación.",
    bookingLegalNoticeRefundHours:"Los tratamientos completados no son reembolsables; puedes cancelar hasta {n} horas antes de tu cita mediante el enlace en tu correo de confirmación.",
    noTreatmentsCatYet:"Aún no hay tratamientos disponibles",
  },
};

// Proxy wrapper: `T[lang]` returns the requested language if it exists, else
// falls back to English. This lets LangToggle list new languages before every
// key has been translated, and lets downstream code stay cheap (`T[lang].foo`)
// without defensive `?.` chains at every call site.
const T = new Proxy(_T_RAW, {
  get(target, prop) {
    return target[prop] || target.en;
  }
});


// ─── CSS ─────────────────────────────────────────────────────
// Security: accent is interpolated directly into a CSS template literal. A malicious
// value like `#fff;}body{display:none` would break out of declarations and inject
// arbitrary rules. Strictly validate as a hex color (3/4/6/8 digits) before use, and
// fall back to the default accent if anything else is passed.
const _sanitizeAccent = (a) => (typeof a === "string" && /^#[0-9a-fA-F]{3,8}$/.test(a.trim())) ? a.trim() : ACCENT;

// Relatieve luminantie (0..1) van een hexkleur — voor contrastbeslissingen.
const _hexLum = (raw) => {
  const h = _sanitizeAccent(raw).slice(1);
  const full = h.length < 6 ? h.split("").map(ch => ch + ch).join("").slice(0, 6) : h.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map(i => {
    const v = parseInt(full.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

// Salons mogen elk accent kiezen, ook wit of zwart. Onleesbaar wordt het pas
// in het thema met dezelfde helderheid: een wit accent op het lichte thema
// (of zwart op donker) verdwijnt in de achtergrond — witte tekst op witte
// knoppen, onzichtbare prijzen. Dan renderen we het accent als neutrale inkt:
// de "witte" salon oogt strak zwart-wit in licht thema en houdt het echte
// witte accent in donker thema (en andersom voor zwart).
export const readableAccent = (raw, themeName) => {
  const hex = _sanitizeAccent(raw);
  const L = _hexLum(hex);
  if (themeName === "light" && L > 0.72) return "#262626";
  if (themeName === "dark" && L < 0.05) return "#e9e9e9";
  return hex;
};

// Contrast (WCAG 2) tussen twee hexkleuren: 1 (gelijk) t/m 21 (zwart/wit).
export const contrastRatio = (a, b) => {
  const la = _hexLum(a), lb = _hexLum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};
const _hexRgb = (raw) => {
  const h = _sanitizeAccent(raw).slice(1);
  const full = h.length < 6 ? h.split("").map(ch => ch + ch).join("").slice(0, 6) : h.slice(0, 6);
  return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16) / 255);
};
const _rgbHsl = ([r, g, b]) => {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
};
const _hslHex = (h, s, l) => {
  const f = (n) => {
    const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l);
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
};
// Accent als TEKSTkleur (boekingspagina-ronde 12-11-2026, punt 6). Een licht
// accent (Eydy's roze #f4a4c0, het standaardgoud #c9a96e) is op de lichte
// achtergrond nauwelijks leesbaar als prijs of "vandaag". Haalt het accent de
// leesbaarheidsgrens niet (WCAG AA: 4,5:1), dan schuiven we alleen de
// lichtheid op, tot net genoeg: zelfde tint, zelfde verzadiging, dus het
// blijft herkenbaar roze of goud, alleen dieper. Op donker thema andersom.
// Knoppen, chips en tinten houden de echte merkkleur; dit is alleen voor tekst
// en iconen. Doel 5,2 tegen de paginakleur: kaarten en accenttinten (avatars
// met initialen, gekozen chips) zijn net iets donkerder, en daar moet het
// nog steeds 4,5 halen (gemeten 12-11).
export const accentTextOn = (accentHex, bgHex, min = 5.2) => {
  const acc = _sanitizeAccent(accentHex);
  if (contrastRatio(acc, bgHex) >= min) return acc;
  const darken = _hexLum(bgHex) > 0.4;
  const [h, s, l] = _rgbHsl(_hexRgb(acc));
  for (let i = 1; i <= 100; i++) {
    const nl = darken ? l - i * 0.01 : l + i * 0.01;
    if (nl < 0 || nl > 1) break;
    const cand = _hslHex(h, s, nl);
    if (contrastRatio(cand, bgHex) >= min) return cand;
  }
  return darken ? "#262626" : "#e9e9e9";
};

// Gekozen knop (tab, chip, segment) = ring zoals de Opslaan-knop: een lijn in
// de knopkleur, een smalle spleet in de paginakleur, dan de vulling (11-12-2026,
// optie B: gekozen knoppen hadden geen zichtbare rand, niet-gekozen wel).
// Binnen de knop getekend (inset), zodat scrollbalken en kaarten met overflow
// hem niet afsnijden en gekozen en niet-gekozen knoppen even groot blijven.
//   bordered: de knop heeft al "1px solid <vulkleur>" als rand; die rand is
//   dan de lijn en de schaduw alleen de spleet.
//   gap: de paginakleur (c.bg).
// Gebruik: boxShadow: on ? selRing(accent, c.bg) : <wat er stond>.
export const selRing = (fill, gap, bordered = true) => bordered
  ? `inset 0 0 0 2px ${gap}`
  : `inset 0 0 0 1px ${fill}, inset 0 0 0 3px ${gap}`;

// Inktkleur voor tekst BOVENOP een accentvlak (knoppen, actieve chips).
// Het thematoken btnOnDark is donkere inkt — prima op goud, onleesbaar op een
// donker accent (espresso, of het genormaliseerde inkt-accent hierboven).
// Boven ~0.25 luminantie wint donkere inkt (goud = 0.42 blijft dus zoals het
// was), daaronder warmwit.
export const onAccentInk = (accentHex, fallbackInk) =>
  _hexLum(accentHex) > 0.25 ? fallbackInk : "#f6f2ec";

// Randkleur voor GEVULDE accentvlakken (knoppen/chips) die anders in de
// achtergrond verdwijnen: wit accent op licht thema krijgt een zachte donkere
// outline (Faisals "witte pillen met randje", 27-08), zwart accent op donker
// thema een lichte. Al het andere: "transparent" (geen zichtbare rand).
export const accentEdge = (raw, themeName) => {
  const L = _hexLum(_sanitizeAccent(raw));
  if (themeName === "light" && L > 0.72) return "rgba(0,0,0,0.28)";
  if (themeName === "dark" && L < 0.05) return "rgba(255,255,255,0.38)";
  return "transparent";
};

// Pull-to-refresh voor de eigen app (verzoek 28-08): bovenaan de pagina
// omhoog trekken toont een pijl die volloopt; voorbij de drempel loslaten
// herlaadt de pagina — mét verse data én, na een deploy, de nieuwste versie.
// Alleen op touch-apparaten; luisteraars zijn passive en de indicator is
// pointer-events:none, dus scrollen/vegen blijft exact zoals het was. Houdt
// rekening met geneste scroll-containers (Instellingen): een voorouder die
// zelf nog gescrold staat blokkeert het gebaar.
// iOS laat na het toetsenbord (soms) alle position:fixed-elementen op een
// verschoven plek hangen tot de eerstvolgende scroll — de onderbalk "zweeft"
// dan midden in beeld (TTNB, 29-08). EERSTE poging was een klem die
// style.bottom actief op de visual-viewport-gap zette; die maakte het ERGER:
// als iOS het keyboard-dismiss-event inslikte bleef ónze verschuiving staan
// en zetten wij de balk zelf middenin het scherm. Nieuwe aanpak kan per
// definitie niets verplaatsen: we raken de styling nooit aan en geven iOS
// alleen een onzichtbaar 1px-scroll-duwtje ("nudge") op de momenten waarop
// het OS hangende fixed-lagen opnieuw ankert — direct na keyboard-dismiss
// (gap zakt van groot naar ~0) en na elke focusout uit een invoerveld.
// Ref-callback op de wrapper van de telefoon-app-schil (OwnerApp/StaffApp,
// alleen op mobiel): zet html.vl-app-shell zolang die schil in beeld is. De
// CSS in makeCSS en het herstel in useVisualBottomLock hangen daaraan, dus
// onboarding, de computer en de publieke pagina's (gewone paginascroll)
// merken er niets van.
export function markAppShell(el) {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("vl-app-shell", !!el);
}

export function useVisualBottomLock() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const vv = window.visualViewport;
    const root = document.documentElement;
    let prevGap = 0;
    let t = 0;
    let healT = 0;
    let touching = 0;
    let lastTouchAt = 0;
    const nudge = () => {
      try { window.scrollBy(0, 1); window.scrollBy(0, -1); } catch { /* stil */ }
    };
    const NO_KEYBOARD = /^(button|checkbox|radio|range|color|file|submit|reset|image)$/i;
    const isEditable = (el) => {
      const tag = el && el.tagName;
      return !!el && (el.isContentEditable || tag === "TEXTAREA" || tag === "SELECT" || (tag === "INPUT" && !NO_KEYBOARD.test(el.type || "")));
    };
    // Herstel voor de telefoon-app-schil (11-12-2026): daar staat de pagina
    // altijd op 0 en scrolt alleen .vl-app-scroll. Is het venster toch
    // verschoven (veeg over een balk, iOS-viewportfout na het toetsenbord,
    // scrollIntoView), dan zet dit hem terug op 0. Niet tijdens een aanraking,
    // niet met het toetsenbord open of een invoerveld actief (dan verschuift
    // iOS het venster juist om het veld te tonen), niet ingezoomd. Doet niets
    // als er niets verschoven is, dus een vloeiende scroll in de inhoud wordt
    // nooit onderbroken (de reden voor het smalle focusout-duwtje hieronder).
    const inShell = () => root.classList.contains("vl-app-shell");
    const keyboardUp = () => !!vv && window.innerHeight - vv.height > 80;
    const heal = () => {
      // Een vinger op het scherm wacht het herstel af. Komt het einde van de
      // aanraking nooit binnen (element tijdens de aanraking weggehaald, of iOS
      // nam de veeg over als thuisgebaar), dan telt hij na 2,5 s stilte niet meer.
      const fingerDown = touching > 0 && Date.now() - lastTouchAt < 2500;
      if (!inShell() || fingerDown || keyboardUp() || isEditable(document.activeElement)) return;
      if (vv && vv.scale > 1.01) return;
      const shifted = Math.abs(window.scrollY || 0) > 0.5 || (!!vv && vv.offsetTop > 0.5);
      if (!shifted) return;
      try { window.scrollTo(0, 0); } catch { /* stil */ }
      nudge();
    };
    const healSoon = (ms) => { clearTimeout(healT); healT = setTimeout(heal, ms); };
    const onChange = () => {
      if (!vv) return;
      const gap = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      if (prevGap > 40 && gap < 8) {
        clearTimeout(t);
        t = setTimeout(nudge, 80);
      }
      prevGap = gap;
      if (inShell()) healSoon(300);
    };
    // Het duwtje alleen na een invoerveld (daar hoort het toetsenbord bij).
    // Verliest een knop of link de focus, dan gaf het duwtje 250 ms later een
    // scrollBy die een vloeiende scroll halverwege afbrak (Instellingen: een
    // sectie in de lijst links had twee klikken nodig, 11-12-2026). In de
    // app-schil kijkt het herstel wél na elke focusout: dat doet alleen iets
    // als de pagina echt verschoven staat.
    const onFocusOut = (e) => {
      if (inShell()) healSoon(250);
      if (!isEditable(e.target)) return;
      clearTimeout(t); t = setTimeout(nudge, 250);
    };
    const onTouch = (e) => {
      touching = e.touches ? e.touches.length : 0;
      lastTouchAt = Date.now();
      if (touching) clearTimeout(healT);
      else if (inShell()) healSoon(400);
    };
    const onTouchMove = () => { lastTouchAt = Date.now(); };
    const onScroll = () => { if (!touching && inShell()) healSoon(300); };
    // Terug in de app (of weg): een eventuele oude aanraking telt niet meer.
    const onShow = () => {
      touching = 0;
      if (document.visibilityState !== "hidden" && inShell()) healSoon(150);
    };
    if (vv) {
      vv.addEventListener("resize", onChange);
      vv.addEventListener("scroll", onChange);
    }
    document.addEventListener("focusout", onFocusOut, true);
    window.addEventListener("touchstart", onTouch, { passive: true, capture: true });
    window.addEventListener("touchend", onTouch, { passive: true, capture: true });
    window.addEventListener("touchcancel", onTouch, { passive: true, capture: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true, capture: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearTimeout(t);
      clearTimeout(healT);
      if (vv) {
        vv.removeEventListener("resize", onChange);
        vv.removeEventListener("scroll", onChange);
      }
      document.removeEventListener("focusout", onFocusOut, true);
      window.removeEventListener("touchstart", onTouch, { capture: true });
      window.removeEventListener("touchend", onTouch, { capture: true });
      window.removeEventListener("touchcancel", onTouch, { capture: true });
      window.removeEventListener("touchmove", onTouchMove, { capture: true });
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);
}

// Omlaag trekken om te vernieuwen (mobiele app-schil). Een dekkend label in de
// stijl van de meldingen: een ring die in de salonkleur volloopt terwijl je
// trekt, met tekst die zegt wat er gebeurt (trekken, loslaten, vernieuwen).
// Vroeger een doorzichtig rondje met een pijl: de achtergrond was de 3%-
// kaartkleur en het ding vervaagde mee met de trekafstand (Faisal 11-12-2026).
// Alles gaat via refs, zodat een veeg geen React-render per beweging kost.
const PTR_CIRC = 2 * Math.PI * 8;
export function PullToRefresh({ lang = "nl", accent }) {
  const { colors: c } = useTheme();
  const boxRef = useRef(null);
  const ringRef = useRef(null);
  const arcRef = useRef(null);
  const labelRef = useRef(null);
  const L = (nl, en, es) => (lang === "es" ? es : lang === "en" ? en : nl);
  const labels = {
    pull: L("Trek om te vernieuwen", "Pull to refresh", "Desliza para actualizar"),
    ready: L("Loslaten om te vernieuwen", "Release to refresh", "Suelta para actualizar"),
    busy: L("Vernieuwen…", "Refreshing…", "Actualizando…"),
  };
  const tone = accent || c.text;
  const labelsRef = useRef(labels);
  const toneRef = useRef(tone);
  useEffect(() => { labelsRef.current = labels; toneRef.current = tone; });
  useEffect(() => {
    if (typeof window === "undefined" || !("ontouchstart" in window)) return;
    const box = boxRef.current;
    const ring = ringRef.current;
    const arc = arcRef.current;
    const label = labelRef.current;
    if (!box || !ring || !arc || !label) return;
    const st = { startY: 0, startX: 0, armed: false, pull: 0, busy: false, mode: "" };
    const TRIGGER = 46; // gedempte trekafstand (≈110px vinger)
    const scrolledAncestor = (el) => {
      let n = el;
      while (n && n !== document.body) {
        if (n.scrollHeight > n.clientHeight + 4) {
          const oy = getComputedStyle(n).overflowY;
          if ((oy === "auto" || oy === "scroll") && n.scrollTop > 0) return true;
        }
        n = n.parentElement;
      }
      return false;
    };
    // Een open venster (afspraak toevoegen, betalen, kassa…) is een fixed
    // overlay over de pagina. Omlaag vegen op zo'n kaart herlaadde de pagina en
    // gooide het half ingevulde formulier weg (SH-03). Binnen een dialoog of een
    // position:fixed-laag wordt het gebaar daarom nooit gewapend.
    const insideOverlay = (el) => {
      let n = el && el.nodeType === 1 ? el : el?.parentElement;
      while (n && n !== document.body && n !== document.documentElement) {
        if (n.getAttribute("role") === "dialog" || n.getAttribute("aria-modal") === "true") return true;
        if (getComputedStyle(n).position === "fixed") return true;
        n = n.parentElement;
      }
      return false;
    };
    // Het label komt net onder de kopbalk van de eigenaar-app tevoorschijn;
    // zonder kopbalk (medewerker-app) net onder de statusbalk.
    const placeUnderHeader = () => {
      const h = document.querySelector("[data-app-header]");
      const b = h ? h.getBoundingClientRect().bottom : 0;
      box.style.top = b > 0 ? `${Math.round(b)}px` : "env(safe-area-inset-top, 0px)";
    };
    const setMode = (m) => {
      if (st.mode === m) return;
      st.mode = m;
      label.textContent = labelsRef.current[m] || "";
      // Ver genoeg getrokken: de tekst licht op in de salonkleur.
      label.style.color = m === "pull" ? "" : toneRef.current;
      box.dataset.state = m;
      if (m === "ready") { try { navigator.vibrate?.(8); } catch { /* geen trilfunctie */ } }
    };
    const draw = (p) => {
      const prog = Math.max(0, Math.min(1, p / TRIGGER));
      box.style.opacity = p <= 0 ? "0" : String(Math.min(1, p / 12));
      const scale = st.mode === "ready" || st.mode === "busy" ? 1.03 : 0.94 + 0.06 * prog;
      box.style.transform = `translate(-50%, ${Math.round(12 - (1 - prog) * 22)}px) scale(${scale})`;
      arc.style.strokeDashoffset = String(PTR_CIRC * (1 - prog));
    };
    const reset = () => {
      st.armed = false; st.pull = 0;
      draw(0);
      setMode("pull");
    };
    const onStart = (e) => {
      if (st.busy) return;
      if (window.scrollY > 0 || insideOverlay(e.target) || scrolledAncestor(e.target)) { st.armed = false; return; }
      const t = e.touches[0];
      st.startY = t.clientY; st.startX = t.clientX; st.armed = true; st.pull = 0;
      placeUnderHeader();
      setMode("pull");
    };
    const onMove = (e) => {
      if (!st.armed || st.busy) return;
      const t = e.touches[0];
      const dy = t.clientY - st.startY;
      const dx = Math.abs(t.clientX - st.startX);
      if (dy <= 0 || window.scrollY > 0 || dx > Math.abs(dy)) { reset(); return; }
      st.pull = dy * 0.42;
      setMode(st.pull >= TRIGGER ? "ready" : "pull");
      draw(st.pull);
    };
    const onEnd = () => {
      if (!st.armed || st.busy) return;
      if (st.pull >= TRIGGER) {
        st.busy = true;
        setMode("busy");
        draw(TRIGGER);
        // Draaiende boog: een kwart van de ring, rond en rond.
        arc.style.strokeDasharray = `${PTR_CIRC * 0.28} ${PTR_CIRC}`;
        arc.style.strokeDashoffset = "0";
        ring.style.animation = "vlPtrSpin 0.8s linear infinite";
        window.location.reload();
      } else {
        reset();
      }
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd, { passive: true });
    window.addEventListener("touchcancel", reset, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", reset);
    };
  }, []);
  return (
    <div ref={boxRef} aria-hidden="true" data-ptr data-state="pull" style={{
      position: "fixed", top: "env(safe-area-inset-top, 0px)", left: "50%",
      transform: "translate(-50%, -10px) scale(0.94)", opacity: 0, zIndex: 420,
      display: "flex", alignItems: "center", gap: 9,
      padding: "9px 16px 9px 12px", borderRadius: 14,
      background: c.bg, border: `1px solid ${c.border}`,
      boxShadow: "0 6px 22px rgba(0,0,0,0.16)",
      color: c.text, fontSize: 13, fontWeight: 500, whiteSpace: "nowrap",
      fontFamily: "var(--body-font, 'Jost', sans-serif)",
      pointerEvents: "none", transition: "opacity 0.12s, transform 0.08s ease-out",
    }}>
      <style>{`@keyframes vlPtrSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
      <svg ref={ringRef} width="18" height="18" viewBox="0 0 20 20" style={{ flexShrink: 0, display: "block" }}>
        <circle cx="10" cy="10" r="8" fill="none" stroke={c.border} strokeWidth="2.4" />
        <circle ref={arcRef} cx="10" cy="10" r="8" fill="none" stroke={tone} strokeWidth="2.4" strokeLinecap="round"
          strokeDasharray={PTR_CIRC} strokeDashoffset={PTR_CIRC} transform="rotate(-90 10 10)" />
      </svg>
      <span ref={labelRef}>{labels.pull}</span>
    </div>
  );
}

// Geldt deze blokkade-rij (staff_day_overrides) op deze datum? Eenmalige
// rijen matchen exact op hun datum; terugkerende rijen (weekday 0-6 gezet,
// "elke zondag") gelden elke week op die weekdag VANAF hun ankerdatum.
// dateStr = "YYYY-MM-DD"; lokale parsing zodat de weekdag niet UTC-schuift.
// Aandeel van één stylist in de prijs van een afspraak.
//
// Een gecombineerde boeking (BIAB bij Esther + pedicure bij Lady) is ÉÉN rij
// met één service_price. Tot 05-09-2026 telde die hele prijs mee in de
// omzet van elke betrokken stylist, dus Esther + Lady samen = 2× de boeking.
// Sinds die dag zet book-appointment (en "+ Afspraak" van de eigenaar) per
// deel een brutoprijs in service_breakdown. Hier: som van háár delen, naar
// rato geschaald naar de eindprijs — zo worden korting en producten evenredig
// verdeeld en tellen de aandelen van alle stylisten samen precies op tot de
// boeking. Zonder prijzen per deel (oudere boekingen, staff-app-invoer) of met
// maar één stylist: de hele prijs, zoals voorheen. De salon-totalen gebruiken
// dit NIET — die tellen gewoon service_price.
// Prijs per DEEL van een (gecombineerde) boeking, in de volgorde van
// service_breakdown. Boekingen sinds 07-09-2026 dragen per deel een
// brutoprijs (`price`); oudere niet — dan reconstrueren we 'm uit de
// catalogus via het label dat book-appointment schrijft: "<dienst> — <variant>
// + <extra>, <extra>", met de prijs per medewerker (price_overrides) als die
// bestaat. Zijn alle delen bekend, dan worden ze naar rato geschaald naar de
// eindprijs (korting en producten evenredig verdeeld) en klopt de som exact.
// Eén onbekend deel → null: de kaart toont dan alleen het totaal, liever
// niets dan een verkeerd getal. Aanleiding TTNB 09-09 (Esther): manicure bij
// haar, pedicure bij Lady, klant rekent per stylist af — elk deel zijn prijs.
const normLabel = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const catalogPartPrice = (p, services, staff) => {
  const svc = (services || []).find(s => s.id === p?.service_id);
  if (!svc) return null;
  const label = String(p?.label || "");
  // De dienstnaam zelf mag gewone streepjes bevatten ("Minimale design - BIAB"),
  // dus splitsen op de em-dash vóór de variant en op " + " vóór de extra's.
  const dash = label.indexOf(" — ");
  const head = dash >= 0 ? label.slice(0, dash) : label;
  const rest = dash >= 0 ? label.slice(dash + 3) : "";
  const src = dash >= 0 ? rest : head;
  const plus = src.indexOf(" + ");
  const variantName = dash >= 0 ? (plus >= 0 ? src.slice(0, plus) : src) : "";
  const extrasStr = plus >= 0 ? src.slice(plus + 3) : "";
  const same = (x, name) => normLabel(x?.name_nl) === name || normLabel(x?.name_en) === name || normLabel(x?.name_es) === name;
  let variant = null;
  if (variantName) {
    variant = (svc.variants || []).find(v => same(v, normLabel(variantName))) || null;
    if (!variant) return null;
  }
  const member = (staff || []).find(m => m.id === p?.staff_id);
  const override = (member?.price_overrides || []).find(o => o.service_id === svc.id && (variant ? o.variant_id === variant.id : !o.variant_id));
  let price = override ? parseFloat(override.price) : (variant ? parseFloat(variant.price) : parseFloat(svc.price));
  if (!Number.isFinite(price)) return null;
  if (extrasStr) {
    for (const raw of extrasStr.split(", ")) {
      // Per-stuk-extra's staan er als "Kapotte nagel ×2".
      const qm = raw.match(/\s*×\s*(\d+)\s*$/);
      const name = qm ? raw.slice(0, qm.index) : raw;
      const ex = (svc.extras || []).find(e => same(e, normLabel(name)));
      if (!ex) return null;
      price += (parseFloat(ex.price) || 0) * (qm ? Math.max(1, parseInt(qm[1]) || 1) : 1);
    }
  }
  return Math.round(price * 100) / 100;
};
export const partPricesOf = (a, services = [], staff = []) => {
  const bd = Array.isArray(a?.service_breakdown) ? a.service_breakdown : [];
  if (bd.length === 0) return null;
  // Producten die op de afspraak zijn aangeslagen zitten in service_price maar
  // horen niet bij de behandelingen: eraf, anders slokken de delen ze op.
  const productsSum = (Array.isArray(a?.products) ? a.products : []).reduce((s, it) => s + (parseFloat(it?.price) || 0) * (parseInt(it?.qty) || 1), 0);
  const total = Math.max(0, (parseFloat(a?.service_price || 0) || 0) - productsSum);
  const raw = bd.map(p => {
    const stored = parseFloat(p?.price);
    return Number.isFinite(stored) ? stored : catalogPartPrice(p, services, staff);
  });
  if (raw.some(v => v == null || !Number.isFinite(v))) return null;
  const gross = raw.reduce((s, v) => s + v, 0);
  if (gross <= 0) return null;
  const scaled = raw.map(v => Math.round((v / gross) * total * 100) / 100);
  const diff = Math.round((total - scaled.reduce((s, v) => s + v, 0)) * 100) / 100;
  scaled[scaled.length - 1] = Math.round((scaled[scaled.length - 1] + diff) * 100) / 100;
  return scaled;
};
// Aandeel van één stylist in een gecombineerde boeking (som van háár delen).
// `services`/`staff` zijn optioneel: zonder catalogus alleen opgeslagen
// deelprijzen, zoals voorheen. Eén stylist of geen delen → de hele prijs.
export const staffShareOf = (a, staffId, services, staff) => {
  const total = parseFloat(a?.service_price || 0) || 0;
  if (!staffId) return total;
  const bd = Array.isArray(a?.service_breakdown) ? a.service_breakdown : [];
  if (bd.length < 2) return total;
  const stylists = new Set(bd.map(p => p.staff_id).filter(Boolean));
  if (stylists.size < 2) return total;
  const parts = partPricesOf(a, services, staff);
  if (!parts) return total;
  const mine = bd.reduce((s, p, i) => s + (p.staff_id === staffId ? parts[i] : 0), 0);
  return Math.round(mine * 100) / 100;
};
// Label van één deel van een boeking, MET de extra's. Het opgeslagen
// deel-label (service_breakdown[i].label) was tot 30-09-2026 "dienst — variant"
// zonder extra's, terwijl service_name ze wél heeft ("… (Esther) + Gel x/Biab
// verlenging"). Esther (TTNB): "in de e-mail staan de extra's die ze heeft
// toegevoegd, in de website niet". book-appointment zet ze sinds 30-09 ook in
// het deel-label; voor oudere boekingen halen we ze uit service_name: het
// i-de stuk (gescheiden door " · "), zonder de "(stylist)"-toevoeging en zonder
// een kortingscode "[CODE]" aan het eind. Klopt dat stuk niet met het
// opgeslagen label (bewerkte naam), dan gewoon het opgeslagen label.
export const partLabelOf = (a, i, staff = []) => {
  const bd = Array.isArray(a?.service_breakdown) ? a.service_breakdown : [];
  const base = String(bd[i]?.label || "");
  const full = String(a?.service_name || "").split(" · ")[i];
  if (!full) return base || String(a?.service_name || "");
  let s = full.replace(/\s\[[^\]]*\]$/, "");
  const names = (staff || []).map((m) => (typeof m === "string" ? m : m?.name)).filter(Boolean);
  for (const n of names) {
    const tag = ` (${n})`;
    const k = s.lastIndexOf(tag);
    if (k >= 0 && (k + tag.length === s.length || s.slice(k + tag.length).startsWith(" + "))) { s = s.slice(0, k) + s.slice(k + tag.length); break; }
  }
  if (base && !s.startsWith(base)) return base;
  return s || base;
};
// Rapportregel voor ÉÉN stylist: bij een gecombineerde boeking alleen háár
// behandeling(en), haar naam, haar begintijd en haar bedrag. Zonder dit stond
// in het maandoverzicht van Esther de hele boeking van Chanty ("Esther, Lady",
// beide behandelingen, €125) terwijl alleen de BIAB van €67 van haar was
// (TTNB, 30-09-2026). Eén stylist op de boeking → alleen het bedrag (= totaal).
export const staffScopedRow = (a, staffId, staffName, services, staff) => {
  const row = { ...a, service_price: staffShareOf(a, staffId, services, staff) };
  const bd = Array.isArray(a?.service_breakdown) ? a.service_breakdown : [];
  const staffCount = new Set(bd.map(p => p.staff_id).filter(Boolean)).size;
  if (staffCount < 2) return row;
  // Korting (omzetrapport toont hem per regel sinds 31-10-2026) naar rato van
  // haar aandeel, net als de prijs; anders stond de hele korting van een
  // gedeelde boeking bij elke stylist.
  const disc = parseFloat(a?.discount_amount) || 0;
  const total = parseFloat(a?.service_price) || 0;
  if (disc > 0) row.discount_amount = Math.round((total > 0 ? disc * (row.service_price / total) : disc / staffCount) * 100) / 100;
  // Haar aandeel komt uit partPricesOf, en dat haalt de producten er juist af.
  // Bleven de producten van de hele boeking op de rij staan, dan boekte
  // linesFromSale ze als háár productverkoop en zette ze alleen "aandeel min
  // producten" als behandeling (verkeerde btw per tarief, soms negatief, en
  // hetzelfde product bij elke stylist). Valt staffShareOf terug op het
  // totaal (onbekend deel), dan horen de producten er wél bij en blijven ze.
  if (staffId && partPricesOf(a, services, staff)) row.products = [];
  const mine = bd.map((p, i) => ({ p, i })).filter(({ p }) => p.staff_id === staffId);
  if (mine.length === 0) return row;
  const label = mine.map(({ i }) => partLabelOf(a, i, [...(staff || []), staffName])).filter(Boolean).join(" · ");
  if (label) row.service_name = label;
  if (staffName) row.staff_name = staffName;
  const m = /^(\d{1,2}):(\d{2})/.exec(String(a.time || ""));
  const off = parseInt(mine[0].p.offset_min) || 0;
  if (m && off > 0) {
    const t = parseInt(m[1]) * 60 + parseInt(m[2]) + off;
    row.time = `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
  }
  const dur = mine.reduce((s, { p }) => s + (parseInt(p.duration) || 0), 0);
  if (dur > 0) row.service_duration = dur;
  return row;
};

// Betaald bedrag per afspraak. appointments.amount_paid (sinds 07-09-2026) is
// het totaal ontvangen bedrag; oudere rijen hebben NULL en vallen terug op
// paid_at (gezet = alles betaald, anders niets). Open bedrag > 0 = er staat nog
// geld uit, bv. €45 vooruitbetaald op een behandeling die in de salon €75
// werd; < 0 = te veel betaald, de salon moet terugbetalen. paid_at blijft de
// betekenis "volledig betaald" houden.
export const paidAmountOf = (a) => {
  if (!a) return 0;
  if (a.amount_paid != null && a.amount_paid !== "") return Math.max(0, parseFloat(a.amount_paid) || 0);
  return a.paid_at ? (parseFloat(a.service_price || 0) || 0) : 0;
};
export const outstandingOf = (a) => Math.round(((parseFloat(a?.service_price || 0) || 0) - paidAmountOf(a)) * 100) / 100;
// Late annulering (03-12-2026): status cancelled met reden late_cancel; de
// vergoeding staat dan in late_cancel_fee (trigger), bij een no-show in
// no_show_fee. feeOfAppt geeft het bedrag voor beide, anders 0.
export const isLateCancel = (a) => !!a && a.status === "cancelled" && a.cancellation_reason === "late_cancel";
export const feeOfAppt = (a) => Math.round((parseFloat(a?.status === "no_show" ? a?.no_show_fee : (isLateCancel(a) ? a?.late_cancel_fee : 0)) || 0) * 100) / 100;

// ── Klantenrekening (25-09-2026, My Whims and More: "ora un hende ta paga
// despues mi por pone den standby? Dus credit?") ─────────────────────────
// Open post = afgerond, nog niet (volledig) betaald, én bewust open gelaten:
// "op rekening" (kassa), een betaalverzoek, of "Later / factuur" (method
// null). Oude rijen met "on-arrival", pin of contant zonder paid_at zijn in
// de salon betaald vóórdat paid_at bestond — die tellen niet als schuld.
export const OPEN_PAY_METHODS = new Set(["account", "online", "", null]);
export const isOpenReceivable = (a) => !!a && a.status === "completed" && a.invoice_view_state !== "deleted"
  && OPEN_PAY_METHODS.has(a.payment_method ?? null) && outstandingOf(a) > 0.005;
// Sleutel waarop open posten per klant worden opgeteld: het e-mailadres op de
// rij (zoals de Klantenlijst), anders de naam.
export const receivableKeyOf = (a) => {
  const e = String(a?.client_email || "").trim().toLowerCase();
  return e ? `mail:${e}` : `name:${String(a?.client_name || "").trim().toLowerCase()}`;
};
// "7 maanden geleden" / "3 weken geleden" / "vandaag": ouderdom van een post,
// zoals Sara Salon het toonde in haar lijst "te ontvangen".
export const ageLabel = (dateStr, lang = "nl") => {
  const d = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(d.getTime())) return "";
  const days = Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
  const L = (nl, en, es) => (lang === "es" ? es : lang === "en" ? en : nl);
  if (days === 0) return L("vandaag", "today", "hoy");
  if (days === 1) return L("gisteren", "yesterday", "ayer");
  if (days < 14) return L(`${days} dagen geleden`, `${days} days ago`, `hace ${days} días`);
  if (days < 61) { const w = Math.floor(days / 7); return L(`${w} weken geleden`, `${w} weeks ago`, `hace ${w} semanas`); }
  const m = Math.floor(days / 30.44);
  if (m < 24) return L(`${m} maanden geleden`, `${m} months ago`, `hace ${m} meses`);
  const y = Math.floor(days / 365.25);
  return L(`${y} jaar geleden`, `${y} years ago`, `hace ${y} años`);
};
// Bij een prijswijziging (Bewerk, product erbij): is het nog "volledig
// betaald"? Niets betaald → niets aanpassen. Wel betaald: paid_at weg zodra er
// weer iets openstaat, en (opnieuw) gezet als het betaalde bedrag de nieuwe
// prijs dekt. amount_paid zelf verandert hier nooit.
export const paymentPatchForPrice = (a, newPrice) => {
  const paid = paidAmountOf(a);
  if (paid <= 0) return {};
  const open = Math.round(((parseFloat(newPrice) || 0) - paid) * 100) / 100;
  if (open > 0.005) return { paid_at: null, amount_paid: paid };
  return { paid_at: a?.paid_at || new Date().toISOString(), amount_paid: paid };
};

export const blockAppliesOn = (b, dateStr) => {
  if (!b || !dateStr) return false;
  if (b.weekday == null) return b.date === dateStr;
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return false;
  return new Date(y, m - 1, d).getDay() === b.weekday && dateStr >= b.date;
};
// `rawAccent` is het (eventueel via readableAccent genormaliseerde) accent
// voor tekst/tinten/randen; `surfaceRaw` is de ONbewerkte merkkleur voor
// gevulde knoppen en chips — een "witte" salon houdt zo witte pillen, met een
// automatische outline (accentEdge) zodat ze niet in de achtergrond wegvallen.
const makeCSS = (rawAccent, c = THEMES.dark, surfaceRaw = rawAccent, themeName = null, textRaw = rawAccent, appRing = false) => {
  const accent = _sanitizeAccent(rawAccent);
  // Accent als tekst/icoon (accentTextOn); standaard gelijk aan accent, de
  // boekingspagina geeft een leesbare variant mee (Layout textAccent).
  const accentInk = _sanitizeAccent(textRaw);
  const onAccent = onAccentInk(accent, c.btnOnDark);
  const surface = _sanitizeAccent(surfaceRaw);
  const surfaceInk = onAccentInk(surface, c.btnOnDark);
  const edge = accentEdge(surface, themeName || (c === THEMES.light ? "light" : "dark"));
  // Voor rules die al een border hebben: randkleur = outline of gewoon de vulkleur.
  const surfaceBorder = edge === "transparent" ? surface : edge;
  return `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html { -webkit-text-size-adjust: 100%; overflow-x: clip; }
  body { overscroll-behavior: none; overflow-x: clip; }
  /* Telefoon-app-schil van eigenaar en medewerker (html.vl-app-shell, gezet
     door markAppShell). Daar scrolt alleen .vl-app-scroll; de pagina zelf hoort
     nooit te bewegen. Vegen over de onderbalk of de kopbalk ging naar de pagina
     en liet in de thuisscherm-app de hele schil ~125px omhoog hangen (Faisal
     11-12-2026, Kassa). Drie dingen:
     - overscroll-behavior op <html>: WebKit leest dat voor de pagina alleen
       daar (de regel op body hierboven doet voor de pagina niets);
     - min-height 0 i.p.v. 100vh uit index.css: op iOS is 100vh de grote
       viewport, dus kon de pagina hoger worden dan de 100dvh-schil;
     - touch-action: none op de balken buiten het scrollgebied: een veeg daar
       start geen pagina-scroll meer, tikken werkt gewoon. */
  html.vl-app-shell { overscroll-behavior: none; }
  html.vl-app-shell, html.vl-app-shell body, html.vl-app-shell #root { min-height: 0; }
  html.vl-app-shell [data-mobile-nav], html.vl-app-shell [data-app-header], html.vl-app-shell [data-more-sheet] { touch-action: none; }
  ::-webkit-scrollbar { width: 0; height: 0; }
  /* Zichtbare schuifbalk voor een lijst die binnen een vast vak schuift
     (kassa-raster, 21-09-2026). Overal elders blijven schuifbalken verborgen
     (regel hierboven). Duim = tekstkleur op 30% (50% bij aanwijzen): c.text is
     hex, dus daar mag een alfa achter; de tekstgrijzen zelf (rgba, 55-70%)
     waren te zwaar voor een schuifbalk. */
  .vl-scroll::-webkit-scrollbar { width: 8px; height: 8px; }
  .vl-scroll::-webkit-scrollbar-track { background: transparent; }
  .vl-scroll::-webkit-scrollbar-thumb { background: ${c.text}4d; border-radius: 8px; }
  .vl-scroll::-webkit-scrollbar-thumb:hover { background: ${c.text}80; }
  @supports not selector(::-webkit-scrollbar) { .vl-scroll { scrollbar-width: thin; scrollbar-color: ${c.text}4d transparent; } }
  /* Dashboard op de computer: zichtbare schuifbalken overal waar iets schuift
     (Faisal 21-09-2026: "add the scroll bar to the whole dashboard where ever
     its needed"). De regel hierboven verbergt ook de paginabalk, dus een lange
     pagina of een lang venster was alleen met het muiswiel door te komen.
     OwnerApp, StaffApp en AdminDashboard zetten html.vl-bars (hook
     useDashboardScrollbars); de publieke boekingspagina en de website blijven
     zoals ze waren. Alleen VERTICAAL: height 0 houdt de horizontale veegstroken
     (chips, dagstrook, tabellen) balkloos. Alleen met muis/trackpad: op touch
     veeg je. De vaste goot (scrollbar-gutter) voorkomt dat de pagina 12px
     verspringt tussen een korte en een lange pagina. */
  @media (hover: hover) and (pointer: fine) {
    /* Paginabalk: Chrome zoekt de stijl EERST op <body> en pas daarna op
       <html>; de algemene verberg-regel raakt body ook, dus alleen html
       stylen levert een balk van 0px op. Daarom beide. */
    html.vl-bars { scrollbar-gutter: stable; }
    html.vl-bars::-webkit-scrollbar, html.vl-bars > body::-webkit-scrollbar { width: 12px; height: 0; }
    html.vl-bars::-webkit-scrollbar-track, html.vl-bars > body::-webkit-scrollbar-track { background: transparent; }
    html.vl-bars::-webkit-scrollbar-thumb, html.vl-bars > body::-webkit-scrollbar-thumb { background-color: ${c.text}4d; border-radius: 8px; border: 3px solid transparent; background-clip: padding-box; }
    html.vl-bars::-webkit-scrollbar-thumb:hover, html.vl-bars > body::-webkit-scrollbar-thumb:hover { background-color: ${c.text}80; }
    html.vl-bars body *::-webkit-scrollbar { width: 8px; height: 0; }
    html.vl-bars body *::-webkit-scrollbar-track { background: transparent; }
    html.vl-bars body *::-webkit-scrollbar-thumb { background-color: ${c.text}4d; border-radius: 8px; }
    html.vl-bars body *::-webkit-scrollbar-thumb:hover { background-color: ${c.text}80; }
    @supports not selector(::-webkit-scrollbar) { html.vl-bars, html.vl-bars * { scrollbar-width: thin; scrollbar-color: ${c.text}4d transparent; } }
  }
  input, textarea, select { outline: none; font-family: var(--body-font, 'Jost', sans-serif); }
  @keyframes fadeUp { from { opacity:0; transform:translateY(14px); } to { opacity:1; transform:translateY(0); } }
  @keyframes pulse { 0%, 100% { opacity: 0.4; } 50% { opacity: 0.8; } }
  @keyframes scaleIn { from { opacity:0; transform:scale(0.96); } to { opacity:1; transform:scale(1); } }
  @keyframes spin { from { transform:rotate(0deg); } to { transform:rotate(360deg); } }
  .fade-up { animation: fadeUp 0.38s cubic-bezier(0.16,1,0.3,1) both; }
  .scale-in { animation: scaleIn 0.3s cubic-bezier(0.16,1,0.3,1) both; }

  .btn-primary {
    background: ${surface}; color: ${surfaceInk}; border: 1px solid ${surfaceBorder}; border-radius: 8px;
    padding: 15px 28px; font-family: var(--body-font, 'Jost', sans-serif); font-size: 13px; font-weight: 600;
    letter-spacing: 0.08em; text-transform: uppercase; cursor: pointer; width: 100%;
    /* iOS: lang indrukken van een knop selecteerde de tekst ernaast en zette
       er een accent-gekleurde selectie-cursor bij ("het o'tje", TTNB 29-08). */
    -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent;
    transition: all 0.25s cubic-bezier(0.16,1,0.3,1);
  }
  .btn-primary:hover { transform: translateY(-2px); box-shadow: 0 12px 32px ${accent}55; }
  .btn-primary:disabled { opacity: 0.28; cursor: not-allowed; transform: none; box-shadow: none; }
  /* Ziet er uit als "nog niet klaar", maar blijft klikbaar: de klik wijst
     het veld aan dat nog ontbreekt (stap Gegevens). */
  .btn-primary[aria-disabled="true"] { opacity: 0.4; transform: none; box-shadow: none; }
  .btn-primary:focus-visible { outline: 2px solid ${accent}; outline-offset: 2px; }
${appRing ? `
  /* Salon-app (eigenaar + medewerker) en boekingspagina (Layout appRing):
     gevulde knoppen krijgen de ring van de Opslaan-knop, net als gekozen chips
     (selRing): de rand in de knopkleur, binnen een smalle spleet in de
     paginakleur (11-12-2026). Niet op Vellu's eigen website. */
  .btn-primary { box-shadow: inset 0 0 0 2px ${c.bg}; }
  .btn-primary:hover { box-shadow: inset 0 0 0 2px ${c.bg}, 0 12px 32px ${accent}55; }
  .btn-primary:disabled, .btn-primary[aria-disabled="true"] { box-shadow: inset 0 0 0 2px ${c.bg}; }
` : ""}

  .btn-ghost {
    background: transparent; color: ${c.textSub};
    border: 1px solid ${c.borderHover}; border-radius: 8px;
    padding: 11px 20px; font-family: var(--body-font, 'Jost', sans-serif); font-size: 11px; font-weight: 500;
    letter-spacing: 0.07em; text-transform: uppercase; cursor: pointer; transition: all 0.2s;
  }
  .btn-ghost:hover { background: ${c.bgCardHover}; color: ${c.text}; border-color: ${c.borderHover}; }
  .btn-ghost:focus-visible { outline: 2px solid ${accent}; outline-offset: 2px; }

  .input-field {
    background: ${c.inputBg}; border: 1px solid ${c.inputBorder};
    border-radius: 14px; padding: 14px 17px; color: ${c.text};
    font-family: var(--body-font, 'Jost', sans-serif); font-size: 13px; width: 100%; transition: all 0.2s;
  }
  .input-field:focus { border-color: ${accent}88; background: ${c.bgCardHover}; box-shadow: 0 0 0 3px ${accent}18; }
  .input-field::placeholder { color: ${c.textMuted}; }
  /* iOS Safari negeert width/flex op datumvelden zolang appearance native is:
     in een Van/Tot-grid knalt het gevulde veld dan uit zijn kolom en krimpt
     het lege veld tot een pilletje dat eroverheen valt. Appearance uitzetten
     laat iOS de opgegeven breedte respecteren; de min-height compenseert dat
     een leeg veld (iOS toont geen placeholder) anders dichtklapt. */
  /* Tijdvelden idem (Faisal 17-09-2026, iPhone): in "Afspraak verplaatsen"
     stak het veld Nieuwe tijd rechts uit het venster, terwijl de datum
     erboven wel paste — alleen het datumveld had deze regel. iOS centreert
     de tijd bovendien; links uitlijnen houdt hem gelijk aan de datum. */
  .input-field[type="date"],
  .input-field[type="time"],
  .input-field[type="datetime-local"],
  .input-field[type="month"] {
    -webkit-appearance: none; appearance: none;
    min-width: 0; max-width: 100%; box-sizing: border-box; min-height: 47px; text-align: left;
  }
  .input-field[type="date"]::-webkit-date-and-time-value,
  .input-field[type="time"]::-webkit-date-and-time-value,
  .input-field[type="datetime-local"]::-webkit-date-and-time-value,
  .input-field[type="month"]::-webkit-date-and-time-value { text-align: left; min-height: 1.2em; }
  /* Van/Tot-datumpaar: naast elkaar op desktop, gestapeld op telefoons. */
  .vl-datepair { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .vl-datepair.single { grid-template-columns: 1fr; }
  .vl-datepair > div { min-width: 0; }

  .service-card {
    background: ${c.bgCard}; border: 1px solid ${c.border};
    border-radius: 14px; padding: 17px 19px; cursor: pointer; margin-bottom: 10px;
    box-shadow: 0 22px 40px -26px rgba(0,0,0,0.35), 0 2px 4px rgba(0,0,0,0.04);
    transition: all 0.22s cubic-bezier(0.16,1,0.3,1);
  }
  .service-card:hover { border-color: ${accent}44; background: ${accent}08; transform: translateY(-1px); }
  .service-card.sel { border-color: ${accent}99; background: ${accent}14; box-shadow: 0 0 0 1px ${accent}33, 0 4px 20px ${accent}12; }

  .time-chip {
    background: ${c.bgCard}; border: 1px solid ${c.inputBorder};
    border-radius: 8px; padding: 10px 4px; font-size: 11px; font-weight: 500;
    cursor: pointer; transition: all 0.18s; text-align: center; color: ${c.textSub};
  }
  .time-chip:hover { border-color: ${accent}55; color: ${accentInk}; background: ${accent}09; }
  .time-chip.sel { background: ${surface}; border-color: ${surfaceBorder}; color: ${surfaceInk}; font-weight: 600; }

  .day-chip {
    display: flex; flex-direction: column; align-items: center;
    padding: 10px 12px; border-radius: 10px; cursor: pointer; min-width: 44px;
    border: 1px solid transparent; flex-shrink: 0; transition: all 0.2s;
  }
  .day-scroll { -webkit-mask-image: linear-gradient(to right, black 85%, transparent 100%); mask-image: linear-gradient(to right, black 85%, transparent 100%); }
  .day-scroll::-webkit-scrollbar { display: none; }
  .day-chip:hover { background: ${accent}18; border-color: ${accent}44; }
  .day-chip.sel { background: ${surface}; border-color: ${surfaceBorder}; }
  .day-chip.sel span { color: ${surfaceInk} !important; }

  /* Dashboard-restyle 16-09 (mockup akkoord): dezelfde zwevende kaarttaal als
     de website en de boekingspagina — 14px (12px mobiel), zachte schaduw. */
  .appt-card {
    background: ${c.bgCard}; border: 1px solid ${c.border};
    border-radius: 14px; padding: 16px 18px; margin-bottom: 10px; transition: all 0.2s;
    box-shadow: 0 12px 24px -20px rgba(0,0,0,0.35), 0 1px 3px rgba(0,0,0,0.04);
  }
  .appt-card:hover { border-color: ${c.borderHover}; }
  .vl-card {
    background: ${c.bgCard}; border: 1px solid ${c.border}; border-radius: 14px;
    box-shadow: 0 22px 40px -26px rgba(0,0,0,0.35), 0 2px 4px rgba(0,0,0,0.04);
  }
  .vl-ico-tile { width: 34px; height: 34px; border-radius: 9px; background: ${accent}18; color: ${accentInk}; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .vl-tile {
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
    padding: 14px 10px; border-radius: 12px; border: 1px solid ${c.border}; background: ${c.bgCard};
    box-shadow: 0 10px 22px -18px rgba(0,0,0,0.35); cursor: pointer; min-width: 0; min-height: 98px;
    font-family: var(--body-font, 'Jost', sans-serif); font-size: 10.5px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: ${c.textSub}; text-align: center;
    transition: transform 0.2s, border-color 0.2s;
  }
  /* Label: hoogstens twee regels (langere NL/ES-teksten breken af in plaats
     van "PHONE CALEN…"); min-height van de tegel houdt alle tegels even hoog. */
  .vl-tile .vl-tile-label { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.25; max-width: 100%; overflow-wrap: anywhere; }
  /* Afspraakkaart binnen het agenda-paneel (16-09): het paneel is al de kaart. */
  [data-sheet-card] .appt-card { border: none; box-shadow: none; padding: 0; margin: 0; background: transparent; }
  .vl-tile:hover { transform: translateY(-2px); border-color: ${c.borderHover}; }
  .vl-tile.primary { background: ${surface}; color: ${surfaceInk}; border-color: ${surfaceBorder}; }
${appRing ? `  .vl-tile.primary { box-shadow: inset 0 0 0 2px ${c.bg}, 0 10px 22px -18px rgba(0,0,0,0.35); }
` : ""}  .vl-tile .vl-tile-ico { width: 34px; height: 34px; border-radius: 9px; background: ${accent}18; color: ${accentInk}; display: flex; align-items: center; justify-content: center; }
  .vl-tile.primary .vl-tile-ico { background: rgba(255,255,255,0.18); color: ${surfaceInk}; }

  .nav-item {
    display: flex; flex-direction: column; align-items: center; gap: 4px;
    cursor: pointer; padding: 7px 8px; border-radius: 8px; flex: 1; transition: all 0.2s;
  }
  .nav-item:hover { background: ${c.inputBg}; }

  .pay-opt {
    border: 1px solid ${c.inputBorder}; border-radius: 12px; padding: 13px 16px;
    cursor: pointer; transition: all 0.2s; display: flex; align-items: center; gap: 12px;
  }
  .pay-opt:hover { border-color: ${accent}44; background: ${accent}06; }
  .pay-opt.sel { border-color: ${accent}88; background: ${accent}12; }

  .radio { width: 17px; height: 17px; border-radius: 50%; border: 1.5px solid ${c.textMuted}; display: flex; align-items: center; justify-content: center; flex-shrink: 0; transition: all 0.2s; }
  .radio.on { border-color: ${accent}; box-shadow: 0 0 0 3px ${accent}22; }
  .radio.on::after { content:''; width:7px; height:7px; border-radius:50%; background:${accent}; display:block; }

  /* Focus-visible outlines for keyboard navigation */
  .time-chip:focus-visible, .day-chip:focus-visible, .pay-opt:focus-visible,
  .service-card:focus-visible, .nav-item:focus-visible, .salon-pill:focus-visible,
  .photo-thumb:focus-visible, .profile-tab:focus-visible {
    outline: 2px solid ${accent}; outline-offset: 2px;
  }

  .badge { font-size: 10px; font-weight: 600; padding: 3px 10px; border-radius: 6px; letter-spacing: 0.08em; text-transform: uppercase; }
  .badge-confirmed { background: rgba(59,130,246,${c === THEMES.dark ? "0.1" : "0.08"}); color: ${c === THEMES.dark ? "#93c5fd" : "#2563eb"}; border: 1px solid rgba(59,130,246,${c === THEMES.dark ? "0.2" : "0.15"}); }
  .badge-completed { background: rgba(34,197,94,${c === THEMES.dark ? "0.1" : "0.08"}); color: ${c === THEMES.dark ? "#86efac" : "#16a34a"}; border: 1px solid rgba(34,197,94,${c === THEMES.dark ? "0.2" : "0.15"}); }
  .badge-cancelled { background: rgba(239,68,68,${c === THEMES.dark ? "0.1" : "0.08"}); color: ${c === THEMES.dark ? "#f87171" : "#dc2626"}; border: 1px solid rgba(239,68,68,${c === THEMES.dark ? "0.2" : "0.15"}); }
  .badge-pending_payment { background: rgba(245,158,11,${c === THEMES.dark ? "0.12" : "0.1"}); color: ${c === THEMES.dark ? "#fbbf24" : "#b45309"}; border: 1px solid rgba(245,158,11,${c === THEMES.dark ? "0.25" : "0.2"}); }
  .badge-no_show { background: rgba(249,115,22,${c === THEMES.dark ? "0.1" : "0.08"}); color: ${c === THEMES.dark ? "#fb923c" : "#ea580c"}; border: 1px solid rgba(249,115,22,${c === THEMES.dark ? "0.2" : "0.15"}); }

  .confirm-row { display: flex; justify-content: space-between; align-items: center; padding: 10px 0; border-bottom: 1px solid ${c.bgCardHover}; }
  .confirm-row:last-child { border-bottom: none; }

  /* Boekflow (fase 3, 15-09): dezelfde zwevende kaarttaal als de boekingspagina. */
  .flow-card {
    background: ${c.bgCard}; border: 1px solid ${c.border}; border-radius: 14px;
    box-shadow: 0 22px 40px -26px rgba(0,0,0,0.35), 0 2px 4px rgba(0,0,0,0.04);
  }
  .flow-next-slot {
    display: flex; align-items: center; gap: 14px; padding: 14px 16px; margin-bottom: 18px;
    background: ${accent}10; border: 1px solid ${accent}40; border-radius: 14px; transition: border-color 0.2s;
  }
  .flow-next-slot.chosen { border-color: ${accent}; }
  .flow-next-slot-icon { width: 40px; height: 40px; border-radius: 10px; background: ${accent}18; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .flow-next-slot-label { font-size: 10px; font-weight: 600; letter-spacing: 0.1em; text-transform: uppercase; color: color-mix(in srgb, ${accent} 45%, ${c.text}); }
  .flow-next-slot-when { font-size: 14px; font-weight: 500; color: ${c.text}; margin-top: 2px; line-height: 1.3; }
  .flow-next-slot-when b { font-weight: 500; }
  .flow-next-slot-btn {
    flex-shrink: 0; background: ${surface}; color: ${surfaceInk}; border: 1px solid ${surfaceBorder}; border-radius: 8px;
    padding: 10px 16px; font-family: var(--body-font, 'Jost', sans-serif); font-size: 11px; font-weight: 600;
    letter-spacing: 0.08em; text-transform: uppercase; cursor: pointer;
  }
  .flow-next-slot-chosen { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: ${accentInk}; }
  .flow-done { text-align: center; padding-top: 40px; }
  .flow-done-icon { width: 64px; height: 64px; border-radius: 50%; background: ${accent}16; border: 1px solid ${accent}44; display: flex; align-items: center; justify-content: center; margin: 0 auto 18px; }
  .flow-done-card { text-align: left; padding: 6px 20px; margin: 22px auto 20px; max-width: 460px; }
  .flow-done-row { display: flex; align-items: flex-start; gap: 12px; padding: 12px 0; border-bottom: 1px solid ${c.border}; }
  .flow-done-row:last-child { border-bottom: none; }
  .flow-done-row-icon { width: 30px; height: 30px; border-radius: 8px; background: ${accent}14; display: flex; align-items: center; justify-content: center; flex-shrink: 0; margin-top: 1px; }
  .flow-done-row-label { font-size: 10px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: ${c.textLabel}; }
  .flow-done-row-value { font-size: 14px; font-weight: 500; color: ${c.text}; margin-top: 2px; line-height: 1.4; overflow-wrap: anywhere; }
  .flow-done-row-sub { font-size: 12px; color: ${c.textSub}; margin-top: 2px; line-height: 1.4; }
  .flow-done-link { display: inline-block; margin-top: 4px; font-size: 12px; font-weight: 600; color: color-mix(in srgb, ${accent} 45%, ${c.text}); text-decoration: underline; text-decoration-color: ${accent}; text-underline-offset: 3px; }
  .flow-done-actions { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; max-width: 460px; margin: 0 auto 14px; }
  .flow-done-actions .btn-ghost { flex: 1 1 150px; display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 11px 14px; }
  .stat-card { background: ${c.bgCard}; border: 1px solid ${c.border}; border-radius: 14px; padding: 18px 20px; flex: 1; box-shadow: 0 22px 40px -26px rgba(0,0,0,0.35), 0 2px 4px rgba(0,0,0,0.04); }

  .lang-toggle { background: ${c.bgCardHover}; border: 1px solid ${c.inputBorder}; border-radius: 8px; padding: 4px; display: flex; gap: 2px; }
  .lang-btn { padding: 7px 12px; border-radius: 6px; font-family: var(--body-font, 'Jost', sans-serif); font-size: 11px; font-weight: 600; letter-spacing: 0.08em; cursor: pointer; border: none; transition: all 0.2s; text-transform: uppercase; }
  .lang-btn.active { background: ${surface}; color: ${surfaceInk}; box-shadow: inset 0 0 0 1px ${surfaceBorder}, inset 0 0 0 3px ${c.bg}; }
  .lang-btn.inactive { background: transparent; color: ${c.textLabel}; }

  .photo-grid { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 4px; margin-top: 12px; }
  .photo-thumb { width: 68px; height: 68px; border-radius: 12px; object-fit: cover; cursor: pointer; border: 1px solid ${c.border}; flex-shrink: 0; transition: all 0.2s; position: relative; }
  .photo-thumb:hover { transform: scale(1.04); border-color: ${accent}55; }
  .photo-add { width: 68px; height: 68px; border-radius: 12px; border: 1.5px dashed ${accent}44; background: ${accent}06; display: flex; flex-direction: column; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; transition: all 0.2s; gap: 4px; }
  .photo-add:hover { background: ${accent}12; border-color: ${accent}88; }

  .slug-box { background: ${c.inputBg}; border: 1px solid ${c.inputBorder}; border-radius: 14px; padding: 12px 16px; display: flex; justify-content: space-between; align-items: center; }
  .salon-pill { background: ${accent}12; border: 1px solid ${accent}33; border-radius: 14px; padding: 14px 18px; cursor: pointer; transition: all 0.2s; display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
  .salon-pill:hover { background: ${accent}20; border-color: ${accent}66; transform: translateY(-1px); }

  .gallery-overlay { position: fixed; inset: 0; background: ${c.overlay}; display: flex; flex-direction: column; align-items: center; justify-content: center; z-index: 200; padding: 24px; }

  @media (max-width: 520px) {
    .service-card { border-radius: 12px; padding: 15px 16px; }
    .flow-done { padding-top: 24px; }
    .flow-done-card { padding: 4px 16px; }
    .appt-card { padding: 14px 14px; border-radius: 12px; }
    .stat-card { border-radius: 12px; }
    .vl-card { border-radius: 12px; }
    .btn-primary { padding: 14px 20px; font-size: 13px; }
    .btn-ghost { font-size: 11px; }
    /* !important here is intentional — numerous .input-field instances have
       inline fontSize (11/12) for tight dashboard layouts. On iOS Safari any
       input with font-size < 16px auto-zooms on focus, which is jarring and
       often leaves the page stuck zoomed-in. Force 16px on mobile regardless
       of inline overrides. */
    .input-field { padding: 14px 14px; font-size: 16px !important; }
    .vl-datepair { grid-template-columns: 1fr; }
    /* Safety net: catch any raw inputs / textareas / selects that aren't
       using the .input-field class (e.g. future code). Covers the input
       types where iOS actually auto-zooms. */
    input[type="text"],
    input[type="email"],
    input[type="tel"],
    input[type="number"],
    input[type="password"],
    input[type="search"],
    input[type="url"],
    input[type="date"],
    input[type="datetime-local"],
    input[type="time"],
    textarea,
    select { font-size: 16px !important; }
    .nav-item { padding: 8px 4px; }
  }

  /* ── SALON PROFILE PAGE ── */
  /* Override #root padding for full-bleed profile */
  .profile-root { margin: -32px -16px; width: calc(100% + 32px); }
  @media (max-width: 520px) { .profile-root { margin: 0; width: 100%; } }

  .profile-header {
    position: sticky; top: 0; z-index: 50; background: ${c.bg};
    border-bottom: 1px solid ${c.border};
    display: flex; align-items: center; padding: 0 28px; padding-top: env(safe-area-inset-top, 0px); height: calc(52px + env(safe-area-inset-top, 0px));
    gap: 24px;
  }
  .profile-header-logo {
    width: 36px; height: 36px; border-radius: 50%; object-fit: cover;
    border: 1px solid ${c.border}; flex-shrink: 0;
  }
  .profile-header-logo-placeholder {
    width: 36px; height: 36px; border-radius: 50%; flex-shrink: 0;
    background: ${c.bgCard}; border: 1px solid ${c.border};
    display: flex; align-items: center; justify-content: center;
    font-family: var(--display-font, 'Cormorant Garamond', serif); font-size: 16px; font-weight: 400; color: ${c.text};
  }
  .profile-tabs {
    display: flex; gap: 0; flex: 1; overflow-x: auto;
    -webkit-overflow-scrolling: touch;
  }
  .profile-tabs::-webkit-scrollbar { display: none; }
  .profile-tab {
    position: relative; padding: 16px 14px; font-size: 13px; font-weight: 400;
    color: ${c.textLabel}; cursor: pointer; transition: color 0.2s;
    background: none; border: none; font-family: var(--body-font, 'Jost', sans-serif);
    white-space: nowrap;
  }
  .profile-tab:hover { color: ${c.text}; }
  .profile-tab.active { color: ${c.text}; font-weight: 500; }
  .profile-tab.active::after {
    content: ''; position: absolute; bottom: 0; left: 14px; right: 14px;
    height: 2px; background: ${c.text};
  }
  .profile-header-contact {
    margin-left: auto; display: flex; align-items: center; gap: 8px;
    font-size: 13px; color: ${c.textSub}; white-space: nowrap; flex-shrink: 0;
  }

  .profile-hero {
    position: relative; overflow: hidden; width: 100%;
    background: ${c === THEMES.dark
      ? "linear-gradient(135deg, #1a1814 0%, " + c.bg + " 40%, #18161a 100%)"
      : "linear-gradient(135deg, #e8e4df 0%, " + c.bg + " 40%, #ddd8d2 100%)"};
  }
  .profile-hero-cover {
    width: 100%; height: 100%; object-fit: cover; position: absolute; inset: 0;
  }
  /* Cover-artwork (breed logo/banier) dat door object-fit: cover te veel zou
     verliezen, tonen we volledig; de vulling eromheen is dezelfde afbeelding,
     geblurd. Iets oversized zodat de blur-rand buiten beeld valt. */
  .profile-hero-cover.fit-contain { object-fit: contain; }
  .profile-hero-backdrop {
    position: absolute; top: -28px; left: -28px;
    width: calc(100% + 56px); height: calc(100% + 56px);
    object-fit: cover; filter: blur(26px) saturate(1.05) brightness(0.8);
  }
  /* Leesbaarheid op drukke foto's (Faisal 11-11): naast de verloop van boven
     naar onder een zachte donkere vlek achter het midden, waar naam, plaats en
     de infoline staan. Brilliant Beauty (flyer met eigen tekst) en Beauty By
     Eydy (logo op de muur) lieten de plaatsnaam anders wegvallen. */
  .profile-hero-gradient {
    position: absolute; inset: 0;
    background:
      radial-gradient(ellipse 62% 52% at 50% 50%, rgba(0,0,0,0.34) 0%, rgba(0,0,0,0.16) 55%, rgba(0,0,0,0) 100%),
      linear-gradient(to bottom, rgba(0,0,0,0.18) 0%, rgba(0,0,0,0.42) 60%, rgba(0,0,0,0.7) 100%);
  }
  .profile-hero-content {
    position: relative; z-index: 2; display: flex; flex-direction: column;
    align-items: center; justify-content: center; text-align: center;
    height: 100%; padding: 40px 20px;
  }
  .profile-hero-name {
    font-family: var(--display-font, 'Cormorant Garamond', serif); font-weight: 300; color: #fff;
    letter-spacing: 0.03em; text-shadow: 0 1px 3px rgba(0,0,0,0.45), 0 2px 18px rgba(0,0,0,0.55);
  }
  /* Plaatsnaam onder de naam: was 50% wit en viel op foto's weg. */
  .profile-hero-city {
    font-size: 14px; color: rgba(255,255,255,0.88); margin-top: 4px;
    text-transform: uppercase; letter-spacing: 0.12em;
    text-shadow: 0 1px 2px rgba(0,0,0,0.6), 0 1px 10px rgba(0,0,0,0.5);
  }
  .profile-hero-meta {
    display: flex; align-items: center; justify-content: center; gap: 6px 14px;
    margin-top: 12px; font-size: 13px; color: rgba(255,255,255,0.94);
    text-shadow: 0 1px 2px rgba(0,0,0,0.6), 0 1px 10px rgba(0,0,0,0.5); flex-wrap: wrap;
  }
  .profile-hero-meta-item {
    display: inline-flex; align-items: center; gap: 6px;
  }
  .profile-hero-meta-sep {
    width: 3px; height: 3px; border-radius: 50%; background: rgba(255,255,255,0.7);
    box-shadow: 0 0 4px rgba(0,0,0,0.5);
  }
  /* Telefoon: eerstvolgende dag op een eigen regel onder de rest. */
  .profile-hero-meta-row { flex-basis: 100%; display: flex; justify-content: center; }
  /* Boek-knop in de hero, naast Delen (15-09). */
  .profile-hero-book {
    height: 44px; padding: 0 22px; border-radius: 8px; cursor: pointer;
    background: ${surface}; color: ${surfaceInk}; border: 1px solid ${surfaceBorder};
    font-family: var(--body-font, 'Jost', sans-serif); font-size: 13px; font-weight: 600;
    letter-spacing: 0.06em; text-transform: uppercase; white-space: nowrap;
    box-shadow: 0 10px 28px rgba(0,0,0,0.32); transition: transform 0.18s, box-shadow 0.18s;
  }
  .profile-hero-book:hover { transform: translateY(-1px); box-shadow: 0 14px 32px rgba(0,0,0,0.36); }
  /* Logo half over de onderrand van de hero. */
  .profile-hero-logo-wrap {
    display: flex; justify-content: center; margin-top: -38px; margin-bottom: -6px;
    position: relative; z-index: 3; pointer-events: none;
  }
  .profile-hero-logo {
    width: 76px; height: 76px; border-radius: 50%; object-fit: cover;
    border: 4px solid ${c.bg}; background: ${c.bgCard};
    box-shadow: 0 12px 30px -14px rgba(0,0,0,0.5);
  }
  .profile-hero-logo-placeholder {
    display: flex; align-items: center; justify-content: center;
    font-family: var(--display-font, 'Cormorant Garamond', serif); font-size: 30px; font-weight: 300; color: ${c.text};
  }

  /* Category pill scroll container. Arrows now indicate scrollability,
     so the previous right-edge fade gradient is no longer needed —
     leaving it on caused the right arrow button to look faded. */
  .profile-cat-scroll {
    position: relative;
  }


  .profile-body {
    max-width: 1440px; margin: 0 auto; display: flex; gap: 0;
    padding: 0 24px;
  }
  .profile-main {
    flex: 1; min-width: 0;
    padding: 0 40px 0 8px;
  }
  /* Zijkolom als zwevende kaart (Faisal 15-09: "een box in plaats van los
     open"): logo, naam, beoordeling, Boek-knop, eerstvolgende dag, openings-
     tijden, adres en contact in één kaart; de scheidingslijn ernaast is weg. */
  .profile-sidebar {
    width: 352px; flex-shrink: 0; padding: 0 0 0 32px;
    position: relative;
  }
  .profile-sidebar-inner {
    position: sticky; top: 84px; margin-top: 28px;
    background: ${c.bgCard}; border: 1px solid ${c.border}; border-radius: 16px;
    padding: 26px 22px 20px;
    box-shadow: 0 22px 40px -26px rgba(0,0,0,0.38), 0 2px 4px rgba(0,0,0,0.05);
  }

  .profile-section {
    padding: 28px 0; border-bottom: 1px solid ${c.border};
    scroll-margin-top: 60px;
  }
  .profile-section:last-child { border-bottom: none; }
  .profile-section-title {
    font-size: 18px; font-weight: 600; color: ${c.text};
    margin-bottom: 18px; font-family: var(--body-font, 'Jost', sans-serif);
  }

  /* Dienstkaarten (15-09, mockup): op elke breedte een zwevende kaart met
     foto/icoontegel links, naam + omschrijving + chips in het midden en
     prijs boven de Boek-knop rechts. Twee kolommen vanaf 1100px, op mobiel
     een compacte rij zonder omschrijving. */
  .profile-services-grid {
    display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px;
  }
  @media (min-width: 1100px) {
    .profile-services-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
  }
  .profile-service-row {
    display: grid;
    /* minmax(0, 1fr) instead of plain 1fr so the info column can actually
       shrink below its intrinsic content width; otherwise a long service
       name blows the layout up. */
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center; gap: 14px;
    padding: 14px; background: ${c.bgCard}; border: 1px solid ${c.border};
    border-radius: 14px; cursor: pointer;
    box-shadow: 0 22px 40px -26px rgba(0,0,0,0.35), 0 2px 4px rgba(0,0,0,0.04);
    transition: transform 0.22s ease, box-shadow 0.22s ease, border-color 0.2s;
  }
  /* Dienst zonder foto met icoon "none" (alleen tekst): geen vakje, dus
     ook geen eerste kolom — anders schuift de naam in de smalle kolom. */
  .profile-service-row.no-thumb { grid-template-columns: minmax(0, 1fr) auto; }
  @media (hover: hover) {
    .profile-service-row:hover { transform: translateY(-3px); border-color: ${accent}55; box-shadow: 0 30px 50px -26px rgba(0,0,0,0.42), 0 2px 4px rgba(0,0,0,0.04); }
  }
  .profile-service-thumb {
    width: 64px; height: 64px; border-radius: 10px; object-fit: cover;
    flex-shrink: 0; background: ${c.bgCard}; border: 1px solid ${c.border};
  }
  .profile-service-info { min-width: 0; overflow: hidden; }
  .profile-service-name {
    font-size: 14px; font-weight: 600; color: ${c.text}; margin-bottom: 4px; line-height: 1.3;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-width: 0;
  }
  .profile-service-side { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; flex-shrink: 0; }
  .profile-service-from { font-family: var(--body-font, 'Jost', sans-serif); font-size: 11px; color: ${c.textMuted}; margin-right: 4px; }
  .profile-service-meta {
    font-size: 12px; color: ${c.textLabel};
    display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  }
  .profile-service-duration-pill {
    display: inline-flex; align-items: center; gap: 4px;
    padding: 3px 9px; border-radius: 6px;
    background: ${c.inputBg}; border: 1px solid ${c.inputBorder};
    font-size: 11px; color: ${c.textSub}; white-space: nowrap;
  }
  .profile-service-details-link { color: ${accentInk}; cursor: pointer; font-size: 11px; }
  .profile-service-details-link:hover { text-decoration: underline; }
  .profile-service-price {
    font-family: var(--display-font, 'Cormorant Garamond', serif); font-size: 24px; font-weight: 400;
    color: ${c.text}; text-align: right; white-space: nowrap; line-height: 1;
  }
  .profile-service-book-btn {
    padding: 8px 18px; border-radius: 8px; font-size: 11px; font-weight: 600;
    letter-spacing: 0.06em; text-transform: uppercase; cursor: pointer;
    background: ${surface}; color: ${surfaceInk}; border: 1px solid ${surfaceBorder};
    transition: all 0.2s; flex-shrink: 0; white-space: nowrap;
    font-family: var(--body-font, 'Jost', sans-serif);
  }
  .profile-service-book-btn:hover { transform: translateY(-1px); box-shadow: 0 4px 16px ${accent}44; }
  .profile-service-chevron { color: ${c.textMuted}; flex-shrink: 0; }
  @media (max-width: 899px) {
    /* Compacte rij op mobiel: naam + chips links, prijs + kleine Boek rechts. */
    .profile-service-row { gap: 10px; padding: 10px 12px; border-radius: 12px; }
    .profile-service-thumb { width: 44px; height: 44px; border-radius: 8px; }
    .profile-service-desc { display: none !important; }
    .profile-service-name { font-size: 13px; }
    .profile-service-meta { gap: 5px; }
    .profile-service-duration-pill { font-size: 10px; padding: 2px 7px; }
    .profile-service-price { font-size: 18px; }
    .profile-service-book-btn { padding: 6px 10px; font-size: 10px; }
    .profile-service-side { gap: 5px; }
  }

  /* Team card — Setmore style */
  .profile-team-row {
    display: flex; align-items: center; gap: 14px;
    padding: 16px 18px; border-radius: 12px;
    background: ${c.bgCard}; border: 1px solid ${c.border};
    cursor: pointer; transition: all 0.2s; margin-bottom: 8px;
  }
  .profile-team-row:hover { border-color: ${c.borderHover}; }
  .profile-team-avatar {
    width: 44px; height: 44px; border-radius: 50%;
    background: ${c.inputBg}; border: 1px solid ${c.border};
    display: flex; align-items: center; justify-content: center;
    font-size: 16px; font-weight: 500; color: ${c.text}; flex-shrink: 0;
    overflow: hidden;
  }
  .profile-team-avatar img { width: 100%; height: 100%; object-fit: cover; }

  /* Teamkaarten (15-09): foto, naam, rol, bio op 2 regels, chips + Boek. */
  .profile-team-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; align-items: stretch; }
  .profile-team-card {
    display: flex; flex-direction: column; gap: 12px;
    background: ${c.bgCard}; border: 1px solid ${c.border}; border-radius: 14px; padding: 16px;
    box-shadow: 0 22px 40px -26px rgba(0,0,0,0.35), 0 2px 4px rgba(0,0,0,0.04);
  }
  .profile-team-card-top { display: flex; gap: 14px; align-items: flex-start; }
  .profile-team-photo { width: 72px; height: 72px; border-radius: 12px; object-fit: cover; flex-shrink: 0; }
  /* Geen (laadbare) foto: persoon-icoon in het accent, nooit het kapotte
     plaatje van de browser (Beauty By Eydy, 15-09). */
  .profile-team-photo-placeholder {
    display: flex; align-items: center; justify-content: center;
    background: ${accent}12; border: 1px solid ${accent}30;
  }
  .profile-team-bio {
    font-size: 12px; color: ${c.textSub}; line-height: 1.5; margin-top: 6px;
    display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
  }
  /* Voet: chips op één regel (afgekapt, hele lijst in de title-tooltip) en
     de Boek-knop rechtsonder, zodat beide kaarten dezelfde opbouw houden. */
  .profile-team-card-foot { display: flex; align-items: center; gap: 10px; margin-top: auto; }
  .profile-team-chips { display: flex; gap: 4px; min-width: 0; flex: 1; overflow: hidden; white-space: nowrap; }
  .profile-team-chips .profile-service-duration-pill { max-width: 40%; overflow: hidden; text-overflow: ellipsis; display: inline-block; }
  .profile-team-chips .profile-service-duration-pill.more { max-width: none; flex-shrink: 0; }
  /* "Lees meer" onder een afgekapte bio + het venster met de hele tekst (15-09). */
  /* Kleine tekst in het accent haalt AA niet op lichte accenten (TTNB-roze
     ~1.5:1): 45% accent gemengd met de tekstkleur blijft "in de kleur van de
     salon" en komt ruim boven 4.5:1, in licht én donker thema. */
  .profile-team-more { background: none; border: none; padding: 0; margin-top: 4px; font-family: inherit; font-size: 12px; font-weight: 600; color: color-mix(in srgb, ${accent} 45%, ${c.text}); cursor: pointer; }
  .profile-team-more:hover { text-decoration: underline; }
  .profile-team-modal-backdrop {
    position: fixed; inset: 0; z-index: 250; background: ${c.overlay};
    backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
    display: flex; align-items: center; justify-content: center; padding: 20px;
  }
  .profile-team-modal {
    position: relative; width: 100%; max-width: 480px; max-height: 88vh; overflow: auto;
    background: ${c.bg}; border: 1px solid ${c.border}; border-radius: 14px; padding: 24px;
    box-shadow: 0 30px 60px -30px rgba(0,0,0,0.5);
  }
  .profile-team-modal-close {
    position: absolute; top: 12px; right: 12px; width: 36px; height: 36px; border-radius: 50%;
    border: 1px solid ${c.border}; background: ${c.bgCard}; color: ${c.textSub};
    font-size: 20px; line-height: 1; cursor: pointer; display: flex; align-items: center; justify-content: center;
  }
  .profile-team-modal-bio { font-size: 13.5px; color: ${c.textSub}; line-height: 1.6; margin-top: 16px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .profile-team-modal-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 16px; }

  /* Reviews (15-09): beoordelingstegel links, reviewkaarten rechts.
     19-10-2026 (Faisal: "when its not full screen the text starts bleeding
     out"): in een half scherm naast de boekingskaart bleef het twee kolommen
     van ~170px; de datum liep het kaartje uit. Nu kijkt het naar de echte
     breedte van het blok: kaarten krijgen minstens 230px (anders één
     kolom), en is het blok smaller dan ~600px dan staat de tegel erboven
     (container query; zonder ondersteuning schuiven de kaarten via
     flex-wrap alsnog onder de tegel). */
  .profile-reviews-grid { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; container-type: inline-size; }
  .profile-rating-tile {
    width: 220px; flex: 0 0 220px; display: flex; flex-direction: column; align-items: center; text-align: center;
    background: ${c.bgCard}; border: 1px solid ${c.border}; border-radius: 14px; padding: 18px;
    box-shadow: 0 22px 40px -26px rgba(0,0,0,0.35), 0 2px 4px rgba(0,0,0,0.04);
  }
  .profile-rating-bars { width: 100%; display: flex; flex-direction: column; gap: 4px; margin-top: 12px; }
  .profile-rating-bar-row {
    display: flex; align-items: center; gap: 8px; font-size: 11px; color: ${c.textLabel};
  }
  .profile-rating-bar-track { flex: 1; height: 6px; background: ${c.inputBg}; border-radius: 3px; overflow: hidden; }
  .profile-rating-bar-fill { height: 100%; background: ${accent}; border-radius: 3px; transition: width 0.8s ease; }
  .profile-rating-score { font-family: var(--display-font, 'Cormorant Garamond', serif); font-size: 42px; font-weight: 400; color: ${c.text}; line-height: 1; margin-bottom: 6px; }
  /* Hooguit twee kolommen (zoals het ontwerp), elk minstens 230px breed. */
  .profile-review-cards { flex: 1 1 340px; min-width: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, max(230px, calc(50% - 6px))), 1fr)); gap: 12px; align-items: start; }
  @container (max-width: 600px) {
    .profile-rating-tile { flex-basis: 100%; width: 100%; }
    .profile-review-cards { flex-basis: 100%; width: 100%; }
  }
  .profile-review-card {
    background: ${c.bgCard}; border: 1px solid ${c.border}; border-radius: 14px; padding: 14px 16px;
    box-shadow: 0 22px 40px -26px rgba(0,0,0,0.35), 0 2px 4px rgba(0,0,0,0.04);
    min-width: 0; overflow-wrap: anywhere;
  }
  .profile-review-head { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .profile-review-meta { flex: 1; min-width: 0; text-align: left; }
  .profile-review-stars { display: flex; align-items: center; flex-wrap: wrap; column-gap: 6px; row-gap: 2px; margin-top: 1px; }
  .profile-review-when { white-space: nowrap; }
  .profile-review-avatar {
    width: 32px; height: 32px; border-radius: 50%; flex-shrink: 0;
    background: ${accent}1a; color: ${accentInk}; display: flex; align-items: center; justify-content: center;
    font-weight: 600; font-size: 12px;
  }
  .profile-write-review-btn {
    display: inline-block; width: 100%; padding: 10px 16px; border: 1px solid ${c.border};
    border-radius: 8px; font-size: 12px; font-weight: 600; color: ${c.text}; letter-spacing: 0.04em;
    cursor: pointer; transition: all 0.2s; background: transparent; white-space: nowrap;
    font-family: var(--body-font, 'Jost', sans-serif); margin-top: 12px;
  }
  .profile-write-review-btn:hover { background: ${c.inputBg}; border-color: ${c.borderHover}; }

  /* Galerij (15-09): raster met "+N"-tegel. */
  .profile-gallery-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .profile-gallery-item {
    aspect-ratio: 1; border-radius: 12px; overflow: hidden; position: relative;
    border: 1px solid ${c.border}; cursor: pointer; transition: transform 0.2s ease, opacity 0.2s;
    box-shadow: 0 22px 40px -26px rgba(0,0,0,0.35);
  }
  .profile-gallery-item:hover { transform: translateY(-3px); }
  .profile-gallery-item img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .profile-gallery-item.more::after { content: ""; position: absolute; inset: 0; background: rgba(20,18,16,0.55); }
  .profile-gallery-more {
    position: absolute; inset: 0; z-index: 1; display: flex; align-items: center; justify-content: center;
    color: #fff; font-weight: 600; font-size: 14px; letter-spacing: 0.06em;
  }

  /* Producten (15-09): compacte kaarten. */
  /* minmax(0, 1fr): een lange omschrijving op één regel mag de kolommen
     nooit breder duwen dan de pagina (My Whims, 15-09). */
  .profile-products-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .profile-product-card {
    display: flex; align-items: center; gap: 12px; min-width: 0;
    background: ${c.bgCard}; border: 1px solid ${c.border}; border-radius: 12px; padding: 12px;
    box-shadow: 0 22px 40px -26px rgba(0,0,0,0.35), 0 2px 4px rgba(0,0,0,0.04);
  }
  .profile-product-thumb { width: 44px; height: 44px; border-radius: 8px; object-fit: cover; flex-shrink: 0; }

  /* Contact (15-09): openingstijden + contactgegevens als twee kaarten. */
  .profile-contact-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; margin-bottom: 14px; }
  .profile-contact-card { min-width: 0; overflow-wrap: anywhere; }
  .profile-contact-card {
    background: ${c.bgCard}; border: 1px solid ${c.border}; border-radius: 14px; padding: 18px;
    box-shadow: 0 22px 40px -26px rgba(0,0,0,0.35), 0 2px 4px rgba(0,0,0,0.04);
  }
  .profile-hours-list div {
    display: flex; justify-content: space-between; gap: 12px; padding: 6px 0;
    border-bottom: 1px dashed ${c.border}; font-size: 12.5px; color: ${c.textSub};
  }
  .profile-hours-list div:last-child { border-bottom: none; }
  .profile-hours-list div.today span:first-child { font-weight: 600; color: ${c.text}; }

  /* Sidebar */
  .profile-sidebar-logo {
    width: 90px; height: 90px; border-radius: 50%; object-fit: cover;
    border: 1px solid ${c.border}; margin: 0 auto 14px; display: block;
  }
  .profile-sidebar-logo-placeholder {
    width: 90px; height: 90px; border-radius: 50%; margin: 0 auto 14px;
    background: ${c.bgCard}; border: 1px solid ${c.border};
    display: flex; align-items: center; justify-content: center;
    font-family: var(--display-font, 'Cormorant Garamond', serif); font-size: 32px; font-weight: 300; color: ${c.text};
  }
  .profile-sidebar-name {
    font-size: 18px; font-weight: 500; color: ${c.text}; text-align: center;
    font-family: var(--body-font, 'Jost', sans-serif);
  }
  .profile-sidebar-rating {
    display: flex; align-items: center; justify-content: center; gap: 6px;
    margin-top: 6px; font-size: 13px; color: ${c.textSub};
  }
  .profile-book-btn {
    width: 100%; padding: 13px; border-radius: 8px; border: 1px solid ${surfaceBorder};
    background: ${surface}; color: ${surfaceInk}; font-size: 14px; font-weight: 600;
    cursor: pointer; transition: all 0.2s; font-family: var(--body-font, 'Jost', sans-serif);
    margin-top: 16px;
  }
  .profile-book-btn:hover {
    opacity: 0.9; box-shadow: 0 4px 16px ${accent}44;
  }
  .profile-sidebar-status {
    display: flex; align-items: center; gap: 6px; justify-content: center;
    margin-top: 16px; font-size: 13px; color: ${c.textSub};
  }
  .profile-sidebar-address {
    text-align: center; margin-top: 14px; padding-top: 14px;
    border-top: 1px solid ${c.border}; font-size: 13px; color: ${c.textSub}; line-height: 1.5;
  }
  .profile-sidebar-contact-toggle {
    text-align: center; margin-top: 12px; padding-top: 12px;
    border-top: 1px solid ${c.border}; font-size: 13px; color: ${c.textSub};
    cursor: pointer;
  }

  .profile-hours-row {
    display: flex; justify-content: space-between; padding: 6px 0;
    font-size: 12px;
  }

  /* Contact section */
  .profile-contact-row {
    display: flex; align-items: center; gap: 10px; padding: 8px 0;
    font-size: 13px; color: ${c.textSub};
  }
  .profile-contact-row a { color: ${c.textSub}; text-decoration: underline; }

  /* Mobiele onderbalk (15-09): eerstvolgende slot links, Boek rechts; een
     vaste balk i.p.v. een zwevende pil die over de kaarten hing. */
  .profile-mobile-pill-wrap {
    position: fixed; left: 0; right: 0; bottom: 0;
    display: none; align-items: center; gap: 12px; z-index: 100;
    padding: 10px 16px calc(12px + env(safe-area-inset-bottom, 0px));
    background: ${c.bg}; border-top: 1px solid ${c.border};
    box-shadow: 0 -12px 30px -18px rgba(0,0,0,0.35);
  }
  .profile-mobile-bar-text { flex: 1; min-width: 0; font-size: 11px; color: ${c.textSub}; line-height: 1.3; }
  .profile-mobile-bar-text b { display: block; color: ${c.text}; font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .profile-mobile-pill {
    width: 100%;
    background: ${surface}; color: ${surfaceInk}; border: 1px solid ${surfaceBorder}; border-radius: 8px;
    padding: 13px 22px; font-family: var(--body-font, 'Jost', sans-serif); font-size: 12px; font-weight: 600;
    letter-spacing: 0.08em; text-transform: uppercase; cursor: pointer; flex-shrink: 0;
    box-shadow: 0 4px 16px ${accent}44;
  }
  .profile-mobile-pill:active { transform: scale(0.97); }

  /* Category pills */
  .profile-cat-pill {
    padding: 7px 16px; border-radius: 8px; font-size: 12px; font-weight: 500;
    border: 1px solid ${c.inputBorder}; background: transparent;
    color: ${c.textSub}; cursor: pointer; transition: all 0.2s;
    font-family: var(--body-font, 'Jost', sans-serif); white-space: nowrap; flex-shrink: 0;
  }
  .profile-cat-pill:hover { border-color: ${c.textLabel}; color: ${c.text}; }
  .profile-cat-pill.active {
    background: ${surface}; color: ${surfaceInk}; border-color: ${surfaceBorder}; font-weight: 600;
  }
${appRing ? `
  /* Boekingspagina (Layout appRing, 11-12-2026): dezelfde ring op de gevulde
     knoppen en gekozen chips. Hier en niet bij de regels zelf, omdat de
     hover-regels hierboven box-shadow zetten en de latere regel wint. */
  .time-chip.sel, .day-chip.sel, .profile-cat-pill.active, .flow-next-slot-btn { box-shadow: inset 0 0 0 2px ${c.bg}; }
  .profile-hero-book { box-shadow: inset 0 0 0 2px ${c.bg}, 0 10px 28px rgba(0,0,0,0.32); }
  .profile-hero-book:hover { box-shadow: inset 0 0 0 2px ${c.bg}, 0 14px 32px rgba(0,0,0,0.36); }
  .profile-service-book-btn, .profile-book-btn { box-shadow: inset 0 0 0 2px ${c.bg}; }
  .profile-service-book-btn:hover, .profile-book-btn:hover, .profile-mobile-pill { box-shadow: inset 0 0 0 2px ${c.bg}, 0 4px 16px ${accent}44; }
` : ""}

  /* Powered by footer */
  .profile-footer {
    text-align: center; padding: 28px 0; font-size: 12px; color: ${c.textMuted};
    border-top: 1px solid ${c.border}; margin-top: 12px;
  }

  @keyframes profileFadeIn { from { opacity:0; transform:translateY(12px); } to { opacity:1; transform:translateY(0); } }

  /* Mobile responsive */
  @media (max-width: 900px) {
    /* Keep the safe-area-inset-top padding/height from the desktop rule —
       without it the iOS notch + Android status bar overlap the logo/tabs. */
    .profile-header { padding: 0 16px; padding-top: env(safe-area-inset-top, 0px); height: calc(48px + env(safe-area-inset-top, 0px)); gap: 12px; }
    .profile-header-contact { display: none; }
    .profile-root { display: block; height: auto; overflow: visible; }
    .profile-scroll-area { padding-bottom: calc(80px + env(safe-area-inset-bottom, 0px)); }
    .profile-main { border-right: none; padding: 0 18px; }
    .profile-sidebar { display: none; }
    .profile-body { flex-direction: column; }
    .profile-mobile-pill-wrap { display: flex; }
    .profile-section { scroll-margin-top: 52px; }
    .profile-hero-logo-wrap { margin-top: -32px; }
    .profile-hero-logo { width: 64px; height: 64px; border-width: 3px; }
    .profile-hero-book { height: 40px; padding: 0 16px; font-size: 11px; }
    /* Categoriechips blijven bovenaan plakken tijdens het scrollen door de lijst.
       Van rand tot rand (Faisal 10-10: "heel compact terwijl er links en rechts
       ruimte is"): de balk stapt over de zijmarges van de kolom heen, zodat de
       chips de hele schermbreedte krijgen. calc(50% - 50vw) in plaats van een
       vast getal: de marge verschilt per breedte (42px op een telefoon, 26px op
       768px) en een vaste -42px duwde de pijlen op een tablet buiten beeld. De
       kolom staat gecentreerd, dus links en rechts is het verschil gelijk. */
    .profile-cat-scroll { position: sticky; top: calc(48px + env(safe-area-inset-top, 0px)); z-index: 20; background: ${c.bg}; padding-top: 6px; margin-top: -6px; margin-left: calc(50% - 50vw); margin-right: calc(50% - 50vw); padding-left: 12px; padding-right: 12px; }
    /* minmax(0, 1fr), nooit kaal 1fr: een 1fr-kolom heeft min-content als
       ondergrens en groeide met de nowrap-chipsrij van een teamkaart tot 635px
       op een scherm van 390px — de kaart viel rechts van het scherm af (15-09). */
    .profile-team-grid { grid-template-columns: minmax(0, 1fr); gap: 10px; }
    .profile-gallery-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .profile-products-grid { grid-template-columns: minmax(0, 1fr); gap: 8px; }
    .profile-reviews-grid { flex-direction: column; }
    .profile-rating-tile { width: 100%; }
    /* width: 100%: in de kolom-stand werd het blok zo smal als de inhoud;
       korte reviews ("10/10") gaven kaartjes op de halve breedte (19-10). */
    .profile-review-cards { grid-template-columns: minmax(0, 1fr); gap: 10px; width: 100%; }
    .profile-contact-grid { grid-template-columns: minmax(0, 1fr); gap: 10px; }
  }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }
  }
`; };

// ─── SHARED ───────────────────────────────────────────────────
// Layout wrapper - full-screen responsive (replaces old Phone component)
// Zet de zichtbare schuifbalken aan voor een dashboard (zie html.vl-bars in
// makeCSS). Als klasse op <html> en niet als prop van Layout: de paginabalk
// hoort bij het document zelf, en de publieke pagina's gebruiken dezelfde
// Layout maar moeten balkloos blijven.
function useDashboardScrollbars() {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("vl-bars");
    return () => root.classList.remove("vl-bars");
  }, []);
}

function Layout({ children, accent = ACCENT, rawAccent = null, textAccent = null, maxWidth = "100%", appRing = false }) {
  // rawAccent = de onbewerkte merkkleur voor gevulde knoppen/chips (zie
  // makeCSS); zonder die prop gedragen vlakken zich als voorheen (= accent).
  // appRing: salon-app en boekingspagina; gevulde knoppen krijgen de
  // Opslaan-ring (makeCSS).
  const { colors: c, theme } = useTheme();
  const css = useMemo(() => makeCSS(accent, c, rawAccent || accent, theme, textAccent || accent, appRing), [accent, c, rawAccent, theme, textAccent, appRing]);
  return (
    <div style={{ width: "100%", maxWidth, margin: "0 auto", background: c.bg, minHeight: "100dvh" }}>
      <style>{css}</style>
      {children}
    </div>
  );
}

// Kassa-verkoop of echte afspraak? Verkopen worden als 0-minuten "afspraak"
// opgeslagen zodat ze automatisch in omzet/facturen/analytics meetellen, maar
// ze horen NIET in de agenda. Naast de is_sale-vlag (nieuwe rijen) herkennen
// we oude rijen structureel: geen dienst + 0 minuten + productregels. Dat is
// robuuster dan het service_name-label, dat per taal verschilt.
export const isSaleRow = (a) => !!a && (
  a.is_sale === true ||
  (!a.service_id && (parseInt(a.service_duration) || 0) === 0 && Array.isArray(a.products) && a.products.length > 0)
);

function NavIcon({ name, size = 18, color = "currentColor" }) {
  const props = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: color, strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", focusable: "false" };
  const icons = {
    dashboard: <svg {...props}><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>,
    // agenda/calendar = zelfde icoon als planning (met puntjes), 11-12-2026:
    // het kale kalendertje kwam nog op losse plekken voor (Facturen "Deze maand").
    agenda: <svg {...props}><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/></svg>,
    // Analytics (11-12-2026, op verzoek): vier dichte balken met een stijgende lijn
    // met puntjes erboven. Eigen tekening; balken = dikke lijnen, puntjes gevuld.
    analytics: <svg {...props}><g strokeWidth="3" strokeLinecap="butt"><line x1="4" y1="21.5" x2="4" y2="16"/><line x1="9.3" y1="21.5" x2="9.3" y2="12"/><line x1="14.7" y1="21.5" x2="14.7" y2="16"/><line x1="20" y1="21.5" x2="20" y2="9.5"/></g><polyline strokeWidth="1.6" points="4 11.5 9.3 7.5 14.7 11.5 20 3.5"/><circle cx="4" cy="11.5" r="1.8" fill={color} stroke="none"/><circle cx="9.3" cy="7.5" r="1.8" fill={color} stroke="none"/><circle cx="14.7" cy="11.5" r="1.8" fill={color} stroke="none"/><circle cx="20" cy="3.5" r="1.8" fill={color} stroke="none"/></svg>,
    facturen: <svg {...props}><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="9" y1="13" x2="15" y2="13"/><line x1="9" y1="17" x2="13" y2="17"/></svg>,
    instellingen: <svg {...props}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.32 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>,
    plus: <svg {...props}><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>,
    // Drie puntjes: de "Meer"-knop in de mobiele onderbalk (restyle 16-09).
    more: <svg {...props}><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>,
    download: <svg {...props}><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>,
    upload: <svg {...props}><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>,    // Bonprinter aan de balie: papier erin boven, bonnetje eruit onder.
    printer: <svg {...props}><polyline points="6 9 6 2.5 18 2.5 18 9"/><path d="M6 17.5H4.5A2.5 2.5 0 012 15v-3.5A2.5 2.5 0 014.5 9h15A2.5 2.5 0 0122 11.5V15a2.5 2.5 0 01-2.5 2.5H18"/><rect x="6" y="14" width="12" height="7.5" rx="1"/></svg>,
    share: <svg {...props}><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>,
    copy: <svg {...props}><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>,
    eye: <svg {...props}><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>,
    link: <svg {...props}><path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"/></svg>,
    logout: <svg {...props}><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>,
    salon: <svg {...props}><path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2z"/></svg>,
    diensten: <svg {...props}><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>,
    team: <svg {...props}><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>,
    planning: <svg {...props}><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/></svg>,
    overig: <svg {...props}><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>,
    phone: <svg {...props}><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z"/></svg>,
    mail: <svg {...props}><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>,
    camera: <svg {...props}><path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/><circle cx="12" cy="13" r="4"/></svg>,
    // Instagram (15-12-2026, op verzoek, ter vervanging van het camera-icoon
    // bij Instagram): afgerond vierkant, cirkel, stip rechtsboven. Maten
    // overgenomen van Faisals voorbeeld (300 px: lijn 24, hoekstraal 72 buiten,
    // cirkel r 49,5, stip r 12,5 op 219/81,5), geschaald naar 3-21 hier.
    // "camera" blijft voor foto's en uploaden.
    instagram: <svg {...props}><rect x="3" y="3" width="18" height="18" rx="4.3"/><circle cx="12" cy="12" r="3.6"/><circle cx="17" cy="7.05" r="0.9" fill={color} stroke="none"/></svg>,
    mappin: <svg {...props}><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg>,
    clipboard: <svg {...props}><path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/></svg>,
    // Boekingsvoorwaarden (15-12-2026, op verzoek): hetzelfde klembord met
    // drie regels "tekst", de laatste korter. Alleen bij de voorwaarden
    // (boekingspagina + Instellingen); Voorraad houdt het lege klembord.
    clipboardText: <svg {...props}><path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/><line x1="8" y1="10.5" x2="16" y2="10.5"/><line x1="8" y1="14.5" x2="16" y2="14.5"/><line x1="8" y1="18.5" x2="13" y2="18.5"/></svg>,
    scissors: <svg {...props}><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></svg>,
    tag: <svg {...props}><path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>,
    gift: <svg {...props}><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 010-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 000-5C13 2 12 7 12 7z"/></svg>,
    crown: <svg {...props}><path d="M2 20h20L19 8l-4 5-3-7-3 7-4-5z"/><line x1="2" y1="20" x2="22" y2="20"/></svg>,
    cookie: <svg {...props}><circle cx="12" cy="12" r="10"/><circle cx="8" cy="9" r="1" fill="currentColor"/><circle cx="15" cy="8" r="1" fill="currentColor"/><circle cx="10" cy="14" r="1" fill="currentColor"/><circle cx="16" cy="13" r="1" fill="currentColor"/><circle cx="13" cy="18" r="1" fill="currentColor"/></svg>,
    key: <svg {...props}><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 11-7.778 7.778 5.5 5.5 0 017.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>,
    image: <svg {...props}><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>,
    alerttri: <svg {...props}><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>,
    check: <svg {...props}><polyline points="20 6 9 17 4 12"/></svg>,
    xmark: <svg {...props}><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>,
    edit: <svg {...props}><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>,
    user: <svg {...props}><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>,
    money: <svg {...props}><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/></svg>,
    // Betaalkaart: strookband, twee tekstregels en een afgerond blokje
    // (11-12-2026, eigen tekening naar een voorbeeld). Details in 1.1-1.2 i.p.v.
    // 1.8: op 1.8 waren ze te dik en liepen ze op 18px in elkaar over.
    creditcard: <svg {...props}><rect x="1.5" y="5.5" width="21" height="13" rx="2.5"/><path d="M1.5 8.7h21M1.5 11.1h21" strokeWidth="1.2"/><path d="M5 14.2h6.5M5 16.2h4.2" strokeWidth="1.2"/><rect x="15.4" y="13.8" width="4.2" height="2.4" rx="1.2" strokeWidth="1.1"/></svg>,
    sparkle: <svg {...props}><path d="M12 2l2.4 7.2H22l-6 4.8 2.4 7.2L12 16l-6.4 5.2L8 14 2 9.2h7.6z" fill="none"/></svg>,
    sun: <svg {...props}><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>,
    moon: <svg {...props}><path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/></svg>,
    wave: <svg {...props}><path d="M18 8c0-2.2-1.8-4-4-4-1.5 0-2.8.8-3.5 2"/><path d="M14 4c-1.5 0-2.8.8-3.5 2"/><path d="M4 12c0 4.4 3.6 8 8 8s8-3.6 8-8"/><line x1="8" y1="14" x2="8" y2="14.01"/><line x1="12" y1="14" x2="12" y2="14.01"/><line x1="16" y1="14" x2="16" y2="14.01"/></svg>,
    beauty: <svg {...props}><path d="M12 22c-4 0-8-2-8-8 0-3 1.5-5.5 4-7l1 2c-1.5 1-2.5 2.7-2.5 5 0 4 2.5 6 5.5 6s5.5-2 5.5-6c0-2.3-1-4-2.5-5l1-2c2.5 1.5 4 4 4 7 0 6-4 8-8 8z"/><circle cx="12" cy="7" r="3"/></svg>,
    send: <svg {...props}><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>,
    clock: <svg {...props}><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>,
    calendar: <svg {...props}><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/></svg>,
    home: <svg {...props}><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>,
    chat: <svg {...props}><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>,
    // Het WhatsApp-logo (gevuld, geen lijn), in de kleur van de andere iconen
    // ernaast. Voor velden/knoppen die echt over WhatsApp gaan (11-12-2026).
    whatsapp: <svg {...props} fill={color} stroke="none"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893A11.821 11.821 0 0020.885 3.488"/></svg>,
    chart: <svg {...props}><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>,
    palette: <svg {...props}><circle cx="13.5" cy="6.5" r="2"/><circle cx="17.5" cy="10.5" r="2"/><circle cx="8.5" cy="7.5" r="2"/><circle cx="6.5" cy="12.5" r="2"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 011.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>,
    star2: <svg {...props}><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>,
    gift: <svg {...props}><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 010-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 000-5C13 2 12 7 12 7z"/></svg>,
    diamond: <svg {...props}><path d="M12 2L2 12l10 10 10-10z" fill="none"/></svg>,
    target: <svg {...props}><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>,
    // Kassa: geldlade onder, toetsenblok + display erboven — herkenbaar als
    // kassa i.p.v. de factuur-icoon die de Facturen-tab al gebruikt.
    // Kassa (11-12-2026, op verzoek): kasregister zonder schermpje, met een
    // bonnetje links, drie toetsen (puntjes) en een lade met greep. Eigen tekening.
    kassa: <svg {...props}><path d="M5 9h14l1.8 7H3.2z"/><rect x="2.5" y="16" width="19" height="5.5" rx="1"/><line x1="10" y1="18.75" x2="14" y2="18.75"/><path d="M5.8 9V3.5c1.2-.8 2.4.8 3.6 0V9"/><path d="M10.9 12.5h.01M13.9 12.5h.01M16.9 12.5h.01" strokeWidth="2.2"/></svg>,
    // Winkeltas — retailproducten in de kassa en op de boekingspagina.
    bag: <svg {...props}><path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 01-8 0"/></svg>,
    // Streepjescode in een scan-kader — de scanknoppen.
    barcode: <svg {...props}><path d="M3 8V5.5A2.5 2.5 0 015.5 3H8"/><path d="M16 3h2.5A2.5 2.5 0 0121 5.5V8"/><path d="M21 16v2.5a2.5 2.5 0 01-2.5 2.5H16"/><path d="M8 21H5.5A2.5 2.5 0 013 18.5V16"/><line x1="7.5" y1="8" x2="7.5" y2="16"/><line x1="11" y1="8" x2="11" y2="16"/><line x1="14" y1="8" x2="14" y2="16"/><line x1="17" y1="8" x2="17" y2="16"/></svg>,
    note: <svg {...props}><rect x="4" y="3" width="16" height="18" rx="2"/><line x1="8" y1="8.5" x2="16" y2="8.5"/><line x1="8" y1="12.5" x2="16" y2="12.5"/><line x1="8" y1="16.5" x2="13" y2="16.5"/></svg>,
    ban: <svg {...props}><circle cx="12" cy="12" r="10"/><line x1="4.9" y1="4.9" x2="19.1" y2="19.1"/></svg>,
    repeat: <svg {...props}><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>,
  };
  return icons[name] || null;
}

// ── Dienst-iconen (30-11-2026, Faisal: "we have a set of icons they can
// choose from so they can pick one for their services cause what if they cut
// hair ... and then they also do nails") ───────────────────────────────────
// Een dienst zonder foto toonde overal een schaar. Nu kiest de salon per
// dienst een icoon uit deze vaste set (services.icon), of "none" = alleen
// tekst, zonder vakje. Leeg (null) = automatisch op categorie + naam
// (serviceIconKeyOf). Eigen SVG's in de lijnstijl van NavIcon, nooit emoji
// (iOS tekent die als Apple-emoji). Nieuwe sleutel = alleen hier toevoegen;
// de database bewaart de sleutel als tekst (onbekend = automatisch).
const SERVICE_ICON_PATHS = {
  scissors: <><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></>,
  // Kam schuin (Faisal 06-12, naar een voorbeeld; eigen tekening): volle rug
  // met een spits begin, veel dunne tanden. Horizontaal getekend en 45 graden
  // gedraaid.
  comb: <g transform="rotate(45 12 12)"><path fill="currentColor" stroke="none" d="M.6 12.2c.6-3.4 3-5.4 6.2-5.4h15.4c.9 0 1.6.7 1.6 1.6v3.8H.6z"/><path strokeWidth={1.3} d="M4.2 12v4.6M6.5 12v5M8.8 12v5M11.1 12v5M13.4 12v5M15.7 12v5M18 12v5M20.3 12v5M22.6 12v3.8"/></g>,
  dryer: <><circle cx="9" cy="9" r="6"/><circle cx="9" cy="9" r="2"/><path d="M15 6.5h5.5v5H15"/><path d="M8 15l-1.2 6h3L11 15"/></>,
  // Krulsnor, gevuld (Faisal 06-12, naar een voorbeeld; eigen tekening). De
  // rechterhelft gespiegeld voor links; beide lopen iets over het midden, zodat
  // er geen naad is. stroke="none": de vorm is al op dikte, anders sluiten de
  // krullen dicht.
  beard: <><path fill="currentColor" stroke="none" d="M11.6 10.8C12.9 8.6 15.6 7.6 17.6 8.4c1.7.7 2.2 2.4 2.8 3.2.5.7 1.5.5 1.6-.6.1-1-.5-1.8-1.4-1.6 1.8-1 3.4.4 3.2 2.3-.2 2.3-2.2 3.4-4.4 3.1-1.8-.2-3 .9-5.2.8-1.2-.1-2-.8-2.6-1.6z"/><path fill="currentColor" stroke="none" transform="matrix(-1 0 0 1 24 0)" d="M11.6 10.8C12.9 8.6 15.6 7.6 17.6 8.4c1.7.7 2.2 2.4 2.8 3.2.5.7 1.5.5 1.6-.6.1-1-.5-1.8-1.4-1.6 1.8-1 3.4.4 3.2 2.3-.2 2.3-2.2 3.4-4.4 3.1-1.8-.2-3 .9-5.2.8-1.2-.1-2-.8-2.6-1.6z"/></>,
  // Scheermes en scheerkwast met schuim (Faisal 06-12, naar een voorbeeld;
  // eigen tekening).
  shave: <><rect x="1.8" y="2.4" width="8.4" height="3.4" rx="1.3"/><path d="M4.6 5.8l.8 1.8h1.2l.8-1.8"/><rect x="4.8" y="7.6" width="2.4" height="14.4" rx="1.2"/><path d="M13 8.4c-.2-1.9 1.3-3.2 3.1-2.9 1-1.4 2.9-2 5-1.6-.9.5-1.4 1.1-1.3 1.8 1.4.2 2.4 1.3 2.4 2.7"/><path d="M12.8 8.4h9.4l-1.9 7.4h-5.6z"/><rect x="14.2" y="15.8" width="6.6" height="6.2" rx=".8"/></>,
  // Nagellakflesje: brede romp, korte hals, smalle dop (het oude smalle
  // flesje las verkeerd).
  polish: <><rect x="10" y="2" width="4" height="7" rx="1"/><path d="M9 9h6v2.5H9z"/><rect x="5" y="11.5" width="14" height="10.5" rx="2.5"/><path d="M8.5 15v3.5"/></>,
  // Vingertop met grote nagel en een lakkwastje schuin erover. Dit is het
  // automatische icoon voor alle nageldiensten (Faisal 30-11: "this one for
  // manicure"; eigen tekening).
  // Het kwastje ligt VOOR de nagel: een masker knipt een smalle rand rond het
  // kwastje uit de vinger- en nagellijnen (anders lijkt het erachter te zitten).
  // Functie van een uniek id, want elk icoon op de pagina heeft een eigen masker.
  manicure: (id) => <>
    <defs><mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
      <rect width="24" height="24" fill="#fff" stroke="none"/>
      <path d="M15.7 6.5l4-4 1.8 1.8-4 4zM16.6 7.4l-4 4" stroke="#000" strokeWidth={3.6} fill="none"/>
      <path d="M11.6 10.3l2.1 2.1-3.5 1.4z" fill="#000" stroke="#000" strokeWidth={1.8}/>
    </mask></defs>
    <g mask={`url(#${id})`}><path d="M5 22v-7a4.5 4.5 0 013-4.2M17 22v-7a4.5 4.5 0 00-3-4.2"/><path d="M8 9a3 3 0 016 0v6.8a1.2 1.2 0 01-1.2 1.2H9.2A1.2 1.2 0 018 15.8z"/></g>
    <path d="M15.7 6.5l4-4 1.8 1.8-4 4zM16.6 7.4l-4 4"/><path fill="currentColor" stroke="none" d="M11.6 10.3l2.1 2.1-3.5 1.4z"/>
  </>,
  // Open hand met gelakte nagels (handvorm naar Tabler "hand-stop", MIT):
  // blijft als losse keuze in de kiezer.
  hand: <><path d="M8 13V5.5a1.5 1.5 0 013 0V12M11 5.5v-2a1.5 1.5 0 013 0V12M14 5.5a1.5 1.5 0 013 0V12M17 7.5a1.5 1.5 0 013 0V16a6 6 0 01-6 6h-2 .21a6 6 0 01-5.01-2.7L7 19c-.31-.48-1.41-2.39-3.29-5.73a1.5 1.5 0 01.54-2.02 1.87 1.87 0 012.28.28L8 13"/><path fill="currentColor" stroke="none" d="M8.3 5.5a1.2 1.2 0 012.4 0v1.6H8.3zM11.3 3.5a1.2 1.2 0 012.4 0v1.6h-2.4zM14.3 5.5a1.2 1.2 0 012.4 0v1.6h-2.4zM17.3 7.5a1.2 1.2 0 012.4 0v1.6h-2.4z"/></>,
  // Voet van opzij (gewelfd, tenen rechts) met het lakkwastje schuin op de
  // grote teen, VOOR de voet: zelfde masker-truc als bij manicure.
  pedicure: (id) => <>
    <defs><mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
      <rect width="24" height="24" fill="#fff" stroke="none"/>
      <path d="M18.1 13.1l3-3 1.8 1.8-3 3zM17 16l2-2" stroke="#000" strokeWidth={3.6} fill="none"/>
      <path d="M16 14.9l2.1 2.1-3.5 1.4z" fill="#000" stroke="#000" strokeWidth={1.8}/>
    </mask></defs>
    <path mask={`url(#${id})`} d="M4 4v8.5c0 1.5-.6 2.6-.6 3.6 0 1 .7 1.7 1.6 2.2l5.6 3c.5.3 1 .4 1.6.4h1.4a1.3 1.3 0 00.6-2.5c-1.6-.9-3-2.2-3.9-3.8l-1.7-2.9c-.4-.7-.6-1.4-.6-2.2V4"/>
    <path d="M18.1 13.1l3-3 1.8 1.8-3 3zM17 16l2-2"/><path fill="currentColor" stroke="none" d="M16 14.9l2.1 2.1-3.5 1.4z"/>
  </>,
  lashes: <><path d="M3 10c2.5 3.5 5.5 5 9 5s6.5-1.5 9-5"/><path d="M6 13.2l-1.4 2.4M9 14.6l-.7 2.7M12 15v2.8M15 14.6l.7 2.7M18 13.2l1.4 2.4"/></>,
  // Gevulde wenkbrauw (dik begin links, boog, dunne staart) boven het open oog
  // van het oude icoon (Faisal 06-12: wenkbrauw "filled in", oog houden; eigen
  // tekening). stroke="none": de vorm is al op dikte getekend, anders wordt de
  // staart stomp.
  brows: <><path fill="currentColor" stroke="none" d="M3.4 10.4C3 9.6 2.9 8.2 3.6 7.6 7.4 5.6 11.5 4 15 4c2.8 0 5.1 1.6 6.6 4.6-1.8-1.3-4-1.9-6.4-1.7-3.8.3-8 1.9-11.8 3.5z"/><path d="M5 16s2.5-3 7-3 7 3 7 3-2.5 3-7 3-7-3-7-3z"/><circle cx="12" cy="16" r="1.3"/></>,
  // Lippenstift: hoge punt met gebogen afschuining, kraag, slanke koker met
  // één glanslijn (Faisal 06-12: naar een voorbeeld, eigen tekening; een
  // glansstip erbij las op 18px als een uitroepteken).
  makeup: <><path d="M9.5 8.5V2.9c0-.8.8-1.3 1.5-1 1.6.7 2.9 1.8 3.5 3.3v3.3"/><path d="M9.6 3.4c.4 2.1 2.2 3.4 4.8 3.5"/><rect x="9" y="8.5" width="6" height="2.8" rx=".5"/><rect x="8" y="11.3" width="8" height="11.2" rx="1"/><path d="M13.4 15v4.5"/></>,
  brush: <><path d="M3 21c0-3.5 1.5-6.5 4.5-8l3.5 3.5C9.5 19.5 6.5 21 3 21z"/><path d="M7.5 13l2-2 3.5 3.5-2 2"/><path d="M11.5 11L20 2.5 21.5 4 13 12.5"/></>,
  skincare: <><path d="M12 2.5s6.5 7 6.5 11.5a6.5 6.5 0 01-13 0C5.5 9.5 12 2.5 12 2.5z"/><path d="M9 14.5a3 3 0 002.5 3"/></>,
  spa: <><path d="M12 4c2 2 3 4.5 3 7.5S14 17 12 19c-2-2-3-4.5-3-7.5S10 6 12 4z"/><path d="M12 19c-3.5 0-7-2-8.5-6 2.2-.3 4.2.2 5.8 1.3M12 19c3.5 0 7-2 8.5-6-2.2-.3-4.2.2-5.8 1.3"/><path d="M5 21.5h14"/></>,
  massage: <><ellipse cx="12" cy="18.5" rx="7" ry="2.8"/><ellipse cx="12" cy="12.8" rx="5" ry="2.4"/><ellipse cx="12" cy="7.8" rx="3.2" ry="1.9"/></>,
  waxing: <><path d="M5 11h14v8a3 3 0 01-3 3H8a3 3 0 01-3-3z"/><path d="M4 11h16"/><path d="M15 2l-4 9"/><path d="M8 11v2.5a1 1 0 002 0V11"/></>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></>,
  pmu: <><path d="M4 20l2-5L16.5 4.5a2.1 2.1 0 013 3L9 18z"/><path d="M14.5 6.5l3 3"/></>,
  leaf: <><path d="M11 20A7 7 0 019.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10z"/><path d="M2 21c0-3 1.9-5.4 5.2-6"/></>,
  sparkle: <path d="M12 2l2.4 7.2H22l-6 4.8 2.4 7.2L12 16l-6.4 5.2L8 14 2 9.2h7.6z"/>,
  diamond: <path d="M12 2L2 12l10 10 10-10z"/>,
  heart: <path d="M20.8 4.6a5.5 5.5 0 00-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 00-7.8 7.8l1 1.1L12 21.2l7.8-7.8 1-1.1a5.5 5.5 0 000-7.7z"/>,
  crown: <><path d="M2 18l2-11 5 5 3-7 3 7 5-5 2 11z"/><path d="M2 21h20"/></>,
  gift: <><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13"/><path d="M12 8H8.5a2.5 2.5 0 010-5C11 3 12 8 12 8zM12 8h3.5a2.5 2.5 0 000-5C13 3 12 8 12 8z"/></>,
};
// Volgorde + namen voor de kiezer (eigenaar, Diensten → dienst bewerken).
const SERVICE_ICONS = [
  ["scissors", "Knippen", "Haircut", "Corte"],
  ["comb", "Styling", "Styling", "Peinado"],
  ["dryer", "Föhnen", "Blow-dry", "Secado"],
  ["beard", "Baard", "Beard", "Barba"],
  ["shave", "Scheren", "Shave", "Afeitado"],
  ["polish", "Nagellak", "Nail polish", "Esmalte"],
  ["manicure", "Manicure", "Manicure", "Manicura"],
  ["pedicure", "Pedicure", "Pedicure", "Pedicura"],
  ["hand", "Hand", "Hand", "Mano"],
  ["lashes", "Wimpers", "Lashes", "Pestañas"],
  ["brows", "Wenkbrauwen", "Brows", "Cejas"],
  ["makeup", "Make-up", "Make-up", "Maquillaje"],
  ["brush", "Kwast", "Brush", "Brocha"],
  ["skincare", "Huidverzorging", "Skincare", "Cuidado facial"],
  ["spa", "Spa", "Spa", "Spa"],
  ["massage", "Massage", "Massage", "Masaje"],
  ["waxing", "Harsen", "Waxing", "Depilación"],
  ["sun", "Zonnebank", "Tanning", "Bronceado"],
  ["pmu", "PMU / tattoo", "PMU / tattoo", "PMU / tatuaje"],
  ["leaf", "Natuurlijk", "Natural", "Natural"],
  ["sparkle", "Glans", "Sparkle", "Brillo"],
  ["diamond", "Diamant", "Diamond", "Diamante"],
  ["heart", "Hart", "Heart", "Corazón"],
  ["crown", "Bruid / VIP", "Bridal / VIP", "Novia / VIP"],
  ["gift", "Cadeau", "Gift", "Regalo"],
].map(([key, nl, en, es]) => ({ key, nl, en, es }));
const SERVICE_ICON_LABEL = (key, lang) => {
  const hit = SERVICE_ICONS.find(x => x.key === key);
  return hit ? (hit[lang] || hit.en) : "";
};
// Welk icoon toont een dienst? "none" = geen vakje (alleen tekst); een
// bekende sleutel = die; anders automatisch op categorie + naam (dezelfde
// gok overal: eigenaar, medewerker, boekingspagina). categories mag leeg
// zijn; dan telt alleen de dienstnaam.
const serviceIconKeyOf = (s, categories = []) => {
  const own = String(s?.icon || "").trim();
  if (own === "none") return "none";
  if (own && SERVICE_ICON_PATHS[own]) return own;
  const cat = (categories || []).find(x => x && x.id === s?.category_id);
  // Eerst de dienstnaam, dan pas de categorie: "Brow lift" in de categorie
  // "Brows & Lashes" hoort wenkbrauwen te krijgen, niet wimpers.
  const svcText = [s?.name_nl, s?.name_en, s?.name_es, s?.name].filter(Boolean).join(" ").toLowerCase();
  const catText = [cat?.name_nl, cat?.name_en, cat?.name_es, cat?.name].filter(Boolean).join(" ").toLowerCase();
  // "kleur"/"color" is te zwak voor de schaar: "Airbrush per color" in een
  // nagelcategorie moet de hand krijgen. Pas als niets anders past.
  const weakHair = (t) => (/kleur|colou?r|styling/.test(t) ? "scissors" : null);
  return guessServiceIcon(svcText) || guessServiceIcon(catText) || weakHair(svcText) || weakHair(catText) || "sparkle";
};
const guessServiceIcon = (naam) => {
  if (!naam) return null;
  if (/pmu|permanent make|microblad|tattoo|tatuaje/.test(naam)) return "pmu";
  // \b rond teen/toe: anders wordt "Toeslag" of "toevoeging" een voet.
  if (/pedicure|pedicura|voet|foot|feet|\bteen\b|\btoes?\b/.test(naam)) return "pedicure";
  if (/manicure|manicura/.test(naam)) return "manicure";
  if (/nagel|nail|uña|biab|acryl|polygel|gel ?polish|gellak|shellac|cuticle|cutícula|gel ?-?x\b|soak ?off/.test(naam)) return "manicure";
  if (/wimper|lash|pestaña/.test(naam)) return "lashes";
  if (/wenkbrauw|brow|ceja/.test(naam)) return "brows";
  if (/wax|hars|sugar|suiker|onthar|depila/.test(naam)) return "waxing";
  // "Skin fade" is een kapsel, geen huidbehandeling.
  if (/\bfade\b/.test(naam)) return "scissors";
  if (/gezicht|facial|skin|huid|peel|glow|dermapl|microneedl|facial/.test(naam)) return "skincare";
  if (/massage|masaje/.test(naam)) return "massage";
  if (/spa|relax|sauna/.test(naam)) return "spa";
  if (/make-?up|visagie|maquill/.test(naam)) return "makeup";
  if (/bruid|bridal|wedding|novia/.test(naam)) return "crown";
  if (/baard|beard|barba|barber/.test(naam)) return "beard";
  if (/scheer|shave|afeit/.test(naam)) return "shave";
  if (/zonnebank|spray ?tan|tanning|bronce/.test(naam)) return "sun";
  if (/föhn|fohn|blow|brushing|secado/.test(naam)) return "dryer";
  // Vlechten zijn haar, maar zonder schaar: de kam.
  if (/braid|vlecht|trenza|cornrow|ponytail|paardenstaart|\blocs?\b/.test(naam)) return "comb";
  if (/knip|kapper|cut|hair|haar|corte|pelo|balayage|highlight|kapsel|peinado/.test(naam)) return "scissors";
  return null;
};
function ServiceIcon({ name, size = 18, color = "currentColor" }) {
  const uid = "vi" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const def = SERVICE_ICON_PATHS[name] || SERVICE_ICON_PATHS.sparkle;
  const paths = typeof def === "function" ? def(uid) : def;
  // stroke via currentColor zodat gevulde delen (gelakte nagels) dezelfde kleur krijgen.
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" style={color !== "currentColor" ? { color } : undefined} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{paths}</svg>;
}
// Kiezer voor het dienst-icoon (eigenaar, Diensten → dienst → Foto/icoon).
// value = services.icon (null/"" = automatisch, "none" = alleen tekst, of een
// sleutel); autoKey = wat automatisch zou worden getoond. Eén tik = opslaan.
function ServiceIconPicker({ value, autoKey, onChange, lang = "nl", c, accent, busy = false }) {
  const L = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  const cur = value === "none" ? "none" : (value && SERVICE_ICON_PATHS[value] ? value : null);
  const tile = (on) => ({ height: 44, minWidth: 0, borderRadius: 8, cursor: busy ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: 0, fontFamily: "inherit",
    border: `1.5px solid ${on ? accent : c.inputBorder}`, background: on ? `${accent}14` : "transparent", color: on ? accent : c.textSub, opacity: busy ? 0.6 : 1 });
  const pick = (k) => { if (!busy && k !== cur) onChange(k); };
  const label = cur === "none" ? L("Geen icoon: alleen de naam", "No icon: name only", "Sin icono: solo el nombre")
    : cur ? SERVICE_ICON_LABEL(cur, lang)
    : `${L("Automatisch", "Automatic", "Automático")} · ${SERVICE_ICON_LABEL(autoKey, lang)}`;
  return (
    <div data-service-icon-picker>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(44px, 1fr))", gap: 6 }}>
        <button type="button" data-icon-opt="auto" aria-pressed={cur === null} title={L("Automatisch (op categorie en naam)", "Automatic (by category and name)", "Automático (por categoría y nombre)")}
          onClick={() => pick(null)} style={{ ...tile(cur === null), gridColumn: "span 2", gap: 6, fontSize: 10, fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase" }}>
          <ServiceIcon name={autoKey} size={16} color="currentColor" />{L("Auto", "Auto", "Auto")}
        </button>
        {/* Geen direct na Auto: twee brede tegels samen op de eerste rij, dan
            kan er bij geen enkele breedte een gat voor Geen vallen. */}
        <button type="button" data-icon-opt="none" aria-pressed={cur === "none"} title={L("Geen icoon: alleen de naam", "No icon: name only", "Sin icono: solo el nombre")}
          onClick={() => pick("none")} style={{ ...tile(cur === "none"), gridColumn: "span 2", fontSize: 10, fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase", borderStyle: cur === "none" ? "solid" : "dashed" }}>
          {L("Geen", "None", "Ninguno")}
        </button>
        {SERVICE_ICONS.map(ic => (
          <button key={ic.key} type="button" data-icon-opt={ic.key} aria-pressed={cur === ic.key} aria-label={ic[lang] || ic.en} title={ic[lang] || ic.en}
            onClick={() => pick(ic.key)} style={tile(cur === ic.key)}>
            <ServiceIcon name={ic.key} size={20} color="currentColor" />
          </button>
        ))}
      </div>
      <div data-icon-current style={{ fontSize: 11, color: c.textMuted, marginTop: 8 }}>{label}</div>
    </div>
  );
}

function PTitle({ children, sub }) {
  const { colors: c } = useTheme();
  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ fontFamily: "var(--app-display-font, 'Cormorant Garamond', serif)", fontWeight: 300, fontSize: 26, color: c.text }}>{children}</div>
      {sub && <div style={{ fontSize: 11, color: c.textLabel, letterSpacing: "0.04em", marginTop: 5 }}>{sub}</div>}
    </div>
  );
}

function SL({ children }) {
  const { colors: c } = useTheme();
  return <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: c.textMuted, marginBottom: 12 }}>{children}</div>;
}

// Elke knop zet zijn EIGEN modus: het actieve zonnetje nog eens aantikken liet
// het thema juist omslaan naar donker. toggle() bewaart de keuze (localStorage).
// `lang` is optioneel, net als bij Header: zonder valt hij terug op <html lang>.
function ThemeToggle({ lang } = {}) {
  const { theme, toggle } = useTheme();
  let L = lang;
  if (!L) { try { L = document.documentElement.lang; } catch { L = ""; } }
  const modeLabel = (m) => m === "light"
    ? (L === "nl" ? "Lichte modus" : L === "es" ? "Modo claro" : "Light mode")
    : (L === "nl" ? "Donkere modus" : L === "es" ? "Modo oscuro" : "Dark mode");
  return (
    <div className="lang-toggle">
      {[["light","sun"], ["dark","moon"]].map(([m, icon]) => (
        <button key={m} aria-label={modeLabel(m)} aria-pressed={theme === m} className={`lang-btn ${theme === m ? "active" : "inactive"}`} onClick={() => { if (theme !== m) toggle(); }} style={{ padding: "7px 10px", display: "flex", alignItems: "center" }}><NavIcon name={icon} size={14} color="currentColor" /></button>
      ))}
    </div>
  );
}

// ─── PLAN COMPARISON TABLE ───────────────────────────────────
// Single source of truth for "what does each plan actually include".
// Rendered on the landing page (under pricing) and in the in-app plan
// picker. Keep in sync with the real gating in OwnerApp (isStarter).
// Cell values: true = included, false = not included, string = shown as-is.
const planMatrix = (lang) => {
  // nl / en / es; elke andere taal krijgt Engels.
  const L = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  return [
    { group: L("Boekingen & agenda", "Bookings & calendar", "Reservas y agenda"), rows: [
      [L("Eigen boekingspagina (vellu.cc/jouw-naam)", "Your own booking page (vellu.cc/your-name)", "Tu propia página de reservas (vellu.cc/tu-nombre)"), true, true],
      [L("Boekingspagina in NL, EN en ES", "Booking page in EN, NL and ES", "Página de reservas en ES, NL y EN"), true, true],
      [L("Onbeperkte boekingen, 0% commissie", "Unlimited bookings, 0% commission", "Reservas ilimitadas, 0% de comisión"), true, true],
      [L("Aanbetaling of vooruitbetalen", "Deposits or prepayment", "Depósito o pago por adelantado"), true, true],
      [L("No-show-vergoeding", "No-show fee", "Tarifa por no presentarse"), true, true],
      [L("Agenda (dag / week / maand)", "Calendar (day / week / month)", "Agenda (día / semana / mes)"), true, true],
      [L("Wachtlijst", "Waitlist", "Lista de espera"), true, true],
      [L("Instelbaar tijdslot-interval", "Custom time slot interval", "Intervalo de horarios a tu medida"), true, true],
      [L("Blokkeer- & uitzonderingsdagen", "Blocked & exception days", "Días bloqueados y excepciones"), true, true],
      [L("Middagpauze & pauze tussen afspraken", "Lunch break & buffer between appointments", "Pausa de mediodía y margen entre citas"), true, true],
      [L("Instelbare annuleringstermijn", "Custom cancellation deadline", "Plazo de cancelación a tu medida"), true, true],
      [L("No-show-blokkade", "No-show blocking", "Bloqueo por inasistencia"), true, true],
      // De Google Agenda-koppeling staat sinds 05-10-2026 uit; de agenda-feed
      // werkt ook in Google Agenda (abonneren via URL).
      [L("Agenda in je telefoon (iCal, ook Google Agenda)", "Calendar on your phone (iCal, also Google Calendar)", "Calendario en tu teléfono (iCal, también Google Calendar)"), true, true],
    ]},
    { group: L("Communicatie", "Communication", "Comunicación"), rows: [
      [L("Bevestigings- & herinneringsmails", "Confirmation & reminder emails", "Correos de confirmación y recordatorio"), true, true],
      [L("Review-verzoek na bezoek", "Post-visit review request", "Solicitud de reseña tras la visita"), true, true],
      [L("Verjaardagsmail met kortingscode", "Birthday email with discount code", "Correo de cumpleaños con código de descuento"), true, true],
      [L("Stempelkaart (spaarkaart)", "Stamp card (loyalty)", "Tarjeta de sellos (fidelidad)"), true, true],
      [L("Herboek-herinnering na een tijdje weg", "Rebook reminder after a while away", "Recordatorio para volver a reservar tras un tiempo"), true, true],
      [L("Nieuwsbrief naar al je klanten", "Newsletter to all your clients", "Boletín para todos tus clientes"), false, true],
      [L("Klantenlijst exporteren (CSV)", "Client export (CSV)", "Exportar clientes (CSV)"), true, true],
    ]},
    { group: L("Team", "Team", "Equipo"), rows: [
      [L("Medewerkers", "Staff members", "Empleados"), L("Max 3", "Up to 3", "Máx. 3"), L("Onbeperkt", "Unlimited", "Ilimitados")],
      [L("Werktijden & diensten per medewerker", "Per-staff schedules & services", "Horarios y servicios por empleado"), true, true],
      [L("Eigen login per medewerker", "Own login per staff member", "Inicio de sesión propio por empleado"), false, true],
    ]},
    { group: L("Salon & branding", "Salon & branding", "Salón y marca"), rows: [
      [L("Eigen logo & kleuren", "Your logo & colors", "Tu logo y tus colores"), true, true],
      [L("Categorieën, varianten & extra's", "Categories, variants & extras", "Categorías, variantes y extras"), true, true],
      [L("Portfolio foto's per behandeling", "Portfolio photos per treatment", "Fotos de portfolio por tratamiento"), true, true],
      [L("Vindbaar in de Vellu salon-zoeker", "Listed in the Vellu salon finder", "Visible en el buscador de salones de Vellu"), true, true],
      [L("Eigen lettertype op je pagina", "Your own font on your page", "Tu propia tipografía en tu página"), false, true],
      [L("Meerdere locaties", "Multiple locations", "Varias ubicaciones"), false, true],
    ]},
    { group: L("Kassa & verkoop", "Till & sales", "Caja y ventas"), rows: [
      [L("Producten verkopen (online + aan de balie)", "Sell products (online + at the counter)", "Vender productos (online y en el mostrador)"), false, true],
      [L("Kassa: afrekenen met pin, contant of betaalverzoek", "Till: check out by card, cash or payment request", "Caja: cobrar con tarjeta, efectivo o solicitud de pago"), false, true],
      [L("Kassabon printen of als PDF (auto-print mogelijk)", "Print receipts or save as PDF (auto-print available)", "Imprimir tickets o guardarlos en PDF (impresión automática disponible)"), false, true],
      [L("Kadobonnen verkopen & inwisselen", "Sell & redeem gift cards", "Vender y canjear tarjetas regalo"), false, true],
      [L("Voorraadbeheer met barcode-scanner", "Inventory with barcode scanner", "Gestión de inventario con escáner de códigos de barras"), false, true],
      [L("Verkoophistorie per dag, corrigeren & verwijderen", "Daily sales history with corrections", "Historial de ventas diario con correcciones"), false, true],
      [L("Dag-, maand- & jaarrapporten (PDF)", "Daily, monthly & yearly sales reports (PDF)", "Informes de ventas diarios, mensuales y anuales (PDF)"), false, true],
    ]},
    { group: L("Klanten & inzicht", "Clients & insights", "Clientes y estadísticas"), rows: [
      [L("Klantenbeheer met historie", "Client management with history", "Gestión de clientes con historial"), true, true],
      [L("Klanten importeren (Excel of CSV, incl. verjaardagen)", "Import clients (Excel or CSV, incl. birthdays)", "Importar clientes (Excel o CSV, incl. cumpleaños)"), true, true],
      [L("Komende afspraken importeren uit je oude systeem", "Import upcoming appointments from your old system", "Importar las próximas citas de tu sistema anterior"), true, true],
      [L("Facturen met BTW", "VAT invoices", "Facturas con IVA"), true, true],
      [L("Kortingscodes", "Discount codes", "Códigos de descuento"), false, true],
      [L("Analytics dashboard", "Analytics dashboard", "Panel de estadísticas"), false, true],
    ]},
    { group: L("Support", "Support", "Soporte"), rows: [
      [L("AI-assistent in de app (direct antwoord)", "In-app AI assistant (instant answers)", "Asistente de IA en la app (respuestas al instante)"), true, true],
      [L("Email support", "Email support", "Soporte por correo electrónico"), true, true],
      [L("Prioriteit support", "Priority support", "Soporte prioritario"), false, true],
    ]},
  ];
};

function PlanCompareTable({ lang, accent = ACCENT, defaultOpen = false }) {
  const { colors: c } = useTheme();
  const [open, setOpen] = useState(defaultOpen);
  const nl = lang === "nl";
  const es = lang === "es";
  const perMonth = nl ? "/mnd" : es ? "/mes" : "/mo";
  const cell = (v) => {
    if (v === true) return <NavIcon name="check" size={14} color={accent} />;
    if (v === false) return <span style={{ color: c.textMuted, opacity: 0.6 }}>—</span>;
    return <span style={{ fontSize: 11, color: c.textSub, fontWeight: 500 }}>{v}</span>;
  };
  return (
    <div style={{ maxWidth: 700, margin: "0 auto", width: "100%" }}>
      <button
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className="btn-ghost"
        style={{ width: "100%", padding: "12px 18px", fontSize: 12, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }}
      >
        {nl ? "Vergelijk alle features" : es ? "Comparar todas las funciones" : "Compare all features"}
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" style={{ transition: "transform 0.2s", transform: open ? "rotate(180deg)" : "none" }}><polyline points="6 9 12 15 18 9" /></svg>
      </button>
      {open && (
        <div style={{ marginTop: 14, background: c.bgCard, border: `1px solid ${c.border}`, borderRadius: 20, overflow: "hidden" }}>
          {/* Header */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 76px 96px", alignItems: "center", padding: "14px 16px", borderBottom: `1px solid ${c.border}`, position: "sticky", top: 0, background: c.bgCard, zIndex: 1 }}>
            <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: c.textLabel }}>{es ? "Función" : "Feature"}</div>
            <div style={{ fontSize: 11, fontWeight: 600, textAlign: "center", color: c.text }}>Starter<div style={{ fontSize: 9, fontWeight: 400, color: c.textMuted }}>€19{perMonth}</div></div>
            <div style={{ fontSize: 11, fontWeight: 600, textAlign: "center", color: accent }}>Professional<div style={{ fontSize: 9, fontWeight: 400, color: c.textMuted }}>€35{perMonth}</div></div>
          </div>
          {planMatrix(lang).map((g, gi) => (
            <div key={gi}>
              <div style={{ padding: "12px 16px 6px", fontSize: 9, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: accent }}>{g.group}</div>
              {g.rows.map(([label, starter, pro], ri) => (
                <div key={ri} style={{ display: "grid", gridTemplateColumns: "1fr 76px 96px", alignItems: "center", padding: "8px 16px", borderBottom: (gi === planMatrix(lang).length - 1 && ri === g.rows.length - 1) ? "none" : `1px solid ${c.border}` /* was `${c.border}55`: hex-alfa achter een rgba() = ongeldige kleur, dus geen lijn */ }}>
                  <div style={{ fontSize: 12, color: c.textSub, paddingRight: 8 }}>{label}</div>
                  <div style={{ textAlign: "center" }}>{cell(starter)}</div>
                  <div style={{ textAlign: "center" }}>{cell(pro)}</div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LangToggle({ lang, setLang }) {
  // Reads from the LANGUAGES registry so adding a new UI language is just an
  // entry in that array + a matching T.xx object — no edits here needed.
  return (
    <div className="lang-toggle">
      {LANGUAGES.map(({ code, label }) => (
        <button key={code} className={`lang-btn ${lang === code ? "active" : "inactive"}`} onClick={() => setLang(code)}>{label}</button>
      ))}
    </div>
  );
}

// Terugknop: een SVG-pijl in plaats van het teken "←" (huisregel: geen
// glyphs) en een echte naam voor schermlezers. `lang` is optioneel; zonder
// valt hij terug op de taal die App.jsx op <html lang> zet.
function Header({ title, subtitle, right, onBack, accent, lang }) {
  const { colors: c } = useTheme();
  let L = lang;
  if (!L) { try { L = document.documentElement.lang; } catch { L = ""; } }
  const backLabel = L === "nl" ? "Terug" : L === "es" ? "Volver" : "Back";
  return (
    <div style={{ padding: "20px 22px 0", display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {onBack && (
          <button className="btn-ghost" aria-label={backLabel} title={backLabel} style={{ padding: "7px 12px", fontSize: 13, display: "inline-flex", alignItems: "center" }} onClick={onBack}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><line x1="19" y1="12" x2="5" y2="12" /><polyline points="12 19 5 12 12 5" /></svg>
          </button>
        )}
        <div>
          <div style={{ fontFamily: "var(--app-display-font, 'Cormorant Garamond', serif)", fontSize: 21, fontWeight: 400, letterSpacing: "0.06em" }}>{title}</div>
          {subtitle && <div style={{ fontSize: 10, color: c.textMuted, marginTop: 3, letterSpacing: "0.08em" }}>{subtitle}</div>}
        </div>
      </div>
      {right}
    </div>
  );
}


// ─── LINKIFY ─────────────────────────────────────────────────
// Omschrijvingen van diensten, varianten en producten zijn platte tekst die de
// salon zelf typt — en daar plakken ze regelmatig een URL in: een nazorgpagina,
// een prijslijst, hun voorwaarden. Zonder deze helper staat die URL er als dode
// tekst en moet de klant hem overtypen (gevonden bij My Whims and More, die een
// nazorg-link in haar dienstomschrijving wilde).
//
// Bewust GEEN dangerouslySetInnerHTML: we splitsen de tekst op de match en maken
// alleen dat stukje een <a>, de rest blijft gewone tekst. Salon-invoer kan dus
// nooit HTML injecteren.
//
// E-mailadressen eerst: anders werd van "info@mijnsalon.nl" alleen het domein
// een link naar https://mijnsalon.nl (de \b matcht tussen @ en het domein) en
// kwam de klant op een website die misschien niet eens bestaat. Een adres wordt
// nu een mailto:-link als geheel.
const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/i;
const LINK_RE = new RegExp(
  // 0. e-mailadressen: naam@domein.tld
  "[a-z0-9._%+-]+@[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.[a-z]{2,}" +
  "|" +
  // 1. expliciete links: https://… of www.…
  "(?:https?:\\/\\/|www\\.)[^\\s<>]+" +
  "|" +
  // 2. kale domeinen met bekende TLD: mijnsalon.com/nazorg
  "\\b[a-z0-9][a-z0-9-]*(?:\\.[a-z0-9-]+)*\\.(?:com|net|org|info|biz|eu|nl|be|es|cc|app|io|co|shop|store|site|online|beauty|salon|de|fr|pt|us|ca|aw|cw|sr)(?:\\/[^\\s<>]*)?",
  "gi"
);

// Sluitpunt van een zin ("… lees hier: vellu.cc/nazorg.") hoort niet bij de URL.
// Een haakje sluiten we alleen af als het ook geopend werd binnen de match.
function trimUrlTail(raw) {
  while (raw.length > 0) {
    const last = raw[raw.length - 1];
    if (".,;:!?".includes(last)) { raw = raw.slice(0, -1); continue; }
    if (last === ")" && (raw.match(/\(/g) || []).length < (raw.match(/\)/g) || []).length) {
      raw = raw.slice(0, -1); continue;
    }
    break;
  }
  return raw;
}

function Linkify({ text, color }) {
  if (!text) return null;
  const str = String(text);
  const re = new RegExp(LINK_RE.source, "gi");
  const out = [];
  let cursor = 0, m, i = 0;
  while ((m = re.exec(str)) !== null) {
    const url = trimUrlTail(m[0]);
    if (!url) { re.lastIndex = m.index + m[0].length; continue; }
    if (m.index > cursor) out.push(str.slice(cursor, m.index));
    const isMail = EMAIL_RE.test(url);
    out.push(
      <a key={`l${i++}`} href={isMail ? `mailto:${url}` : /^https?:\/\//i.test(url) ? url : `https://${url}`}
        {...(isMail ? {} : { target: "_blank", rel: "noopener noreferrer" })}
        onClick={e => e.stopPropagation()}
        style={{ color: color || "inherit", textDecoration: "underline", textUnderlineOffset: 2, wordBreak: "break-word" }}>
        {url}
      </a>
    );
    cursor = m.index + url.length;
    re.lastIndex = cursor;
  }
  if (cursor < str.length) out.push(str.slice(cursor));
  return <>{out}</>;
}

// ─── GERESERVEERDE SLUGS ─────────────────────────────────────
// Paden die nooit een salon-slug mogen worden: ze zouden echte routes van de
// app (App.jsx <Routes>) of statische bestanden overschaduwen, en de salon
// kreeg dan een boekingslink die nooit haar pagina toont. Eén lijst voor de
// slug-editor (OwnerApp) en het aanmelden (LandingScreen); de database weigert
// dezelfde namen (profiles_guard_privileged). Altijd in kleine letters toetsen.
const RESERVED_SLUGS = new Set([
  "owner", "staff", "admin", "cancel", "privacy", "terms", "dpa",
  "voorwaarden", "contact", "api", "assets", "public", "static",
  "auth", "login", "signup", "signin", "logout", "reset", "review",
  "integrations", "beoordeel", "rate",
  "_", "app", "www",
  "sitemap.xml", "robots.txt", "manifest.json",
]);

// ─── EXPORTS ─────────────────────────────────────────────────
// ─── ATELIER-HUID (nieuwe merkwereld, 2026-08-27) ────────────────────────────
// Faisals aardpalet voor alles vóór de app: landing, login, wachtwoordherstel
// en planKeuze. De app zelf (dashboard) behoudt zijn eigen licht/donker-thema.
//   Deep Espresso Clay #5B4C3A · Rich Earth Brown #8A7356 · Soft Mushroom
//   Beige #C4B39A · Warm Putty #DED1BA · Gentle Bone White #F4EFE6
const AT = {
  ESPRESSO: "#5B4C3A",
  EARTH: "#8A7356",
  MUSHROOM: "#C4B39A",
  PUTTY: "#DED1BA",
  BONE: "#F4EFE6",
  DEEP: "#453A2B", // verdiept espresso: lopende tekst óp mushroom (AA)
};
// Hoekradius van knoppen, toggles en velden in de Atelier-huid. Faisal 15-09:
// geen pillen meer maar "vierkant zoals vev.co" — één zachte hoek van 8px
// (compacte segmentknoppen 6px, badges 4px). Het app-dashboard houdt zijn
// eigen pilvormen; dit geldt voor de website en de login/plan-schermen.
const AT_RADIUS = 8;

// Thema-vormig kleurenobject zodat bestaande componenten (c.bg, c.border, …)
// zonder verbouwing op de Atelier-huid kunnen draaien. textSub/textLabel zijn
// espresso-mengingen: kleine tekst moet AA-contrast op bone houden.
const AT_COLORS = {
  bg: AT.BONE,
  bgCard: "#FAF6EE",
  text: AT.ESPRESSO,
  textSub: "#6B5A45",
  textLabel: "#75634B",
  textMuted: AT.EARTH,
  border: AT.PUTTY,
  inputBorder: AT.MUSHROOM,
  inputBg: "#FAF6EE",
  selectBg: "#FAF6EE",
  btnOnDark: AT.BONE,
  success: "#5f7d54",
};

// Scoped stylesheet voor pagina's in de Atelier-huid: knoppen/inputs los van
// het app-thema (anders lekt donker thema de bone-pagina in) + de generieke
// bewegingsklassen (cursor-ring, kaartgloed, marquee). Render hem één keer en
// zet className="atelier" op de paginawortel.
function AtelierSkin() {
  return (
    <style>{`
      /* Vaste lichte huid: native onderdelen (vinkje, scrollbalk) ook licht,
         wat het app-thema op :root ook zegt. */
      .atelier { color-scheme: only light; }
      .atelier .btn-primary { background: ${AT.ESPRESSO}; color: ${AT.BONE}; border: 1px solid ${AT.ESPRESSO}; border-radius: ${AT_RADIUS}px; font-family: var(--body-font, 'Jost', sans-serif); font-weight: 600; letter-spacing: 0.1em; text-transform: uppercase; cursor: pointer; transition: transform 0.2s ease, box-shadow 0.2s ease, background 0.2s ease; box-shadow: none; }
      /* Ring van de Opslaan-knop, net als in de app en op de boekingspagina
         (11-12-2026): de espresso rand, een smalle bone spleet, dan de vulling. */
      .atelier .btn-primary { box-shadow: inset 0 0 0 2px ${AT_COLORS.bg}; }
      .atelier .btn-primary:hover { transform: translateY(-1px); background: #4a3e2f; box-shadow: inset 0 0 0 2px ${AT_COLORS.bg}, 0 14px 28px -16px ${AT.ESPRESSO}; }
      .atelier .btn-ghost { background: transparent; color: ${AT.ESPRESSO}; border: 1px solid ${AT.MUSHROOM}; border-radius: ${AT_RADIUS}px; font-family: var(--body-font, 'Jost', sans-serif); font-weight: 500; letter-spacing: 0.08em; text-transform: uppercase; cursor: pointer; transition: border-color 0.2s ease, background 0.2s ease; }
      .atelier .btn-ghost:hover { border-color: ${AT.EARTH}; background: ${AT.PUTTY}55; }
      .atelier .input-field { background: ${AT_COLORS.inputBg}; border: 1px solid ${AT_COLORS.inputBorder}; color: ${AT.ESPRESSO}; font-family: var(--body-font, 'Jost', sans-serif); outline: none; }
      .atelier .input-field::placeholder { color: ${AT.EARTH}; }
      .atelier .input-field:focus { border-color: ${AT.EARTH}; }
      .atelier select, .atelier option { color: ${AT.ESPRESSO}; }
      .atelier ::selection { background: ${AT.PUTTY}; }
      .atelier .lang-toggle { background: ${AT_COLORS.bgCard}; border: 1px solid ${AT.PUTTY}; border-radius: ${AT_RADIUS}px; }
      .atelier .lang-btn { border-radius: ${AT_RADIUS - 2}px; }
      .atelier .lang-btn.active { background: ${AT.ESPRESSO}; color: ${AT.BONE}; box-shadow: inset 0 0 0 1px ${AT.ESPRESSO}, inset 0 0 0 3px ${AT_COLORS.bg}; }
      .atelier .lang-btn.inactive { background: transparent; color: ${AT.EARTH}; }
      /* Eigen vinkje (22-09-2026, Faisal: "the remember me icon before clicking
         it is black"). Het native vinkje volgde het app-thema: de ThemeProvider
         zet input { color-scheme: dark } rechtstreeks op elk invoerveld, en
         dat wint van de "only light" die .atelier overerft — dus een zwart
         hokje op de bone-kaart. Zelf tekenen: bone vlak, mushroom rand, espresso
         met een bone vinkje als hij aanstaat. Het vinkje is een achtergrond-
         afbeelding, geen ::before: dat werkt in elke browser op appearance:none. */
      .atelier .at-check { appearance: none; -webkit-appearance: none; width: 16px; height: 16px; margin: 0; padding: 0; flex-shrink: 0; border-radius: 4px; border: 1.5px solid ${AT.MUSHROOM}; background: ${AT_COLORS.inputBg} center / 10px 10px no-repeat; color-scheme: only light; cursor: pointer; transition: background-color 0.15s ease, border-color 0.15s ease; }
      .atelier .at-check:hover { border-color: ${AT.EARTH}; }
      .atelier .at-check:focus-visible { outline: 2px solid ${AT.EARTH}66; outline-offset: 2px; }
      .atelier .at-check:checked { background-color: ${AT.ESPRESSO}; border-color: ${AT.ESPRESSO}; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23F4EFE6' stroke-width='3.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='20 6 9 17 4 12'/%3E%3C/svg%3E"); }
      .vl-marquee-track { animation: vlMarquee 32s linear infinite; }
      .vl-marquee:hover .vl-marquee-track { animation-play-state: paused; }
      @keyframes vlMarquee { to { transform: translateX(-50%); } }
      .vl-cursor { position: fixed; top: 0; left: 0; width: 28px; height: 28px; margin: -14px 0 0 -14px; border: 1px solid ${AT.EARTH}; border-radius: 50%; pointer-events: none; z-index: 80; transition: width 0.25s ease, height 0.25s ease, margin 0.25s ease, border-color 0.25s ease; }
      .vl-cursor.grow { width: 46px; height: 46px; margin: -23px 0 0 -23px; border-color: ${AT.ESPRESSO}; }
      .vl-cursor-dot { position: fixed; top: 0; left: 0; width: 4px; height: 4px; margin: -2px 0 0 -2px; border-radius: 50%; background: ${AT.ESPRESSO}; pointer-events: none; z-index: 80; }
      .vl-cursor.on-mid { border-color: ${AT.ESPRESSO}; }
      .vl-cursor.on-dark, .vl-cursor.on-dark.grow { border-color: ${AT.BONE}; }
      .vl-cursor-dot.on-dark { background: ${AT.BONE}; }
      .vl-glow { position: relative; }
      .vl-glow::after { content: ""; position: absolute; inset: 0; border-radius: inherit; background: radial-gradient(260px circle at var(--mx, 50%) var(--my, 50%), ${AT.MUSHROOM}40, transparent 65%); opacity: 0; transition: opacity 0.3s ease; pointer-events: none; }
      .vl-glow:hover::after { opacity: 1; }
      @media (hover: none) { .vl-glow::after { display: none; } }
      @media (prefers-reduced-motion: reduce) { .vl-marquee-track { animation: none; } }
    `}</style>
  );
}

export {
  THEMES, ThemeContext, ThemeProvider, useTheme, AppSplash,
  Skeleton, DashboardSkeleton,
  useToast, ToastContainer,
  useConfirm, ConfirmModal,
  useFocusTrap, useSEO, useDashboardScrollbars,
  compressImage, uploadErrorText, sendEmails, sendSMS, confirmStatusLine, createCancellationToken, VAPID_PUBLIC_KEY,
  AT, AT_COLORS, AT_RADIUS, AtelierSkin,
  rememberRef, storedRef, useReferralPromo, rewardLabel, promoEndLabel,
  REFERRAL_NEW_SALON_DAYS, referralNewSalonDays, referralReferrerDays, newSalonRewardLabel,
  // Tijdzone-helpers: geëxporteerd zodat andere schermen die met salon-tijd
  // moeten rekenen dezelfde tabel gebruiken als de edge-functies.
  TZ_BY_COUNTRY, US_TIMEZONES, TIMEZONES_BY_COUNTRY, tzFor, guessUsTimezone, localToUtc,
  ACCENT,
  getGoogleCalUrl, getWhatsAppUrl, getWhatsAppBookingMsg, getWhatsAppClientBookedMsg, getWhatsAppReminderMsg, getWhatsAppPaymentMsg, getWhatsAppRefundMsg, getWhatsAppNoShowFeeMsg,
  getPaymentLinkWithAmount,
  getToday, fmt, parseDate, getDays,
  TIMES, genTimes, SLOT_INTERVALS, DAY_NL, DAY_EN, DAY_ES, DAY_FULL_NL, DAY_FULL_EN, DAY_FULL_ES, MON_NL, MON_EN, MON_ES,
  DEFAULT_HOURS,
  T,
  LANGUAGES, COUNTRIES,
  CURRENCIES, currencyForCountry, curSym, fmtMoney, fmtAmt, fmtPrice, taxForCountry,
  // Regio-opmaak (VS fase 2)
  setFormatRegion, formatRegion, fmtTime, fmtTimesIn, dateLocale, fmtNumDate, isUsCountry, ownerLangFor, salonLangOf, SALON_LANGS,
  TAX_RULES, TAX_REGIONS_BY_COUNTRY, taxRuleFor, resolveTax,
  PAGE_FONTS, getPageFont, ensurePageFontLoaded,
  makeCSS,
  Layout, NavIcon, ServiceIcon, ServiceIconPicker, SERVICE_ICONS, SERVICE_ICON_LABEL, serviceIconKeyOf, PTitle, SL, ThemeToggle, LangToggle, Header, PlanCompareTable, planMatrix, variantFromPrice,
  Linkify,
  RESERVED_SLUGS,
  supabase,
};
