// Bouwstenen van de beheerpagina (vellu.cc/admin), 29-12-2026: het zijmenu,
// de cijferkaarten, de statusbalk en de omzetlijn. Kaarten, regels en keuze-
// knoppen komen uit settingsUI.jsx, zodat admin en de salon-app hetzelfde
// blijven. Kleuren via <SetProvider> (useSetUI).
import { useState } from "react";
import { NavIcon, ThemeToggle } from "./shared.jsx";
import { useSetUI } from "./settingsUI.jsx";

export const DISP = "var(--display-font, 'Oswald', sans-serif)";
// Technische tekst (adres, factuurnummer): eigen letter van het toestel.
export const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

export function ArrowRight({ size = 12 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}><line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" /></svg>;
}
export function ChevronRight({ size = 14 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}><polyline points="9 6 15 12 9 18" /></svg>;
}
function RefreshIcon({ spin }) {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={spin ? { animation: "vlAdminSpin 0.9s linear infinite" } : undefined}><path d="M21 12a9 9 0 1 1-2.64-6.36" /><polyline points="21 3 21 9 15 9" /></svg>;
}

// ── Pagina: links het menu (computer) of bovenaan zes knoppen (telefoon) ──
// nav: [{ key, icon, label, badge, tone }]. Op de telefoon gewoon meescrollen
// met een plakkende knoppenrij; geen vaste onderbalk (die zweeft op iPhones).
export function AdminShell({ nav, tab, onTab, title, sub, updated, updatedTitle, refreshing, onRefresh, onLogout, children }) {
  const { c, accent, isMobile } = useSetUI();
  const badge = (n, tone) => !!n && (
    <span style={{ minWidth: 18, height: 18, padding: "0 5px", borderRadius: 6, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 10.5, fontWeight: 700, lineHeight: 1,
      background: tone === "danger" ? c.danger : `${accent}22`, color: tone === "danger" ? c.bg : accent }}>{n}</span>
  );
  const refresh = (
    <button type="button" data-admin-refresh className="btn-ghost" onClick={onRefresh} disabled={refreshing} aria-label="Refresh all numbers" title="Refresh all numbers"
      style={{ width: "auto", display: "inline-flex", alignItems: "center", gap: 7, padding: isMobile ? 9 : "9px 14px", opacity: refreshing ? 0.6 : 1 }}>
      <RefreshIcon spin={refreshing} />{!isMobile && "Refresh"}
    </button>
  );
  const stamp = <span data-admin-updated style={{ fontSize: 11.5, color: c.textMuted, whiteSpace: "nowrap" }} title={updatedTitle}>{updated}</span>;
  const head = (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: isMobile ? "baseline" : "flex-end", gap: 16, flexWrap: "wrap", marginBottom: isMobile ? 14 : 20 }}>
      <div style={{ minWidth: 0, flex: isMobile ? "1 1 100%" : undefined }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
        <h1 data-admin-title style={{ margin: 0, fontFamily: DISP, fontSize: isMobile ? 32 : 40, fontWeight: 400, lineHeight: 1.05, letterSpacing: "0.01em", color: c.text }}>{title}</h1>
        {isMobile && stamp}
        </div>
        {sub && <div style={{ fontSize: 13, color: c.textSub, marginTop: 5, lineHeight: 1.45 }}>{sub}</div>}
      </div>
      {!isMobile && <div style={{ display: "flex", alignItems: "center", gap: 12 }}>{stamp}{refresh}</div>}
    </div>
  );
  const base = { minHeight: "100dvh", background: c.bg, color: c.text, fontFamily: "var(--body-font, 'DM Sans', sans-serif)" };
  const spin = <style>{"@keyframes vlAdminSpin{to{transform:rotate(360deg)}}"}</style>;

  if (isMobile) return (
    <div style={base}>
      {spin}
      {/* Geïnstalleerd als app: de statusbalk bovenin blijft dicht. */}
      <div aria-hidden="true" style={{ position: "fixed", top: 0, left: 0, right: 0, height: "env(safe-area-inset-top, 0px)", background: c.bg, zIndex: 60 }} />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "calc(12px + env(safe-area-inset-top, 0px)) 14px 10px" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <span style={{ fontFamily: "'Oswald',sans-serif", fontSize: 26, letterSpacing: "0.02em", lineHeight: 1 }}>vellu</span>
          <span style={{ fontSize: 12, color: c.textMuted }}>admin</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {refresh}<ThemeToggle lang="en" />
          {onLogout && <button type="button" className="btn-ghost" onClick={onLogout} aria-label="Log out" title="Log out" style={{ width: "auto", padding: 9, display: "inline-flex" }}><NavIcon name="logout" size={14} /></button>}
        </div>
      </div>
      <nav aria-label="Admin" style={{ position: "sticky", top: "env(safe-area-inset-top, 0px)", zIndex: 50, background: c.bg, borderBottom: `1px solid ${c.border}`, display: "grid", gridTemplateColumns: `repeat(${nav.length}, minmax(0, 1fr))`, padding: "0 4px 6px" }}>
        {nav.map((n) => { const on = n.key === tab; return (
          <button key={n.key} type="button" data-admin-tab={n.key} aria-current={on ? "page" : undefined} onClick={() => onTab(n.key)}
            style={{ background: "none", border: "none", padding: "4px 0 2px", cursor: "pointer", fontFamily: "inherit", display: "flex", flexDirection: "column", alignItems: "center", gap: 3, minWidth: 0, color: on ? accent : c.textMuted }}>
            <span style={{ position: "relative", width: 38, height: 28, borderRadius: 8, background: on ? `${accent}18` : "transparent", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <NavIcon name={n.icon} size={18} color="currentColor" />
              {!!n.badge && <span aria-hidden="true" style={{ position: "absolute", top: 3, right: 5, width: 7, height: 7, borderRadius: "50%", background: n.tone === "danger" ? c.danger : accent, boxShadow: `0 0 0 2px ${c.bg}` }} />}
            </span>
            <span style={{ fontSize: 10, fontWeight: on ? 700 : 500, whiteSpace: "nowrap" }}>{n.label}</span>
          </button>
        ); })}
      </nav>
      <main style={{ padding: "18px 14px calc(48px + env(safe-area-inset-bottom, 0px))" }}>{head}{children}</main>
    </div>
  );

  return (
    <div style={base}>
      {spin}
      <aside style={{ position: "fixed", top: 0, left: 0, bottom: 0, width: 224, borderRight: `1px solid ${c.border}`, background: c.bg, display: "flex", flexDirection: "column", zIndex: 50 }}>
        <div style={{ padding: "20px 24px 16px", borderBottom: `1px solid ${c.border}`, display: "flex", alignItems: "baseline", gap: 9 }}>
          <span style={{ fontFamily: "'Oswald',sans-serif", fontSize: 30, letterSpacing: "0.02em", lineHeight: 1 }}>vellu</span>
          <span style={{ fontSize: 12.5, color: c.textMuted }}>admin</span>
        </div>
        <nav aria-label="Admin" style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: 12 }}>
          {nav.map((n) => { const on = n.key === tab; return (
            <button key={n.key} type="button" data-admin-tab={n.key} aria-current={on ? "page" : undefined} onClick={() => onTab(n.key)}
              style={{ width: "100%", display: "flex", alignItems: "center", gap: 13, padding: "11px 14px", marginBottom: 3, borderRadius: 8, cursor: "pointer", textAlign: "left", fontFamily: "inherit",
                background: on ? `${accent}14` : "transparent", border: `1px solid ${on ? `${accent}33` : "transparent"}` }}>
              <NavIcon name={n.icon} size={18} color={on ? accent : c.textLabel} />
              <span style={{ flex: 1, fontSize: 13.5, fontWeight: on ? 600 : 400, color: on ? accent : c.textSub }}>{n.label}</span>
              {badge(n.badge, n.tone)}
            </button>
          ); })}
        </nav>
        <div style={{ padding: "14px 20px 18px", borderTop: `1px solid ${c.border}`, display: "flex", alignItems: "center", gap: 8 }}>
          <ThemeToggle lang="en" />
          {onLogout && <button type="button" className="btn-ghost" onClick={onLogout} style={{ flex: 1, padding: "9px 10px", fontSize: 11, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7 }}><NavIcon name="logout" size={13} />Log out</button>}
        </div>
      </aside>
      <main style={{ marginLeft: 224, padding: "28px 32px 64px" }}><div style={{ maxWidth: 1180, margin: "0 auto" }}>{head}{children}</div></main>
    </div>
  );
}

// ── Status van een salon ────────────────────────────────────────────────
export function StatusPill({ badge }) {
  return <span style={{ fontSize: 11, fontWeight: 600, color: badge.color, background: `${/^#/.test(badge.color) ? `${badge.color}1a` : "rgba(128,120,110,0.14)"}`, borderRadius: 6, padding: "3px 9px", whiteSpace: "nowrap", display: "inline-block", lineHeight: 1.45 }}>{badge.label.charAt(0).toUpperCase() + badge.label.slice(1)}</span>;
}

// ── Cijferkaart ─────────────────────────────────────────────────────────
export function Tile({ label, value, sub, onClick, tone, ...rest }) {
  const { c, isMobile } = useSetUI();
  const El = onClick ? "button" : "div";
  return (
    <El {...(onClick ? { type: "button", onClick, className: "vl-admin-tile" } : {})} {...rest}
      style={{ background: c.bgCard, border: `1px solid ${c.border}`, borderRadius: 12, padding: isMobile ? "14px 14px 13px" : "16px 18px 15px", minWidth: 0, textAlign: "left", font: "inherit", color: c.text, cursor: onClick ? "pointer" : "default", display: "flex", flexDirection: "column", alignItems: "stretch" }}>
      <span style={{ fontSize: 12.5, color: c.textSub, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>{label}{onClick && !isMobile && <span style={{ color: c.textMuted, display: "inline-flex" }}><ChevronRight size={12} /></span>}</span>
      <span style={{ fontFamily: DISP, fontSize: isMobile ? 32 : 38, fontWeight: 400, lineHeight: 1.1, margin: "6px 0 3px", color: tone || c.text }}>{value}</span>
      {sub && <span style={{ fontSize: 12, color: c.textMuted, lineHeight: 1.4 }}>{sub}</span>}
    </El>
  );
}
export function Tiles({ children, cols = 4, style }) {
  const { isMobile } = useSetUI();
  // Drie kaarten op een telefoon: de laatste over de volle breedte.
  return <div className={isMobile && cols % 2 ? "vl-tiles-odd" : undefined} style={{ display: "grid", gridTemplateColumns: `repeat(${isMobile ? 2 : cols}, minmax(0, 1fr))`, gap: isMobile ? 8 : 12, marginBottom: 14, ...style }}>{children}</div>;
}

// ── Waar de salons staan: één balk, elk vak een status ──────────────────
// parts: [{ key, label, n, color, onClick }]; vakken van 0 vallen weg.
export function StatusBar({ parts }) {
  const { c, isMobile } = useSetUI();
  const list = parts.filter((p) => p.n > 0);
  return (
    <>
      <div aria-hidden="true" style={{ display: "flex", gap: 2, height: 14, marginBottom: 12 }}>
        {list.map((p) => <span key={p.key} style={{ flex: `${p.n} 1 0`, background: p.color, borderRadius: 3 }} />)}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: isMobile ? "6px 6px" : "8px 8px" }}>
        {list.map((p) => (
          <button key={p.key} type="button" data-status-part={p.key} onClick={p.onClick}
            style={{ background: "transparent", border: `1px solid ${c.border}`, borderRadius: 8, padding: "6px 11px", cursor: "pointer", fontFamily: "inherit", fontSize: 12.5, color: c.textSub, display: "inline-flex", alignItems: "center", gap: 8 }}>
            <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: 3, background: p.color, flexShrink: 0 }} />{p.label}<strong style={{ color: c.text, fontWeight: 700 }}>{p.n}</strong>
          </button>
        ))}
      </div>
    </>
  );
}

// ── Omzet van salons per dag, één lijn per munt ─────────────────────────
// data: { days: ["2026-12-01", …], lines: [{ code, symbol, vals, total }] }.
export function RevenueLines({ data }) {
  const { c, accent, isMobile } = useSetUI();
  const [at, setAt] = useState(null);
  const W = 720, H = 120, pad = 4, n = data.days.length;
  const max = Math.max(1, ...data.lines.flatMap((l) => l.vals));
  const X = (i) => pad + (i / (n - 1)) * (W - pad * 2), Y = (v) => H - pad - (v / max) * (H - pad * 2);
  const colors = [accent, c.text, c.textMuted, c.textSub], dashes = [undefined, "6 4", "2 3", "8 3 2 3"];
  const d = (vals) => vals.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const amt = (l, v) => `${l.symbol}${Math.round(v).toLocaleString("nl-NL")}`;
  const move = (e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1))))); };
  return (
    <div>
      <div data-rev-legend style={{ display: "flex", gap: "6px 18px", flexWrap: "wrap", fontSize: 12, color: c.textSub, marginBottom: 12, minHeight: 18 }}>
        <span style={{ color: c.textMuted, minWidth: isMobile ? undefined : 78 }}>{at == null ? "Last 30 days" : day(data.days[at])}</span>
        {data.lines.map((l, k) => (
          <span key={l.code} style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <svg width="18" height="6" aria-hidden="true"><line x1="1" y1="3" x2="17" y2="3" stroke={colors[k % 4]} strokeWidth="2" strokeDasharray={dashes[k % 4]} strokeLinecap="round" /></svg>
            <strong style={{ color: c.text, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{amt(l, at == null ? l.total : l.vals[at])}</strong>
          </span>
        ))}
      </div>
      <div onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} style={{ position: "relative", touchAction: "pan-y" }}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Salon revenue per day, last 30 days" style={{ width: "100%", height: isMobile ? 110 : 130, display: "block" }}>
          <path d={`${d(data.lines[0].vals)} L${X(n - 1)},${H - pad} L${X(0)},${H - pad} Z`} fill={accent} opacity="0.12" />
          <line x1={pad} x2={W - pad} y1={H - pad} y2={H - pad} stroke={c.border} vectorEffect="non-scaling-stroke" />
          {data.lines.map((l, k) => <path key={l.code} d={d(l.vals)} fill="none" stroke={colors[k % 4]} strokeWidth="2" strokeDasharray={dashes[k % 4]} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
        </svg>
        {at != null && <span aria-hidden="true" style={{ position: "absolute", top: 0, bottom: 0, left: `${(X(at) / W) * 100}%`, width: 1, background: c.textMuted, pointerEvents: "none" }} />}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: c.textMuted, marginTop: 7 }}><span>{day(data.days[0])}</span><span>{day(data.days[n - 1])} (today)</span></div>
    </div>
  );
}
