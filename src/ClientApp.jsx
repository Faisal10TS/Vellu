// NOTE: the PWA install prompt (src/InstallAppPrompt.jsx) is deliberately
// NOT shown on the customer-facing salon page anymore — clients just use the
// link; the installable app is for salon owners (see OwnerApp).
import { useState, useEffect, useLayoutEffect, useRef, useMemo, useId } from "react";
import { createPortal } from "react-dom";
import { sameCssValue } from "./appFonts.js";
import { supabase } from "./supabase.js";
import { salonJsonLd, jsonLdText } from "./salonSchema.js";
import { igHandle } from "./instagram.js";
import { chipRows, servicesForFilter } from "./categoryGroups.js";
import { cropImgStyle, cropThumbSize, isCropped } from "./photoCrop.js";
import {
  useTheme, useSEO, useToast, ToastContainer, useConfirm, ConfirmModal, useFocusTrap,
  compressImage, ACCENT,
  getGoogleCalUrl, getWhatsAppUrl, getWhatsAppClientBookedMsg, getWhatsAppReminderMsg,
  getToday as deviceNow, fmt, parseDate, getDays, salonNow, tzFor, localToUtc, fetchAllRows,
  genTimes, DAY_NL, DAY_EN, DAY_ES, DAY_FULL_NL, DAY_FULL_EN, DAY_FULL_ES, MON_NL, MON_EN, MON_ES,
  DEFAULT_HOURS, T, Layout, NavIcon, ServiceIcon, serviceIconKeyOf, PTitle, SL, ThemeToggle, LangToggle, Header,
  getPageFont, ensurePageFontLoaded, curSym, fmtPrice, variantFromPrice, Linkify, readableAccent, onAccentInk, accentTextOn, blockAppliesOn, EmailTypoHint,
  setFormatRegion, fmtTime, fmtTimesIn, dateLocale, fmtNumDate,
  selRing,
} from "./shared.jsx";

// Zoekterm voor de kaart, "Open in Maps" en de route na het boeken
// (14-10-2026). Het land komt erachter als het er nog niet in staat: Bee Bare
// Aesthetics op Curaçao vulde alleen "Willemstad" in en Google toonde
// Willemstad in Noord-Brabant. NFKC maakt opmaakletters (𝐊𝐚𝐲𝐚, geplakt uit een
// Instagram-bio) weer gewone letters, anders vindt Google het adres niet. Een
// stad die al in het adres staat niet nog eens: "Amsterdam, Amsterdam" laat
// Google uitzoomen naar de hele stad. Land herkennen op hele woorden, zodat
// "Kaya Sabana" niet als Saba telt.
const MAPS_COUNTRY = {
  NL: { name: "Netherlands", seen: ["nederland", "netherlands"] },
  BQ: { name: "Caribbean Netherlands", seen: ["bonaire", "saba", "sint eustatius", "st. eustatius", "statia", "caribbean netherlands", "caribisch nederland"] },
  CW: { name: "Curaçao", seen: ["curacao", "korsou"] },
  AW: { name: "Aruba", seen: ["aruba"] },
  SX: { name: "Sint Maarten", seen: ["sint maarten", "st. maarten", "st maarten"] },
  US: { name: "United States", seen: ["united states", "usa", "united states of america"] },
};
const foldMapsText = (s) => String(s || "").normalize("NFKC").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const hasMapsWord = (text, word) => {
  const w = foldMapsText(word).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${w}($|[^a-z0-9])`).test(foldMapsText(text));
};
function mapsQueryOf(address, city, countryCode) {
  const cc = String(countryCode || "").trim().toUpperCase();
  const addr = String(address || "").normalize("NFKC").replace(/\s+/g, " ").trim();
  let town = String(city || "").normalize("NFKC").replace(/\s+/g, " ").trim();
  // "Nederland" is het invulsel als er geen stad is (aanmelden en het laden van
  // de boekingspagina doen city || "Nederland"). Bij een salon buiten Nederland
  // is dat geen plaats: weglaten, anders zoekt Google "…, Nederland, Curaçao".
  if (cc && cc !== "NL" && ["nederland", "netherlands", "the netherlands", "holland"].includes(foldMapsText(town))) town = "";
  let q = addr ? (town && !foldMapsText(addr).includes(foldMapsText(town)) ? `${addr}, ${town}` : addr) : town;
  if (!q) return "";
  let country = MAPS_COUNTRY[cc] || null;
  if (!country && /^[A-Z]{2}$/.test(cc)) {
    try {
      const n = new Intl.DisplayNames(["en"], { type: "region" }).of(cc);
      if (n && n !== cc) country = { name: n, seen: [n] };
    } catch { /* oude browser: dan zonder land, zoals vroeger */ }
  }
  if (country && !country.seen.some((w) => hasMapsWord(q, w))) q = `${q}, ${country.name}`;
  return q;
}

// Google-kaart pas na een klik (11-11-2026). De ingesloten kaart deed bij
// het laden ~35 verzoeken naar Google en gaf daarmee het IP-adres en de
// browsergegevens van elke bezoeker door, ook van wie de kaart niet nodig had.
// Nu eerst een rustige plaatshouder met "Kaart tonen"; na één klik laden alle
// kaarten in deze sessie meteen (sessionStorage), zodat een salon met meerdere
// locaties niet om drie klikken vraagt. De link "Open in Maps" ernaast blijft.
const MAPS_OK_KEY = "vellu_maps_ok";
function ClickToMap({ query, title, height, lang, c, theme }) {
  const [on, setOn] = useState(() => { try { return sessionStorage.getItem(MAPS_OK_KEY) === "1"; } catch { return false; } });
  useEffect(() => {
    if (on) return;
    const onOk = () => setOn(true);
    window.addEventListener("vellu-maps-ok", onOk);
    return () => window.removeEventListener("vellu-maps-ok", onOk);
  }, [on]);
  const L = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  if (on) {
    return (
      <iframe
        title={title}
        src={`https://maps.google.com/maps?q=${encodeURIComponent(query)}&t=m&z=16&hl=${lang}&output=embed`}
        width="100%"
        height={height}
        style={{ border: 0, display: "block", filter: theme === "dark" ? "grayscale(0.15) contrast(1.05)" : "none" }}
        referrerPolicy="no-referrer-when-downgrade"
      />
    );
  }
  const show = () => {
    try { sessionStorage.setItem(MAPS_OK_KEY, "1"); } catch { /* privémodus: alleen deze kaart */ }
    setOn(true);
    window.dispatchEvent(new Event("vellu-maps-ok"));
  };
  return (
    <div data-map-placeholder style={{ height, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, padding: "0 16px", textAlign: "center",
      background: `repeating-linear-gradient(45deg, ${c.inputBg} 0 12px, ${c.bgCard} 12px 24px)` }}>
      <span style={{ width: 40, height: 40, borderRadius: "50%", background: c.bg, border: `1px solid ${c.border}`, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
        <NavIcon name="mappin" size={18} color={c.text} />
      </span>
      <button type="button" data-map-show onClick={show} className="btn-ghost"
        style={{ width: "auto", padding: "10px 18px", fontSize: 12, background: c.bg }}>
        {L("Kaart tonen", "Show map", "Mostrar mapa")}
      </button>
      <span style={{ fontSize: 10.5, color: c.textMuted, lineHeight: 1.4 }}>
        {/* Er is geen cookiebanner meer; de bezoeker hoort het hier, vóór de klik. */}
        {L("Laadt Google Maps; Google kan cookies plaatsen", "Loads Google Maps; Google may set cookies", "Carga Google Maps; Google puede usar cookies")}
      </span>
    </div>
  );
}

// Kleine versie van een salonfoto voor een klein vak (Faisal 11-11: "1–3").
// Dienstfoto's van ~1050x1400 (90-200 KB) stonden op 42-62 px: Beauty By Eydy
// laadde op de telefoon 2,3 MB aan beelden vóór je scrolde. Supabase maakt de
// kleine versie (image transformations, WebP; Pro: 100 originelen per maand
// gratis, daarna $5 per 1.000, docs 11-11-2026). Altijd een vak met
// resize=contain: de hele foto past erin, de verhouding blijft gelijk en
// object-position met het focuspunt werkt nog. NIET alleen width= — dan gaf
// Supabase (getest 11-11) 160x1400 terug, een smalle strook uit het midden, en
// zag elke dienstfoto en elk logo er ingezoomd uit.
// Alleen onze eigen publieke opslag; demo-foto's en andere adressen blijven.
// Waarschuwing vóór het akkoord: no-show-vergoeding, en (03-12-2026) ook bij
// late annulering als de salon dat aanzet. late_cancel_fee_pct is alleen > 0
// met een annuleertermijn (public_salons beslist), en is hetzelfde percentage.
const feeWarningText = (salon, lang) => {
  const pct = salon.no_show_fee_pct;
  const hours = Number(salon.cancel_deadline_hours) || 0;
  if (salon.late_cancel_fee_pct > 0 && hours > 0) {
    return lang === "nl" ? `Niet verschijnen, of minder dan ${hours} uur van tevoren afzeggen: ${pct}% van het afspraakbedrag wordt in rekening gebracht.`
      : lang === "es" ? `Si no acudes, o cancelas con menos de ${hours} horas de antelación: se cobra el ${pct}% del importe de la cita.`
      : `No-show, or cancelling less than ${hours} hours before: ${pct}% of the appointment price will be charged.`;
  }
  return lang === "nl" ? `Niet verschijnen zonder afmelding: ${pct}% van het afspraakbedrag wordt in rekening gebracht.`
    : lang === "es" ? `Si no acudes sin cancelar: se cobra el ${pct}% del importe de la cita.`
    : `No-show without cancelling: ${pct}% of the appointment price will be charged.`;
};
const SB_OBJECT = "/storage/v1/object/public/";
function thumbOf(url, width, height = width) {
  if (typeof url !== "string" || !/^https:\/\/[a-z0-9]+\.supabase\.co\//.test(url) || !url.includes(SB_OBJECT)) return url;
  if (/\.(gif|svg)(\?|$)/i.test(url)) return url;
  const [base, query] = url.split("?");
  return `${base.replace(SB_OBJECT, "/storage/v1/render/image/public/")}?width=${width}&height=${height}&resize=contain&quality=75${query ? `&${query}` : ""}`;
}
// Laadt de kleine versie niet (transformaties uit, storing), dan één keer het
// origineel; pas als dat ook faalt de eigen foutafhandeling van het beeld.
const thumbFallback = (orig, then) => (e) => {
  const img = e.currentTarget;
  if (orig && img.dataset.origTried !== "1" && (img.getAttribute("src") !== orig || img.hasAttribute("srcset"))) {
    img.dataset.origTried = "1";
    img.removeAttribute("srcset");
    img.src = orig;
    return;
  }
  if (then) then(e);
};
// Omslagfoto: op de telefoon een kleinere versie (390 px breed, ook bij 3x
// scherm genoeg aan 1242), op de computer het origineel. Een hoog vak, zodat
// ook een staande foto de volle breedte krijgt (de w-waarde moet kloppen).
// src blijft het origineel, dus de verhouding- en randkleurmeting kijken naar
// hetzelfde.
const coverSrcSet = (url) => {
  const small = thumbOf(url, 828, 2484);
  return small === url ? undefined : `${small} 828w, ${thumbOf(url, 1242, 2500)} 1242w, ${url} 1600w`;
};

// Teamfoto met vangnet (Faisal 15-09, Beauty By Eydy): een avatar_url die
// naar een verdwenen bestand wijst liet de browser een kapot plaatje met de
// alt-tekst ernaast tekenen. Laadt de foto niet, dan komt hier hetzelfde
// persoon-icoon als bij een teamlid zonder foto — nooit het kapotte plaatje.
function TeamPhoto({ src, name, accent }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [src]);
  if (src && !broken) {
    return <img src={thumbOf(src, 320)} className="profile-team-photo" alt={name || ""} loading="lazy" onError={thumbFallback(src, () => setBroken(true))} />;
  }
  return (
    <div className="profile-team-photo profile-team-photo-placeholder" aria-hidden="true">
      <NavIcon name="user" size={28} color={accent} />
    </div>
  );
}

// Bio op de teamkaart: drie regels, en alleen als de tekst daar echt niet in
// past een "Lees meer" (Faisal 15-09: "ik kan de hele tekst nergens lezen").
// Gemeten via scrollHeight — een vaste tekenlimiet klopt op geen enkele
// breedte. De kaarten blijven even hoog; de hele tekst opent in een venster.
function ClampedBio({ text, moreLabel, onMore }) {
  const ref = useRef(null);
  const [clamped, setClamped] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setClamped(el.scrollHeight > el.clientHeight + 1);
    check();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text]);
  return (
    <>
      <div ref={ref} className="profile-team-bio" onClick={clamped ? onMore : undefined} style={clamped ? { cursor: "pointer" } : undefined}>{text}</div>
      {clamped && <button type="button" className="profile-team-more" data-team-more onClick={onMore}>{moreLabel}</button>}
    </>
  );
}

// Chipstrook (categorieën) met pijlen die alléén verschijnen als de chips
// niet op één rij passen (Faisal 16-09: "die knoppen zijn daar niet nodig").
// Meet scrollWidth tegen clientWidth (ResizeObserver + MutationObserver voor
// taalwissel/andere chips); de pijl die niet verder kan wordt gedimd. Vegen
// en trackpad blijven altijd werken, de pijlen zijn alleen een extra.
function ChipScroller({ children, className, size = 28, step = 220, gap = 7, paddingBottom = 14, style, lang, c, ...rest }) {
  const ref = useRef(null);
  const [st, setSt] = useState({ overflow: false, atStart: true, atEnd: true });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const meet = () => {
      const overflow = el.scrollWidth > el.clientWidth + 1;
      const atStart = el.scrollLeft <= 1;
      const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
      setSt(s => (s.overflow === overflow && s.atStart === atStart && s.atEnd === atEnd) ? s : { overflow, atStart, atEnd });
    };
    meet();
    el.addEventListener("scroll", meet, { passive: true });
    window.addEventListener("resize", meet);
    let ro = null, mo = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(meet);
      const observeAll = () => { ro.disconnect(); ro.observe(el); for (const ch of el.children) ro.observe(ch); };
      observeAll();
      if (typeof MutationObserver !== "undefined") {
        mo = new MutationObserver(() => { observeAll(); meet(); });
        mo.observe(el, { childList: true, subtree: true, characterData: true });
      }
    }
    return () => { el.removeEventListener("scroll", meet); window.removeEventListener("resize", meet); ro && ro.disconnect(); mo && mo.disconnect(); };
  }, []);
  const pijl = (dir) => {
    const uit = dir < 0 ? st.atStart : st.atEnd;
    const label = dir < 0 ? (lang === "nl" ? "Vorige" : lang === "es" ? "Anterior" : "Previous") : (lang === "nl" ? "Volgende" : lang === "es" ? "Siguiente" : "Next");
    // marginBottom = paddingBottom van de strook (09-12): de rij centreert op
    // chips + lege ruimte eronder, waardoor de pijlen de helft daarvan lager
    // stonden dan de chips (Eydy: 7px). Met dezelfde marge eronder valt het
    // midden van de pijl precies op het midden van de chips.
    return (
      <button type="button" data-chip-arrow={dir < 0 ? "left" : "right"} aria-label={label} disabled={uit}
        onClick={() => ref.current?.scrollBy({ left: dir * step, behavior: "smooth" })}
        style={{ width: size, height: size, borderRadius: "50%", background: c.bgCard, border: `1px solid ${c.border}`, color: c.textSub, cursor: uit ? "default" : "pointer", opacity: uit ? 0.35 : 1, transition: "opacity 0.2s", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, padding: 0, marginBottom: paddingBottom }}>
        <svg width={size < 28 ? 10 : 12} height={size < 28 ? 10 : 12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><polyline points={dir < 0 ? "15 18 9 12 15 6" : "9 18 15 12 9 6"} /></svg>
      </button>
    );
  };
  return (
    <div className={className} data-chip-scroller={st.overflow ? "overflow" : "fits"} style={{ display: "flex", alignItems: "center", gap: size < 28 ? 6 : 8, ...style }} {...rest}>
      {st.overflow && pijl(-1)}
      {/* contain:paint — zonder harde paint-clip schoof een chip visueel
          ónder het pijltje door (TTNB-screenshot 31-08). */}
      <div ref={ref} style={{ display: "flex", gap, overflowX: "auto", paddingBottom, flex: 1, minWidth: 0, scrollbarWidth: "none", msOverflowStyle: "none", contain: "paint" }}>
        {children}
      </div>
      {st.overflow && pijl(1)}
    </div>
  );
}

// Maandsprong boven de datumstrip. Een salon die zes maanden vooruit laat
// boeken heeft ~180 dagchips; zonder deze balk moet een klant daar helemaal
// doorheen vegen om bij februari te komen. Verschijnt alleen als het
// boekingsvenster meer dan één maand beslaat — bij twee weken vooruit zou
// hij alleen maar in de weg zitten.
function MonthJumpBar({ months, activeKey, onPick, c, accent }) {
  if (!months || months.length < 2) return null;
  const ink = accentTextOn(accent, c.bg);
  return (
    <div style={{ display: "flex", gap: 6, overflowX: "auto", marginBottom: 10, scrollbarWidth: "none", msOverflowStyle: "none" }}>
      {months.map(m => {
        const on = m.key === activeKey;
        return (
          <button key={m.key} type="button" onClick={() => onPick(m.key)}
            aria-current={on ? "true" : undefined}
            style={{
              flexShrink: 0, padding: "5px 12px", borderRadius: 8, cursor: "pointer",
              fontSize: 10.5, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase",
              background: on ? `${accent}18` : "transparent",
              border: `1px solid ${on ? accent : c.border}`,
              color: on ? ink : c.textLabel,
              transition: "all 0.15s", whiteSpace: "nowrap",
            }}>
            {m.label}
          </button>
        );
      })}
    </div>
  );
}

// Reviews per medewerker (02-12-2026). public_reviews.staff is [{id, rating}],
// of null bij een anonieme review, als de salon het uit heeft gezet of als er
// niemand aan de afspraak hing. Sterren van één teamlid, of null.
const staffRatingOf = (review, staffId) => {
  if (!Array.isArray(review?.staff)) return null;
  const n = Number(review.staff.find(p => p && p.id === staffId)?.rating);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
};
// Gemiddelde per teamlid pas vanaf 3 reviews: één of twee zeggen weinig en
// wijzen al snel naar één klant.
const STAFF_RATING_MIN = 3;

// Eén rij sterren als echte radiogroep (toetsenbord + schermlezer): pijltjes
// verschuiven de keuze, Home/End springen naar 1/5, Spatie/Enter kiest.
// Inline SVG i.p.v. het sterteken, dat iOS als emoji kan tekenen. Een eigen
// component (02-12-2026) zodat elke medewerker op het formulier haar eigen
// hover- en focusstaat heeft; het label via aria-labelledby.
function StarPicker({ value, onChange, label, lang, accent, c, size = 26 }) {
  const labelId = useId();
  const [hover, setHover] = useState(0);
  const refs = useRef([]);
  return (
    <>
      <span id={labelId} hidden>{label}</span>
      <div role="radiogroup" aria-labelledby={labelId} style={{ display: "flex", gap: 2, flexShrink: 0 }}>
        {[1,2,3,4,5].map(s => {
          const on = s <= (hover || value);
          const pick = (n) => { onChange(n); refs.current[n - 1]?.focus(); };
          return (
            <button key={s} type="button" role="radio" aria-checked={value === s}
              aria-label={lang === "nl" ? `${s} ${s === 1 ? "ster" : "sterren"}` : lang === "es" ? `${s} ${s === 1 ? "estrella" : "estrellas"}` : `${s} ${s === 1 ? "star" : "stars"}`}
              tabIndex={(value || 1) === s ? 0 : -1}
              ref={el => { refs.current[s - 1] = el; }}
              onClick={() => onChange(s)}
              onKeyDown={e => {
                if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); pick(Math.min(5, s + 1)); }
                else if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); pick(Math.max(1, s - 1)); }
                else if (e.key === "Home") { e.preventDefault(); pick(1); }
                else if (e.key === "End") { e.preventDefault(); pick(5); }
              }}
              onMouseEnter={() => setHover(s)} onMouseLeave={() => setHover(0)}
              style={{ background: "none", border: "none", padding: 4, margin: 0, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", minWidth: size + 10, minHeight: size + 10, transition: "transform 0.15s", transform: on ? "scale(1.1)" : "none" }}>
              <svg width={size} height={size} viewBox="0 0 20 20" fill={on ? accent : c.textMuted} aria-hidden="true">
                <path d="M10 1l2.39 4.84 5.34.78-3.87 3.77.91 5.32L10 13.28l-4.77 2.43.91-5.32L2.27 6.62l5.34-.78L10 1z" />
              </svg>
            </button>
          );
        })}
      </div>
    </>
  );
}

// Een review kan alleen worden opgeslagen met de token uit de
// uitnodigingsmail: die token is het enige bewijs dat deze bezoeker écht de
// klant van een afgeronde afspraak is. De oude directe insert op `reviews`
// kon per definitie nooit slagen (de policy eist een e-mailadres met een
// afgeronde afspraak, en dat adres had de client hier niet), dus loopt alles
// nu via de RPC submit_review, die het adres zelf uit de token haalt.
//
// Zonder token (de knop "Schrijf een review" op de pagina zelf) is dit geen
// dood formulier meer: de bezoeker vult het adres in waarmee ze geboekt heeft
// en request-review-link stuurt haar de persoonlijke link — dezelfde token-flow,
// dus een review blijft het bewijs van een echt bezoek. Het antwoord van die
// functie is bewust altijd hetzelfde (wel/niet klant is niet af te leiden).
function ReviewForm({ token, lang, t, accent, salonSlug }) {
  const { colors: c } = useTheme();
  const ink = accentTextOn(accent, c.bg);
  const [rating, setRating] = useState(0);
  // Sterren per medewerker bij een afspraak met 2+ teamleden: { [staff_id]: 1..5 }.
  const [staffRatings, setStaffRatings] = useState({});
  const [comment, setComment] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const [reqEmail, setReqEmail] = useState("");
  const [reqState, setReqState] = useState("idle"); // idle | sending | sent | error
  // Antwoord van review_token_info: null = nog aan het laden, "fallback" = geen
  // (bruikbaar) antwoord, anders { status, staff }.
  const [info, setInfo] = useState(null);

  const requestLink = async () => {
    const email = reqEmail.trim();
    if (reqState === "sending" || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return;
    setReqState("sending");
    try {
      const { error } = await supabase.functions.invoke("request-review-link", { body: { salon_slug: salonSlug, email, lang } });
      if (error) throw error;
      setReqState("sent");
    } catch (e) {
      console.error("Review link request error:", e);
      setReqState("error");
    }
  };

  // "?review=true" was de oude linkvorm zonder token — die mails staan nog in
  // ieders inbox. Zo'n link kan niets meer opslaan, dus tonen we geen
  // formulier dat toch zou falen maar één nette uitleg.
  const staleLink = token === "true";
  const canSubmit = !!token && !staleLink;
  // Sinds 03-12-2026 hoort een review bij de hele bezoekdag: had de klant op
  // één dag twee afspraken (en dus misschien twee links), dan is ook de tweede
  // link gebruikt zodra ze via de eerste een review schreef. "Via deze link"
  // klopte dan niet meer.
  const usedText = lang === "nl"
    ? "Je hebt voor dit bezoek al een review achtergelaten. Bedankt!"
    : lang === "es"
      ? "Ya has dejado una reseña de esta visita. ¡Gracias!"
      : "You've already left a review for this visit. Thank you!";

  // Vooraf vragen of de link nog werkt en wie de klant hielp (02-12-2026), zodat
  // een gebruikte of verlopen link meteen uitleg krijgt i.p.v. pas na het
  // invullen. Hooguit 3 seconden wachten: geen of een onbekend antwoord (ook als
  // de functie er nog niet is) = het gewone formulier met één rij sterren.
  useEffect(() => {
    if (!canSubmit) return;
    let off = false;
    let timer;
    setInfo(null);
    const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(null), 3000); });
    Promise.race([supabase.rpc("review_token_info", { p_token: token }), timeout])
      .then(res => {
        if (off) return;
        const d = res && !res.error ? res.data : null;
        if (d && (d.status === "used" || d.status === "expired" || d.status === "invalid")) setInfo({ status: d.status, staff: [] });
        else if (d && d.status === "ok" && Array.isArray(d.staff)) setInfo({ status: "ok", staff: d.staff.filter(s => s && typeof s.id === "string" && typeof s.name === "string" && s.name.trim()) });
        else setInfo("fallback");
      })
      .catch(() => { if (!off) setInfo("fallback"); })
      .finally(() => clearTimeout(timer));
    return () => { off = true; clearTimeout(timer); };
  }, [token, canSubmit]);

  const tokenStaff = info && info !== "fallback" && info.status === "ok" ? info.staff : [];
  // 2+ medewerkers: een rij sterren per persoon; het salongetal is het
  // afgeronde gemiddelde (de server rekent het zelf ook zo uit).
  const multiStaff = tokenStaff.length >= 2 ? tokenStaff : null;
  const multiDone = !!multiStaff && multiStaff.every(s => staffRatings[s.id] >= 1);
  const overallRating = multiStaff
    ? (multiDone ? Math.round(multiStaff.reduce((sum, s) => sum + staffRatings[s.id], 0) / multiStaff.length) : 0)
    : rating;
  const ready = overallRating > 0;

  const submit = async () => {
    if (!ready || submitting || !canSubmit) return;
    setSubmitting(true);
    setReviewError("");
    try {
      const { error } = await supabase.rpc("submit_review", {
        p_token: token,
        p_rating: overallRating,
        p_comment: comment.trim() || null,
        p_anonymous: anonymous,
        ...(multiStaff ? { p_staff_ratings: Object.fromEntries(multiStaff.map(s => [s.id, staffRatings[s.id]])) } : {}),
      });
      if (error) {
        // De RPC weigert met een exception waarvan de tekst de code bevat
        // (invalid_token / token_used / token_expired). Elke code krijgt zijn
        // eigen uitleg, want "probeer opnieuw" is bij een verlopen of al
        // gebruikte link precies het verkeerde advies.
        const code = (error.message || "").toLowerCase();
        if (code.includes("token_used")) {
          setReviewError(usedText);
        } else if (code.includes("token_expired")) {
          setReviewError(lang === "nl"
            ? "Deze reviewlink is verlopen. Vraag de salon gerust om een nieuwe uitnodiging."
            : lang === "es"
              ? "Este enlace para dejar una reseña ha caducado. Pide al salón una nueva invitación."
              : "This review link has expired. Ask the salon for a new invitation.");
        } else if (code.includes("invalid_token")) {
          setReviewError(lang === "nl"
            ? "Deze reviewlink werkt niet. Open de link uit je e-mail nog een keer."
            : lang === "es"
              ? "Este enlace de reseña no funciona. Abre de nuevo el enlace de tu correo."
              : "This review link doesn't work. Please open the link from your email again.");
        } else {
          setReviewError(t.reviewSaveFailed);
        }
      } else {
        setSubmitted(true);
      }
    } catch (e) {
      console.error("Review submit error:", e);
      setReviewError(t.somethingWrong);
    } finally {
      setSubmitting(false);
    }
  };

  // Zonder bruikbare token geen sterren: dan is er niets om op te slaan. Een
  // verouderde link krijgt uitleg; zonder link vragen we om het boekingsadres
  // en sturen we de persoonlijke reviewlink toe (zie requestLink).
  const noteCard = { background: c.bgCard, border: "1px solid " + c.border, borderRadius: 20, padding: 16, textAlign: "center", fontSize: 12.5, color: c.textSub, lineHeight: 1.5 };
  // Link opvragen: zonder token, en sinds 02-12-2026 ook na een verlopen of
  // onbekende link (request-review-link geeft een verlopen token opnieuw uit).
  const renderRequestLink = () => reqState === "sent" ? (
    <div style={{ color: c.text }}>
      <div style={{ marginBottom: 8, display: "flex", justifyContent: "center" }}><NavIcon name="mail" size={22} color={ink} /></div>
      {t.reviewRequestSent}
    </div>
  ) : (
    <>
      <div style={{ marginBottom: 12 }}>{t.reviewRequestIntro}</div>
      <input className="input-field" type="email" inputMode="email" autoComplete="email" placeholder={t.reviewRequestEmail}
        value={reqEmail} onChange={e => { setReqEmail(e.target.value); if (reqState === "error") setReqState("idle"); }}
        onKeyDown={e => { if (e.key === "Enter") requestLink(); }}
        style={{ width: "100%", marginBottom: 8, fontSize: 13, textAlign: "center" }} />
      {reqState === "error" && <div style={{ fontSize: 11, color: "#f87171", marginBottom: 8 }}>{t.reviewRequestFailed}</div>}
      <button className="btn-ghost" onClick={requestLink} disabled={reqState === "sending" || !reqEmail.trim()}
        style={{ width: "100%", color: reqEmail.trim() ? ink : undefined, borderColor: reqEmail.trim() ? `${accent}44` : undefined, opacity: reqState === "sending" ? 0.5 : 1 }}>
        {reqState === "sending" ? "..." : t.reviewRequestSend}
      </button>
    </>
  );
  if (!canSubmit) {
    return (
      <div style={noteCard}>
        {staleLink ? (
          lang === "nl"
            ? "Deze reviewlink is verouderd en werkt niet meer. Je krijgt na je volgende bezoek een nieuwe uitnodiging per e-mail."
            : lang === "es"
              ? "Este enlace de reseña es antiguo y ya no funciona. Después de tu próxima visita recibirás una nueva invitación por correo."
              : "This review link is out of date and no longer works. You'll get a new invitation by email after your next visit."
        ) : renderRequestLink()}
      </div>
    );
  }

  if (submitted) {
    return (
      <div style={{ textAlign: "center", padding: "16px 0" }}>
        <div style={{ fontSize: 13, color: "#86efac" }}>{t.reviewSubmitted}</div>
      </div>
    );
  }

  // Nog geen antwoord van review_token_info: geen sterren die straks
  // verspringen naar rijen per medewerker.
  if (info === null) {
    return (
      <div style={{ ...noteCard, color: c.textMuted }} role="status">
        {lang === "nl" ? "Even laden…" : lang === "es" ? "Cargando…" : "Loading…"}
      </div>
    );
  }
  if (info !== "fallback" && info.status === "used") {
    return <div style={{ ...noteCard, color: c.text }}>{usedText}</div>;
  }
  if (info !== "fallback" && (info.status === "expired" || info.status === "invalid")) {
    return (
      <div style={noteCard}>
        <div style={{ color: c.text, fontWeight: 500, marginBottom: 8 }}>
          {info.status === "expired"
            ? (lang === "nl" ? "Deze reviewlink is verlopen." : lang === "es" ? "Este enlace de reseña ha caducado." : "This review link has expired.")
            : (lang === "nl" ? "Deze reviewlink werkt niet." : lang === "es" ? "Este enlace de reseña no funciona." : "This review link doesn't work.")}
        </div>
        {renderRequestLink()}
      </div>
    );
  }

  return (
    <div style={{ background: c.bgCard, border: "1px solid " + c.border, borderRadius: 20, padding: 16, textAlign: "left" }}>
      <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel, marginBottom: 10 }}>{t.writeReview}</div>
      {multiStaff ? (
        // Eén rij per medewerker: naam links, sterren rechts; op een smal
        // scherm schuiven de sterren onder de naam.
        <div style={{ marginBottom: 12 }}>
          {multiStaff.map(s => (
            <div key={s.id} data-review-staff-row style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", columnGap: 8, marginBottom: 2 }}>
              <span style={{ fontSize: 13, fontWeight: 500, color: c.text, flex: "1 1 72px", minWidth: 0, overflowWrap: "anywhere" }}>{s.name}</span>
              <StarPicker value={staffRatings[s.id] || 0} onChange={n => setStaffRatings(r => ({ ...r, [s.id]: n }))}
                label={lang === "nl" ? `Beoordeling voor ${s.name}` : lang === "es" ? `Valoración para ${s.name}` : `Rating for ${s.name}`}
                lang={lang} accent={accent} c={c} size={22} />
            </div>
          ))}
        </div>
      ) : (
        <>
          {tokenStaff.length === 1 && (
            <div style={{ fontSize: 13, color: c.text, marginBottom: 4 }}>
              {lang === "nl" ? `Je afspraak bij ${tokenStaff[0].name}` : lang === "es" ? `Tu cita con ${tokenStaff[0].name}` : `Your appointment with ${tokenStaff[0].name}`}
            </div>
          )}
          <div style={{ marginBottom: 12 }}>
            <StarPicker value={rating} onChange={setRating}
              label={lang === "nl" ? "Beoordeling" : lang === "es" ? "Valoración" : "Rating"}
              lang={lang} accent={accent} c={c} />
          </div>
        </>
      )}
      <textarea className="input-field" placeholder={t.reviewComment} value={comment} maxLength={1000} onChange={e => setComment(e.target.value.slice(0, 1000))}
        style={{ minHeight: 70, resize: "vertical", marginBottom: 10, fontSize: 12 }} />
      {/* Anoniem: de review blijft aan de afspraak hangen (bewijs van bezoek).
          De naam staat dan niet op de pagina en niet in de medewerkers-app, en
          op de pagina hangt de review aan geen medewerker. De salon heeft de
          rij zelf wel, dus "niet bij de salon" klopte niet (02-12-2026). */}
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: c.textSub, marginBottom: 12, cursor: "pointer", lineHeight: 1.3 }}>
        <input type="checkbox" checked={anonymous} onChange={e => setAnonymous(e.target.checked)} style={{ accentColor: accent, width: 15, height: 15, margin: 0, flexShrink: 0 }} />
        {t.reviewAnonymous}
      </label>
      {reviewError && <div style={{ fontSize: 11, color: "#f87171", marginBottom: 8, textAlign: "center" }}>{reviewError}</div>}
      {multiStaff && !multiDone && (
        <div style={{ fontSize: 11, color: c.textMuted, marginBottom: 8, textAlign: "center" }}>
          {lang === "nl" ? "Geef iedereen sterren" : lang === "es" ? "Valora a todos" : "Rate everyone"}
        </div>
      )}
      <button className="btn-ghost" style={{ width: "100%", color: ready ? ink : undefined, borderColor: ready ? `${accent}44` : undefined, opacity: submitting ? 0.5 : 1 }}
        onClick={submit} disabled={!ready || submitting}>{submitting ? "..." : t.submitReview}</button>
    </div>
  );
}


// Telefoonnummer op de salonpagina: tikken → kiezen tussen bellen en
// WhatsApp. WhatsApp staat er alleen als de salon een WhatsApp-nummer heeft
// ingevuld; heeft ze alléén dat nummer ingevuld (TTNB, 05-09: het veld
// "Telefoonnummer salon" leeg, WhatsApp gevuld → er stond helemaal niets op
// de pagina), dan is dát het nummer dat je ziet en kun je het ook bellen.
// Zonder WhatsApp-nummer blijft het de simpele tel:-link van vroeger.
// Vooruitbetalen: betaalblok op het scherm na het boeken. Zelfde inhoud als
// het betaalblok in de mail (book-appointment geeft link-met-bedrag, IBAN,
// kenmerk en QR-url terug), zodat de klant meteen kan betalen zonder eerst
// haar mail te openen. De link komt van de salon: alleen http(s) laten we door.
function PrepayBlock({ info, lang, accent, c }) {
  const ink = accentTextOn(accent, c.bg);
  // "Kopieer IBAN": niet elke bank-app leest de SEPA-QR (25-09-2026), dus het
  // IBAN moet met één tik over te nemen zijn. Clipboard kan ontbreken (http,
  // oude webview) — dan blijft het gewoon selecteerbare tekst.
  const [copied, setCopied] = useState(false);
  if (!info) return null;
  const L = (nl, en, es) => lang === "es" ? es : lang === "en" ? en : nl;
  const copyIban = async () => {
    try { await navigator.clipboard.writeText(String(info.iban || "").replace(/\s+/g, "")); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* geen clipboard: tekst blijft selecteerbaar */ }
  };
  const amount = fmtPrice(info.currency || "€", info.amount);
  const safe = (u, httpsOnly) => { try { const x = new URL(String(u || "")); return (x.protocol === "https:" || (!httpsOnly && x.protocol === "http:")) ? x.toString() : ""; } catch { return ""; } };
  const link = safe(info.link, false);
  const qr = safe(info.qr_url, true);
  return (
    <div data-prepay-block="1" style={{ textAlign: "left", background: `${accent}0d`, border: `1px solid ${accent}33`, borderRadius: 16, padding: 16, margin: "0 auto 28px", maxWidth: 400 }}>
      <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: ink, marginBottom: 6 }}>{L("Betalen", "Payment", "Pago")} · {amount}</div>
      <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.55, marginBottom: 14 }}>
        {L("Maak ", "Transfer ", "Transfiere ")}<strong style={{ color: c.text }}>{amount}</strong>{L(" over vóór ", " before ", " antes del ")}<strong style={{ color: c.text }}>{info.due_text}</strong>{L(". Zodra de salon je betaling ziet, is je afspraak definitief en krijg je een bevestiging per e-mail. Niet op tijd betaald? Dan vervalt de reservering vanzelf en komt de tijd weer vrij.", ". As soon as the salon sees your payment, your appointment is final and you receive a confirmation by email. Not paid in time? The reservation expires by itself and the slot is released.", ". En cuanto el salón vea tu pago, tu cita será definitiva y recibirás una confirmación por correo. ¿No pagas a tiempo? La reserva caduca sola y la hora vuelve a quedar libre.")}
      </div>
      {link && <a className="btn-primary" href={link} target="_blank" rel="noopener noreferrer" style={{ display: "block", textAlign: "center", textDecoration: "none", marginBottom: 14 }}>{L("Betaal online", "Pay online", "Pagar en línea")}</a>}
      {qr && (
        <div style={{ textAlign: "center", marginBottom: 10 }}>
          <div style={{ fontSize: 11, color: c.textMuted, marginBottom: 8 }}>{link ? L("Of scan met je bank-app:", "Or scan with your banking app:", "O escanea con tu app bancaria:") : L("Scan met je bank-app:", "Scan with your banking app:", "Escanea con tu app bancaria:")}</div>
          <img src={qr} width={150} height={150} alt="SEPA QR" style={{ display: "block", margin: "0 auto", borderRadius: 8, background: "#fff", padding: 6, boxSizing: "content-box" }} />
          {info.iban && <div data-qr-fallback style={{ fontSize: 11, color: c.textMuted, lineHeight: 1.5, marginTop: 8 }}>{L("Werkt de QR-code niet in je bank-app? Kopieer dan gewoon het IBAN hieronder en maak het bedrag zelf over, met het kenmerk erbij.", "QR code not working in your banking app? Just copy the IBAN below and transfer the amount yourself, adding the reference.", "¿El código QR no funciona en tu app bancaria? Copia el IBAN de abajo y transfiere el importe tú mismo, añadiendo la referencia.")}</div>}
        </div>
      )}
      {info.iban && (
        <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.6, textAlign: "center" }}>
          {!qr && <div style={{ color: c.textMuted, marginBottom: 4 }}>{link ? L("Of maak het bedrag over naar:", "Or transfer the amount to:", "O transfiere el importe a:") : L("Maak het bedrag over naar:", "Transfer the amount to:", "Transfiere el importe a:")}</div>}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontWeight: 600, color: c.text, letterSpacing: "0.04em" }}>{info.iban}</span>
            <button type="button" data-copy-iban onClick={copyIban} style={{ border: `1px solid ${accent}55`, background: copied ? `${accent}1a` : "transparent", color: ink, borderRadius: 8, padding: "3px 8px", fontSize: 11, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{copied ? L("Gekopieerd", "Copied", "Copiado") : L("Kopieer IBAN", "Copy IBAN", "Copiar IBAN")}</button>
          </div>
          {info.iban_holder && <div>{L("t.n.v.", "in the name of", "a nombre de")} {info.iban_holder}</div>}
          {info.reference && <div>{L("o.v.v.", "reference:", "referencia:")} {info.reference}</div>}
        </div>
      )}
    </div>
  );
}

function PhoneContact({ salon, lang, c, compact = false }) {
  const [open, setOpen] = useState(false);
  const phone = (salon.salon_phone || "").trim();
  const wa = (salon.whatsapp_number || "").trim();
  if (!phone && !wa) return null;
  const shown = phone || wa;
  const iconSize = compact ? 13 : 14;
  const rowStyle = compact ? { display: "flex", alignItems: "center", gap: 8, padding: "6px 0", color: c.textSub } : {};
  if (!wa) {
    return (
      <div className={compact ? undefined : "profile-contact-row"} style={rowStyle}>
        <NavIcon name="phone" size={iconSize} color={c.textSub} />
        <a href={`tel:${shown}`} style={{ color: c.textSub, textDecoration: "none" }}>{shown}</a>
      </div>
    );
  }
  const L = (nl, en, es) => lang === "nl" ? nl : lang === "es" ? es : en;
  const pill = { display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 12px", borderRadius: 8, border: `1px solid ${c.inputBorder}`, background: c.bgCard, color: c.text, fontSize: 12, textDecoration: "none", fontWeight: 500 };
  return (
    <div className={compact ? undefined : "profile-contact-row"} style={{ ...rowStyle, flexDirection: "column", alignItems: "stretch", gap: 8 }}>
      <div role="button" tabIndex={0} aria-expanded={open} aria-label={L("Bellen of WhatsApp", "Call or WhatsApp", "Llamar o WhatsApp")}
        onClick={() => setOpen(v => !v)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(v => !v); } }}
        style={{ display: "flex", alignItems: "center", gap: compact ? 8 : 10, cursor: "pointer", color: c.textSub }}>
        <NavIcon name="phone" size={iconSize} color={c.textSub} />
        <span style={{ textDecoration: "underline" }}>{shown}</span>
        <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke={c.textMuted} strokeWidth="2" strokeLinecap="round"
          style={{ transition: "transform 0.2s", transform: open ? "rotate(180deg)" : "none" }}><path d="M5 8l5 5 5-5" /></svg>
      </div>
      {open && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", paddingLeft: compact ? 21 : 24 }}>
          <a href={`tel:${shown}`} style={pill}><NavIcon name="phone" size={12} color="currentColor" /> {L("Bellen", "Call", "Llamar")}</a>
          <a href={getWhatsAppUrl(wa, "", salon.country_code)} target="_blank" rel="noopener noreferrer" style={{ ...pill, color: "#25d366", borderColor: "rgba(37,211,102,0.45)" }}>
            <WhatsAppLogo size={12} /> WhatsApp{wa !== shown ? ` · ${wa}` : ""}
          </a>
        </div>
      )}
    </div>
  );
}

// Circular share button pinned to the top-right of the salon profile hero.
// Uses the native Web Share API when available (opens the OS share sheet
// on mobile — WhatsApp / SMS / Instagram DM etc.) and falls back to a
// small popover with a "copy link" action and a direct WhatsApp share for
// desktop browsers that don't expose navigator.share.
// compact: korte tekst ("Deel") voor naast de Boek-knop op mobiel (15-09).
// Icoonkleur op de (altijd witte) deelknop: het accent zolang het minstens
// 3:1 contrast maakt met wit (WCAG voor grafische elementen), anders donkere
// inkt. Wit accent (Honeysets) en lichtroze (TTNB) gaven een onzichtbaar icoon.
const shareIconColor = (accent) => {
  const hex = /^#[0-9a-f]{6}$/i.test(accent || "") ? accent : "#c9a96e";
  const ch = (i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const L = 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5);
  return (1.05 / (L + 0.05)) >= 3 ? hex : "#262626";
};

function SalonShareButton({ salon, lang, open, setOpen, accent, compact = false }) {
  const [copied, setCopied] = useState(false);
  const url = typeof window !== "undefined"
    ? `${window.location.origin}/${salon.id}`
    : `https://vellu.cc/${salon.id}`;
  const shareText = lang === "nl"
    ? `Boek bij ${salon.name} via Vellu:`
    : lang === "es"
      ? `Reserva en ${salon.name} con Vellu:`
      : `Book at ${salon.name} via Vellu:`;
  // Het popover hangt via een portal aan <body> met position:fixed: binnen de
  // hero (overflow:hidden) werd het op mobiel afgesneden en viel WhatsApp weg.
  // De plek rekenen we uit de knop bij het openen.
  const popRef = useRef(null);
  const [popPos, setPopPos] = useState(null);

  const openNativeOrPopover = async (e) => {
    e.stopPropagation();
    const btn = e.currentTarget;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: salon.name, text: shareText, url });
        return;
      } catch {
        // User dismissed or share failed — fall through to the popover so
        // they still have a way to share.
      }
    }
    try {
      const r = btn.getBoundingClientRect();
      const w = 240;
      const vw = window.innerWidth || 360;
      setPopPos({ top: r.bottom + 8, left: Math.max(8, Math.min(r.left + r.width / 2 - w / 2, vw - w - 8)) });
    } catch { setPopPos(null); }
    setOpen(o => !o);
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard API blocked (rare) — select fallback via a hidden input
      const el = document.createElement("input");
      el.value = url;
      document.body.appendChild(el);
      el.select();
      try { document.execCommand("copy"); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* give up quietly */ }
      document.body.removeChild(el);
    }
  };

  const openWhatsApp = () => {
    const msg = encodeURIComponent(`${shareText} ${url}`);
    window.open(`https://wa.me/?text=${msg}`, "_blank", "noopener,noreferrer");
    setOpen(false);
  };

  // Close the popover when the user clicks elsewhere. Het popover staat vast
  // (position:fixed) op de plek van de knop, dus bij scrollen of draaien van
  // het scherm sluiten we het ook — anders zweeft het los van de knop.
  useEffect(() => {
    if (!open) return;
    const onDoc = (e) => { if (popRef.current && popRef.current.contains(e.target)) return; setOpen(false); };
    const onMove = () => setOpen(false);
    // setTimeout so the click that opened it doesn't immediately close it.
    const t = setTimeout(() => document.addEventListener("click", onDoc), 0);
    // capture: ook een scrollende binnenkolom (desktop) telt mee.
    document.addEventListener("scroll", onMove, { capture: true, passive: true });
    window.addEventListener("resize", onMove);
    return () => { clearTimeout(t); document.removeEventListener("click", onDoc); document.removeEventListener("scroll", onMove, { capture: true }); window.removeEventListener("resize", onMove); };
  }, [open, setOpen]);
  const portalIfPlaced = (node) => (popPos && typeof document !== "undefined" ? createPortal(node, document.body) : node);

  return (
    <div style={{ position: "relative", display: "inline-block" }}>
      <button
        onClick={openNativeOrPopover}
        aria-label={lang === "nl" ? "Deel deze pagina" : lang === "es" ? "Compartir esta página" : "Share this page"}
        title={lang === "nl" ? "Deel" : lang === "es" ? "Compartir" : "Share"}
        style={{
          height: compact ? 40 : 44, padding: compact ? "0 16px 0 14px" : "0 22px 0 18px", borderRadius: 8,
          background: "#fff", border: `1px solid rgba(255,255,255,0.9)`,
          color: "#111", cursor: "pointer",
          display: "inline-flex", alignItems: "center", gap: 8,
          fontFamily: "var(--body-font, 'Jost', sans-serif)", fontSize: 13, fontWeight: 600,
          letterSpacing: "0.06em", textTransform: "uppercase",
          boxShadow: "0 10px 28px rgba(0,0,0,0.32)",
          transition: "transform 0.18s, box-shadow 0.18s",
        }}
        onMouseEnter={(e) => { e.currentTarget.style.transform = "translateY(-1px)"; e.currentTarget.style.boxShadow = "0 14px 32px rgba(0,0,0,0.38)"; }}
        onMouseLeave={(e) => { e.currentTarget.style.transform = "none"; e.currentTarget.style.boxShadow = "0 10px 28px rgba(0,0,0,0.32)"; }}
      >
        <NavIcon name="share" size={15} color={shareIconColor(accent)} />
        {compact
          ? (lang === "nl" ? "Deel" : lang === "es" ? "Compartir" : "Share")
          : (lang === "nl" ? "Deel deze salon" : lang === "es" ? "Compartir este salón" : "Share this salon")}
      </button>
      {open && portalIfPlaced(
        <div
          ref={popRef}
          onClick={(e) => e.stopPropagation()}
          style={{
            ...(popPos
              ? { position: "fixed", top: popPos.top, left: popPos.left, zIndex: 1000 }
              : { position: "absolute", top: 52, left: "50%", transform: "translateX(-50%)", zIndex: 6 }),
            minWidth: 240,
            background: "#fff", color: "#1a1a1a",
            border: "1px solid rgba(0,0,0,0.08)",
            borderRadius: 14, padding: 6,
            boxShadow: "0 12px 32px rgba(0,0,0,0.18)",
            fontFamily: "var(--body-font, 'Jost', sans-serif)",
          }}
        >
          <button
            onClick={copyLink}
            style={{
              width: "100%", display: "flex", alignItems: "center", gap: 10,
              padding: "10px 12px", background: "transparent", border: "none",
              borderRadius: 10, cursor: "pointer",
              fontSize: 13, color: "inherit", textAlign: "left",
            }}
            onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(0,0,0,0.05)"; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
          >
            <NavIcon name={copied ? "check" : "copy"} size={14} color="currentColor" />
            <span style={{ flex: 1 }}>{copied ? (lang === "nl" ? "Gekopieerd" : lang === "es" ? "Copiado" : "Copied") : (lang === "nl" ? "Kopieer link" : lang === "es" ? "Copiar enlace" : "Copy link")}</span>
          </button>
          <button
            onClick={openWhatsApp}
            style={{
              width: "100%", display: "flex", alignItems: "center", gap: 10,
              padding: "10px 12px", background: "transparent", border: "none",
              borderRadius: 10, cursor: "pointer",
              fontSize: 13, color: "inherit", textAlign: "left",
            }}
            onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(37,211,102,0.08)"; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
          >
            <WhatsAppLogo size={14} color="#25d366" />
            <span style={{ flex: 1 }}>WhatsApp</span>
          </button>
        </div>
      )}
    </div>
  );
}

// Het WhatsApp-logo (niet het algemene chatballonnetje), voor alles wat de
// klant naar WhatsApp stuurt. Kleur via color, standaard de tekstkleur.
function WhatsAppLogo({ size = 14, color = "currentColor" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={color} aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/>
    </svg>
  );
}

// ─── TERUGKERENDE KLANT ───────────────────────────────────────
// Na elke geslaagde boeking bewaart DEZE browser naam, e-mail en telefoon per
// salon (localStorage). Bewust geen opzoeking op de server: een anonieme
// "typ een adres → krijg naam en nummer" zou klantgegevens lekken.
// Tot 11-11 stond e-mail bovenaan en vulde het typen ervan de rest in; sinds de
// naam bovenaan staat vullen we bij het openen meteen de laatst gebruikte
// gegevens in. "Niet jij?" wist ze van dit toestel (gedeelde tablet).
const returnKeyOf = (salonId) => `vellu_return_${salonId}`;
const returnLastKeyOf = (salonId) => `vellu_return_last_${salonId}`;
function rememberedClientOf(salonId) {
  try {
    const store = JSON.parse(localStorage.getItem(returnKeyOf(salonId)) || "{}");
    const emails = Object.keys(store);
    if (!emails.length) return null;
    const last = localStorage.getItem(returnLastKeyOf(salonId));
    // Oudere opslag kent geen "laatste": dan de laatst toegevoegde.
    const email = last && store[last] ? last : emails[emails.length - 1];
    const hit = store[email];
    if (!hit || !hit.firstName) return null;
    return { firstName: hit.firstName, lastName: hit.lastName || "", email, phone: hit.phone || "" };
  } catch { return null; }
}
// Bewaart één persoon als "laatste" in localStorage (meest recent achteraan).
function rememberLocally(salonId, cl) {
  try {
    const key = returnKeyOf(salonId);
    const email = cl.email.trim().toLowerCase();
    const store = JSON.parse(localStorage.getItem(key) || "{}");
    delete store[email];
    store[email] = { firstName: cl.firstName.trim(), lastName: (cl.lastName || "").trim(), phone: (cl.phone || "").trim() };
    localStorage.setItem(key, JSON.stringify(store));
    localStorage.setItem(returnLastKeyOf(salonId), email);
  } catch { /* private mode / quota — skip silently */ }
}
// 17-11: WebKit (iPhone/iPad, ook de Instagram-browser) wist localStorage na
// 30 dagen browsergebruik zonder bezoek, of al na 7 (oudere iOS, of binnen via
// een tracking-link zoals Instagram met fbclid); nagelklanten komen na 3-4
// weken terug. Daarom ook een cookie die de SERVER zet (api/rc.js, HttpOnly,
// 1 jaar): die valt niet onder die regel. localStorage blijft de snelle weg;
// de cookie is het vangnet.
// "synced" onthoudt voor welk adres de cookie al gezet is (verdwijnt samen met
// de rest van localStorage, en dan zetten we hem gewoon opnieuw).
const returnSyncKeyOf = (salonId) => `vellu_return_synced_${salonId}`;
// "Opnieuw boeken" (28-11-2026): de laatste boeking per salon op dit toestel,
// zodat de klant over een maand met één tik dezelfde dienst, optie, extra's en
// stylist kiest. Alleen id's (geen persoonsgegevens); bij het tonen wordt alles
// opnieuw tegen de huidige diensten van de salon getoetst (zie againItemsOf).
// Zelfde vorm als de ?again=-link in de herinneringsmail (send-rebook-nudge):
//   dienst~optie*aantal~extra*aantal.extra~stylist   (diensten met komma)
const againKeyOf = (salonId) => `vellu_again_${salonId}`;
const AGAIN_RE = /^[0-9A-Za-z~*.,_-]{1,1500}$/;
function encodeAgain(parts) {
  return parts.map(p => [
    p.s,
    p.v ? `${p.v}${p.vq > 1 ? `*${p.vq}` : ""}` : "",
    (p.x || []).map(([id, q]) => (q > 1 ? `${id}*${q}` : id)).join("."),
    p.m || "",
  ].join("~").replace(/~+$/, "")).join(",");
}
function decodeAgain(str) {
  if (!str || !AGAIN_RE.test(str)) return [];
  return str.split(",").slice(0, 10).map(tok => {
    const [s, v = "", x = "", m = ""] = tok.split("~");
    const [vid, vq] = v.split("*");
    const extras = x ? x.split(".").map(e => { const [id, q] = e.split("*"); return [id, parseInt(q, 10) || 1]; }).filter(([id]) => id) : [];
    return { s, v: vid || null, vq: parseInt(vq, 10) || 1, x: extras, m: m || null };
  }).filter(p => p.s);
}
// { a: "<encodeAgain>", l: locatie-id | null }
function savedAgainOf(salonId) {
  try {
    const r = JSON.parse(localStorage.getItem(againKeyOf(salonId)) || "null");
    return r && typeof r.a === "string" && AGAIN_RE.test(r.a) ? { a: r.a, l: r.l || null } : null;
  } catch { return null; }
}
function saveAgainLocally(salonId, rec) {
  try { localStorage.setItem(againKeyOf(salonId), JSON.stringify(rec)); } catch { /* private mode — skip */ }
}
// Volgorde bewaken: een "vergeet" mag nooit vóór een nog lopende "onthoud"
// bij de server aankomen (anders staat de cookie er daarna gewoon weer).
let serverMemoryChain = Promise.resolve();
function rememberOnServer(salonId, cl) {
  const email = cl.email.trim().toLowerCase();
  // De laatste boeking gaat mee in dezelfde cookie (vangnet als iOS
  // localStorage wist); elke POST overschrijft de cookie, dus altijd meesturen.
  const again = savedAgainOf(salonId);
  serverMemoryChain = serverMemoryChain.then(() => fetch("/api/rc", {
    method: "POST", keepalive: true, credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ s: salonId, firstName: cl.firstName, lastName: cl.lastName || "", email, phone: cl.phone || "", ...(again ? { again: again.a, againLoc: again.l } : {}) }),
  }).then(r => {
    // Alleen als deze persoon nog steeds de onthouden persoon is (niet net
    // via "Niet jij?" gewist).
    try { if (r.ok && localStorage.getItem(returnLastKeyOf(salonId)) === email) localStorage.setItem(returnSyncKeyOf(salonId), email); } catch { /* skip */ }
  })).catch(() => {});
}
function forgetOnServer(salonId) {
  try { localStorage.removeItem(returnSyncKeyOf(salonId)); } catch { /* skip */ }
  serverMemoryChain = serverMemoryChain.then(() => fetch("/api/rc", {
    method: "POST", keepalive: true, credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ s: salonId, forget: true }),
  })).catch(() => {});
}

// ─── CLIENT BOOKING ───────────────────────────────────────────
function ClientApp({ salon: salonProp, onBack, lang, setLang, reviewMode = false }) {
  // Teamsalon met 2+ medewerkers: book-appointment eist per dienst een
  // medewerker (staff_required). Een dienst die niemand in het team uitvoert,
  // kan dus nooit geboekt worden — die laten we op de hele pagina weg, in
  // plaats van de klant alles te laten invullen en pas bij Bevestigen te laten
  // stranden. Zelfde regel als staffEligibleForService hieronder (geen
  // dienstenlijst = doet alles). Verder blijft het salonobject ongewijzigd.
  const initialSalon = useMemo(() => {
    const staff = salonProp.staff || [];
    if (salonProp.account_type !== "team" || staff.length <= 1) return salonProp;
    const all = salonProp.services || [];
    const services = all.filter(s => staff.some(m => !m.service_ids || m.service_ids.length === 0 || m.service_ids.includes(s.id)));
    return services.length === all.length ? salonProp : { ...salonProp, services };
  }, [salonProp]);
  // VS fase 2: de boekingspagina schrijft zoals het land van de SALON, niet van
  // de bezoeker ($1,234.50 en 2:30 PM bij een Amerikaanse salon).
  setFormatRegion(initialSalon.country_code);
  const { colors: themeC, theme, set: setThemeMode } = useTheme();
  // Thema bij het openen = keuze van de salon (Instellingen → Salon → Stijl):
  // "light"/"dark" vast, "auto" volgt het apparaat. Een Bonaire-salon vroeg
  // erom (08-09): de pagina opende donker en licht is overzichtelijker. De
  // bezoeker kan tijdens het bezoek nog wisselen; bij weggaan komt haar eigen
  // (bewaarde) voorkeur terug zodat het dashboard er niets van merkt.
  // useLayoutEffect (10-12-2026): vóór de eerste verf, anders stond de pagina
  // eerst even in het bewaarde thema en sprong dan om (donker -> licht).
  useLayoutEffect(() => {
    const pref = initialSalon.booking_theme;
    let wanted = null;
    if (pref === "light" || pref === "dark") wanted = pref;
    else if (pref === "auto") { try { wanted = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; } catch { wanted = null; } }
    if (wanted) setThemeMode(wanted);
    // Onthouden voor het opstartscherm (index.html + bootModeFor in shared.jsx):
    // bij verversen staat het laadscherm dan meteen in het thema van de salon.
    try {
      const key = `vellu-boot:${String(initialSalon.slug || "").toLowerCase()}`;
      if (initialSalon.slug && wanted) localStorage.setItem(key, wanted);
      else if (initialSalon.slug) localStorage.removeItem(key);
    } catch { /* private mode */ }
    return () => {
      let stored = null; try { stored = localStorage.getItem("vellu-theme"); } catch { stored = null; }
      setThemeMode(stored === "light" || stored === "dark" ? stored : "dark");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSalon.id, initialSalon.booking_theme]);
  // readableAccent: wit accent in licht thema (of zwart in donker) zou overal
  // in de achtergrond verdwijnen — render het dan als neutrale inkt. En op een
  // donker accent moet de tekst óp knoppen/chips licht zijn (onAccentInk).
  const accent = readableAccent(initialSalon.accent, theme);
  const c = { ...themeC, btnOnDark: onAccentInk(accent, themeC.btnOnDark) };
  // Accent als tekst- en icoonkleur: leesbaar op de achtergrond (punt 6,
  // 12-11-2026). Vlakken, randen en tinten blijven `accent`.
  const accentText = accentTextOn(accent, themeC.bg);
  // Beeldverhouding van de cover (naturalWidth/naturalHeight), gezet bij
  // onLoad. Een cover die als "vullend" te veel zou verliezen — een breed
  // logo-artwork zoals dat van My Whims — schakelt naar volledig-zichtbaar
  // (zie coverFit hieronder). coverEdge is dan de gemiddelde randkleur van
  // het artwork: de hele band krijgt die kleur zodat het beeld naadloos van
  // rand tot rand doorloopt (géén losse blur-blokken; telefoon vult boven/
  // onder, desktop links/rechts — zelfde mechanisme, beide naadloos).
  const [coverNatAspect, setCoverNatAspect] = useState(null);
  const [coverEdge, setCoverEdge] = useState(null);
  const sampleCoverEdge = (url) => {
    try {
      const probe = new Image();
      probe.crossOrigin = "anonymous"; // storage stuurt ACAO:* — bij weigering valt onerror terug op blur
      probe.onload = () => {
        try {
          const cv = document.createElement("canvas");
          cv.width = 24; cv.height = 24;
          const ctx = cv.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(probe, 0, 0, 24, 24);
          const d = ctx.getImageData(0, 0, 24, 24).data;
          let r = 0, g = 0, b = 0, n = 0;
          for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) {
            if (x > 1 && x < 22 && y > 1 && y < 22) continue; // alleen de buitenste ring
            const i = (y * 24 + x) * 4;
            r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
          }
          setCoverEdge(`rgb(${Math.round(r / n)}, ${Math.round(g / n)}, ${Math.round(b / n)})`);
        } catch { /* canvas taint: blur-backdrop blijft de fallback */ }
      };
      probe.src = url;
    } catch { /* geen sampling mogelijk */ }
  };
  const t = T[lang];
  // Currency symbol for this salon (from its country_code). Every price on this
  // page prefixes with `cur` instead of a hardcoded "€", so a Bonaire salon
  // shows "$", NL/BE stay "€". Number formatting (.toFixed(2)) is unchanged.
  const cur = curSym(initialSalon.country_code);

  // The salon's chosen display font (headings / prices / titles). Body stays
  // Jost. `displayFont` replaces the hardcoded Cormorant Garamond everywhere on
  // this public page; the stylesheet for a non-classic font is injected on load.
  const displayFont = getPageFont(initialSalon.page_font).family;
  useEffect(() => {
    ensurePageFontLoaded(initialSalon.page_font);
    // Expose the font to the page's CSS via two variables, scoped to this
    // route (removed on unmount so the owner app / landing keep their look):
    // --display-font: headings/prices/titles — always the chosen font.
    // --body-font: EVERYTHING else. For a non-classic pick the whole page
    // adopts the font ("the site looks Modern"); classic keeps today's mix of
    // Cormorant headings + Jost body, so no existing salon changes until they
    // actively pick a style. All Jost rules fall back via
    // var(--body-font, 'Jost', sans-serif) when the variable is unset.
    document.documentElement.style.setProperty("--display-font", displayFont);
    if (displayFont !== getPageFont("classic").family) {
      document.documentElement.style.setProperty("--body-font", displayFont);
    } else {
      document.documentElement.style.removeProperty("--body-font");
    }
    // Opruimen: alleen als het nog ons lettertype is. Gaat de bezoeker naar
    // een Vellu-pagina of de app (appFonts.js), dan heeft die zijn eigen
    // waarden al gezet vóór deze useEffect-opruiming draait.
    return () => {
      const st = document.documentElement.style;
      if (sameCssValue(st.getPropertyValue("--display-font"), displayFont)) st.removeProperty("--display-font");
      if (sameCssValue(st.getPropertyValue("--body-font"), displayFont)) st.removeProperty("--body-font");
    };
  }, [initialSalon.page_font, displayFont]);

  // Swap the global manifest for a salon-scoped one while the customer is on
  // this profile page. Without this override, installing the PWA would open
  // /owner (the default from public/manifest.json) which is the wrong page
  // for a booking customer. Uses a Blob URL — no server changes needed.
  useEffect(() => {
    if (!initialSalon?.slug) return;
    // Absolute URL's: een manifest uit een blob:-URL heeft geen basis, dus
    // relatieve start_url/scope/src negeert Chrome.
    const o = window.location.origin;
    const dynamicManifest = {
      name: `${initialSalon.name} via Vellu`,
      short_name: initialSalon.name?.slice(0, 12) || "Vellu",
      description: lang === "nl" ? `Boek je afspraak bij ${initialSalon.name}` : lang === "es" ? `Reserva tu cita en ${initialSalon.name}` : `Book your appointment at ${initialSalon.name}`,
      start_url: `${o}/${initialSalon.slug}`,
      scope: `${o}/`,
      display: "standalone",
      background_color: "#0d0b0a",
      theme_color: initialSalon.accent || "#0d0b0a",
      orientation: "portrait",
      icons: [
        { src: `${o}/icon-192-v2.png`, sizes: "192x192", type: "image/png" },
        { src: `${o}/icon-512-v2.png`, sizes: "512x512", type: "image/png" },
        { src: `${o}/icon-maskable-512-v2.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    };
    const blob = new Blob([JSON.stringify(dynamicManifest)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const existing = document.querySelector('link[rel="manifest"]');
    const prevHref = existing?.href;
    let link = existing;
    if (!link) {
      link = document.createElement("link");
      link.rel = "manifest";
      document.head.appendChild(link);
    }
    link.href = url;
    return () => {
      URL.revokeObjectURL(url);
      // Restore the global manifest when leaving the profile page so /owner
      // and /staff installs still point to the right default start_url.
      if (prevHref) link.href = prevHref;
      else link.remove();
    };
  }, [initialSalon?.slug, initialSalon?.name, initialSalon?.accent, lang]);

  const DAY = lang === "nl" ? DAY_NL : lang === "es" ? DAY_ES : DAY_EN;
  const MON = lang === "nl" ? MON_NL : lang === "es" ? MON_ES : MON_EN;
  const svcName = (s) => lang === "nl" ? (s.name_nl || s.name_en || s.name || "") : lang === "es" ? (s.name_es || s.name_en || s.name_nl || s.name || "") : (s.name_en || s.name_nl || s.name || "");
  // Optional service description — language-aware, falls back like svcName.
  const svcDesc = (s) => (lang === "nl" ? (s.description_nl || "") : lang === "es" ? (s.description_es || s.description_en || s.description_nl || "") : (s.description_en || s.description_nl || "")).trim();
  // Display duration for a service row. Services with variants often have a
  // meaningless parent duration (0 min) because the real durations live on the
  // variants — show the variant range instead ("40–80 min"), collapsing to a
  // single value when they're all equal.
  const svcDuration = (s) => {
    const varDurations = (s.variants || []).map(v => parseInt(v.duration)).filter(d => Number.isFinite(d) && d > 0);
    if (varDurations.length > 0) {
      const lo = Math.min(...varDurations), hi = Math.max(...varDurations);
      return lo === hi ? `${lo} ${t.min}` : `${lo}–${hi} ${t.min}`;
    }
    return `${s.duration} ${t.min}`;
  };

  // salon_instagram is tekst van de eigenaar: igHandle (src/instagram.js) geeft
  // alleen een geldige gebruikersnaam terug (letters, cijfers, punt,
  // underscore), anders "". Zo kan er niets anders in de href belanden, en
  // linkt "Lashes by Andria" niet meer naar instagram.com/Lashes.



  const [step, setStep] = useState(() => {
    // If salon has multiple locations, start at step 0 (location picker)
    const locs = initialSalon.locations || [];
    if (locs.length > 1) return 0;
    return 1;
  });
  const [selectedLocation, setSelectedLocation] = useState(() => {
    const locs = initialSalon.locations || [];
    return locs.length === 1 ? locs[0] : null;
  });
  const hasLocations = (initialSalon.locations || []).length > 1;
  const hasAnyLocation = (initialSalon.locations || []).length > 0;
  // Uitleg als een gekozen tijd intussen niet meer kan (goToStep hieronder en
  // "Kies" op de eerstvolgend-kaart), anders springt de pagina zonder reden terug.
  const timeGoneText = lang === "nl" ? "Deze tijd is niet meer beschikbaar, kies een andere tijd." : lang === "es" ? "Esta hora ya no está disponible, elige otra." : "This time is no longer available, please pick another.";
  const showTimeGone = () => {
    setErrorToast(timeGoneText);
    setTimeout(() => setErrorToast(""), 5000);
  };
  // Geeft false als de klant terug moest naar de tijdkeuze (stap 2).
  const goToStep = (s) => {
    if (s === 2) setSlotsRefreshKey(k => k + 1);
    // Een gekozen tijd die intussen niet meer kan (andere dienst, stylist of
    // extra's sinds de keuze) gaat niet mee naar de gegevens-/bevestigstap:
    // wissen en terug naar de tijdkeuze, anders weigert de server pas bij
    // Bevestigen (outside_hours / slot_conflict).
    if (s >= 2 && time && !isChosenTimeValid(time)) {
      setTime(null);
      if (s > 2) { setSlotsRefreshKey(k => k + 1); setStep(2); showTimeGone(); return false; }
    }
    setStep(s);
    return true;
  };
  const goBack = () => {
    if (step <= (hasLocations ? 0 : 1)) { setMode("profile"); return; }
    const prev = step - 1;
    if (prev === 2) setSlotsRefreshKey(k => k + 1);
    setStep(prev);
  };
  // Multi-service state: array of { service, variant, extras: [], staff: null }
  const [selectedServices, setSelectedServices] = useState([]);
  // Stylist van wie de klant op "Boek" tikte (teamkaart): diensten die zij doet
  // krijgen haar meteen als medewerker. null = geen voorkeur meegegeven.
  const [preferredStaff, setPreferredStaff] = useState(null);
  // Laatste boeking op dit toestel (kaart "Opnieuw boeken"), zie savedAgainOf.
  const [againRec, setAgainRec] = useState(() => (reviewMode ? null : savedAgainOf(initialSalon.id)));
  const [activeCategory, setActiveCategory] = useState("all");
  
  // Business hours: ALWAYS the salon's own (profile) hours. Locations are
  // seeded with hard-coded DEFAULT_HOURS and there is NO per-location hours
  // editor, so preferring location hours silently shadowed the hours the
  // owner actually maintains (My Whims' lunch break disappeared this way) —
  // and book-appointment validates against profile hours, so client and
  // server disagreed. Re-introduce the preference only WITH an editor.
  const activeHours = initialSalon.business_hours || DEFAULT_HOURS;
  // Pauze tussen afspraken: ook ALTIJD die van de salon zelf. Een vestiging
  // wordt aangemaakt met break_minutes 0 en heeft geen editor; met één vestiging
  // (automatisch gekozen) won die 0 het van de salonpauze (My Whims 10,
  // Honeysets 30), terwijl book-appointment salon.break_minutes toetst — de
  // pagina bood dan het slot direct na een afspraak aan en de server weigerde.
  const activeBreakMinutes = parseInt(initialSalon.break_minutes || 0) || 0;
  
  // Day override helpers (blocked/exception days)
  const dayOverrides = initialSalon.day_overrides || {};
  const isDayBlocked = (dateStr) => {
    // Rij-gebaseerde hele-dag-salonblokkade — o.a. de wekelijkse ("elke
    // zondag dicht"): salonbreed (geen staff), geen dienst, geen tijden.
    for (const b of initialSalon.staff_blocks || []) {
      if (b.staff_id || b.service_id) continue;
      if (b.block_time_start && b.block_time_end) continue;
      if (blockAppliesOn(b, dateStr)) return true;
    }
    const override = dayOverrides[dateStr];
    if (!override || override.type !== "blocked") return false;
    // If it has specific time bounds, it's a time-slot block, NOT a full-day block
    if (override.block_time_start && override.block_time_end) return false;
    // Per-staff blocks don't close the whole day — other staff may still work.
    // The per-slot filter in staffCoversWindow handles the affected staff.
    if (override.staff_id) return false;
    return true;
  };
  // Salonbrede tijdblokkades van één dag als minutenvensters [start, end).
  // getAvailableTimes legt de HELE boeking [start, start + duur) ertegen, net
  // als book-appointment (stap 9 en 9b): eerst toetsten we alleen de begintijd,
  // waardoor een behandeling van 90 min om 11:00 tegen een blokkade van
  // 11:30-13:30 werd aangeboden en pas bij Bevestigen als slot_blocked strandde.
  // Twee bronnen:
  //  - rijen in staff_day_overrides zonder medewerker en zonder dienst (ook
  //    meerdere per dag, bv. 10-11 én 14-15);
  //  - de oude JSON-blokkade op profiles.day_overrides — zonder medewerker, óf
  //    met een medewerker die in déze boeking gekozen is (bookingStaffIds): de
  //    server legt zo'n blokkade dan ook over de hele boeking.
  // Dienst-specifieke blokkades gelden niet salon-breed — die worden per
  // dienst-deelvenster getoetst (svcBlockHits in getAvailableTimes).
  const salonTimeBlocksOn = (dateStr, bookingStaffIds = []) => {
    const toM = (hm) => { const [h, m] = String(hm || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
    const out = [];
    const override = dayOverrides[dateStr];
    if (override && override.type === "blocked"
        && override.block_time_start && override.block_time_end
        && (!override.staff_id || bookingStaffIds.includes(override.staff_id))) {
      out.push({ start: toM(override.block_time_start), end: toM(override.block_time_end) });
    }
    for (const b of initialSalon.staff_blocks || []) {
      if (!blockAppliesOn(b, dateStr)) continue;
      if (b.staff_id || b.service_id) continue;
      if (!b.block_time_start || !b.block_time_end) continue;
      out.push({ start: toM(b.block_time_start), end: toM(b.block_time_end) });
    }
    return out;
  };
  // ── Exceptions (extra open days) ──
  // Two sources, merged: the legacy profiles.day_overrides JSON (at most ONE
  // entry per date — the reason Esther's and Lady's exception days used to
  // overwrite each other) and staff_day_overrides rows with kind='exception'
  // (many per date; block_time_start/end double as open/close; staff_id NULL
  // means salon-wide). Every consumer below works off this merged list.
  const getExceptionsFor = (dateStr) => {
    const out = [];
    const ov = dayOverrides[dateStr];
    if (ov?.type === "exception") out.push({ staff_id: ov.staff_id || null, open: ov.open, close: ov.close });
    for (const r of initialSalon.staff_exceptions || []) {
      if (r.date !== dateStr) continue;
      if (!r.block_time_start || !r.block_time_end) continue;
      out.push({ staff_id: r.staff_id || null, open: r.block_time_start, close: r.block_time_end });
    }
    return out;
  };
  // Exceptions that apply to one specific stylist (their own + salon-wide).
  const staffExceptionsFor = (dateStr, staffId) =>
    getExceptionsFor(dateStr).filter(e => !e.staff_id || e.staff_id === staffId);

  const getEffectiveHours = (dateStr) => {
    if (isDayBlocked(dateStr)) return { closed: true };
    const [yEH, mEH, dEH] = (dateStr || "").split("-").map(Number);
    const dayOfWeek = (yEH && mEH && dEH) ? new Date(yEH, mEH - 1, dEH).getDay() : new Date(dateStr).getDay();
    const exceptions = getExceptionsFor(dateStr);
    // For team accounts, derive the day window from the staff schedule
    // rather than the salon/location business_hours. See getWeeklyHours
    // for the full rationale — same logic, just per-date here.
    if (initialSalon.account_type === "team") {
      const staffMembers = (initialSalon.staff || []).filter(s => s.active !== false);
      const staffDayWindows = staffMembers.flatMap(s => {
        // Exception windows (own or salon-wide) REPLACE the weekly schedule
        // for this date; a stylist can have several extra windows.
        const exc = exceptions.filter(e => !e.staff_id || e.staff_id === s.id);
        if (exc.length > 0) return exc.map(e => ({ open: e.open, close: e.close }));
        const w = s.working_hours?.[dayOfWeek];
        if (!w || w.closed) return [];
        return [w];
      });
      if (staffDayWindows.length > 0) {
        // Salon/location business_hours for this day, used as a fallback
        // when a staff entry has closed:false but is missing an open or
        // close time (a legacy bug in the toggle UI could persist such rows).
        // Falling back to "00:00" / "23:59" would show absurd times like
        // "00:00 – 18:00" to clients, so we borrow the salon's window
        // instead of trusting broken data.
        const salonFallback = activeHours[dayOfWeek] || DEFAULT_HOURS[dayOfWeek] || {};
        const fbOpen = salonFallback.open || "09:00";
        const fbClose = salonFallback.close || "17:30";
        let open = "23:59", close = "00:00";
        for (const w of staffDayWindows) {
          const o = w.open || fbOpen;
          const cl = w.close || fbClose;
          if (o < open) open = o;
          if (cl > close) close = cl;
        }
        return { closed: false, open, close };
      }
      // Team account with no staff windows and no exception → closed.
      if (staffMembers.length > 0) return { closed: true };
    }
    // Non-team: any exception widens/opens the day (union with salon hours
    // when those are open, or on its own when the salon is closed).
    const salonDay = activeHours[dayOfWeek] || DEFAULT_HOURS[dayOfWeek];
    if (exceptions.length > 0) {
      let open = "23:59", close = "00:00";
      const windows = [...exceptions];
      if (salonDay && !salonDay.closed) windows.push({ open: salonDay.open, close: salonDay.close });
      for (const w of windows) {
        if ((w.open || "23:59") < open) open = w.open || "23:59";
        if ((w.close || "00:00") > close) close = w.close || "00:00";
      }
      return { closed: false, open, close };
    }
    return salonDay;
  };

  // Check if a staff member works on a given day
  const isStaffAvailable = (staffMember, dateStr) => {
    // Exception days override the weekly schedule: salon-wide exceptions
    // open EVERY stylist, staff-scoped ones only that stylist. Without this,
    // picking an exception date silently RESET the client's staff choice
    // (see the selectedServices effect), dropping the booking into
    // no-preference mode with the wrong availability.
    if (staffExceptionsFor(dateStr, staffMember?.id).length > 0) return true;
    if (!staffMember?.working_hours) return true;
    // Parse as local-date to match the rest of the app (avoid UTC-shifted getDay()).
    const [y, m, d] = (dateStr || "").split("-").map(Number);
    const dayOfWeek = (y && m && d) ? new Date(y, m - 1, d).getDay() : new Date(dateStr).getDay();
    const staffDay = staffMember.working_hours[dayOfWeek];
    if (!staffDay) {
      // Day not configured for this staff member — follow salon hours.
      const salonDay = activeHours[dayOfWeek];
      return salonDay ? !salonDay.closed : false;
    }
    return !staffDay.closed;
  };

  // Get effective time window considering all selected staff members' working hours.
  //
  // For each selected service:
  //   - If a specific staff is assigned (item.staff set), use their hours.
  //   - If no staff assigned, use the set of ELIGIBLE staff (who can perform
  //     this service) and take the union of their working hours for that day.
  //     If none of the eligible staff work that day, the whole booking can't
  //     happen on that date — return closed.
  //
  // We then intersect across services (every service must be doable in the
  // same window since appointments are sequential within one booking).
  //
  // Known limitation: within-service UNION uses earliest-open / latest-close,
  // which ignores internal gaps (e.g. one staff works 09-12, another works
  // 14-17 — we model it as 09-17). Good enough for salons where eligible sets
  // are usually size 1 (specialist-bound services); revisit if we see the
  // multi-staff-with-gap case in practice.
  const getStaffTimeWindow = (dateStr) => {
    if (selectedServices.length === 0) return null;
    // Parse dateStr as local so getDay() isn't UTC-shifted into the wrong weekday.
    const [yyyy, mm, dd] = (dateStr || "").split("-").map(Number);
    const dayOfWeek = (yyyy && mm && dd) ? new Date(yyyy, mm - 1, dd).getDay() : new Date(dateStr).getDay();

    // Extract a single staff member's window for a given day. Returns:
    //   null            -> no constraints (follow salon hours)
    //   { closed:true } -> staff explicitly closed this day
    //   { open, close } -> staff's working window
    //
    // When a staff row is closed:false but missing open or close (legacy
    // toggle-picker bug), fall back to the salon business_hours for that
    // day so we never widen availability to "00:00 – 23:59".
    const salonDayFallback = activeHours[dayOfWeek] || DEFAULT_HOURS[dayOfWeek] || {};
    const fbOpen = salonDayFallback.open || "09:00";
    const fbClose = salonDayFallback.close || "17:30";
    // Exception day widens staff on THIS date (merged legacy JSON + table
    // rows — see getExceptionsFor). A staff-scoped exception applies only to
    // that stylist; a salon-wide one to everyone — same rule as
    // staffCoversWindow in getAvailableTimes. With several exception windows
    // for one stylist we take the outer bounds; per-slot precision happens
    // in staffCoversWindow.
    const staffWindow = (staff) => {
      const exc = staffExceptionsFor(dateStr, staff?.id);
      if (exc.length > 0) {
        let open = "23:59", close = "00:00";
        for (const e of exc) {
          if ((e.open || fbOpen) < open) open = e.open || fbOpen;
          if ((e.close || fbClose) > close) close = e.close || fbClose;
        }
        return { open, close };
      }
      if (!staff?.working_hours) return null;
      const day = staff.working_hours[dayOfWeek];
      if (!day) return null;
      if (day.closed) return { closed: true };
      return { open: day.open || fbOpen, close: day.close || fbClose };
    };

    // Effective window for one selected-service row.
    const serviceWindow = (item) => {
      if (item.staff) return staffWindow(item.staff);
      // No explicit staff pick — find who CAN do this service and union their windows.
      const eligible = (initialSalon.staff || []).filter(s =>
        !s.service_ids || s.service_ids.length === 0 || s.service_ids.includes(item.service.id)
      );
      if (eligible.length === 0) return null; // No staff list = no constraint
      const windows = eligible.map(staffWindow).filter(w => w && !w.closed);
      if (windows.length === 0) return { closed: true }; // Nobody eligible is working today
      // Union approximation: earliest start, latest close.
      let open = "23:59", close = "00:00";
      for (const w of windows) {
        if (w.open < open) open = w.open;
        if (w.close > close) close = w.close;
      }
      return { open, close };
    };

    let latestStart = "00:00";
    let earliestEnd = "23:59";
    let hasConstraint = false;
    for (const item of selectedServices) {
      const w = serviceWindow(item);
      if (!w) continue; // No constraint from this item
      hasConstraint = true;
      if (w.closed) return { closed: true };
      if (w.open > latestStart) latestStart = w.open;
      if (w.close < earliestEnd) earliestEnd = w.close;
    }
    if (!hasConstraint) return null;
    if (latestStart >= earliestEnd) return { closed: true };
    return { open: latestStart, close: earliestEnd };
  };

  // Alle "nu/vandaag" voor open-status, datumstrip en slotfilters rekent op de
  // klok van de SALON (shared.salonNow): een bezoeker op Curaçao zag een
  // Rijswijkse salon om 20:57 NL-tijd nog "Open" staan, en andersom verdween
  // bij een Bonaire-salon de hele middag voor NL-avondkijkers. De lokale
  // naam schaduwt bewust de oude import (hernoemd naar deviceNow), zodat
  // álle bestaande aanroepen in dit component automatisch salon-tijd rekenen.
  const getToday = () => salonNow(initialSalon);
  void deviceNow; // bewust ongebruikt — zie shadow hierboven

  // Booking window helpers (min/max advance)
  const minAdvanceHours = initialSalon.min_advance_hours || 0;
  const maxAdvanceDays = initialSalon.max_advance_days || 60;
  // Het aantal dagen dat de datumstrip toont. Dit stond op Math.min(..., 90):
  // een salon die "6 maanden" instelde zag de kalender stilzwijgend na 90 dagen
  // ophouden, terwijl book-appointment de boeking wél had geaccepteerd. De
  // instelling van de eigenaar is leidend; de bovengrens hieronder is alleen
  // een noodrem tegen een onzinwaarde in de database.
  const windowDays = Math.min(Math.max(1, maxAdvanceDays) + 1, 400);
  
  const isDayInBookingWindow = (dateStr) => {
    const now = getToday();
    const dayDate = new Date(dateStr + "T23:59:59");
    const minDate = new Date(now.getTime() + minAdvanceHours * 60 * 60 * 1000);
    const maxDate = new Date(now);
    maxDate.setDate(maxDate.getDate() + maxAdvanceDays);
    maxDate.setHours(23, 59, 59, 999);
    if (dayDate < minDate) return false;
    if (new Date(dateStr + "T00:00:00") > maxDate) return false;
    return true;
  };
  // Alleen de bovengrens van het venster (max dagen vooruit). De minimale
  // voorlooptijd maakt een dag "te vroeg" (dayAvailability "soon"), niet dicht.
  const isBeyondMaxWindow = (dateStr) => {
    const maxDate = new Date(getToday());
    maxDate.setDate(maxDate.getDate() + maxAdvanceDays);
    maxDate.setHours(23, 59, 59, 999);
    return new Date(dateStr + "T00:00:00") > maxDate;
  };
  
  // Find first available (non-closed) day within booking window
  const getFirstAvailableDate = () => {
    const now = getToday();
    const maxDays = windowDays;
    for (let i = 0; i < maxDays; i++) {
      const d = new Date(now);
      d.setDate(now.getDate() + i);
      const dateStr = fmt(d);
      const hours = getEffectiveHours(dateStr);
      if (!hours.closed && isDayInBookingWindow(dateStr)) return dateStr;
    }
    return fmt(getToday()); // Fallback
  };
  
  const [date, setDate] = useState(getFirstAvailableDate);
  // De dag die de pagina zelf koos (niet de klant). Zie het effect onder
  // firstOpenDate: alleen deze dag schuift door als hij dicht blijkt.
  const autoDateRef = useRef(date);
  const [time, setTime] = useState(null);
  // `website` is a honeypot field — invisible to real users (positioned
  // off-screen, aria-hidden, autocomplete off) but filled by dumb bots that
  // blindly populate every input on a page. If the server receives a non-empty
  // value, it rejects the booking. See also book-appointment edge fn.
  const [form, setForm] = useState(() => ({ firstName: "", lastName: "", email: "", phone: "", payment: "on-arrival", allergies: "", birthday: "", website: "", ...rememberedClientOf(initialSalon.id) }));
  // Server zei phone_required (kan alleen via een verouderde/gemanipuleerde
  // pagina voorbij de client-check komen): we springen dan terug naar de
  // gegevens-stap en markeren het telefoonveld — een toast alleen verdwijnt
  // en laat de klant raden wat ze moet doen (TTNB-klant, 29-08).
  const [phoneError, setPhoneError] = useState(false);
  // Stap Gegevens: niets roods vóór de klant iets doet (audit 11-11: "Enter
  // your first name" stond al rood voordat er iets getypt was). Rood komt pas
  // na een klik op Volgende (detailsTried), of na het verlaten van een e-mail-
  // of telefoonveld met een fout formaat (detailsTouched).
  const [detailsTried, setDetailsTried] = useState(false);
  const [detailsTouched, setDetailsTouched] = useState({});
  const [clientNoShows, setClientNoShows] = useState(0);
  const [done, setDone] = useState(false);
  // Vooruitbetalen: book-appointment geeft bedrag, termijn en betaalgegevens
  // terug (result.payment); het scherm na het boeken toont ze dan meteen.
  const [prepayInfo, setPrepayInfo] = useState(null);
  // Id van de zojuist geboekte afspraak (result.appointment_id), voor het
  // scherm na het boeken — o.a. als vaste UID in het .ics-agendabestand.
  const [bookedAppointmentId, setBookedAppointmentId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorToast, setErrorToast] = useState("");
  const [gallery, setGallery] = useState(null);
  // Teamlid-venster met de volledige bio en alle diensten; Escape sluit.
  const [teamDetail, setTeamDetail] = useState(null);
  useEffect(() => {
    if (!teamDetail) return;
    const onKey = (e) => { if (e.key === "Escape") setTeamDetail(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [teamDetail]);
  const [policyAgreed, setPolicyAgreed] = useState(false);
  const [discountCode, setDiscountCode] = useState("");
  const [appliedDiscount, setAppliedDiscount] = useState(null);
  // Retail products the client adds to their booking ({productId: qty},
  // Professional salons only — Starter salons simply have no products).
  const [productSel, setProductSel] = useState({});
  const [discountError, setDiscountError] = useState("");
  // Een persoonlijke (verjaardags)code kunnen we niet zelf herkennen: die staat
  // bewust niet in de publieke salon-payload. Controleren kost dus een RPC-rondje
  // naar de server, en zolang dat loopt moet de knop uit staan — anders vuurt een
  // ongeduldige dubbelklik twee keer dezelfde controle af.
  const [discountChecking, setDiscountChecking] = useState(false);
  // Alleen van belang als de salon géén publieke codes heeft: dan staat het
  // invoerveld dichtgeklapt achter een linkje. Zie renderDiscountField().
  const [discountFieldOpen, setDiscountFieldOpen] = useState(false);
  const [clientFound, setClientFound] = useState(false);
  // Klantenstop (25-11-2026, initialSalon.new_clients_paused): book-appointment
  // laat online alleen nog bestaande klanten van deze salon boeken. knownDevice
  // = dit toestel boekte hier eerder (localStorage of de server-cookie); dan
  // tonen we de melding vooraf niet. Alleen een hint voor de weergave, de
  // server beslist. ksRejected = de server weigerde (new_clients_paused): een
  // blijvend blok in de bevestigstap, want een toast verdwijnt na 5 s en kan
  // geen knoppen hebben.
  const ksOn = initialSalon.new_clients_paused === true;
  const [knownDevice, setKnownDevice] = useState(() => !!rememberedClientOf(initialSalon.id));
  // Onbekend toestel onder de klantenstop: de melding pas tonen als de
  // server-cookie (/api/rc, effect hieronder) heeft geantwoord, of na 1,5 s.
  // Anders flitst hij even op bij een vaste klant wiens iPhone localStorage wiste.
  const [ksDeviceChecked, setKsDeviceChecked] = useState(() => !ksOn || !!rememberedClientOf(initialSalon.id));
  useEffect(() => {
    if (ksDeviceChecked) return;
    const t = setTimeout(() => setKsDeviceChecked(true), 1500);
    return () => clearTimeout(t);
  }, [ksDeviceChecked]);
  const [ksRejected, setKsRejected] = useState(false);
  // Klantenstop per medewerker (26-11-2026): de 403 noemt in staff_ids ALLE
  // niet-open stylistes op deze boeking (openbare instelling, nooit "bij wie
  // je zakte"). Leeg = alleen de salonbrede stop, dan blijft het blok zoals het was.
  const [ksRejectedStaff, setKsRejectedStaff] = useState([]);
  const [waitlistOpen, setWaitlistOpen] = useState(false);
  const [waitlistSubmitting, setWaitlistSubmitting] = useState(false);
  const [waitlistDone, setWaitlistDone] = useState(false);
  const [waitlistNotes, setWaitlistNotes] = useState("");
  const [waitlistError, setWaitlistError] = useState("");
  // Days the customer wants to be notified about (multi-select). Seeded with
  // the day they were looking at; they can add more full days in the modal.
  const [waitlistDates, setWaitlistDates] = useState([]);
  const [bookedSlots, setBookedSlots] = useState([]);
  // Booked slots for the WHOLE visible window (keyed by date), so the day
  // strip can grey out fully-booked days — not just the selected date.
  const [rangeBooked, setRangeBooked] = useState({});
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsRefreshKey, setSlotsRefreshKey] = useState(0);
  // De uitnodigingsmail linkt naar /{slug}?review={TOKEN}. Die token lezen we
  // hier zelf uit de URL in plaats van via een prop: de aanroeper kende alleen
  // de oude vorm (?review=true) en zou een echte token dus niet doorgeven,
  // waardoor het formulier bij de nieuwe links helemaal niet openging.
  const reviewToken = typeof window !== "undefined"
    ? (new URLSearchParams(window.location.search).get("review") || "")
    : "";
  const [showReviewForm, setShowReviewForm] = useState(reviewMode || !!reviewToken);
  const [mode, setMode] = useState("profile"); // "profile" | "booking"
  const [profileTab, setProfileTab] = useState("services");
  const [profileCategory, setProfileCategory] = useState("all");
  const [reviewSort, setReviewSort] = useState("recent");
  const [expandedHours, setExpandedHours] = useState(false);
  const [galleryExpanded, setGalleryExpanded] = useState(false);
  // Dienstenlijst toont er eerst 12 (6 per kolom op desktop) met een
  // "Toon alle"-knop — zelfde patroon als de galerij (Faisal, 29-08).
  const [servicesExpanded, setServicesExpanded] = useState(false);
  const [reviewsExpanded, setReviewsExpanded] = useState(false);
  // Chip boven de reviews (02-12-2026): null = iedereen, anders een staff-id.
  const [reviewStaffFilter, setReviewStaffFilter] = useState(null);
  const [expandedPolicy, setExpandedPolicy] = useState(false);
  // Share popover — only used on desktop / browsers without navigator.share.
  const [shareOpen, setShareOpen] = useState(false);
  const [expandedTeamMember, setExpandedTeamMember] = useState(null);
  const profileSectionRefs = useRef({});
  const profileMainRef = useRef(null);
  const profileTabsBarRef = useRef(null);

  // When date changes, drop any assigned staff member who isn't available that day and
  // clear the chosen time. Otherwise the booking could be submitted against a staff
  // member who doesn't work on the new date.
  useEffect(() => {
    setSelectedServices(prev => prev.map(item => item.staff && !isStaffAvailable(item.staff, date) ? { ...item, staff: null } : item));
    setTime(null);
    // `isStaffAvailable` ontbreekt bewust in de array. Die functie ontstaat bij
    // elke render opnieuw, en dit blok zet zelf state — toevoegen geeft dus een
    // lus: state → nieuwe render → nieuwe functie-identiteit → effect opnieuw.
    // Die lus zou via setTime(null) de zojuist gekozen tijd van de klant blijven
    // wissen; de tijdknop zou niet ingedrukt te krijgen zijn. Verouderd meelezen
    // kan hier niet: de functie leest alleen de initialSalon-prop (in App.jsx
    // één keer gezet vóór dit scherm verschijnt) en `date`, en `date` is juist
    // de trigger hierboven.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);
  // "Kies" op de eerstvolgend-kaart (NextSlotCard) zet dag én tijd, maar het
  // effect hierboven wist de tijd bij elke datumwissel — dus bleef alleen de dag
  // over zodra het eerstvolgende slot niet vandaag was (TTNB, 25-09-2026; op
  // Bloom viel het nooit op omdat daar altijd vandaag nog plek is). De knop
  // parkeert de keuze daarom hier; dit effect staat NÁ het wis-effect en zet de
  // tijd terug zodra de dag is overgenomen.
  // De kaart rekent op de vensterbrede boekingen (get_booked_slots_range);
  // vóór we de tijd overnemen toetsen we hem nog één keer tegen de verse
  // boekingen van díe dag (get_booked_slots, dezelfde bron als de tijdlijst).
  // Intussen bezet? Dan geen tijd zetten en het venster opnieuw laden, zodat
  // de kaart het volgende echt vrije slot toont.
  const [pendingPick, setPendingPick] = useState(null);
  useEffect(() => {
    if (!pendingPick || pendingPick.date !== date) return;
    const pick = pendingPick;
    let cancelled = false;
    (async () => {
      let booked = null;
      try {
        const { data, error } = await supabase.rpc("get_booked_slots", {
          p_slug: initialSalon.id,
          p_date: pick.date,
          p_location_id: selectedLocation?.id || null,
        });
        if (!error) booked = data || [];
      } catch { /* netwerkfout: val terug op de vensterdata */ }
      if (cancelled) return;
      if (!booked) booked = rangeBooked[pick.date] || [];
      const ok = getAvailableTimes(pick.date).includes(pick.time) && !isTimeSlotBooked(pick.time, booked);
      if (ok) setTime(pick.time);
      else { setSlotsRefreshKey(k => k + 1); showTimeGone(); }
      setPendingPick(null);
    })();
    return () => { cancelled = true; };
    // De hulpfuncties ontstaan elke render opnieuw; de trigger is de keuze
    // zelf plus de dag die daarbij hoort.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPick, date]);
  const isScrollingToTab = useRef(false);
  const emailLookupRef = useRef(0);

  // Return-client prefill. Debounces so we don't fire on every keystroke, and
  // never overwrites fields the user has already typed into — the lookup is a
  // convenience, not a source of truth.
  useEffect(() => {
    const raw = form.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) { setClientFound(false); return; }
    const myTick = ++emailLookupRef.current;
    const t = setTimeout(() => {
      if (myTick !== emailLookupRef.current) return;
      try {
        const store = JSON.parse(localStorage.getItem(returnKeyOf(initialSalon.id)) || "{}");
        const hit = store[raw];
        if (!hit) { setClientFound(false); return; }
        setClientFound(hit.firstName || true);
        setForm(f => ({
          ...f,
          firstName: f.firstName || hit.firstName || "",
          lastName: f.lastName || hit.lastName || "",
          phone: f.phone || hit.phone || "",
        }));
      } catch { /* private mode — skip silently */ }
    }, 350);
    return () => clearTimeout(t);
  }, [form.email, initialSalon.id]);

  useEffect(() => { setKsRejected(false); }, [form.email, form.phone]);
  // Klantenstop per medewerker (26-11-2026): andere dienst of andere stylist
  // gekozen = de weigering hoort niet meer bij deze boeking.
  const ksChoiceKey = selectedServices.map(i => `${i.service?.id || ""}:${i.variant?.id || ""}:${i.staff?.id || ""}`).join("|");
  useEffect(() => { setKsRejected(false); }, [ksChoiceKey]);

  // "Niet jij?": wist ALLES wat dit toestel voor deze salon onthoudt (niet
  // alleen de getoonde persoon: anders kwam bij het volgende bezoek de
  // volgende opgeslagen persoon tevoorschijn en ging die weer in de cookie)
  // en maakt de velden leeg.
  const forgetReturningClient = () => {
    try {
      localStorage.removeItem(returnKeyOf(initialSalon.id));
      localStorage.removeItem(returnLastKeyOf(initialSalon.id));
      localStorage.removeItem(againKeyOf(initialSalon.id));
    } catch { /* private mode — skip silently */ }
    setAgainRec(null);
    forgetOnServer(initialSalon.id);
    setClientFound(false);
    setKnownDevice(false);
    setDetailsTouched({});
    setForm(f => ({ ...f, firstName: "", lastName: "", email: "", phone: "" }));
    setTimeout(() => document.getElementById("vl-f-first")?.focus(), 0);
  };

  // Zodra de klant gaat boeken: staat er niets in localStorage (nieuw toestel,
  // of Safari heeft het gewist), dan vragen we de server-cookie op. Staat er
  // wél iets maar is de cookie nog niet gezet (klant van vóór 17-11), dan
  // zetten we hem nu eenmalig. Eén keer per paginabezoek.
  const serverMemoryRef = useRef(false);
  useEffect(() => {
    // Onder de klantenstop al op de profielpagina: dan weten we vóór de
    // melding of dit toestel hier eerder boekte (iPhone wist localStorage).
    if ((mode !== "booking" && !ksOn) || reviewMode || serverMemoryRef.current) return;
    serverMemoryRef.current = true;
    const salonId = initialSalon.id;
    const local = rememberedClientOf(salonId);
    if (local) {
      let synced = null;
      try { synced = localStorage.getItem(returnSyncKeyOf(salonId)); } catch { /* skip */ }
      if (synced !== local.email) {
        // Opslag van vóór 17-11 heeft nog geen "laatste": die nu zetten, zodat
        // de gesynchroniseerd-vlag ook echt blijft staan (zie rememberOnServer).
        rememberLocally(salonId, local);
        rememberOnServer(salonId, local);
      }
      return;
    }
    fetch(`/api/rc?s=${encodeURIComponent(salonId)}`, { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        // Laatste boeking uit de cookie terug (iOS wiste localStorage).
        const ag = j && j.again;
        if (ag && typeof ag.a === "string" && AGAIN_RE.test(ag.a) && !savedAgainOf(salonId)) {
          const rec = { a: ag.a, l: ag.l || null };
          saveAgainLocally(salonId, rec);
          setAgainRec(rec);
        }
        const cl = j && j.client;
        if (!cl || !cl.firstName || !cl.email) return;
        rememberLocally(salonId, cl);
        setKnownDevice(true);
        try { localStorage.setItem(returnSyncKeyOf(salonId), cl.email); } catch { /* skip */ }
        // Alleen als de klant nog niets heeft getypt; het welkomstblok volgt
        // vanzelf via de e-mailcontrole hierboven.
        setForm(f => (f.firstName || f.lastName || f.email || f.phone)
          ? f
          : { ...f, firstName: cl.firstName, lastName: cl.lastName || "", email: cl.email, phone: cl.phone || "" });
      })
      .catch(() => { /* geen cookie of geen server (lokale dev) — niets aan de hand */ })
      .finally(() => setKsDeviceChecked(true));
  }, [mode, reviewMode, initialSalon.id, ksOn]);

  // Scroll-spy: update active tab based on which section is closest to top
  useEffect(() => {
    if (mode !== "profile") return;
    const HEADER_OFFSET = 80;
    let ticking = false;
    const onScroll = () => {
      if (ticking || isScrollingToTab.current) return;
      ticking = true;
      requestAnimationFrame(() => {
        const sections = profileSectionRefs.current;
        const sectionIds = Object.keys(sections).filter(k => sections[k]);
        let activeId = sectionIds[0];
        for (const id of sectionIds) {
          const el = sections[id];
          if (!el) continue;
          const top = el.getBoundingClientRect().top;
          if (top <= HEADER_OFFSET + 40) activeId = id;
        }
        if (activeId) setProfileTab(activeId);
        ticking = false;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, [mode]);


  // Auto-scroll the tab bar so the active tab is visible
  useEffect(() => {
    const bar = profileTabsBarRef.current;
    if (!bar) return;
    const activeBtn = bar.querySelector(`[data-tab-id="${profileTab}"]`);
    if (!activeBtn) return;
    // First tab — always snap to start
    const allBtns = bar.querySelectorAll("[data-tab-id]");
    if (allBtns.length > 0 && allBtns[0] === activeBtn) {
      bar.scrollTo({ left: 0, behavior: "smooth" });
      return;
    }
    // If the tab is already fully visible, don't scroll
    const btnLeft = activeBtn.offsetLeft;
    const btnRight = btnLeft + activeBtn.offsetWidth;
    if (btnLeft >= bar.scrollLeft && btnRight <= bar.scrollLeft + bar.offsetWidth) return;
    const scrollLeft = activeBtn.offsetLeft - bar.offsetWidth / 2 + activeBtn.offsetWidth / 2;
    bar.scrollTo({ left: Math.max(0, scrollLeft), behavior: "smooth" });
  }, [profileTab]);
  // Datumstrip op de klok van de SALON (getToday = salonNow): met de
  // apparaatklok begon de strip voor een NL-bezoeker van een Bonaire-salon na
  // middernacht al bij "morgen" en viel de laatste vensterdag weg.
  const days = getDays(windowDays, getToday());
  // De maanden die in het venster vallen, voor de sprongbalk. Het jaartal komt
  // er alleen bij als het venster over de jaargrens loopt — anders is
  // "januari" dubbelzinnig.
  const monthsInWindow = useMemo(() => {
    const out = [];
    for (const d of getDays(windowDays, getToday())) {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      if (!out.some(m => m.key === key)) out.push({ key, month: d.getMonth(), year: d.getFullYear() });
    }
    // Alleen de maanden ná de jaarwissel krijgen een jaartal. "aug sep okt nov
    // dec jan '27 feb '27" leest een stuk rustiger dan zeven keer '26/'27.
    const firstYear = out[0]?.year;
    return out.map(m => ({ ...m, label: m.year === firstYear ? MON[m.month] : `${MON[m.month]} '${String(m.year).slice(2)}` }));
    // MON in plaats van lang: dit was al goed (MON hángt alleen van lang af, dus
    // de labels vertaalden altijd al mee), maar we zetten in de array wat de
    // berekening écht leest. MON is een verwijzing naar één van drie constanten
    // uit shared.jsx — geen object dat elke render opnieuw ontstaat — dus dit
    // hertriggert niet vaker dan bij een taalwissel. getToday (salonklok)
    // ontstaat elke render opnieuw en hoort er daarom niet in; de maandlijst
    // verandert pas bij een nieuwe dag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windowDays, MON]);
  // Welke maand de balk oplicht: wat de klant zelf aanklikte, anders de maand
  // van de gekozen datum, anders de eerste maand van het venster.
  const [monthView, setMonthView] = useState(null);
  const dayStripRef = useRef(null);
  const dateStripRef = useRef(null);
  const activeMonthKey = monthView || (date ? String(date).slice(0, 7) : null) || monthsInWindow[0]?.key;
  // Welke maand staat er links in beeld? De eerste dagchip die niet meer links
  // buiten de strip valt; -8 px marge zodat een half afgesneden chip nog telt.
  const monthFromStrip = (container) => {
    if (!container) return null;
    const left = container.getBoundingClientRect().left;
    for (const chip of container.querySelectorAll("[data-month]")) {
      if (chip.getBoundingClientRect().left - left >= -8) return chip.dataset.month;
    }
    return null;
  };
  // Tijdens een geprogrammeerde sprong even niet meelezen: de balk zou anders
  // door alle tussenliggende maanden flikkeren op weg naar de bestemming.
  const jumpingRef = useRef(false);
  const jumpTimer = useRef(null);
  const scanAt = useRef(0);
  const scanTimer = useRef(null);
  const scanStripMonth = (container) => {
    const m = monthFromStrip(container);
    if (m) setMonthView(prev => (prev === m ? prev : m));
  };
  // Throttle op ~100 ms met een naloop: de balk beweegt mee tijdens het vegen
  // en corrigeert daarna nog één keer op de eindpositie.
  const handleStripScroll = (e) => {
    if (jumpingRef.current) return;
    const container = e.currentTarget;
    const now = Date.now();
    if (now - scanAt.current > 100) { scanAt.current = now; scanStripMonth(container); }
    clearTimeout(scanTimer.current);
    scanTimer.current = setTimeout(() => scanStripMonth(container), 120);
  };
  useEffect(() => () => { clearTimeout(scanTimer.current); clearTimeout(jumpTimer.current); }, []);
  const jumpToMonth = (container, key) => {
    setMonthView(key);
    // Vaste tijd i.p.v. wachten tot de doelmaand links staat: bij een sprong
    // naar de laatste maand loopt de strip tegen zijn eind aan en wordt die
    // chip nooit de linker — dan zou de synchronisatie voorgoed uit blijven.
    jumpingRef.current = true;
    clearTimeout(jumpTimer.current);
    jumpTimer.current = setTimeout(() => { jumpingRef.current = false; }, 900);
    const el = container?.querySelector(`[data-month="${key}"]`);
    // block:"nearest" — anders scrollt de hele pagina mee omhoog.
    if (el) el.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" });
  };
  
  // Booking policy: NL is the default, EN and ES are optional. Spanish falls
  // back to English, then to NL (salons from before the es column, 12-11-2026,
  // have no Spanish version yet); English falls back to NL.
  const effectivePolicy = lang === "nl"
    ? (initialSalon.booking_policy || "")
    : lang === "es"
    ? (initialSalon.booking_policy_es || initialSalon.booking_policy_en || initialSalon.booking_policy || "")
    : (initialSalon.booking_policy_en || initialSalon.booking_policy || "");

  // Check if form is complete
  // Zelfde regel als book-appointment: een ingevuld nummer telt minstens 6
  // cijfers (spaties, + en streepjes tellen niet mee; "abc" of zes spaties is
  // geen nummer). Verplicht bij de salon → leeg mag niet.
  const phoneDigitCount = (form.phone || "").replace(/[^0-9]/g, "").length;
  const phoneValid = initialSalon.phone_required
    ? phoneDigitCount >= 6
    : (!(form.phone || "").trim() || phoneDigitCount >= 6);
  const policyValid = !effectivePolicy || policyAgreed;
  // Basic email validation — lets the UI block submit with an invalid address instead of
  // sending to the server and silently failing the confirmation email.
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim());
  const canConfirm = form.firstName.trim() && form.lastName.trim() && emailValid && phoneValid && policyValid;
  // Show the user WHY the next button is disabled.
  const invalidReason = !form.firstName.trim() ? (lang === "nl" ? "Vul je voornaam in" : lang === "es" ? "Introduce tu nombre" : "Enter your first name")
    : !form.lastName.trim() ? (lang === "nl" ? "Vul je achternaam in" : lang === "es" ? "Introduce tus apellidos" : "Enter your last name")
    : !emailValid ? (lang === "nl" ? "Vul een geldig e-mailadres in" : lang === "es" ? "Introduce un correo electrónico válido" : "Enter a valid email address")
    : !phoneValid ? (!(form.phone || "").trim()
        ? (lang === "nl" ? "Telefoonnummer is verplicht bij deze salon — vul het in om te boeken" : lang === "es" ? "El teléfono es obligatorio en este salón — introdúcelo para reservar" : "Phone number is required at this salon — fill it in to book")
        : (lang === "nl" ? "Vul een geldig telefoonnummer in" : lang === "es" ? "Introduce un número de teléfono válido" : "Enter a valid phone number"))
    : !policyValid ? (lang === "nl" ? "Accepteer de voorwaarden" : lang === "es" ? "Acepta los términos" : "Please accept the terms")
    : "";
  // Dezelfde regels per veld, voor de melding onder dat veld.
  const detailsErr = {
    firstName: !form.firstName.trim() ? (lang === "nl" ? "Vul je voornaam in" : lang === "es" ? "Introduce tu nombre" : "Enter your first name") : "",
    lastName: !form.lastName.trim() ? (lang === "nl" ? "Vul je achternaam in" : lang === "es" ? "Introduce tus apellidos" : "Enter your last name") : "",
    email: !form.email.trim() ? (lang === "nl" ? "Vul je e-mailadres in" : lang === "es" ? "Introduce tu correo electrónico" : "Enter your email address")
      : !emailValid ? (lang === "nl" ? "Vul een geldig e-mailadres in" : lang === "es" ? "Introduce un correo electrónico válido" : "Enter a valid email address") : "",
    phone: phoneValid ? "" : !(form.phone || "").trim()
      ? (lang === "nl" ? "Deze salon heeft je telefoonnummer nodig voor je afspraak" : lang === "es" ? "El salón necesita tu número de teléfono para la cita" : "This salon needs your phone number for the appointment")
      : (lang === "nl" ? "Vul een geldig telefoonnummer in" : lang === "es" ? "Introduce un número de teléfono válido" : "Enter a valid phone number"),
  };
  // Lege velden pas rood na een klik op Volgende; een half ingevuld e-mailadres
  // of nummer al zodra de klant het veld verlaat.
  const showDetailsErr = (k) => !!detailsErr[k] && (detailsTried
    || ((k === "email" || k === "phone") && !!detailsTouched[k] && !!(form[k] || "").trim()));
  // Terug naar de stap = weer schoon beginnen, zonder rood.
  useEffect(() => {
    if (step !== 3) { setDetailsTried(false); setDetailsTouched({}); }
  }, [step]);

  // Multi-service helpers
  const getStaffForService = (serviceId) => {
    return (initialSalon.staff || []).filter(m =>
      (m.service_ids?.length === 0 || m.service_ids?.includes(serviceId)) &&
      (step <= 1 || isStaffAvailable(m, date))
    );
  };

  const isServiceSelected = (serviceId) => selectedServices.some(item => item.service.id === serviceId);
  
  const getServiceItem = (serviceId) => selectedServices.find(item => item.service.id === serviceId);

  // De via de teamkaart gekozen stylist, maar alleen voor een dienst die zij
  // doet (zelfde regel als staffEligibleForService) en als ze die dag werkt.
  const preferredStaffFor = (s) => {
    const m = preferredStaff;
    if (!m || !s) return null;
    if (m.service_ids && m.service_ids.length > 0 && !m.service_ids.includes(s.id)) return null;
    if (step > 1 && !isStaffAvailable(m, date)) return null;
    return m;
  };

  const toggleServiceSelection = (s) => {
    setSelectedServices(prev => {
      if (prev.find(item => item.service.id === s.id)) {
        return prev.filter(item => item.service.id !== s.id);
      }
      return [...prev, { service: s, variant: null, extras: [], staff: preferredStaffFor(s) }];
    });
  };

  const updateServiceItem = (serviceId, updates) => {
    setSelectedServices(prev => prev.map(item =>
      item.service.id === serviceId ? { ...item, ...updates } : item
    ));
  };

  const toggleExtraForService = (serviceId, extra) => {
    setSelectedServices(prev => prev.map(item => {
      if (item.service.id !== serviceId) return item;
      const has = item.extras.find(e => e.id === extra.id);
      return { ...item, extras: has ? item.extras.filter(e => e.id !== extra.id) : [...item.extras, { ...extra, qty: 1 }] };
    }));
  };

  // Per-unit extras (e.g. "broken nail ×3") — clamp to [1, max_quantity].
  const setExtraQty = (serviceId, extraId, qty) => {
    setSelectedServices(prev => prev.map(item => {
      if (item.service.id !== serviceId) return item;
      return { ...item, extras: item.extras.map(e => e.id === extraId ? { ...e, qty: Math.max(1, Math.min(qty, e.max_quantity || 10)) } : e) };
    }));
  };

  // Per-unit variants: quantity lives on the item (item.variantQty) so the
  // selected variant object itself stays pristine for id comparisons.
  const setVariantQty = (serviceId, qty) => {
    setSelectedServices(prev => prev.map(item => {
      if (item.service.id !== serviceId || !item.variant) return item;
      const max = item.variant.max_quantity || 10;
      return { ...item, variantQty: Math.max(1, Math.min(qty, max)) };
    }));
  };

  // Team accounts with 2+ staff must have a specific stylist picked per
  // service — otherwise the booking floats without attribution and doesn't
  // show up in any per-staff agenda filter (see also the server-side check
  // in book-appointment).
  const requireStaffPick = initialSalon.account_type === "team" && (initialSalon.staff || []).length > 1;
  const staffEligibleForService = (svcId) => (initialSalon.staff || []).filter(s => !s.service_ids || s.service_ids.length === 0 || s.service_ids.includes(svcId));
  // Extra's kunnen per medewerker uitstaan ("Russian manicure doet Lady niet"):
  // excluded_staff_ids op de extra. Geen lijst = iedereen voert hem uit.
  const extraAllowedFor = (e, staffId) => !(e?.excluded_staff_ids || []).includes(staffId);
  const staffEligibleForItem = (item) => staffEligibleForService(item.service.id)
    .filter(m => (item.extras || []).every(e => extraAllowedFor(e, m.id)));
  const missingStaff = requireStaffPick
    ? selectedServices.filter(item => !item.staff && staffEligibleForItem(item).length > 0)
    : [];
  // Een dienst waarvoor met deze extra's géén enkele stylist overblijft, kan de
  // server nooit accepteren (staff_required / staff_extra_excluded). Dan mag
  // Volgende niet; de hint bij de extra's legt uit wat er aan de hand is.
  const unstaffableItems = requireStaffPick
    ? selectedServices.filter(item => !item.staff && staffEligibleForItem(item).length === 0)
    : [];
  const canProceedStep1 = selectedServices.length > 0
    && selectedServices.every(item => !item.service.variants?.length || item.variant)
    && missingStaff.length === 0
    && unstaffableItems.length === 0;
  const missingVariants = selectedServices.filter(item => item.service.variants?.length > 0 && !item.variant);

  // Category filtering
  const categories = initialSalon.categories || [];
  // Hoofdcategorieën (05-12-2026). Filterwaarde: "all", een categorie-id of
  // "g:"+hoofdcategorie-id. Zonder hoofdcategorieën precies het oude gedrag.
  const categoryGroups = initialSalon.categoryGroups || [];
  const filteredServices = servicesForFilter(initialSalon.services, categories, activeCategory);
  // Tweede, lichtere rij onder de gewone knoppen: alleen bij een gekozen
  // hoofdcategorie met 2+ categorieën (chipRows).
  const renderSubCats = (row2, active, onPick, small) => row2 && (
    <div data-sub-cats style={{ borderTop: `1px solid ${c.inputBorder}`, paddingTop: small ? 7 : 8, marginTop: small ? -2 : -4, marginBottom: small ? 8 : 10 }}>
      <ChipScroller lang={lang} c={c} size={small ? 22 : 24} step={160} gap={4} paddingBottom={2}>
        {row2.map(r => {
          const on = active === r.id;
          return (
            <button key={r.id} type="button" data-sub-cat={r.id} aria-pressed={on} onClick={() => onPick(r.id)}
              style={{ flexShrink: 0, padding: small ? "5px 10px" : "6px 12px", borderRadius: 8, cursor: "pointer", whiteSpace: "nowrap", fontFamily: "inherit",
                fontSize: small ? 11 : 11.5, fontWeight: on ? 600 : 500, background: on ? `${accent}1a` : "transparent",
                border: `1px solid ${on ? `${accent}59` : "transparent"}`, color: on ? accentText : c.textSub, transition: "all 0.2s" }}>
              {r.label}
            </button>
          );
        })}
      </ChipScroller>
    </div>
  );

  // Get active discount codes
  // Let op: dit zijn uitsluitend de PUBLIEKE codes van de salon. Persoonlijke
  // verjaardagscodes zitten sinds de fix van het lek bewust niet meer in deze
  // payload (de codestring verklapte het e-mailadres van de klant en iedere
  // bezoeker kon hem inwisselen). Een code die hier níét in staat is dus niet
  // per definitie ongeldig — hij kan persoonlijk zijn. Zie checkPersonalCode().
  const activeCodes = (initialSalon.discount_codes || []).filter(dc => dc.active);

  // Teksten rond de kortingscode. Bewust hier en niet in het T-register in
  // shared.jsx: dat bestand is in deze ronde van iemand anders. Zelfde
  // nl/en/es-dekking als de rest van de pagina.
  const dcT = {
    haveCode: lang === "es" ? "¿Tienes un código de descuento?" : lang === "nl" ? "Heb je een kortingscode?" : "Have a discount code?",
    checking: lang === "es" ? "Comprobando…" : lang === "nl" ? "Controleren…" : "Checking…",
    needEmail: lang === "es"
      ? "Introduce primero tu correo electrónico: un código personal está vinculado a tu dirección."
      : lang === "nl"
        ? "Vul eerst je e-mailadres in — een persoonlijke code is aan jouw adres gekoppeld."
        : "Please enter your email address first — a personal code is tied to your address.",
    checkFailed: lang === "es"
      ? "Ahora mismo no hemos podido comprobar el código. Inténtalo de nuevo en un momento."
      : lang === "nl"
        ? "We konden de code even niet controleren. Probeer het zo opnieuw."
        : "We couldn't check that code right now. Please try again in a moment.",
    emailChanged: lang === "es"
      ? "Has cambiado tu correo electrónico, así que hemos quitado el código personal. Vuelve a introducirlo."
      : lang === "nl"
        ? "Je e-mailadres is gewijzigd, dus de persoonlijke code is eraf gehaald. Voer hem opnieuw in."
        : "Your email address changed, so the personal code was removed. Please enter it again.",
  };

  // Controleer een niet-publieke code bij de server. De RPC geeft alleen
  // {code, amount, type} terug bij een exacte match op code én e-mailadres —
  // nooit het adres zelf, nooit een lijst — en doet exact dezelfde toets als
  // book-appointment, zodat de pagina en de server niet uiteen kunnen lopen.
  const checkPersonalCode = async (code) => {
    const email = form.email.trim();
    // Het e-mailadres staat in dezelfde stap als dit veld, maar hoeft nog niet
    // ingevuld te zijn. Zonder adres heeft de RPC geen enkele kans op een match:
    // dan liever meteen uitleggen wat er ontbreekt dan "ongeldige code" roepen.
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setDiscountError(dcT.needEmail);
      return;
    }
    setDiscountChecking(true);
    try {
      const { data, error } = await supabase.rpc("validate_birthday_discount", {
        p_slug: initialSalon.slug,
        p_code: code,
        p_email: email,
      });
      // returns table(...) → altijd een array; leeg = geen match.
      const hit = Array.isArray(data) ? data[0] : data;
      if (error) {
        // Een netwerk-/serverfout is iets anders dan een foute code. "Ongeldige
        // code" zou de klant een code laten weggooien die gewoon klopt.
        console.error("validate_birthday_discount error:", error);
        setDiscountError(dcT.checkFailed);
      } else if (hit) {
        setAppliedDiscount({
          code: hit.code,
          // numeric komt soms als string over de wire; getPrice() rekent ermee.
          amount: Number(hit.amount),
          type: hit.type || "percent",
          // Alleen geldig voor dít adres — zie de useEffect hieronder.
          personalEmail: email.toLowerCase(),
          // Stempelkaart per teamlid: code hoort bij één stylist en geldt
          // alleen voor haar behandelingen (getPrice + book-appointment).
          staffId: hit.staff_id || null,
          staffName: hit.staff_name || "",
        });
        setDiscountCode("");
      } else {
        setDiscountError(t.invalidCode);
      }
    } catch (e) {
      console.error("validate_birthday_discount failed:", e);
      setDiscountError(dcT.checkFailed);
    } finally {
      setDiscountChecking(false);
    }
  };

  // Apply discount code - called on input change for instant feedback
  const applyDiscountCode = (code = discountCode) => {
    setDiscountError("");
    if (!code.trim() || discountChecking) return;
    const found = activeCodes.find(dc => dc.code.toUpperCase() === code.toUpperCase());
    if (found) {
      setAppliedDiscount(found);
      setDiscountCode("");
    } else {
      // Geen publieke code → kan een persoonlijke verjaardagscode zijn. Pas als
      // ook de server hem niet kent volgt de "ongeldige code"-melding.
      checkPersonalCode(code.trim().toUpperCase());
    }
  };

  // Auto-apply discount when code matches
  const handleDiscountInput = (value) => {
    const upperVal = value.toUpperCase();
    setDiscountCode(upperVal);
    setDiscountError("");
    // Auto-apply if exact match found — compare both sides uppercased to match the
    // behaviour of applyDiscountCode (owner may have stored mixed-case codes).
    // Bewust ALLEEN voor publieke codes: een persoonlijke code controleren kost
    // een serverrondje, en dat bij elke toetsaanslag afvuren is zowel traag als
    // een gratis manier om codes te raden. Die gaat via de knop/Enter.
    const found = activeCodes.find(dc => (dc.code || "").toUpperCase() === upperVal);
    if (found) {
      setAppliedDiscount(found);
      setDiscountCode("");
    }
  };

  // Een persoonlijke code hoort bij precies één e-mailadres. Wie de code
  // toepast en daarna zijn adres nog aanpast, zou anders pas bij het versturen
  // stranden op discount_not_yours (403) — met de korting al in het getoonde
  // totaal. Zodra het adres afwijkt van het adres waarmee de code is
  // gevalideerd, halen we de korting er dus meteen weer af.
  useEffect(() => {
    if (!appliedDiscount?.personalEmail) return;
    if (form.email.trim().toLowerCase() === appliedDiscount.personalEmail) return;
    setAppliedDiscount(null);
    setDiscountError(dcT.emailChanged);
    setDiscountFieldOpen(true);
    // dcT.emailChanged is een string die alleen met de taal meeverandert, dus
    // hem in de deps zetten kost niets en houdt de lint schoon.
  }, [form.email, appliedDiscount, dcT.emailChanged]);

  // Eén implementatie van het kortingsveld voor de desktop- en de mobiele
  // kolom; alleen de knop-padding verschilt. Bewust een gewone functie (geen
  // component): als component zou React hem bij elke render opnieuw mounten en
  // verliest het invoerveld zijn focus na één letter.
  const renderDiscountField = (btnPadding) => {
    if (appliedDiscount) return null;
    // Heeft de salon geen enkele publieke code, dan is het veld voor bijna
    // iedere bezoeker zinloos — maar niet voor de klant die net een
    // verjaardagscode per mail kreeg. Het veld helemaal verbergen maakt die
    // code onbruikbaar (dat was de bug), het altijd tonen zet bij elke andere
    // salon een leeg vakje in de weg. Het enige signaal dat hier écht antwoord
    // op zou geven — birthday_email_enabled — zit niet in de publieke payload
    // (niet in de view public_salons, en App.jsx geeft alleen een vaste
    // whitelist door), en beide bestanden zijn van iemand anders. Vandaar de
    // tussenweg: dichtgeklapt achter een linkje, één klik en het staat er.
    if (activeCodes.length === 0 && !discountFieldOpen) {
      return (
        <div style={{ marginBottom: 20 }}>
          <button
            type="button"
            onClick={() => setDiscountFieldOpen(true)}
            style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "inherit", fontSize: 12, color: c.textSub, textDecoration: "underline" }}
          >
            {dcT.haveCode}
          </button>
        </div>
      );
    }
    return (
      <div style={{ marginBottom: 20 }}>
        <SL>{t.enterDiscountCode}</SL>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            className="input-field"
            placeholder={t.discountCode}
            value={discountCode}
            onChange={e => handleDiscountInput(e.target.value)}
            // Enter is voor een codeveld de natuurlijke bevestiging. Het veld
            // staat buiten het <form>, dus dit verstuurt niets per ongeluk.
            onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); applyDiscountCode(); } }}
            style={{ flex: 1, fontFamily: "monospace" }}
          />
          <button className="btn-ghost" style={{ padding: btnPadding }} disabled={discountChecking} onClick={() => applyDiscountCode()}>
            {discountChecking ? dcT.checking : t.applyCode}
          </button>
        </div>
        {discountError && <div style={{ fontSize: 11, color: "#f87171", marginTop: 6 }}>{discountError}</div>}
      </div>
    );
  };

  // Stap Gegevens, één implementatie voor desktop en telefoon (gewone functie,
  // geen component — zelfde reden als hierboven). Naam eerst, dan e-mail: zo
  // vult iedereen een formulier in. De terugkeer-check op het e-mailadres
  // werkt nog steeds; die vult alleen velden die nog leeg zijn. Labels staan
  // boven de velden, zodat ook na het typen zichtbaar blijft welk veld wat is.
  // A real <form> + name/autocomplete attributes: iOS and Android only
  // reliably offer contact AutoFill inside an actual form whose fields they
  // can identify. The honeypot stays LAST — in front it broke Safari's
  // field-group detection (silently killed autofill for returning clients).
  const renderDetailsForm = () => {
    const label = (id, text, hint) => (
      <label htmlFor={id} style={{ display: "block", fontSize: 12, fontWeight: 500, color: c.textSub, marginBottom: 6 }}>
        {text}{hint && <span style={{ fontWeight: 400, color: c.textMuted }}> ({hint})</span>}
      </label>
    );
    const err = (k) => showDetailsErr(k)
      ? <div id={`vl-err-${k}`} style={{ fontSize: 11, color: c.danger, lineHeight: 1.4, marginTop: 6 }}>{detailsErr[k]}</div>
      : null;
    const bad = (k) => showDetailsErr(k) || (k === "phone" && phoneError);
    const fieldProps = (k) => ({
      "aria-invalid": bad(k) || undefined,
      "aria-describedby": showDetailsErr(k) ? `vl-err-${k}` : undefined,
      style: bad(k) ? { borderColor: c.danger } : undefined,
    });
    const touch = (k) => () => setDetailsTouched(s => (s[k] ? s : { ...s, [k]: true }));
    return (
      <form autoComplete="on" onSubmit={e => e.preventDefault()} style={{ display: "flex", flexDirection: "column", gap: 14, marginBottom: 20 }}>
        {clientFound && (
          <div style={{ background: `${accent}12`, border: `1px solid ${accent}30`, borderRadius: 12, padding: "10px 14px", display: "flex", alignItems: "center", gap: 10 }}>
            <NavIcon name="wave" size={18} color={accentText} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 500, color: accentText }}>{t.welcomeBackClient}{typeof clientFound === "string" ? `, ${clientFound}` : ""}!</div>
              <div style={{ fontSize: 10, color: c.textSub, lineHeight: 1.4 }}>{t.foundYourDetails}</div>
            </div>
            <button type="button" onClick={forgetReturningClient} style={{ flexShrink: 0, background: "none", border: "none", padding: "8px 2px", fontFamily: "inherit", fontSize: 11, fontWeight: 500, color: accentText, textDecoration: "underline", textUnderlineOffset: 2, cursor: "pointer" }}>{t.notYouClient}</button>
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            {label("vl-f-first", t.firstName)}
            <input id="vl-f-first" className="input-field" type="text" name="given-name" autoComplete="given-name" value={form.firstName} onChange={e => setForm(f => ({...f, firstName: e.target.value}))} {...fieldProps("firstName")} />
            {err("firstName")}
          </div>
          <div style={{ minWidth: 0 }}>
            {label("vl-f-last", t.lastName)}
            <input id="vl-f-last" className="input-field" type="text" name="family-name" autoComplete="family-name" value={form.lastName} onChange={e => setForm(f => ({...f, lastName: e.target.value}))} {...fieldProps("lastName")} />
            {err("lastName")}
          </div>
        </div>
        <div>
          {label("vl-f-email", t.email)}
          <input id="vl-f-email" className="input-field" type="email" name="email" autoComplete="email" inputMode="email" autoCapitalize="none" value={form.email} onChange={e => setForm(f => ({...f, email: e.target.value}))} onBlur={touch("email")} {...fieldProps("email")} />
          {err("email")}
          <EmailTypoHint value={form.email} onFix={v => setForm(f => ({ ...f, email: v }))} lang={lang} c={c} accent={accent} style={{ margin: "6px 0 0" }} />
        </div>
        <div>
          {label("vl-booking-phone", t.phone, initialSalon.phone_required ? t.required : t.optional)}
          <input id="vl-booking-phone" className="input-field" type="tel" name="tel" autoComplete="tel" inputMode="tel" value={form.phone} onChange={e => { setPhoneError(false); setForm(f => ({...f, phone: e.target.value})); }} onBlur={touch("phone")} {...fieldProps("phone")} />
          {phoneError ? (
            <div style={{ fontSize: 11, color: c.danger, lineHeight: 1.4, marginTop: 6 }}>
              {lang === "nl" ? "Vul eerst je telefoonnummer in — deze salon heeft het nodig voor je afspraak." : lang === "es" ? "Introduce primero tu número de teléfono — el salón lo necesita para tu cita." : "Please fill in your phone number first — this salon needs it for your appointment."}
            </div>
          ) : err("phone")}
        </div>
        <div>
          {label("vl-f-notes", t.allergies, t.allergiesOptional)}
          <input id="vl-f-notes" className="input-field" autoComplete="off" value={form.allergies} onChange={e => setForm(f => ({...f, allergies: e.target.value}))} />
          <div style={{ fontSize: 10, color: c.textMuted, marginTop: 6, lineHeight: 1.5 }}>{t.allergyDisclaimer}</div>
        </div>
        {/* Verjaardag — alleen als de salon het aanzet (Instellingen →
            Verjaardagsmail). Geen autoFocus (iOS opent anders de picker). */}
        {initialSalon.ask_birthday_on_booking && (
          <div>
            {label("vl-f-bday", t.birthday, t.allergiesOptional)}
            <input id="vl-f-bday" className="input-field" type="date" name="bday" autoComplete="bday" max={new Date().toISOString().slice(0, 10)} value={form.birthday} onChange={e => setForm(f => ({...f, birthday: e.target.value}))} />
            <div style={{ fontSize: 10, color: c.textMuted, marginTop: 6, lineHeight: 1.5 }}>{t.birthdayHint}</div>
          </div>
        )}
        {/* Honeypot — invisible to real users, bots fill it. Offscreen
            positioning beats display:none (savvier bots skip hidden inputs).
            tabIndex=-1 keeps keyboard users out. Kept LAST (autofill). */}
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          value={form.website}
          onChange={e => setForm(f => ({...f, website: e.target.value}))}
          style={{ position: "absolute", left: "-9999px", width: 1, height: 1, opacity: 0, pointerEvents: "none" }}
        />
      </form>
    );
  };

  // Provisional pricing while no variant is chosen yet: fall back to the
  // CHEAPEST variant instead of the (often 0) parent price, so step 1 shows
  // "Vanaf €30.00" rather than a misleading €0.00. Once every variant-service
  // has a variant picked (enforced before step 2) these equal the exact values.
  // Per-medewerker prijs (staff_service_prices): gekozen medewerker met een
  // afwijkende prijs voor deze dienst/variant → die prijs; anders standaard.
  // "Geen voorkeur" rekent altijd de standaardprijs (spiegelt de server).
  const staffPriceFor = (staff, serviceId, variantId) => {
    const row = (staff?.price_overrides || []).find(o => o.service_id === serviceId && (o.variant_id || null) === (variantId || null));
    const p = row ? parseFloat(row.price) : NaN;
    return Number.isFinite(p) ? p : null;
  };
  const itemBasePrice = (item) => {
    if (item.variant) {
      const ov = item.staff ? staffPriceFor(item.staff, item.service.id, item.variant.id) : null;
      return (ov ?? parseFloat(item.variant.price)) * (item.variant.per_unit ? (item.variantQty || 1) : 1);
    }
    const ov = item.staff ? staffPriceFor(item.staff, item.service.id, null) : null;
    if (ov != null) return ov;
    const vs = item.service.variants || [];
    if (vs.length > 0) return Math.min(...vs.map(v => parseFloat(v.price)));
    return parseFloat(item.service.price || 0);
  };
  const itemBaseDuration = (item) => {
    if (item.variant) return item.variant.duration;
    const vs = (item.service.variants || []).map(v => parseInt(v.duration)).filter(d => Number.isFinite(d) && d > 0);
    if (vs.length > 0) return Math.min(...vs);
    return item.service.duration || 0;
  };
  // Extras can carry their own time (e.g. removal or intricate design =
  // +30 min); per-unit extras count × quantity. Quick add-ons without a
  // duration contribute 0 — exactly the old behaviour.
  const itemExtrasDuration = (item) => (item.extras || []).reduce((s, e) => s + (parseInt(e.duration) || 0) * (e.per_unit ? (e.qty || 1) : 1), 0);
  // Duur van één dienst in de slotberekening — exact zoals book-appointment
  // hem optelt (stap 6): variant- of dienstduur + extra's, 0 mag. Hier stond
  // `|| 30`: een dienst van 0 minuten telde dan als 30 en verborg geldige
  // sloten vlak voor sluitingstijd (en verschoof de deelvensters).
  const itemSlotDuration = (item) => (parseInt(item.variant ? item.variant.duration : item.service.duration) || 0) + itemExtrasDuration(item);
  const hasUnchosenVariant = selectedServices.some(it => (it.service.variants || []).length > 0 && !it.variant);
  // "Vanaf €30.00" prefix for totals while any variant is still unchosen.
  const fromPrefix = hasUnchosenVariant ? (lang === "nl" ? "vanaf " : lang === "es" ? "desde " : "from ") : "";
  // Product helpers — name in the visitor's language + running total of the
  // client's product selection. Products count toward the price (and the
  // discount, mirroring the server) but never toward the duration.
  const prodNameOf = (p) => lang === "nl" ? (p.name_nl || p.name_en) : lang === "es" ? (p.name_es || p.name_en || p.name_nl) : (p.name_en || p.name_nl);
  // De gekozen producten als lijst. De bevestigingsstap somde alleen de
  // BEHANDELINGEN op terwijl getPrice() de producten wel meetelde: de klant zag
  // een dienst van 58 en een totaal van 62 zonder te kunnen zien waar die 4
  // vandaan kwam. In de bevestigingsmail stonden ze wel.
  const chosenProducts = () => Object.entries(productSel)
    .filter(([, q]) => q > 0)
    .map(([pid, q]) => {
      const p = (initialSalon.products || []).find(x => x.id === pid);
      return p ? { p, qty: q } : null;
    })
    .filter(Boolean);
  const productsTotal = () => Object.entries(productSel).reduce((s, [pid, q]) => {
    const p = (initialSalon.products || []).find(x => x.id === pid);
    return s + (p ? (parseFloat(p.price) || 0) * q : 0);
  }, 0);
  // Afbakening van een code (sinds 11-10-2026), exact zoals book-appointment:
  //   - staffId (stempelkaart per teamlid): alleen de behandelingen die zíj doet;
  //   - service_ids (eigenaarcode): alleen die behandelingen;
  //   - valid_from / valid_until (eigenaarcode): alleen voor een AFSPRAAKdatum
  //     in die periode. Buiten de periode staat de code er wel, maar telt hij
  //     niet mee en zegt de pagina waarom — de server weigert hem dan ook.
  const isDay = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const discountSvcIds = (d) => (Array.isArray(d?.service_ids) ? d.service_ids.filter(x => typeof x === "string" && x) : []);
  const discountDateOk = (d) => !d || ((!isDay(d.valid_from) || date >= d.valid_from) && (!isDay(d.valid_until) || date <= d.valid_until));
  const discountRestricted = (d) => !!(d && (d.staffId || discountSvcIds(d).length > 0));
  // Het bedrag waar een beperkte code op geldt: alleen de delen die er recht op hebben.
  const discountEligibleTotal = () => {
    const ids = discountSvcIds(appliedDiscount);
    return selectedServices
      .filter(item => (!appliedDiscount?.staffId || item.staff?.id === appliedDiscount.staffId)
        && (ids.length === 0 || ids.includes(item.service.id)))
      .reduce((sum, item) => sum + itemBasePrice(item) + item.extras.reduce((s, e) => s + parseFloat(e.price || 0) * (e.per_unit ? (e.qty || 1) : 1), 0), 0);
  };
  const getPrice = () => {
    let total = selectedServices.reduce((sum, item) => {
      const extrasTotal = item.extras.reduce((s, e) => s + parseFloat(e.price || 0) * (e.per_unit ? (e.qty || 1) : 1), 0);
      return sum + itemBasePrice(item) + extrasTotal;
    }, 0) + productsTotal();
    if (appliedDiscount && discountDateOk(appliedDiscount)) {
      if (discountRestricted(appliedDiscount)) {
        // Zelfde rekenregel als de server: alleen de delen die er recht op
        // hebben; producten en de rest blijven vol geprijsd. Een vast bedrag
        // hooguit tot wat er onder de code valt.
        const elig = discountEligibleTotal();
        const off = appliedDiscount.type === "percent" ? elig * appliedDiscount.amount / 100 : Math.min(appliedDiscount.amount, elig);
        total = Math.max(0, total - off);
      } else if (appliedDiscount.type === "percent") {
        total = Math.max(0, total * (1 - appliedDiscount.amount / 100));
      } else {
        total = Math.max(0, total - appliedDiscount.amount);
      }
    }
    return total;
  };
  const getOriginalPrice = () => {
    return selectedServices.reduce((sum, item) => {
      const extrasTotal = item.extras.reduce((s, e) => s + parseFloat(e.price || 0) * (e.per_unit ? (e.qty || 1) : 1), 0);
      return sum + itemBasePrice(item) + extrasTotal;
    }, 0) + productsTotal();
  };
  // Werkt de gekozen code op dit moment echt (iets afgeprijsd)? Doorgestreepte
  // oude prijzen alleen dan — een beperkte code buiten zijn periode of zonder
  // passende behandeling streepte anders dezelfde prijs door.
  const discountOn = () => !!appliedDiscount && getPrice() < getOriginalPrice() - 0.005;
  // Eén regel uitleg onder de code: waar hij op geldt, of waarom hij (nog) niet
  // meetelt. null = niets te melden (gewone code op de hele boeking).
  const fmtDay = (d) => {
    try {
      return new Date(d + "T12:00:00Z").toLocaleDateString(dateLocale(lang), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    } catch { return d; }
  };
  const discountNote = () => {
    const d = appliedDiscount;
    if (!d) return null;
    if (!discountDateOk(d)) {
      const from = isDay(d.valid_from) ? fmtDay(d.valid_from) : null;
      const until = isDay(d.valid_until) ? fmtDay(d.valid_until) : null;
      // "Kies een datum in die periode" is alleen eerlijk als dat ook kan. Is de
      // actie al voorbij (salontijd), of begint hij pas ná het laatste boekbare
      // dag, dan zeggen we dat — anders zoekt de klant naar een datum die niet
      // bestaat (review 11-10).
      const today = fmt(getToday());
      const lastBookable = (() => { const x = new Date(today + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + maxAdvanceDays); return x.toISOString().slice(0, 10); })();
      if (isDay(d.valid_until) && d.valid_until < today) {
        return { warn: true, text: lang === "nl" ? `Deze actie is afgelopen (hij gold voor afspraken t/m ${until}).` : lang === "es" ? `Esta promoción ha terminado (valía para citas hasta el ${until}).` : `This promotion has ended (it was valid for appointments up to ${until}).` };
      }
      if (isDay(d.valid_from) && d.valid_from > lastBookable) {
        return { warn: true, text: lang === "nl" ? `Deze code geldt pas voor afspraken vanaf ${from}; zo ver vooruit kun je nog niet boeken.` : lang === "es" ? `Este código vale para citas a partir del ${from}; todavía no se puede reservar con tanta antelación.` : `This code is for appointments from ${from}; you can't book that far ahead yet.` };
      }
      const span = from && until
        ? (lang === "nl" ? `van ${from} t/m ${until}` : lang === "es" ? `del ${from} al ${until}` : `from ${from} to ${until}`)
        : from ? (lang === "nl" ? `vanaf ${from}` : lang === "es" ? `a partir del ${from}` : `from ${from}`)
          : (lang === "nl" ? `tot en met ${until}` : lang === "es" ? `hasta el ${until}` : `up to ${until}`);
      return { warn: true, text: lang === "nl" ? `Deze code geldt alleen voor afspraken ${span}. Kies een datum in die periode om de korting te krijgen.` : lang === "es" ? `Este código solo vale para citas ${span}. Elige una fecha en ese periodo para obtener el descuento.` : `This code is only valid for appointments ${span}. Pick a date in that period to get the discount.` };
    }
    if (d.staffId) {
      return discountEligibleTotal() > 0
        ? { warn: false, text: lang === "nl" ? `Korting geldt op je behandeling(en) bij ${d.staffName}.` : lang === "es" ? `El descuento se aplica a tus tratamientos con ${d.staffName}.` : `Discount applies to your treatment(s) with ${d.staffName}.` }
        : { warn: true, text: lang === "nl" ? `Deze code geldt alleen bij ${d.staffName} — kies haar bij je behandeling om de korting te krijgen.` : lang === "es" ? `Este código solo vale con ${d.staffName}: elígela para tu tratamiento para obtener el descuento.` : `This code is only valid with ${d.staffName} — pick her for your treatment to get the discount.` };
    }
    const ids = discountSvcIds(d);
    if (ids.length === 0) return null;
    const join = (arr) => arr.length <= 1 ? (arr[0] || "") : arr.slice(0, -1).join(", ") + (lang === "nl" ? " en " : lang === "es" ? " y " : " and ") + arr[arr.length - 1];
    const picked = selectedServices.filter(item => ids.includes(item.service.id)).map(item => svcName(item.service));
    // Alleen "geldt op" als er ook iets áf gaat: een gratis behandeling in de
    // code levert niets op, en de server weigert de boeking dan
    // (discount_service_mismatch) — dan hier de waarschuwing, niet "geldt op".
    if (picked.length > 0 && discountEligibleTotal() > 0) {
      return { warn: false, text: lang === "nl" ? `Korting geldt op ${join(picked)}.` : lang === "es" ? `El descuento se aplica a ${join(picked)}.` : `Discount applies to ${join(picked)}.` };
    }
    // Alleen behandelingen die op deze pagina bestaan noemen (verborgen of
    // verwijderde diensten staan niet in de publieke lijst).
    const all = (initialSalon.services || []).filter(s => ids.includes(s.id)).map(svcName).filter(Boolean);
    return { warn: true, text: all.length
      ? (lang === "nl" ? `Deze code geldt alleen voor ${join(all)}.` : lang === "es" ? `Este código solo vale para ${join(all)}.` : `This code is only valid for ${join(all)}.`)
      : (lang === "nl" ? "Deze code geldt niet voor de gekozen behandeling." : lang === "es" ? "Este código no vale para el tratamiento elegido." : "This code doesn't apply to the chosen treatment.") };
  };
  const getDuration = () => {
    return selectedServices.reduce((sum, item) => sum + itemBaseDuration(item) + itemExtrasDuration(item), 0);
  };
  const getServiceLabel = () => {
    return selectedServices.map(item => {
      let label = svcName(item.service);
      if (item.variant) label += " — " + (lang === "nl" ? item.variant.name_nl : lang === "es" ? (item.variant.name_es || item.variant.name_en || item.variant.name_nl) : (item.variant.name_en || item.variant.name_nl)) + (item.variant.per_unit && (item.variantQty || 1) > 1 ? ` ×${item.variantQty}` : "");
      if (item.staff) label += ` (${item.staff.name})`;
      return label;
    }).join(" + ");
  };
  const getAllExtrasFlat = () => {
    return selectedServices.flatMap(item => item.extras);
  };

  const reset = () => { setMode("profile"); setStep(hasLocations ? 0 : 1); setSelectedServices([]); setPreferredStaff(null); setProductSel({}); setTime(null); setDone(false); setPrepayInfo(null); setBookedAppointmentId(null); setSubmitting(false); setSlotsRefreshKey(k => k + 1); setClientNoShows(0); { const rc = rememberedClientOf(initialSalon.id); setForm({ firstName: "", lastName: "", email: "", phone: "", payment: "on-arrival", allergies: "", birthday: "", website: "", ...rc }); setClientFound(rc ? rc.firstName : false); } setPolicyAgreed(false); setAppliedDiscount(null); setDiscountCode(""); if (hasLocations) setSelectedLocation(null); setWaitlistOpen(false); setWaitlistDone(false); setWaitlistNotes(""); setWaitlistError(""); setKsRejected(false); };

  // Alleen een dag die nog boekbare tijden heeft (vol, niet dicht) kan op de
  // wachtlijst: een dag zonder tijd — gesloten, of vandaag na de laatste slot —
  // komt nooit vrij. waitlist-notify weigert zo'n dag ook.
  const waitlistDayOk = (ds) => !!ds && getAvailableTimes(ds).length > 0;

  // Seed the day multi-select when the waitlist modal opens (with the day the
  // customer was looking at), and clear it when it closes.
  useEffect(() => {
    if (waitlistOpen) setWaitlistDates(waitlistDayOk(date) ? [date] : []);
    else setWaitlistDates([]);
    // `date` ontbreekt bewust, ook al leest de regel hierboven hem. Toevoegen
    // zou hier juist een bug máken: dan wist elke dagkeuze binnen de modal de
    // lijst die de klant daar net staat aan te vinken, en houdt hij nooit meer
    // dan één dag over. `date` is alleen bedoeld als STARTwaarde op het moment
    // van openen, en op dat moment is de closure vers — waitlistOpen flipt in
    // dezelfde render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitlistOpen]);

  const toggleWaitlistDate = (ds) =>
    setWaitlistDates(prev => prev.includes(ds) ? prev.filter(x => x !== ds) : [...prev, ds].sort());

  // Submit a waitlist entry — ONE row per chosen day, so the customer can ask
  // to be told about several specific days at once. If the client hasn't
  // filled in their name yet (they haven't been through step 3), we require it
  // in the modal; otherwise we prefill from `form`.
  //
  // Sinds 05-10-2026 maakt de edge function waitlist-notify de rijen zelf aan
  // (service role): anoniem rechtstreeks in `waitlist` schrijven kan niet meer,
  // en de functie mailt alleen voor rijen die ze echt aanmaakte (geen open
  // mailrelais). Ze slaat een dag over waarvoor dit adres al wacht. Pas bij
  // {success:true} tonen we de bevestiging.
  const waitlistPhoneMsg = lang === "nl" ? "Vul je telefoonnummer in" : lang === "es" ? "Introduce tu número de teléfono" : "Please enter your phone number";
  const submitWaitlist = async () => {
    if (waitlistSubmitting) return;
    const dates = (waitlistDates.length ? waitlistDates : (waitlistDayOk(date) ? [date] : []));
    if (!dates.length) { setWaitlistError(T[lang].waitlistNoDate); return; }
    const first = form.firstName.trim();
    const last = form.lastName.trim();
    const email = form.email.trim().toLowerCase();
    if (!first || !last || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setWaitlistError(T[lang].waitlistSubmitError);
      return;
    }
    // Honour the salon's "phone required" setting here too — zelfde regel als
    // waitlist-notify en het boekingsformulier: minstens 6 cijfers.
    if (initialSalon.phone_required && (form.phone || "").replace(/[^0-9]/g, "").length < 6) {
      setWaitlistError(waitlistPhoneMsg);
      return;
    }
    setWaitlistSubmitting(true);
    setWaitlistError("");
    // Pick the first selected service's staff (if any) as the anchor — the
    // owner can still fulfil with any stylist later. service_ids is best-effort
    // context for the owner.
    const staffId = selectedServices.find(s => s.staff)?.staff?.id || null;
    const serviceIds = selectedServices.map(s => s.service?.id).filter(Boolean);
    let ok = false;
    let code = "";
    // Klantenstop per medewerker (26-11-2026): staff_ids alleen als een
    // stylistregel meespeelde (zelfde regel als bij boeken).
    let wlStaffIds = [];
    try {
      const { data, error } = await supabase.functions.invoke("waitlist-notify", {
        body: {
          owner_id: initialSalon.owner_id,
          client_name: `${first} ${last}`,
          client_email: email,
          client_phone: form.phone?.trim() || null,
          dates,
          service_ids: serviceIds.length ? serviceIds : null,
          staff_id: staffId,
          notes: waitlistNotes.trim() || null,
          lang,
        },
      });
      if (error) {
        // Niet-2xx: de foutcode zit in de body (zelfde patroon als bij boeken).
        try {
          if (error.context && typeof error.context.json === "function") {
            const body = await error.context.json();
            code = String(body?.error || "");
            if (Array.isArray(body?.staff_ids)) wlStaffIds = body.staff_ids.map(String);
          }
        } catch { /* geen leesbare body — algemene melding */ }
      } else {
        // Alleen de nieuwe functie meldt `inserted` (aantal aangemaakte rijen,
        // 0 = wacht al op die dagen). De oude gaf {success:true} zonder iets op
        // te slaan; dat tonen we nooit als gelukt.
        ok = !!data?.success && typeof data?.inserted === "number";
      }
    } catch (e) { console.error("waitlist-notify failed:", e); }
    setWaitlistSubmitting(false);
    // Klantenstop per medewerker (26-11-2026): noem de gekozen stylist als
    // haar regel meespeelde; zonder staff_ids blijft de salonbrede tekst.
    let wlStaffMsg = "";
    if (!ok && code === "new_clients_paused" && wlStaffIds.length > 0) {
      const chosen = staffId ? (initialSalon.staff || []).find(m => String(m.id) === String(staffId)) : null;
      const already = lang === "nl"
        ? "Ben je al klant? Gebruik dan het e-mailadres dat de salon van je heeft. Heeft de salon alleen je telefoonnummer, dan werkt dat ook."
        : lang === "es"
          ? "¿Ya eres cliente? Usa el correo electrónico que el salón tiene de ti. Si el salón solo tiene tu número de teléfono, también sirve."
          : "Already a client? Use the email address the salon has for you. If the salon only has your phone number, that works too.";
      if (chosen && wlStaffIds.includes(String(chosen.id))) {
        wlStaffMsg = `${ksStaffSentence(chosen)}${lang === "nl" ? ", ook via de wachtlijst." : lang === "es" ? ", también en la lista de espera." : ", also via the waitlist."} ${already}`;
      } else {
        wlStaffMsg = `${lang === "nl" ? "De medewerkers voor deze behandeling nemen online alleen bestaande klanten aan, ook via de wachtlijst." : lang === "es" ? "Las personas del equipo para este tratamiento solo aceptan clientes existentes online, también en la lista de espera." : "The team members for this treatment only take existing clients online, also via the waitlist."} ${already}`;
      }
    }
    if (!ok) {
      setWaitlistError(wlStaffMsg ? wlStaffMsg : code.includes("phone")
        ? waitlistPhoneMsg
        : code === "waitlist_disabled"
          ? (lang === "nl" ? "De wachtlijst is bij deze salon niet beschikbaar." : lang === "es" ? "La lista de espera no está disponible en este salón." : "The waitlist isn't available at this salon.")
          : code === "rate_limited"
            ? (lang === "nl" ? "Te veel pogingen, probeer het zo opnieuw." : lang === "es" ? "Demasiados intentos, inténtalo de nuevo en un momento." : "Too many attempts, try again in a moment.")
            // Mailplafond per adres in waitlist-notify (5 per salon, 15 in
            // totaal, per 24 uur).
            // Klantenstop (25-11-2026): ook de wachtlijst alleen voor bestaande klanten.
            : code === "new_clients_paused"
              ? (lang === "nl" ? "Deze salon neemt op dit moment geen nieuwe klanten aan, ook niet via de wachtlijst. Ben je al klant? Gebruik dan het e-mailadres dat de salon van je heeft. Heeft de salon alleen je telefoonnummer, dan werkt dat ook." : lang === "es" ? "Este salón no acepta clientes nuevos en este momento, tampoco en la lista de espera. ¿Ya eres cliente? Usa el correo electrónico que el salón tiene de ti. Si el salón solo tiene tu número de teléfono, también sirve." : "This salon isn't taking new clients right now, not via the waitlist either. Already a client? Use the email address the salon has for you. If the salon only has your phone number, that works too.")
            : code === "waitlist_limit"
              ? (lang === "nl" ? "Dit e-mailadres is vandaag al vaak op de wachtlijst gezet. Probeer het morgen opnieuw of neem contact op met de salon." : lang === "es" ? "Este correo ya se ha apuntado muchas veces hoy a la lista de espera. Inténtalo mañana o contacta con el salón." : "This email address has joined the waitlist many times today. Try again tomorrow or contact the salon.")
              : T[lang].waitlistSubmitError);
      return;
    }
    setWaitlistDone(true);
  };

  // Enter booking mode (optionally pre-select a service). `staff`: de stylist
  // van wie de klant op "Boek" tikte (teamkaart/-venster) — elke dienst die zij
  // doet krijgt haar meteen als medewerker (zie preferredStaffFor).
  const enterBooking = (service = null, staff = null) => {
    // Reset booking state
    setStep(hasLocations ? 0 : 1);
    setPreferredStaff(staff);
    const canDo = staff && service && (!staff.service_ids || staff.service_ids.length === 0 || staff.service_ids.includes(service.id));
    setSelectedServices(service ? [{ service, variant: null, extras: [], staff: canDo ? staff : null }] : []);
    setTime(null);
    setDone(false);
    setPrepayInfo(null);
    setBookedAppointmentId(null);
    setSubmitting(false);
    setSlotsRefreshKey(k => k + 1);
    setClientNoShows(0);
    // Welkomstblok meteen mee: het e-maileffect draait niet opnieuw als het
    // adres gelijk blijft (bijv. "Nieuwe afspraak" direct na een boeking).
    const rc = rememberedClientOf(initialSalon.id);
    setForm({ firstName: "", lastName: "", email: "", phone: "", payment: "on-arrival", allergies: "", birthday: "", website: "", ...rc });
    setClientFound(rc ? rc.firstName : false);
    setKsRejected(false);
    setPolicyAgreed(false);
    setAppliedDiscount(null);
    setDiscountCode("");
    // Carry over the category the user was browsing on the profile page so
     // the booking-flow filter starts on the same tab. Falls back to "all"
     // when the user opened booking from outside a category context.
    setActiveCategory(profileCategory || "all");
    if (hasLocations) setSelectedLocation(null);
    setMode("booking");
  };

  // ─── Opnieuw boeken (28-11-2026) ──────────────────────────────
  // Zet een opgeslagen keuze (toestel of ?again=-link) om naar items zoals
  // selectedServices ze kent, getoetst tegen de diensten van NU: is een dienst
  // of de gekozen optie weg, dan geen kaart (null). Een verdwenen extra valt
  // stil weg; een stylist die er niet meer is, de dienst niet meer doet of een
  // gekozen extra niet uitvoert, ook (dan kiest de klant opnieuw).
  // ready = alles gekozen wat stap 1 eist, dus meteen door naar datum en tijd.
  // lenient (de link uit de mail): een verdwenen dienst valt weg en een
  // ontbrekende optie mag (afspraken van vóór 28-11 bewaarden die niet); de
  // klant kiest dat dan in stap 1. Niets bruikbaars over = null.
  const againItemsOf = (rec, lenient = false) => {
    if (!rec) return null;
    const parts = decodeAgain(rec.a);
    if (!parts.length) return null;
    const items = [];
    for (const p of parts) {
      const svc = (initialSalon.services || []).find(s => s.id === p.s);
      if (!svc || items.some(it => it.service.id === svc.id)) { if (lenient) continue; return null; }
      const variants = svc.variants || [];
      const variant = p.v ? (variants.find(v => v.id === p.v) || null) : null;
      if (!lenient && ((p.v && !variant) || (variants.length > 0 && !variant))) return null;
      const variantQty = variant?.per_unit ? Math.max(1, Math.min(p.vq || 1, variant.max_quantity || 10)) : undefined;
      const svcStaff = staffEligibleForService(svc.id);
      const extras = [];
      p.x.forEach(([id, q]) => {
        const e = (svc.extras || []).find(x => x.id === id);
        if (!e || extras.some(x => x.id === e.id)) return;
        if (svcStaff.length > 0 && !svcStaff.some(m => extraAllowedFor(e, m.id))) return;
        extras.push({ ...e, qty: e.per_unit ? Math.max(1, Math.min(q || 1, e.max_quantity || 10)) : 1 });
      });
      const m = p.m ? svcStaff.find(s => s.id === p.m) : null;
      const staff = m && extras.every(e => extraAllowedFor(e, m.id)) ? m : null;
      items.push({ service: svc, variant, ...(variantQty ? { variantQty } : {}), extras, staff });
    }
    const locs = initialSalon.locations || [];
    const loc = hasLocations ? (locs.find(l => l.id === rec.l) || null) : null;
    // Zelfde eis als canProceedStep1: bij een team met 2+ stylisten moet elke
    // dienst een stylist hebben.
    if (!items.length) return null;
    const ready = (!requireStaffPick || items.every(it => it.staff))
      && items.every(it => !(it.service.variants || []).length || it.variant);
    return { items, loc, ready, complete: items.length === parts.length && ready };
  };
  // Tik op "Boek opnieuw": alles invullen en door naar datum en tijd (of naar
  // de vestiging / de stylistkeuze als daar iets ontbreekt).
  const startAgain = (r) => {
    if (!r) return;
    enterBooking();
    setSelectedServices(r.items);
    if (r.loc) setSelectedLocation(r.loc);
    setStep(hasLocations && !r.loc ? 0 : r.ready ? 2 : 1);
    try { window.scrollTo({ top: 0 }); } catch { /* skip */ }
  };
  const againView = againItemsOf(againRec);
  const renderAgainCard = (where) => {
    const r = againView;
    if (!r || reviewMode) return null;
    const vLabel = (v) => lang === "nl" ? (v.name_nl || v.name_en) : lang === "es" ? (v.name_es || v.name_en || v.name_nl) : (v.name_en || v.name_nl);
    const total = r.items.reduce((s, it) => s + itemBasePrice(it) + (it.extras || []).reduce((a, e) => a + parseFloat(e.price || 0) * (e.per_unit ? (e.qty || 1) : 1), 0), 0);
    const mins = r.items.reduce((s, it) => s + (parseInt(itemBaseDuration(it)) || 0) + itemExtrasDuration(it), 0);
    const staffNames = [...new Set(r.items.map(it => it.staff?.name).filter(Boolean))];
    const title = lang === "nl" ? "Opnieuw boeken" : lang === "es" ? "Reservar de nuevo" : "Book again";
    const sub = lang === "nl" ? "Zelfde als je vorige afspraak" : lang === "es" ? "Igual que tu última cita" : "Same as your last appointment";
    const btn = lang === "nl" ? "Boek opnieuw" : lang === "es" ? "Reservar" : "Book again";
    const withWord = lang === "nl" ? "met" : lang === "es" ? "con" : "with";
    return (
      <div data-book-again={where} style={{ border: `1px solid ${accent}55`, background: `${accent}0d`, borderRadius: 8, padding: "14px 16px", margin: where === "profile" ? "0 0 18px" : "0 0 16px", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        <span aria-hidden="true" style={{ width: 36, height: 36, borderRadius: "50%", background: `${accent}1f`, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <NavIcon name="repeat" size={17} color={accentText} />
        </span>
        <div style={{ flex: "1 1 200px", minWidth: 0 }}>
          <div style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel }}>{title}</div>
          <div style={{ fontSize: 14, fontWeight: 500, color: c.text, marginTop: 3, lineHeight: 1.35 }}>
            {r.items.map((it) => (
              <div key={it.service.id}>
                {svcName(it.service)}
                {it.variant && <span style={{ fontWeight: 400, color: c.textSub }}> — {vLabel(it.variant)}{it.variant.per_unit && (it.variantQty || 1) > 1 ? ` ×${it.variantQty}` : ""}</span>}
                {it.extras.length > 0 && <span style={{ fontWeight: 400, color: c.textSub }}>{it.extras.map(e => ` + ${vLabel(e)}${e.per_unit && (e.qty || 1) > 1 ? ` ×${e.qty}` : ""}`).join("")}</span>}
              </div>
            ))}
          </div>
          <div style={{ fontSize: 12, color: c.textSub, marginTop: 3 }}>
            {staffNames.length > 0 ? `${withWord} ${staffNames.join(", ")} · ` : `${sub} · `}{mins} {t.min} · <span style={{ color: accentText }}>{fmtPrice(cur, total)}</span>
          </div>
        </div>
        <button type="button" className="btn-primary" data-book-again-btn onClick={() => startAgain(r)}
          style={{ width: "auto", flexShrink: 0, padding: "10px 18px", borderRadius: 8, fontSize: 13, display: "inline-flex", alignItems: "center", gap: 8 }}>
          {btn}
        </button>
      </div>
    );
  };

  // Diepe link vanaf de eigen site van een salon (een "Boek deze set"-knop in een
  // prijsbouwer, een prijsregel):
  //   /<slug>?book=<serviceId>&v=<variantId>&x=<extraId>,<extraId>*<aantal>
  // opent het boeken met die dienst, optie en extra's al gekozen (stap 1; de klant
  // kiest daarna stylist en tijd). Alleen id's van díe salon tellen: een onbekende,
  // verborgen of andermans dienst/optie/extra wordt genegeerd, het aantal van een
  // extra per stuk blijft binnen [1, max_quantity]. Zonder ?book verandert er niets.
  // Daarna gaan de parameters uit de adresbalk, zodat herladen of terug niet opnieuw
  // een boeking opent.
  const deepLinkDone = useRef(false);
  useEffect(() => {
    if (deepLinkDone.current) return;
    deepLinkDone.current = true;
    let q;
    try { q = new URLSearchParams(window.location.search); } catch { return; }
    // ?again=<keuze>&al=<vestiging>: de knop in de herinneringsmail
    // (send-rebook-nudge) — dezelfde keuze als de vorige afspraak, meteen naar
    // datum en tijd. Ongeldig (dienst of optie weg) = gewoon de salonpagina.
    const againParam = q.get("again");
    if (againParam && !reviewMode) {
      const rec = { a: againParam, l: q.get("al") || null };
      const r = againItemsOf(rec, true);
      if (r) {
        startAgain(r);
        // Ook als kaart voor een volgende keer op dit toestel, maar alleen als
        // de keuze helemaal klopt (anders bewaart de boeking straks de goede).
        if (r.complete) { saveAgainLocally(initialSalon.id, rec); setAgainRec(rec); }
      }
      try {
        ["again", "al"].forEach(k => q.delete(k));
        const rest = q.toString();
        window.history.replaceState(window.history.state, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
      } catch { /* geen history-API */ }
      return;
    }
    const sid = q.get("book");
    if (!sid) return;
    const svc = (initialSalon.services || []).find(s => s.id === sid);
    if (svc) {
      // v=<id> of v=<id>*<aantal> (een optie per stuk; zelfde grens als setVariantQty)
      const [vid, vn] = (q.get("v") || "").split("*");
      const variant = vid ? ((svc.variants || []).find(v => v.id === vid) || null) : null;
      const variantQty = variant?.per_unit ? Math.max(1, Math.min(parseInt(vn, 10) || 1, variant.max_quantity || 10)) : undefined;
      // Alleen extra's die de lijst ook toont: een extra die geen enkele medewerker
      // van deze dienst uitvoert (excluded_staff_ids) blijft weg, anders stond hij
      // gekozen zonder chip om hem uit te zetten.
      const svcStaff = staffEligibleForService(svc.id);
      const extras = [];
      (q.get("x") || "").split(",").forEach(tok => {
        const [id, n] = tok.split("*");
        const e = (svc.extras || []).find(x => x.id === id);
        if (!e || extras.some(x => x.id === e.id)) return;
        if (svcStaff.length > 0 && !svcStaff.some(m => extraAllowedFor(e, m.id))) return;
        const qty = e.per_unit ? Math.max(1, Math.min(parseInt(n, 10) || 1, e.max_quantity || 10)) : 1;
        extras.push({ ...e, qty });
      });
      enterBooking(svc);
      setSelectedServices([{ service: svc, variant, ...(variantQty ? { variantQty } : {}), extras, staff: null }]);
      // de lijst op de categorie van die dienst, en de dienst zelf in beeld (op een
      // telefoon stond hij anders onderaan een lange lijst)
      if (svc.category_id) setActiveCategory(svc.category_id);
      // (bovenaan, met ruimte voor de kopbalk: met opties, extra's en stylist is
      // het blok vaak hoger dan een telefoonscherm, gecentreerd viel de naam weg)
      setTimeout(() => {
        try {
          const el = document.querySelector(`[data-svc="${svc.id}"]`);
          if (el) { el.style.scrollMarginTop = "84px"; el.scrollIntoView({ block: "start", behavior: "smooth" }); }
        } catch { /* geen scrollIntoView: dan maar bovenaan */ }
      }, 400);
    }
    try {
      ["book", "v", "x"].forEach(k => q.delete(k));
      const rest = q.toString();
      window.history.replaceState(window.history.state, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
    } catch { /* geen history-API: de URL blijft staan */ }
  // Eenmalig bij het openen van de pagina.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Responsive hook
  const [isMobile, setIsMobile] = useState(window.innerWidth < 900);
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 900);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Profiel -> boeken, elke stap en het scherm na het boeken openen bovenaan.
  // De wissel is interne state (geen route), dus App.jsx' ScrollToTop vuurt
  // hier niet: op mobiel bleef de oude scrollpositie staan en landde de klant
  // halverwege de dienstenlijst, zonder titel en terugknop in beeld. Op desktop
  // scrollt de flow in een eigen kolom: die zetten we ook terug (elke
  // scrollende voorouder van de stapinhoud). Niet bij het eerste renderen —
  // dan regelt App.jsx de positie.
  const scrollTopInit = useRef(true);
  useEffect(() => {
    if (scrollTopInit.current) { scrollTopInit.current = false; return; }
    try { window.scrollTo(0, 0); } catch { /* oude browser: niets aan te doen */ }
    if (mode !== "booking") return;
    try {
      let el = document.querySelector(".fade-up");
      while (el && el !== document.body) {
        if (el.scrollTop > 0) el.scrollTop = 0;
        el = el.parentElement;
      }
    } catch { /* best-effort */ }
  }, [mode, step, done]);

  // Client email autofill has been REMOVED for privacy/security reasons.
  // Previously we did an unauthenticated SELECT on the `clients` table keyed
  // by email to prefill the booking form for returning clients. That also
  // leaked name/phone/allergies to anyone who entered an email, allowing
  // enumeration of the customer base. Returning clients are now remembered
  // only in their own browser — see rememberedClientOf().
  // The server-side upsert in book-appointment still keeps one row per email.

  // Load booked time slots for selected date. Goes through the RPC
  // `get_booked_slots` (SECURITY DEFINER) which only returns the non-PII
  // fields — time, service_duration, staff_id — so the appointments table
  // itself can stay locked down to owner/client access only.
  useEffect(() => {
    if (!date || !initialSalon.id) return;
    let cancelled = false;
    setSlotsLoading(true);
    const loadSlots = async () => {
      const { data, error } = await supabase.rpc("get_booked_slots", {
        p_slug: initialSalon.id,
        p_date: date,
        p_location_id: selectedLocation?.id || null,
      });
      if (cancelled) return;
      setBookedSlots(error ? [] : (data || []));
      setSlotsLoading(false);
    };
    loadSlots();
    return () => { cancelled = true; };
  }, [date, initialSalon.id, slotsRefreshKey, selectedLocation?.id]);

  // Load booked slots across the whole booking window in ONE query so the day
  // strip can mark fully-booked days grey (and we can point to the first free
  // day). Grouped by date. Refreshes when a booking is made (slotsRefreshKey).
  useEffect(() => {
    if (!initialSalon.id) return;
    let cancelled = false;
    const loadRange = async () => {
      const from = fmt(getToday());
      const toD = new Date(getToday());
      toD.setDate(toD.getDate() + windowDays);
      // PostgREST geeft ook bij een RPC hooguit 1000 rijen terug; een drukke
      // salon over een venster van 60-180 dagen zit daar boven en verloor dan
      // willekeurige boekingen (volle dagen leken vrij). Daarom in pagina's,
      // met een vaste volgorde zodat er niets tussen twee pagina's wegvalt.
      const { data } = await fetchAllRows(() => supabase.rpc("get_booked_slots_range", {
        p_slug: initialSalon.id,
        p_from: from,
        p_to: fmt(toD),
        p_location_id: selectedLocation?.id || null,
      }).order("date").order("time").order("staff_id").order("service_duration"));
      if (cancelled) return;
      const map = {};
      // Bij een fout halverwege houden we de pagina's die wél binnenkwamen.
      if (Array.isArray(data)) {
        for (const r of data) {
          const key = String(r.date);
          (map[key] = map[key] || []).push({ time: r.time, service_duration: r.service_duration, staff_id: r.staff_id });
        }
      }
      setRangeBooked(map);
    };
    loadRange();
    return () => { cancelled = true; };
    // windowDays in plaats van maxAdvanceDays: het is dezelfde afhankelijkheid —
    // windowDays wordt puur uit maxAdvanceDays berekend — dus de klant heeft hier
    // nooit iets van gemerkt. Toch noemen we de waarde die de query zelf gebruikt:
    // groeit die formule ooit een tweede bron, dan verschuift het opgehaalde
    // venster niet stilletjes zonder dat we opnieuw laden. Meegenomen voordeel:
    // boven de noodrem van 400 dagen blijft windowDays gelijk, dus een salon die
    // 500 naar 600 dagen zet triggert nu geen zinloze extra query meer.
  }, [initialSalon.id, slotsRefreshKey, selectedLocation?.id, windowDays]);

  // Check if a time slot overlaps with existing bookings (including break time)
  // For multi-staff salons: only check slots for the same staff member(s)
  const breakBuffer = activeBreakMinutes;
  
  const isTimeSlotBooked = (slotTime, bookedList = bookedSlots) => {
    const toMin = (hm) => { const [h, m] = (hm || "0:0").split(":").map(Number); return h * 60 + m; };
    const slotStart = toMin(slotTime);
    const allStaff = initialSalon.staff || [];

    // Mirror getAvailableTimes' eligibility model: an explicit staff pick
    // narrows to that person; "no preference" means anyone who can PERFORM
    // this service. Previously "no preference" counted appointments of ALL
    // staff as conflicts — so a fully-free Lady slot showed as booked purely
    // because Esther (who can't even do the service) had a client then.
    // De duur MOET exact zo worden berekend als in getAvailableTimes (zelfde
    // helper itemExtrasDuration, niet een eigen rekenregel): daar telde de
    // extra-duur wél mee en hier niet. Gevolg: de slotlijst bood een tijd aan
    // die de dagstrip vrij noemde terwijl de afspraak met de extra's over een
    // bestaande boeking heen liep — de server weigerde hem dan met
    // slot_conflict, vlak voor de neus van de klant.
    const rows = selectedServices.length > 0
      ? selectedServices.map(item => ({
          duration: itemSlotDuration(item),
          eligible: item.staff
            ? [item.staff]
            : allStaff.filter(s => (!s.service_ids || s.service_ids.length === 0 || s.service_ids.includes(item.service.id))
                && (item.extras || []).every(e => extraAllowedFor(e, s.id))),
        }))
      // Geen dienst gekozen (profiel: "eerstvolgend vrij"): bij een TEAM-account
      // telt een tijd als vrij zodra één actieve stylist geen afspraak heeft,
      // net als een boeking zonder voorkeur; anders blokkeert elke afspraak.
      : [{ duration: Math.max(getDuration(), 30), eligible: initialSalon.account_type === "team" ? allStaff : [] }];

    // Does this staff member have a conflicting appointment in [start, end)?
    // Appointments without staff_id (solo-era / unassigned) block everyone —
    // they occupy "the salon" and we can't tell who takes them.
    const staffBusy = (staffId, startMin, endMin) => {
      for (const b of bookedList) {
        if (!b.time) continue;
        if (b.staff_id && staffId && b.staff_id !== staffId) continue;
        const bStart = toMin(b.time);
        // Exact de rekenregel van book-appointment (stap 10): 0 of leeg telt
        // als 60 minuten, een korte afspraak (15/25 min) telt zijn echte duur.
        // Eerst rondden we af naar minimaal 30: dat verborg vrije sloten na
        // korte afspraken en bood er na een 0-minutenrij een paar te veel aan.
        const bEnd = bStart + (parseInt(b.service_duration || 60) || 60);
        // Symmetric break buffer on BOTH sides so the pause applies whether
        // the new slot precedes or follows the existing booking.
        if (startMin - breakBuffer < bEnd && endMin + breakBuffer > bStart) return true;
      }
      return false;
    };

    // Walk the services sequentially (same sub-window model as
    // getAvailableTimes): each sub-window needs at least one eligible
    // staff member without an appointment conflict.
    let cur = slotStart;
    for (const r of rows) {
      const end = cur + r.duration;
      const free = r.eligible.length === 0
        ? !staffBusy(null, cur, end) // no staff configured → any appointment blocks
        : r.eligible.some(sm => !staffBusy(sm.id, cur, end));
      if (!free) return true;
      cur = end;
    }
    return false;
  };

  // Shared time-slot filter: returns available times for a given date.
  //
  // For multi-service bookings we walk each service in order and require that
  // its specific sub-window ([start + previous durations, +duration)) is
  // covered by at least one eligible staff member. This correctly handles:
  //
  //   - services bound to different staff (Acryl→Esther, Pedicure→Lady):
  //     each sub-window must land in that staff's hours, so a Tuesday where
  //     Lady is closed zeroes out the whole date no matter how many other
  //     times are "salon open".
  //
  //   - services each staff with non-overlapping shifts: if Esther works
  //     09-12 and Lady works 14-17 and both can do the service, start time
  //     T=09:00 is valid if Esther covers the whole service; T=11:30 is
  //     invalid because nobody covers the gap 12-14. No blanket-window
  //     union can express this — only per-slot checks can.
  //
  //   - explicit staff assignment: if item.staff is set (customer picked
  //     a specific person), only that person counts as "eligible".
  // opts.ignoreNotice: zonder de minimale voorlooptijd (alleen voor
  // dayAvailability, om een "te vroeg"-dag te herkennen; nooit om te boeken).
  const getAvailableTimes = (forDate, opts) => {
    const dayHours = getEffectiveHours(forDate);
    if (dayHours.closed) return [];

    // Parse date locally so getDay() isn't shifted into the wrong weekday
    // for negative-offset timezones.
    const [yyyy, mm, dd] = (forDate || "").split("-").map(Number);
    const dayOfWeek = (yyyy && mm && dd) ? new Date(yyyy, mm - 1, dd).getDay() : new Date(forDate).getDay();

    const toMin = (hm) => { const [h, m] = (hm || "0:0").split(":").map(Number); return h * 60 + m; };

    // Precompute per-service: duration + eligible-staff list.
    const allStaff = initialSalon.staff || [];
    const serviceSlots = selectedServices.map(item => {
      const duration = itemSlotDuration(item);
      const eligible = item.staff
        ? [item.staff]
        : allStaff.filter(s =>
            (!s.service_ids || s.service_ids.length === 0 || s.service_ids.includes(item.service.id))
            && (item.extras || []).every(e => extraAllowedFor(e, s.id))
          );
      return { duration, eligible, serviceId: item.service.id };
    });
    // Geen dienst gekozen (profiel: "eerstvolgend vrij") bij een TEAM-account:
    // er moet wel een stylist zijn die dat half uur werkt en niet geblokkeerd
    // is (zelfde toets als een boeking zonder voorkeur), anders noemde de hero
    // een tijd waarop niemand er is. Duur blijft 30 (totalDuration hieronder).
    if (selectedServices.length === 0 && initialSalon.account_type === "team") {
      serviceSlots.push({ duration: 30, eligible: allStaff, serviceId: null });
    }

    // If any service has zero eligible staff at all (misconfigured salon), bail.
    // A single service with no eligible set means nobody in the salon can do it
    // — definitively impossible, doesn't matter what hours are set.
    if (selectedServices.length > 0 && allStaff.length > 0 && serviceSlots.some(s => s.eligible.length === 0)) return [];

    // Is this staff member working the full [startMin, endMin) window today?
    // Returns true when the staff has no constraint (follows salon hours —
    // the salon-wide check has already passed by this point). When the
    // staff row has closed:false but missing open/close (legacy toggle
    // bug), fall back to the salon business_hours for that day so a
    // half-saved row can't quietly widen bookable slots to 00:00–23:59.
    const gatFallback = activeHours[dayOfWeek] || DEFAULT_HOURS[dayOfWeek] || {};
    const gatFbOpen = gatFallback.open || "09:00";
    const gatFbClose = gatFallback.close || "17:30";
    // Per-staff block for the current date, if any. Only relevant to slots
    // that involve THIS specific staff — other staff can still work through
    // it. (Is zij in deze boeking expliciet gekozen, dan legt
    // salonTimeBlocksOn de blokkade bovendien over de hele boeking, zoals de
    // server doet.)
    // Two flavours: time-window (has start/end) and whole-day (no bounds).
    const dayOverride = dayOverrides[forDate];
    const staffBlock = (dayOverride && dayOverride.type === "blocked" && dayOverride.staff_id)
      ? {
          staffId: dayOverride.staff_id,
          wholeDay: !dayOverride.block_time_start || !dayOverride.block_time_end,
          start: dayOverride.block_time_start ? toMin(dayOverride.block_time_start) : 0,
          end: dayOverride.block_time_end ? toMin(dayOverride.block_time_end) : 24 * 60,
        }
      : null;
    // Per-staff blocks pulled from staff_day_overrides — one array of blocks
    // per staff_id so multiple stylists can each have their own block on the
    // same date without stepping on each other.
    const staffBlocksById = {};
    // Dienst-specifieke blokkades ("maandag geen brows voor Demi, pedicures
    // wél"): apart bijgehouden en per dienst-deelvenster getoetst. staff_id
    // NULL = niemand doet die dienst dan (één behandelkamer, bezet).
    const svcBlocks = [];
    for (const b of initialSalon.staff_blocks || []) {
      if (!blockAppliesOn(b, forDate)) continue;
      if (b.service_id) {
        svcBlocks.push({
          staffId: b.staff_id || null,
          serviceId: b.service_id,
          wholeDay: !b.block_time_start,
          start: b.block_time_start ? toMin(b.block_time_start) : 0,
          end: b.block_time_end ? toMin(b.block_time_end) : 24 * 60,
        });
        continue;
      }
      (staffBlocksById[b.staff_id] = staffBlocksById[b.staff_id] || []).push({
        wholeDay: !b.block_time_start,
        start: b.block_time_start ? toMin(b.block_time_start) : 0,
        end: b.block_time_end ? toMin(b.block_time_end) : 24 * 60,
      });
    }
    const svcBlockHits = (serviceId, staffId, startMin, endMin) => svcBlocks.some(b =>
      b.serviceId === serviceId
      && (b.staffId === null || b.staffId === staffId)
      && (b.wholeDay || (startMin < b.end && endMin > b.start)));
    // Exceptions on this date (merged legacy JSON + staff_day_overrides
    // rows via getExceptionsFor). When a stylist has one or more exception
    // windows they REPLACE the weekly schedule for this date: the slot must
    // fit entirely inside one of the windows. Several stylists can each
    // bring their own exception on the same day.
    const dayExceptions = getExceptionsFor(forDate);
    // Alleen bij een TEAM-account vervangt een uitzondering het weekrooster van
    // de stylist (book-appointment toetst per-stylisttijden ook alleen voor
    // teams). Bij solo/joint verbreedt hij het: de slot mag in de uitzondering
    // óf in haar gewone uren vallen — net als getEffectiveHours en de server,
    // die daar alleen de (verbrede) salonuren toetst. Anders verdwenen bij een
    // avond-uitzondering ineens alle gewone dagsloten.
    const isTeamAccount = initialSalon.account_type === "team";
    const staffCoversWindow = (staff, startMin, endMin) => {
      const exc = dayExceptions.filter(e => !e.staff_id || e.staff_id === staff?.id);
      const weeklyCovers = () => {
        if (!staff?.working_hours) return true;
        const day = staff.working_hours[dayOfWeek];
        if (!day) return true;
        if (day.closed) return false;
        const staffOpen = toMin(day.open || gatFbOpen);
        const staffClose = toMin(day.close || gatFbClose);
        if (startMin < staffOpen || endMin > staffClose) return false;
        // Eigen pauze van deze medewerker (06-12-2026, staffBreak.jsx). Geldt
        // alleen voor haar weekrooster: een uitzonderingsdag kent geen pauze.
        // Zelfde regel in book-appointment en reschedule-appointment.
        if (day.break_start && day.break_end) {
          const bs = toMin(day.break_start), be = toMin(day.break_end);
          if (be > bs && startMin < be && endMin > bs) return false;
        }
        return true;
      };
      if (exc.length > 0) {
        const fits = exc.some(e => {
          const excOpen = toMin(e.open || gatFbOpen);
          const excClose = toMin(e.close || gatFbClose);
          return startMin >= excOpen && endMin <= excClose;
        });
        if (!fits && (isTeamAccount || !weeklyCovers())) return false;
      } else {
        if (!weeklyCovers()) return false;
      }
      // Per-staff block: this staff can't cover a window that overlaps with
      // their personal block (or any window if the block is whole-day).
      // Other eligible staff are still evaluated by the enclosing loop, so
      // a Lady-block only closes Lady's slot options.
      if (staffBlock && staff.id === staffBlock.staffId) {
        if (staffBlock.wholeDay) return false;
        if (startMin < staffBlock.end && endMin > staffBlock.start) return false;
      }
      // Same logic against staff-authored blocks in staff_day_overrides.
      const ownBlocks = staffBlocksById[staff.id] || [];
      for (const b of ownBlocks) {
        if (b.wholeDay) return false;
        if (startMin < b.end && endMin > b.start) return false;
      }
      return true;
    };

    const salonOpen = toMin(dayHours.open);
    const salonClose = toMin(dayHours.close);
    // Precies de serverduur (0 mag); alleen zonder gekozen dienst (profiel:
    // "eerstvolgend vrij") rekenen we met een half uur.
    const totalDuration = selectedServices.length > 0 ? serviceSlots.reduce((sum, s) => sum + s.duration, 0) : 30;
    // Salonbrede tijdblokkades voor deze dag; de expliciet gekozen stylisten
    // tellen mee voor de oude JSON-blokkade (zie salonTimeBlocksOn).
    const salonBlocks = salonTimeBlocksOn(forDate, selectedServices.map(i => i.staff?.id).filter(Boolean));
    // Bovengrens van het boekingsvenster: book-appointment weigert (too_far)
    // alles wat later begint dan nu + max_advance_days × 24 uur — een exact
    // moment, geen hele kalenderdag. Zelfde omrekening als de server (tzFor +
    // localToUtc), dus ook rond de zomertijdwissel gelijk. Alleen de laatste
    // twee dagen van het venster kunnen tegen die grens lopen; daar rekenen we
    // het UTC-moment van 12:00 salontijd één keer uit en
    // tellen per slot de minuten erbij (het raster begint na 05:00, dus de
    // zomertijdwissel van 02:00/03:00 valt er nooit tussen). Zo kost dit geen
    // Intl-berekening per kandidaat-tijd over het hele venster.
    const latestStartMs = Date.now() + maxAdvanceDays * 24 * 60 * 60 * 1000;
    const limitDay = new Date(getToday());
    limitDay.setDate(limitDay.getDate() + maxAdvanceDays - 1);
    const noonUtc = forDate >= fmt(limitDay) ? localToUtc(forDate, "12:00", tzFor(initialSalon)) : null;

    // Candidate start times follow the salon's own slot grid (owner setting,
    // default 30 min) instead of a hardcoded half-hour raster. Het raster
    // begint op de openingstijd van die dag (anker): bij 45 of 60 minuten en
    // een opening om 10:00 of 09:30 viel anders het eerste slot weg. De server
    // toetst geen rasteruitlijning, dus die tijden worden gewoon geaccepteerd.
    return genTimes(initialSalon.slot_interval_minutes || 30, 5, 23, dayHours.open).filter(tt => {
      const startMin = toMin(tt);

      // Salon-wide bounds: start within open hours, end before close.
      if (startMin < salonOpen) return false;
      if (startMin + totalDuration > salonClose) return false;

      // Middagpauze: optional break_start/break_end split the day into a
      // morning and afternoon segment. The FULL booking must fit inside one
      // segment — same rule as the closing time, applied per segment. Days
      // without the keys behave exactly as before. Mirrors book-appointment.
      if (dayHours.break_start && dayHours.break_end) {
        const breakStart = toMin(dayHours.break_start);
        const breakEnd = toMin(dayHours.break_end);
        const fitsMorning = startMin + totalDuration <= breakStart;
        const fitsAfternoon = startMin >= breakEnd;
        if (!fitsMorning && !fitsAfternoon) return false;
      }

      // Per-service sub-window: at least one eligible staff must cover it.
      // Walk services sequentially — each sub-window starts right after the
      // previous one ends (no gaps within a single booking).
      let cur = startMin;
      for (const s of serviceSlots) {
        const end = cur + s.duration;
        const covered = s.eligible.length === 0
          ? !svcBlockHits(s.serviceId, null, cur, end) // solo salon: alleen de dienst-blokkade kan het venster sluiten
          : s.eligible.some(sm => staffCoversWindow(sm, cur, end) && !svcBlockHits(s.serviceId, sm.id, cur, end));
        if (!covered) return false;
        cur = end;
      }

      // Salonbrede tijdblokkade: de hele boeking mag er niet mee overlappen
      // (server: apptStart < blockEnd && apptEnd > blockStart -> slot_blocked).
      if (salonBlocks.some(b => startMin < b.end && startMin + totalDuration > b.start)) return false;
      if (forDate === fmt(getToday())) {
        const now = getToday();
        const [h, m] = tt.split(":").map(Number);
        if (h < now.getHours() || (h === now.getHours() && m <= now.getMinutes())) return false;
      }
      // Minimale voorlooptijd geldt op ELKE dag, niet alleen vandaag. Hier stond
      // eerst ook `forDate === fmt(getToday())`; daardoor zag een klant om 20:00
      // 's avonds bij een salon met "minimaal 24 uur" morgenochtend 09:00 gewoon
      // als vrij slot staan — 13 uur vooruit — en weigerde de server de boeking
      // pas nadat hij al zijn gegevens had ingevuld. De grens is een absoluut
      // tijdstip (nu + voorlooptijd) dat we tegen het STARTmoment van het slot
      // leggen, niet tegen de datum.
      if (minAdvanceHours > 0 && !opts?.ignoreNotice) {
        const earliestStart = new Date(getToday().getTime() + minAdvanceHours * 60 * 60 * 1000);
        const slotStart = new Date(forDate + "T" + tt + ":00");
        if (slotStart.getTime() < earliestStart.getTime()) return false;
      }
      if (noonUtc && noonUtc.getTime() + (startMin - 12 * 60) * 60 * 1000 > latestStartMs) return false;
      return true;
    });
  };

  // Is de gekozen tijd nog echt boekbaar met de huidige keuze (diensten,
  // varianten, extra's, stylist)? Zelfde toets als de tijdlijst zelf.
  const isChosenTimeValid = (tt) => getAvailableTimes(date).includes(tt) && !isTimeSlotBooked(tt);

  // Availability per day for the whole strip: 'closed' | 'full' | 'open'.
  // 'full' = the salon is open but every bookable slot is already taken. Built
  // off the range-loaded bookings so we can grey full days like closed ones and
  // point the customer at the first free day. Memoised on the inputs that move
  // availability — the per-slot maths is too heavy to re-run every render.
  // Aantallen (per-stuk-variant en -extra's) horen erin: die veranderen de duur.
  const servicesSig = selectedServices.map(i =>
    `${i.service.id}:${i.variant?.id || ""}x${i.variantQty || 1}:${i.staff?.id || ""}:${(i.extras || []).map(e => `${e.id}x${e.qty || 1}`).join("+")}`
  ).join("|");
  // Diensten, variant, extra's of stylist gewijzigd na het kiezen van een
  // tijd (bv. terug naar stap 1 en een langere behandeling erbij)? Dan wissen
  // we de tijd als die niet meer in de lijst staat of intussen bezet is —
  // anders bleef Volgende aan en weigerde de server pas bij Bevestigen.
  useEffect(() => {
    if (!time) return;
    if (!isChosenTimeValid(time)) setTime(null);
    // Alleen de dienstkeuze is de trigger; `time` zelf hoort er bewust niet in
    // (een net gekozen tijd komt uit de lijst en is dus geldig), en de
    // hulpfuncties ontstaan elke render opnieuw (zie dayAvailability).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [servicesSig]);
  const dayAvailability = useMemo(() => {
    const map = {};
    for (const d of days) {
      const ds = fmt(d);
      const dayHours = getEffectiveHours(ds);
      const staffWindow = getStaffTimeWindow(ds);
      if (dayHours.closed || staffWindow?.closed || isBeyondMaxWindow(ds)) { map[ds] = "closed"; continue; }
      const times = isDayInBookingWindow(ds) ? getAvailableTimes(ds) : [];
      // Geen tijd over. Komt dat alleen door de minimale voorlooptijd, dan is
      // de dag "soon" (te vroeg om online te boeken), niet "closed": Get Niq'd
      // Up (48 uur, alleen 's avonds) zag vandaag en morgen altijd als
      // "gesloten" staan en klanten dachten dat de salon dicht was (12-12-2026).
      // Alleen als er zonder die regel nog een VRIJE tijd was: een dag die
      // ook nog volgeboekt is, blijft "closed" (geen contactzin voor niets).
      const booked = rangeBooked[ds] || [];
      if (times.length === 0) { map[ds] = minAdvanceHours > 0 && getAvailableTimes(ds, { ignoreNotice: true }).some(tt => !isTimeSlotBooked(tt, booked)) ? "soon" : "closed"; continue; }
      map[ds] = times.some(tt => !isTimeSlotBooked(tt, booked)) ? "open" : "full";
    }
    return map;
    // De zes namen die eslint hier mist (`days` plus de vijf hulpfuncties
    // hierboven) ontstaan bij elke render opnieuw. Toevoegen betekent: deze
    // dag-voor-dag slotberekening élke render opnieuw draaien — precies wat deze
    // memo moet voorkomen, en op een venster van honderden dagen voelbaar traag
    // op een telefoon. Wat werkelijk kan bewegen staat er wél in: de opgehaalde
    // boekingen, de dienstkeuze, de vestiging en de twee venstergrenzen. De
    // hulpfuncties lezen daarnaast alleen de initialSalon-prop, en die wordt in
    // App.jsx één keer gezet vóór dit scherm verschijnt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeBooked, servicesSig, selectedLocation?.id, maxAdvanceDays, minAdvanceHours]);

  // First day (from today) that actually has a free slot — used for the "next
  // available" hint shown when the chosen day turns out to be full or closed.
  const firstOpenDate = useMemo(() => {
    for (const d of days) {
      const ds = fmt(d);
      if (dayAvailability[ds] === "open") return ds;
    }
    return null;
    // `days` ontbreekt bewust: die reeks ontstaat elke render opnieuw en zou de
    // memo waardeloos maken. dayAvailability hierboven is op exact dezelfde
    // dagenreeks gebouwd, dus zodra er iets aan de beschikbaarheid verandert
    // verandert die map en draait dit blok mee.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayAvailability]);

  // getFirstAvailableDate toetst alleen hele dagen (openingstijden en het
  // boekingsvenster), niet of er nog een tijd over is. Bloom 05-10 om 18:05,
  // sluiting 18:30 en twee uur voorlooptijd: vandaag bleef geselecteerd, de
  // tegel stond grijs en het tijdenpaneel bood toch de wachtlijst aan. Is de
  // dag die de pagina zelf koos dicht ('closed': geen enkele boekbare tijd met
  // deze diensten), dan schuiven we door naar de eerste dag met een vrije tijd,
  // of anders de eerste dag die niet dicht is. Een dag die de klant zelf koos
  // blijft staan; daarvoor is er de knop "Eerste beschikbare dag".
  useEffect(() => {
    if (date !== autoDateRef.current || (dayAvailability[date] !== "closed" && dayAvailability[date] !== "soon")) return;
    const next = firstOpenDate || days.map(fmt).find(ds => dayAvailability[ds] && dayAvailability[ds] !== "closed" && dayAvailability[ds] !== "soon");
    if (!next || next === date) return;
    autoDateRef.current = next;
    setDate(next);
    setTime(null);
    // `days` ontbreekt bewust (elke render een nieuwe reeks, zie firstOpenDate);
    // dayAvailability is op precies die reeks gebouwd.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayAvailability, firstOpenDate, date]);

  // Eerstvolgende vrije slot (dag + tijd) in het hele venster. Staat als kaart
  // bovenaan stap 2 (fase 3, 15-09): wie "zo snel mogelijk" wil, hoeft niet
  // eerst door de dagen te vegen. Zelfde toets als de dagbeschikbaarheid.
  const firstOpenSlot = useMemo(() => {
    if (!firstOpenDate) return null;
    const booked = rangeBooked[firstOpenDate] || [];
    const tt = getAvailableTimes(firstOpenDate).find(x => !isTimeSlotBooked(x, booked));
    return tt ? { date: firstOpenDate, time: tt } : null;
    // getAvailableTimes/isTimeSlotBooked ontstaan elke render opnieuw (zie
    // dayAvailability hierboven); wat werkelijk kan veranderen zit erin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayAvailability, firstOpenDate, rangeBooked]);

  // Alleen de eerste letter een hoofdletter (in JS): CSS "capitalize" maakte
  // er "5 Oktober" en "9 De Octubre" van.
  const capFirst = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

  // A tappable "first available: <date>" hint. Jumps the picker to that day.
  const FirstAvailableHint = () => {
    if (!firstOpenDate || firstOpenDate === date) return null;
    const label = capFirst(parseDate(firstOpenDate).toLocaleDateString(lang === "nl" ? "nl-NL" : lang === "es" ? "es-ES" : "en-US", { weekday: "long", day: "numeric", month: "long" }));
    return (
      <button type="button" onClick={() => { setDate(firstOpenDate); setTime(null); }}
        style={{ background: `${accent}12`, border: `1px solid ${accent}44`, color: accentText, borderRadius: 12, padding: "10px 16px", fontSize: 12.5, fontWeight: 500, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 8, lineHeight: 1.4 }}>
        <NavIcon name="calendar" size={14} color={accentText} />
        <span>{lang === "nl" ? "Eerste beschikbare dag: " : lang === "es" ? "Primera disponibilidad: " : "First available: "}<b>{label}</b></span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}><polyline points="9 18 15 12 9 6" /></svg>
      </button>
    );
  };

  // Confirm booking — calls the book-appointment edge function which validates
  // everything server-side (price, discount, business hours, slot conflict,
  // staff assignment) with service_role. Client code NEVER inserts directly.
  const submittingRef = useRef(false);
  const confirmBooking = async () => {
    // Synchronous guard via ref — React state updates are batched, so a rapid
    // double-tap can fire confirmBooking twice before `submitting` flips to true.
    if (submittingRef.current || submitting) return;
    // Verplicht telefoonnummer: normaal blokkeert stap 3 dit al, maar een
    // verouderde bundle (Instagram-webview!) kan hier zonder nummer belanden.
    // Dan zeggen we het op de Confirm-klik zélf en brengen we de klant terug
    // naar het veld (Faisal 29-08: "als ze bevestigen moet het aangeven: nee,
    // je moet ook je telefoonnummer invullen").
    // Rode pop-up MET duidelijke uitleg (geen vage "er ging iets mis") én de
    // klant wordt teruggebracht naar het telefoonveld, dat rood oplicht met
    // dezelfde uitleg eronder.
    if (initialSalon.phone_required && (form.phone || "").replace(/[^0-9]/g, "").length < 6) {
      const phoneMsg = lang === "nl"
        ? "Je moet ook je telefoonnummer invullen — deze salon heeft het nodig voor je afspraak."
        : lang === "es"
        ? "También tienes que introducir tu número de teléfono — el salón lo necesita para tu cita."
        : "You also need to fill in your phone number — this salon needs it for your appointment.";
      setPhoneError(true);
      // Moest de klant terug naar de tijdkeuze (tijd intussen weg), dan noemt
      // de melding beide redenen; het telefoonveld staat al rood klaar.
      const landed = goToStep(3);
      setErrorToast(landed ? phoneMsg : `${timeGoneText} ${phoneMsg}`);
      setTimeout(() => setErrorToast(""), 6000);
      setTimeout(() => {
        try {
          const el = document.getElementById("vl-booking-phone");
          el?.scrollIntoView({ block: "center", behavior: "smooth" });
          el?.focus();
        } catch { /* focus is best-effort */ }
      }, 300);
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      // Build the payload. The server recomputes price/duration — we don't
      // trust any client numbers. We just tell it what was selected.
      const clientEmail = form.email.toLowerCase();

      const variant_ids = {};
      const variant_qtys = {};
      const extra_ids = {};
      const extra_qtys = {};
      const staff_ids_per_service = {};
      const service_ids = selectedServices.map(item => {
        const sid = item.service.id;
        if (item.variant) {
          variant_ids[sid] = item.variant.id;
          if (item.variant.per_unit) variant_qtys[item.variant.id] = Math.max(1, Math.min(parseInt(item.variantQty) || 1, item.variant.max_quantity || 10));
        }
        if (item.extras && item.extras.length > 0) {
          extra_ids[sid] = item.extras.map(e => e.id);
          for (const e of item.extras) if (e.per_unit) extra_qtys[e.id] = Math.max(1, Math.min(parseInt(e.qty) || 1, e.max_quantity || 10));
        }
        if (item.staff) staff_ids_per_service[sid] = item.staff.id;
        return sid;
      });

      const { data: result, error: fnErr } = await supabase.functions.invoke("book-appointment", {
        body: {
          salon_slug: initialSalon.id, // salon slug (routed as /:slug)
          service_ids,
          variant_ids,
          variant_qtys,
          extra_ids,
          extra_qtys,
          staff_ids_per_service,
          // Retail products: {productId: qty}. Server validates + reprices.
          product_ids: productSel,
          discount_code: appliedDiscount?.code || null,
          date,
          time,
          client: {
            firstName: form.firstName,
            lastName: form.lastName,
            email: clientEmail,
            phone: form.phone || null,
            allergies: form.allergies || null,
            // Alleen als de salon het veld toont; de server valideert het formaat.
            birthday: (initialSalon.ask_birthday_on_booking && form.birthday) ? form.birthday : null,
            // Honeypot — real users leave this empty; bots fill it. Server
            // silently rejects if non-empty.
            website: form.website || "",
          },
          payment_method: form.payment,
          location_id: selectedLocation?.id || null,
          policy_agreed: !!policyAgreed,
          lang,
        },
      });

      if (fnErr) {
        // supabase-js wraps non-2xx responses in FunctionsHttpError whose `message` is
        // always "Edge Function returned a non-2xx status code". The real code lives in
        // the Response body under `context`, which we have to .json() ourselves.
        let serverCode = "booking_failed";
        let serverStaffIds = [];
        try {
          if (fnErr.context && typeof fnErr.context.json === "function") {
            const body = await fnErr.context.json();
            if (body?.error) serverCode = String(body.error);
            // Klantenstop per medewerker (26-11-2026): welke stylistes op deze
            // boeking alleen bestaande klanten nemen.
            if (Array.isArray(body?.staff_ids)) serverStaffIds = body.staff_ids.map(String);
          } else if (fnErr.context?.body?.error) {
            serverCode = String(fnErr.context.body.error);
            if (Array.isArray(fnErr.context.body.staff_ids)) serverStaffIds = fnErr.context.body.staff_ids.map(String);
          }
        } catch { /* swallow — fall back to generic code */ }
        const thrown = new Error(serverCode);
        thrown.staffIds = serverStaffIds;
        throw thrown;
      }
      if (!result?.success) throw new Error(result?.error || "booking_failed");

      setBookedAppointmentId(result.appointment_id || null);
      setPrepayInfo(result.payment && result.payment.method === "prepay" ? result.payment : null);
      setDone(true);
      setSubmitting(false);
      submittingRef.current = false;
      setSlotsRefreshKey(k => k + 1);

      // Cache this client's details locally so the next booking from the same
      // browser opens with them filled in (see rememberedClientOf). Keyed per
      // salon so switching salons doesn't cross-pollinate. Not a DB lookup on
      // purpose — an anonymous "type any email → get name/phone" endpoint
      // would leak PII.
      // Plus een cookie van de server (api/rc.js): localStorage wist WebKit na
      // 7-30 dagen zonder bezoek, die cookie niet. Zelfde adres in kleine letters
      // als book-appointment gebruikt, dus de volgende boeking landt op
      // dezelfde klantkaart (geen dubbele klanten).
      const remembered = { firstName: form.firstName, lastName: form.lastName, email: form.email.trim().toLowerCase(), phone: form.phone || "" };
      // Opnieuw boeken: deze keuze als "laatste boeking" (vóór rememberOnServer,
      // die hem meestuurt in de cookie). Stylist alleen als de klant er zelf
      // een koos (bij "Geen voorkeur" blijft hij leeg).
      const againRec = {
        a: encodeAgain(selectedServices.map(item => ({
          s: item.service.id,
          v: item.variant?.id || null,
          vq: item.variant?.per_unit ? (item.variantQty || 1) : 1,
          x: (item.extras || []).map(e => [e.id, e.per_unit ? (e.qty || 1) : 1]),
          m: item.staff?.id || null,
        }))),
        l: selectedLocation?.id || null,
      };
      if (AGAIN_RE.test(againRec.a)) { saveAgainLocally(initialSalon.id, againRec); setAgainRec(againRec); }
      rememberLocally(initialSalon.id, remembered);
      rememberOnServer(initialSalon.id, remembered);
      setKnownDevice(true);
      setKsRejected(false);

      // Bevestiging, melding aan de salon en sms gaan volledig server-side via
      // book-appointment. De oude terugvalroute hier (sendEmails/sendSMS vanuit
      // de browser als emails_sent ontbrak) is weg: een anonieme bezoeker mag
      // send-emails niet aanroepen en de server stuurt altijd zelf. Ook de
      // google-calendar-aanroep is weg: die functie accepteert sinds 05-10-2026
      // alleen nog interne aanroepen (en Google Agenda koppelen staat uit).

      // No invoice at booking time anymore: "online" now means "payment
      // request afterwards" — the owner sends the invoice (with the pay
      // link / SEPA QR block) from the dashboard after the appointment is
      // completed, when the final price is known.
    } catch (err) {
      console.error("Booking error:", err);
      // Map the server's specific error code to a friendly message. Any code we don't
      // recognise falls back to the generic "something went wrong" string.
      const code = (err?.message || "").toLowerCase().trim();
      const isNl = lang === "nl";
      const MAP = {
        slot_conflict: lang === "es" ? "Alguien acaba de reservar esta hora — elige otra." : isNl ? "Dit tijdslot is net geboekt — kies een ander." : "This slot was just taken — please pick another.",
        closed: lang === "es" ? "El salón no está abierto a esta hora." : isNl ? "De salon is niet open op dit tijdstip." : "The salon is not open at this time.",
        outside_hours: lang === "es" ? "El salón no está abierto a esta hora." : isNl ? "De salon is niet open op dit tijdstip." : "The salon is not open at this time.",
        day_blocked: lang === "es" ? "El salón está cerrado este día." : isNl ? "De salon is gesloten op deze dag." : "The salon is closed on this day.",
        slot_blocked: lang === "es" ? "Esta hora está bloqueada." : isNl ? "Dit tijdslot is geblokkeerd." : "This time slot is blocked.",
        too_soon: lang === "es" ? "Reservas con muy poca antelación — elige una hora más tarde." : isNl ? "Je boekt te snel — probeer een later tijdstip." : "You're booking too soon — try a later time.",
        too_far: lang === "es" ? "Todavía no puedes reservar con tanta antelación." : isNl ? "Je kunt nog niet zo ver vooruit boeken." : "You can't book that far ahead yet.",
        invalid_discount: lang === "es" ? "Código de descuento no válido." : isNl ? "Ongeldige kortingscode." : "Invalid discount code.",
        // Een verjaardagscode is persoonlijk: book-appointment geeft 403
        // discount_not_yours als de code bestaat maar bij een ander adres hoort
        // (typefout in het e-mailadres, of de code van een huisgenoot geleend).
        // Geen verwijt en geen hint over wiens adres het dan wél is — alleen de
        // enige actie die werkt: boek met het adres waarop de mail binnenkwam.
        discount_not_yours: lang === "es"
          ? "Este código de descuento pertenece a otra dirección de correo. Reserva con la dirección a la que enviamos el código."
          : isNl
            ? "Deze kortingscode hoort bij een ander e-mailadres. Boek met het adres waarop je de code hebt ontvangen."
            : "This discount code belongs to a different email address. Please book with the address the code was sent to.",
        // Een verjaardagscode is eenmalig: book-appointment geeft
        // discount_already_used als de code al aan een eerdere boeking hangt.
        // De RPC (validate_birthday_discount) filtert gebruikte codes al weg,
        // maar tussen valideren en versturen kan dezelfde code in een ander
        // tabblad zijn verzilverd — die race landt hier. Vriendelijk en zonder
        // verwijt: gewoon uitleggen dat de code voor één boeking geldt.
        discount_already_used: lang === "es"
          ? "Este código de descuento ya se ha utilizado. Un código de cumpleaños es válido para una sola reserva."
          : isNl
            ? "Deze kortingscode is al een keer gebruikt. Een verjaardagscode is voor één boeking."
            : "This discount code has already been used. A birthday code is valid for one booking.",
        // Stempelkaart per teamlid: de code hoort bij één stylist en de
        // boeking bevat geen behandeling bij haar.
        discount_staff_mismatch: lang === "es"
          ? "Este código de descuento solo vale con la persona con la que lo conseguiste. Elígela para tu tratamiento."
          : isNl
            ? "Deze kortingscode geldt alleen bij de medewerker bij wie je hem hebt gespaard. Kies haar bij je behandeling."
            : "This discount code is only valid with the team member you earned it with. Pick her for your treatment.",
        // Beperkte eigenaarcode (11-10-2026): buiten de periode van de actie,
        // of geen enkele behandeling in de boeking valt eronder. De pagina zegt
        // dat al onder de code; dit is het vangnet als hij toch verstuurd wordt.
        discount_not_valid_date: lang === "es"
          ? "Este código de descuento no vale para la fecha elegida. Elige una fecha dentro del periodo de la promoción o quita el código."
          : isNl
            ? "Deze kortingscode geldt niet voor de gekozen datum. Kies een datum binnen de actieperiode of haal de code weg."
            : "This discount code isn't valid for the chosen date. Pick a date within the promotion period or remove the code.",
        discount_service_mismatch: lang === "es"
          ? "Este código de descuento no vale para los tratamientos elegidos. Elige uno de los tratamientos de la promoción o quita el código."
          : isNl
            ? "Deze kortingscode geldt niet voor de gekozen behandelingen. Kies een behandeling uit de actie of haal de code weg."
            : "This discount code doesn't apply to the chosen treatments. Pick a treatment from the promotion or remove the code.",
        rate_limited: lang === "es" ? "Demasiados intentos, inténtalo de nuevo en un momento." : isNl ? "Te veel pogingen, probeer het zo opnieuw." : "Too many attempts, try again in a moment.",
        // De salon zette Vooruitbetalen uit (of haalde haar betaalgegevens weg)
        // terwijl deze pagina al open stond.
        prepay_not_available: lang === "es" ? "Pagar por adelantado ya no está disponible en este salón. Elige otra forma de pago." : isNl ? "Vooruitbetalen is bij deze salon niet meer beschikbaar. Kies een andere betaalwijze." : "Paying in advance is no longer available at this salon. Please choose another payment method.",
        // book-appointment weigert vooruitbetalen voor een afspraak binnen 4 uur
        // (de betaaltermijn zou dan in de laatste 2 uur vallen).
        prepay_too_late: lang === "es" ? "Pagar por adelantado ya no es posible para una cita dentro de 4 horas. Elige otra forma de pago." : isNl ? "Vooruitbetalen kan niet meer voor een afspraak binnen 4 uur. Kies een andere betaalwijze." : "Paying in advance is no longer possible for an appointment within 4 hours. Please choose another payment method.",
        invalid_email: lang === "es" ? "Dirección de correo no válida." : isNl ? "Ongeldig e-mailadres." : "Invalid email address.",
        missing_name: lang === "es" ? "Introduce tu nombre y tus apellidos." : isNl ? "Vul je voor- en achternaam in." : "Please enter your first and last name.",
        phone_required: lang === "es" ? "También tienes que introducir tu número de teléfono — el salón lo necesita para tu cita." : isNl ? "Je moet ook je telefoonnummer invullen — deze salon heeft het nodig voor je afspraak." : "You also need to fill in your phone number — this salon needs it for your appointment.",
        // book-appointment: een ingevuld nummer met minder dan 6 cijfers.
        invalid_phone: lang === "es" ? "Introduce un número de teléfono válido (al menos 6 dígitos)." : isNl ? "Vul een geldig telefoonnummer in (minstens 6 cijfers)." : "Please enter a valid phone number (at least 6 digits).",
        policy_not_agreed: lang === "es" ? "Tienes que aceptar las condiciones de reserva." : isNl ? "Je moet akkoord gaan met de voorwaarden." : "You must agree to the booking terms.",
        // De no-show-blokkade in book-appointment geeft 403 client_blocked. Zonder
        // regel hier viel dat terug op de generieke "er ging iets mis", waarna de
        // klant het eindeloos bleef proberen zonder te snappen waarom het niet lukt.
        // Bewust geen woord over no-shows: dat is een gesprek tussen salon en klant,
        // en de publieke boekingspagina hoort niemand te beschuldigen — we sturen
        // alleen door naar de salon, die als enige kan deblokkeren.
        client_blocked: lang === "es"
          ? "Ahora mismo no puedes reservar online. Ponte en contacto con el salón para concertar tu cita."
          : isNl
            ? "Online boeken lukt op dit moment niet. Neem even contact op met de salon om je afspraak te maken."
            : "Online booking isn't available for you right now. Please contact the salon to arrange your appointment.",
        salon_not_found: lang === "es" ? "Salón no encontrado." : isNl ? "Salon niet gevonden." : "Salon not found.",
        // Gedeactiveerde salon (23-10-2026): book-appointment weigert met
        // salon_deactivated terwijl deze pagina nog open stond.
        salon_deactivated: lang === "es" ? "Este salón ya no acepta reservas en línea." : isNl ? "Deze salon neemt geen online boekingen meer aan." : "This salon is no longer taking online bookings.",
        invalid_service: lang === "es" ? "Este tratamiento ya no está disponible — recarga la página." : isNl ? "Deze behandeling is niet meer beschikbaar — ververs de pagina." : "This service is no longer available — please reload.",
        invalid_variant: lang === "es" ? "Esta variante ya no está disponible — recarga la página." : isNl ? "Deze variant is niet meer beschikbaar — ververs de pagina." : "This variant is no longer available — please reload.",
        invalid_extra: lang === "es" ? "Este extra ya no está disponible — recarga la página." : isNl ? "Deze extra is niet meer beschikbaar — ververs de pagina." : "This extra is no longer available — please reload.",
        // book-appointment weigert met invalid_product als een besteld product
        // intussen inactief of offline gehaald is (visible_online=false) —
        // zonder deze regel kreeg de klant de generieke "er ging iets mis".
        invalid_product: lang === "es"
          ? "Este producto ya no está disponible en línea — recarga la página."
          : isNl
            ? "Dit product is niet meer online beschikbaar — ververs de pagina."
            : "This product is no longer available online — please reload.",
        invalid_staff: lang === "es" ? "Este estilista ya no está disponible — recarga la página." : isNl ? "Deze medewerker is niet meer beschikbaar — ververs de pagina." : "This staff member is no longer available — please reload.",
        staff_not_assigned: lang === "es" ? "Este estilista no realiza este tratamiento." : isNl ? "Deze medewerker doet deze behandeling niet." : "This staff member does not perform this treatment.",
        staff_extra_excluded: lang === "es" ? "Este estilista no realiza uno de los extras elegidos — ajusta tu selección." : isNl ? "Deze medewerker voert een van de gekozen extra's niet uit — pas je keuze aan." : "This staff member doesn't perform one of the chosen extras — please adjust your selection.",
        staff_required: lang === "es" ? "Elige un estilista para cada tratamiento." : isNl ? "Kies een medewerker voor elke behandeling." : "Pick a stylist for each treatment.",
        staff_day_blocked: lang === "es" ? "Este estilista no está disponible este día." : isNl ? "Deze medewerker is niet beschikbaar op deze dag." : "This stylist isn't available on this day.",
        staff_service_day_blocked: lang === "es" ? "Este estilista no realiza este tratamiento ese día — elige otro día u otro estilista." : isNl ? "Deze medewerker doet deze behandeling niet op deze dag — kies een andere dag of medewerker." : "This stylist doesn't take this treatment on that day — pick another day or stylist.",
        service_day_blocked: lang === "es" ? "Este tratamiento no está disponible ese día." : isNl ? "Deze behandeling is niet beschikbaar op deze dag." : "This treatment isn't available on that day.",
        staff_time_blocked: lang === "es" ? "Este estilista no está disponible en esta franja horaria." : isNl ? "Deze medewerker is niet beschikbaar in dit tijdvak." : "This stylist isn't available in this time window.",
        staff_not_available: lang === "es" ? "Este estilista no trabaja a esta hora." : isNl ? "Deze medewerker werkt niet op dit tijdstip." : "This stylist doesn't work at this time.",
        products_not_available: lang === "es" ? "Los productos no están disponibles ahora mismo — quítalos de tu reserva." : isNl ? "Producten zijn nu even niet beschikbaar — haal ze uit je boeking." : "Products aren't available right now — please remove them from your booking.",
        too_many_products: lang === "es" ? "Demasiados productos en una sola reserva — reduce la cantidad." : isNl ? "Te veel producten in één boeking — verklein je aantal." : "Too many products in one booking — please reduce the quantity.",
        // Klantenstop (25-11-2026). Normaal toont het blok in de bevestigstap
        // dit (zie hieronder); deze tekst is het vangnet.
        new_clients_paused: lang === "es"
          ? "Este salón solo acepta reservas online de clientes existentes."
          : isNl
            ? "Deze salon neemt online alleen boekingen van bestaande klanten aan."
            : "This salon only takes online bookings from existing clients.",
      };
      // Drie fallback-lagen vóór de generieke tekst (Faisal 29-08: "zeg WAAROM"):
      // 1. db_error_*/create_failed = onze kant → "probeer zo opnieuw";
      // 2. malformed/verouderde payloads (oude gecachte bundle, m.n. de
      //    Instagram-webview) → expliciet "je pagina lijkt verouderd";
      // 3. écht onbekend → generieke tekst MET de servercode erbij, zodat de
      //    salon bij een supportvraag meteen kan doorgeven wat er stond.
      const STALE_CODES = ["variant_required", "invalid_json", "missing_salon_slug", "missing_services", "too_many_services", "invalid_date", "invalid_time", "missing_client", "invalid_request", "invalid_datetime", "variant_service_mismatch", "extra_service_mismatch", "invalid_location"];
      let msg = MAP[code];
      if (!msg) {
        if (code.startsWith("db_error") || code === "client_create_failed" || code === "appointment_create_failed") {
          msg = lang === "es" ? "Algo salió mal por nuestra parte. Inténtalo de nuevo en un momento." : isNl ? "Er ging iets mis aan onze kant. Probeer het over een minuutje opnieuw." : "Something went wrong on our side. Please try again in a minute.";
        } else if (STALE_CODES.includes(code)) {
          msg = lang === "es" ? "Tu página parece desactualizada — recárgala e inténtalo de nuevo." : isNl ? "Je pagina lijkt verouderd — ververs de pagina en probeer het opnieuw." : "Your page looks out of date — please refresh the page and try again.";
        } else {
          msg = t.bookingError + (code && code !== "booking_failed" ? ` (${code})` : "");
        }
      }
      // Niet alleen vertellen wat er mis is, maar de klant er ook heenbrengen:
      // terug naar de gegevens-stap met het telefoonveld gemarkeerd en gefocust.
      if (code === "phone_required" || code === "invalid_phone") {
        // De rode uitleg onder het veld zegt "vul je nummer in"; bij een
        // ongeldig nummer volstaan de melding hierboven en de focus op het veld.
        if (code === "phone_required") setPhoneError(true);
        // Moest de klant terug naar de tijdkeuze, dan noemt de melding dat ook.
        if (!goToStep(3)) msg = `${timeGoneText} ${msg}`;
        setTimeout(() => {
          try {
            const el = document.getElementById("vl-booking-phone");
            el?.scrollIntoView({ block: "center", behavior: "smooth" });
            el?.focus();
          } catch { /* focus is best-effort */ }
        }, 300);
      } else if (code === "prepay_too_late" || code === "prepay_not_available") {
        // Terug naar de betaalkeuze (stap 3) met "bij de afspraak" gekozen.
        setForm(f => ({ ...f, payment: "on-arrival" }));
        if (!goToStep(3)) msg = `${timeGoneText} ${msg}`;
      }
      if (code === "new_clients_paused") {
        // Klantenstop: blijvend blok met contactknop in de bevestigstap, geen toast.
        setKsRejectedStaff(Array.isArray(err?.staffIds) ? err.staffIds : []);
        setKsRejected(true);
        setTimeout(() => {
          try { document.querySelector("[data-ks-rejected]")?.scrollIntoView({ block: "center", behavior: "smooth" }); } catch { /* best-effort */ }
        }, 60);
      } else {
        setErrorToast(msg);
        setTimeout(() => setErrorToast(""), 5000);
      }
      setSubmitting(false);
      submittingRef.current = false;
    }
  };


  // ─── KLANTENSTOP (25-11-2026) ─────────────────────────────────
  // Melding vooraf (profielpagina en de eerste stap van het boeken) voor wie
  // niet als klant op dit toestel bekend is, en het blok na een weigering met
  // een knop om de salon te bereiken. Geen gegevens van wie dan ook: alleen wat
  // de bezoeker zelf invulde en de openbare contactgegevens van de salon.
  const ksSalonName = initialSalon.name || (lang === "nl" ? "Deze salon" : lang === "es" ? "Este salón" : "This salon");
  const renderKsNotice = (where) => (!ksOn || knownDevice || !ksDeviceChecked) ? null : (
    <div data-ks-notice={where} role="note" style={{ display: "flex", gap: 10, alignItems: "flex-start", background: `${accent}10`, border: `1px solid ${accent}30`, borderRadius: 12, padding: "12px 14px", margin: where === "profile" ? "28px 0 0" : "0 0 16px", textAlign: "left" }}>
      <span aria-hidden="true" style={{ color: accentText, flexShrink: 0, marginTop: 1, display: "inline-flex" }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" /></svg>
      </span>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: c.text, marginBottom: 3 }}>
          {lang === "nl" ? "Geen nieuwe klanten op dit moment" : lang === "es" ? "Ahora no acepta clientes nuevos" : "Not taking new clients right now"}
        </div>
        <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.5 }}>
          {lang === "nl"
            ? `${ksSalonName} neemt op dit moment geen nieuwe klanten aan. Ben je al klant? Boek dan met het e-mailadres dat de salon van je heeft. Heeft de salon alleen je telefoonnummer, dan werkt dat ook.`
            : lang === "es"
              ? `${ksSalonName} no acepta clientes nuevos en este momento. ¿Ya eres cliente? Reserva con el correo electrónico que el salón tiene de ti. Si el salón solo tiene tu número de teléfono, también sirve.`
              : `${ksSalonName} isn't taking new clients at the moment. Already a client? Book with the email address the salon has for you. If the salon only has your phone number, that works too.`}
        </div>
      </div>
    </div>
  );
  // Eén contactknop, in deze volgorde: WhatsApp, bellen, mailen, Instagram.
  const ksContactButton = () => {
    const btn = { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, textDecoration: "none", flex: "1 1 180px" };
    const wa = initialSalon.whatsapp_number;
    if (wa) {
      const msg = lang === "nl"
        // Neutraal: het blok staat ook bij een bestaande klant wiens gegevens
        // net niet overeenkwamen (ander adres of nummer dan de salon heeft).
        ? `Hoi ${initialSalon.name || ""}, ik wil graag een afspraak maken, maar online boeken lukt niet: ik word niet herkend als klant. Kunnen jullie me helpen?`
        : lang === "es"
          ? `Hola ${initialSalon.name || ""}, quiero pedir una cita, pero no puedo reservar online: no me reconocen como cliente. ¿Me pueden ayudar?`
          : `Hi ${initialSalon.name || ""}, I'd like to book an appointment, but I can't book online: I'm not recognised as a client. Could you help me?`;
      return (
        <a href={getWhatsAppUrl(wa, msg, initialSalon.country_code)} target="_blank" rel="noopener noreferrer" className="btn-ghost" data-ks-contact="whatsapp" style={{ ...btn, color: "#25d366", borderColor: "rgba(37,211,102,0.35)" }}>
          <WhatsAppLogo size={15} /> {lang === "nl" ? "WhatsApp de salon" : lang === "es" ? "WhatsApp al salón" : "WhatsApp the salon"}
        </a>
      );
    }
    const tel = String(initialSalon.salon_phone || "").replace(/[^\d+]/g, "");
    if (tel.replace(/\D/g, "").length >= 6) {
      return (
        <a href={`tel:${tel}`} className="btn-ghost" data-ks-contact="phone" style={btn}>
          <NavIcon name="phone" size={14} color="currentColor" /> {lang === "nl" ? "Bel de salon" : lang === "es" ? "Llama al salón" : "Call the salon"}
        </a>
      );
    }
    const mail = String(initialSalon.salon_email || "").trim();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
      return (
        <a href={`mailto:${mail}`} className="btn-ghost" data-ks-contact="email" style={btn}>
          <NavIcon name="mail" size={14} color="currentColor" /> {lang === "nl" ? "Mail de salon" : lang === "es" ? "Escribe al salón" : "Email the salon"}
        </a>
      );
    }
    const ig = igHandle(initialSalon.salon_instagram);
    if (ig) {
      return (
        <a href={`https://instagram.com/${ig}`} target="_blank" rel="noopener noreferrer" className="btn-ghost" data-ks-contact="instagram" style={btn}>
          <NavIcon name="instagram" size={14} color="currentColor" /> Instagram
        </a>
      );
    }
    return null;
  };
  // Klantenstop per medewerker (26-11-2026): staff_members.new_clients_mode via
  // public_staff ('open' | 'salon' | 'own'). Openbare salonconfiguratie, dus
  // voor iedereen zichtbaar; de chip blijft altijd kiesbaar (bestaande klanten
  // moeten haar nog kunnen kiezen). Alleen een label, de server beslist.
  const ksStaffModeLabel = (m) => {
    const mode = m?.new_clients_mode;
    if (mode === "salon") return lang === "nl" ? "Alleen klanten van de salon" : lang === "es" ? "Solo clientes del salón" : "Salon clients only";
    if (mode === "own") return lang === "nl" ? "Alleen eigen klanten" : lang === "es" ? "Solo clientes propios" : "Own clients only";
    return null;
  };
  const renderKsStaffModeLabel = (m, style = null) => {
    const label = ksStaffModeLabel(m);
    return label ? <div data-ks-staff-mode={m.new_clients_mode} style={{ fontSize: 10, color: c.textMuted, marginTop: 2, ...(style || {}) }}>{label}</div> : null;
  };
  // Eén zin per gesloten stylist. Onbekende of intussen weer open stand (oude
  // pagina): neutraal "bestaande klanten", want de server weigerde wel.
  const ksStaffSentence = (m) => {
    const mode = m?.new_clients_mode;
    if (lang === "nl") return mode === "own" ? `${m.name} neemt online alleen eigen klanten aan` : mode === "salon" ? `${m.name} neemt online alleen klanten van de salon aan` : `${m.name} neemt online alleen bestaande klanten aan`;
    if (lang === "es") return mode === "own" ? `${m.name} solo acepta reservas online de sus propios clientes` : mode === "salon" ? `${m.name} solo acepta reservas online de clientes del salón` : `${m.name} solo acepta reservas online de clientes existentes`;
    return mode === "own" ? `${m.name} only takes her own clients online` : mode === "salon" ? `${m.name} only takes salon clients online` : `${m.name} only takes existing clients online`;
  };
  // De stylistes uit staff_ids die deze pagina kent, in de volgorde van het team.
  const ksRejectedMembers = () => {
    if (!ksRejectedStaff.length) return [];
    const ids = new Set(ksRejectedStaff);
    return (initialSalon.staff || []).filter(m => ids.has(String(m.id)));
  };
  const renderKsRejected = () => {
    if (!ksRejected) return null;
    const perStaff = ksRejectedStaff.length > 0;
    const members = perStaff ? ksRejectedMembers() : [];
    // Bij wie de klant "bekend" moet zijn, voor de uitlegzin. Eén stylist met
    // eigen klanten (en geen salonbrede stop): haar naam. Alleen salonklanten
    // of de salonbrede stop: de salon. Anders neutraal.
    const ksWho = (() => {
      if (members.length === 1 && members[0].new_clients_mode === "own" && !ksOn) {
        return lang === "nl" ? `klant van ${members[0].name}` : lang === "es" ? `cliente de ${members[0].name}` : `a client of ${members[0].name}`;
      }
      if (ksOn || (members.length > 0 && members.every(m => m.new_clients_mode === "salon"))) {
        return lang === "nl" ? `klant van ${ksSalonName}` : lang === "es" ? `cliente de ${ksSalonName}` : `a client of ${ksSalonName}`;
      }
      return lang === "nl" ? "bestaande klant" : lang === "es" ? "cliente existente" : "an existing client";
    })();
    // "Kies een andere medewerker" alleen als er iemand anders te kiezen valt.
    const otherStaffExists = perStaff && (initialSalon.staff || []).some(m => !ksRejectedStaff.includes(String(m.id)));
    const btnStyle = { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, flex: "1 1 180px" };
    return (
      <div data-ks-rejected role="alert" style={{ background: `${c.warning}12`, border: `1px solid ${c.warning}44`, borderRadius: 12, padding: "14px 16px", marginBottom: 16, textAlign: "left" }}>
        <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
          <span aria-hidden="true" style={{ flexShrink: 0, marginTop: 1, display: "inline-flex" }}><NavIcon name="alerttri" size={16} color={c.warning} /></span>
          <div style={{ minWidth: 0 }}>
            {perStaff && members.length > 0 ? (
              <div data-ks-rejected-staff style={{ marginBottom: 4 }}>
                {members.map(m => (
                  <div key={m.id} style={{ fontSize: 13, fontWeight: 600, color: c.text, lineHeight: 1.45 }}>{ksStaffSentence(m)}</div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 13, fontWeight: 600, color: c.text, marginBottom: 4 }}>
                {lang === "nl" ? "Online boeken is alleen voor bestaande klanten" : lang === "es" ? "La reserva online es solo para clientes existentes" : "Online booking is for existing clients only"}
              </div>
            )}
            <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.5 }}>
              {!perStaff
                ? (lang === "nl"
                  ? `We herkennen deze gegevens niet als klant van ${ksSalonName}. Ben je al klant? Gebruik dan het e-mailadres dat de salon van je heeft; heeft de salon alleen je telefoonnummer, dan werkt dat ook. Nieuw bij de salon? Neem dan even contact op.`
                  : lang === "es"
                    ? `No reconocemos estos datos como cliente de ${ksSalonName}. ¿Ya eres cliente? Usa el correo electrónico que el salón tiene de ti; si el salón solo tiene tu número de teléfono, también sirve. ¿Eres nuevo en el salón? Ponte en contacto con ellos.`
                    : `We don't recognise these details as a client of ${ksSalonName}. Already a client? Use the email address the salon has for you; if the salon only has your phone number, that works too. New to the salon? Please get in touch with them.`)
                : (lang === "nl"
                  ? `We herkennen deze gegevens niet als ${ksWho}. Ben je al klant? Gebruik dan het e-mailadres dat de salon van je heeft; heeft de salon alleen je telefoonnummer, dan werkt dat ook. ${otherStaffExists ? "Of kies een andere medewerker, of neem even contact op met de salon." : "Nieuw? Neem dan even contact op met de salon."}`
                  : lang === "es"
                    ? `No reconocemos estos datos como ${ksWho}. ¿Ya eres cliente? Usa el correo electrónico que el salón tiene de ti; si el salón solo tiene tu número de teléfono, también sirve. ${otherStaffExists ? "También puedes elegir a otra persona del equipo o ponerte en contacto con el salón." : "¿Eres nuevo? Ponte en contacto con el salón."}`
                    : `We don't recognise these details as ${ksWho}. Already a client? Use the email address the salon has for you; if the salon only has your phone number, that works too. ${otherStaffExists ? "Or pick another team member, or get in touch with the salon." : "New here? Please get in touch with the salon."}`)}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
          {ksContactButton()}
          <button type="button" className="btn-ghost" data-ks-edit style={btnStyle} onClick={() => { setKsRejected(false); goToStep(3); }}>
            {lang === "nl" ? "Gegevens aanpassen" : lang === "es" ? "Cambiar mis datos" : "Change my details"}
          </button>
          {otherStaffExists && (
            <button type="button" className="btn-ghost" data-ks-other-staff style={btnStyle} onClick={() => { setKsRejected(false); goToStep(1); }}>
              {lang === "nl" ? "Kies een andere medewerker" : lang === "es" ? "Elegir a otra persona" : "Choose another team member"}
            </button>
          )}
        </div>
      </div>
    );
  };

  // ─── SALON PROFILE VIEW ─────────────────────────────────────
  const FULL_DAYS = lang === "nl" ? DAY_FULL_NL : lang === "es" ? DAY_FULL_ES : DAY_FULL_EN;

  // Salon-klok, niet de apparaatklok — zie de getToday-shadow hierboven.
  const _nowDate = getToday();
  const todayDayIndex = _nowDate.getDay();
  const todayStr = fmt(_nowDate);
  // Dichte stukken van een open dag (middagpauze + salonbrede tijdblokkades),
  // samengevoegd en geknipt op de openingstijden, in minuten.
  const toMinHM = (s) => { const [h, m] = String(s || "").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
  const closedStretches = (hrs, dateStr) => {
    const openMins = toMinHM(hrs.open), closeMins = toMinHM(hrs.close);
    const raw = [];
    if (hrs.break_start && hrs.break_end) raw.push({ start: toMinHM(hrs.break_start), end: toMinHM(hrs.break_end) });
    raw.push(...salonTimeBlocksOn(dateStr));
    const merged = [];
    for (const iv of raw.map(b => ({ start: Math.max(b.start, openMins), end: Math.min(b.end, closeMins) })).filter(b => b.end > b.start).sort((a, b) => a.start - b.start)) {
      const last = merged[merged.length - 1];
      if (last && iv.start <= last.end) last.end = Math.max(last.end, iv.end);
      else merged.push({ ...iv });
    }
    // Eerste open minuut vanaf m, of null als de rest van de dag dicht is.
    const openFrom = (m) => {
      let x = Math.max(m, openMins);
      for (const iv of merged) if (x >= iv.start && x < iv.end) x = iv.end;
      return x < closeMins ? x : null;
    };
    return { openMins, closeMins, merged, openFrom };
  };
  // Vandaag: wat er vandaag écht geldt — blokkades, vakantie en uitzonderingen
  // meegerekend (getEffectiveHours, dezelfde bron als de datumstrip). Een dag
  // die door salonbrede tijdblokkades helemaal dichtzit, telt als gesloten.
  // Eerst las de status alleen het weekrooster: "Open" op een vakantiedag
  // terwijl de boekingsstap de dag dicht toonde.
  const todayEffective = (() => {
    const h = getEffectiveHours(todayStr) || { closed: true };
    if (h.closed || !h.open || !h.close) return h;
    const cs = closedStretches(h, todayStr);
    return cs.openFrom(cs.openMins) === null ? { closed: true } : h;
  })();
  // Recurring weekly hours per day index. For team accounts the source of
  // truth is the staff schedule — owners often leave the salon/location
  // business_hours at their default values (Mon–Fri 09:00–17:30 open),
  // which then misrepresent reality. So: if *any* active staff member has
  // working_hours configured for this weekday, derive the open window
  // from the union of those who aren't closed. If everybody with hours
  // is closed → really closed. Only when no staff has hours at all do
  // we fall back to the salon/location business_hours.
  // De weekdag van VANDAAG geeft de echte uren van vandaag (todayEffective):
  // de rij "vandaag" in beide urenkaarten en de open/dicht-status kloppen zo
  // ook op een blokkade- of vakantiedag. Andere dagen blijven het weekrooster.
  // getRegularWeeklyHours = het gewone weekrooster (ook voor Google, zie
  // salonLd hieronder); getWeeklyHours = idem, maar vandaag de echte uren.
  const getWeeklyHours = (dayIdx) => dayIdx === todayDayIndex ? todayEffective : getRegularWeeklyHours(dayIdx);
  const getRegularWeeklyHours = (dayIdx) => {
    if (initialSalon.account_type === "team") {
      const staffDays = (initialSalon.staff || [])
        .filter(s => s.active !== false)
        .map(s => s.working_hours?.[dayIdx])
        .filter(Boolean);
      if (staffDays.length > 0) {
        const openWindows = staffDays.filter(d => !d.closed);
        if (openWindows.length === 0) return { closed: true };
        // See getEffectiveHours for the "why". A staff row saved as
        // closed:false but missing open or close is broken data (legacy
        // toggle bug); fall back to the salon business_hours for that day
        // rather than "00:00" so we never show times like "00:00 – 18:00".
        const salonFallback = activeHours[dayIdx] || DEFAULT_HOURS[dayIdx] || {};
        const fbOpen = salonFallback.open || "09:00";
        const fbClose = salonFallback.close || "17:30";
        let open = "23:59", close = "00:00";
        for (const w of openWindows) {
          const o = w.open || fbOpen;
          const cl = w.close || fbClose;
          if (o < open) open = o;
          if (cl > close) close = cl;
        }
        return { closed: false, open, close };
      }
    }
    return activeHours[dayIdx] || DEFAULT_HOURS[dayIdx];
  };
  const todayHoursObj = getWeeklyHours(todayDayIndex) || { closed: true };
  // Compute both an "is open now" boolean AND a status label with the right
  // phrasing for each case (day-closed vs before-open vs after-close vs open).
  const { salonIsOpen, salonStatusLabel } = (() => {
    if (todayHoursObj.closed) {
      return { salonIsOpen: false, salonStatusLabel: t.closedToday };
    }
    if (!todayHoursObj.open || !todayHoursObj.close) {
      return { salonIsOpen: false, salonStatusLabel: t.closedNow };
    }
    const [openH] = String(todayHoursObj.open).split(":").map(Number);
    const [closeH] = String(todayHoursObj.close).split(":").map(Number);
    if (Number.isNaN(openH) || Number.isNaN(closeH)) {
      return { salonIsOpen: false, salonStatusLabel: t.closedNow };
    }
    const mins = _nowDate.getHours() * 60 + _nowDate.getMinutes();
    const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    // Middagpauze én salonbrede tijdblokkades van vandaag tellen als dicht:
    // erin = "Gesloten · opent om <einde>", ervoor = "Open · sluit om <begin>".
    const { closeMins, merged, openFrom } = closedStretches(todayHoursObj, todayStr);
    if (mins >= closeMins) {
      return { salonIsOpen: false, salonStatusLabel: t.closedNow };
    }
    const nu = openFrom(mins);
    if (nu !== mins) {
      return { salonIsOpen: false, salonStatusLabel: nu === null ? t.closedNow : `${t.closedNow} · ${t.opensAt} ${fmtTime(hhmm(nu))}` };
    }
    const nextShut = merged.find(iv => iv.start > mins);
    return { salonIsOpen: true, salonStatusLabel: `${t.openNow} · ${t.closesAt} ${fmtTime(nextShut ? hhmm(nextShut.start) : todayHoursObj.close)}` };
  })();

  // "09:00 – 12:00 & 13:00 – 17:00" wanneer een dag een middagpauze heeft;
  // zonder pauze het vertrouwde "09:00 – 17:00".
  const fmtDayHours = (h) => h.break_start && h.break_end
    ? `${fmtTime(h.open)} – ${fmtTime(h.break_start)} & ${fmtTime(h.break_end)} – ${fmtTime(h.close)}`
    : `${fmtTime(h.open)} – ${fmtTime(h.close)}`;

  const avgRating = initialSalon.reviews?.length > 0
    ? (initialSalon.reviews.reduce((s, r) => s + r.rating, 0) / initialSalon.reviews.length).toFixed(1)
    : null;
  // Cijfer met komma waar dat hoort (nl/es 4,8; en 4.8).
  const fmtRating = (n) => Number(n).toLocaleString(dateLocale(lang), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  // Reviews per medewerker (02-12-2026): alleen bij 2+ actieve teamleden
  // (initialSalon.staff is al alleen actief). Een id dat niet meer in het team
  // staat telt niet mee; reviews zonder staff (anoniem, schakelaar uit,
  // niemand) tellen alleen in het salongetal.
  const staffReviewsOn = (initialSalon.staff || []).length >= 2;
  const staffReviewStats = useMemo(() => {
    const out = {};
    if (!staffReviewsOn) return out;
    for (const m of initialSalon.staff) {
      let sum = 0, count = 0;
      for (const r of initialSalon.reviews || []) {
        const n = staffRatingOf(r, m.id);
        if (n != null) { sum += n; count += 1; }
      }
      if (count > 0) out[m.id] = { sum, count, avg: sum / count };
    }
    return out;
  }, [staffReviewsOn, initialSalon.staff, initialSalon.reviews]);
  // Kleine beoordelingsregel onder de rol (teamkaart, teamvenster, kiezer):
  // één ster + gemiddelde + (aantal), pas vanaf STAFF_RATING_MIN reviews.
  // reserve: lege regel van dezelfde hoogte, zodat chips in één rij gelijk blijven.
  const renderStaffRating = (id, { size = 11, fontSize = 11.5, justify = "flex-start", reserve = false } = {}) => {
    const st = staffReviewStats[id];
    const h = Math.round(Math.max(size, fontSize) * 1.3);
    if (!st || st.count < STAFF_RATING_MIN) return reserve ? <div aria-hidden="true" style={{ height: h, marginTop: 2 }} /> : null;
    const avg = fmtRating(st.avg);
    return (
      <div data-staff-rating role="img"
        aria-label={lang === "nl" ? `${avg} van 5 sterren, ${st.count} reviews` : lang === "es" ? `${avg} de 5 estrellas, ${st.count} reseñas` : `${avg} out of 5 stars, ${st.count} reviews`}
        style={{ display: "flex", alignItems: "center", justifyContent: justify, gap: 4, height: h, marginTop: 2, fontSize, color: c.textSub, whiteSpace: "nowrap" }}>
        <svg width={size} height={size} viewBox="0 0 20 20" fill={accent} aria-hidden="true" style={{ flexShrink: 0 }}>
          <path d="M10 1l2.39 4.84 5.34.78-3.87 3.77.91 5.32L10 13.28l-4.77 2.43.91-5.32L2.27 6.62l5.34-.78L10 1z" />
        </svg>
        <span aria-hidden="true"><span style={{ fontWeight: 600, color: c.text }}>{avg}</span> ({st.count})</span>
      </div>
    );
  };
  const staffHasRatingLine = (id) => (staffReviewStats[id]?.count || 0) >= STAFF_RATING_MIN;
  // Gestructureerde gegevens voor Google (punt 7, 12-11-2026): één
  // <script type="application/ld+json"> in de <head> met precies wat de pagina
  // toont: naam, adres, uren (urenkaart), telefoon, prijsbereik (dienstenlijst)
  // en de beoordeling. Weg zodra de pagina sluit. Zie salonSchema.js.
  const salonLd = (() => {
    let low = Infinity, high = 0;
    for (const s of initialSalon.services || []) {
      const vs = (s.variants || []).map(v => parseFloat(v.price)).filter(n => Number.isFinite(n) && n > 0);
      const from = s.variants?.length > 0 ? variantFromPrice(s.variants) : parseFloat(s.price);
      const top = s.variants?.length > 0 ? Math.max(0, ...vs) : parseFloat(s.price);
      if (Number.isFinite(from) && from > 0) low = Math.min(low, from);
      if (Number.isFinite(top) && top > 0) high = Math.max(high, top);
    }
    const priceRange = high > 0 && low < Infinity
      ? (low >= high ? fmtPrice(cur, high) : `${fmtPrice(cur, low)} – ${fmtPrice(cur, high)}`)
      : "";
    return jsonLdText(salonJsonLd({
      salon: {
        name: initialSalon.name,
        url: initialSalon.slug ? `https://www.vellu.cc/${initialSalon.slug}` : "",
        city: initialSalon.city,
        address: initialSalon.address,
        countryCode: initialSalon.country_code,
        phone: (initialSalon.salon_phone || "").trim() || (initialSalon.whatsapp_number || "").trim(),
        email: initialSalon.salon_email,
        instagram: initialSalon.salon_instagram,
        coverUrl: initialSalon.cover_image_url,
        logoUrl: initialSalon.logo_url,
      },
      weekly: [0, 1, 2, 3, 4, 5, 6].map(d => getRegularWeeklyHours(d)),
      rating: avgRating ? { value: Number(avgRating), count: initialSalon.reviews.length } : null,
      priceRange,
    }));
  })();
  const salonLdOn = !initialSalon.is_demo;
  useEffect(() => {
    // Demosalon (Bloom): verzonnen reviews horen niet als echte salon in Google.
    if (!salonLdOn) return;
    let el = document.getElementById("vl-salon-ld");
    if (!el) {
      el = document.createElement("script");
      el.type = "application/ld+json";
      el.id = "vl-salon-ld";
      document.head.appendChild(el);
    }
    el.textContent = salonLd;
    return () => { el.remove(); };
  }, [salonLd, salonLdOn]);
  // Chips boven de reviews alleen als 2+ teamleden minstens één review aan
  // hun naam hebben (teamvolgorde). Met een chip gekozen tonen de tegel, de
  // balken, de sortering en de kaarten háár sterren.
  const reviewChipStaff = staffReviewsOn ? initialSalon.staff.filter(m => staffReviewStats[m.id]) : [];
  const reviewStaffId = reviewChipStaff.length >= 2 && reviewChipStaff.some(m => m.id === reviewStaffFilter) ? reviewStaffFilter : null;
  const shownRatingOf = (r) => (reviewStaffId ? staffRatingOf(r, reviewStaffId) : r.rating);
  const shownReviews = reviewStaffId
    ? (initialSalon.reviews || []).filter(r => staffRatingOf(r, reviewStaffId) != null)
    : (initialSalon.reviews || []);
  // Eerst op één decimaal, net als avgRating: cijfer en sterren lopen dan gelijk.
  const shownAvg = reviewStaffId
    ? Number(staffReviewStats[reviewStaffId].avg.toFixed(1))
    : (avgRating ? Number(avgRating) : 0);
  const ratingBreakdown = [5, 4, 3, 2, 1].map(r => ({
    stars: r,
    count: shownReviews.filter(rv => shownRatingOf(rv) === r).length,
  }));

  const sortedReviews = [...shownReviews].sort((a, b) => {
    if (reviewSort === "rating") return shownRatingOf(b) - shownRatingOf(a);
    return new Date(b.created_at) - new Date(a.created_at);
  });
  // "bij Esther" / "bij Esther en Lady" op een reviewkaart, in teamvolgorde.
  const reviewStaffLine = (r) => {
    if (!staffReviewsOn) return "";
    const names = initialSalon.staff.filter(m => staffRatingOf(r, m.id) != null).map(m => m.name).filter(Boolean);
    if (names.length === 0) return "";
    const last = names[names.length - 1];
    // Spaans: "y" wordt "e" vóór een i-klank (Esther e Isabel).
    const and = lang === "nl" ? " en " : lang === "es" ? (/^h?i(?![aeouáéóú])/i.test(last) ? " e " : " y ") : " and ";
    const list = names.length === 1 ? last : names.slice(0, -1).join(", ") + and + last;
    return `${lang === "nl" ? "bij" : lang === "es" ? "con" : "with"} ${list}`;
  };

  const getRelativeTime = (dateStr) => {
    const diff = Date.now() - new Date(dateStr).getTime();
    const dys = Math.floor(diff / 86400000);
    if (dys < 1) return lang === "nl" ? "vandaag" : lang === "es" ? "hoy" : "today";
    // Enkelvoud bij 1 ("1 maand geleden", niet "1 maanden geleden").
    const one = (nl, en, es) => `1 ${lang === "nl" ? nl : lang === "es" ? es : en}`;
    if (dys < 7) return dys === 1 ? one("dag geleden", "day ago", "día atrás") : `${dys} ${t.nDaysAgo}`;
    const wk = Math.floor(dys / 7);
    if (dys < 30) return wk === 1 ? one("week geleden", "week ago", "semana atrás") : `${wk} ${t.nWeeksAgo}`;
    const mo = Math.floor(dys / 30);
    return mo === 1 ? one("maand geleden", "month ago", "mes atrás") : `${mo} ${t.nMonthsAgo}`;
  };

  const allPhotos = initialSalon.services.flatMap(s => (s.photos || []).map(p => {
    const obj = typeof p === "string" ? { url: p } : p;
    return { ...obj, serviceName: svcName(s) };
  }));

  const profileFilteredServices = servicesForFilter(initialSalon.services, categories, profileCategory);

  const scrollToProfileSection = (tabId) => {
    setProfileTab(tabId);
    isScrollingToTab.current = true;
    const el = profileSectionRefs.current[tabId];
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => { isScrollingToTab.current = false; }, 800);
  };

  const StarRow = ({ rating: r, size = 13 }) => (
    <span style={{ display: "inline-flex", gap: 1 }}>
      {[1,2,3,4,5].map(i => (
        <svg key={i} width={size} height={size} viewBox="0 0 20 20" fill={i <= r ? accent : c.inputBg}>
          <path d="M10 1l2.39 4.84 5.34.78-3.87 3.77.91 5.32L10 13.28l-4.77 2.43.91-5.32L2.27 6.62l5.34-.78L10 1z" />
        </svg>
      ))}
    </span>
  );

  const profileTabs = [
    { id: "services", label: t.profileServices },
    ...(initialSalon.staff?.length > 0 ? [{ id: "team", label: t.profileTeam }] : []),
    ...(allPhotos.length > 0 ? [{ id: "gallery", label: t.profileGallery }] : []),
    ...(initialSalon.reviews?.length > 0 ? [{ id: "reviews", label: t.profileReviews }] : []),
    { id: "contact", label: t.profileContact },
  ];
  // Mobiel past de tabstrook (Diensten/Team/Reviews/Contact) niet naast logo
  // en schakelaars: hij was ~80 px breed en toonde alleen "Diensten", zonder
  // enige hint dat er meer was. Een vervagende rand aan de kant waar nog tabs
  // staan maakt duidelijk dat je kunt vegen; we meten of hij overloopt.
  const [tabsEdge, setTabsEdge] = useState({ left: false, right: false });
  useEffect(() => {
    const el = profileTabsBarRef.current;
    if (!el || mode !== "profile") return;
    const meet = () => {
      const left = el.scrollLeft > 2;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      setTabsEdge(s => (s.left === left && s.right === right ? s : { left, right }));
    };
    meet();
    el.addEventListener("scroll", meet, { passive: true });
    window.addEventListener("resize", meet);
    return () => { el.removeEventListener("scroll", meet); window.removeEventListener("resize", meet); };
  }, [mode, profileTabs.length, lang]);
  const tabsMask = (tabsEdge.left || tabsEdge.right)
    ? `linear-gradient(to right, ${tabsEdge.left ? "transparent 0, #000 18px" : "#000 0"}, ${tabsEdge.right ? "#000 calc(100% - 26px), transparent 100%" : "#000 100%"})`
    : undefined;

  // "Eerstvolgend" in hero en zijkolom = het eerste écht boekbare slot: exact
  // firstOpenSlot, dezelfde berekening als de kaart in stap 2 (salonklok,
  // bestaande boekingen, blokkades, vakanties, voorlooptijd). Eerst toonden we
  // hier de openingstijd van de eerste open dag op de apparaatklok — "Vandaag
  // 09:00" om 10:51, of op een dag die helemaal geblokkeerd was.
  // De vorm blijft { dayLabel, hrs }: de hero toont `${dayLabel} ${hrs.open}`
  // en de zijkolom `${dayLabel} beschikbaar · fmtDayHours(hrs)`. hrs.open is
  // daarom de eerste vrije tijd en hrs.close de sluitingstijd van die dag.
  const nextOpen = (() => {
    if (!firstOpenSlot) return null;
    const ds = firstOpenSlot.date;
    const hrs = { ...(getEffectiveHours(ds) || {}), closed: false, open: firstOpenSlot.time };
    // Eerste slot ná de middagpauze: dan hoort die pauze niet meer in de reeks.
    if (hrs.break_start && hrs.break_end && firstOpenSlot.time >= hrs.break_start) {
      delete hrs.break_start;
      delete hrs.break_end;
    }
    const tomorrow = new Date(getToday());
    tomorrow.setDate(tomorrow.getDate() + 1);
    const dayLabel = ds === fmt(getToday())
      ? (lang === "nl" ? "Vandaag" : lang === "es" ? "Hoy" : "Today")
      : ds === fmt(tomorrow)
        ? (lang === "nl" ? "Morgen" : lang === "es" ? "Mañana" : "Tomorrow")
        : capFirst(parseDate(ds).toLocaleDateString(lang === "nl" ? "nl-NL" : lang === "es" ? "es-ES" : "en-US", { weekday: "long", day: "numeric", month: "short" }));
    return { dayLabel, hrs };
  })();
  const nextAvailableLabel = lang === "nl" ? "Eerstvolgend" : lang === "es" ? "Próxima disponibilidad" : "Next available";

  // Uitleg bij "te vroeg"-dagen (12-12-2026): één zin onder de datumstrip,
  // met een link naar het snelste contact dat de salon heeft (WhatsApp, bellen,
  // mailen, Instagram). Als functie aangeroepen, net als NextSlotCard.
  const soonNoteVisible = minAdvanceHours > 0 && Object.values(dayAvailability).includes("soon");
  const SoonNote = (mt) => {
    if (!soonNoteVisible) return null;
    const h = minAdvanceHours;
    const span = lang === "nl" ? `${h} uur` : lang === "es" ? `${h} ${h === 1 ? "hora" : "horas"}` : `${h} ${h === 1 ? "hour's" : "hours'"}`;
    const lead = lang === "nl" ? `Online boeken moet minstens ${span} van tevoren.`
      : lang === "es" ? `Las reservas online deben hacerse con al menos ${span} de antelación.`
      : `Online bookings need at least ${span} notice.`;
    const ask = lang === "nl" ? "Eerder nodig?" : lang === "es" ? "¿Lo necesitas antes?" : "Need it sooner?";
    const linkText = lang === "nl" ? "Neem contact op met de salon" : lang === "es" ? "Contacta con el salón" : "Contact the salon";
    const name = initialSalon.name || "";
    const wa = String(initialSalon.whatsapp_number || "").trim();
    const tel = String(initialSalon.salon_phone || "").replace(/[^\d+]/g, "");
    const mail = String(initialSalon.salon_email || "").trim();
    const ig = igHandle(initialSalon.salon_instagram);
    const href = wa
      ? getWhatsAppUrl(wa, lang === "nl" ? `Hoi ${name}, ik wil graag een afspraak eerder dan ik online kan boeken. Is er nog plek?` : lang === "es" ? `Hola ${name}, quiero una cita antes de lo que puedo reservar online. ¿Tienen un hueco?` : `Hi ${name}, I'd like an appointment sooner than I can book online. Do you have a spot?`, initialSalon.country_code)
      : tel.replace(/\D/g, "").length >= 6 ? `tel:${tel}`
      : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) ? `mailto:${mail}`
      : ig ? `https://instagram.com/${ig}` : null;
    const external = !!href && /^https:/.test(href);
    return (
      <div data-soon-note style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 12, lineHeight: 1.5, color: c.textSub, margin: `${mt}px 0 20px` }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
        <span>
          {lead}{href ? <> {ask} <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})} style={{ color: c.text, fontWeight: 600, textDecoration: "underline", textUnderlineOffset: 2 }}>{linkText}</a>.</> : null}
        </span>
      </div>
    );
  };

  // Kaart "Eerstvolgend beschikbaar" bovenaan stap 2: één tik zet dag én tijd.
  // Als functie aangeroepen (geen element), anders speelt de fade-up bij elke
  // render opnieuw af.
  const NextSlotCard = () => {
    if (!firstOpenSlot) return null;
    const chosen = date === firstOpenSlot.date && time === firstOpenSlot.time;
    const label = capFirst(parseDate(firstOpenSlot.date).toLocaleDateString(lang === "nl" ? "nl-NL" : lang === "es" ? "es-ES" : "en-US", { weekday: "long", day: "numeric", month: "long" }));
    return (
      <div className={`flow-next-slot${chosen ? " chosen" : ""}`} data-next-slot={chosen ? "chosen" : "open"}>
        <div className="flow-next-slot-icon"><NavIcon name="calendar" size={18} color={accentText} /></div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="flow-next-slot-label">{nextAvailableLabel}</div>
          <div className="flow-next-slot-when"><b>{label}</b> {lang === "nl" ? "om" : lang === "es" ? "a las" : "at"} {fmtTime(firstOpenSlot.time)}</div>
        </div>
        {chosen ? (
          <span className="flow-next-slot-chosen"><NavIcon name="check" size={12} color={accentText} /> {lang === "nl" ? "Gekozen" : lang === "es" ? "Elegido" : "Chosen"}</span>
        ) : (
          <button type="button" className="flow-next-slot-btn" data-next-slot-pick onClick={() => { setPendingPick({ date: firstOpenSlot.date, time: firstOpenSlot.time }); setDate(firstOpenSlot.date); }}>{lang === "nl" ? "Kies" : lang === "es" ? "Elegir" : "Pick"}</button>
        )}
      </div>
    );
  };

  // Icoon voor een dienst zonder foto: wat de salon koos (services.icon,
  // 30-11-2026), anders automatisch op categorie + naam — dezelfde regel als
  // in de eigenaars- en medewerkersapp (serviceIconKeyOf in shared.jsx).
  // "none" = alleen tekst, zonder vakje.
  const svcIconKey = (s) => serviceIconKeyOf(s, categories);

  if (mode === "profile") return (
    <Layout accent={accent} rawAccent={initialSalon.accent} textAccent={accentText} appRing>

      <div className="profile-root" style={{ background: c.bg, fontFamily: "var(--body-font, 'Jost', sans-serif)", color: c.text }}>

        {/* ═══ STICKY HEADER — logo | tabs | contact ═══ */}
        <div className="profile-header">
          {initialSalon.logo_url ? (
            <img src={thumbOf(initialSalon.logo_url, 240)} onError={thumbFallback(initialSalon.logo_url)} className="profile-header-logo" alt={`${initialSalon.name} logo`} />
          ) : (
            <div className="profile-header-logo-placeholder">{initialSalon.name?.[0] || "S"}</div>
          )}
          <div className="profile-tabs" ref={profileTabsBarRef} data-tabs-edge={tabsEdge.right ? "more" : tabsEdge.left ? "start" : "fits"}
            style={tabsMask ? { WebkitMaskImage: tabsMask, maskImage: tabsMask } : undefined}>
            {profileTabs.map(tab => (
              <button key={tab.id} data-tab-id={tab.id} className={`profile-tab ${profileTab === tab.id ? "active" : ""}`}
                onClick={() => scrollToProfileSection(tab.id)}>
                {tab.label}
              </button>
            ))}
          </div>
          {(initialSalon.salon_email) && (
            <div className="profile-header-contact">
              <NavIcon name="mail" size={14} color={c.textSub} />
              <a href={`mailto:${initialSalon.salon_email}`} style={{ color: c.textSub, textDecoration: "none" }}>{initialSalon.salon_email}</a>
            </div>
          )}
          <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
            <ThemeToggle lang={lang} />
            <LangToggle lang={lang} setLang={setLang} />
          </div>
        </div>

        {/* ═══ SCROLLABLE AREA (mobile: flex-1 with overflow-y auto) ═══ */}
        <div className="profile-scroll-area">

        {/* ═══ HERO BANNER ═══ */}
        {(() => {
          // coverFit "contain" is UITSLUITEND voor breed banier-artwork
          // (aspect >= 2.1 — logo-banieren zoals die van My Whims) dat door
          // vullend bijsnijden zichtbaar zou sneuvelen. Foto's — ook portret,
          // die verliezen bij vullen nu eenmaal veel (TTNB, 27-08) — blijven
          // ALTIJD gewoon vullend, net als een cover die de eigenaar zelf
          // heeft gepositioneerd (zoom of verschoven focuspunt).
          // Desktop-hoogte schaalt mee met de schermbreedte richting de 3:1
          // van de instellingen-preview ("aanbevolen 1200×400"). Vast 300px
          // was op een 1920-scherm een 6,4:1-strook: de eigenaar zag in de
          // preview een prima kader en op de computer maar een smalle band
          // van de foto (TTNB, 29-08). Cap op 500 zodat de hero nooit meer
          // dan ± de halve viewport opeist.
          const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
          // Mobiel hoger sinds 15-09: naam, vertrouwensregel én Boek + Delen
          // moeten erin passen (op 200px liep de naam uit beeld).
          const heroH = initialSalon.cover_image_url
            ? (isMobile ? 300 : Math.min(Math.max(300, Math.round(vw / 3)), 500))
            : (isMobile ? 250 : 240);
          const coverTuned = (Number(initialSalon.cover_zoom) || 1) > 1.05
            || Math.abs((initialSalon.cover_focal_x ?? 50) - 50) > 6
            || Math.abs((initialSalon.cover_focal_y ?? 50) - 50) > 6;
          let coverFit = "cover";
          if (coverNatAspect && coverNatAspect >= 2.1 && !coverTuned && typeof window !== "undefined") {
            const ca = window.innerWidth / heroH;
            const crop = coverNatAspect < ca ? 1 - coverNatAspect / ca : 1 - ca / coverNatAspect;
            if (crop > 0.12) coverFit = "contain";
          }
          return (<>
        <div className="profile-hero" style={{ height: heroH, ...(coverFit === "contain" && coverEdge ? { background: coverEdge } : {}) }}>
          {initialSalon.cover_image_url && coverFit === "contain" && !coverEdge && (
            <img src={initialSalon.cover_image_url} className="profile-hero-backdrop" alt="" aria-hidden="true" />
          )}
          {initialSalon.cover_image_url && (
            <img src={initialSalon.cover_image_url} srcSet={coverSrcSet(initialSalon.cover_image_url)} sizes="100vw" onError={thumbFallback(initialSalon.cover_image_url)}
              className={`profile-hero-cover${coverFit === "contain" ? " fit-contain" : ""}`} alt={`${initialSalon.name} cover`}
              onLoad={e => {
                const im = e.currentTarget;
                if (im.naturalWidth && im.naturalHeight) {
                  const asp = im.naturalWidth / im.naturalHeight;
                  setCoverNatAspect(asp);
                  if (asp >= 2.1) sampleCoverEdge(im.src);
                }
              }}
              style={coverFit === "contain" ? undefined : { objectPosition: `${initialSalon.cover_focal_x ?? 50}% ${initialSalon.cover_focal_y ?? 50}%`,
                transform: `scale(${Number(initialSalon.cover_zoom) || 1})`,
                transformOrigin: `${initialSalon.cover_focal_x ?? 50}% ${initialSalon.cover_focal_y ?? 50}%` }} />
          )}
          <div className="profile-hero-gradient" />
          <div className="profile-hero-content">
            <h1 className="profile-hero-name" style={{ fontSize: isMobile ? 28 : 42 }}>{initialSalon.name}</h1>
            {initialSalon.city && (
              <div className="profile-hero-city">{initialSalon.city}</div>
            )}
            {(() => {
              // Puntjes alleen TUSSEN twee dingen (Faisal 11-11: "1–3"). Eerst
              // stond elk puntje met een eigen voorwaarde; op de telefoon valt
              // het aantal diensten weg en bleef bij een salon zonder reviews
              // (Aura nails, Brilliant Beauty) een los puntje vooraan staan.
              const items = [];
              if (initialSalon.reviews?.length > 0) items.push(
                <span key="rating" className="profile-hero-meta-item">
                  <svg width={13} height={13} viewBox="0 0 20 20" fill={accent} aria-hidden="true">
                    <path d="M10 1l2.39 4.84 5.34.78-3.87 3.77.91 5.32L10 13.28l-4.77 2.43.91-5.32L2.27 6.62l5.34-.78L10 1z" />
                  </svg>
                  <span>{fmtRating(avgRating)} · {initialSalon.reviews.length} {t.reviews.toLowerCase()}</span>
                </span>
              );
              // Aantal diensten alleen op desktop: op mobiel houdt de regel
              // ruimte voor beoordeling + eerstvolgende dag.
              if (!isMobile && initialSalon.services?.length > 0) items.push(
                <span key="services" className="profile-hero-meta-item">
                  <NavIcon name="scissors" size={13} color="rgba(255,255,255,0.92)" />
                  <span>{initialSalon.services.length} {t.profileServices.toLowerCase()}</span>
                </span>
              );
              // Stempelkaart van de salon — de actie mag gezien worden.
              if (initialSalon.loyalty_enabled) items.push(
                <span key="loyalty" className="profile-hero-meta-item">
                  <NavIcon name="tag" size={13} color="rgba(255,255,255,0.92)" />
                  <span>{lang === "nl"
                    ? `Na elke ${initialSalon.loyalty_visits} bezoeken ${initialSalon.loyalty_discount_pct}% korting`
                    : lang === "es"
                      ? `${initialSalon.loyalty_discount_pct}% de descuento cada ${initialSalon.loyalty_visits} visitas`
                      : `${initialSalon.loyalty_discount_pct}% off after every ${initialSalon.loyalty_visits} visits`}</span>
                </span>
              );
              // Eerstvolgende dag: de vertrouwensregel uit de mockup (15-09).
              // Op de telefoon een eigen regel: dan breekt de rij nooit midden
              // tussen twee dingen af met een puntje aan het eind.
              const next = nextOpen ? (
                <span key="next" className="profile-hero-meta-item" data-hero-next>
                  <NavIcon name="calendar" size={13} color="rgba(255,255,255,0.92)" />
                  <span>{nextAvailableLabel} <b style={{ color: "#fff", fontWeight: 600 }}>{nextOpen.dayLabel} {fmtTime(nextOpen.hrs.open)}</b></span>
                </span>
              ) : null;
              const row = isMobile || !next ? items : [...items, next];
              if (!row.length && !next) return null;
              return (
                <div className="profile-hero-meta">
                  {row.flatMap((it, i) => i ? [<span key={`sep-${i}`} className="profile-hero-meta-sep" aria-hidden="true" />, it] : [it])}
                  {isMobile && next && <div className="profile-hero-meta-row">{next}</div>}
                </div>
              );
            })()}
            {/* Boeken + Delen naast elkaar onder de naam (15-09): de hoofdactie
                stond eerst alleen in de zijkolom en de zwevende pil. */}
            <div style={{ marginTop: 16, display: "flex", justifyContent: "center", alignItems: "center", gap: 10, position: "relative", flexWrap: "wrap" }}>
              <button type="button" className="profile-hero-book" data-hero-book onClick={() => enterBooking()}>
                {isMobile ? t.book : (lang === "nl" ? "Afspraak boeken" : lang === "es" ? "Reservar cita" : "Book an appointment")}
              </button>
              <SalonShareButton
                salon={initialSalon}
                lang={lang}
                open={shareOpen}
                setOpen={setShareOpen}
                accent={accent}
                compact={isMobile}
              />
            </div>
          </div>
        </div>
        {/* Logo half over de onderrand van de hero (15-09); staat buiten de
            hero omdat die overflow: hidden heeft. */}
        <div className="profile-hero-logo-wrap" aria-hidden="true">
          {initialSalon.logo_url
            ? <img src={thumbOf(initialSalon.logo_url, 240)} onError={thumbFallback(initialSalon.logo_url)} className="profile-hero-logo" alt="" />
            : <div className="profile-hero-logo profile-hero-logo-placeholder">{initialSalon.name?.[0] || "S"}</div>}
        </div>
        </>);
        })()}

        {/* ═══ BODY — main + sidebar ═══ */}
        <div className="profile-body">

          {/* ─── MAIN CONTENT ─── */}
          <div className="profile-main">

            {renderKsNotice("profile")}

            {/* SERVICES */}
            <section ref={el => profileSectionRefs.current.services = el} className="profile-section">
              <h2 className="profile-section-title">{t.profileServices}</h2>
              {renderAgainCard("profile")}
              
              {(() => {
                const { row1, row1Active, row2, row2Active } = chipRows(categories, categoryGroups, initialSalon.services, profileCategory, lang);
                if (row1.length === 0) return null;
                const kies = (id) => { setProfileCategory(id); setServicesExpanded(false); };
                return (
                  <>
                    <ChipScroller className="profile-cat-scroll" data-profile-cats lang={lang} c={c} size={28} step={220} gap={7} paddingBottom={row2 ? 10 : 14}>
                      <button className={`profile-cat-pill ${row1Active === "all" ? "active" : ""}`}
                        onClick={() => kies("all")}>{t.allCategories}</button>
                      {row1.map(r => (
                        <button key={r.id} className={`profile-cat-pill ${row1Active === r.id ? "active" : ""}`}
                          onClick={() => kies(r.id)}>
                          {r.label}
                        </button>
                      ))}
                    </ChipScroller>
                    {renderSubCats(row2, row2Active, kies, false)}
                  </>
                );
              })()}

              <div className="profile-services-grid">
                {(servicesExpanded ? profileFilteredServices : profileFilteredServices.slice(0, 12)).map(s => {
                  const hasPhoto = s.photos?.length > 0;
                  const ik = svcIconKey(s);
                  const noThumb = !hasPhoto && ik === "none";
                  return (
                  <div key={s.id} className={`profile-service-row${noThumb ? " no-thumb" : ""}`} data-service-card onClick={() => enterBooking(s)}>
                    {!noThumb && (
                    <div className="profile-service-thumb" style={{ display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", position: "relative", ...(hasPhoto ? {} : { background: `${accent}14`, borderColor: `${accent}33` }) }}>
                      {hasPhoto ? <img src={thumbOf(s.photos[0].url || s.photos[0], cropThumbSize(s.photos[0], 240))} alt={svcName(s)} loading="lazy" onError={thumbFallback(s.photos[0].url || s.photos[0], e => { e.target.style.display = "none"; })} style={{ width: "100%", height: "100%", ...cropImgStyle(s.photos[0]), position: "absolute", inset: 0, zIndex: 1 }} /> : null}
                      {/* Onder een foto alleen zichtbaar als die niet laadt. */}
                      {ik !== "none" && <ServiceIcon name={ik} size={20} color={hasPhoto ? c.textMuted : accentText} />}
                    </div>
                    )}
                    <div className="profile-service-info">
                      <div className="profile-service-name">{svcName(s)}</div>
                      {(() => {
                        // Paraplu-diensten (zoals Eydy: "Harsen" met 13 varianten)
                        // toonden alleen de kaartnaam — het echte aanbod bleef
                        // onzichtbaar tot in de boekingsflow. Geen eigen
                        // beschrijving? Dan tonen we de variantnamen als regel.
                        const desc = svcDesc(s);
                        const descStijl = { fontSize: 11, color: c.textMuted, marginTop: 3, lineHeight: 1.4, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" };
                        if (desc) return <div className="profile-service-desc" style={descStijl}><Linkify text={desc} color={accentText} /></div>;
                        if (s.variants?.length > 1) {
                          const vNaam = (v) => lang === "nl" ? v.name_nl : lang === "es" ? (v.name_es || v.name_en || v.name_nl) : (v.name_en || v.name_nl);
                          const lijst = s.variants.map(vNaam).filter(Boolean).join(" · ");
                          if (lijst) return <div className="profile-service-desc" style={descStijl}>{lijst}</div>;
                        }
                        return null;
                      })()}
                      <div className="profile-service-meta">
                        <span className="profile-service-duration-pill">
                          <NavIcon name="clock" size={10} color={c.textSub} />
                          {svcDuration(s)}
                        </span>
                        {s.variants?.length > 1 && (
                          <span className="profile-service-duration-pill">
                            {s.variants.length} {lang === "nl" ? "opties" : lang === "es" ? "opciones" : "options"}
                          </span>
                        )}
                      </div>
                    </div>
                    {/* Prijs boven de Boek-knop, rechts uitgelijnd (mockup 15-09). */}
                    <div className="profile-service-side">
                      <div className="profile-service-price">
                        {s.variants?.length > 0 ? <><span className="profile-service-from">{t.from}</span>{fmtPrice(cur, variantFromPrice(s.variants))}</> : `${fmtPrice(cur, parseFloat(s.price))}`}
                      </div>
                      <button type="button" className="profile-service-book-btn" aria-label={`${t.book}: ${svcName(s)}`} onClick={e => { e.stopPropagation(); enterBooking(s); }}>
                        {t.book}
                      </button>
                    </div>
                  </div>
                  );
                })}
              </div>
              {profileFilteredServices.length > 12 && (
                <div style={{ display: "flex", justifyContent: "center", marginTop: 16 }}>
                  <button className="btn-ghost" onClick={() => setServicesExpanded(v => !v)} style={{ fontSize: 12, padding: "10px 22px" }}>
                    {servicesExpanded
                      ? t.showLess
                      : (lang === "nl" ? `Toon alle ${profileFilteredServices.length} behandelingen` : lang === "es" ? `Ver los ${profileFilteredServices.length} tratamientos` : `Show all ${profileFilteredServices.length} treatments`)}
                  </button>
                </div>
              )}
              {profileFilteredServices.length === 0 && (
                <div style={{ textAlign: "center", padding: "40px 16px", color: c.textMuted, fontSize: 13 }}>
                  {t.noTreatments}
                </div>
              )}
            </section>

            {/* TEAM / STAFF */}
            {initialSalon.staff?.length > 0 && (
              <section ref={el => profileSectionRefs.current.team = el} className="profile-section">
                <h2 className="profile-section-title">{t.profileTeam}</h2>
                {/* Teamkaarten (15-09, mockup): foto, naam, rol, bio op twee regels
                    (tik voor de hele tekst), diensten als chips en een Boek-knop. */}
                <div className="profile-team-grid">
                {initialSalon.staff.map(member => {
                  // Geen uitklappen meer (Faisal 15-09: kaarten moeten symmetrisch
                  // blijven): bio op max. 3 regels, drie diensten + "+N".
                  const memberServices = member.service_ids?.length > 0
                    ? initialSalon.services.filter(s => member.service_ids.includes(s.id))
                    : initialSalon.services;
                  const svcLabel = (s) => lang === "nl" ? s.name_nl : lang === "es" ? (s.name_es || s.name_en || s.name_nl) : (s.name_en || s.name_nl);
                  const chips = memberServices.slice(0, 3);
                  const rest = memberServices.length - chips.length;
                  return (
                    <div key={member.id} className="profile-team-card" data-team-card>
                      <div className="profile-team-card-top">
                        <TeamPhoto src={member.avatar_url} name={member.name} accent={accent} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 14, color: c.text, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            {member.name}
                            {/* Owner tag only surfaces when the salon opted in via
                                Settings → Team. Clients otherwise see all team
                                members as equals. */}
                            {initialSalon.show_owner_on_booking && (member.is_owner === true || (member.user_id && member.user_id === initialSalon.owner_id)) && (
                              <span style={{ fontSize: 9, padding: "2px 7px", borderRadius: 6, background: `${accent}18`, color: accentText, border: `1px solid ${accent}44`, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", whiteSpace: "nowrap" }}>
                                {lang === "nl" ? "Eigenaar" : lang === "es" ? "Propietario" : "Owner"}
                              </span>
                            )}
                          </div>
                          {member.role && <div style={{ fontSize: 11.5, color: c.textLabel, marginTop: 2 }}>{member.role}</div>}
                          {/* Beoordeling per teamlid (02-12-2026). */}
                          {renderStaffRating(member.id)}
                          {/* Klantenstop per medewerker (26-11-2026). */}
                          {renderKsStaffModeLabel(member, { fontSize: 11 })}
                          {member.bio && (
                            <ClampedBio text={member.bio} moreLabel={lang === "nl" ? "Lees meer" : lang === "es" ? "Leer más" : "Read more"} onMore={() => setTeamDetail(member)} />
                          )}
                        </div>
                      </div>
                      <div className="profile-team-card-foot">
                        {/* Salon kan de chips uitzetten (Instellingen > Team, 30-11-2026);
                            de lege rij blijft staan zodat Boek rechts blijft. */}
                        <div className="profile-team-chips">
                          {initialSalon.show_staff_services_on_booking !== false && <>
                            {chips.map(s => (
                              <span key={s.id} className="profile-service-duration-pill">{svcLabel(s)}</span>
                            ))}
                            {rest > 0 && (
                              <span className="profile-service-duration-pill more" title={memberServices.slice(3).map(svcLabel).join(" · ")}>+{rest}</span>
                            )}
                          </>}
                        </div>
                        {/* Boeken vanaf haar kaart: met haar als stylist (enterBooking(service, staff)). */}
                        <button type="button" className="profile-service-book-btn" onClick={() => enterBooking(null, member)}>{t.book}</button>
                      </div>
                    </div>
                  );
                })}
                </div>
              </section>
            )}

            {/* PRODUCTS — retail showcase (Professional salons). Clients add
                them during booking; this section is the shop window. */}
            {(initialSalon.products || []).length > 0 && (
              <section className="profile-section">
                <h2 className="profile-section-title">{lang === "nl" ? "Producten" : lang === "es" ? "Productos" : "Products"}</h2>
                <div style={{ fontSize: 12, color: c.textMuted, marginBottom: 14 }}>
                  {lang === "nl" ? "Verkrijgbaar in de salon — voeg ze toe bij het boeken van je afspraak." : lang === "es" ? "Disponibles en el salón — añádelos al reservar tu cita." : "Available in the salon — add them when booking your appointment."}
                </div>
                {/* Compacte productkaarten (15-09): kleine tegel, naam, één regel
                    omschrijving en prijs — geen groot grijs vlak meer. */}
                <div className="profile-products-grid">
                  {(initialSalon.products || []).map(p => {
                    const pDesc = lang === "nl" ? p.description_nl : lang === "es" ? (p.description_es || p.description_en || p.description_nl) : (p.description_en || p.description_nl);
                    return (
                    <div key={p.id} className="profile-product-card" data-product-card>
                      {p.photo_url
                        ? <img src={thumbOf(p.photo_url, 240)} onError={thumbFallback(p.photo_url)} alt={prodNameOf(p)} loading="lazy" className="profile-product-thumb" />
                        : <div className="profile-product-thumb" style={{ background: `${accent}14`, display: "flex", alignItems: "center", justifyContent: "center" }}><NavIcon name="bag" size={16} color={accentText} /></div>}
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 600, fontSize: 13, lineHeight: 1.3, color: c.text }}>{prodNameOf(p)}</div>
                        {pDesc && (
                          <div style={{ fontSize: 11.5, color: c.textSub, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={pDesc}>
                            <Linkify text={pDesc} color={accentText} />
                          </div>
                        )}
                      </div>
                      {/* Prijs los van de (afgekapte) omschrijving, altijd zichtbaar. */}
                      <div style={{ fontFamily: displayFont, fontSize: 16, color: accentText, flexShrink: 0, whiteSpace: "nowrap" }}>{fmtPrice(cur, parseFloat(p.price))}</div>
                    </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* GALLERY */}
            {allPhotos.length > 0 && (
              <section ref={el => profileSectionRefs.current.gallery = el} className="profile-section">
                <h2 className="profile-section-title">{t.profileGallery}</h2>
                {/* Raster van 6 (mobiel 4) foto's; de laatste tegel toont "+N" en
                    opent de lightbox met de rest (15-09). */}
                {(() => {
                  const max = isMobile ? 4 : 6;
                  const shown = allPhotos.slice(0, max);
                  const rest = allPhotos.length - shown.length;
                  return (
                    <div className="profile-gallery-grid">
                      {shown.map((photo, idx) => {
                        const isMore = rest > 0 && idx === shown.length - 1;
                        return (
                          <div key={photo.id || idx} className={`profile-gallery-item${isMore ? " more" : ""}`} data-gallery-item onClick={() => setGallery({ photos: allPhotos, idx })}>
                            <img src={thumbOf(photo.url || photo, cropThumbSize(photo, 800))} onError={thumbFallback(photo.url || photo)} loading="lazy" alt={photo.serviceName || (t.galleryPhoto)} style={cropImgStyle(photo)} />
                            {isMore && <span className="profile-gallery-more">+{rest} {lang === "nl" ? "foto's" : lang === "es" ? "fotos" : "photos"}</span>}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </section>
            )}

            {/* REVIEWS */}
            {initialSalon.reviews?.length > 0 && (
              <section ref={el => profileSectionRefs.current.reviews = el} className="profile-section">
                <h2 className="profile-section-title" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  {t.profileReviews}
                  <select aria-label={t.sortBy} value={reviewSort} onChange={e => setReviewSort(e.target.value)}
                    style={{ background: c.inputBg, border: `1px solid ${c.inputBorder}`, borderRadius: 8, padding: "6px 10px", color: c.textSub, fontSize: 12, fontFamily: "var(--body-font, 'Jost', sans-serif)", cursor: "pointer", fontWeight: 400 }}>
                    <option value="recent">{t.sortBy}: {t.mostRecent}</option>
                    <option value="rating">{t.sortBy}: {t.highestRated}</option>
                  </select>
                </h2>

                {/* Reviews per teamlid (02-12-2026): Iedereen | Esther | Lady. */}
                {reviewChipStaff.length >= 2 && (
                  <div role="group" data-review-staff-chips aria-label={lang === "nl" ? "Reviews per teamlid" : lang === "es" ? "Reseñas por persona del equipo" : "Reviews per team member"}
                    style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 14 }}>
                    {[{ id: null, name: t.everyone }, ...reviewChipStaff].map(m => {
                      const on = reviewStaffId === m.id;
                      return (
                        <button key={m.id || "all"} type="button" aria-pressed={on}
                          onClick={() => { setReviewStaffFilter(m.id); setReviewsExpanded(false); }}
                          style={{
                            padding: "7px 14px", borderRadius: 8, cursor: "pointer", fontFamily: "inherit",
                            fontSize: 12, fontWeight: 500, whiteSpace: "nowrap",
                            background: on ? `${accent}18` : "transparent",
                            border: `1px solid ${on ? accent : c.border}`,
                            color: on ? accentText : c.textSub,
                            transition: "all 0.15s",
                          }}>
                          {m.name}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Beoordelingstegel links, reviewkaarten rechts (15-09, mockup). */}
                <div className="profile-reviews-grid">
                  <div className="profile-rating-tile" data-rating-tile>
                    <div className="profile-rating-score">{fmtRating(shownAvg)}</div>
                    <StarRow rating={Math.round(shownAvg)} size={16} />
                    <div style={{ fontSize: 12, color: c.textLabel, marginTop: 4 }}>{shownReviews.length} {t.reviews.toLowerCase()}</div>
                    <div className="profile-rating-bars">
                      {ratingBreakdown.map(rb => (
                        <div key={rb.stars} className="profile-rating-bar-row">
                          <span style={{ width: 8, textAlign: "right" }}>{rb.stars}</span>
                          <div className="profile-rating-bar-track">
                            <div className="profile-rating-bar-fill" style={{ width: `${shownReviews.length > 0 ? (rb.count / shownReviews.length) * 100 : 0}%` }} />
                          </div>
                          <span style={{ width: 18, textAlign: "right" }}>{rb.count}</span>
                        </div>
                      ))}
                    </div>
                    <button className="profile-write-review-btn" onClick={() => setShowReviewForm(true)}>{t.writeAReview}</button>
                  </div>
                  <div className="profile-review-cards">
                    {(reviewsExpanded ? sortedReviews : sortedReviews.slice(0, isMobile ? 4 : 6)).map(review => {
                      const naam = review.anonymous ? t.anonymousClient : (review.client_name?.split(" ")[0] || t.client);
                      const bij = reviewStaffLine(review);
                      return (
                        <div key={review.id} className="profile-review-card" data-review-card>
                          <div className="profile-review-head">
                            <div className="profile-review-avatar">{review.anonymous ? "?" : (naam[0] || "?").toUpperCase()}</div>
                            {/* Naam, sterren en datum: de datum springt als geheel
                                naar de volgende regel als het smal wordt (19-10-2026). */}
                            <div className="profile-review-meta">
                              <div style={{ fontWeight: 600, fontSize: 13, color: review.anonymous ? c.textSub : c.text, fontStyle: review.anonymous ? "italic" : "normal" }}>{naam}</div>
                              <div className="profile-review-stars">
                                <StarRow rating={shownRatingOf(review)} size={11} />
                                {/* Anoniem: alleen maand + jaar (02-12-2026). De view geeft dan het
                                    maandbegin (UTC); met de dag erbij kon een teamlid haar anonieme
                                    review uit de medewerkers-app aan een afspraak koppelen. */}
                                <span className="profile-review-when" style={{ fontSize: 11, color: c.textMuted }}>· {review.anonymous ? new Date(review.created_at).toLocaleDateString(dateLocale(lang), { month: "long", year: "numeric", timeZone: "UTC" }) : getRelativeTime(review.created_at)}</span>
                              </div>
                              {bij && <div data-review-staff style={{ fontSize: 11, color: c.textLabel, marginTop: 2 }}>{bij}</div>}
                            </div>
                          </div>
                          {review.comment && <p style={{ fontSize: 13, color: c.textSub, lineHeight: 1.55, margin: "8px 0 0" }}>{review.comment}</p>}
                        </div>
                      );
                    })}
                  </div>
                </div>
                {sortedReviews.length > (isMobile ? 4 : 6) && (
                  <div style={{ display: "flex", justifyContent: "center", marginTop: 16 }}>
                    <button className="btn-ghost" onClick={() => setReviewsExpanded(v => !v)} style={{ fontSize: 12, padding: "10px 22px" }}>
                      {reviewsExpanded ? t.showLess : `${t.showMore} (${sortedReviews.length - (isMobile ? 4 : 6)})`}
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* CONTACT & ADDRESS */}
            <section ref={el => profileSectionRefs.current.contact = el} className="profile-section" style={{ borderBottom: "none" }}>
              <h2 className="profile-section-title">{t.profileContact}</h2>
              
              {/* Twee kaarten (15-09): openingstijden van de hele week en de
                  contactgegevens (altijd als zichtbare gegevens, geen losse
                  knoppen — Faisal). Daaronder het adres met de kaart. */}
              <div className="profile-contact-grid">
                <div className="profile-contact-card" data-hours-card>
                  <h3 style={{ fontSize: 14, fontWeight: 600, color: c.text, margin: "0 0 8px" }}>{t.openingHours}</h3>
                  <div className="profile-hours-list">
                    {[1, 2, 3, 4, 5, 6, 0].map(dayIdx => {
                      const dayHrs = getWeeklyHours(dayIdx) || { closed: true };
                      const isToday = dayIdx === todayDayIndex;
                      return (
                        <div key={dayIdx} className={isToday ? "today" : ""}>
                          <span>{FULL_DAYS[dayIdx]}{isToday ? ` · ${lang === "nl" ? "vandaag" : lang === "es" ? "hoy" : "today"}` : ""}</span>
                          <span style={{ color: dayHrs.closed ? c.textMuted : (isToday ? accentText : c.textSub) }}>{dayHrs.closed ? t.closed : fmtDayHours(dayHrs)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
                {/* Contact details */}
                {((initialSalon.salon_email) || initialSalon.salon_phone || initialSalon.whatsapp_number || String(initialSalon.salon_instagram || "").trim() || effectivePolicy) && (
                  <div className="profile-contact-card">
                    <h3 style={{ fontSize: 14, fontWeight: 600, color: c.text, margin: "0 0 6px" }}>{t.contactUs}</h3>
                    {(initialSalon.salon_email) && (
                      <div className="profile-contact-row">
                        <NavIcon name="mail" size={14} color={c.textSub} />
                        <a href={`mailto:${initialSalon.salon_email}`}>{initialSalon.salon_email}</a>
                      </div>
                    )}
                    <PhoneContact salon={initialSalon} lang={lang} c={c} />
                    {String(initialSalon.salon_instagram || "").trim() && (
                      <div className="profile-contact-row">
                        <NavIcon name="instagram" size={14} color={c.textSub} />
                        {igHandle(initialSalon.salon_instagram) ? (
                          <a href={`https://instagram.com/${igHandle(initialSalon.salon_instagram)}`} target="_blank" rel="noopener noreferrer" style={{ color: c.textSub, textDecoration: "none" }}>
                            @{igHandle(initialSalon.salon_instagram)}
                          </a>
                        ) : (
                          // Geen gebruikersnaam (bijv. "Lashes by Andria"): als tekst tonen,
                          // zodat een klant zelf kan zoeken, maar geen link naar een gok.
                          <span style={{ color: c.textSub }}>{String(initialSalon.salon_instagram).trim()}</span>
                        )}
                      </div>
                    )}

                {/* Booking policy, in dezelfde kaart */}
                {effectivePolicy && (
                  <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${c.border}` }}>
                    <h3 style={{ fontSize: 13, fontWeight: 600, color: c.text, margin: "0 0 4px" }}>{t.goodToKnow}</h3>
                    <div className="profile-contact-row" style={{ cursor: "pointer" }} role="button" tabIndex={0} aria-expanded={expandedPolicy}
                      onClick={() => setExpandedPolicy(!expandedPolicy)}
                      onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setExpandedPolicy(!expandedPolicy); } }}>
                      <NavIcon name="clipboardText" size={14} color={c.textSub} />
                      <span style={{ flex: 1 }}>{t.bookingPolicy}</span>
                      <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke={c.textMuted} strokeWidth="2" strokeLinecap="round"
                        style={{ transition: "transform 0.2s", transform: expandedPolicy ? "rotate(180deg)" : "none" }}><path d="M5 8l5 5 5-5" /></svg>
                    </div>
                    {expandedPolicy && (
                      <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.7, padding: "8px 0 4px 24px", whiteSpace: "pre-wrap" }}>
                        {effectivePolicy}
                      </div>
                    )}
                  </div>
                )}
                  </div>
                )}
              </div>

              {/* Address — één locatie krijgt de volle breedte (Faisal, 29-08:
                  "de brede maar met hoe mooi die van TTNB eruit ziet"); alleen
                  bij 2+ locaties staan de kaartjes naast elkaar. */}
              {hasAnyLocation ? (
                <div style={{ display: "grid", gridTemplateColumns: isMobile || (initialSalon.locations || []).length === 1 ? "1fr" : "1fr 1fr", gap: 10 }}>
                  {(initialSalon.locations || []).map(loc => {
                    const locQuery = mapsQueryOf(loc.address, loc.city, initialSalon.country_code);
                    const locMapsHref = locQuery ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(locQuery)}` : null;
                    return (
                      <div key={loc.id} style={{ padding: 16, background: c.bgCard, border: `1px solid ${c.border}`, borderRadius: 12 }}>
                        <div style={{ fontWeight: 500, fontSize: 14, marginBottom: 4 }}>{loc.name}</div>
                        {loc.address && <div style={{ fontSize: 13, color: c.textSub }}>{loc.address}{loc.city ? `, ${loc.city}` : ""}</div>}
                        {loc.phone && <div style={{ fontSize: 12, color: c.textMuted, marginTop: 4 }}><NavIcon name="phone" size={10} color={c.textMuted} /> {loc.phone}</div>}
                        {locQuery && (
                          <div style={{ marginTop: 12, borderRadius: 10, overflow: "hidden", border: `1px solid ${c.border}`, position: "relative" }}>
                            <ClickToMap query={locQuery} title={`${loc.name} — map`} lang={lang} c={c} theme={theme}
                              height={isMobile ? 200 : ((initialSalon.locations || []).length === 1 ? 280 : 220)} />
                            {locMapsHref && (
                              <a href={locMapsHref} target="_blank" rel="noopener noreferrer"
                                style={{
                                  position: "absolute", top: 8, right: 8,
                                  background: c.bg, color: c.text, fontSize: 10, fontWeight: 500,
                                  padding: "5px 10px", borderRadius: 8,
                                  textDecoration: "none",
                                  border: `1px solid ${c.border}`,
                                  boxShadow: "0 2px 8px rgba(0,0,0,0.2)"
                                }}>
                                Maps <FlowGlyph name="external" size={10} />
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (initialSalon.address || initialSalon.city) ? (
                (() => {
                  // Zelfde kaartstijl als de locatie-kaartjes hierboven, maar dan
                  // op profiel-adres (salons zonder locations-rijen, zoals Rioghna):
                  // naam + adres + kaart in één brede card i.p.v. een kale embed.
                  // Zoekterm met land erachter: zie mapsQueryOf bovenin.
                  const mainQuery = mapsQueryOf(initialSalon.address, initialSalon.city, initialSalon.country_code);
                  const mapsHref = mainQuery ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mainQuery)}` : null;
                  return (
                    <div style={{ padding: 16, background: c.bgCard, border: `1px solid ${c.border}`, borderRadius: 12 }}>
                      <div style={{ fontWeight: 500, fontSize: 14, marginBottom: 4 }}>{initialSalon.name}</div>
                      <div style={{ fontSize: 13, color: c.textSub }}>
                        {initialSalon.address && <>{initialSalon.address}{initialSalon.city ? ", " : ""}</>}{initialSalon.city}
                      </div>
                      {mainQuery && (
                        <div style={{ marginTop: 12, borderRadius: 10, overflow: "hidden", border: `1px solid ${c.border}`, position: "relative" }}>
                          <ClickToMap query={mainQuery} title={`${initialSalon.name} — map`} lang={lang} c={c} theme={theme}
                            height={isMobile ? 200 : 280} />
                          {mapsHref && (
                            <a href={mapsHref} target="_blank" rel="noopener noreferrer"
                              style={{
                                position: "absolute", top: 10, right: 10,
                                background: c.bg, color: c.text, fontSize: 11, fontWeight: 500,
                                padding: "6px 12px", borderRadius: 8,
                                textDecoration: "none",
                                border: `1px solid ${c.border}`,
                                boxShadow: "0 2px 8px rgba(0,0,0,0.2)"
                              }}>
                              {lang === "nl" ? "Open in Maps" : lang === "es" ? "Abrir en Maps" : "Open in Maps"} <FlowGlyph name="external" size={11} />
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()
              ) : null}
            </section>

            {/* Powered by — ook de wervingslink (21-09-2026). Elke boekingspagina
                wordt gezien door klanten die zelf in de beauty werken; de helft
                van de salons kwam tot nu toe via een andere salon binnen. De
                link gaat naar de homepage mét de uitnodigingscode van deze
                salon, zodat zij er twee weken gratis aan overhoudt als iemand
                zich aanmeldt. Nieuw tabblad: de salon raakt haar bezoeker
                niet kwijt. Tekstkleur c.text i.p.v. het accent: een lichte
                salonkleur (roze, goud) is als kleine tekst niet leesbaar. */}
            <div className="profile-footer">
              {(() => {
                const vlHref = initialSalon.referral_code ? `/?ref=${encodeURIComponent(initialSalon.referral_code)}` : "/";
                return (
                  <>
                    <a href={vlHref} target="_blank" rel="noopener" data-powered-by style={{ color: "inherit", textDecoration: "none" }}>
                      {t.poweredBy} <span style={{ color: accentText, fontWeight: 600 }}>Vellu</span>
                    </a>
                    {" · "}{t.noCommission}
                    <div style={{ marginTop: 8 }}>
                      <a href={vlHref} target="_blank" rel="noopener" data-get-page style={{ color: c.text, fontWeight: 500, textDecoration: "none", borderBottom: `1px solid ${c.textMuted}`, paddingBottom: 1 }}>
                        {lang === "nl" ? "Maak je eigen boekingspagina" : lang === "es" ? "Crea tu propia página de reservas" : "Get your own booking page"} <FlowGlyph name="right" size={11} />
                      </a>
                    </div>
                  </>
                );
              })()}
              <div style={{ marginTop: 10, fontSize: 10, opacity: 0.6 }}>
                <a href="/privacy" style={{ color: "inherit", textDecoration: "none", borderBottom: "1px solid currentColor" }}>{lang === "nl" ? "Privacy" : lang === "es" ? "Privacidad" : "Privacy"}</a>
                {" · "}
                <a href="/terms" style={{ color: "inherit", textDecoration: "none", borderBottom: "1px solid currentColor" }}>{t.terms}</a>
              </div>
            </div>
          </div>

          {/* ─── SIDEBAR (desktop only via CSS) ─── */}
          <div className="profile-sidebar">
            <div className="profile-sidebar-inner">
              {/* Geen logo meer in de kaart: dat hangt sinds 15-09 over de
                  onderrand van de hero. */}
              <div className="profile-sidebar-name">{initialSalon.name}</div>
              
              {avgRating && (
                <div className="profile-sidebar-rating">
                  <span style={{ fontWeight: 600, color: c.text }}>{fmtRating(avgRating)}</span>
                  <StarRow rating={Math.round(parseFloat(avgRating))} size={13} />
                  <span>{initialSalon.reviews.length} {t.reviews.toLowerCase()}</span>
                </div>
              )}

              <button className="profile-book-btn" onClick={() => enterBooking()}>{t.book}</button>

              {/* Eerstvolgende dag (zelfde berekening als hero en onderbalk) */}
              {nextOpen && (
                <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "center", marginTop: 12, padding: "10px 14px", background: `${accent}10`, border: `1px solid ${accent}30`, borderRadius: 8 }}>
                  <NavIcon name="calendar" size={13} color={accentText} />
                  <div style={{ fontSize: 12, color: c.text }}>
                    <span style={{ fontWeight: 600, color: accentText }}>{nextOpen.dayLabel}</span>
                    <span style={{ color: c.textSub }}> {lang === "nl" ? "beschikbaar" : lang === "es" ? "disponible" : "available"} · {fmtDayHours(nextOpen.hrs)}</span>
                  </div>
                </div>
              )}

              {/* Open/Closed status + hours — always show today, expand for full week */}
              <div style={{ marginTop: 14, paddingTop: 14, borderTop: `1px solid ${c.border}` }}>
                <div className="profile-sidebar-status" style={{ cursor: "pointer", justifyContent: "flex-start", marginTop: 0 }} onClick={() => setExpandedHours(!expandedHours)}>
                  <span style={{ width: 8, height: 8, borderRadius: "50%", background: salonIsOpen ? c.success : c.danger, flexShrink: 0 }} />
                  <span style={{ flex: 1 }}>{salonStatusLabel}</span>
                  <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke={c.textMuted} strokeWidth="2" strokeLinecap="round"
                    style={{ transition: "transform 0.2s", transform: expandedHours ? "rotate(180deg)" : "none" }}><path d="M5 8l5 5 5-5" /></svg>
                </div>
                {/* Always show today's hours */}
                {(() => {
                  const todayHrs = getWeeklyHours(todayDayIndex) || { closed: true };
                  return (
                    <div style={{ display: "flex", justifyContent: "space-between", padding: "6px 0 2px", fontSize: 12 }}>
                      <span style={{ color: c.text, fontWeight: 600 }}>{FULL_DAYS[todayDayIndex]}</span>
                      <span style={{ color: todayHrs.closed ? c.textMuted : accentText, fontWeight: 600 }}>{todayHrs.closed ? t.closed : fmtDayHours(todayHrs)}</span>
                    </div>
                  );
                })()}
                {expandedHours && (
                  <div style={{ paddingTop: 4 }}>
                    {[1,2,3,4,5,6,0].filter(d => d !== todayDayIndex).map(dayIdx => {
                      const dayHrs = getWeeklyHours(dayIdx) || { closed: true };
                      return (
                        <div key={dayIdx} className="profile-hours-row">
                          <span style={{ color: c.textLabel }}>{FULL_DAYS[dayIdx]}</span>
                          <span style={{ color: dayHrs.closed ? c.textMuted : c.textSub }}>{dayHrs.closed ? t.closed : fmtDayHours(dayHrs)}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Address */}
              {(initialSalon.address || initialSalon.city) && (
                <div className="profile-sidebar-address">
                  <NavIcon name="mappin" size={11} color={c.textSub} /> {initialSalon.address && <>{initialSalon.address}<br /></>}{initialSalon.city}
                </div>
              )}

              {/* Contact us */}
              {((initialSalon.salon_email) || initialSalon.salon_phone || initialSalon.whatsapp_number || String(initialSalon.salon_instagram || "").trim()) && (
                <div style={{ marginTop: 4 }}>
                  <div className="profile-sidebar-contact-toggle" role="button" tabIndex={0} onClick={() => scrollToProfileSection("contact")} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); scrollToProfileSection("contact"); } }}>
                    {t.contactUs} <FlowGlyph name="down" size={11} />
                  </div>
                  <div style={{ padding: "0 0 4px", fontSize: 12 }}>
                    <PhoneContact salon={initialSalon} lang={lang} c={c} compact />
                    {(initialSalon.salon_email) && (
                      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", color: c.textSub }}>
                        <NavIcon name="mail" size={13} color={c.textSub} />
                        <a href={`mailto:${initialSalon.salon_email}`} style={{ color: c.textSub, textDecoration: "none", fontSize: 11 }}>{initialSalon.salon_email}</a>
                      </div>
                    )}
                    {String(initialSalon.salon_instagram || "").trim() && (
                      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", color: c.textSub }}>
                        <NavIcon name="instagram" size={13} color={c.textSub} />
                        {igHandle(initialSalon.salon_instagram) ? (
                          <a href={`https://instagram.com/${igHandle(initialSalon.salon_instagram)}`} target="_blank" rel="noopener noreferrer" style={{ color: c.textSub, textDecoration: "none" }}>
                            @{igHandle(initialSalon.salon_instagram)}
                          </a>
                        ) : (
                          // Geen gebruikersnaam (bijv. "Lashes by Andria"): als tekst tonen,
                          // zodat een klant zelf kan zoeken, maar geen link naar een gok.
                          <span style={{ color: c.textSub }}>{String(initialSalon.salon_instagram).trim()}</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        </div> {/* close profile-scroll-area */}

        {/* ═══ MOBIELE ONDERBALK (15-09): eerstvolgende slot + Boek, i.p.v. een
            zwevende pil die over de kaarten hing ═══ */}
        {createPortal(
          <div className="profile-mobile-pill-wrap profile-mobile-bar" data-mobile-bar>
            {/* Alleen de Boek-knop (Faisal 15-09: "dat eerstvolgende weghalen").
                Voluit, zelfde tekst als de grote knop op de computer (17-11). */}
            <button className="profile-mobile-pill" onClick={() => enterBooking()}>{lang === "nl" ? "Afspraak boeken" : lang === "es" ? "Reservar cita" : "Book an appointment"}</button>
          </div>,
          document.body
        )}

        {/* Teamlid-venster: de hele bio + alle diensten. De kaart zelf blijft
            op drie regels zodat de kaarten even hoog blijven. */}
        {teamDetail && (() => {
          const m = teamDetail;
          const mServices = m.service_ids?.length > 0 ? initialSalon.services.filter(s => m.service_ids.includes(s.id)) : initialSalon.services;
          const lbl = (s) => lang === "nl" ? s.name_nl : lang === "es" ? (s.name_es || s.name_en || s.name_nl) : (s.name_en || s.name_nl);
          return (
            <div className="profile-team-modal-backdrop" data-team-modal role="dialog" aria-modal="true" aria-label={m.name} onClick={() => setTeamDetail(null)}>
              <div className="profile-team-modal" onClick={e => e.stopPropagation()}>
                <button type="button" className="profile-team-modal-close" aria-label={t.close} onClick={() => setTeamDetail(null)}><NavIcon name="xmark" size={16} color="currentColor" /></button>
                <div className="profile-team-card-top" style={{ paddingRight: 40 }}>
                  <TeamPhoto src={m.avatar_url} name={m.name} accent={accent} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 16, color: c.text }}>{m.name}</div>
                    {m.role && <div style={{ fontSize: 12, color: c.textLabel, marginTop: 2 }}>{m.role}</div>}
                    {/* Beoordeling per teamlid (02-12-2026). */}
                    {renderStaffRating(m.id, { size: 12, fontSize: 12 })}
                    {/* Klantenstop per medewerker (26-11-2026). */}
                    {renderKsStaffModeLabel(m, { fontSize: 11.5 })}
                  </div>
                </div>
                {m.bio && <div className="profile-team-modal-bio" data-team-modal-bio>{m.bio}</div>}
                {initialSalon.show_staff_services_on_booking !== false && mServices.length > 0 && (
                  <div className="profile-team-modal-chips">
                    {mServices.map(s => <span key={s.id} className="profile-service-duration-pill">{lbl(s)}</span>)}
                  </div>
                )}
                <button type="button" className="btn-primary" style={{ marginTop: 18 }} onClick={() => { setTeamDetail(null); enterBooking(null, m); }}>{t.book}</button>
              </div>
            </div>
          );
        })()}

        {/* Gallery overlay — zelfde lightbox als in de boekingsflow (GalleryLightbox onderaan) */}
        {gallery && <GalleryLightbox gallery={gallery} setGallery={setGallery} accent={accent} lang={lang} t={t} />}

        {/* Review overlay. De achtergrond zelf scrolt en margin:auto centreert
            (02-12-2026): met rijen per medewerker en het toetsenbord open is
            het venster op een kleine telefoon hoger dan het scherm, en
            justifyContent:center sneed dan de bovenkant af. */}
        {showReviewForm && (
          <div style={{ position: "fixed", inset: 0, background: c.overlay, backdropFilter: "blur(12px)", zIndex: 250, display: "flex", flexDirection: "column", overflowY: "auto", overscrollBehavior: "contain", padding: 24 }} onClick={() => setShowReviewForm(false)}>
            <div style={{ background: c.bg, border: "1px solid " + c.border, borderRadius: 24, padding: 28, maxWidth: 420, width: "100%", margin: "auto", flexShrink: 0 }} onClick={e => e.stopPropagation()}>
              <div style={{ textAlign: "center", marginBottom: 20 }}>
                <div style={{ marginBottom: 12, opacity: 0.5 }}><NavIcon name="star2" size={34} color={c.textMuted} /></div>
                <div style={{ fontFamily: displayFont, fontSize: 24, fontWeight: 300 }}>
                  {t.howWasAppt}
                </div>
              </div>
              <ReviewForm token={reviewToken} lang={lang} t={t} accent={accent} salonSlug={initialSalon.id} />
              <button className="btn-ghost" style={{ width: "100%", marginTop: 12 }} onClick={() => setShowReviewForm(false)}>
                {t.close}
              </button>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
  // ─── END PROFILE VIEW ──────────────────────────────────────

  // Step titles
  const stepTitles = hasLocations 
    ? [t.selectLocation, t.selectService, t.selectDate, t.yourDetails, t.confirmBooking]
    : [t.selectService, t.selectDate, t.yourDetails, t.confirmBooking];

  // Gekozen tijd nog in de getoonde lijst? (05-10-2026) Wie terugging naar stap 1
  // en een langere behandeling of een drukke stylist koos, hield de oude tijd:
  // de knop Volgende bleef aan en de server weigerde pas bij Bevestigen. Tot en
  // met stap 2 telt de tijd alleen als hij in de slotlijst staat en niet bezet
  // is (precies wat stap 2 toont); na stap 2 is hij daar al getoetst.
  const chosenTimeOk = !!time && (step > 2 || (!!date && !slotsLoading && getAvailableTimes(date).includes(time) && !isTimeSlotBooked(time)));

  // Vooruitbetalen alleen aanbieden als book-appointment het ook aanneemt
  // (12a/12b daar): de salon heeft eigen betaalgegevens, of er staat precies één
  // stylist op de boeking en zij heeft eigen gegevens (public_staff.has_pay) —
  // "geen voorkeur" of twee stylistes zonder salon-IBAN gaf eerst pas bij
  // Bevestigen prepay_not_available. En de afspraak moet minstens 4 uur weg
  // zijn, anders valt de betaaltermijn binnen de laatste 2 uur (server:
  // prepay_too_late); 2 minuten marge voor de tijd tussen tonen en versturen.
  // Als functie, zodat de bevestigknop het op het moment van klikken toetst.
  const prepayAllowedNow = () => {
    if (!initialSalon.prepay_enabled || !date || !time) return false;
    const ids = Array.from(new Set(selectedServices.map(i => i.staff?.id).filter(Boolean)));
    const onlyStaff = ids.length === 1 ? selectedServices.find(i => i.staff?.id === ids[0]).staff : null;
    if (!initialSalon.payment_configured && onlyStaff?.has_pay !== true) return false;
    const start = localToUtc(date, time, tzFor(initialSalon));
    return !!start && start.getTime() - Date.now() >= 4 * 3600000 + 120000;
  };
  const prepayOffered = prepayAllowedNow();
  // Stond Vooruitbetalen aan en valt de optie weg (andere tijd of stylist), dan
  // telt "bij de afspraak" — zo toont de keuzelijst nooit een verdwenen optie.
  const payChoice = form.payment === "prepay" && !prepayOffered ? "on-arrival" : form.payment;
  const toConfirmStep = () => {
    if (form.payment === "prepay" && !prepayOffered) setForm(f => ({ ...f, payment: "on-arrival" }));
    goToStep(4);
  };
  // Volgende op stap Gegevens: klopt alles, dan door. Anders worden de
  // ontbrekende velden rood en springt de pagina naar het eerste ervan (met
  // het toetsenbord open), in plaats van een dode knop zonder uitleg.
  const detailsNext = () => {
    if (canConfirm) { toConfirmStep(); return; }
    setDetailsTried(true);
    const ids = { firstName: "vl-f-first", lastName: "vl-f-last", email: "vl-f-email", phone: "vl-booking-phone" };
    const k = ["firstName", "lastName", "email", "phone"].find(f => detailsErr[f]);
    try {
      const el = document.getElementById(k ? ids[k] : "vl-f-policy");
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      el?.focus({ preventScroll: true });
    } catch { /* focus is best-effort */ }
  };
  // Bevestigen: is de 4-uursgrens intussen gepasseerd (pagina bleef open op
  // stap 4), dan terug naar stap 3 met uitleg in plaats van een serverfout.
  const confirmWithPayCheck = () => {
    if (form.payment === "prepay" && !prepayAllowedNow()) {
      setForm(f => ({ ...f, payment: "on-arrival" }));
      setStep(3);
      setErrorToast(lang === "nl" ? "Vooruitbetalen kan niet meer voor dit tijdstip. Kies een andere betaalwijze." : lang === "es" ? "Ya no es posible pagar por adelantado para esta hora. Elige otra forma de pago." : "Paying in advance is no longer possible for this time. Please choose another payment method.");
      setTimeout(() => setErrorToast(""), 6000);
      return;
    }
    confirmBooking();
  };

  // Annuleringszin boven Bevestigen: met de echte termijn van de salon als die
  // er is (cancel-appointment weigert binnen cancel_deadline_hours), anders de
  // bestaande zin zonder termijn.
  const cancelHours = Number(initialSalon.cancel_deadline_hours) || 0;
  const legalRefundText = cancelHours > 0 && t.bookingLegalNoticeRefundHours
    ? t.bookingLegalNoticeRefundHours.replace(/\{n\}/g, String(cancelHours))
    : t.bookingLegalNoticeRefund;

  // Toetsenbord voor de keuze-chips (div met role): Enter/spatie kiest, maar
  // alleen op de chip zelf — niet als de focus op een +/−-knop erin staat.
  const chipKeys = (fn) => (e) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); }
  };

  // Summary component
  const Summary = () => (
    <div className="flow-card" data-flow-summary style={{ padding: 20, marginTop: isMobile ? 0 : 20 }}>
      <div style={{ fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel, marginBottom: 12 }}>
        {t.yourBooking}
        {selectedServices.length > 0 && <span style={{ color: accentText, marginLeft: 6 }}>({selectedServices.length})</span>}
      </div>
      {selectedLocation && (
        <div style={{ marginBottom: 12, paddingBottom: 12, borderBottom: "1px solid " + c.border }}>
          <div style={{ fontSize: 11, color: c.textSub }}><NavIcon name="mappin" size={11} color={c.textSub} /> {selectedLocation.name}</div>
          {selectedLocation.address && <div style={{ fontSize: 10, color: c.textMuted, marginTop: 2 }}>{selectedLocation.address}</div>}
        </div>
      )}
      {selectedServices.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          {selectedServices.map((item, idx) => (
            <div key={item.service.id} style={{ marginBottom: idx < selectedServices.length - 1 ? 10 : 0, paddingBottom: idx < selectedServices.length - 1 ? 10 : 0, borderBottom: idx < selectedServices.length - 1 ? "1px solid " + c.border : "none" }}>
              <div style={{ fontSize: 13, fontWeight: 500, color: c.text }}>
                {svcName(item.service)}
                {item.variant && <span style={{ fontWeight: 400, color: c.textSub }}> — {lang === "nl" ? item.variant.name_nl : lang === "es" ? (item.variant.name_es || item.variant.name_en || item.variant.name_nl) : (item.variant.name_en || item.variant.name_nl)}</span>}
              </div>
              <div style={{ fontSize: 11, color: c.textLabel, marginTop: 2, display: "flex", justifyContent: "space-between" }}>
                <span>{itemBaseDuration(item)} {t.min}{item.staff ? ` · ${item.staff.name}` : ""}</span>
                {/* Alleen de behandeling zelf: de extra's staan hieronder elk
                    apart, anders telde de lezer ze twee keer. */}
                <span style={{ color: accentText }}>{(item.service.variants || []).length > 0 && !item.variant ? (lang === "nl" ? "vanaf " : lang === "es" ? "desde " : "from ") : ""}{fmtPrice(cur, itemBasePrice(item))}</span>
              </div>
              {item.extras.length > 0 && item.extras.map(e => (
                <div key={e.id} style={{ fontSize: 10, color: c.textLabel, display: "flex", justifyContent: "space-between", marginTop: 3 }}>
                  <span>+ {lang === "nl" ? e.name_nl : lang === "es" ? (e.name_es || e.name_en || e.name_nl) : (e.name_en || e.name_nl)}{e.per_unit && (e.qty || 1) > 1 ? ` ×${e.qty}` : ""}</span>
                  <span>+{fmtPrice(cur, (parseFloat(e.price) * (e.per_unit ? (e.qty || 1) : 1)))}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      {date && chosenTimeOk && (
        <div style={{ marginBottom: 16, paddingTop: selectedServices.length > 0 ? 16 : 0, borderTop: selectedServices.length > 0 ? "1px solid " + c.border : "none" }}>
          <div style={{ fontSize: 12, color: c.textSub }}>
            {parseDate(date).toLocaleDateString(lang === "nl" ? "nl-NL" : lang === "es" ? "es-ES" : "en-US", { weekday: "long", day: "numeric", month: "long" })}
          </div>
          <div style={{ fontSize: 18, fontWeight: 600, color: accentText, marginTop: 4 }}>{fmtTime(time)}</div>
          {selectedServices.length > 0 && <div style={{ fontSize: 11, color: c.textLabel, marginTop: 4 }}>{t.totalDuration}: {getDuration()} {t.min}</div>}
        </div>
      )}
      {selectedServices.length > 0 && (
        <div style={{ paddingTop: 16, borderTop: "1px solid " + c.border }}>
          {appliedDiscount && (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <span style={{ fontSize: 11, color: "#4ade80" }}>
                <NavIcon name="tag" size={11} color={accentText} /> {appliedDiscount.code} ({appliedDiscount.type === "percent" ? `-${appliedDiscount.amount}%` : `-${fmtPrice(cur, appliedDiscount.amount)}`})
              </span>
              {discountOn() && <span style={{ fontSize: 12, color: c.textLabel, textDecoration: "line-through" }}>{fmtPrice(cur, getOriginalPrice())}</span>}
            </div>
          )}
          {/* Beperkte code (stylist, behandelingen of periode): zeggen waar hij
              op geldt — en waarschuwen als hij nu niet meetelt. */}
          {discountNote() && (
            <div style={{ fontSize: 11, color: discountNote().warn ? "#f87171" : c.textSub, marginBottom: 8, lineHeight: 1.4 }}>
              {discountNote().text}
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 12, color: c.textSub }}>{t.total}</span>
            <span style={{ fontFamily: displayFont, fontSize: 26, color: accentText }}>{fromPrefix}{fmtPrice(cur, getPrice())}</span>
          </div>
        </div>
      )}
    </div>
  );

  // Succes-scherm (fase 3, 15-09) — één opbouw voor desktop en telefoon:
  // vinkje, kaart met wanneer / wat / waar / bedrag, agenda-knoppen, WhatsApp
  // (stond op de telefoon niet), route en nieuwe boeking. De .ics kreeg op de
  // telefoon geen omschrijving en locatie; nu delen beide dezelfde bestanden.
  const DoneScreen = () => {
    const locale = lang === "nl" ? "nl-NL" : lang === "es" ? "es-ES" : "en-US";
    const dateLabel = parseDate(date).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" });
    const vName = (v) => lang === "nl" ? v.name_nl : lang === "es" ? (v.name_es || v.name_en || v.name_nl) : (v.name_en || v.name_nl);
    const where = selectedLocation || null;
    const addr = ((where && where.address) || initialSalon.address || "").trim();
    const city = ((where && where.city) || initialSalon.city || "").trim();
    const mapsQuery = mapsQueryOf(addr, city, initialSalon.country_code);
    const mapsHref = mapsQuery ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}` : null;
    // Agenda-export op de klok van de SALON (05-10-2026): new Date(date+"T"+time)
    // las de tijd in de zone van het toestel, dus een NL-telefoon die een
    // Bonaire-salon boekte kreeg de afspraak 6 uur verschoven. Nu het echte
    // UTC-moment via localToUtc + tzFor, zoals book-appointment rekent.
    const calTz = tzFor(initialSalon);
    const calStart = localToUtc(date, time, calTz);
    const calEnd = calStart ? new Date(calStart.getTime() + getDuration() * 60000) : null;
    const stamp = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    // Behandeling mét extra's (getServiceLabel noemt die niet).
    const calLabel = selectedServices.map(item => {
      let label = svcName(item.service);
      if (item.variant) label += ` — ${vName(item.variant)}${item.variant.per_unit && (item.variantQty || 1) > 1 ? ` ×${item.variantQty}` : ""}`;
      if (item.extras.length > 0) label += ` + ${item.extras.map(e => `${vName(e)}${e.per_unit && (e.qty || 1) > 1 ? ` ×${e.qty}` : ""}`).join(" + ")}`;
      if (item.staff) label += ` (${item.staff.name})`;
      return label;
    }).join(" + ");
    const calTitle = `${calLabel} @ ${initialSalon.name}`;
    const calDetails = `${t.treatment}: ${calLabel}\n${t.total}: ${fmtPrice(cur, getPrice())}\n\nvellu.cc/${initialSalon.id}`;
    const calLocation = [initialSalon.name, addr, city].filter(Boolean).join(", ");
    const openGoogleCal = () => window.open(getGoogleCalUrl({ title: calTitle, date, time, duration: getDuration(), description: calDetails, location: calLocation, tz: calTz }), "_blank");
    // RFC 5545: tekst escapen (\ ; , en regeleinden) en regels langer dan 75
    // octets vouwen (vervolgregel begint met een spatie). UID is vast per
    // boeking: <afspraak-id>@vellu.cc (bookedAppointmentId, zoals de owner- en
    // staff-export), zodat een tweede download dezelfde afspraak bijwerkt in
    // plaats van hem dubbel te zetten. Zonder id (oude server-respons) een hash
    // van salon + moment + klant + behandelingen.
    const icsText = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
    const icsFold = (line) => {
      const enc = new TextEncoder();
      if (enc.encode(line).length <= 75) return line;
      const parts = [];
      let chunk = "", bytes = 0, limit = 75;
      for (const ch of line) {
        const b = enc.encode(ch).length;
        if (bytes + b > limit) { parts.push(chunk); chunk = ""; bytes = 0; limit = 74; }
        chunk += ch; bytes += b;
      }
      parts.push(chunk);
      return parts.join("\r\n ");
    };
    const icsUid = () => {
      if (bookedAppointmentId) return `${bookedAppointmentId}@vellu.cc`;
      const key = `${String(form.email || "").trim().toLowerCase()}|${selectedServices.map(i => `${i.service.id}:${i.variant?.id || ""}:${i.staff?.id || ""}`).join(",")}`;
      let h = 0x811c9dc5; // FNV-1a, 32 bit
      for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
      return `${initialSalon.id}-${date.replace(/-/g, "")}T${String(time).replace(":", "")}-${h.toString(16)}@vellu.cc`;
    };
    const downloadIcs = () => {
      if (!calStart || !calEnd) return;
      const ics = [
        "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Vellu//Beauty Booking//EN", "CALSCALE:GREGORIAN", "BEGIN:VEVENT",
        `UID:${icsUid()}`, `DTSTAMP:${stamp(new Date())}`,
        `DTSTART:${stamp(calStart)}`, `DTEND:${stamp(calEnd)}`, `SUMMARY:${icsText(calTitle)}`,
        `DESCRIPTION:${icsText(calDetails)}`, `LOCATION:${icsText(calLocation)}`,
        // Een vooruitbetaal-reservering kan nog vervallen: voorlopig.
        prepayInfo ? "STATUS:TENTATIVE" : "STATUS:CONFIRMED", "END:VEVENT", "END:VCALENDAR",
      ].map(icsFold).join("\r\n");
      const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      // Anker in het document en de blob-URL pas later vrijgeven: iOS Safari en
      // in-app-browsers openen het bestand asynchroon.
      const a = document.createElement("a");
      a.href = url; a.download = `vellu-${initialSalon.id}-${date}.ics`;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    };
    // De chat gaat NAAR de salon, dus de tekst is van de klant aan de salon
    // (getWhatsAppClientBookedMsg) — niet de salontekst "Hoi <klant>! Je
    // afspraak is bevestigd", die hier tot 05-10-2026 stond (TTNB).
    const openWhatsApp = () => {
      const msg = getWhatsAppClientBookedMsg(lang, {
        clientName: [form.firstName, form.lastName].map(v => String(v || "").trim()).filter(Boolean).join(" "), salonName: initialSalon.name, date: dateLabel, time,
        serviceName: getServiceLabel(), price: getPrice().toFixed(2), countryCode: initialSalon.country_code,
      });
      window.open(getWhatsAppUrl(initialSalon.whatsapp_number, msg, initialSalon.country_code), "_blank");
    };
    const products = chosenProducts();
    return (
      <div className="fade-up flow-done" data-done-screen>
        <div className="flow-done-icon"><NavIcon name="check" size={26} color={accentText} /></div>
        <div style={{ fontFamily: displayFont, fontSize: isMobile ? 26 : 28, fontWeight: 300, marginBottom: 8 }}>{prepayInfo ? (lang === "nl" ? "Bijna klaar" : lang === "es" ? "Casi listo" : "Almost done") : t.confirmed}</div>
        <div style={{ fontSize: 13, color: c.textSub, lineHeight: 1.5, maxWidth: 420, margin: "0 auto" }}>
          {prepayInfo
            ? (lang === "nl" ? `Je reservering staat vast zodra je betaling binnen is. De betaalgegevens staan ook in de mail naar ${form.email}.` : lang === "es" ? `Tu reserva será definitiva en cuanto llegue tu pago. Los datos de pago también están en el correo a ${form.email}.` : `Your reservation is final as soon as your payment is in. The payment details are also in the email to ${form.email}.`)
            : `${t.confirmationSent} ${form.email}`}
        </div>
        {prepayInfo && <div style={{ marginTop: 16 }}><PrepayBlock info={prepayInfo} lang={lang} accent={accent} c={c} /></div>}

        <div className="flow-card flow-done-card">
          <div className="flow-done-row">
            <div className="flow-done-row-icon"><NavIcon name="calendar" size={14} color={accentText} /></div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="flow-done-row-label">{lang === "nl" ? "Wanneer" : lang === "es" ? "Cuándo" : "When"}</div>
              <div className="flow-done-row-value">{capFirst(dateLabel)}</div>
              <div className="flow-done-row-sub">{fmtTime(time)} · {getDuration()} {t.min}</div>
            </div>
          </div>
          <div className="flow-done-row">
            <div className="flow-done-row-icon"><NavIcon name="scissors" size={14} color={accentText} /></div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="flow-done-row-label">{t.treatment}</div>
              {selectedServices.map(item => (
                <div key={item.service.id} className="flow-done-row-value">
                  {svcName(item.service)}{item.variant ? ` — ${vName(item.variant)}` : ""}
                  {item.staff && <span style={{ color: c.textSub, fontWeight: 400 }}> · {item.staff.name}</span>}
                  {item.extras.length > 0 && <div className="flow-done-row-sub">+ {item.extras.map(e => `${vName(e)}${e.per_unit && (e.qty || 1) > 1 ? ` ×${e.qty}` : ""}`).join(", ")}</div>}
                </div>
              ))}
              {products.length > 0 && <div className="flow-done-row-sub">{products.map(({ p, qty }) => `${qty > 1 ? `${qty}× ` : ""}${prodNameOf(p)}`).join(", ")}</div>}
            </div>
          </div>
          {(addr || city) && (
            <div className="flow-done-row">
              <div className="flow-done-row-icon"><NavIcon name="mappin" size={14} color={accentText} /></div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="flow-done-row-label">{(where && where.name) || initialSalon.name}</div>
                <div className="flow-done-row-value">{addr}{addr && city ? ", " : ""}{city}</div>
                {mapsHref && <a href={mapsHref} target="_blank" rel="noopener" className="flow-done-link">{lang === "nl" ? "Route" : lang === "es" ? "Cómo llegar" : "Directions"} <FlowGlyph name="right" /></a>}
              </div>
            </div>
          )}
          <div className="flow-done-row" style={{ alignItems: "center" }}>
            <div className="flow-done-row-icon"><NavIcon name="tag" size={14} color={accentText} /></div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="flow-done-row-label">{t.total}</div>
              <div className="flow-done-row-sub">{form.payment === "prepay" ? t.payPrepay : t.payArrival}</div>
            </div>
            <div style={{ fontFamily: displayFont, fontSize: 24, color: accentText, flexShrink: 0 }}>{fmtPrice(cur, getPrice())}</div>
          </div>
        </div>

        <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textMuted, marginBottom: 10 }}>{t.addToCalendar}</div>
        <div className="flow-done-actions">
          <button type="button" className="btn-ghost" onClick={openGoogleCal}><NavIcon name="calendar" size={13} color="currentColor" /> {t.googleCalendar}</button>
          <button type="button" className="btn-ghost" onClick={downloadIcs}><NavIcon name="calendar" size={13} color="currentColor" /> {t.appleCalendar}</button>
        </div>
        {initialSalon.whatsapp_number && (
          <div className="flow-done-actions">
            <button type="button" className="btn-ghost" style={{ color: "#25d366", borderColor: "rgba(37,211,102,0.35)" }} onClick={openWhatsApp}><WhatsAppLogo size={15} /> {t.whatsappBookingConfirm}</button>
          </div>
        )}
        {/* "Nieuwe afspraak" start meteen een nieuwe boeking (reset() alleen
            ging terug naar het salonprofiel). */}
        <button className="btn-primary" style={{ maxWidth: 240, margin: "0 auto 22px" }} onClick={() => { reset(); enterBooking(); }}>{t.newBooking}</button>

        {/* Geen reviewformulier direct na het boeken: het bezoek moet nog
            plaatsvinden en de token die de opslag toestaat bestaat pas bij
            de uitnodigingsmail achteraf. */}
        <div className="flow-card" style={{ maxWidth: 460, margin: "0 auto", padding: 16, fontSize: 12.5, color: c.textSub, lineHeight: 1.5, boxShadow: "none" }}>
          {lang === "nl"
            ? "Na je bezoek sturen we je een e-mail met een link om een review achter te laten."
            : lang === "es"
              ? "Después de tu visita te enviaremos un correo con un enlace para dejar una reseña."
              : "After your visit we'll email you a link to leave a review."}
        </div>
      </div>
    );
  };

  return (
    <Layout accent={accent} rawAccent={initialSalon.accent} textAccent={accentText} appRing>

      <div style={{
        minHeight: "100dvh", 
        background: c.bg,
        backgroundImage: `radial-gradient(ellipse 80% 50% at 50% -10%, ${accent}08 0%, transparent 60%)`,
        fontFamily: "var(--body-font, 'Jost', sans-serif)", 
        color: c.text
      }}>
        
        {/* Desktop Layout */}
        {!isMobile ? (
          <div style={{ display: "flex", minHeight: "100dvh" }}>
            {/* Left Sidebar */}
            <div style={{ 
              width: 340, 
              background: c.bgCard, 
              borderRight: "1px solid " + c.border,
              padding: "0",
              display: "flex",
              flexDirection: "column",
              position: "sticky",
              top: 0,
              height: "100dvh",
              overflow: "hidden"
            }}>
              {/* Cover Image */}
              {initialSalon.cover_image_url && (
                /* Zoom werkt via transform op een binnenlaag; de buitenlaag knipt
                   af, anders groeit het gescalede beeld het kader uit. */
                <div style={{ width: "100%", height: 120, flexShrink: 0, overflow: "hidden", position: "relative" }}>
                  <div style={{
                    position: "absolute", inset: 0,
                    backgroundImage: `url(${initialSalon.cover_image_url})`,
                    backgroundSize: "cover",
                    backgroundPosition: `${initialSalon.cover_focal_x ?? 50}% ${initialSalon.cover_focal_y ?? 50}%`,
                    transform: `scale(${Number(initialSalon.cover_zoom) || 1})`,
                    transformOrigin: `${initialSalon.cover_focal_x ?? 50}% ${initialSalon.cover_focal_y ?? 50}%`,
                  }} />
                </div>
              )}
              
              <div style={{ padding: "24px 30px", flex: 1, overflow: "auto" }}>
                {/* Salon Info */}
                <div style={{ marginBottom: 30 }}>
                  <button onClick={done ? reset : () => setMode("profile")} className="btn-ghost" style={{ marginBottom: 20, padding: "8px 14px", fontSize: 11 }}>
                      {t.backToProfile}
                    </button>
                  <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    {initialSalon.logo_url && (
                      <img src={thumbOf(initialSalon.logo_url, 240)} onError={thumbFallback(initialSalon.logo_url)} style={{ width: 50, height: 50, borderRadius: 12, objectFit: "cover", border: "1px solid " + c.inputBorder }} />
                    )}
                    <div>
                      <div style={{ fontFamily: displayFont, fontSize: initialSalon.logo_url ? 22 : 28, fontWeight: 300, color: c.text, lineHeight: 1.2 }}>
                        {initialSalon.name}
                      </div>
                      <div style={{ fontSize: 12, color: c.textLabel, marginTop: 4, letterSpacing: "0.04em" }}>
                        {initialSalon.city}
                      </div>
                    </div>
                  </div>
                </div>

              {/* Progress Steps */}
              {!done && (
                <div style={{ marginBottom: 30 }}>
                  {(hasLocations ? [0,1,2,3,4] : [1,2,3,4]).map((s, idx) => (
                    <div key={s} style={{ 
                      display: "flex", 
                      alignItems: "center", 
                      gap: 12, 
                      padding: "12px 0",
                      opacity: step >= s ? 1 : 0.3,
                      transition: "opacity 0.3s"
                    }}>
                      <div style={{ 
                        width: 28, 
                        height: 28, 
                        borderRadius: "50%", 
                        background: step >= s ? accent : "transparent",
                        border: `2px solid ${step >= s ? accent : c.textMuted}`,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: 12,
                        fontWeight: 600,
                        color: step >= s ? c.btnOnDark : c.textLabel,
                        transition: "all 0.3s"
                      }}>
                        {/* Vinkje in de inktkleur van de knop — in het accent
                            zelf viel het weg tegen de gevulde cirkel. */}
                        {step > s ? <NavIcon name="check" size={12} color={c.btnOnDark} /> : s}
                      </div>
                      <span style={{ fontSize: 13, color: step >= s ? c.text : c.textLabel }}>
                        {stepTitles[idx]}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Summary */}
              <Summary />

              {/* Lang Toggle */}
              <div style={{ marginTop: "auto", paddingTop: 20, display: "flex", alignItems: "center", gap: 8 }}>
                <ThemeToggle lang={lang} />
                <LangToggle lang={lang} setLang={setLang} />
              </div>
              </div>
            </div>

            {/* Main Content */}
            <div style={{ flex: 1, height: "100dvh", display: "flex", flexDirection: "column", boxSizing: "border-box" }}>
            <div style={{ flex: 1, overflowY: "auto", padding: "50px 60px 24px", maxWidth: 700, margin: "0 auto", width: "100%" }}>
              {!done ? (
                <div key={step} className="fade-up">

              {/* Step 0 — Location selection (desktop, only if multiple) */}
              {step === 0 && hasLocations && <>
                {renderKsNotice("flow")}
                <PTitle sub={t.selectLocationSub}>{t.selectLocation}</PTitle>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  {(initialSalon.locations || []).map(loc => (
                    <div key={loc.id} className={`service-card ${selectedLocation?.id === loc.id ? "sel" : ""}`} onClick={() => { setSelectedLocation(loc); autoDateRef.current = fmt(getToday()); setDate(autoDateRef.current); setTime(null); }}>
                      <div style={{ fontWeight: 500, fontSize: 14, marginBottom: 4 }}>{loc.name}</div>
                      {loc.address && <div style={{ fontSize: 11, color: c.textLabel }}>{loc.address}{loc.city ? `, ${loc.city}` : ""}</div>}
                      {loc.phone && <div style={{ fontSize: 10, color: c.textMuted, marginTop: 4 }}><NavIcon name="phone" size={10} color={c.textMuted} /> {loc.phone}</div>}
                    </div>
                  ))}
                </div>
                <button className="btn-primary" disabled={!selectedLocation} onClick={() => setStep(1)} style={{ marginTop: 20 }}>{t.next}</button>
              </>}

              {/* Step 1 — Service selection (multi-select) */}
              {step === 1 && <>
                {!hasLocations && renderKsNotice("flow")}
                <PTitle sub={t.selectServiceSub}>{t.selectService}</PTitle>
                {selectedServices.length === 0 && renderAgainCard("flow")}
                
                {/* Category tabs — scrollable with arrows for long lists */}
                {(() => {
                  const { row1, row1Active, row2, row2Active } = chipRows(categories, categoryGroups, initialSalon.services, activeCategory, lang);
                  if (row1.length === 0) return null;
                  const knop = (id, label) => (
                    <div
                      key={id}
                      onClick={() => setActiveCategory(id)}
                      style={{
                        padding: "8px 16px", borderRadius: 8, cursor: "pointer", flexShrink: 0,
                        background: row1Active === id ? accent : c.inputBg,
                        border: `1px solid ${row1Active === id ? accent : c.inputBorder}`, boxShadow: row1Active === id ? selRing(accent, c.bg) : "none",
                        color: row1Active === id ? c.btnOnDark : c.textSub,
                        fontSize: 12, fontWeight: 500, transition: "all 0.2s"
                      }}
                    >{label}</div>
                  );
                  return (
                    <>
                      <ChipScroller data-flow-cats lang={lang} c={c} size={28} step={220} gap={6} paddingBottom={12} style={{ marginBottom: 8 }}>
                        {knop("all", t.allCategories)}
                        {row1.map(r => knop(r.id, r.label))}
                      </ChipScroller>
                      {renderSubCats(row2, row2Active, setActiveCategory, false)}
                    </>
                  );
                })()}

                {/* Selected services counter */}
                {selectedServices.length > 0 && (
                  <div style={{ background: `${accent}10`, border: `1px solid ${accent}30`, borderRadius: 14, padding: "10px 16px", marginBottom: 16, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontSize: 12, color: accentText, fontWeight: 500 }}>
                      <NavIcon name="check" size={11} color={accentText} /> {selectedServices.length} {selectedServices.length === 1 ? t.serviceSelected : t.servicesSelected}
                    </span>
                    <span style={{ fontSize: 12, color: c.textSub }}>{getDuration()} {t.min} · {fromPrefix}{fmtPrice(cur, getOriginalPrice())}</span>
                  </div>
                )}

                {filteredServices.length === 0 && (
                  <div style={{ textAlign: "center", padding: "40px 20px", color: c.textMuted }}>
                    <div style={{ marginBottom: 12 }}><NavIcon name="beauty" size={36} color={ACCENT} /></div>
                    <div style={{ fontSize: 13 }}>{activeCategory !== "all" ? (lang === "nl" ? "Geen behandelingen in deze categorie" : lang === "es" ? "No hay tratamientos en esta categoría" : "No treatments in this category") : (lang === "nl" ? "Nog geen behandelingen beschikbaar" : lang === "es" ? "Aún no hay tratamientos disponibles" : "No treatments available yet")}</div>
                  </div>
                )}
                {filteredServices.map(s => {
                  const isSel = isServiceSelected(s.id);
                  const item = getServiceItem(s.id);
                  const staffForService = getStaffForService(s.id);
                  // Gekozen extra's kunnen medewerkers uitsluiten — alleen wie
                  // álle gekozen extra's uitvoert is nog kiesbaar.
                  const staffPickable = staffForService.filter(m => (item?.extras || []).every(e => extraAllowedFor(e, m.id)));
                  const heroThumb = s.photos?.[0]?.url || s.photos?.[0];
                  const displayPrice = s.variants?.length > 0 ? `${t.from} ${fmtPrice(cur, variantFromPrice(s.variants))}` : `${fmtPrice(cur, parseFloat(s.price))}`;
                  return (
                  <div key={s.id} data-svc={s.id} style={{ marginBottom: 8 }}>
                    {/* Service card — clean, thumbnail-based */}
                    <div
                      role="checkbox" tabIndex={0} aria-checked={isSel}
                      onClick={() => toggleServiceSelection(s)}
                      onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleServiceSelection(s); } }}
                      style={{
                        display: "flex", alignItems: "center", gap: 14,
                        padding: "14px 16px",
                        background: isSel ? `${accent}10` : c.bgCard,
                        border: `1.5px solid ${isSel ? accent : c.border}`,
                        borderRadius: 14, cursor: "pointer",
                        boxShadow: "0 22px 40px -26px rgba(0,0,0,0.35), 0 2px 4px rgba(0,0,0,0.04)",
                        transition: "all 0.2s",
                      }}
                    >
                      {/* Thumbnail or placeholder: het icoon van de dienst
                          (services.icon of automatisch); "none" = geen vakje. */}
                      {(heroThumb || svcIconKey(s) !== "none") && (
                      <div style={{ width: 52, height: 52, borderRadius: 12, background: heroThumb ? c.inputBg : `${accent}14`, border: `1px solid ${heroThumb ? c.border : `${accent}33`}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, overflow: "hidden", position: "relative" }}
                        onClick={e => { if (heroThumb && s.photos?.length > 0) { e.stopPropagation(); setGallery({ photos: s.photos, idx: 0 }); } }}>
                        {heroThumb ? <img src={thumbOf(heroThumb, cropThumbSize(s.photos?.[0], 240))} alt="" loading="lazy" onError={thumbFallback(heroThumb, e => { e.target.style.display = "none"; })} style={{ width: "100%", height: "100%", ...cropImgStyle(s.photos?.[0]), position: "absolute", inset: 0, zIndex: 1 }} /> : null}
                        {!heroThumb && <ServiceIcon name={svcIconKey(s)} size={20} color={accentText} />}
                      </div>
                      )}
                      {/* Name + meta */}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 500, fontSize: 14, color: c.text, marginBottom: 4 }}>{svcName(s)}</div>
                        {/* Full description — the picker is where the client
                            decides, so no clamp here (variants show their full
                            text too). Only the salon-page list stays clamped
                            as a teaser. */}
                        {svcDesc(s) && <div style={{ fontSize: 11, color: c.textMuted, marginBottom: 4, lineHeight: 1.45 }}><Linkify text={svcDesc(s)} color={accentText} /></div>}
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span style={{ fontSize: 11, color: c.textLabel, display: "inline-flex", alignItems: "center", gap: 4 }}>
                            <NavIcon name="clock" size={10} color={c.textLabel} /> {svcDuration(s)}
                          </span>
                          {s.variants?.length > 0 && <span style={{ fontSize: 10, color: c.textMuted }}>{s.variants.length} {s.variants.length === 1 ? "variant" : t.variants?.toLowerCase()}</span>}
                          {s.photos?.length > 1 && <span style={{ fontSize: 10, color: c.textMuted }}>{s.photos.length} {t.photos?.toLowerCase()}</span>}
                        </div>
                      </div>
                      {/* Price */}
                      <div style={{ fontFamily: displayFont, fontSize: 22, color: c.text, flexShrink: 0, lineHeight: 1 }}>
                        {displayPrice}
                      </div>
                      {/* Selection indicator */}
                      <div style={{
                        width: 26, height: 26, borderRadius: 8,
                        border: `2px solid ${isSel ? accent : c.inputBorder}`,
                        background: isSel ? accent : "transparent",
                        display: "flex", alignItems: "center", justifyContent: "center",
                        transition: "all 0.2s", flexShrink: 0
                      }}>
                        {isSel && <NavIcon name="check" size={14} color={c.btnOnDark} />}
                      </div>
                    </div>

                    {/* Expanded options — variants, extras, staff (contained within card) */}
                    {isSel && (s.variants?.length > 0 || s.extras?.length > 0 || staffForService.length > 0) && (
                      <div className="fade-up" style={{
                        marginTop: -8, marginLeft: 20, marginRight: 20, marginBottom: 4,
                        padding: "16px 18px",
                        background: c.bgCard,
                        border: `1px solid ${accent}30`,
                        borderTop: "none",
                        borderRadius: "0 0 14px 14px",
                      }}>
                        {/* Variants */}
                        {s.variants?.length > 0 && (
                          <div style={{ marginBottom: s.extras?.length > 0 || staffForService.length > 0 ? 14 : 0 }}>
                            <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: c.textLabel, marginBottom: 8, fontWeight: 600 }}>{t.selectVariant}</div>
                            <div role="radiogroup" aria-label={t.selectVariant} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                              {s.variants.map(v => {
                                const vSel = item?.variant?.id === v.id;
                                const vQty = item?.variantQty || 1;
                                const pickVariant = () => { if (!vSel) updateServiceItem(s.id, { variant: v, variantQty: 1 }); };
                                return (
                                <div key={v.id} role="radio" tabIndex={0} aria-checked={vSel} onClick={pickVariant} onKeyDown={chipKeys(pickVariant)}
                                  style={{
                                    display: "flex", justifyContent: "space-between", alignItems: "center",
                                    padding: "10px 14px", borderRadius: 8, cursor: "pointer",
                                    background: vSel ? `${accent}14` : "transparent",
                                    border: `1px solid ${vSel ? accent : c.border}`,
                                    transition: "all 0.15s"
                                  }}>
                                  <div>
                                    <div style={{ fontWeight: 500, fontSize: 13, color: c.text }}>{lang === "nl" ? v.name_nl : lang === "es" ? (v.name_es || v.name_en || v.name_nl) : (v.name_en || v.name_nl)}</div>
                                    {v.description_nl && <div style={{ fontSize: 10, color: c.textMuted, marginTop: 2 }}><Linkify text={lang === "nl" ? v.description_nl : lang === "es" ? (v.description_es || v.description_en || v.description_nl) : (v.description_en || v.description_nl)} color={accentText} /></div>}
                                    <div style={{ fontSize: 10, color: c.textLabel, marginTop: 2 }}>{v.duration} {t.min}</div>
                                  </div>
                                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                    {vSel && v.per_unit && (
                                      <span onClick={ev => ev.stopPropagation()} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                        <button type="button" aria-label="min" onClick={ev => { ev.stopPropagation(); setVariantQty(s.id, vQty - 1); }} style={{ width: 24, height: 24, borderRadius: "50%", border: `1px solid ${accent}66`, background: "transparent", color: accentText, cursor: "pointer", fontSize: 15, lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0 }}>−</button>
                                        <span style={{ minWidth: 16, textAlign: "center", fontWeight: 600, fontSize: 13 }}>{vQty}</span>
                                        <button type="button" aria-label="plus" onClick={ev => { ev.stopPropagation(); setVariantQty(s.id, vQty + 1); }} style={{ width: 24, height: 24, borderRadius: "50%", border: `1px solid ${accent}66`, background: "transparent", color: accentText, cursor: "pointer", fontSize: 15, lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0 }}>+</button>
                                      </span>
                                    )}
                                    <div style={{ fontFamily: displayFont, fontSize: 18, color: c.text }}>{fmtPrice(cur, (parseFloat(v.price) * (v.per_unit && vSel ? vQty : 1)))}</div>
                                  </div>
                                </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Extras */}
                        {s.extras?.length > 0 && (
                          <div style={{ marginBottom: staffForService.length > 0 ? 14 : 0 }}>
                            <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: c.textLabel, marginBottom: 8, fontWeight: 600 }}>{t.selectExtras}</div>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                              {s.extras.filter(e =>
                                // Gekozen medewerker → alleen extra's die die persoon
                                // uitvoert. Nog geen keuze → verberg alleen extra's
                                // die NIEMAND van de beschikbare medewerkers doet.
                                item?.staff
                                  ? extraAllowedFor(e, item.staff.id)
                                  : (staffForService.length === 0 || staffForService.some(m => extraAllowedFor(e, m.id)))
                              ).map(e => {
                                const extraSel = item?.extras?.find(x => x.id === e.id);
                                const qty = extraSel?.qty || 1;
                                const showStep = extraSel && e.per_unit;
                                return (
                                  <div key={e.id} role="checkbox" tabIndex={0} aria-checked={!!extraSel} onClick={() => toggleExtraForService(s.id, e)} onKeyDown={chipKeys(() => toggleExtraForService(s.id, e))}
                                    style={{
                                      padding: "8px 14px", borderRadius: 8, cursor: "pointer", minHeight: 40,
                                      background: extraSel ? `${accent}14` : "transparent",
                                      border: `1px solid ${extraSel ? accent : c.border}`,
                                      fontSize: 12, fontWeight: 500, color: extraSel ? accentText : c.textSub,
                                      transition: "all 0.15s", display: "inline-flex", alignItems: "center", gap: 6
                                    }}>
                                    <span>+ {lang === "nl" ? e.name_nl : lang === "es" ? (e.name_es || e.name_en || e.name_nl) : (e.name_en || e.name_nl)}</span>
                                    {showStep && (
                                      <span onClick={ev => ev.stopPropagation()} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                        <button type="button" aria-label="min" onClick={ev => { ev.stopPropagation(); setExtraQty(s.id, e.id, qty - 1); }} style={{ width: 20, height: 20, borderRadius: "50%", border: `1px solid ${accent}66`, background: "transparent", color: accentText, cursor: "pointer", fontSize: 13, lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0 }}>−</button>
                                        <span style={{ minWidth: 14, textAlign: "center", fontWeight: 600 }}>{qty}</span>
                                        <button type="button" aria-label="plus" onClick={ev => { ev.stopPropagation(); setExtraQty(s.id, e.id, qty + 1); }} style={{ width: 20, height: 20, borderRadius: "50%", border: `1px solid ${accent}66`, background: "transparent", color: accentText, cursor: "pointer", fontSize: 13, lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0 }}>+</button>
                                      </span>
                                    )}
                                    <span style={{ fontFamily: displayFont, fontSize: 14, color: accentText }}>+{fmtPrice(cur, (parseFloat(e.price) * (e.per_unit ? qty : 1)))}</span>
                                    {(parseInt(e.duration) || 0) > 0 && <span style={{ fontSize: 10, color: extraSel ? accentText : c.textMuted }}>+{(parseInt(e.duration) || 0) * (e.per_unit ? qty : 1)} {t.min}</span>}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Staff */}
                        {staffForService.length > 0 && (
                          <div>
                            <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: c.textLabel, marginBottom: 8, fontWeight: 600 }}>
                              {t.selectStaff}{requireStaffPick && <span style={{ color: c.danger, marginLeft: 4 }}>*</span>}
                            </div>
                            <div role="radiogroup" aria-label={t.selectStaff} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                              {/* "Geen voorkeur" is hidden for team accounts with
                                  2+ staff — the booking has to be attributable
                                  to a specific stylist for their own agenda. */}
                              {!requireStaffPick && (
                                <div role="radio" tabIndex={0} aria-checked={!item?.staff} onClick={() => updateServiceItem(s.id, { staff: null })} onKeyDown={chipKeys(() => updateServiceItem(s.id, { staff: null }))}
                                  style={{
                                    padding: "8px 16px", borderRadius: 8, cursor: "pointer", minHeight: 40, display: "flex", alignItems: "center",
                                    background: !item?.staff ? `${accent}14` : "transparent",
                                    border: `1px solid ${!item?.staff ? accent : c.border}`,
                                    fontSize: 12, fontWeight: 500, color: !item?.staff ? accentText : c.textSub,
                                    transition: "all 0.15s"
                                  }}>{t.anyStaff}</div>
                              )}
                              {staffPickable.map(m => {
                                // Afwijkende prijs per medewerker: toon de prijs op de
                                // chip zodra minstens één collega afwijkt voor deze
                                // dienst/variant — de klant ziet het verschil vóór de keuze.
                                const anyDiff = staffPickable.some(x => staffPriceFor(x, s.id, item?.variant?.id || null) != null);
                                const chipPrice = anyDiff
                                  ? (staffPriceFor(m, s.id, item?.variant?.id || null)
                                     ?? (item?.variant ? parseFloat(item.variant.price) : (s.variants?.length > 0 ? null : parseFloat(s.price))))
                                  : null;
                                return (
                                <div key={m.id} role="radio" tabIndex={0} aria-checked={item?.staff?.id === m.id} onClick={() => updateServiceItem(s.id, { staff: m })} onKeyDown={chipKeys(() => updateServiceItem(s.id, { staff: m }))}
                                  style={{
                                    padding: "8px 16px", borderRadius: 8, cursor: "pointer", minHeight: 40,
                                    display: "flex", flexDirection: "column", justifyContent: "center",
                                    background: item?.staff?.id === m.id ? `${accent}14` : "transparent",
                                    border: `1px solid ${item?.staff?.id === m.id ? accent : c.border}`,
                                    transition: "all 0.15s", textAlign: "center"
                                  }}>
                                  <div style={{ fontSize: 12, fontWeight: 500, color: item?.staff?.id === m.id ? accentText : c.text }}>{m.name}</div>
                                  {m.role && <div style={{ fontSize: 10, color: c.textLabel }}>{m.role}</div>}
                                  {/* Beoordeling per teamlid (02-12-2026); heeft een
                                      collega er een, dan een lege regel zodat de rij gelijk blijft. */}
                                  {renderStaffRating(m.id, { size: 9, fontSize: 10, justify: "center", reserve: staffPickable.some(x => staffHasRatingLine(x.id)) })}
                                  {chipPrice != null && Number.isFinite(chipPrice) && (
                                    <div style={{ fontSize: 10, color: item?.staff?.id === m.id ? accentText : c.textSub, fontWeight: 600, marginTop: 2 }}>{fmtPrice(cur, chipPrice)}</div>
                                  )}
                                  {/* Klantenstop per medewerker (26-11-2026): alleen een label. */}
                                  {renderKsStaffModeLabel(m)}
                                </div>
                                );
                              })}
                            </div>
                            {staffPickable.length === 0 && (item?.extras || []).length > 0 && (
                              <div style={{ fontSize: 11, color: c.danger, marginTop: 6 }}>
                                {lang === "nl" ? "Deze combinatie van extra's kan niet door één medewerker worden uitgevoerd — pas je extra's aan." : lang === "es" ? "Esta combinación de extras no la puede realizar una sola persona — ajusta tus extras." : "This combination of extras can't be done by one team member — please adjust your extras."}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  );
                })}

                {/* Retail products (Professional salons) — add to the visit;
                    paid in the salon like the rest. Price only, no duration. */}
                {(initialSalon.products || []).length > 0 && (
                  <div style={{ marginTop: 20 }}>
                    <SL>{lang === "nl" ? "Producten toevoegen" : lang === "es" ? "Añadir productos" : "Add products"}</SL>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {(initialSalon.products || []).map(p => {
                        const qty = productSel[p.id] || 0;
                        return (
                          <div key={p.id} onClick={() => setProductSel(s => ({ ...s, [p.id]: qty > 0 ? 0 : 1 }))}
                            style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", borderRadius: 14, cursor: "pointer", background: qty > 0 ? `${accent}10` : c.bgCard, border: `1.5px solid ${qty > 0 ? accent : c.border}`, transition: "all 0.15s" }}>
                            {p.photo_url
                              ? <img src={thumbOf(p.photo_url, 240)} onError={thumbFallback(p.photo_url)} alt="" loading="lazy" style={{ width: 40, height: 40, borderRadius: 10, objectFit: "cover", flexShrink: 0 }} />
                              : <div style={{ width: 40, height: 40, borderRadius: 10, background: c.inputBg, border: `1px solid ${c.border}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><NavIcon name="bag" size={17} color={c.textMuted} /></div>}
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontWeight: 500, fontSize: 13, color: qty > 0 ? accentText : c.text }}>{prodNameOf(p)}</div>
                              {(lang === "nl" ? p.description_nl : lang === "es" ? (p.description_es || p.description_en || p.description_nl) : (p.description_en || p.description_nl)) && (
                                <div style={{ fontSize: 10, color: c.textMuted, marginTop: 2, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", lineHeight: 1.4 }}>
                                  <Linkify text={lang === "nl" ? p.description_nl : lang === "es" ? (p.description_es || p.description_en || p.description_nl) : (p.description_en || p.description_nl)} color={accentText} />
                                </div>
                              )}
                            </div>
                            {qty > 0 && (
                              <span onClick={ev => ev.stopPropagation()} style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                                <button type="button" aria-label="min" onClick={ev => { ev.stopPropagation(); setProductSel(s => ({ ...s, [p.id]: Math.max(0, qty - 1) })); }} style={{ width: 24, height: 24, borderRadius: "50%", border: `1px solid ${accent}66`, background: "transparent", color: accentText, cursor: "pointer", fontSize: 15, lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0 }}>−</button>
                                <span style={{ minWidth: 16, textAlign: "center", fontWeight: 600, fontSize: 13 }}>{qty}</span>
                                <button type="button" aria-label="plus" onClick={ev => { ev.stopPropagation(); setProductSel(s => ({ ...s, [p.id]: Math.min(20, qty + 1) })); }} style={{ width: 24, height: 24, borderRadius: "50%", border: `1px solid ${accent}66`, background: "transparent", color: accentText, cursor: "pointer", fontSize: 15, lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0 }}>+</button>
                              </span>
                            )}
                            <div style={{ fontFamily: displayFont, fontSize: 16, color: accentText, flexShrink: 0 }}>{qty > 1 ? `${fmtPrice(cur, (parseFloat(p.price) * qty))}` : `${fmtPrice(cur, parseFloat(p.price))}`}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Reviews */}
                {initialSalon.reviews?.length > 0 && (
                  <div style={{ marginTop: 24, paddingTop: 20, borderTop: "1px solid " + c.border }}>
                    <SL>{t.reviews} ({initialSalon.reviews.length}) · {fmtRating(avgRating)} <span style={{ color: accentText }}><FlowGlyph name="star" size={11} /></span></SL>
                    {initialSalon.reviews.slice(0, 3).map(r => (
                      <div key={r.id} style={{ marginBottom: 12, paddingBottom: 12, borderBottom: "1px solid " + c.border }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 3 }}>
                          <span style={{ fontWeight: 500, fontSize: 12, fontStyle: r.anonymous ? "italic" : "normal" }}>{r.anonymous ? t.anonymousClient : (r.client_name?.split(" ")[0] || t.client)}</span>
                          <StarRow rating={r.rating} size={12} />
                        </div>
                        {r.comment && <div style={{ fontSize: 11, color: c.textSub, lineHeight: 1.5 }}>{r.comment}</div>}
                      </div>
                    ))}
                  </div>
                )}

              </>}

              {/* Step 2 — Date & Time */}
              {step === 2 && <>
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
                  <button onClick={goBack} style={{ width: 36, height: 36, borderRadius: 8, border: `1px solid ${c.inputBorder}`, background: "transparent", color: c.textSub, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.15s", flexShrink: 0 }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
                  </button>
                  <div>
                    <div style={{ fontFamily: displayFont, fontSize: 26, fontWeight: 300, color: c.text, lineHeight: 1.2 }}>{t.selectDate}</div>
                    <div style={{ fontSize: 12, color: c.textLabel, marginTop: 2 }}>{t.selectDateSub}</div>
                  </div>
                </div>

                {/* Date picker — scrollable with arrows outside */}
                {(() => {
                  // Echte useRef in plaats van een { current: null } dat bij elke
                  // render opnieuw wordt gemaakt. De pijlen kwamen daar nog mee
                  // weg omdat ze in dezelfde render zitten, maar de maandsprong
                  // wordt aangeroepen vanuit MonthJumpBar — een kindcomponent met
                  // een eigen levensduur. Een stabiele ref is daar de enige
                  // garantie dat de container er nog is als de klik binnenkomt.
                  const scrollRef = dateStripRef;
                  const scrollBy = (dir) => { scrollRef.current?.scrollBy({ left: dir * 240, behavior: "smooth" }); };
                  return (
                    <>
                    {NextSlotCard()}
                    <MonthJumpBar months={monthsInWindow} activeKey={activeMonthKey}
                      onPick={key => jumpToMonth(scrollRef.current, key)} c={c} accent={accent} />
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 24 }}>
                      <button onClick={() => scrollBy(-1)} style={{ width: 32, height: 32, borderRadius: "50%", background: c.bgCard, border: `1px solid ${c.border}`, color: c.textSub, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><polyline points="15 18 9 12 15 6" /></svg>
                      </button>
                      <div ref={el => scrollRef.current = el} onScroll={handleStripScroll} style={{ display: "flex", gap: 6, overflowX: "auto", flex: 1, scrollbarWidth: "none", msOverflowStyle: "none", paddingBottom: 4, contain: "paint" }}>
                        {days.map((d, i) => {
                          const ds = fmt(d);
                          const isSel = date === ds;
                          const dayHours = getEffectiveHours(ds);
                          const staffWindow = getStaffTimeWindow(ds);
                          // Ook een dag zonder één boekbaar slot (blokkade over het
                          // hele venster, aanlooptijd) telt als dicht — dayAvailability
                          // zegt dan 'closed'; eerst zag die dag eruit als open.
                          // "soon": open, maar te kort dag (minimale voorlooptijd).
                          const isSoon = dayAvailability[ds] === "soon";
                          const isClosed = !isSoon && (dayHours.closed || staffWindow?.closed || !isDayInBookingWindow(ds) || dayAvailability[ds] === "closed");
                          const isOff = isClosed || isSoon;
                          // Fully booked: salon is open but no free slot. Greyed like a
                          // closed day, but still tappable so the customer can select it
                          // and join the waitlist for that specific day.
                          const isFull = !isClosed && dayAvailability[ds] === "full";
                          const isToday = ds === fmt(getToday());
                          return (
                            <div key={i} role="button" tabIndex={isOff ? -1 : 0} data-month={ds.slice(0, 7)}
                              aria-label={`${DAY[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}${isClosed ? ` (${lang === "nl" ? "gesloten" : lang === "es" ? "cerrado" : "closed"})` : isSoon ? ` (${lang === "nl" ? "te vroeg om online te boeken" : lang === "es" ? "aún no se puede reservar online" : "too soon to book online"})` : isFull ? ` (${lang === "nl" ? "volgeboekt" : lang === "es" ? "todo reservado" : "fully booked"})` : ""}`}
                              aria-disabled={isOff}
                              onKeyDown={e => { if ((e.key === "Enter" || e.key === " ") && !isOff) { e.preventDefault(); setDate(ds); setTime(null); } }}
                              onClick={() => { if (!isOff) { setDate(ds); setTime(null); } }}
                              style={{
                                display: "flex", flexDirection: "column", alignItems: "center", gap: 2,
                                padding: "10px 14px", borderRadius: 10, cursor: isOff ? "not-allowed" : "pointer",
                                background: isSel ? accent : c.bgCard,
                                border: `1.5px solid ${isSel ? accent : isToday ? `${accent}55` : c.border}`, boxShadow: isSel ? selRing(accent, c.bg) : "none",
                                opacity: isClosed ? 0.3 : isSoon ? 0.5 : isFull ? 0.5 : 1,
                                transition: "all 0.2s", flexShrink: 0, minWidth: 52, position: "relative"
                              }}>
                              {isToday && !isSel && <div style={{ position: "absolute", top: 5, right: 5, width: 4, height: 4, borderRadius: "50%", background: accent }} />}
                              <span style={{ fontSize: 9, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: isSel ? c.btnOnDark : c.textLabel }}>{DAY[d.getDay()]}</span>
                              <span style={{ fontFamily: displayFont, fontSize: 20, fontWeight: 400, color: isSel ? c.btnOnDark : c.text, lineHeight: 1 }}>{d.getDate()}</span>
                              {!isOff && !isFull && (
                                <span style={{ fontSize: 8, color: isSel ? `${c.btnOnDark}bb` : c.textMuted, fontWeight: 500, marginTop: 1 }}>
                                  {dayHours.open?.slice(0,5)}–{dayHours.close?.slice(0,5)}
                                </span>
                              )}
                              {isFull && <span style={{ fontSize: 8, color: isSel ? `${c.btnOnDark}cc` : c.danger, fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase", marginTop: 1 }}>{lang === "nl" ? "vol" : lang === "es" ? "completo" : "full"}</span>}
                              {isClosed && <span style={{ fontSize: 8, color: c.textMuted }}>—</span>}
                              {isSoon && <span style={{ fontSize: 8, color: c.textMuted, fontWeight: 600, marginTop: 1 }}>{lang === "nl" ? "te vroeg" : lang === "es" ? "aún no" : "too soon"}</span>}
                            </div>
                          );
                        })}
                      </div>
                      <button onClick={() => scrollBy(1)} style={{ width: 32, height: 32, borderRadius: "50%", background: c.bgCard, border: `1px solid ${c.border}`, color: c.textSub, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><polyline points="9 18 15 12 9 6" /></svg>
                      </button>
                    </div>
                    {SoonNote(-12)}
                    </>
                  );
                })()}

                {/* Time slots — grouped by period */}
                {(() => {
                  // Wait for bookedSlots to load before showing slots, otherwise a fast
                  // user can tap a slot that's about to be greyed out and get a 409 later.
                  if (slotsLoading) return (
                    <div style={{ textAlign: "center", padding: "40px 20px", color: c.textLabel }}>
                      <div style={{ width: 28, height: 28, margin: "0 auto 12px", border: `2px solid ${c.border}`, borderTopColor: accent, borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
                      <div style={{ fontSize: 12 }}>{lang === "nl" ? "Beschikbaarheid laden..." : lang === "es" ? "Cargando disponibilidad..." : "Loading availability..."}</div>
                    </div>
                  );
                  const availableTimes = getAvailableTimes(date);
                  const totalSlots = availableTimes.length;
                  const bookedCount = availableTimes.filter(tt => isTimeSlotBooked(tt)).length;
                  const freeCount = totalSlots - bookedCount;

                  // Geen enkele tijd = de dag is dicht (gesloten, of vandaag na
                  // de laatste boekbare tijd). Daar komt nooit een plek vrij, dus
                  // geen wachtlijst; die hoort alleen bij een volle dag hieronder.
                  if (totalSlots === 0) return (
                    <div style={{ textAlign: "center", padding: "40px 20px", color: c.textLabel }}>
                      <div style={{ marginBottom: 8, opacity: 0.4 }}><NavIcon name="clock" size={28} color={c.textMuted} /></div>
                      <div style={{ fontSize: 13, marginBottom: 16 }}>{t.noTimesAvailable}</div>
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
                        <FirstAvailableHint />
                      </div>
                    </div>
                  );
                  if (freeCount === 0) return (
                    <div style={{ textAlign: "center", padding: "40px 20px" }}>
                      <div style={{ marginBottom: 10, opacity: 0.4 }}><NavIcon name="calendar" size={28} color={c.textMuted} /></div>
                      <div style={{ fontSize: 14, fontWeight: 500, color: c.text, marginBottom: 6 }}>{lang === "nl" ? "Volgeboekt" : lang === "es" ? "Todo reservado" : "Fully booked"}</div>
                      <div style={{ fontSize: 12, color: c.textLabel, lineHeight: 1.5, marginBottom: 16 }}>
                        {lang === "nl"
                          ? `Alle ${totalSlots} tijdslots op deze dag zijn geboekt.`
                          : lang === "es"
                            ? `Todas las ${totalSlots} horas de este día están reservadas.`
                            : `All ${totalSlots} time slots on this day are booked.`}
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
                        <FirstAvailableHint />
                        {initialSalon.waitlist_enabled !== false && (
                          <button type="button" onClick={() => setWaitlistOpen(true)} style={{ background: "transparent", border: `1px solid ${accent}`, color: accentText, borderRadius: 8, padding: "8px 16px", fontSize: 12, fontWeight: 500, cursor: "pointer" }}>{t.joinWaitlist}</button>
                        )}
                      </div>
                    </div>
                  );
                  // Group into morning / afternoon / evening
                  const morning = availableTimes.filter(tt => { const h = parseInt(tt); return h < 12; });
                  const afternoon = availableTimes.filter(tt => { const h = parseInt(tt); return h >= 12 && h < 17; });
                  const evening = availableTimes.filter(tt => { const h = parseInt(tt); return h >= 17; });
                  const groups = [
                    { label: lang === "nl" ? "Ochtend" : lang === "es" ? "Mañana" : "Morning", icon: "sun", times: morning },
                    { label: lang === "nl" ? "Middag" : lang === "es" ? "Tarde" : "Afternoon", icon: "clock", times: afternoon },
                    { label: lang === "nl" ? "Avond" : lang === "es" ? "Noche" : "Evening", icon: "moon", times: evening },
                  ].filter(g => g.times.some(tt => !isTimeSlotBooked(tt)));

                  return (
                    <div style={{ marginBottom: 20 }}>
                      {groups.map(group => (
                        <div key={group.label} style={{ marginBottom: 20 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                            <NavIcon name={group.icon} size={14} color={c.textLabel} />
                            <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: c.textLabel }}>{group.label}</span>
                            <span style={{ fontSize: 10, color: accentText }}>({group.times.filter(tt => !isTimeSlotBooked(tt)).length})</span>
                          </div>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                            {group.times.map(tt => {
                              // Don't render any slot until bookedSlots has loaded — otherwise
                              // a fast user could tap a slot that will be greyed-out once the
                              // fetch returns, and the server would then reject with slot_conflict.
                              if (slotsLoading) return null;
                              const booked = isTimeSlotBooked(tt);
                              if (booked) return null; // Hide booked slots entirely
                              const isSel = time === tt;
                              return (
                                <div key={tt} role="button" tabIndex={0} aria-pressed={isSel}
                                  onClick={() => setTime(tt)}
                                  onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setTime(tt); } }}
                                  style={{
                                    padding: "10px 20px", borderRadius: 8, cursor: "pointer", minHeight: 40, display: "inline-flex", alignItems: "center",
                                    background: isSel ? accent : c.bgCard,
                                    border: `1.5px solid ${isSel ? accent : c.border}`, boxShadow: isSel ? selRing(accent, c.bg) : "none",
                                    color: isSel ? c.btnOnDark : c.text,
                                    fontSize: 13, fontWeight: 500, fontVariantNumeric: "tabular-nums",
                                    transition: "all 0.15s",
                                  }}
                                >{fmtTime(tt)}</div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}

              </>}

              {/* Step 3 — Details */}
              {step === 3 && <>
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
                  <button onClick={goBack} style={{ width: 36, height: 36, borderRadius: 8, border: `1px solid ${c.inputBorder}`, background: "transparent", color: c.textSub, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
                  </button>
                  <div>
                    <div style={{ fontFamily: displayFont, fontSize: 26, fontWeight: 300, color: c.text, lineHeight: 1.2 }}>{t.yourDetails}</div>
                    <div style={{ fontSize: 12, color: c.textLabel, marginTop: 2 }}>{t.yourDetailsSub}</div>
                  </div>
                </div>
                {renderDetailsForm()}
                
                {/* No-show warning */}
                {clientNoShows > 0 && (
                  <div style={{ background: "rgba(248,113,113,0.08)", border: "1px solid rgba(248,113,113,0.2)", borderRadius: 12, padding: "10px 14px", marginBottom: 16, display: "flex", alignItems: "center", gap: 10 }}>
                    <NavIcon name="alerttri" size={16} color="#fb923c" />
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 500, color: "#f87171" }}>{t.noShowWarning}</div>
                      <div style={{ fontSize: 10, color: "rgba(248,113,113,0.6)" }}>{clientNoShows}x {t.noShowCount}</div>
                    </div>
                  </div>
                )}

                <SL>{t.payMethod}</SL>
                {/* Twee keuzes: betalen bij de afspraak, en (als de salon het
                    aanbiedt) vooruitbetalen. "Betaalverzoek na afloop" is op
                    25-09-2026 weggehaald (Faisal: "eigenlijk hetzelfde als pay
                    at appointment"); een betaalverzoek stuurt de salon zelf via
                    "Later / factuur" bij het afronden of vanuit de Kassa. */}
                {/* Vooruitbetalen alleen als de server het aanneemt (prepayOffered). */}
                <div role="radiogroup" aria-label={t.payMethod} style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 20 }}>
                  {[["on-arrival","home",t.payArrival], ...(prepayOffered ? [["prepay","check",t.payPrepay]] : [])].map(([v,icon,label]) => (
                    <div key={v} className={`pay-opt ${payChoice === v ? "sel" : ""}`} role="radio" tabIndex={0} aria-checked={payChoice === v} onClick={() => setForm(f => ({...f, payment: v}))} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setForm(f => ({...f, payment: v})); } }}>
                      <div className={`radio ${payChoice === v ? "on" : ""}`} />
                      <NavIcon name={icon} size={15} color={c.textSub} />
                      <span style={{ fontSize: 13, fontWeight: 500 }}>{label}</span>
                    </div>
                  ))}
                </div>

                {/* Discount Code Input — publieke én persoonlijke codes, zie renderDiscountField() */}
                {renderDiscountField("0 20px")}
                {appliedDiscount && (
                  <div style={{ marginBottom: 20, padding: "12px 16px", background: "rgba(74,222,128,0.08)", border: "1px solid rgba(74,222,128,0.2)", borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <div>
                      <div style={{ fontSize: 12, color: "#4ade80", fontWeight: 500 }}><NavIcon name="tag" size={12} color="#4ade80" /> {t.codeApplied}</div>
                      <div style={{ fontSize: 11, color: c.textSub }}>{appliedDiscount.code}: {appliedDiscount.type === "percent" ? `-${appliedDiscount.amount}%` : `-${fmtPrice(cur, appliedDiscount.amount)}`}</div>
                      {discountNote() && <div style={{ fontSize: 11, color: discountNote().warn ? "#f87171" : c.textSub, marginTop: 4, lineHeight: 1.4 }}>{discountNote().text}</div>}
                    </div>
                    <div onClick={() => setAppliedDiscount(null)} style={{ cursor: "pointer", fontSize: 12, color: c.textLabel }}><NavIcon name="xmark" size={12} color={c.textLabel} /></div>
                  </div>
                )}

                {/* No-show-vergoeding (16-09): het percentage dat de salon rekent
                    bij niet verschijnen, zichtbaar vóór het akkoord met het beleid. */}
                {initialSalon.no_show_fee_pct > 0 && (
                  <div data-no-show-fee style={{ marginBottom: 12, padding: "12px 14px", background: `${c.warning}12`, border: `1px solid ${c.warning}44`, borderRadius: 12, display: "flex", gap: 10, alignItems: "flex-start" }}>
                    <NavIcon name="alerttri" size={14} color={c.warning} />
                    <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.5 }}>
                      {feeWarningText(initialSalon, lang)}
                    </div>
                  </div>
                )}
                {/* Booking Policy */}
                {effectivePolicy && (
                  <div style={{ marginBottom: 20, padding: "16px", background: c.bgCard, border: "1px solid " + c.border, borderRadius: 14 }}>
                    <div style={{ fontSize: 11, color: c.textLabel, marginBottom: 8, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>{t.bookingPolicy}</div>
                    <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.6, marginBottom: 14, whiteSpace: "pre-wrap" }}>{effectivePolicy}</div>
                    {/* De hele regel is het vinkje (05-10-2026): eerst reageerde
                        alleen het hokje en was het niet met het toetsenbord te
                        bedienen — zonder akkoord kan er niet geboekt worden. */}
                    <div id="vl-f-policy" role="checkbox" tabIndex={0} aria-checked={policyAgreed}
                      onClick={() => setPolicyAgreed(v => !v)} onKeyDown={chipKeys(() => setPolicyAgreed(v => !v))}
                      style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", minHeight: 40 }}>
                      <div aria-hidden="true" style={{ width: 22, height: 22, borderRadius: 6, border: `2px solid ${policyAgreed ? accent : detailsTried ? c.danger : c.textMuted}`, background: policyAgreed ? accent : "transparent", display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.2s", flexShrink: 0 }}>
                        {policyAgreed && <NavIcon name="check" size={14} color={c.btnOnDark} />}
                      </div>
                      <span style={{ fontSize: 13, color: policyAgreed ? c.text : c.textSub }}>{t.agreeToPolicy}</span>
                    </div>
                  </div>
                )}

              </>}

              {/* Step 4 — Confirm */}
              {step === 4 && <>
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
                  <button onClick={goBack} style={{ width: 36, height: 36, borderRadius: 8, border: `1px solid ${c.inputBorder}`, background: "transparent", color: c.textSub, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
                  </button>
                  <div>
                    <div style={{ fontFamily: displayFont, fontSize: 26, fontWeight: 300, color: c.text, lineHeight: 1.2 }}>{t.confirmBooking}</div>
                    <div style={{ fontSize: 12, color: c.textLabel, marginTop: 2 }}>{t.confirmSub}</div>
                  </div>
                </div>
                {renderKsRejected()}
                <div className="flow-card" data-confirm-card style={{ padding: "4px 18px", marginBottom: 20 }}>
                  {/* Services list */}
                  <div className="confirm-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 6 }}>
                    <span style={{ fontSize: 11, color: c.textLabel, letterSpacing: "0.04em" }}>{t.treatment} ({selectedServices.length})</span>
                    {selectedServices.map((item, idx) => (
                      <div key={item.service.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div>
                          <span style={{ fontSize: 13, fontWeight: 500 }}>{svcName(item.service)}{item.variant ? ` — ${lang === "nl" ? item.variant.name_nl : lang === "es" ? (item.variant.name_es || item.variant.name_en || item.variant.name_nl) : (item.variant.name_en || item.variant.name_nl)}` : ""}</span>
                          {item.staff && <span style={{ fontSize: 11, color: c.textLabel, marginLeft: 6 }}>({item.staff.name})</span>}
                          {item.extras.length > 0 && <div style={{ fontSize: 10, color: c.textLabel }}>+ {item.extras.map(e => `${lang === "nl" ? e.name_nl : lang === "es" ? (e.name_es || e.name_en || e.name_nl) : (e.name_en || e.name_nl)}${e.per_unit && (e.qty || 1) > 1 ? ` ×${e.qty}` : ""}`).join(", ")}</div>}
                        </div>
                        {/* itemBasePrice: mét de eigen prijs van de gekozen stylist, net als Summary en het totaal. */}
                        <span style={{ fontSize: 12, color: accentText, fontWeight: 500 }}>{fmtPrice(cur, (itemBasePrice(item) + item.extras.reduce((s, e) => s + parseFloat(e.price || 0) * (e.per_unit ? (e.qty || 1) : 1), 0)))}</span>
                      </div>
                    ))}
                  </div>
                  {/* Producten \u2014 los meegenomen bij het boeken. Zonder deze
                      regels telt het totaal niet op voor de klant. */}
                  {chosenProducts().length > 0 && (
                    <div className="confirm-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 6 }}>
                      <span style={{ fontSize: 11, color: c.textLabel, letterSpacing: "0.04em" }}>{t.products || (lang === "nl" ? "Producten" : lang === "es" ? "Productos" : "Products")} ({chosenProducts().reduce((n, x) => n + x.qty, 0)})</span>
                      {chosenProducts().map(({ p, qty }) => (
                        <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                          <span style={{ fontSize: 13, fontWeight: 500, minWidth: 0 }}>{qty > 1 ? `${qty}\u00d7 ` : ""}{prodNameOf(p)}</span>
                          <span style={{ fontSize: 12, color: accentText, fontWeight: 500, flexShrink: 0 }}>{fmtPrice(cur, ((parseFloat(p.price) || 0) * qty))}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {[[t.date, parseDate(date).toLocaleDateString(lang === "nl" ? "nl-NL" : lang === "es" ? "es-ES" : "en-US", { weekday: "long", day: "numeric", month: "long" })],[t.time, time],[t.totalDuration, getDuration() + " " + t.min],[t.name, `${form.firstName} ${form.lastName}`],
                    ...((form.phone || "").trim() ? [[t.phone, form.phone]] : []),
                    ...(form.allergies ? [[t.allergies, form.allergies]] : []),
                    [t.payment, payChoice === "prepay" ? t.payPrepay : t.payArrival]].map(([l,v]) => (
                    <div key={l} className="confirm-row">
                      <span style={{ fontSize: 11, color: c.textLabel, letterSpacing: "0.04em" }}>{l}</span>
                      <span style={{ fontSize: 13, fontWeight: 500 }}>{v}</span>
                    </div>
                  ))}
                  {initialSalon.phone_required && !(form.phone || "").trim() && (
                    <div className="confirm-row">
                      <span style={{ fontSize: 11, color: c.danger, letterSpacing: "0.04em" }}>{t.phone}</span>
                      <span style={{ fontSize: 12, fontWeight: 600, color: c.danger }}>{lang === "nl" ? "Ontbreekt — vul je nummer in" : lang === "es" ? "Falta — introduce tu número" : "Missing — fill in your number"}</span>
                    </div>
                  )}
                  {appliedDiscount && (
                    <div className="confirm-row">
                      <span style={{ fontSize: 11, color: "#4ade80", letterSpacing: "0.04em" }}><NavIcon name="tag" size={11} color="#4ade80" /> {t.discount}</span>
                      <span style={{ fontSize: 12, fontWeight: 500, color: "#4ade80" }}>{appliedDiscount.code} ({appliedDiscount.type === "percent" ? `-${appliedDiscount.amount}%` : `-${fmtPrice(cur, appliedDiscount.amount)}`})</span>
                    </div>
                  )}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 12, paddingBottom: 4 }}>
                    <span style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: accentText }}>{t.total}</span>
                    <div>
                      {discountOn() && <span style={{ fontSize: 14, color: c.textLabel, textDecoration: "line-through", marginRight: 10 }}>{fmtPrice(cur, getOriginalPrice())}</span>}
                      <span style={{ fontFamily: displayFont, fontSize: 22, color: accentText }}>{fmtPrice(cur, getPrice())}</span>
                    </div>
                  </div>
                </div>
              </>}
            </div>
          ) : (
            DoneScreen()
          )}

          </div> {/* close scroll area */}

          {/* Fixed bottom action bar — outside scroll area */}
          {!done && (
            <div style={{ borderTop: `1px solid ${c.border}`, background: c.bg, flexShrink: 0 }}>
            <div style={{ padding: "16px 60px", maxWidth: 700, margin: "0 auto" }}>
              {step === 1 && <>
                {selectedServices.length > 0 && missingVariants.length > 0 && (
                  <div style={{ fontSize: 11, color: c.warning, marginBottom: 10, padding: "8px 12px", background: `${c.warning}14`, border: `1px solid ${c.warning}33`, borderRadius: 10 }}>
                    <NavIcon name="alerttri" size={13} color={c.warning} /> {lang === "nl" ? "Kies een variant voor: " : lang === "es" ? "Elige una variante para: " : "Choose a variant for: "}{missingVariants.map(item => svcName(item.service)).join(", ")}
                  </div>
                )}
                {selectedServices.length > 0 && missingStaff.length > 0 && (
                  <div style={{ fontSize: 11, color: c.warning, marginBottom: 10, padding: "8px 12px", background: `${c.warning}14`, border: `1px solid ${c.warning}33`, borderRadius: 10 }}>
                    <NavIcon name="alerttri" size={13} color={c.warning} /> {lang === "nl" ? "Kies een medewerker voor: " : lang === "es" ? "Elige un estilista para: " : "Choose a stylist for: "}{missingStaff.map(item => svcName(item.service)).join(", ")}
                  </div>
                )}
                <button className="btn-primary" disabled={!canProceedStep1} onClick={() => goToStep(2)} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
                  {selectedServices.length > 0 ? (
                    <>{t.next} · {getDuration()} {t.min} · {fromPrefix}{fmtPrice(cur, getOriginalPrice())}</>
                  ) : (
                    <>{t.noServicesSelected}</>
                  )}
                </button>
              </>}
              {step === 2 && (
                <button className="btn-primary" disabled={!chosenTimeOk} onClick={() => goToStep(3)} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}>
                  {chosenTimeOk ? (
                    <>{t.next} · {parseDate(date).toLocaleDateString(lang === "nl" ? "nl-NL" : lang === "es" ? "es-ES" : "en-US", { weekday: "short", day: "numeric", month: "short" })} {lang === "nl" ? "om" : lang === "es" ? "a las" : "at"} {fmtTime(time)}</>
                  ) : (
                    <>{lang === "nl" ? "Kies een tijdstip" : lang === "es" ? "Elige una hora" : "Pick a time"}</>
                  )}
                </button>
              )}
              {step === 3 && (
                <>
                {detailsTried && invalidReason && <div role="alert" style={{ fontSize: 11, color: c.danger, marginBottom: 8, textAlign: "center" }}>{invalidReason}</div>}
                <button className="btn-primary" aria-disabled={!canConfirm} onClick={detailsNext}>{t.next}</button>
                </>
              )}
              {step === 4 && (
                <>
                  <div style={{ fontSize: 10, color: c.textMuted, marginBottom: 10, lineHeight: 1.5, textAlign: "center" }}>
                    {t.bookingLegalNotice}{" "}
                    <a href="/privacy" target="_blank" rel="noopener" style={{ color: c.textSub, textDecoration: "underline" }}>{lang === "nl" ? "privacybeleid" : lang === "es" ? "política de privacidad" : "privacy policy"}</a>
                    {" "}{t.bookingLegalNoticeAnd}{" "}
                    <a href="/terms" target="_blank" rel="noopener" style={{ color: c.textSub, textDecoration: "underline" }}>{lang === "nl" ? "voorwaarden" : lang === "es" ? "términos" : "terms"}</a>.
                    {" "}{legalRefundText}
                  </div>
                  <button className="btn-primary" onClick={confirmWithPayCheck} disabled={submitting}>{submitting ? (<span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span aria-hidden="true" style={{ width: 12, height: 12, border: "2px solid currentColor", borderTopColor: "transparent", borderRadius: "50%", display: "inline-block", animation: "spin 0.7s linear infinite" }} />{lang === "nl" ? "Boeken…" : lang === "es" ? "Reservando…" : "Booking…"}</span>) : t.confirm}</button>
                </>
              )}
            </div>
            </div>
          )}

          </div> {/* close flex column */}
        </div>
      ) : (
          // NOTE: use natural body scroll on mobile (no 100dvh + nested overflow).
          // iOS Safari only collapses the URL bar when the body scrolls — a 100dvh
          // wrapper with an inner scroll area pins the URL bar and cramps the UI.
          <div style={{ display: "flex", flexDirection: "column", minHeight: "100dvh" }}>
            {/* Mobile header. Met omslagfoto: foto, terugknop, schakelaars, logo
                en naam samen in één strook van ~115px. Eerst was het 140px foto
                plus een naambalk van 77px: een derde van het scherm vóór de
                stap begon (audit 11-11). */}
            {initialSalon.cover_image_url ? (
              <div data-flow-head style={{ position: "relative", overflow: "hidden", padding: "calc(12px + env(safe-area-inset-top, 0px)) 12px 12px", borderBottom: "1px solid " + c.border }}>
                {/* Achtergrond op een eigen binnenlaag: de zoom-transform mag de
                    knoppen niet meeschalen en het gescalede beeld moet binnen
                    het kader blijven. */}
                <div style={{
                  position: "absolute", inset: 0,
                  backgroundImage: `url(${initialSalon.cover_image_url})`,
                  backgroundSize: "cover",
                  backgroundPosition: `${initialSalon.cover_focal_x ?? 50}% ${initialSalon.cover_focal_y ?? 50}%`,
                  transform: `scale(${Number(initialSalon.cover_zoom) || 1})`,
                  transformOrigin: `${initialSalon.cover_focal_x ?? 50}% ${initialSalon.cover_focal_y ?? 50}%`,
                }} />
                {/* Donker naar onderen, zodat de witte naam op elke foto leesbaar is. */}
                <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(0,0,0,0.16) 0%, rgba(0,0,0,0.3) 45%, rgba(0,0,0,0.62) 100%)" }} />
                {/* Top respects the iOS safe area (padding above) so the back
                    button isn't tucked under the status bar/notch in the PWA. */}
                <div style={{ position: "relative", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <button onClick={done ? reset : goBack} aria-label={lang === "nl" ? "Terug" : lang === "es" ? "Atrás" : "Back"} style={{ background: "rgba(0,0,0,0.5)", backdropFilter: "blur(8px)", border: "none", borderRadius: 100, width: 38, height: 38, flexShrink: 0, color: "#fff", fontSize: 16, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", lineHeight: 1 }}>
                    <FlowGlyph name="left" size={16} />
                  </button>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <ThemeToggle lang={lang} />
                    <LangToggle lang={lang} setLang={setLang} />
                  </div>
                </div>
                <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 10, marginTop: 12, paddingLeft: 10 }}>
                  {initialSalon.logo_url && (
                    <img src={thumbOf(initialSalon.logo_url, 240)} onError={thumbFallback(initialSalon.logo_url)} alt="" style={{ width: 34, height: 34, borderRadius: 8, objectFit: "cover", flexShrink: 0, background: c.bg, border: "1px solid rgba(255,255,255,0.6)" }} />
                  )}
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontFamily: displayFont, fontSize: 20, fontWeight: 400, color: "#fff", lineHeight: 1.15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", textShadow: "0 1px 3px rgba(0,0,0,0.45), 0 2px 14px rgba(0,0,0,0.5)" }}>{initialSalon.name}</div>
                    {initialSalon.city && <div style={{ fontSize: 11, color: "rgba(255,255,255,0.88)", letterSpacing: "0.1em", textTransform: "uppercase", marginTop: 3, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", textShadow: "0 1px 3px rgba(0,0,0,0.5)" }}>{initialSalon.city}</div>}
                  </div>
                </div>
              </div>
            ) : (
              <Header
                title={initialSalon.name}
                subtitle={initialSalon.city}
                onBack={done ? reset : goBack}
                right={<div style={{ display: "flex", alignItems: "center", gap: 6 }}><ThemeToggle lang={lang} /><LangToggle lang={lang} setLang={setLang} /></div>}
                accent={accent}
                lang={lang}
              />
            )}

            {/* Mobile Content — natural page scroll, no nested overflow.
                Padding-bottom reserves space for the fixed Volgende pill. */}
            <div style={{ padding: `12px 22px ${!done && selectedServices.length > 0 ? 120 : 24}px` }}>
              {!done ? (
                <div key={step} className="fade-up">
                  {/* Progress bar */}
                  <div style={{ display: "flex", gap: 5, margin: "6px 0 18px" }}>
                    {(hasLocations ? [0,1,2,3,4] : [1,2,3,4]).map(s => <div key={s} style={{ flex:1, height:2, borderRadius:4, background: step >= s ? accent : c.border, transition:"background 0.4s" }} />)}
                  </div>

                  {/* Step 0 — Location selection (only if multiple locations) */}
                  {step === 0 && hasLocations && <>
                {renderKsNotice("flow")}
                    <PTitle sub={t.selectLocationSub}>{t.selectLocation}</PTitle>
                    {(initialSalon.locations || []).map(loc => (
                      <div key={loc.id} className={`service-card ${selectedLocation?.id === loc.id ? "sel" : ""}`} onClick={() => { setSelectedLocation(loc); autoDateRef.current = fmt(getToday()); setDate(autoDateRef.current); setTime(null); }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <div>
                            <div style={{ fontWeight: 500, fontSize: 14 }}>{loc.name}</div>
                            {loc.address && <div style={{ fontSize: 11, color: c.textLabel, marginTop: 3 }}>{loc.address}{loc.city ? `, ${loc.city}` : ""}</div>}
                            {loc.phone && <div style={{ fontSize: 10, color: c.textMuted, marginTop: 2 }}><NavIcon name="phone" size={10} color={c.textMuted} /> {loc.phone}</div>}
                          </div>
                          <div style={{ width: 20, height: 20, borderRadius: "50%", border: `2px solid ${selectedLocation?.id === loc.id ? accent : c.textMuted}`, background: selectedLocation?.id === loc.id ? accent : "transparent", display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.2s" }}>
                            {selectedLocation?.id === loc.id && <NavIcon name="check" size={10} color={c.btnOnDark} />}
                          </div>
                        </div>
                      </div>
                    ))}
                    <button className="btn-primary" disabled={!selectedLocation} onClick={() => setStep(1)} style={{ marginTop: 10 }}>{t.next}</button>
                  </>}

                  {/* Step 1 — Service selection (multi-select) */}
                  {step === 1 && <>
                    {!hasLocations && renderKsNotice("flow")}
                    <PTitle sub={t.selectServiceSub}>{t.selectService}</PTitle>
                    {selectedServices.length === 0 && renderAgainCard("flow")}
                    
                    {/* Category tabs — scrollable with arrows for long lists */}
                    {(() => {
                      const { row1, row1Active, row2, row2Active } = chipRows(categories, categoryGroups, initialSalon.services, activeCategory, lang);
                      if (row1.length === 0) return null;
                      const knop = (id, label) => (
                        <div
                          key={id}
                          onClick={() => setActiveCategory(id)}
                          style={{
                            padding: "7px 14px", borderRadius: 8, cursor: "pointer", flexShrink: 0,
                            background: row1Active === id ? accent : c.inputBg,
                            border: `1px solid ${row1Active === id ? accent : c.inputBorder}`, boxShadow: row1Active === id ? selRing(accent, c.bg) : "none",
                            color: row1Active === id ? c.btnOnDark : c.textSub,
                            fontSize: 11, fontWeight: 500, transition: "all 0.2s"
                          }}
                        >{label}</div>
                      );
                      return (
                        <>
                          <ChipScroller data-flow-cats lang={lang} c={c} size={24} step={180} gap={6} paddingBottom={10} style={{ marginBottom: 6 }}>
                            {knop("all", t.allCategories)}
                            {row1.map(r => knop(r.id, r.label))}
                          </ChipScroller>
                          {renderSubCats(row2, row2Active, setActiveCategory, true)}
                        </>
                      );
                    })()}

                    {/* Selected services counter */}
                    {selectedServices.length > 0 && (
                      <div style={{ background: `${accent}10`, border: `1px solid ${accent}30`, borderRadius: 14, padding: "10px 14px", marginBottom: 14, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span style={{ fontSize: 11, color: accentText, fontWeight: 500 }}>
                          <NavIcon name="check" size={11} color={accentText} /> {selectedServices.length} {selectedServices.length === 1 ? t.serviceSelected : t.servicesSelected}
                        </span>
                        <span style={{ fontSize: 11, color: c.textSub }}>{getDuration()} {t.min}</span>
                      </div>
                    )}

                    {filteredServices.length === 0 && (
                      <div style={{ textAlign: "center", padding: "30px 16px", color: c.textMuted }}>
                        <div style={{ marginBottom: 10 }}><NavIcon name="beauty" size={32} color={accentText} /></div>
                        <div style={{ fontSize: 12 }}>{activeCategory !== "all" ? (lang === "nl" ? "Geen behandelingen in deze categorie" : lang === "es" ? "No hay tratamientos en esta categoría" : "No treatments in this category") : (lang === "nl" ? "Nog geen behandelingen beschikbaar" : lang === "es" ? "Aún no hay tratamientos disponibles" : "No treatments available yet")}</div>
                      </div>
                    )}
                    {filteredServices.map(s => {
                      const isSel = isServiceSelected(s.id);
                      const item = getServiceItem(s.id);
                      const staffForService = getStaffForService(s.id);
                      const staffPickable = staffForService.filter(m => (item?.extras || []).every(e => extraAllowedFor(e, m.id)));
                      return (
                      <div key={s.id} data-svc={s.id}>
                        <div className={`service-card ${isSel ? "sel" : ""}`} role="checkbox" tabIndex={0} aria-checked={isSel} onClick={() => toggleServiceSelection(s)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleServiceSelection(s); } }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                              {/* Checkbox */}
                              <div style={{ width: 20, height: 20, borderRadius: 6, border: `2px solid ${isSel ? accent : c.textMuted}`, background: isSel ? accent : "transparent", display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.2s", flexShrink: 0 }}>
                                {isSel && <NavIcon name="check" size={12} color={c.btnOnDark} />}
                              </div>
                              <div>
                                <div style={{ fontWeight: 500, fontSize: 14 }}>{svcName(s)}</div>
                                <div style={{ fontSize: 11, color: c.textLabel, marginTop: 3 }}>
                                  {svcDuration(s)}
                                  {(s.photos || []).length > 0 && <span style={{ color: accentText, marginLeft: 8 }}>· {s.photos.length} {t.photos.toLowerCase()}</span>}
                                  {(s.variants?.length > 0) && <span style={{ color: accentText, marginLeft: 8 }}>· {s.variants.length} {s.variants.length === 1 ? "variant" : t.variants.toLowerCase()}</span>}
                                </div>
                                {/* Full description — the picker is where the
                                    client decides, so no clamp here (variants
                                    show their full text too). Only the
                                    salon-page list stays clamped as a teaser. */}
                                {svcDesc(s) && <div style={{ fontSize: 11, color: c.textMuted, marginTop: 3, lineHeight: 1.45 }}><Linkify text={svcDesc(s)} color={accentText} /></div>}
                              </div>
                            </div>
                            <div style={{ fontFamily: displayFont, fontSize: 20, color: c.text }}>
                              {s.variants?.length > 0 ? `${t.from} ${fmtPrice(cur, variantFromPrice(s.variants))}` : `${fmtPrice(cur, parseFloat(s.price))}`}
                            </div>
                          </div>
                          {(s.photos || []).length > 0 && (
                            <div className="photo-grid" style={{ marginLeft: 30 }}>
                              {s.photos.map((p, i) => (
                                <span key={p.id || i} className="photo-thumb" style={{ display: "block", overflow: "hidden" }} onClick={e => { e.stopPropagation(); setGallery({ photos: s.photos, idx: i }); }}>
                                  <img src={thumbOf(p.url || p, cropThumbSize(p, 240))} onError={thumbFallback(p.url || p)} loading="lazy" alt="" style={{ width: "100%", height: "100%", display: "block", ...cropImgStyle(p) }} />
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Variants — per selected service */}
                        {isSel && s.variants?.length > 0 && (
                          <div role="radiogroup" aria-label={t.selectVariant} style={{ marginLeft: 30, marginBottom: 10 }}>
                            <SL>{t.selectVariant}</SL>
                            {s.variants.map(v => {
                              const vSel = item?.variant?.id === v.id;
                              const vQty = item?.variantQty || 1;
                              const pickVariant = () => { if (!vSel) updateServiceItem(s.id, { variant: v, variantQty: 1 }); };
                              return (
                              <div key={v.id} className={`service-card ${vSel ? "sel" : ""}`} role="radio" tabIndex={0} aria-checked={vSel} style={{ padding: "12px 14px", marginBottom: 6 }} onClick={pickVariant} onKeyDown={chipKeys(pickVariant)}>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                                  <div>
                                    <div style={{ fontWeight: 500, fontSize: 13 }}>{lang === "nl" ? v.name_nl : lang === "es" ? (v.name_es || v.name_en || v.name_nl) : (v.name_en || v.name_nl)}</div>
                                    {v.description_nl && <div style={{ fontSize: 10, color: c.textLabel, marginTop: 2 }}><Linkify text={lang === "nl" ? v.description_nl : lang === "es" ? (v.description_es || v.description_en || v.description_nl) : (v.description_en || v.description_nl)} color={accentText} /></div>}
                                    <div style={{ fontSize: 10, color: c.textLabel, marginTop: 2 }}>{v.duration} {t.min}</div>
                                  </div>
                                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                    {vSel && v.per_unit && (
                                      <span onClick={ev => ev.stopPropagation()} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                        <button type="button" aria-label="min" onClick={ev => { ev.stopPropagation(); setVariantQty(s.id, vQty - 1); }} style={{ width: 24, height: 24, borderRadius: "50%", border: `1px solid ${accent}66`, background: "transparent", color: accentText, cursor: "pointer", fontSize: 15, lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0 }}>−</button>
                                        <span style={{ minWidth: 16, textAlign: "center", fontWeight: 600, fontSize: 13 }}>{vQty}</span>
                                        <button type="button" aria-label="plus" onClick={ev => { ev.stopPropagation(); setVariantQty(s.id, vQty + 1); }} style={{ width: 24, height: 24, borderRadius: "50%", border: `1px solid ${accent}66`, background: "transparent", color: accentText, cursor: "pointer", fontSize: 15, lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0 }}>+</button>
                                      </span>
                                    )}
                                    <div style={{ fontFamily: displayFont, fontSize: 18, color: c.text }}>{fmtPrice(cur, (parseFloat(v.price) * (v.per_unit && vSel ? vQty : 1)))}</div>
                                  </div>
                                </div>
                              </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Extras — per selected service */}
                        {isSel && s.extras?.length > 0 && (
                          <div style={{ marginLeft: 30, marginBottom: 10 }}>
                            <SL>{t.selectExtras}</SL>
                            {s.extras.filter(e =>
                              item?.staff
                                ? extraAllowedFor(e, item.staff.id)
                                : (staffForService.length === 0 || staffForService.some(m => extraAllowedFor(e, m.id)))
                            ).map(e => {
                              const extraSel = item?.extras?.find(x => x.id === e.id);
                              const qty = extraSel?.qty || 1;
                              return (
                              <div key={e.id} className={`service-card ${extraSel ? "sel" : ""}`} role="checkbox" tabIndex={0} aria-checked={!!extraSel} style={{ padding: "10px 14px", marginBottom: 4 }} onClick={() => toggleExtraForService(s.id, e)} onKeyDown={chipKeys(() => toggleExtraForService(s.id, e))}>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                                  <div style={{ fontWeight: 500, fontSize: 12 }}>
                                    + {lang === "nl" ? e.name_nl : lang === "es" ? (e.name_es || e.name_en || e.name_nl) : (e.name_en || e.name_nl)}
                                    {(parseInt(e.duration) || 0) > 0 && <span style={{ fontSize: 10, color: c.textMuted, fontWeight: 400, marginLeft: 6 }}>+{(parseInt(e.duration) || 0) * (e.per_unit ? qty : 1)} {t.min}</span>}
                                  </div>
                                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                    {extraSel && e.per_unit && (
                                      <span onClick={ev => ev.stopPropagation()} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                        <button type="button" aria-label="min" onClick={ev => { ev.stopPropagation(); setExtraQty(s.id, e.id, qty - 1); }} style={{ width: 24, height: 24, borderRadius: "50%", border: `1px solid ${accent}66`, background: "transparent", color: accentText, cursor: "pointer", fontSize: 15, lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0 }}>−</button>
                                        <span style={{ minWidth: 16, textAlign: "center", fontWeight: 600, fontSize: 13 }}>{qty}</span>
                                        <button type="button" aria-label="plus" onClick={ev => { ev.stopPropagation(); setExtraQty(s.id, e.id, qty + 1); }} style={{ width: 24, height: 24, borderRadius: "50%", border: `1px solid ${accent}66`, background: "transparent", color: accentText, cursor: "pointer", fontSize: 15, lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0 }}>+</button>
                                      </span>
                                    )}
                                    <div style={{ fontFamily: displayFont, fontSize: 16, color: accentText }}>+{fmtPrice(cur, (parseFloat(e.price) * (e.per_unit ? qty : 1)))}</div>
                                  </div>
                                </div>
                              </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Staff selection — per selected service, filtered */}
                        {isSel && staffForService.length > 0 && (
                          <div style={{ marginLeft: 30, marginBottom: 10 }}>
                            <SL>{t.selectStaff}{requireStaffPick && <span style={{ color: c.danger, marginLeft: 4 }}>*</span>}</SL>
                            <div role="radiogroup" aria-label={t.selectStaff} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                              {!requireStaffPick && (
                                <div className={`service-card ${!item?.staff ? "sel" : ""}`} role="radio" tabIndex={0} aria-checked={!item?.staff} style={{ padding: "10px 14px", flex: "0 0 auto", minHeight: 40, display: "flex", flexDirection: "column", justifyContent: "center" }} onClick={() => updateServiceItem(s.id, { staff: null })} onKeyDown={chipKeys(() => updateServiceItem(s.id, { staff: null }))}>
                                  <div style={{ fontSize: 12, fontWeight: 500 }}>{t.anyStaff}</div>
                                </div>
                              )}
                              {staffPickable.map(m => {
                                const anyDiff = staffPickable.some(x => staffPriceFor(x, s.id, item?.variant?.id || null) != null);
                                const chipPrice = anyDiff
                                  ? (staffPriceFor(m, s.id, item?.variant?.id || null)
                                     ?? (item?.variant ? parseFloat(item.variant.price) : (s.variants?.length > 0 ? null : parseFloat(s.price))))
                                  : null;
                                return (
                                <div key={m.id} className={`service-card ${item?.staff?.id === m.id ? "sel" : ""}`} role="radio" tabIndex={0} aria-checked={item?.staff?.id === m.id} style={{ padding: "10px 14px", flex: "0 0 auto", minHeight: 40, display: "flex", flexDirection: "column", justifyContent: "center" }} onClick={() => updateServiceItem(s.id, { staff: m })} onKeyDown={chipKeys(() => updateServiceItem(s.id, { staff: m }))}>
                                  <div style={{ fontSize: 12, fontWeight: 500 }}>{m.name}</div>
                                  {m.role && <div style={{ fontSize: 11, color: c.textLabel }}>{m.role}</div>}
                                  {/* Beoordeling per teamlid (02-12-2026), zelfde regel als op desktop. */}
                                  {renderStaffRating(m.id, { size: 10, fontSize: 10.5, reserve: staffPickable.some(x => staffHasRatingLine(x.id)) })}
                                  {chipPrice != null && Number.isFinite(chipPrice) && (
                                    <div style={{ fontSize: 10, color: c.textSub, fontWeight: 600, marginTop: 2 }}>{fmtPrice(cur, chipPrice)}</div>
                                  )}
                                  {/* Klantenstop per medewerker (26-11-2026): alleen een label. */}
                                  {renderKsStaffModeLabel(m)}
                                </div>
                                );
                              })}
                            </div>
                            {staffPickable.length === 0 && (item?.extras || []).length > 0 && (
                              <div style={{ fontSize: 11, color: c.danger, marginTop: 6 }}>
                                {lang === "nl" ? "Deze combinatie van extra's kan niet door één medewerker worden uitgevoerd — pas je extra's aan." : lang === "es" ? "Esta combinación de extras no la puede realizar una sola persona — ajusta tus extras." : "This combination of extras can't be done by one team member — please adjust your extras."}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      );
                    })}
                    {/* Retail products (Professional salons) — mobile picker. */}
                    {(initialSalon.products || []).length > 0 && (
                      <div style={{ marginTop: 16 }}>
                        <SL>{lang === "nl" ? "Producten toevoegen" : lang === "es" ? "Añadir productos" : "Add products"}</SL>
                        {(initialSalon.products || []).map(p => {
                          const qty = productSel[p.id] || 0;
                          return (
                            <div key={p.id} onClick={() => setProductSel(s => ({ ...s, [p.id]: qty > 0 ? 0 : 1 }))}
                              className={`service-card ${qty > 0 ? "sel" : ""}`} style={{ padding: "10px 14px", marginBottom: 6, display: "flex", alignItems: "center", gap: 10 }}>
                              {p.photo_url
                                ? <img src={thumbOf(p.photo_url, 240)} onError={thumbFallback(p.photo_url)} alt="" loading="lazy" style={{ width: 36, height: 36, borderRadius: 9, objectFit: "cover", flexShrink: 0 }} />
                                : <div style={{ width: 36, height: 36, borderRadius: 9, background: c.inputBg, border: `1px solid ${c.border}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><NavIcon name="bag" size={16} color={c.textMuted} /></div>}
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontWeight: 500, fontSize: 12 }}>{prodNameOf(p)}</div>
                                {(lang === "nl" ? p.description_nl : lang === "es" ? (p.description_es || p.description_en || p.description_nl) : (p.description_en || p.description_nl)) && (
                                  <div style={{ fontSize: 10, color: c.textMuted, marginTop: 2, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", lineHeight: 1.4 }}>
                                    <Linkify text={lang === "nl" ? p.description_nl : lang === "es" ? (p.description_es || p.description_en || p.description_nl) : (p.description_en || p.description_nl)} color={accentText} />
                                  </div>
                                )}
                              </div>
                              {qty > 0 && (
                                <span onClick={ev => ev.stopPropagation()} style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                                  <button type="button" aria-label="min" onClick={ev => { ev.stopPropagation(); setProductSel(s => ({ ...s, [p.id]: Math.max(0, qty - 1) })); }} style={{ width: 24, height: 24, borderRadius: "50%", border: `1px solid ${accent}66`, background: "transparent", color: accentText, cursor: "pointer", fontSize: 15, lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0 }}>−</button>
                                  <span style={{ minWidth: 16, textAlign: "center", fontWeight: 600, fontSize: 13 }}>{qty}</span>
                                  <button type="button" aria-label="plus" onClick={ev => { ev.stopPropagation(); setProductSel(s => ({ ...s, [p.id]: Math.min(20, qty + 1) })); }} style={{ width: 24, height: 24, borderRadius: "50%", border: `1px solid ${accent}66`, background: "transparent", color: accentText, cursor: "pointer", fontSize: 15, lineHeight: 1, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0 }}>+</button>
                                </span>
                              )}
                              <div style={{ fontFamily: displayFont, fontSize: 15, color: accentText, flexShrink: 0 }}>{fmtPrice(cur, (parseFloat(p.price) * (qty || 1)))}</div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <div style={{ marginTop: 14 }}>
                      {selectedServices.length > 0 && missingVariants.length > 0 && (
                        <div style={{ fontSize: 11, color: "#f59e0b", marginBottom: 10, padding: "8px 12px", background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.2)", borderRadius: 10 }}>
                          <NavIcon name="alerttri" size={13} color="#fb923c" /> {lang === "nl" ? "Kies een variant voor: " : lang === "es" ? "Elige una variante para: " : "Choose a variant for: "}{missingVariants.map(item => svcName(item.service)).join(", ")}
                        </div>
                      )}
                      {selectedServices.length > 0 && missingStaff.length > 0 && (
                        <div style={{ fontSize: 11, color: "#f59e0b", marginBottom: 10, padding: "8px 12px", background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.2)", borderRadius: 10 }}>
                          <NavIcon name="alerttri" size={13} color="#fb923c" /> {lang === "nl" ? "Kies een medewerker voor: " : lang === "es" ? "Elige un estilista para: " : "Choose a stylist for: "}{missingStaff.map(item => svcName(item.service)).join(", ")}
                        </div>
                      )}
                      {selectedServices.length === 0 && (
                        <div style={{ fontSize: 11, color: c.textLabel, marginBottom: 10, textAlign: "center" }}>
                          {t.noServicesSelected}
                        </div>
                      )}
                      <button className="btn-primary" disabled={!canProceedStep1} onClick={() => goToStep(2)}>{t.next}</button>
                    </div>
                  </>}

                  {/* Step 2 — Date & Time (mobile) */}
                  {step === 2 && <>
                    <PTitle sub={t.selectDateSub}>{t.selectDate}</PTitle>
                    {NextSlotCard()}
                    <MonthJumpBar months={monthsInWindow} activeKey={activeMonthKey}
                      onPick={key => jumpToMonth(dayStripRef.current, key)} c={c} accent={accent} />
                    <div ref={dayStripRef} onScroll={handleStripScroll} style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 8, marginBottom: 20, WebkitMaskImage: "linear-gradient(to right, black 88%, transparent)", maskImage: "linear-gradient(to right, black 88%, transparent)" }}>
                      {days.map((d, i) => {
                        const ds = fmt(d); 
                        const isSel = date === ds;
                        const dayHours = getEffectiveHours(ds);
                        const staffWindow = getStaffTimeWindow(ds);
                        // Een dag zonder één boekbaar slot telt ook als dicht (zie desktop).
                        const isSoon = dayAvailability[ds] === "soon";
                        const isClosed = !isSoon && (dayHours.closed || staffWindow?.closed || !isDayInBookingWindow(ds) || dayAvailability[ds] === "closed");
                        const isOff = isClosed || isSoon;
                        // Fully booked → greyed like a closed day, but still tappable so
                        // the customer can select it and join that day's waitlist.
                        const isFull = !isClosed && dayAvailability[ds] === "full";
                        return (
                          <div key={i} className={`day-chip ${isSel ? "sel" : ""}`} data-month={ds.slice(0, 7)} role="button" tabIndex={isOff ? -1 : 0} aria-label={`${DAY[d.getDay()]} ${d.getDate()}${isClosed ? (lang === "nl" ? " gesloten" : lang === "es" ? " cerrado" : " closed") : isSoon ? " " + (lang === "nl" ? "te vroeg om online te boeken" : lang === "es" ? "aún no se puede reservar online" : "too soon to book online") : isFull ? (lang === "nl" ? " volgeboekt" : lang === "es" ? " completo" : " fully booked") : ""}`} aria-disabled={isOff} onClick={() => { if (!isOff) { setDate(ds); setTime(null); } }} onKeyDown={e => { if ((e.key === "Enter" || e.key === " ") && !isOff) { e.preventDefault(); setDate(ds); setTime(null); } }} style={isClosed ? { opacity: 0.35, cursor: "not-allowed" } : isSoon ? { opacity: 0.55, cursor: "not-allowed" } : isFull ? { opacity: 0.5 } : {}}>
                            <span style={{ fontSize: 10, color: isSel ? c.btnOnDark : c.textLabel }}>{DAY[d.getDay()]}</span>
                            <span style={{ fontSize: 15, fontWeight: 600, color: isSel ? c.btnOnDark : c.text, marginTop: 2 }}>{d.getDate()}</span>
                            <span style={{ fontSize: 10, color: isSel ? c.btnOnDark : isFull ? c.danger : c.textMuted, fontWeight: isFull ? 700 : undefined }}>{isClosed ? (lang === "nl" ? "gesloten" : lang === "es" ? "cerrado" : "closed") : isSoon ? (lang === "nl" ? "te vroeg" : lang === "es" ? "aún no" : "too soon") : isFull ? (lang === "nl" ? "vol" : lang === "es" ? "completo" : "full") : MON[d.getMonth()]}</span>
                          </div>
                        );
                      })}
                    </div>
                    {SoonNote(-8)}
                    <SL>{t.selectTime}</SL>
                    {(() => {
                      // Wait for bookedSlots to load before rendering — prevents the brief
                      // window where all slots look available while the fetch is in flight.
                      if (slotsLoading) {
                        return (
                          <div style={{ textAlign: "center", padding: "30px 20px", color: c.textLabel, fontSize: 13, marginBottom: 20 }}>
                            {lang === "nl" ? "Beschikbaarheid laden..." : lang === "es" ? "Cargando disponibilidad..." : "Loading availability..."}
                          </div>
                        );
                      }
                      const availableTimes = getAvailableTimes(date);
                      const anyFree = availableTimes.some(tt => !isTimeSlotBooked(tt));
                      return (availableTimes.length > 0 && anyFree) ? (
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 7, marginBottom: 20 }}>
                          {availableTimes.map(tt => {
                            const booked = isTimeSlotBooked(tt);
                            return (
                              <div key={tt} className={`time-chip ${time === tt ? "sel" : ""}`}
                                role="button" tabIndex={booked ? -1 : 0} aria-pressed={time === tt} aria-disabled={booked}
                                onClick={() => { if (!booked) setTime(tt); }}
                                onKeyDown={chipKeys(() => { if (!booked) setTime(tt); })}
                                style={{ minHeight: 40, display: "flex", alignItems: "center", justifyContent: "center", ...(booked ? { opacity: 0.25, cursor: "not-allowed", textDecoration: "line-through" } : {}) }}
                              >{fmtTime(tt)}</div>
                            );
                          })}
                        </div>
                      ) : (
                        <div style={{ textAlign: "center", padding: "30px 20px", color: c.textLabel, marginBottom: 20 }}>
                          {availableTimes.length > 0
                            ? <div style={{ fontSize: 14, fontWeight: 500, color: c.text, marginBottom: 6 }}>{lang === "nl" ? "Volgeboekt" : lang === "es" ? "Todo reservado" : "Fully booked"}</div>
                            : null}
                          <div style={{ fontSize: 13, marginBottom: 16 }}>
                            {availableTimes.length > 0
                              ? (lang === "nl" ? `Alle ${availableTimes.length} tijden op deze dag zijn geboekt.` : lang === "es" ? `Todas las ${availableTimes.length} horas de este día están reservadas.` : `All ${availableTimes.length} times on this day are booked.`)
                              : t.noTimesAvailable}
                          </div>
                          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
                            <FirstAvailableHint />
                            {/* Wachtlijst alleen op een volle dag; een dag zonder tijden is dicht. */}
                            {availableTimes.length > 0 && initialSalon.waitlist_enabled !== false && (
                              <button type="button" onClick={() => setWaitlistOpen(true)} style={{ background: "transparent", border: `1px solid ${accent}`, color: accentText, borderRadius: 8, padding: "8px 16px", fontSize: 12, fontWeight: 500, cursor: "pointer" }}>{t.joinWaitlist}</button>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                    <button className="btn-primary" disabled={!chosenTimeOk} onClick={() => goToStep(3)}>{t.next}</button>
                  </>}

                  {/* Step 3 — Details (mobile) */}
                  {step === 3 && <>
                    <PTitle sub={t.yourDetailsSub}>{t.yourDetails}</PTitle>
                    {renderDetailsForm()}
                    
                    {/* No-show warning */}
                    {clientNoShows > 0 && (
                      <div style={{ background: "rgba(248,113,113,0.08)", border: "1px solid rgba(248,113,113,0.2)", borderRadius: 12, padding: "10px 14px", marginBottom: 14, display: "flex", alignItems: "center", gap: 10 }}>
                        <NavIcon name="alerttri" size={16} color="#fb923c" />
                        <div>
                          <div style={{ fontSize: 11, fontWeight: 500, color: "#f87171" }}>{t.noShowWarning}</div>
                          <div style={{ fontSize: 10, color: "rgba(248,113,113,0.6)" }}>{clientNoShows}x {t.noShowCount}</div>
                        </div>
                      </div>
                    )}

                    <SL>{t.payMethod}</SL>
                    {/* Zelfde twee keuzes als desktop; "Betaalverzoek na afloop" is weg (25-09-2026). */}
                    <div role="radiogroup" aria-label={t.payMethod} style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 20 }}>
                      {[["on-arrival","home",t.payArrival], ...(prepayOffered ? [["prepay","check",t.payPrepay]] : [])].map(([v,icon,label]) => (
                        <div key={v} className={`pay-opt ${payChoice === v ? "sel" : ""}`} role="radio" tabIndex={0} aria-checked={payChoice === v} onClick={() => setForm(f => ({...f, payment: v}))} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setForm(f => ({...f, payment: v})); } }}>
                          <div className={`radio ${payChoice === v ? "on" : ""}`} />
                          <NavIcon name={icon} size={15} color={c.textSub} />
                          <span style={{ fontSize: 13, fontWeight: 500 }}>{label}</span>
                        </div>
                      ))}
                    </div>

                    {/* Discount Code Input (mobile) — zelfde veld, smallere knop */}
                    {renderDiscountField("0 16px")}
                    {appliedDiscount && (
                      <div style={{ marginBottom: 20, padding: "10px 14px", background: "rgba(74,222,128,0.08)", border: "1px solid rgba(74,222,128,0.2)", borderRadius: 12, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <div>
                          <div style={{ fontSize: 11, color: "#4ade80", fontWeight: 500 }}><NavIcon name="tag" size={12} color="#4ade80" /> {t.codeApplied}</div>
                          <div style={{ fontSize: 10, color: c.textSub }}>{appliedDiscount.code}: {appliedDiscount.type === "percent" ? `-${appliedDiscount.amount}%` : `-${fmtPrice(cur, appliedDiscount.amount)}`}</div>
                          {discountNote() && <div style={{ fontSize: 11, color: discountNote().warn ? "#f87171" : c.textSub, marginTop: 4, lineHeight: 1.4 }}>{discountNote().text}</div>}
                        </div>
                        <div onClick={() => setAppliedDiscount(null)} style={{ cursor: "pointer", fontSize: 12, color: c.textLabel }}><NavIcon name="xmark" size={12} color={c.textLabel} /></div>
                      </div>
                    )}

                    {initialSalon.no_show_fee_pct > 0 && (
                      <div data-no-show-fee style={{ marginBottom: 12, padding: "12px 14px", background: `${c.warning}12`, border: `1px solid ${c.warning}44`, borderRadius: 12, display: "flex", gap: 10, alignItems: "flex-start" }}>
                        <NavIcon name="alerttri" size={14} color={c.warning} />
                        <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.5 }}>
                          {feeWarningText(initialSalon, lang)}
                        </div>
                      </div>
                    )}
                    {/* Booking Policy (mobile) */}
                    {effectivePolicy && (
                      <div style={{ marginBottom: 20, padding: "14px", background: c.bgCard, border: "1px solid " + c.border, borderRadius: 14 }}>
                        <div style={{ fontSize: 10, color: c.textLabel, marginBottom: 8, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>{t.bookingPolicy}</div>
                        <div style={{ fontSize: 11, color: c.textSub, lineHeight: 1.6, marginBottom: 12, whiteSpace: "pre-wrap" }}>{effectivePolicy}</div>
                        {/* Hele regel = het vinkje, ook met toetsenbord (zie desktop). */}
                        <div id="vl-f-policy" role="checkbox" tabIndex={0} aria-checked={policyAgreed}
                          onClick={() => setPolicyAgreed(v => !v)} onKeyDown={chipKeys(() => setPolicyAgreed(v => !v))}
                          style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", minHeight: 40 }}>
                          <div aria-hidden="true" style={{ width: 20, height: 20, borderRadius: 5, border: `2px solid ${policyAgreed ? accent : detailsTried ? c.danger : c.textMuted}`, background: policyAgreed ? accent : "transparent", display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.2s", flexShrink: 0 }}>
                            {policyAgreed && <NavIcon name="check" size={12} color={c.btnOnDark} />}
                          </div>
                          <span style={{ fontSize: 12, color: policyAgreed ? c.text : c.textSub }}>{t.agreeToPolicy}</span>
                        </div>
                      </div>
                    )}

                    {detailsTried && invalidReason && <div role="alert" style={{ fontSize: 11, color: c.danger, marginBottom: 8, textAlign: "center" }}>{invalidReason}</div>}
                    <button className="btn-primary" aria-disabled={!canConfirm} onClick={detailsNext}>{t.next}</button>
                  </>}

                  {/* Step 4 — Confirm (mobile) */}
                  {step === 4 && <>
                    <PTitle sub={t.confirmSub}>{t.confirmBooking}</PTitle>
                    {renderKsRejected()}
                    <div className="flow-card" data-confirm-card style={{ padding: "4px 18px", marginBottom: 20 }}>
                      {/* Services list */}
                      <div className="confirm-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 6 }}>
                        <span style={{ fontSize: 11, color: c.textLabel, letterSpacing: "0.04em" }}>{t.treatment} ({selectedServices.length})</span>
                        {selectedServices.map((item) => (
                          <div key={item.service.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <span style={{ fontSize: 13, fontWeight: 500 }}>{svcName(item.service)}{item.variant ? ` — ${lang === "nl" ? item.variant.name_nl : lang === "es" ? (item.variant.name_es || item.variant.name_en || item.variant.name_nl) : (item.variant.name_en || item.variant.name_nl)}` : ""}</span>
                              {item.staff && <span style={{ fontSize: 11, color: c.textLabel, marginLeft: 6 }}>({item.staff.name})</span>}
                              {item.extras.length > 0 && <div style={{ fontSize: 10, color: c.textLabel }}>+ {item.extras.map(e => `${lang === "nl" ? e.name_nl : lang === "es" ? (e.name_es || e.name_en || e.name_nl) : (e.name_en || e.name_nl)}${e.per_unit && (e.qty || 1) > 1 ? ` ×${e.qty}` : ""}`).join(", ")}</div>}
                            </div>
                            <span style={{ fontSize: 12, color: accentText, fontWeight: 500, flexShrink: 0, marginLeft: 8 }}>{fmtPrice(cur, (itemBasePrice(item) + item.extras.reduce((s, e) => s + parseFloat(e.price || 0) * (e.per_unit ? (e.qty || 1) : 1), 0)))}</span>
                          </div>
                        ))}
                      </div>
                      {/* Producten \u2014 los meegenomen bij het boeken. Zonder deze
                          regels telt het totaal niet op voor de klant. */}
                      {chosenProducts().length > 0 && (
                        <div className="confirm-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 6 }}>
                          <span style={{ fontSize: 11, color: c.textLabel, letterSpacing: "0.04em" }}>{t.products || (lang === "nl" ? "Producten" : lang === "es" ? "Productos" : "Products")} ({chosenProducts().reduce((n, x) => n + x.qty, 0)})</span>
                          {chosenProducts().map(({ p, qty }) => (
                            <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                              <span style={{ fontSize: 13, fontWeight: 500, minWidth: 0 }}>{qty > 1 ? `${qty}\u00d7 ` : ""}{prodNameOf(p)}</span>
                              <span style={{ fontSize: 12, color: accentText, fontWeight: 500, flexShrink: 0 }}>{fmtPrice(cur, ((parseFloat(p.price) || 0) * qty))}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      {[[t.date, parseDate(date).toLocaleDateString(lang === "nl" ? "nl-NL" : lang === "es" ? "es-ES" : "en-US", { weekday: "long", day: "numeric", month: "long" })],[t.time, time],[t.totalDuration, getDuration() + " " + t.min],[t.name, `${form.firstName} ${form.lastName}`],
                        ...((form.phone || "").trim() ? [[t.phone, form.phone]] : []),
                        ...(form.allergies ? [[t.allergies, form.allergies]] : []),
                        [t.payment, payChoice === "prepay" ? t.payPrepay : t.payArrival]].map(([l,v]) => (
                        <div key={l} className="confirm-row">
                          <span style={{ fontSize: 11, color: c.textLabel, letterSpacing: "0.04em" }}>{l}</span>
                          <span style={{ fontSize: 13, fontWeight: 500 }}>{v}</span>
                        </div>
                      ))}
                      {initialSalon.phone_required && !(form.phone || "").trim() && (
                        <div className="confirm-row">
                          <span style={{ fontSize: 11, color: c.danger, letterSpacing: "0.04em" }}>{t.phone}</span>
                          <span style={{ fontSize: 12, fontWeight: 600, color: c.danger }}>{lang === "nl" ? "Ontbreekt — vul je nummer in" : lang === "es" ? "Falta — introduce tu número" : "Missing — fill in your number"}</span>
                        </div>
                      )}
                      {appliedDiscount && (
                        <div className="confirm-row">
                          <span style={{ fontSize: 11, color: "#4ade80", letterSpacing: "0.04em" }}><NavIcon name="tag" size={11} color="#4ade80" /> {t.discount}</span>
                          <span style={{ fontSize: 12, fontWeight: 500, color: "#4ade80" }}>{appliedDiscount.code} ({appliedDiscount.type === "percent" ? `-${appliedDiscount.amount}%` : `-${fmtPrice(cur, appliedDiscount.amount)}`})</span>
                        </div>
                      )}
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 12, paddingBottom: 4 }}>
                        <span style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: accentText }}>{t.total}</span>
                        <div>
                          {discountOn() && <span style={{ fontSize: 14, color: c.textLabel, textDecoration: "line-through", marginRight: 8 }}>{fmtPrice(cur, getOriginalPrice())}</span>}
                          <span style={{ fontFamily: displayFont, fontSize: 22, color: accentText }}>{fmtPrice(cur, getPrice())}</span>
                        </div>
                      </div>
                    </div>
                    <div style={{ fontSize: 10, color: c.textMuted, marginBottom: 10, lineHeight: 1.5, textAlign: "center" }}>
                      {t.bookingLegalNotice}{" "}
                      <a href="/privacy" target="_blank" rel="noopener" style={{ color: c.textSub, textDecoration: "underline" }}>{lang === "nl" ? "privacybeleid" : lang === "es" ? "política de privacidad" : "privacy policy"}</a>
                      {" "}{t.bookingLegalNoticeAnd}{" "}
                      <a href="/terms" target="_blank" rel="noopener" style={{ color: c.textSub, textDecoration: "underline" }}>{lang === "nl" ? "voorwaarden" : lang === "es" ? "términos" : "terms"}</a>.
                      {" "}{legalRefundText}
                    </div>
                    <button className="btn-primary" onClick={confirmWithPayCheck} disabled={submitting}>{submitting ? (<span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span aria-hidden="true" style={{ width: 12, height: 12, border: "2px solid currentColor", borderTopColor: "transparent", borderRadius: "50%", display: "inline-block", animation: "spin 0.7s linear infinite" }} />{lang === "nl" ? "Boeken…" : lang === "es" ? "Reservando…" : "Booking…"}</span>) : t.confirm}</button>
                  </>}

                  {/* Reviews on mobile step 1 */}
                  {step === 1 && initialSalon.reviews?.length > 0 && (
                    <div style={{ marginTop: 24, paddingTop: 20, borderTop: "1px solid " + c.border }}>
                      <SL>{t.reviews} ({initialSalon.reviews.length}) · {fmtRating(avgRating)} <span style={{ color: accentText }}><FlowGlyph name="star" size={11} /></span></SL>
                      {initialSalon.reviews.slice(0, 3).map(r => (
                        <div key={r.id} style={{ marginBottom: 12, paddingBottom: 12, borderBottom: "1px solid " + c.border }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 3 }}>
                            <span style={{ fontWeight: 500, fontSize: 12, fontStyle: r.anonymous ? "italic" : "normal" }}>{r.anonymous ? t.anonymousClient : (r.client_name?.split(" ")[0] || t.client)}</span>
                            <StarRow rating={r.rating} size={12} />
                          </div>
                          {r.comment && <div style={{ fontSize: 11, color: c.textSub, lineHeight: 1.5 }}>{r.comment}</div>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                /* Done screen mobile */
                DoneScreen()
              )}
            </div>

            {/* Mobile bottom bar with action button */}
            {!done && selectedServices.length > 0 && (
              <div style={{ 
                position: "fixed", bottom: 0, left: 0, right: 0, 
                background: c.bg, 
                borderTop: "1px solid " + c.border, padding: "12px 22px",
                paddingBottom: "max(12px, env(safe-area-inset-bottom))",
                display: "flex", justifyContent: "space-between", alignItems: "center", zIndex: 100,
                gap: 12
              }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 11, color: c.textSub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {selectedServices.length === 1 ? svcName(selectedServices[0].service) : `${selectedServices.length} ${t.servicesSelected}`}
                    {/* Geen verouderde tijd tonen die stap 2 niet meer aanbiedt. */}
                    {chosenTimeOk && ` · ${fmtTime(time)}`}
                  </div>
                  <div style={{ fontFamily: displayFont, fontSize: 20, color: accentText }}>{fromPrefix}{fmtPrice(cur, getPrice())}</div>
                </div>
                {step === 1 && (
                  <button className="btn-primary" style={{ width: "auto", padding: "12px 24px", fontSize: 11, flexShrink: 0 }}
                    disabled={!canProceedStep1} onClick={() => goToStep(2)}>{t.next}</button>
                )}
                {step === 2 && (
                  <button className="btn-primary" style={{ width: "auto", padding: "12px 24px", fontSize: 11, flexShrink: 0 }}
                    disabled={!chosenTimeOk} onClick={() => goToStep(3)}>{t.next}</button>
                )}
                {step === 3 && (
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
                    <button className="btn-primary" style={{ width: "auto", padding: "12px 24px", fontSize: 11, flexShrink: 0 }}
                      aria-disabled={!canConfirm} onClick={detailsNext}>{t.next}</button>
                  </div>
                )}
                {step === 4 && (
                  <button className="btn-primary" style={{ width: "auto", padding: "12px 24px", fontSize: 11, flexShrink: 0 }}
                    disabled={submitting} onClick={confirmWithPayCheck}>{submitting ? (<span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span aria-hidden="true" style={{ width: 12, height: 12, border: "2px solid currentColor", borderTopColor: "transparent", borderRadius: "50%", display: "inline-block", animation: "spin 0.7s linear infinite" }} />{lang === "nl" ? "Boeken…" : lang === "es" ? "Reservando…" : "Booking…"}</span>) : t.confirm}</button>
                )}
              </div>
            )}
          </div>
        )}


                {/* Review mode overlay (from follow-up email link); scrolt zelf, zie het profiel-venster. */}
        {showReviewForm && (
          <div style={{ position: "fixed", inset: 0, background: c.overlay, backdropFilter: "blur(12px)", zIndex: 250, display: "flex", flexDirection: "column", overflowY: "auto", overscrollBehavior: "contain", padding: 24 }} onClick={() => setShowReviewForm(false)}>
            <div style={{ background: c.bg, border: "1px solid " + c.border, borderRadius: 24, padding: 28, maxWidth: 420, width: "100%", margin: "auto", flexShrink: 0 }} onClick={e => e.stopPropagation()}>
              <div style={{ textAlign: "center", marginBottom: 20 }}>
                <div style={{ marginBottom: 12, opacity: 0.5 }}><NavIcon name="star2" size={34} color={c.textMuted} /></div>
                <div style={{ fontFamily: displayFont, fontSize: 24, fontWeight: 300 }}>
                  {t.howWasAppt}
                </div>
                <div style={{ fontSize: 12, color: c.textSub, marginTop: 4 }}>{initialSalon.name}</div>
              </div>
              <ReviewForm token={reviewToken} lang={lang} t={t} accent={accent} salonSlug={initialSalon.id} />
              <button className="btn-ghost" style={{ width: "100%", marginTop: 12 }} onClick={() => setShowReviewForm(false)}>
                {t.close}
              </button>
            </div>
          </div>
        )}

        {/* Gallery overlay — dezelfde lightbox als op het profiel: sluitknop,
            Escape en pijltjestoetsen (hier kreeg de overlay nooit focus, dus
            deed Escape niets en was er geen zichtbare uitweg). */}
        {gallery && <GalleryLightbox gallery={gallery} setGallery={setGallery} accent={accent} lang={lang} t={t} />}

        {/* Error toast */}
        {errorToast && (
          <div style={{
            position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)",
            background: "#991b1b", color: "#fef2f2", padding: "12px 24px", borderRadius: 14,
            fontSize: 12, fontWeight: 500, fontFamily: "var(--body-font, 'Jost', sans-serif)",
            boxShadow: "0 8px 24px rgba(0,0,0,0.4)", zIndex: 9999,
            animation: "fadeUp 0.3s ease", maxWidth: "90vw", textAlign: "center"
          }}>
            {errorToast}
          </div>
        )}

        {/* Waitlist modal — rendered at ClientApp root so it's available from
            both profile and booking modes. Portalled to body to sit above the
            floating pill and any sticky headers. */}
        {waitlistOpen && createPortal(
          // Via de portal hangt dit aan <body>, buiten de container met de
          // paginafont: font en tekstkleur dus hier zelf zetten (anders Times).
          <div onClick={() => !waitlistSubmitting && setWaitlistOpen(false)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", backdropFilter: "blur(6px)", zIndex: 340, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, fontFamily: "var(--body-font, 'Jost', sans-serif)", color: c.text }}>
            <div onClick={e => e.stopPropagation()} style={{ background: c.bg, border: "1px solid " + c.border, borderRadius: 20, padding: 24, maxWidth: 400, width: "100%", maxHeight: "90vh", overflow: "auto" }}>
              {waitlistDone ? (
                <div style={{ textAlign: "center" }}>
                  <div style={{ width: 56, height: 56, margin: "0 auto 16px", borderRadius: "50%", background: `${accent}18`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <NavIcon name="check" size={26} color={accentText} />
                  </div>
                  <div style={{ fontFamily: displayFont, fontSize: 22, fontWeight: 300, marginBottom: 8 }}>{T[lang].waitlistJoined}</div>
                  <div style={{ fontSize: 13, color: c.textLabel, marginBottom: 20 }}>{T[lang].waitlistJoinedSub}</div>
                  <button className="btn-primary" style={{ width: "100%" }} onClick={() => setWaitlistOpen(false)}>{T[lang].close}</button>
                </div>
              ) : (
                <>
                  <div style={{ fontFamily: displayFont, fontSize: 22, fontWeight: 300, marginBottom: 6 }}>{T[lang].waitlistTitle}</div>
                  <div style={{ fontSize: 12, color: c.textLabel, marginBottom: 14, lineHeight: 1.5 }}>
                    {T[lang].waitlistSub}
                  </div>
                  {/* Pick one or more specific days to be notified about. Seeded with
                      the day they were on; other fully-booked days are offered too. */}
                  {(() => {
                    // Dichte dagen nooit: zelfde toets als het zaad hierboven
                    // (waitlistDayOk), anders stond er een onzichtbare dag aangevinkt.
                    const wlCandidates = Array.from(new Set([
                      ...(date ? [date] : []),
                      ...days.filter(d => dayAvailability[fmt(d)] === "full").map(fmt),
                    ])).filter(waitlistDayOk).sort();
                    return (
                      <div style={{ marginBottom: 16 }}>
                        <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: c.textLabel, marginBottom: 8 }}>
                          {lang === "nl" ? "Voor welke dag(en)?" : lang === "es" ? "¿Qué día(s)?" : "Which day(s)?"}
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {wlCandidates.map(ds => {
                            const on = waitlistDates.includes(ds);
                            const dd = parseDate(ds);
                            return (
                              <button key={ds} type="button" onClick={() => toggleWaitlistDate(ds)}
                                style={{
                                  display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 12px", borderRadius: 8,
                                  border: `1.5px solid ${on ? accent : c.inputBorder}`,
                                  background: on ? `${accent}18` : "transparent",
                                  color: on ? accentText : c.textSub, fontSize: 12, fontWeight: on ? 600 : 500, cursor: "pointer",
                                  transition: "all 0.15s", fontFamily: "var(--body-font, 'Jost', sans-serif)",
                                }}>
                                {on && <NavIcon name="check" size={11} color={accentText} />}
                                <span>{capFirst(dd.toLocaleDateString(lang === "nl" ? "nl-NL" : lang === "es" ? "es-ES" : "en-US", { weekday: "short", day: "numeric", month: "short" }))}</span>
                              </button>
                            );
                          })}
                        </div>
                        <div style={{ fontSize: 10.5, color: c.textMuted, marginTop: 8, lineHeight: 1.4 }}>
                          {lang === "nl"
                            ? `We appen of mailen je zodra er een plek vrijkomt op ${waitlistDates.length === 1 ? "deze dag" : `een van deze ${waitlistDates.length} dagen`}.`
                            : lang === "es"
                              ? `Te avisamos por WhatsApp o por correo en cuanto se libere un hueco ${waitlistDates.length === 1 ? "este día" : `en uno de estos ${waitlistDates.length} días`}.`
                              : `We'll message you as soon as a spot opens on ${waitlistDates.length === 1 ? "this day" : `one of these ${waitlistDates.length} days`}.`}
                        </div>
                      </div>
                    );
                  })()}
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      <input className="input-field" aria-label={T[lang].firstName} type="text" name="given-name" autoComplete="given-name" placeholder={T[lang].firstName} value={form.firstName} onChange={e => setForm(f => ({...f, firstName: e.target.value}))} />
                      <input className="input-field" aria-label={T[lang].lastName} type="text" name="family-name" autoComplete="family-name" placeholder={T[lang].lastName} value={form.lastName} onChange={e => setForm(f => ({...f, lastName: e.target.value}))} />
                    </div>
                    <input className="input-field" aria-label={T[lang].email} placeholder={T[lang].email} type="email" name="email" autoComplete="email" inputMode="email" autoCapitalize="none" value={form.email} onChange={e => setForm(f => ({...f, email: e.target.value}))} />
                    <EmailTypoHint value={form.email} onFix={v => setForm(f => ({ ...f, email: v }))} lang={lang} c={c} accent={accent} style={{ margin: "-4px 0 0" }} />
                    {/* Phone follows the salon's phone_required setting, exactly
                        like the booking form — it made no sense for the same
                        setting to be enforced at booking but ignored here.
                        Te kort = minder dan 6 cijfers (zelfde regel als
                        waitlist-notify): vooraf een zachte rode rand, na een
                        mislukte poging (waitlistError gezet) een duidelijke. */}
                    {(() => {
                      const wlPhoneShort = !!initialSalon.phone_required && (form.phone || "").replace(/[^0-9]/g, "").length < 6;
                      const wlPhoneLabel = `${T[lang].phone}${initialSalon.phone_required ? ` (${T[lang].required})` : ` (${T[lang].optional})`}`;
                      return (
                        <input className="input-field" aria-label={wlPhoneLabel} aria-invalid={wlPhoneShort && !!waitlistError} type="tel" name="tel" autoComplete="tel" inputMode="tel" placeholder={wlPhoneLabel} value={form.phone} onChange={e => setForm(f => ({...f, phone: e.target.value}))}
                          style={wlPhoneShort ? { borderColor: waitlistError ? "rgba(248,113,113,0.9)" : "rgba(248,113,113,0.3)" } : {}} />
                      );
                    })()}
                    <textarea className="input-field" aria-label={T[lang].waitlistNotesPh} placeholder={T[lang].waitlistNotesPh} value={waitlistNotes} onChange={e => setWaitlistNotes(e.target.value)} rows={2} style={{ resize: "none" }} />
                  </div>
                  {waitlistError && (
                    <div style={{ fontSize: 11, color: c.danger, marginTop: 8 }}>{waitlistError}</div>
                  )}
                  <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
                    <button className="btn-ghost" style={{ flex: 1 }} disabled={waitlistSubmitting} onClick={() => setWaitlistOpen(false)}>{T[lang].cancel}</button>
                    <button className="btn-primary" style={{ flex: 1 }} disabled={waitlistSubmitting || waitlistDates.length === 0} onClick={submitWaitlist}>{waitlistSubmitting ? "..." : T[lang].joinWaitlist}</button>
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body
        )}
      </div>
    </Layout>
  );
}

// Pijlen, "extern"-icoon en ster als inline SVG (05-10-2026): de pijl- en
// stertekens als tekst werden op iOS soms emoji of vielen uit de paginafont.
// currentColor, dus de kleur komt van de omringende tekst.
function FlowGlyph({ name, size = 12 }) {
  const p = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", focusable: "false", style: { display: "inline-block", verticalAlign: "-0.12em", flexShrink: 0 } };
  if (name === "external") return <svg {...p}><line x1="7" y1="17" x2="17" y2="7" /><polyline points="8 7 17 7 17 16" /></svg>;
  if (name === "down") return <svg {...p}><line x1="12" y1="5" x2="12" y2="19" /><polyline points="19 12 12 19 5 12" /></svg>;
  if (name === "left") return <svg {...p}><line x1="19" y1="12" x2="5" y2="12" /><polyline points="12 19 5 12 12 5" /></svg>;
  if (name === "star") return <svg {...p} fill="currentColor" stroke="none"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" /></svg>;
  return <svg {...p}><line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" /></svg>;
}

// Foto-overlay (lightbox) — één opbouw voor het salonprofiel én de
// boekingsflow. Bladeren met wrap-around, gedeeld door de pijlknoppen en de
// pijltjestoetsen. De overlay krijgt focus bij openen (tabIndex + ref-focus),
// anders komt er nooit een keydown aan (Escape deed in de boekingsflow niets).
function GalleryLightbox({ gallery, setGallery, accent, lang, t }) {
  const stap = (richting) => setGallery(g => {
    if (!g || g.photos.length < 2) return g;
    return { ...g, idx: (g.idx + richting + g.photos.length) % g.photos.length };
  });
  const pijlStijl = (kant) => ({
    position: "absolute", [kant]: 14, top: "50%", transform: "translateY(-50%)",
    background: "rgba(0,0,0,0.5)", border: "none", color: "#fff",
    width: 44, height: 44, borderRadius: "50%", fontSize: 26, lineHeight: 1,
    cursor: "pointer", zIndex: 10, display: "flex", alignItems: "center", justifyContent: "center",
  });
  const chevron = (points) => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><polyline points={points} /></svg>;
  return (
    <div className="gallery-overlay" tabIndex={-1} style={{ outline: "none" }}
      ref={el => { if (el && !el.contains(document.activeElement)) el.focus(); }}
      onClick={() => setGallery(null)}
      onKeyDown={e => {
        if (e.key === "Escape") setGallery(null);
        else if (e.key === "ArrowLeft") { e.preventDefault(); stap(-1); }
        else if (e.key === "ArrowRight") { e.preventDefault(); stap(1); }
      }}>
      {/* Onder de iOS-statusbalk uit blijven: tikken in die zone gaan
          naar het systeem (scroll-naar-boven), niet naar de pagina —
          daarom safe-area-inset erbij op de sluitknop. */}
      <button onClick={() => setGallery(null)} aria-label={t.close} style={{ position: "absolute", top: "calc(env(safe-area-inset-top, 0px) + 18px)", right: 18, background: "rgba(0,0,0,0.55)", border: "none", color: "#fff", width: 44, height: 44, borderRadius: "50%", fontSize: 22, cursor: "pointer", zIndex: 10, display: "flex", alignItems: "center", justifyContent: "center" }}><NavIcon name="xmark" size={20} color="currentColor" /></button>
      {gallery.photos.length > 1 && (
        <>
          <button onClick={e => { e.stopPropagation(); stap(-1); }} aria-label={lang === "nl" ? "Vorige foto" : lang === "es" ? "Foto anterior" : "Previous photo"} style={pijlStijl("left")}>{chevron("15 18 9 12 15 6")}</button>
          <button onClick={e => { e.stopPropagation(); stap(1); }} aria-label={lang === "nl" ? "Volgende foto" : lang === "es" ? "Foto siguiente" : "Next photo"} style={pijlStijl("right")}>{chevron("9 18 15 12 9 6")}</button>
        </>
      )}
      {/* Bijgesneden door de salon (05-12-2026): ook groot de uitsnede, als
          vierkant. Nooit bijgesneden: de hele foto, zoals altijd. */}
      {isCropped(gallery.photos[gallery.idx]) ? (
        <div data-lightbox-crop onClick={e => e.stopPropagation()} style={{ width: "min(100%, 70vh, 640px)", aspectRatio: "1", borderRadius: 16, overflow: "hidden", flexShrink: 0 }}>
          <img src={gallery.photos[gallery.idx].url} alt={t.galleryPhoto} style={{ width: "100%", height: "100%", display: "block", ...cropImgStyle(gallery.photos[gallery.idx]) }} />
        </div>
      ) : (
        <img src={gallery.photos[gallery.idx]?.url || gallery.photos[gallery.idx]} style={{ maxWidth: "100%", maxHeight: "70vh", borderRadius: 16, objectFit: "contain" }} onClick={e => e.stopPropagation()} alt={t.galleryPhoto} />
      )}
      {gallery.photos.length > 1 && (
        <div style={{ color: "#fff", opacity: 0.75, fontSize: 11, marginTop: 10, letterSpacing: "0.08em", fontVariantNumeric: "tabular-nums" }} onClick={e => e.stopPropagation()}>
          {gallery.idx + 1} / {gallery.photos.length}
        </div>
      )}
      {/* Wrap i.p.v. één oneindige rij: bij 15+ foto's liep de strip op
          telefoons de viewport uit zonder scroll. */}
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8, marginTop: 12, maxWidth: "min(92vw, 700px)", maxHeight: 128, overflowY: "auto" }} onClick={e => e.stopPropagation()}>
        {gallery.photos.map((p, i) => (
          <span key={p.id || i} onClick={e => { e.stopPropagation(); setGallery(g => ({...g, idx: i})); }}
            style={{ display: "block", width: 48, height: 48, borderRadius: 8, overflow: "hidden", cursor: "pointer", border: `2px solid ${i === gallery.idx ? accent : "transparent"}`, opacity: i === gallery.idx ? 1 : 0.5 }}>
            <img src={thumbOf(p.url || p, cropThumbSize(p, 240))} onError={thumbFallback(p.url || p)} loading="lazy" alt="" style={{ width: "100%", height: "100%", display: "block", ...cropImgStyle(p) }} />
          </span>
        ))}
      </div>
    </div>
  );
}

// ─── VARIANT & EXTRA ADDERS ─────────────────────────────────

export { ClientApp, ReviewForm };
export default ClientApp;
