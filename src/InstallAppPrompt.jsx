// Shared PWA install prompt — used by both the public salon profile page
// (ClientApp) and the owner dashboard (OwnerApp). Dismissible banner +
// platform-specific install flow:
//
//   * Android / Chromium mobile: capture `beforeinstallprompt` and trigger
//     the native install dialog via .prompt() on click.
//   * iOS Safari: no programmatic install API, so show a bottom-sheet modal
//     with step-by-step "Share -> Add to Home Screen" instructions.
//
// Callers pass scope-specific props (dismissKey, title, subtitle) so the
// same component can nudge customers on a salon profile ("Install Vellu —
// faster access to TTNB") or owners on the dashboard ("Install Vellu —
// quick access to your dashboard").

import { useState, useEffect } from "react";
import { AT, selRing } from "./shared.jsx";
import { deviceOf } from "./deviceKind.js";

// Kleur van de knoppen (22-09-2026, Faisal: "u can barely read the install
// thing … it should be brown and match the apps theme"). Dit is een bericht
// van Vellu zelf, niet van de salon, dus het Vellu-bruin van het app-icoon
// ernaast — en niet het salonaccent. Dat accent ging hier ook mis: een
// lichtroze salon (TT Bonaire) krijgt in het lichte thema een bijna-zwart
// genormaliseerd accent, en daarop stond hardcoded donkere tekst.
const BRAND = AT.ESPRESSO;
const BRAND_INK = AT.BONE;

// Chrome vuurt beforeinstallprompt één keer per paginabezoek. Een banner die
// later opnieuw mount, miste het dan en bleef weg: de medewerker-app zet hem op
// de telefoon binnen de app-schil en op een breed scherm erboven, dus draaien
// van staand naar liggend mount hem opnieuw (11-12-2026). Daarom bewaren we
// het event ook hier. We houden zelf niets tegen: hergebruik alleen als een
// eerdere banner het al had tegengehouden (defaultPrevented), dus precies de
// situatie van vóór het opnieuw mounten.
let lastInstallEvent = null;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => { lastInstallEvent = e; });
  window.addEventListener("appinstalled", () => { lastInstallEvent = null; });
}
const reusableInstallEvent = () => (lastInstallEvent && lastInstallEvent.defaultPrevented ? lastInstallEvent : null);

// Uitleg voor de iPhone. Spaans erbij, drie stappen in plaats van "2 simpele
// stappen", en in nieuwere iPhones zit de Deel-knop soms achter de drie puntjes
// (01-01-2027). Op een iPad staat die knop rechtsboven (ipad...).
const IOS_COPY = {
  nl: {
    iosTitle: "App installeren",
    iosIntro: "In 3 stappen staat Vellu op je telefoon. Je hebt geen App Store nodig.",
    iosStep1: "Tik op de Delen-knop",
    iosStep1Sub: "Onderaan in Safari. Zie je hem niet? Tik eerst op de drie puntjes.",
    ipadIntro: "In 3 stappen staat Vellu op je iPad. Je hebt geen App Store nodig.",
    ipadStep1Sub: "Rechtsboven in Safari",
    iosStep2: "Kies 'Zet op beginscherm'",
    iosStep2Sub: "Scroll omlaag in het Delen-menu",
    iosStep3: "Tik op 'Voeg toe'",
    iosStep3Sub: "Rechtsboven om te bevestigen",
    iosDone: "Klaar",
  },
  en: {
    iosTitle: "Install the app",
    iosIntro: "Vellu is on your phone in 3 steps. No App Store needed.",
    iosStep1: "Tap the Share button",
    iosStep1Sub: "At the bottom in Safari. Don't see it? Tap the three dots first.",
    ipadIntro: "Vellu is on your iPad in 3 steps. No App Store needed.",
    ipadStep1Sub: "At the top right in Safari",
    iosStep2: "Choose 'Add to Home Screen'",
    iosStep2Sub: "Scroll down in the Share menu",
    iosStep3: "Tap 'Add'",
    iosStep3Sub: "Top-right to confirm",
    iosDone: "Got it",
  },
  es: {
    iosTitle: "Instalar la app",
    iosIntro: "En 3 pasos tienes Vellu en tu teléfono. No necesitas la App Store.",
    iosStep1: "Toca el botón Compartir",
    iosStep1Sub: "Abajo en Safari. ¿No lo ves? Toca primero los tres puntos.",
    ipadIntro: "En 3 pasos tienes Vellu en tu iPad. No necesitas la App Store.",
    ipadStep1Sub: "Arriba a la derecha en Safari",
    iosStep2: "Elige 'Añadir a pantalla de inicio'",
    iosStep2Sub: "Baja en el menú Compartir",
    iosStep3: "Toca 'Añadir'",
    iosStep3Sub: "Arriba a la derecha, para confirmar",
    iosDone: "Listo",
  },
};

// Het blad met de drie stappen. Ook los te openen, vanuit de startlijst.
// note: extra regel boven de knop. onClose: ernaast getikt; onDone: de knop.
export function IosInstallGuide({ lang = "nl", c, iosCopy = null, note, onClose, onDone }) {
  const ios = iosCopy || IOS_COPY[lang] || IOS_COPY.en;
  const [ipad] = useState(() => deviceOf({ ua: navigator.userAgent || "", touch: navigator.maxTouchPoints || 0 }).os === "ipad");
  return (
    <div
      data-ios-guide
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)",
        display: "flex", alignItems: "flex-end", justifyContent: "center",
        zIndex: 1000, animation: "fadeUp 0.3s ease", fontFamily: "var(--body-font, 'Jost', sans-serif)",
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          background: c.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24,
          padding: "28px 24px",
          paddingBottom: `calc(28px + env(safe-area-inset-bottom, 0px))`,
          width: "100%", maxWidth: 480,
          borderTop: `1px solid ${c.border}`,
          borderLeft: `1px solid ${c.border}`,
          borderRight: `1px solid ${c.border}`,
          animation: "fadeUp 0.35s cubic-bezier(0.16,1,0.3,1)",
        }}
      >
        <div style={{ width: 36, height: 4, borderRadius: 2, background: c.border, margin: "0 auto 20px" }} />
        <div style={{ textAlign: "center", marginBottom: 8 }}>
          <img
            src="/icon-192-v2.png" alt=""
            style={{ width: 56, height: 56, borderRadius: 13, border: `1px solid ${c.border}`, marginBottom: 12 }}
            onError={e => { e.target.style.display = "none"; }}
          />
          <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 24, fontWeight: 300, color: c.text, marginBottom: 4 }}>{ios.iosTitle}</div>
          <div style={{ fontSize: 13, color: c.textSub, lineHeight: 1.5, maxWidth: 320, margin: "0 auto" }}>{(ipad && ios.ipadIntro) || ios.iosIntro}</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 24, marginBottom: 20 }}>
          {[
            { num: "1", title: ios.iosStep1, sub: (ipad && ios.ipadStep1Sub) || ios.iosStep1Sub, icon: (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>
            )},
            { num: "2", title: ios.iosStep2, sub: ios.iosStep2Sub, icon: (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
            )},
            { num: "3", title: ios.iosStep3, sub: ios.iosStep3Sub, icon: (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            )},
          ].map(s => (
            <div key={s.num} style={{
              display: "flex", alignItems: "center", gap: 12,
              padding: "12px 14px",
              background: c.bgCard, border: `1px solid ${c.border}`, borderRadius: 14,
            }}>
              <div style={{
                width: 26, height: 26, borderRadius: "50%",
                background: `${BRAND}22`, color: c.text,
                display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: 12, fontWeight: 700, flexShrink: 0,
              }}>{s.num}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 500, color: c.text }}>{s.title}</div>
                <div style={{ fontSize: 11, color: c.textMuted, marginTop: 2 }}>{s.sub}</div>
              </div>
              <div style={{ color: c.textMuted, flexShrink: 0 }}>{s.icon}</div>
            </div>
          ))}
        </div>

        {note && <div style={{ fontSize: 12.5, color: c.textSub, lineHeight: 1.5, textAlign: "center", margin: "0 0 16px" }}>{note}</div>}

        <button
          onClick={onDone}
          style={{
            width: "100%", background: BRAND, color: BRAND_INK, border: "none", boxShadow: selRing(BRAND, c.bg, false),
            borderRadius: 8, padding: "14px", fontSize: 13, fontWeight: 600,
            letterSpacing: "0.08em", textTransform: "uppercase",
            cursor: "pointer", fontFamily: "var(--body-font, 'Jost', sans-serif)",
          }}
        >{ios.iosDone}</button>
      </div>
    </div>
  );
}

export default function InstallAppPrompt({
  // Unique localStorage key for this context's dismiss state. For salon
  // pages we scope per-salon (so dismissing at Salon A doesn't hide it
  // at Salon B); for the owner dashboard we use a single global key.
  dismissKey = "vellu_install_dismissed",
  // Banner copy. Caller supplies — component stays i18n-agnostic.
  title,
  subtitle,
  // iOS guide copy. Caller supplies translated strings; sensible NL defaults.
  iosCopy = null,
  // "Klaar" in de uitleg: 0 = de balk blijft voorgoed weg. Voor de eigenaar 7
  // dagen: wie op Klaar tikt heeft Vellu vaak nog niet op het beginscherm
  // staan, en zag de balk dan nooit meer terug (01-01-2027).
  doneSnoozeDays = 0,
  // Visual
  lang = "nl",
  c,
}) {
  // Global install-success key — shared across all contexts so a successful
  // install anywhere stops nagging everywhere.
  const globalKey = "vellu_install_dismissed";
  const snoozeKey = `${dismissKey}_until`;
  const [openedAt] = useState(() => Date.now());

  // Compute everything derivable from environment synchronously during render.
  // Keeps setup out of useEffect (React 19's react-hooks/set-state-in-effect).
  const env = (() => {
    if (typeof window === "undefined") return { eligible: false, platform: null };
    if (localStorage.getItem(globalKey) === "true") return { eligible: false, platform: null };
    if (localStorage.getItem(dismissKey) === "true") return { eligible: false, platform: null };
    if (doneSnoozeDays && Number(localStorage.getItem(snoozeKey)) > openedAt) return { eligible: false, platform: null };
    if (window.matchMedia?.("(display-mode: standalone)")?.matches) return { eligible: false, platform: null };
    if (window.navigator.standalone === true) return { eligible: false, platform: null };
    const ua = navigator.userAgent || "";
    const isIos = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
    const isAndroid = /Android/.test(ua);
    if (isIos) return { eligible: true, platform: "ios" };
    if (isAndroid) return { eligible: true, platform: "android" };
    return { eligible: false, platform: null };
  })();

  const reuse = env.eligible && env.platform === "android" ? reusableInstallEvent() : null;
  const [visible, setVisible] = useState(() => !!reuse);
  const [platform] = useState(env.platform);
  const [deferredPrompt, setDeferredPrompt] = useState(() => reuse);
  const [showIosGuide, setShowIosGuide] = useState(false);

  useEffect(() => {
    if (!env.eligible) return;

    if (env.platform === "ios") {
      const tid = setTimeout(() => setVisible(true), 2500);
      return () => clearTimeout(tid);
    }

    const onBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setVisible(true);
    };
    const onInstalled = () => {
      setVisible(false);
      localStorage.setItem(globalKey, "true");
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [env.eligible, env.platform]);

  const dismiss = () => {
    setVisible(false);
    localStorage.setItem(dismissKey, "true");
  };
  const guideDone = () => {
    setShowIosGuide(false);
    if (!doneSnoozeDays) { dismiss(); return; }
    setVisible(false);
    localStorage.setItem(snoozeKey, String(Date.now() + doneSnoozeDays * 86400000));
  };

  const install = async () => {
    if (platform === "ios") { setShowIosGuide(true); return; }
    if (!deferredPrompt) return;
    if (lastInstallEvent === deferredPrompt) lastInstallEvent = null; // kan maar één keer
    deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setVisible(false);
      localStorage.setItem(globalKey, "true");
    }
    setDeferredPrompt(null);
  };

  const installLabel = lang === "nl" ? "Installeer" : lang === "es" ? "Instalar" : "Install";
  const dismissLabel = lang === "nl" ? "Sluiten" : lang === "es" ? "Cerrar" : "Close";

  if (!visible) return null;

  return (
    <>
      <div style={{
        background: c.bgCard, borderBottom: `1px solid ${c.border}`,
        padding: "10px 14px",
        paddingTop: `calc(10px + env(safe-area-inset-top, 0px))`,
        display: "flex", alignItems: "center", gap: 12,
      }}>
        <img
          src="/icon-192-v2.png" alt=""
          style={{ width: 40, height: 40, borderRadius: 9, flexShrink: 0, border: `1px solid ${c.border}` }}
          onError={e => { e.target.style.display = "none"; }}
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: c.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{title}</div>
          <div style={{ fontSize: 11, color: c.textLabel, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{subtitle}</div>
        </div>
        <button
          onClick={install}
          data-install-btn
          style={{
            background: BRAND, color: BRAND_INK, border: "none",
            borderRadius: 8, padding: "8px 16px", boxShadow: selRing(BRAND, c.bg, false),
            fontSize: 11, fontWeight: 600, letterSpacing: "0.06em",
            textTransform: "uppercase", cursor: "pointer",
            fontFamily: "var(--body-font, 'Jost', sans-serif)", flexShrink: 0,
          }}
        >{installLabel}</button>
        <button
          onClick={dismiss} aria-label={dismissLabel}
          style={{
            background: "transparent", border: "none", color: c.textMuted,
            cursor: "pointer", padding: 6, display: "flex",
            alignItems: "center", justifyContent: "center", flexShrink: 0,
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
        </button>
      </div>

      {showIosGuide && <IosInstallGuide lang={lang} c={c} iosCopy={iosCopy} onClose={() => setShowIosGuide(false)} onDone={guideDone} />}
    </>
  );
}
