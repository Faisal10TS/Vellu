// De homepage (vellu.cc/) als gewone HTML, voor AI-crawlers en zoekmachines
// die geen JavaScript draaien (GPTBot, ClaudeBot, PerplexityBot, ...).
// middleware.js stuurt zulke bots voor "/" naar api/og.js?home=1, dat dit in
// <div id="root"> van index.html zet (20-12-2026); een bezoeker krijgt dit
// nooit, die krijgt de app.
//
// PARITEIT (anders is het cloaking)
// Alle tekst komt uit landingCopy.js en homeSchema.js, dezelfde functies
// waar LandingAtelier.jsx uit leest: hero, beroepen, salons in de spotlight,
// de drie stappen, de vier thema's, de twee abonnementen met prijs per maand
// en per jaar en hun lijsten, de vragen, de finale en de voet. Niets extra's
// en geen verborgen tekst. Wat de pagina wel heeft maar hier ontbreekt (de
// voorbeeldtelefoon, beoordelingen en citaten uit de database, de
// salonzoeker, de vergelijkingstabel, de taalkeuze) is weggelaten, niet
// anders gezegd. Altijd Engels (lang="en"): de pagina zelf kiest de taal in
// de browser, een crawler zonder taalvoorkeur krijgt dus geen vaste taal.
//
// Geen React, geen JSX, geen browser-API's. Alles gaat door esc(); het
// JSON-LD-blok door jsonLdText.
import { homeCopy, HOME_URL, yearlyTotalOf, yearlyPerMonthOf } from "./landingCopy.js";
import { homeJsonLd } from "./homeSchema.js";
import { jsonLdText } from "./salonSchema.js";

const esc = (s) => String(s ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// Waar de knoppen van de pagina heen gaan (zelfde adressen als LandingAtelier).
const SIGNUP = "/owner?signup=1";
const EXAMPLE = "/bloomstudio";

const a = (href, text) => `<a href="${esc(href)}">${esc(text)}</a>`;
const li = (items) => items.map((x) => `<li>${x}</li>`).join("");

// Titel, beschrijving en adres van de homepage (zelfde als useSEO).
export function homeMetaOf(lang) {
  const c = homeCopy(lang);
  return { title: c.seo.title, description: c.seo.description, url: HOME_URL, lang };
}

// Het JSON-LD-blok dat LandingAtelier ook zet (id "vellu-ld"), veilig voor in
// een <script>-tag.
export function homeLdTextOf(lang) {
  return jsonLdText(homeJsonLd(lang));
}

// <header> + <main> + <footer> voor in <div id="root">.
export function homeMainHtml(lang) {
  const c = homeCopy(lang);
  const { t, hero, showcase, pricing, faqContact, footer } = c;
  const out = [];

  out.push(`<header id="vl-home-static-nav"><nav aria-label="Vellu">${a("/", "vellu")} ${a("#find-salon-section", t.findSalonNav)} ${a("/owner", t.signIn)}</nav></header>`);
  out.push(`<main id="vl-home-static" lang="${esc(lang)}">`);

  // Hero.
  out.push("<section>");
  out.push(`<p>${esc(t.heroTag)}</p>`);
  out.push(`<h1>${[t.heroTitle, t.heroTitle2, t.heroBrand].map(esc).join("<br>")}</h1>`);
  out.push(`<p>${esc(t.heroSub)}</p>`);
  out.push(`<p>${a(SIGNUP, t.startFree)} ${a("#how-it-works", t.howItWork)}</p>`);
  out.push(`<ul>${li(hero.stats.map((s) => `<strong>${esc(s.num)}</strong> ${esc(s.label)}`))}</ul>`);
  out.push(`<p>${esc(hero.usedBy)}</p>`);
  out.push(`<p>${a(EXAMPLE, hero.exampleLink)}</p>`);
  out.push(`<ul>${li(c.marquee.map(esc))}</ul>`);
  out.push("</section>");

  // Salons in de spotlight.
  out.push('<section id="find-salon-section">');
  out.push(`<h2>${esc(showcase.title)}</h2>`);
  out.push(`<p>${esc(showcase.sub)}</p>`);
  out.push(`<ul>${li(showcase.salons.map((s) => [
    `<a href="/${esc(s.slug)}"><img src="/showcase/${esc(s.slug)}.jpg" alt="${esc(s.alt)}" width="546" height="1181" loading="lazy"></a>`,
    `<h3>${esc(s.name)}</h3>`,
    `<p>${esc(s.place)}</p>`,
    `<p>${esc(s.what)}</p>`,
    `<p>${a(`/${s.slug}`, showcase.book)}</p>`,
  ].join("")))}</ul>`);
  out.push("</section>");

  // In 3 stappen live.
  out.push('<section id="how-it-works">');
  out.push(`<h2>${esc(t.liveIn3)}</h2>`);
  out.push(`<ol>${li(c.steps.map((s) => `<h3>${esc(s.title)}</h3><p>${esc(s.desc)}</p>`))}</ol>`);
  out.push(`<p>${a(SIGNUP, t.createPageNav)}</p>`);
  out.push("</section>");

  // Alles wat je salon nodig heeft.
  out.push("<section>");
  out.push(`<h2>${esc(t.everythingNeeded)}</h2>`);
  for (const th of c.themes) {
    out.push(`<article><h3>${esc(th.title)}</h3><p>${esc(th.lead)}</p><ul>${li(th.points.map(esc))}</ul></article>`);
  }
  out.push("</section>");

  // Prijzen: per maand en per jaar (de pagina wisselt met een knop).
  out.push('<section id="pricing">');
  out.push(`<h2>${esc(t.simplePricing)}</h2>`);
  for (const plan of c.plans) {
    const features = lang === "nl" ? plan.features.nl : lang === "es" ? plan.features.es : plan.features.en;
    out.push("<article>");
    out.push(`<h3>${esc(plan.name)}</h3>`);
    if (plan.popular) out.push(`<p>${esc(t.popular)}</p>`);
    out.push(`<dl><dt>${esc(t.billingMonthly)}</dt><dd>${esc(`€${plan.price}${t.perMonth}`)}</dd>`
      + `<dt>${esc(t.billingYearly)}</dt><dd>${esc(`€${yearlyTotalOf(plan.price)}${t.perYear}`)} (${esc(yearlyPerMonthOf(lang, plan.price))} · ${esc(t.twoMonthsFree)})</dd></dl>`);
    out.push(`<ul>${li(features.map(esc))}</ul>`);
    out.push(`<p>${a(SIGNUP, t.getStarted)}</p>`);
    out.push("</article>");
  }
  out.push(`<p>${esc(pricing.honest)}</p>`);
  out.push(`<p>${esc(pricing.note)}</p>`);
  out.push("</section>");

  // Veelgestelde vragen.
  out.push('<section id="faq">');
  out.push(`<h2>${esc(t.faqTitle)}</h2>`);
  for (const [q, ans] of c.faqs) out.push(`<h3>${esc(q)}</h3><p>${esc(ans)}</p>`);
  out.push(`<p>${esc(faqContact.lead)} <a href="mailto:${esc(faqContact.email)}">${esc(faqContact.email)}</a> ${a("/contact", faqContact.button)}</p>`);
  out.push("</section>");

  // Finale (zonder uitnodiging: de gewone proef).
  out.push("<section>");
  out.push(`<p><strong>${esc(t.ctaTitle)}</strong></p>`);
  out.push(`<p>${esc(t.ctaSub)}</p>`);
  out.push(`<p>${a(SIGNUP, t.startFree)} ${a(EXAMPLE, hero.exampleLink)}</p>`);
  out.push(`<p>${esc(c.reassure)}</p>`);
  out.push("</section>");
  out.push("</main>");

  // Voet.
  const ab = footer.about;
  out.push("<footer>");
  out.push(`<section><p><strong>${esc(ab.title)}</strong></p><p>${esc(ab.text)}</p>`
    + `<p>${esc(ab.madeBy)} ${a(ab.maker.href, ab.maker.name)}.</p>`
    + `<p><a href="mailto:${esc(ab.email)}">${esc(ab.email)}</a></p></section>`);
  for (const col of footer.columns) {
    out.push(`<nav aria-label="${esc(col.aria)}"><p><strong>${esc(col.title)}</strong></p>`
      + `<ul>${li(col.links.map((l) => a(l.href, l.label)))}</ul>`
      + (col.note ? `<p>${esc(col.note)}</p>` : "")
      + "</nav>");
  }
  out.push(`<p>© ${new Date().getFullYear()} Vellu</p>`);
  out.push(`<p>${esc(footer.company)}</p>`);
  out.push("</footer>");
  return out.join("\n");
}
