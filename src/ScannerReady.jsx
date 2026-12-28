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

export default function ScannerReady({ lang, c, accent, onCamera, last, style }) {
  const L = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  return (
    <div data-scanner-ready style={{ border: `1px solid ${c.border}`, background: c.bgCard, borderRadius: 12, padding: "16px 16px 14px", textAlign: "center", ...style }}>
      <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="1.5" strokeLinecap="round" aria-hidden="true" style={{ display: "block", margin: "0 auto 8px" }}><path d={BARS} /></svg>
      <div style={{ fontSize: 15, fontWeight: 600, color: c.text, lineHeight: 1.35 }}>{L("Klaar om te scannen", "Ready to scan", "Listo para escanear")}</div>
      <div style={{ fontSize: 13, color: c.textSub, lineHeight: 1.5, marginTop: 3 }}>{L("Richt je barcodescanner op het product en druk op de knop van de scanner.", "Point your barcode scanner at the product and press the button on the scanner.", "Apunta el lector al producto y pulsa el botón del lector.")}</div>
      {last && <div data-scanner-last role="status" style={{ fontSize: 13.5, fontWeight: 600, color: c.text, marginTop: 10, overflowWrap: "anywhere" }}>{last}</div>}
      <button type="button" className="btn-ghost" data-scanner-camera onClick={onCamera} style={{ width: "auto", marginTop: 12, padding: "9px 14px", fontSize: 11, borderRadius: 8 }}>{L("Gebruik de camera", "Use the camera", "Usar la cámara")}</button>
    </div>
  );
}
