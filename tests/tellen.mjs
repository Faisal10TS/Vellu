// Voorraad tellen.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { open, totdat, altScan, azertyScan, azertyTyp, wacht, ZEEP, SERUM, OLIE, KORT, DUBBEL, VREEMD, VREEMD2 } from "./lib.mjs";

const begin = async (t, o = {}) => { const h = await open(t, { scherm: "tellen", ...o }); await h.p.click("[data-count-start]"); await wacht(500); return h; };

// De productenlijst: de bovenste regels, en het bewerkscherm van het eerste product.
const lijst = (t, h) => {
  const p = h.p, veld = (wat, in_ = "[data-products-list]") => p.evaluateHandle((w, in_) => w === "Barcode" ? document.querySelector("[data-product-barcode=edit]") : [...document.querySelectorAll(in_ + " label")].filter((l) => l.textContent.startsWith(w) && l.offsetParent).pop()?.parentElement.querySelector("input"), wat, in_);
  const typ = async (wat, tekst, in_) => { const e = await veld(wat, in_); await e.click({ clickCount: 3 }); await p.keyboard.press("Backspace"); if (tekst) await p.keyboard.type(tekst, { delay: 60 }); };
  const bewaar = async (dicht = true) => { await p.evaluate(() => [...document.querySelectorAll("[data-products-list] button")].find((b) => /opslaan/i.test(b.textContent)).click()); await wacht(900); t.goed(dicht ? "formulier dicht na Opslaan" : "formulier blijft open", !(await p.$("[data-product-barcode=edit]")) === dicht); };
  return { typ, bewaar, rij: () => p.$eval("[data-products-list]", (e) => e.innerText.replace(/\s+/g, " ").slice(0, 160)), staat: async (wat) => (await veld(wat)).evaluate((e) => e.value), bewerk: async (i = 0) => { await p.evaluate((i) => [...document.querySelectorAll("button[aria-label='Bewerk product']")][i].click(), i); await wacht(400); } };
};
const focus = (p) => p.evaluate(() => window.dispatchEvent(new Event("focus")));

// Drie producten met een aantal (twee al geteld), één op 0, de rest wordt niet bijgehouden.
const metVoorraad = (S) => { const nu = new Date().toISOString(); S.profiel.stock_count_started_at = new Date(Date.now() - 6e4).toISOString(); [[0, 4, 10.5, nu], [1, 20, null, nu], [2, 15, 8.2, null], [3, 0, 5, null]].forEach(([i, stock, purchase_price, stock_counted_at]) => Object.assign(S.producten[i], { stock, purchase_price, stock_counted_at })); };
const ja = async (p, re) => { await wacht(300); await p.evaluate((b) => [...document.querySelectorAll("button")].filter((x) => x.offsetParent && !x.disabled && new RegExp(b).test(x.textContent.trim())).pop().click(), re); await wacht(900); };

export const delen = {
  "tellen met de camera op de telefoon": { doe: async (t) => {
    const h = await open(t, { scherm: "tellen", apparaat: "iphone" }), p = h.p; t.goed("telt alleen actieve producten", /119 producten/i.test(await h.tekst())); await p.click("[data-count-start]"); await wacht(500); t.goed("0 van 119", /^0 van 119/.test(await h.voortgang()));
    await p.click("[data-count-scan]"); const gelezen = await p.waitForSelector("[data-count-card]", { timeout: 12000 }).then(() => true, () => false); t.goed("camera leest een echte barcode", gelezen && /Nagelriemolie/.test(await h.tekst())); await wacht(300);
    await h.toets("12"); await h.bewaar("first"); t.goed("12 opgeslagen, 1 geteld", h.P[0].stock === 12 && /^1 van/.test(await h.voortgang())); await wacht(1500); t.goed("product blijft liggen: niet opnieuw", !(await h.kaart()));
    const loopt = await p.evaluate(async () => { const v = document.querySelector("[data-stock-count] video"), a = v.currentTime; await new Promise((r) => setTimeout(r, 400)); return !v.paused && v.currentTime > a; }); t.goed("camera loopt door", loopt);
    await h.knop("^Wijzig"); await h.toets("7"); t.goed("wijzigen: vervangen is de hoofdknop", (await p.$eval("[data-count-save]", (e) => e.dataset.countSave)) === "replace"); await h.bewaar("replace"); t.goed("vervangen door 7", h.P[0].stock === 7);
    await p.click("[data-count-close]"); await wacht(500); t.goed("instellingen toont de voortgang", /Telling loopt: 1 van 119/.test(await p.$eval("#set-voorraad", (e) => e.innerText))); await h.dicht();
  } },

  "tellen met de hand op de telefoon": { doe: async (t) => {
    const h = await begin(t, { apparaat: "iphone" }), P = h.P; await h.zoek(SERUM.slice(1), true); t.goed("barcode zonder de nul ervoor", /Wimperserum/.test(await h.tekst()));
    P[1].stock = 4; P[1].stock_counted_at = new Date().toISOString(); await h.toets("3"); await h.bewaar("first"); t.goed("ander apparaat was eerder: vraagt, overschrijft niet", P[1].stock === 4 && /ander apparaat geteld: 4/.test(await h.tekst())); await h.bewaar("add"); t.goed("erbij is 7", P[1].stock === 7);
    await h.zoek(DUBBEL, true); t.goed("dubbele barcode: kiezen", /staat bij 2 producten/.test(await h.tekst())); await h.rij(1); await h.toets("2"); await h.bewaar("first"); t.goed("de juiste van de twee", P[4].stock === 2 && P[3].stock === null);
    await h.zoek(VREEMD, true); t.goed("onbekende barcode", /nog niet in Vellu/.test(await h.tekst())); await h.zoek("mondspray klein"); await h.rij(0); await h.toets("9"); await h.bewaar("first"); t.goed("geteld en barcode gekoppeld", P[5].stock === 9 && P[5].barcode === VREEMD, `${P[5].stock} ${P[5].barcode}`);
    await h.zoek(VREEMD2, true); await h.zoek("vitamine"); await h.rij(0); t.goed("bestaande code niet zomaar vervangen", (await h.p.$eval("[data-stock-count] input[type=checkbox]", (e) => e.checked)) === false); await h.toets("1"); await h.bewaar("first"); t.goed("eigen code gebleven", P[2].barcode === KORT && P[2].stock === 1);
    t.goed("voortgang 4", /^4 van/.test(await h.voortgang()), await h.voortgang()); await h.knop("^Geteld"); t.goed("tabblad Geteld toont 4", (await h.p.$$("[data-count-row]")).length === 4); await h.dicht();
  } },

  "tellen zonder internet": { doe: async (t) => {
    const h = await begin(t, { apparaat: "iphone", taal: "en" }); await h.rij(0); await h.toets("5"); h.S.modus = "geen net"; await h.bewaar("first"); await wacht(6500); t.goed("melding, aantal blijft staan", /Not saved/.test(await h.tekst()) && (await h.aantal()) === "5" && h.P[0].stock === null);
    h.S.modus = ""; await h.bewaar("first"); t.goed("daarna gewoon opgeslagen", h.P[0].stock === 5); await h.knop("^Counted"); await h.rij(0); await h.toets("2"); h.S.modus = "antwoord kwijt"; await h.bewaar("add"); await wacht(6500); t.goed("antwoord kwijt: niet dubbel geteld", h.P[0].stock === 7 && !(await h.kaart()), String(h.P[0].stock)); await h.dicht();
  } },

  "tellen op de computer en afronden": { doe: async (t) => {
    const h = await begin(t, { taal: "es" }), p = h.p; await h.zoek("Mondspray groot", true); if (!(await h.kaart())) await h.rij(0); await p.keyboard.type("15", { delay: 120 }); await wacht(400); await h.scan(OLIE, { tempo: 4, na: 300 }); t.goed("scan komt niet in het aantal", (await h.aantal()) === "15" && h.P.every((x) => x.stock === null), await h.aantal()); t.goed("uitleg in beeld", /otro producto/.test(await h.tekst()));
    await p.keyboard.press("Enter"); await wacht(500); t.goed("Enter slaat 15 op", h.P[7].stock === 15); await h.scan(OLIE, { tempo: 4 }); t.goed("scan opent het product", (await h.kaart()) && /Nagelriemolie/.test(await h.tekst())); await p.keyboard.press("Escape"); await wacht(200);
    await p.click("[data-count-finish]"); await wacht(300); await h.knop("^Ponerlos a 0"); t.goed("nog niets op 0 zonder bevestigen", !h.P.some((x) => x.stock === 0)); await p.click("[data-count-zero]"); await wacht(900);
    t.goed("rest op 0, geteld blijft, inactief niet", h.P.filter((x) => x.stock === 0).length === 118 && h.P[119].stock === null && h.P[7].stock === 15); t.goed("scherm dicht", !(await p.$("[data-stock-count]"))); await h.dicht();
  } },

  "tellen met een scanner": { doe: async (t) => {
    const h = await open(t, { scherm: "tellen" }), p = h.p, P = h.P; await h.scan(ZEEP); t.goed("scan op het beginscherm doet niets", !!(await p.$("[data-count-start]"))); await p.click("[data-count-start]"); await wacht(500); await p.click("[data-count-scan]"); await wacht(500);
    await h.scan(ZEEP); t.goed("scan opent het product", (await h.kaart()) && /Handzeep/.test(await h.tekst())); await h.scan(ZEEP); t.goed("zelfde product nog eens: niets", (await h.aantal()) === "0" && /Handzeep/.test(await h.tekst())); await h.scan(SERUM); t.goed("nog geen aantal: het volgende product", /Wimperserum/.test(await h.tekst()));
    await p.keyboard.type("12", { delay: 120 }); await wacht(400); await h.scan(ZEEP); t.goed("wel een aantal: blijft staan met uitleg", (await h.aantal()) === "12" && /ander product/.test(await h.tekst())); await h.scan("X004NQ11BF"); t.goed("code met letters raakt het aantal niet", (await h.aantal()) === "12"); await p.keyboard.press("Enter"); await wacht(600); t.goed("Enter slaat 12 op", P[1].stock === 12 && !(await h.kaart()), String(P[1].stock));
    await h.los(); await h.scan(ZEEP); await p.keyboard.type("3", { delay: 120 }); await p.keyboard.press("Enter"); await wacht(600); t.goed("meteen door: 3", P[6].stock === 3); await h.scan(SERUM); t.goed("tweede plek: Erbij is de hoofdknop", (await p.$eval("[data-count-save]", (e) => e.dataset.countSave)) === "add"); await p.keyboard.type("5", { delay: 120 }); await p.keyboard.press("Enter"); await wacht(600); t.goed("12 + 5 = 17", P[1].stock === 17);
    await h.scan(VREEMD); t.goed("onbekende barcode: koppelen", /nog niet in Vellu/.test(await h.tekst())); await h.scan(ZEEP); t.goed("daarna gewoon door naar een bekend product", (await h.kaart()) && /Handzeep/.test(await h.tekst())); await h.dicht();
  } },

  "tellen met een Belgisch toetsenbord": { doe: async (t) => {
    const h = await begin(t), p = h.p, P = h.P; await h.los(); await azertyScan(p, ZEEP); t.goed("scan opent het product", (await h.kaart()) && /Handzeep/.test(await h.tekst())); await azertyTyp(p, "&é", { scanner: "fr", tempo: 150 }); await wacht(300); t.goed("& en é met de hand zijn geen aantal", (await h.aantal()) === "0", await h.aantal());
    await azertyTyp(p, "12", { scanner: "fr", tempo: 150 }); await wacht(300); t.goed("12 met Shift is dat wel", (await h.aantal()) === "12", await h.aantal()); await azertyScan(p, SERUM); t.goed("ander product: aantal 12 blijft staan", (await h.aantal()) === "12" && /ander product/.test(await h.tekst()), await h.aantal()); await p.keyboard.press("Enter"); await wacht(600); t.goed("12 opgeslagen", P[6].stock === 12, String(P[6].stock));
    await azertyScan(p, SERUM, { tempo: 70 }); t.goed("traag opent het product", (await h.kaart()) && /Wimperserum/.test(await h.tekst())); await p.keyboard.press("Escape"); await wacht(300);
    await azertyScan(p, VREEMD); t.goed("onbekende code in cijfers", (await h.tekst()).includes(VREEMD), (await h.tekst()).slice(0, 200)); await h.zoek("mondspray klein"); await h.rij(0); await h.toets("9"); await h.bewaar("first"); t.goed("gekoppeld in cijfers", P[5].barcode === VREEMD && P[5].stock === 9, P[5].barcode); await h.dicht();
  } },

  "tellen met een trage scanner en Alt-stand": { doe: async (t) => {
    const h = await begin(t), p = h.p, P = h.P, weg = async () => { await p.click("[data-scanner-ready] svg"); await wacht(120); }; await p.click("[data-count-scan]"); await wacht(500); await weg();
    await h.scan(ZEEP, { tempo: 70, na: 600 }); t.goed("traag opent het product", (await h.kaart()) && /Handzeep/.test(await h.tekst())); await h.scan(SERUM, { tempo: 70, na: 600 }); t.goed("traag naar het volgende, aantal leeg", /Wimperserum/.test(await h.tekst()) && (await h.aantal()) === "0", await h.aantal());
    await p.keyboard.type("12", { delay: 300 }); await wacht(400); await h.scan(ZEEP, { tempo: 70, na: 600 }); t.goed("aantal 12 blijft staan", (await h.aantal()) === "12" && /ander product/.test(await h.tekst()), await h.aantal()); await p.keyboard.press("Enter"); await wacht(600); t.goed("12 opgeslagen", P[1].stock === 12);
    await altScan(p, ZEEP); t.goed("Alt-stand opent het product", (await h.kaart()) && /Handzeep/.test(await h.tekst())); await p.keyboard.type("7", { delay: 100 }); await wacht(400); await altScan(p, OLIE); t.goed("Alt-stand: aantal 7 blijft staan", (await h.aantal()) === "7", await h.aantal()); await p.keyboard.press("Enter"); await wacht(600); t.goed("7 opgeslagen", P[6].stock === 7, String(P[6].stock)); await h.dicht();
  } },

  // Een ander apparaat telt terwijl hier de productenlijst al openstond: deze
  // app kent dat aantal niet. Opslaan mag het dan niet wissen (01-01-2027).
  "product bewerken wist een telling niet": { doe: async (t) => {
    const h = await open(t, { scherm: "lijst" }), p = h.p, P = h.P, naam = P[0].name_nl;
    const { rij, typ, staat, bewerk, bewaar } = lijst(t, h);
    const tel = (n, code) => Object.assign(P[0], { stock: n, stock_counted_at: new Date().toISOString(), ...(code ? { barcode: code } : {}) });

    tel(27, VREEMD); await bewerk(); t.goed("deze app kent de telling nog niet", (await staat("Voorraad")) === ""); await typ("Verkoopprijs", "33"); await bewaar();
    t.goed("prijs opgeslagen", +P[0].price === 33, String(P[0].price)); t.goed("geteld aantal blijft staan", P[0].stock === 27, String(P[0].stock)); t.goed("gekoppelde barcode blijft staan", P[0].barcode === VREEMD, String(P[0].barcode)); t.goed("de lijst toont het nu ook", /\b27\b/.test(await rij()), await rij());

    await bewerk(); t.goed("formulier kent nu de telling", (await staat("Voorraad")) === "27" && (await staat("Barcode")) === VREEMD); tel(30); await typ("Verkoopprijs", "34"); await bewaar(); t.goed("geteld terwijl het formulier openstond: blijft", P[0].stock === 30 && +P[0].price === 34, `${P[0].stock} ${P[0].price}`);
    await bewerk(); await typ("Voorraad", "9"); await typ("Barcode", VREEMD2); await bewaar(); t.goed("zelf aangepast: wel opgeslagen", P[0].stock === 9 && P[0].barcode === VREEMD2, `${P[0].stock} ${P[0].barcode}`);
    await bewerk(); await typ("Voorraad", ""); await bewaar(); t.goed("zelf leeggemaakt: niet meer bijhouden", P[0].stock === null && P[0].name_nl === naam, String(P[0].stock)); await h.dicht();
  } },

  // Een kassa die al openstond vóór het tellen (01-01-2027).
  "verkopen op een scherm dat de telling niet kent": { doe: async (t) => {
    const h = await open(t, { scherm: "kassa", vooraf: (S) => { S.rpc = { next_receipt_number: 7 }; S.rijen = { ...S.rijen, appointments: [] }; } }), p = h.p, P = h.P, knop = (r) => p.evaluate((b) => [...document.querySelectorAll("[data-kassa-products] button")].find((x) => new RegExp(b).test(x.textContent)).click(), r);
    Object.assign(P[6], { stock: 24, stock_counted_at: new Date().toISOString() }); await knop("Handzeep"); await knop("Handzeep"); await knop("Wimperserum"); t.goed("op de bon", await totdat(async () => (await h.inBon("Handzeep")) === 2 && (await h.inBon("Wimperserum")) === 1, 4000), await h.bon());
    await h.zie("[data-kassa-checkout]"); t.goed("twee van de getelde 24 af", await totdat(() => P[6].stock === 22, 8000), String(P[6].stock)); await wacht(500); t.goed("zonder voorraad blijft zonder voorraad", P[1].stock === null, String(P[1].stock));
    const verkoop = h.S.geschreven.find((x) => x.tabel === "appointments" && x.hoe === "POST"); t.goed("verkoop geboekt", !!verkoop); await h.dicht();
  } },

  "voorraad van een ander apparaat komt vanzelf binnen": { doe: async (t) => {
    const h = await open(t, { scherm: "lijst" }), p = h.p, P = h.P, { rij, bewerk, staat, typ, bewaar } = lijst(t, h), stand = () => p.$eval("#set-voorraad", (e) => e.innerText.replace(/\s+/g, " "));
    await wacht(10500); h.profiel.stock_count_started_at = new Date(Date.now() - 1000).toISOString(); Object.assign(P[0], { stock: 27, stock_counted_at: new Date().toISOString() }); t.goed("nog niet bekend", !/\b27\b/.test(await rij()), await rij());
    await focus(p); t.goed("terug op het scherm: aantal staat er", await totdat(async () => /\b27\b/.test(await rij()), 4000), await rij()); t.goed("en de telling loopt", /Telling loopt: 1 van 119/.test(await stand()), (await stand()).slice(0, 140));
    // Een open formulier met iets getypt blijft staan.
    await bewerk(); await typ("Verkoopprijs", "33"); P[0].stock = 26; await wacht(10500); await focus(p); await wacht(1200); t.goed("getypte prijs staat er nog", (await staat("Verkoopprijs")) === "33"); await bewaar(); t.goed("prijs opgeslagen, aantal niet teruggezet", +P[0].price === 33 && P[0].stock === 26, `${P[0].price} ${P[0].stock}`);
    const voor = (h.S.vragenProducten || 0); await focus(p); await focus(p); await wacht(600); t.goed("niet bij elke tik opnieuw", (h.S.vragenProducten || 0) === voor, String((h.S.vragenProducten || 0) - voor)); await h.dicht();
  } },

  "aantal buiten het telscherm telt mee": { doe: async (t) => {
    const h = await begin(t), p = h.p, P = h.P, { bewerk, typ, bewaar } = lijst(t, h); await h.rij(0); await h.toets("12"); await h.bewaar("first"); await p.click("[data-count-close]"); await wacht(500);
    await bewerk(1); await typ("Voorraad", "5"); await bewaar(); t.goed("bewerken: 5 opgeslagen en geteld", await totdat(() => P[1].stock === 5 && !!P[1].stock_counted_at, 3000), `${P[1].stock} ${P[1].stock_counted_at}`);
    await bewerk(1); await typ("Voorraad", "-1"); await bewaar(false); t.goed("-1 maakt de voorraad niet leeg", P[1].stock === 5 && /0 of een hoger getal/.test(await h.melding()), `${P[1].stock} ${await h.melding()}`); await p.evaluate(() => [...document.querySelectorAll("[data-products-list] button[aria-label=Annuleren]")][0].click()); await wacht(300);
    await p.evaluate(() => [...document.querySelectorAll("button")].find((b) => /^Nieuw product$/.test(b.textContent.trim())).click()); await wacht(400); const in_ = "#root"; await p.click("input[placeholder='bijv. Cuticle oil']"); await p.keyboard.type("Nieuwe lak"); await typ("Verkoopprijs", "9", in_); await typ("Voorraad", "8", in_);
    await p.evaluate(() => [...document.querySelectorAll("button")].find((b) => /^Product toevoegen$/i.test(b.textContent.trim())).click()); const lak = () => P.find((x) => x.name_nl === "Nieuwe lak"); t.goed("nieuw product: 8 en geteld", await totdat(() => lak()?.stock === 8 && !!lak().stock_counted_at, 5000), JSON.stringify(lak() || "niet toegevoegd"));
    await bewerk(0); await typ("Voorraad", ""); await bewaar(); t.goed("leeggemaakt: ook niet meer geteld", P[0].stock === null && P[0].stock_counted_at === null, `${P[0].stock} ${P[0].stock_counted_at}`);
    await p.click("[data-stock-count-open]"); await p.waitForSelector("[data-count-finish]", { timeout: 8000 }); await wacht(600); t.goed("2 geteld", /^2 van 120/.test(await h.voortgang()), await h.voortgang());
    await p.click("[data-count-finish]"); await wacht(300); await h.knop("^Zet ze op 0"); await p.click("[data-count-zero]"); await wacht(900); t.goed("zelf ingevulde aantallen blijven staan", P[1].stock === 5 && lak().stock === 8 && P[0].stock === 0, `${P[1].stock} ${lak().stock} ${P[0].stock}`);
    await bewerk(2); await typ("Voorraad", "4"); await bewaar(); await wacht(400); t.goed("geen telling: gewoon opslaan", P[2].stock === 4 && !(h.S.vragen || []).slice(-1).some((v) => v.naam === "count_product_stock" && v.wat.p_product_id === P[2].id)); await h.dicht();
  } },

  "voorraad invullen met slecht internet": { doe: async (t) => {
    const h = await begin(t), p = h.p, P = h.P, { bewerk, typ, bewaar } = lijst(t, h); await p.click("[data-count-close]"); await wacht(500);
    Object.assign(P[1], { name_es: "Sérum" }); h.S.modus = "geen net"; await bewerk(1); await p.click("[data-products-list] input[placeholder='bijv. Cuticle oil']", { clickCount: 3 }); await p.keyboard.type("Handcreme"); await typ("Voorraad", "5"); await bewaar(false); const vertaald = P[1].name_en; t.goed("melding, en niets half opgeslagen", /voorraad is niet opgeslagen/.test(await h.melding()) && P[1].stock === null, `${P[1].stock} ${await h.melding()}`);
    h.S.modus = ""; await bewaar(); t.goed("nieuwe naam houdt zijn eigen vertaling", P[1].name_nl === "Handcreme" && vertaald !== "Wimperserum" && P[1].name_en === vertaald, `${vertaald} ${P[1].name_en}`); t.goed("nog een keer Opslaan: 5 en geteld", P[1].stock === 5 && !!P[1].stock_counted_at, `${P[1].stock} ${P[1].stock_counted_at}`);
    // Geen geldig getal: een numeriek veld geeft dat door als leeg.
    await bewerk(1); await typ("Voorraad", "-"); await bewaar(false); t.goed("een los minteken maakt de voorraad niet leeg", P[1].stock === 5 && /0 of een hoger getal/.test(await h.melding()), `${P[1].stock} ${await h.melding()}`); await h.dicht();
  } },

  "voorraadlijst importeren tijdens het tellen": { doe: async (t) => {
    const h = await begin(t, { vooraf: (S) => { S.producten[3].stock = 7; S.producten[5].stock = 2; } }), p = h.p, P = h.P; await h.rij(0); await h.toets("12"); await h.bewaar("first"); await p.click("[data-count-close]"); await wacht(500);
    const importeer = async (naam, regels) => { const pad = join(tmpdir(), `vellu-${process.pid}-${naam}.csv`); writeFileSync(pad, regels.join("\n")); await (await p.$("#set-voorraad input[type=file]")).uploadFile(pad); await wacht(1500); return h.melding(); };
    const een = await importeer("export", ["id;Naam;Voorraad", "p000;Nagelriemolie perzik 15 ml;9", "p001;Wimperserum;", "p002;Vitamine B;4", "p003;Oogschaduw 301;7"]), st = (i) => `${P[i].stock}${P[i].stock_counted_at ? " geteld" : ""}`;
    t.goed("wat al geteld is blijft staan", P[0].stock === 12 && /voor 1 product\(en\) — 1 ongewijzigd — 1 al geteld, niet aangepast/.test(een), `${st(0)} ${een}`); t.goed("gewijzigd in de export: opgeslagen en geteld", st(2) === "4 geteld", st(2)); t.goed("ongewijzigd in de export: niet geteld", st(3) === "7", st(3)); t.goed("leeg in de export: blijft leeg", P[1].stock === null, st(1));
    const twee = await importeer("tellijst", ["Naam;Voorraad;Barcode", `Oogschaduw 301;7;${P[3].barcode}`, `Lippotlood 5;3;${P[4].barcode}`]);
    t.goed("eigen tellijst: ook een aantal dat al klopte is geteld", st(3) === "7 geteld", st(3) + " " + twee); t.goed("zelfde barcode: op naam", st(4) === "3 geteld", st(4));
    h.S.modus = "geen net"; const drie = await importeer("fout", ["Naam;Voorraad", "Mondspray klein;8"]); t.goed("mislukt: dat staat er, en niets half", /1 niet gelukt/.test(drie) && st(5) === "2", `${st(5)} ${drie}`); await h.dicht();
  } },

  ...Object.fromEntries(["laptop", "iphone"].map((apparaat) => [`voorraadwaarde per product, ${apparaat}`, { doe: async (t) => {
    const h = await open(t, { scherm: "lijst", apparaat, vooraf: metVoorraad }), p = h.p, net = (e) => e.replace(/\s+/g, " ").trim(); await p.click("[data-stock-value-open]"); await wacht(400);
    const rijen = await p.$$eval("[data-stock-value-row]", (l) => l.map((e) => e.innerText.replace(/\s+/g, " "))), totaal = net(await p.$eval("[data-stock-value-total]", (e) => e.innerText));
    t.goed("alleen wat voorraad heeft, hoogste inkoopwaarde eerst", rijen.length === 3 && /^Vitamine B/.test(rijen[0]) && /^Nagelriemolie/.test(rijen[1]) && /^Wimperserum/.test(rijen[2]), rijen.join(" / "));
    t.goed("som per product", /Inkoop 15 × \$8,20 \$123,00/.test(rijen[0]) && /Verkoop 15 × \$21,00 \$315,00/.test(rijen[0]), rijen[0]); t.goed("zonder inkoopprijs", /niet ingevuld/.test(rijen[2]) && /\$480,00/.test(rijen[2]), rijen[2]);
    t.goed("nog niet geteld staat erbij", /nog niet geteld/.test(rijen[0]) && !/nog niet geteld/.test(rijen[1] + rijen[2])); t.goed("totaal klopt met de regel erboven", /3 producten, 39 stuks\. 1 op 0\./.test(totaal) && /\$165,00/.test(totaal) && /\$869,00/.test(totaal), totaal);
    const boven = net(await p.$eval("#set-voorraad", (e) => e.innerText)); t.goed("bedragen boven", /Verkoopwaarde \$869,00 Inkoopwaarde \$165,00/.test(boven), boven.slice(0, 300)); await p.evaluate(() => document.querySelector("[data-stock-value-open]").scrollIntoView({ block: "center" })); await wacht(300); await h.plaat("waarde-" + apparaat); t.goed("niets steekt uit", await p.evaluate(() => { const v = document.querySelector("#set-voorraad"); return v.scrollWidth <= v.clientWidth && document.documentElement.scrollWidth <= innerWidth; }));
    // Filter in de productenlijst.
    const inLijst = () => p.$$eval("[data-products-list] button[aria-label='Bewerk product']", (l) => l.length), chip = (w) => p.click(`[data-products-filter=${w}]`); t.goed("filter met aantal", /Met voorraad \(3\)/.test(await p.$eval("[data-products-filter=stock]", (e) => e.textContent)));
    await chip("stock"); await wacht(400); t.goed("alleen met voorraad, geen knop Toon minder", (await inLijst()) === 3 && !(await p.$("[data-products-less]")), String(await inLijst())); await p.evaluate(() => document.querySelector("[data-products-filter]").scrollIntoView({ block: "center" })); await wacht(300); await h.plaat("filter-" + apparaat); await chip("all"); await wacht(400); t.goed("weer alles", (await inLijst()) === 5, String(await inLijst())); await h.dicht();
  } }])),

  "alles op 0 en weer terug": { doe: async (t) => {
    const h = await open(t, { scherm: "lijst", vooraf: metVoorraad }), p = h.p, P = h.P, st = () => P.slice(0, 5).map((x) => `${x.stock}${x.stock_counted_at ? "g" : ""}`).join(" "), start = h.profiel.stock_count_started_at;
    const vraag = async () => { await p.click("[data-stock-zero]"); await wacht(700); return p.evaluate(() => document.body.innerText.replace(/\s+/g, " ")); }; const tekst = await vraag();
    t.goed("vraag noemt producten, stuks en de telling", /3 producten \(samen 39 stuks\) op 0 zetten\?/.test(tekst) && /de 2 die je al geteld hebt/.test(tekst)); await h.plaat("op-0-vraag"); await ja(p, "^Annuleren$"); t.goed("annuleren doet niets", st() === "4g 20g 15 0 null", st());
    await vraag(); await ja(p, "^Zet op 0$"); t.goed("alles met een aantal staat op 0, leeg blijft leeg", st() === "0 0 0 0 null", st()); t.goed("telling begint opnieuw", h.profiel.stock_count_started_at > start && /Telling loopt: 0 van 119/.test(await p.$eval("#set-voorraad", (e) => e.innerText)), h.profiel.stock_count_started_at);
    await p.evaluate(() => document.querySelector("[data-stock-zero-undo]").scrollIntoView({ block: "center" })); await wacht(3500); await h.plaat("op-0-klaar"); Object.assign(P[0], { stock: 9, stock_counted_at: new Date().toISOString() }); await p.click("[data-stock-zero-undo]"); await wacht(1500);
    t.goed("terug, maar niet over een nieuwe telling heen", st() === "9g 20g 15 0 null", st()); t.goed("knop Zet terug is weg", !(await p.$("[data-stock-zero-undo]"))); h.S.modus = "geen net"; await vraag(); await ja(p, "^Zet op 0$"); t.goed("zonder internet: melding, niets veranderd", st() === "9g 20g 15 0 null" && /ging iets mis/.test(await h.melding()), st() + " " + (await h.melding())); await h.dicht();
  } },

  "alles op 0: antwoord kwijt, storing en later terugzetten": { doe: async (t) => {
    const h = await open(t, { scherm: "lijst", vooraf: metVoorraad }), p = h.p, P = h.P, st = () => P.slice(0, 5).map((x) => `${x.stock}${x.stock_counted_at ? "g" : ""}`).join(" "), begin0 = h.profiel.stock_count_started_at;
    const druk = async (w) => { await p.click(w); await wacht(700); }, op0 = async () => { await druk("[data-stock-zero]"); await ja(p, "^Zet op 0$"); await wacht(700); }, terug = async () => { await druk("[data-stock-zero-undo]"); await wacht(900); }, zeg = () => h.melding();
    // Gewist, maar het antwoord kwam niet aan: toch gezien, en terug kan nog.
    h.S.modus = "antwoord kwijt"; await op0(); t.goed("antwoord kwijt: toch goed afgerond", st() === "0 0 0 0 null" && h.profiel.stock_count_started_at > begin0 && /staat op 0/.test(await zeg()), `${st()} ${await zeg()}`);
    await terug(); t.goed("en terug te zetten", st() === "4g 20g 15 0 null", st());
    // De telling begint niet opnieuw: melden, en nog een keer drukken lost het op.
    const b1 = h.profiel.stock_count_started_at; h.S.faalt = { finish_stock_count: 2 }; await op0(); t.goed("storing gemeld", /nog niet opnieuw begonnen/.test(await zeg()) && h.profiel.stock_count_started_at === b1, await zeg());
    await wacht(20); await druk("[data-stock-zero]"); t.goed("nog een keer: telling wel opnieuw", h.profiel.stock_count_started_at > b1, h.profiel.stock_count_started_at);
    // Iets erbij geteld en nog een keer op 0: de eerste aantallen blijven bewaard.
    Object.assign(P[2], { stock: 3, stock_counted_at: new Date().toISOString() }); await p.evaluate(() => document.querySelector("[data-stock-zero-undo]").scrollIntoView({ block: "center" })); await totdat(async () => { await p.evaluate(() => window.dispatchEvent(new Event("focus"))); return !!(await p.$("[data-stock-zero]")); }, 15000); await op0(); t.goed("weer alles op 0", st() === "0 0 0 0 null", st());
    await terug(); t.goed("aantallen van de eerste keer terug", st() === "4g 20g 3g 0 null", st());
    // Elk antwoord valt weg tijdens het terugzetten: kijken wat er echt staat.
    await op0(); await terug(); await wacht(3500); await op0(); h.S.modus = "elk antwoord kwijt"; await terug(); h.S.modus = ""; t.goed("antwoorden kwijt: toch goed gemeld", P[1].stock === 20 && /staan er weer/.test(await zeg()), `${st()} ${await zeg()}`);
    // De telling stopte wel maar begon niet opnieuw, en dan terug: weer een telling, geteld blijft geteld.
    const n0 = P.slice(0, 5).filter((x) => x.stock_counted_at).length; h.S.faalt = { start_stock_count: 2 }; await op0(); t.goed("geen telling meer", h.profiel.stock_count_started_at === null); await terug(); t.goed("terug mét telling", !!h.profiel.stock_count_started_at && P.slice(0, 5).filter((x) => x.stock_counted_at).length === n0 && P[1].stock === 20, `${st()} ${h.profiel.stock_count_started_at}`);
    // Een telling later zijn de oude aantallen verlopen, ook na nog een keer op 0.
    await op0(); for (const x of P) if (x.stock != null) Object.assign(x, { stock: x === P[0] ? 7 : 0, stock_counted_at: new Date().toISOString() }); h.profiel.stock_count_started_at = null; await terug();
    t.goed("afgeronde telling blijft staan", P[0].stock === 7 && P[1].stock === 0 && /telling afgerond of opnieuw begonnen/.test(await zeg()) && !(await p.$("[data-stock-zero-undo]")), `${st()} ${await zeg()}`);
    await op0(); await terug(); t.goed("op 0 geteld blijft 0 na nog een keer op 0 en terug", P[0].stock === 7 && P[1].stock === 0, st()); await h.dicht();
  } },

  "zet terug: na een mislukte herstart, een lege telling en een verkoop": { doe: async (t) => {
    const h = await open(t, { scherm: "lijst", vooraf: (S) => { metVoorraad(S); S.rpc = { next_receipt_number: 7, next_invoice_number: 31 }; S.rijen = { ...S.rijen, appointments: [] }; } }), p = h.p, P = h.P, st = () => P.slice(0, 5).map((x) => `${x.stock}${x.stock_counted_at ? "g" : ""}`).join(" "), zeg = () => h.melding();
    const druk = async (w) => { await p.$eval(w, (e) => e.scrollIntoView({ block: "center" })); await p.click(w); await wacht(700); }, op0 = async () => { await druk("[data-stock-zero]"); await ja(p, "^Zet op 0$"); await wacht(700); }, terug = async () => { await druk("[data-stock-zero-undo]"); await wacht(900); }, ververs = (klaar) => totdat(async () => { await p.evaluate(() => window.dispatchEvent(new Event("focus"))); return klaar(); }, 15000);
    // Opnieuw begonnen, afgerond zonder iets te tellen: er is niets geteld, dus terug kan nog.
    await op0(); h.profiel.stock_count_started_at = null; await ververs(() => p.$eval("#set-voorraad", (e) => !/Telling loopt/.test(e.innerText))); t.goed("lege telling: knop is er nog", !!(await p.$("[data-stock-zero-undo]"))); await terug(); t.goed("en zet alles terug", P[0].stock === 4 && P[1].stock === 20 && P[2].stock === 15 && /staan er weer/.test(await zeg()) && !(await p.$("[data-stock-zero-undo]")), `${st()} ${await zeg()}`);
    // Na het op 0 zetten iets verkocht: dat komt niet mee terug.
    await op0(); await h.nav("kassa"); await p.waitForSelector("[data-kassa-products]"); await ja(p, "^Toon alles$"); await p.evaluate(() => [...document.querySelectorAll("[data-kassa-products] button")].find((b) => /Nagelriemolie/.test(b.textContent)).click()); await ja(p, "^(Ja|OK|Doorgaan|Bevestigen)$"); await p.click("[data-kassa-checkout]"); await totdat(() => h.S.rijen.appointments.length === 1, 8000); await wacht(700);
    await h.nav("instellingen"); if (!(await p.$("[data-stock-zero-undo]"))) { await p.evaluate(() => [...document.querySelectorAll("[data-tour=settings-tabs] button, [data-tour=settings-tabs] [role=tab]")].find((x) => /^Diensten/.test(x.textContent.trim()))?.click()); await p.waitForSelector("[data-stock-zero-undo]", { timeout: 8000 }); }
    await terug(); t.goed("verkocht na het op 0 zetten: één minder terug", h.S.rijen.appointments.length === 1 && P[0].stock === 3 && P[1].stock === 20 && P[2].stock === 15, `${h.S.rijen.appointments.length} ${st()} ${await zeg()}`);
    // De telling begon niet opnieuw, daarna zelf geteld en afgerond: de oude aantallen zijn verlopen.
    h.profiel.stock_count_started_at = new Date().toISOString(); await wacht(20); h.S.faalt = { start_stock_count: 2 }; await op0(); t.goed("herstart mislukt", /nog niet opnieuw begonnen/.test(await zeg()) && h.profiel.stock_count_started_at === null, await zeg());
    Object.assign(P[0], { stock: 2, stock_counted_at: new Date().toISOString() }); await terug(); t.goed("afgeronde telling blijft staan, geen nieuwe telling", P[0].stock === 2 && P[1].stock === 0 && h.profiel.stock_count_started_at === null && /telling afgerond/.test(await zeg()), `${st()} ${await zeg()}`); await h.dicht();
  } },

  "alles op 0 terwijl een collega nog telt": { doe: async (t) => {
    const h = await open(t, { scherm: "lijst", vooraf: metVoorraad }), p = h.p, P = h.P, tekst = () => p.evaluate(() => document.body.innerText.replace(/\s+/g, " ")); await p.click("[data-stock-zero]"); await wacht(700);
    Object.assign(P[4], { stock: 6, stock_counted_at: new Date().toISOString() }); await ja(p, "^Zet op 0$"); await wacht(600); t.goed("vraagt opnieuw, met het nieuwe aantal", /4 producten \(samen 45 stuks\)/.test(await tekst()) && P[0].stock === 4); await ja(p, "^Zet op 0$"); await wacht(700);
    t.goed("nu op 0", P.slice(0, 5).every((x) => x.stock === 0)); await p.click("[data-stock-zero-undo]"); await wacht(1500); t.goed("ook het nieuwe aantal komt terug", P[4].stock === 6 && P[0].stock === 4, `${P[4].stock} ${P[0].stock}`);
    // Filter zonder voorraad: geen lege lijst zonder uitleg. Een product dat uitstaat wordt niet geteld.
    await p.click("[data-products-filter=stock]"); await wacht(300); P.forEach((x) => { if (x.stock != null) x.stock = 0; }); await p.type("[data-products-search]", "zzzz"); await wacht(400); t.goed("zoeken zonder treffer legt het uit", /Geen product met voorraad gevonden/.test(await tekst())); await p.click("[data-products-clear]"); await wacht(300); await h.dicht();
  } },

  "elders alles op 0 met een half ingetikt aantal": { doe: async (t) => {
    const h = await begin(t, { apparaat: "iphone" }), p = h.p, P = h.P; await h.rij(0); await h.toets("7"); await h.bewaar("first"); await h.knop("^Geteld"); await h.rij(0); await h.toets("3");
    Object.assign(P[0], { stock: 0, stock_counted_at: null }); await wacht(50); h.profiel.stock_count_started_at = new Date().toISOString(); await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    t.goed("zegt dat de telling opnieuw begon", await totdat(async () => /opnieuw begonnen/.test(await h.melding()), 4000), await h.melding()); t.goed("product dicht, niets opgeslagen", P[0].stock === 0 && !(await p.$("[data-count-save]")) && /^0 van/.test(await h.voortgang()), `${P[0].stock} ${await h.voortgang()}`);
    // Het laden mislukt na een herstart: één keer melden, en niet steeds wissen wat je intikt.
    const kijk = () => p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))), elders = async () => { for (const x of P) if (x.stock != null) Object.assign(x, { stock: 0, stock_counted_at: null }); await wacht(50); h.profiel.stock_count_started_at = new Date().toISOString(); }, weg = () => totdat(async () => !/opnieuw begonnen/.test(await h.melding()), 9000);
    await weg(); h.S.leesfout = (tabel, u) => tabel === "products" && !u.searchParams.get("stock_counted_at"); await elders(); await kijk(); t.goed("ook als het laden mislukt", await totdat(async () => /opnieuw begonnen/.test(await h.melding()), 4000)); await weg();
    await h.rij(0); await h.toets("6"); await kijk(); await wacht(1500); t.goed("ingetikt aantal blijft staan", !!(await p.$("[data-count-save]")) && !/opnieuw begonnen/.test(await h.melding()), await h.melding()); h.S.leesfout = null; await h.bewaar("first"); t.goed("en is op te slaan", P[0].stock === 6, String(P[0].stock));
    // Zelf als eerste gemerkt, bij "Erbij": dan ook zeggen dat alles opnieuw moet.
    await h.knop("^Geteld"); await h.rij(0); await h.toets("3"); await elders(); await h.bewaar("add"); t.goed("gemerkt bij Erbij", await totdat(async () => /opnieuw begonnen/.test(await h.melding()), 5000) && P[0].stock === 3, `${P[0].stock} ${await h.melding()}`); await h.dicht();
  } },

  "elders alles op 0 terwijl het telscherm openstaat": { doe: async (t) => {
    const h = await begin(t, { apparaat: "iphone" }), p = h.p, P = h.P; await h.rij(0); await h.toets("12"); await h.bewaar("first"); t.goed("1 geteld", /^1 van/.test(await h.voortgang()));
    Object.assign(P[0], { stock: 0, stock_counted_at: null }); await wacht(50); h.profiel.stock_count_started_at = new Date().toISOString(); await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); t.goed("hier ook weer bij 0", await totdat(async () => /^0 van/.test(await h.voortgang()), 3000), await h.voortgang());
    await h.rij(0); await h.toets("5"); await h.bewaar("first"); t.goed("gewoon opnieuw tellen", P[0].stock === 5 && /^1 van/.test(await h.voortgang()), `${P[0].stock} ${await h.voortgang()}`); await h.dicht();
  } },

  "tellen met twee telefoons": { doe: async (t) => {
    const h = await begin(t, { apparaat: "iphone" }), p = h.p, P = h.P, kijk = () => p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await kijk(); await wacht(400);
    const ander = new Date().toISOString(); await wacht(300); await h.rij(0); await h.toets("3"); await h.bewaar("first"); Object.assign(P[1], { stock: 6, stock_counted_at: ander }); // daar net iets eerder geteld dan hier
    await kijk(); t.goed("telling van de ander telt hier mee", await totdat(async () => /^2 van/.test(await h.voortgang()), 3000), await h.voortgang()); await h.dicht();
  } },
};
