// Kassa: betaalwijze en factuur, zoals het team hem ziet op een saloncomputer
// die op slot staat (daar zijn Facturen en Overzicht dicht).
import { createHash } from "node:crypto";
import { afspraak, open, totdat, wacht } from "./lib.mjs";

const tekst = (p, w) => p.$eval(w, (e) => e.innerText.replace(/\s+/g, " "));
const MANDJE = "[data-kassa-cart]";

const verkoop = (apparaat) => async (t) => {
  const h = await open(t, { scherm: "dashboard", apparaat, vooraf: (S) => {
    S.rpc = { next_receipt_number: 7, next_invoice_number: 31 }; S.rijen = { ...S.rijen, appointments: [] }; S.antwoord = { "send-emails": { success: true } };
    S.team = [1, 2, 3].map((n) => ({ id: "m" + n, name: "Stylist " + n, role: "", email: "", owner_id: S.uid, active: true, position: n, staff_services: [], staff_service_prices: [] }));
  } }), p = h.p, rij = () => h.S.rijen.appointments.at(-1) || {};
  if (apparaat === "laptop") await p.setViewport({ width: 1366, height: 680 });
  await p.evaluate((k, v) => localStorage.setItem(k, v), "vellu_salon_pc_" + h.S.uid, JSON.stringify({ salt: "a1", hash: createHash("sha256").update("a1:2468").digest("hex"), since: new Date().toISOString() }));
  await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForSelector("[data-tour=nav-kassa], [data-tour=nav-more]", { timeout: 40000 }); await wacht(900); await h.nav("kassa"); await p.waitForSelector("[data-kassa-products]");
  const pak = async (naam) => { await p.evaluate((n) => [...document.querySelectorAll("[data-kassa-products] button")].find((b) => b.textContent.includes(n)).click(), naam); await wacht(300); }, naar = async (w) => { await p.$eval(w, (e) => e.scrollIntoView({ block: "center" })); await wacht(250); }, druk = async (w) => { await naar(w); await p.click(w); await wacht(400); };
  const afrekenen = async () => { await druk("[data-kassa-checkout]"); await totdat(() => p.$("[data-sale-invoice]"), 8000); await wacht(400); };

  await pak("Handzeep"); await naar("[data-kassa-pay=pin]"); t.goed("vraag en e-mailveld staan er meteen", /Hoe betaalt de klant\?/i.test(await tekst(p, MANDJE)) && !!(await p.$("[data-kassa-email]")));
  t.goed("op de knop staat hoe er betaald wordt", /Afrekenen · Pin · \$37,50/i.test(await tekst(p, "[data-kassa-checkout]")), await tekst(p, "[data-kassa-checkout]")); await h.plaat("kiezen");
  if (apparaat === "laptop") { const r = await p.$eval("[data-kassa-checkout]", (e) => e.getBoundingClientRect().bottom); t.goed("knop past op een kleine laptop", r <= 680, r); }
  await druk("[data-kassa-pay=cash]"); t.goed("contant gekozen", /Afrekenen · Contant/i.test(await tekst(p, "[data-kassa-checkout]")) && (await p.$eval("[data-kassa-pay=cash]", (e) => e.getAttribute("aria-pressed"))) === "true"); await druk("[data-kassa-pay=pin]");

  // Vergeten te kiezen: daarna alsnog goed te zetten, zonder pincode.
  await afrekenen(); t.goed("geboekt als pin", rij().payment_method === "pin" && /Betaald · Pin/.test(await tekst(p, MANDJE)), JSON.stringify(rij().payment_method)); await naar("[data-sale-pay-change]"); await h.plaat("klaar");
  await druk("[data-sale-pay-change]"); t.goed("venster zonder pincode", !!(await p.$("[data-pay-method-modal]")) && !(await p.$("[data-pin-input]"))); await p.click("[data-pay-method-opt=cash]"); await wacht(200); await p.click("[data-pay-method-save]"); await wacht(700);
  t.goed("nu contant, ook op het scherm", rij().payment_method === "cash" && /Betaald · Contant/.test(await tekst(p, MANDJE)), rij().payment_method);

  await druk("[data-sale-pay-change]"); await p.click("[data-pay-method-opt=transfer]"); await wacht(200); await p.click("[data-pay-method-save]"); await wacht(700); t.goed("overschrijving staat er ook zo", rij().payment_method === "transfer" && /Betaald · Overschrijving/.test(await tekst(p, MANDJE)), await tekst(p, MANDJE));

  // Factuur na het afrekenen: adres bij de verkoop, en dan pas de mail.
  const uit = () => p.$eval("[data-sale-invoice]", (e) => e.disabled); t.goed("zonder adres kan het niet", await uit()); await naar("[data-sale-invoice-mail]"); await p.type("[data-sale-invoice-mail]", "klant"); t.goed("half adres ook niet", await uit()); await p.type("[data-sale-invoice-mail]", "@example.test8712345"); t.goed("gescande cijfers erachter ook niet", await uit()); for (let i = 0; i < 7; i++) await p.keyboard.press("Backspace");
  await naar("[data-sale-invoice]"); await p.$eval("[data-sale-invoice]", (e) => { e.click(); e.click(); }); // dubbelklik
  await totdat(() => rij().invoice_sent === true, 6000); const mail = (h.S.functies || []).filter((x) => x.naam === "send-emails" && x.wat.type === "invoice");
  t.goed("adres bij de verkoop en factuur gemaild", rij().client_email === "klant@example.test" && rij().invoice_sent === true && mail.length === 1 && JSON.stringify(mail[0].wat).includes("klant@example.test"), JSON.stringify([rij().client_email, rij().invoice_sent, mail.length]));
  t.goed("dubbelklik: één factuurnummer, geen foutmelding", h.S.vragen.filter((x) => x.naam === "next_invoice_number").length === 1 && !/mislukt/.test(await h.melding()), await h.melding());
  await wacht(500); t.goed("scherm zegt waarheen, en opnieuw kan", /Factuur gemaild naar klant@example\.test/.test(await tekst(p, MANDJE)) && /opnieuw/i.test(await tekst(p, "[data-sale-invoice]"))); await naar("[data-sale-invoice]"); await h.plaat("gemaild");
  // Tikfout in het adres: nog te verbeteren, met hetzelfde factuurnummer.
  const nr = rij().invoice_number; await druk("[data-sale-invoice-other]"); await p.click("[data-sale-invoice-mail]", { clickCount: 3 }); await p.type("[data-sale-invoice-mail]", "beter@example.test"); await druk("[data-sale-invoice]"); await totdat(() => rij().client_email === "beter@example.test", 5000); await wacht(900);
  const laatste = h.S.functies.filter((x) => x.naam === "send-emails").at(-1).wat; t.goed("ander adres, zelfde nummer", JSON.stringify(laatste).includes("beter@example.test") && rij().invoice_number === nr && /beter@example\.test/.test(await tekst(p, MANDJE)), JSON.stringify([nr, rij().invoice_number]));
  // De mail naar een nieuw adres mislukt: dan staat er niet dat hij gemaild is.
  h.S.antwoord["send-emails"] = () => [500, { error: "storing" }]; await druk("[data-sale-invoice-other]"); await p.click("[data-sale-invoice-mail]", { clickCount: 3 }); await p.type("[data-sale-invoice-mail]", "derde@example.test"); t.goed("zegt dat de verkoop bij dat adres komt", /bij dit adres te staan/.test(await tekst(p, MANDJE))); await druk("[data-sale-invoice]"); await wacht(1200);
  t.goed("mail mislukt: niet als gemaild getoond", rij().client_email === "derde@example.test" && rij().invoice_sent === false && !/Factuur gemaild/.test(await tekst(p, MANDJE)) && /^Factuur mailen$/i.test(await tekst(p, "[data-sale-invoice]")), `${rij().invoice_sent} ${await tekst(p, "[data-sale-invoice]")}`);
  h.S.antwoord["send-emails"] = { success: true }; await druk("[data-sale-invoice]"); await totdat(() => rij().invoice_sent === true, 5000); await wacht(600); t.goed("daarna wel", rij().invoice_number === nr && /Factuur gemaild naar derde@example\.test/.test(await tekst(p, MANDJE)), String(rij().invoice_number));
  await p.evaluate(() => [...document.querySelectorAll("button")].find((b) => /Volgende klant/i.test(b.textContent)).click()); await wacht(400);

  // Adres vooraf: de factuur gaat direct mee. De volgende klant begint schoon.
  await pak("Handzeep"); t.goed("veld weer leeg, pin weer voor", (await p.$eval("[data-kassa-email]", (e) => e.value)) === "" && /· Pin ·/i.test(await tekst(p, "[data-kassa-checkout]"))); await naar("[data-kassa-email]"); await p.type("[data-kassa-email]", "Tweede@Example.test"); await afrekenen();
  await totdat(() => rij().invoice_sent === true, 6000); t.goed("factuur direct mee", h.S.rijen.appointments.length === 2 && rij().client_email === "tweede@example.test" && rij().invoice_sent === true, JSON.stringify([h.S.rijen.appointments.length, rij().client_email])); t.goed("niets steekt uit", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await h.dicht();
};

// Salon met twee factuurprofielen, en een betaalverzoek dat intussen betaald is.
const profielen = async (t) => {
  const h = await open(t, { scherm: "kassa", vooraf: (S) => {
    S.rpc = { next_receipt_number: 7, next_invoice_number: 31 }; S.antwoord = { "send-emails": { success: true } };
    S.rijen = { ...S.rijen, appointments: [{ id: "oud1", owner_id: S.uid, client_name: "Anna Voorbeeld", client_email: "klant@example.test", client_phone: "", service_name: "Manicure", service_price: 40, service_duration: 60, date: "2026-10-05", time: "10:00", status: "completed", payment_method: "pin", products: [], created_at: "2026-10-01T10:00:00Z" }] };
    S.profiel.invoice_profiles = [{ id: "pr2", label: "Tweede profiel", invoice_prefix: "TW", next_invoice_number: 5 }];
  } }), p = h.p, rij = () => h.S.rijen.appointments.at(-1) || {}, mails = () => (h.S.functies || []).filter((x) => x.naam === "send-emails" && x.wat.type === "invoice").map((x) => x.wat.booking);
  const knop = async (re) => { await p.evaluate((b) => [...document.querySelectorAll("button")].filter((x) => x.offsetParent && !x.disabled && new RegExp(b, "i").test(x.textContent.trim())).pop().click(), re); await wacht(500); }, pak = () => knop("^Handzeep");
  await pak(); await p.click("[data-kassa-checkout]"); await totdat(() => p.$("[data-sale-invoice]"), 8000); await wacht(400); await knop("^Details of verwijderen");
  const velden = await p.$$("[data-sale-invoice-mail]"); await velden.at(-1).type("klant@example.test"); await p.$$eval("[data-sale-invoice]", (l) => l.at(-1).click()); await wacht(900);
  t.goed("vraag naar het profiel ligt bovenop de details", await p.evaluate(() => { const v = document.querySelector("[data-invoice-picker]"); return !!v && v.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2)); })); await h.plaat("profiel"); await knop("Tweede profiel"); await totdat(() => rij().invoice_sent === true, 5000);
  t.goed("gemaild met het gekozen profiel", mails().length === 1 && /^TW-/.test(rij().invoice_number) && JSON.stringify(mails()[0]).includes("klant@example.test"), JSON.stringify([mails().length, rij().invoice_number])); await p.keyboard.press("Escape"); await wacht(300);
  await p.keyboard.press("Escape"); await h.nav("klanten"); await totdat(() => p.$("[data-client-row]"), 8000); const klanten = await p.$$eval("[data-client-row]", (l) => l.map((e) => e.innerText.replace(/\s+/g, " "))); t.goed("klant houdt haar eigen naam", klanten.some((x) => /Anna Voorbeeld/.test(x)) && !klanten.some((x) => /Losse verkoop/.test(x)), klanten.join(" / ")); await p.reload({ waitUntil: "domcontentloaded" }); await wacht(1500); await h.nav("kassa"); await p.waitForSelector("[data-kassa-products]");

  // Betaalverzoek, daarna als betaald gemarkeerd: opnieuw mailen vraagt niet nog eens om geld.
  await pak(); await p.click("[data-kassa-pay=request]"); await p.type("[data-kassa-email]", "verzoek@example.test"); await p.click("[data-kassa-checkout]"); await totdat(() => mails().length === 2, 8000); await wacht(600); t.goed("eerst een betaalverzoek", mails().at(-1).payment_request === true && !mails().at(-1).paid_in_full, JSON.stringify(mails().at(-1)?.payment_request));
  await knop("^Details of verwijderen"); await knop("^Markeer als betaald"); await wacht(600); t.goed("betaald", !!rij().paid_at); await p.$$eval("[data-sale-invoice]", (l) => l.at(-1).click()); await totdat(() => mails().length === 3, 6000); t.goed("opnieuw: geen betaalverzoek meer", mails().length === 3 && mails().at(-1).payment_request === false && mails().at(-1).paid_in_full === true, JSON.stringify([mails().length, mails().at(-1)?.payment_request, mails().at(-1)?.paid_in_full])); await h.dicht();
};

// Vandaag-knop in het Overzicht: accentkleur van de salon, en terug naar vandaag.
const vandaag = (apparaat, donker, accent) => async (t) => {
  const h = await open(t, { scherm: "dashboard", apparaat, donker, vooraf: (S) => { S.profiel.accent_color = accent; } }), p = h.p, KNOP = "[data-kassa-today]";
  await h.nav("kassa"); await p.waitForSelector("[data-kassa-tab=overview]"); await p.click("[data-kassa-tab=overview]"); await p.waitForSelector("[data-kassa-sold-nav]");
  t.goed("vandaag: geen knop", !(await p.$(KNOP))); await p.click("[data-kassa-sold-nav] button"); await p.waitForSelector(KNOP); await wacht(400);
  const kleur = (w) => p.$eval(w, (e) => { const s = getComputedStyle(e); return [s.backgroundColor, s.color, s.borderTopColor, s.boxShadow].join(" / "); }), a = await kleur(KNOP), b = await kleur("[data-kassa-tab=overview]");
  t.goed("zelfde kleur en rand als de gekozen knop erboven", a === b && !/^(rgba\(0, 0, 0, 0\)|transparent)/.test(a), a + " <> " + b);
  const maat = await p.$$eval("[data-kassa-sold-nav] button, [data-kassa-sold-nav] input", (l) => ({ rechts: Math.max(...l.map((e) => e.getBoundingClientRect().right)), breed: innerWidth })); t.goed("past op het scherm", maat.rechts <= maat.breed, JSON.stringify(maat)); await h.plaat("vandaag");
  await p.click(KNOP); await wacht(400); t.goed("terug naar vandaag, knop weg", !(await p.$(KNOP)) && /Vandaag/.test(await tekst(p, "[data-kassa-sold-nav]"))); await h.dicht();
};

// Korting per product: wie korting krijgt op wat ze doorverkoopt, betaalt cabineproducten gewoon vol.
const korting = (apparaat, taal, donker) => async (t) => {
  const W = { nl: ["Korting", "Geen korting", /Korting 25% op 2 van 3 producten/, "Afrekenen"], en: ["Discount", "No discount", /Discount 25% on 2 of 3 products/, "Checkout"] }[taal];
  const h = await open(t, { scherm: "kassa", apparaat, taal, donker, vooraf: (S) => { S.producten[2].name_nl = S.producten[2].name_en = "Vitamine B met een heel erg lange naam, kristalhelder 210 gram"; S.rpc = { next_receipt_number: 7, next_invoice_number: 31 }; S.rijen = { ...S.rijen, appointments: [] }; S.antwoord = { "send-emails": { success: true } }; } }), p = h.p, rij = () => h.S.rijen.appointments.at(-1) || {};
  const pak = async (...namen) => { for (const n of namen) { await p.evaluate((x) => [...document.querySelectorAll("[data-kassa-products] button")].find((b) => b.textContent.includes(x)).click(), n); await wacht(250); } }, druk = async (w) => { await p.$eval(w, (e) => { e.scrollIntoView({ block: "center" }); e.click(); }); await wacht(250); };
  const open_ = async () => { await p.evaluate((w) => [...document.querySelectorAll("[data-kassa-cart] button")].find((b) => b.textContent.trim() === w).click(), W[0]); await wacht(350); }, pct = () => p.evaluate(() => [...document.querySelectorAll("[data-kassa-disc] button")].at(-1).click()), vul = async (s) => { await p.click("[data-kassa-disc] input", { clickCount: 3 }); await p.keyboard.press("Backspace"); if (s) await p.type("[data-kassa-disc] input", s); await wacht(250); };
  const keus = () => p.$$eval("[data-kassa-line-disc]", (l) => l.map((e) => e.textContent.trim() + (e.getAttribute("aria-pressed") === "true" ? " aan" : " uit"))), totaal = async () => +/(\d+)[.,](\d\d)/.exec((await tekst(p, "[data-kassa-checkout]")).replace(",", "."))?.slice(1).join(".");

  await pak("Handzeep"); await open_(); t.goed("kortingveld in beeld, niet achter het menu onderin", await p.$eval("[data-kassa-disc] input", (e) => { const r = e.getBoundingClientRect(), x = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return e === x; })); t.goed("één product: niets te kiezen", !(await keus()).length && !(await p.$("[data-kassa-disc-hint]")));
  await pak("Wimperserum", "Vitamine B"); await pct(); await vul("25"); t.goed("drie producten, allemaal korting", (await keus()).join() === Array(3).fill(W[0] + " 25% aan").join(), (await keus()).join()); t.goed("25% van alles", (await totaal()) === 61.87, await totaal()); await h.plaat("korting-alles");
  await druk("[data-kassa-line-disc=p001]"); t.goed("één product zonder korting", (await keus()).filter((x) => x === W[1] + " uit").length === 1 && (await totaal()) === 67.87, `${await keus()} ${await totaal()}`); t.goed("zegt op hoeveel producten", W[2].test(await tekst(p, MANDJE)), await tekst(p, "[data-kassa-disc-total]")); await p.$eval("[data-kassa-disc]", (e) => e.scrollIntoView({ block: "center" })); await wacht(200); await h.plaat("korting-deel");
  t.goed("lange productnaam maakt het mandje niet breder dan het scherm", await p.$eval("[data-kassa-cart]", (e) => e.getBoundingClientRect().right <= innerWidth));
  t.goed("knoppen passen", await p.$$eval("[data-kassa-line-disc]", (l) => l.every((e) => { const r = e.getBoundingClientRect(), k = e.closest("[data-kassa-cart]").getBoundingClientRect(); return r.left >= k.left && r.right <= k.right && e.scrollWidth <= e.clientWidth + 1; })) && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await druk("[data-kassa-line-disc=p006]"); await druk("[data-kassa-line-disc=p002]"); t.goed("nergens korting: volle prijs, en dat staat er", (await totaal()) === 82.5 && /geen enkel|No product/.test(await tekst(p, "[data-kassa-disc-hint]")), await totaal()); await druk("[data-kassa-line-disc=p006]"); await druk("[data-kassa-line-disc=p002]");
  // Product eruit en er weer in: dan krijgt het gewoon weer korting.
  const min = () => p.evaluate(() => { const r = document.querySelector("[data-kassa-line-disc=p001]").parentElement.parentElement; r.querySelectorAll("button")[1].click(); }); await min(); await wacht(250); t.goed("weg uit het mandje", (await keus()).length === 2); await pak("Wimperserum"); t.goed("opnieuw erin: weer korting", (await keus()).every((x) => x.endsWith("aan"))); await druk("[data-kassa-line-disc=p001]");

  const mandje = await totaal(); await p.$eval("[data-kassa-email]", (e) => e.scrollIntoView({ block: "center" })); await p.type("[data-kassa-email]", "klant@example.test"); await druk("[data-kassa-checkout]"); await totdat(() => rij().invoice_sent === true, 9000); await wacht(500);
  const wat = (rij().products || []).map((x) => `${x.kind === "discount" ? x.name + ">" + x.for : x.id} ${x.price}`).join(" | "), moet = `p001 24 | p006 37.5 | ${W[0]} 25%>p006 -9.38 | p002 21 | ${W[0]} 25%>p002 -5.25`;
  t.goed("geboekt: korting onder de goede producten", wat.split(" | ").sort().join() === moet.split(" | ").sort().join() && /p006 37.5 \| \S+ 25%>p006/.test(wat) && /p002 21 \| \S+ 25%>p002/.test(wat), wat); t.goed("zelfde bedrag als in het mandje", rij().service_price === mandje && mandje === 67.87, `${rij().service_price} ${mandje}`);
  const mail = (h.S.functies || []).filter((x) => x.naam === "send-emails" && x.wat.type === "invoice").at(-1)?.wat.booking; t.goed("factuurmail heeft dezelfde regels", mail?.items?.length === 5 && mail.items.filter((x) => x.name === W[0] + " 25%").length === 2 && Math.abs(mail.items.reduce((n, x) => n + x.price, 0) - 67.87) < 0.005, JSON.stringify(mail?.items)); t.goed("bevroren belasting telt op", Math.abs((rij().tax_snapshot?.grand_total || 0) - 67.87) < 0.005, JSON.stringify(rij().tax_snapshot?.grand_total));
  t.goed("bedrag van de korting staat er netjes", /[−-]\$5[.,]25/.test(await tekst(p, MANDJE)) && !/\$[−-]/.test(await tekst(p, MANDJE)), await tekst(p, MANDJE)); t.goed("voorraad: alleen de drie producten", h.S.vragen.filter((x) => x.naam === "adjust_product_stock").length === 3); await h.plaat("korting-klaar");

  // Volgende klant begint schoon. Alles aan = één regel, zoals het altijd was; een vast bedrag ook.
  await p.evaluate(() => [...document.querySelectorAll("button")].find((b) => /Volgende klant|Next customer/i.test(b.textContent)).click()); await wacht(400); await pak("Handzeep", "Wimperserum"); t.goed("volgende klant: geen korting meer", !(await p.$("[data-kassa-disc]")) && !(await keus()).length);
  await open_(); await vul("10"); t.goed("vast bedrag", (await totaal()) === 51.5 && (await keus()).every((x) => x === W[0] + " aan"), `${await totaal()} ${await keus()}`); await druk("[data-kassa-checkout]"); await totdat(() => h.S.rijen.appointments.length === 2, 8000); await wacht(400);
  const kort = rij().products.filter((x) => x.kind === "discount"); t.goed("alles korting: één regel onderaan", kort.length === 1 && kort[0].price === -10 && kort[0].name === W[0] && !kort[0].for && rij().products.at(-1) === kort[0] && rij().service_price === 51.5, JSON.stringify(rij().products));

  // Klant ziet ervan af: product weg met de min-knop. De volgende betaalt gewoon de volle prijs.
  await p.evaluate(() => [...document.querySelectorAll("button")].find((b) => /Volgende klant|Next customer/i.test(b.textContent)).click()); await wacht(400); await pak("Handzeep"); await open_(); await pct(); await vul("25"); const met = await totaal();
  await p.evaluate(() => [...document.querySelectorAll("[data-kassa-cart] button")].find((b) => /^(Eén minder|One less)$/.test(b.getAttribute("aria-label") || "")).click()); await wacht(300); await pak("Wimperserum");
  t.goed("leeg mandje: korting weg voor de volgende klant", met === 28.12 && (await totaal()) === 24 && !(await p.$("[data-kassa-disc]")), `${met} ${await totaal()}`);

  // Analytics: twee verkopen, vijf producten. De drie kortingsregels zijn geen verkochte producten.
  await h.nav("analytics"); await totdat(() => p.$("[data-products-sold]"), 8000); const top = (await tekst(p, "[data-products-sold]")).replace(/\s+/g, " ");
  t.goed("Analytics: korting telt niet als verkocht product", /(^|\D)5 (stuks|items)/i.test(top) && !/Korting|Discount/.test(top) && /Handzeep 2×/.test(top) && /Wimperserum 2×/.test(top), top); await p.$eval("[data-products-sold]", (e) => e.scrollIntoView({ block: "center" })); await wacht(300); await h.plaat("korting-analytics");
  await h.dicht();
};

// Klant A legt een kadobon neer en ziet ervan af. Klant B mag daar nooit mee betalen.
const kadobon = (apparaat) => async (t) => {
  const h = await open(t, { scherm: "kassa", apparaat, vooraf: (S) => { S.rpc = { next_receipt_number: 7 }; S.rijen = { ...S.rijen, appointments: [afspraak()], gift_vouchers: [{ id: "v1", owner_id: S.uid, code: "GIFT-AAAA", amount: 100, remaining: 100, active: true }] }; } }), p = h.p, bon = () => h.S.rijen.gift_vouchers[0].remaining, verkopen = () => h.S.rijen.appointments.filter((a) => a.is_sale);
  const pak = async (...namen) => { for (const n of namen) { await p.evaluate((x) => [...document.querySelectorAll("[data-kassa-products] button")].find((b) => b.textContent.includes(x)).click(), n); await wacht(250); } }, knop = async (w) => { await p.evaluate((w) => [...document.querySelectorAll("[data-kassa-cart] button")].find((b) => (b.getAttribute("aria-label") || b.textContent.trim()) === w).click(), w); await wacht(300); };
  const weg = async (naam) => { await p.evaluate((x) => [...document.querySelectorAll("[data-kassa-cart] button[aria-label='Eén minder']")].find((b) => b.parentElement.textContent.includes(x)).click(), naam); await wacht(300); }, vast = async () => /GIFT-AAAA/.test(await tekst(p, MANDJE));
  const koppel = async () => { await knop("Kadobon inwisselen"); await p.type("[data-kassa-cart] input[placeholder='Code van de kadobon']", "GIFT-AAAA"); await knop("Toepassen"); await totdat(vast, 5000); };

  await pak("Handzeep"); await koppel(); t.goed("kadobon gekoppeld", (await vast()) && /Nog te betalen \$0,00/i.test((await tekst(p, MANDJE)).replace(/\s+/g, " ")), await tekst(p, MANDJE));
  await weg("Handzeep"); await pak("Wimperserum"); t.goed("min-knop: bon weg bij de volgende klant", !(await vast()) && /\$24,00/.test(await tekst(p, "[data-kassa-checkout]")), await tekst(p, MANDJE)); await h.plaat("kadobon-weg");
  const al = verkopen().length; await p.$eval("[data-kassa-checkout]", (e) => e.click()); await totdat(() => verkopen().length === al + 1, 8000); await wacht(400); const rij = verkopen().at(-1); t.goed("volle prijs geboekt, saldo van de bon niet aangeraakt", rij.service_price === 24 && rij.products.length === 1 && bon() === 100, `${JSON.stringify(rij.products)} saldo ${bon()}`);

  // Zolang er nog iets te betalen is, blijft de bon juist staan.
  await p.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Volgende klant").click()); await wacht(400); await pak("Handzeep", "Wimperserum"); await koppel(); await weg("Handzeep"); t.goed("één van twee producten weg: bon blijft", (await vast()) && /Wimperserum/.test(await tekst(p, MANDJE)), await tekst(p, MANDJE));
  await pak("Kadobon"); await p.evaluate(() => [...document.querySelectorAll("button[aria-pressed]")].find((b) => /^\$\s?50/.test(b.textContent.trim())).click()); await wacht(300); await weg("Wimperserum"); t.goed("alleen nog een kadobon in de verkoop: bon blijft", await vast(), await tekst(p, MANDJE));
  await knop("Kadobon weghalen"); await pak("Handzeep"); t.goed("ook die weg: bon ook weg", !(await vast()) && /\$37,50/.test(await tekst(p, "[data-kassa-checkout]")), await tekst(p, MANDJE));

  // Andere route: tussendoor een product bij een afspraak verkopen.
  await koppel(); await h.nav("agenda"); const tas = () => p.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => /Product verkopen (bij deze|— komt)/.test(x.title || "") && x.offsetParent); b?.click(); return !!b; });
  if (!(await tas())) { await p.evaluate(() => [...document.querySelectorAll("*")].reverse().find((x) => x.children.length === 0 && /Testklant/.test(x.textContent))?.click()); await wacht(900); t.goed("tasje bij de afspraak", await tas()); }
  await wacht(500); await p.keyboard.press("Escape"); await wacht(300); await p.evaluate(() => { const d = [...document.querySelectorAll("button[aria-label]")].filter((b) => /^Sluiten$/.test(b.getAttribute("aria-label")) && b.offsetParent).pop(); d?.click(); }); await wacht(400);
  await h.nav("kassa"); await pak("Handzeep"); t.goed("via een afspraak: bon weg", !(await vast()) && /\$37,50/.test(await tekst(p, "[data-kassa-checkout]")), await tekst(p, MANDJE)); t.goed("saldo nog steeds heel", bon() === 100, bon());
  await h.dicht();
};

export const delen = {
  "kassa: kadobon blijft niet hangen, laptop": { doe: kadobon("laptop") },
  "kassa: kadobon blijft niet hangen, telefoon": { doe: kadobon("iphone") },
  "kassa: korting per product, laptop": { doe: korting("laptop", "nl") },
  "kassa: korting per product, telefoon donker Engels": { doe: korting("iphone", "en", true) },
  "kassa: knop Vandaag in het overzicht, laptop donker": { doe: vandaag("laptop", true, "#FF9AC6") },
  "kassa: knop Vandaag in het overzicht, telefoon": { doe: vandaag("iphone", false, "#2F4A3C") },
  "kassa: tweede factuurprofiel en betaald betaalverzoek": { doe: profielen },
  "kassa op slot: betaalwijze en factuur, laptop": { doe: verkoop("laptop") },
  "kassa op slot: betaalwijze en factuur, telefoon": { doe: verkoop("iphone") },
};
