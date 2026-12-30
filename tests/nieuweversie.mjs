// Vellu openen terwijl er net een nieuwe versie live gaat. Eén bestand is er dan
// (nog) niet. Op 30-12-2026 herlaadde een iPhone daardoor eindeloos, met steeds
// "Er ging iets mis" ertussen. Zie het script onderaan index.html.
import http from "node:http";
import { open, totdat, wacht } from "./lib.mjs";
import { alsTeamlid } from "./medewerker.mjs";

const FOUT = /Er ging iets mis|iets misgegaan|Something went wrong/;
// Onthoudt in elke geladen pagina of de foutmelding er ook maar even stond.
const letOp = (p) => p.evaluateOnNewDocument((bron) => { const r = new RegExp(bron); new MutationObserver(() => { if (r.test(document.getElementById("root")?.textContent || "")) sessionStorage.setItem("zagFout", "1"); }).observe(document, { childList: true, subtree: true, characterData: true }); }, FOUT.source);
const zagFout = (p) => p.evaluate(() => sessionStorage.getItem("zagFout") === "1");

// Telt hoe vaak de pagina laadt. De service worker haalt bestanden buiten de test om, dus die slaan we over.
const tel = async (p) => { await p.setBypassServiceWorker(true); let keer = 0; p.on("request", (q) => { if (q.isNavigationRequest() && q.frame() === p.mainFrame()) keer++; }); return () => keer; };
const naar = async (t, adres, weg, vooraf) => {
  const h = await open(t, { scherm: "pagina", adres: "/contact", apparaat: "iphone", vooraf: alsTeamlid }), p = h.p, keer = await tel(p); await (vooraf || letOp)(p); h.S.weg = weg;
  await p.goto(t.basis + adres, { waitUntil: "domcontentloaded" }).catch(() => {}); return { h, p, keer }; // herlaadt soms al voor hij klaar is
};
const teamapp = (t, weg) => naar(t, "/staff", (pad) => /\/StaffApp-/.test(pad) && weg());
const tekst = (p) => p.evaluate(() => document.body.innerText).catch(() => "");
const klik = (p, wat) => p.evaluate((bron) => { const b = [...document.querySelectorAll("button")].find((x) => x.offsetParent && new RegExp(bron).test(x.textContent.trim())); b?.click(); return !!b; }, wat.source);

export const delen = {
  "nieuwe versie: onderdeel is er even niet": { doe: async (t) => {
    const start = Date.now(), { h, p, keer } = await teamapp(t, () => Date.now() - start < 6000);
    t.goed("de app gaat vanzelf open", await totdat(async () => /Stylist Een/.test(await tekst(p)), 25000), (await tekst(p)).slice(0, 120));
    t.goed("hooguit vier keer herladen", keer() <= 5, keer()); t.goed("geen foutmelding ertussendoor", !(await zagFout(p)));
    await totdat(async () => !p.url().includes("shellheal")); t.goed("adres weer schoon", new URL(p.url()).search === "", p.url()); await h.dicht();
  } },
  "nieuwe versie: onderdeel blijft weg": { doe: async (t) => {
    const { h, p, keer } = await teamapp(t, () => true);
    t.goed("na een paar pogingen een melding", await totdat(async () => FOUT.test(await tekst(p)), 40000)); const n = keer(); t.goed("vier keer geprobeerd", n === 5, n);
    await wacht(3000); t.goed("daarna geen lus", keer() === n, keer());
    h.S.weg = null; await klik(p, /^Herlaad/);
    t.goed("de knop Herlaad werkt", await totdat(async () => /Stylist Een/.test(await tekst(p)), 15000)); await h.dicht();
  } },
  "nieuwe versie: het hoofdbestand blijft weg": { doe: async (t) => {
    const { h, p, keer } = await naar(t, "/privacy", (pad) => /\/assets\/index-[^/]+\.js$/.test(pad));
    t.goed("tekst en een knop in plaats van een leeg scherm", await totdat(async () => /Deze pagina kon niet laden/.test(await tekst(p)), 40000), await tekst(p)); t.goed("vier keer geprobeerd", keer() === 5, keer());
    await h.plaat("niet-geladen"); h.S.weg = null; t.goed("knop gevonden", await klik(p, /^Opnieuw proberen$/)); t.goed("de knop werkt", await totdat(async () => (await tekst(p)).length > 600, 15000)); await h.dicht();
  } },
  "nieuwe versie: herladen gaat niet door": { doe: async (t) => { // antwoord 204: de browser blijft op de oude pagina staan
    const { h, p } = await naar(t, "/staff", (pad, zoek) => /\/StaffApp-/.test(pad) || (/shellheal/.test(zoek) && 204));
    t.goed("uiteindelijk een melding, geen eeuwig opstartscherm", await totdat(async () => FOUT.test(await tekst(p)), 45000)); await h.dicht();
  } },
  "nieuwe versie: browser zonder opslag": { doe: async (t) => {
    const { h, p, keer } = await naar(t, "/privacy", (pad) => /\/LegalPages-/.test(pad), (p) => p.evaluateOnNewDocument(() => Object.defineProperty(window, "sessionStorage", { get() { throw new DOMException("dicht", "SecurityError"); } })));
    t.goed("melding", await totdat(async () => FOUT.test(await tekst(p)), 20000), await tekst(p)); await wacht(2500); t.goed("één keer herladen", keer() === 2, keer()); await h.dicht();
  } },
  // Iemand is aan het werk: meteen herladen of niet, nooit een paar tellen later.
  "nieuwe versie: klein onderdeel in een draaiende app": { doe: async (t) => {
    const h = await open(t, { scherm: "dashboard" }), p = h.p, keer = await tel(p); h.S.weg = (pad) => /\/clientExport-/.test(pad);
    const exporteer = async () => { await h.nav("instellingen"); await klik(p, /^Klanten & marketing/); return totdat(() => klik(p, /^Download CSV$/), 4000); };
    await p.setOfflineMode(true); t.goed("knop gevonden", await exporteer()); await wacht(2500); t.goed("zonder internet: niet herladen", keer() === 0, keer()); await p.setOfflineMode(false);
    await exporteer(); await wacht(1800); t.goed("eerste keer: meteen herladen", keer() === 1, keer());
    await p.waitForSelector("[data-tour=nav-more], [data-tour=nav-instellingen]", { timeout: 20000 }); await wacht(800);
    t.goed("knop weer gevonden", await exporteer()); t.goed("tweede keer: een melding", await totdat(async () => /Export mislukt/.test(await tekst(p)), 4000)); await wacht(6000); t.goed("en niet later alsnog herladen", keer() === 1, keer()); await h.dicht();
  } },
  // De server stuurt "niet gevonden" mee met "een jaar bewaren": gewoon herladen vraagt het bestand dan nooit meer op.
  "nieuwe versie: browser onthoudt dat het onderdeel weg was": { doe: async (t) => {
    let gevraagd = 0; const paginas = [];
    const tussen = http.createServer(async (q, r) => {
      if (/\/LegalPages-/.test(q.url) && ++gevraagd === 1) { r.writeHead(404, { "Cache-Control": "public, max-age=31536000, immutable" }); return r.end("weg"); }
      if (/^\/privacy/.test(q.url)) paginas.push(q.url);
      const a = await fetch(t.basis + q.url); r.writeHead(a.status, { "Content-Type": a.headers.get("content-type") || "", "Cache-Control": q.url.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache" }); r.end(Buffer.from(await a.arrayBuffer()));
    });
    await new Promise((ok) => tussen.listen(0, "127.0.0.1", ok)); const ruimte = await t.chrome.createBrowserContext(), p = await ruimte.newPage(); t.pagina = p; await letOp(p);
    const c = await p.createCDPSession(); await c.send("Network.enable"); await c.send("Network.setBlockedURLs", { urls: ["*supabase.co*", "*sentry.io*"] });
    await p.goto(`http://localhost:${tussen.address().port}/privacy`, { waitUntil: "domcontentloaded" }).catch(() => {});
    t.goed("de pagina gaat vanzelf open", await totdat(async () => (await tekst(p)).length > 600, 15000), `${gevraagd}x gevraagd, ${paginas.length}x geladen`); t.goed("één keer herladen", paginas.length === 2, paginas.slice(0, 4).join(" ")); t.goed("geen foutmelding ertussendoor", !(await zagFout(p)));
    await ruimte.close(); tussen.close(); tussen.closeAllConnections?.();
  } },
};
