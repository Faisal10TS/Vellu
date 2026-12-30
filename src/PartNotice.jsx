// Iets kleins (scanner, Excel, PDF, QR) kon niet laden terwijl de app openstaat,
// meestal omdat er intussen een nieuwe versie van Vellu is. Nooit vanzelf
// herladen: iemand kan aan het afrekenen zijn (30-12-2026). Dus een briefje met
// een knop; de salon kiest zelf wanneer. Het script onderaan index.html stuurt
// "vellu:part-missing", alleen als er ook echt internet is.
import { useEffect, useState } from "react";
import { NavIcon, useTheme } from "./shared.jsx";

const TEXT = {
  nl: ["Dit onderdeel kon niet laden. Ververs Vellu als je klaar bent met waar je mee bezig was.", "Ververs", "Sluiten"],
  en: ["This part couldn't load. Refresh Vellu when you've finished what you were doing.", "Refresh", "Close"],
  es: ["Esta parte no se pudo cargar. Actualiza Vellu cuando termines lo que estabas haciendo.", "Actualizar", "Cerrar"],
};

export default function PartNotice({ lang }) {
  const { colors: c } = useTheme();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(() => !!window.__vlSaving);
  useEffect(() => {
    // Na 20 seconden vanzelf weg: misschien lukte het bij een tweede tik wel.
    // Lukt het weer niet, dan komt het briefje gewoon terug.
    let timer;
    const show = () => { setOpen(true); clearTimeout(timer); timer = setTimeout(() => setOpen(false), 20000); };
    window.addEventListener("vellu:part-missing", show);
    return () => { clearTimeout(timer); window.removeEventListener("vellu:part-missing", show); };
  }, []);
  // Zolang er een verkoop wordt geboekt (OwnerApp zet __vlSaving) staat Ververs
  // uit: anders kan een kadobon afgeboekt zijn zonder verkoop. Een iPhone stelt de
  // vraag "pagina verlaten?" niet. Niet onthouden en later herladen: mislukt de
  // verkoop, dan was de foutmelding meteen weg.
  useEffect(() => {
    const sync = () => setSaving(!!window.__vlSaving);
    window.addEventListener("vellu:saving", sync);
    return () => window.removeEventListener("vellu:saving", sync);
  }, []);
  if (!open) return null;
  const [text, refresh, close] = TEXT[lang] || TEXT.en;
  return (
    // Onder de gewone meldingen (ToastContainer), die staan er vaak tegelijk.
    <div role="alert" data-part-notice style={{
      position: "fixed", top: "calc(env(safe-area-inset-top, 0px) + 68px)", right: 16, zIndex: 9998,
      width: "min(340px, calc(100vw - 32px))", boxSizing: "border-box", padding: "14px 16px", borderRadius: 14,
      background: c.bg, color: c.text, border: `1px solid ${c.border}`, boxShadow: "0 4px 20px rgba(0,0,0,0.3)",
      fontFamily: "var(--body-font, 'DM Sans', sans-serif)", fontSize: 13, lineHeight: 1.45,
    }}>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
        <div style={{ flex: 1 }}>{text}</div>
        <button type="button" onClick={() => setOpen(false)} aria-label={close}
          style={{ flexShrink: 0, width: 32, height: 32, margin: "-6px -8px 0 0", display: "grid", placeItems: "center", background: "none", border: 0, color: c.text, cursor: "pointer" }}>
          <NavIcon name="xmark" size={14} color="currentColor" />
        </button>
      </div>
      <button type="button" disabled={saving} onClick={() => window.location.reload()}
        style={{ marginTop: 12, padding: "10px 18px", borderRadius: 8, border: 0, background: c.text, color: c.bg, font: "inherit", fontWeight: 600, cursor: "pointer", opacity: saving ? 0.4 : 1 }}>
        {refresh}
      </button>
    </div>
  );
}
