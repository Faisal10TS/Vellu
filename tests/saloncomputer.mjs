// Saloncomputer (Instellingen, Team): de eigenaar ziet op welke andere apparaten
// hij aanstaat. Elk apparaat meldt zich zelf; de pincode verlaat het apparaat nooit.
import { open, totdat, wacht } from "./lib.mjs";

const eerder = (dagen) => new Date(Date.now() - dagen * 864e5).toISOString(), nummer = (n) => `cccccccc-0000-4000-8000-${String(n).padStart(12, "0")}`;
const rij = (n, meer) => ({ device_id: nummer(n), os: "windows", browser: "chrome", as_app: false, turned_on_at: eerder(12), last_open_at: eerder(0), ...meer });
// Met het jaar erbij als dat niet dit jaar is, net als de app (in januari ligt "12 dagen terug" in het oude jaar).
const jaar = (d) => new Date(d).toLocaleDateString("sv-SE", { timeZone: "America/Kralendijk" }).slice(0, 4);
const datum = (dagen, taal) => new Date(eerder(dagen)).toLocaleDateString(taal, { timeZone: "America/Kralendijk", day: "numeric", month: "long", ...(jaar(eerder(dagen)) === jaar(Date.now()) ? {} : { year: "numeric" }) });
const KAART = "[data-salon-pc-card]";

const begin = async (t, lijst, o = {}) => {
  // Een kleine nagebouwde lijst: melden en uitzetten werken echt.
  const h = await open(t, { scherm: "dashboard", ...o, vooraf: (S) => {
    S.team = [{ id: "m1", name: "Stylist Een", role: "Nagels", email: "een@example.test", owner_id: S.uid, active: true, position: 0, staff_services: [], staff_service_prices: [] }]; S.lijst = lijst;
    S.rpc = {
      my_salon_computers: () => S.lijst,
      salon_computer_seen: (a) => { S.lijst = [...S.lijst.filter((x) => x.device_id !== a.p_device), rij(0, { device_id: a.p_device, os: a.p_os, browser: a.p_browser, as_app: a.p_app })]; return true; },
      salon_computer_off: (a) => { S.lijst = S.lijst.filter((x) => x.device_id !== a.p_device); return true; },
    };
    o.vooraf?.(S);
  } }), p = h.p, SLEUTEL = "vellu_salon_pc_" + h.S.uid;
  Object.assign(h, {
    naarKaart: async () => {
      await h.nav("instellingen"); await p.evaluate(() => [...document.querySelectorAll("[data-tour=settings-tabs] button, [data-tour=settings-tabs] [role=tab]")].find((x) => /^(Team|Equipo)/.test(x.textContent.trim())).click());
      await p.waitForSelector(KAART, { timeout: 8000 }); await totdat(() => p.evaluate(() => !/Even kijken|Checking|Comprobando/.test(document.querySelector("[data-salon-pc-card]").innerText)), 5000); await wacht(200);
      await p.$eval(KAART, (e) => e.scrollIntoView({ block: "center" }));
    },
    kaart: () => p.$eval(KAART, (e) => e.innerText.replace(/\s+/g, " ")),
    anderen: () => p.$$eval("[data-salon-pc-others] li", (l) => l.map((x) => x.innerText.replace(/\s+/g, " "))),
    pin: async (keren = 1) => { for (let i = 0; i < keren; i++) { await p.waitForSelector("[data-pin-input]", { timeout: 5000 }); await p.type("[data-pin-input]", "2468"); await wacht(500); } },
    instelling: () => p.evaluate((k) => JSON.parse(localStorage.getItem(k)), SLEUTEL),
    uitzetten: async () => { await h.klik("[data-salon-pc-off]"); await wacht(400); await p.evaluate(() => [...document.querySelectorAll("button")].filter((x) => x.offsetParent && x.textContent.trim() === "Uitzetten" && !x.closest("[data-salon-pc-card]"))[0].click()); await totdat(() => h.vragen("salon_computer_off").length, 4000); },
    vragen: (naam) => (h.S.vragen || []).filter((x) => x.naam === naam).map((x) => x.wat),
    opnieuw: async () => { await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForSelector("[data-tour=nav-more], [data-tour=nav-instellingen]", { timeout: 40000 }); await wacht(800); },
    zet: (cfg) => p.evaluate((k, v) => localStorage.setItem(k, v), SLEUTEL, JSON.stringify(cfg)),
  });
  return h;
};

// Hier uit, elders aan.
const elders = (apparaat, taal, W) => async (t) => {
  const h = await begin(t, [rij(1), rij(2, { os: "ipad", browser: "other", as_app: true, last_open_at: eerder(1) }), rij(3, { os: "mac", browser: "safari", last_open_at: eerder(6) })], { apparaat, taal, donker: apparaat === "laptop" });
  await h.naarKaart(); const L = await h.anderen(), K = await h.kaart();
  t.goed("de kop telt ze", K.includes(W.kop), K); t.goed("drie apparaten", L.length === 3, L.join(" | "));
  t.goed("soort, browser en aanzetdatum", L[0]?.startsWith(W.een), L[0]); t.goed("vandaag, met de tijd", W.vandaag.test(L[0]), L[0]);
  t.goed("iPad met de app, gisteren", L[1]?.startsWith(W.twee) && W.gisteren.test(L[1]), L[1]); t.goed("langer geleden: de datum", L[2]?.startsWith("Mac, Safari") && L[2].endsWith(W.drie), L[2]);
  t.goed("de lijst staat boven de knop, en boven de rest", await h.p.evaluate(() => { const k = document.querySelector("[data-salon-pc-card]"), rijen = [...k.querySelectorAll("[data-set-row]")]; return rijen[0].hasAttribute("data-salon-pc-others") && !!rijen.at(-1).querySelector("[data-salon-pc-on]"); }));
  t.goed("de knop zegt ook", (await h.p.$eval("[data-salon-pc-on]", (e) => e.textContent.trim())) === W.knop); t.goed("niet meer: alleen op dit apparaat", !/Alleen op dit apparaat|Only on this device|Solo en este/.test(K));
  t.goed("niets loopt buiten de kaart", await h.p.$eval(KAART, (k) => k.scrollWidth <= k.clientWidth && [...k.querySelectorAll("li *")].every((e) => e.getBoundingClientRect().right <= k.getBoundingClientRect().right)));
  t.goed("dit apparaat staat uit, dus het meldt niets", !h.vragen("salon_computer_seen").length && !h.vragen("salon_computer_off").length); await h.plaat("elders-" + taal); await h.dicht();
};

export const delen = {
  "saloncomputer staat al aan op een ander apparaat, laptop": { doe: elders("laptop", "nl", { kop: "Staat al aan op 3 andere apparaten", een: `Windows-computer, Chrome Aan sinds ${datum(12, "nl-NL")}.`, vandaag: /Laatst open vandaag om \d\d:\d\d\.$/, twee: "iPad, Vellu-app", gisteren: /Laatst open gisteren om \d\d:\d\d\.$/, drie: `Laatst open op ${datum(6, "nl-NL")}.`, knop: "Ook op deze computer aanzetten" }) },
  "saloncomputer staat al aan op een ander apparaat, telefoon": { doe: elders("iphone", "en", { kop: "Already on for 3 other devices", een: `Windows computer, Chrome On since ${datum(12, "en-GB")}.`, vandaag: /Last open today at \d\d:\d\d\.$/, twee: "iPad, Vellu app", gisteren: /Last open yesterday at \d\d:\d\d\.$/, drie: `Last open on ${datum(6, "en-GB")}.`, knop: "Turn on for this computer too" }) },

  "saloncomputer aanzetten en uitzetten: het apparaat meldt zich": { doe: async (t) => {
    const h = await begin(t, []), p = h.p; await h.naarKaart(); t.goed("nergens aan: dat staat er ook", /Op andere apparaten Niet gevonden\./.test(await h.kaart()) && /Alleen op dit apparaat/.test(await h.kaart()), await h.kaart());
    t.goed("en de gewone knop", (await p.$eval("[data-salon-pc-on]", (e) => e.textContent.trim())) === "Aanzetten op deze computer");
    await h.klik("[data-salon-pc-on]"); await h.pin(2); await totdat(() => h.vragen("salon_computer_seen").length, 4000); const [m] = h.vragen("salon_computer_seen");
    t.goed("aangezet: gemeld als Windows met Chrome", m?.p_os === "windows" && m.p_browser === "chrome" && m.p_app === false && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(m.p_device) && Date.now() - new Date(m.p_since) < 6e4, JSON.stringify(m));
    const geheim = await h.instelling(); const weg = JSON.stringify([h.S.vragen, h.S.geschreven, h.S.functies]); t.goed("de pincode gaat nergens heen", ![geheim.hash, geheim.salt, '"2468"'].some((x) => weg.includes(x)));
    await h.nav("instellingen"); await h.pin(); await h.naarKaart(); t.goed("zichzelf telt hij niet mee", (await p.$eval(KAART, (e) => e.dataset.salonPcCard)) === "on" && (await h.anderen()).length === 0 && h.S.lijst.length === 1, await h.kaart());
    h.S.lijst.push(rij(4, { os: "chromebook" })); await h.nav("agenda"); await h.nav("instellingen"); await h.pin(); await h.naarKaart(); t.goed("ook elders aan", /Staat ook aan op een ander apparaat Chromebook, Chrome/.test(await h.kaart()) && !!(await p.$("[data-salon-pc-off]")), await h.kaart());
    await h.uitzetten();
    await wacht(300); t.goed("uitgezet: ook uit de lijst", h.vragen("salon_computer_off")[0]?.p_device === m.p_device && h.S.lijst.length === 1 && (await p.$eval(KAART, (e) => e.dataset.salonPcCard)) === "off", JSON.stringify(h.S.lijst));
    const n = h.vragen("salon_computer_off").length; await h.opnieuw(); t.goed("daarna niet nog eens", h.vragen("salon_computer_off").length === n && h.vragen("salon_computer_seen").every((x) => x.p_device === m.p_device)); await h.dicht();
  } },

  "saloncomputer: al aan voor de update, storing en pincode vergeten": { doe: async (t) => {
    const h = await begin(t, [], { vooraf: (S) => { S.goed = S.rpc; S.rpc = { ...S.rpc, my_salon_computers: "FOUT", salon_computer_seen: "FOUT", salon_computer_off: "FOUT" }; } }), p = h.p, sinds = eerder(20);
    await h.naarKaart(); t.goed("storing: zegt dat het niet lukte, en niet dat hij nergens aanstaat", /Dat kon nu niet worden nagekeken/.test(await h.kaart()) && !/Niet gevonden/.test(await h.kaart()) && !!(await p.$("[data-salon-pc-on]")), await h.kaart());
    await h.zet({ salt: "00", hash: "00", since: sinds }); await h.opnieuw(); t.goed("melden mislukt: de app werkt gewoon, op slot in de agenda", h.vragen("salon_computer_seen").length === 1 && !!(await p.$("[data-nav-locked=dashboard]")));
    h.S.rpc = h.S.goed; await h.opnieuw(); const m = h.vragen("salon_computer_seen"); t.goed("al aan voor de update: meldt zich bij het openen, zonder Instellingen", h.S.lijst.length === 1 && m[1].p_since === sinds && m[1].p_device === m[0].p_device, JSON.stringify(m));
    // "Pincode vergeten?" en opnieuw ingelogd, maar net dan geen verbinding.
    h.S.rpc = { ...h.S.goed, salon_computer_off: "FOUT" }; await p.evaluate((u) => localStorage.setItem("vellu_salon_pc_reset_" + u, "1"), h.S.uid); await h.opnieuw(); t.goed("pincode vergeten: hier uit, lijst loopt nog achter", h.S.lijst.length === 1 && h.vragen("salon_computer_off").length === 1 && !(await p.$("[data-nav-locked=dashboard]")));
    await h.naarKaart(); t.goed("en ziet zichzelf niet als ander apparaat", (await h.anderen()).length === 0, await h.kaart());
    h.S.rpc = h.S.goed; await h.opnieuw(); t.goed("volgende keer alsnog uit de lijst", h.S.lijst.length === 0 && h.vragen("salon_computer_off").length === 2); await h.dicht();
  } },

  "saloncomputer met twee vensters naast elkaar: één apparaat": { doe: async (t) => {
    // Beide vensters melden zich. Ze maakten eerst elk een eigen nummer, en dan zag de computer zichzelf als ander apparaat.
    const h = await begin(t, []), p = h.p, p2 = await h.venster(), nummers = () => [...new Set(h.vragen("salon_computer_seen").map((x) => x.p_device))].length;
    t.goed("allebei in beeld", (await p.evaluate(() => document.visibilityState)) === "visible" && (await p2.evaluate(() => document.visibilityState)) === "visible");
    await h.naarKaart(); await h.klik("[data-salon-pc-on]"); await h.pin(2); await totdat(() => h.vragen("salon_computer_seen").length >= 2, 5000);
    t.goed("aangezet: beide meldden zich, met hetzelfde nummer", h.vragen("salon_computer_seen").length >= 2 && nummers() === 1 && h.S.lijst.length === 1, JSON.stringify(h.vragen("salon_computer_seen").map((x) => x.p_device)));
    await h.nav("instellingen"); await h.pin(); await h.naarKaart(); t.goed("ziet zichzelf niet als ander apparaat", (await h.anderen()).length === 0, await h.kaart());
    const sinds = await h.instelling(); await h.klik("[data-salon-pc-change]"); await h.pin(2); const nieuw = await h.instelling(); t.goed("andere pincode: zelfde dag", nieuw.hash !== sinds.hash && nieuw.since === sinds.since);
    const al = h.vragen("salon_computer_seen").length; await h.opnieuw(); await totdat(() => h.vragen("salon_computer_seen").length > al, 5000); t.goed("en zelfde nummer bij de volgende keer openen", h.vragen("salon_computer_seen").length > al && nummers() === 1 && h.S.lijst.length === 1); await h.nav("instellingen"); await h.pin(); await h.naarKaart();
    await h.uitzetten(); await wacht(900); t.goed("uitgezet: nergens meer", h.S.lijst.length === 0, JSON.stringify(h.S.lijst));
    // Al aan voor de update, en beide vensters herladen tegelijk.
    h.S.vragen = []; await p.evaluate((u) => localStorage.removeItem("vellu_salon_pc_device_" + u), h.S.uid); await h.zet({ salt: "ab12", hash: "00", since: eerder(3) }); await wacht(500); h.S.lijst = []; await p.evaluate((u) => localStorage.removeItem("vellu_salon_pc_device_" + u), h.S.uid);
    await Promise.all([p, p2].map((x) => x.reload({ waitUntil: "domcontentloaded" }))); await totdat(() => h.S.lijst.length, 20000); await wacht(1500); t.goed("tegelijk herladen: nog steeds één", h.S.lijst.length === 1 && nummers() === 1, JSON.stringify(h.S.lijst)); await h.dicht();
  } },

  "saloncomputer: lijst blijft bij, en een oud apparaat eruit halen": { doe: async (t) => {
    const h = await begin(t, [rij(1, { browser: "edge" }), rij(2, { os: "ipad", browser: "safari" })]), p = h.p; await h.naarKaart();
    t.goed("andere browser op net zo'n computer: kan ook deze zijn", /Kan ook dit apparaat zijn, in een andere browser/.test(await h.kaart()), await h.kaart());
    await p.evaluate(() => document.querySelector("[data-salon-pc-take-off]").click()); await wacht(500);
    t.goed("kruisje: uit de lijst, met uitleg", h.vragen("salon_computer_off")[0]?.p_device === nummer(1) && (await h.anderen()).length === 1 && /komt dat apparaat vanzelf terug/.test(await h.melding()), await h.melding()); t.goed("alleen een iPad over: die zin is weg", !/Kan ook dit apparaat/.test(await h.kaart()) && /Staat al aan op een ander apparaat iPad, Safari/.test(await h.kaart()), await h.kaart());
    h.S.rpc.salon_computer_off = "FOUT"; await p.evaluate(() => document.querySelector("[data-salon-pc-take-off]").click()); await wacht(500); t.goed("lukt het niet: blijft staan", (await h.anderen()).length === 1 && !/vanzelf terug.*vanzelf terug/.test(await h.melding()));
    h.S.lijst = [...h.S.lijst, rij(3, { os: "chromebook" })]; t.goed("elders aangezet terwijl je kijkt: komt vanzelf erbij", await totdat(async () => (await h.anderen()).length === 2, 26000));
    h.S.rpc.my_salon_computers = "FOUT"; await p.evaluate(() => window.dispatchEvent(new Event("focus"))); await wacht(500); t.goed("even storing: de lijst blijft staan", (await h.anderen()).length === 2);
    // Een antwoord van voor het weghalen komt pas daarna binnen.
    Object.assign(h.S.rpc, { my_salon_computers: () => h.S.lijst, salon_computer_off: (a) => { h.S.lijst = h.S.lijst.filter((x) => x.device_id !== a.p_device); return true; } }); h.S.traag = 1200; h.S.traagBij = "my_salon_computers";
    await p.evaluate(() => { window.dispatchEvent(new Event("focus")); document.querySelector("[data-salon-pc-take-off]").click(); }); await wacht(2200); t.goed("een laat antwoord zet hem niet terug", (await h.anderen()).length === 1 && h.S.lijst.length === 1, (await h.anderen()).join(" | "));
    // Eerst nergens aan, daarna geen verbinding: dan weten we het niet meer.
    h.S.traag = 0; h.S.lijst = []; await p.evaluate(() => window.dispatchEvent(new Event("focus"))); await wacht(500); t.goed("nergens meer", /Niet gevonden/.test(await h.kaart())); h.S.rpc.my_salon_computers = "FOUT"; await p.evaluate(() => window.dispatchEvent(new Event("focus"))); await wacht(500);
    t.goed("dan storing: geen oud antwoord", /Dat kon nu niet worden nagekeken/.test(await h.kaart()) && !/Niet gevonden/.test(await h.kaart()), await h.kaart()); await h.dicht();
  } },

  "saloncomputer op iPad en telefoon: het goede soort apparaat": { doe: async (t) => {
    for (const [apparaat, os, browser] of [["ipad", "ipad", "safari"], ["iphone", "iphone", "safari"], ["android", "android", "chrome"]]) {
      const h = await begin(t, [], { apparaat }); await h.zet({ salt: "00", hash: "00", since: "kapot" }); await h.opnieuw(); const [m] = h.vragen("salon_computer_seen"); t.goed(`${apparaat}: ${os}, ${browser}, zonder kapotte datum`, m?.p_os === os && m.p_browser === browser && m.p_since === null, JSON.stringify(m)); await h.dicht();
    }
  } },
};
