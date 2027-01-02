// Gaat elk scherm open, zonder fout? Grof, maar het vangt een kapotte versie.
import { open, totdat, wacht } from "./lib.mjs";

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

// Schermen schuiven bij het openen 14px omhoog. Op een drukke computer loopt dat nog bij het meten: eerst afmaken.
const stil = (p) => p.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch { /* draait eindeloos, zoals de laadring */ } }));

// Vier pagina's tegelijk, zodat een drukke computer het bijhoudt.
const perVier = (taken) => Promise.all([0, 1, 2, 3].map(async (i) => { for (let n = i; n < taken.length; n += 4) await taken[n](); }));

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
  // Een laptop toont de homepage zoals een groot scherm (src/siteZoom.js). Alles
  // wat met plekken op het scherm rekent moet daar goed blijven werken.
  "homepage: op een laptop in dezelfde verhouding als op een groot scherm": { doe: async (t) => {
    const maat = async (apparaat, width, height) => { const h = await open(t, { scherm: "pagina", apparaat, adres: "/", ingelogd: false }), p = h.p; if (width) await p.setViewport({ width, height, deviceScaleFactor: 1 }); await p.waitForSelector(".at-show-phone", { timeout: 20000 }); await wacht(500); return [h, p, await p.evaluate(() => ({ telefoon: Math.round(document.querySelector(".at-show-phone").getBoundingClientRect().width), breed: document.documentElement.scrollWidth - innerWidth, balk: Math.round(document.querySelector(".atelier nav").getBoundingClientRect().width) === document.documentElement.clientWidth }))]; };
    await Promise.all([
      (async () => { for (const [w, hoog, telefoon] of [[1920, 950, 300], [1740, 900, 270]]) { const [h, , m] = await maat("laptop", w, hoog); t.goed(w + ": maat", Math.abs(m.telefoon - telefoon) <= 1 && m.balk && m.breed <= 0, JSON.stringify(m)); await h.dicht(); } })(),
      (async () => { // Oudere Safari's rekenen anders met zoom: daar de volle maat, dan komt doorscrollen altijd goed uit.
        const h = await open(t, { scherm: "pagina", apparaat: "laptop", adres: "/", ingelogd: false }), p = h.p; await p.setViewport({ width: 1536, height: 695, deviceScaleFactor: 1 }); await p.evaluateOnNewDocument(() => { delete Element.prototype.currentCSSZoom; }); await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForSelector(".at-show-phone", { timeout: 20000 }); await wacht(500);
        const m = await p.evaluate(() => [Math.round(document.querySelector(".at-show-phone").getBoundingClientRect().width), document.querySelectorAll(".vl-schaal").length]); t.goed("oude browser: gewone maat", m.join() === "300,0", m.join()); await h.dicht(); })(),
      (async () => { const [h, p] = await maat("iphone"); t.goed("telefoon: niet verkleind", await p.$eval(".atelier", (e) => getComputedStyle(e).zoom === "1")); await h.dicht(); })(),
      (async () => {
        const [h, p, m] = await maat("laptop", 1536, 695); t.goed("laptop: maat", Math.abs(m.telefoon - 240) <= 1 && m.balk && m.breed <= 0, JSON.stringify(m));
        const rust = async () => { let y = -1; for (let i = 0; i < 40; i++) { const n = await p.evaluate(() => scrollY); if (n === y && i > 3) return n; y = n; await wacht(120); } return y; };
        await p.click("[data-hero-how]"); await rust();
        // Op een trage computer begint het doorscrollen later: wachten tot hij er is, dan kijken of hij daar blijft.
        const afstand = () => p.evaluate(() => document.getElementById("how-it-works").getBoundingClientRect().top - document.querySelector(".atelier nav").getBoundingClientRect().bottom); await totdat(async () => Math.abs(await afstand()) <= 3, 10000); await rust();
        const naast = await afstand(); t.goed("laptop: doorscrollen komt precies onder de balk uit", Math.abs(naast) <= 3, naast);
        const kaart = await p.$("[data-faq-card]"); await kaart.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" })); await wacht(900);
        const k = await kaart.evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top }; }); await p.mouse.move(k.x + 80, k.y + 16);
        const lees = () => kaart.evaluate((e) => [e.style.getPropertyValue("--mx"), e.style.getPropertyValue("--my")].map(parseFloat)); await totdat(async () => (await lees()).every((n) => n >= 0), 5000); const gloed = await lees(); t.goed("laptop: gloed onder de muis", Math.abs(gloed[0] - 100) <= 2 && Math.abs(gloed[1] - 20) <= 2, gloed.join(" "));
        const chat = await p.$$eval("body > div.vl-schaal > button", (l) => l.map((e) => Math.round(e.getBoundingClientRect().width))); t.goed("laptop: chatknop even klein als de rest", chat.join() === "42", chat.join());
        await p.$eval("[data-plan-compare-toggle]", (e) => { e.scrollIntoView({ block: "center", behavior: "instant" }); e.click(); }); await wacht(600);
        const v = await p.evaluate(() => { const a = document.querySelector("[data-plan-compare-overlay]").getBoundingClientRect(), d = document.querySelector("[data-plan-compare-dialog]").getBoundingClientRect(); return { dekt: a.left <= 0 && a.top <= 0 && a.right >= document.documentElement.clientWidth && a.bottom >= innerHeight, past: d.top >= 0 && d.bottom <= innerHeight, breed: Math.round(d.width) }; }); t.goed("laptop: vergelijkvenster dekt het scherm en past erin", v.dekt && v.past && v.breed === 656, JSON.stringify(v));
        await p.click("[data-plan-compare-close]"); await wacht(500);
        await p.$eval("[data-all-salons-toggle]", (e) => { e.scrollIntoView({ block: "end", behavior: "instant" }); e.click(); }); await wacht(1200); await rust();
        const z = await p.evaluate(() => { const r = document.querySelector("[data-all-salons-toggle]").getBoundingClientRect(), n = document.querySelector(".atelier nav").getBoundingClientRect(); return { onderBalk: Math.round(r.top - n.bottom), hoogte: innerHeight }; }); t.goed("laptop: salonzoeker opent in beeld, onder de balk", z.onderBalk >= 0 && z.onderBalk < z.hoogte / 2, JSON.stringify(z));
        await h.dicht();
      })(),
    ]);
  } },
  // Faisal 30-12: "do login page and the other one on 90 but make sure they are dead center". We meten wat je ziet: van de kroon tot de onderkant van de kaart.
  "inloggen en informatiepagina's: op een laptop op 90% en precies in het midden": { doe: async (t) => {
    const kijk = async (adres, apparaat, width, height, oud) => {
      const h = await open(t, { scherm: "pagina", apparaat, adres, ingelogd: false }), p = h.p; if (width) await p.setViewport({ width, height, deviceScaleFactor: 1, isMobile: apparaat === "iphone", hasTouch: apparaat === "iphone" });
      if (oud) { await p.evaluateOnNewDocument(() => { delete Element.prototype.currentCSSZoom; }); await p.reload({ waitUntil: "domcontentloaded" }); }
      const blok = adres.includes("#") ? ".atelier > .fade-up" : adres.startsWith("/owner") ? "[data-auth-block]" : "[data-legal-shell] > div"; await p.waitForSelector(blok, { timeout: 20000 }); await wacht(1200); await stil(p);
      const m = await p.evaluate((blok) => { const D = document.documentElement, b = document.querySelector(blok).getBoundingClientRect(), kroon = document.querySelector(blok + " svg")?.firstElementChild.getBoundingClientRect(), terug = document.querySelector(".atelier .btn-ghost")?.getBoundingClientRect(); return { breed: Math.round(b.width), naast: b.left - (D.clientWidth - b.right), boven: Math.round(kroon?.top ?? 0), onder: Math.round(innerHeight - b.bottom), terug: Math.round(terug?.bottom ?? 0), scrollt: D.scrollHeight > innerHeight, buiten: Math.round(Math.max(...[...document.querySelectorAll(blok + " *")].map((e) => e.getBoundingClientRect().right)) - b.right) }; }, blok);
      await h.dicht(); return m;
    };
    await perVier([
      ...[["laptop", 1536, 695, 360], ["laptop", 1366, 650, 360], ["laptop", 1920, 950, 400], ["iphone", 390, 780, 342], ["iphone", 390, 664, 342]].map(([apparaat, w, hoog, breed]) => async () => { const m = await kijk("/owner?login", apparaat, w, hoog); t.goed("inloggen " + w + "x" + hoog + ": maat", m.breed === breed && m.buiten <= 0, JSON.stringify(m)); t.goed("inloggen " + w + "x" + hoog + ": precies in het midden", Math.abs(m.naast) <= 1 && Math.abs(m.boven - m.onder) <= 2 && !m.scrollt, JSON.stringify(m)); }),
      async () => { const m = await kijk("/owner?login", "iphone", 375, 560); t.goed("korte telefoon: kroon onder de knoppen", m.boven >= m.terug + 10, JSON.stringify(m)); },
      async () => { const m = await kijk("/owner?signup=1", "laptop", 1536, 695); t.goed("registreren: maat, midden en te scrollen", m.breed === 360 && Math.abs(m.naast) <= 1 && m.boven > 20 && m.scrollt, JSON.stringify(m)); },
      async () => { const m = await kijk("/owner?login", "laptop", 1536, 695, true); t.goed("oude browser: gewone maat, ook in het midden", m.breed === 400 && Math.abs(m.boven - m.onder) <= 2, JSON.stringify(m)); },
      async () => { const m = await kijk("/owner#error_code=otp_expired&error=access_denied", "laptop", 1536, 695); t.goed("nieuw wachtwoord: 90% en precies in het midden", m.breed === 360 && Math.abs(m.naast) <= 1 && Math.abs(m.boven - m.onder) <= 2, JSON.stringify(m)); },
      ...["/contact", "/privacy", "/voorwaarden", "/dpa"].map((adres) => async () => { const m = await kijk(adres, "laptop", 1536, 695); t.goed(adres + ": 90% en in het midden", m.breed === 540 && Math.abs(m.naast) <= 1 && m.buiten <= 0, JSON.stringify(m)); }),
      async () => { const m = await kijk("/contact", "iphone"); t.goed("contact op de telefoon: gewone maat", m.breed === 342 && m.buiten <= 0, JSON.stringify(m)); },
    ]);
  } },
  // Zelfde vraag (Faisal 30-12: "yes put those on 90 too"), voor de schermen na het registreren.
  "welkom, betaling, kies een plan en introductie: op een laptop op 90% en in het midden": { doe: async (t) => {
    const leeg = { plan: null, subscription_status: null, mollie_subscription_id: null, mollie_customer_id: null, plan_expires_at: null, trial_ends_at: null };
    const SCHERM = {
      welkom: ["/owner?a=1", "[data-trial-autostart=starting] [data-welcome-block]", (S) => { Object.assign(S.profiel, leeg, { trial_used: false }); S.traag = 60000; S.traagBij = "/start-trial"; }], // blijft op het wachtscherm staan
      betaling: ["/owner?subscription=success", "[data-welcome-block]", (S) => Object.assign(S.profiel, leeg, { trial_used: true })],
      plannen: ["/owner?a=1", "[data-plans-block]", (S) => Object.assign(S.profiel, leeg, { trial_used: true })],
      introductie: ["/owner?a=1", "[data-onboarding-card]", (S) => { S.profiel.onboarding_done_at = null; S.diensten = []; }],
    };
    const kijk = async (scherm, width, height, { oud, stappen = 0 } = {}) => {
      const [adres, blok, vooraf] = SCHERM[scherm], tel = width < 700, h = await open(t, { scherm, apparaat: tel ? "iphone" : "laptop", adres, vooraf }), p = h.p; await p.setViewport({ width, height, deviceScaleFactor: 1, isMobile: tel, hasTouch: tel });
      if (oud) { await p.evaluateOnNewDocument(() => { delete Element.prototype.currentCSSZoom; }); await p.reload({ waitUntil: "domcontentloaded" }); }
      await p.waitForSelector(blok, { timeout: 20000 }); await wacht(700);
      for (let i = 0; i < stappen; i++) { await p.evaluate(() => [...document.querySelectorAll("[data-onboarding-card] button:not([data-onboarding-pricelist-open])")].at(-1).click()); await wacht(600); }
      await stil(p);
      const m = await p.evaluate((blok) => { const b = document.querySelector(blok).getBoundingClientRect(), kop = document.querySelector(".atelier .lang-toggle, .atelier .btn-ghost")?.getBoundingClientRect(); return { zoom: getComputedStyle(document.querySelector(blok)).zoom, rand: getComputedStyle(document.documentElement).backgroundColor === getComputedStyle(document.querySelector(".atelier")).backgroundColor, breed: Math.round(b.width), naast: Math.round(b.left - (innerWidth - b.right)), boven: Math.round(b.top), onder: Math.round(innerHeight - b.bottom), kop: Math.round(kop?.bottom ?? 0), stap: document.querySelector("[data-onboarding-step]")?.textContent, ruimte: Math.round(document.documentElement.scrollHeight - scrollY - b.bottom) }; }, blok);
      await h.dicht(); return m;
    };
    const midden = (m) => Math.abs(m.naast) <= 1 && Math.abs(m.boven - m.onder) <= 2 && m.boven > m.kop;
    const rij = [
      ["welkom", 1536, 695, (m) => midden(m) && m.zoom === "0.9"], ["betaling", 1536, 695, (m) => midden(m) && m.zoom === "0.9"],
      ["plannen", 1536, 695, (m) => m.breed === 648 && Math.abs(m.naast) <= 1 && m.boven > m.kop + 20 && m.ruimte >= 40], ["plannen", 1920, 1000, (m) => m.breed === 720 && midden(m)], ["plannen", 390, 664, (m) => m.breed === 342 && Math.abs(m.naast) <= 1 && m.boven > m.kop + 20],
      ["introductie", 1536, 695, (m) => m.breed === 468 && midden(m) && m.rand], ["introductie", 1920, 950, (m) => m.breed === 520 && midden(m)], ["introductie", 390, 664, (m) => m.breed === 350 && midden(m)], ["introductie", 1536, 695, (m) => m.breed === 520 && midden(m), { oud: true }],
      ["introductie", 1536, 695, (m) => /^3/.test(m.stap) && m.breed === 468 && Math.abs(m.naast) <= 1 && m.boven > m.kop && m.ruimte >= 32, { stappen: 2 }], // openingstijden: hoger dan het scherm
    ];
    await perVier(rij.map(([scherm, w, hoog, klopt, meer]) => async () => { const m = await kijk(scherm, w, hoog, meer); t.goed(`${scherm} ${w}x${hoog}${meer ? " " + Object.keys(meer) : ""}`, klopt(m), JSON.stringify(m)); }));
    // De pagina is altijd licht, ook als de app op donker staat (de standaard): de vergelijktabel moet dan leesbaar zijn.
    const d = await open(t, { scherm: "plannen", adres: "/owner?a=1", donker: true, vooraf: SCHERM.plannen[2] }), knop = "[data-plans-block] button[aria-expanded]"; await d.p.waitForSelector(knop, { timeout: 20000 }); await d.p.evaluate((k) => document.querySelector(k).click(), knop); await wacht(500);
    const flets = await d.p.evaluate((k) => { const rgba = (s) => { const g = s.match(/[\d.]+/g).map(Number); return g.length < 4 ? [...g, 1] : g; }, over = ([r, g, b, a], o) => [r, g, b].map((x, i) => x * a + o[i] * (1 - a)), licht = (q) => { const [r, g, b] = q.map((x) => (x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const vak = document.querySelector(k).nextElementSibling, grond = over(rgba(getComputedStyle(vak).backgroundColor), rgba(getComputedStyle(document.querySelector(".atelier")).backgroundColor)), L = licht(grond), tekst = [...vak.querySelectorAll("*")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim().length > 1));
      return { teksten: tekst.length, flets: tekst.filter((e) => { const l = licht(over(rgba(getComputedStyle(e).color), grond)); return (Math.max(l, L) + 0.05) / (Math.min(l, L) + 0.05) < 3; }).map((e) => e.textContent).slice(0, 4) }; }, knop);
    t.goed("vergelijktabel leesbaar als de app op donker staat", flets.teksten > 15 && !flets.flets.length, JSON.stringify(flets)); await d.dicht();
  } },
  // Op een te kleine foto (of een halve maat) zijn de kleine letters in de telefoons niet te lezen.
  "homepage: foto's in de salontelefoons scherp": { doe: async (t) => { await Promise.all([["laptop", 1920, 1], ["laptop", 1536, 1.25], ["laptop", 1440, 2], ["iphone", 390, 3]].map(async ([apparaat, breed, dichtheid]) => {
    const h = await open(t, { scherm: "pagina", apparaat, adres: "/", ingelogd: false }), p = h.p, naam = breed + " op " + dichtheid; await p.setViewport({ width: breed, height: 844, deviceScaleFactor: dichtheid, isMobile: apparaat === "iphone", hasTouch: apparaat === "iphone" });
    await p.waitForSelector(".at-show-row img", { timeout: 20000 }); await p.$eval(".at-show-row", (e) => e.scrollIntoView({ block: "center" }));
    const u = await p.evaluate(async () => { const l = [...document.querySelectorAll(".at-show-row img")]; for (const i of l) { i.loading = "eager"; await i.decode().catch(() => {}); } const maat = (s) => new Promise((k) => { const i = new Image(); i.onload = () => k(i.naturalWidth); i.onerror = () => k(0); i.src = s; }); return Promise.all(l.map(async (i) => ({ foto: i.currentSrc.split("/").pop(), echt: await maat(i.currentSrc), nodig: i.getBoundingClientRect().width * devicePixelRatio, smal: i.clientWidth }))); });
    t.goed(naam + ": drie salons", u.length === 3, u.length); for (const f of u) { t.goed(naam + ": " + f.foto + " past bij het scherm", f.echt >= f.nodig * 0.97 && f.echt <= f.nodig * 1.13, JSON.stringify(f)); t.goed(naam + ": telefoon groot genoeg om te lezen", f.smal >= 250, f.smal); }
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
