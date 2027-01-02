// De terugpijl van de browser (src/tabHistory.js): terug is het vorige scherm,
// niet de homepage. Faisal 01-01: "instead of going back from calendar to
// analytics it goes back to the home page of vellu".
import { open, totdat, wacht } from "./lib.mjs";
import { alsTeamlid } from "./medewerker.mjs";
import { beheerGegevens } from "./beheer-gegevens.mjs";

const plek = (p) => p.evaluate(() => `${location.pathname} ${history.state?.vl ?? "-"} ${history.state?.vln ?? "-"}`);
// Wat staat er echt in beeld?
const beeld = (p) => p.evaluate(() => {
  const ziet = (s) => [...document.querySelectorAll(s)].some((e) => e.getBoundingClientRect().width > 0), open = (s) => [...document.querySelectorAll(s)].find((e) => e.getAttribute("aria-selected") === "true")?.textContent.trim() ?? "";
  if (ziet("[data-tour=settings-tabs]")) return "instellingen";
  if (ziet("[role=tablist][aria-label=Analytics]")) return "analytics " + open("[role=tablist][aria-label=Analytics] [role=tab]");
  if (ziet("[data-kassa-tabs], [data-kassa-products]")) return "kassa " + (document.querySelector("[data-kassa-tab][aria-selected=true]")?.dataset.kassaTab ?? "");
  if (ziet("[data-client-profile]") && !ziet("[data-client-list]")) return "klantprofiel";
  if (ziet("[data-client-list]")) return "klanten";
  if (ziet("[data-day-chip], [data-week-timegrid], [data-agenda-period-stats]")) return "agenda";
  return ziet(".at-show-phone") ? "homepage" : "anders";
});
const wordt = (p, wat) => totdat(async () => (await beeld(p)) === wat, 6000);
const ga = async (p, n) => { await p.evaluate((n) => history.go(n), n); await wacht(450); };
const VENSTER = '[style*="position: fixed"][style*="inset: 0"]';
const er = (p, sel) => p.evaluate((s) => !!document.querySelector(s), sel);

// Begint op de homepage, zoals een salon dat doet. Zo is te zien of terug daarheen springt.
const begin = async (t, o = {}) => {
  const h = await open(t, { scherm: "terug", adres: "/", ...o }), p = h.p; await wacht(700); if (o.eerst) await p.evaluate(o.eerst);
  await p.evaluate((naar) => { history.pushState({ usr: null, key: "test", idx: (history.state?.idx ?? 0) + 1 }, "", naar); dispatchEvent(new PopStateEvent("popstate", { state: history.state })); }, o.naar || "/owner");
  await p.waitForSelector(o.klaar || "[data-tour=nav-more], [data-tour=nav-instellingen]", { timeout: 40000 }); await wacht(900);
  return Object.assign(h, {
    druk: async (r, in_ = "button, [role=tab], [role=button]") => { const ok = await p.evaluate((r, s) => { const e = [...document.querySelectorAll(s)].find((x) => x.getBoundingClientRect().width > 0 && new RegExp(r, "i").test(x.textContent.trim())); e?.click(); return !!e; }, r, in_); if (!ok) t.goed(`knop ${r} gevonden`, false); await wacht(450); },
    tab: async (r) => { await h.druk(r, "[data-tour=settings-tabs] button, [data-tour=settings-tabs] [role=tab]"); },
  });
};
const metTeam = (S) => { S.team = [{ id: "m1", name: "Stylist Een", role: "Nagels", email: "een@example.test", owner_id: S.uid, active: true, position: 0, staff_services: [], staff_service_prices: [] }]; S.rpc = { my_salon_computers: () => [], salon_computer_seen: true, salon_computer_off: true }; };
const klant = (S) => { S.klanten = [{ id: "k1", owner_id: S.uid, name: "Testklant", email: "klant@example.test", phone: "" }]; S.rijen = { ...S.rijen, clients: S.klanten }; };

const rondje = (o) => async (t) => {
  const h = await begin(t, o), p = h.p, en = o.taal === "en", KL = en ? "Clients" : "Klanten";
  await h.druk("^\\+? ?(Afspraak toevoegen|Booking)$"); t.goed("eerste scherm: venster open", await er(p, VENSTER)); await ga(p, -1); t.goed("terug op het eerste scherm: venster dicht, niet naar de homepage", !(await er(p, VENSTER)) && (await plek(p)) === "/owner owner:dashboard 0", `${await beeld(p)} ${await plek(p)}`);
  await h.nav("agenda"); await h.nav("analytics"); await h.druk(`^${KL}$`, "[role=tablist][aria-label=Analytics] [role=tab]"); await h.nav("agenda"); await h.nav("instellingen"); await h.tab(en ? "^Services" : "^Diensten"); await h.nav("kassa");
  t.goed("zeven stappen verder", (await plek(p)) === "/owner owner:kassa/sell 7", await plek(p));
  await ga(p, -1); t.goed("terug naar Instellingen, hetzelfde tabblad", (await beeld(p)) === "instellingen" && (await plek(p)).endsWith("instellingen/diensten 6"), await plek(p));
  await ga(p, -1); t.goed("terug naar het vorige tabblad", (await beeld(p)) === "instellingen" && (await plek(p)).endsWith("instellingen/salon 5"), await plek(p));
  await ga(p, -1); t.goed("van Agenda", (await beeld(p)) === "agenda", await beeld(p));
  await ga(p, -1); t.goed("terug naar Analytics, op Klanten", (await beeld(p)) === "analytics " + KL, await beeld(p)); await h.plaat("analytics");
  await ga(p, 1); t.goed("vooruit werkt ook", (await beeld(p)) === "agenda", await beeld(p)); await ga(p, -1);
  await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForSelector("[data-tour=nav-more], [data-tour=nav-instellingen]", { timeout: 40000 }); await wacht(900);
  t.goed("verversen: zelfde scherm", (await beeld(p)) === "analytics " + KL, await beeld(p)); await ga(p, -1); t.goed("en terug werkt daarna nog", /^analytics/.test(await beeld(p)) && (await beeld(p)) !== "analytics " + KL, await beeld(p));
  await ga(p, -1); t.goed("agenda", (await beeld(p)) === "agenda", await beeld(p));
  await h.nav("kassa"); t.goed("nieuwe stap vanaf hier", (await plek(p)).endsWith("kassa/sell 2"), await plek(p)); await ga(p, -2); t.goed("twee tegelijk: het dashboard", (await plek(p)) === "/owner owner:dashboard 0", await plek(p));
  await ga(p, -1); t.goed("pas vanaf het eerste scherm naar de homepage", await wordt(p, "homepage"), await beeld(p)); await ga(p, 1); await p.waitForSelector("[data-tour=nav-more], [data-tour=nav-instellingen]", { timeout: 40000 }); t.goed("en weer vooruit: de app", /owner:dashboard 0/.test(await plek(p)), await plek(p));
  await h.dicht();
};

export const delen = {
  "terug: scherm voor scherm op de laptop": { doe: rondje({ apparaat: "laptop" }) },
  "terug: scherm voor scherm op de telefoon": { doe: rondje({ apparaat: "iphone", taal: "en", donker: true }) },

  "terug: eerst het venster dicht, het scherm blijft": { doe: async (t) => {
    const h = await begin(t, { vooraf: klant }), p = h.p; await h.nav("klanten"); await h.nav("agenda"); const hier = await plek(p);
    await h.druk("Afspraak"); const V = VENSTER; t.goed("venster open", await er(p, V)); await ga(p, -1); t.goed("terug sluit het venster", !(await er(p, V)) && (await beeld(p)) === "agenda" && (await plek(p)) === hier, await plek(p));
    await p.evaluate(() => document.querySelector("[data-day-appt], [data-week-appt]")?.click()); await wacht(500); t.goed("afspraak open", await er(p, "[data-appt-sheet]"));
    await h.druk("^(Bewerk|Wijzig|Aanpassen)", "[data-appt-sheet] button"); const n = await p.evaluate((V) => document.querySelectorAll(V).length, V); t.goed("twee vensters boven elkaar", n === 2, n);
    await ga(p, -1); t.goed("terug sluit alleen het bovenste", (await p.evaluate((V) => document.querySelectorAll(V).length, V)) === 1); await ga(p, -1); t.goed("daarna het andere", !(await er(p, V)) && (await plek(p)) === hier, await plek(p));
    await h.druk("Afspraak"); await p.evaluate(() => { history.back(); setTimeout(() => history.back(), 15); }); await wacht(900); t.goed("twee keer snel achter elkaar: niet de app uit", (await plek(p)).startsWith("/owner owner:") && !(await er(p, V)), await plek(p));
    for (const s of ["dashboard", "agenda", "kassa", "klanten", "facturen"]) await h.nav(s); await ga(p, -3); const midden = await plek(p); await h.druk("Afspraak"); t.goed("weer een venster, met drie stappen vooruit", (await er(p, V)) && /agenda/.test(midden), midden);
    await p.evaluate(() => { const vast = (ms) => { const e = performance.now() + ms; while (performance.now() < e); }; for (const ms of [0, 120, 240]) setTimeout(() => { history.back(); vast(60); }, ms); }); await wacht(1600); t.goed("drie keer snel: niet vooruit gesprongen, niet de app uit", !(await er(p, V)) && +(await plek(p)).split(" ").at(-1) <= +midden.split(" ").at(-1) && (await plek(p)).startsWith("/owner owner:"), await plek(p));
    await h.nav("dashboard"); await h.nav("klanten"); await h.druk("^(\\+ ?)?(Klant toevoegen|Nieuwe klant|Klant)$"); t.goed("klant toevoegen open", await er(p, V));
    await p.evaluate((V) => { const e = document.querySelector(V + " input"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, "Nieuwe Klant"); e.dispatchEvent(new Event("input", { bubbles: true })); }, V); h.S.traag = 2500; await h.druk("^(Opslaan|Toevoegen|Klant toevoegen)$", V + " button");
    await ga(p, -1); t.goed("tijdens het opslaan blijft het venster staan", (await er(p, V)) && (await beeld(p)) === "klanten"); t.goed("en daarna gaat hij dicht", await totdat(async () => !(await er(p, V)), 6000)); h.S.traag = 0; await wacht(300);
    await ga(p, -1); t.goed("terug naar het dashboard", (await plek(p)).includes("owner:dashboard"), await plek(p)); await h.dicht();
  } },

  "terug: bijzondere vensters": { doe: async (t) => {
    const h = await begin(t, { taal: "en" }), p = h.p; await h.nav("instellingen"); await h.tab("^Services");
    await h.klik("[data-services-pricelist]"); await wacht(500); t.goed("prijslijst open", await er(p, "[data-price-import-modal]")); await ga(p, -1); t.goed("terug sluit de prijslijst", !(await er(p, "[data-price-import-modal]")) && (await beeld(p)) === "instellingen");
    await h.klik("[data-stock-count-open]"); await p.waitForSelector("[data-count-start]", { timeout: 8000 }); await h.klik("[data-count-start]"); await wacht(600); await h.rij(0); t.goed("tellen: product open", await h.kaart()); await ga(p, -1); t.goed("terug: eerst het product dicht", !(await h.kaart()) && (await er(p, "[data-stock-count]")));
    await ga(p, -1); t.goed("daarna Voorraad tellen dicht", !(await er(p, "[data-stock-count]")) && (await beeld(p)) === "instellingen");
    await h.tab("^(Subscription|Plan|Billing)"); await h.druk("^Cancel$"); t.goed("opzegvenster open", await er(p, "[data-cancel-modal]")); await ga(p, -1);
    t.goed("terug bij opzeggen: dicht, en er is niets opgezegd", !(await er(p, "[data-cancel-modal]")) && !(h.S.functies || []).some((x) => /cancel/.test(x.naam)), JSON.stringify(h.S.functies));
    const voor = await plek(p); await h.druk("^Start the tour$"); const stap = () => p.evaluate(() => document.querySelector("[data-app-tour]")?.dataset.appTour ?? "weg"); t.goed("rondleiding open", (await stap()) === "0", await stap());
    await p.keyboard.press("ArrowRight"); await wacht(400); await p.keyboard.press("ArrowRight"); await wacht(500); t.goed("twee stappen verder", (await stap()) === "2", await stap()); await ga(p, -1); t.goed("terug: vorige stap van de rondleiding", (await stap()) === "1", await stap());
    await ga(p, -1); await ga(p, -1); t.goed("vanaf de eerste stap: rondleiding dicht, nog in de app", (await stap()) === "weg" && (await plek(p)).startsWith("/owner owner:"), voor + " > " + (await plek(p))); await h.dicht();
  } },

  "terug op de telefoon: meer-menu, klantprofiel, chat, bovenaan": { doe: async (t) => {
    const h = await begin(t, { apparaat: "iphone", vooraf: klant }), p = h.p; await h.nav("agenda"); await h.klik("[data-tour=nav-more]"); await wacht(400); t.goed("meer-menu open", await er(p, "[data-more-sheet]")); await ga(p, -1); t.goed("terug sluit het menu", !(await er(p, "[data-more-sheet]")) && (await beeld(p)) === "agenda");
    await h.nav("klanten"); await h.druk("Testklant", "[data-client-list] *"); await wacht(400); t.goed("klantprofiel open", (await beeld(p)) === "klantprofiel", await beeld(p)); await ga(p, -1); t.goed("terug naar de lijst", (await beeld(p)) === "klanten", await beeld(p));
    await p.evaluate(() => window.dispatchEvent(new Event("vellu-open-chat"))); await wacht(500); t.goed("chat open", await er(p, "[data-support-chat]")); await ga(p, -1); t.goed("terug sluit de chat", !(await er(p, "[data-support-chat]")) && (await beeld(p)) === "klanten");
    await h.nav("dashboard"); await h.druk("^\\+ Afspraak$"); await p.evaluate(() => window.dispatchEvent(new Event("vellu-open-chat"))); await wacht(500); await ga(p, -1); t.goed("chat over een venster: eerst alleen de chat dicht", !(await er(p, "[data-support-chat]")) && (await er(p, VENSTER))); await ga(p, -1); t.goed("dan het venster", !(await er(p, VENSTER)) && (await plek(p)).includes("owner:dashboard"), await plek(p)); await ga(p, -1);
    await h.nav("instellingen"); await p.evaluate(() => { document.querySelector(".vl-app-scroll").scrollTop = 900; }); await wacht(200); await ga(p, -1); t.goed("terug naar Klanten, bovenaan", (await beeld(p)) === "klanten" && (await p.evaluate(() => document.querySelector(".vl-app-scroll").scrollTop)) === 0); await h.dicht();
  } },

  // De stappen van de rondleiding horen bij één stap in de geschiedenis. Ze
  // kwamen op die van de homepage terecht: daarna stond de app op het adres "/".
  "terug tijdens de rondleiding, als allereerste scherm": { doe: async (t) => {
    const h = await begin(t, { vooraf: (S) => { S.afspraken = []; } }), p = h.p, stap = () => p.evaluate(() => document.querySelector("[data-app-tour]")?.dataset.appTour ?? "weg");
    await h.druk("^Of bekijk eerst de rondleiding$", "[data-welcome-checklist] button"); await wacht(900); t.goed("rondleiding open", (await stap()) === "0", await stap());
    for (let i = 0; i < 6; i++) { await p.keyboard.press("ArrowRight"); await wacht(350); } t.goed("bij Instellingen", (await stap()) === "6" && (await plek(p)) === "/owner owner:instellingen/salon 0", `${await stap()} ${await plek(p)}`);
    await ga(p, -1); t.goed("terug: Facturen", (await stap()) === "5" && (await plek(p)) === "/owner owner:facturen 0", `${await stap()} ${await plek(p)}`);
    for (let i = 0; i < 5; i++) await ga(p, -1); t.goed("terug tot het begin", (await stap()) === "0" && (await plek(p)) === "/owner owner:dashboard 0", `${await stap()} ${await plek(p)}`);
    await ga(p, -1); t.goed("rondleiding dicht, nog in de app", (await stap()) === "weg" && (await plek(p)) === "/owner owner:dashboard 0", `${await stap()} ${await plek(p)}`);
    await ga(p, -1); t.goed("dan de homepage, ook echt in beeld", (await wordt(p, "homepage")) && (await plek(p)) === "/ - -", `${await beeld(p)} ${await plek(p)}`); await h.dicht();
  } },
  ...Object.fromEntries(["laptop", "ipad"].map((apparaat) => [`terug met de chat in de hoek: ${apparaat}`, { doe: async (t) => {
    const h = await begin(t, { apparaat, vooraf: klant }), p = h.p, chat = () => er(p, "[data-support-chat=corner]"); await h.nav("klanten"); await h.nav("agenda"); await h.druk("Afspraak");
    await p.evaluate(() => window.dispatchEvent(new Event("vellu-open-chat"))); await wacht(500); t.goed("chat boven een half ingevulde afspraak", (await chat()) && (await er(p, VENSTER)));
    await ga(p, -1); t.goed("terug: alleen de chat dicht", !(await chat()) && (await er(p, VENSTER))); await ga(p, -1); t.goed("dan het venster", !(await er(p, VENSTER)) && (await beeld(p)) === "agenda", await beeld(p));
    await p.evaluate(() => window.dispatchEvent(new Event("vellu-open-chat"))); await wacht(500); await ga(p, -1); t.goed("zonder venster: gewoon het vorige scherm, de chat blijft", (await chat()) && (await beeld(p)) === "klanten", await beeld(p)); await h.dicht();
  } }])),
  "terug en meteen weer vooruit terwijl de homepage nog laadt": { doe: async (t) => {
    const h = await begin(t), p = h.p; await p.setBypassServiceWorker(true); await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForSelector("[data-tour=nav-instellingen]", { timeout: 40000 }); await wacht(900);
    const traag = []; h.S.later = (pad) => { if (!/Landing/.test(pad)) return 0; traag.push(pad); return 2500; };
    await ga(p, -1); t.goed("de homepage laadt nog, de app staat er nog", traag.length > 0 && (await plek(p)).startsWith("/ ") && (await beeld(p)) !== "homepage", `${traag.join()} ${await plek(p)} ${await beeld(p)}`);
    await ga(p, 1); await wacht(3200); t.goed("vooruit: de app blijft staan", (await plek(p)).startsWith("/owner owner:dashboard") && (await er(p, "[data-tour=nav-instellingen]")) && (await beeld(p)) !== "homepage", `${await plek(p)} ${await beeld(p)}`);
    await h.nav("agenda"); await ga(p, -1); t.goed("en terug werkt daarna gewoon", (await plek(p)).startsWith("/owner owner:dashboard"), await plek(p)); h.S.later = null; await ga(p, -1); t.goed("en dan de homepage", await wordt(p, "homepage"), await beeld(p)); await h.dicht();
  } },

  "terug met iets dat niet is opgeslagen": { doe: async (t) => {
    const h = await begin(t), p = h.p, pas = async () => { await p.evaluate(() => { const e = [...document.querySelectorAll("input")].find((x) => x.offsetParent && x.value === "Voorbeeldsalon"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, "Andere naam"); e.dispatchEvent(new Event("input", { bubbles: true })); }); await wacht(300); };
    const vraag = () => er(p, "[data-unsaved-settings]");
    await h.nav("agenda"); await h.nav("instellingen"); const hier = await plek(p); await pas(); await ga(p, -1); t.goed("eerst de vraag, nog niet weg", (await vraag()) && (await beeld(p)) === "instellingen" && (await plek(p)) === hier, await plek(p));
    await ga(p, -1); t.goed("nog een keer terug: de vraag dicht, alles staat er nog", !(await vraag()) && (await beeld(p)) === "instellingen" && (await plek(p)) === hier);
    await ga(p, -1); await h.klik("[data-unsaved-discard]"); await wacht(700); t.goed("niet opslaan: naar de agenda, zonder extra stap", (await beeld(p)) === "agenda" && (await plek(p)).endsWith("agenda 1"), await plek(p));
    await ga(p, 1); t.goed("vooruit: Instellingen, met de oude naam", (await beeld(p)) === "instellingen" && (await p.evaluate(() => [...document.querySelectorAll("input")].some((x) => x.value === "Voorbeeldsalon"))));
    // In één keer de app uit: ook niet ongevraagd naar de homepage.
    await pas(); await ga(p, -3); t.goed("direct de app uit: eerst de vraag", (await vraag()) && (await beeld(p)) === "instellingen" && (await plek(p)) === hier, `${await beeld(p)} ${await plek(p)}`);
    await h.klik("[data-unsaved-stay]"); await wacht(300); t.goed("verder aanpassen: blijft staan", (await beeld(p)) === "instellingen" && !(await vraag()));
    await ga(p, -3); await h.klik("[data-unsaved-discard]"); t.goed("niet opslaan: meteen naar de homepage, niet naar een scherm ertussen", await wordt(p, "homepage"), `${await beeld(p)} ${await plek(p)}`); await h.dicht();
  } },
  "terug vanaf het eerste scherm met iets dat niet is opgeslagen": { doe: async (t) => {
    const h = await begin(t, { eerst: () => { sessionStorage.setItem("vellu_owner_view", JSON.stringify({ view: "instellingen", settingsTab: "salon" })); scrollTo(0, 1800); } }), p = h.p, naam = () => (h.S.geschreven || []).filter((x) => x.tabel === "profiles" && x.wat?.business_name).length;
    t.goed("begint in Instellingen", (await plek(p)) === "/owner owner:instellingen/salon 0", await plek(p)); await p.evaluate(() => { const e = [...document.querySelectorAll("input")].find((x) => x.offsetParent && x.value === "Voorbeeldsalon"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, "Andere naam"); e.dispatchEvent(new Event("input", { bubbles: true })); }); await wacht(300);
    const hoog = () => p.evaluate(() => Math.round(scrollY)); await p.evaluate(() => scrollTo(0, 700)); await wacht(200);
    await ga(p, -1); t.goed("eerst de vraag", (await er(p, "[data-unsaved-settings]")) && (await beeld(p)) === "instellingen", await beeld(p)); t.goed("de pagina verspringt niet", (await hoog()) === 700, await hoog());
    await h.klik("[data-unsaved-stay]"); await wacht(300); t.goed("verder aanpassen: nog op dezelfde plek", (await hoog()) === 700 && !(await er(p, "[data-unsaved-settings]")), await hoog()); await ga(p, -1); await h.klik("[data-unsaved-save]"); t.goed("opslaan: bewaard, en dan naar de homepage", (await wordt(p, "homepage")) && naam() === 1, `${await beeld(p)} ${naam()}x`); await h.dicht();
  } },

  "terug op een saloncomputer: nooit langs de pincode": { doe: async (t) => {
    const h = await begin(t, { vooraf: metTeam }), p = h.p, pin = async (n = 1) => { for (let i = 0; i < n; i++) { await p.waitForSelector("[data-pin-input]", { timeout: 5000 }); await p.type("[data-pin-input]", "2468"); await wacht(600); } };
    await h.nav("analytics"); await h.nav("klanten"); await h.nav("instellingen"); await h.tab("^Team"); await p.waitForSelector("[data-salon-pc-on]", { timeout: 8000 }); await h.klik("[data-salon-pc-on]"); await pin(2); await wacht(600);
    await h.nav("agenda"); await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForSelector("[data-tour=nav-instellingen]", { timeout: 40000 }); await wacht(900); t.goed("op slot, in de agenda", (await beeld(p)) === "agenda" && (await er(p, "[data-nav-locked=analytics]")), await beeld(p));
    const gezien = []; for (let i = 0; i < 7; i++) { await ga(p, -1); if (!(await plek(p)).startsWith("/owner")) break; gezien.push(await beeld(p), (await er(p, "[data-salon-pc-dialog]")) ? "pincode" : "goed"); }
    t.goed("terug laat niets zien dat op slot is", gezien.length > 0 && !gezien.some((x) => /analytics|instellingen|pincode|anders/.test(x)), gezien.join(", ")); await h.dicht();
  } },
  "terug op een saloncomputer: slotscherm, en geen stappen achter de pincode": { doe: async (t) => {
    const h = await begin(t, { vooraf: metTeam }), p = h.p, pin = async (n = 1) => { for (let i = 0; i < n; i++) { await p.waitForSelector("[data-pin-input]", { timeout: 5000 }); await p.type("[data-pin-input]", "2468"); await wacht(600); } };
    await h.nav("instellingen"); await h.tab("^Team"); await p.waitForSelector("[data-salon-pc-on]", { timeout: 8000 }); await h.klik("[data-salon-pc-on]"); await pin(2); await wacht(600);
    await h.nav("agenda"); const n = await plek(p); await h.nav("analytics"); if (await er(p, "[data-pin-input]")) await pin(); await wacht(400); t.goed("analytics open met de pincode", /^analytics/.test(await beeld(p)), await beeld(p));
    await h.nav("agenda"); await h.nav("klanten"); await ga(p, -1); t.goed("terug naar de agenda", (await beeld(p)) === "agenda", `${n} > ${await plek(p)}`); await ga(p, -1); t.goed("niet terug naar Analytics", !/^analytics/.test(await beeld(p)), await beeld(p)); await h.dicht();
  } },

  "terug na uitloggen: niet terug langs elk scherm": { doe: async (t) => {
    const h = await begin(t), p = h.p; for (const s of ["agenda", "klanten", "kassa", "instellingen"]) await h.nav(s);
    await h.druk("^Uitloggen$", "button, div"); await p.waitForSelector("[data-auth-block], input[type=password]", { timeout: 15000 }); await wacht(1200); t.goed("uitgelogd, op het eerste adres", /^\/owner - -$/.test(await plek(p)), await plek(p));
    await ga(p, -1); t.goed("één keer terug: de homepage", await wordt(p, "homepage"), `${await beeld(p)} ${await plek(p)}`); await h.dicht();
  } },

  "terug na uitloggen: ook na een hele dag": { doe: async (t) => {
    const h = await begin(t), p = h.p; await p.evaluate(async () => { for (let i = 0; i < 56; i++) { document.querySelector(`[data-tour=nav-${["klanten", "facturen"][i % 2]}]`).click(); await new Promise((r) => setTimeout(r, 90)); } }); await wacht(500); t.goed("56 stappen, de browser bewaart er 50", (await plek(p)).endsWith(" 56") && (await p.evaluate(() => history.length)) === 50, await plek(p));
    await h.druk("^Uitloggen$", "button, div"); await p.waitForSelector("[data-auth-block], input[type=password]", { timeout: 15000 }); await wacht(1200); t.goed("uitgelogd: niets meer van de app eronder", (await p.evaluate(() => navigation.currentEntry.index)) === 0 && /^\/owner - -$/.test(await plek(p)), await plek(p)); await h.dicht();
  } },

  "terug in de app van een teamlid": { doe: async (t) => {
    const h = await begin(t, { apparaat: "iphone", naar: "/staff", klaar: "[data-mobile-nav] .nav-item", vooraf: (S) => { alsTeamlid(S); S.rpc.staff_salon_profile = () => ({ ...S.profiel, id: "00000000-0000-4000-8000-0000000000aa", staff_can_edit_services: !S.geenDiensten }); } }), p = h.p;
    const naar = async (i) => { await p.evaluate((i) => document.querySelectorAll("[data-mobile-nav] .nav-item")[i].click(), i); await wacht(500); }, n = await p.$$eval("[data-mobile-nav] .nav-item", (e) => e.length), spoor = [await plek(p)];
    for (let i = 1; i < n; i++) { await naar(i); spoor.push(await plek(p)); } t.goed("elk scherm is een stap", new Set(spoor).size === n && spoor.at(-1).endsWith(` ${n - 1}`), spoor.join(" | "));
    for (let i = n - 2; i >= 0; i--) { await ga(p, -1); t.goed(`terug: stap ${i}`, (await plek(p)) === spoor[i] && (await p.evaluate((i) => document.querySelectorAll("[data-mobile-nav] .nav-item")[i].getAttribute("aria-selected"), i)) === "true", await plek(p)); }
    await ga(p, -1); t.goed("vanaf het eerste scherm: de homepage", await wordt(p, "homepage"), await beeld(p)); await h.dicht();
  } },

  "terug in het beheer": { doe: async (t) => {
    const h = await begin(t, { taal: "en", naar: "/admin", klaar: "[data-attention]", vooraf: (S) => { S.beheerder = true; S.rpc = beheerGegevens({ storing: true }); } }), p = h.p, aan = () => p.evaluate(() => document.querySelector("[data-sub-row]") ? "subs" : document.querySelector("[data-rev-row]") ? "invoices" : document.querySelector("[data-salon-search]") ? "salons" : document.querySelector("[data-attention]") ? "overview" : "anders");
    await h.zie('[data-admin-tab="salons"]'); await wacht(300); await h.zie('[data-admin-tab="billing"]'); await wacht(300); await h.zie('[data-money-tab="invoices"]'); await wacht(300); t.goed("drie stappen", (await plek(p)) === "/admin admin:billing/invoices 3", await plek(p));
    await ga(p, -1); t.goed("vorige onderdeel", (await aan()) === "subs", await aan()); await ga(p, -1); t.goed("vorige pagina", (await aan()) === "salons", await aan());
    await h.zie("[data-salon-row]"); await wacht(500); t.goed("salonpaneel open", await er(p, "[data-salon-detail]")); await ga(p, -1); t.goed("terug sluit het paneel", !(await er(p, "[data-salon-detail]")) && (await aan()) === "salons");
    await ga(p, -1); t.goed("overzicht", (await aan()) === "overview", await aan()); await ga(p, -1); t.goed("en dan de homepage", await wordt(p, "homepage"), await beeld(p)); await h.dicht();
  } },
};
