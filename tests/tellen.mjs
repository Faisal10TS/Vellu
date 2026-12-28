// Voorraad tellen.
import { open, altScan, azertyScan, azertyTyp, wacht, ZEEP, SERUM, OLIE, KORT, DUBBEL, VREEMD, VREEMD2 } from "./lib.mjs";

const begin = async (t, o = {}) => { const h = await open(t, { scherm: "tellen", ...o }); await h.p.click("[data-count-start]"); await wacht(500); return h; };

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
};
