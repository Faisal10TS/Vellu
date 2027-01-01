// Nieuwjaarsgroet: één keer per account, alleen t/m 7 januari, voor eigenaar en team.
import { open, totdat, wacht } from "./lib.mjs";
import { alsTeamlid } from "./medewerker.mjs";
import { readFileSync } from "node:fs";

const GROET = "[data-greeting]", tekst = (p) => p.$eval(GROET, (e) => e.innerText.replace(/\s+/g, " "));
// De app denkt dat het deze dag is (alleen `new Date()`; de inlog blijft geldig), en heeft nog niets gezien.
const op = async (h, dag, releaseGezien = "2026-12-29") => {
  await h.p.evaluateOnNewDocument((dag, uid, release) => {
    const Echt = Date; window.Date = class extends Echt { constructor(...a) { if (a.length) super(...a); else super(dag + "T12:00:00"); } };
    if (!localStorage.getItem("groet_testen")) { localStorage.setItem("groet_testen", "1"); localStorage.removeItem("vellu_greeting_seen_" + uid); }
    if (release) localStorage.setItem("vellu_release_seen_" + uid, release); else localStorage.removeItem("vellu_release_seen_" + uid);
  }, dag, h.S.uid, releaseGezien);
  await h.p.reload({ waitUntil: "domcontentloaded" }); await h.p.waitForSelector("[data-app-shell], [data-tour=nav-more], [data-tour=nav-instellingen]", { timeout: 40000 }); await wacht(2200);
};
const nieuws = (p) => p.evaluate(() => /Wat is er nieuw|What's new|Novedades/i.test(document.querySelector("[role=dialog]")?.getAttribute("aria-label") || ""));

// Vaste aanmelddatum: de gewone ("90 dagen geleden") schuift mee en valt ooit in 2027.
const salon = (land, meer) => (S) => { Object.assign(S.profiel, { country_code: land, tax_region: null, created_at: "2026-06-01T10:00:00Z", ...meer }); };
const NIEUWSTE = readFileSync(new URL("../src/releaseNotes.js", import.meta.url), "utf8").match(/date:\s*"([^"]+)"/)[1];

export const delen = {
  "groet: eigenaar, één keer, daarna de releasenote": { doe: async (t) => {
    const h = await open(t, { scherm: "dashboard", apparaat: "iphone", vooraf: salon("BQ") }), p = h.p; await op(h, "2027-01-03");
    t.goed("groet staat er, met Bon aña op Bonaire", !!(await p.$(GROET)) && /Bon aña Gelukkig nieuwjaar/i.test(await tekst(p)) && /Team Vellu/.test(await tekst(p)), (await p.$(GROET)) ? await tekst(p) : "geen groet");
    t.goed("geen tweede venster erachter", !(await nieuws(p)) && (await p.$$("[role=dialog]")).length === 1); const chat = () => p.evaluate(() => !!document.querySelector("[aria-label='Hulp'], [aria-label='Help'], [data-support-chat]")); t.goed("geen chatknop over de groet heen", !(await chat())); await h.plaat("groet"); await p.click("[data-greeting-close]"); await wacht(900); t.goed("chatknop weer terug", await chat()); t.goed("dicht, en er springt niets achteraan", !(await p.$(GROET)) && !(await nieuws(p)));
    await p.reload({ waitUntil: "domcontentloaded" }); await totdat(() => nieuws(p), 15000); t.goed("volgende keer: geen groet, wel wat er nieuw is", !(await p.$(GROET)) && (await nieuws(p))); await h.dicht();
  } },
  "groet: niet na 7 januari en niet voor een nieuwe salon": { doe: async (t) => {
    const a = await open(t, { scherm: "dashboard", vooraf: salon("BQ", { tax_region: "BQ-SAB" }) }); await op(a, "2027-01-08", "9999"); t.goed("8 januari: geen groet", !(await a.p.$(GROET))); await op(a, "2027-01-04", "9999"); t.goed("4 januari wel, op Saba zonder Papiaments", !!(await a.p.$(GROET)) && !/Bon a/i.test(await tekst(a.p))); await a.dicht();
    const b = await open(t, { scherm: "dashboard", vooraf: salon("NL") }); await op(b, "2027-01-07", "9999"); t.goed("7 januari nog wel, in Nederland zonder Papiaments", !!(await b.p.$(GROET)) && !/Bon a/i.test(await tekst(b.p))); await b.p.keyboard.press("Escape"); await wacht(300); t.goed("Escape sluit", !(await b.p.$(GROET))); await b.dicht();
    const n = await open(t, { scherm: "dashboard", vooraf: salon("NL", { created_at: (NIEUWSTE > "2027-01-02" ? NIEUWSTE : "2027-01-02") + "T10:00:00Z" }) }); await op(n, "2027-01-05", ""); t.goed("nieuwe salon: geen groet, en ook geen oude releasenotes", !(await n.p.$(GROET)) && !(await nieuws(n.p))); await n.dicht();
  } },
  "groet: teamlid op de telefoon": { doe: async (t) => {
    const h = await open(t, { scherm: "pagina", adres: "/staff", apparaat: "iphone", taal: "es", donker: true, vooraf: alsTeamlid }), p = h.p; await op(h, "2027-01-03");
    t.goed("teamlid ziet hem ook, in haar taal", !!(await p.$(GROET)) && /Feliz año nuevo/i.test(await tekst(p))); t.goed("past op het scherm", await p.$eval(GROET + " [role=dialog]", (e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && e.scrollHeight <= e.clientHeight + 1; })); await h.plaat("groet");
    await p.click("[data-greeting-close]"); await wacht(400); await p.reload({ waitUntil: "domcontentloaded" }); await wacht(3000); t.goed("één keer", !(await p.$(GROET))); await h.dicht();
  } },
};
