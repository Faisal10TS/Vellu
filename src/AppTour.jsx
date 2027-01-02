import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

// ─── GUIDED APP TOUR ────────────────────────────────────────
// A spotlight walkthrough that actually drives the app: every step may switch
// the active view before highlighting its target, so the owner sees the real
// screen behind the cut-out instead of a mock.
//
// Deliberately forgiving: if a step's target can't be found (element not
// rendered on this breakpoint, layout changed, feature gated by plan) the card
// simply centres itself and the tour continues. A tour that hard-crashes on a
// missing selector is worse than no tour.

// Both the desktop sidebar and the mobile bottom bar carry the same data-tour
// attributes, so one selector can match twice — take whichever is actually laid
// out on screen.
function visibleTarget(step) {
  if (!step.target) return null;
  let nodes = [];
  try { nodes = Array.from(document.querySelectorAll(step.target)); } catch { return null; }
  return nodes.find((n) => { const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0; }) || null;
}
// `clear`: something right next to the menu that the card talks about and so
// shouldn't cover (the list of tabs in Settings).
function rectOf(node, step) {
  const { top, left, width, height, right } = node.getBoundingClientRect();
  const o = step.clear && document.querySelector(step.clear)?.getBoundingClientRect();
  return { top, left, width, height, clear: o && o.width > 0 && o.left >= right ? o.right : 0 };
}

const PAD = 6;          // spotlight breathing room around the target
const GAP = 14;         // distance between spotlight and card
const EDGE = 16;        // minimum distance to the viewport edge
const DIM = "rgba(0,0,0,0.5)"; // light enough to see the page the card is about

export default function AppTour({ steps, lang = "nl", c, accent, onFinish }) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState(null);
  const [cardH, setCardH] = useState(190);
  const cardRef = useRef(null);
  const nextRef = useRef(null);
  const since = useRef(0); // when this card appeared
  const step = steps[i] || steps[0];
  const L = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  const last = i === steps.length - 1;

  const finish = (completed) => { if (onFinish) onFinish(completed); };

  // Run the step's side effect (view switch), then wait for its target to
  // appear before measuring. Again when the target changes: turning an iPad
  // swaps the sidebar for the bottom bar. Re-rendering a whole tab isn't instant, hence the
  // poll rather than a single rAF.
  useEffect(() => {
    let cancelled = false, tries = 0, raf = 0, to = 0;
    setRect(null);
    since.current = Date.now();
    try { step.before && step.before(); } catch { /* navigation is best-effort */ }

    const measure = () => {
      const el = visibleTarget(step);
      if (!cancelled && el) setRect(rectOf(el, step));
    };

    const find = () => {
      if (cancelled) return;
      const el = visibleTarget(step);
      if (!el) {
        if (tries++ < 40) to = setTimeout(find, 25);
        return; // rect stays null → centred card, no spotlight
      }
      measure(); // show the spotlight straight away
      const r0 = el.getBoundingClientRect();
      // The phone's bottom bar and the help button are always on screen and sit
      // outside the scroll area: scrollIntoView there could only shift the window.
      if (!el.closest("[data-mobile-nav], [data-tour=help]") && (r0.top < 90 || r0.bottom > window.innerHeight - 120)) {
        try { el.scrollIntoView({ block: "center", behavior: "auto" }); } catch { /* older browsers */ }
        // Re-measure once the scroll has landed. rAF is the accurate signal,
        // but it never fires in a tab that isn't compositing — so never make
        // the spotlight depend on it alone.
        raf = requestAnimationFrame(measure);
        to = setTimeout(measure, 90);
      } else if (step.clear) to = setTimeout(measure, 90); // its page is only just opening
    };
    find();
    return () => { cancelled = true; clearTimeout(to); cancelAnimationFrame(raf); };
  }, [i, step.target]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the spotlight glued to its target while the page moves underneath.
  useEffect(() => {
    let to = 0;
    const h = () => {
      const el = visibleTarget(step);
      if (el) setRect(rectOf(el, step));
    };
    // Turning an iPad swaps the sidebar for the bottom bar, just after the event.
    const turned = () => { h(); clearTimeout(to); to = setTimeout(h, 150); };
    window.addEventListener("resize", turned);
    window.addEventListener("scroll", h, true);
    return () => { clearTimeout(to); window.removeEventListener("resize", turned); window.removeEventListener("scroll", h, true); };
  }, [i, step.target]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (cardRef.current) setCardH(cardRef.current.offsetHeight || 190);
  }, [i, rect, lang]);

  // Keyboard and screen readers: start on Next, stay inside the card, and give
  // the focus back afterwards.
  useEffect(() => {
    const was = document.activeElement;
    const back = () => nextRef.current?.focus({ preventScroll: true });
    // The till puts the cursor in its search field: on a phone that would pop
    // up the keyboard, and a barcode scanner would type behind the card.
    // Another dialog (a PIN, a question) may take the focus.
    const stay = (e) => { if (cardRef.current && !cardRef.current.contains(e.target) && !e.target.closest?.("[role=dialog]")) back(); };
    back();
    document.addEventListener("focusin", stay);
    return () => { document.removeEventListener("focusin", stay); if (was?.isConnected) was.focus?.({ preventScroll: true }); };
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      // Enter on one of the card's own buttons is simply a click on it.
      if (e.key === "Enter" && cardRef.current?.contains(e.target)) return;
      if (e.key === "Tab") {
        const all = Array.from(cardRef.current?.querySelectorAll("button") || []);
        const at = all.indexOf(document.activeElement);
        const to = at < 0 ? all.length - 1 : (at + (e.shiftKey ? -1 : 1) + all.length) % all.length;
        e.preventDefault(); all[to]?.focus();
      }
      else if (e.key === "Escape") { e.preventDefault(); finish(false); }
      else if (e.key === "ArrowRight" || e.key === "Enter") { e.preventDefault(); last ? finish(true) : setI(v => v + 1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); setI(v => Math.max(0, v - 1)); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [i, last]); // eslint-disable-line react-hooks/exhaustive-deps

  const vw = window.innerWidth, vh = window.innerHeight;
  const cardW = Math.min(370, vw - EDGE * 2);

  // Beside a sidebar item (so the card doesn't cover the rest of the menu),
  // otherwise below the target when it fits, above when it doesn't, then to its
  // left (help button on a phone held sideways). Fits nowhere: as far from the
  // target as possible, never on top of its middle. Centred without a target.
  const beside = rect ? rect.left + rect.width + PAD + GAP : 0;
  const past = rect?.clear ? rect.clear + GAP : 0;
  let cardStyle;
  if (!rect) {
    cardStyle = { left: Math.round((vw - cardW) / 2), top: Math.round(Math.max(EDGE, (vh - cardH) / 2)) };
  } else if (beside < vw * 0.4 && beside + cardW <= vw - EDGE) {
    cardStyle = { left: Math.round(past && past + cardW <= vw - EDGE ? past : beside), top: Math.round(Math.max(EDGE, Math.min(rect.top - PAD, vh - cardH - EDGE))) };
  } else {
    const below = rect.top + rect.height + PAD + GAP;
    const above = rect.top - PAD - GAP - cardH;
    const leftOf = rect.left - PAD - GAP - cardW;
    let top, wanted = rect.left + rect.width / 2 - cardW / 2;
    if (below + cardH <= vh - EDGE) top = below;
    else if (above >= EDGE) top = above;
    else if (leftOf >= EDGE) { wanted = leftOf; top = Math.max(EDGE, Math.min(rect.top + rect.height / 2 - cardH / 2, vh - cardH - EDGE)); }
    else {
      top = rect.top + rect.height / 2 > vh / 2 ? EDGE / 2 : Math.max(EDGE / 2, vh - cardH - EDGE / 2);
      if (rect.width > cardW * 1.5) wanted = vw; // wide target: right side, its labels are on the left
    }
    const left = Math.min(Math.max(wanted, EDGE), vw - cardW - EDGE);
    cardStyle = { left: Math.round(left), top: Math.round(top) };
  }

  const btn = {
    minHeight: 40, padding: "9px 18px", borderRadius: 8, fontSize: 12.5, fontWeight: 600,
    letterSpacing: "0.04em", cursor: "pointer", border: "1px solid transparent",
    fontFamily: "var(--body-font, 'Jost', sans-serif)"
  };

  return createPortal((
    <div data-app-tour={i} style={{ position: "fixed", inset: 0, zIndex: 500, fontFamily: "var(--body-font, 'Jost', sans-serif)" }}>
      {/* Dimmer. With a target we use a huge spread shadow so the cut-out is a
          single element (no four-rectangle maths, and it animates cleanly). */}
      {rect ? (
        <div style={{
          position: "fixed",
          top: rect.top - PAD, left: rect.left - PAD,
          width: rect.width + PAD * 2, height: rect.height + PAD * 2,
          borderRadius: step.round ? 999 : 16,
          boxShadow: `0 0 0 9999px ${DIM}, 0 0 0 2px ${accent}, 0 0 22px ${accent}66`,
          transition: "top .3s cubic-bezier(.4,0,.2,1), left .3s cubic-bezier(.4,0,.2,1), width .3s cubic-bezier(.4,0,.2,1), height .3s cubic-bezier(.4,0,.2,1)",
          pointerEvents: "none"
        }} />
      ) : (
        <div style={{ position: "fixed", inset: 0, background: DIM }} />
      )}

      {/* Swallow clicks on the page behind — the tour drives navigation itself,
          so letting the owner click through would desync the steps. */}
      <div style={{ position: "fixed", inset: 0 }} onClick={(e) => e.stopPropagation()} />
      {/* A card that says "tap here" has to work when you do. Not straight away: on a
          phone this sits where Next was, so someone tapping through would hit it. */}
      {rect && step.onTap && <div data-tour-tap onClick={() => { if (Date.now() - since.current > 700) step.onTap(); }} style={{ position: "fixed", top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2, borderRadius: step.round ? 999 : 16, cursor: "pointer" }} />}

      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-label={step.title}
        style={{
          position: "fixed", width: cardW, ...cardStyle,
          background: c.bg, border: "1px solid " + c.border, borderRadius: 20,
          padding: "20px 20px 16px", color: c.text,
          boxShadow: "0 24px 60px rgba(0,0,0,0.45)",
          transition: "top .3s cubic-bezier(.4,0,.2,1), left .3s cubic-bezier(.4,0,.2,1)"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
          <div style={{
            fontSize: 9, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase",
            color: accent, background: `${accent}14`, border: `1px solid ${accent}2a`,
            borderRadius: 8, padding: "4px 10px"
          }}>
            {L("Rondleiding", "Tour", "Visita guiada")} · {i + 1}/{steps.length}
          </div>
          {!last && (
            <button type="button" onClick={() => finish(false)} style={{ background: "none", border: "none", margin: "-10px -10px -10px 0", padding: 10, font: "inherit", fontSize: 12, color: c.textSub, cursor: "pointer" }}>
              {L("Overslaan", "Skip", "Saltar")}
            </button>
          )}
        </div>

        <div style={{ fontFamily: "var(--display-font, 'Cormorant Garamond', serif)", fontSize: 23, fontWeight: 300, marginBottom: 6, lineHeight: 1.25 }}>
          {step.title}
        </div>
        <div aria-live="polite" style={{ fontSize: 13.5, color: c.textSub, lineHeight: 1.6, marginBottom: 18 }}>
          {step.body}
          {step.rows && (
            <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: step.body ? 8 : 0 }}>
              {step.rows.map(([name, text]) => <div key={name}><b style={{ fontWeight: 600, color: c.text }}>{name}:</b> {text}</div>)}
            </div>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ display: "flex", gap: 5, flex: 1, minWidth: 0, flexWrap: "wrap" }}>
            {steps.map((s, n) => (
              <div key={s.key || n} style={{
                width: n === i ? 16 : 6, height: 6, borderRadius: 100,
                background: n === i ? accent : (n < i ? `${accent}66` : c.border),
                transition: "all .25s"
              }} />
            ))}
          </div>
          {i > 0 && (
            <button type="button" onClick={() => setI(v => Math.max(0, v - 1))}
                 style={{ ...btn, background: "transparent", borderColor: c.inputBorder, color: c.textSub }}>
              {L("Terug", "Back", "Atrás")}
            </button>
          )}
          <button type="button" ref={nextRef} onClick={() => (last ? finish(true) : setI(v => v + 1))}
               style={{ ...btn, background: accent, borderColor: accent, color: c.btnOnDark, boxShadow: `inset 0 0 0 2px ${c.bg}` }}>
            {last ? (step.done || L("Klaar", "Done", "Listo")) : L("Volgende", "Next", "Siguiente")}
          </button>
        </div>
      </div>
    </div>
  ), document.body);
}

export { AppTour };
