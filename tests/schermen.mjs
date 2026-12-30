// Gaat elk scherm open, zonder fout? Grof, maar het vangt een kapotte versie.
import { open, wacht } from "./lib.mjs";

const TABS = ["dashboard", "agenda", "klanten", "kassa", "facturen", "analytics", "instellingen"];
const heel = (t, p, naam) => p.evaluate(() => document.body.innerText).then((s) => t.goed(`${naam} gaat open`, s.trim().length > 120 && !/Er ging iets mis|Something went wrong/.test(s), s.slice(0, 160)));

const rondje = (apparaat, taal, donker) => async (t) => {
  const h = await open(t, { scherm: "dashboard", apparaat, taal, donker }); await heel(t, h.p, "dashboard");
  for (const tab of TABS) { await h.nav(tab); await wacht(700); await heel(t, h.p, tab); }
  // Alle tabbladen van Instellingen.
  const n = await h.p.$$eval("[data-tour=settings-tabs] button, [data-tour=settings-tabs] [role=tab]", (b) => b.length); t.goed("Instellingen heeft tabbladen", n > 3, String(n));
  for (let i = 0; i < n; i++) { const naam = await h.p.evaluate((i) => { const b = document.querySelectorAll("[data-tour=settings-tabs] button, [data-tour=settings-tabs] [role=tab]")[i]; b?.click(); return b?.textContent.trim(); }, i); await wacht(500); await heel(t, h.p, `Instellingen, ${naam}`); }
  await h.dicht();
};

export const delen = {
  "alle schermen op de laptop": { doe: rondje("laptop", "nl", false) },
  "alle schermen op de telefoon": { doe: rondje("iphone", "en", true) },
  // De cijferletter gaat tot 500. Maakt de browser zelf vet (600, 700), dan lopen kleine cijfers dicht.
  "homepage: cijfers nooit nepvet": { doe: async (t) => {
    const h = await open(t, { scherm: "pagina", adres: "/", ingelogd: false }), p = h.p; await p.waitForSelector("[id^=at-th-tab-]", { timeout: 20000 });
    for (const tab of ["book", "paid", "keep", "run"]) {
      await p.$eval("#at-th-tab-" + tab, (e) => e.click()); await wacht(900);
      const u = await p.evaluate(() => { const el = [...document.querySelectorAll("body *")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && /\d/.test(n.data))).map((e) => [e.textContent, getComputedStyle(e)]).filter(([, s]) => /^["']?Vellu Display/.test(s.fontFamily)); return { n: el.length, fout: el.filter(([, s]) => +s.fontWeight > 500 && /weight/.test(s.fontSynthesis)).map(([x]) => x) }; });
      t.goed(tab + ": cijfers gevonden", u.n > 10, u.n); t.goed(tab + ": geen nepvet", !u.fout.length, u.fout.join(" | "));
    }
    await h.dicht();
  } },
  // Op een te kleine foto (of een halve maat) zijn de kleine letters in de telefoons niet te lezen.
  "homepage: foto's in de salontelefoons scherp": { doe: async (t) => { await Promise.all([["laptop", 1440, 1], ["laptop", 1360, 1.125], ["laptop", 1440, 2], ["iphone", 390, 3]].map(async ([apparaat, breed, dichtheid]) => {
    const h = await open(t, { scherm: "pagina", apparaat, adres: "/", ingelogd: false }), p = h.p, naam = breed + " op " + dichtheid; await p.setViewport({ width: breed, height: 844, deviceScaleFactor: dichtheid, isMobile: apparaat === "iphone", hasTouch: apparaat === "iphone" });
    await p.waitForSelector(".at-show-row img", { timeout: 20000 }); await p.$eval(".at-show-row", (e) => e.scrollIntoView({ block: "center" }));
    const u = await p.evaluate(async () => { const l = [...document.querySelectorAll(".at-show-row img")]; for (const i of l) { i.loading = "eager"; await i.decode().catch(() => {}); } const maat = (s) => new Promise((k) => { const i = new Image(); i.onload = () => k(i.naturalWidth); i.onerror = () => k(0); i.src = s; }); return Promise.all(l.map(async (i) => ({ foto: i.currentSrc.split("/").pop(), echt: await maat(i.currentSrc), nodig: i.clientWidth * devicePixelRatio, smal: i.clientWidth }))); });
    t.goed(naam + ": drie salons", u.length === 3, u.length); for (const f of u) { t.goed(naam + ": " + f.foto + " groot genoeg", f.echt >= f.nodig * 0.97, JSON.stringify(f)); t.goed(naam + ": telefoon groot genoeg om te lezen", f.smal >= 250, f.smal); }
    await h.dicht();
  })); } },
  // Wie de voorbeeldpagina bekijkt, houdt vellu.cc open: elke link ernaartoe is een nieuw tabblad.
  // We vangen de klik op het laatst op, anders laadt dat tabblad de echte gegevens.
  "homepage: voorbeeldpagina in een nieuw tabblad": { doe: async (t) => {
    await Promise.all(["laptop", "iphone"].map(async (apparaat) => {
      const h = await open(t, { scherm: "pagina", apparaat, adres: "/", ingelogd: false }), p = h.p; await p.waitForSelector("[data-finale-example]", { timeout: 20000 });
      const links = await p.evaluate(() => [...document.querySelectorAll("a[href='/bloomstudio']")].map((a) => { let zelf; addEventListener("click", (e) => { zelf = !e.defaultPrevented; e.preventDefault(); }, { once: true }); a.click(); return [a.target, zelf]; }));
      t.goed(apparaat + ": drie links (telefoon bovenaan, onderaan, voettekst)", links.length === 3, links.length); t.goed(apparaat + ": elk in een nieuw tabblad", links.every(([doel, zelf]) => doel === "_blank" && zelf), JSON.stringify(links));
      t.goed(apparaat + ": geen knop meer die vellu.cc verlaat", new URL(p.url()).pathname === "/"); await h.dicht();
    }));
  } },
};
