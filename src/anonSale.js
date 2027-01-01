// Kassaverkoop zonder ingevulde naam ("Losse verkoop"): dat is geen klantnaam.
const ANON_SALE = new Set(["losse verkoop", "venta directa", "walk-in sale"]);
export const isAnonSaleName = (name) => ANON_SALE.has(String(name || "").trim().toLowerCase());
