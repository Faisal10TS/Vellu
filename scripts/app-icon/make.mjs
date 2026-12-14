// Vellu-appicoon (14-12-2026): "vellu" in Oswald 500, crème op espresso.
// Maakt alle icoonbestanden in public/ opnieuw. Zie README.md hiernaast.
//
//   node scripts/app-icon/make.mjs            (vanuit de repo-root)
//
// Nodig: puppeteer-core, fontkit en wawoff2, vindbaar via ICON_DEPS (een map met
// node_modules), plus een geïnstalleerde Chrome (CHROME of het standaardpad).
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const ROOT = process.cwd();
const PUB = path.join(ROOT, "public");
const req = createRequire(process.env.ICON_DEPS ? path.resolve(process.env.ICON_DEPS, "noop.js") : import.meta.url);
const puppeteer = req("puppeteer-core");
const fontkit = req("fontkit");
const wawoff2 = req("wawoff2");
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";

// Ontwerp. Wijzig je iets: ook de bestandsnamen ophogen (-v3), anders ziet
// een geïnstalleerde app het nieuwe icoon nooit (Chrome haalt een icoon alleen
// opnieuw op als de URL verandert) en houden browsers 7 dagen het oude vast.
const ESP = "#5B4C3A", CREAM = "#F4EFE6";
const WEIGHT = 500, TRACK = 0.02;      // = het woordmerk in de app, iets voller
const RADIUS = 96 / 512;               // afgeronde hoeken (zelfde als het oude icoon)
const FONT = path.join(PUB, "fonts", "Oswald-latin.woff2");

// frac = breedte van de inkt t.o.v. het icoon. App-iconen 0,68 (past ruim in
// de veilige cirkel van een maskable icoon); tabbladicoontjes 0,86 (zo groot
// mogelijk, want 16 px). round = transparante afgeronde hoeken; zonder = vol
// vierkant (iOS en Android ronden zelf af; transparantie wordt daar zwart).
const PNGS = [
  { file: "icon-192-v2.png", size: 192, frac: 0.68, round: true },
  { file: "icon-512-v2.png", size: 512, frac: 0.68, round: true },
  { file: "icon-maskable-512-v2.png", size: 512, frac: 0.68, round: false },
  { file: "apple-touch-icon-v2.png", size: 180, frac: 0.68, round: false },
  { file: "favicon-32-v2.png", size: 32, frac: 0.86, round: true },
  { file: "favicon-16-v2.png", size: 16, frac: 0.86, round: true },
  // Klein icoontje in de Android-statusbalk bij een pushmelding: Android kijkt
  // alleen naar de transparantie, dus witte letters op een doorzichtige grond.
  { file: "badge-96-v2.png", size: 96, frac: 0.92, round: false, badge: true },
];
const SVG_FILE = "favicon-v2.svg", SVG_FRAC = 0.86;

// 1. PNG's: in Chrome met canvas getekend, precies op de inkt gecentreerd.
const fontB64 = fs.readFileSync(FONT).toString("base64");
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
try {
  const page = await browser.newPage();
  await page.setContent("<!doctype html><title>icons</title>");
  const out = await page.evaluate(async (fontB64, specs, ESP, CREAM, WEIGHT, TRACK, RADIUS) => {
    const ff = new FontFace("IconOswald", `url(data:font/woff2;base64,${fontB64})`, { weight: "200 700" });
    document.fonts.add(await ff.load());
    const res = {};
    for (const s of specs) {
      const S = s.size, c = document.createElement("canvas");
      c.width = c.height = S;
      // willReadFrequently = tekenen op de CPU: elke run byte voor byte gelijk
      // (op de GPU verschilt de randafvlakking van grote doeken per run).
      const x = c.getContext("2d", { willReadFrequently: true });
      if (s.round) { x.beginPath(); x.roundRect(0, 0, S, S, S * RADIUS); x.clip(); }
      if (!s.badge) { x.fillStyle = ESP; x.fillRect(0, 0, S, S); }
      let fs = 100;
      const set = () => { x.font = `${WEIGHT} ${fs}px IconOswald`; x.letterSpacing = `${(fs * TRACK).toFixed(3)}px`; };
      set();
      let m = x.measureText("vellu");
      fs = (fs * S * s.frac) / (m.actualBoundingBoxRight + m.actualBoundingBoxLeft);
      set();
      m = x.measureText("vellu");
      const w = m.actualBoundingBoxRight + m.actualBoundingBoxLeft;
      const h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
      x.fillStyle = s.badge ? "#FFFFFF" : CREAM;
      x.fillText("vellu", (S - w) / 2 + m.actualBoundingBoxLeft, (S - h) / 2 + m.actualBoundingBoxAscent);
      res[s.file] = c.toDataURL("image/png").split(",")[1];
    }
    return res;
  }, fontB64, PNGS, ESP, CREAM, WEIGHT, TRACK, RADIUS);
  for (const [file, b64] of Object.entries(out)) {
    fs.writeFileSync(path.join(PUB, file), Buffer.from(b64, "base64"));
    console.log("schreef", file);
  }
} finally {
  await browser.close();
}

// 2. SVG-favicon: de letters als paden (een favicon laadt geen lettertypen).
// Eerst woff2 -> ttf: fontkit's getVariation() werkt niet op een woff2.
const ttf = Buffer.from(await wawoff2.decompress(fs.readFileSync(FONT)));
const font = fontkit.create(ttf).getVariation({ wght: WEIGHT });
const run = font.layout("vellu");
const upm = font.unitsPerEm, track = TRACK * upm;
let pen = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
const glyphs = run.glyphs.map((g, i) => {
  const x0 = pen + run.positions[i].xOffset, b = g.path.bbox;
  minX = Math.min(minX, x0 + b.minX); maxX = Math.max(maxX, x0 + b.maxX);
  minY = Math.min(minY, b.minY); maxY = Math.max(maxY, b.maxY);
  pen += run.positions[i].xAdvance + track;
  return { x0, d: g.path.toSVG() };
});
const S = 512, sc = (S * SVG_FRAC) / (maxX - minX);
const tx = (S - (maxX - minX) * sc) / 2 - minX * sc;
const ty = (S + (maxY - minY) * sc) / 2 + minY * sc; // y-as van het font wijst omhoog
const r = +(S * RADIUS).toFixed(2), f = (n) => +n.toFixed(3);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}">
  <rect width="${S}" height="${S}" rx="${r}" fill="${ESP}"/>
  <g transform="translate(${f(tx)} ${f(ty)}) scale(${f(sc)} ${f(-sc)})" fill="${CREAM}">
${glyphs.map((g) => `    <path transform="translate(${f(g.x0)} 0)" d="${g.d}"/>`).join("\n")}
  </g>
</svg>
`;
fs.writeFileSync(path.join(PUB, SVG_FILE), svg);
console.log("schreef", SVG_FILE, `(${svg.length} bytes)`);
