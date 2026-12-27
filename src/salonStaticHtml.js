// De boekingspagina van een salon als gewone HTML, voor AI-crawlers en
// zoekmachines die geen JavaScript draaien (GPTBot, ClaudeBot, PerplexityBot,
// ...). api/og.js zet dit in <div id="root"> van index.html (20-12-2026); een
// bezoeker krijgt dit nooit, die krijgt de app.
//
// PARITEIT (anders is het cloaking)
// Alles hier staat ook zichtbaar op vellu.cc/<slug> en komt uit dezelfde
// functies als de pagina zelf (salonPage.js, salonHours.js, money.js,
// salonSchema.js): naam, plaats, beoordelingsregel, de diensten in dezelfde
// volgorde met dezelfde namen, beschrijving, duur en prijzen, de
// openingstijden, de contactgegevens en het adres, in de taal die een nieuwe
// bezoeker te zien krijgt. Niets extra's en geen verborgen tekst. Wat de
// pagina wel heeft maar hier ontbreekt (reviews, team, foto's, "eerstvolgend",
// de boekingsvoorwaarden, de WhatsApp-knop achter het telefoonnummer) is
// weggelaten, niet anders gezegd. De rij "vandaag" en "nu open" staan er niet
// in: de CDN bewaart dit antwoord tien minuten. De klantenstop-melding wel
// (ksNoticeOf): die ziet elke nieuwe bezoeker.
//
// Geen React, geen JSX, geen browser-API's. Alle tekst van de salon gaat door
// esc(); het JSON-LD-blok door jsonLdText.
import { curSym, priceLabel, variantFromPrice } from "./money.js";
import { regularWeeklyHours, dayHoursText, DEFAULT_HOURS, DAY_FULL_NL, DAY_FULL_EN, DAY_FULL_ES } from "./salonHours.js";
import { igHandle } from "./instagram.js";
import { jsonLdText } from "./salonSchema.js";
import {
  pageTextOf, salonNamePlace, sortServicesForPage, withBookableServices, isOnRequest,
  svcNameOf, svcDescOf, svcDurationOf, variantNamesOf, ratingLine, salonLdOf, ksNoticeOf,
} from "./salonPage.js";

const esc = (s) => String(s ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// Het salonobject zoals App.jsx het opbouwt (alleen de velden die deze HTML
// en het JSON-LD-blok gebruiken), uit dezelfde publieke views:
//   row: public_salons met services(*, service_variants(*)), services.visible
//   reviews: public_reviews, staff: public_staff (actief) met staff_services,
//   locations: locations (actief).
export function pageSalonOf({ row, reviews, staff, locations }) {
  return withBookableServices({
    slug: row.slug,
    ...salonNamePlace(row),
    country_code: row.country_code || "NL",
    duration_display: row.duration_display || "minutes",
    is_demo: row.is_demo === true,
    new_clients_paused: row.new_clients_paused === true,
    business_hours: row.business_hours || DEFAULT_HOURS,
    account_type: row.account_type || "joint",
    salon_phone: row.salon_phone || "",
    salon_instagram: row.salon_instagram || "",
    salon_email: row.salon_email || "",
    whatsapp_number: row.whatsapp_number || "",
    logo_url: row.logo_url || "",
    cover_image_url: row.cover_image_url || "",
    services: sortServicesForPage(row.services),
    reviews: reviews || [],
    staff: (staff || []).map(s => ({ ...s, service_ids: (s.staff_services || []).map(ss => ss.service_id), working_hours: s.working_hours || null })),
    locations: locations || [],
  });
}

// <main> + <footer> voor in <div id="root">. lang = taal van de pagina.
export function salonMainHtml(salon, lang) {
  const t = pageTextOf(lang);
  const cc = salon.country_code;
  const cur = curSym(cc);
  const url = `https://www.vellu.cc/${salon.slug}`;
  const days = lang === "nl" ? DAY_FULL_NL : lang === "es" ? DAY_FULL_ES : DAY_FULL_EN;
  const out = [];
  out.push(`<main id="vl-salon-static" lang="${esc(lang)}">`);
  // Kop: naam, plaats, beoordelingsregel, boekknop.
  out.push(`<h1>${esc(salon.name)}</h1>`);
  if (salon.city) out.push(`<p>${esc(salon.city)}</p>`);
  const rating = ratingLine(salon.reviews, lang, cc);
  if (rating) out.push(`<p>${esc(rating)}</p>`);
  // Klantenstop: de pagina toont deze melding aan iedereen die nog geen klant
  // is, en een crawler is dat nooit.
  if (salon.new_clients_paused) {
    const ks = ksNoticeOf(lang, salon.name);
    out.push(`<aside role="note"><p><strong>${esc(ks.title)}</strong></p><p>${esc(ks.text)}</p></aside>`);
  }
  out.push(`<p><a href="${esc(url)}">${esc(t.heroBook)}</a></p>`);
  // Diensten: allemaal, in de volgorde van de pagina (die toont er eerst 12
  // en de rest achter "Toon alle ... behandelingen").
  out.push(`<section>`, `<h2>${esc(t.profileServices)}</h2>`);
  if (salon.services.length) {
    out.push(`<ul>`);
    for (const s of salon.services) {
      const desc = svcDescOf(s, lang) || variantNamesOf(s, lang);
      const ask = isOnRequest(s);
      const meta = ask ? [] : [svcDurationOf(s, lang, salon.duration_display)];
      if (s.variants?.length > 1) meta.push(`${s.variants.length} ${t.options}`);
      const price = ask ? t.onRequest : s.variants?.length > 0
        ? `${t.from} ${priceLabel(cur, variantFromPrice(s.variants), cc)}`
        : priceLabel(cur, parseFloat(s.price), cc);
      out.push(`<li><h3>${esc(svcNameOf(s, lang))}</h3>${desc ? `<p>${esc(desc)}</p>` : ""}${meta.length ? `<p>${meta.map(esc).join(" · ")}</p>` : ""}<p>${esc(price)}</p></li>`);
    }
    out.push(`</ul>`);
  }
  out.push(`</section>`);
  // Contact: openingstijden (maandag eerst), contactgegevens, adres.
  out.push(`<section>`, `<h2>${esc(t.profileContact)}</h2>`, `<h3>${esc(t.openingHours)}</h3>`, `<table><tbody>`);
  for (const d of [1, 2, 3, 4, 5, 6, 0]) {
    const h = regularWeeklyHours(salon, d) || { closed: true };
    out.push(`<tr><th scope="row">${esc(days[d])}</th><td>${esc(h.closed ? t.closed : dayHoursText(h, cc))}</td></tr>`);
  }
  out.push(`</tbody></table>`);
  const phone = salon.salon_phone.trim();
  const wa = salon.whatsapp_number.trim();
  const shownPhone = phone || wa;
  const igRaw = String(salon.salon_instagram || "").trim();
  const ig = igHandle(salon.salon_instagram);
  const contact = [];
  if (salon.salon_email) contact.push(`<a href="mailto:${esc(salon.salon_email)}">${esc(salon.salon_email)}</a>`);
  if (shownPhone) contact.push(`<a href="tel:${esc(shownPhone)}">${esc(shownPhone)}</a>`);
  // Geen geldige Instagram-naam: als tekst, zoals op de pagina.
  if (igRaw) contact.push(ig ? `<a href="https://instagram.com/${esc(ig)}">@${esc(ig)}</a>` : esc(igRaw));
  if (contact.length) out.push(`<h3>${esc(t.contactUs)}</h3>`, `<ul>${contact.map(c => `<li>${c}</li>`).join("")}</ul>`);
  // Adres: de vestigingen als de salon die heeft, anders het salonadres.
  const blocks = [];
  if (salon.locations.length > 0) {
    for (const loc of salon.locations) {
      blocks.push([loc.name, loc.address ? `${loc.address}${loc.city ? `, ${loc.city}` : ""}` : "", loc.phone]);
    }
  } else if (salon.address || salon.city) {
    blocks.push([salon.name, `${salon.address ? `${salon.address}${salon.city ? ", " : ""}` : ""}${salon.city}`]);
  }
  for (const lines of blocks) {
    const shown = lines.map(l => String(l ?? "").trim()).filter(Boolean);
    if (shown.length) out.push(`<address>${shown.map(esc).join("<br>")}</address>`);
  }
  out.push(`</section>`, `</main>`);
  out.push(`<footer><p><a href="https://www.vellu.cc/">${esc(t.poweredBy)} Vellu</a></p></footer>`);
  return out.join("\n");
}

// JSON-LD-tekst (veilig in een <script>-tag), of null voor de demosalon:
// verzonnen reviews horen niet als echte salon in Google (zelfde regel als
// ClientApp.jsx).
export function salonLdTextOf(salon) {
  return salon.is_demo ? null : jsonLdText(salonLdOf(salon));
}
