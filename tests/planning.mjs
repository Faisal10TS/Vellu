// Uitzonderingsdag en blokkade (Instellingen, Planning). Zelfde verhaal als het
// teamlid in team.mjs: één Opslaan-knop, die ook echt bewaart wat er openstaat.
import { totdat, wacht } from "./lib.mjs";
import { begin as beginTeam } from "./team.mjs";

const dag = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString("sv-SE"), VRIJ = dag(5), TAND = dag(7), VAK1 = dag(10), VAK2 = dag(11), KAP1 = dag(14), KAP2 = dag(15), LEEG = dag(20);
const vooraf = (S) => {
  const rij = (id, date, kind, van, tot, reason) => ({ id, owner_id: S.uid, staff_id: null, date, kind, block_time_start: van, block_time_end: tot, reason, created_at: `${dag(-1)}T10:00:00Z` });
  S.rijen = { staff_day_overrides: [rij("x1", VRIJ, "exception", "10:00", "14:00", null), rij("b1", TAND, "block", "13:00", "15:00", "Tandarts")] };
  const dicht = (reason, from, to) => [from, to].map((d) => [d, { type: "blocked", reason, from, to }]);
  S.profiel.day_overrides = Object.fromEntries([...dicht("Vakantie", VAK1, VAK2), ...dicht("Verbouwing", KAP1, KAP2)]);
};
const begin = async (t, o = {}) => {
  const h = await beginTeam(t, { tab: o.taal === "en" ? "Schedule" : "Planning", vooraf, ...o }), p = h.p;
  return Object.assign(h, {
    // Regel in de lijst: potlood (0) of kruisje (1); en de knop om iets nieuws te maken.
    regel: async (soort, datum, knop = 0) => { const ok = await p.evaluate((s, k) => { const b = document.querySelector(s)?.querySelectorAll("button")[k]; b?.click(); return !!b; }, `[data-plan-row="${soort}:${datum}"]`, knop); if (!ok) t.goed(`regel ${soort} ${datum} gevonden`, false); await wacht(500); },
    // Veld in het formulier: het hoeveelste veld van die soort.
    zet: async (soort, n, waarde) => { const ok = await p.evaluate((soort, n, w) => { const e = document.querySelectorAll(`[data-plan-form] ${soort}`)[n]; if (!e) return false; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), "value").set.call(e, w); e.dispatchEvent(new Event(soort === "select" ? "change" : "input", { bubbles: true })); return e.value === w; }, soort, n, waarde); if (!ok) t.goed(`veld ${soort} ${n} op ${waarde} gezet`, false); await wacht(200); },
    open: () => p.evaluate(() => document.querySelector("[data-plan-form]")?.dataset.planForm || null),
    staat: (soort, datum) => p.evaluate((s) => document.querySelector(s)?.innerText.replace(/\s+/g, " ") ?? null, `[data-plan-row="${soort}:${datum}"]`),
    // Echt te zien: niet achter een vaste balk of de Opslaan-knop.
    zichtbaar: (sel) => totdat(() => p.evaluate((s) => { const e = document.querySelector(s), r = e?.getBoundingClientRect(); return !!r && [r.top + 4, r.bottom - 4].every((y) => e.contains(document.elementFromPoint(r.left + 14, y))); }, sel), 3000),
    dagen: () => (h.S.geschreven || []).filter((x) => x.tabel === "staff_day_overrides"), json: () => (h.S.geschreven || []).filter((x) => x.tabel === "profiles" && x.wat?.day_overrides),
  });
};
const TIJD = "select"; // in het formulier: 0 = van, 1 = tot, 2 = voor wie

const rondje = (o) => async (t) => {
  const h = await begin(t, o), en = o.taal === "en";
  t.goed("geen formulier open: gewone Opslaan-knop", (await h.knoppen()) === 1 && !/Blokkade|Block/.test(await h.balk()), await h.balk());
  await h.regel("blocked", TAND); t.goed("blokkade open: precies één Opslaan-knop", (await h.open()) === "blocked" && (await h.knoppen()) === 1, String(await h.knoppen()));
  t.goed("met ‘Blokkade’ erbij", (en ? /Block Editing/ : /Blokkade Bewerken/).test(await h.balk()), await h.balk()); t.goed("het formulier is te zien", await h.zichtbaar("[data-plan-form]"));
  await h.zet(TIJD, 1, "16:00"); t.goed("aangepast: niet opgeslagen", (en ? /Block Unsaved/ : /Blokkade Niet opgeslagen/).test(await h.balk()), await h.balk());
  await h.opslaan(); const w = h.dagen(); t.goed("nieuwe versie bewaard, oude weg", w.length === 2 && w[0].hoe === "POST" && w[0].wat[0].block_time_end === "16:00" && w[0].wat[0].reason === "Tandarts" && w[0].wat[0].date === TAND && w[1].hoe === "DELETE" && h.S.rijen.staff_day_overrides.length === 2, JSON.stringify(w));
  t.goed("melding, formulier dicht", (en ? /Block updated/ : /Blokkade bijgewerkt/).test(await h.melding()) && !(await h.open()), await h.melding()); t.goed("de lijst klopt", /16:00|4:00/.test(await h.staat("blocked", TAND)), await h.staat("blocked", TAND));
  t.goed("en de regel is te zien", await h.zichtbaar(`[data-plan-row="blocked:${TAND}"]`));
  await h.regel("exception", VRIJ); t.goed("uitzonderingsdag open", (en ? /Exception day Editing/ : /Uitzonderingsdag Bewerken/).test(await h.balk()) && (await h.knoppen()) === 1, await h.balk());
  const buiten = await h.p.evaluate(() => { const r = document.querySelector("[data-settings-savebar]").getBoundingClientRect(); return r.left < 0 || r.right > innerWidth || r.bottom > innerHeight; }); t.goed("balk past in beeld", !buiten);
  await h.zet(TIJD, 0, "11:00"); await h.opslaan(); const x = h.dagen().at(-1); t.goed("uitzonderingsdag bijgewerkt, geen dubbele", h.dagen().length === 3 && x.hoe === "PATCH" && x.wie === "x1" && x.wat.block_time_start === "11:00" && x.wat.block_time_end === "14:00", JSON.stringify(x));
  t.goed("ook die is te zien", await h.zichtbaar(`[data-plan-row="exception:${VRIJ}"]`)); await h.regel("exception", VRIJ); await h.opslaan(); t.goed("niets veranderd: niets weggeschreven, wel dicht", h.dagen().length === 3 && !(await h.open()));
  t.goed("de salon zelf niet aangeraakt", h.salon().length === 0 && h.json().length === 0); await h.dicht();
};

export const delen = {
  "blokkade en uitzonderingsdag op de laptop": { doe: rondje({ apparaat: "laptop" }) },
  "blokkade en uitzonderingsdag op de telefoon": { doe: rondje({ apparaat: "iphone", taal: "en" }) },

  "blokkade en uitzonderingsdag: nieuw": { doe: async (t) => {
    const smal = await begin(t, { apparaat: "iphone" }); await smal.p.setViewport({ width: 360, height: 740, isMobile: true, hasTouch: true }); await wacht(300); await smal.regel("exception", VRIJ); await smal.zet(TIJD, 0, "11:00");
    t.goed("smalle telefoon: ‘Uitzonderingsdag’ past helemaal", await smal.p.evaluate(() => { const e = document.querySelector("[data-savebar-name]"), k = document.querySelector("[data-settings-save]").getBoundingClientRect(); return e.textContent === "Uitzonderingsdag" && e.scrollWidth <= e.clientWidth && k.right <= innerWidth; })); await smal.dicht();
    const h = await begin(t); await h.druk("Toevoegen"); t.goed("nieuw: één Opslaan-knop, geen Toevoegen meer in het formulier", (await h.knoppen()) === 1 && /Uitzonderingsdag Nieuw/.test(await h.balk()) && !(await h.p.evaluate(() => [...document.querySelectorAll("button")].some((x) => x.offsetParent && x.textContent.trim() === "Toevoegen"))), await h.balk());
    await h.opslaan(); t.goed("zonder datum: zeggen wat er mist, niets bewaren", /Kies eerst een datum/.test(await h.melding()) && (await h.open()) === "exception" && h.dagen().length === 0 && h.salon().length === 0, await h.melding());
    await h.zet("input[type=date]", 0, LEEG); await h.opslaan(); const x = h.dagen()[0]; t.goed("met datum: bewaard", h.dagen().length === 1 && x.hoe === "POST" && [].concat(x.wat)[0].kind === "exception" && [].concat(x.wat)[0].date === LEEG && !(await h.open()), JSON.stringify(x));
    await h.druk("Blokkeren"); await h.zet("input[type=date]", 0, dag(21)); await h.opslaan(); const j = h.json()[0]?.wat.day_overrides; t.goed("hele dag dicht: bewaard, vakantie blijft staan", h.json().length === 1 && j[dag(21)]?.type === "blocked" && j[VAK1]?.reason === "Vakantie" && j[VAK2]?.reason === "Vakantie", JSON.stringify(j));
    await h.regel("blocked", VAK1); await h.zet("input[type=date]", 1, VAK1); await h.opslaan(); const k = h.json()[1]?.wat.day_overrides; t.goed("vakantie een dag korter: alleen die dag weg", h.json().length === 2 && !!k[VAK1] && !k[VAK2] && !!k[dag(21)], JSON.stringify(k)); await h.dicht();
  } },

  "blokkade: weggaan, en samen met andere instellingen": { doe: async (t) => {
    const h = await begin(t); await h.regel("blocked", TAND); await h.nav("agenda"); t.goed("niets veranderd: gewoon weg", !(await h.vraag())); await h.nav("instellingen"); await h.tab("Planning"); t.goed("en het formulier is dicht", !(await h.open()));
    await h.regel("blocked", TAND); await h.zet(TIJD, 1, "16:00"); await h.nav("agenda"); t.goed("wel veranderd: eerst de vraag", /Wijzigingen opslaan\?.*Planning/.test(await h.vraag()), await h.vraag());
    await h.klik("[data-unsaved-discard]"); await wacht(500); await h.nav("instellingen"); await h.tab("Planning"); t.goed("niet opslaan: alles is zoals het was", h.dagen().length === 0 && !(await h.open()) && /15:00/.test(await h.staat("blocked", TAND)));
    await h.regel("blocked", TAND); await h.zet(TIJD, 1, "16:00"); await h.nav("agenda"); await h.klik("[data-unsaved-save]"); await wacht(900); t.goed("opslaan in de vraag bewaart, en gaat door", h.dagen().length === 2 && !(await h.vraag()) && !(await h.balk()));
    await h.nav("instellingen"); await h.tab("Planning"); await h.regel("exception", VRIJ); await h.zet(TIJD, 0, "11:00"); await h.tab("Salon"); await h.vul("Voorbeeldsalon", "Voorbeeldsalon 2"); await h.opslaan(); await wacht(500);
    t.goed("één druk bewaart allebei", h.dagen().length === 3 && h.salon().length === 1 && h.salon()[0].wat.business_name === "Voorbeeldsalon 2" && !h.json().length, JSON.stringify(h.S.geschreven?.map((x) => x.tabel)));
    await h.tab("Planning"); t.goed("en de lijst klopt nog", /11:00/.test(await h.staat("exception", VRIJ)) && /16:00/.test(await h.staat("blocked", TAND)));
    await h.regel("exception", VRIJ); await h.zet(TIJD, 1, "09:00"); await h.tab("Salon"); await h.opslaan(); t.goed("klopt er iets niet: terug naar het formulier, niets bewaard", (await h.open()) === "exception" && h.dagen().length === 3 && /Sluittijd/.test(await h.melding()), await h.melding()); await h.dicht();
  } },

  // Gevonden bij het nakijken (29-12-2026): opslaan en meteen iets anders openen.
  "blokkade en uitzonderingsdag: traag internet": { doe: async (t) => {
    const h = await begin(t); h.S.traag = 1500; await h.druk("Toevoegen"); await h.zet("input[type=date]", 0, LEEG); await h.klik("[data-settings-save]"); await h.regel("blocked", TAND);
    if (await h.vraag()) { await wacht(1800); await h.dialoog("Opslaan"); } // zo kwam hij er twee keer in
    const open = await totdat(async () => (await h.open()) === "blocked", 5000); await wacht(1700); t.goed("tijdens het opslaan iets anders openen: één keer bewaard", h.dagen().length === 1, String(h.dagen().length)); t.goed("en het andere formulier is open", open && (await h.open()) === "blocked", await h.open());
    await h.zet(TIJD, 1, "16:00"); await h.klik("[data-settings-save]"); await wacht(200); await h.klik("[data-plan-cancel]"); const v = await h.vraag(); await totdat(async () => !(await h.open()), 6000); await wacht(300); t.goed("annuleer tijdens het opslaan: geen vraag meer, gewoon bewaard", !v && !(await h.open()) && h.dagen().length === 3 && /16:00/.test(await h.staat("blocked", TAND)), v);
    await h.regel("exception", VRIJ); await h.zet(TIJD, 0, "11:00"); await h.klik("[data-settings-save]"); await h.nav("agenda"); if (await h.vraag()) await h.klik("[data-unsaved-save]"); await wacht(2500); t.goed("weggaan tijdens het opslaan: één keer bewaard, en weg", h.dagen().length === 4 && h.salon().length === 0 && !(await h.vraag()) && !(await h.balk()), `${h.dagen().length} ${await h.vraag()}`); await h.dicht();
  } },

  "blokkade en uitzonderingsdag: niet meer bewaren dan gevraagd": { doe: async (t) => {
    const h = await begin(t); await h.tab("Salon"); await h.vul("Voorbeeldsalon", "Voorbeeldsalon 2"); await h.tab("Planning"); await h.regel("blocked", TAND); await h.zet(TIJD, 1, "16:00"); await h.regel("exception", VRIJ);
    t.goed("vraag gaat over de blokkade", /Deze blokkade/.test(await h.vraag()), await h.vraag()); await h.dialoog("Opslaan"); t.goed("dan ook alleen de blokkade bewaard", h.dagen().length === 2 && h.salon().length === 0 && (await h.open()) === "exception", JSON.stringify(h.S.geschreven?.map((x) => x.tabel)));
    await h.opslaan(); await wacht(400); t.goed("de salonnaam stond nog klaar, en gaat met Opslaan mee", h.salon().length === 1 && h.salon()[0].wat.business_name === "Voorbeeldsalon 2"); await h.klik("[data-plan-cancel]"); await wacht(300);
    // Vakantie verlengen over een andere blokkade heen, en die andere dan meteen openen.
    await h.regel("blocked", VAK1); await h.zet("input[type=date]", 1, dag(17)); await h.regel("blocked", KAP1); await h.dialoog("Opslaan"); const na = () => h.S.profiel.day_overrides;
    if ((await h.open()) === "blocked") { await h.zet("input[type=date]", 0, dag(25)); await h.zet("input[type=date]", 1, dag(26)); await h.opslaan(); } // zo viel er een gat in de vakantie
    t.goed("vakantie zonder gat", [10, 11, 12, 13, 14, 15, 16, 17].every((n) => na()[dag(n)]?.reason === "Vakantie"), Object.keys(na()).join(" ")); t.goed("en geen formulier van een regel die niet meer bestaat", !(await h.open())); await h.dicht();
  } },

  "blokkade en uitzonderingsdag: niets stil kwijt": { doe: async (t) => {
    const h = await begin(t), p = h.p, tot = () => p.evaluate(() => document.querySelectorAll("[data-plan-form] select")[1]?.value);
    await h.regel("blocked", TAND); await h.zet(TIJD, 1, "16:00"); await h.regel("blocked", TAND); t.goed("nog eens op het potlood: blijft staan", (await tot()) === "16:00" && !(await h.vraag()));
    await h.regel("exception", VRIJ); t.goed("iets anders openen: eerst opslaan?", /Deze blokkade is nog niet opgeslagen/.test(await h.vraag()), await h.vraag()); await h.dialoog("Terug"); t.goed("terug: niets kwijt", (await tot()) === "16:00" && h.dagen().length === 0);
    await h.regel("exception", VRIJ); await h.dialoog("Opslaan"); t.goed("opslaan: blokkade bewaard, uitzonderingsdag open", h.dagen().length === 2 && (await h.open()) === "exception", await h.open());
    await h.zet(TIJD, 1, "15:00"); await h.klik("[data-plan-cancel]"); await wacht(300); t.goed("annuleer met wijzigingen: eerst vragen", /niet bewaren\?/.test(await h.vraag()), await h.vraag()); await h.dialoog("Terug"); t.goed("terug: het staat er nog", (await tot()) === "15:00");
    h.S.weiger = "staff_day_overrides"; await h.opslaan(); t.goed("opslaan mislukt: blijft open, niet opgeslagen", (await tot()) === "15:00" && /Uitzonderingsdag Niet opgeslagen/.test(await h.balk()) && !/Uitzonderingsdag bijgewerkt/.test(await h.melding()), `${await h.balk()} | ${await h.melding()}`); h.S.weiger = null;
    const was = h.dagen().length; await p.evaluate(() => { const k = document.querySelector("[data-settings-save]"); k.click(); k.click(); }); await wacht(900); t.goed("dubbel tikken: één keer bewaard", h.dagen().length === was + 1 && !(await h.open()), String(h.dagen().length - was));
    await h.regel("exception", VRIJ); await h.klik("[data-plan-cancel]"); await wacht(300); t.goed("annuleer zonder wijzigingen: meteen dicht", !(await h.vraag()) && !(await h.open()));
    await h.regel("blocked", TAND); await h.regel("blocked", TAND, 1); await p.evaluate(() => [...document.querySelectorAll("[role=dialog] button")].find((x) => /verwijder|ja|ok|bevestig/i.test(x.textContent))?.click()); await wacht(800); t.goed("open blokkade verwijderen: formulier ook dicht", !(await h.open()) && (await h.staat("blocked", TAND)) === null, await h.vraag()); await h.dicht();
  } },
};
