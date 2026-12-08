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

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY)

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
