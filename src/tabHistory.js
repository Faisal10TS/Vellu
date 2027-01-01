import { useEffect, useRef, useState } from "react";

// De terugpijl van de browser (en het teruggebaar op de telefoon) gaat naar het
// vorige scherm (01-01-2027). De schermen van de app zijn state, geen routes:
// voor de browser was alles één pagina, dus terug ging meteen naar de homepage.
//
// Elk bezocht scherm is nu een stap in de geschiedenis van de browser, op
// hetzelfde adres. In history.state staat dan, naast wat react-router bewaart
// (idx: de hoeveelste stap van dit tabblad):
//   vl   de plek, bijv. "owner:instellingen/diensten"
//   vln  het volgnummer; 0 is het eerste scherm na het openen
// Wie ergens anders history.replaceState doet, geeft dus window.history.state
// mee: met {} raakt de stap zijn plek kwijt.

// Deze luisteraar moet vóór die van react-router staan, anders staat de homepage
// er al voordat wij iets kunnen zeggen. Browsers lopen ze af in volgorde van
// aanmelden. Dus niet in de hook: App.jsx laadt dit bestand vóór de router start.
let handler = null; // van de app die nu open is
window.addEventListener("popstate", (e) => handler?.(e), true);

export const placeOf = (view, tab) => (tab ? `${view}/${tab}` : view);

const stepOf = (app, state) => {
  const { vl, vln } = state || {};
  if (typeof vl !== "string" || !Number.isInteger(vln) || !vl.startsWith(app + ":")) return null;
  const place = vl.slice(app.length + 1), [view, tab] = place.split("/");
  return { place, view, tab, n: vln, idx: state.idx ?? 0 };
};
// Waar deze stap hoort: na herladen, of terug vanaf een andere website.
export const stepHere = (app) => { try { return stepOf(app, window.history.state); } catch { return null; } };

const write = (app, how, place, n) => {
  const was = window.history.state || {};
  const router = how === "pushState" ? { key: Math.random().toString(36).slice(2, 10), idx: (was.idx ?? 0) + 1 } : {};
  // Safari staat 100 stappen per halve minuut toe; daarna gooit hij een fout.
  try { window.history[how]({ ...was, ...router, vl: `${app}:${place}`, vln: n }, ""); return true; } catch { return false; }
};

// Vensters hebben elk hun eigen state, maar zien er allemaal hetzelfde uit: een
// laag over het hele scherm die dichtgaat als je ernaast tikt. Terug doet
// precies dat, dus ook "niet tijdens het opslaan" blijft gelden. Nooit op een
// knop zoeken: bij Abonnement opzeggen is "Cancel" de knop die echt opzegt.
// Geeft terug wat er moet gebeuren, of null als er niets open staat.
function topWindow() {
  let top = null, z = -1;
  for (const el of document.querySelectorAll('[style*="position: fixed"][style*="inset: 0"]')) {
    const s = getComputedStyle(el), at = parseInt(s.zIndex, 10) || 0;
    if (s.display === "none" || s.visibility === "hidden" || s.pointerEvents === "none" || el.parentElement.closest("[data-app-tour]")) continue;
    if (top?.contains(el)) top = el; // staat erin, dus ligt er altijd bovenop
    else if (at >= z) { top = el; z = at; }
  }
  // Telefoon: de chat ligt over het scherm, ook over de meeste vensters. Op de
  // computer staat hij in de hoek: alleen eerst dicht als er een venster onder ligt.
  const chat = document.querySelector(top ? "[data-support-chat]" : "[data-support-chat=wide]");
  if (chat && z < parseInt(getComputedStyle(chat).zIndex, 10)) return () => window.dispatchEvent(new CustomEvent("vellu-close-chat"));
  if (top) {
    const key = (k) => top.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    // Slot van de saloncomputer: alleen open met de pincode.
    if (top.matches("[data-salon-pc-dialog=cover]")) return () => {};
    // Rondleiding: één stap terug. Deze vensters sluiten niet als je ernaast tikt.
    const tour = top.getAttribute("data-app-tour");
    if (tour) return () => key(tour === "0" ? "Escape" : "ArrowLeft");
    if (top.matches("[data-photo-crop], [data-price-import-modal]") || top.querySelector(":scope > [data-stock-count]")) return () => key("Escape");
    return () => top.click();
  }
  // Telefoon: een klantprofiel ligt over de lijst. Kwam je er rechtstreeks
  // (vanaf een ander scherm), dan gaat terug ook naar dat scherm.
  const client = document.querySelector("[data-client-back=list]");
  return client && (() => client.click());
}

let open = 0;       // hoeveel apps er staan (StrictMode zet ze in ontwikkeling twee keer neer)
let rewinding = false;

// Uitloggen: eerst terug naar het eerste scherm, anders moet je op het
// inlogscherm net zo vaak op terug drukken als er schermen bekeken waren.
export function toFirstStep(app) {
  // Browsers bewaren hooguit 50 stappen, en verder terug dan dat doen ze niets.
  const n = Math.min(stepHere(app)?.n ?? 0, window.navigation?.currentEntry?.index ?? window.history.length - 1);
  if (n < 1) return Promise.resolve();
  rewinding = true;
  return new Promise((done) => {
    let t = 0;
    const ready = () => { clearTimeout(t); window.removeEventListener("popstate", ready); rewinding = false; done(); };
    window.addEventListener("popstate", ready);
    t = setTimeout(ready, 800);
    window.history.go(-n);
  });
}

//   app      "owner", "staff" of "admin": een stap van de ene app zegt de andere niets
//   place    waar we nu zijn (placeOf); null = nog niet meedoen (inrichtwizard)
//   allowed  (view, tab): mag dit scherm nu open? Zo niet, dan gaat terug eraan voorbij
//   go       (view, tab): erheen; false als er eerst iets gevraagd wordt ("Wijzigingen opslaan?")
//   asking   die vraag staat nu open
//   leaving  (): mag de app uit? false = er wordt eerst iets gevraagd
//   silent   (vorige view): deze wissel telt niet als stap
// Geeft een functie terug: alsnog de app uit, nadat `leaving` dat had tegengehouden.
export function useTabHistory({ app, place, allowed, go, asking = false, leaving, silent }) {
  const now = useRef({});
  useEffect(() => { now.current = { place, allowed, go, leaving, silent }; }); // eerst, de rest leest hieruit
  const here = useRef(0);       // idx van de stap die in beeld is
  const shown = useRef(null);   // plek die het laatst is vastgelegd
  const landed = useRef(null);  // stap waar de terugpijl ons net bracht
  const waiting = useRef(null); // stap waar we na de vraag alsnog heen gaan
  const touched = useRef(false);

  // Zolang er nog niet getikt is, wisselt het scherm vanzelf (link uit een
  // mail, tik op een melding). Dat is geen stap om naar terug te gaan.
  useEffect(() => {
    const mark = () => { touched.current = true; };
    window.addEventListener("click", mark, true);
    window.addEventListener("keydown", mark, true);
    return () => { window.removeEventListener("click", mark, true); window.removeEventListener("keydown", mark, true); };
  }, []);

  useEffect(() => {
    if (!place || place === shown.current) return;
    const from = shown.current, land = landed.current, wait = waiting.current, step = stepHere(app), n = step?.n ?? 0;
    shown.current = place;
    landed.current = waiting.current = null;
    if (from === null) {
      here.current = window.history.state?.idx ?? 0;
      if (step?.place !== place) write(app, "replaceState", place, n);
      return;
    }
    if (land) {
      if (land.place !== place) write(app, "replaceState", place, n);
      return;
    }
    // De vraag is beantwoord: alsnog die stap terug, geen nieuwe erbij.
    if (wait?.place === place && wait.idx !== here.current) {
      const by = wait.idx - here.current;
      here.current = wait.idx;
      window.history.go(by);
      return;
    }
    const [view, tab] = from.split("/");
    if (!touched.current || /[?&]appt=/.test(window.location.search) || now.current.silent?.(view) || !now.current.allowed(view, tab)) write(app, "replaceState", place, n);
    else if (write(app, "pushState", place, n + 1)) here.current = window.history.state.idx;
  }, [app, place]);

  // Gekozen voor blijven: dan is ook die stap terug van de baan.
  useEffect(() => { if (!asking) waiting.current = null; }, [asking]);

  useEffect(() => {
    const home = window.location.pathname;
    const setScroll = (how) => { try { window.history.scrollRestoration = how; } catch { /* oude browsers */ } };
    setScroll("manual"); // elk scherm opent bovenaan
    let undoing = false, quiet = 0, after = null;
    let left = false; // naar de homepage, maar die laadt misschien nog: de app staat er dan nog even
    // Hoeveel stappen staat de browser af van het scherm dat in beeld is?
    const away = (state) => (Number.isInteger(state?.idx) ? here.current - state.idx : 1);
    // Bij snel achter elkaar tikken: wachten tot het stil is en dan in één keer
    // goed zetten. Anders lopen de sprongen door elkaar heen.
    const settle = () => {
      const by = away(window.history.state), then = after;
      undoing = !!by;
      if (by) { window.history.go(by); return; }
      after = null;
      then?.();
    };
    const onPop = (e) => {
      const step = stepOf(app, e.state);
      if (!shown.current || !now.current.place) return;
      if (rewinding) { if (step) here.current = step.idx; return; }
      if (undoing) { e.stopImmediatePropagation(); clearTimeout(quiet); quiet = setTimeout(settle, 60); return; }
      if (step && !left) e.stopImmediatePropagation(); // binnen de app hoeft de router niets te doen
      left = false;
      const by = away(e.state);
      if (!by) return;
      if (!step && window.location.pathname === home) { // zelfde adres, maar nog zonder plek: die krijgt hij nu
        here.current -= by;
        write(app, "replaceState", now.current.place, 0);
        return;
      }
      // Blijven waar we zijn: de geschiedenis weer terugzetten, en de pagina ook
      // (de browser zette net de scrollstand van de homepage neer). Pas daarna
      // `then`: de rondleiding wisselt ook van scherm, en dat hoort bij deze stap.
      const y = window.scrollY;
      const stay = (then) => {
        e.stopImmediatePropagation();
        undoing = true;
        after = () => { window.scrollTo(0, y); then?.(); };
        window.history.go(by);
      };
      const close = topWindow();
      if (close) { stay(close); return; }
      if (!step) { leaveBy.current = by; if (now.current.leaving?.() === false) stay(); else left = true; return; }
      // Mag dat scherm nu niet open, of is het hetzelfde? Dan nog een stap verder.
      const may = now.current.allowed(step.view, step.tab);
      if (!may || step.place === now.current.place) {
        here.current = step.idx;
        if (!may) write(app, "replaceState", now.current.place, step.n);
        if (by > 0 && step.n > 0 && (!may || by === 1)) window.history.back();
        return;
      }
      if (now.current.go(step.view, step.tab) === false) { waiting.current = step; stay(); return; }
      waiting.current = null;
      landed.current = step;
      here.current = step.idx;
      setTimeout(() => { if (landed.current === step) landed.current = null; }, 0); // er wisselde toch niets
    };
    handler = onPop;
    open += 1;
    return () => {
      if (handler === onPop) handler = null;
      clearTimeout(quiet);
      setScroll("auto");
      open -= 1;
      // De app is weg terwijl we nog op zijn adres staan: uitgelogd.
      setTimeout(async () => {
        if (!open) await toFirstStep(app);
        if (open || !stepHere(app)) return;
        const { vl: _plek, vln: _nummer, ...rest } = window.history.state;
        try { window.history.replaceState(rest, ""); } catch { /* laat maar */ }
      }, 0);
    };
  }, [app]);

  // Pas na de volgende render: dan is de vraag uit beeld, en weet `leaving` dat
  // er is opgeslagen. Meteen teruggaan liet de vraag nog een keer komen.
  const leaveBy = useRef(0);
  const [out, setOut] = useState(null);
  useEffect(() => { if (out) window.history.go(-out.by); }, [out]);
  return () => setOut({ by: leaveBy.current });
}
