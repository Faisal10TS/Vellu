// Tik op een melding op de telefoon = die afspraak open in de agenda
// (29-12-2026, idee van een salon). De melding draagt een link mee:
//   /owner?appt=<afspraak-id>&date=<jjjj-mm-dd>
// (book-appointment, cancel-appointment, prepay-watch). De datum is er voor als
// de afspraak intussen weg is: dan opent in elk geval de goede dag.
//
// De link komt op twee manieren binnen:
//  1. in de adresbalk, als de melding de app opent;
//  2. als briefje in de cache van de telefoon, dat public/sw.js bij elke tik
//     neerlegt. Zo hoeft een app die al openstaat niet te herladen (een half
//     ingevulde afspraak of kassabon blijft staan), en komt de link ook aan op
//     iPhones die bij het openen het adres vergeten en de startpagina tonen.
// Het briefje weghalen is meteen het antwoord aan sw.js: "ik heb hem". Blijft
// het liggen, dan stuurt sw.js de app alsnog naar het adres.
const NOTE_CACHE = "vellu-open", NOTE_KEY = "/__open"; // zelfde namen in public/sw.js
const NOTE_MAX_MS = 2 * 60 * 1000;
let waiting = null, deliver = null; // zie startApptLinks
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T12:00:00Z`).toJSON()?.slice(0, 10) === s;

// { id, date } uit een adres, of null als er geen (geldige) afspraak in staat.
export function apptLinkOf(href) {
  try {
    const u = new URL(href, window.location.origin), id = u.searchParams.get("appt") || "", date = u.searchParams.get("date") || "";
    if (u.origin !== window.location.origin || !UUID.test(id)) return null;
    return { id: id.toLowerCase(), date: isDay(date) ? date : null };
  } catch { return null; }
}

// Klaar (geopend, of uitgelogd): uit de adresbalk, anders springt elke
// verversing er weer heen, of krijgt de volgende salon die inlogt hem.
export function clearApptLink() {
  waiting = null;
  try {
    const u = new URL(window.location.href);
    if (!u.searchParams.has("appt")) return;
    u.searchParams.delete("appt"); u.searchParams.delete("date");
    window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
  } catch { /* oudere browsers */ }
}

// Luisteren begint zodra /owner opent (startApptLinks, App.jsx), ook als er nog
// ingelogd of geladen wordt: anders denkt sw.js dat er niemand is en herlaadt hij
// de app midden in het opstarten of tijdens het inloggen. De link wacht dan hier
// tot de agenda er is (onApptLink, OwnerApp.jsx).
const WAIT_MAX_MS = 15 * 60 * 1000;

export function startApptLinks() {
  const take = async (known) => {
    try {
      const hit = await caches.match(NOTE_KEY, { cacheName: NOTE_CACHE });
      if (!hit) return;
      const note = await hit.json();
      // Wie het briefje echt weghaalt, opent de afspraak. Zo doet de app het maar
      // één keer als bericht en "weer in beeld" tegelijk komen, en niet meer als
      // sw.js het wachten net heeft opgegeven.
      if (!(await (await caches.open(NOTE_CACHE)).delete(NOTE_KEY))) return;
      const link = apptLinkOf(note.url);
      if (!link || link.id === known || Date.now() - note.at > NOTE_MAX_MS) return;
      if (deliver) deliver(link); else waiting = { link, at: Date.now() };
    } catch { /* geen cache (privévenster): dan loopt het via het adres */ }
  };
  const onMessage = (e) => { if (e.data?.type === "vellu-open") take(); };
  const onVisible = () => { if (document.visibilityState === "visible") take(); };
  // Staat dezelfde afspraak al in het adres, dan is het briefje klaar. Een andere
  // is van een latere tik (tijdens het opstarten) en gaat dus voor.
  take(apptLinkOf(window.location.href)?.id);

  const sw = navigator.serviceWorker;
  sw?.addEventListener?.("message", onMessage);
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("focus", onVisible);
  return () => {
    sw?.removeEventListener?.("message", onMessage);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("focus", onVisible);
  };
}

// Roept open({ id, date }) aan met de link die al klaarstond en met elke nieuwe;
// geeft het opruimen terug.
export function onApptLink(open) {
  const early = waiting && Date.now() - waiting.at < WAIT_MAX_MS ? waiting.link : apptLinkOf(window.location.href);
  waiting = null;
  deliver = open;
  if (early) open(early);
  return () => { if (deliver === open) deliver = null; };
}
