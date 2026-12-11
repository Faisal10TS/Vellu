// api/boot-theme.js — thema van het opstartscherm voor een salonpagina
// (11-12-2026).
//
// WAAROM
// Het opstartscherm (index.html) wordt geverfd voordat de app of de
// salongegevens er zijn. Bij een terugkerende bezoeker staat het thema van de
// salon in localStorage (vellu-boot:<slug>, gezet door ClientApp), maar een
// nieuwe klant zag eerst het standaardthema (donker) en daarna sprong de
// pagina naar de lichte boekingspagina van de salon.
//
// HOE
// Het head-script in index.html schrijft bij een eerste bezoek
// <script src="/api/boot-theme?s=<slug>"> in de pagina (document.write). Dat
// script houdt de eerste verf vast tot het geladen is en roept
// window.__vlBoot("light" | "dark" | "auto") aan; "auto" kiest het head-script
// zelf aan de hand van het apparaat. Onbekende salon, gedeactiveerde salon,
// geen thema of een storing: een leeg script, en het scherm blijft zoals het
// was. Het antwoord staat in de CDN-cache (een thema wijzigt zelden), zodat
// de klant er meestal maar enkele tientallen milliseconden op wacht.
// Regio dub1 (vercel.json): naast Supabase (eu-west-1), want bij een lege
// cache wacht de eerste verf op de hele heen-en-weer.

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://pqvovkwqkapmpibktpwb.supabase.co';
const SUPABASE_KEY = process.env.VITE_SUPABASE_KEY || 'sb_publishable_9a56u0YAwjJFjeQ6AGpJeg_qrzPnl0k';
const SLUG_RE = /^[a-z0-9-]{1,80}$/;
const THEMES = new Set(['light', 'dark', 'auto']);
// Langer wachten dan dit houdt de eerste verf te lang vast: dan liever het
// standaardthema.
const TIMEOUT_MS = 1000;

async function loadTheme(slug) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const url = `${SUPABASE_URL}/rest/v1/public_salons?select=booking_theme&slug=eq.${encodeURIComponent(slug)}&deactivated=eq.false&limit=1`;
    const r = await fetch(url, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }, signal: ctrl.signal });
    if (!r.ok) return { ok: false, theme: null };
    const rows = await r.json();
    const theme = Array.isArray(rows) && rows[0] ? rows[0].booking_theme : null;
    return { ok: true, theme: THEMES.has(theme) ? theme : null };
  } catch {
    return { ok: false, theme: null };
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const slug = String((req.query && req.query.s) || '').toLowerCase();
  if (!SLUG_RE.test(slug)) {
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=86400');
    return res.status(200).send('');
  }
  const { ok, theme } = await loadTheme(slug);
  // Browser: altijd opnieuw vragen (max-age=0). CDN: 1 minuut vers, daarna tot
  // een dag lang nog één keer de oude versie terwijl op de achtergrond de
  // nieuwe wordt opgehaald. Kort, zodat een salon die van thema wisselt dat
  // snel ziet; lang genoeg dat een rustige salon zelden op een lege cache
  // wacht. Een storing nooit bewaren.
  res.setHeader('Cache-Control', ok ? 'public, max-age=0, s-maxage=60, stale-while-revalidate=86400' : 'no-store');
  return res.status(200).send(theme ? `window.__vlBoot&&window.__vlBoot(${JSON.stringify(theme)});` : '');
}
