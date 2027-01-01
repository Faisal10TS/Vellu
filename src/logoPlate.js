// Achter een salonlogo op de boekingspagina hoort een dicht vlak (01-01-2027).
// Een doorzichtig logo (PNG zonder achtergrond) liet de omslagfoto erdoorheen
// schijnen: boven foto, onder pagina. Wit op de lichte pagina, donker op de
// donkere. Zou het logo daarop wegvallen (wit logo op wit), dan de andere.
import { useEffect, useState } from "react";
import { contrastRatio } from "./shared.jsx";

export const LOGO_PLATE = { light: "#ffffff", dark: "#171412" };

const hex = (r, g, b) => "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");

// px = RGBA-pixels. Geeft "light" of "dark": welk vlak dit logo nodig heeft.
// Dicht logo (foto, eigen achtergrond) = gewoon het thema van de pagina.
export function plateFor(px, theme) {
  const other = theme === "light" ? "dark" : "light", seen = { light: 0, dark: 0 };
  let ink = 0, clear = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) { clear++; continue; }
    ink++;
    const kleur = hex(px[i], px[i + 1], px[i + 2]);
    for (const k of ["light", "dark"]) if (contrastRatio(kleur, LOGO_PLATE[k]) >= 1.5) seen[k]++;
  }
  if (!ink || clear < px.length / 4 / 50) return theme;
  return seen[theme] < ink * 0.3 && seen[other] > seen[theme] ? other : theme;
}

// src = het plaatje zoals het op de pagina staat (dezelfde kleine versie). Een
// JPEG is nooit doorzichtig, dus die wordt niet nog eens geladen.
export function useLogoPlate(src, theme) {
  const [gemeten, setGemeten] = useState(null); // { src, light, dark }: het vlak per thema
  useEffect(() => {
    if (!src || /\.jpe?g(\?|$)|^data:image\/jpeg/i.test(src)) return;
    let weg = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (weg) return;
      try {
        const cv = document.createElement("canvas"); cv.width = cv.height = 48;
        const ctx = cv.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, 48, 48);
        const px = ctx.getImageData(0, 0, 48, 48).data;
        setGemeten({ src, light: plateFor(px, "light"), dark: plateFor(px, "dark") });
      } catch { /* niet te meten: het vlak van het thema blijft */ }
    };
    img.src = src;
    return () => { weg = true; };
  }, [src]);
  const t = theme === "dark" ? "dark" : "light";
  return LOGO_PLATE[gemeten?.src === src ? gemeten[t] : t];
}
