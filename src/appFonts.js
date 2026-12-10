import { useLayoutEffect } from "react";

// Lettertypen van de salon- en medewerkers-app (10-12-2026): DM Sans voor
// tekst, Oswald voor titels, grote getallen en het logo (public/fonts/
// fonts.css: 'Vellu Display' = Oswald op de schaal van Cormorant, met 300
// en 400 als 400). Via de variabelen die de gedeelde stijlen al lezen
// (--body-font / --display-font, zoals ClientApp ze ook zet) plus
// --app-display-font voor PTitle/Header: die staan ook op de boekingspagina
// en houden daar Cormorant. Bij unmount weg, zodat landing en
// boekingspagina hun eigen look houden.
export const APP_BODY_FONT = "'DM Sans', system-ui, sans-serif";
export const APP_DISPLAY_FONT = "'Vellu Display', 'Oswald', sans-serif";
export function useAppFonts() {
  useLayoutEffect(() => {
    const st = document.documentElement.style;
    st.setProperty("--body-font", APP_BODY_FONT);
    st.setProperty("--display-font", APP_DISPLAY_FONT);
    st.setProperty("--app-display-font", APP_DISPLAY_FONT);
    return () => {
      st.removeProperty("--body-font");
      st.removeProperty("--display-font");
      st.removeProperty("--app-display-font");
    };
  }, []);
}
