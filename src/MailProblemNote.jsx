// Op de afspraakkaart: deze klant krijgt geen mail (zie mailProblems.js).
import { NavIcon, dateLocale, fmtTime, getWhatsAppUrl, parseDate } from "./shared.jsx";
import { mailKey } from "./mailProblems.js";
import WaIcon from "./WaIcon.jsx";

const WA_TEXT = {
  nl: (hi, salon, day, time, mail) => `Hoi${hi}! Je afspraak bij ${salon} is op ${day} om ${time}. Onze mail kwam niet aan op ${mail}. Heb je een ander e-mailadres voor ons?`,
  en: (hi, salon, day, time, mail) => `Hi${hi}! Your appointment at ${salon} is on ${day} at ${time}. Our email didn't reach you at ${mail}. Do you have another email address for us?`,
  es: (hi, salon, day, time, mail) => `¡Hola${hi}! Tu cita en ${salon} es el ${day} a las ${time}. Nuestro correo no llegó a ${mail}. ¿Tienes otro correo electrónico?`,
};

// `msgLang`: taal van het WhatsApp-bericht (die van de klant of de salon).
// `done`: al geregeld, dan staat de klant niet meer op het dashboard.
export default function MailProblemNote({ a, lang, msgLang, c, salonName, countryCode, done, onDone, onOpenClient }) {
  const L = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  const first = String(a.client_name || "").trim().split(/\s+/)[0];
  const day = parseDate(a.date).toLocaleDateString(dateLocale(msgLang), { weekday: "long", day: "numeric", month: "long" });
  const text = (WA_TEXT[msgLang] || WA_TEXT.en)(first ? ` ${first}` : "", salonName, day, fmtTime(a._baseTime || a.time), mailKey(a.client_email));
  const button = { width: "auto", fontSize: 10.5, padding: "8px 13px", borderRadius: 8, display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap", textDecoration: "none" };
  return (
    <div data-mail-problem style={{ background: `${c.warning}14`, border: `1px solid ${c.warning}28`, borderRadius: 8, padding: "10px 12px", marginBottom: 8 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
        <span style={{ color: c.warning, display: "inline-flex", marginTop: 1, flexShrink: 0 }}><NavIcon name="mail" size={13} color="currentColor" /></span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: c.text, lineHeight: 1.4 }}>
            {L("Mail komt niet aan bij deze klant", "Emails don't reach this client", "Los correos no le llegan a este cliente")}
          </div>
          <div style={{ fontSize: 11, color: c.textSub, lineHeight: 1.45, marginTop: 2 }}>
            {L("Dus ook geen herinnering voor deze afspraak. Vraag een ander e-mailadres en zet het op het klantprofiel.",
              "So no reminder for this appointment either. Ask for another email address and put it on the client profile.",
              "Tampoco recibirá el recordatorio de esta cita. Pide otro correo y ponlo en la ficha del cliente.")}
          </div>
        </div>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 9 }}>
        {a.client_phone && (
          <a className="btn-ghost" data-mail-problem-wa href={getWhatsAppUrl(a.client_phone, text, countryCode)} target="_blank" rel="noopener noreferrer"
            onClick={onDone}
            style={{ ...button, color: "#25D366", borderColor: "#25D36655" }}><WaIcon size={13} /> WhatsApp</a>
        )}
        <button type="button" className="btn-ghost" data-mail-problem-card onClick={() => onOpenClient(mailKey(a.client_email))} style={button}>
          <NavIcon name="user" size={12} color="currentColor" /> {L("Klantprofiel", "Client profile", "Ficha")}
        </button>
        {!done && (
          <button type="button" className="btn-ghost" data-mail-problem-done onClick={onDone} style={button}
            title={L("Niet meer op het dashboard tonen", "Don't show on the dashboard anymore", "No mostrar más en el panel")}>
            <NavIcon name="check" size={12} color="currentColor" /> {L("Geregeld", "Done", "Listo")}
          </button>
        )}
      </div>
    </div>
  );
}
