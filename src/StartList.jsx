// Startlijst op het dashboard van een nieuwe salon (01-01-2027). Vijf stappen in
// de volgorde die werkt: behandelingen, eigen afspraken, vaste klanten, meldingen
// op je telefoon, en dan pas de link delen. Wanneer hij er staat en wat klaar is:
// useStartList.js.
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { NavIcon, T } from "./shared.jsx";
import { Chevron } from "./settingsUI.jsx";
import { IosInstallGuide } from "./InstallAppPrompt.jsx";
import PushSettingsCard from "./PushSettings.jsx";
import { deviceOf } from "./deviceKind.js";
import { canShare, pageLinkOf } from "./shareLink.js";
import { START_APPTS, START_CLIENTS } from "./useStartList.js";

const TX = {
  nl: {
    first: "Welkom bij Vellu", title: "Aan de slag", progress: (n, m) => `${n} van ${m} klaar`, of: (n, m) => `${n} van ${m}`,
    hide: "Startlijst verbergen", hidden: "Startlijst verborgen", restore: "Terugzetten",
    services: "Zet je behandelingen erop", servicesSub: "Maak een foto van je prijslijst, dan staan ze er in een paar minuten op.",
    upload: "Prijslijst uploaden", self: "Zelf toevoegen",
    appts: "Zet je eigen afspraken erin", apptsSub: "Begin met de afspraken van de komende dagen, dan werkt je agenda meteen.",
    addAppt: "Afspraak toevoegen", imp: "Importeren",
    blocked: "Eerst je behandelingen", blockedSub: "Een afspraak hoort bij een behandeling. Zet die er dus eerst op.", toServices: "Naar je behandelingen",
    clients: "Voeg je vaste klanten toe", clientsSub: "Dan kies je ze zo uit je lijst als je een afspraak maakt.",
    addClient: "Klant toevoegen", impClients: "Lijst importeren",
    phone: "Zet Vellu op je telefoon, met meldingen aan", phoneSub: "Dan krijg je een seintje bij elke boeking.",
    iphone: "Op een iPhone werkt dat als Vellu op je beginscherm staat.", ipad: "Op een iPad werkt dat als Vellu op je beginscherm staat.", show: "Laat zien hoe",
    computer: "Het handigst op je telefoon: open daar vellu.cc en log in. Op deze computer kan het ook.",
    guideNote: "Open Vellu daarna vanaf je beginscherm. Daar zet je de meldingen aan.",
    pushDone: "Meldingen staan aan",
    share: "Deel je link", shareSub: "Zet hem in je Instagram-bio of stuur hem via WhatsApp, dan boeken klanten zelf.",
    shareEmpty: "Klanten kunnen pas boeken als je behandelingen erop staan.",
    shareBtn: "Delen", copy: "Kopieer link", view: "Bekijk pagina",
    later: "Later:", hours: "openingstijden nakijken", look: "logo en kleuren", and: "en",
    tour: "Of bekijk eerst de rondleiding",
  },
  en: {
    first: "Welcome to Vellu", title: "Getting started", progress: (n, m) => `${n} of ${m} done`, of: (n, m) => `${n} of ${m}`,
    hide: "Hide the start list", hidden: "Start list hidden", restore: "Put it back",
    services: "Add your treatments", servicesSub: "Take a photo of your price list and they're on in a few minutes.",
    upload: "Upload price list", self: "Add them myself",
    appts: "Add your own appointments", apptsSub: "Start with the next few days, so your calendar works right away.",
    addAppt: "Add appointment", imp: "Import",
    blocked: "Treatments first", blockedSub: "Every appointment has a treatment. So add those first.", toServices: "Go to your treatments",
    clients: "Add your regular clients", clientsSub: "Then you can pick them from your list when you add an appointment.",
    addClient: "Add client", impClients: "Import list",
    phone: "Put Vellu on your phone, with notifications on", phoneSub: "Then you hear about every booking.",
    iphone: "On an iPhone this works once Vellu is on your home screen.", ipad: "On an iPad this works once Vellu is on your home screen.", show: "Show me how",
    computer: "It's easiest on your phone: open vellu.cc there and log in. This computer works too.",
    guideNote: "Then open Vellu from your home screen. That's where you turn on notifications.",
    pushDone: "Notifications are on",
    share: "Share your link", shareSub: "Put it in your Instagram bio or send it on WhatsApp, so clients can book themselves.",
    shareEmpty: "Clients can only book once your treatments are on.",
    shareBtn: "Share", copy: "Copy link", view: "View page",
    later: "Later:", hours: "check your opening hours", look: "logo and colours", and: "and",
    tour: "Or take the tour first",
  },
  es: {
    first: "Te damos la bienvenida a Vellu", title: "Primeros pasos", progress: (n, m) => `${n} de ${m} pasos listos`, of: (n, m) => `${n} de ${m}`,
    hide: "Ocultar la lista", hidden: "Lista oculta", restore: "Mostrar de nuevo",
    services: "Agrega tus tratamientos", servicesSub: "Toma una foto de tu lista de precios y en unos minutos están puestos.",
    upload: "Subir lista de precios", self: "Agregar a mano",
    appts: "Agrega tus propias citas", apptsSub: "Empieza con las citas de los próximos días y tu agenda funciona desde ya.",
    addAppt: "Agregar cita", imp: "Importar",
    blocked: "Primero tus tratamientos", blockedSub: "Cada cita lleva un tratamiento. Por eso, agrégalos primero.", toServices: "Ir a tus tratamientos",
    clients: "Agrega a tus clientes de siempre", clientsSub: "Así los eliges de tu lista cuando creas una cita.",
    addClient: "Agregar cliente", impClients: "Importar lista",
    phone: "Pon Vellu en tu teléfono, con avisos activados", phoneSub: "Así te enteras de cada reserva.",
    iphone: "En un iPhone funciona cuando Vellu está en tu pantalla de inicio.", ipad: "En un iPad funciona cuando Vellu está en tu pantalla de inicio.", show: "Muéstrame cómo",
    computer: "Es más práctico en tu teléfono: abre vellu.cc ahí e inicia sesión. En esta computadora también se puede.",
    guideNote: "Después abre Vellu desde tu pantalla de inicio. Ahí activas los avisos.",
    pushDone: "Los avisos están activados",
    share: "Comparte tu enlace", shareSub: "Ponlo en tu bio de Instagram o mándalo por WhatsApp, y tus clientes reservan por su cuenta.",
    shareEmpty: "Tus clientes solo pueden reservar cuando tus tratamientos están puestos.",
    shareBtn: "Compartir", copy: "Copiar enlace", view: "Ver página",
    later: "Más tarde:", hours: "revisar tu horario", look: "logo y colores", and: "y",
    tour: "O haz primero la visita guiada",
  },
};

// Wat voor apparaat is dit? iOS buiten het beginscherm kan geen meldingen geven.
function hereNow() {
  const standalone = (() => { try { return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true; } catch { return false; } })();
  const { os } = deviceOf({ ua: navigator.userAgent || "", touch: navigator.maxTouchPoints || 0, standalone });
  return { iosInstall: (os === "iphone" || os === "ipad") && !standalone, ipad: os === "ipad", computer: ["windows", "mac", "linux", "chromebook"].includes(os) };
}

// Meldingen aanzetten, ter plekke. Het kaartje vraagt de browser pas iets na een tik.
function PhoneStep({ here, tx, lang, c, accent, toast, userId, onPushOn }) {
  const [guide, setGuide] = useState(false);
  const was = useRef("");
  const onState = (s) => {
    if (s === "on") { if (was.current === "off") toast?.show?.(tx.pushDone); onPushOn(); }
    was.current = s;
  };
  if (here.iosInstall) return (<>
    <button type="button" className="btn-primary" data-start-action="guide" onClick={() => setGuide(true)} style={BTN}>{tx.show}</button>
    {guide && createPortal(<IosInstallGuide lang={lang} c={c} note={tx.guideNote} onClose={() => setGuide(false)} onDone={() => setGuide(false)} />, document.body)}
  </>);
  return <div data-start-push style={{ flex: "1 1 100%" }}><PushSettingsCard userId={userId} t={T[lang]} accent={accent} c={c} toast={toast} onState={onState} /></div>;
}

const BTN = { width: "auto", minHeight: 42, fontSize: 11, padding: "11px 18px", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 };
const LINK = { background: "none", border: "none", padding: "6px 0", margin: 0, cursor: "pointer", fontFamily: "inherit", fontSize: 11.5, lineHeight: 1.4, textAlign: "left" };

export default function StartList({ start, slug, userId, lang, c, accent, isMobile, toast, copied, hasServices, on }) {
  const tx = TX[lang] || TX.en;
  const { done, count, clients } = start;
  const [chosen, setChosen] = useState(null); // zelf opengetikt; "" = alles dicht
  const [share] = useState(canShare);
  const [here] = useState(hereNow);
  const link = pageLinkOf(slug);

  const btn = (action, label, icon, onClick, primary) => (
    <button key={action} type="button" className={primary ? "btn-primary" : "btn-ghost"} data-start-action={action} onClick={onClick}
      style={{ ...BTN, ...(isMobile ? { flex: "1 1 auto", padding: "11px 14px" } : {}), ...(primary ? {} : { color: c.text }) }}>
      <NavIcon name={icon} size={14} color="currentColor" /> {label}
    </button>
  );
  const steps = [
    { key: "services", icon: "scissors", title: tx.services, sub: tx.servicesSub, body: [btn("pricelist", tx.upload, "camera", on.priceList, true), btn("service", tx.self, "plus", on.addService)] },
    !hasServices
      ? { key: "appts", icon: "calendar", title: tx.appts, side: tx.blocked, sub: tx.blockedSub, body: [btn("toservices", tx.toServices, "scissors", () => setChosen("services"))] }
      : { key: "appts", icon: "calendar", title: tx.appts, side: tx.of(Math.min(count || 0, START_APPTS), START_APPTS), sub: tx.apptsSub, body: [btn("appt", tx.addAppt, "plus", on.addAppt, true), btn("import", tx.imp, "download", on.importAppts)] },
    { key: "clients", icon: "user", title: tx.clients, side: clients > 0 ? tx.of(Math.min(clients, START_CLIENTS), START_CLIENTS) : null, sub: tx.clientsSub, body: [btn("client", tx.addClient, "plus", on.addClient, true), btn("importclients", tx.impClients, "download", on.importClients)] },
    { key: "phone", icon: "phone", title: tx.phone, sub: `${tx.phoneSub} ${here.iosInstall ? (here.ipad ? tx.ipad : tx.iphone) : here.computer ? tx.computer : ""}`.trim(), body: <PhoneStep here={here} tx={tx} lang={lang} c={c} accent={accent} toast={toast} userId={userId} onPushOn={start.pushIsOn} /> },
    {
      key: "share", icon: "link", title: tx.share, sub: hasServices ? tx.shareSub : `${tx.shareSub} ${tx.shareEmpty}`,
      body: [
        <div key="link" data-start-link style={{ flex: "1 1 100%", fontSize: 13, fontWeight: 500, color: c.text, padding: "9px 12px", borderRadius: 8, background: c.inputBg, border: `1px solid ${c.border}`, lineHeight: 1.4, overflowWrap: "anywhere" }}>{link}</div>,
        ...(share ? [btn("share", tx.shareBtn, "share", on.share, true)] : []),
        btn("copy", copied ? T[lang].copied : tx.copy, copied ? "check" : "copy", on.copy, !share),
        btn("view", tx.view, "eye", on.view),
      ],
    },
  ];
  const openSteps = steps.filter(s => !done[s.key]);
  const nDone = steps.length - openSteps.length;
  // De eerstvolgende staat open, tenzij de eigenaar zelf een andere opentikte.
  // Is die klaar, dan gaat vanzelf weer de eerstvolgende open.
  const openKey = chosen === "" ? "" : openSteps.some(s => s.key === chosen) ? chosen : openSteps[0]?.key;

  return (
    <section className="vl-card" data-welcome-checklist aria-label={count === 0 ? tx.first : tx.title} style={{ padding: isMobile ? "16px 14px 12px" : "20px 22px 16px", marginBottom: isMobile ? 16 : 20 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: isMobile ? 24 : 26, fontWeight: 300, lineHeight: 1.15, color: c.text }}>{count === 0 ? tx.first : tx.title}</div>
          <div data-start-progress={nDone} style={{ fontSize: 12, color: c.textSub, marginTop: 3 }}>{tx.progress(nDone, steps.length)}</div>
        </div>
        <button type="button" data-start-hide onClick={start.hide} aria-label={tx.hide} title={tx.hide}
          style={{ width: 36, height: 36, margin: "-6px -8px 0 0", borderRadius: 8, border: "none", background: "transparent", color: c.textMuted, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: 0, flexShrink: 0 }}>
          <NavIcon name="xmark" size={15} color="currentColor" />
        </button>
      </div>
      <div aria-hidden="true" style={{ display: "flex", gap: 5, margin: "10px 0 12px" }}>
        {steps.map((s, i) => <span key={s.key} style={{ flex: 1, height: 4, borderRadius: 2, background: i < nDone ? accent : c.borderHover, transition: "background 0.3s" }} />)}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {openSteps.map(s => {
          const isOpen = s.key === openKey, id = `start-${s.key}`;
          return (
            <div key={s.key} data-start-step={s.key} {...(isOpen ? { "data-start-open": s.key } : {})}
              style={{ border: `1px solid ${isOpen ? `${accent}55` : c.border}`, background: isOpen ? `${accent}0d` : "transparent", borderRadius: 12 }}>
              <button type="button" aria-expanded={isOpen} aria-controls={isOpen ? id : undefined} onClick={() => setChosen(isOpen ? "" : s.key)}
                style={{ width: "100%", minHeight: 48, display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", background: "none", border: "none", borderRadius: 12, cursor: "pointer", fontFamily: "inherit", color: c.text, textAlign: "left" }}>
                <span className="vl-ico-tile" aria-hidden="true" style={{ width: 30, height: 30, borderRadius: 8 }}><NavIcon name={s.icon} size={15} color="currentColor" /></span>
                <span style={{ flex: 1, minWidth: 0, fontSize: isOpen ? 14.5 : 13, fontWeight: isOpen ? 600 : 500, lineHeight: 1.3, textWrap: "balance" }}>{s.title}</span>
                {s.side && <span data-start-side style={{ flexShrink: 0, fontSize: 11, fontWeight: 500, color: c.textSub, maxWidth: isMobile ? 100 : "none", textAlign: "right", lineHeight: 1.25 }}>{s.side}</span>}
                <span style={{ color: c.textMuted, display: "inline-flex", flexShrink: 0 }}><Chevron open={isOpen} size={12} /></span>
              </button>
              {isOpen && (
                <div id={id} style={{ padding: "0 12px 14px" }}>
                  <div style={{ fontSize: 12.5, color: c.textSub, lineHeight: 1.5, margin: "0 0 12px" }}>{s.sub}</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{s.body}</div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", columnGap: 18 }}>
        <div style={{ fontSize: 11.5, color: c.textMuted, display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 5 }}>
          <span>{tx.later}</span>
          <button type="button" data-start-action="hours" onClick={on.hours} style={{ ...LINK, color: c.textSub, textDecoration: "underline", textUnderlineOffset: 3 }}>{tx.hours}</button>
          <span>{tx.and}</span>
          <button type="button" data-start-action="look" onClick={on.look} style={{ ...LINK, color: c.textSub, textDecoration: "underline", textUnderlineOffset: 3 }}>{tx.look}</button>
        </div>
        {/* Niet in de merkkleur: die is op een lichte kaart vaak niet te lezen. */}
        <button type="button" data-start-action="tour" onClick={on.tour} style={{ ...LINK, color: c.textSub, textDecoration: "underline", textUnderlineOffset: 3 }}>{tx.tour}</button>
      </div>
    </section>
  );
}

// Verborgen: alleen in dit bezoek nog één rustige regel om hem terug te zetten.
export function StartListHidden({ start, lang, c }) {
  const tx = TX[lang] || TX.en;
  return (
    <div data-start-hidden role="status" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, fontSize: 12, color: c.textSub, padding: "2px 2px 2px 4px", marginBottom: 14 }}>
      <span>{tx.hidden}</span>
      <button type="button" data-start-restore onClick={start.restore} style={{ ...LINK, fontSize: 12, fontWeight: 600, color: c.text, textDecoration: "underline", textUnderlineOffset: 3, padding: "8px 0" }}>{tx.restore}</button>
    </div>
  );
}
