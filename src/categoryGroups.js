// Hoofdcategorieën (05-12-2026). Een hoofdcategorie (service_category_groups)
// groepeert categorieën; diensten hangen gewoon aan hun categorie.
// Optioneel: zonder hoofdcategorieën is alles precies zoals voorheen.
//
// Volgorde in één regel: categorieën houden hun doorlopende `position` (één
// lijst per salon). Een hoofdcategorie staat op de plek van haar eerste
// categorie. Een LEGE hoofdcategorie gebruikt haar eigen `position` = aantal
// categorieën dat ervóór staat. saveTree() nummert na elke wijziging alles
// opnieuw, zodat de categorieën van één hoofdcategorie aaneengesloten staan
// (en elke plek die alleen categorieën kent dezelfde volgorde ziet).

export const catNameOf = (o, lang) => (o
  ? (lang === "nl" ? (o.name_nl || o.name_en || o.name)
    : lang === "es" ? (o.name_es || o.name_en || o.name_nl || o.name)
    : (o.name_en || o.name_nl || o.name)) || ""
  : "");

// Bovenste laag: [{ type: "cat", key: catId, cat } | { type: "group", key: "g:"+id, group, cats }]
export function categoryTree(categories, groups) {
  const cats = (categories || [])
    .map((c, i) => ({ c, i }))
    .sort((a, b) => ((a.c.position ?? 0) - (b.c.position ?? 0)) || (a.i - b.i))
    .map(x => x.c);
  const gById = new Map((groups || []).map(g => [g.id, g]));
  const inGroup = new Map();
  const firstIdx = new Map();
  const top = [];
  cats.forEach((cat, idx) => {
    const g = cat.group_id ? gById.get(cat.group_id) : null;
    if (g) {
      if (!inGroup.has(g.id)) { inGroup.set(g.id, []); firstIdx.set(g.id, idx); }
      inGroup.get(g.id).push(cat);
    } else {
      top.push({ type: "cat", key: cat.id, cat, sort: idx });
    }
  });
  (groups || []).forEach((g, gi) => {
    const has = inGroup.has(g.id);
    top.push({
      type: "group", key: "g:" + g.id, group: g, cats: has ? inGroup.get(g.id) : [],
      sort: has ? firstIdx.get(g.id) : (g.position ?? cats.length) - 0.5 + gi / 1000,
    });
  });
  top.sort((a, b) => a.sort - b.sort);
  return top;
}

export const flattenTree = (top) => top.flatMap(t => (t.type === "group" ? t.cats : [t.cat]));

// Nieuwe staat uit een (bewerkte) boom: categorieën met position 0..n-1 en
// group_id volgens de boom; hoofdcategorieën met position = aantal
// categorieën ervoor. Geeft ook alleen de rijen die echt veranderden.
export function treeToRows(top, prevCats, prevGroups) {
  const cats = [];
  const groups = [];
  for (const t of top) {
    if (t.type === "group") {
      groups.push({ ...t.group, position: cats.length });
      for (const c of t.cats) cats.push({ ...c, group_id: t.group.id, position: cats.length });
    } else {
      cats.push({ ...t.cat, group_id: null, position: cats.length });
    }
  }
  const oldCat = new Map((prevCats || []).map(c => [c.id, c]));
  const oldGroup = new Map((prevGroups || []).map(g => [g.id, g]));
  const catChanges = cats.filter(c => {
    const o = oldCat.get(c.id);
    return !o || (o.position ?? 0) !== c.position || (o.group_id || null) !== (c.group_id || null);
  });
  const groupChanges = groups.filter(g => {
    const o = oldGroup.get(g.id);
    return !o || (o.position ?? 0) !== g.position;
  });
  return { cats, groups, catChanges, groupChanges };
}

// Een categorie (uit een hoofdcategorie of los) in hoofdcategorie `gid`
// zetten (achteraan), of met gid = null los zetten direct ná haar oude blok.
export function moveCatInTree(top, catId, gid) {
  let cat = null;
  let fromIdx = -1;
  const out = [];
  top.forEach((t, i) => {
    if (t.type === "cat") {
      if (t.cat.id === catId) { cat = t.cat; fromIdx = out.length; return; }
      out.push(t);
    } else {
      const hit = t.cats.find(c => c.id === catId);
      if (hit) { cat = hit; fromIdx = out.length + 1; out.push({ ...t, cats: t.cats.filter(c => c.id !== catId) }); return; }
      out.push({ ...t, cats: t.cats.slice() });
    }
  });
  if (!cat) return top;
  if (gid) {
    const gi = out.findIndex(t => t.type === "group" && t.group.id === gid);
    if (gi < 0) return top;
    out[gi] = { ...out[gi], cats: [...out[gi].cats, cat] };
  } else {
    out.splice(Math.max(0, Math.min(fromIdx, out.length)), 0, { type: "cat", key: cat.id, cat });
  }
  return out;
}

// --- Boekingspagina -------------------------------------------------------
// Waarde van het filter: "all" | categorie-id | "g:"+hoofdcategorie-id.

export function servicesForFilter(services, categories, active) {
  if (!active || active === "all") return services || [];
  if (String(active).startsWith("g:")) {
    const gid = active.slice(2);
    const ids = new Set((categories || []).filter(c => c.group_id === gid).map(c => c.id));
    return (services || []).filter(s => ids.has(s.category_id));
  }
  return (services || []).filter(s => s.category_id === active);
}

// Twee rijen knoppen. Zonder (gebruikte) hoofdcategorieën is rij 1 precies
// de oude rij en is er geen rij 2.
export function chipRows(categories, groups, services, active, lang) {
  const used = new Set((services || []).map(s => s.category_id).filter(Boolean));
  const top = categoryTree(categories, groups);
  const row1 = [];
  for (const t of top) {
    if (t.type === "cat") {
      if (used.has(t.cat.id)) row1.push({ id: t.cat.id, label: catNameOf(t.cat, lang) });
    } else {
      const usedCats = t.cats.filter(c => used.has(c.id));
      if (usedCats.length) row1.push({ id: t.key, label: catNameOf(t.group, lang), cats: usedCats });
    }
  }
  let row1Active = active || "all";
  if (row1Active !== "all" && !String(row1Active).startsWith("g:")) {
    const holder = row1.find(r => r.cats && r.cats.some(c => c.id === row1Active));
    if (holder) row1Active = holder.id;
  }
  const holder = row1.find(r => r.id === row1Active && r.cats);
  const row2 = holder && holder.cats.length > 1
    ? [{ id: holder.id, label: lang === "nl" ? "Alles" : lang === "es" ? "Todo" : "All" },
       ...holder.cats.map(c => ({ id: c.id, label: catNameOf(c, lang) }))]
    : null;
  return { row1, row1Active, row2, row2Active: active || "all" };
}
