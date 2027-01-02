// Mails die niet aankomen: het nakijken zelf, en wat de salon en de beheerder zien.
import { afspraak, open, totdat, wacht } from "./lib.mjs";
import { beheerGegevens } from "./beheer-gegevens.mjs";
import { addPage, countFailed } from "../supabase/functions/check-mail-delivery/outcomes.ts";

// De dag op Bonaire, waar de testsalon staat: 's nachts is het daar nog gisteren.
const datum = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString("sv-SE", { timeZone: "America/Kralendijk" });
const klant = (id, naam, dagen, meer = {}) => afspraak({ id, date: datum(dagen), time: "14:00", client_name: naam, client_email: naam.split(" ")[0].toLowerCase() + "@example.test", client_phone: "+31 6 1234567" + id.slice(1), service_name: "Manicure", service_price: 45, ...meer });
// Anna staat er twee keer in (met een hoofdletter), Carla is geweest, Dina is afgezegd, Esra krijgt haar mail gewoon.
export const afspraken = () => [klant("m1", "Anna Voorbeeld", 1), klant("m2", "Anna Voorbeeld", 8, { client_email: "Anna@Example.test " }), klant("m3", "Bella Test", 2, { client_phone: "", lang: "en" }),
  klant("m4", "Carla Proef", -3, { status: "completed" }), klant("m5", "Dina Monster", 3, { status: "cancelled" }), klant("m6", "Esra Schets", 1, { time: "15:30" })];
export const fout = ["anna", "bella", "carla", "dina"].map((n) => ({ email: n + "@example.test", done: false }));
// Zoals de echte: wat geregeld is, blijft geregeld (ook na opnieuw ophalen).
export const vooraf = (S) => { const lijst = fout.map((r) => ({ ...r })); S.afspraken = afspraken(); S.rpc = { my_mail_problems: () => lijst, mail_problem_done: (a) => { for (const r of lijst) if (r.email === a.p_email) r.done = true; return true; } }; };
const tekst = (h, s) => h.p.$eval(s, (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
const openMail = async (h) => { await h.p.evaluate(() => [...document.querySelectorAll("[data-dash-todo] button")].find((b) => /^(Bekijk|View|Ver)$/i.test(b.innerText.trim()))?.click()); await h.p.waitForSelector("[data-dash-mail]", { timeout: 5000 }).catch(() => {}); };
const rijen = (h) => h.p.$$eval("[data-dash-mail] button[aria-expanded]", (b) => b.map((x) => x.innerText.replace(/\s+/g, " ")));

const salon = (apparaat, taal, kop) => async (t) => {
  const h = await open(t, { scherm: "dashboard", apparaat, taal, vooraf });
  t.goed("dashboard telt klanten, niet afspraken", await totdat(async () => kop.test(await tekst(h, "[data-dash-todo]"))), await tekst(h, "[data-dash-todo]"));
  await openMail(h); const r = await rijen(h); t.goed("alleen wie nog komt en geen mail krijgt, eerste bovenaan", r.length === 3 && /Anna/.test(r[0]) && /Bella/.test(r[1]) && /Anna/.test(r[2]), r.join(" | "));
  await h.p.$$eval("[data-dash-mail] button[aria-expanded]", (b) => b[0].click()); await h.p.waitForSelector("[data-mail-problem]", { timeout: 5000 });
  const wa = decodeURIComponent(await h.p.$eval("[data-mail-problem-wa]", (e) => e.href)); t.goed("WhatsApp met naam, salon, tijd en adres", /wa\.me\/31612345671\?/.test(wa) && /Anna!/.test(wa) && /Voorbeeldsalon/.test(wa) && /14:00/.test(wa) && wa.includes("anna@example.test"), wa);
  t.goed("past op het scherm", await h.p.$eval("[data-mail-problem]", (e) => e.scrollWidth <= e.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth));
  // WhatsApp openen = voor het dashboard geregeld, ook voor haar tweede afspraak.
  await h.p.$eval("[data-mail-problem-wa]", (e) => { e.removeAttribute("target"); e.addEventListener("click", (x) => x.preventDefault()); e.click(); });
  t.goed("na WhatsApp: alleen Bella nog", await totdat(async () => { const x = await rijen(h); return x.length === 1 && /Bella/.test(x[0]); }), (await rijen(h)).join(" | ")); t.goed("op de server bewaard, dus ook op haar andere apparaat", h.S.vragen.some((x) => x.naam === "mail_problem_done" && x.wat.p_email === "anna@example.test"));
  await h.p.$$eval("[data-dash-mail] button[aria-expanded]", (b) => b[0].click()); await wacht(250); t.goed("geen nummer: geen WhatsApp-knop, wel de klantkaart", !(await h.p.$("[data-dash-mail] [data-mail-problem-wa]")) && !!(await h.p.$("[data-dash-mail] [data-mail-problem-card]")));
  await h.p.$eval("[data-dash-mail] [data-mail-problem-card]", (e) => e.click()); t.goed("Klantkaart opent die klant", await totdat(() => h.p.evaluate(() => !document.querySelector("[data-dash-todo]") && /Bella Test/.test(document.body.innerText) && /bella@example\.test/i.test(document.body.innerText + [...document.querySelectorAll("input")].map((i) => i.value).join()))));
  // Bella heeft geen nummer en geen ander adres: "Geregeld", dan is het dashboard leeg.
  await h.nav("dashboard"); await wacht(500); await openMail(h); await h.p.$$eval("[data-dash-mail] button[aria-expanded]", (b) => b[0].click()); await wacht(250); await h.p.$eval("[data-dash-mail] [data-mail-problem-done]", (e) => e.click());
  t.goed("Geregeld haalt haar van het dashboard", await totdat(() => h.p.evaluate(() => !document.querySelector("[data-dash-mail]")))); await h.dicht();
};

export const delen = {
  "mail: het nakijken bij Resend": { chrome: false, doe: async (t) => {
    const m = (to, last_event, min, meer = {}) => ({ id: to + min, to: [to], last_event, created_at: new Date(Date.UTC(2026, 11, 29, 12, 60 - min)).toISOString().replace("T", " ").replace("Z", "000+00"), ...meer });
    const gezien = new Map(); addPage(gezien, [m("a@x.test", "sent", 1), m("a@x.test", "bounced", 2), m("b@x.test", "delivered", 3), m("B@x.test", "bounced", 4), m("Cas <C@X.test>", "suppressed", 5)]);
    addPage(gezien, [m("a@x.test", "delivered", 9), m("d@x.test", "delivery_delayed", 10), m("e@x.test", "failed", 11), { ...m("f@x.test", "bounced", 12), to: ["f@x.test", "g@x.test"] }, { to: null, last_event: "bounced", created_at: null }, m("h@x.test", "opened", 13)]);
    const u = (e) => (gezien.has(e) ? gezien.get(e).outcome : "niets");
    t.goed("nog onderweg telt niet, de mail ervoor wel", u("a@x.test") === "bounced", u("a@x.test")); t.goed("nieuwste uitkomst wint", u("b@x.test") === null, String(u("b@x.test")));
    t.goed("naam eromheen en hoofdletters", u("c@x.test") === "suppressed", String(u("c@x.test"))); t.goed("vertraagd is niet mislukt", u("d@x.test") === "niets"); t.goed("storing bij Resend zegt niets over het adres", u("e@x.test") === "niets"); t.goed("storing wordt wel geteld", countFailed([m("e@x.test", "failed", 11), m("z@x.test", "failed", 50), m("y@x.test", "bounced", 1)], Date.UTC(2026, 11, 29, 12, 30)) === 1);
    t.goed("meer ontvangers: geen oordeel", u("f@x.test") === "niets" && u("g@x.test") === "niets"); t.goed("geopend is aangekomen", u("h@x.test") === null); t.goed("tijd wordt goed gelezen", gezien.get("a@x.test").at === "2026-12-29T12:58:00.000Z", gezien.get("a@x.test").at);
  } },
  "mail: afspraak van vandaag die al begon": { doe: async (t) => {
    // 00:00 vandaag is altijd al geweest, morgen nog niet.
    const h = await open(t, { scherm: "dashboard", vooraf: (S) => { vooraf(S); S.afspraken = [klant("m1", "Anna Voorbeeld", 0, { time: "00:00" }), klant("m3", "Bella Test", 1, { time: "15:00" })]; } }); await totdat(async () => /1 klant krijgt je mail niet/.test(await tekst(h, "[data-dash-todo]")));
    await openMail(h); const r = await rijen(h); t.goed("een afspraak die al begonnen is telt niet meer", r.length === 1 && /Bella/.test(r[0]), r.join(" | ")); await h.dicht();
  } },
  "mail: dashboard en afspraak, laptop": { doe: salon("laptop", "nl", /2 klanten krijgen je mail niet/) },
  "mail: dashboard en afspraak, telefoon": { doe: salon("iphone", "es", /2 clientes no reciben tus correos/) },
  "mail: niets aan de hand": { doe: async (t) => {
    const h = await open(t, { scherm: "dashboard", vooraf: (S) => { S.afspraken = afspraken(); S.rpc = { my_mail_problems: "FOUT" }; } }); await wacht(800);
    t.goed("lukt het ophalen niet, dan geen melding", !/krijg(t|en) je mail niet/.test(await tekst(h, "[data-dash-todo]")) && !(await h.p.$("[data-mail-problem]"))); t.goed("dashboard werkt gewoon", !!(await h.p.$("[data-dash-today]"))); await h.dicht();
  } },
  "mail: beheer": { doe: async (t) => {
    const h = await open(t, { apparaat: "laptop", taal: "en", adres: "/admin", vooraf: (S) => { S.beheerder = true; S.rpc = beheerGegevens(); } });
    await h.p.waitForSelector('[data-attention="salon_mail"]', { timeout: 10000 }).catch(() => {}); const a = await tekst(h, '[data-attention="salon_mail"]'); t.goed("salon die zelf geen mail krijgt staat bij Needs attention", /Pure Skin Studio salon address, call/.test(a) && !/Coral/.test(a), a);
    await h.zie('[data-admin-tab="system"]'); await h.p.waitForSelector("[data-mail-misses]", { timeout: 5000 }).catch(() => {}); const b = await tekst(h, "[data-mail-misses]");
    t.goed("per salon: komende afspraken en klanten", /Coral Nails 41 clients with an address that doesn't work 3 upcoming appointments/.test(b) && /Pure Skin Studio 1 client with/.test(b), b); await h.dicht();
  } },
};
