import { createClient } from '@supabase/supabase-js'

// Fallbacks are the PUBLIC url + publishable key (they ship in every browser
// bundle anyway, so hardcoding them leaks nothing). Without these, a Vercel
// build that's missing the VITE_ env vars produces a bundle where
// createClient(undefined) throws during module init — the whole app dies
// before first paint (the 2026-07-20 "black screen" production outage).
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://pqvovkwqkapmpibktpwb.supabase.co'
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_KEY || 'sb_publishable_9a56u0YAwjJFjeQ6AGpJeg_qrzPnl0k'

// Exposed so features can build public edge-function URLs (e.g. the
// iCal calendar-feed subscription link shown in owner settings).
export const supabaseUrl = SUPABASE_URL

// ─── Schrijfacties op de prijslijst bijhouden (18-12-2026) ───
// OwnerApp en StaffApp halen de prijslijst (diensten, opties, extra's,
// categorieën, teamprijzen) opnieuw op als je terugkeert naar het scherm. Een
// eigen wijziging die op dat moment nog onderweg is (sleepvolgorde, net
// toegevoegde dienst) mag daar niet door overschreven of verdubbeld worden:
// het antwoord van de inhaalslag kan van vóór die schrijfactie zijn. Daarom
// houdt deze fetch de lopende schrijfacties op die tabellen bij; zolang er
// één loopt, of er net één klaar is, slaat de inhaalslag een beurt over. Een
// schrijfactie die na een minuut nog niet terug is telt niet meer mee: een
// verbinding die blijft hangen mag het bijwerken niet de hele dag tegenhouden.
const CATALOG_WRITE_RE = /\/rest\/v1\/(services|service_variants|service_extras|service_photos|service_categories|service_category_groups|staff_services|staff_service_prices|staff_extra_exclusions)(\?|$)/
const CATALOG_WRITE_STALE_MS = 60000
const catalogWritesOpen = new Map() // volgnummer -> starttijd
let catalogWriteSeq = 0
let catalogWriteEndedAt = 0
export function catalogWriteBusy(graceMs = 2000) {
  const now = Date.now()
  for (const startedAt of catalogWritesOpen.values()) {
    if (now - startedAt < CATALOG_WRITE_STALE_MS) return true
  }
  return now - catalogWriteEndedAt < graceMs
}
function trackedFetch(input, init) {
  const method = String(init?.method || (typeof input === 'object' && input?.method) || 'GET').toUpperCase()
  const url = typeof input === 'string' ? input : (input?.url || String(input))
  if (method === 'GET' || method === 'HEAD' || !CATALOG_WRITE_RE.test(url)) return fetch(input, init)
  const id = ++catalogWriteSeq
  catalogWritesOpen.set(id, Date.now())
  return fetch(input, init).finally(() => {
    catalogWritesOpen.delete(id)
    catalogWriteEndedAt = Date.now()
  })
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { global: { fetch: trackedFetch } })

// Id van de ingelogde gebruiker, of null zonder (geldige) sessie. getSession
// kan op een vergrendeling wachten (verversen na het wakker worden): na
// timeoutMs geeft dit null, dan slaat de inhaalslag een beurt over in plaats
// van te blijven hangen. Gebruikt door de inhaalslagen in OwnerApp/StaffApp:
// zonder sessie zou hun vraag met de publieke sleutel gaan (andere, kleinere
// antwoorden), en logt in een ander tabblad iemand anders in, dan hoort het
// antwoord niet bij deze salon.
export async function sessionUserId(timeoutMs = 10000) {
  const auth = await Promise.race([
    supabase.auth.getSession().then(r => r.data, () => null),
    new Promise(resolve => setTimeout(() => resolve(null), timeoutMs)),
  ])
  return auth?.session?.user?.id || null
}

// ─── TEAMLID-UITNODIGING (R-02) ──────────────────────────────
// De eigenaar mailt een stylist een link: vellu.cc/owner?invite=<token>. Het
// token bewijst dat de stylist die mailbox leest. Vroeger koppelde de app een
// teamlid-rij op e-mailadres alleen (bij aanmelden en bij inloggen), en
// aanmelden wordt automatisch bevestigd: wie het adres kende, kon de plek
// innemen. /owner bewaart het token in sessionStorage zodat het de stap
// aanmelden/inloggen overleeft; de koppeling zelf doet de database
// (rpc claim_staff_invite, alleen met een geldig, niet verlopen token).
const STAFF_INVITE_KEY = 'vellu_staff_invite'
const INVITE_RE = /^[0-9a-f]{64}$/i

// Leest ?invite= één keer uit de adresbalk, bewaart het token en haalt het
// daarna uit de URL (niet in de browsergeschiedenis, niet in een gedeelde
// link). Een kapot token wordt genegeerd.
export function rememberStaffInviteFromUrl() {
  try {
    const u = new URL(window.location.href)
    if (!u.searchParams.has('invite')) return
    const tok = (u.searchParams.get('invite') || '').trim()
    if (INVITE_RE.test(tok)) sessionStorage.setItem(STAFF_INVITE_KEY, tok)
    u.searchParams.delete('invite')
    window.history.replaceState(window.history.state, '', u)
  } catch { /* private mode: dan geen uitnodiging onthouden */ }
}

export function readStaffInvite() {
  try {
    const tok = sessionStorage.getItem(STAFF_INVITE_KEY) || ''
    return INVITE_RE.test(tok) ? tok : ''
  } catch { return '' }
}

export function clearStaffInvite() {
  try { sessionStorage.removeItem(STAFF_INVITE_KEY) } catch { /* niets te wissen */ }
}

// Eén claim per token tegelijk. Na het aanmelden lopen twee paden bijna
// gelijk op (het aanmeldformulier zelf en de sessie-check van /owner die op
// SIGNED_IN reageert); twee losse rpc-aanroepen zouden elkaar in de weg
// zitten: de tweede krijgt "al gebruikt" terwijl de eerste net slaagde.
// Uitkomst: 'claimed' | 'invalid_or_expired' | 'has_salon' | 'already_staff' |
// 'not_own_row' | 'failed'. Bij 'failed' (netwerk, geen sessie) blijft het
// token staan voor een volgende poging; bij de andere is het voor DEZE browser
// klaar. 'not_own_row': de ingelogde eigenaar opende de link van een teamlid;
// de link zelf blijft geldig voor dat teamlid.
let inviteClaim = null
export function claimStaffInvite(token) {
  if (!token) return Promise.resolve('failed')
  if (inviteClaim && inviteClaim.token === token) return inviteClaim.promise
  const promise = Promise.resolve(supabase.rpc('claim_staff_invite', { p_token: token }))
    .then(({ data, error }) => {
      if (!error && data && data.success === true) { clearStaffInvite(); return 'claimed' }
      const code = data && data.error
      if (code === 'invalid_or_expired' || code === 'has_salon' || code === 'already_staff' || code === 'not_own_row') { clearStaffInvite(); return code }
      inviteClaim = null
      return 'failed'
    }, () => { inviteClaim = null; return 'failed' })
  inviteClaim = { token, promise }
  return promise
}

// ─── HERSTELLINK (WACHTWOORD VERGETEN) ───────────────────────
// Loopt via de edge function request-password-reset: die vindt ook een
// Gmail-variant van het login-adres (puntjes, +label, googlemail.com) en
// stuurt de herstelmail dan naar het opgeslagen adres. Antwoordt altijd
// hetzelfde, of er nu een account is of niet. Werkt de functie niet (netwerk,
// 5xx), dan valt dit terug op de gewone Supabase-aanvraag met het exacte adres.
// Geeft { ok: true } of { ok: false, rateLimited?: true, error? }.
export async function requestPasswordReset(email) {
  const clean = String(email || '').trim().toLowerCase()
  if (!clean) return { ok: false, error: 'missing_email' }
  try {
    const { data, error } = await supabase.functions.invoke('request-password-reset', { body: { email: clean } })
    if (!error && data?.ok) return { ok: true }
    let code = ''
    try { code = (await error?.context?.json?.())?.error || '' } catch { /* geen json */ }
    if (code === 'rate_limited') return { ok: false, rateLimited: true }
    if (code === 'invalid_email') return { ok: false, error: 'invalid_email' }
  } catch { /* val terug op de gewone aanvraag */ }
  const redirectTo = `${window.location.origin}/owner`
  const { error } = await supabase.auth.resetPasswordForEmail(clean, { redirectTo })
  if (!error) return { ok: true }
  // Een 429 van Supabase zelf komt alleen bij adressen MET account (limiet per
  // gebruiker). Melden we die apart, dan verraadt dat het account; er is dan
  // net al een link verstuurd, dus de neutrale "als er een account is"-tekst klopt.
  if (error.status === 429 || /rate limit|security purposes/i.test(error.message || '')) return { ok: true }
  return { ok: false, error: error.message || 'failed' }
}
