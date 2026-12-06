// Diensten kiezen per categorie (06-12-2026, Tammy Taylor Bonaire: bij een
// teamlid stonden 47 diensten als één rij chips door elkaar). Zelfde volgorde
// en hoofdcategorieën als de dienstenlijst, via categoryGroups.js. Elke
// hoofdcategorie (of losse categorie) is een blok met "Alle"/"Geen".
// Zonder categorieën: één rij chips, precies zoals vroeger.
import { categoryTree, catNameOf } from "./categoryGroups.js";

export const serviceNameOf = (s, lang) => (lang === "nl" ? (s.name_nl || s.name)
  : lang === "es" ? (s.name_es || s.name_en || s.name_nl || s.name)
  : (s.name_en || s.name_nl || s.name));

// onChange krijgt een functie (vorige ids => nieuwe ids), zodat twee snelle
// tikken elkaar niet overschrijven.
export default function ServicePickerByCategory({ services, categories, groups, selected, onChange, lang, c, accent, isMobile }) {
  const L = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  const chosen = new Set(selected || []);
  const catIds = new Set((categories || []).map(x => x.id));
  const byCat = new Map();
  const uncat = [];
  for (const s of services || []) {
    if (s.category_id && catIds.has(s.category_id)) {
      if (!byCat.has(s.category_id)) byCat.set(s.category_id, []);
      byCat.get(s.category_id).push(s);
    } else {
      uncat.push(s);
    }
  }

  const toggle = (id) => onChange(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  const setMany = (list, on) => {
    const ids = list.map(s => s.id);
    onChange(prev => (on
      ? [...prev, ...ids.filter(id => !prev.includes(id))]
      : prev.filter(id => !ids.includes(id))));
  };

  const chips = (list) => (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
      {list.map(s => {
        const on = chosen.has(s.id);
        return (
          <button key={s.id} type="button" aria-pressed={on} onClick={() => toggle(s.id)}
            // Mobiel groeien de chips mee zodat elke rij de volle breedte vult.
            style={{ fontSize: 10, padding: "4px 10px", borderRadius: 8, cursor: "pointer", fontFamily: "inherit", lineHeight: 1.4, border: `1px solid ${on ? accent : c.inputBorder}`, background: on ? `${accent}18` : "transparent", color: on ? accent : c.textSub, transition: "all 0.2s", ...(isMobile ? { flex: "1 0 auto", textAlign: "center" } : {}) }}>
            {serviceNameOf(s, lang)}
          </button>
        );
      })}
    </div>
  );

  // Kop met teller (alleen als er iets gekozen is: leeg = alle diensten) en
  // één knop die het hele blok aan- of uitzet.
  const head = (label, list, big, muted) => {
    const n = list.length;
    const k = list.filter(s => chosen.has(s.id)).length;
    const all = k === n;
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}>
        <span style={big
          ? { fontSize: 10, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: muted ? c.textMuted : c.text, fontStyle: muted ? "italic" : "normal" }
          : { fontSize: 10, fontWeight: 500, color: c.textSub }}>{label}</span>
        {chosen.size > 0 && <span style={{ fontSize: 10, color: c.textMuted }}>{k}/{n}</span>}
        <button type="button" onClick={() => setMany(list, !all)}
          style={{ background: "none", border: "none", padding: "4px 6px", margin: "-4px -6px -4px auto", color: accent, fontSize: 10, fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>
          {all ? L("Geen", "None", "Ninguno") : L("Alle", "All", "Todos")}
        </button>
      </div>
    );
  };

  const box = (key, children) => (
    <div key={key} style={{ border: `1px solid ${c.border}`, borderRadius: 8, padding: "8px 10px", marginBottom: 6 }}>{children}</div>
  );

  const blocks = [];
  for (const it of categoryTree(categories, groups)) {
    if (it.type === "cat") {
      const list = byCat.get(it.cat.id);
      if (list) blocks.push(box(it.key, <>{head(catNameOf(it.cat, lang), list, true)}{chips(list)}</>));
      continue;
    }
    const used = it.cats.filter(x => byCat.has(x.id));
    if (!used.length) continue;
    const all = used.flatMap(x => byCat.get(x.id));
    // Eén categorie in de hoofdcategorie: geen tweede kop met (vaak) dezelfde naam.
    blocks.push(box(it.key, <>
      {head(catNameOf(it.group, lang), all, true)}
      {used.length === 1 ? chips(all) : used.map((x, i) => (
        <div key={x.id} style={{ marginTop: i ? 8 : 2 }}>
          {head(catNameOf(x, lang), byCat.get(x.id), false)}
          {chips(byCat.get(x.id))}
        </div>
      ))}
    </>));
  }
  if (!blocks.length) return chips(uncat);
  if (uncat.length) blocks.push(box("__uncat", <>{head(L("Zonder categorie", "Uncategorised", "Sin categoría"), uncat, true, true)}{chips(uncat)}</>));
  return <div>{blocks}</div>;
}
