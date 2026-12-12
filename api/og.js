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
    const r = await fetch(shellUrl(req), { headers: { 'user-agent': 'vellu-og-shell' } });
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
    const r = await fetch(url, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } });
    if (!r.ok) return null;
    const rows = await r.json();
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  } catch { return null; }
}

async function loadCardSalon(token) {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/loyalty_card_info`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_token: token }),
    });
    if (!r.ok) return null;
    const d = await r.json();
    const slug = String(d?.salon?.slug || '');
    return (d?.status === 'ok' || d?.status === 'off') && SLUG_RE.test(slug) ? slug : null;
  } catch { return null; }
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

function metaFor(salon, slug) {
  const name = String(salon.business_name || '').trim() || 'Salon';
  const city = String(salon.city || '').split(',').pop().trim();
  const cc = salon.country_code || 'NL';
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
  const card = String((req.query && req.query.card) || '').toLowerCase();
  const isCard = CARD_RE.test(card);
  // Stempelkaart: eerst de salon achter het token, dan haar gewone gegevens.
  const slug = isCard ? null : String((req.query && req.query.slug) || '');
  const cardSlugP = isCard ? loadCardSalon(card) : Promise.resolve(null);
  const [shell, salon] = await Promise.all([
    loadShell(req),
    isCard ? cardSlugP.then((cs) => (cs ? loadSalon(cs) : null)) : SLUG_RE.test(slug) ? loadSalon(slug) : Promise.resolve(null),
  ]);
  const m = salon ? (isCard ? cardMetaFor(salon, card, String((req.query && req.query.l) || '')) : metaFor(salon, slug)) : null;
  // Een stempelkaart hoort nooit in een zoekmachine, ook niet als de salon
  // niet te vinden was.
  if (isCard) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const html = shell ? (m ? inject(shell, m) : shell) : minimal(m);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  // Kort in de CDN: een nieuwe salonfoto staat binnen tien minuten in het
  // voorbeeld. De browser zelf bewaart niets (zelfde als index.html).
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=600');
  res.status(200).send(html);
}
