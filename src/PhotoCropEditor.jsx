import { useEffect, useRef, useState } from "react";
import { cropOf, cropImgStyle, dragDelta, ghostRect, MAX_ZOOM, zoomToSlider, sliderToZoom } from "./photoCrop.js";

// Dienstfoto zelf bijsnijden (05-12-2026), vervangt "klik op het belangrijkste
// deel van de foto". Het lichte vierkant is precies wat klanten zien (alle
// plekken op de boekingspagina tonen dienstfoto's vierkant); de rest van de
// foto staat gedimd eromheen. Slepen met één vinger, knijpen of scrollen om te
// zoomen, of de schuif. Er verandert niets aan het bestand zelf: we bewaren
// alleen het midden (focal_x/focal_y) en de zoom, zie photoCrop.js.

const tr = (lang, nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const STEP = 1.25; // knoppen en +/-: steeds een kwart groter of kleiner
const frameSize = () => {
  if (typeof window === "undefined") return 300;
  return Math.round(clamp(Math.min(window.innerWidth - 56, window.innerHeight * 0.42), 180, 420));
};
const icon = (d) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true" focusable="false">{d}</svg>
);

export default function PhotoCropEditor({ photo, lang, accent, onSave, onClose }) {
  const start = cropOf(photo);
  const [fx, setFx] = useState(start.fx);
  const [fy, setFy] = useState(start.fy);
  const [z, setZ] = useState(start.z);
  const [touched, setTouched] = useState(false);
  const [reset, setReset] = useState(false); // "Herstel": terug naar de hele foto
  const [nat, setNat] = useState(null);
  const [saving, setSaving] = useState(false);
  const [S, setS] = useState(frameSize);
  const live = useRef({ fx, fy, z });
  live.current = { fx, fy, z };
  const padRef = useRef(null);
  const pointers = useRef(new Map());
  const gesture = useRef(null);

  const mark = () => { setTouched(true); setReset(false); };
  const zoomTo = (v) => { setZ(Math.round(clamp(v, 1, MAX_ZOOM) * 100) / 100); mark(); };
  const moveBy = (dx, dy) => {
    const { dfx, dfy } = dragDelta({ dx, dy, S, w: nat?.w, h: nat?.h, z: live.current.z });
    setFx(f => clamp(f + dfx, 0, 100));
    setFy(f => clamp(f + dfy, 0, 100));
    mark();
  };

  useEffect(() => {
    const pad = padRef.current;
    // Het vak krijgt de ruimte die na kop, schuif, voorbeeld en knoppen overblijft,
    // zodat Opslaan ook op een klein toestel (320x568) in beeld staat.
    const fit = () => {
      if (!pad) return;
      const r = pad.getBoundingClientRect();
      // Links/rechts 12px marge: daar blijft de gedimde rest van de foto zichtbaar.
      setS(Math.round(clamp(Math.min(r.width - 24, r.height - 16), 160, 420)));
    };
    let ro = null;
    if (typeof ResizeObserver !== "undefined" && pad) { ro = new ResizeObserver(fit); ro.observe(pad); }
    else window.addEventListener("resize", fit);
    fit();
    pad?.focus({ preventScroll: true });
    // Scrollen = zoomen. Niet passief, anders scrolt de pagina eronder mee.
    const onWheel = (e) => { e.preventDefault(); zoomTo(live.current.z * Math.exp(-e.deltaY * 0.002)); };
    pad?.addEventListener("wheel", onWheel, { passive: false });
    return () => { ro?.disconnect(); window.removeEventListener("resize", fit); pad?.removeEventListener("wheel", onWheel); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Eén vinger = slepen, twee = knijpen. Bij elke wijziging in het aantal
  // vingers begint het gebaar opnieuw vanaf de huidige stand.
  const begin = () => {
    const pts = [...pointers.current.values()];
    const cur = live.current;
    if (pts.length >= 2) gesture.current = { type: "pinch", d0: dist(pts[0], pts[1]) || 1, z0: cur.z };
    else if (pts.length === 1) gesture.current = { type: "drag", x0: pts[0].x, y0: pts[0].y, fx0: cur.fx, fy0: cur.fy };
    else gesture.current = null;
  };
  const onPointerDown = (e) => {
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* geen capture: slepen binnen het vak werkt nog */ }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    begin();
  };
  const onPointerMove = (e) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    const pts = [...pointers.current.values()];
    if (!g) return;
    if (g.type === "pinch" && pts.length >= 2) {
      zoomTo(g.z0 * dist(pts[0], pts[1]) / g.d0);
    } else if (g.type === "drag" && pts.length === 1) {
      const { dfx, dfy } = dragDelta({ dx: pts[0].x - g.x0, dy: pts[0].y - g.y0, S, w: nat?.w, h: nat?.h, z: live.current.z });
      setFx(clamp(g.fx0 + dfx, 0, 100));
      setFy(clamp(g.fy0 + dfy, 0, 100));
      mark();
    }
  };
  const onPointerEnd = (e) => { pointers.current.delete(e.pointerId); begin(); };

  const onKeyDown = (e) => {
    const step = e.shiftKey ? 40 : 12;
    if (e.key === "ArrowLeft") { e.preventDefault(); moveBy(step, 0); }
    else if (e.key === "ArrowRight") { e.preventDefault(); moveBy(-step, 0); }
    else if (e.key === "ArrowUp") { e.preventDefault(); moveBy(0, step); }
    else if (e.key === "ArrowDown") { e.preventDefault(); moveBy(0, -step); }
    else if (e.key === "+" || e.key === "=") { e.preventDefault(); zoomTo(live.current.z * STEP); }
    else if (e.key === "-" || e.key === "_") { e.preventDefault(); zoomTo(live.current.z / STEP); }
  };

  const save = async () => {
    if (!touched) { onClose(); return; }
    setSaving(true);
    const crop = reset
      ? { focal_x: 50, focal_y: 50, zoom: null }
      : { focal_x: Math.round(fx * 100) / 100, focal_y: Math.round(fy * 100) / 100, zoom: Math.round(z * 100) / 100 };
    const ok = await onSave(crop);
    if (!ok) setSaving(false);
  };

  const preview = reset ? { focal_x: 50, focal_y: 50, zoom: null } : { focal_x: fx, focal_y: fy, zoom: z };
  const ghost = nat ? ghostRect({ S, w: nat.w, h: nat.h, fx, fy, z }) : null;
  const knop = { width: 38, height: 38, borderRadius: 8, border: "1px solid rgba(255,255,255,0.28)", background: "transparent", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0, flexShrink: 0 };
  const label = { fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", opacity: 0.6, fontWeight: 600 };

  return (
    <div data-photo-crop role="dialog" aria-modal="true" aria-label={tr(lang, "Foto bijsnijden", "Crop photo", "Recortar foto")}
      onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); if (!saving) onClose(); } }}
      style={{ position: "fixed", inset: 0, zIndex: 10000, background: "#141210", color: "#fff", overflowX: "hidden", overflowY: "auto", overscrollBehavior: "contain",
        display: "flex", flexDirection: "column", alignItems: "center",
        padding: "calc(env(safe-area-inset-top, 0px) + 18px) 20px calc(env(safe-area-inset-bottom, 0px) + 18px)" }}>
      <div style={{ width: "100%", maxWidth: 460, display: "flex", flexDirection: "column", flex: "1 0 auto", position: "relative", zIndex: 1 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 24, fontWeight: 400 }}>{tr(lang, "Foto bijsnijden", "Crop photo", "Recortar foto")}</div>
          <button type="button" onClick={onClose} aria-label={tr(lang, "Sluiten zonder opslaan", "Close without saving", "Cerrar sin guardar")} style={knop}>
            {icon(<><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></>)}
          </button>
        </div>
        <div style={{ fontSize: 12, opacity: 0.72, marginTop: 4, lineHeight: 1.45 }}>
          {tr(lang, "Sleep de foto en zoom in. Het lichte vierkant is wat klanten zien.",
            "Drag the photo and zoom in. The bright square is what clients see.",
            "Arrastra la foto y amplía. El cuadrado claro es lo que ven los clientes.")}
        </div>

        <div ref={padRef} data-crop-pad tabIndex={0} aria-label={tr(lang, "Uitsnede. Pijltjestoetsen schuiven, plus en min zoomen.", "Crop area. Arrow keys move, plus and minus zoom.", "Área de recorte. Las flechas mueven, más y menos amplían.")}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd}
          onKeyDown={onKeyDown}
          style={{ flex: "1 1 0px", minHeight: 176, touchAction: "none", cursor: "grab", outline: "none", userSelect: "none", overflow: "hidden", position: "relative" }}>
          {/* Absoluut gecentreerd: de maat van het vak telt niet mee in de hoogte
              van de pagina, anders zou het vak zijn eigen ruimte opeisen. */}
          <div style={{ position: "absolute", left: "50%", top: "50%", width: S, height: S, marginLeft: -S / 2, marginTop: -S / 2 }}>
            {ghost && (
              <img src={photo.url} alt="" draggable={false} aria-hidden="true"
                style={{ position: "absolute", left: ghost.left, top: ghost.top, width: ghost.width, height: ghost.height, maxWidth: "none", opacity: reset ? 0 : 0.28, pointerEvents: "none" }} />
            )}
            <div style={{ position: "absolute", inset: 0, overflow: "hidden", borderRadius: 10, outline: "2px solid #fff", boxShadow: "0 0 0 1px rgba(0,0,0,0.4)" }}>
              <img src={photo.url} alt="" draggable={false} data-crop-img
                onLoad={e => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                style={{ width: "100%", height: "100%", display: "block", pointerEvents: "none", ...cropImgStyle(preview) }} />
              <div aria-hidden="true" style={{ position: "absolute", inset: 0, pointerEvents: "none",
                backgroundImage: "linear-gradient(to right, transparent calc(33.33% - 0.5px), rgba(255,255,255,0.35) calc(33.33% - 0.5px), rgba(255,255,255,0.35) calc(33.33% + 0.5px), transparent calc(33.33% + 0.5px), transparent calc(66.67% - 0.5px), rgba(255,255,255,0.35) calc(66.67% - 0.5px), rgba(255,255,255,0.35) calc(66.67% + 0.5px), transparent calc(66.67% + 0.5px)), linear-gradient(to bottom, transparent calc(33.33% - 0.5px), rgba(255,255,255,0.35) calc(33.33% - 0.5px), rgba(255,255,255,0.35) calc(33.33% + 0.5px), transparent calc(33.33% + 0.5px), transparent calc(66.67% - 0.5px), rgba(255,255,255,0.35) calc(66.67% - 0.5px), rgba(255,255,255,0.35) calc(66.67% + 0.5px), transparent calc(66.67% + 0.5px))" }} />
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 4 }}>
          <button type="button" style={{ ...knop, opacity: z <= 1 ? 0.4 : 1 }} disabled={z <= 1} onClick={() => zoomTo(z / STEP)} aria-label={tr(lang, "Zoom uit", "Zoom out", "Alejar")}>
            {icon(<line x1="5" y1="12" x2="19" y2="12" />)}
          </button>
          <input type="range" min={0} max={1000} step={1} value={zoomToSlider(z)} data-crop-zoom
            onChange={e => zoomTo(sliderToZoom(e.target.value))}
            aria-label={tr(lang, "Zoom", "Zoom", "Zoom")} aria-valuetext={`${(Math.round(z * 10) / 10).toLocaleString(lang)}x`}
            style={{ flex: 1, accentColor: accent, cursor: "pointer" }} />
          <button type="button" style={{ ...knop, opacity: z >= MAX_ZOOM ? 0.4 : 1 }} disabled={z >= MAX_ZOOM} onClick={() => zoomTo(z * STEP)} aria-label={tr(lang, "Zoom in", "Zoom in", "Acercar")}>
            {icon(<><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></>)}
          </button>
        </div>

        <div style={{ borderTop: "1px solid rgba(255,255,255,0.14)", marginTop: 14, paddingTop: 12 }}>
          <div style={label}>{tr(lang, "Zo zien klanten het", "What clients see", "Lo que ven los clientes")}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 10 }}>
            {[52, 84].map(px => (
              <div key={px} style={{ width: px, height: px, borderRadius: 12, overflow: "hidden", flexShrink: 0, background: "rgba(255,255,255,0.06)" }}>
                <img src={photo.url} alt="" draggable={false} style={{ width: "100%", height: "100%", display: "block", ...cropImgStyle(preview) }} />
              </div>
            ))}
            <div style={{ fontSize: 11, opacity: 0.6, lineHeight: 1.45 }}>
              {tr(lang, "Dienstenlijst, boeken, de galerij op je salonpagina en de grote foto.",
                "Service list, booking, the gallery on your salon page and the large photo.",
                "Lista de servicios, reserva, la galería de tu página y la foto grande.")}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
          <button type="button" data-crop-reset onClick={() => { setFx(50); setFy(50); setZ(1); setTouched(true); setReset(true); }}
            style={{ flex: 1, height: 46, borderRadius: 8, border: "1px solid rgba(255,255,255,0.3)", background: "transparent", color: "#fff", fontSize: 12, letterSpacing: "0.14em", textTransform: "uppercase", fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
            {tr(lang, "Herstel", "Reset", "Restablecer")}
          </button>
          <button type="button" data-crop-save onClick={save} disabled={saving}
            style={{ flex: 1, height: 46, borderRadius: 8, border: "none", background: accent, boxShadow: `inset 0 0 0 1px ${accent}, inset 0 0 0 3px #141210`, color: "#fff", fontSize: 12, letterSpacing: "0.14em", textTransform: "uppercase", fontWeight: 600, cursor: saving ? "default" : "pointer", opacity: saving ? 0.6 : 1, fontFamily: "inherit" }}>
            {saving ? "..." : tr(lang, "Opslaan", "Save", "Guardar")}
          </button>
        </div>
      </div>
    </div>
  );
}
