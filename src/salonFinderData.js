// Salonlijst van de salonzoeker (homepage), los van de kaarten (13-12-2026).
// De Atelier-landing haalt hem al op vlak voordat "Zoek andere salons" in beeld
// komt, zodat het vak bij de klik meteen tot de juiste hoogte openklapt en er
// niets verspringt ("smooth and cinematically"). Alleen tekstdata: de
// omslagfoto's en logo's laden pas als de kaarten er echt staan (het vooraf
// mounten van de zoeker liet ze voor elke bezoeker laden). Eén lijst per
// pagina-sessie, 5 minuten geldig; mislukt (een deel van) het ophalen, dan wordt
// niets bewaard en laadt de volgende keer opnieuw.
import { supabase } from "./supabase.js";
import { fetchAllRows } from "./shared.jsx";

const TTL = 5 * 60 * 1000;
let cache = null; // { at, promise, data }

async function fetchFinderSalons() {
  // Alle zichtbare salons (geen limiet meer: vanaf de 25e salon verscheen
  // een salon anders nooit, ook niet bij zoeken). fetchAllRows pagineert
  // voorbij de 1000-rijengrens van PostgREST; id als tweede sortering
  // houdt de pagina's stabiel.
  // fetchAllRows gooit niet: een netwerk- of PostgREST-fout komt terug als
  // error. Dan gooien we zelf, zodat de cache vervalt en de volgende keer
  // (bij de klik) opnieuw wordt geladen in plaats van een lege lijst te tonen.
  const { data, error } = await fetchAllRows(() => supabase
    .from("public_salons")
    .select("id,slug,business_name,city,country_code,accent_color,logo_url,cover_image_url")
    .eq("directory_visible", true)
    .in("subscription_status", ["active", "trialing"])
    // Gedeactiveerde salon (23-10-2026): nooit in de salonzoeker.
    .eq("deactivated", false)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true }));
  if (error) throw error;
  const rows = data || [];
  // Treatment search + category chips: pull services and categories of
  // every listed business in one go (both publicly readable), so
  // "biab", "knippen" or "pmu" finds the right place and each card can
  // show what the business actually does.
  const svcByOwner = {};
  const catsByOwner = {};
  // Salons zonder één zichtbare behandeling niet tonen (Faisal 17-10-2026:
  // accounts die alleen bij het aanmelden actief waren, zoals ÉLANÉ STUDIO,
  // stonden als lege kaart op de homepage). Er valt daar niets te boeken;
  // zodra een salon een behandeling toevoegt staat hij er vanzelf weer.
  // Mislukt het ophalen van de behandelingen, dan niet filteren: liever een
  // lege kaart dan een homepage zonder salons.
  const withServices = new Set();
  let servicesLoaded = false;
  if (rows.length) {
    const ids = rows.map(r => r.id);
    // Per 100 salons: .in() zet alle id's in de URL (zo'n 37 tekens per
    // salon). Met een paar honderd salons wordt die te lang voor proxies
    // en verloor het zoeken stil zijn diensten. Een stuk bevat steeds hele
    // salons, dus de volgorde per salon blijft gelijk.
    const idChunks = [];
    for (let i = 0; i < ids.length; i += 100) idChunks.push(ids.slice(i, i + 100));
    const inChunks = (build) => Promise.all(idChunks.map(part => fetchAllRows(() => build(part))))
      .then(results => ({ data: results.flatMap(r => r.data || []), error: results.find(r => r.error)?.error || null }));
    const [{ data: svcs, error: svcErr }, { data: cats }] = await Promise.all([
      // visible=true: een verborgen dienst ("on hold") mag een salon niet in
      // de zoekresultaten trekken — de bezoeker klikt dan door en vindt hem
      // nergens op de boekingspagina terug. fetchAllRows: met meer salons
      // passeren de diensten samen de 1000 rijen, en dan miste het zoeken
      // stilletjes salons.
      inChunks(part => supabase.from("services").select("owner_id,name,name_nl,name_en,name_es").in("owner_id", part).eq("visible", true).order("id", { ascending: true })),
      inChunks(part => supabase.from("service_categories").select("owner_id,name_nl,name_en,name_es,position").in("owner_id", part).order("position", { ascending: true }).order("id", { ascending: true })),
    ]);
    for (const s of (svcs || [])) {
      withServices.add(s.owner_id);
      svcByOwner[s.owner_id] = (svcByOwner[s.owner_id] || "") + " " +
        [s.name, s.name_nl, s.name_en, s.name_es].filter(Boolean).join(" ");
    }
    servicesLoaded = !svcErr;
    for (const cat of (cats || [])) {
      (catsByOwner[cat.owner_id] = catsByOwner[cat.owner_id] || []).push(cat);
      svcByOwner[cat.owner_id] = (svcByOwner[cat.owner_id] || "") + " " +
        [cat.name_nl, cat.name_en, cat.name_es].filter(Boolean).join(" ");
    }
  }
  const listed = servicesLoaded ? rows.filter(r => withServices.has(r.id)) : rows;
  const list = listed.map(r => ({ ...r, svc: svcByOwner[r.id] || "", cats: (catsByOwner[r.id] || []).slice(0, 3) }));
  // Diensten niet gelukt: wel tonen (ongefilterd, zoals altijd), maar niet
  // bewaren, zodat een volgende keer het volledige resultaat ophaalt.
  return { list, complete: servicesLoaded || !rows.length };
}

export function loadFinderSalons() {
  if (cache && Date.now() - cache.at < TTL) return cache.promise;
  const entry = { at: Date.now(), data: null, promise: null };
  entry.promise = fetchFinderSalons().then(
    ({ list, complete }) => {
      if (complete) entry.data = list;
      else if (cache === entry) cache = null;
      return list;
    },
    (e) => { if (cache === entry) cache = null; throw e; },
  );
  cache = entry;
  return entry.promise;
}

// Al binnen? Dan meteen tonen, zonder laadkaarten.
export function cachedFinderSalons() {
  return cache && Date.now() - cache.at < TTL ? cache.data : null;
}
