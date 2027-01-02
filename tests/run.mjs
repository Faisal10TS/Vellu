// Alle tests:            node tests/run.mjs
// Eén onderwerp:         node tests/run.mjs tellen          (meer: tellen,scanner)
// Welke zijn er:         node tests/run.mjs --lijst
// Zelf rondkijken:       node tests/run.mjs --openhouden   (zie proefje() in lib.mjs)
// Slagen ze allemaal, dan mag precies deze versie live (zie slot.mjs).
import http from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HIER, PROJECT, cameraHtml, chromePad, hoofdmap, laadPuppeteer, puppeteerPad, startChrome, wacht } from "./lib.mjs";
import { bewijsPad, vanMap } from "./kenmerk.mjs";

const delen = {};
for (const f of ["reken", "schermen", "boeken", "scanner", "tellen", "kassa", "groet", "melding", "team", "medewerker", "nieuweversie", "teamlogin", "saloncomputer", "terug", "planning", "nieuwsbrief", "mail", "beheer", "start", "rondleiding", "startmails"]) Object.assign(delen, (await import(`./${f}.mjs`)).delen);
const arg = process.argv.slice(2);

// ── Eén onderdeel, in een eigen proces met een eigen Chrome ───────────
if (arg[0] === "--deel") {
  const [, naam, basis, werk] = arg, D = delen[naam]; let fout = 0, aantal = 0, chrome;
  const goed = (wat, ok, uitleg = "") => { aantal++; if (!ok) { fout++; if (fout === 7) console.log("    (nog meer fouten, dit zijn de eerste zes)"); if (fout < 7) console.log(`    FOUT  ${wat}${uitleg ? `\n          ${uitleg}` : ""}`); } };
  const klaar = async () => { await chrome?.close().catch(() => {}); console.log(`#${aantal} ${fout}`); process.exit(fout ? 1 : 0); };
  setTimeout(() => { goed("op tijd klaar", false, "langer dan 150 seconden"); klaar(); }, 150000);
  const t = { goed, basis, platen: join(werk, "beeld") };
  try {
    if (D.chrome !== false) t.chrome = chrome = await startChrome(await laadPuppeteer(), join(werk, "camera.mjpeg"));
    await D.doe(t);
  } catch (e) { goed("liep vast", false, String(e?.stack || e).replace(/\n\s+at .*node_modules.*/g, "").slice(0, 700)); }
  // Bij een fout: bewaar hoe het scherm er op het laatst uitzag.
  if (fout && t.pagina && !t.pagina.isClosed()) { mkdirSync(t.platen, { recursive: true }); await t.pagina.screenshot({ path: join(t.platen, naam.replace(/[^a-z0-9]+/gi, "-") + ".png") }).catch(() => {}); }
  await klaar();
}

if (arg[0] === "--lijst") { console.log(Object.keys(delen).join("\n")); process.exit(0); }

// ── Alles klaarzetten ─────────────────────────────────────────────────
const openhouden = arg[0] === "--openhouden", zoek = openhouden ? "" : arg.join(" ").toLowerCase(), namen = Object.keys(delen).filter((n) => zoek.split(",").some((z) => n.toLowerCase().includes(z.trim()))), alles = !zoek;
if (!namen.length) { console.error(`Geen test met "${zoek}" in de naam. Zie: node tests/run.mjs --lijst`); process.exit(2); }
if (!puppeteerPad()) { console.error(`Nog niet geïnstalleerd. Eén keer doen:\n  npm ci --prefix "${join(existsSync(join(hoofdmap(), "tests/package.json")) ? hoofdmap() : PROJECT, "tests")}"`); process.exit(2); }
if (!chromePad()) { console.error("Chrome niet gevonden. Zet het pad in de omgevingsvariabele CHROME."); process.exit(2); }
const begin = Date.now(), sec = (t = begin) => Math.round((Date.now() - t) / 1000) + " s";
// Mappen van mislukte rondes (met beelden) blijven een dag staan.
for (const m of readdirSync(tmpdir()).filter((x) => /^vellu-(tests|kenmerk)-/.test(x))) { const pad = join(tmpdir(), m); try { if (Date.now() - statSync(pad).mtimeMs > 864e5) rmSync(pad, { recursive: true, force: true }); } catch { /* nog in gebruik */ } }
const werk = mkdtempSync(join(tmpdir(), "vellu-tests-")), kenmerk = vanMap();
const bouwen = async () => {
  execFileSync(process.execPath, ["scripts/check-bot-ua.mjs"], { cwd: PROJECT, stdio: "pipe" });
  const vite = join(dirname(createRequire(join(PROJECT, "package.json")).resolve("vite/package.json")), "bin/vite.js");
  await new Promise((ok, mis) => { let uit = ""; const k = spawn(process.execPath, [vite, "build", "--outDir", join(werk, "app"), "--emptyOutDir", "--logLevel", "error"], { cwd: PROJECT }); k.stdout.on("data", (d) => (uit += d)); k.stderr.on("data", (d) => (uit += d)); k.on("close", (c) => (c ? mis(new Error(uit)) : ok())); });
};
const camera = async () => {
  const b = await startChrome(await laadPuppeteer()), p = await b.newPage(); await p.setViewport({ width: 640, height: 480 }); await p.setContent(cameraHtml());
  const beeld = Buffer.from(await p.screenshot({ type: "jpeg", quality: 95 })); await b.close(); writeFileSync(join(werk, "camera.mjpeg"), Buffer.concat(Array(10).fill(beeld)));
};
const SOORT = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".json": "application/json", ".wasm": "application/wasm", ".woff2": "font/woff2" };
const server = http.createServer((q, r) => {
  if (q.url.startsWith("/api/")) { r.writeHead(404); return r.end(); } // serverkant, hier niet aanwezig
  const app = join(werk, "app"); let f = resolve(app, "." + decodeURIComponent(q.url.split("?")[0]));
  if (!f.startsWith(app) || !existsSync(f) || statSync(f).isDirectory()) f = join(app, "index.html");
  r.writeHead(200, { "Content-Type": SOORT[extname(f)] || "application/octet-stream" }); r.end(readFileSync(f));
});

const draai = (naam, basis) => new Promise((ok) => {
  const op = Date.now(); let uit = ""; const k = spawn(process.execPath, [fileURLToPath(import.meta.url), "--deel", naam, basis, werk], { cwd: HIER });
  k.stdout.on("data", (d) => (uit += d)); k.stderr.on("data", (d) => (uit += d));
  k.on("close", (code) => { const m = /#(\d+) \d+\s*$/.exec(uit); ok({ naam, goed: code === 0 && !!m && +m[1] > 0, aantal: +(m?.[1] || 0), uit: uit.replace(/#\d+ \d+\s*$/, "").trimEnd(), duur: sec(op) }); });
});

let mis = [], wankel = [], controles = 0;
try {
  await Promise.all([bouwen(), camera()]);
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok)); const basis = `http://localhost:${server.address().port}`;
  if (openhouden) { console.log(`App staat klaar op ${basis}, tot je dit stopt.`); await new Promise(() => {}); }
  console.log(`App gebouwd (${sec()}). ${namen.length} onderdelen, ${process.env.TEGELIJK || 4} tegelijk.`);
  const rij = [...namen], uitslag = [];
  await Promise.all(Array.from({ length: +(process.env.TEGELIJK || 4) }, async () => { while (rij.length) { const u = await draai(rij.shift(), basis); uitslag.push(u); console.log(`${u.goed ? "  ok  " : "  FOUT"}  ${u.naam} (${u.aantal}, ${u.duur})${u.uit && !u.goed ? "\n" + u.uit : ""}`); } }));
  // Een drukke computer kan een test laten struikelen: nog één keer, nu alleen.
  // Lukt het dan wel, dan telt het, maar we zeggen het erbij.
  // Gaan er veel mis, dan ligt het daar niet aan.
  const fouten = uitslag.filter((x) => !x.goed);
  for (const u of fouten) { const weer = fouten.length <= 3 && (await draai(u.naam, basis)).goed; if (fouten.length <= 3) console.log(`Nog een keer, nu alleen: ${u.naam}: ${weer ? "goed" : "weer fout"}`); (weer ? wankel : mis).push(u.naam); }
  controles = uitslag.reduce((n, u) => n + u.aantal, 0);
} catch (e) { console.error("Kon niet testen:\n" + String(e?.message || e).slice(0, 3000)); mis.push("bouwen"); }
server.close(); await wacht(200);

if (wankel.length) console.log("LET OP, pas bij de tweede keer goed: " + wankel.join(", "));
if (mis.length) { console.log(`\nNIET GESLAAGD na ${sec()}: ${mis.join(", ")}. ${existsSync(join(werk, "beeld")) ? "Beelden: " + join(werk, "beeld") : ""}`); process.exit(1); }
rmSync(werk, { recursive: true, force: true, maxRetries: 5 });
console.log(`\nGESLAAGD: ${namen.length} onderdelen, ${controles} controles, ${sec()}.`);
if (!alles) console.log("Dit was een deel van de tests; om live te mogen moeten ze allemaal draaien.");
else if (vanMap() !== kenmerk) { console.log("Tijdens de tests is er iets in de map veranderd. Draai ze nog een keer."); process.exit(1); }
else { const f = bewijsPad(kenmerk); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify({ wanneer: new Date().toLocaleString("nl-NL"), onderdelen: namen.length, controles, wankel }, null, 1)); console.log("Deze versie mag live."); }
