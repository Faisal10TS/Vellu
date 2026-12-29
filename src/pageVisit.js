// Telt hoe vaak een boekingspagina wordt geopend (29-12-2026), voor vellu.cc/admin.
// Alleen een aantal per salon per dag in de database (count_page_visit): geen
// cookies, niets op het toestel, niets over de bezoeker. Wie is ingelogd telt
// niet mee, de demo ook niet; dat beslist de database.
import { supabase } from "./supabase.js";

const geteld = new Set(); // één keer per geopende pagina, ook na weg en weer terug

export function countPageVisit(slug) {
  if (!slug || geteld.has(slug) || navigator.webdriver) return undefined;
  // Een link om een review te geven is geen bezoek aan de boekingspagina.
  if (new URLSearchParams(window.location.search).has("review")) return undefined;
  const tel = () => {
    if (document.visibilityState === "hidden") return; // op de achtergrond geopend: pas tellen als iemand kijkt
    document.removeEventListener("visibilitychange", tel);
    if (geteld.has(slug)) return;
    geteld.add(slug);
    supabase.rpc("count_page_visit", { p_slug: slug }).then(() => {}, () => {});
  };
  document.addEventListener("visibilitychange", tel);
  tel();
  return () => document.removeEventListener("visibilitychange", tel);
}
