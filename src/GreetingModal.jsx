// Nieuwjaarsgroet: één keer bij het openen van de app, in de stijl van "Wat is
// er nieuw" (WhatsNewModal). Wanneer en voor wie: zie greeting.js.
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { NavIcon } from "./shared.jsx";

const GOLD = "#D2A24C";
// Op Bonaire, Curaçao en Aruba ook in het Papiaments. Saba en Sint Eustatius
// vallen ook onder BQ, maar daar is Engels de voertaal.
const papiamentu = (country, region) => ["BQ", "CW", "AW"].includes(country) && !["BQ-SAB", "BQ-EUX"].includes(region);

// Vuurwerk als lijntekening: lange en korte stralen om en om.
function Burst({ x, y, r, rays, color, delay }) {
  return (
    <g className="vl-burst" style={{ transformOrigin: `${x}px ${y}px`, animationDelay: `${delay}ms` }} stroke={color} strokeWidth="1.6" strokeLinecap="round">
      {Array.from({ length: rays }, (_, i) => {
        const a = (i / rays) * Math.PI * 2 - Math.PI / 2, far = i % 2 ? r * 0.72 : r, near = r * 0.36;
        const at = (d) => [(x + Math.cos(a) * d).toFixed(1), (y + Math.sin(a) * d).toFixed(1)];
        const [x1, y1] = at(near), [x2, y2] = at(far), [dx, dy] = at(far + 5);
        return <g key={i}><line x1={x1} y1={y1} x2={x2} y2={y2} />{i % 2 === 0 && <circle cx={dx} cy={dy} r="1.3" fill={color} stroke="none" />}</g>;
      })}
    </g>
  );
}

export default function GreetingModal({ lang, c, accent, country, region, onClose }) {
  const L = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  const boxRef = useRef(null), closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => {
    boxRef.current?.focus({ preventScroll: true });
    const onKey = (e) => { if (e.key === "Escape") closeRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const title = L("Gelukkig nieuwjaar", "Happy New Year", "Feliz año nuevo");
  return createPortal((
    <div data-greeting onClick={onClose} style={{ position: "fixed", inset: 0, background: c.overlay, backdropFilter: "blur(8px)", zIndex: 400, display: "flex", alignItems: "center", justifyContent: "center", padding: 16, fontFamily: "var(--body-font, 'Jost', sans-serif)", color: c.text }}>
      <style>{`
        @keyframes vl-burst { from { opacity: 0; transform: scale(0.25); } 60% { opacity: 1; } to { opacity: 1; transform: scale(1); } }
        .vl-burst { animation: vl-burst 900ms cubic-bezier(0.16, 1, 0.3, 1) both; }
        @media (prefers-reduced-motion: reduce) { .vl-burst { animation: none; } }
      `}</style>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title} ref={boxRef} tabIndex={-1}
        style={{ outline: "none", position: "relative", background: c.bg, border: `1px solid ${c.border}`, borderRadius: 16, maxWidth: 400, width: "100%", maxHeight: "calc(100dvh - 32px)", overflowY: "auto", textAlign: "center" }}>
        <button aria-label={L("Sluiten", "Close", "Cerrar")} onClick={onClose}
          style={{ position: "absolute", top: 14, right: 14, zIndex: 1, width: 36, height: 36, padding: 0, borderRadius: 8, border: `1px solid ${c.inputBorder}`, background: c.bg, color: c.textSub, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <NavIcon name="xmark" size={14} color="currentColor" />
        </button>
        <div style={{ position: "relative", background: `${accent}14`, borderBottom: `1px solid ${c.border}` }}>
          <svg viewBox="0 0 400 190" width="100%" fill="none" aria-hidden="true" style={{ display: "block" }}>
            <Burst x={74} y={62} r={38} rays={16} color={accent} delay={80} />
            <Burst x={304} y={52} r={28} rays={12} color={GOLD} delay={260} />
            <Burst x={346} y={138} r={32} rays={14} color={accent} delay={420} />
            <Burst x={48} y={148} r={22} rays={12} color={GOLD} delay={540} />
            <Burst x={188} y={34} r={17} rays={10} color={GOLD} delay={340} />
          </svg>
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", paddingTop: 18, fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 80, fontWeight: 500, lineHeight: 1, letterSpacing: "0.01em", color: c.text }}>2027</div>
        </div>
        <div style={{ padding: "22px 26px 24px" }}>
          {papiamentu(country, region) && <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel, marginBottom: 6 }}>Bon aña</div>}
          <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 28, fontWeight: 400, lineHeight: 1.15 }}>{title}</div>
          <div style={{ fontSize: 14, lineHeight: 1.6, color: c.textSub, margin: "12px auto 0", maxWidth: 310 }}>
            {L("Bedankt dat je met Vellu werkt. We wensen jou en iedereen om je heen een mooi en gezond 2027, met een goed gevulde agenda.",
              "Thank you for using Vellu. We wish you and everyone around you a healthy and happy 2027, with a full calendar.",
              "Gracias por usar Vellu. Te deseamos a ti y a los tuyos un feliz 2027, con mucha salud y la agenda llena.")}
          </div>
          <div style={{ fontSize: 13, fontWeight: 600, marginTop: 14 }}>Team Vellu</div>
          <button className="btn-primary" data-greeting-close onClick={onClose} style={{ width: "100%", marginTop: 20 }}>{L("Op naar een mooi jaar", "Here's to a great year", "Por un gran año")}</button>
        </div>
      </div>
    </div>
  ), document.body);
}
