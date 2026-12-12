// Stempelkaart voor de klant (12-12-2026, verzoek Get Niq'd Up): de pagina
// achter "Bekijk je stempelkaart" in de bevestigings-, herinnerings- en
// reviewmail, en achter de deelknop op de klantkaart in de salon-app.
// www.vellu.cc/card/<token>?l=nl
//
// Het token is de toegang (geen login): één vaste link per klant per salon,
// zodat elke mail dezelfde kaart opent. De pagina vraagt alles aan de RPC
// loyalty_card_info; die telt op de server met dezelfde regel als de trigger
// die de codes maakt (bezoeken + met de hand gezette stempels sinds de
// ingangsdatum). Geen naam, e-mailadres of telefoonnummer op deze pagina.
//
// Uitstraling: die van de boekingspagina van de salon (accent, licht/donker,
// lettertype). Het thema wordt niet bewaard; bij weggaan terug naar de eigen
// voorkeur van de bezoeker (zelfde regel als de annuleerpagina).
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { supabase } from "./supabase.js";
import {
  useTheme, useSEO, Layout, NavIcon, ACCENT, readableAccent, accentTextOn, onAccentInk,
  setFormatRegion, dateLocale, getPageFont, ensurePageFontLoaded,
} from "./shared.jsx";
import { sameCssValue } from "./appFonts.js";

const TXT = {
  nl: {
    kicker: "Stempelkaart",
    title: "Jouw stempelkaart",
    rule: (n, p) => `Na elke ${n} bezoeken krijg je ${p}% korting.`,
    perStaff: "Je spaart apart bij elke medewerker.",
    at: (name) => `Bij ${name}`,
    count: (f, n) => `${f} van ${n} stempels`,
    left: (l, p) => `Nog ${l} ${l === 1 ? "bezoek" : "bezoeken"} tot ${p}% korting.`,
    fullTitle: "Je kaart is vol!",
    fullWait: (p, name) => `Je code voor ${p}% korting${name ? ` bij ${name}` : ""} komt na je volgende bezoek.`,
    earned: (p, name, d) => `Je hebt ${p}% korting tegoed voor je volgende bezoek${name ? ` bij ${name}` : ""}, geldig tot en met ${d}. De code staat in je mail.`,
    openLabel: "Nog te gebruiken",
    codeLabel: "Jouw kortingscode",
    codeLine: (p, d) => `${p}% korting, geldig tot en met ${d}`,
    codeHow: "Vul de code in als je online boekt, of laat hem zien in de salon.",
    copy: "Kopieer code",
    copied: "Gekopieerd",
    none: "Nog geen stempels. Na je eerste bezoek staat hier je eerste stempel.",
    book: "Afspraak maken",
    keep: "Bewaar deze link. Je stempels worden na elk bezoek vanzelf bijgewerkt.",
    offTitle: "Deze stempelkaart is niet actief",
    offText: "De salon spaart op dit moment geen stempels voor deze kaart.",
    toSalon: (name) => `Naar ${name}`,
    badTitle: "Stempelkaart niet gevonden",
    badText: "Controleer de link in je mail, of vraag de salon om een nieuwe link.",
    errTitle: "Er ging iets mis",
    errText: "De stempelkaart kon niet worden geladen. Probeer het zo nog eens.",
    retry: "Opnieuw proberen",
    loading: "laden…",
    stamp: (i, on) => `Stempel ${i}${on ? ", gezet" : ""}`,
    reward: "beloning",
  },
  en: {
    kicker: "Loyalty card",
    title: "Your loyalty card",
    rule: (n, p) => `Get ${p}% off after every ${n} visits.`,
    perStaff: "You collect stamps separately with each team member.",
    at: (name) => `With ${name}`,
    count: (f, n) => `${f} of ${n} stamps`,
    left: (l, p) => `${l} more ${l === 1 ? "visit" : "visits"} to ${p}% off.`,
    fullTitle: "Your card is full!",
    fullWait: (p, name) => `Your ${p}% code${name ? ` with ${name}` : ""} comes after your next visit.`,
    earned: (p, name, d) => `You have ${p}% off your next visit${name ? ` with ${name}` : ""}, valid until ${d}. The code is in your email.`,
    openLabel: "Ready to use",
    codeLabel: "Your discount code",
    codeLine: (p, d) => `${p}% off, valid until ${d}`,
    codeHow: "Enter the code when you book online, or show it at the salon.",
    copy: "Copy code",
    copied: "Copied",
    none: "No stamps yet. Your first stamp appears here after your first visit.",
    book: "Book an appointment",
    keep: "Save this link. Your stamps update by themselves after every visit.",
    offTitle: "This loyalty card is not active",
    offText: "The salon is not collecting stamps for this card right now.",
    toSalon: (name) => `Go to ${name}`,
    badTitle: "Loyalty card not found",
    badText: "Check the link in your email, or ask the salon for a new link.",
    errTitle: "Something went wrong",
    errText: "The loyalty card could not be loaded. Please try again in a moment.",
    retry: "Try again",
    loading: "loading…",
    stamp: (i, on) => `Stamp ${i}${on ? ", collected" : ""}`,
    reward: "reward",
  },
  es: {
    kicker: "Tarjeta de fidelidad",
    title: "Tu tarjeta de fidelidad",
    rule: (n, p) => `Obtén un ${p}% de descuento cada ${n} visitas.`,
    perStaff: "Acumulas sellos por separado con cada miembro del equipo.",
    at: (name) => `Con ${name}`,
    count: (f, n) => `${f} de ${n} sellos`,
    left: (l, p) => `${l === 1 ? "Falta" : "Faltan"} ${l} ${l === 1 ? "visita" : "visitas"} para un ${p}% de descuento.`,
    fullTitle: "¡Tu tarjeta está completa!",
    fullWait: (p, name) => `Tu código de ${p}% de descuento${name ? ` con ${name}` : ""} llega después de tu próxima visita.`,
    earned: (p, name, d) => `Tienes un ${p}% de descuento en tu próxima visita${name ? ` con ${name}` : ""}, válido hasta el ${d}. El código está en tu correo.`,
    openLabel: "Por usar",
    codeLabel: "Tu código de descuento",
    codeLine: (p, d) => `${p}% de descuento, válido hasta el ${d}`,
    codeHow: "Introduce el código al reservar en línea o muéstralo en el salón.",
    copy: "Copiar código",
    copied: "Copiado",
    none: "Aún no hay sellos. Tu primer sello aparece aquí después de tu primera visita.",
    book: "Reservar una cita",
    keep: "Guarda este enlace. Tus sellos se actualizan solos después de cada visita.",
    offTitle: "Esta tarjeta de fidelidad no está activa",
    offText: "El salón no está acumulando sellos para esta tarjeta en este momento.",
    toSalon: (name) => `Ir a ${name}`,
    badTitle: "Tarjeta de fidelidad no encontrada",
    badText: "Revisa el enlace de tu correo o pide al salón un enlace nuevo.",
    errTitle: "Algo salió mal",
    errText: "No se pudo cargar la tarjeta de fidelidad. Inténtalo de nuevo en un momento.",
    retry: "Intentar de nuevo",
    loading: "cargando…",
    stamp: (i, on) => `Sello ${i}${on ? ", conseguido" : ""}`,
    reward: "recompensa",
  },
};

const TOKEN_RE = /^[0-9a-f]{64}$/;
const pickLang = (param, appLang) => (["nl", "en", "es"].includes(param) ? param : (["nl", "en", "es"].includes(appLang) ? appLang : "en"));

// Rondjes per rij: tot 6 op één rij, daarna verdeeld over twee of meer rijen.
const colsFor = (n) => (n <= 6 ? n : n <= 12 ? Math.ceil(n / 2) : 6);

export default function LoyaltyCardPage({ lang: appLang }) {
  const { colors: themeC, theme, set: setThemeMode } = useTheme();
  const navigate = useNavigate();
  const { token: rawToken } = useParams();
  const [params] = useSearchParams();
  const lang = pickLang(params.get("l"), appLang);
  const T = TXT[lang];
  const token = String(rawToken || "").toLowerCase();
  // view: loading | ok | off | invalid | error
  const [view, setView] = useState(TOKEN_RE.test(token) ? "loading" : "invalid");
  const [info, setInfo] = useState(null);
  const [copiedIdx, setCopiedIdx] = useState("");
  const salon = info?.salon || null;
  // Bedragen/datums in de opmaak van het land van de salon (VS: maand eerst).
  setFormatRegion(salon?.country_code);

  useSEO({ title: salon?.name ? `${T.kicker} · ${salon.name}` : T.kicker, description: T.title });
  // Persoonlijke link: niet in zoekmachines.
  useEffect(() => {
    const el = document.createElement("meta");
    el.setAttribute("name", "robots");
    el.setAttribute("content", "noindex, nofollow");
    document.head.appendChild(el);
    return () => { el.remove(); };
  }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  const load = useCallback(async () => {
    if (!TOKEN_RE.test(token)) { setView("invalid"); return; }
    setView("loading");
    try {
      const { data, error } = await supabase.rpc("loyalty_card_info", { p_token: token });
      if (error || !data || typeof data !== "object") throw error || new Error("no data");
      setInfo(data);
      setView(data.status === "ok" ? "ok" : data.status === "off" ? "off" : "invalid");
    } catch {
      setView("error");
    }
  }, [token]);
  useEffect(() => { load(); }, [load]);

  // Licht/donker van de boekingspagina van de salon; bij weggaan terug naar de
  // eigen voorkeur van de bezoeker.
  useEffect(() => {
    const pref = salon?.booking_theme;
    let wanted = null;
    if (pref === "light" || pref === "dark") wanted = pref;
    else if (pref === "auto") { try { wanted = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; } catch { wanted = null; } }
    if (wanted) setThemeMode(wanted);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salon?.booking_theme]);
  useEffect(() => () => {
    let stored = null; try { stored = localStorage.getItem("vellu-theme"); } catch { stored = null; }
    setThemeMode(stored === "light" || stored === "dark" ? stored : "dark");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lettertype van de boekingspagina (zelfde variabelen als ClientApp).
  const displayFont = getPageFont(salon?.page_font).family;
  useEffect(() => {
    if (!salon) return undefined;
    ensurePageFontLoaded(salon.page_font);
    const st = document.documentElement.style;
    st.setProperty("--display-font", displayFont);
    if (displayFont !== getPageFont("classic").family) st.setProperty("--body-font", displayFont);
    else st.removeProperty("--body-font");
    return () => {
      if (sameCssValue(st.getPropertyValue("--display-font"), displayFont)) st.removeProperty("--display-font");
      if (sameCssValue(st.getPropertyValue("--body-font"), displayFont)) st.removeProperty("--body-font");
    };
  }, [salon, displayFont]);

  const rawAccent = salon?.accent_color || ACCENT;
  const accent = readableAccent(rawAccent, theme);
  const c = { ...themeC, btnOnDark: onAccentInk(accent, themeC.btnOnDark) };
  const accentText = accentTextOn(accent, themeC.bg);
  const ink = c.btnOnDark;
  // Lege rondjes: het accent op 45% (hex-alfa kan alleen achter een 6-cijferige hexkleur).
  const hex6 = (h) => { const x = String(h).replace("#", ""); return "#" + (x.length < 6 ? x.split("").map((ch) => ch + ch).join("") : x).slice(0, 6); };
  const ring = hex6(accent) + "73";
  const BODY = "var(--body-font, 'Jost', sans-serif)";
  const DISPLAY = "var(--display-font, 'Cormorant Garamond', serif)";
  const fmtDay = (ds) => {
    try {
      const d = new Date(String(ds) + "T12:00:00");
      if (isNaN(d.getTime())) return String(ds || "");
      return d.toLocaleDateString(dateLocale(lang), { day: "numeric", month: "long", year: "numeric" });
    } catch { return String(ds || ""); }
  };

  const copyCode = async (code, idx) => {
    let ok = false;
    try { await navigator.clipboard.writeText(code); ok = true; } catch { ok = false; }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = code; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select(); ok = document.execCommand("copy"); ta.remove();
      } catch { ok = false; }
    }
    if (ok) { setCopiedIdx(idx); setTimeout(() => setCopiedIdx((v) => (v === idx ? "" : v)), 2000); }
  };

  const label = { fontSize: 10, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: c.textLabel };
  const cardBox = { background: c.bgCard, border: `1px solid ${c.border}`, borderRadius: 16, padding: "20px 18px", marginBottom: 14 };

  const header = salon && (
    <div style={{ textAlign: "center", marginBottom: 26 }}>
      {salon.logo_url ? (
        <div style={{ display: "inline-block", background: "#fff", borderRadius: 14, padding: "12px 16px", marginBottom: 12 }}>
          <img src={salon.logo_url} alt={salon.name || ""} style={{ display: "block", maxWidth: 160, maxHeight: 72, width: "auto", height: "auto" }} />
        </div>
      ) : (
        <div style={{ fontFamily: DISPLAY, fontSize: 28, fontWeight: 300, letterSpacing: "0.06em", lineHeight: 1.2, color: c.text, marginBottom: 12, overflowWrap: "anywhere" }}>{salon.name}</div>
      )}
      <div style={{ width: 40, height: 1, background: accent, margin: "0 auto" }} />
    </div>
  );

  const stampsOf = (card, need, idx) => {
    const cols = colsFor(need);
    const size = need <= 6 ? 44 : need <= 12 ? 40 : 34;
    return (
      <div role="img" aria-label={T.count(card.filled, need)} data-card-stamps={idx}
        style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, ${size}px)`, gap: 10, justifyContent: "center", margin: "4px 0 16px" }}>
        {Array.from({ length: need }, (_, i) => {
          const on = i < card.filled;
          const last = i === need - 1;
          return (
            <span key={i} aria-hidden="true" style={{
              width: size, height: size, borderRadius: "50%", boxSizing: "border-box",
              display: "flex", alignItems: "center", justifyContent: "center",
              border: `1.5px solid ${on ? accent : ring}`,
              background: on ? accent : "transparent",
              color: on ? ink : c.textMuted, fontSize: 12, fontVariantNumeric: "tabular-nums",
            }}>
              {on ? <NavIcon name="check" size={Math.round(size * 0.42)} color={ink} />
                : last ? <NavIcon name="gift" size={Math.round(size * 0.42)} color={accentText} />
                : i + 1}
            </span>
          );
        })}
      </div>
    );
  };

  // Eén open code: met de code zelf (salon toont hem) of alleen wat er klaarstaat.
  const codeBlock = (cd, key, name, pct) => (cd.code ? (
    <div key={key} data-card-code style={{ border: `1px dashed ${accent}`, borderRadius: 12, padding: "16px 14px", marginTop: 10 }}>
      <div style={label}>{T.codeLabel}</div>
      <div style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace", fontSize: 22, fontWeight: 700, letterSpacing: "0.1em", color: accentText, margin: "8px 0 4px", wordBreak: "break-all" }}>{cd.code}</div>
      <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.5 }}>{T.codeLine(cd.pct || pct, fmtDay(cd.expires_on))}</div>
      <button type="button" className="btn-ghost" data-card-copy onClick={() => copyCode(cd.code, key)}
        style={{ marginTop: 12, padding: "9px 16px", fontSize: 11, display: "inline-flex", alignItems: "center", gap: 6, borderRadius: 8 }}>
        <NavIcon name={copiedIdx === key ? "check" : "copy"} size={13} color="currentColor" />
        {copiedIdx === key ? T.copied : T.copy}
      </button>
    </div>
  ) : (
    <div key={key} data-card-earned style={{ fontSize: 13, color: c.text, lineHeight: 1.55, marginTop: 10, padding: "12px 14px", borderRadius: 12, border: `1px dashed ${accent}` }}>
      {T.earned(cd.pct || pct, name, fmtDay(cd.expires_on))}
    </div>
  ));

  // Een kaart: stempels en stand, en de open codes eronder. Een code blijft
  // staan tot hij gebruikt of verlopen is, ook als de klant intussen alweer
  // stempels spaart. collecting = false: bij dit teamlid spaart de klant niet
  // (meer), alleen de code die nog openstaat.
  const renderCard = (card, idx) => {
    const need = Math.max(1, parseInt(info.need) || 1);
    const pct = info.pct;
    const name = card.staff_name || "";
    const codes = Array.isArray(card.codes) ? card.codes : [];
    const collecting = card.collecting !== false;
    const hasCode = codes.some((cd) => cd.code);
    return (
      <div key={card.staff_id || "salon"} data-card-state={card.state} style={cardBox}>
        {name && <div style={{ ...label, textAlign: "center", marginBottom: 12 }}>{T.at(name)}</div>}
        {collecting && stampsOf(card, need, idx)}
        {collecting && card.state === "progress" && (
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 15, fontWeight: 500, color: c.text, fontVariantNumeric: "tabular-nums" }}>{T.count(card.filled, need)}</div>
            <div style={{ fontSize: 13, color: c.textSub, marginTop: 4, lineHeight: 1.5 }}>{T.left(card.left, pct)}</div>
          </div>
        )}
        {collecting && card.state === "full" && (
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 15, fontWeight: 500, color: c.text }}>{T.fullTitle}</div>
            <div style={{ fontSize: 13, color: c.textSub, marginTop: 4, lineHeight: 1.5 }}>{T.fullWait(pct, name)}</div>
          </div>
        )}
        {collecting && card.state === "code" && (
          <div style={{ fontSize: 15, fontWeight: 500, color: c.text, textAlign: "center" }}>{T.fullTitle}</div>
        )}
        {codes.length > 0 && (
          <div style={{ textAlign: "center", marginTop: collecting && card.state !== "code" ? 16 : 4 }}>
            {collecting && card.state !== "code" && <div style={label}>{T.openLabel}</div>}
            {codes.map((cd, j) => codeBlock(cd, `${idx}-${j}`, name, pct))}
            {hasCode && <div style={{ fontSize: 12, color: c.textMuted, marginTop: 10, lineHeight: 1.5 }}>{T.codeHow}</div>}
          </div>
        )}
      </div>
    );
  };

  const goSalon = () => { if (salon?.slug) navigate(`/${salon.slug}`); };
  const message = (icon, title, text, extra) => (
    <div style={{ textAlign: "center", paddingTop: 12 }}>
      <div style={{ marginBottom: 16 }}><NavIcon name={icon} size={40} color={accentText} /></div>
      <h1 style={{ fontFamily: DISPLAY, fontSize: 26, fontWeight: 300, lineHeight: 1.25, margin: "0 0 10px", color: c.text }}>{title}</h1>
      <p style={{ fontSize: 14, color: c.textSub, lineHeight: 1.55, margin: "0 auto 24px", maxWidth: 340 }}>{text}</p>
      {extra}
    </div>
  );

  return (
    <Layout accent={accent} rawAccent={rawAccent} textAccent={accentText} appRing>
      <div data-loyalty-page={view} style={{ minHeight: "100dvh", background: c.bg, color: c.text, fontFamily: BODY, display: "flex", justifyContent: "center", padding: "32px 20px 44px", boxSizing: "border-box" }}>
        <div style={{ width: "100%", maxWidth: 440 }}>
          {view === "loading" && <div style={{ textAlign: "center", color: c.textLabel, paddingTop: 80 }}>{T.loading}</div>}

          {view === "ok" && info && (
            <div className="fade-up">
              {header}
              <div style={{ textAlign: "center", marginBottom: 22 }}>
                <div style={label}>{T.kicker}</div>
                <h1 style={{ fontFamily: DISPLAY, fontSize: 30, fontWeight: 300, lineHeight: 1.2, margin: "6px 0 8px", color: c.text }}>{T.title}</h1>
                <p style={{ fontSize: 14, color: c.textSub, lineHeight: 1.55, margin: 0 }}>
                  {T.rule(info.need, info.pct)}{info.per_staff ? ` ${T.perStaff}` : ""}
                </p>
              </div>
              {Array.isArray(info.cards) && info.cards.length > 0
                ? info.cards.map(renderCard)
                : <div style={{ ...cardBox, textAlign: "center", fontSize: 13, color: c.textSub, lineHeight: 1.55 }}>{T.none}</div>}
              {salon?.slug && (
                <button type="button" className="btn-primary" data-card-book onClick={goSalon} style={{ width: "100%", marginTop: 8 }}>{T.book}</button>
              )}
              <p style={{ fontSize: 12, color: c.textMuted, textAlign: "center", lineHeight: 1.5, margin: "16px auto 0", maxWidth: 340 }}>{T.keep}</p>
            </div>
          )}

          {view === "off" && (
            <div className="fade-up">
              {header}
              {message("tag", T.offTitle, T.offText, salon?.slug && (
                <button type="button" className="btn-primary" onClick={goSalon} style={{ width: "100%" }}>{T.toSalon(salon.name || "")}</button>
              ))}
            </div>
          )}

          {view === "invalid" && <div className="fade-up">{message("link", T.badTitle, T.badText, null)}</div>}

          {view === "error" && (
            <div className="fade-up">
              {message("tag", T.errTitle, T.errText, (
                <button type="button" className="btn-ghost" onClick={load} style={{ padding: "11px 22px" }}>{T.retry}</button>
              ))}
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
