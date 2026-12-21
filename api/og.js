// api/og.js — linkvoorbeeld van een salonpagina voor WhatsApp, Facebook,
// Instagram-DM's, Slack enzovoort (L3-14).
//
// WAAROM
// Linkvoorbeeld-bots draaien geen JavaScript. Ze zagen voor vellu.cc/<salon>
// alleen de vaste tags uit index.html ("Vellu - Jouw salon. Jouw regels."),
// want de salonnaam en -foto zet de app pas in de browser (useSEO).
//
// HOE
// vercel.json herschrijft /:slug naar deze functie ALLEEN als de user-agent
// een bekende linkvoorbeeld-bot of (sinds 11-11-2026) zoekmachine is
// (Googlebot, Bingbot, ...): die kregen anders in de ruwe HTML de canonical
// van de homepage. Mensen krijgen gewoon de SPA. Deze functie
// haalt de echte index.html van dezelfde site op en vervangt daarin titel,
// beschrijving, canonical en de og:/twitter:-tags door die van de salon. Er
// is dus geen doorverwijzing: komt er toch een mens langs met zo'n
// user-agent, dan laadt de gewone app (geen lus). Onbekende salon, Vellu's
// eigen pagina's (/owner, /privacy, ...) of een storing: index.html
// ongewijzigd, precies zoals nu (zonder canonical; die zet de pagina zelf).
// Adressen altijd met www: vellu.cc verwijst door naar www.vellu.cc, en daar
// woont ook de inlogsessie (localStorage is per domein).
//
// DE PAGINA ZELF VOOR AI-CRAWLERS (20-12-2026)
// AI-crawlers (GPTBot, ClaudeBot, PerplexityBot, ...; lijst in vercel.json)
// draaien ook geen JavaScript en zagen in <div id="root"> alleen het woord
// "vellu" van het laadscherm. Voor een salonpagina zet deze functie daar nu de
// pagina zelf in als gewone HTML (src/salonStaticHtml.js: naam, plaats,
// beoordeling, diensten met prijs en duur, openingstijden, contact, adres) en
// in de <head> het JSON-LD-blok dat de app ook zet (zelfde id, zelfde
// salonLdOf). Pariteit: dezelfde functies als de pagina, dus dezelfde inhoud;
// anders is het cloaking. Taal: dezelfde regel als App.jsx voor een nieuwe
// bezoeker (eerste taal uit Accept-Language, zoals navigator.language), zonder
// taalvoorkeur de taal van de markt (die van de <head> hieronder); daarom
// "Vary: Accept-Language". Demosalon: geen pagina-inhoud (verzonnen reviews,
// en de pagina zegt nergens dat het een demo is). Alleen salons die ook in de
// sitemap en de salonzoeker staan (abonnement active/trialing); de rest,
// gedeactiveerde en onbekende salons houden precies het oude antwoord. Extra
// data via dezelfde publieke views en anon key, samen hooguit
// PAGE_TIMEOUT_MS; elke fout of time-out geeft het oude antwoord. De eerste
// query (public_salons) levert ook de rij voor de metatags, dus geen tweede
// keer dezelfde salon ophalen (loadSalon alleen nog bij een fout of time-out,
// en voor de stempelkaart). Functie in dub1 (vercel.json), naast Supabase.
//
// DE HOMEPAGE VOOR AI-CRAWLERS (?home=1, 20-12-2026)
// "/" komt rechtstreeks uit dist/index.html, vóór de rewrites in vercel.json.
// Daarom stuurt middleware.js een bot-user-agent voor "/" hierheen (zelfde
// botlijst als de /:slug-regel in vercel.json; wijzig ze samen). Antwoord:
// index.html met Engelse titel, beschrijving, canonical en <html lang="en">,
// in <div id="root"> de homepage als gewone HTML (src/homeStaticHtml.js:
// dezelfde tekst als LandingAtelier.jsx, uit landingCopy.js) en in de <head>
// hetzelfde JSON-LD-blok als de app (id "vellu-ld", homeSchema.js). De
// og:/twitter:-tags blijven die van index.html (het linkvoorbeeld van
// vellu.cc verandert dus niet). Geen salonzoeker, geen aantallen. Elke fout:
// index.html ongewijzigd. Deze functie haalt zelf /index.html op (niet "/")
// met user-agent vellu-og-shell, dus middleware.js stuurt die nooit terug
// hierheen. Lukt het niet, dan bewaart de CDN niets (no-store); zonder
// index.html een 503 met Retry-After, zodat een crawler later terugkomt in
// plaats van een kale pagina op te slaan.

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://pqvovkwqkapmpibktpwb.supabase.co';
const SUPABASE_KEY = process.env.VITE_SUPABASE_KEY || 'sb_publishable_9a56u0YAwjJFjeQ6AGpJeg_qrzPnl0k';
const SLUG_RE = /^[a-z0-9-]{1,80}$/;
// Stempelkaart van een klant (12-12-2026): /card/<token>. Het voorbeeld toont
// alleen de salon (naam, foto), nooit stempels, code of iets van de klant:
// zo'n link wordt ook in groepsgesprekken gedeeld. Altijd noindex.
const CARD_RE = /^[0-9a-f]{64}$/;
// Zelfde markten als de app (ownerLangFor): daar is de pagina Nederlands.
const NL_MARKETS = new Set(['NL', 'BE', 'AW', 'CW', 'SX', 'BQ']);
// Spaanstalige markten: vandaag alleen Spanje (COUNTRIES in shared.jsx);
// uitbreiden als er Spaanstalige landen bijkomen. De rest krijgt Engels.
const ES_MARKETS = new Set(['ES']);
const OG_LOCALES = { nl: 'nl_NL', en: 'en_US', es: 'es_ES' };
// Vellu-plaatje voor een salon zonder eigen foto. index.html heeft sinds
// 15-11-2026 het Engelse plaatje; een salon uit een NL-markt houdt het
// Nederlandse, zodat haar voorbeeld helemaal Nederlands blijft. v4 sinds
// 12-12-2026 (Oswald-kop + huidige voorbeeldtelefoon), was v3/v2.
const OG_DEFAULT = { nl: 'https://www.vellu.cc/og-image-v4-nl.png', other: 'https://www.vellu.cc/og-image-v4.png' };
const defaultImage = (lang) => (lang === 'nl' ? OG_DEFAULT.nl : OG_DEFAULT.other);
// Pagina-inhoud voor crawlers: hooguit zo lang op Supabase wachten, daarna het
// oude antwoord. Alleen deze abonnementen (zelfde filter als api/sitemap.js en
// de salonzoeker).
const PAGE_TIMEOUT_MS = 2500;
// index.html van de eigen site: hooguit zo lang wachten.
const SHELL_TIMEOUT_MS = 3000;
const LIVE_PLANS = new Set(['active', 'trialing']);

const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function shellUrl(req) {
  // Alleen onze eigen domeinen (en Vercel-previews); nooit een willekeurige
  // Host-header volgen.
  const h = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  const host = (h === 'vellu.cc' || h === 'www.vellu.cc' || /^[a-z0-9-]+\.vercel\.app$/.test(h)) ? h : 'www.vellu.cc';
  return `https://${host}/index.html`;
}

async function loadShell(req) {
  try {
    const r = await fetch(shellUrl(req), { headers: { 'user-agent': 'vellu-og-shell' }, signal: AbortSignal.timeout(SHELL_TIMEOUT_MS) });
    if (!r.ok) return null;
    const html = await r.text();
    return html.includes('<div id="root">') ? html : null;
  } catch { return null; }
}

async function loadSalon(slug) {
  try {
    // Gedeactiveerde salon (23-10-2026): deactivated=eq.false, dus geen rij en
    // daarmee het gewone Vellu-voorbeeld, net als bij een onbekende salon.
    const url = `${SUPABASE_URL}/rest/v1/public_salons?select=business_name,city,country_code,cover_image_url,logo_url,is_demo&slug=eq.${encodeURIComponent(slug)}&deactivated=eq.false&limit=1`;
    // Met time-out: hangt Supabase, dan gewoon het Vellu-voorbeeld.
    const r = await fetch(url, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }, signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) });
    if (!r.ok) return null;
    const rows = await r.json();
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  } catch { return null; }
}

async function getRows(path, signal) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }, signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const rows = await r.json();
  if (!Array.isArray(rows)) throw new Error('no rows');
  return rows;
}

// Alles wat de boekingspagina toont, met dezelfde queries als App.jsx (de
// diensten met services.visible, reviews, actieve medewerkers met hun
// diensten, actieve vestigingen). Antwoord:
//   { row, reviews, staff, locations }  pagina-inhoud erbij
//   { row }        salon gevonden (voor de metatags), maar geen inhoud: demo
//                  of abonnement niet active/trialing
//   { row, partial: true }  live salon, maar de tweede ronde mislukte of was
//                  te laat (dan bewaart de CDN het antwoord niet)
//   { row: null }  geen salon met deze slug (of gedeactiveerd)
//   null           de eerste query mislukte of was te laat: loadSalon
async function loadPage(slug) {
  const ctl = new AbortController();
  let timer;
  let first = null;
  const deadline = new Promise((resolve) => { timer = setTimeout(() => { ctl.abort(); resolve(null); }, PAGE_TIMEOUT_MS); });
  const work = (async () => {
    const rows = await getRows(`public_salons?select=*,services(*,service_variants(*))&slug=eq.${encodeURIComponent(slug)}&deactivated=eq.false&services.visible=eq.true&limit=1`, ctl.signal);
    first = { row: rows[0] || null };
    const row = first.row;
    if (!row || !row.id || row.is_demo === true || !LIVE_PLANS.has(row.subscription_status)) return first;
    const id = encodeURIComponent(row.id);
    const [reviews, staff, locations] = await Promise.all([
      getRows(`public_reviews?select=rating&owner_id=eq.${id}&order=created_at.desc`, ctl.signal),
      getRows(`public_staff?select=*,staff_services(service_id)&owner_id=eq.${id}&active=eq.true&order=position`, ctl.signal),
      getRows(`locations?select=*&owner_id=eq.${id}&active=eq.true&order=position`, ctl.signal),
    ]);
    return { row, reviews, staff, locations };
  })().catch(() => null);
  try { return (await Promise.race([work, deadline])) || (first ? { ...first, partial: true } : null); } finally { clearTimeout(timer); }
}

// Slug van de salon achter een stempelkaart. null = geen (geldige) kaart;
// undefined = fout of time-out (dan bewaart de CDN het antwoord niet).
async function loadCardSalon(token) {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/loyalty_card_info`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_token: token }),
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
    });
    if (!r.ok) return undefined;
    const d = await r.json();
    const slug = String(d?.salon?.slug || '');
    return (d?.status === 'ok' || d?.status === 'off') && SLUG_RE.test(slug) ? slug : null;
  } catch { return undefined; }
}

function cardMetaFor(salon, token, langParam) {
  const name = String(salon.business_name || '').trim() || 'Salon';
  const cc = salon.country_code || 'NL';
  const lang = ['nl', 'en', 'es'].includes(langParam) ? langParam : NL_MARKETS.has(cc) ? 'nl' : ES_MARKETS.has(cc) ? 'es' : 'en';
  const title = lang === 'nl' ? `Stempelkaart · ${name}` : lang === 'es' ? `Tarjeta de fidelidad · ${name}` : `Loyalty card · ${name}`;
  const description = lang === 'nl' ? `Bekijk je stempels en je korting bij ${name}.`
    : lang === 'es' ? `Mira tus sellos y tu descuento en ${name}.`
    : `See your stamps and your discount at ${name}.`;
  const img = [salon.cover_image_url, salon.logo_url].find((u) => typeof u === 'string' && /^https:\/\//.test(u)) || '';
  return { title, description, url: `https://www.vellu.cc/card/${token}`, image: img, lang, demo: false, noindex: true };
}

// Tot 21-12-2026 sloeg aanmelden zonder plaats "Nederland" op als plaats, ook
// voor een salon buiten Nederland. Bij oude profielen daar weglaten (zelfde
// regel als salonNamePlace in src/salonPage.js).
const NL_FILLER = /^(nederland|netherlands|the netherlands|holland)$/i;

function metaFor(salon, slug) {
  const name = String(salon.business_name || '').trim() || 'Salon';
  const cc = salon.country_code || 'NL';
  const parts = String(salon.city || '').split(',').map((p) => p.trim())
    .filter((p) => p && !(cc !== 'NL' && NL_FILLER.test(p)));
  const city = parts.pop() || '';
  const lang = NL_MARKETS.has(cc) ? 'nl' : ES_MARKETS.has(cc) ? 'es' : 'en';
  const description = lang === 'nl'
    ? `Boek een afspraak bij ${name}${city ? ` in ${city}` : ''}. Online boeken, geen commissie.`
    : lang === 'es'
    ? `Reserva una cita en ${name}${city ? ` en ${city}` : ''}. Reserva online, sin comisiones.`
    : `Book an appointment at ${name}${city ? ` in ${city}` : ''}. Book online, no commission.`;
  const img = [salon.cover_image_url, salon.logo_url].find((u) => typeof u === 'string' && /^https:\/\//.test(u)) || '';
  return { title: `${name} | Vellu`, description, url: `https://www.vellu.cc/${slug}`, image: img, lang, demo: salon.is_demo === true };
}

// og:locale volgt de taal van de beschrijving; de andere twee talen van de
// pagina (taalkeuze bovenaan) staan als alternatief.
function localeTags(lang) {
  const main = OG_LOCALES[lang] || OG_LOCALES.nl;
  return [`<meta property="og:locale" content="${main}" />`]
    .concat(Object.values(OG_LOCALES).filter((v) => v !== main).map((v) => `<meta property="og:locale:alternate" content="${v}" />`));
}

// Vervangt een bestaande tag of voegt hem vóór </head> toe. Met een functie
// als vervanging, zodat een "$" in een salonnaam niets betekent.
function setTag(html, re, tag) {
  if (re.test(html)) return html.replace(re, () => tag);
  return html.replace('</head>', () => `  ${tag}\n  </head>`);
}

function inject(html, m) {
  let out = html;
  out = setTag(out, /<title>[\s\S]*?<\/title>/i, `<title>${esc(m.title)}</title>`);
  out = setTag(out, /<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${esc(m.description)}" />`);
  out = setTag(out, /<link\s+rel="canonical"[^>]*>/i, `<link rel="canonical" href="${esc(m.url)}" />`);
  out = setTag(out, /<meta\s+property="og:url"[^>]*>/i, `<meta property="og:url" content="${esc(m.url)}" />`);
  out = setTag(out, /<meta\s+property="og:title"[^>]*>/i, `<meta property="og:title" content="${esc(m.title)}" />`);
  out = setTag(out, /<meta\s+property="og:description"[^>]*>/i, `<meta property="og:description" content="${esc(m.description)}" />`);
  out = setTag(out, /<meta\s+name="twitter:title"[^>]*>/i, `<meta name="twitter:title" content="${esc(m.title)}" />`);
  out = setTag(out, /<meta\s+name="twitter:description"[^>]*>/i, `<meta name="twitter:description" content="${esc(m.description)}" />`);
  // Eerst de oude alternatieven weg, dan staat alleen og:locale zelf nog.
  out = out.replace(/\s*<meta\s+property="og:locale:alternate"[^>]*>/gi, '');
  out = setTag(out, /<meta\s+property="og:locale"[^>]*>/i, localeTags(m.lang).join('\n    '));
  out = out.replace(/<html\s+lang="[^"]*"/i, () => `<html lang="${m.lang}"`);
  // Demosalon (Bloom Studio, 12-11-2026): verzonnen reviews, dus de
  // zoekmachines krijgen noindex al in de ruwe HTML (de app zet het daarna
  // ook). Linkvoorbeelden in WhatsApp e.d. blijven gewoon werken.
  if (m.demo || m.noindex) out = setTag(out, /<meta\s+name="robots"[^>]*>/i, '<meta name="robots" content="noindex" />');
  if (m.image) {
    out = setTag(out, /<meta\s+property="og:image"\s[^>]*>/i, `<meta property="og:image" content="${esc(m.image)}" />`);
    out = setTag(out, /<meta\s+name="twitter:image"[^>]*>/i, `<meta name="twitter:image" content="${esc(m.image)}" />`);
    // De vaste afmetingen horen bij og-image.png, niet bij de salonfoto.
    out = out.replace(/\s*<meta\s+property="og:image:(?:width|height)"[^>]*>/gi, '');
  } else {
    // Geen eigen foto: het Vellu-plaatje in de taal van de pagina (zelfde
    // afmetingen, 1200x630, dus width/height blijven staan).
    const img = defaultImage(m.lang);
    out = setTag(out, /<meta\s+property="og:image"\s[^>]*>/i, `<meta property="og:image" content="${esc(img)}" />`);
    out = setTag(out, /<meta\s+name="twitter:image"[^>]*>/i, `<meta name="twitter:image" content="${esc(img)}" />`);
  }
  return out;
}

// Vervangt de inhoud van <div id="root"> (het laadscherm) door inner. null als
// het laadscherm er niet precies zo staat als verwacht: dan niets aanraken.
function replaceRoot(html, inner) {
  const open = '<div id="root">';
  const i = html.indexOf(open);
  if (i < 0 || html.indexOf(open, i + 1) >= 0) return null;
  const re = /<div\b|<\/div>/gi;
  re.lastIndex = i + open.length;
  let depth = 0;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[0][1] !== '/') { depth++; continue; }
    if (depth > 0) { depth--; continue; }
    const old = html.slice(i + open.length, m.index);
    if (!old.includes('id="vl-boot-static"')) return null;
    return html.slice(0, i + open.length) + inner + html.slice(m.index);
  }
  return null;
}

// Eerste taal uit Accept-Language, met dezelfde regel als App.jsx voor
// navigator.language (langFromBrowser); zonder voorkeur de markttaal.
function visitorLang(req, fallback, langFromBrowser) {
  const first = String(req.headers['accept-language'] || '').split(',')[0].split(';')[0].trim();
  return (first && first !== '*' ? langFromBrowser(first) : null) || fallback;
}

// De pagina zelf in de HTML (zie bovenaan). null = oude antwoord houden.
async function withSalonPage(html, page, req, m) {
  try {
    const [{ pageSalonOf, salonMainHtml, salonLdTextOf }, { langFromBrowser }] = await Promise.all([
      import('../src/salonStaticHtml.js'),
      import('../src/salonPage.js'),
    ]);
    const salon = pageSalonOf(page);
    const out = replaceRoot(html, salonMainHtml(salon, visitorLang(req, m.lang, langFromBrowser)));
    if (!out) return null;
    const ld = salonLdTextOf(salon);
    if (!ld || out.includes('id="vl-salon-ld"')) return out;
    return out.replace('</head>', () => `  <script type="application/ld+json" id="vl-salon-ld">${ld}</script>\n  </head>`);
  } catch { return null; }
}

// De homepage in de HTML (zie bovenaan, ?home=1). null = index.html houden.
async function withHomePage(html) {
  try {
    const { homeMainHtml, homeMetaOf, homeLdTextOf } = await import('../src/homeStaticHtml.js');
    const m = homeMetaOf('en');
    let out = setTag(html, /<title>[\s\S]*?<\/title>/i, `<title>${esc(m.title)}</title>`);
    out = setTag(out, /<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${esc(m.description)}" />`);
    out = setTag(out, /<link\s+rel="canonical"[^>]*>/i, `<link rel="canonical" href="${esc(m.url)}" />`);
    out = out.replace(/<html\s+lang="[^"]*"/i, () => `<html lang="${m.lang}"`);
    out = replaceRoot(out, homeMainHtml(m.lang));
    if (!out) return null;
    if (out.includes('id="vellu-ld"')) return out;
    return out.replace('</head>', () => `  <script type="application/ld+json" id="vellu-ld">${homeLdTextOf(m.lang)}</script>\n  </head>`);
  } catch { return null; }
}

// Zonder index.html: kale tags met een gewone link (zelfde als bij een
// salon), met de Engelse titel en beschrijving van de homepage.
async function homeMinimal() {
  try {
    const { homeMetaOf } = await import('../src/homeStaticHtml.js');
    return minimal({ ...homeMetaOf('en'), image: '', demo: false });
  } catch { return minimal(null); }
}

async function sendHome(req, res) {
  const shell = await loadShell(req);
  const full = shell ? await withHomePage(shell) : null;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (full) {
    // Na tien minuten nog een dag de vorige versie geven terwijl de CDN op de
    // achtergrond ververst (of als deze functie faalt): "/" valt dan nooit
    // terug op een fout voor zoekmachines.
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400, stale-if-error=86400');
    return res.status(200).send(full);
  }
  // Mislukt: niets bewaren. index.html zelf kan gewoon (de app start); zonder
  // index.html een 503, zodat een crawler later terugkomt.
  res.setHeader('Cache-Control', 'no-store');
  if (shell) return res.status(200).send(shell);
  res.setHeader('Retry-After', '60');
  return res.status(503).send(await homeMinimal());
}

function minimal(m) {
  // Alleen als index.html zelf niet te halen was: kale tags plus een gewone
  // link (geen automatische doorverwijzing).
  const t = m ? m.title : 'Vellu';
  const d = m ? m.description : '';
  const u = m ? m.url : 'https://www.vellu.cc/';
  const lang = (m && m.lang) || 'nl';
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<title>${esc(t)}</title>
<meta name="description" content="${esc(d)}">
<link rel="canonical" href="${esc(u)}">
${m && (m.demo || m.noindex) ? '<meta name="robots" content="noindex">\n' : ''}<meta property="og:type" content="website">
<meta property="og:site_name" content="Vellu">
${localeTags(lang).join('\n')}
<meta property="og:url" content="${esc(u)}">
<meta property="og:title" content="${esc(t)}">
<meta property="og:description" content="${esc(d)}">
<meta property="og:image" content="${esc((m && m.image) || (m ? defaultImage(lang) : OG_DEFAULT.other))}">
</head>
<body><a href="${esc(u)}">${esc(t)}</a></body>
</html>`;
}

export default async function handler(req, res) {
  // De homepage voor bots (middleware.js).
  if (req.query && req.query.home === '1' && !req.query.slug && !req.query.card) return sendHome(req, res);
  const card = String((req.query && req.query.card) || '').toLowerCase();
  const isCard = CARD_RE.test(card);
  // Stempelkaart: eerst de salon achter het token, dan haar gewone gegevens.
  const slug = isCard ? null : String((req.query && req.query.slug) || '');
  const cardSlugP = isCard ? loadCardSalon(card) : Promise.resolve(null);
  // De pagina-inhoud voor crawlers, tegelijk met de rest (eigen time-out).
  const pageP = !isCard && SLUG_RE.test(slug) ? loadPage(slug) : Promise.resolve(null);
  // Salonrij uit loadPage; alleen als die mislukte of te laat was loadSalon.
  const [shell, salon] = await Promise.all([
    loadShell(req),
    isCard ? cardSlugP.then((cs) => (cs ? loadSalon(cs) : null))
      : SLUG_RE.test(slug) ? pageP.then((p) => (p ? p.row : loadSalon(slug)))
      : Promise.resolve(null),
  ]);
  const m = salon ? (isCard ? cardMetaFor(salon, card, String((req.query && req.query.l) || '')) : metaFor(salon, slug)) : null;
  // Een stempelkaart hoort nooit in een zoekmachine, ook niet als de salon
  // niet te vinden was.
  if (isCard) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  let html = shell ? (m ? inject(shell, m) : shell) : minimal(m);
  // Live salon waarvan de pagina-inhoud niet lukte (tweede ronde mislukt, of
  // de eerste query mislukt en loadSalon als terugval): niet bewaren, zodat de
  // volgende crawler het opnieuw probeert in plaats van tien minuten de kale
  // versie te krijgen.
  const pageNow = !isCard && SLUG_RE.test(slug) ? await pageP : undefined;
  const cardFailed = isCard && (await cardSlugP) === undefined;
  const degraded = !shell || cardFailed || pageNow === null || (pageNow && pageNow.partial === true);
  if (shell && m && !isCard) {
    const page = pageNow;
    const full = page && page.reviews ? await withSalonPage(html, page, req, m) : null;
    if (full) {
      html = full;
      // De tekst volgt de taal van de bezoeker: de CDN bewaart per taal.
      res.setHeader('Vary', 'Accept-Language');
    }
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  // Kort in de CDN: een nieuwe salonfoto staat binnen tien minuten in het
  // voorbeeld. De browser zelf bewaart niets (zelfde als index.html). Iets
  // mislukt (index.html, kaart-RPC, salongegevens of de verrijking): helemaal
  // niet bewaren (zie hierboven), de volgende aanvraag probeert het opnieuw.
  res.setHeader('Cache-Control', degraded ? 'no-store' : 'public, max-age=0, s-maxage=600');
  res.status(200).send(html);
}
