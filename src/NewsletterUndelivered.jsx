// Klanten die de laatste nieuwsbrief niet kregen (29-12-2026): hun e-mailadres
// bestaat niet meer, de mailbox zit vol, of Resend houdt het adres tegen. De
// lijst komt uit de RPC newsletter_undelivered (alleen eigen klanten) en staat
// in Instellingen bij Nieuwsbrief. Klopt het adres op de klantkaart weer, dan
// valt de klant er vanzelf uit; hier hoeft de salon niets af te vinken.
import { useEffect, useRef, useState } from "react";
import { supabase } from "./supabase.js";
import { dateLocale, getWhatsAppUrl } from "./shared.jsx";
import { SetButton, useSetUI } from "./settingsUI.jsx";
import { newsletterBack as back, NEWSLETTER_BACK_MS } from "./newsletterBack.js";
import WaIcon from "./WaIcon.jsx";

const STEP = 10, MORE = 50;
const WA_TEXT = {
  nl: (hi, mail, salon) => `Hoi${hi}! Onze nieuwsbrief kwam niet aan op ${mail}. Heb je een ander e-mailadres voor ons? Groetjes, ${salon}`,
  en: (hi, mail, salon) => `Hi${hi}! Our newsletter didn't reach you at ${mail}. Do you have another email address for us? Kind regards, ${salon}`,
  es: (hi, mail, salon) => `¡Hola${hi}! Nuestro boletín no llegó a ${mail}. ¿Tienes otro correo electrónico? Saludos, ${salon}`,
};

// `msgLang`: taal van het WhatsApp-bericht (de salontaal, niet die van het scherm).
// `stamp`: verandert de laatste nieuwsbrief, dan halen we de lijst opnieuw op.
export default function NewsletterUndelivered({ salonName, countryCode, msgLang, stamp, onOpenClient }) {
  const { c, lang } = useSetUI();
  const [rows, setRows] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(STEP);
  const boxRef = useRef(null);
  const L = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  const num = (n) => Number(n || 0).toLocaleString(dateLocale(lang));

  useEffect(() => {
    let off = false;
    const load = async () => {
      const { data, error } = await supabase.rpc("newsletter_undelivered");
      if (off || error || !Array.isArray(data)) return;
      setRows(data); setLoaded(true);
    };
    load();
    const again = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", again);
    return () => { off = true; document.removeEventListener("visibilitychange", again); };
  }, [stamp]);

  // Terug van een klantkaart: de lijst staat weer open op dezelfde plek, zodat de
  // salon ze een voor een kan afwerken. Eén keer, en alleen kort na het weggaan.
  useEffect(() => {
    if (!loaded || !back.at) return;
    const fresh = Date.now() - back.at < NEWSLETTER_BACK_MS, { index } = back;
    back.at = 0;
    if (!fresh) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(true); setShown(Math.max(STEP, back.shown));
    const t = setTimeout(() => {
      const list = boxRef.current?.querySelectorAll("[data-newsletter-undelivered-row]") || [];
      // Was dit de laatste, dan is de lijst weg: naar het blok zelf.
      const el = list[Math.min(index, list.length - 1)] || document.getElementById("set-nieuwsbrief");
      if (!el) return;
      // Telefoon: alleen het scrollgebied schuiven, niet de pagina eromheen.
      const sc = el.closest(".vl-app-scroll");
      if (!sc || sc.scrollHeight <= sc.clientHeight + 1) { el.scrollIntoView({ block: "center" }); return; }
      const a = el.getBoundingClientRect(), b = sc.getBoundingClientRect();
      sc.scrollTo(0, sc.scrollTop + a.top - b.top - (b.height - a.height) / 2);
    }, 80);
    return () => clearTimeout(t);
  }, [loaded]);

  if (!rows.length) return null;
  const n = rows.length;
  return (
    <div ref={boxRef} data-newsletter-undelivered style={{ border: `1px solid ${c.border}`, borderRadius: 12, padding: 14, marginBottom: 16 }}>
      <div style={{ fontSize: 13.5, fontWeight: 600, color: c.text, lineHeight: 1.35 }}>
        {n === 1
          ? L("1 klant kreeg je nieuwsbrief niet", "1 client didn't get your newsletter", "1 cliente no recibió tu boletín")
          : L(`${num(n)} klanten kregen je nieuwsbrief niet`, `${num(n)} clients didn't get your newsletter`, `${num(n)} clientes no recibieron tu boletín`)}
      </div>
      <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.5, margin: "4px 0 12px" }}>
        {L("Meestal bestaat het e-mailadres niet meer of zit de mailbox vol. Zet een nieuw adres op het klantprofiel, dan verdwijnt de klant uit deze lijst.",
          "Usually the email address no longer exists or the mailbox is full. Put a new address on the client profile and the client disappears from this list.",
          "Normalmente el correo ya no existe o el buzón está lleno. Pon un correo nuevo en la ficha del cliente y desaparecerá de esta lista.")}
      </div>
      <SetButton data-newsletter-undelivered-toggle aria-expanded={open} onClick={() => { setOpen((o) => !o); setShown(STEP); }}>
        {open ? L("Verberg de lijst", "Hide the list", "Ocultar la lista") : n === 1 ? L("Bekijk de klant", "View the client", "Ver el cliente") : L("Bekijk de klanten", "View the clients", "Ver los clientes")}
      </SetButton>
      {open && (
        <div style={{ marginTop: 12 }}>
          {rows.slice(0, shown).map((r, index) => {
            const first = String(r.greet || "").trim().split(/\s+/)[0]; // zakelijke klant: de contactpersoon
            const text = (WA_TEXT[msgLang] || WA_TEXT.en)(first ? ` ${first}` : "", r.email, salonName);
            return (
              <div key={r.email} data-newsletter-undelivered-row style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 12px", padding: "11px 0", borderTop: `1px solid ${c.border}` }}>
                <div style={{ flex: "1 1 210px", minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: c.text, overflowWrap: "anywhere" }}>{r.name || r.email}</div>
                  <div style={{ fontSize: 12, color: c.textSub, lineHeight: 1.5, overflowWrap: "anywhere" }}>
                    {r.phone || L("Geen telefoonnummer", "No phone number", "Sin número de teléfono")}{r.name ? ` · ${r.email}` : ""}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  {r.phone && (
                    <a className="btn-ghost" data-newsletter-undelivered-wa href={getWhatsAppUrl(r.phone, text, countryCode)} target="_blank" rel="noopener noreferrer"
                      style={{ width: "auto", fontSize: 10.5, padding: "8px 13px", borderRadius: 8, display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap", textDecoration: "none", color: "#25D366", borderColor: "#25D36655" }}><WaIcon size={13} />WhatsApp</a>
                  )}
                  <SetButton data-newsletter-undelivered-card onClick={() => { Object.assign(back, { at: Date.now(), index, shown }); onOpenClient(r.email); }}>{L("Klantprofiel", "Client profile", "Ficha")}</SetButton>
                </div>
              </div>
            );
          })}
          {n > shown && (
            <SetButton data-newsletter-undelivered-more style={{ marginTop: 8 }} onClick={() => setShown((s) => s + MORE)}>
              {L(`Toon meer (${num(n - shown)})`, `Show more (${num(n - shown)})`, `Mostrar más (${num(n - shown)})`)}
            </SetButton>
          )}
        </div>
      )}
    </div>
  );
}
