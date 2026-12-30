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
