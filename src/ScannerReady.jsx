import { useEffect, useState } from "react";

// Op een computer: de vaste scanner staat klaar. De camera gaat pas aan als je
// daar zelf voor kiest (zie scanInput.js).
const BARS = "M3 8V5a1 1 0 0 1 1-1h3M17 4h3a1 1 0 0 1 1 1v3M21 16v3a1 1 0 0 1-1 1h-3M7 20H4a1 1 0 0 1-1-1v-3M8 8v8M11.5 8v8M16 8v8";

// Dé scanknop, overal met tekst. Het zoekveld ernaast zegt alleen "typ": stond
// er "Zoek of scan", dan tikte een salon in het veld en wachtte op de scanner
// (Tammy Taylor Bonaire, 28-12-2026).
export function ScanButton({ lang, accent, onClick, short, style }) {
  return (
    <button type="button" className="btn-ghost" data-scan-open onClick={onClick}
      style={{ width: "auto", padding: "0 13px", minHeight: 38, fontSize: 11.5, borderRadius: 8, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7, whiteSpace: "nowrap", border: `1.5px solid ${accent}`, ...style }}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d={BARS} /></svg>
      {lang === "es" ? "Escanear" : short ? "Scan" : "Scan product"}
    </button>
  );
}

// Bewust een klein linkje: als enige knop in het venster werd "Gebruik de camera"
// de knop waar je vanzelf op drukt.
function SwitchLink({ c, children, ...rest }) {
  return <button type="button" {...rest} style={{ background: "none", border: "none", padding: "8px 6px", marginTop: 8, cursor: "pointer", font: "inherit", fontSize: 12.5, color: c.textSub, textDecoration: "underline", textUnderlineOffset: 3 }}>{children}</button>;
}

// Onder het camerabeeld op een computer: altijd een weg terug.
export function BackToScanner({ lang, c, onClick, style }) {
  return <div style={{ textAlign: "center", ...style }}><SwitchLink c={c} data-camera-scanner onClick={onClick}>{lang === "nl" ? "Terug naar de barcodescanner" : lang === "es" ? "Volver al lector de códigos" : "Back to the barcode scanner"}</SwitchLink></div>;
}

export default function ScannerReady({ lang, c, accent, onCamera, last, style }) {
  const L = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  // Tien seconden niets binnen: vertel wat je kunt nakijken. De piep is het
  // verschil: geen piep = niet gelezen, wel een piep = komt niet aan.
  const [quiet, setQuiet] = useState(false);
  useEffect(() => { const t = setTimeout(() => setQuiet(true), 10000); return () => clearTimeout(t); }, []);
  return (
    <div data-scanner-ready style={{ border: `1px solid ${c.border}`, background: c.bgCard, borderRadius: 12, padding: "16px 16px 14px", textAlign: "center", ...style }}>
      <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="1.5" strokeLinecap="round" aria-hidden="true" style={{ display: "block", margin: "0 auto 8px" }}><path d={BARS} /></svg>
      <div style={{ fontSize: 15, fontWeight: 600, color: c.text, lineHeight: 1.35 }}>{L("Klaar om te scannen", "Ready to scan", "Listo para escanear")}</div>
      <div style={{ fontSize: 13, color: c.textSub, lineHeight: 1.5, marginTop: 3 }}>{L("Houd de barcode van het product voor je barcodescanner. Heeft de scanner een knop, druk die dan in.", "Hold the product's barcode in front of your barcode scanner. If the scanner has a button, press it.", "Pon el código de barras del producto delante del lector. Si el lector tiene un botón, púlsalo.")}</div>
      {last && <div data-scanner-last role="status" style={{ fontSize: 13.5, fontWeight: 600, color: c.text, marginTop: 10, overflowWrap: "anywhere" }}>{last}</div>}
      {quiet && !last && (
        <div data-scanner-help role="status" style={{ textAlign: "left", fontSize: 13, color: c.text, lineHeight: 1.5, marginTop: 12, padding: "10px 12px", borderRadius: 10, border: `1px solid ${c.border}`, background: c.bg }}>
          <div style={{ fontWeight: 600 }}>{L("Komt er niets binnen?", "Nothing coming in?", "¿No llega nada?")}</div>
          <div style={{ marginTop: 4 }}><b>{L("Geen piep:", "No beep:", "Sin pitido:")}</b> {L("draai de barcode recht naar het rode licht van de scanner.", "turn the barcode straight towards the scanner's red light.", "gira el código de barras de frente a la luz roja del lector.")}</div>
          <div style={{ marginTop: 4 }}><b>{L("Wel een piep:", "It does beep:", "Sí pita:")}</b> {L("kijk of de kabel van de scanner in deze computer zit.", "check that the scanner's cable is plugged into this computer.", "comprueba que el cable del lector esté conectado a este ordenador.")}</div>
        </div>
      )}
      <SwitchLink c={c} data-scanner-camera onClick={onCamera}>{L("Geen barcodescanner? Gebruik de camera", "No barcode scanner? Use the camera", "¿No tienes lector? Usa la cámara")}</SwitchLink>
    </div>
  );
}
