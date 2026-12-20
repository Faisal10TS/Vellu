// Openingstijden van een salon: gewone JS (geen React, geen JSX, geen
// browser-API's), gedeeld door de boekingspagina (ClientApp.jsx) en api/og.js
// (de HTML voor crawlers die geen JavaScript draaien). Eén bron, zodat beide
// precies dezelfde uren tonen. Kwam uit shared.jsx en ClientApp.jsx
// (20-12-2026); shared.jsx exporteert DEFAULT_HOURS en DAY_FULL_* nog steeds.
import { timeLabel } from "./regionFormat.js";

// Default business hours - all days 09:00-17:30, Sunday closed
export const DEFAULT_HOURS = {
  0: { open: "09:00", close: "17:30", closed: true },  // Sunday
  1: { open: "09:00", close: "17:30", closed: false }, // Monday
  2: { open: "09:00", close: "17:30", closed: false }, // Tuesday
  3: { open: "09:00", close: "17:30", closed: false }, // Wednesday
  4: { open: "09:00", close: "17:30", closed: false }, // Thursday
  5: { open: "09:00", close: "17:30", closed: false }, // Friday
  6: { open: "09:00", close: "17:30", closed: true },  // Saturday
};

// Volledige dagnamen, 0 = zondag (zoals overal in Vellu).
export const DAY_FULL_NL = ["Zondag","Maandag","Dinsdag","Woensdag","Donderdag","Vrijdag","Zaterdag"];
export const DAY_FULL_EN = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
export const DAY_FULL_ES = ["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"];

// Het gewone weekrooster van één weekdag (0 = zondag), zoals de urenkaart van
// de boekingspagina het toont en zoals Google het krijgt (salonJsonLd).
// salon: { account_type, staff, business_hours } zoals App.jsx hem opbouwt.
//
// Voor teamaccounts is het rooster van de medewerkers de bron: eigenaren laten
// de business_hours van de salon of vestiging vaak op de standaardwaarden staan
// (ma-vr 09:00-17:30 open), en die kloppen dan niet. Dus: heeft minstens één
// actieve medewerker working_hours voor deze weekdag, dan is het open venster
// de vereniging van wie er niet dicht is. Is iedereen met uren dicht, dan is
// de salon dicht. Alleen als geen enkele medewerker uren heeft, vallen we
// terug op de business_hours van de salon.
export function regularWeeklyHours(salon, dayIdx) {
  const activeHours = salon.business_hours || DEFAULT_HOURS;
  if (salon.account_type === "team") {
    const staffDays = (salon.staff || [])
      .filter(s => s.active !== false)
      .map(s => s.working_hours?.[dayIdx])
      .filter(Boolean);
    if (staffDays.length > 0) {
      const openWindows = staffDays.filter(d => !d.closed);
      if (openWindows.length === 0) return { closed: true };
      // Zie getEffectiveHours in ClientApp.jsx. Een medewerkersdag die als
      // closed:false is opgeslagen maar zonder open of close is kapotte data
      // (oude schakelaarfout): dan de business_hours van de salon voor die dag
      // in plaats van "00:00", zodat er nooit "00:00 – 18:00" staat.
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
}

// "09:00 – 12:00 & 13:00 – 17:00" wanneer een dag een middagpauze heeft;
// zonder pauze het vertrouwde "09:00 – 17:00". cc = land van de salon: in de
// VS "9:00 AM – 5:00 PM" (timeLabel). Een dichte dag krijgt de aanroeper zelf
// (de vertaling van "gesloten").
export function dayHoursText(h, cc) {
  const tm = (hm) => timeLabel(hm, cc);
  return h.break_start && h.break_end
    ? `${tm(h.open)} – ${tm(h.break_start)} & ${tm(h.break_end)} – ${tm(h.close)}`
    : `${tm(h.open)} – ${tm(h.close)}`;
}
