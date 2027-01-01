// Nagebouwde salon voor de tests: de echte, gebouwde app in Chrome, met een
// verzonnen salon. Elk verzoek naar buiten wordt onderschept, er gaat dus nooit
// iets naar de echte database. Alle namen en barcodes hieronder zijn verzonnen.
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const HIER = dirname(fileURLToPath(import.meta.url)), PROJECT = resolve(HIER, "..");
export const wacht = (ms) => new Promise((r) => setTimeout(r, ms));
// Wachten tot iets klopt in plaats van een vaste tijd: op een drukke computer duurt alles langer.
export const totdat = async (vraag, ms = 10000) => { const op = Date.now(); while (Date.now() - op < ms) { if (await vraag()) return true; await wacht(150); } return false; };

// Hoofdmap van het project, ook als we in een aparte werkmap (worktree) zitten.
export const hoofdmap = () => dirname(resolve(PROJECT, execFileSync("git", ["rev-parse", "--git-common-dir"], { cwd: PROJECT, encoding: "utf8" }).trim()));

export const puppeteerPad = () => {
  for (const map of [HIER, join(hoofdmap(), "tests")]) {
    const f = join(map, "node_modules", "puppeteer-core", "package.json");
    if (existsSync(f)) return join(map, "package.json");
  }
  return null;
};
// Elke pagina telt zijn berichten vanaf 1. Stuurt een pagina die al dicht is nog iets, dan antwoordt Chrome "deze sessie is
// weg" (-32001) zonder te zeggen welke pagina, en kwam dat op een druk moment uit bij een vraag aan de browser zelf met
// hetzelfde nummer (openen of sluiten van een andere pagina). Zo'n antwoord hoort nooit bij de browser: weglaten.
let gerepareerd = false;
export const laadPuppeteer = async () => {
  const puppeteer = (await import(pathToFileURL(createRequire(puppeteerPad()).resolve("puppeteer-core")).href)).default, soort = puppeteer.Connection.prototype;
  if (!gerepareerd) { gerepareerd = true; const lees = soort.onMessage; soort.onMessage = function (tekst) { if (tekst.includes("-32001")) { const b = JSON.parse(tekst); if (b.error?.code === -32001 && !b.sessionId) return; } return lees.call(this, tekst); }; }
  return puppeteer;
};
export const chromePad = () => [process.env.CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"].find((f) => f && existsSync(f));

// ── Verzonnen barcodes ────────────────────────────────────────────────
export const ZEEP = "5413709284612";      // gewone winkelbarcode (product 6)
export const SERUM = "0739201846758";     // Amerikaans, met een nul ervoor (product 1)
export const MONDWATER = "91364280573";   // de nul ervoor viel weg bij het inlezen (product 7)
export const OLIE = "8702951364829";      // staat ook op het nagemaakte camerabeeld (product 0)
export const KORT = "4021";               // eigen korte code (product 2)
export const DUBBEL = "5419063728151";    // staat op twee producten (3 en 4)
export const GEDEELD = "49832175604";     // staat op twaalf producten (20 t/m 31)
export const VREEMD = "4006381333931", VREEMD2 = "4000000000006"; // bij niemand

const NAMEN = ["Nagelriemolie perzik 15 ml", "Wimperserum", "Vitamine B", "Oogschaduw 301", "Lippotlood 5", "Mondspray klein", "Handzeep", "Mondspray groot", "Bodycreme"];
const PRIJZEN = [18.5, 24, 21, 12.5, 14, 9, 37.5, 16, 28];
const CODES = { 0: OLIE, 1: SERUM, 2: KORT, 3: DUBBEL, 4: DUBBEL, 5: "", 6: ZEEP, 7: MONDWATER, 10: "VB-7310", 11: "VB67310", 12: "RQ5518", 13: "RA5518", 14: "VB-731", 15: "SKU 01", 16: "SKU_10234" };

const UID = "11111111-1111-4111-8111-111111111111", SLUG = "voorbeeldsalon";
const dag = (n) => new Date(Date.now() + n * 864e5).toISOString();

const maakSalon = () => {
  const producten = Array.from({ length: 120 }, (_, i) => ({
    id: `p${String(i).padStart(3, "0")}`, owner_id: UID, name_nl: NAMEN[i] || `Product ${i}`, name_en: NAMEN[i] || `Product ${i}`,
    price: PRIJZEN[i] || 10, stock: null, stock_counted_at: null, min_stock: null, active: i !== 119, visible_online: false,
    barcode: CODES[i] ?? (i >= 20 && i < 32 ? GEDEELD : null), supplier: "Voorbeeldleverancier", position: i,
  }));
  const uren = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, { open: "09:00", close: "17:30", closed: false }]));
  const profiel = {
    id: UID, slug: SLUG, business_name: "Voorbeeldsalon", plan: "professional", subscription_status: "active", mollie_subscription_id: "x",
    plan_expires_at: dag(20), onboarding_done_at: dag(-90), account_type: "team", country_code: "BQ", accent_color: "#ff9ac6",
    business_hours: uren, created_at: dag(-90), stock_count_started_at: null,
  };
  const diensten = [
    { id: "s1", owner_id: UID, name_nl: "Manicure", name_en: "Manicure", name_es: "Manicura", category: "Nagels", price: 40, duration: 60, active: true, position: 0, service_variants: [], service_extras: [], service_photos: [] },
    { id: "s2", owner_id: UID, name_nl: "Pedicure", name_en: "Pedicure", name_es: "Pedicura", category: "Nagels", price: 45, duration: 45, active: true, position: 1, service_variants: [], service_extras: [], service_photos: [] },
  ];
  return { producten, profiel, diensten };
};

const vandaag = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Kralendijk" });
export const afspraak = (meer = {}) => ({ id: "a1", owner_id: UID, date: vandaag(), time: "10:00", duration: 60, status: "confirmed", client_name: "Testklant", client_email: "klant@example.test", client_phone: "", service_id: null, service_name: "Manicure", price: 40, staff_id: null, created_at: dag(-3), ...meer });

// Wat de nagebouwde database antwoordt. `S.modus`: "geen net" of "antwoord kwijt".
function antwoord(S, q, u) {
  const { producten: P, profiel } = S, tabel = u.pathname.split("/").pop(), een = (q.headers().accept || "").includes("vnd.pgrst.object");
  if (u.pathname.startsWith("/auth/v1/user")) return [200, S.gebruiker];
  if (u.pathname.startsWith("/auth/v1/token")) return [200, S.sessie]; // inloggen lukt altijd
  if (u.pathname.startsWith("/rest/v1/rpc/")) {
    const a = q.postData() ? JSON.parse(q.postData()) : {}; (S.vragen ||= []).push({ naam: tabel, wat: a });
    if (S.faalt?.[tabel] > 0) { S.faalt[tabel]--; return [500, { message: "storing" }]; } // zo vaak mislukt deze functie
    if (typeof S.rpc?.[tabel] === "function") return [200, S.rpc[tabel](a)]; // de test rekent het antwoord zelf uit
    if (tabel === "start_stock_count") { profiel.stock_count_started_at ||= new Date().toISOString(); return [200, profiel.stock_count_started_at]; }
    if (tabel === "count_product_stock") {
      if (!profiel.stock_count_started_at) return [400, { message: "no_stock_count" }];
      const x = P.find((r) => r.id === a.p_product_id), geteld = x.stock_counted_at && x.stock_counted_at >= profiel.stock_count_started_at;
      if (S.modus === "geen net") return null;
      if (a.p_mode === "first" && geteld) return [200, [{ stock: x.stock, counted_at: x.stock_counted_at, applied: false }]];
      x.stock = a.p_mode === "add" ? (x.stock || 0) + a.p_amount : a.p_amount; x.stock_counted_at = new Date().toISOString();
      if (S.modus === "antwoord kwijt") { S.modus = ""; return null; }
      return [200, [{ stock: x.stock, counted_at: x.stock_counted_at, applied: true }]];
    }
    if (tabel === "adjust_product_stock") { const x = P.find((r) => r.id === a.p_product_id); if (x?.stock == null) return [200, null]; x.stock = Math.max(0, x.stock + a.p_delta); return [200, x.stock]; }
    if (tabel === "finish_stock_count") {
      let n = 0;
      if (a.p_zero_rest) for (const x of P) if (x.active && !(x.stock_counted_at >= profiel.stock_count_started_at)) { x.stock = 0; x.stock_counted_at = new Date().toISOString(); n++; }
      profiel.stock_count_started_at = null; return [200, n];
    }
    if (/^get_booked_slots/.test(tabel)) return [200, []];
    if (S.rpc && tabel in S.rpc) return S.rpc[tabel] === "FOUT" ? [500, { message: "met opzet mislukt" }] : [200, S.rpc[tabel]]; // antwoorden die de test zelf geeft
    if (tabel === "newsletter_undelivered") return [200, S.nietGekregen || []];
    if (tabel === "admin_newsletters") return [200, S.nieuwsbrieven || []];
    return [200, tabel === "my_referral_count" ? 0 : tabel === "is_admin" ? !!S.beheerder : null];
  }
  if (u.pathname.startsWith("/functions/v1/") && q.method() === "POST") (S.functies ||= []).push({ naam: u.pathname.slice(14), wat: JSON.parse(q.postData() || "{}") });
  if (S.antwoord && u.pathname.slice(14) in S.antwoord) { const a = S.antwoord[u.pathname.slice(14)]; return typeof a === "function" ? a(JSON.parse(q.postData() || "{}")) : [200, a]; }
  if (u.pathname === "/functions/v1/book-appointment") { S.boeking = JSON.parse(q.postData()); return [200, { success: true, appointment_id: "a9", emails_sent: true }]; }
  if (u.pathname === "/functions/v1/create-staff-account") { (S.uitnodigingen ||= []).push(JSON.parse(q.postData())); return [200, { success: true }]; }
  if (u.pathname === "/functions/v1/send-newsletter") {
    const b = JSON.parse(q.postData() || "{}"); if (b.preview_only) return [200, { sent: 0, total: 240, parts: 1, preview: true }];
    (S.verstuurd ||= []).push(b); return [200, { sent: 240, total: 240, failed: 0 }];
  }
  if (!u.pathname.startsWith("/rest/v1/")) return [200, {}];
  // Alles wat de app wegschrijft, om na te kijken wat er echt is opgeslagen.
  if (q.method() !== "GET" && q.method() !== "HEAD") {
    (S.geschreven ||= []).push({ tabel, hoe: q.method(), wie: u.searchParams.get("id")?.slice(3), wat: q.postData() ? JSON.parse(q.postData()) : null });
    if (S.weiger === tabel) return [500, { message: "met opzet mislukt" }];
    if (S.rijen?.[tabel]) { // tabel die de test zelf vulde: wegschrijven werkt dan echt
      const T = S.rijen[tabel], wat = q.postData() ? JSON.parse(q.postData()) : null, f = u.searchParams.get("id") || "", past = (r) => (f.startsWith("in.") ? f.slice(4, -1).split(",").includes(r.id) : f === "eq." + r.id);
      if (q.method() === "POST") { const erbij = [].concat(wat).map((r) => ({ id: "n" + (S.teller = (S.teller || 0) + 1), created_at: new Date().toISOString(), ...r })); T.push(...erbij); return [201, een ? erbij[0] : erbij]; }
      const geraakt = T.filter(past); if (q.method() === "PATCH") for (const r of geraakt) Object.assign(r, wat); else S.rijen[tabel] = T.filter((r) => !past(r)); return [200, geraakt];
    }
    if (q.method() === "PATCH" && tabel === "profiles") { Object.assign(profiel, JSON.parse(q.postData())); return [200, een ? profiel : [profiel]]; }
  }
  const voldoet = (r) => [...u.searchParams].every(([k, v]) => !["id", "stock", "stock_counted_at"].includes(k) || (v === "is.null" ? r[k] == null : v === "not.is.null" ? r[k] != null : !v.startsWith("eq.") || String(r[k]) === v.slice(3)));
  if (q.method() === "PATCH" && tabel === "products") { if (S.modus === "geen net" && !u.searchParams.get("id")) return null; const rijen = P.filter(voldoet); rijen.forEach((r) => Object.assign(r, JSON.parse(q.postData()))); if (S.modus === "antwoord kwijt" || (S.modus === "elk antwoord kwijt" && u.searchParams.get("id"))) { if (S.modus === "antwoord kwijt") S.modus = ""; return null; } const k = u.searchParams.get("select")?.split(","); return [200, k ? rijen.map((r) => Object.fromEntries(k.map((x) => [x, r[x]]))) : []]; }
  if (q.method() === "POST" && tabel === "products") { const erbij = [].concat(JSON.parse(q.postData())).map((r, i) => ({ id: "x" + P.length + i, stock_counted_at: null, visible_online: true, created_at: new Date().toISOString(), ...r })); P.push(...erbij); return [201, een ? erbij[0] : erbij]; }
  if (q.method() === "DELETE" && tabel === "appointments") { S.afspraken = S.afspraken?.filter((r) => "eq." + r.id !== u.searchParams.get("id")); return [200, []]; }
  if (q.method() !== "GET" && q.method() !== "HEAD") return [201, []];
  if (S.leesfout?.(tabel, u)) return [500, { message: "storing" }]; // lezen mislukt, als de test dat zegt
  let rijen = [];
  if (tabel === "profiles") rijen = [{ ...profiel, services: S.diensten, products: P }];
  if (tabel === "public_salons") rijen = [{ ...profiel, services: S.diensten }];
  if (tabel === "services") rijen = S.diensten;
  if (tabel === "appointments") {
    // Zelfde antwoord als de echte database: alleen van deze salon, en op nummer en datum gefilterd.
    if (u.searchParams.get("id") && S.modus === "geen net") return null;
    const past = (r) => [...u.searchParams].every(([k, v]) => !["id", "owner_id", "date"].includes(k) || (v.startsWith("eq.") ? r[k] === v.slice(3) : v.startsWith("gte.") ? r[k] >= v.slice(4) : v.startsWith("lte.") ? r[k] <= v.slice(4) : true));
    rijen = q.headers().authorization?.includes(S.sleutel) ? (S.afspraken ||= [afspraak()]).filter(past) : [];
  }
  // Alleen tellen (HEAD): zonder geannuleerde afspraken en verkopen, als de app dat vraagt.
  if (tabel === "appointments" && q.method() === "HEAD") { const f = (k) => u.searchParams.get(k); rijen = rijen.filter((r) => (f("is_sale") !== "eq.false" || !r.is_sale) && (!f("status")?.startsWith("neq.") || r.status !== f("status").slice(4))); }
  if (tabel === "staff_members") rijen = (S.team || []).filter((r) => !/^eq\./.test(u.searchParams.get("id") || "") || u.searchParams.get("id") === "eq." + r.id);
  if (tabel === "manual_clients") rijen = S.klanten || [];
  if (tabel === "newsletter_campaigns") rijen = S.nieuwsbrief ? [S.nieuwsbrief] : [];
  if (S.rijen?.[tabel]) rijen = S.rijen[tabel];
  if (tabel === "products") {
    S.vragenProducten = (S.vragenProducten || 0) + 1;
    const id = u.searchParams.get("id"), sinds = u.searchParams.get("stock_counted_at");
    rijen = id ? P.filter((r) => "eq." + r.id === id) : sinds ? P.filter((r) => r.stock_counted_at >= sinds.replace(/^gte?\./, "")) : P.filter(voldoet);
  }
  if (!een) return [200, rijen];
  return rijen.length ? [200, rijen[0]] : [406, { code: "PGRST116" }];
}

// ── Apparaten ─────────────────────────────────────────────────────────
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const BREED = { width: 1440, height: 900 }, SMAL = { width: 390, height: 780, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
export const APPARAAT = {
  laptop: { ua: WINDOWS, beeld: BREED },
  // Windows-laptop met aanraakscherm die ooit "Gebruik de camera" koos.
  aanraaklaptop: { ua: WINDOWS, beeld: BREED, ooitCamera: true, grof: true, vingers: 10 },
  iphone: { ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1", beeld: SMAL, telefoon: true },
  android: { ua: "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36", beeld: SMAL, grof: true, vingers: 5, telefoon: true },
  // Een iPad noemt zich een Mac; alleen het aantal vingers verraadt hem.
  ipad: { ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", beeld: { width: 1180, height: 820 }, grof: true, vingers: 5, telefoon: true },
};

// Echte streepjescode tekenen als camerabeeld.
const streepjes = (ean) => {
  const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"], R = L.map((x) => [...x].map((b) => 1 - b).join("")), G = R.map((x) => [...x].reverse().join(""));
  const patroon = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"][+ean[0]];
  return "101" + [...ean.slice(1, 7)].map((d, i) => (patroon[i] === "L" ? L : G)[+d]).join("") + "01010" + [...ean.slice(7)].map((d) => R[+d]).join("") + "101";
};
export const cameraHtml = () => `<body style="margin:0;background:#cfc7bb"><div style="margin:130px 90px;background:#fff;padding:30px 40px;display:flex;height:160px">${[...streepjes(OLIE)].map((x) => `<i style="width:4px;height:160px;background:${x === "1" ? "#000" : "#fff"}"></i>`).join("")}</div>`;

export async function startChrome(puppeteer, camera) {
  const b = await puppeteer.launch({ executablePath: chromePad(), headless: true, args: camera ? ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${camera}`] : [] });
  // Elke toets binnen alsScanner() krijgt de tijd van de scannerklok mee.
  const c = await b.target().createCDPSession(), soort = Object.getPrototypeOf(c), stuur = soort.send; await c.detach();
  soort.send = function (wat, o, ...rest) { return stuur.call(this, wat, klok && wat === "Input.dispatchKeyEvent" ? { ...o, timestamp: klok / 1000 } : o, ...rest); };
  return b;
}

// ── Scannerklok ───────────────────────────────────────────────────────
// Een echte scanner houdt zijn tempo, hoe druk de computer ook is. Hier wacht
// elke toets op Chrome: op een volle computer werd 10 ms er 60, en dan zag de app
// terecht iemand die typt (29-12-2026: elke ronde zakten er andere scannertests).
// Daarom krijgt elke toets de tijd mee waarop de scanner hem indrukt; daar kijkt
// de app naar (e.timeStamp). Met de hand typen blijft in gewone tijd.
let klok = 0;
export const alsScanner = async (doe) => { if (klok) return doe(); klok = Date.now(); try { return await doe(); } finally { klok = 0; } };
// Binnen alsScanner: de klok precies zoveel verder. Daarbuiten: gewoon wachten.
export const tik = async (ms) => { if (klok) { klok += ms; ms = klok - Date.now(); } if (ms > 0) await wacht(ms); };
export const typ = (p, tekst, tempo = 9) => alsScanner(async () => { for (const teken of tekst) { await p.keyboard.type(teken); await tik(tempo); } });
export const enter = (p) => p.keyboard.press("Enter");

// ── De app openen ─────────────────────────────────────────────────────
// t = { goed(naam, ok, uitleg), platen, basis, chrome }
export async function open(t, { scherm = "kassa", apparaat = "laptop", taal = "nl", donker = false, adres = "/owner", ingelogd = true, vooraf, opstart } = {}) {
  const D = APPARAAT[apparaat], S = { ...maakSalon(), modus: "", uid: UID }, nu = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  S.gebruiker = { id: UID, aud: "authenticated", role: "authenticated", email: "eigenaar@example.test", created_at: dag(-90), app_metadata: {}, user_metadata: {} };
  const sessie = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: UID, exp: nu + 86400, role: "authenticated", aud: "authenticated" })}.sig`, token_type: "bearer", expires_in: 86400, expires_at: nu + 86400, refresh_token: "x", user: S.gebruiker };
  S.sessie = sessie; S.sleutel = sessie.access_token; // zonder inlog een leeg antwoord, geen fout: ook zoals de echte
  const ref = /https:\/\/(\w+)\.supabase\.co/.exec(readFileSync(join(PROJECT, "src/supabase.js"), "utf8"))[1];
  const nieuwste = /id:\s*"([^"]+)"/.exec(readFileSync(join(PROJECT, "src/releaseNotes.js"), "utf8"))[1]; // anders ligt "Wat is er nieuw" over het scherm

  vooraf?.(S); // bijvoorbeeld andere afspraken: S.afspraken = [...]

  const ruimte = await t.chrome.createBrowserContext(), wie = `${scherm}/${apparaat}`, kleedAan = async (p) => {
  await p.setUserAgent(D.ua); await p.setViewport(D.beeld);
  await p.evaluateOnNewDocument((o) => {
    if (o.sessie) localStorage.setItem(`sb-${o.ref}-auth-token`, JSON.stringify(o.sessie));
    localStorage.setItem("vellu_lang", o.taal); localStorage.setItem("vellu-theme", o.donker ? "dark" : "light");
    localStorage.setItem("vellu_release_seen_" + o.uid, o.nieuwste);
    if (!localStorage.getItem("groet_testen")) localStorage.setItem("vellu_greeting_seen_" + o.uid, "2027"); // de nieuwjaarsgroet ook niet, zie groet.mjs
    for (const k of [o.uid, o.slug]) localStorage.setItem("vellu_tour_v1_" + k, "1");
    Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false }); // een gewone bezoeker, geen testprogramma
    if (o.D.ooitCamera) localStorage.setItem("vellu_scan_camera", "1");
    if (o.D.vingers != null) Object.defineProperty(Navigator.prototype, "maxTouchPoints", { get: () => o.D.vingers });
    if (o.D.grof) { const echt = window.matchMedia.bind(window); window.matchMedia = (q) => (/pointer: ?(fine|coarse)/.test(q) ? { matches: /coarse/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : echt(q)); }
    const WS = window.WebSocket; window.WebSocket = function (u, x) { return String(u).includes("supabase.co") ? { readyState: 0, send() {}, close() {}, addEventListener() {}, removeEventListener() {} } : new WS(u, x); };
    // Bijhouden of de camera echt aan- en uitgaat.
    window.__cam = 0; window.__sporen = [];
    const M = navigator.mediaDevices; if (!M) return;
    const vraag = M.getUserMedia.bind(M); M.getUserMedia = async (c) => { window.__cam++; const s = await vraag(c); window.__sporen.push(...s.getTracks()); return s; };
  }, { sessie: ingelogd ? sessie : null, ref, taal, donker, uid: UID, slug: SLUG, nieuwste, D });

  if (opstart) await p.evaluateOnNewDocument(opstart); // bijvoorbeeld: deze browser kan delen
  p.on("pageerror", (e) => t.goed(`${wie}: geen fout in de pagina`, false, String(e?.stack || e).slice(0, 300)));
  await p.setRequestInterception(true);
  p.on("request", (q) => {
    const u = new URL(q.url());
    const weg = u.hostname === "localhost" && S.weg?.(u.pathname, u.search); // onderdeel dat (nog) niet op de server staat; een getal = dat antwoord
    if (weg === "geen internet") return q.abort("internetdisconnected"); // wel wifi: de browser zelf denkt dat hij online is
    if (weg) return q.respond({ status: weg === true ? 404 : weg, headers: { "Cache-Control": "public, max-age=31536000, immutable" }, body: weg === 204 ? "" : "weg" });
    const later = u.hostname === "localhost" && S.later?.(u.pathname); // onderdeel dat langzaam binnenkomt (ms)
    if (later) return wacht(later).then(() => q.continue()).catch(() => {});
    if (u.hostname === "localhost" || u.protocol === "data:" || u.protocol === "blob:") return q.continue();
    if (!u.hostname.endsWith("supabase.co")) return q.abort();
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*", "Access-Control-Expose-Headers": "*" };
    if (q.method() === "OPTIONS") return q.respond({ status: 204, headers: cors });
    const a = antwoord(S, q, u);
    if (S.traag && q.method() !== "GET" && (!S.traagBij || u.pathname.endsWith(S.traagBij))) return wacht(S.traag).then(() => q.respond({ status: a[0], headers: { ...cors, "Content-Type": "application/json" }, body: JSON.stringify(a[1]) })).catch(() => {}); // traag internet
    // Een telling staat bij de echte in Content-Range.
    if (a && a[0] === 200 && Array.isArray(a[1]) && /count=exact/.test(q.headers().prefer || "")) cors["Content-Range"] = `*/${a[1].length}`;
    const klaar = () => (a ? q.respond({ status: a[0], headers: { ...cors, "Content-Type": "application/json" }, body: JSON.stringify(a[1]) }) : q.abort()), later2 = S.leesTraag?.(u.pathname.split("/").pop(), u); // zo lang (ms) doet deze vraag erover
    return later2 ? wacht(later2).then(klaar).catch(() => {}) : klaar();
  });
  };
  const p = await ruimte.newPage(); t.pagina = p; await kleedAan(p);

  const klik = (sel) => p.$eval(sel, (e) => e.click());
  const h = {
    p, S, P: S.producten, profiel: S.profiel, klik, ruimte,
    dicht: () => ruimte.close(),
    // Een tweede venster van dezelfde browser ernaast: zelfde inlog en opslag, allebei in beeld.
    venster: async () => {
      const c = await t.chrome.target().createCDPSession(), nieuw = t.chrome.waitForTarget((x) => x.type() === "page" && x.url() === "about:blank" && x.browserContext() === ruimte && x !== p.target(), { timeout: 8000 });
      await c.send("Target.createTarget", { url: "about:blank", newWindow: true, browserContextId: ruimte.id, width: 1300, height: 900 }); const p2 = await (await nieuw).page(); await c.detach(); await kleedAan(p2);
      await p2.goto(t.basis + adres, { waitUntil: "domcontentloaded", timeout: 60000 }); await p2.waitForSelector("[data-tour=nav-more], [data-tour=nav-instellingen]", { timeout: 40000 }); await wacht(800); return p2;
    },
    plaat: (naam) => { mkdirSync(t.platen, { recursive: true }); return p.screenshot({ path: join(t.platen, `${scherm}-${apparaat}-${naam}.png`) }); },
    // Klik op het eerste zichtbare element, ook als het buiten beeld staat.
    zie: (sel) => p.evaluate((sel) => { const b = [...document.querySelectorAll(sel)].find((x) => x.offsetParent); b?.scrollIntoView({ block: "center" }); b?.click(); return !!b; }, sel),
    nav: async (naam) => { if (!(await p.$(`[data-tour=nav-${naam}]`))) { await klik("[data-tour=nav-more]"); await wacht(400); } await klik(`[data-tour=nav-${naam}]`); await wacht(600); },
    los: () => p.evaluate(() => document.activeElement?.blur()), // cursor nergens
    // Een scanner: tekens vlak na elkaar, en meestal een Enter.
    scan: async (code, { tempo = 10, enter = true, na = 450 } = {}) => { await alsScanner(async () => { await typ(p, code, tempo); if (enter) await p.keyboard.press("Enter"); }); await wacht(na); },
    bon: () => p.$eval("[data-kassa-cart]", (e) => e.innerText.replace(/\s+/g, " ")),
    inBon: async (naam) => +(new RegExp(naam + "\\s*[−-]\\s*(\\d+)").exec(await h.bon())?.[1] || 0),
    melding: () => p.evaluate(() => [...document.querySelectorAll("[role=status]")].map((e) => e.innerText).join(" | ")),
    camera: () => p.evaluate(() => ({ klaar: !!document.querySelector("[data-scanner-ready]"), beeld: !!document.querySelector("video"), gevraagd: window.__cam, aan: window.__sporen.filter((x) => x.readyState === "live").length })),
    // Voorraad tellen
    tekst: () => p.$eval("[data-stock-count]", (e) => e.innerText.replace(/\s+/g, " ")),
    kaart: async () => !!(await p.$("[data-count-card]")),
    aantal: () => p.$eval("[data-count-amount]", (e) => e.textContent),
    voortgang: () => p.$eval("[data-count-progress]", (e) => e.textContent),
    knop: async (tekst) => {
      const ok = await p.evaluate((s) => { const r = new RegExp(s, "i"), e = [...document.querySelectorAll("[data-stock-count] button, [data-stock-count] label")].find((x) => r.test(x.textContent.trim())); e?.click(); return !!e; }, tekst);
      if (!ok) t.goed(`${wie}: knop ${tekst} gevonden`, false); await wacht(350);
    },
    toets: async (cijfers) => { for (const d of cijfers) await h.knop(`^${d}$`); },
    bewaar: async (hoe) => { await p.click(`[data-count-save=${hoe}]`); await wacht(500); },
    zoek: async (s, enter) => { await p.click("[data-count-search]"); await p.type("[data-count-search]", s); await wacht(150); if (enter) { await p.keyboard.press("Enter"); await wacht(350); } },
    rij: async (i = 0) => { await (await p.$$("[data-count-row]"))[i].click(); await wacht(350); },
  };

  await p.goto(t.basis + adres, { waitUntil: "domcontentloaded", timeout: 60000 });
  if (adres !== "/owner") return h;
  await p.waitForSelector("[data-tour=nav-more], [data-tour=nav-instellingen]", { timeout: 40000 }); await wacht(800);
  if (scherm === "dashboard") return h;
  if (scherm === "kassa") { await h.nav("kassa"); await p.waitForSelector("[data-kassa-products]", { timeout: 8000 }); return h; }
  if (scherm === "agenda") { await h.nav("agenda"); await wacht(600); return h; }
  // "lijst" (Instellingen, Diensten en producten) en "tellen" (Voorraad tellen)
  await h.nav("instellingen");
  await p.evaluate(() => [...document.querySelectorAll("button,[role=tab]")].find((x) => /^(Diensten|Services|Servicios)/.test(x.textContent.trim()) && x.offsetParent).click());
  await p.waitForSelector("[data-stock-count-open]", { timeout: 8000 });
  if (scherm === "tellen") { await klik("[data-stock-count-open]"); await p.waitForSelector("[data-count-start]", { timeout: 8000 }); }
  return h;
}

// Alt-stand: de scanner typt elk teken als Alt + een getal op het numerieke blok.
export const altScan = (p, code) => alsScanner(async () => {
  const c = await p.createCDPSession(), stuur = (o) => c.send("Input.dispatchKeyEvent", o), alt = { key: "Alt", code: "AltLeft", windowsVirtualKeyCode: 18 };
  for (const teken of code) {
    await stuur({ type: "rawKeyDown", ...alt, modifiers: 1 });
    for (const n of ("00" + teken.charCodeAt(0)).slice(-4)) for (const type of ["rawKeyDown", "keyUp"]) await stuur({ type, key: n, code: "Numpad" + n, windowsVirtualKeyCode: 96 + +n, modifiers: 1 });
    await stuur({ type: "keyUp", ...alt }); await c.send("Input.insertText", { text: teken }); await tik(10);
  }
  await p.keyboard.press("Enter");
}).then(() => wacht(700));

// ── Belgisch of Frans toetsenbord (AZERTY) ────────────────────────────
// Echte toetsaanslagen met de plek van de toets erbij, zoals Windows ze geeft.
// `scanner: "us"` = de gewone Amerikaanse stand: hij drukt op de toets van "1" en
// de computer maakt daar "&" van. `scanner: "fr"` = goed ingesteld: cijfers met
// Shift, maar het streepje is dan de toets van de 6 zonder Shift.
const CIJFERRIJ = { be: `à&é"'(§è!ç`, fr: `à&é"'(-è_ç` }, WISSEL = { q: "a", a: "q", w: "z", z: "w" };
const TEKENS = { be: { Minus: ")", Slash: "=", Period: ":", BracketRight: "$" }, fr: { Minus: ")", Slash: "!", Period: ":", BracketRight: "$" } }, US = { "-": "Minus", "/": "Slash", ".": "Period", "]": "BracketRight" };
const toetsVan = (teken, land, scanner) => {
  const klein = teken.toLowerCase(), hoofd = klein !== teken, rij = CIJFERRIJ[land].indexOf(teken);
  if (teken === " ") return { code: "Space", key: " " };
  if (scanner === "us") {
    if (/\d/.test(teken)) return { code: "Digit" + teken, key: CIJFERRIJ[land][+teken] };
    if (US[teken]) return { code: US[teken], key: TEKENS[land][US[teken]] };
    if (teken === "_") return { code: "Minus", key: "°", shift: true };
    if (klein === "m") return { code: "KeyM", key: hoofd ? "?" : ",", shift: hoofd };
    return { code: "Key" + klein.toUpperCase(), key: hoofd ? (WISSEL[klein] || klein).toUpperCase() : WISSEL[klein] || klein, shift: hoofd };
  }
  if (/\d/.test(teken)) return { code: "Digit" + teken, key: teken, shift: true };
  if (rij >= 0) return { code: "Digit" + rij, key: teken };
  if (klein === "m") return { code: "Semicolon", key: teken, shift: hoofd };
  return { code: "Key" + (WISSEL[klein] || klein).toUpperCase(), key: teken, shift: hoofd };
};
export async function azertyTyp(p, tekst, { land = "be", scanner = "us", tempo = 9 } = {}) {
  // In scannertempo niet op elke toets wachten: anders bepaalt de drukte op deze
  // computer het tempo, en een echte scanner heeft daar geen last van.
  const rij = [], c = await p.createCDPSession(), stuur = (o) => { const k = c.send("Input.dispatchKeyEvent", o); rij.push(k); return tempo > 20 ? k : null; }, SHIFT = { key: "Shift", code: "ShiftLeft", windowsVirtualKeyCode: 16 };
  for (const teken of tekst) {
    const { code, key, shift } = toetsVan(teken, land, scanner), k = { key, code, modifiers: shift ? 8 : 0 };
    if (shift) await stuur({ type: "rawKeyDown", ...SHIFT, modifiers: 8 });
    await stuur({ type: "keyDown", ...k, text: key, unmodifiedText: key }); await stuur({ type: "keyUp", ...k });
    if (shift) await stuur({ type: "keyUp", ...SHIFT });
    if (tempo > 20 || klok) await tik(tempo);
  }
  await Promise.all(rij); await c.detach();
}
export const azertyScan = async (p, code, o = {}) => { await alsScanner(async () => { await azertyTyp(p, code, o); if (o.enter !== false) await p.keyboard.press("Enter"); }); await wacht(o.na ?? 700); };

// Los proefje, naast de vaste tests. Eerst in een ander venster:
// node tests/run.mjs --openhouden, en dan met het adres dat die geeft:
//   await proefje("http://localhost:1234", "map/voor/beelden", async (t) => { const h = await open(t, { scherm: "kassa" }); ... });
export async function proefje(basis, platen, doe) {
  const chrome = await startChrome(await laadPuppeteer()), t = { chrome, basis, platen, goed: (wat, ok, uitleg = "") => console.log(`${ok ? "ok  " : "FOUT"}  ${wat}${ok ? "" : "  " + uitleg}`) };
  try { await doe(t); } finally { await chrome.close(); }
}
