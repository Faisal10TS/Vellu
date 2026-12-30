// Vellu Service Worker — offline shell caching.
//
// Deliberately narrow: it only ever touches SAME-ORIGIN GET requests. The
// previous version cached every GET 200 it saw, which included cross-origin
// Supabase REST/auth responses — so a network blip could hand a stale API
// payload back to supabase-js as if it were fresh. API responses must come
// from the network or fail honestly.
//
// Bump CACHE_NAME on any change here: `activate` deletes every cache whose
// name doesn't match, which is how a poisoned cache gets cleared from
// already-installed clients.
// v4 (2026-08-27): purge caches die vergiftigd konden zijn — de SPA-rewrite
// gaf tot vandaag 200+index.html terug voor verdwenen /assets/-chunks, en die
// HTML werd hier onder de .js-URL gecachet (witte-scherm-incident).
// v5 (2026-12-29): tik op een melding opent die afspraak (zie notificationclick).
// v6 (2026-12-30): ook ?shellheal= is gewoon dezelfde pagina (zie samePage).
const CACHE_NAME = 'vellu-v6';
// Het briefje met de link van de aangetikte melding; zelfde namen in src/pushLink.js.
const NOTE_CACHE = 'vellu-open', NOTE_KEY = '/__open';

// ─── Web push (sinds 2026-08-22) ─────────────────────────────────────────
// De edge function send-push-notification stuurt een JSON-payload
// { title, body, url, tag }. Een push zonder zichtbare melding wordt door de
// browser afgestraft (abonnement kan worden ingetrokken), dus er is altijd een
// fallback-titel. Klik op de melding: zie notificationclick.
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  const title = data.title || 'Vellu';
  const options = {
    body: data.body || '',
    icon: '/icon-192-v2.png',
    badge: '/badge-96-v2.png',   // alleen de transparantie telt (Android-statusbalk)
    tag: data.tag || undefined,          // zelfde tag = melding vervangen i.p.v. stapelen
    renotify: !!data.tag,
    data: { url: data.url || '/owner' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const isOwnerApp = (client) => new URL(client.url).pathname.replace(/\/$/, '') === '/owner';

async function leaveNote(url) {
  const cache = await caches.open(NOTE_CACHE);
  await cache.put(NOTE_KEY, new Response(JSON.stringify({ url, at: Date.now() })));
}
// De app haalt het briefje weg zodra hij de afspraak opent.
async function noteTaken(ms) {
  for (const end = Date.now() + ms; Date.now() < end; await pause(100)) {
    if (!(await caches.match(NOTE_KEY, { cacheName: NOTE_CACHE }))) return true;
  }
  return false;
}

// Tik op een melding. Gaat hij over een afspraak (?appt=, zie src/pushLink.js)
// en staat de app al open, dan opent de app hem zelf: herladen zou een half
// ingevulde afspraak of kassabon weggooien. Pakt de app het briefje niet op (oudere versie,
// nog aan het opstarten op traag internet), dan gaat hij alsnog naar het adres.
// Geen Vellu open: nieuw venster.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/owner', self.location.origin).href;
  const forAppt = new URL(target).searchParams.has('appt');
  event.waitUntil((async () => {
    const [all, noted] = await Promise.all([
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }),
      forAppt ? leaveNote(target).then(() => true, () => false) : false,
    ]);
    const ours = all.filter((client) => new URL(client.url).origin === self.location.origin && 'focus' in client);
    const client = (forAppt && ours.find(isOwnerApp)) || ours[0];
    if (!client) {
      if (self.clients.openWindow) await self.clients.openWindow(target);
      return;
    }
    try { await Promise.race([client.focus(), pause(1500)]); } catch {}
    let latest = target;
    if (noted && isOwnerApp(client)) {
      client.postMessage({ type: 'vellu-open' });
      // Samen met de focus hierboven onder de 10 s die een iPhone hiervoor geeft.
      if (await noteTaken(5000)) return;
      // Kwam er intussen een tweede tik, dan ligt het briefje daarvan er: die telt.
      try { latest = (await (await caches.match(NOTE_KEY, { cacheName: NOTE_CACHE })).json()).url; } catch {}
      // Eerst zelf het briefje weghalen: pakte de app het op het laatste moment
      // toch, dan niet alsnog herladen.
      if (!(await (await caches.open(NOTE_CACHE)).delete(NOTE_KEY))) return;
    }
    try {
      if ('navigate' in client) { await client.navigate(latest); return; }
    } catch {}
    // Navigeren kan hier niet: het briefje blijft klaarliggen tot de app weer in beeld komt.
    if (noted) await leaveNote(latest).catch(() => {});
  })());
});

// Install — cache the app shell.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(['/', '/owner']).catch(() => {}))
  );
  self.skipWaiting();
});

// Activate — drop every older cache (including the over-eager 'vellu-v1').
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== NOTE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Fetch — network-first for same-origin GETs, cache only as an offline
// fallback. Anything else (cross-origin, POST, auth, API) is left entirely
// alone so the browser handles it natively.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch { return; }
  if (url.origin !== self.location.origin) return;   // never touch Supabase et al
  if (url.pathname.startsWith('/api/')) return;      // our own serverless routes

  // ?appt= (tik op een melding) en ?shellheal= (herladen door index.html) zijn
  // dezelfde pagina zonder dat stukje: niet elke keer een eigen kopie bewaren, en
  // zonder internet de kopie van die pagina geven, niet een oude startpagina.
  const samePage = url.searchParams.has('appt') || url.searchParams.has('shellheal');
  event.respondWith((async () => {
    try {
      const response = await fetch(req);
      // Only cache real, complete same-origin responses. `basic` excludes
      // opaque/CORS results; a 206 partial would corrupt the cache.
      if (response && response.status === 200 && response.type === 'basic' && !samePage) {
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
      }
      return response;
    } catch (err) {
      const cached = await caches.match(samePage ? url.pathname : req);
      if (cached) return cached;
      // A navigation with nothing cached still has to render something — fall
      // back to the app shell so the SPA can boot and show its own login/error
      // state. NEVER resolve to undefined: respondWith(undefined) becomes a
      // hard NetworkError with no browser fallback, which is how a transient
      // blip turned into a permanently blank screen.
      if (req.mode === 'navigate') {
        const shell = await caches.match('/');
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
