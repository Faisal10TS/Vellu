import { useLayoutEffect } from "react";

// Lettertypen van de salon- en medewerkers-app (10-12-2026): DM Sans voor
// tekst, Oswald voor titels, grote getallen en het logo (public/fonts/
// fonts.css: 'Vellu Display' = Oswald op de schaal van Cormorant, met 300
// en 400 als 400). Via de variabelen die de gedeelde stijlen al lezen
// (--body-font / --display-font, zoals ClientApp ze ook zet) plus
// --app-display-font voor PTitle/Header: die staan ook op de boekingspagina
// en houden daar Cormorant. Bij unmount weg, zodat de boekingspagina haar
// eigen look houdt.
//
// Website (11-12-2026, useSiteFonts): homepage, inloggen, plankeuze, juridisch,
// beoordeel/betaallink, niet gevonden. Tekst DM Sans; koppen die var(--display-
// font) gebruiken worden 'Vellu Heading' (DM Sans op Cormorant-maat, fonts.css).
// Oswald alleen waar de code var(--app-display-font) gebruikt: paginatitels,
// prijzen, FAQ-vragen en de prijszin. Logo's zetten zelf 'Oswald'.
//
// Meerdere schermen kunnen tegelijk gemount zijn (PlanSelectionGate met
// PlanSelection erin, app ná website in één commit): een lijst, de laatst
// gemounte wint, en pas als niemand meer meedoet gaan de variabelen weg (en
// dan alleen als het nog ónze waarden zijn: ClientApp zet zijn eigen
// salonlettertype in een gewone useEffect).
export const APP_BODY_FONT = "'DM Sans', system-ui, sans-serif";
export const APP_DISPLAY_FONT = "'Vellu Display', 'Oswald', sans-serif";
export const SITE_HEADING_FONT = "'Vellu Heading', 'DM Sans', system-ui, sans-serif";
const FONT_VARS = ["--body-font", "--display-font", "--app-display-font"];
const APP_SET = { "--body-font": APP_BODY_FONT, "--display-font": APP_DISPLAY_FONT, "--app-display-font": APP_DISPLAY_FONT };
const SITE_SET = { "--body-font": APP_BODY_FONT, "--display-font": SITE_HEADING_FONT, "--app-display-font": APP_DISPLAY_FONT };
// WebKit (Safari, elke iOS-browser) geeft een custom property terug met
// dubbele aanhalingstekens ('DM Sans' wordt "DM Sans"); Chrome laat de tekst
// staan. Daarom vergelijken zonder aanhalingstekens en extra spaties.
export function sameCssValue(a, b) {
  const norm = (v) => String(v || "").replace(/["']/g, "").split(" ").filter(Boolean).join(" ");
  return norm(a) === norm(b);
}
const OUR_VALUES = [APP_BODY_FONT, APP_DISPLAY_FONT, SITE_HEADING_FONT];
const fontUsers = [];
function applyFontVars() {
  const st = document.documentElement.style;
  const top = fontUsers[fontUsers.length - 1];
  for (const k of FONT_VARS) {
    if (top) st.setProperty(k, top.set[k]);
    else if (OUR_VALUES.some((v) => sameCssValue(st.getPropertyValue(k), v))) st.removeProperty(k);
  }
}
function useFontSet(set) {
  useLayoutEffect(() => {
    const me = { set };
    fontUsers.push(me);
    applyFontVars();
    return () => {
      const i = fontUsers.indexOf(me);
      if (i >= 0) fontUsers.splice(i, 1);
      applyFontVars();
    };
  }, [set]);
}
export function useAppFonts() { useFontSet(APP_SET); }
export function useSiteFonts() { useFontSet(SITE_SET); }
