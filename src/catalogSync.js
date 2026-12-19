// ─── Prijslijst bijwerken: open bewerkvensters (18-12-2026) ───
// OwnerApp en StaffApp halen de prijslijst opnieuw op als je terugkeert naar
// het scherm (zie "Prijslijst bijwerken bij terugkeer" in beide). Een
// bewerkvenster van een dienst, optie of extra dat open bleef staan terwijl je
// elders in de app was, houdt de waarden van toen het openging; bewaren
// schrijft ze allemaal terug. Is precies die rij intussen elders gewijzigd
// (of verwijderd), dan moet dat venster dicht: anders zet "Opslaan" de oude
// prijs of naam terug over de nieuwe heen. Vensters waarvan de rij niet
// veranderde blijven gewoon open, met wat je al had getypt.

// De velden die de bewerkvensters van de eigenaar uit het formulier bewaren.
// Andere wijzigingen (volgorde, foto, icoon) raken het venster niet.
export const OWNER_EDIT_FIELDS = {
  service: ["name_nl", "name_en", "name_es", "description_nl", "description_en", "description_es", "price", "duration", "category_id"],
  variant: ["name_nl", "name_en", "name_es", "description_nl", "description_en", "description_es", "price", "duration", "per_unit"],
  extra: ["name_nl", "name_en", "name_es", "price", "duration", "per_unit", "excluded_staff_ids"],
}
// De vensters in de medewerkers-app bewaren minder. Het Spaans komt daar uit
// de huidige (al bijgewerkte) rij, niet uit het formulier; een wijziging
// van de eigenaar aan iets wat zij niet bewaart, sluit haar venster niet.
export const STAFF_EDIT_FIELDS = {
  service: ["name_nl", "name_en", "price", "duration"],
  variant: ["name_nl", "name_en", "description_nl", "description_en", "price", "duration"],
  extra: ["name_nl", "name_en", "price"],
}

// Lokaal bewaarde waarden staan soms als tekst in de staat ("77", "34.50",
// "36.555", "70.5"), die uit de database als numeric(10,2) of geheel getal.
// Prijzen in centen vergelijken, afgerond zoals Postgres (half van nul af):
// eerst de binaire ruis weg (32.995 * 100 = 3299.4999…), dan afronden. Duur
// zoals de bewaarknoppen hem sturen (parseInt). Leeg en null tellen als
// hetzelfde; lijsten (uitgesloten teamleden) zonder volgorde.
// Bedrag in centen, afgerond zoals Postgres numeric (half van nul af): eerst
// de binaire ruis weg (32.995 * 100 = 3299.4999…), dan afronden.
export function centsOf(n) {
  return Math.round(Number((n * 100).toPrecision(12)))
}

function norm(field, v) {
  if (field === "price" || field === "duration") {
    if (v === null || v === undefined || v === "") return null
    const n = Number(v)
    if (!Number.isFinite(n)) return String(v)
    return field === "price" ? centsOf(n) : Math.trunc(n)
  }
  if (Array.isArray(v)) return [...v].map(String).sort().join(",")
  if (v === null || v === undefined) return ""
  return typeof v === "boolean" ? v : String(v)
}

function rowOf(services, kind, id) {
  for (const s of services || []) {
    if (kind === "service") { if (s.id === id) return s; continue }
    const pool = kind === "variant" ? s.variants : s.extras
    const hit = (pool || []).find(x => x.id === id)
    if (hit) return hit
  }
  return null
}

// editing = { service: id|null, variant: id|null, extra: id|null }.
// Geeft per open venster dat dicht moet { kind, row, gone }. Een rij die er
// vóór deze beurt al niet meer was (zelf verwijderd) telt niet: die is niet
// "elders" verdwenen.
export function staleEditors(before, after, editing, fields = OWNER_EDIT_FIELDS) {
  const out = []
  for (const kind of ["service", "variant", "extra"]) {
    const id = editing?.[kind]
    if (!id) continue
    const was = rowOf(before, kind, id)
    if (!was) continue
    const now = rowOf(after, kind, id)
    if (!now) { out.push({ kind, row: was, gone: true }); continue }
    if ((fields[kind] || []).some(f => norm(f, was[f]) !== norm(f, now[f]))) out.push({ kind, row: now, gone: false })
  }
  return out
}

// ownList: StaffApp, waar een dienst ook uit beeld gaat als de eigenaar hem
// bij dit teamlid weghaalt; dan niet "verwijderd" zeggen.
export function editClosedMessage(hit, lang, { ownList = false } = {}) {
  const r = hit?.row || {}
  const nm = (lang === "nl" ? r.name_nl : lang === "es" ? (r.name_es || r.name_en || r.name_nl) : (r.name_en || r.name_nl)) || ""
  const what = nm ? `“${nm}”` : (lang === "nl" ? "Dit onderdeel" : lang === "es" ? "Este elemento" : "This item")
  if (hit?.gone && ownList) {
    return lang === "nl" ? `${what} staat niet meer in je lijst. Je open bewerking is gesloten.`
      : lang === "es" ? `${what} ya no está en tu lista. Tu edición abierta se cerró.`
      : `${what} is no longer in your list. Your open edit was closed.`
  }
  if (hit?.gone) {
    return lang === "nl" ? `${what} is intussen elders verwijderd. Je open bewerking is gesloten.`
      : lang === "es" ? `${what} se eliminó en otro lugar. Tu edición abierta se cerró.`
      : `${what} was deleted elsewhere. Your open edit was closed.`
  }
  return lang === "nl" ? `${what} is intussen elders gewijzigd. Je open bewerking is gesloten, open hem opnieuw.`
    : lang === "es" ? `${what} se modificó en otro lugar. Tu edición abierta se cerró; ábrela de nuevo.`
    : `${what} was changed elsewhere. Your open edit was closed; please open it again.`
}

// Volgorde na een verversing. De vraag heeft geen ORDER BY, en rijen met
// dezelfde sorteerwaarde (zelfde positie en aanmaakmoment, bijvoorbeeld na een
// import in één keer) komen na elke wijziging in een andere volgorde uit de
// database. Bij zo'n gelijke stand houdt een rij de plek die hij al had; nieuwe
// rijen komen erachter, in de volgorde van de database. Zonder vorige lijst
// (eerste keer laden) blijft de volgorde van de database staan, zoals altijd.
export function tieByPrevious(prev) {
  const rank = new Map((prev || []).map((r, i) => [r.id, i]))
  return (a, b) => {
    const ra = rank.has(a.id) ? rank.get(a.id) : Infinity
    const rb = rank.has(b.id) ? rank.get(b.id) : Infinity
    return ra === rb ? 0 : ra < rb ? -1 : 1
  }
}
