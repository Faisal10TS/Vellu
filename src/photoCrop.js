// Uitsnede van een dienstfoto (05-12-2026). Eén plek voor de CSS, zodat de
// bijsnijder van de eigenaar en elk vierkantje op de boekingspagina precies
// hetzelfde tonen.
//
// focal_x / focal_y = het midden van de uitsnede in % (0-100).
// zoom null  = nooit met de bijsnijder bewerkt: alleen het focuspunt, en de
//              grote weergave toont de hele foto (zoals vóór 05-12).
// zoom 1-8   = bijgesneden: elk vierkant én de grote weergave tonen de uitsnede.
//              (Eerst was het maximum 4; dezelfde dag naar 8, salons wilden verder inzoomen.)
//
// Werking: object-fit cover vult het vierkant, object-position kiest het
// stuk, en scale(zoom) rond hetzelfde punt zoomt in. Omdat het schaalpunt
// binnen het vak ligt, valt er nooit een lege rand in beeld.

export const MAX_ZOOM = 8;

// De schuif loopt logaritmisch (0-1000): 1x-2x krijgt evenveel ruimte als
// 4x-8x, anders is het gebied dat salons het meest gebruiken een paar pixels.
export const zoomToSlider = (z) => Math.round(Math.log(Math.max(1, z)) / Math.log(MAX_ZOOM) * 1000);
export const sliderToZoom = (v) => Math.pow(MAX_ZOOM, Math.max(0, Math.min(1000, Number(v) || 0)) / 1000);

const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

export const isCropped = (p) => !!p && typeof p === "object" && p.zoom != null;

export const cropOf = (p) => ({
  fx: Math.max(0, Math.min(100, num(p?.focal_x, 50))),
  fy: Math.max(0, Math.min(100, num(p?.focal_y, 50))),
  z: Math.max(1, Math.min(MAX_ZOOM, num(p?.zoom, 1))),
});

// Stijl voor een <img> die het hele vierkante vak vult (width/height 100%).
// Het vak zelf heeft overflow: hidden nodig.
export const cropImgStyle = (p) => {
  const { fx, fy, z } = cropOf(p);
  return {
    objectFit: "cover",
    objectPosition: `${fx}% ${fy}%`,
    ...(z > 1 ? { transform: `scale(${z})`, transformOrigin: `${fx}% ${fy}%` } : {}),
  };
};

// Ingezoomd heb je een grotere kleine versie nodig, anders wordt het wazig.
// Supabase rekent per origineel per maand, niet per formaat.
export const cropThumbSize = (p, base) => Math.min(1600, Math.round(base * cropOf(p).z));

// Hoeveel % focal_x/focal_y verschuift als de vinger dx/dy pixels beweegt in
// een vierkant van S pixels, voor een foto van w x h. De foto volgt de vinger
// precies: (zoom * weergegeven breedte - S) pixels = 100%.
export const dragDelta = ({ dx, dy, S, w, h, z }) => {
  const k = S / Math.min(w || 1, h || 1);
  const W0 = (w || 1) * k, H0 = (h || 1) * k;
  const rx = z * W0 - S, ry = z * H0 - S;
  return {
    dfx: rx > 0.5 ? -(dx / rx) * 100 : 0,
    dfy: ry > 0.5 ? -(dy / ry) * 100 : 0,
  };
};

// Plek van de hele (gedimde) foto rond het vierkant, in pixels t.o.v. het
// vierkant: dezelfde meetkunde als cropImgStyle.
export const ghostRect = ({ S, w, h, fx, fy, z }) => {
  const k = S / Math.min(w || 1, h || 1);
  const W0 = (w || 1) * k, H0 = (h || 1) * k;
  const ox = (S - W0) * fx / 100, oy = (S - H0) * fy / 100;
  const Ox = S * fx / 100, Oy = S * fy / 100;
  return { left: Ox + z * (ox - Ox), top: Oy + z * (oy - Oy), width: W0 * z, height: H0 * z };
};
