// middleware.js — de homepage (vellu.cc/) leesbaar voor AI-crawlers
// (20-12-2026). Vercel Routing Middleware; draait alleen voor "/".
//
// WAAROM
// AI-crawlers (GPTBot, ClaudeBot, PerplexityBot, ...) en linkvoorbeeld-bots
// draaien geen JavaScript. Op vellu.cc/ zagen ze alleen het laadscherm
// ("vellu"), want de homepage bouwt de app pas in de browser. Voor
// salonpagina's regelt vercel.json dat al (/:slug met een user-agent-regel
// naar api/og.js), maar "/" komt rechtstreeks uit dist/index.html, vóór elke
// rewrite in vercel.json. Daarom hier.
//
// HOE
// Is de user-agent een bekende bot, dan herschrijven (geen doorverwijzing)
// naar /api/og?home=1: index.html met de homepage als gewone HTML in
// <div id="root"> (src/homeStaticHtml.js), dezelfde tekst als de app laat
// zien. Mensen: niets, ze krijgen gewoon index.html en de app. Elke fout:
// ook niets (dan gewoon index.html, precies zoals vroeger).
// api/og.js haalt zelf /index.html op (niet "/") met user-agent
// "vellu-og-shell": die komt hier dus nooit langs, geen lus.
//
// BOTLIJST: precies dezelfde namen als de user-agent-regel van /:slug in
// vercel.json (daar kan geen commentaar bij: JSON). Wijzig ze samen en draai
// daarna `node scripts/check-bot-ua.mjs` (vergelijkt de twee lijsten).
//
// Geen pakketten: rewrite() en next() van @vercel/functions zijn alleen deze
// twee headers (x-middleware-rewrite / x-middleware-next) op een lege Response.
// Runtime: de standaard van het project (Edge); er staan geen Node-API's in.

export const config = { matcher: "/" };

// Zelfde lijst als vercel.json (/:slug, has user-agent).
const BOT_UA = /(facebookexternalhit|Facebot|WhatsApp|Twitterbot|Slackbot|LinkedInBot|TelegramBot|Discordbot|Pinterestbot|SkypeUriPreview|Googlebot|Google-InspectionTool|bingbot|Applebot|DuckDuckBot|GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-SearchBot|Claude-User|PerplexityBot|Perplexity-User|meta-webindexer|meta-externalagent|meta-externalfetcher|Amazonbot|DuckAssistBot|MistralAI-User|CCBot)/;

const next = () => new Response(null, { headers: { "x-middleware-next": "1" } });

export default function middleware(request) {
  try {
    if (request.method !== "GET" && request.method !== "HEAD") return next();
    const url = new URL(request.url);
    if (url.pathname !== "/") return next();
    const ua = request.headers.get("user-agent") || "";
    if (!BOT_UA.test(ua)) return next();
    return new Response(null, { headers: { "x-middleware-rewrite": new URL("/api/og?home=1", url).toString() } });
  } catch {
    return next();
  }
}
