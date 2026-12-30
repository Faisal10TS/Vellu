// De homepage op laptop en computer (30-12-2026, Faisal: "op 100% is het te
// veel en te groot", "80 is zelfs nog beter"). Zijn laptop is op 100% 1536
// breed en op 80% dus 1920: zo hoort de pagina eruit te zien. Daarom schalen
// naar breedte / 1920, nooit kleiner dan 0,8 en nooit groter dan 1. Een grote
// monitor (1920 of breder) had die verhouding al en blijft gelijk; een telefoon
// of tablet (geen muis) ook, daar zou de tekst te klein worden.
//
// Alleen in browsers met currentCSSZoom (Chrome 128, Firefox 126, Safari 26.4):
// daar geeft getBoundingClientRect gewone schermmaten, zoals scrollY en
// clientX. Oudere Safari's rekenen anders en dan komt doorscrollen verkeerd
// uit; die tonen de homepage op de volle maat.
//
// Inloggen, registreren en de informatiepagina's (Contact, Privacy, ...) gaan
// op een laptop naar 0,9 (SITE_ZOOM_90_CLASS, Faisal: "do login page and the
// other one on 90"). Die klasse hoort op de inhoud, niet op de paginawortel:
// daar zou min-height 100dvh mee verkleinen en staat niets meer in het midden.
const KAN = typeof Element !== "undefined" && "currentCSSZoom" in Element.prototype;
export const SITE_ZOOM_CLASS = KAN ? "vl-schaal" : "";
export const SITE_ZOOM_90_CLASS = KAN ? "vl-schaal-90" : "";
export const SITE_ZOOM_MEDIA = "(min-width: 1024px) and (hover: hover) and (pointer: fine)";
const STAPPEN = [[1024, 0.8], [1632, 0.85], [1728, 0.9], [1824, 0.95], [1900, 1]];
export const SITE_ZOOM_CSS = KAN ? STAPPEN.map(([vanaf, z]) => `@media ${SITE_ZOOM_MEDIA.replace("1024", vanaf)} { .vl-schaal { zoom: ${z}; } .vl-schaal-90 { zoom: ${Math.max(0.9, z)}; } }`).join("\n") : "";
