// Gestructureerde gegevens (schema.org, JSON-LD) van de homepage: wie Vellu
// is, het product met de twee prijzen, en de veelgestelde vragen zoals ze op
// de pagina staan (in de taal van de pagina). Geen beoordelingen of
// aantallen: die zouden we niet kunnen onderbouwen.
//
// Gewone JS (20-12-2026): LandingAtelier.jsx zet dit blok in de browser
// (id "vellu-ld"), api/og.js zet hetzelfde blok in de HTML voor crawlers
// (src/homeStaticHtml.js). Alles komt uit landingCopy.js, dus het blok zegt
// precies wat de pagina zegt. Alleen op de homepage: de salonpagina's delen
// index.html, dus dit hoort niet statisch daarin.
import { PLANS, faqsOf, CONTACT_EMAIL } from "./landingCopy.js";

export function homeJsonLd(lang) {
  const plans = PLANS;
  const faqs = faqsOf(lang);
  return {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", "@id": "https://www.vellu.cc/#org", name: "Vellu", url: "https://www.vellu.cc/", logo: "https://www.vellu.cc/icon-512-v2.png", email: CONTACT_EMAIL,
        parentOrganization: { "@type": "Organization", name: "Mirah Ventures" } },
      { "@type": "WebSite", "@id": "https://www.vellu.cc/#site", url: "https://www.vellu.cc/", name: "Vellu", inLanguage: lang, publisher: { "@id": "https://www.vellu.cc/#org" } },
      { "@type": "SoftwareApplication", name: "Vellu", applicationCategory: "BusinessApplication", operatingSystem: "Web",
        description: lang === "nl" ? "Boekingssysteem voor salons: eigen boekingspagina, herinneringen, kassa en facturen. Vast tarief, 0% commissie." : lang === "es" ? "Sistema de reservas para salones: página de reservas propia, recordatorios, caja y facturas. Precio fijo, 0% de comisión." : "Booking system for salons: your own booking page, reminders, till and invoices. Fixed price, 0% commission.",
        publisher: { "@id": "https://www.vellu.cc/#org" },
        offers: plans.map((p) => ({ "@type": "Offer", name: p.name, price: String(p.price), priceCurrency: "EUR", category: "subscription",
          priceSpecification: { "@type": "UnitPriceSpecification", price: String(p.price), priceCurrency: "EUR", unitText: "MONTH" } })) },
      { "@type": "FAQPage", mainEntity: faqs.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
    ],
  };
}
