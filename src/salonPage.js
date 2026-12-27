// De boekingspagina van een salon (vellu.cc/<slug>): de regels die bepalen WAT
// de pagina toont, als gewone JS (geen React, geen JSX, geen window/document).
//
// WAAROM (20-12-2026)
// AI-crawlers (GPTBot, ClaudeBot, PerplexityBot, ...) draaien geen JavaScript.
// api/og.js geeft hun daarom de pagina als kant-en-klare HTML. Die HTML mag
// niets anders zeggen dan wat een bezoeker ziet (anders is het cloaking), dus
// de boekingspagina (App.jsx, ClientApp.jsx) en de server rekenen met deze
// ene bron: taal van een nieuwe bezoeker, naam en plaats, volgorde en namen
// van de diensten, duur, beoordeling, welke diensten een team kan doen en het
// JSON-LD-blok voor Google. Prijzen: money.js; uren: salonHours.js.
import { splitPlace, salonJsonLd, priceRangeOf } from "./salonSchema.js";
import { dateLocaleFor } from "./regionFormat.js";
import { curSym } from "./money.js";
import { regularWeeklyHours } from "./salonHours.js";
import { fmtDur, fmtDurRange } from "./duration.js";

// Vaste woorden van de pagina. De eerste negen zijn ook T-sleutels (shared.jsx
// leest ze hier, T.nl.closed === PAGE_TEXT.nl.closed), dus elke wijziging
// geldt in de hele app en in de HTML voor crawlers tegelijk.
export const PAGE_TEXT = {
  nl: {
    from: "Vanaf", min: "min", reviews: "Reviews", profileServices: "Diensten", profileContact: "Contact",
    contactUs: "Contact opnemen", openingHours: "Openingstijden", closed: "gesloten", poweredBy: "Aangedreven door",
    heroBook: "Afspraak boeken", options: "opties", onRequest: "Prijs op aanvraag",
  },
  en: {
    from: "From", min: "min", reviews: "Reviews", profileServices: "Services", profileContact: "Contact",
    contactUs: "Contact us", openingHours: "Opening hours", closed: "closed", poweredBy: "Powered by",
    heroBook: "Book an appointment", options: "options", onRequest: "Price on request",
  },
  es: {
    from: "Desde", min: "min", reviews: "Reseñas", profileServices: "Servicios", profileContact: "Contacto",
    contactUs: "Contáctanos", openingHours: "Horario de apertura", closed: "cerrado", poweredBy: "Con tecnología de",
    heroBook: "Reservar cita", options: "opciones", onRequest: "Precio a consultar",
  },
};
// Net als T: een onbekende taal valt terug op Engels.
export const pageTextOf = (lang) => PAGE_TEXT[lang] || PAGE_TEXT.en;

// Taal uit de browservoorkeur (navigator.language in App.jsx, de eerste taal
// uit Accept-Language op de server): nl-* → nl, es-* → es, iets anders → en.
// Leeg → null: dan beslist de aanroeper (App.jsx: nl).
export function langFromBrowser(nav) {
  const s = String(nav || "").toLowerCase();
  if (s.startsWith("nl")) return "nl";
  if (s.startsWith("es")) return "es";
  return s ? "en" : null;
}

// Naam en plaats zoals de pagina ze toont: spaties eromheen weg, een straat
// uit het plaatsveld naar het adres (splitPlace). Geen plaats = leeg (tot
// 20-12-2026 stond er dan "Nederland", ook bij een salon buiten Nederland);
// de pagina laat de plaatsregel dan weg. Tot 21-12-2026 sloeg aanmelden
// zonder plaats "Nederland" op als plaats (LandingScreen, handle_new_user);
// buiten Nederland is dat geen plaats en valt het weg bij oude profielen
// (zelfde regel als metaFor in api/og.js).
const NL_FILLER = /^(nederland|netherlands|the netherlands|holland)$/i;
export function salonNamePlace(row) {
  const p = splitPlace(row.city, row.address);
  const nonNL = (row.country_code || "NL") !== "NL";
  // Per deel ("Willemstad, Nederland" buiten NL wordt "Willemstad").
  const city = String(p.city || "").split(",").map(s => s.trim())
    .filter(s => s && !(nonNL && NL_FILLER.test(s))).join(", ");
  return {
    name: (row.business_name || row.owner_name || "Studio").trim() || "Studio",
    city,
    address: p.address,
  };
}

// Diensten in de volgorde van het dashboard van de eigenaar (position, dan
// created_at voor rijen van vóór die kolom), met de naamterugval en de
// varianten op volgorde. App.jsx voegt er daarna foto's en extra's aan toe.
export function sortServicesForPage(services) {
  return (services || [])
    .slice()
    .sort((a, b) => {
      const pa = a.position ?? 9999;
      const pb = b.position ?? 9999;
      if (pa !== pb) return pa - pb;
      return (a.created_at || "") < (b.created_at || "") ? -1 : 1;
    })
    .map(s => ({
      ...s,
      name_nl: s.name_nl || s.name || "",
      name_en: s.name_en || s.name || "",
      variants: (s.service_variants || []).slice().sort((a, b) => (a.position || 0) - (b.position || 0)),
    }));
}

// Teamsalon met 2+ medewerkers: book-appointment eist per dienst een
// medewerker (staff_required). Een dienst die niemand in het team uitvoert,
// kan dus nooit geboekt worden; die laat de pagina helemaal weg. Geen
// dienstenlijst bij een medewerker = doet alles. Verder blijft het
// salonobject ongewijzigd (zelfde object als er niets wegvalt).
export function withBookableServices(salon) {
  const staff = salon.staff || [];
  if (salon.account_type !== "team" || staff.length <= 1) return salon;
  const all = salon.services || [];
  const services = all.filter(s => staff.some(m => !m.service_ids || m.service_ids.length === 0 || m.service_ids.includes(s.id)));
  return services.length === all.length ? salon : { ...salon, services };
}

// Prijs op aanvraag (services.price_on_request, 27-12-2026, cursussen van
// Tammy Taylor Bonaire): wel op de pagina, met "Prijs op aanvraag" en een
// contactknop, maar niet online te boeken. Ook zonder duur: het blok in de
// agenda zegt een klant niets over een cursus. book-appointment weigert hem.
export const isOnRequest = (s) => s?.price_on_request === true;

export const svcNameOf = (s, lang) => lang === "nl"
  ? (s.name_nl || s.name_en || s.name || "")
  : lang === "es" ? (s.name_es || s.name_en || s.name_nl || s.name || "") : (s.name_en || s.name_nl || s.name || "");

// Optionele beschrijving, met dezelfde terugval als de naam.
export const svcDescOf = (s, lang) => (lang === "nl"
  ? (s.description_nl || "")
  : lang === "es" ? (s.description_es || s.description_en || s.description_nl || "") : (s.description_en || s.description_nl || "")).trim();

// Duur op de dienstregel. Diensten met varianten hebben vaak een nietszeggende
// eigen duur (0 min): dan het bereik van de varianten ("40–80 min"), één getal
// als ze allemaal gelijk zijn. display = salon.duration_display (duration.js).
export function svcDurationOf(s, lang, display) {
  const varDurations = (s.variants || []).map(v => parseInt(v.duration)).filter(d => Number.isFinite(d) && d > 0);
  if (varDurations.length > 0) {
    return fmtDurRange(Math.min(...varDurations), Math.max(...varDurations), lang, display);
  }
  return fmtDur(s.duration, lang, display);
}

// Paraplu-diensten (zoals "Harsen" met 13 varianten) zonder eigen
// beschrijving: de variantnamen als regel ("Kort · Lang"). Anders "".
export function variantNamesOf(s, lang) {
  if (!(s.variants?.length > 1)) return "";
  const vNaam = (v) => lang === "nl" ? v.name_nl : lang === "es" ? (v.name_es || v.name_en || v.name_nl) : (v.name_en || v.name_nl);
  return s.variants.map(vNaam).filter(Boolean).join(" · ");
}

// Gemiddelde van alle reviews op één decimaal (tekst, "4.4"), of null.
export function averageRating(reviews) {
  return reviews?.length > 0
    ? (reviews.reduce((s, r) => s + r.rating, 0) / reviews.length).toFixed(1)
    : null;
}

// Cijfer met komma waar dat hoort (nl/es 4,8; en 4.8). cc = land van de salon.
export function ratingText(n, lang, cc) {
  return Number(n).toLocaleString(dateLocaleFor(lang, cc), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

// Aantal reviews als tekst: "1 review", "5 reviews" (es: "1 reseña").
const REVIEW_ONE = { nl: "review", en: "review", es: "reseña" };
export function reviewCountText(n, lang) {
  return `${n} ${n === 1 ? (REVIEW_ONE[lang] || REVIEW_ONE.en) : pageTextOf(lang).reviews.toLowerCase()}`;
}

// De beoordelingsregel bovenaan de pagina: "4,4 · 5 reviews". "" zonder reviews.
export function ratingLine(reviews, lang, cc) {
  const avg = averageRating(reviews);
  return avg ? `${ratingText(avg, lang, cc)} · ${reviewCountText(reviews.length, lang)}` : "";
}

// Klantenstop (25-11-2026, public_salons.new_clients_paused): de melding die de
// pagina toont aan wie nog geen klant is. Eén bron voor ClientApp.jsx en de
// HTML voor crawlers. name = naam van de salon (of leeg).
export function ksNoticeOf(lang, name) {
  const n = String(name || "").trim() || (lang === "nl" ? "Deze salon" : lang === "es" ? "Este salón" : "This salon");
  if (lang === "nl") return {
    title: "Geen nieuwe klanten op dit moment",
    text: `${n} neemt op dit moment geen nieuwe klanten aan. Ben je al klant? Boek dan met het e-mailadres dat de salon van je heeft. Heeft de salon alleen je telefoonnummer, dan werkt dat ook.`,
  };
  if (lang === "es") return {
    title: "Ahora no acepta clientes nuevos",
    text: `${n} no acepta clientes nuevos en este momento. ¿Ya eres cliente? Reserva con el correo electrónico que el salón tiene de ti. Si el salón solo tiene tu número de teléfono, también sirve.`,
  };
  return {
    title: "Not taking new clients right now",
    text: `${n} isn't taking new clients at the moment. Already a client? Book with the email address the salon has for you. If the salon only has your phone number, that works too.`,
  };
}

// Gestructureerde gegevens voor Google (punt 7, 12-11-2026) met precies wat de
// pagina toont: naam, adres, uren (urenkaart), telefoon, prijsbereik
// (dienstenlijst) en de beoordeling. salon zoals App.jsx hem opbouwt (na
// withBookableServices). Zie salonSchema.js. Niet voor de demosalon: dat
// beslist de aanroeper.
export function salonLdOf(salon) {
  const avg = averageRating(salon.reviews);
  return salonJsonLd({
    salon: {
      name: salon.name,
      url: salon.slug ? `https://www.vellu.cc/${salon.slug}` : "",
      city: salon.city,
      address: salon.address,
      countryCode: salon.country_code,
      phone: (salon.salon_phone || "").trim() || (salon.whatsapp_number || "").trim(),
      email: salon.salon_email,
      instagram: salon.salon_instagram,
      coverUrl: salon.cover_image_url,
      logoUrl: salon.logo_url,
    },
    weekly: [0, 1, 2, 3, 4, 5, 6].map(d => regularWeeklyHours(salon, d)),
    rating: avg ? { value: Number(avg), count: salon.reviews.length } : null,
    priceRange: priceRangeOf(salon.services, curSym(salon.country_code), salon.country_code),
  });
}
