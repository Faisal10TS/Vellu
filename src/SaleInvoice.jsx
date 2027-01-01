// Factuur van een kassaverkoop mailen, ook als er bij het afrekenen geen
// e-mailadres is ingevuld (01-01-2027). Staat in de bevestiging na het
// afrekenen en in de verkoopdetails: het team komt niet bij Facturen als de
// saloncomputer op slot staat.
import { useState } from "react";
import { EmailTypoHint } from "./shared.jsx";

// Ook geen cijfers achter de laatste punt: een scanner die in dit veld typt
// maakt van "klant@gmail.com" anders "klant@gmail.com8712...", en verstuurt.
const MAIL = /^[^\s@,;:<>()"]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;

// onSend(adres) geeft false terug als het adres niet is opgeslagen.
export function SaleInvoice({ sale, lang, c, accent, busy, onSend }) {
  const L = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  const [mail, setMail] = useState("");
  const [edit, setEdit] = useState(false); // ander adres dan bij de verkoop staat
  const btn = { padding: "11px 12px", fontSize: 11, color: accent, borderColor: `${accent}55` };
  if (sale.client_email && !edit) return (
    <div>
      <button type="button" className="btn-ghost" data-sale-invoice style={{ ...btn, width: "100%", opacity: busy ? 0.5 : 1 }} disabled={busy} onClick={() => onSend(sale.client_email)}>
        {busy ? L("Bezig…", "Working…", "Procesando…")
          : sale.invoice_sent ? L("Factuur opnieuw mailen", "Resend the invoice", "Reenviar la factura") : L("Factuur mailen", "Email the invoice", "Enviar la factura")}
      </button>
      <div style={{ textAlign: "center", fontSize: 11, color: c.textMuted, marginTop: 4, overflowWrap: "anywhere" }}>
        {sale.client_email}{" "}
        <button type="button" data-sale-invoice-other disabled={busy} onClick={() => { setMail(sale.client_email); setEdit(true); }}
          style={{ background: "none", border: "none", padding: "4px 2px", fontFamily: "inherit", fontSize: 11, color: c.textSub, textDecoration: "underline", textUnderlineOffset: 3, cursor: "pointer" }}>{L("Ander adres", "Other address", "Otro correo")}</button>
      </div>
    </div>
  );
  const ok = MAIL.test(mail.trim());
  const send = async () => { if (ok && !busy && (await onSend(mail)) !== false) setEdit(false); };
  return (
    <form onSubmit={e => { e.preventDefault(); send(); }} noValidate>
      <div style={{ display: "flex", gap: 7 }}>
        <input className="input-field" type="email" inputMode="email" autoComplete="off" data-sale-invoice-mail value={mail} onChange={e => setMail(e.target.value)}
          placeholder={L("E-mail van de klant", "Client's email", "Correo del cliente")} aria-label={L("E-mailadres voor de factuur", "Email address for the invoice", "Correo para la factura")} style={{ flex: 1, minWidth: 0, fontSize: 12 }} />
        <button type="submit" className="btn-ghost" data-sale-invoice style={{ ...btn, flexShrink: 0, ...(ok && !busy ? {} : { color: c.textMuted, borderColor: c.inputBorder, opacity: 1 }) }} disabled={!ok || busy}>
          {busy ? L("Bezig…", "Working…", "Procesando…") : L("Mail factuur", "Email invoice", "Enviar factura")}
        </button>
      </div>
      {edit && <div style={{ fontSize: 11, color: c.textMuted, marginTop: 4 }}>{L("Deze verkoop komt dan bij dit adres te staan.", "This sale will then be listed under this address.", "Esta venta quedará registrada con este correo.")}</div>}
      <EmailTypoHint value={mail} onFix={setMail} lang={lang} c={c} accent={accent} style={{ margin: "4px 0 0" }} />
    </form>
  );
}
