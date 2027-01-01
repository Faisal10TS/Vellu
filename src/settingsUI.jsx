// Bouwstenen voor Instellingen (concept 10-12-2026).
//
// Eén vormtaal voor alle tabbladen: een sectie (kaart met titel en één korte
// regel), daarin regels met links het label + een korte uitleg en rechts de
// bediening (schakelaar, keuzeknoppen). Langere uitleg zit achter "Meer
// uitleg" (SetMore), zodat de pagina kort leest maar niets verloren gaat.
//
// Kleuren via useTheme(); accent/isMobile/lang via <SetProvider>.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useId } from "react";
import { useTheme, NavIcon, selRing } from "./shared.jsx";

const SetCtx = createContext({ accent: "#8A7356", isMobile: false, lang: "nl" });
export const SetProvider = SetCtx.Provider;
export function useSetUI() {
  const { colors: c } = useTheme();
  const x = useContext(SetCtx);
  return { c, ...x };
}
const tri = (lang, nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);

export function Chevron({ open, size = 10 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
      style={{ flexShrink: 0, transition: "transform .2s", transform: open ? "rotate(180deg)" : "none" }}>
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

// ── Sectie ──────────────────────────────────────────────────────────────
// id: anker (#set-<id>) en item in de sectielijst links (computer).
// title: kort, 1-3 woorden. sub: hoogstens één korte zin (optioneel).
// action: knop rechts in de kop (optioneel). children: SetRow's of vrije
// inhoud; vrije inhoud zonder SetRow -> zet `pad` aan voor binnenmarge.
export function SetSection({ id, icon, title, sub, action, children, pad = false, tone, style, ...rest }) {
  const { c, accent, isMobile } = useSetUI();
  const px = isMobile ? 16 : 20;
  const tint = tone === "danger" ? c.danger : accent;
  return (
    <section id={id ? `set-${id}` : undefined} data-set-section={id || ""} data-set-title={typeof title === "string" ? title : ""}
      style={{ background: c.bgCard, border: `1px solid ${tone === "danger" ? `${c.danger}40` : c.border}`, borderRadius: 14, marginBottom: 14, overflow: "hidden", scrollMarginTop: `calc(16px + var(--set-subnav-h, 0px))`, ...style }} {...rest}>
      {(title || action) && (
        <header style={{ display: "flex", alignItems: "center", gap: 12, padding: `${isMobile ? 14 : 16}px ${px}px ${sub ? 12 : 10}px` }}>
          {icon && (
            <span aria-hidden="true" style={{ width: 32, height: 32, borderRadius: 8, background: c.bgCardHover, color: tint, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <NavIcon name={icon} size={15} color="currentColor" />
            </span>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            {title && <h3 style={{ margin: 0, fontFamily: "var(--app-display-font, 'Oswald', sans-serif)", fontWeight: 400, fontSize: 26, lineHeight: 1.1, letterSpacing: "0.01em", color: tone === "danger" ? c.danger : c.text }}>{title}</h3>}
            {sub && <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.45, marginTop: 2 }}>{sub}</div>}
          </div>
          {action && <div style={{ flexShrink: 0 }}>{action}</div>}
        </header>
      )}
      <div style={pad ? { padding: `${title ? 0 : isMobile ? 14 : 16}px ${px}px ${isMobile ? 14 : 16}px` } : undefined}>{children}</div>
    </section>
  );
}

// ── Regel ───────────────────────────────────────────────────────────────
// label: wat het is (kort). hint: één korte zin, wat het doet voor de salon.
// more: langere uitleg achter "Meer uitleg" (optioneel, hoogstens 2 zinnen).
// control: bediening rechts (schakelaar, klein knopje). children: volle
// breedte eronder (keuzeknoppen, velden, lijsten).
// stack: control onder het label i.p.v. rechts (true, of "mobile").
// first: geen lijn erboven (eerste regel direct onder vrije inhoud).
export function SetRow({ label, hint, more, moreLabel, control, children, stack, first, disabled, badge, id, style, ...rest }) {
  const { c, isMobile } = useSetUI();
  const px = isMobile ? 16 : 20;
  const stacked = stack === true || (stack === "mobile" && isMobile);
  return (
    <div data-set-row={id || ""} style={{ borderTop: first ? "none" : `1px solid ${c.border}`, padding: `${isMobile ? 13 : 14}px ${px}px`, opacity: disabled ? 0.55 : 1, ...style }} {...rest}>
      {(label || hint || control) && (
        <div style={{ display: "flex", alignItems: stacked ? "stretch" : "center", flexDirection: stacked ? "column" : "row", gap: stacked ? 10 : 14 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            {label && (
              <div style={{ fontSize: 13.5, fontWeight: 600, color: c.text, lineHeight: 1.35, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span>{label}</span>{badge}
              </div>
            )}
            {hint && <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.45, marginTop: label ? 3 : 0 }}>{hint}</div>}
          </div>
          {control && <div style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 8, justifyContent: stacked ? "flex-start" : "flex-end" }}>{control}</div>}
        </div>
      )}
      {more && <SetMore label={moreLabel}>{more}</SetMore>}
      {children && <div style={{ marginTop: label || hint || control ? 12 : 0 }}>{children}</div>}
    </div>
  );
}

// ── Meer uitleg ─────────────────────────────────────────────────────────
export function SetMore({ children, label }) {
  const { c, lang } = useSetUI();
  const [open, setOpen] = useState(false);
  const rid = useId();
  return (
    <div style={{ marginTop: 6 }}>
      <button type="button" aria-expanded={open} aria-controls={rid} onClick={() => setOpen(o => !o)}
        style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", fontSize: 11.5, color: c.textMuted, display: "inline-flex", alignItems: "center", gap: 5, textDecoration: "underline", textUnderlineOffset: 3, textDecorationColor: `${c.textMuted}66` }}>
        {label || tri(lang, "Meer uitleg", "More info", "Más información")}
        <Chevron open={open} />
      </button>
      {open && <div id={rid} style={{ fontSize: 12, color: c.textSub, lineHeight: 1.55, marginTop: 6, maxWidth: 620 }}>{children}</div>}
    </div>
  );
}

// ── Schakelaar ──────────────────────────────────────────────────────────
// on: aan/uit. onChange(): wordt aangeroepen bij een tik (geen argument
// nodig; de bestaande toggle-logica blijft zoals hij was).
export function SetSwitch({ on, onChange, label, disabled, style, ...rest }) {
  const { c, accent } = useSetUI();
  return (
    <button type="button" role="switch" aria-checked={!!on} aria-label={label} disabled={disabled}
      onClick={(e) => { if (!disabled) onChange?.(e); }}
      style={{ width: 42, height: 24, borderRadius: 12, background: on ? accent : c.inputBorder, border: "none", padding: 0, cursor: disabled ? "default" : "pointer", position: "relative", transition: "background .2s", flexShrink: 0, opacity: disabled ? 0.5 : 1, ...style }} {...rest}>
      <span style={{ display: "block", width: 20, height: 20, borderRadius: "50%", background: "#fff", position: "absolute", top: 2, left: on ? 20 : 2, transition: "left .2s", boxShadow: "0 1px 3px rgba(0,0,0,0.25)" }} />
    </button>
  );
}

// ── Keuzeknoppen ────────────────────────────────────────────────────────
// options: [[value, label], ...] of [{ value, label, disabled, title, attrs }].
// value: huidige waarde. onChange(value). Korte labels ("15 min", "2 uur"):
// de context staat in het label van de regel.
export function SetChips({ options, value, onChange, ariaLabel, disabled, size = "md", style }) {
  const { c, accent } = useSetUI();
  const list = options.map(o => Array.isArray(o) ? { value: o[0], label: o[1] } : o);
  const h = size === "sm" ? 30 : 34;
  return (
    <div role="radiogroup" aria-label={ariaLabel} style={{ display: "flex", flexWrap: "wrap", gap: 6, ...style }}>
      {list.map(o => {
        const on = o.selected != null ? !!o.selected : o.value === value;
        const off = disabled || o.disabled;
        return (
          <button key={String(o.value)} type="button" role="radio" aria-checked={on} disabled={off} title={o.title}
            onClick={() => !off && onChange?.(o.value)} {...(o.attrs || {})}
            style={{ height: h, padding: `0 ${size === "sm" ? 11 : 13}px`, borderRadius: 8, fontFamily: "inherit", fontSize: size === "sm" ? 11.5 : 12.5, fontWeight: on ? 600 : 500, whiteSpace: "nowrap",
              cursor: off ? "default" : "pointer", opacity: off && !on ? 0.5 : 1, transition: "background .15s, border-color .15s, color .15s",
              background: on ? `${accent}1f` : "transparent", border: `1px solid ${on ? accent : c.inputBorder}`, color: on ? accent : c.textSub }}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

// ── Veld met label erboven ──────────────────────────────────────────────
export function SetField({ label, hint, children, style }) {
  const { c } = useSetUI();
  return (
    <label style={{ display: "block", ...style }}>
      {label && <span style={{ display: "block", fontSize: 11.5, fontWeight: 600, color: c.textSub, marginBottom: 6 }}>{label}</span>}
      {children}
      {hint && <span style={{ display: "block", fontSize: 11.5, color: c.textMuted, marginTop: 5, lineHeight: 1.45 }}>{hint}</span>}
    </label>
  );
}

// Twee kolommen op een computer, één op de telefoon.
export function SetGrid({ children, cols = 2, gap = 10, style }) {
  const { isMobile } = useSetUI();
  return <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : `repeat(${cols}, minmax(0, 1fr))`, gap, ...style }}>{children}</div>;
}

// ── Melding in een sectie ───────────────────────────────────────────────
// tone: "info" | "warn" | "danger" | "ok".
export function SetNote({ tone = "info", children, action, style, ...rest }) {
  const { c, accent } = useSetUI();
  const col = tone === "danger" ? c.danger : tone === "warn" ? (c.warning || "#B7791F") : tone === "ok" ? (c.success || "#2F855A") : accent;
  const ico = tone === "danger" || tone === "warn" ? "alerttri" : tone === "ok" ? "check" : null;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: 12, lineHeight: 1.5, color: tone === "info" ? c.textSub : c.text, background: `${col}12`, border: `1px solid ${col}38`, borderRadius: 10, padding: "10px 12px", ...style }} {...rest}>
      {ico && <span aria-hidden="true" style={{ color: col, display: "inline-flex", flexShrink: 0, alignSelf: "flex-start", marginTop: 1 }}><NavIcon name={ico} size={15} color="currentColor" /></span>}
      <div style={{ flex: "1 1 200px", minWidth: 0 }}>{children}</div>
      {action}
    </div>
  );
}

// ── Kleine knop (in een regel of sectiekop) ─────────────────────────────
export function SetButton({ children, onClick, tone, icon, disabled, style, ...rest }) {
  const { c, accent } = useSetUI();
  const col = tone === "danger" ? c.danger : tone === "primary" || tone === "solid" ? accent : c.text;
  const solid = tone === "solid";
  return (
    <button type="button" className="btn-ghost" onClick={onClick} disabled={disabled} {...rest}
      style={{ width: "auto", fontSize: 10.5, padding: "8px 13px", borderRadius: 8, display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap",
        color: solid ? c.btnOnDark : col, borderColor: tone ? (solid ? col : `${col}55`) : undefined, ...(solid ? { background: col, fontWeight: 600, boxShadow: selRing(col, c.bg) } : {}), ...style }}>
      {icon && <NavIcon name={icon} size={13} color="currentColor" />}{children}
    </button>
  );
}

// Dichtstbijzijnde voorouder die zelf scrolt (anders de pagina).
function scrollerOf(el) {
  let e = el && el.parentElement;
  while (e && e !== document.body && e !== document.documentElement) {
    const cs = getComputedStyle(e);
    if (/(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight) return e;
    e = e.parentElement;
  }
  return null;
}

// Aangeklikte sectie in de lijst: die blijft gemarkeerd tot de gebruiker zelf
// scrolt (wiel, vegen, toetsen). Anders zou onderaan de pagina de laatste
// sectie oplichten terwijl je op de voorlaatste klikte.
const jumpPin = { id: null, listeners: new Set() };
function setJumpPin(id) { jumpPin.id = id; jumpPin.listeners.forEach(fn => fn(id)); }

// ── Sectielijst (computer: links naast de inhoud) ───────────────────────
// Leest de secties van het open tabblad uit de pagina (data-set-section +
// data-set-title), zodat een tabblad alleen SetSection hoeft te gebruiken.
export function useSectionList(tabKey, rootRef) {
  const [list, setList] = useState([]);
  const [active, setActive] = useState(null);
  useEffect(() => {
    jumpPin.id = null; // ander tabblad: geen oude markering meenemen
    let raf = 0, obs = null;
    const read = () => {
      const root = rootRef.current; if (!root) return;
      const secs = [...root.querySelectorAll("section[data-set-section]")].filter(s => s.dataset.setSection && s.dataset.setTitle);
      setList(prev => {
        const next = secs.map(s => ({ id: s.dataset.setSection, title: s.dataset.setTitle }));
        return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
      });
    };
    read();
    const t = setTimeout(read, 250);
    if (rootRef.current && "MutationObserver" in window) {
      obs = new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(read); });
      obs.observe(rootRef.current, { childList: true, subtree: true });
    }
    return () => { clearTimeout(t); cancelAnimationFrame(raf); obs?.disconnect(); };
  }, [tabKey, rootRef]);
  // Welke sectie lees je nu: de laatste waarvan de bovenkant al voorbij een
  // vaste lijn (120px onder de bovenkant van het scrollvlak) is; helemaal
  // onderaan de laatste sectie.
  useEffect(() => {
    const root = rootRef.current; if (!root) return;
    let raf = 0;
    const scroller = () => scrollerOf(root);
    const calc = () => {
      if (jumpPin.id && root.querySelector(`#set-${CSS.escape(jumpPin.id)}`)) { setActive(jumpPin.id); return; }
      const secs = [...root.querySelectorAll("section[data-set-section]")].filter(x => x.dataset.setSection && x.dataset.setTitle);
      if (!secs.length) return;
      const sc = scroller();
      const subH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--set-subnav-h")) || 0;
      const line = (sc ? sc.getBoundingClientRect().top : 0) + (subH ? subH + 90 : 120);
      let cur = secs[0].dataset.setSection;
      for (const x of secs) { if (x.getBoundingClientRect().top <= line) cur = x.dataset.setSection; else break; }
      const atEnd = sc ? sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4 : (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4);
      if (atEnd) cur = secs[secs.length - 1].dataset.setSection;
      setActive(cur);
    };
    const onScroll = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(calc); };
    // Zelf scrollen (niet de sprong) laat de pin los.
    const unpin = () => { if (jumpPin.id) { jumpPin.id = null; onScroll(); } };
    const onKey = (e) => { if (/^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End| )$/.test(e.key)) unpin(); };
    const onPin = () => onScroll();
    jumpPin.listeners.add(onPin);
    calc();
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    window.addEventListener("wheel", unpin, { passive: true });
    window.addEventListener("touchmove", unpin, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      jumpPin.listeners.delete(onPin);
      document.removeEventListener("scroll", onScroll, true); window.removeEventListener("resize", onScroll);
      window.removeEventListener("wheel", unpin); window.removeEventListener("touchmove", unpin); window.removeEventListener("keydown", onKey);
      cancelAnimationFrame(raf);
    };
  }, [list, rootRef]);
  return { list, active };
}

// Vloeiend naar een sectie. Breekt iets anders de scroll af (een andere
// scroll-aanroep, inhoud die van hoogte verandert), dan zet de controle na
// afloop hem alsnog op zijn plek; een nieuwe klik annuleert de oude controle.
let jumpSeq = 0;
export function jumpToSection(id) {
  const el = document.getElementById(`set-${id}`);
  if (!el) return;
  const seq = ++jumpSeq;
  setJumpPin(id);
  const go = (behavior) => { try { el.scrollIntoView({ behavior, block: "start" }); } catch { el.scrollIntoView(); } };
  go("smooth");
  const sc = scrollerOf(el);
  const target = sc || window;
  const offBy = () => {
    const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
    const want = (sc ? sc.getBoundingClientRect().top : 0) + margin;
    const diff = el.getBoundingClientRect().top - want;
    const top = sc ? sc.scrollTop : window.scrollY;
    const max = sc ? sc.scrollHeight - sc.clientHeight : document.documentElement.scrollHeight - window.innerHeight;
    // Onderaan of bovenaan de pagina kan hij niet verder: dat telt als goed.
    if (diff > 0 && top >= max - 2) return 0;
    if (diff < 0 && top <= 2) return 0;
    return Math.abs(diff) > 4 ? diff : 0;
  };
  let tries = 0, timer = 0, idle = 0;
  const check = () => {
    if (seq !== jumpSeq) return cleanup();
    if (offBy() && tries < 2) { tries++; go(tries === 1 ? "smooth" : "auto"); arm(); return; }
    cleanup();
  };
  // Klaar = een tijdje geen scroll-events meer (werkt ook zonder "scrollend").
  const onScrollEvt = () => { clearTimeout(idle); idle = setTimeout(check, 160); };
  const arm = () => { clearTimeout(idle); idle = setTimeout(check, 220); };
  const cleanup = () => { clearTimeout(idle); clearTimeout(timer); target.removeEventListener("scroll", onScrollEvt); };
  target.addEventListener("scroll", onScrollEvt, { passive: true });
  arm();
  timer = setTimeout(cleanup, 4000);
}

// ── Telefoon: plakbalk met de tabbladknoppen + de onderdelen ──────────
// Beide rijen plakken samen bovenaan het scrollvlak, zodat je altijd van
// tabblad kunt wisselen én naar een onderdeel kunt springen. De balk zet zijn
// hoogte in --set-subnav-h: een sprong laat de sectie er net onder uitkomen
// en de markering leest onder de balk.
export function SettingsPhoneBar({ active, mainRef, children }) {
  const { c } = useSetUI();
  const wrapRef = useRef(null);
  useLayoutEffect(() => {
    const root = document.documentElement;
    const el = wrapRef.current; if (!el) return;
    const set = () => root.style.setProperty("--set-subnav-h", `${Math.round(el.getBoundingClientRect().height)}px`);
    set();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(set) : null;
    ro?.observe(el);
    return () => { ro?.disconnect(); root.style.removeProperty("--set-subnav-h"); };
  }, []);
  return (
    <div ref={wrapRef} data-set-subnav style={{ position: "sticky", top: 0, zIndex: 6, background: c.bg, borderBottom: `1px solid ${c.border}` }}>
      <div style={{ padding: "10px 0 2px" }}>{children}</div>
      <SettingsSubnav active={active} mainRef={mainRef} />
    </div>
  );
}

// De onderdelen van het open tabblad als rij knoppen (in de plakbalk).
function SettingsSubnav({ active, mainRef }) {
  const { c, accent, lang } = useSetUI();
  const { list, active: activeSec } = useSectionList(active, mainRef);
  const barRef = useRef(null);
  // De actieve knop in beeld schuiven (alleen de rij zelf, horizontaal).
  useEffect(() => {
    const bar = barRef.current; if (!bar || !activeSec) return;
    const btn = bar.querySelector(`[data-settings-jump="${CSS.escape(activeSec)}"]`); if (!btn) return;
    const left = btn.offsetLeft - (bar.clientWidth - btn.offsetWidth) / 2;
    try { bar.scrollTo({ left: Math.max(0, left), behavior: "smooth" }); } catch { bar.scrollLeft = Math.max(0, left); }
  }, [activeSec]);
  if (list.length < 2) return <div style={{ height: 8 }} />;
  return (
    <nav ref={barRef} data-set-subnav-row aria-label={tri(lang, "Onderdelen", "Sections", "Secciones")}
      style={{ display: "flex", gap: 6, overflowX: "auto", padding: "6px 16px 8px", scrollbarWidth: "none", WebkitOverflowScrolling: "touch" }}>
      {list.map(s => {
        const cur = s.id === activeSec;
        return (
          <button key={s.id} type="button" data-settings-jump={s.id} aria-current={cur ? "location" : undefined} onClick={() => jumpToSection(s.id)}
            style={{ flexShrink: 0, whiteSpace: "nowrap", fontFamily: "inherit", fontSize: 12.5, lineHeight: 1.2, fontWeight: cur ? 600 : 500, padding: "7px 11px", borderRadius: 8, cursor: "pointer",
              border: `1px solid ${cur ? `${accent}66` : c.border}`, background: cur ? `${accent}1a` : "transparent", color: cur ? accent : c.textSub, transition: "background .15s, color .15s, border-color .15s" }}>
            {s.title}
          </button>
        );
      })}
    </nav>
  );
}

// ── Lijst links (computer): tabbladen + de secties van het open tabblad ──
// tabs: [[key, icon, label], ...]. mainRef: de kolom met de inhoud.
export function SettingsRail({ tabs, active, onTab, mainRef, dirtyTabs = [] }) {
  const { c, accent, lang } = useSetUI();
  const { list, active: activeSec } = useSectionList(active, mainRef);
  return (
    <nav data-tour="settings-tabs" aria-label={tri(lang, "Instellingen", "Settings", "Ajustes")}
      style={{ position: "sticky", top: 16, alignSelf: "start", display: "flex", flexDirection: "column", gap: 2, maxHeight: "calc(100vh - 140px)", overflowY: "auto", paddingBottom: 12 }}>
      {tabs.map(([key, icon, label]) => {
        const on = key === active;
        return (
          <div key={key}>
            <button type="button" data-settings-tab={key} aria-current={on ? "page" : undefined} onClick={() => onTab(key)}
              style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "9px 10px", borderRadius: 8, border: "none", cursor: "pointer", textAlign: "left", fontFamily: "inherit",
                fontSize: 13, fontWeight: on ? 600 : 500, background: on ? `${accent}14` : "transparent", color: on ? accent : c.textSub, transition: "background .15s, color .15s" }}>
              <NavIcon name={icon} size={15} color="currentColor" />
              <span style={{ flex: 1, minWidth: 0 }}>{label}</span>
              {dirtyTabs.includes(key) && <span title={tri(lang, "Niet opgeslagen", "Not saved", "Sin guardar")} style={{ width: 7, height: 7, borderRadius: "50%", background: accent, flexShrink: 0 }} />}
            </button>
            {on && list.length > 1 && (
              <div style={{ margin: "4px 0 10px 22px", borderLeft: `1px solid ${c.border}`, display: "flex", flexDirection: "column" }}>
                {list.map(s => {
                  const cur = s.id === activeSec;
                  return (
                    <button key={s.id} type="button" data-settings-jump={s.id} aria-current={cur ? "location" : undefined} onClick={() => jumpToSection(s.id)}
                      style={{ textAlign: "left", background: "none", border: "none", cursor: "pointer", fontFamily: "inherit", fontSize: 12, lineHeight: 1.3, padding: "6px 10px 6px 12px", marginLeft: -1,
                        borderLeft: `2px solid ${cur ? accent : "transparent"}`, color: cur ? c.text : c.textMuted, fontWeight: cur ? 600 : 400 }}>
                      {s.title}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

// ── Tabbladknoppen (telefoon) ───────────────────────────────────────────
export function SettingsTabChips({ tabs, active, onTab, dirtyTabs = [] }) {
  const { c, accent } = useSetUI();
  const barRef = useRef(null);
  // Het open tabblad in beeld schuiven (alleen bij wisselen, niet bij elke render).
  useEffect(() => {
    const bar = barRef.current; if (!bar) return;
    const el = bar.querySelector(`[data-settings-tab="${active}"]`); if (!el) return;
    const left = el.offsetLeft - (bar.clientWidth - el.offsetWidth) / 2;
    try { bar.scrollTo({ left: Math.max(0, left), behavior: "smooth" }); } catch { bar.scrollLeft = left; }
  }, [active]);
  return (
    <div ref={barRef} data-tour="settings-tabs" role="tablist" style={{ display: "flex", gap: 6, overflowX: "auto", WebkitOverflowScrolling: "touch", scrollbarWidth: "none", padding: "0 16px" }}>
      {tabs.map(([key, icon, label, short]) => {
        const on = key === active;
        return (
          <button key={key} type="button" role="tab" aria-selected={on} data-settings-tab={key} onClick={() => onTab(key)}
            style={{ flexShrink: 0, height: 34, padding: "0 13px", borderRadius: 8, fontFamily: "inherit", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", cursor: "pointer",
              display: "inline-flex", alignItems: "center", gap: 6, position: "relative",
              background: on ? accent : "transparent", color: on ? c.btnOnDark : c.textSub, border: `1px solid ${on ? accent : c.border}`, boxShadow: on ? selRing(accent, c.bg) : "none" }}>
            <NavIcon name={icon} size={13} color="currentColor" />{short || label}
            {dirtyTabs.includes(key) && !on && <span style={{ position: "absolute", top: 4, right: 4, width: 6, height: 6, borderRadius: "50%", background: accent }} />}
          </button>
        );
      })}
    </div>
  );
}
