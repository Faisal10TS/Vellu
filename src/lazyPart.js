// Een scherm dat pas laadt als je het opent (React.lazy, met één verschil).
// Is het bestand er niet omdat er net een nieuwe versie live gaat, dan herlaadt
// het script in index.html de pagina en geeft Vite hier `undefined`. Dan niets
// teruggeven: het opstartscherm blijft staan tot de pagina ververst. Eerst
// flitste er steeds "Er ging iets mis" voorbij (30-12-2026). Gaat het herladen
// niet door, dan na 30 seconden alsnog de foutmelding met de herlaadknop.
import { lazy } from "react";

const reloading = () => new Promise((_, fail) => setTimeout(() => fail(new Error("Scherm kon niet laden")), 30000));

export const lazyPart = (load, name = "default") => lazy(async () => {
  // index.html ziet hieraan dat er een heel scherm ontbreekt, niet iets kleins.
  window.__vlScreens = (window.__vlScreens || 0) + 1;
  try {
    const m = await load();
    return m ? { default: m[name] } : await reloading();
  } finally { window.__vlScreens--; }
});
