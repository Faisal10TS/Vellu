// Munten en bedragen: gewone JS (geen React, geen JSX, geen browser-API's).
//
// WAAROM APART (20-12-2026)
// api/og.js bouwt voor AI-crawlers en zoekmachines die geen JavaScript draaien
// de boekingspagina als HTML. Daar moeten exact dezelfde prijzen staan als op
// de pagina zelf (anders is het cloaking), dus de app en de server gebruiken
// deze ene bron. Kwam uit shared.jsx; shared.jsx exporteert alles hier nog
// steeds, dus bestaande imports blijven werken.
import { isUsCountry, moneyLocaleFor, amountLabel } from "./regionFormat.js";

// ─── COUNTRY REGISTRY ────────────────────────────────────────
// `defaultLang` is a suggestion used when the salon picks a country at
// signup — they can still flip the language toggle. "launched" controls
// whether a country shows up in the signup dropdown — flip to true as you
// formally go live there. Tax lives in TAX_RULES (shared.jsx), never here: a rate
// in two places is a rate that will disagree with itself.
export const COUNTRIES = [
  { code: "NL", name: "Nederland / Netherlands", defaultLang: "nl", currency: "EUR", launched: true },
  { code: "BE", name: "België / Belgium",        defaultLang: "nl", currency: "EUR", launched: true },
  // Dutch Caribbean. `currency` IS read (see currencyForCountry below and
  // fmtMoney in shared.jsx) so prices show in the local currency.
  { code: "AW", name: "Aruba",                   defaultLang: "nl", currency: "AWG", launched: true },
  { code: "CW", name: "Curaçao",                 defaultLang: "nl", currency: "XCG", launched: true },
  { code: "SX", name: "Sint Maarten",            defaultLang: "nl", currency: "XCG", launched: true },
  { code: "BQ", name: "Bonaire, Saba, Sint Eustatius", defaultLang: "nl", currency: "USD", launched: true },
  // Sinds 15-11-2026. Meerdere tijdzones: de salon kiest er een
  // (US_TIMEZONES, profiles.timezone).
  { code: "US", name: "United States",           defaultLang: "en", currency: "USD", launched: true },
  { code: "DE", name: "Deutschland / Germany",   defaultLang: "en", currency: "EUR", launched: false },
  { code: "FR", name: "France",                  defaultLang: "en", currency: "EUR", launched: false },
  { code: "GB", name: "United Kingdom",          defaultLang: "en", currency: "GBP", launched: false },
  { code: "ES", name: "España / Spain",          defaultLang: "en", currency: "EUR", launched: false },
  { code: "IT", name: "Italia / Italy",          defaultLang: "en", currency: "EUR", launched: false },
];

// Munt per code. Waarom overal "nl-NL": zie CURRENCY & TAX in shared.jsx.
export const CURRENCIES = {
  EUR: { code: "EUR", symbol: "€",     locale: "nl-NL" },
  USD: { code: "USD", symbol: "$",     locale: "nl-NL" },
  GBP: { code: "GBP", symbol: "£",     locale: "nl-NL" },
  AWG: { code: "AWG", symbol: "Afl. ", locale: "nl-NL" }, // Aruban florin
  // Caribische gulden — verving op 31 maart 2025 de Antilliaanse gulden (ANG)
  // op Curaçao en Sint Maarten, 1:1. De centrale bank (CBCS) schrijft "Cg", maar
  // Vellu toont bewust de ISO-code "XCG" (Faisal, 24-09-2026): eenduidig voor
  // klanten, banken en boekhouders. Zelfde waarde in de edge functions
  // (book-appointment, send-reminders, prepay-watch) — samen wijzigen.
  XCG: { code: "XCG", symbol: "XCG ",  locale: "nl-NL" },
};

// Resolve a salon's currency from its country_code (fallback EUR for anything
// unknown/missing, so existing behaviour is preserved).
export function currencyForCountry(countryCode) {
  const country = COUNTRIES.find((c) => c.code === countryCode);
  const cur = (country && CURRENCIES[country.currency]) || CURRENCIES.EUR;
  // VS fase 2: een Amerikaanse salon schrijft $1,234.50 (ook in de PDF- en
  // Excel-rapporten, die moneyLocale hieruit halen). Bonaire blijft nl-NL.
  return isUsCountry(countryCode) ? { ...cur, locale: moneyLocaleFor(countryCode) } : cur;
}
// Just the currency symbol — the minimal swap for display spots that keep their
// own number formatting (e.g. `${curSym(cc)}${price}` replacing `€${price}`).
export function curSym(countryCode) {
  return currencyForCountry(countryCode).symbol;
}

// Prijs zoals de boekingspagina hem toont (boekingspagina-ronde 12-11-2026,
// punt 8): een rond bedrag zonder ",00" ("€38", "$1.250"), met centen precies
// als fmtAmt ("€37,50"). cc = land van de salon: alleen "US" schrijft
// Amerikaans ("$1,250", "$37.50"). fmtPrice in shared.jsx is deze regel met
// het land van het scherm (setFormatRegion).
export function priceLabel(sym, n, cc) {
  const s = amountLabel(sym, n, cc);
  return s.endsWith(isUsCountry(cc) ? ".00" : ",00") ? s.slice(0, -3) : s;
}

// "Vanaf"-prijs van een dienst met varianten: de laagste prijs, maar zonder
// varianten van €0. Beauty By Eydy (11-11-2026) had bij drie diensten een
// variant "Extra time" van €0, en de boekingspagina toonde "Vanaf $0,00"
// terwijl de behandeling gewoon geld kost. Alleen als élke variant €0 is,
// blijft het 0. Eén plek voor boekingspagina, eigenaars- en medewerkersapp.
export function variantFromPrice(variants) {
  const prices = (variants || []).map((v) => parseFloat(v.price)).filter((p) => Number.isFinite(p));
  if (!prices.length) return 0;
  const paid = prices.filter((p) => p > 0);
  return Math.min(...(paid.length ? paid : prices));
}
