// src/saleDiscount.js
//
// Korting in de Kassa. Het mandje (voorbeeld) en de verkoop zelf rekenen
// allebei hiermee, zodat het scherm nooit iets anders belooft dan er geboekt
// wordt.
//
// Korting per regel (02-01-2027, Tammy Taylor Bonaire): een klant met een
// membership krijgt korting op wat ze doorverkoopt, niet op cabineproducten,
// en dat staat op dezelfde factuur. Je vult de korting één keer in en zet hem
// per product uit (skip). Krijgt alles korting, dan blijft het één regel
// onderaan, zoals het altijd was.

const cents = (n) => Math.round((Number(n) || 0) * 100);

/**
 * @param {Array}   lines  [{ id, gross }]: gross = prijs × aantal, zonder kadobonverkoop
 * @param {*}       raw    wat er is ingetypt
 * @param {boolean} isPct  percentage of bedrag
 * @param {object}  skip   { [id]: true } = dit product krijgt geen korting
 * @returns {{ total, per, partial, count, pct }} total en per[id] in hele centen;
 *          de delen tellen altijd precies op tot total
 */
export function saleDiscount(lines, raw, isPct, skip = {}) {
  const all = Array.isArray(lines) ? lines : [];
  const on = all.filter((l) => !skip[l.id]).map((l) => ({ id: l.id, c: Math.max(0, cents(l.gross)) })).filter((l) => l.c > 0);
  const baseC = on.reduce((n, l) => n + l.c, 0);
  const typed = Math.max(0, parseFloat(raw) || 0);
  const pct = isPct ? Math.min(100, typed) : 0;
  const totalC = Math.min(baseC, isPct ? Math.round((baseC * pct) / 100) : cents(typed));
  const per = {};
  if (totalC > 0) {
    // Naar verhouding verdelen; de centen die overblijven gaan naar de regels
    // die er het dichtst bij zaten.
    const parts = on.map((l) => { const exact = (totalC * l.c) / baseC, c = Math.floor(exact + 1e-9); return { id: l.id, c, rest: exact - c }; });
    let left = totalC - parts.reduce((n, p) => n + p.c, 0);
    for (const p of [...parts].sort((a, b) => b.rest - a.rest)) { if (left <= 0) break; p.c += 1; left -= 1; }
    for (const p of parts) if (p.c > 0) per[p.id] = p.c / 100;
  }
  return { total: totalC / 100, per, partial: all.some((l) => skip[l.id]), count: on.length, pct };
}

// " 12,5%" achter het woord Korting; leeg bij een vast bedrag.
export const pctText = (d, lang = "nl") => (d?.pct > 0 ? ` ${String(Math.round(d.pct * 100) / 100).replace(".", lang === "en" ? "." : ",")}%` : "");

const WORD = { nl: "Korting", en: "Discount", es: "Descuento" };

/**
 * De kortingsregel(s) bij de producten zetten. Negatieve regels, zodat bon,
 * factuur en belastinggrondslag vanzelf kloppen. Overal korting = één regel
 * achteraan. Anders onder elk product dat korting kreeg: dan ziet de klant
 * waar hij bij hoort ("for" = het product).
 */
export function withDiscount(items, d, lang = "nl") {
  if (!(d?.total > 0)) return items;
  const word = WORD[lang] || WORD.en;
  const line = (price, extra, name) => ({ id: "discount", kind: "discount", ...extra, name, price: -price, qty: 1 });
  if (!d.partial) return [...items, line(d.total, null, word)];
  return items.flatMap((it) => (!it.kind && d.per[it.id] ? [it, line(d.per[it.id], { for: it.id }, word + pctText(d, lang))] : [it]));
}

// Wat er verkocht is op één regel (verkopen van de dag, productrapport): korting
// per product staat er één keer achteraan in plaats van na elk product.
export function saleWhat(products) {
  const out = [], off = new Set();
  for (const it of Array.isArray(products) ? products : []) {
    const name = String(it?.name || "");
    if (it?.kind === "discount" && it.for) off.add(name);
    else out.push((parseInt(it?.qty) || 1) > 1 ? `${name} ×${it.qty}` : name);
  }
  return [...out, ...off].join(", ");
}

// Naam waaronder een regel in het productrapport optelt: "Korting 25%" en
// "Korting 10%" zijn samen gewoon "Korting".
export const reportName = (it) => (it?.kind === "discount" && it.for ? String(it.name || "").replace(/ [\d.,]+%$/, "") : String(it?.name || ""));
