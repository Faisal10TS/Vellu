// Tik op een melding op de telefoon: de app opent die afspraak in de agenda.
// De tik zelf gebeurt in public/sw.js. Een echte melding kan hier niet, dus we
// geven sw.js dezelfde gebeurtenissen als de telefoon: "er komt een melding
// binnen" en "er is op getikt".
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PROJECT, afspraak, open, totdat, wacht } from "./lib.mjs";

const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002", VREEMD = "eeeeeeee-0000-4000-8000-000000000005", WEG = "cccccccc-0000-4000-8000-000000000003", OUD = "dddddddd-0000-4000-8000-000000000004", NU = "ffffffff-0000-4000-8000-000000000006";
const over = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString("sv-SE", { timeZone: "America/Kralendijk" });
const adresVan = (id, dag) => `/owner?appt=${id}&date=${dag}`;
const maak = (id, naam, meer) => afspraak({ id, client_name: naam, service_duration: 60, service_price: 40, ...meer });
const vooraf = (S) => { S.afspraken = [maak("a1", "Klant Vandaag", { date: over(0) }), maak(A, "Klant Straks", { date: over(26), time: "14:45" })]; };

const venster = (p) => p.evaluate(() => document.querySelector("[data-appt-sheet-panel]")?.innerText.replace(/\s+/g, " ") || "");
const opent = async (p, naam) => (await totdat(async () => (await venster(p)).includes(naam), 15000)) && (await venster(p));
const dagOpen = (p) => p.evaluate(() => document.querySelector("[data-day-chip][aria-pressed=true]")?.getAttribute("data-day-chip") || "");
const opDag = (p, dag) => totdat(async () => (await dagOpen(p)) === dag, 15000);
const sluit = async (p) => { await p.evaluate(() => document.querySelector("[data-appt-sheet]")?.click()); await totdat(async () => !(await venster(p)), 4000); };
const zoekbalk = (p) => p.evaluate(() => location.search);

// De melding laten binnenkomen en erop tikken; geeft terug welk nieuw venster sw.js wilde openen.
const tik = async (h, url) => {
  await h.p.waitForFunction(() => navigator.serviceWorker.controller, { timeout: 20000 });
  const doel = await h.ruimte.waitForTarget((x) => x.type() === "service_worker", { timeout: 10000 }), w = await doel.worker();
  return w.evaluate(async (url) => {
    let opties, nieuw = null, klaar;
    const stuur = (soort, meer) => { const e = new ExtendableEvent(soort); for (const [k, v] of Object.entries({ ...meer, waitUntil: (x) => { klaar = x; } })) Object.defineProperty(e, k, { value: v }); self.dispatchEvent(e); return klaar; };
    self.registration.showNotification = async (_t, o) => { opties = o; };
    self.clients.openWindow = async (u) => { nieuw = u; };
    await stuur("push", { data: { json: () => ({ title: "Nieuwe boeking", body: "x", url, tag: "t" }), text: () => "" } });
    await stuur("notificationclick", { notification: { data: opties.data, close() {} } });
    return nieuw;
  }, url);
};
// Weet de pagina dit straks nog, dan is hij niet herladen.
const merk = (p) => p.evaluate(() => { window.__merk = 1; });
const zelfdePagina = (p) => p.evaluate(() => window.__merk === 1);

export const delen = {
  "melding, app nog dicht": { doe: async (t) => {
    const h = await open(t, { scherm: "melding", apparaat: "iphone", adres: adresVan(A, over(26)), vooraf }), p = h.p;
    const s = await opent(p, "Klant Straks"); t.goed("de afspraak staat open", !!s && /14:45/.test(s), await venster(p));
    t.goed("op de goede dag in de agenda", await opDag(p, over(26)), await dagOpen(p));
    t.goed("het adres is weer schoon", await totdat(async () => (await zoekbalk(p)) === "", 4000), await zoekbalk(p));
    await wacht(900); await h.plaat("open"); await sluit(p);
    t.goed("de kaart staat in beeld", await p.evaluate((id) => { const r = document.querySelector(`[data-day-appt="${id}"]`)?.getBoundingClientRect(); return !!r && r.top > 0 && r.bottom < innerHeight; }, A)); await h.plaat("daarna");
    await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForSelector("[data-tour=nav-more]", { timeout: 40000 }); await wacht(1500);
    t.goed("na verversen springt hij niet opnieuw open", !(await venster(p)), await venster(p)); await h.dicht();

    // Een iPhone die het adres vergeet en gewoon de startpagina opent: het briefje van sw.js.
    const i = await open(t, { scherm: "dashboard", apparaat: "iphone", vooraf });
    await i.p.evaluate(async (u) => { const c = await caches.open("vellu-open"); await c.put("/__open", new Response(JSON.stringify({ url: location.origin + u, at: Date.now() }))); }, adresVan(A, over(26)));
    await i.p.reload({ waitUntil: "domcontentloaded" }); t.goed("ook als de iPhone de startpagina opent", !!(await opent(i.p, "Klant Straks")));
    await sluit(i.p); await i.p.evaluate(async (u) => { const c = await caches.open("vellu-open"); await c.put("/__open", new Response(JSON.stringify({ url: location.origin + u, at: Date.now() - 10 * 60000 }))); }, adresVan(A, over(26)));
    await i.p.reload({ waitUntil: "domcontentloaded" }); await i.p.waitForSelector("[data-tour=nav-more]", { timeout: 40000 }); await wacht(1500); t.goed("een oude tik telt niet meer", !(await venster(i.p))); await i.dicht();
  } },

  "melding, app al open": { doe: async (t) => {
    const h = await open(t, { scherm: "dashboard", apparaat: "iphone", vooraf }), p = h.p;
    await h.nav("klanten"); await merk(p);
    // Geboekt terwijl de app sliep: staat nog niet in het geheugen van de app.
    h.S.afspraken.push(maak(B, "Klant Nieuw", { date: over(40), time: "11:30" })); await tik(h, adresVan(B, over(40)));
    t.goed("een nieuwe boeking gaat open", !!(await opent(p, "Klant Nieuw")), await venster(p)); t.goed("op de goede dag", await opDag(p, over(40)), await dagOpen(p)); t.goed("zonder te herladen", await zelfdePagina(p)); await sluit(p);

    Object.assign(h.S.afspraken[1], { date: over(28), time: "09:15" }); await tik(h, adresVan(A, over(26)));
    t.goed("intussen verplaatst: op de nieuwe dag en tijd", /09:15/.test((await opent(p, "Klant Straks")) || "") && (await opDag(p, over(28))), `${await dagOpen(p)} ${await venster(p)}`); await sluit(p);

    h.S.afspraken[1].status = "cancelled"; await tik(h, adresVan(A, over(28)));
    t.goed("geannuleerd: ook te zien", /Geannuleerd/i.test((await opent(p, "Klant Straks")) || ""), await venster(p)); await h.plaat("geannuleerd"); await sluit(p);

    // Verwijderd op een ander apparaat: de telefoon heeft hem nog in het geheugen.
    const weg = h.S.afspraken.splice(1, 1)[0]; await tik(h, adresVan(A, over(28)));
    t.goed("elders verwijderd: niet alsnog openen", (await totdat(async () => /staat niet meer in je agenda/.test(await h.melding()), 6000)) && !(await venster(p)) && !(await p.$(`[data-day-appt="${A}"]`)), await venster(p)); h.S.afspraken.push(weg); await totdat(async () => !(await h.melding()), 8000);
    await tik(h, adresVan(WEG, over(5)));
    t.goed("verwijderd: de dag en een uitleg", (await opDag(p, over(5))) && (await totdat(async () => /staat niet meer in je agenda/.test(await h.melding()), 6000)) && !(await venster(p)), `${await dagOpen(p)} ${await h.melding()}`);
    // Van een andere salon: nooit te zien.
    h.S.afspraken.push(maak(VREEMD, "Klant Van Een Ander", { date: over(7), owner_id: "99999999-9999-4999-8999-999999999999" })); await tik(h, adresVan(VREEMD, over(7)));
    t.goed("van een andere salon: niets te zien", (await opDag(p, over(7))) && !(await venster(p)) && !/Van Een Ander/.test(await p.evaluate(() => document.body.innerText)));

    h.S.afspraken.push(maak(OUD, "Klant Vroeger", { date: over(-120), time: "10:00" })); await tik(h, adresVan(OUD, over(-120)));
    t.goed("een afspraak van maanden terug", !!(await opent(p, "Klant Vroeger")) && (await opDag(p, over(-120))), `${await dagOpen(p)} ${await venster(p)}`); await sluit(p);
    t.goed("nog steeds niet herladen", await zelfdePagina(p)); await h.dicht();
  } },

  "melding, net wakker": { doe: async (t) => {
    const h = await open(t, { scherm: "dashboard", apparaat: "iphone", vooraf }), p = h.p, nieuw = maak(B, "Klant Nieuw", { date: over(40), time: "11:30" });
    // De inlog is er nog niet: de database antwoordt dan leeg, zonder fout. Dat is niet "bestaat niet".
    const inlog = await p.evaluate(() => { const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x)), v = localStorage.getItem(k); localStorage.removeItem(k); return [k, v]; });
    h.S.afspraken.push(nieuw); await tik(h, adresVan(B, over(40))); await wacht(2500); t.goed("nog geen inlog: niet zeggen dat hij weg is", !/staat niet meer/.test(await h.melding()), await h.melding());
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), inlog); t.goed("inlog terug: hij gaat open", !!(await opent(p, "Klant Nieuw")), await h.melding()); await sluit(p);
    // Even geen internet, en dan weer wel.
    h.S.afspraken = h.S.afspraken.filter((a) => a.id !== B); await tik(h, adresVan(B, over(40))); await wacht(800); h.S.modus = "geen net"; h.S.afspraken.push(nieuw); await tik(h, adresVan(B, over(40))); await wacht(1800); h.S.modus = ""; t.goed("internet terug: hij gaat open", !!(await opent(p, "Klant Nieuw")), await h.melding()); await sluit(p);
    // Geen internet, maar de afspraak zit al in het geheugen.
    h.S.modus = "geen net"; await tik(h, adresVan(A, over(26))); t.goed("geen internet: uit het geheugen", !!(await opent(p, "Klant Straks"))); await sluit(p);
    await tik(h, adresVan(WEG, over(6))); t.goed("geen internet en onbekend: zegt hij dat", await totdat(async () => /kon niet laden/.test(await h.melding()), 14000), await h.melding()); await h.dicht();
  } },

  "melding, ander venster open": { doe: async (t) => {
    const h = await open(t, { scherm: "agenda", apparaat: "laptop", vooraf }), p = h.p, bovenop = () => p.evaluate(() => { const r = document.querySelector("[data-appt-sheet-panel]")?.getBoundingClientRect(); return !!r && !!document.elementFromPoint(r.left + 40, r.top + 40)?.closest("[data-appt-sheet-panel]"); });
    const knop = (s, waar = "body") => p.evaluate((s, waar) => { const e = [...document.querySelectorAll(waar + " button, " + waar + " [role=button], " + waar + " .btn-primary")].find((x) => x.offsetParent && new RegExp(s, "i").test((x.textContent + " " + x.title).trim())); e?.click(); return !!e; }, s, waar);
    // Via het venster van de klant van vandaag, zoals een salon het doet.
    const vandaag = async () => { await tik(h, adresVan(NU, over(0))); await opent(p, "Klant Vandaag"); };
    h.S.afspraken[0].id = NU; await vandaag();
    t.goed("product verkopen open", await knop("^Product verkopen", "[data-appt-sheet-panel]")); await wacht(400); const productOpen = () => p.evaluate(() => /Wordt bij deze afspraak opgeteld/.test(document.body.innerText)); t.goed("productvenster staat er", await productOpen());
    await tik(h, adresVan(A, over(26))); t.goed("product verkopen: de nieuwe afspraak ligt bovenop", !!(await opent(p, "Klant Straks")) && (await bovenop())); t.goed("en het product kan niet meer bij de vorige klant", !(await productOpen()));

    await vandaag(); await knop("^Verplaats$", "[data-appt-sheet-panel]"); await wacht(500); t.goed("verplaatsen ligt eroverheen", !(await bovenop())); await tik(h, adresVan(A, over(26))); t.goed("verplaatsen: de nieuwe afspraak ligt bovenop", !!(await opent(p, "Klant Straks")) && (await bovenop()));

    // Half bewerkt: de afspraak komt ervoor, en daarna gaat het bewerken gewoon verder.
    await vandaag(); await knop("^Bewerk", "[data-appt-sheet-panel]"); await wacht(500); const bewerk = () => p.evaluate(() => { const e = [...document.querySelectorAll("div")].find((x) => x.offsetParent && x.textContent.trim() === "Afspraak bewerken"); const v = e?.parentElement.querySelector("input[type=time]"); return e ? { tekst: e.parentElement.innerText.replace(/\s+/g, " ").slice(0, 80), tijd: v?.value } : null; });
    const veld = await p.evaluateHandle(() => [...document.querySelectorAll("input[type=time]")].find((x) => x.offsetParent)); await veld.focus(); await p.keyboard.type("1315"); await wacht(200); const eerst = (await bewerk())?.tijd; t.goed("tijd half aangepast", !!eerst && eerst !== "10:00", String(eerst));
    await tik(h, adresVan(A, over(26))); t.goed("bewerken: de nieuwe afspraak ligt bovenop", !!(await opent(p, "Klant Straks")) && (await bovenop())); await sluit(p); const na = await bewerk(); t.goed("daarna verder met bewerken, niets kwijt", /Klant Vandaag/.test(na?.tekst || "") && na?.tijd === eerst, JSON.stringify(na));
    await tik(h, adresVan(A, over(26))); await opent(p, "Klant Straks"); await knop("^Bewerk", "[data-appt-sheet-panel]"); await wacht(500); t.goed("Bewerk werkt voor de nieuwe afspraak", /Klant Straks/.test((await bewerk())?.tekst || "") && !(await bovenop()), JSON.stringify(await bewerk()));
    // Dezelfde afspraak die net bewerkt wordt: Bewerk in het venster ervoor moet het bewerken weer vooraan zetten.
    await tik(h, adresVan(A, over(26))); await opent(p, "Klant Straks"); t.goed("dezelfde afspraak: ligt bovenop het bewerken", (await bovenop()) && !!(await bewerk())); await knop("^Bewerk", "[data-appt-sheet-panel]"); await wacht(500); t.goed("en Bewerk haalt het bewerken weer naar voren", !(await bovenop())); await h.dicht();
  } },

  "melding, chat en nieuws": { doe: async (t) => {
    // Chat open op de telefoon, en "Wat is er nieuw" dat nog klaarstaat.
    const i = await open(t, { scherm: "dashboard", apparaat: "iphone", vooraf }); await i.p.evaluate(() => window.dispatchEvent(new Event("vellu-open-chat"))); await wacht(500); await tik(i, adresVan(A, over(26)));
    const vrij = () => i.p.evaluate(() => { const r = document.querySelector("[data-appt-sheet-panel]")?.getBoundingClientRect(); return !!r && [0.2, 0.5].every((f) => document.elementFromPoint(r.left + r.width * f, r.top + r.height * f)?.closest("[data-appt-sheet-panel]")); });
    t.goed("chat open: de afspraak ligt bovenop", !!(await opent(i.p, "Klant Straks")) && (await vrij())); await sluit(i.p);
    await i.p.evaluateOnNewDocument((u) => localStorage.setItem("vellu_release_seen_" + u, "2026-01-01"), i.S.uid); await i.p.goto(t.basis + adresVan(A, over(26)), { waitUntil: "domcontentloaded" }); await opent(i.p, "Klant Straks"); await wacht(1500); const nieuws = () => i.p.evaluate(() => /Wat is er nieuw/i.test(document.body.innerText));
    t.goed("eerst de afspraak, dan pas Wat is er nieuw", (await vrij()) && !(await nieuws())); await sluit(i.p); t.goed("daarna komt Wat is er nieuw gewoon", await totdat(nieuws, 4000)); await i.dicht();

    // Verwijderd vanuit het venster: Wat is er nieuw mag daar niet op blijven wachten.
    const v = await open(t, { scherm: "dashboard", apparaat: "iphone", vooraf }); await v.p.evaluateOnNewDocument((u) => localStorage.setItem("vellu_release_seen_" + u, "2026-01-01"), v.S.uid); v.S.afspraken[1].status = "cancelled"; await v.p.goto(t.basis + adresVan(A, over(26)), { waitUntil: "domcontentloaded" }); await opent(v.p, "Klant Straks");
    const tik1 = (s) => v.p.evaluate((s) => { const e = [...document.querySelectorAll("button")].filter((x) => x.offsetParent && new RegExp(s, "i").test(x.textContent.trim() || x.getAttribute("aria-label") || "")).at(-1); e?.click(); return !!e; }, s);
    t.goed("verwijderen gevonden", await tik1("^Verwijder")); await totdat(() => v.p.evaluate(() => /definitief verwijderen/.test(document.body.innerText)), 4000); await wacht(300);
    // De knop in de vraag zelf, niet die in het afspraakvenster eronder.
    await v.p.evaluate(() => { const e = [...document.querySelectorAll("div")].filter((x) => /definitief verwijderen/.test(x.textContent) && x.querySelectorAll("button").length === 2).at(-1); [...(e?.querySelectorAll("button") || [])].find((b) => !/^Annul/i.test(b.textContent))?.click(); });
    t.goed("afspraak is weg", await totdat(async () => !(await venster(v.p)), 5000), await venster(v.p));
    t.goed("na verwijderen komt Wat is er nieuw gewoon", await totdat(() => v.p.evaluate(() => /Wat is er nieuw/i.test(document.body.innerText)), 6000)); await v.dicht();
  } },

  "melding, tijdens het tellen": { doe: async (t) => {
    const h = await open(t, { scherm: "tellen", apparaat: "iphone", vooraf }), p = h.p; await p.click("[data-count-start]"); await wacht(500); await h.rij(0); await h.toets("12"); await h.bewaar("first"); t.goed("12 geteld", h.P[0].stock === 12, String(h.P[0].stock));
    await tik(h, adresVan(A, over(26))); t.goed("tellen: de afspraak gaat open", !!(await opent(p, "Klant Straks")) && !(await p.$("[data-stock-count]"))); await sluit(p);
    // De app zelf moet de telling kennen: anders zet bewerken van dat product de oude voorraad terug.
    await h.nav("instellingen"); await p.evaluate(() => [...document.querySelectorAll("button,[role=tab]")].find((x) => /^Diensten/.test(x.textContent.trim()) && x.offsetParent)?.click()); await p.waitForSelector("#set-voorraad", { timeout: 8000 });
    const stand = await p.$eval("#set-voorraad", (e) => e.innerText.replace(/\s+/g, " ")); t.goed("de telling is niet kwijt", /Telling loopt: 1 van/.test(stand), stand.slice(0, 160)); await h.dicht();

    // Twee meldingen kort na elkaar terwijl de app nog opstart: de laatste telt.
    const twee = await open(t, { scherm: "dashboard", apparaat: "iphone", vooraf }); await twee.p.evaluate(async (url) => (await caches.open("vellu-open")).put("/__open", new Response(JSON.stringify({ url, at: Date.now() }))), adresVan("a1", over(0)).replace("a1", NU)); twee.S.afspraken[0].id = NU;
    await twee.p.goto(t.basis + adresVan(A, over(26)), { waitUntil: "domcontentloaded" }); t.goed("tweede tik tijdens het opstarten telt", !!(await opent(twee.p, "Klant Vandaag")), await venster(twee.p)); await twee.dicht();
  } },

  "melding, midden in iets anders": { doe: async (t) => {
    const team = (S) => { vooraf(S); S.team = [{ id: "m1", name: "Stylist Een" }, { id: "m2", name: "Stylist Twee" }].map((m, i) => ({ ...m, owner_id: S.uid, active: true, position: i, staff_services: [], staff_service_prices: [] })); S.afspraken[1].staff_id = "m2"; S.afspraken[1].staff_name = "Stylist Twee"; };
    const h = await open(t, { scherm: "agenda", apparaat: "laptop", vooraf: team }), p = h.p, klikTekst = (s) => p.evaluate((s) => { const e = [...document.querySelectorAll("div,button,span")].filter((x) => x.offsetParent && x.textContent.trim() === s).pop(); e?.click(); return !!e; }, s);
    t.goed("agenda gefilterd op een ander teamlid", await klikTekst("Stylist Een")); await wacht(400); await tik(h, adresVan(A, over(26)));
    await opent(p, "Klant Straks"); await sluit(p); t.goed("de kaart staat er ook echt", await totdat(() => p.evaluate((id) => !!document.querySelector(`[data-day-appt="${id}"]`), A), 5000));

    // Niet opgeslagen instellingen: eerst de gewone vraag.
    const verander = async () => { await h.nav("instellingen"); await p.evaluate(() => [...document.querySelectorAll("[data-tour=settings-tabs] button, [data-tour=settings-tabs] [role=tab]")][0].click()); await wacht(500); const veld = await p.evaluateHandle(() => [...document.querySelectorAll("input")].find((x) => x.offsetParent && x.value === "Voorbeeldsalon")); await veld.type(" 2"); await wacht(300); };
    await verander(); await merk(p); await tik(h, adresVan(A, over(26)));
    t.goed("eerst: wijzigingen opslaan?", await totdat(() => p.evaluate(() => !!document.querySelector("[data-unsaved-stay]")), 5000)); t.goed("nog niets eroverheen", !(await venster(p))); await h.klik("[data-unsaved-stay]"); await wacht(1200);
    t.goed("blijven = blijven, tekst staat er nog", !(await venster(p)) && (await zelfdePagina(p)) && (await p.evaluate(() => [...document.querySelectorAll("input")].some((x) => x.value === "Voorbeeldsalon 2"))));
    await tik(h, adresVan(A, over(26))); await p.waitForSelector("[data-unsaved-stay]", { timeout: 5000 }); await klikTekst("Niet opslaan"); t.goed("niet opslaan = door naar de afspraak", !!(await opent(p, "Klant Straks"))); await h.dicht();

    // Saloncomputer op slot: de agenda mag, de rest blijft dicht.
    const pc = await open(t, { scherm: "dashboard", apparaat: "laptop", vooraf }); await pc.p.evaluate((u) => localStorage.setItem("vellu_salon_pc_" + u, JSON.stringify({ salt: "00", hash: "00" })), pc.S.uid); await pc.p.reload({ waitUntil: "domcontentloaded" }); await pc.p.waitForSelector("[data-tour=nav-instellingen]", { timeout: 40000 }); await wacht(800);
    await tik(pc, adresVan(A, over(26))); t.goed("saloncomputer op slot: gaat open in de agenda", !!(await opent(pc.p, "Klant Straks")) && (await pc.p.evaluate(() => !!document.querySelector("[data-nav-locked]")))); await pc.dicht();
  } },

  "melding, waarheen": { doe: async (t) => {
    // Niet ingelogd: eerst inloggen, dan de afspraak. Wat er getypt is blijft staan.
    const inlog = async (h, naam) => { await h.p.type("input[type=password]", "verzonnen"); await h.p.keyboard.press("Enter"); t.goed(naam, !!(await opent(h.p, "Klant Straks")), (await h.p.evaluate(() => document.body.innerText)).slice(0, 200)); await h.dicht(); };
    const uit = await open(t, { scherm: "inloggen", apparaat: "iphone", adres: "/owner?login", ingelogd: false, vooraf }); await uit.p.waitForSelector("input[type=password]", { timeout: 20000 }); await uit.p.type("input[type=email]", "eigenaar@example.test"); await merk(uit.p);
    await tik(uit, adresVan(A, over(26))); await wacht(500); t.goed("tik tijdens het inloggen: niet herladen", (await zelfdePagina(uit.p)) && (await uit.p.$eval("input[type=email]", (e) => e.value)) === "eigenaar@example.test"); await inlog(uit, "na het inloggen gaat hij open");
    const koud = await open(t, { scherm: "inloggen", apparaat: "iphone", adres: adresVan(A, over(26)), ingelogd: false, vooraf }); await koud.p.waitForSelector("input[type=password]", { timeout: 20000 }); await koud.p.type("input[type=email]", "eigenaar@example.test"); await inlog(koud, "app dicht en uitgelogd: na het inloggen gaat hij open");
    // Een versie van de app die het briefje niet kent: sw.js stuurt hem naar het adres.
    const oud = await open(t, { scherm: "dashboard", apparaat: "iphone", vooraf }); await oud.p.evaluate(() => { caches.match = async () => undefined; }); await merk(oud.p);
    await tik(oud, adresVan(A, over(26))); t.goed("oude versie van de app: via het adres", !!(await opent(oud.p, "Klant Straks")) && !(await zelfdePagina(oud.p))); await oud.dicht();

    const h = await open(t, { scherm: "dashboard", apparaat: "iphone", vooraf }), p = h.p; await merk(p);
    await tik(h, "/owner?tab=billing"); t.goed("andere meldingen gaan zoals altijd", await totdat(async () => !(await zelfdePagina(p).catch(() => true)), 8000)); await p.waitForSelector("[data-tour=nav-more]", { timeout: 40000 });
    for (const fout of ["/owner?appt=1%20or%201&date=2026-01-01", "/owner?appt=&date=x"]) { await p.goto(t.basis + fout, { waitUntil: "domcontentloaded" }); await p.waitForSelector("[data-tour=nav-more]", { timeout: 40000 }); await wacht(900); t.goed(`onzin in het adres doet niets: ${fout}`, !(await venster(p))); }
    // Geen Vellu open: sw.js opent zelf een venster op de afspraak.
    const doel = await h.ruimte.waitForTarget((x) => x.type() === "service_worker", { timeout: 10000 }), w = await doel.worker(); await p.close();
    const nieuw = await w.evaluate(async (url) => { let u = null, klaar; self.clients.openWindow = async (x) => { u = x; }; const e = new ExtendableEvent("notificationclick"); Object.defineProperty(e, "notification", { value: { data: { url }, close() {} } }); Object.defineProperty(e, "waitUntil", { value: (x) => { klaar = x; } }); self.dispatchEvent(e); await klaar; return u; }, adresVan(A, over(26)));
    t.goed("geen Vellu open: nieuw venster op de afspraak", nieuw === t.basis + adresVan(A, over(26)), String(nieuw)); await h.dicht();
  } },

  "melding, wat de server meestuurt": { chrome: false, doe: async (t) => {
    // De drie functies die over een afspraak een melding sturen.
    for (const [f, id, dag] of [["book-appointment", "appt.id", "date"], ["cancel-appointment", "b.appointment_id", 'b.date || ""'], ["prepay-watch", "a.id", "a.date"]]) {
      const s = readFileSync(join(PROJECT, `supabase/functions/${f}/index.ts`), "utf8"), meldingen = s.split("send-push-notification`").slice(1).map((x) => x.slice(0, 1800).split("tag:")[0]);
      t.goed(`${f}: elke melding wijst naar de afspraak`, meldingen.length > 0 && meldingen.every((m) => m.includes("/owner?appt=${" + id + "}&date=${" + dag + "}")), meldingen.map((m) => /url:.*/.exec(m)?.[0]).join(" | "));
    }
    t.goed("cancel-appointment geeft het nummer van de afspraak door", /appointment_id: appt\.id/.test(readFileSync(join(PROJECT, "supabase/functions/cancel-appointment/index.ts"), "utf8")));
  } },
};
