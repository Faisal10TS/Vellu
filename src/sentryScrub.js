// Haalt tokens uit alles wat naar Sentry gaat (08-12-2026).
//
// Waarom: de Sentry-SDK legt de volledige paginaregel vast (event.request.url,
// Referer, navigatie-breadcrumbs from/to, fetch/xhr-URL's). Vellu gebruikt de
// implicit flow van supabase-js, dus een herstellink landt op
// /owner#access_token=...&refresh_token=...&type=recovery. supabase-js wist die
// hash daarna (window.location.hash = ""), wat een navigatie-breadcrumb oplevert
// met de oude URL als "from". Elke latere fout in die sessie stuurde zo een
// werkende sessie naar Sentry. Hetzelfde gold voor de links met een token in het
// pad of de query (annuleren, beoordelen, uitnodigen, review).
//
// Puur en zonder Sentry-import, zodat het los te testen is.

const FILTERED = "[filtered]";

// Paden met een token als tweede segment: /cancel/:token, /beoordeel/:token,
// /rate/:token, /pay/:token, /card/:token (App.jsx-routes; /pay = betaallink,
// 08-12-2026; /card = stempelkaart van de klant, 12-12-2026).
const PATH_TOKEN_RE = /(\/(?:cancel|beoordeel|rate|pay|card)\/)[^/?#\s"'<>]+/gi;

// Queryparameters die een geheim of token dragen. "review" is ook de oude
// vorm ?review=true, die blijft leesbaar.
const SECRET_PARAMS = new Set([
  "access_token", "refresh_token", "provider_token", "provider_refresh_token",
  "token", "token_hash", "code", "state", "invite", "review", "t", "k",
  "apikey", "secret",
]);
const QUERY_PARAM_RE = /([?&#])([a-z_]+)=([^&#\s"'<>]*)/gi;

// Een hash die op auth- of tokengegevens lijkt, gaat er in zijn geheel af.
const HASH_SECRET_RE = /(access_token|refresh_token|provider_token|token|type=(recovery|signup|invite|magiclink|email_change)|code=)/i;
const HASH_RE = /#[^\s"'<>]*/g;

export function scrubUrl(value) {
  if (typeof value !== "string" || value.length === 0) return value;
  // Snelle uitweg: alleen strings waar iets in kan zitten.
  if (!/[#?&]|\/(cancel|beoordeel|rate|pay|card)\//i.test(value)) return value;
  let out = value.replace(HASH_RE, (h) => (HASH_SECRET_RE.test(h) ? "#" + FILTERED : h));
  out = out.replace(PATH_TOKEN_RE, (_m, prefix) => prefix + FILTERED);
  out = out.replace(QUERY_PARAM_RE, (m, sep, name, val) => {
    const key = name.toLowerCase();
    if (!SECRET_PARAMS.has(key) || val === "" || val === FILTERED) return m;
    if (key === "review" && val === "true") return m;
    return `${sep}${name}=${FILTERED}`;
  });
  return out;
}

// Loopt een object of array door en scrubt elke string. Begrensd in diepte en
// aantal, zodat een rare payload de pagina niet ophoudt. Wijzigt in place en
// geeft het object terug (zoals Sentry's beforeSend verwacht).
export function scrubDeep(node, depth = 0, seen = new WeakSet()) {
  if (typeof node === "string") return scrubUrl(node);
  if (!node || typeof node !== "object" || depth > 8) return node;
  if (seen.has(node)) return node;
  seen.add(node);
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length && i < 500; i++) node[i] = scrubDeep(node[i], depth + 1, seen);
    return node;
  }
  let n = 0;
  for (const key of Object.keys(node)) {
    if (++n > 500) break;
    const v = node[key];
    if (typeof v === "string") node[key] = scrubUrl(v);
    else if (v && typeof v === "object") scrubDeep(v, depth + 1, seen);
  }
  return node;
}

export function scrubEvent(event) {
  if (!event || typeof event !== "object") return event;
  if (event.request?.headers) {
    for (const h of Object.keys(event.request.headers)) {
      if (/^(authorization|apikey|cookie)$/i.test(h)) delete event.request.headers[h];
    }
  }
  // Querystring kan als string, object of [naam, waarde]-lijst binnenkomen;
  // die vormen hebben geen "?" ervoor, dus apart behandelen.
  const qs = event.request?.query_string;
  if (typeof qs === "string" && qs) event.request.query_string = scrubUrl("?" + qs).slice(1);
  else if (Array.isArray(qs)) {
    event.request.query_string = qs.map((pair) => Array.isArray(pair) && SECRET_PARAMS.has(String(pair[0]).toLowerCase()) && !(String(pair[0]).toLowerCase() === "review" && pair[1] === "true") ? [pair[0], FILTERED] : pair);
  } else if (qs && typeof qs === "object") {
    for (const k of Object.keys(qs)) {
      if (SECRET_PARAMS.has(k.toLowerCase()) && !(k.toLowerCase() === "review" && qs[k] === "true")) qs[k] = FILTERED;
    }
  }
  return scrubDeep(event);
}

// Breadcrumbs worden op het moment zelf gemaakt en verwijzen soms naar echte
// app-objecten (console.log-argumenten). Daarom hier NIETS in place wijzigen:
// een ondiepe kopie met alleen de strings op het eerste niveau gescrubd. Wat
// dieper zit, pakt scrubEvent op de genormaliseerde kopie vlak vóór verzenden.
export function scrubBreadcrumb(breadcrumb) {
  if (!breadcrumb || typeof breadcrumb !== "object") return breadcrumb;
  const out = { ...breadcrumb };
  if (typeof out.message === "string") out.message = scrubUrl(out.message);
  if (out.data && typeof out.data === "object" && !Array.isArray(out.data)) {
    const data = {};
    for (const k of Object.keys(out.data)) {
      const v = out.data[k];
      if (typeof v === "string") data[k] = scrubUrl(v);
      else if (Array.isArray(v)) data[k] = v.map((x) => (typeof x === "string" ? scrubUrl(x) : x));
      else data[k] = v;
    }
    out.data = data;
  }
  return out;
}
