// Mogelijke dubbele klantkaarten (Klanten: gele banner "mogelijke duplicates").
//
// Twee signalen:
// 1. Exact dezelfde voor- én achternaam (zonder accenten, spaties en leestekens),
//    minstens twee woorden.
// 2. Hetzelfde telefoonnummer (in internationale cijfers, via toDigits =
//    waDigits) ÉN dezelfde voornaam. Alleen hetzelfde nummer zegt te weinig:
//    moeder en dochter, of een organisatie die voor al haar mensen boekt,
//    delen een nummer maar zijn verschillende klanten.
//
// Een nummer telt niet mee als het bij 5 of meer kaarten staat (bedrijfs- of
// salonnummer; Tammy Taylor Bonaire had 40 FKPD-kaarten op één nummer) of als
// het een opvulnummer is zoals +599 000 0000 (laatste 7 cijfers allemaal gelijk).
// Aanleiding 10-12-2026: na een herimport zag TTB 177 "dubbelen", waarvan het
// grootste deel geen dubbel was.

export const DUPE_MAX_SHARED_PHONE = 4;

const plain = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const lettersOf = (s) => plain(s).replace(/[^a-z]/g, "");
// Eerste woord met letters, alleen de letters: "I-shilah Benita" -> "ishilah".
const firstNameOf = (s) => {
  for (const w of plain(s).split(/\s+/)) {
    const l = w.replace(/[^a-z]/g, "");
    if (l) return l;
  }
  return "";
};

// "Anna belle Roefs" en "Annabelle Roefs" tellen als dezelfde voornaam: de
// volledige naam van de één begint met de voornaam (minstens 4 letters) van
// de ander.
export function sameFirstName(a, b) {
  const fa = firstNameOf(a), fb = firstNameOf(b);
  if (!fa || !fb) return false;
  if (fa === fb) return true;
  const la = lettersOf(a), lb = lettersOf(b);
  return (fa.length >= 4 && lb.startsWith(fa)) || (fb.length >= 4 && la.startsWith(fb));
}

export const isPlaceholderPhone = (digits) => /^(\d)\1{6}$/.test(String(digits || "").slice(-7));

// clients: [{ key, name, phone, visitCount }]. Geeft paren terug als
// { survivor, source, byTel }; survivor = de kaart met de meeste bezoeken.
export function clientDupePairs(clients, toDigits) {
  const telGroups = new Map();
  const nameGroups = new Map();
  const add = (map, k, cl) => { if (!map.has(k)) map.set(k, []); const g = map.get(k); if (!g.includes(cl)) g.push(cl); };
  for (const cl of clients || []) {
    const d = toDigits(cl.phone);
    if (d.length >= 8 && !isPlaceholderPhone(d)) add(telGroups, d, cl);
    const nm = plain(cl.name);
    if (nm.split(/\s+/).length >= 2) {
      const k = nm.replace(/[^a-z]/g, "");
      if (k) add(nameGroups, k, cl);
    }
  }
  const byVisits = (a, b) => (b.visitCount || 0) - (a.visitCount || 0);
  const pairs = [];
  const seen = new Set();
  const push = (x, y) => {
    const [survivor, source] = byVisits(x, y) <= 0 ? [x, y] : [y, x];
    const id = [survivor.key, source.key].sort().join("|");
    if (seen.has(id)) return;
    seen.add(id);
    const d0 = toDigits(survivor.phone);
    pairs.push({ survivor, source, byTel: d0.length >= 8 && d0 === toDigits(source.phone) });
  };
  for (const group of telGroups.values()) {
    if (group.length < 2 || group.length > DUPE_MAX_SHARED_PHONE) continue;
    const sorted = group.slice().sort(byVisits);
    for (let i = 0; i < sorted.length; i++)
      for (let j = i + 1; j < sorted.length; j++)
        if (sameFirstName(sorted[i].name, sorted[j].name)) push(sorted[i], sorted[j]);
  }
  for (const group of nameGroups.values()) {
    if (group.length < 2) continue;
    const sorted = group.slice().sort(byVisits);
    for (let i = 1; i < sorted.length; i++) push(sorted[0], sorted[i]);
  }
  return pairs;
}
