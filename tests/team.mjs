// Medewerker bewerken (Instellingen, Team). Eigenaren drukten op de zwevende
// Opslaan-knop en dachten dat het bewaard was; nu is er één knop die alles doet.
import { open, totdat, wacht } from "./lib.mjs";

const team = (S) => { S.team = ["Stylist Een", "Stylist Twee"].map((name, i) => ({ id: "m" + (i + 1), name, role: "Nagels", email: `een${i}@example.test`, bio: "", owner_id: S.uid, active: true, position: i, user_id: "u" + i, working_hours: { 1: { open: "09:00", close: "17:30", closed: false } }, staff_services: [{ service_id: "s1" }], staff_service_prices: [] })); };
export const begin = async (t, o = {}) => {
  const h = await open(t, { scherm: "dashboard", vooraf: team, ...o }), p = h.p;
  Object.assign(h, {
    // Klik op een zichtbare knop met precies deze tekst; de hoeveelste als er meer zijn.
    druk: async (s, n = 0) => { const ok = await p.evaluate((s, n) => { const e = [...document.querySelectorAll("button,[role=tab]")].filter((x) => x.offsetParent && x.textContent.trim() === s)[n]; e?.click(); return !!e; }, s, n); if (!ok) t.goed(`knop "${s}" gevonden`, false); await wacht(350); },
    tab: async (s) => { await p.evaluate((s) => [...document.querySelectorAll("[data-tour=settings-tabs] button, [data-tour=settings-tabs] [role=tab]")].find((x) => x.textContent.trim().startsWith(s)).click(), s); await wacht(500); },
    naarTeam: async () => { await h.nav("instellingen"); await h.tab("Team"); },
    bewerk: (n = 0) => h.druk(o.taal === "en" ? "Edit" : "Bewerk", n),
    vul: async (oud, nieuw) => { const v = await p.evaluateHandle((o) => [...document.querySelectorAll("input")].find((x) => x.offsetParent && x.value === o), oud); if (!v.asElement()) return t.goed(`veld "${oud}" gevonden`, false); await p.evaluate((e) => e.select(), v); await v.type(nieuw); await wacht(200); },
    balk: () => p.evaluate(() => document.querySelector("[data-settings-savebar]")?.innerText.replace(/\s+/g, " ").trim() ?? null),
    knoppen: () => p.evaluate(() => [...document.querySelectorAll("button")].filter((x) => x.offsetParent !== null || getComputedStyle(x).position === "fixed").filter((x) => /^(opslaan|save)$/i.test(x.textContent.trim())).length),
    vraag: () => p.evaluate(() => document.querySelector("[data-unsaved-settings], [role=dialog][aria-modal=true]")?.innerText.replace(/\s+/g, " ") || ""),
    formulier: () => p.evaluate(() => !!document.querySelector("[data-staff-cancel]")),
    // Wat is er weggeschreven over medewerkers, en over de salon?
    leden: () => (h.S.geschreven || []).filter((x) => x.tabel === "staff_members"), salon: () => (h.S.geschreven || []).filter((x) => x.tabel === "profiles" && x.wat?.business_name),
    dialoog: async (s) => { await p.evaluate((s) => [...document.querySelectorAll("[role=dialog] button")].find((x) => x.textContent.trim() === s).click(), s); await wacht(800); },
    opslaan: async () => { await h.klik("[data-settings-save]"); await wacht(700); },
  });
  await h.nav("instellingen"); await h.tab(o.tab || "Team"); return h;
};

const rondje = (o) => async (t) => {
  const h = await begin(t, o), en = o.taal === "en";
  t.goed("Team zonder bewerken: geen Opslaan-knop", (await h.knoppen()) === 0 && (await h.balk()) === null, await h.balk());
  await h.bewerk(); t.goed("bewerken: precies één Opslaan-knop", (await h.knoppen()) === 1, String(await h.knoppen()));
  t.goed("met haar naam erbij", /Stylist Een (Bewerken|Editing)/.test(await h.balk()), await h.balk());
  await h.vul("Nagels", "Wimpers"); t.goed("aangepast: niet opgeslagen", /Stylist Een (Niet opgeslagen|Unsaved)/.test(await h.balk()), await h.balk());
  const buiten = await h.p.evaluate(() => { const r = document.querySelector("[data-settings-savebar]").getBoundingClientRect(); return r.left < 0 || r.right > innerWidth || r.bottom > innerHeight; }); t.goed("balk past in beeld", !buiten);
  await h.opslaan(); const [w] = h.leden(); t.goed("één keer bewaard, bij de goede medewerker", h.leden().length === 1 && w.wie === "m1" && w.wat.role === "Wimpers" && w.wat.name === "Stylist Een" && w.wat.email === "een0@example.test" && w.wat.working_hours[1].open === "09:00", JSON.stringify(h.leden()));
  t.goed("ook haar diensten", (h.S.geschreven || []).some((x) => x.tabel === "staff_services" && x.hoe === "POST" && x.wat[0].staff_id === "m1" && x.wat[0].service_id === "s1")); t.goed("de salon zelf niet aangeraakt", h.salon().length === 0);
  t.goed("melding met haar naam", (en ? /Stylist Een saved/ : /Stylist Een opgeslagen/).test(await h.melding()), await h.melding()); t.goed("formulier dicht, knop weg", !(await h.formulier()) && (await h.balk()) === null);
  t.goed("haar rij is in beeld", await totdat(() => h.p.evaluate(() => { const r = document.querySelector("[data-staff-row=m1]").getBoundingClientRect(); return r.top > 60 && r.bottom < innerHeight - 60; }), 3000));
  await h.bewerk(); await h.opslaan(); t.goed("niets veranderd: niets weggeschreven, wel dicht", h.leden().length === 1 && !(await h.formulier())); await h.dicht();
};

export const delen = {
  "medewerker bewerken op de laptop": { doe: rondje({ apparaat: "laptop" }) },
  "medewerker bewerken op de telefoon": { doe: rondje({ apparaat: "iphone", taal: "en" }) },

  "medewerker bewerken: weggaan zonder opslaan": { doe: async (t) => {
    const h = await begin(t), p = h.p; await h.bewerk(); await h.nav("agenda"); t.goed("niets veranderd: gewoon weg", !(await h.vraag()));
    await h.naarTeam(); t.goed("en het formulier is dicht", !(await h.formulier())); await h.bewerk(); await h.vul("Nagels", "Wimpers"); await h.nav("agenda");
    t.goed("wel veranderd: eerst de vraag, met haar naam", /Wijzigingen opslaan\?.*Team: Stylist Een/.test(await h.vraag()), await h.vraag());
    await h.klik("[data-unsaved-stay]"); await wacht(300); t.goed("verder aanpassen: alles staat er nog", (await h.formulier()) && /Niet opgeslagen/.test(await h.balk()) && h.leden().length === 0);
    await h.nav("agenda"); await h.klik("[data-unsaved-discard]"); await wacht(500); await h.naarTeam(); await h.bewerk(); t.goed("niet opslaan: het oude staat er weer", h.leden().length === 0 && (await p.evaluate(() => [...document.querySelectorAll("input")].some((x) => x.value === "Nagels"))));
    await h.vul("Nagels", "Wimpers"); await h.nav("agenda"); await h.klik("[data-unsaved-save]"); await wacht(900); t.goed("opslaan in de vraag bewaart haar, en gaat door", h.leden().length === 1 && h.leden()[0].wat.role === "Wimpers" && !(await h.vraag()) && !(await p.$("[data-tour=settings-tabs]")), JSON.stringify(h.leden()));
    await h.dicht();
  } },

  "medewerker bewerken: samen met andere instellingen": { doe: async (t) => {
    const h = await begin(t), p = h.p; await h.bewerk(); await h.vul("Nagels", "Wimpers"); await h.tab("Planning"); t.goed("ander tabblad: haar naam blijft bij de knop", /Stylist Een Niet opgeslagen/.test(await h.balk() || ""), await h.balk());
    await h.tab("Salon"); await h.vul("Voorbeeldsalon", "Voorbeeldsalon 2"); await h.opslaan(); await wacht(500);
    t.goed("één druk bewaart allebei", h.leden().length === 1 && h.salon().length === 1 && h.salon()[0].wat.business_name === "Voorbeeldsalon 2", JSON.stringify(h.S.geschreven?.map((x) => x.tabel))); t.goed("daarna is alles opgeslagen", (await p.$eval("[data-settings-savebar]", (e) => e.dataset.settingsSavebar)) === "clean");
    await h.tab("Team"); await h.bewerk(); await h.vul("een0@example.test", "geen adres"); await h.tab("Planning"); await h.opslaan(); t.goed("klopt er iets niet: terug naar haar formulier, niets bewaard", (await h.formulier()) && h.leden().length === 1 && /Ongeldig e-mailadres/.test(await h.melding()), await h.melding()); await h.dicht();
  } },

  "medewerker bewerken: uitnodiging precies één keer": { doe: async (t) => {
    const h = await begin(t, { vooraf: (S) => { team(S); S.team[0].user_id = null; } }), mails = () => (h.S.uitnodigingen || []).length;
    await h.bewerk(); await h.vul("een0@example.test", "nieuw@example.test"); h.S.weiger = "staff_services"; await h.opslaan(); t.goed("diensten mislukt: nog geen uitnodiging", mails() === 0 && (await h.formulier()));
    h.S.weiger = null; await h.opslaan(); t.goed("nog eens opslaan: nu wel, één keer", mails() === 1 && h.S.uitnodigingen[0].staff_id === "m1" && !(await h.formulier()), String(mails()));
    h.S.traag = 1200; await h.bewerk(); await h.vul("nieuw@example.test", "ander@example.test"); await h.klik("[data-settings-save]"); await wacht(200); await h.bewerk(); await wacht(400); if (await h.vraag()) { await wacht(4000); await h.dialoog("Opslaan"); }
    const twee = await totdat(async () => /Stylist Twee/.test(await h.balk() || ""), 6000); await wacht(1500); t.goed("tijdens het opslaan een ander teamlid openen: één uitnodiging erbij", mails() === 2, String(mails())); t.goed("en dat teamlid is open", twee && /Stylist Twee Bewerken/.test(await h.balk() || ""), await h.balk()); await h.dicht();
  } },

  "medewerker bewerken: niets stil kwijt": { doe: async (t) => {
    const h = await begin(t), p = h.p, heeft = (s) => p.evaluate((s) => [...document.querySelectorAll("input")].some((x) => x.offsetParent && x.value === s), s);
    await h.bewerk(); await h.vul("Nagels", "Wimpers"); await h.bewerk(); t.goed("ander teamlid openen: eerst opslaan?", /Stylist Een is nog niet opgeslagen/.test(await h.vraag()), await h.vraag()); await h.druk("Terug"); t.goed("terug: niets kwijt", (await heeft("Wimpers")) && h.leden().length === 0);
    await h.bewerk(); await p.evaluate(() => [...document.querySelectorAll("[role=dialog] button")].find((x) => x.textContent.trim() === "Opslaan").click()); await wacht(900); t.goed("opslaan: de eerste bewaard, de tweede open", h.leden().length === 1 && h.leden()[0].wie === "m1" && (await heeft("Stylist Twee")) && /Stylist Twee Bewerken/.test(await h.balk()), await h.balk());
    await h.vul("Nagels", "Brows"); await h.klik("[data-staff-cancel]"); await wacht(300); t.goed("annuleer met wijzigingen: eerst vragen", /niet bewaren\?/.test(await h.vraag()), await h.vraag()); await h.druk("Terug"); t.goed("terug: het staat er nog", await heeft("Brows"));
    h.S.weiger = "staff_members"; await h.opslaan(); t.goed("opslaan mislukt: formulier blijft open, niet opgeslagen", (await heeft("Brows")) && /Niet opgeslagen/.test(await h.balk()) && !/Twee opgeslagen/.test(await h.melding())); h.S.weiger = null;
    const was = h.leden().length; await p.evaluate(() => { const k = document.querySelector("[data-settings-save]"); k.click(); k.click(); }); await wacht(900); t.goed("dubbel tikken: één keer bewaard", h.leden().length === was + 1 && h.leden().at(-1).wie === "m2" && h.leden().at(-1).wat.role === "Brows", String(h.leden().length - was));
    await h.bewerk(1); await h.klik("[data-staff-cancel]"); await wacht(300); t.goed("annuleer zonder wijzigingen: meteen dicht", !(await h.vraag()) && !(await h.formulier())); await h.dicht();
  } },
};
