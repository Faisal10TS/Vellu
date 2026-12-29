// Mails die niet aankomen (29-12-2026). Kwam een bevestiging of herinnering
// terug, dan merkte niemand dat. check-mail-delivery kijkt elk uur bij Resend
// na; de RPC my_mail_problems geeft de adressen van de komende afspraken van
// deze salon waar mail niet aankomt. De salon ziet het op de afspraakkaart
// (MailProblemNote.jsx) en op het dashboard bij "Even regelen". Staat er een
// ander adres op de afspraak, dan is de melding meteen weg. Heeft de klant geen
// ander adres, dan haalt "Geregeld" haar van het dashboard (mail_problem_done).
import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase.js";
import { fmt, isSaleRow } from "./shared.jsx";

const NONE = new Map();
export const mailKey = (email) => String(email || "").trim().toLowerCase();

// Geeft [Map(adres -> al geregeld?), geregeld(adres)]. `stamp`: verandert het
// aantal afspraken, dan opnieuw ophalen. Verder bij terugkomen in de app en elk
// half uur (een salon laat Vellu de hele dag open).
export function useMailProblems(ownerId, stamp) {
  const [emails, setEmails] = useState(NONE);
  useEffect(() => {
    if (!ownerId) return undefined;
    let off = false;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      const { data, error } = await supabase.rpc("my_mail_problems");
      if (!off && !error && Array.isArray(data)) setEmails(data.length ? new Map(data.map((r) => [mailKey(r.email), !!r.done])) : NONE);
    };
    load();
    const t = setInterval(load, 30 * 60e3);
    document.addEventListener("visibilitychange", load);
    return () => { off = true; clearInterval(t); document.removeEventListener("visibilitychange", load); };
  }, [ownerId, stamp]);
  const done = useCallback((email) => {
    const key = mailKey(email);
    setEmails((m) => (m.has(key) ? new Map(m).set(key, true) : m));
    // Mislukt het bewaren, dan staat hij bij het volgende ophalen gewoon weer in de lijst.
    supabase.rpc("mail_problem_done", { p_email: key }).then(({ error }) => { if (error) console.error("mail_problem_done:", error.message); });
  }, []);
  return [emails, done];
}

// Krijgt deze klant geen mail over een afspraak die nog moet beginnen? `now` =
// de klok van de salon (salonNow).
export const mailFails = (emails, a, now) => {
  if (!emails.size || isSaleRow(a) || !a.date || (a.status !== "confirmed" && a.status !== "pending_payment")) return false;
  const time = String(a._baseTime || a.time || "24:00").slice(0, 5).padStart(5, "0");
  const clock = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  return `${a.date} ${time}` > `${fmt(now)} ${clock}` && emails.has(mailKey(a.client_email));
};
