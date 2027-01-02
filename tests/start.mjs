// De eerste weken van een nieuwe salon (01-01-2027): de startlijst op het dashboard
// (src/StartList.jsx, src/useStartList.js), het eind van de introductie, de links uit
// de mails, en het toevoegen van de eerste afspraken.
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afspraak, open, totdat, wacht } from "./lib.mjs";
import { openTeamlid } from "./medewerker.mjs";

const dag = (n) => new Date(Date.now() + n * 864e5).toISOString(), datum = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString("sv-SE", { timeZone: "America/Kralendijk" });
const LIJST = "[data-welcome-checklist]", VENSTER = '[style*="position: fixed"][style*="inset: 0"]', KLAAR = "[data-tour=nav-more], [data-tour=nav-instellingen]";
// n afspraken van verschillende klanten; `meer` voor alle, bijvoorbeeld een andere status.
const afspraken = (n, meer = {}, wie = "Klant") => Array.from({ length: n }, (_, i) => afspraak({ id: `${wie}${i}`, client_name: `${wie} ${i}`, client_email: `${wie}${i}@example.test`.toLowerCase(), time: `1${i % 8}:00`, service_duration: 60, service_price: 40, is_sale: false, booked_via: "salon", ...meer }));
// Een salon van twee dagen oud. `diensten: false` = nog geen behandelingen.
const nieuw = ({ n = 0, diensten = true, oud = 2, doe } = {}) => (S) => {
  S.profiel.created_at = dag(-oud); S.profiel.onboarding_done_at = dag(-oud); S.afspraken = afspraken(n); if (!diensten) S.diensten = [];
  S.rijen = { push_subscriptions: [], manual_clients: [] }; doe?.(S);
};
const begin = async (t, o = {}, salon = {}) => {
  const h = await open(t, { scherm: "dashboard", ...o, vooraf: nieuw(salon) }), p = h.p;
  Object.assign(h, {
    er: (sel) => p.evaluate((s) => [...document.querySelectorAll(s)].some((e) => e.getBoundingClientRect().width > 0), sel),
    tekstVan: (sel) => p.evaluate((s) => document.querySelector(s)?.innerText.replace(/\s+/g, " ") ?? "", sel),
    lijst: async () => { const ok = await totdat(() => h.er(LIJST), 9000); await wacht(350); return ok; }, // even wachten: klanten en meldingen komen vlak na de lijst binnen
    stap: () => p.evaluate(() => document.querySelector("[data-start-open]")?.dataset.startOpen ?? ""),
    stappen: () => p.evaluate(() => [...document.querySelectorAll("[data-start-step]")].map((e) => e.dataset.startStep).join(",")),
    voortgang: () => p.evaluate(() => document.querySelector("[data-start-progress]")?.dataset.startProgress ?? ""),
    kies: async (stap) => { if ((await h.stap()) !== stap) { await p.evaluate((s) => document.querySelector(`[data-start-step=${s}] button`).click(), stap); await wacht(250); } },
    doe: async (actie) => { const ok = await p.evaluate((a) => { const e = document.querySelector(`[data-start-action=${a}]`); e?.click(); return !!e; }, actie); if (!ok) t.goed(`startlijst: knop ${actie} gevonden`, false, await h.tekstVan(LIJST)); await wacht(700); },
    druk: async (r, in_ = "button") => { const ok = await p.evaluate((r, s) => { const e = [...document.querySelectorAll(s)].find((x) => x.getBoundingClientRect().width > 0 && new RegExp(r, "i").test(x.textContent.trim())); e?.click(); return !!e; }, r, in_); if (!ok) t.goed(`knop ${r} gevonden`, false); await wacht(450); },
    thuis: async () => { await p.goto(t.basis + "/owner", { waitUntil: "domcontentloaded" }); await p.waitForSelector(KLAAR, { timeout: 40000 }); await wacht(600); await h.nav("dashboard"); },
    allesBij: () => p.evaluate(() => /Alles bij|All caught up|Todo al día/.test(document.body.innerText)),
    // Staat dit element echt in het beeld van de app, dus niet onder de rand?
    inBeeld: (sel) => p.evaluate((s) => { const e = document.querySelector(s), r = e?.getBoundingClientRect(), nav = document.querySelector("nav.mobile-nav, [data-mobile-nav]")?.getBoundingClientRect().top || innerHeight; return !!r && r.width > 0 && r.top >= 0 && r.bottom <= Math.min(innerHeight, nav); }, sel),
    wachtOp: (sel, ms = 9000) => totdat(() => h.er(sel), ms),
  });
  return h;
};
// Welk tabblad van Instellingen staat open?
const tabblad = (p) => p.evaluate(() => document.querySelector("[data-tour=settings-tabs]") ? history.state?.vl ?? "" : "geen Instellingen");

// Het klembord van deze browser: werkt, geweigerd met de oude manier nog goed, of helemaal niets.
const klembord = {
  werkt: () => { window.__plak = ""; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (x) => { window.__plak = x; } } }); },
  oud: () => { window.__plak = ""; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new Error("mag niet"); } } }); document.execCommand = (wat) => { if (wat === "copy") window.__plak = document.activeElement.value; return true; }; },
  niets: () => { window.__plak = ""; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new Error("mag niet"); } } }); document.execCommand = () => false; },
  delen: () => { window.__plak = ""; window.__gedeeld = []; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (x) => { window.__plak = x; } } }); Navigator.prototype.share = async (x) => { if (window.__nee) throw new DOMException("weg", "AbortError"); window.__gedeeld.push(x.url); }; },
};
const plak = (p) => p.evaluate(() => window.__plak);
// Kijkt vanaf het openen mee: stond er ooit "Alles bij", en was de lijst er al toen het dashboard kwam?
const meekijken = () => { window.__bij = false; window.__begin = null; new MutationObserver(() => { if (!document.querySelector("[data-dash-today]")) return; window.__begin ??= document.querySelector("[data-welcome-checklist]") ? "lijst" : "geen lijst"; if (/Alles bij/.test(document.querySelector("[data-dash-todo]")?.textContent || "")) window.__bij = true; }).observe(document, { childList: true, subtree: true, characterData: true }); };
const gezien = (p) => p.evaluate(() => `${window.__begin}, ${window.__bij ? "wel" : "geen"} Alles bij`);

const twee = (naam, doe) => Object.fromEntries([["laptop", {}], ["iphone", { apparaat: "iphone" }]].map(([a, o]) => [`start: ${naam}, ${a === "laptop" ? "laptop" : "telefoon"}`, { doe: (t) => doe(t, o, a !== "laptop") }]));

export const delen = {
  ...twee("wanneer staat de lijst er", async (t, o, smal) => {
    let h = await begin(t, o, { diensten: false }), p = h.p;
    t.goed("geen afspraken en geen behandelingen: lijst staat er", await h.lijst()); t.goed("kop Welkom bij Vellu, nog niets klaar", /^Welkom bij Vellu 0 van 5 klaar/.test(await h.tekstVan(LIJST)) && (await h.voortgang()) === "0", await h.tekstVan(LIJST));
    t.goed("vijf stappen, de eerste open", (await h.stappen()) === "services,appts,clients,phone,share" && (await h.stap()) === "services", `${await h.stappen()} / ${await h.stap()}`);
    t.goed("afspraken: eerst je behandelingen", /Eerst je behandelingen/.test(await h.tekstVan("[data-start-step=appts]"))); await h.kies("appts"); t.goed("en geen knop die doodloopt", !(await h.er("[data-start-action=appt]")) && (await h.er("[data-start-action=toservices]"))); await h.doe("toservices"); t.goed("die brengt je naar stap 1", (await h.stap()) === "services");
    const dash = await p.evaluate(() => document.body.innerText); t.goed("nieuwe salon: niet Welkom terug, niet Alles bij", /Fijn dat je er bent/.test(dash) && !/Welkom terug/.test(dash) && !(await h.allesBij()));
    if (smal) { await p.setViewport({ width: 375, height: 667, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); await wacht(500); t.goed("op een kleine telefoon staan kop en hoofdknop meteen in beeld", (await h.inBeeld("[data-start-progress]")) && (await h.inBeeld("[data-start-action=pricelist]")), await p.evaluate(() => `${innerHeight}: ${JSON.stringify(document.querySelector("[data-start-action=pricelist]").getBoundingClientRect())}`)); t.goed("niets steekt uit", await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); }
    await h.dicht();

    h = await begin(t, o, { n: 1 }); p = h.p; t.goed("één testafspraak: de lijst blijft staan", await h.lijst()); t.goed("kop Aan de slag, teller 1 van 4", /^Aan de slag 1 van 5 klaar/.test(await h.tekstVan(LIJST)) && /1 van 4/.test(await h.tekstVan("[data-start-step=appts] [data-start-side]")), await h.tekstVan(LIJST));
    t.goed("en er staat geen Alles bij onder", !(await h.allesBij())); t.goed("wel weer Welkom terug", /Welkom terug/.test(await p.evaluate(() => document.body.innerText))); await h.dicht();

    h = await begin(t, o, { n: 4 }); await wacht(2200); t.goed("vier afspraken: lijst weg", !(await h.er(LIJST))); t.goed("dan zegt het dashboard gewoon Alles bij", await h.allesBij()); await h.dicht();
    h = await begin(t, o, { n: 3, doe: (S) => S.afspraken.push(...afspraken(2, { is_sale: true, client_email: "kassaverkoop@vellu.cc", booked_via: null }, "Verkoop"), ...afspraken(3, { status: "cancelled" }, "Weg")) }); t.goed("verkopen en geannuleerde afspraken tellen niet mee", (await h.lijst()) && /3 van 4/.test(await h.tekstVan("[data-start-step=appts] [data-start-side]")), await h.tekstVan(LIJST)); await h.dicht();
  }),

  "start: de lijst staat er meteen, zonder eerst Alles bij": { doe: async (t) => {
    const weer = async (h) => { await h.p.reload({ waitUntil: "domcontentloaded" }); await h.p.waitForSelector(KLAAR, { timeout: 40000 }); };
    let h = await begin(t, { opstart: meekijken }, { n: 1, doe: (S) => { S.rijen.push_subscriptions = [{ id: "ps1", user_id: S.uid }]; S.leesTraag = (tabel) => (tabel === "push_subscriptions" ? 4000 : 0); } }), p = h.p; await h.lijst();
    t.goed("traag antwoord: de lijst wacht er niet op", /phone/.test(await h.stappen()), await h.stappen()); t.goed("lijst tegelijk met het dashboard", (await gezien(p)) === "lijst, geen Alles bij", await gezien(p));
    t.goed("antwoord binnen: meldingen zijn al klaar", await totdat(async () => !/phone/.test(await h.stappen()), 8000)); await weer(h); await h.lijst(); t.goed("volgende keer staat dat er meteen goed", !/phone/.test(await h.stappen()) && (await h.voortgang()) === "2", `${await h.stappen()} ${await h.voortgang()}`); await h.dicht();

    // Oud account: eerst het echte aantal, en zolang niets zeggen wat niet waar hoeft te zijn.
    let gevraagd = 0; const tel = (tabel, u) => tabel === "appointments" && !!u.searchParams.get("is_sale"), traag = (S) => { S.leesTraag = (tabel, u) => (tel(tabel, u) ? (gevraagd++, 2500) : 0); };
    h = await begin(t, { opstart: meekijken }, { n: 1, oud: 400, doe: traag }); p = h.p; t.goed("nog aan het uitzoeken: geen lijst en geen Alles bij", !(await h.er(LIJST)) && !(await h.allesBij())); t.goed("nooit echt begonnen: dan de lijst, en Alles bij stond er nooit", (await h.lijst()) && (await gezien(p)) === "geen lijst, geen Alles bij", await gezien(p)); await h.dicht();
    gevraagd = 0; h = await begin(t, { opstart: meekijken }, { n: 1, oud: 400, doe: (S) => { traag(S); S.afspraken.push(...Array.from({ length: 9 }, (_, i) => afspraak({ id: "oud" + i, date: datum(-200 - i), is_sale: false }))); } }); t.goed("veel in totaal: Alles bij, geen lijst", (await totdat(() => h.allesBij(), 8000)) && !(await h.er(LIJST)) && gevraagd === 1, gevraagd); await weer(h); await wacht(1200); t.goed("daarna staat het meteen vast, zonder nog eens te vragen", (await h.allesBij()) && gevraagd === 1 && !(await h.er(LIJST)), gevraagd); await h.dicht();
    h = await begin(t, {}, { n: 1, oud: 400, doe: (S) => { S.leesfout = tel; } }); t.goed("telling mislukt: gewoon het dashboard", (await totdat(() => h.allesBij(), 8000)) && !(await h.er(LIJST))); await h.dicht();
  } },

  ...twee("vier gehaald, daarna een annulering", async (t, o) => {
    const h = await begin(t, o, { n: 4, doe: (S) => { S.rijen.appointments = S.afspraken; } }), p = h.p; await wacht(900); t.goed("vier: geen lijst", !(await h.er(LIJST)));
    await h.nav("agenda"); await wacht(900); await h.druk("^Annuleer$"); await wacht(500); await p.evaluate(() => [...document.querySelectorAll('[style*="position: fixed"] button')].filter((x) => x.getBoundingClientRect().width > 0 && /annuleren/i.test(x.textContent)).at(-1)?.click()); await totdat(() => h.S.rijen.appointments.some((a) => a.status === "cancelled"), 5000); await wacht(500);
    t.goed("één geannuleerd", h.S.rijen.appointments.filter((a) => a.status === "cancelled").length === 1, h.S.rijen.appointments.map((a) => a.status).join()); await h.nav("dashboard"); await wacht(900); t.goed("de lijst komt niet terug", !(await h.er(LIJST)), await h.tekstVan(LIJST)); await h.thuis(); await wacht(1200); t.goed("ook na herladen niet", !(await h.er(LIJST)) && (await h.allesBij()));
    // Echt weggehaald (een test, of een import die ongedaan is gemaakt): dan begint ze weer.
    h.S.afspraken = h.S.rijen.appointments = h.S.rijen.appointments.slice(0, 2); await h.thuis(); t.goed("afspraken verwijderd: de lijst is er weer", await h.lijst()); await h.dicht();
  }),

  "start: een oude salon krijgt de lijst nooit, en klaar is klaar": { doe: async (t) => {
    const lang = (S) => { S.afspraken.push(...Array.from({ length: 9 }, (_, i) => afspraak({ id: "oud" + i, date: datum(-200 - i), is_sale: false }))); };
    let gevraagd = 0, h = await begin(t, {}, { n: 1, oud: 400, doe: (S) => { lang(S); S.leesfout = (tabel, u) => { if (tabel === "appointments" && u.searchParams.get("is_sale")) gevraagd++; return false; }; } });
    await wacht(3000); t.goed("oude salon, stil geweest: geen lijst", !(await h.er(LIJST))); t.goed("het echte aantal is gevraagd", gevraagd > 0, gevraagd); t.goed("en niets over Fijn dat je er bent", /Welkom terug/.test(await h.p.evaluate(() => document.body.innerText))); await h.dicht();
    h = await begin(t, {}, { n: 1, oud: 400, doe: (S) => { S.leesfout = (tabel, u) => tabel === "appointments" && !!u.searchParams.get("is_sale"); } }); await wacht(3000); t.goed("telling mislukt: ook geen lijst", !(await h.er(LIJST))); await h.dicht();
    h = await begin(t, {}, { n: 1, oud: 400 }); t.goed("oud account dat nooit begon: wel de lijst", await h.lijst()); await h.dicht();
    h = await begin(t, {}, { n: 0, doe: (S) => { S.leesfout = (tabel) => tabel === "appointments"; } }); await wacht(3000); t.goed("afspraken niet geladen: geen lijst met nul afspraken", !(await h.er(LIJST))); await h.dicht();
    // Alles klaar behalve de afspraken: de lijst blijft, met alleen die stap.
    const af = (S) => { S.rijen.push_subscriptions = [{ id: "ps1", user_id: S.uid }]; S.rijen.manual_clients = [1, 2, 3].map((i) => ({ id: "k" + i, owner_id: S.uid, name: "Vaste " + i, email: `vaste${i}@example.test`, hidden: false })); S.afspraken.forEach((a) => { a.booked_via = "online"; }); };
    h = await begin(t, {}, { n: 3, doe: af }); t.goed("vier van de vijf klaar", (await h.lijst()) && (await h.voortgang()) === "4" && (await h.stappen()) === "appts" && /4 van 5 klaar/.test(await h.tekstVan(LIJST)), `${await h.voortgang()} ${await h.stappen()}`); await h.dicht();
  } },

  ...twee("verbergen en terugzetten", async (t, o) => {
    const h = await begin(t, o, { n: 1 }), p = h.p; await h.lijst(); await p.click("[data-start-hide]"); await wacht(400);
    t.goed("verborgen, met een rustige regel", !(await h.er(LIJST)) && /Startlijst verborgen Terugzetten/.test(await h.tekstVan("[data-start-hidden]")), await h.tekstVan("[data-start-hidden]")); await p.click("[data-start-restore]"); await wacht(400); t.goed("terugzetten", (await h.er(LIJST)) && !(await h.er("[data-start-hidden]")));
    await p.click("[data-start-hide]"); await wacht(300); await h.nav("agenda"); await h.nav("dashboard"); t.goed("in hetzelfde bezoek staat de regel er nog", await h.er("[data-start-hidden]"));
    await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForSelector(KLAAR, { timeout: 40000 }); await wacht(2500); t.goed("na herladen nog weg, ook de regel", !(await h.er(LIJST)) && !(await h.er("[data-start-hidden]"))); await h.dicht();
  }),

  ...twee("elke knop opent de goede plek", async (t, o) => {
    let h = await begin(t, o, { diensten: false }), p = h.p; await h.lijst();
    await h.doe("pricelist"); t.goed("Prijslijst uploaden", (await h.er("[data-price-import-modal]")) && /instellingen\/diensten/.test(await tabblad(p)), await tabblad(p)); await h.thuis(); await h.lijst();
    await h.doe("service"); t.goed("Zelf toevoegen: nieuwe dienst staat klaar", /instellingen\/diensten/.test(await tabblad(p)) && /Nieuwe dienst/.test(await p.evaluate(() => document.body.innerText)), await tabblad(p)); await h.dicht();

    h = await begin(t, o, { n: 1 }); p = h.p; await h.lijst(); t.goed("met behandelingen: afspraken zijn aan de beurt", (await h.stap()) === "appts", await h.stap());
    await h.doe("appt"); t.goed("Afspraak toevoegen", (await h.er("[data-client-mode]")) && /Afspraak toevoegen/.test(await h.tekstVan(VENSTER)), (await h.tekstVan(VENSTER)).slice(0, 200)); await h.thuis(); await h.lijst();
    await h.doe("import"); t.goed("Importeren", await h.er("[data-appt-import]")); await h.thuis(); await h.lijst();
    await h.kies("clients"); t.goed("andere stap open, de eerste dicht", (await h.stap()) === "clients" && (await p.evaluate(() => [...document.querySelectorAll("[data-start-step] > button")].map((e) => e.getAttribute("aria-expanded")).join())) === "false,true,false,false"); t.goed("1 van 3 klanten", /1 van 3/.test(await h.tekstVan("[data-start-step=clients]")));
    await h.doe("client"); t.goed("Klant toevoegen: venster open", await p.evaluate((v) => [...document.querySelectorAll(v)].some((e) => /Klant toevoegen/.test(e.innerText) && e.querySelector("[data-client-business]")), VENSTER)); await h.nav("dashboard"); await h.nav("klanten"); t.goed("later weer naar Klanten: geen venster", !(await p.evaluate(() => !!document.querySelector("[data-client-business]")))); await h.nav("dashboard"); await h.lijst();
    await h.kies("clients"); await h.doe("importclients"); t.goed("Lijst importeren: bij je klantenbestand", /instellingen\/facturatie/.test(await tabblad(p)) && (await totdat(() => h.inBeeld("#set-klantenbestand .set-head, #set-klantenbestand h2, #set-klantenbestand h3"), 6000) || await p.evaluate(() => { const r = document.querySelector("#set-klantenbestand")?.getBoundingClientRect(); return !!r && r.top >= -5 && r.top < innerHeight * 0.7; })), await tabblad(p)); await h.thuis(); await h.lijst();
    for (const [knop, naam, tab, sel] of [["hours", "openingstijden", "planning", "#set-openingstijden"], ["look", "logo en kleuren", "salon", "[data-settings-look]"]]) { await h.doe(knop); const boven = () => p.evaluate((s) => document.querySelector(s)?.getBoundingClientRect().top ?? 9999, sel); await totdat(async () => Math.abs(await boven()) < 260, 6000); t.goed(`Later: ${naam}`, (await tabblad(p)).includes("instellingen/" + tab) && Math.abs(await boven()) < 260, `${await tabblad(p)} ${await boven()}`); await h.thuis(); await h.lijst(); }
    t.goed("de rondleiding is zo leesbaar als de links ernaast", (await p.evaluate(() => [...document.querySelectorAll("[data-start-action=tour], [data-start-action=hours]")].map((e) => getComputedStyle(e).color).join(" / "))).split(" / ").every((x, i, l) => x === l[0]));
    await h.doe("tour"); t.goed("rondleiding", await h.wachtOp("[data-app-tour]")); await h.dicht();
  }),

  "start: je link, pas klaar als het echt lukte": { doe: async (t) => {
    let h = await begin(t, { opstart: klembord.werkt }, { n: 1 }), p = h.p; await h.lijst(); await h.kies("share"); t.goed("de link staat erbij", (await h.tekstVan("[data-start-link]")) === "vellu.cc/voorbeeldsalon", await h.tekstVan("[data-start-link]")); t.goed("op een laptop geen Delen, wel Bekijk pagina", !(await h.er("[data-start-action=share]")) && (await h.er("[data-start-action=view]")));
    await h.doe("copy"); t.goed("gekopieerd, en de stap is klaar", (await plak(p)) === "vellu.cc/voorbeeldsalon" && (await h.stappen()) === "appts,clients,phone" && /Link gekopieerd/.test(await h.melding()), `${await plak(p)} ${await h.stappen()} ${await h.melding()}`); await h.thuis(); await h.lijst(); t.goed("en dat blijft zo", (await h.stappen()) === "appts,clients,phone", await h.stappen()); await h.dicht();
    h = await begin(t, { opstart: klembord.oud }, { n: 1 }); p = h.p; await h.lijst(); await h.kies("share"); await h.doe("copy"); t.goed("klembord geweigerd: dan op de oude manier", (await plak(p)) === "vellu.cc/voorbeeldsalon" && !/share/.test(await h.stappen()), `${await plak(p)} ${await h.stappen()}`); await h.dicht();
    h = await begin(t, { opstart: klembord.niets }, { n: 1 }); p = h.p; await h.lijst(); await h.kies("share"); await h.doe("copy"); t.goed("lukt niets: zeg dat, met het adres", /Kopiëren lukte niet. Je link is vellu.cc\/voorbeeldsalon/.test(await h.melding()) && /share/.test(await h.stappen()), `${await h.melding()} ${await h.stappen()}`); t.goed("nergens staat Gekopieerd", !/Gekopieerd/.test(await p.evaluate(() => document.body.innerText))); await h.thuis(); await h.lijst(); t.goed("ook later niet als klaar geteld", /share/.test(await h.stappen())); await h.dicht();
    h = await begin(t, { apparaat: "android", opstart: klembord.delen }, { n: 1 }); p = h.p; await h.lijst(); await h.kies("share"); await p.evaluate(() => { window.__nee = true; }); await h.doe("share"); t.goed("delen weggetikt: nog niet klaar, geen melding", /share/.test(await h.stappen()) && !/\p{L}/u.test(await h.melding()), `${await h.stappen()} ${await h.melding()}`);
    await p.evaluate(() => { window.__nee = false; }); await h.doe("share"); t.goed("gedeeld op de telefoon", (await p.evaluate(() => window.__gedeeld.join())) === "https://vellu.cc/voorbeeldsalon" && !/share/.test(await h.stappen()), `${await p.evaluate(() => window.__gedeeld.join())} ${await h.stappen()}`); await h.dicht();
    h = await begin(t, {}, { n: 2, doe: (S) => { S.afspraken[1].booked_via = "online"; } }); await h.lijst(); t.goed("een klant boekte zelf: link is al gedeeld", !/share/.test(await h.stappen()), await h.stappen()); await h.dicht();
  } },

  ...twee("een lange salonnaam", async (t, o, smal) => {
    const h = await begin(t, o, { n: 1, doe: (S) => { S.profiel.slug = "schoonheidssalon-de-gouden-schaar-oranjestad"; } }), p = h.p; if (smal) await p.setViewport({ width: 375, height: 667, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); await h.lijst(); await h.kies("share");
    const m = await p.evaluate(() => { const e = document.querySelector("[data-start-link]"); return { tekst: e.innerText.trim(), heel: e.scrollWidth <= e.clientWidth && getComputedStyle(e).textOverflow !== "ellipsis", past: e.getBoundingClientRect().right <= innerWidth }; }); t.goed("de hele link is te lezen", m.tekst === "vellu.cc/schoonheidssalon-de-gouden-schaar-oranjestad" && m.heel && m.past, JSON.stringify(m)); await h.dicht();
  }),

  "start: meldingen op je telefoon": { doe: async (t) => {
    const vraag = () => { window.__gevraagd = 0; Object.defineProperty(Notification, "permission", { configurable: true, get: () => "default" }); Notification.requestPermission = async () => { window.__gevraagd++; return "default"; }; };
    let h = await begin(t, { opstart: vraag }, { n: 1 }), p = h.p; await h.lijst(); t.goed("geen abonnement: nog te doen", /phone/.test(await h.stappen())); await h.kies("phone"); t.goed("laptop: liever op je telefoon, hier kan ook", /open daar vellu.cc en log in/.test(await h.tekstVan("[data-start-step=phone]")) && (await totdat(() => h.er("[data-start-push] button"), 12000)), await h.tekstVan("[data-start-step=phone]"));
    t.goed("de browser vraagt niets uit zichzelf", (await p.evaluate(() => window.__gevraagd)) === 0); await p.evaluate(() => document.querySelector("[data-start-push] button")?.click()); await wacht(600); t.goed("pas na een tik", (await p.evaluate(() => window.__gevraagd)) === 1); await h.dicht();
    h = await begin(t, {}, { n: 1, doe: (S) => { S.rijen.push_subscriptions = [{ id: "ps1", user_id: S.uid }]; } }); t.goed("wel een abonnement: klaar", (await h.lijst()) && !/phone/.test(await h.stappen()) && (await h.voortgang()) === "2", `${await h.stappen()} ${await h.voortgang()}`); await h.dicht();
    h = await begin(t, { apparaat: "iphone" }, { n: 1 }); p = h.p; await h.lijst(); await h.kies("phone"); await h.doe("guide"); t.goed("iPhone: Laat zien hoe", /Onderaan in Safari. Zie je hem niet\? Tik eerst op de drie puntjes. 2 Kies 'Zet op beginscherm'/.test(await h.tekstVan("[data-ios-guide]")) && /Open Vellu daarna vanaf je beginscherm/.test(await h.tekstVan("[data-ios-guide]")), await h.tekstVan("[data-ios-guide]"));
    await h.druk("^Klaar$", "[data-ios-guide] button"); t.goed("dicht, en de stap staat er nog", !(await h.er("[data-ios-guide]")) && /phone/.test(await h.stappen())); t.goed("de balk bovenaan blijft ook gewoon staan", await totdat(() => p.evaluate(() => [...document.querySelectorAll("button")].some((b) => /^Installeer$/i.test(b.textContent.trim()))), 6000)); await h.dicht();
    h = await begin(t, { apparaat: "ipad" }, { n: 1 }); p = h.p; await h.lijst(); await h.kies("phone"); t.goed("iPad: noemt de iPad", /Op een iPad werkt dat als Vellu op je beginscherm staat/.test(await h.tekstVan("[data-start-step=phone]")), await h.tekstVan("[data-start-step=phone]"));
    await h.doe("guide"); const pad = await h.tekstVan("[data-ios-guide]"); t.goed("en de knop zit daar rechtsboven", /staat Vellu op je iPad/.test(pad) && /Rechtsboven in Safari/.test(pad) && !/Onderaan|puntjes|telefoon|iPhone/.test(pad), pad); await h.dicht();
  } },

  ...twee("het eind van de introductie", async (t, o) => {
    // Steeds "Later instellen". `uren`: bij de openingstijden juist wel opslaan.
    const naarEind = async (h, uren) => { for (let i = 0; i < 4 && !(await h.er("[data-onboarding-end]")); i++) { await h.p.evaluate((uren) => { const k = document.querySelector("[data-onboarding-card]"); if (!k) return; const b = [...k.querySelectorAll("button:not([data-onboarding-pricelist-open])")]; (uren && k.querySelector("[data-onboarding-skip-all]") ? b.at(-2) : b.at(-1))?.click(); }, uren); await wacht(700); } };
    const ga = async (opstart, adres = "/owner?a=1") => { const h = await begin(t, { ...o, adres, opstart }, { diensten: false, doe: (S) => { S.profiel.onboarding_done_at = null; S.rijen.services = S.diensten; } }); await h.wachtOp("[data-onboarding-card]", 40000); await wacht(500); return h; };
    let h = await ga(), p = h.p; await naarEind(h); let eind = await h.tekstVan("[data-onboarding-end]");
    t.goed("alles overgeslagen: dat ligt al vast, ook als ze nu sluit", !!h.S.profiel.onboarding_done_at);
    t.goed("zonder behandelingen: eerlijk slot", /Je pagina is er, nu nog je behandelingen Klanten kunnen pas boeken als je behandelingen erop staan/.test(eind) && !/Je salon is klaar/.test(eind), eind); await h.plaat("eind-zonder");
    await p.click("[data-onboarding-end-pricelist]"); await wacht(500); t.goed("Prijslijst uploaden: inlezen staat open", (await h.er("[data-onboarding-card] [data-price-import]")) && /2/.test(await h.tekstVan("[data-onboarding-step]")), await h.tekstVan("[data-onboarding-card]")); await h.druk("^Liever zelf invoeren$", "[data-onboarding-card] button"); t.goed("liever zelf: gewoon invullen", await h.er("[data-onboarding-card] input")); await naarEind(h); t.goed("overslaan: weer bij het slot, niet nog eens de openingstijden", (await p.evaluate(() => document.querySelector("[data-onboarding-end]")?.dataset.onboardingEnd)) === "services");
    await h.druk("^Later, naar je dashboard$", "[data-onboarding-card] button"); t.goed("Later: het dashboard, met de startlijst", await h.lijst()); await h.dicht();

    h = await ga(klembord.werkt); p = h.p; await h.druk("", "[data-onboarding-card] .btn-primary"); for (const [i, x] of [[0, "Gellak"], [1, "35"]]) await p.evaluate((i, x) => { const e = [...document.querySelectorAll("[data-onboarding-card] input")][i]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, x); e.dispatchEvent(new Event("input", { bubbles: true })); }, i, x);
    await h.druk("", "[data-onboarding-card] .btn-primary:not([data-onboarding-pricelist-open])"); await wacht(500); t.goed("behandeling zelf ingevuld", h.S.diensten.length === 1 && h.S.diensten[0].price === 35, JSON.stringify(h.S.diensten)); await naarEind(h, true); eind = await h.tekstVan("[data-onboarding-end]"); t.goed("met behandelingen: je salon is klaar, met de link", /Je salon is klaar!/.test(eind) && /vellu.cc\/voorbeeldsalon/.test(eind) && /Kopieer link/i.test(eind) && /Bekijk pagina/i.test(eind) && /Naar je dashboard/i.test(eind), eind); await h.plaat("eind-met");
    await p.click("[data-onboarding-copy]"); await wacht(400); t.goed("link gekopieerd", (await plak(p)) === "vellu.cc/voorbeeldsalon" && /Gekopieerd/i.test(await h.tekstVan("[data-onboarding-end]")), await plak(p)); await p.click("[data-onboarding-finish]"); t.goed("en dat telt op de startlijst", (await h.lijst()) && !/share/.test(await h.stappen()), await h.stappen()); await h.dicht();

    h = await ga(undefined, "/owner?tab=services&pricelist=1"); p = h.p; t.goed("via de link uit de mail: meteen bij het inlezen", await h.wachtOp("[data-onboarding-card] [data-price-import]"), await h.tekstVan("[data-onboarding-card]")); await h.druk("^Liever zelf invoeren$", "[data-onboarding-card] button"); await naarEind(h); await h.druk("^Later, naar je dashboard$", "[data-onboarding-card] button"); await h.lijst(); t.goed("daarna het dashboard, niet nog eens hetzelfde venster", (await h.er(LIJST)) && !(await h.er("[data-price-import-modal]"))); await h.dicht();
    // Een andere link, terwijl de introductie nog openstaat: eerst die, dan de plek uit de mail, zonder rondleiding erover.
    for (const [vraag, plek] of [["tab=addappt", "[data-addappt-noservices]"], ["tab=meldingen", "#set-meldingen"]]) {
      h = await ga(() => { for (const k of Object.keys(localStorage)) if (/^vellu_tour/.test(k)) localStorage.removeItem(k); }, "/owner?" + vraag); await naarEind(h); await h.druk("^Later, naar je dashboard$", "[data-onboarding-card] button"); t.goed(`${vraag} na de introductie`, await h.wachtOp(plek)); await wacht(900); t.goed("en geen rondleiding erover", !(await h.er("[data-app-tour]"))); await h.dicht();
    }
  }),

  ...twee("de links uit de mails", async (t, o) => {
    const ga = async (vraag, salon = {}) => { const h = await begin(t, { ...o, adres: "/owner?" + vraag }, salon); await h.wachtOp(KLAAR, 40000); await wacht(500); return h; }, schoon = (p) => p.evaluate(() => location.pathname + location.search);
    let h = await ga("tab=addappt"); t.goed("addappt: agenda met het venster open", (await h.wachtOp("[data-client-mode]")) && /owner:agenda/.test(await h.p.evaluate(() => history.state?.vl)) && (await schoon(h.p)) === "/owner", `${await h.p.evaluate(() => history.state?.vl)} ${await schoon(h.p)}`); await h.dicht();
    h = await ga("tab=addappt", { diensten: false }); t.goed("addappt zonder behandelingen: zegt wat er eerst moet", await h.wachtOp("[data-addappt-noservices]")); await h.p.evaluate(() => document.querySelector("[data-addappt-noservices] button").click()); await wacht(600); t.goed("en brengt je erheen", /instellingen\/diensten/.test(await tabblad(h.p)) && !(await h.er("[data-client-mode]")), await tabblad(h.p)); await h.dicht();
    h = await ga("tab=meldingen"); const boven = () => h.p.evaluate(() => document.querySelector("#set-meldingen")?.getBoundingClientRect().top ?? 9999); const daar = async () => (await boven()) > -20 && (await boven()) < 560; await totdat(daar, 8000); await wacht(800); t.goed("meldingen: Planning, bij Meldingen & agenda (het laatste blok, dus niet altijd bovenaan)", /instellingen\/planning/.test(await tabblad(h.p)) && (await daar()) && (await schoon(h.p)) === "/owner", `${await tabblad(h.p)} ${await boven()} ${await schoon(h.p)}`); await h.dicht();
    h = await ga("tab=import"); t.goed("import: afspraken importeren", await h.wachtOp("[data-appt-import]")); await h.dicht();
    h = await ga("tab=services&pricelist=1", { diensten: false }); t.goed("services: prijslijst inlezen", (await h.wachtOp("[data-price-import-modal]")) && /instellingen\/diensten/.test(await tabblad(h.p)), await tabblad(h.p)); await h.dicht();
    h = await ga("tab=salon&look=1"); const stijl = () => h.p.evaluate(() => document.querySelector("[data-settings-look]")?.getBoundingClientRect().top ?? 9999); await totdat(async () => Math.abs(await stijl()) < 260, 8000); t.goed("salon: bij je stijl", /instellingen\/salon/.test(await tabblad(h.p)) && Math.abs(await stijl()) < 260, `${await tabblad(h.p)} ${await stijl()}`); await h.dicht();
  }),

  // Groet en "Wat is er nieuw" komen pas als het venster uit de mail weer dicht is.
  "start: niets schuift over het venster uit de mail": { doe: async (t) => {
    const nieuws = () => localStorage.setItem("vellu_release_seen_11111111-1111-4111-8111-111111111111", "2026-01-01");
    const groet = () => { const Echt = Date; window.Date = class extends Echt { constructor(...a) { if (a.length) super(...a); else super("2027-01-03T12:00:00"); } }; localStorage.setItem("groet_testen", "1"); localStorage.removeItem("vellu_greeting_seen_11111111-1111-4111-8111-111111111111"); };
    const boven = (p) => p.evaluate(() => (document.querySelector("[data-greeting]") ? "groet" : [...document.querySelectorAll("[role=dialog]")].some((e) => /Wat is er nieuw/.test(e.getAttribute("aria-label") || "")) ? "nieuws" : "niets"));
    for (const [wat, opstart] of [["nieuws", nieuws], ["groet", groet]]) for (const [vraag, sel] of [["tab=addappt", "[data-client-mode]"], ["tab=import", "[data-appt-import]"], ["tab=services&pricelist=1", "[data-price-import-modal]"]]) {
      const h = await begin(t, { apparaat: "iphone", adres: "/owner?" + vraag, opstart }, { doe: (S) => { S.profiel.created_at = "2026-05-01T10:00:00Z"; } }), p = h.p; await h.wachtOp(sel, 40000); await wacht(1500); t.goed(`${vraag}: geen ${wat} eroverheen`, (await h.er(sel)) && (await boven(p)) === "niets", await boven(p));
      if (vraag !== "tab=addappt") { await h.dicht(); continue; }
      await p.evaluate((s) => document.querySelector(s).closest('[style*="position: fixed"]').click(), sel); t.goed(`venster dicht: dan ${wat}`, await totdat(async () => (await boven(p)) === wat, 5000), await boven(p)); await h.dicht();
    }
  } },

  "start: de links op een saloncomputer die op slot staat": { doe: async (t) => {
    const ga = async (vraag, salon) => { const h = await begin(t, {}, salon); await h.p.evaluate((k, v) => localStorage.setItem(k, v), "vellu_salon_pc_" + h.S.uid, JSON.stringify({ salt: "a1", hash: createHash("sha256").update("a1:2468").digest("hex"), since: new Date().toISOString() })); await h.p.goto(t.basis + "/owner?" + vraag, { waitUntil: "domcontentloaded" }); await h.wachtOp(KLAAR, 40000); await wacht(700); return h; }, pin = async (p) => { await p.waitForSelector("[data-pin-input]", { timeout: 5000 }); await p.type("[data-pin-input]", "2468"); await wacht(900); };
    let h = await ga("tab=addappt", { diensten: false }), p = h.p; t.goed("op slot: geen startlijst, wel het venster", !(await h.er(LIJST)) && (await h.wachtOp("[data-addappt-noservices]"))); await p.evaluate(() => document.querySelector("[data-addappt-noservices] button").click()); await wacht(500); t.goed("Naar je behandelingen: eerst de pincode", (await h.er("[data-pin-input]")) && !/instellingen/.test(await tabblad(p))); await pin(p);
    t.goed("en dan ook echt bij je behandelingen, zonder venster erover", /instellingen\/diensten/.test(await tabblad(p)) && !(await h.er("[data-client-mode]")), `${await tabblad(p)} ${await h.er("[data-client-mode]")}`); await h.dicht();
    h = await ga("tab=meldingen"); p = h.p; t.goed("meldingen: eerst de pincode", await h.wachtOp("[data-pin-input]")); await pin(p); const boven = () => p.evaluate(() => document.querySelector("#set-meldingen")?.getBoundingClientRect().top ?? 9999); t.goed("en dan Planning, bij Meldingen & agenda", (await totdat(async () => (await boven()) < 560, 8000)) && /instellingen\/planning/.test(await tabblad(p)), `${await tabblad(p)} ${await boven()}`); await h.dicht();
  } },

  ...twee("afspraken toevoegen", async (t, o) => {
    const echt = (S) => { S.rijen.appointments = S.afspraken; }, zet = (p, wat, naam) => p.evaluate((r, w) => { const e = [...document.querySelectorAll("input")].find((x) => x.getBoundingClientRect().width > 0 && new RegExp(r, "i").test(x.placeholder)); if (!e) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, w); e.dispatchEvent(new Event("input", { bubbles: true })); return true; }, naam, wat);
    const modus = (p) => p.evaluate(() => (document.querySelector("[data-client-mode-new=on]") ? "nieuw" : document.querySelector("[data-client-mode=on]") ? "bestaand" : "geen venster"));
    let h = await begin(t, o, { doe: echt }), p = h.p; await h.lijst(); await h.doe("appt"); t.goed("nog geen klanten: meteen Nieuwe klant", await totdat(async () => (await modus(p)) === "nieuw", 6000), await modus(p));
    await p.evaluate(() => document.querySelector("[data-client-mode]").click()); await wacht(900); t.goed("zelf teruggezet: dat blijft", (await modus(p)) === "bestaand", await modus(p)); await p.evaluate(() => document.querySelector("[data-client-mode-new]").click()); await wacht(200);
    // Een echte afspraak erin zetten.
    const kies = (r) => p.evaluate((r) => { const s = [...document.querySelectorAll("select")].find((x) => x.getBoundingClientRect().width > 0 && [...x.options].some((o) => new RegExp(r, "i").test(o.textContent))); if (!s) return false; s.value = [...s.options].find((o) => new RegExp(r, "i").test(o.textContent)).value; s.dispatchEvent(new Event("change", { bubbles: true })); return true; }, r);
    const vul = async (naam, mail, tijd) => { await kies("Manicure"); await wacht(300); await p.evaluate(() => { const e = [...document.querySelectorAll("input[type=date]")].find((x) => x.getBoundingClientRect().width > 0); const d = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10); if (e && !e.value.startsWith(window.__dag || "x")) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, d); e.dispatchEvent(new Event("input", { bubbles: true })); window.__dag = d; } }); await wacht(600); await kies("^" + tijd); await wacht(200); await zet(p, naam, "naam|name"); await zet(p, mail, "mail|@"); await wacht(200); };
    const bewaar = async () => { await h.druk("^Bevestigen$"); return h.wachtOp("[data-addappt-another]", 9000); };
    // Haar bestaande afspraken overzetten zonder dat klanten een mail krijgen: dat vinkje blijft ook bij de volgende uit.
    const vinkje = () => p.evaluate(() => [...document.querySelectorAll("label")].find((x) => /Stuur bevestiging naar de klant/.test(x.textContent)).querySelector("input").checked), tikVinkje = () => p.evaluate(() => [...document.querySelectorAll("label")].find((x) => /Stuur bevestiging naar de klant/.test(x.textContent)).querySelector("input").click()), gemaild = () => (h.S.functies || []).filter((x) => x.naam === "send-emails" && x.wat.type === "booking_confirmation").map((x) => JSON.stringify(x.wat));
    t.goed("bevestiging staat eerst aan", await vinkje()); await tikVinkje(); await wacht(150);
    await vul("Klant Een", "een@example.test", "11:00"); t.goed("afspraak opgeslagen, met Nog een afspraak", await bewaar(), (await h.tekstVan(VENSTER)).slice(0, 600)); await h.plaat("nog-een"); const gekozen = await p.evaluate(() => window.__dag);
    await p.click("[data-addappt-another]"); await wacht(900); const leeg = await p.evaluate(() => ({ dag: [...document.querySelectorAll("input[type=date]")].find((x) => x.getBoundingClientRect().width > 0)?.value, naam: [...document.querySelectorAll("input")].filter((x) => x.getBoundingClientRect().width > 0 && /naam|name|mail/i.test(x.placeholder)).map((x) => x.value).join("") })); t.goed("leeg formulier, zelfde dag, weer Nieuwe klant", leeg.dag === gekozen && leeg.naam === "" && (await modus(p)) === "nieuw", JSON.stringify({ ...leeg, gekozen, modus: await modus(p) })); t.goed("het vinkje voor de bevestiging staat nog uit", !(await vinkje()));
    await p.evaluate(() => document.querySelector("[data-client-mode]").click()); await wacht(300); t.goed("de klant van net staat in de lijst", /Klant Een/.test(await h.tekstVan(VENSTER)), (await h.tekstVan(VENSTER)).slice(0, 400)); await p.evaluate(() => document.querySelector("[data-client-mode-new]").click()); await wacht(200);
    await vul("Klant Twee", "twee@example.test", "14:00"); t.goed("tweede ook opgeslagen", await bewaar()); await wacht(500); t.goed("geen van beide klanten kreeg een bevestiging", gemaild().length === 0, gemaild().join()); await p.click("[data-addappt-close]"); await wacht(400); t.goed("twee afspraken, dicht", !(await h.er("[data-client-mode]")) && h.S.rijen.appointments.length === 2, h.S.rijen.appointments.length); t.goed("teller op de startlijst loopt mee", /2 van 4/.test(await h.tekstVan("[data-start-step=appts]")), await h.tekstVan("[data-start-step=appts]"));
    await h.doe("appt"); await wacht(900); t.goed("venster opnieuw geopend: bevestiging weer aan", await vinkje()); await p.evaluate(() => document.querySelector("[data-client-mode-new]").click()); await vul("Klant Drie", "drie@example.test", "16:00"); await bewaar(); t.goed("en dan gaat er wel een uit", await totdat(() => gemaild().length === 1, 5000), gemaild().join()); await h.dicht();
    h = await begin(t, o, { n: 1 }); p = h.p; await h.lijst(); await h.doe("appt"); await wacht(1500); t.goed("wel klanten: gewoon kiezen uit de lijst", (await modus(p)) === "bestaand", await modus(p)); await h.dicht();
    h = await begin(t, o, { doe: (S) => { S.leesfout = (tabel, u) => tabel === "manual_clients" && /phone/.test(u.searchParams.get("select") || ""); } }); p = h.p; await h.lijst(); await h.doe("appt"); await wacht(1800); t.goed("klantenlijst niet geladen: niet omzetten", (await modus(p)) === "bestaand", await modus(p)); await h.dicht();
  }),

  "start: Vellu op je telefoon zetten": { doe: async (t) => {
    const balk = (p) => p.evaluate(() => [...document.querySelectorAll("button")].some((b) => /^(Installeer|Instalar|Install)$/i.test(b.textContent.trim()) && b.getBoundingClientRect().width > 0));
    const h = await begin(t, { apparaat: "iphone", taal: "es" }, { n: 1 }), p = h.p; await h.lijst(); t.goed("balk in het Spaans", (await totdat(() => balk(p), 8000)) && (await p.evaluate(() => !!document.querySelector("button[aria-label=Cerrar]")))); await h.druk("^Instalar$"); const uitleg = await h.tekstVan("[data-ios-guide]");
    t.goed("uitleg in het Spaans, met drie stappen", /En 3 pasos/.test(uitleg) && /Toca el botón Compartir Abajo en Safari. ¿No lo ves\? Toca primero los tres puntos/.test(uitleg) && /Listo/i.test(uitleg) && !/Share|Tap|Install the/.test(uitleg), uitleg); await h.plaat("uitleg-es");
    await h.druk("^Listo$", "[data-ios-guide] button"); t.goed("Klaar: balk weg", !(await balk(p))); await h.thuis(); await wacht(2800); t.goed("na herladen nog weg", !(await balk(p)));
    const later = (dagen) => p.evaluate((d) => { const k = "vellu_install_dismissed_owner_until"; localStorage.setItem(k, String(Number(localStorage.getItem(k)) - d * 864e5)); }, dagen); await later(6); await h.thuis(); await wacht(2800); t.goed("na zes dagen ook nog", !(await balk(p))); await later(1.1); await h.thuis(); t.goed("na een week staat hij er weer", await totdat(() => balk(p), 8000));
    await p.evaluate(() => document.querySelector("button[aria-label=Cerrar]").click()); await wacht(300); t.goed("kruisje: weg", !(await balk(p)) && (await p.evaluate(() => localStorage.getItem("vellu_install_dismissed_owner"))) === "true"); await h.dicht();
    // Voor een teamlid blijft Klaar voorgoed, zoals het was. (Klanten zien deze balk niet meer.)
    const m = await openTeamlid(t, { apparaat: "iphone" }), q = m.p, tik = (r) => q.evaluate((r) => [...document.querySelectorAll("button")].find((b) => new RegExp(r, "i").test(b.textContent.trim()) && b.getBoundingClientRect().width > 0)?.click(), r);
    t.goed("teamlid: balk staat er", await totdat(() => balk(q), 8000)); await tik("^Installeer$"); await wacht(400); await tik("^Klaar$"); await wacht(300); t.goed("teamlid: Klaar is voorgoed", !(await balk(q)) && (await q.evaluate(() => localStorage.getItem("vellu_install_dismissed_staff") + localStorage.getItem("vellu_install_dismissed_staff_until"))) === "truenull", await q.evaluate(() => JSON.stringify(Object.keys(localStorage)))); await m.dicht();
  } },

  // Enkelvoud, en in het Spaans één naam voor de rondleiding, met Spaanse knoppen.
  "start: één afspraak, en de rondleiding in het Spaans": { doe: async (t) => {
    for (const [taal, tekst] of [["nl", "Exporteer 1 afspraak"], ["en", "Export 1 appointment"], ["es", "Exportar 1 cita"]]) { const h = await begin(t, { taal, apparaat: "iphone" }, { n: 1 }); await h.nav("agenda"); await h.wachtOp("[data-cal-export]"); const x = await h.p.$eval("[data-cal-export]", (e) => e.textContent.replace(/\s+/g, " ").trim()); t.goed(`agenda, ${taal}: ${tekst}`, x.split(" · ")[0] === tekst, x); await h.dicht(); }
    const h = await begin(t, { taal: "es", apparaat: "iphone" }, { n: 1 }), p = h.p, kaart = () => h.tekstVan("[data-app-tour] [role=dialog]"); await h.lijst(); await h.doe("tour"); await h.wachtOp("[data-app-tour]"); let x = await kaart(); t.goed("knoppen in het Spaans", /Visita guiada/i.test(x) && /Saltar/.test(x) && /Siguiente/.test(x) && !/Skip|Next|Tour\b/.test(x), x); await h.plaat("rondleiding-es");
    for (let i = 0; i < 14 && !/Empezar/.test(x); i++) { await p.keyboard.press("ArrowRight"); await wacht(350); x = await kaart(); } t.goed("zegt waar je hem terugvindt", /la visita guiada en Ajustes, en Suscripción\./.test(x), x); t.goed("laatste stap: Empezar en Atrás, en het past", /Atrás/.test(x) && /Empezar/.test(x) && !/Back|Done|Saltar|Get started/.test(x) && (await p.evaluate(() => { const d = document.querySelector("[data-app-tour] [role=dialog]"); return d.scrollWidth <= d.clientWidth; })), x); await p.keyboard.press("Escape"); await wacht(300);
    await p.goto(t.basis + "/owner?tab=billing", { waitUntil: "domcontentloaded" }); await h.wachtOp("#set-tour", 40000); t.goed("en daar heet hij ook zo", /Visita guiada/i.test(await h.tekstVan("#set-tour")), await h.tekstVan("#set-tour")); await h.dicht();
  } },

  // Eén rij mislukt en één is al voorbij: enkelvoud, in het Spaans (daar verandert het hele woord).
  "start: importeren met precies één": { doe: async (t) => {
    const map = mkdtempSync(join(tmpdir(), "vellu-import-")), pad = join(map, "lijst.csv"), d = (n) => datum(n).split("-").reverse().join("-"); writeFileSync(pad, `Datum;Tijd;Klant;E-mail;Behandeling;Duur;Prijs\n${d(5)};10:00;Klant Een;een@example.test;Manicure;60;40\n${d(-20)};11:00;Klant Twee;twee@example.test;Manicure;60;40\n`);
    try {
      const h = await begin(t, { taal: "es" }, { doe: (S) => { S.weiger = "appointments"; } }), p = h.p; await h.lijst(); await h.doe("import"); await (await p.$("[data-appt-import] input[type=file]")).uploadFile(pad); await wacht(1500);
      for (let i = 0; i < 4 && !(await h.er("[data-appt-import-done]")); i++) { const x = await h.tekstVan("[data-appt-import]"); if (/ya pasada/.test(x)) t.goed("één al voorbij", /1 ya pasada\b/.test(x), x); await p.evaluate(() => [...document.querySelectorAll("[data-appt-import] .btn-primary")].filter((e) => e.getBoundingClientRect().width > 0 && !e.disabled).at(-1)?.click()); await wacht(1200); }
      const x = await h.tekstVan("[data-appt-import-done]"); t.goed("één niet opgeslagen", /1 cita no se guardó\./.test(x), x || (await h.tekstVan("[data-appt-import]"))); await h.dicht();
    } finally { rmSync(map, { recursive: true, force: true }); }
  } },

  ...Object.fromEntries([["en", "laptop"], ["es", "iphone"], ["nl", "iphone", true]].map(([taal, apparaat, donker]) => [`start: in het ${{ en: "Engels", es: "Spaans", nl: "donker" }[taal]}`, { doe: async (t) => {
    const h = await begin(t, { taal, apparaat, donker }, { n: 1 }), p = h.p, W = { en: ["Getting started", "1 of 5 done", "Add your own appointments", "Or take the tour first"], es: ["Primeros pasos", "1 de 5 pasos listos", "Agrega tus propias citas", "O haz primero la visita guiada"], nl: ["Aan de slag", "1 van 5 klaar", "Zet je eigen afspraken erin", "Of bekijk eerst de rondleiding"] }[taal];
    await h.lijst(); const x = await h.tekstVan(LIJST); t.goed("teksten in de goede taal", W.every((w) => x.includes(w)), x); if (taal !== "nl") t.goed("geen Nederlands ertussen", !/\b(je|van|afspraken|klanten|Delen|Later:? openings)\b/.test(x), x);
    for (const s of ["clients", "phone", "share"]) { await h.kies(s); t.goed(`${s} past in beeld`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("[data-welcome-checklist] button")].every((b) => b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().right <= innerWidth))); }
    t.goed("geen pijltjes of vinkjes als tekst", !/[→←✓✔★☆•]/.test(await h.tekstVan(LIJST))); await h.plaat("lijst"); await h.dicht();
  } }])),
};
