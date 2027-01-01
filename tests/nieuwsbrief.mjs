// Nieuwsbrief: wie kreeg hem niet? Voor de salon en voor de beheerder.
import { open, wacht, totdat } from "./lib.mjs";

const NAMEN = ["Anna Voorbeeld", "Bella Test", "Carla Proef", "Dina Monster", "Esra Schets", "Fay Model", "Gina Demo", "Hanna Klad", "Iris Staal", "Jara Prent", "Kiki Plaat", "Lola Beeld"];
const mail = (i) => NAMEN[i].split(" ")[0].toLowerCase() + "@example.test";
export const mislukt = NAMEN.map((name, i) => ({ email: mail(i), name, greet: i === 1 ? "Rosa" : name, phone: i === 2 ? "" : "+599 700 00" + (10 + i) }));
export const klanten = NAMEN.map((name, i) => ({ id: "k" + i, owner_id: "x", name, email: mail(i), phone: mislukt[i].phone, hidden: false, created_at: "2026-11-01T10:00:00Z" }));
const uur = (n) => new Date(Date.now() + n * 36e5).toISOString();
export const loopt = { id: "n1", subject: "Nieuwe openingstijden", status: "sending", total: 1200, sent: 600, ends_on: uur(24).slice(0, 10), finished_at: null };

export const naarNieuwsbrief = async (h) => {
  await h.nav("instellingen");
  await h.p.evaluate(() => [...document.querySelectorAll("[data-tour=settings-tabs] button, [data-tour=settings-tabs] [role=tab]")].find((x) => /^(Klanten|Clients|Clientes)/.test(x.textContent.trim()))?.click());
  await h.p.waitForSelector("#set-nieuwsbrief", { timeout: 8000 }); await wacht(500);
  await h.p.$eval("#set-nieuwsbrief", (e) => e.scrollIntoView({ block: "start" })); await wacht(200);
};
const blok = (h) => h.p.$eval("[data-newsletter-undelivered]", (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");

const salon = (apparaat, taal, kop) => async (t) => {
  const h = await open(t, { scherm: "dashboard", apparaat, taal, vooraf: (S) => { S.nietGekregen = mislukt; S.klanten = klanten; S.nieuwsbrief = loopt; } });
  await naarNieuwsbrief(h);
  t.goed("telt wie hem niet kreeg, ook terwijl hij loopt", (await totdat(async () => kop.test(await blok(h)))) && !!(await h.p.$("[data-newsletter-run=sending]")), await blok(h));
  t.goed("lijst staat eerst dicht", !(await h.p.$("[data-newsletter-undelivered-row]")));
  await h.klik("[data-newsletter-undelivered-toggle]"); await wacht(200);
  t.goed("eerst tien klanten", (await h.p.$$("[data-newsletter-undelivered-row]")).length === 10);
  await h.klik("[data-newsletter-undelivered-more]"); await wacht(200);
  t.goed("daarna allemaal", (await h.p.$$("[data-newsletter-undelivered-row]")).length === 12);
  const wa = await h.p.$$eval("[data-newsletter-undelivered-row]", (r) => r.map((x) => decodeURIComponent(x.querySelector("[data-newsletter-undelivered-wa]")?.href || "")));
  t.goed("WhatsApp met naam en adres", /wa\.me\/5997000010\?/.test(wa[0]) && /Anna!/.test(wa[0]) && wa[0].includes("anna@example.test") && wa[0].includes("Voorbeeldsalon"), wa[0]);
  t.goed("WhatsApp is groen met het icoon", await h.p.$eval("[data-newsletter-undelivered-wa]", (e) => getComputedStyle(e).color === "rgb(37, 211, 102)" && !!e.querySelector("svg")));
  t.goed("bedrijf: de contactpersoon in de aanhef", /Rosa!/.test(wa[1]), wa[1]); t.goed("geen nummer, geen WhatsApp-knop", wa[2] === "");
  const past = await h.p.$eval("[data-newsletter-undelivered]", (e) => e.scrollWidth <= e.clientWidth + 1); t.goed("past op het scherm", past);
  await h.p.$$eval("[data-newsletter-undelivered-card]", (b) => b[3].click());
  t.goed("Klantkaart opent die klant", await totdat(() => h.p.evaluate(() => !document.querySelector("#set-nieuwsbrief") && !!document.querySelector("[data-client-wa]") && /Dina Monster/.test(document.body.innerText))), (await h.p.evaluate(() => document.body.innerText)).slice(0, 200));
  await h.dicht();
};

export const delen = {
  "nieuwsbrief: wie hem niet kreeg, laptop": { doe: salon("laptop", "nl", /12 klanten kregen je nieuwsbrief niet/) },
  "nieuwsbrief: wie hem niet kreeg, telefoon": { doe: salon("iphone", "en", /12 clients didn't get your newsletter/) },
  "nieuwsbrief: toch niet naar de klantkaart": { doe: async (t) => {
    const h = await open(t, { scherm: "dashboard", vooraf: (S) => { S.nietGekregen = mislukt; S.klanten = klanten; } }), p = h.p; await naarNieuwsbrief(h);
    await p.waitForSelector("[data-newsletter-undelivered-toggle]", { timeout: 8000 }); await p.type("#set-nieuwsbrief input.input-field", "Half getypt");
    const kaart = async () => { if (!(await p.$("[data-newsletter-undelivered-row]"))) await h.klik("[data-newsletter-undelivered-toggle]"); await wacht(200); await p.$$eval("[data-newsletter-undelivered-card]", (b) => b[3].click()); await wacht(500); };
    await kaart(); t.goed("klantkaart open", await totdat(() => p.evaluate(() => /Dina Monster/.test(document.querySelector("[data-client-wa]")?.closest("div")?.parentElement?.parentElement?.innerText || document.body.innerText)))); await naarNieuwsbrief(h);
    t.goed("getypt onderwerp staat er nog", (await p.$eval("#set-nieuwsbrief input.input-field", (e) => e.value)) === "Half getypt");
    await p.$eval("[data-set-section] [role=switch]", (e) => e.click()); await wacht(300); await kaart();
    t.goed("eerst de vraag over niet opgeslagen wijzigingen", !!(await p.$("[data-unsaved-settings]"))); await h.klik("[data-unsaved-stay]"); await wacht(300);
    await h.nav("klanten"); await wacht(300); await h.klik("[data-unsaved-discard]"); await p.waitForSelector("[data-client-list]", { timeout: 8000 }).catch(() => {}); await wacht(1000);
    t.goed("later opent er geen klantkaart vanzelf", !(await p.$("[data-client-wa]"))); await h.dicht();
  } },
  "nieuwsbrief: terug van de klantkaart, telefoon": { doe: async (t) => {
    const veel = Array.from({ length: 90 }, (_, i) => ({ email: "k" + i + "@example.test", name: "Klant " + String(i).padStart(3, "0"), greet: "Klant", phone: "" }));
    const h = await open(t, { scherm: "dashboard", apparaat: "iphone", vooraf: (S) => { S.nietGekregen = veel; S.klanten = [{ ...klanten[0], name: "Klant 042", email: "k42@example.test" }]; S.nieuwsbrief = loopt; } }), p = h.p, rijen = () => p.$$("[data-newsletter-undelivered-row]");
    await naarNieuwsbrief(h); await p.waitForSelector("[data-newsletter-undelivered-toggle]", { timeout: 8000 }); await h.klik("[data-newsletter-undelivered-toggle]"); await wacht(200); await h.klik("[data-newsletter-undelivered-more]"); await wacht(200);
    await p.$$eval("[data-newsletter-undelivered-card]", (b) => b[42].click());
    t.goed("knop terug op de klantkaart", await totdat(() => p.evaluate(() => !!document.querySelector("[data-client-profile]") && /Terug naar de nieuwsbrieflijst/.test(document.querySelector("[data-back-to-newsletter]")?.textContent || "")))); await h.klik("[data-back-to-newsletter]");
    t.goed("de lijst staat weer open", await totdat(async () => (await rijen()).length === 60), (await rijen()).length); await wacht(500);
    const plek = await p.evaluate(() => { const r = document.querySelectorAll("[data-newsletter-undelivered-row]")[42].getBoundingClientRect(); return [Math.round(r.top), innerHeight]; }); t.goed("op dezelfde klant", plek[0] > 0 && plek[0] < plek[1], plek);
    // Met de terugpijl van de browser net zo (src/tabHistory.js). Daarna een ander profiel: dat gaat gewoon terug naar de klantenlijst.
    const open42 = async () => { await p.$$eval("[data-newsletter-undelivered-card]", (b) => b[42].click()); await totdat(() => p.evaluate(() => !!document.querySelector("[data-client-profile]"))); await wacht(400); }, pijl = async () => { await p.evaluate(() => history.back()); await wacht(600); };
    await open42(); await pijl(); t.goed("terugpijl: ook weer bij de lijst", await totdat(async () => (await rijen()).length === 60), (await rijen()).length); await wacht(400);
    await pijl(); t.goed("terugpijl: naar de klantenlijst", !!(await p.$("[data-client-list]")) && !(await p.$("[data-client-profile]")));
    await h.nav("agenda"); await h.nav("instellingen"); await wacht(800); t.goed("daarna gewoon weer dicht", (await rijen()).length === 0); await h.nav("klanten"); await wacht(500); t.goed("gewoon Klanten openen: geen terugknop", !(await p.$("[data-back-to-newsletter]")));
    await naarNieuwsbrief(h); await wacht(500); if (!(await rijen()).length) { await h.klik("[data-newsletter-undelivered-toggle]"); await wacht(200); await h.klik("[data-newsletter-undelivered-more]"); await wacht(200); }
    await open42(); await h.klik("[data-client-back]"); await wacht(400); await p.evaluate(() => [...document.querySelectorAll("[data-client-list] *")].find((e) => e.textContent.trim() === "Klant 042").click()); await wacht(500); t.goed("profiel vanuit de klantenlijst", !!(await p.$("[data-client-profile]"))); await h.dicht();
  } },
  "nieuwsbrief: weg tijdens het versturen": { doe: async (t) => {
    const h = await open(t, { scherm: "dashboard", vooraf: (S) => { S.klanten = klanten; } }), p = h.p; await naarNieuwsbrief(h);
    const knop = (tekst) => p.evaluate((x) => { const b = [...document.querySelectorAll("#set-nieuwsbrief button")].find((k) => new RegExp(x).test(k.textContent)); if (b && !b.disabled) b.click(); return b ? (b.disabled ? "uit" : "aan") : "weg"; }, tekst);
    const velden = () => p.$$eval("#set-nieuwsbrief .input-field", (e) => e.map((x) => x.value).join("|"));
    const vul = async () => { await knop("^Slapende"); await p.type("#set-nieuwsbrief input.input-field", "We missen je"); await p.type("#set-nieuwsbrief textarea", "Kom je weer langs?"); await wacht(600); };
    await vul(); await h.nav("klanten"); await naarNieuwsbrief(h); t.goed("tekst staat er nog", (await velden()) === "We missen je|Kom je weer langs?", await velden());
    await wacht(600); await knop("^Nieuwsbrief versturen"); await wacht(200); h.S.traag = 5000; await knop("^Ja, verstuur"); await wacht(200); h.S.traag = 0; await wacht(300);
    t.goed("naar de gekozen doelgroep", h.S.verstuurd?.length === 1 && h.S.verstuurd[0].segment === "dormant", h.S.verstuurd);
    await h.nav("klanten"); await naarNieuwsbrief(h); await wacht(300); t.goed("terug terwijl hij bezig is: knop staat uit", (await knop("^Nieuwsbrief versturen")) === "uit");
    t.goed("klaar: velden leeg", await totdat(async () => (await velden()) === "|", 9000), await velden()); await wacht(400);
    t.goed("en één keer verstuurd", (await knop("^Nieuwsbrief versturen")) === "uit" && h.S.verstuurd.length === 1, h.S.verstuurd.length);
    await vul(); await knop("^Nieuwsbrief versturen"); await wacht(200); h.S.traag = 5000; await knop("^Ja, verstuur"); await wacht(200); h.S.traag = 0; await wacht(200); await h.nav("klanten"); await wacht(5500); await naarNieuwsbrief(h);
    t.goed("klaar terwijl ze weg was: velden leeg", (await velden()) === "|" && h.S.verstuurd.length === 2, await velden()); await h.dicht();
  } },
  "nieuwsbrief: iedereen kreeg hem": { doe: async (t) => {
    const h = await open(t, { scherm: "dashboard", vooraf: (S) => { S.nieuwsbrief = { ...loopt, status: "done", sent: 1, total: 1, finished_at: uur(-2) }; } }); await naarNieuwsbrief(h);
    const s = await h.p.$eval("#set-nieuwsbrief", (e) => e.innerText); t.goed("geen lijst, wel de afloop en het formulier", !(await h.p.$("[data-newsletter-undelivered]")) && /is verstuurd naar 1 klant\./.test(s) && /Onderwerp/.test(s), s.slice(0, 200)); await h.dicht();
  } },
  "nieuwsbrief: aantallen voor de beheerder": { doe: async (t) => {
    const rij = (o) => ({ id: "a", owner_id: "o1", business_name: "Voorbeeldsalon", subject: "Nieuwe openingstijden", status: "sending", paused_reason: null, total: 1200, skipped: 40, sent: 600, failed: 0, bounced: 12, suppressed: 3, complained: 0, parts_done: 1, parts_total: 2, created_at: uur(-5), next_part_at: uur(19), finished_at: null, checked_at: uur(-1), ...o });
    const h = await open(t, { scherm: "beheer", adres: "/admin", vooraf: (S) => { S.beheerder = true; S.nieuwsbrieven = [rij(), rij({ id: "b", business_name: "Andere salon", status: "paused", paused_reason: "bounces", sent: 500, bounced: 48 }), rij({ id: "c", business_name: "Derde salon", status: "done", sent: 80, total: 80, bounced: 0, checked_at: null })]; } });
    await h.p.waitForSelector("[data-attention=newsletter_paused]", { timeout: 20000 });
    t.goed("pauze staat bij Needs attention", /Andere salon/.test(await h.p.$eval("[data-attention=newsletter_paused]", (e) => e.innerText)));
    await h.zie('[data-admin-tab="system"]'); await h.p.waitForSelector("[data-newsletters]", { timeout: 8000 }); const s = await h.p.$eval("[data-newsletters]", (e) => e.innerText.replace(/\s+/g, " "));
    t.goed("verstuurd en teruggekomen", /600 of 1\.200 sent · 12 came back \(2%\)/.test(s) && /3 held back/.test(s), s); t.goed("boven de grens in cijfers", /48 came back \(9,6%\)/.test(s) && /too many came back/.test(s), s); t.goed("nog niet geteld is geen nul", /80 of 80 sent · bounces not counted yet/.test(s), s);
    t.goed("gepauzeerd staat bovenaan", /Andere salon/.test(await h.p.$eval("[data-newsletter-row]", (e) => e.innerText))); await h.dicht();
  } },
};
