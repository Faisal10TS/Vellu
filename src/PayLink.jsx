// Betaallink zonder inloggen (08-12-2026): de pagina achter de knop in de
// betaalmails (payment_failed, renewal_reminder, trial_expired, trial_ending),
// www.vellu.cc/pay/<token>?l=nl. Aanleiding: Get Niq'd Up kon niet inloggen en
// de mail "je betaling is niet gelukt" stuurde haar naar het dashboard.
//
// De pagina vraagt aan de edge function pay-link wat er te betalen is ("check")
// en toont plan en bedrag. Pas na een tik op de knop ("pay") maakt de server een
// Mollie-checkout en gaan we daarheen. Bewust NIET automatisch: virusscanners
// openen links in mails vooraf, en een checkout die niemand afmaakt verloopt en
// geeft weer een mail "je betaling is niet gelukt".
//
// Mollie stuurt terug naar /pay/<id van de link> (een uuid), NIET naar het
// token: Mollie bewaart die URL. Vlak voor het doorsturen zetten we het token in
// sessionStorage van dit tabblad; komt de salon in hetzelfde tabblad terug, dan
// werkt alles zoals met het token (opnieuw proberen na een mislukte betaling).
// Komt ze in een andere browser terug (bijv. vanuit de bank-app), dan kan de
// pagina met het id alleen zeggen hoe het ging; opnieuw proberen gaat dan via
// de knop in de mail.
// Een ongeldige, verlopen of gebruikte link, of een account waar niets meer te
// betalen is, gaat door naar /owner (de server zegt dan alleen "closed").
// Geen login, geen salonnaam of e-mailadres op deze pagina.
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { supabase } from "./supabase.js";
import { useSEO, AT, AT_COLORS, AT_RADIUS, AtelierSkin } from "./shared.jsx";
import { useSiteFonts } from "./appFonts.js";

const OWNER_URL = "/owner?tab=billing";

const TXT = {
  nl: {
    pageTitle: "Betalen | Vellu",
    kicker: "Je Vellu-abonnement",
    payTitle: "Betaal je abonnement",
    autoTitle: "Automatisch betalen aanzetten",
    salon: "Salon", plan: "Plan", interval: "Betaling", amount: "Bedrag", firstCharge: "Eerste afschrijving",
    monthly: "Maandelijks", yearly: "Jaarlijks",
    perMonth: "per maand", perYear: "per jaar",
    payMonthly: (a, p) => `Je betaalt nu ${a} voor een maand ${p}. Daarna schrijven we elke maand automatisch af. Opzeggen kan altijd in je dashboard.`,
    payYearly: (a, p) => `Je betaalt nu ${a} voor een jaar ${p}. Een jaarabonnement verlengt niet vanzelf.`,
    autoText: (d, a, p) => `Je proef loopt gewoon door en er wordt nu niets afgeschreven. Op ${d} schrijven we ${a} af voor ${p}, daarna elke maand. Bedenk je je, zet het dan vóór die dag uit in je dashboard.`,
    idealCent: "Met iDEAL schrijven we €0,01 af om je rekening te bevestigen.",
    chooseMethod: "Hoe wil je betalen?",
    payBtn: "Doorgaan naar betalen",
    card: "Creditcard", ideal: "iDEAL",
    safe: "Je betaalt veilig via Mollie. Inloggen is niet nodig.",
    busy: "Even geduld…",
    loading: "Even geduld…",
    lastFailed: "De betaling is niet gelukt. Je kunt het opnieuw proberen, bijvoorbeeld met een andere kaart.",
    paidTitle: "Dankjewel, je betaling is gelukt",
    paidText: "Je abonnement loopt door. Je factuur komt per mail zodra de betaling verwerkt is.",
    autoOnTitle: "Automatisch betalen staat aan",
    autoOnText: "Je krijgt een bevestiging per mail met de datum en het bedrag van de eerste afschrijving.",
    loginHint: "Inloggen lukt niet? Kies op het inlogscherm “Wachtwoord vergeten?”.",
    processingTitle: "We wachten op je betaling",
    processingText: "Je bank of Mollie heeft de betaling nog niet bevestigd. Bij een bankoverschrijving kan dat een paar werkdagen duren; je krijgt een mail zodra hij binnen is.",
    checkAgain: "Opnieuw controleren",
    openCheckout: "Betaalpagina opnieuw openen",
    toDashboard: "Naar je dashboard",
    limitTitle: "Deze link is te vaak gebruikt",
    limitText: "Log in om te betalen, of antwoord op de mail van Vellu, dan helpen we je verder.",
    errTitle: "Dat lukte niet",
    errText: "De betaalpagina kon niet starten. Probeer het zo nog eens.",
    retry: "Opnieuw proberen",
    failedTitle: "De betaling is niet gelukt",
    failedText: "Er is niets afgeschreven. Tik nog eens op de knop in de mail van Vellu om het opnieuw te proberen, of betaal in je dashboard.",
    help: "Vragen? Antwoord op de mail van Vellu of mail mirahventures@vellu.cc.",
  },
  en: {
    pageTitle: "Pay | Vellu",
    kicker: "Your Vellu subscription",
    payTitle: "Pay your subscription",
    autoTitle: "Turn on automatic payment",
    salon: "Salon", plan: "Plan", interval: "Billing", amount: "Amount", firstCharge: "First charge",
    monthly: "Monthly", yearly: "Yearly",
    perMonth: "per month", perYear: "per year",
    payMonthly: (a, p) => `You pay ${a} now for one month of ${p}. After that we charge automatically every month. You can cancel any time in your dashboard.`,
    payYearly: (a, p) => `You pay ${a} now for one year of ${p}. A yearly subscription does not renew automatically.`,
    autoText: (d, a, p) => `Your trial simply continues and nothing is charged now. On ${d} we charge ${a} for ${p}, then every month. Changed your mind? Turn it off in your dashboard before that day.`,
    idealCent: "With iDEAL we charge €0,01 to confirm your account.",
    chooseMethod: "How would you like to pay?",
    payBtn: "Continue to payment",
    card: "Credit card", ideal: "iDEAL",
    safe: "You pay securely through Mollie. No need to sign in.",
    busy: "One moment…",
    loading: "One moment…",
    lastFailed: "The payment did not go through. You can try again, for example with a different card.",
    paidTitle: "Thank you, your payment went through",
    paidText: "Your subscription continues. Your invoice arrives by email once the payment is processed.",
    autoOnTitle: "Automatic payment is on",
    autoOnText: "You will get a confirmation by email with the date and amount of the first charge.",
    loginHint: "Can't sign in? Choose “Forgot password?” on the sign-in screen.",
    processingTitle: "Waiting for your payment",
    processingText: "Your bank or Mollie has not confirmed the payment yet. A bank transfer can take a few working days; you will get an email once it is in.",
    checkAgain: "Check again",
    openCheckout: "Open the payment page again",
    toDashboard: "Go to your dashboard",
    limitTitle: "This link has been used too often",
    limitText: "Sign in to pay, or reply to the email from Vellu and we will help you.",
    errTitle: "That didn't work",
    errText: "The payment page could not start. Please try again in a moment.",
    retry: "Try again",
    failedTitle: "The payment did not go through",
    failedText: "Nothing was charged. Tap the button in the email from Vellu again to try once more, or pay in your dashboard.",
    help: "Questions? Reply to the email from Vellu or write to mirahventures@vellu.cc.",
  },
  es: {
    pageTitle: "Pagar | Vellu",
    kicker: "Tu suscripción de Vellu",
    payTitle: "Paga tu suscripción",
    autoTitle: "Activar el pago automático",
    salon: "Salón", plan: "Plan", interval: "Pago", amount: "Importe", firstCharge: "Primer cobro",
    monthly: "Mensual", yearly: "Anual",
    perMonth: "al mes", perYear: "al año",
    payMonthly: (a, p) => `Pagas ahora ${a} por un mes de ${p}. Después cobramos automáticamente cada mes. Puedes cancelar cuando quieras en tu panel.`,
    payYearly: (a, p) => `Pagas ahora ${a} por un año de ${p}. Una suscripción anual no se renueva automáticamente.`,
    autoText: (d, a, p) => `Tu prueba sigue igual y ahora no se cobra nada. El ${d} cobramos ${a} por ${p} y después cada mes. ¿Cambias de idea? Desactívalo en tu panel antes de ese día.`,
    idealCent: "Con iDEAL cobramos €0,01 para confirmar tu cuenta.",
    chooseMethod: "¿Cómo quieres pagar?",
    payBtn: "Continuar al pago",
    card: "Tarjeta de crédito", ideal: "iDEAL",
    safe: "Pagas de forma segura a través de Mollie. No necesitas iniciar sesión.",
    busy: "Un momento…",
    loading: "Un momento…",
    lastFailed: "El pago no se completó. Puedes intentarlo de nuevo, por ejemplo con otra tarjeta.",
    paidTitle: "Gracias, tu pago se completó",
    paidText: "Tu suscripción continúa. Recibirás tu factura por correo cuando se procese el pago.",
    autoOnTitle: "El pago automático está activado",
    autoOnText: "Recibirás una confirmación por correo con la fecha y el importe del primer cobro.",
    loginHint: "¿No puedes iniciar sesión? Elige “¿Olvidaste tu contraseña?” en la pantalla de acceso.",
    processingTitle: "Esperando tu pago",
    processingText: "Tu banco o Mollie aún no ha confirmado el pago. Una transferencia bancaria puede tardar unos días hábiles; recibirás un correo cuando llegue.",
    checkAgain: "Comprobar de nuevo",
    openCheckout: "Abrir de nuevo la página de pago",
    toDashboard: "Ir a tu panel",
    limitTitle: "Este enlace se ha usado demasiadas veces",
    limitText: "Inicia sesión para pagar o responde al correo de Vellu y te ayudamos.",
    errTitle: "No funcionó",
    errText: "No se pudo abrir la página de pago. Inténtalo de nuevo en un momento.",
    retry: "Intentar de nuevo",
    failedTitle: "El pago no se completó",
    failedText: "No se cobró nada. Vuelve a pulsar el botón del correo de Vellu para intentarlo de nuevo, o paga en tu panel.",
    help: "¿Preguntas? Responde al correo de Vellu o escribe a mirahventures@vellu.cc.",
  },
};

const LOCALE = { nl: "nl-NL", en: "en-GB", es: "es-ES" };
// Abonnementen zijn altijd in euro; komma zoals de mails ("€35,00").
const eur = (n) => `€${(Number(n) || 0).toFixed(2).replace(".", ",")}`;
const planLabel = (p) => (p === "professional" ? "Vellu Professional" : "Vellu Starter");
const fmtDay = (ymd, lang) => {
  try { return new Date(`${ymd}T12:00:00Z`).toLocaleDateString(LOCALE[lang], { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }); }
  catch { return String(ymd || ""); }
};
// Terugkeer-id van Mollie (pay_links.id) en de plek van het token in dit tabblad.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const storeKey = (rid) => `vellu_pay_${rid}`;
const readStored = (rid) => {
  try { const t = sessionStorage.getItem(storeKey(rid)) || ""; return /^[0-9a-f]{64}$/.test(t) ? t : ""; } catch { return ""; }
};
function langFrom(param) {
  if (["nl", "en", "es"].includes(param)) return param;
  const nav = String((typeof navigator !== "undefined" && navigator.language) || "").toLowerCase();
  return nav.startsWith("nl") ? "nl" : nav.startsWith("es") ? "es" : "en";
}

export default function PayLinkPage() {
  useSiteFonts(); // Vellu-website: DM Sans, Oswald alleen voor titels/prijzen (11-12-2026)
  const { token: param } = useParams();
  const [params] = useSearchParams();
  const lang = langFrom(params.get("l"));
  const p = String(param || "").toLowerCase();
  // /pay/<uuid> = terug van Mollie; anders is het pad het token uit de mail.
  const rid = UUID_RE.test(p) ? p : "";
  const returned = !!rid;
  const [token] = useState(() => (rid ? readStored(rid) : p));
  const T = TXT[lang];
  const c = AT_COLORS;
  const R = AT_RADIUS;
  // view: loading | ready | paid | processing | failed | limit | error
  const [view, setView] = useState("loading");
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [lastFailed, setLastFailed] = useState(false);
  const busyTries = useRef(0);
  useSEO({ title: T.pageTitle, description: T.safe });

  // Persoonlijke link: niet in zoekmachines.
  useEffect(() => {
    const el = document.createElement("meta");
    el.setAttribute("name", "robots");
    el.setAttribute("content", "noindex, nofollow");
    document.head.appendChild(el);
    return () => { el.remove(); };
  }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  const toOwner = () => window.location.replace(OWNER_URL);

  const call = async (body) => {
    const { data, error } = await supabase.functions.invoke("pay-link", { body: { token: token || "", lang, ...body } });
    if (error || !data) throw error || new Error("no data");
    return data;
  };

  const check = useCallback(async (asReturn) => {
    setView("loading");
    try {
      // Terug in een ander tabblad of andere browser: geen token, alleen de stand.
      const d = rid && !token
        ? await call({ action: "status", rid })
        : await call({ action: "check", returned: !!asReturn });
      if (d.state === "paid") { if (rid) { try { sessionStorage.removeItem(storeKey(rid)); } catch { /* niets */ } } setInfo(d); setView("paid"); return; }
      if (d.state === "processing") { setInfo(d); setView("processing"); return; }
      if (d.state === "failed") { setInfo(d); setView("failed"); return; }
      if (d.state === "ready") { setInfo(d); setLastFailed(d.last === "failed"); setView("ready"); return; }
      toOwner();
    } catch {
      setView("error");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, rid, lang]);

  useEffect(() => { check(returned); }, [check, returned]);

  // Terug van Mollie met de Terug-knop: de browser kan de pagina uit zijn
  // geheugen (bfcache) halen, mét de bezig-stand. Knoppen weer vrijgeven.
  useEffect(() => {
    const onShow = (e) => { if (e.persisted) { setBusy(false); busyTries.current = 0; } };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  const pay = async (method) => {
    if (busy) return;
    setBusy(true);
    try {
      const d = await call({ action: "pay", ...(method ? { method } : {}) });
      if (d.state !== "busy") busyTries.current = 0;
      if (d.state === "checkout" && d.checkout_url) {
        // Mollie stuurt terug naar /pay/<return_id>; het token bewaren we in
        // dit tabblad, niet in de URL.
        const back = String(d.return_id || "").toLowerCase();
        if (UUID_RE.test(back)) { try { sessionStorage.setItem(storeKey(back), token); } catch { /* privé-modus: dan alleen de stand */ } }
        // Bezig-stand laten staan: de pagina gaat naar Mollie.
        window.location.assign(d.checkout_url);
        return;
      }
      if (d.state === "busy" && busyTries.current < 3) {
        busyTries.current += 1;
        setTimeout(() => { setBusy(false); pay(method); }, 1500);
        return;
      }
      if (d.state === "paid") { setInfo(d); setView("paid"); setBusy(false); return; }
      // De vorige betaling kan nog lukken: geen tweede, eerst afwachten.
      if (d.state === "processing") { setInfo(d); setView("processing"); setBusy(false); return; }
      if (d.state === "limit") { setView("limit"); setBusy(false); return; }
      if (d.state === "closed") { toOwner(); return; }
      setView("error"); setBusy(false);
    } catch {
      setView("error"); setBusy(false);
    }
  };

  const panel = { background: c.bgCard, border: `1px solid ${AT.PUTTY}`, borderRadius: 16, padding: "clamp(22px, 4vw, 32px)", boxShadow: "0 26px 46px -28px rgba(69,58,43,0.55), 0 2px 4px rgba(69,58,43,0.05)" };
  const h1 = { fontFamily: "var(--app-display-font, 'Cormorant Garamond', serif)", fontSize: "clamp(28px, 5vw, 34px)", fontWeight: 400, lineHeight: 1.12, margin: "0 0 12px" };
  const pText = { fontSize: 14, color: c.textSub, lineHeight: 1.6, margin: "0 0 18px" };
  const kicker = { fontSize: 10, fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: c.textLabel, marginBottom: 8 };
  const primary = { width: "100%", padding: "15px 20px", fontSize: 12, marginBottom: 10 };
  const ghostLink = { display: "inline-block", padding: "12px 22px", fontSize: 11, textDecoration: "none" };
  const row = (label, value, last) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "11px 0", borderBottom: last ? "none" : `1px solid ${AT.PUTTY}` }}>
      <span style={{ fontSize: 12.5, color: c.textMuted }}>{label}</span>
      <span style={{ fontSize: 14, fontWeight: 500, color: c.text, textAlign: "right" }}>{value}</span>
    </div>
  );

  let content;
  if (view === "loading") {
    content = <div data-pay-loading style={{ textAlign: "center", color: c.textMuted, fontSize: 13, padding: "24px 0" }}>{T.loading}</div>;
  } else if (view === "ready" && info) {
    const auto = info.mode === "autopay";
    const pl = planLabel(info.plan);
    const yearly = info.interval === "yearly";
    const methods = Array.isArray(info.methods) ? info.methods.filter((m) => m === "creditcard" || m === "ideal") : [];
    content = (
      <div data-pay-ready data-pay-mode={info.mode}>
        <div style={kicker}>{T.kicker}</div>
        <h1 style={h1}>{auto ? T.autoTitle : T.payTitle}</h1>
        <div style={{ border: `1px solid ${AT.PUTTY}`, borderRadius: R + 4, padding: "2px 16px", margin: "4px 0 18px", background: c.bg }}>
          {info.salon && <div data-pay-salon>{row(T.salon, info.salon)}</div>}
          {row(T.plan, pl)}
          {auto
            ? <>{row(T.amount, `${eur(info.amount)} ${T.perMonth}`)}{row(T.firstCharge, fmtDay(info.first_charge_date, lang), true)}</>
            : <>{row(T.interval, yearly ? T.yearly : T.monthly)}{row(T.amount, eur(info.amount), true)}</>}
        </div>
        <p style={pText}>
          {auto ? T.autoText(fmtDay(info.first_charge_date, lang), eur(info.amount), pl)
            : yearly ? T.payYearly(eur(info.amount), pl) : T.payMonthly(eur(info.amount), pl)}
          {auto && methods.includes("ideal") ? ` ${T.idealCent}` : ""}
        </p>
        {lastFailed && <div data-pay-lastfailed role="alert" style={{ fontSize: 13, color: "#a33", lineHeight: 1.5, margin: "0 0 14px" }}>{T.lastFailed}</div>}
        {auto ? (
          <>
            {methods.length > 1 && <div style={{ ...kicker, marginTop: 4 }}>{T.chooseMethod}</div>}
            {methods.map((m, i) => (
              <button key={m} type="button" data-pay-method={m} className={i === 0 ? "btn-primary" : "btn-ghost"} onClick={() => pay(m)} disabled={busy} style={{ ...primary, opacity: busy ? 0.6 : 1 }}>
                {busy ? T.busy : methods.length > 1 ? (m === "ideal" ? T.ideal : T.card) : `${T.payBtn} (${m === "ideal" ? T.ideal : T.card})`}
              </button>
            ))}
          </>
        ) : (
          <button type="button" data-pay-go className="btn-primary" onClick={() => pay()} disabled={busy} style={{ ...primary, opacity: busy ? 0.6 : 1 }}>
            {busy ? T.busy : T.payBtn}
          </button>
        )}
        <div style={{ fontSize: 12, color: c.textMuted, textAlign: "center", lineHeight: 1.5, marginTop: 4 }}>{T.safe}</div>
      </div>
    );
  } else if (view === "paid") {
    const auto = info?.kind === "autopay";
    content = (
      <div data-pay-paid style={{ textAlign: "center", padding: "4px 0" }}>
        <h1 style={h1}>{auto ? T.autoOnTitle : T.paidTitle}</h1>
        <p style={pText}>{auto ? T.autoOnText : T.paidText}</p>
        <a href={OWNER_URL} className="btn-primary" style={{ ...ghostLink, padding: "13px 24px" }}>{T.toDashboard}</a>
        <div style={{ fontSize: 12, color: c.textMuted, lineHeight: 1.5, marginTop: 16 }}>{T.loginHint}</div>
      </div>
    );
  } else if (view === "processing") {
    content = (
      <div data-pay-processing style={{ textAlign: "center", padding: "4px 0" }}>
        <h1 style={h1}>{T.processingTitle}</h1>
        <p style={pText}>{T.processingText}</p>
        <button type="button" data-pay-recheck className="btn-primary" onClick={() => check(true)} style={primary}>{T.checkAgain}</button>
        {/* Gewone betaling: pay-link geeft dezelfde open checkout terug. Bij
            automatisch betalen hoort er een methode bij, dus eerst de keuze. */}
        {token && <button type="button" data-pay-reopen className="btn-ghost" onClick={() => (info?.kind === "autopay" ? check(false) : pay())} disabled={busy} style={primary}>{busy ? T.busy : T.openCheckout}</button>}
        <a href={OWNER_URL} style={{ fontSize: 12.5, color: c.textSub }}>{T.toDashboard}</a>
      </div>
    );
  } else if (view === "failed") {
    // Alleen zonder token (terug in een andere browser): opnieuw via de mail.
    content = (
      <div data-pay-failed style={{ textAlign: "center", padding: "4px 0" }}>
        <h1 style={h1}>{T.failedTitle}</h1>
        <p style={pText}>{T.failedText}</p>
        <a href={OWNER_URL} className="btn-primary" style={{ ...ghostLink, padding: "13px 24px" }}>{T.toDashboard}</a>
      </div>
    );
  } else if (view === "limit") {
    content = (
      <div data-pay-limit style={{ textAlign: "center", padding: "4px 0" }}>
        <h1 style={h1}>{T.limitTitle}</h1>
        <p style={pText}>{T.limitText}</p>
        <a href={OWNER_URL} className="btn-primary" style={{ ...ghostLink, padding: "13px 24px" }}>{T.toDashboard}</a>
      </div>
    );
  } else {
    content = (
      <div data-pay-error style={{ textAlign: "center", padding: "4px 0" }}>
        <h1 style={h1}>{T.errTitle}</h1>
        <p style={pText}>{T.errText}</p>
        <button type="button" data-pay-retry className="btn-primary" onClick={() => { busyTries.current = 0; check(returned); }} style={primary}>{T.retry}</button>
        <a href={OWNER_URL} style={{ fontSize: 12.5, color: c.textSub }}>{T.toDashboard}</a>
      </div>
    );
  }

  return (
    <div className="atelier" data-pay-page style={{ minHeight: "100dvh", background: c.bg, color: c.text, fontFamily: "var(--body-font, 'Jost', sans-serif)", padding: "clamp(20px, 5vw, 48px) 16px calc(32px + env(safe-area-inset-bottom, 0px))", boxSizing: "border-box" }}>
      <AtelierSkin />
      <div style={{ maxWidth: 480, margin: "0 auto" }}>
        <div style={{ marginBottom: 22 }}>
          <a href="/" style={{ fontFamily: "'Oswald',sans-serif", fontSize: 30, fontWeight: 400, letterSpacing: "0.02em", lineHeight: 1, color: AT.ESPRESSO, textDecoration: "none" }}>vellu</a>
        </div>
        <div style={panel}>{content}</div>
        <div style={{ textAlign: "center", fontSize: 11, color: c.textMuted, marginTop: 18, lineHeight: 1.6 }}>{T.help}</div>
      </div>
    </div>
  );
}
