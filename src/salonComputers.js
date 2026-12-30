// Op welke apparaten staat de saloncomputer aan? (30-12-2026)
// Het slot en de pincode blijven per apparaat (zie SALON_PC_LOCKED_VIEWS in
// OwnerApp). Elk apparaat waar hij aanstaat meldt zich bij de database, zodat de
// eigenaar het op haar telefoon of laptop ziet. Tabel salon_computers.
import { useEffect, useRef, useState } from "react";
import { supabase, dateLocale, fmtTime, tzFor } from "./shared.jsx";
import { sessionUserId } from "./supabase.js";
import { deviceOf } from "./deviceKind.js";

const thisDevice = () => deviceOf({
  ua: navigator.userAgent || "",
  touch: navigator.maxTouchPoints || 0,
  standalone: window.navigator.standalone === true || !!window.matchMedia?.("(display-mode: standalone)")?.matches,
});

const OS_NAME = {
  windows: ["Windows-computer", "Windows computer", "Ordenador Windows"], mac: "Mac", ipad: "iPad", iphone: "iPhone",
  android: ["Android-telefoon", "Android phone", "Teléfono Android"], android_tablet: ["Android-tablet", "Android tablet", "Tableta Android"],
  chromebook: "Chromebook", linux: ["Linux-computer", "Linux computer", "Ordenador Linux"], other: ["Ander apparaat", "Other device", "Otro dispositivo"],
};
const BROWSER_NAME = { chrome: "Chrome", edge: "Edge", safari: "Safari", firefox: "Firefox", opera: "Opera", samsung: "Samsung Internet" };
const pick = (v, lang) => (Array.isArray(v) ? v[lang === "nl" ? 0 : lang === "es" ? 2 : 1] : v);
// "Windows-computer, Chrome" of "iPad, Vellu-app" (geopend via het icoon).
export function deviceName(d, lang) {
  const where = d.as_app ? pick(["Vellu-app", "Vellu app", "app de Vellu"], lang) : BROWSER_NAME[d.browser];
  return [pick(OS_NAME[d.os] || OS_NAME.other, lang), where].filter(Boolean).join(", ");
}
// ["Aan sinds 6 december.", "Laatst open vandaag om 14:05."] In de tijd van de salon.
export function deviceWhen(d, lang, salon, now = new Date()) {
  const L = (nl, en, es) => pick([nl, en, es], lang), tz = tzFor(salon);
  const ymd = (x) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(x);
  const today = ymd(now), yesterday = new Date(new Date(`${today}T12:00:00Z`).getTime() - 864e5).toISOString().slice(0, 10);
  const date = (x) => x.toLocaleDateString(dateLocale(lang), { timeZone: tz, day: "numeric", month: "long", ...(ymd(x).slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}) });
  const on = new Date(d.turned_on_at), open = new Date(d.last_open_at), day = ymd(open);
  const time = fmtTime(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(open));
  const since = ymd(on) === today ? L("Vandaag aangezet.", "Turned on today.", "Activado hoy.")
    : L(`Aan sinds ${date(on)}.`, `On since ${date(on)}.`, `Activado desde el ${date(on)}.`);
  const last = day === today ? L(`Laatst open vandaag om ${time}.`, `Last open today at ${time}.`, `Abierto por última vez hoy a las ${time}.`)
    : day === yesterday ? L(`Laatst open gisteren om ${time}.`, `Last open yesterday at ${time}.`, `Abierto por última vez ayer a las ${time}.`)
    : L(`Laatst open op ${date(open)}.`, `Last open on ${date(open)}.`, `Abierto por última vez el ${date(open)}.`);
  return [since, last];
}

// ── De instelling op dit apparaat ─────────────────────────────────────
// { salt, hash, since }, per account. Alleen in deze browser: gaat nooit weg.
export const salonPcKey = (ownerId) => `vellu_salon_pc_${ownerId}`;
export function salonPcRead(ownerId) {
  if (!ownerId) return null;
  try {
    const v = JSON.parse(localStorage.getItem(salonPcKey(ownerId)) || "null");
    return v && typeof v.salt === "string" && typeof v.hash === "string" ? v : null;
  } catch { return null; }
}

// ── Dit apparaat melden ───────────────────────────────────────────────
// { id, told }: told = staat (misschien) in de lijst. Blijft staan tot de
// database bevestigt dat het apparaat eruit is: uitgezet zonder internet, of na
// "Pincode vergeten?", dan gaat het er de volgende keer alsnog uit.
const deviceKey = (ownerId) => `vellu_salon_pc_device_${ownerId}`;
function readDevice(ownerId) {
  try {
    const v = JSON.parse(localStorage.getItem(deviceKey(ownerId)) || "null");
    return v && typeof v.id === "string" ? v : null;
  } catch { return null; }
}
const writeDevice = (ownerId, v) => { try { localStorage.setItem(deviceKey(ownerId), JSON.stringify(v)); } catch { /* privémodus */ } };
// Het nummer volgt uit het willekeurige getal van dit apparaat (salt), niet uit
// een nieuwe worp: met twee Vellu-vensters naast elkaar maakten beide er een, en
// dan zag de computer zichzelf als ander apparaat (30-12-2026). Eenrichtings: uit
// het nummer is het getal niet terug te halen.
async function deviceIdOf(ownerId, salt) {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`vellu-device:${ownerId}:${salt}`)));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b.slice(0, 16), (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
async function takeOffList(id) {
  const { data, error } = await supabase.rpc("salon_computer_off", { p_device: id });
  return !error && data !== false;
}
// Aan- en uitzetten vlak na elkaar: de berichten gaan één voor één. Of hij
// aanstaat lezen we pas als het bericht aan de beurt is, voor dit account: in een
// ander tabblad kan hij net zijn uitgezet, of is er met een andere salon ingelogd.
let queue = Promise.resolve();
const tell = (ownerId) => (queue = queue.then(async () => {
  if ((await sessionUserId()) !== ownerId) return false;
  const was = readDevice(ownerId), cfg = salonPcRead(ownerId);
  if (cfg) {
    const id = was?.id || (await deviceIdOf(ownerId, cfg.salt)), d = thisDevice();
    writeDevice(ownerId, { id, told: true });
    const { data, error } = await supabase.rpc("salon_computer_seen", {
      p_device: id, p_os: d.os, p_browser: d.browser, p_app: d.app,
      p_since: Number.isNaN(Date.parse(cfg.since)) ? null : cfg.since,
    });
    if (error || data === false) return false;
    if (salonPcRead(ownerId)) return true;
    // Onderweg uitgezet in een ander tabblad: dan er meteen weer uit.
  } else if (!was?.told) return true;
  const { id } = readDevice(ownerId);
  if (!(await takeOffList(id))) return false;
  writeDevice(ownerId, { id, told: false });
  return true;
}).catch(() => false));

const TELL_EVERY = 15 * 60e3, LOOK_EVERY = 20e3;

// on: staat de saloncomputer op dit apparaat aan? watching: de eigenaar is in
// Instellingen (dan alvast ophalen); live: ze kijkt naar het tabblad Team, dan
// blijft de lijst bij. Geeft [others, takeOff]: others = de ANDERE apparaten waar
// hij aanstaat (null = nog niet bekend, false = ophalen lukte niet).
export function useOtherSalonComputers({ ownerId, on, watching, live }) {
  const [others, setOthers] = useState(null);
  // Volgnummers: een traag antwoord van voor het weghalen (of van een eerdere
  // vraag) mag de lijst niet terugzetten.
  const asked = useRef(0), shown = useRef(0);
  useEffect(() => {
    if (!ownerId) return;
    let last = 0;
    const report = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < TELL_EVERY - 5e3) return;
      last = Date.now();
      tell(ownerId).then((ok) => { if (!ok) last = 0; });
    };
    report();
    const id = setInterval(report, TELL_EVERY);
    document.addEventListener("visibilitychange", report);
    window.addEventListener("online", report);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", report);
      window.removeEventListener("online", report);
    };
  }, [ownerId, on]);
  useEffect(() => {
    if (!ownerId || !watching) return;
    let alive = true;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      const n = ++asked.current;
      let rows = null;
      try { const { data, error } = await supabase.rpc("my_salon_computers"); if (!error && Array.isArray(data)) rows = data; } catch { /* geen internet */ }
      if (!alive || n <= shown.current) return;
      shown.current = n;
      const mine = readDevice(ownerId)?.id;
      setOthers((was) => {
        // Even geen internet: wat er stond blijft staan. Stond er niets, dan is
        // "Niet gevonden" geen antwoord meer.
        if (!rows) return was?.length ? was : false;
        const next = rows.filter((d) => d.device_id !== mine);
        return was && JSON.stringify(was) === JSON.stringify(next) ? was : next; // niets nieuws: niet opnieuw tekenen
      });
    };
    load();
    const id = live ? setInterval(load, LOOK_EVERY) : 0;
    document.addEventListener("visibilitychange", load);
    window.addEventListener("focus", load);
    window.addEventListener("online", load);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("focus", load);
      window.removeEventListener("online", load);
    };
  }, [ownerId, watching, live]);
  // Een apparaat dat er niet meer is (verkocht, browsergegevens gewist) uit de
  // lijst halen. Staat hij daar toch nog aan, dan meldt dat apparaat zich weer.
  const takeOff = async (id) => {
    const ok = await takeOffList(id).catch(() => false);
    if (ok) { shown.current = asked.current; setOthers((was) => (was ? was.filter((d) => d.device_id !== id) : was)); }
    return ok;
  };
  return [others, takeOff];
}

// Zelfde soort apparaat, andere browser: kan ook dit apparaat zijn. Op iPhone en
// iPad heeft het Vellu-icoon een eigen geheugen, dus daar telt dat ook apart;
// Chrome en Edge delen het met het icoon.
const isApple = (os) => os === "iphone" || os === "ipad";
export const maybeThisDevice = (d) => {
  const me = thisDevice();
  return d.os === me.os && (d.browser !== me.browser || (isApple(me.os) && !!d.as_app !== me.app));
};
