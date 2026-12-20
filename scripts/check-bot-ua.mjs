// node scripts/check-bot-ua.mjs
// Controleert dat de botlijst in middleware.js (homepage "/") en de
// user-agent-regel van /:slug in vercel.json (salonpagina's) precies dezelfde
// namen hebben. vercel.json kan geen commentaar dragen; vandaar dit script.
// Exitcode 1 bij een verschil.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Zonder BOM (PowerShell 5.1 schrijft er soms een): anders faalt JSON.parse
// en daarmee elke build.
const read = (f) => fs.readFileSync(path.join(root, f), "utf8").replace(/^\uFEFF/, "");
const vercel = JSON.parse(read("vercel.json"));
const mw = read("middleware.js");

const slugRule = (vercel.rewrites || []).find(r => r.destination === "/api/og?slug=:slug");
const uaHas = slugRule && (slugRule.has || []).find(h => h.type === "header" && h.key === "user-agent");
if (!uaHas) { console.error("vercel.json: geen /:slug-regel met user-agent gevonden"); process.exit(1); }
const vm = /^\.\*\((.+)\)\.\*$/.exec(uaHas.value);
const mm = /const BOT_UA = \/\((.+)\)\/;/.exec(mw);
if (!vm || !mm) { console.error("lijst niet te lezen:", !vm ? "vercel.json" : "middleware.js"); process.exit(1); }

const a = vm[1].split("|"), b = mm[1].split("|");
const onlyV = a.filter(x => !b.includes(x)), onlyM = b.filter(x => !a.includes(x));
if (onlyV.length || onlyM.length || a.join("|") !== b.join("|")) {
  if (onlyV.length) console.error("alleen in vercel.json:", onlyV.join(", "));
  if (onlyM.length) console.error("alleen in middleware.js:", onlyM.join(", "));
  if (!onlyV.length && !onlyM.length) console.error("zelfde namen, andere volgorde");
  process.exit(1);
}
console.log(`ok: ${a.length} bots, gelijk in vercel.json en middleware.js`);
