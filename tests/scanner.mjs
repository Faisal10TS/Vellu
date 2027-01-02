// Barcodescanner: vaste scanner (die typt als een toetsenbord) en camera.
import { open, alsScanner, altScan, azertyScan, azertyTyp, enter, tik, totdat, typ, wacht, OLIE, ZEEP, SERUM, MONDWATER, KORT, GEDEELD, VREEMD, VREEMD2 } from "./lib.mjs";

const veldBarcode = (p) => p.evaluate(() => [...document.querySelectorAll("input[placeholder='typ de code']")].filter((x) => x.offsetParent).map((x) => x.value)[0]);
const lijst = (p) => p.$eval("[data-products-list]", (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
const scanKnopLijst = (p) => p.evaluate(() => { const b = document.querySelector("[data-products-search]").parentElement.parentElement.querySelector("[data-scan-open]"); b.scrollIntoView({ block: "center" }); b.click(); });
const verkopenBijAfspraak = async (p) => {
  const zoek = () => p.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => /Product verkopen (bij deze|— komt)/.test(x.title || "") && x.offsetParent); b?.click(); return !!b; });
  if (await zoek()) return true;
  await p.evaluate(() => [...document.querySelectorAll("*")].reverse().find((x) => x.children.length === 0 && /Testklant/.test(x.textContent))?.click()); await wacht(900);
  return zoek();
};
// Scanvenster open, met de cursor bewust buiten het invulveld.
const vensterZonderCursor = async (h) => { await h.zie("[data-kassa-products] [data-scan-open]"); await wacht(600); await cursorWeg(h.p); };
const cursorWeg = async (p) => { await p.click("[data-scanner-ready] svg"); await wacht(120); return p.evaluate(() => document.activeElement === document.body); };

// Cursor op de tegel van een product, zoals na een tik erop.
const opKnop = (p, naam) => p.evaluate((naam) => { const b = [...document.querySelectorAll("[data-kassa-products] button")].find((x) => x.textContent.includes(naam)); b.focus(); if (document.activeElement !== b) throw new Error("geen cursor op " + naam); }, naam);

// Elke plek waar je kunt scannen.
const PLEK = {
  kassa: { scherm: "kassa", open: (h) => h.zie("[data-kassa-products] [data-scan-open]"), ok: async (h) => (await h.inBon("Handzeep")) === 1 },
  productenlijst: { scherm: "lijst", open: (h) => scanKnopLijst(h.p), ok: async (h) => /Handzeep/.test(await lijst(h.p)) && !/Wimperserum/.test(await lijst(h.p)) },
  bewerken: { scherm: "lijst", vooraf: (h) => h.zie("button[aria-label='Bewerk product']"), open: (h) => h.zie("[data-products-list] [data-scan-open]"), ok: async (h) => (await veldBarcode(h.p)) === ZEEP },
  nieuw: {
    scherm: "lijst", vooraf: (h) => h.p.evaluate(() => [...document.querySelectorAll("button")].find((b) => /^Nieuw product$/.test(b.textContent.trim())).click()),
    open: (h) => h.p.evaluate(() => [...document.querySelectorAll("input[placeholder='typ de code']")].find((x) => x.offsetParent).parentElement.querySelector("[data-scan-open]").click()), ok: async (h) => (await veldBarcode(h.p)) === ZEEP,
  },
  afspraak: { scherm: "agenda", vooraf: (h) => verkopenBijAfspraak(h.p), open: (h) => h.zie("[data-scan-open]"), ok: (h) => h.p.evaluate(() => /Handzeep/.test(document.querySelector("[data-scanner-last]")?.innerText || "")) },
  tellen: { scherm: "tellen", vooraf: (h) => h.klik("[data-count-start]"), open: (h) => h.klik("[data-count-scan]"), ok: async (h) => (await h.kaart()) && /Handzeep/.test(await h.tekst()) },
};
const openPlek = async (t, plek, apparaat) => { const P = PLEK[plek], h = await open(t, { scherm: P.scherm, apparaat }); if (P.vooraf) { await P.vooraf(h); await wacht(700); } await P.open(h); return h; };

// Op een computer: scanner klaar, camera nooit vanzelf, en de scan komt aan.
const computer = (plekken) => async (t) => {
  for (const plek of plekken) {
    const h = await openPlek(t, plek, "aanraaklaptop"); await wacht(1200); let c = await h.camera();
    t.goed(`${plek}: scanner klaar, camera niet aangeraakt`, c.klaar && !c.beeld && c.gevraagd === 0, JSON.stringify(c));
    await h.scan(ZEEP, { na: 700 });
    t.goed(`${plek}: scan komt aan`, await totdat(() => PLEK[plek].ok(h))); c = await h.camera(); t.goed(`${plek}: camera nog steeds nooit aan`, c.gevraagd === 0);
    await h.dicht();
  }
};
const telefoon = (apparaat) => async (t) => {
  for (const plek of ["kassa", "productenlijst", "tellen"]) {
    // Meteen kijken: het nagemaakte camerabeeld wordt zo snel gelezen dat het
    // venster van de productenlijst daarna al weer dicht is.
    const h = await openPlek(t, plek, apparaat), beeld = await h.p.waitForSelector("video", { timeout: 10000 }).then(() => true, () => false), c = await h.camera();
    t.goed(`${plek}: meteen de camera`, beeld && !c.klaar, JSON.stringify(c)); await wacht(1500); t.goed(`${plek}: camera één keer gevraagd`, (await h.camera()).gevraagd === 1);
    if (plek === "productenlijst") t.goed("productenlijst: gelezen product in beeld", await totdat(async () => /Nagelriemolie/.test(await lijst(h.p)) && !/Wimperserum/.test(await lijst(h.p))));
    await h.dicht();
  }
};

const ctrl = async (p, k) => { await p.keyboard.down("Control"); await p.keyboard.press(k); await p.keyboard.up("Control"); };
// Op AZERTY geeft de toets van de M een komma; ook met Ctrl erbij.
const ctrlAzerty = async (p, k) => { const c = await p.createCDPSession(), o = { key: k === "m" ? "," : k, code: "Key" + k.toUpperCase(), modifiers: 2 }; await c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...o }); await c.send("Input.dispatchKeyEvent", { type: "keyUp", ...o }); await c.detach(); };
const TOETSENBORD = {
  gewoon: { typ, ctrl },
  belgisch: { typ: (p, s, tempo = 9) => azertyTyp(p, s, { land: "be", tempo }), ctrl: ctrlAzerty },
  frans: { typ: (p, s, tempo = 9) => azertyTyp(p, s, { land: "fr", tempo }), ctrl: ctrlAzerty },
};
// Manieren waarop een scanner de code kan versturen. Elke manier moet precies
// één stuk Handzeep op de bon zetten.
const MANIER = {
  "gewoon met Enter": async (p, { typ }) => { await typ(p, ZEEP); await enter(p); },
  "met Tab": async (p, { typ }) => { await typ(p, ZEEP); await p.keyboard.press("Tab"); },
  "zonder Enter": (p, { typ }) => typ(p, ZEEP),
  "Enter ervoor en erna": async (p, { typ }) => { await enter(p); await typ(p, ZEEP); await enter(p); },
  "STX en ETX eromheen": async (p, { typ, ctrl }) => { await ctrl(p, "b"); await typ(p, ZEEP); await ctrl(p, "c"); await enter(p); },
  "einde als Ctrl+J": async (p, { typ, ctrl }) => { await typ(p, ZEEP); await ctrl(p, "j"); },
  "einde als Ctrl+M": async (p, { typ, ctrl }) => { await typ(p, ZEEP); await ctrl(p, "m"); },
  "einde als Ctrl+M en Ctrl+J": async (p, { typ, ctrl }) => { await typ(p, ZEEP); await ctrl(p, "m"); await ctrl(p, "j"); },
  "Enter en dan Ctrl+J": async (p, { typ, ctrl }) => { await typ(p, ZEEP); await enter(p); await ctrl(p, "j"); },
  "soortcode ervoor (]E0)": async (p, { typ }) => { await typ(p, "]E0" + ZEEP); await enter(p); },
  "letter ervoor (F)": async (p, { typ }) => { await typ(p, "F" + ZEEP); await enter(p); },
  "nul ervoor": async (p, { typ }) => { await typ(p, "0" + ZEEP); await enter(p); },
  "laatste cijfer weggelaten": async (p, { typ }) => { await typ(p, ZEEP.slice(0, -1)); await enter(p); },
  "traag": async (p, { typ }) => { await typ(p, ZEEP, 70); await enter(p); },
  "haperend": async (p, { typ }) => { await typ(p, ZEEP.slice(0, 5)); await tik(110); await typ(p, ZEEP.slice(5)); await enter(p); },
  "Alt-stand": (p) => altScan(p, ZEEP),
};
// Eén keer openen en na elke manier de bon weer leegmaken kan niet zonder extra
// klikken; tellen of er precies één bij kwam zegt hetzelfde.
const manieren = (waar, toetsenbord) => async (t) => {
  const h = await open(t, { scherm: "kassa" }); if (waar === "venster") await vensterZonderCursor(h);
  let was = 0;
  for (const [naam, doe] of Object.entries(MANIER)) {
    if (waar === "venster") await cursorWeg(h.p); else await h.p.focus("[data-kassa-search]");
    await alsScanner(() => doe(h.p, TOETSENBORD[toetsenbord])); await totdat(async () => (await h.inBon("Handzeep")) > was, 4000); await wacht(700); // en kijken of er niet nog een bij komt
    const nu = await h.inBon("Handzeep"); t.goed(`${naam}: precies één erbij`, nu === was + 1, `${was} -> ${nu} ${await h.melding()}`); was = nu;
    if (waar === "zoekveld") { const over = await h.p.$eval("[data-kassa-search]", (e) => e.value); t.goed(`${naam}: zoekveld weer leeg`, over === "", over); }
    await wacht(500); // los van de volgende scan
  }
  await h.dicht();
};

export const delen = {
  "scanner op de computer: kassa, lijst, bewerken": { doe: computer(["kassa", "productenlijst", "bewerken"]) },
  "scanner op de computer: nieuw, afspraak, tellen": { doe: computer(["nieuw", "afspraak", "tellen"]) },
  "scannen op een Android-telefoon": { doe: telefoon("android") },
  "scannen op een iPad": { doe: telefoon("ipad") },
  "manieren van versturen: scanvenster": { doe: manieren("venster", "gewoon") },
  "manieren van versturen: zoekveld Kassa": { doe: manieren("zoekveld", "gewoon") },
  "Belgisch toetsenbord: scanvenster": { doe: manieren("venster", "belgisch") },
  "Frans toetsenbord: zoekveld Kassa": { doe: manieren("zoekveld", "frans") },

  "Belgisch toetsenbord: alle plekken": { doe: async (t) => {
    for (const plek of ["productenlijst", "bewerken", "nieuw", "afspraak", "tellen"]) { const h = await openPlek(t, plek, "laptop"); await azertyScan(h.p, ZEEP); t.goed(`${plek}: scan komt aan`, await totdat(() => PLEK[plek].ok(h))); await h.dicht(); }
  } },
  "Belgisch toetsenbord: rechtstreeks in het barcodeveld": { doe: async (t) => {
    const h = await open(t, { scherm: "lijst" }), p = h.p, veld = () => p.evaluate(() => [...document.querySelectorAll("input[placeholder='typ de code']")].find((x) => x.offsetParent).focus());
    await h.zie("button[aria-label='Bewerk product']"); await wacht(500); const was = await veldBarcode(p); t.goed("er stond al een barcode", /^\d{13}$/.test(was), was);
    await veld(); await azertyScan(p, ZEEP); t.goed("de scan vervangt de oude code, in cijfers", (await veldBarcode(p)) === ZEEP, await veldBarcode(p));
    await veld(); await h.scan(SERUM); t.goed("ook met een gewoon toetsenbord", (await veldBarcode(p)) === SERUM, await veldBarcode(p)); await veld(); await azertyScan(p, ZEEP, { land: "fr", enter: false }); t.goed("ook zonder Enter", (await veldBarcode(p)) === ZEEP, await veldBarcode(p));
    await p.evaluate(() => [...document.querySelectorAll("button")].filter((b) => /^(Opslaan|Bewaar|Wijzigingen opslaan)/i.test(b.textContent.trim()) && b.offsetParent && b.closest("[data-products-list]")).map((b) => b.click())); await wacht(1500); t.goed("opgeslagen in cijfers", h.P.filter((x) => x.barcode === ZEEP).length === 2, h.P.slice(0, 8).map((x) => x.barcode).join()); await h.dicht();
  } },
  "barcodeveld en zoekveld met een productformulier open": { doe: async (t) => {
    const h = await open(t, { scherm: "lijst" }), p = h.p, veld = () => p.evaluate(() => [...document.querySelectorAll("input[placeholder='typ de code']")].find((x) => x.offsetParent).focus()), actief = () => p.evaluate(() => document.activeElement?.dataset.productBarcode || "");
    await PLEK.nieuw.vooraf(h); await wacht(600); await h.scan(ZEEP); t.goed("Nieuw product openen en meteen scannen", (await veldBarcode(p)) === ZEEP, await veldBarcode(p)); await h.los(); await azertyScan(p, OLIE); t.goed("nog een keer, Belgisch", (await veldBarcode(p)) === OLIE, await veldBarcode(p));
    await veld(); await h.scan(ZEEP); t.goed("nieuw product: scan in het veld", (await veldBarcode(p)) === ZEEP, await veldBarcode(p)); await veld(); await azertyScan(p, SERUM); t.goed("nieuw product: Belgische scan vervangt", (await veldBarcode(p)) === SERUM, await veldBarcode(p));
    await veld(); await p.evaluate(() => document.activeElement.select()); await p.keyboard.type("RX" + ZEEP, { delay: 100 }); await wacht(600); t.goed("met de hand RX + code: RX blijft staan", (await veldBarcode(p)) === "RX" + ZEEP, await veldBarcode(p)); t.goed("Tab gaat gewoon naar het volgende veld", (await actief()) === "new"); await p.keyboard.type("5", { delay: 100 }); await p.keyboard.press("Tab"); await wacht(150); t.goed("Tab werkt", (await actief()) === "");
    for (const [een, twee] of [["V", "B-7310"], ["VB", "-7310"], ["RX8748", "18012315"], ["F", ZEEP]]) { await veld(); await p.evaluate(() => document.activeElement.select()); await alsScanner(async () => { await typ(p, een); await tik(80); await typ(p, twee); await enter(p); }); await wacht(500); t.goed(`scan hapert na ${een}: niets kwijt`, (await veldBarcode(p)) === een + twee, await veldBarcode(p)); }
    for (const [naam, scan] of [["gewoon", (c) => h.scan(c)], ["Belgisch", (c) => azertyScan(p, c)]]) { await p.click("[data-products-search]", { clickCount: 3 }); await scan(ZEEP); t.goed(`zoeken met het formulier open, ${naam}`, /Handzeep/.test(await lijst(p)) && !/Vitamine B/.test(await lijst(p)), (await lijst(p)).slice(0, 200)); await p.click("[data-products-clear]"); await wacht(200); }
    await h.los(); await h.scan(ZEEP); t.goed("cursor nergens: naar het nieuwe product, de lijst blijft staan", (await veldBarcode(p)) === ZEEP && /Vitamine B/.test(await lijst(p)));
    // Bij een bestaand product niet: een losse scan mag die barcode niet ongemerkt veranderen.
    const b = await open(t, { scherm: "lijst" }); await b.zie("button[aria-label='Bewerk product']"); await wacht(500); await b.los(); await b.scan(ZEEP); t.goed("bewerken met de cursor nergens: barcode blijft", (await veldBarcode(b.p)) === OLIE, await veldBarcode(b.p)); await b.dicht(); await h.dicht();
  } },
  "Belgisch en Frans toetsenbord: eigen codes en gewoon typen": { doe: async (t) => {
    const h = await open(t, { scherm: "kassa" }), p = h.p, zoek = () => p.$eval("[data-kassa-search]", (e) => e.value), n = (i) => h.inBon("Product " + i), leeg = async () => /Product 1[0-3]/.test(await h.bon());
    await h.los(); await azertyScan(p, "RQ5518"); t.goed("RQ5518 is niet RA5518", (await n(12)) === 1 && (await n(13)) === 0, await h.bon()); await azertyScan(p, "VB-7310"); t.goed("VB-7310 met een Amerikaanse scanner", (await n(10)) === 1 && (await n(11)) === 0, await h.bon());
    await azertyScan(p, "VB-7310", { land: "fr", scanner: "fr" }); t.goed("VB-7310 met een Franse scanner is niet VB67310", (await n(10)) === 2 && (await n(11)) === 0, await h.bon()); await azertyScan(p, ZEEP, { land: "fr", scanner: "fr" }); t.goed("goed ingestelde Franse scanner", (await h.inBon("Handzeep")) === 1);
    await azertyScan(p, "VB-731"); await azertyScan(p, "SKU 01"); await azertyScan(p, "SKU_10234"); t.goed("codes met weinig cijfers, een spatie of een liggend streepje", (await n(14)) === 1 && (await n(15)) === 1 && (await n(16)) === 1, await h.bon());
    // Cursor nog op de knop van een product: de Enter van de scanner mag die niet indrukken.
    await opKnop(p, "Lippotlood"); await azertyScan(p, "VB-731"); t.goed("cursor op een productknop", (await n(14)) === 2 && !/Lippotlood/.test(await h.bon()), await h.bon());
    await opKnop(p, "Lippotlood"); await azertyScan(p, "SKU 01"); t.goed("spatie in de code drukt niet op die knop", (await n(15)) === 2 && !/Lippotlood/.test(await h.bon()), await h.bon());
    const schakel = () => p.$eval("[data-kassa-cart] [role=switch]", (e) => e.getAttribute("aria-checked")), stand = await schakel(); await p.$eval("[data-kassa-cart] [role=switch]", (e) => e.focus()); await azertyScan(p, "SKU 01"); t.goed("en niet op een schakelaar", (await n(15)) === 3 && !!stand && (await schakel()) === stand, `${stand} ${await schakel()}`);
    await azertyScan(p, KORT); t.goed("korte eigen code", (await h.inBon("Vitamine B")) === 1); await azertyScan(p, VREEMD2); t.goed("onbekende code gemeld in cijfers", (await h.melding()).includes("Onbekende barcode: " + VREEMD2), await h.melding()); t.goed("er kwam niets verkeerds bij", await leeg());
    const bon = await h.bon(); await p.click("[data-kassa-search]"); await azertyTyp(p, "crème à l'été", { scanner: "fr", tempo: 90 }); await wacht(500); t.goed("gewoon typen met accenten blijft staan", (await zoek()) === "crème à l'été", await zoek());
    await p.$eval("[data-kassa-search]", (e) => e.select()); await azertyTyp(p, "éàç", { scanner: "fr", tempo: 90 }); await enter(p); await wacht(500); t.goed("éàç en Enter voegt niets toe", (await h.bon()) === bon);
    // Trage scanner met een korte code in het invulveld van het scanvenster.
    await h.zie("[data-kassa-products] [data-scan-open]"); await wacht(600); await p.click("[data-scan-manual]"); await azertyScan(p, KORT, { tempo: 90 }); t.goed("korte code traag in het invulveld", (await h.inBon("Vitamine B")) === 2, await h.melding()); await h.dicht();
  } },
  "Frans toetsenbord: leeg getalveld blijft leeg": { doe: async (t) => {
    const h = await open(t, { scherm: "kassa" }), p = h.p; await h.los(); await h.scan(ZEEP); await p.evaluate(() => [...document.querySelectorAll("[data-kassa-cart] button")].find((b) => /^Contant/i.test(b.textContent.trim()))?.click()); await wacht(600);
    const veld = await p.$("[data-kassa-cash-in]"); t.goed("veld Contant ontvangen gevonden", !!veld); if (!veld) return; await veld.click(); await azertyScan(p, ZEEP, { land: "fr" });
    t.goed("scan telt", (await h.inBon("Handzeep")) === 2, await h.bon()); const v = await veld.evaluate((e) => ({ waarde: e.value, rommel: e.validity.badInput })); t.goed("veld echt leeg", v.waarde === "" && !v.rommel, JSON.stringify(v)); await h.dicht();
  } },

  "scannen in de Kassa": { doe: async (t) => {
    const h = await open(t, { scherm: "kassa" }), p = h.p, serum = () => h.inBon("Wimperserum"), zeep = () => h.inBon("Handzeep");
    await p.focus("[data-kassa-search]"); await h.scan(ZEEP); t.goed("cursor in het zoekveld", (await zeep()) === 1); t.goed("zoekveld weer leeg", (await p.$eval("[data-kassa-search]", (e) => e.value)) === "");
    await h.los(); await h.scan(ZEEP); t.goed("cursor nergens: 2 stuks", (await zeep()) === 2);
    await opKnop(p, "Lippotlood"); await h.scan(SERUM);
    t.goed("cursor op een knop: Enter drukt die knop niet in", (await serum()) === 1 && !/Lippotlood/.test(await h.bon()), await h.bon());
    await h.scan(SERUM.slice(1)); t.goed("zonder de nul ervoor", (await serum()) === 2); await h.scan("0" + MONDWATER); t.goed("nul kwijt in de productenlijst", (await h.inBon("Mondspray groot")) === 1, await h.bon());
    await h.scan(ZEEP, { enter: false }); t.goed("scanner zonder Enter", (await zeep()) === 3); await h.scan(VREEMD2); t.goed("onbekende code gemeld", (await h.melding()).includes("Onbekende barcode: " + VREEMD2), await h.melding());
    await h.scan(GEDEELD); const n = await p.evaluate(() => (document.querySelector("[data-kassa-products]").innerText.match(/Product (2\d|3[01])\b/g) || []).length);
    t.goed("gedeelde barcode: 12 tonen, niets toegevoegd", n === 12 && !/Product 2\d/.test(await h.bon()), `${n} ${await h.bon()}`); await h.dicht();
  } },

  "andere velden in de Kassa": { doe: async (t) => {
    const h = await open(t, { scherm: "kassa" }), p = h.p; await h.scan(ZEEP);
    await p.evaluate(() => [...document.querySelectorAll("[data-kassa-cart] button")].find((x) => /kadobon|cadeau/i.test(x.textContent) && /inwissel|code|gebruik/i.test(x.textContent))?.click()); await wacht(300);
    const veld = (await p.evaluateHandle(() => [...document.querySelectorAll("[data-kassa-cart] input")].find((x) => x === document.activeElement || /KB/i.test(x.placeholder)))).asElement(), waarde = () => veld.evaluate((e) => e.value);
    t.goed("kadobonveld gevonden", !!veld); if (!veld) return;
    await veld.click(); await typ(p, "KB-7Q2X9A"); await wacht(300); t.goed("kadoboncode blijft in het veld", (await waarde()) === "KB-7Q2X9A", await waarde());
    await veld.evaluate((e) => e.select()); await p.keyboard.press("Backspace"); await p.keyboard.type("Jan", { delay: 130 }); await h.scan(SERUM);
    t.goed("product gescand met de cursor daar: toegevoegd, veld hersteld", (await h.inBon("Wimperserum")) === 1 && (await waarde()) === "JAN", `${await h.bon()} / ${await waarde()}`);
    await p.click("[data-kassa-search]"); await p.keyboard.type("Product 11", { delay: 90 }); await wacht(300); t.goed("gewoon typen blijft zoeken", (await p.$eval("[data-kassa-search]", (e) => e.value)) === "Product 11");
    await p.$eval("[data-kassa-search]", (e) => e.select()); await p.keyboard.type(ZEEP, { delay: 130 }); await enter(p); await wacht(400); t.goed("code met de hand getypt en Enter", (await h.inBon("Handzeep")) === 2, await h.bon()); await h.dicht();
  } },

  "camera op de computer": { doe: async (t) => {
    const h = await open(t, { scherm: "kassa" }), p = h.p; await h.zie("[data-kassa-products] [data-scan-open]"); await wacht(500);
    await h.scan(ZEEP); t.goed("scan in het venster komt aan", (await h.inBon("Handzeep")) === 1 && /Handzeep/.test(await p.$eval("[data-scanner-ready]", (e) => e.innerText))); t.goed("invulveld leeg", (await p.$eval("[data-scan-manual]", (e) => e.value)) === "");
    await p.click("[data-scanner-camera]"); const olie = () => h.inBon("Nagelriemolie perzik 15 ml"), op = Date.now(); while (Date.now() - op < 12000 && !(await olie())) await wacht(200);
    t.goed("camera kiezen en een echte barcode lezen", (await olie()) === 1, await h.bon()); await wacht(2600); t.goed("product blijft liggen: telt één keer", (await olie()) === 1, await h.bon());
    await p.click("[data-camera-scanner]"); await wacht(500); let c = await h.camera(); t.goed("terug naar de scanner, camera uit", c.klaar && !c.beeld && c.aan === 0, JSON.stringify(c));
    await p.click("[data-scanner-camera]"); await wacht(1200); await p.evaluate(() => [...document.querySelectorAll("button")].filter((b) => b.textContent === "×").pop().click()); await wacht(500); t.goed("venster sluiten zet de camera uit", (await h.camera()).aan === 0);
    await h.zie("[data-kassa-products] [data-scan-open]"); await wacht(900); c = await h.camera(); t.goed("weer openen: scanner, niet de camera", c.klaar && !c.beeld && c.aan === 0, JSON.stringify(c)); await h.dicht();
  } },

  "camera op de telefoon": { doe: async (t) => {
    const h = await open(t, { scherm: "kassa", apparaat: "iphone" }); await h.klik("[data-kassa-products] [data-scan-open]"); await wacht(700); const c = await h.camera(); t.goed("meteen de camera", c.beeld && !c.klaar, JSON.stringify(c));
    const op = Date.now(); while (Date.now() - op < 15000 && !(await h.inBon("Nagelriemolie perzik 15 ml"))) await wacht(200); t.goed("leest een echte barcode", (await h.inBon("Nagelriemolie perzik 15 ml")) === 1, await h.bon()); await h.dicht();
  } },

  "draadloze scanner aan telefoon en tablet": { doe: async (t) => {
    for (const apparaat of ["ipad", "android"]) {
      const h = await open(t, { scherm: "kassa", apparaat }); await h.los(); await h.scan(ZEEP, { na: 900 }); t.goed(`${apparaat}: Kassa`, (await h.inBon("Handzeep")) === 1); t.goed(`${apparaat}: camera niet geopend`, (await h.camera()).gevraagd === 0); await h.dicht();
      const k = await open(t, { scherm: "tellen", apparaat }); await k.klik("[data-count-start]"); await wacht(500); await k.scan(ZEEP, { na: 800 }); t.goed(`${apparaat}: tellen`, (await k.kaart()) && /Handzeep/.test(await k.tekst())); await k.dicht();
    }
  } },

  "trage en haperende scanner": { doe: async (t) => {
    const hapert = async (h, na, pauze) => { await alsScanner(async () => { await typ(h.p, ZEEP.slice(0, na)); await tik(pauze); await typ(h.p, ZEEP.slice(na)); await enter(h.p); }); await wacht(600); };
    const h = await open(t, { scherm: "kassa" }), p = h.p, n = () => h.inBon("Handzeep");
    await h.los(); await h.scan(ZEEP, { tempo: 80, na: 600 }); t.goed("traag, cursor nergens", (await n()) === 1); await hapert(h, 7, 140); t.goed("hapering, cursor nergens", (await n()) === 2);
    await p.click("[data-kassa-search]"); await hapert(h, 5, 120); t.goed("hapering in het zoekveld", (await n()) === 3 && (await p.$eval("[data-kassa-search]", (e) => e.value)) === ""); await h.scan(ZEEP, { tempo: 60, na: 600 }); t.goed("traag in het zoekveld: één erbij", (await n()) === 4);
    await h.scan("061234567", { tempo: 90, na: 600 }); t.goed("gewoon een nummer typen telt niets op", (await n()) === 4);
    await vensterZonderCursor(h); await h.scan(ZEEP, { tempo: 70, enter: false, na: 700 }); t.goed("venster: traag zonder Enter", (await n()) === 5); await cursorWeg(p); await hapert(h, 2, 90); t.goed("venster: hapering vooraan", (await n()) === 6 && !/Onbekende/.test(await h.melding()), await h.melding());
    await cursorWeg(p); await h.scan(KORT, { tempo: 90, na: 600 }); t.goed("venster: korte eigen code", (await h.inBon("Vitamine B")) === 1); await h.dicht();
  } },

  "zoeken in de productenlijst": { doe: async (t) => {
    const h = await open(t, { scherm: "lijst" }), p = h.p, L = () => lijst(p), zoek = "[data-products-search]"; await p.click(zoek);
    await h.scan(ZEEP); t.goed("scan met de cursor in het zoekveld", /Handzeep/.test(await L()) && !/Wimper/.test(await L())); await h.scan(SERUM); t.goed("tweede scan vervangt de eerste", /Wimper/.test(await L()) && !/Handzeep/.test(await L()));
    await h.los(); await h.scan(ZEEP); t.goed("scan met de cursor nergens", /Handzeep/.test(await L())); await h.scan(VREEMD2); t.goed("onbekend: lijst blijft staan", /Handzeep/.test(await L())); await p.click(zoek); await h.scan(VREEMD2); t.goed("onbekend gemeld", /Onbekende barcode/.test(await h.melding()));
    await p.click("[data-products-clear]"); await wacht(300); t.goed("kruisje toont weer alles", /Wimper/.test(await L()) && /Vitamine/.test(await L()));
    await scanKnopLijst(p); await wacht(500); await h.scan(VREEMD2); t.goed("onbekend: venster blijft open", /Onbekende/.test(await p.$eval("[data-scanner-ready]", (e) => e.innerText))); await h.scan(ZEEP); t.goed("scan: venster dicht, product in beeld", !(await p.$("[data-scanner-ready]")) && /Handzeep/.test(await L()));
    await h.scan(GEDEELD); const n = await p.evaluate(() => (document.querySelector("[data-products-list]").innerText.match(/Product (2\d|3[01])\b/g) || []).length); t.goed("gedeelde barcode: alle 12", n === 12, String(n));
    await p.click(zoek, { clickCount: 3 }); await p.keyboard.type("mondspray", { delay: 80 }); await wacht(300); t.goed("gewoon typen zoekt op naam", /klein/.test(await L()) && /groot/.test(await L()) && !/Wimper/.test(await L())); await h.dicht();
  } },

  "barcode in het productformulier": { doe: async (t) => {
    const h = await open(t, { scherm: "lijst" }), p = h.p; await h.zie("button[aria-label='Bewerk product']"); await wacht(500); await h.zie("[data-products-list] [data-scan-open]"); await wacht(400);
    await h.scan(ZEEP); t.goed("veld gevuld en venster dicht", (await veldBarcode(p)) === ZEEP && !(await p.$("[data-scanner-ready]")), await veldBarcode(p));
    await p.evaluate(() => { const i = [...document.querySelectorAll("input[placeholder='typ de code']")].find((x) => x.offsetParent); i.focus(); i.select(); }); await h.scan(VREEMD); t.goed("rechtstreeks in het veld scannen", (await veldBarcode(p)) === VREEMD, await veldBarcode(p)); await h.dicht();
  } },

  "hulp als er niets binnenkomt": { doe: async (t) => {
    const h = await open(t, { scherm: "lijst" }), p = h.p; await scanKnopLijst(p); await wacht(5000); t.goed("na 5 seconden nog geen hulp", !(await p.$("[data-scanner-help]"))); await wacht(6200); t.goed("na 10 seconden wel", !!(await p.$("[data-scanner-help]")));
    await h.scan(VREEMD2); t.goed("hulp weg zodra er iets binnenkomt", !(await p.$("[data-scanner-help]")) && !!(await p.$("[data-scanner-last]"))); await h.dicht();
  } },
};
