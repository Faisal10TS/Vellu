// De teksten van de homepage (vellu.cc/): gewone JS (geen React, geen JSX,
// geen browser-API's).
//
// WAAROM APART (20-12-2026)
// AI-crawlers (GPTBot, ClaudeBot, PerplexityBot, ...) draaien geen JavaScript
// en zagen op vellu.cc/ alleen het laadscherm. middleware.js stuurt ze naar
// api/og.js?home=1, dat de homepage als gewone HTML in index.html zet
// (src/homeStaticHtml.js). Pariteit: die HTML mag niets anders zeggen dan de
// pagina zelf (anders is het cloaking). Daarom staat alle tekst die allebei
// tonen HIER, en lezen LandingAtelier.jsx en de server dezelfde functies.
// Een tekst wijzigen = hier wijzigen; dan verandert hij op beide plekken.
//
// LANDING_TEXT (in landingText.js, hier opnieuw geëxporteerd): de vaste woorden
// uit T (shared.jsx) die de homepage gebruikt. T verwijst ernaar (zelfde patroon als PAGE_TEXT in salonPage.js), dus
// T[lang].heroTitle en LANDING_TEXT[lang].heroTitle zijn dezelfde tekst.
// Alles hier is in nl, en en es; een andere taal valt terug op Engels (net
// als T).
//
// Huisregels voor deze teksten: geen aantallen salons of klanten, geen
// cijfers over Vellu, geen overtreffende trap of vergelijking met anderen.

import { LANDING_TEXT } from "./landingText.js";
export { LANDING_TEXT };

const pick = (lang) => (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);

// Woorden uit LANDING_TEXT voor één taal (Engels als de taal onbekend is).
export const textOf = (lang) => LANDING_TEXT[lang] || LANDING_TEXT.en;

export const HOME_URL = "https://www.vellu.cc/";
export const CONTACT_EMAIL = "mirahventures@vellu.cc";

// Titel en beschrijving van de homepage (useSEO; api/og.js voor crawlers).
export function homeSeoOf(lang) {
  return {
    title: lang === "nl" ? "Vellu - Beauty Booking Platform | 0% Commissie" : lang === "es" ? "Vellu - Plataforma de reservas de belleza | 0% de comisión" : "Vellu - Beauty Booking Platform | 0% Commission",
    description: lang === "nl" ? "Je eigen boekingspagina met jouw naam, jouw kleuren en jouw diensten. Vast tarief, 0% commissie." : lang === "es" ? "Tu propia página de reservas con tu nombre, tus colores y tus servicios. Precio fijo, 0% de comisión." : "Your own booking page with your name, your colors and your services. Fixed price, 0% commission.",
    url: HOME_URL,
  };
}

// Hero: de drie getallen onder de knoppen, de regel eronder en de link naar
// de voorbeeldpagina (hero en finale).
export function heroOf(lang) {
  return {
    stats: [
      { num: "0%", nl: "Commissie", en: "Commission", es: "Comisión" },
      { num: "24/7", nl: "Online boekbaar", en: "Bookable online", es: "Reservas online" },
      { num: "€19", nl: "Vast per maand", en: "Fixed per month", es: "Fijo al mes" },
    ].map((s) => ({ num: s.num, label: lang === "nl" ? s.nl : lang === "es" ? s.es : s.en })),
    usedBy: lang === "nl" ? "Gebruikt door verschillende soorten beautyprofessionals"
      : lang === "es" ? "Usado por distintos tipos de profesionales de la belleza"
      : "Used by different types of beauty professionals",
    exampleLink: lang === "nl" ? "Bekijk een live voorbeeldpagina" : lang === "es" ? "Ver una página de ejemplo en vivo" : "See a live example page",
  };
}

// De band met beroepen onder de hero.
export function marqueeOf(lang) {
  return lang === "nl"
    ? ["Nagelstylistes", "Lash artists", "Brow studio's", "Kappers", "Barbers", "PMU-specialisten", "Huidtherapeuten", "Make-up artists"]
    : lang === "es"
      ? ["Manicuristas", "Artistas de pestañas", "Estudios de cejas", "Peluquerías", "Barberos", "Especialistas en PMU", "Esteticistas", "Maquilladoras"]
      : ["Nail artists", "Lash techs", "Brow studios", "Hairdressers", "Barbers", "PMU artists", "Skin therapists", "Makeup artists"];
}

// Salons in de spotlight: kop en de drie salons met hun boekingspagina. Wie
// er staat is een redactionele keuze; de specialiteiten komen uit hun eigen
// categorieën.
export function showcaseOf(lang) {
  return {
    title: lang === "nl" ? "Echte salons, echte pagina's" : lang === "es" ? "Salones reales, páginas reales" : "Real salons, real pages",
    accent: lang === "nl" ? "echte pagina's" : lang === "es" ? "páginas reales" : "real pages",
    sub: lang === "nl" ? "Zo ziet jouw pagina eruit: je eigen naam, kleuren, foto's en behandelingen. Neem een kijkje bij deze salons, of boek meteen bij ze." : lang === "es" ? "Así se ve tu página: tu nombre, tus colores, tus fotos y tus tratamientos. Echa un vistazo a estos salones o reserva con ellos al momento." : "This is what your page looks like: your own name, colours, photos and treatments. Take a look at these salons, or book with them right away.",
    book: lang === "nl" ? "Bekijk & boek" : lang === "es" ? "Ver y reservar" : "View & book",
    salons: [
      // bar = kleur van de bovenrand van de screenshot (de statusbalk
      // loopt daarin door; gemeten 11-11-2026, bij een nieuwe
      // screenshot opnieuw meten).
      // Beauty By Eydy i.p.v. Brilliant Beauty (11-11).
      { slug: "beautybyeydy", bar: "#faf9f7", name: "Beauty By Eydy", place: "Kralendijk · Bonaire", what: { nl: "Polygel · BIAB · Manicure & pedicure", en: "Polygel · BIAB · Manicure & pedicure", es: "Polygel · BIAB · Manicura y pedicura" } },
      { slug: "ttnbdenhaag", bar: "#faf9f7", name: "TTNB Den Haag", place: lang === "en" ? "The Hague · Netherlands" : lang === "es" ? "La Haya · Países Bajos" : "Den Haag · Nederland", what: { nl: "Acryl & polygel · BIAB · Pedicures", en: "Acrylic & polygel · BIAB · Pedicures", es: "Acrílico y polygel · BIAB · Pedicuras" } },
      { slug: "mywhimsandmorebv", bar: "#faf9f7", name: "My Whims and More", place: "Kralendijk · Bonaire", what: { nl: "Gezichtsbehandelingen · Massage · Nagels", en: "Facials · Massage · Nails", es: "Faciales · Masaje · Uñas" } },
    ].map((s) => ({
      ...s,
      what: lang === "nl" ? s.what.nl : lang === "es" ? s.what.es : s.what.en,
      alt: lang === "nl" ? `Boekingspagina van ${s.name}` : lang === "es" ? `Página de reservas de ${s.name}` : `${s.name} booking page`,
    })),
  };
}

// In 3 stappen live.
export function stepsOf(lang) {
  const t = textOf(lang);
  return [
    { n: "1", title: t.step1, desc: t.step1d },
    { n: "2", title: t.step2, desc: t.step2d },
    { n: "3", title: t.step3, desc: t.step3d },
  ];
}

// De vier thema's onder "Alles wat je salon nodig heeft" (AtFeatureThemes).
export function themesOf(lang) {
  const L = pick(lang);
  return [
    { id: "book", title: L("Geboekt worden", "Get booked", "Recibe reservas"),
      lead: L("Je eigen boekingspagina, dag en nacht open.", "Your own booking page, open day and night.", "Tu propia página de reservas, abierta día y noche."),
      points: [
        L("Jouw naam, logo, kleuren en foto's van je werk op vellu.cc/jouw-naam", "Your name, logo, colours and photos of your work at vellu.cc/your-name", "Tu nombre, logo, colores y fotos de tu trabajo en vellu.cc/tu-nombre"),
        L("Klanten kiezen zelf behandeling, medewerker en tijd, in het Nederlands, Engels of Spaans", "Clients pick the treatment, staff member and time themselves, in English, Dutch or Spanish", "Tus clientes eligen tratamiento, profesional y hora, en español, inglés o neerlandés"),
        L("Een wachtlijst voor als je vol zit", "A waiting list for when you're fully booked", "Lista de espera para cuando no quede sitio"),
        L("Vooruitbetalen of een no-show-vergoeding, als je dat wilt", "Prepayment or a no-show fee, if you want one", "Pago por adelantado o cargo por no presentarse, si lo quieres"),
      ] },
    { id: "paid", title: L("Betaald worden", "Get paid", "Cobra"),
      lead: L("0% commissie: wat je klant betaalt, is van jou.", "0% commission: what your client pays is yours.", "0% de comisión: lo que paga tu cliente es tuyo."),
      points: [
        L("Een vast bedrag per maand of per jaar, geen percentage per boeking", "One fixed price, monthly or yearly, no cut per booking", "Una cuota fija, mensual o anual, sin porcentaje por reserva"),
        L("Afrekenen met pin, contant, overschrijving of op rekening", "Check out by card, cash, bank transfer or on account", "Cobra con tarjeta, efectivo, transferencia o a cuenta"),
        // 20-12-2026: stond "gaat automatisch per mail"; bij een afspraak
        // verstuurt de salon de factuur zelf (knop), alleen een kassaverkoop met
        // e-mailadres gaat vanzelf.
        L("Vellu maakt de factuur; met één tik mail je hem naar je klant", "Vellu creates the invoice; email it to your client in one tap", "Vellu crea la factura; envíala por correo a tu cliente con un toque"),
        L("Omzet en rapporten, ook als Excel voor je boekhouder", "Revenue and reports, also as Excel for your accountant", "Ingresos e informes, también en Excel para tu gestor"),
      ] },
    { id: "keep", title: L("Klanten terug laten komen", "Keep clients coming back", "Haz que vuelvan"),
      lead: L("Vellu onthoudt alles en verstuurt de berichten.", "Vellu remembers everything and sends the messages.", "Vellu lo recuerda todo y envía los mensajes."),
      points: [
        L("Bevestiging, herinnering en follow-up gaan vanzelf per mail", "Confirmation, reminder and follow-up go out by email on their own", "Confirmación, recordatorio y seguimiento se envían solos por correo"),
        L("Na elk bezoek een verzoek om een review", "A review request after every visit", "Una solicitud de reseña después de cada visita"),
        L("Stempelkaart en verjaardagscodes", "Loyalty card and birthday codes", "Tarjeta de fidelidad y códigos de cumpleaños"),
        L("Per klant notities en advies van elk bezoek", "Notes and advice from every visit, per client", "Notas y consejos de cada visita, por cliente"),
      ] },
    { id: "run", title: L("Je salon runnen", "Run your salon", "Gestiona tu salón"),
      lead: L("Agenda, team en cijfers op één plek.", "Calendar, team and numbers in one place.", "Agenda, equipo y cifras en un solo lugar."),
      points: [
        // 20-12-2026: eigen login en de kassa zijn Professional (PLANS hieronder).
        L("Elke medewerker een eigen agenda en diensten, met Professional ook een eigen login", "Each staff member gets their own calendar and services, plus their own login on Professional", "Cada profesional con su propia agenda y servicios, y con Professional también su propio acceso"),
        L("Werkt als app op je telefoon, en je afspraken staan ook in je eigen agenda", "Works as an app on your phone, and your appointments show up in your own calendar too", "Funciona como app en tu móvil, y tus citas aparecen también en tu propio calendario"),
        L("Klanten en afspraken overzetten uit je oude systeem", "Bring your clients and appointments over from your old system", "Pasa tus clientes y citas desde tu sistema anterior"),
        L("Kassa, voorraad en kortingscodes (Professional)", "Till, stock and discount codes (Professional)", "Caja, inventario y códigos de descuento (Professional)"),
      ] },
  ];
}

// De twee abonnementen. Prijzen in euro's per maand; het jaar is 10x de
// maand ("2 maanden gratis"), zelfde bedragen als PLAN_PRICES in
// supabase/functions/create-subscription (daar wordt echt afgerekend).
// Prijzen, proefperiode en deze lijsten staan ook in public/llms.txt (voor
// AI-assistenten): wijzig je hier iets, pas dat bestand dan mee aan.
export const PLANS = [
  // Volledige lijsten (11-11-2026): Starter noemde maar zes dingen terwijl
  // stempelkaart, verjaardagscodes, aanbetaling, no-show-vergoeding,
  // wachtlijst, facturen en importeren ook in Starter zitten. Pro-only volgens
  // de code (isStarter/UpgradeCard): kassa en producten, analytics,
  // kortingscodes, nieuwsbrief, locaties, eigen login per
  // medewerker, meer dan 3 medewerkers, eigen lettertype. Wijzigt de
  // afscherming in OwnerApp, dan deze lijsten mee.
  // 30-11-2026: "Aanbetaling" klopte niet (alleen het hele bedrag vooraf,
  // geen deel) en Vellu int de no-show-vergoeding niet, die legt het vast.
  // "Facturen automatisch verstuurd" klopte ook niet: Vellu maakt de factuur,
  // de salon verstuurt hem zelf.
  { name: "Starter", price: 19, popular: false, features: {
    nl: ["Eigen boekingspagina in NL, EN en ES", "Bevestigingen en herinneringen per mail", "Reviews na elk bezoek", "Facturen automatisch aangemaakt", "Stempelkaart en verjaardagscodes", "Vooruitbetalen en no-showbeleid", "Wachtlijst", "Eigen branding & logo", "Tot 3 medewerkers", "Klanten en afspraken importeren", "Klantenlijst exporteren"],
    en: ["Your own booking page in EN, NL and ES", "Email confirmations and reminders", "Reviews after every visit", "Invoices created automatically", "Stamp card and birthday codes", "Prepayment and no-show policy", "Waitlist", "Custom branding & logo", "Up to 3 staff members", "Import clients and appointments", "Export your client list"],
    es: ["Tu página de reservas en ES, NL y EN", "Confirmaciones y recordatorios por correo", "Reseñas después de cada visita", "Facturas creadas automáticamente", "Tarjeta de sellos y códigos de cumpleaños", "Pago por adelantado y política de no-show", "Lista de espera", "Tu propia marca y logo", "Hasta 3 miembros del equipo", "Importa clientes y citas", "Exporta tu lista de clientes"] } },
  { name: "Professional", price: 35, popular: true, features: {
    nl: ["Alles van Starter +", "Onbeperkt medewerkers", "Eigen login per medewerker", "Kassa, productverkoop en voorraad", "Analytics-dashboard", "Kortingscodes", "Nieuwsbrief naar al je klanten", "Meerdere locaties", "Eigen lettertype op je pagina", "Prioriteit support"],
    en: ["Everything in Starter +", "Unlimited staff members", "Own login for each staff member", "Till, product sales and stock", "Analytics dashboard", "Discount codes", "Newsletter to all your clients", "Multiple locations", "Your own font on your page", "Priority support"],
    es: ["Todo lo de Starter +", "Miembros del equipo ilimitados", "Acceso propio para cada miembro", "Caja, venta de productos e inventario", "Panel de analíticas", "Códigos de descuento", "Boletín para todos tus clientes", "Varias ubicaciones", "Tu propia tipografía en tu página", "Soporte prioritario"] } },
];
export const yearlyTotalOf = (monthly) => monthly * 10;
// "= €15,83/maand": de jaarprijs per maand, zoals onder de prijs bij "Jaarlijks".
// Komma in nl/es, punt in het Engels ("€15.83/month"; tot 20-12-2026 overal komma).
export const yearlyPerMonthOf = (lang, monthly) => {
  const m = (yearlyTotalOf(monthly) / 12).toFixed(2);
  return textOf(lang).yearlyEquivalent.replace("{m}", lang === "nl" || lang === "es" ? m.replace(".", ",") : m);
};

// De twee regels onder de prijskaarten.
export function pricingOf(lang) {
  return {
    honest: lang === "nl"
      ? "Je betaalt nooit per boeking of per nieuwe klant. Bij Professional is je hele team inbegrepen, voor één prijs."
      : lang === "es"
      ? "Nunca pagas por reserva ni por cliente nuevo. Con Professional todo tu equipo está incluido por un solo precio."
      : "You never pay per booking or per new client. On Professional your whole team is included for one price.",
    note: lang === "nl"
      ? "Alle prijzen in euro's, incl. btw. Betaal je van buiten de eurozone? Je kaart rekent automatisch om."
      : lang === "es"
      ? "Todos los precios en euros, IVA incluido. ¿Pagas desde fuera de la zona euro? Tu tarjeta hace la conversión automáticamente."
      : "All prices in euros, incl. VAT. Paying from outside the eurozone? Your card converts automatically.",
  };
}

// Zes vragen i.p.v. tien (15-09: "te veel vragen, voeg samen"):
// wat+voor wie, kosten+commissie+verschil met platformen, proberen, team,
// herinneringen+annuleren, klanten meenemen. In drie talen (Spaans viel
// eerst terug op Engels, L3-09).
// Volgorde (11-11-2026): de overstap-vraag blijft de LAATSTE, de footerlink
// "Overstappen?" opent faqs.length - 1. Opzeggen = knop "Abonnement
// opzeggen" in het dashboard, toegang tot het einde van de betaalde periode
// (voorwaarden + OwnerApp); klanten boeken zonder account (book-appointment
// krijgt alleen naam/e-mail/telefoon, ClientApp kent geen login).
export function faqsOf(lang) {
  return lang === "es" ? [
    ["¿Qué es Vellu y para quién es?", "Vellu te da tu propia página de reservas en vellu.cc/tu-nombre. Los clientes reservan directamente contigo, sin intermediarios, y tú gestionas todo desde tu panel. Hecho para profesionales independientes de la belleza: manicuristas, artistas de pestañas, especialistas en cejas, peluquerías y salones, solos o con equipo."],
    ["¿Cuánto cuesta y por qué sin comisión?", "Starter cuesta €19 al mes y Professional €35 al mes. Precio fijo, 0% de comisión, sin costes ocultos: nunca pagas por reserva ni por cliente nuevo, y con Professional todo tu equipo está incluido. Además tienes tu propia página con tu marca en lugar de un perfil en un buscador: tus clientes siguen siendo tus clientes. Los precios de Vellu son en euros; en tu página de reservas tus clientes ven tus precios en la moneda de tu país."],
    ["¿Puedo probarlo primero, y qué pasa después?", "Sí. Cada salón nuevo empieza con 14 días de prueba gratis, o un mes si otro salón te ha invitado. Configura tu página, recibe reservas y después decide si sigues con Starter o Professional. Recibes un recordatorio tres días antes del final y otro el último día. Si no eliges nada, la prueba termina sin más; después aún puedes elegir un plan."],
    ["¿Puedo cancelar cuando quiera?", "Sí, directamente desde tu panel. No se te vuelve a cobrar y tu plan sigue activo hasta el final del periodo que ya has pagado."],
    ["¿Puede mi equipo gestionar su propia agenda?", "Sí. Con el plan Professional cada miembro del equipo tiene su propio acceso. Solo ve sus propias citas y gestiona sus propios servicios y horarios."],
    ["¿Reciben recordatorios los clientes y cómo cancelan?", "Sí, automáticamente: una confirmación al reservar, un recordatorio antes de la cita (por defecto 24 horas antes) y, después de la visita, un seguimiento que pide una reseña. Cancelan con el enlace de su correo de confirmación; tú decides hasta cuándo se puede."],
    ["¿Mis clientes necesitan una app o una cuenta?", "No. Tus clientes reservan en tu página desde su propio navegador, en el móvil o el ordenador. Rellenan su nombre y sus datos de contacto y reciben la confirmación por correo. Nada que descargar, ninguna cuenta que crear."],
    ["¿Puedo traer mis clientes y citas de otro sistema?", "Sí. Exporta tus clientes y próximas citas de tu sistema actual como Excel o CSV e impórtalos en tu panel. Lo ves todo antes de guardar y tus clientes no reciben una segunda confirmación. ¿No lo consigues? Contáctanos y te ayudamos gratis."],
  ] : lang === "nl" ? [
    ["Wat is Vellu, en voor wie is het?", "Vellu geeft jou je eigen boekingspagina op vellu.cc/jouw-naam. Klanten boeken direct bij jou, zonder tussenpartij, en jij beheert alles vanuit je dashboard. Gemaakt voor onafhankelijke beauty professionals: nail techs, lash artists, brow specialists, kappers en salons, solo of met een team."],
    ["Wat kost het, en waarom geen commissie?", "Starter is €19 per maand, Professional €35 per maand. Vast tarief, 0% commissie, geen verborgen kosten: je betaalt nooit per boeking of per nieuwe klant, en bij Professional is je hele team inbegrepen. Bovendien krijg je je eigen merkpagina in plaats van een profiel in een zoekplatform: jouw klanten blijven jouw klanten. De prijzen van Vellu zijn in euro's; op je boekingspagina zien je klanten jouw prijzen in de valuta van je land."],
    ["Kan ik het eerst uitproberen, en wat gebeurt er daarna?", "Ja. Elke nieuwe salon start met 14 dagen gratis proberen, of een maand als een andere salon je heeft uitgenodigd. Zet je pagina op, ontvang boekingen en kies daarna of je doorgaat met Starter of Professional. Drie dagen voor het einde en op de laatste dag krijg je een herinnering. Kies je niets, dan stopt de proef vanzelf; je kunt daarna alsnog een abonnement kiezen."],
    ["Kan ik op elk moment opzeggen?", "Ja, gewoon vanuit je dashboard. Je wordt daarna niet meer afgeschreven en je abonnement blijft actief tot het einde van de periode die je al hebt betaald."],
    ["Kunnen mijn medewerkers hun eigen agenda beheren?", "Ja. Met het Professional-plan krijgt elke medewerker een eigen login. Ze zien alleen hun eigen afspraken en beheren hun eigen diensten en werktijden."],
    ["Krijgen klanten herinneringen, en hoe annuleren ze?", "Ja, automatisch: een bevestiging bij het boeken, een herinnering vooraf (standaard 24 uur van tevoren) en na het bezoek een follow-up voor een review. Annuleren gaat via de link in hun bevestigingsmail; jij bepaalt tot wanneer dat kan."],
    ["Hebben mijn klanten een app of account nodig?", "Nee. Klanten boeken op jouw pagina in hun eigen browser, op hun telefoon of computer. Ze vullen hun naam en contactgegevens in en krijgen de bevestiging per mail. Niets downloaden, geen account aanmaken."],
    ["Kan ik mijn klanten en afspraken meenemen van een ander systeem?", "Ja. Exporteer je klanten en komende afspraken uit je huidige systeem als Excel of CSV en importeer ze in je dashboard. Je ziet alles voordat het wordt opgeslagen, en je klanten krijgen geen tweede bevestiging. Lukt het niet? Neem contact op en we helpen je gratis."],
  ] : [
    ["What is Vellu, and who is it for?", "Vellu gives you your own booking page at vellu.cc/your-name. Clients book directly with you, no middleman, and you manage everything from your dashboard. Built for independent beauty professionals: nail techs, lash artists, brow specialists, hairdressers and salons, solo or with a team."],
    ["What does it cost, and why no commission?", "Starter is €19 a month, Professional €35 a month. Fixed price, 0% commission, no hidden fees: you never pay per booking or per new client, and on Professional your whole team is included. And you get your own branded page instead of a profile in a marketplace: your clients stay your clients. Vellu's prices are in euros; on your booking page your clients see your prices in your country's currency."],
    ["Can I try it first, and what happens after?", "Yes. Every new salon starts with a 14-day free trial, or a month if another salon invited you. Set up your page, take bookings and then decide whether to continue with Starter or Professional. You get a reminder three days before the end and on the last day. If you don't choose, the trial simply stops; you can still pick a plan later."],
    ["Can I cancel anytime?", "Yes, straight from your dashboard. You won't be charged again, and your plan stays active until the end of the period you've already paid for."],
    ["Can my staff manage their own agenda?", "Yes. With the Professional plan, each staff member gets their own login. They only see their own appointments and manage their own services and hours."],
    ["Do clients get reminders, and how do they cancel?", "Yes, automatically: a confirmation when they book, a reminder beforehand (24 hours ahead by default), and a follow-up after the visit asking for a review. Cancelling goes through the link in their confirmation email; you set the cancellation deadline."],
    ["Do my clients need an app or an account?", "No. Clients book on your page in their own browser, on their phone or computer. They fill in their name and contact details and get the confirmation by email. Nothing to download, no account to create."],
    ["Can I bring my clients and appointments from another system?", "Yes. Export your clients and upcoming appointments from your current system as Excel or CSV and import them in your dashboard. You see everything before it's saved, and your clients don't get a second confirmation. Stuck? Contact us and we'll help for free."],
  ];
}

// De regel onder de vragen.
export function faqContactOf(lang) {
  return {
    lead: lang === "nl" ? "Nog vragen? Stel ze in de chat linksonder, of mail ons —" : lang === "es" ? "¿Aún tienes preguntas? Pregunta en el chat abajo a la izquierda, o escríbenos —" : "Still have questions? Ask in the chat bottom-left, or email us —",
    email: CONTACT_EMAIL,
    button: lang === "nl" ? "Neem contact op" : lang === "es" ? "Contáctanos" : "Contact us",
  };
}

// Finale: "14 dagen gratis" (zonder uitnodiging) en de geruststelling onder
// de knoppen; chip = de proefperiode die de bezoeker krijgt.
export const freeChipOf = (lang) => lang === "nl" ? "14 dagen gratis" : lang === "es" ? "14 días gratis" : "14 days free";
export function reassureOf(lang, freeChip) {
  return (lang === "nl"
    ? [freeChip, "0% commissie", "jouw klanten blijven jouw klanten"]
    : lang === "es"
      ? [freeChip, "0% de comisión", "tus clientes siguen siendo tuyos"]
      : [freeChip, "0% commission", "your clients stay yours"]
  ).join("  ·  ");
}

// Voet: wie er achter Vellu zit, en drie kolommen met links. id = welke
// klik LandingAtelier eraan hangt (soepel scrollen of binnen de app
// navigeren); zonder klik is het een gewone link.
export function footerOf(lang) {
  const L = pick(lang);
  const t = textOf(lang);
  return {
    about: {
      title: L("Over Vellu", "About Vellu", "Sobre Vellu"),
      text: L(
        "Je eigen boekingspagina, voor elke beautyprofessional: nail techs, lash artists, kappers en meer. Zonder commissie.",
        "Your own booking page, for every beauty professional: nail techs, lash artists, hairdressers and more. No commission.",
        "Tu propia página de reservas, para cada profesional de la belleza: manicuristas, lash artists, peluqueros y más. Sin comisiones."),
      madeBy: L("Gemaakt door", "Made by", "Creado por"),
      maker: { name: "Mirah Ventures", href: "https://mirahventures.com" },
      email: CONTACT_EMAIL,
    },
    columns: [
      { id: "salons", title: L("Voor salons", "For salons", "Para salones"), aria: L("Voor salons", "For salons", "Para salones"), links: [
        { id: "pricing", href: "#pricing", label: L("Prijzen", "Pricing", "Precios") },
        { id: "howItWorks", href: "#how-it-works", label: L("Hoe werkt het", "How it works", "Cómo funciona") },
        { id: "example", href: "/bloomstudio", label: L("Bekijk een voorbeeldpagina", "See an example page", "Ver una página de ejemplo") },
        { id: "switching", href: "#faq", label: L("Overstappen? Neem je klanten mee", "Switching? Bring your clients", "¿Te cambias? Trae a tus clientes") },
        { id: "signIn", href: "/owner", label: L("Inloggen", "Sign in", "Iniciar sesión") },
      ] },
      { id: "clients", title: L("Voor klanten", "For clients", "Para clientes"), aria: L("Voor klanten", "For clients", "Para clientes"), links: [
        { id: "finder", href: "#find-salon-section", label: L("Zoek een salon", "Find a salon", "Buscar un salón") },
      ], note: L(
        "Afspraak annuleren? Gebruik de link in je bevestigingsmail.",
        "Need to cancel? Use the link in your confirmation email.",
        "¿Necesitas cancelar? Usa el enlace de tu correo de confirmación.") },
      { id: "help", title: L("Hulp & info", "Help & info", "Ayuda e info"), aria: L("Hulp en info", "Help and info", "Ayuda e información"), links: [
        { id: "contact", href: "/contact", label: "Contact" },
        { id: "faq", href: "#faq", label: L("Veelgestelde vragen", "FAQ", "Preguntas frecuentes") },
        { id: "privacy", href: "/privacy", label: "Privacy" },
        { id: "terms", href: "/terms", label: t.terms },
        { id: "dpa", href: "/dpa", label: t.dpa },
      ] },
    ],
    company: "Mirah Ventures · KVK 42045867 · BTW NL005453873B29",
  };
}

// Alles in één keer, voor de HTML voor crawlers (src/homeStaticHtml.js).
export function homeCopy(lang) {
  return {
    seo: homeSeoOf(lang),
    t: textOf(lang),
    hero: heroOf(lang),
    marquee: marqueeOf(lang),
    showcase: showcaseOf(lang),
    steps: stepsOf(lang),
    themes: themesOf(lang),
    plans: PLANS,
    pricing: pricingOf(lang),
    faqs: faqsOf(lang),
    faqContact: faqContactOf(lang),
    freeChip: freeChipOf(lang),
    reassure: reassureOf(lang, freeChipOf(lang)),
    footer: footerOf(lang),
  };
}
