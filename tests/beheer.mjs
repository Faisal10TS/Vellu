// De beheerpagina (vellu.cc/admin), met verzonnen salons.
import { open, wacht, totdat } from "./lib.mjs";
import { beheerGegevens, rareGegevens } from "./beheer-gegevens.mjs";

// [tab, onderdeel van Revenue, wat er dan moet staan]
const PAGINAS = [
  ["overview", null, ["[data-needs-attention]", "[data-recent-signups]", "[data-page-row]", "[data-salon-revenue]"]], ["salons", null, ["[data-salon-row]", "[data-salon-search]"]],
  ["billing", "subs", ["[data-sub-status]", "[data-ending-trials]", "[data-sub-row]"]], ["billing", "invoices", ["[data-rev-table]", "[data-rev-row]", "[data-rev-invoices]", "[data-rev-xlsx]"]],
  ["billing", "payments", ["[data-pay-row]", "[data-pay-link-row]"]], ["billing", "cancel", ["[data-cancellations-table]"]],
  ["onboarding", null, ["[data-trial-row]", "[data-trial-month]", "[data-onboarding-row]", "[data-found-row]", "[data-price-import-admin]"]], ["ratings", null, ["[data-admin-rating]", "[data-admin-site-toggle]", "[data-admin-invite]"]], ["system", null, ["[data-newsletter-row]", "[data-cron-row]"]],
];
const begin = async (t, apparaat, gegevens = beheerGegevens({ storing: true }), wacht_op = "[data-attention]") => {
  const h = await open(t, { scherm: "beheer", apparaat, taal: "en", adres: "/admin", vooraf: (S) => { S.beheerder = true; S.rpc = gegevens; } });
  await h.p.waitForSelector(wacht_op, { timeout: 20000 }); return h;
};
// Wat steekt er rechts buiten beeld? html en body knippen dat stil af
// (overflow-x: clip), dus de paginabreedte zelf zegt niets.
const tebreed = (h) => h.p.evaluate(() => [...document.querySelectorAll("#root *")].filter((e) => {
  const r = e.getBoundingClientRect(); if (!r.width || !r.height || r.right <= innerWidth + 1) return false;
  for (let q = e.parentElement; q && q !== document.body; q = q.parentElement) if (/auto|scroll/.test(getComputedStyle(q).overflowX)) return false;
  return true;
}).slice(0, 3).map((e) => `${e.tagName} "${(e.innerText || "").slice(0, 30)}"`).join(", "));
const tekst = (h, sel) => h.p.$eval(sel, (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "");
const kapotteTekst = (h) => h.p.evaluate(() => /undefined|NaN|\bnull\b|\[object|Invalid Date/.exec(document.body.innerText)?.[0] || "");
const naar = async (h, tab, deel) => { await h.zie(`[data-admin-tab="${tab}"]`); await wacht(150); if (deel) { await h.zie(`[data-money-tab="${deel}"]`); await wacht(150); } };
const aantal = (h, sel) => h.p.$$eval(sel, (e) => e.length);

const paginas = (apparaat) => async (t) => {
  const h = await begin(t, apparaat), fouten = []; h.p.on("pageerror", (e) => fouten.push(e.message));
  for (const [tab, deel, moet] of PAGINAS) {
    await naar(h, tab, deel); const wie = deel || tab, mist = []; for (const s of moet) if (!(await h.p.$(s))) mist.push(s);
    t.goed(`${wie}: alles staat er`, !mist.length, mist.join(", "));
    const breed = await tebreed(h); t.goed(`${wie}: past in de breedte`, !breed, breed);
    const kapot = await kapotteTekst(h); t.goed(`${wie}: geen kapotte tekst`, !kapot, kapot);
  }
  t.goed("geen fouten in de pagina", !fouten.length, fouten.join(" | ")); await h.dicht();
};

export const delen = {
  "beheer: elke pagina gaat open (laptop)": { doe: paginas("laptop") },
  "beheer: elke pagina gaat open (telefoon)": { doe: paginas("iphone") },
  "beheer: links, filters en taken": { doe: async (t) => {
    const h = await begin(t, "laptop");
    for (const [soort, doel] of [["cron", "[data-cron]"], ["newsletter_paused", "[data-newsletters]"], ["payment_failed", "[data-payments]"], ["leaving", "[data-cancellations]"], ["stuck", "[data-onboarding-stuck]"], ["trial_ending", "[data-subs]"]]) {
      await naar(h, "overview"); await h.klik(`[data-attention="${soort}"] button`); await wacht(200); t.goed(`${soort} brengt je naar de juiste pagina`, !!(await h.p.$(doel)));
    }
    await naar(h, "salons");
    // Aantallen uit de lijst in beheer-gegevens.mjs, met de hand geteld.
    for (const [f, hoort] of [["paying", 5], ["trial", 4], ["risk", 4], ["new", 4], ["other", 2]]) { await h.klik(`[data-salon-filter="${f}"]`); await wacht(120); const n = await aantal(h, "[data-salon-row]"), k = +/(\d+)\s*$/.exec(await h.p.$eval(`[data-salon-filter="${f}"]`, (e) => e.innerText))?.[1]; t.goed(`filter ${f}: ${hoort} salons`, n === hoort && k === hoort, `${n} regels, knop ${k}`); }
    await naar(h, "billing", "subs"); await h.klik('[data-status-part="payment failed"]'); await wacht(200); t.goed("statusbalk opent de lijst van salons", (await aantal(h, "[data-salon-row]")) === 4 && (await h.p.$eval('[data-salon-filter="risk"]', (e) => e.getAttribute("aria-pressed") || e.getAttribute("aria-checked"))) === "true");
    await naar(h, "system"); t.goed("stilgevallen taak is rood en staat bovenaan", (await h.p.$eval("[data-cron-row]", (e) => `${e.dataset.cronRow} ${e.dataset.cronLevel}`)) === "db-backup down" && !!(await h.p.$("[data-cron-stale]"))); await h.dicht();
  } },
  "beheer: salon uitzetten en verwijderen": { doe: async (t) => {
    const h = await begin(t, "laptop"), er = async (s) => !!(await h.p.$(s)); await naar(h, "salons");
    t.goed("geen uitzetknop in de lijst zelf", !(await er("[data-salon-deactivate]")));
    const [naam, wie] = await h.p.$eval("[data-salon-row] [data-salon-open]", (e) => [e.innerText, e.dataset.salonOpen]); await h.klik("[data-salon-row] [data-salon-open]"); await h.p.waitForSelector("[data-salon-detail]"); t.goed("paneel van die salon", (await h.p.$eval("[data-salon-detail]", (e) => e.innerText)).includes(naam));
    await h.klik("[data-salon-deactivate]"); await wacht(200); t.goed("vraagt eerst", (await er("[data-salon-action-modal=deactivate]")) && !h.S.functies?.some((f) => f.naam === "admin-salon"));
    await h.p.keyboard.press("Escape"); await wacht(200); t.goed("Escape sluit alleen het venster", !(await er("[data-salon-action-modal]")) && (await er("[data-salon-detail]")));
    await h.klik("[data-salon-deactivate]"); await wacht(200); await h.p.type("[data-salon-reason]", "op verzoek"); await h.klik("[data-salon-action-go]");
    const stuur = () => h.S.functies?.filter((f) => f.naam === "admin-salon") || []; t.goed("stuurt de juiste salon door, met reden", await totdat(async () => stuur().length === 1 && stuur()[0].wat.action === "deactivate" && stuur()[0].wat.reason === "op verzoek" && stuur()[0].wat.owner_id === wie), JSON.stringify(stuur()));
    t.goed("uitslag staat in het paneel", await totdat(async () => /is deactivated/.test(await h.p.$eval("[data-salon-detail] [data-salon-action-msg]", (e) => e.innerText).catch(() => ""))));
    // De melding hoort bij deze salon: niet in het paneel van een andere.
    await h.klik("[data-salon-detail-close]"); await wacht(200); t.goed("paneel dicht: uitslag bovenaan", /is deactivated/.test(await tekst(h, "[data-salon-action-msg]")));
    await h.p.evaluate((w) => [...document.querySelectorAll("[data-salon-row] [data-salon-open]")].find((e) => e.dataset.salonOpen !== w).click(), wie); await h.p.waitForSelector("[data-salon-detail]"); await wacht(200); t.goed("niet bij een andere salon", !(await er("[data-salon-detail] [data-salon-action-msg]")));
    await h.p.keyboard.press("Escape"); await wacht(200); await h.klik(`[data-salon-row] [data-salon-open="${wie}"]`); await wacht(300);
    // Uitgezette salon: verwijderen kan pas na het overtypen van de naam.
    h.S.rpc.admin_salons_list = h.S.rpc.admin_salons_list.map((s) => (s.id === wie ? { ...s, deactivated_at: new Date().toISOString(), deactivated_reason: "op verzoek" } : s)); await h.zie("[data-admin-refresh]"); await h.p.waitForSelector("[data-salon-delete]", { timeout: 8000 });
    await h.klik("[data-salon-delete]"); await wacht(200); const dicht = () => h.p.$eval("[data-salon-action-go]", (e) => e.disabled); t.goed("verwijderen zit op slot", await dicht());
    await h.p.type("[data-salon-confirm]", naam); await wacht(150); t.goed("open na het overtypen van de naam", !(await dicht()));
    await h.klik("[data-salon-action-go]"); t.goed("daarna paneel dicht en uitslag bovenaan", await totdat(async () => !(await er("[data-salon-detail]")) && /is deleted/.test(await h.p.$eval("[data-salon-action-msg]", (e) => e.innerText).catch(() => ""))));
    const weg = stuur().filter((f) => f.wat.action === "delete"); t.goed("één keer verwijderd, de juiste salon, met de overgetypte naam", weg.length === 1 && weg[0].wat.owner_id === wie && weg[0].wat.confirm === naam, JSON.stringify(weg)); await h.dicht();
  } },
  "beheer: mislukte actie noemt de salon": { doe: async (t) => {
    const h = await begin(t, "laptop"); h.S.antwoord = { "admin-salon": { error: "mollie_failed", detail: ["sub_1"] } }; await naar(h, "salons");
    const naam = await h.p.$eval("[data-salon-row] [data-salon-open]", (e) => e.innerText); await h.klik("[data-salon-row] [data-salon-open]"); await h.p.waitForSelector("[data-salon-deactivate]"); await h.klik("[data-salon-deactivate]"); await wacht(200); await h.klik("[data-salon-action-go]");
    t.goed("melding met naam", await totdat(async () => { const s = await tekst(h, "[data-salon-detail] [data-salon-action-msg]"); return s.startsWith(naam) && /Mollie could not be stopped/.test(s); }), await tekst(h, "[data-salon-action-msg]")); await h.dicht();
  } },
  "beheer: stiller dan normaal": { doe: async (t) => {
    const h = await begin(t, "laptop"); const s = await tekst(h, '[data-attention="quiet"]');
    t.goed("alleen de salon die stiller is, met de notitie erbij", /Brows by Mila ?3 new bookings in 14 days, usually 11, note \d+ \w+$/.test(s) && (await aantal(h, '[data-attention="quiet"] [data-salon-open]')) === 1, s);
    await h.klik('[data-attention="quiet"] button'); await wacht(200); t.goed("staat ook in de lijst onder At risk", (await aantal(h, "[data-salon-quiet]")) === 1 && /3 new bookings/.test(await tekst(h, "[data-salon-quiet]")));
    // Een salon die opzegde, in de proef zit of pas begint, hoort hier niet.
    const zet = async (m) => { h.S.rpc.admin_salon_activity = h.S.rpc.admin_salon_activity.map((a, i) => (m[i] ? { ...a, new_14d: m[i][0], usual_14d: m[i][1] } : a)); await h.zie("[data-admin-refresh]"); await wacht(500); await naar(h, "overview"); return tekst(h, '[data-attention="quiet"]'); };
    t.goed("opgezegd, proef, gratis en gestopt niet", !/Zeezicht|Pure Skin|Demo|Oude Studio|Lash Lounge/.test(await zet({ 5: [0, 20], 8: [0, 20], 12: [0, 20], 13: [0, 20], 7: [0, 20] })));
    const grens = await zet({ 4: [6, 11], 0: [5, 10], 1: [4, 10], 2: [1, 3], 3: [0, null] }); t.goed("precies de helft niet, minder wel, klein aantal niet, niets nieuws altijd", /Coral Nails ?4 new/.test(grens) && /Island Glow ?no new bookings in 14 days(?!, usually)/.test(grens) && !/Mila|Magnolia|Lavendel/.test(grens), grens); await h.dicht();
  } },
  "beheer: proefperiodes en hoe ze Vellu vonden": { doe: async (t) => {
    const h = await begin(t, "laptop"); await naar(h, "onboarding");
    // Betaald: 5 betalend + opgezegd + mislukt + gestopt = 8; niet betaald: Lash Lounge. Gratis telt niet.
    const kop = await tekst(h, "[data-trials]"); t.goed("aantallen", /4 running now\. 8 of 9 finished trials became paying\./.test(kop), kop.slice(0, 200)); t.goed("wie niet betaalde staat erbij", /Did not pay: Lash Lounge/.test(kop) && /1 did not pay\./.test(kop), kop);
    const rijen = await h.p.$$eval("[data-trial-row]", (e) => e.map((x) => `${x.dataset.trialRow}|${x.innerText.replace(/\s+/g, " ")}`)); t.goed("snelst aflopend bovenaan, met stand", /^No services yet\|Bella Vista Spa.*2 days left/.test(rijen[0]) && /^On track\|Pure Skin/.test(rijen[1]) && /^Only 1 booking\|Nagelstudio Noor/.test(rijen[2]) && rijen.length === 4, rijen.join(" / "));
    const som = await h.p.$$eval("[data-trial-month]", (e) => e.reduce((a, x) => { const m = /(\d+) of (\d+) paid/.exec(x.innerText); return m ? [a[0] + +m[1], a[1] + +m[2]] : a; }, [0, 0])); t.goed("maanden tellen op tot het totaal", som.join() === "8,9", som.join());
    const bron = await h.p.$$eval("[data-found-row]", (e) => e.map((x) => `${x.dataset.foundRow}:${/\d+/.exec(x.innerText)[0]}`).join()); t.goed("bronnen, doorverwezen salon telt vanzelf", bron === "instagram:2,salon:1,outreach:1,none:10", bron); await h.dicht();
  } },
  // Zelfde regel als de mail (send-activation-nudges): kalenderdagen, 3 dagen.
  "beheer: wie loopt vast, en welke mail kreeg ze": { doe: async (t) => {
    const g = beheerGegevens(), dagNl = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Europe/Amsterdam" });
    // Laatste uur van de kalenderdag van `n` dagen terug: nog geen n x 24 uur geleden.
    const laat = (n) => { let d = Date.now() - n * 864e5; while (dagNl(d + 36e5) === dagNl(d)) d += 36e5; return new Date(d).toISOString(); };
    const zet = (i, o) => { const r = g.admin_onboarding.find((x) => x.slug === i); Object.assign(r, o); return r.business_name; };
    const drie = zet("atelier-jasmijn", { created_at: laat(3), appts: 1 }), twee = zet("pure-skin-studio", { created_at: laat(2), appts: 0 });
    const h = await begin(t, "laptop", g, "[data-needs-attention]"), lijst = await tekst(h, '[data-attention="stuck"]');
    t.goed("derde dag wel, tweede dag nog niet", lijst.includes(drie) && !lijst.includes(twee), lijst);
    t.goed("de laatste mail staat erbij, ook die van halverwege", new RegExp(`Bella Vista Spa ?no services, emailed ${new Date(Date.now() - 3 * 864e5).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`).test(lijst), lijst);
    await naar(h, "onboarding"); const blok = await tekst(h, "[data-onboarding-stuck]"); t.goed("zegt drie dagen", /three days after signing up/.test(blok) && !/four/.test(blok), blok.slice(0, 200));
    t.goed("korte naam van de mail", /Halfway, \d+ \w+ ?Add services, \d+ \w+/.test(blok), blok.slice(0, 600)); await h.dicht();
  } },
  "beheer: bezoeken en wie de afspraak maakte": { doe: async (t) => {
    const h = await begin(t, "laptop"), B = h.S.rpc.admin_booking_sources, som = (k) => B.reduce((a, r) => a + r[k], 0), getal = async (n) => +(await tekst(h, `[data-pages-total="${n}"]`)).replace(/\D/g, "");
    t.goed("totalen kloppen", (await getal("Page visits")) === som("visits_30d") && (await getal("Booked online")) === som("online_30d") && (await getal("Added by the salon")) === som("salon_30d"), await tekst(h, "[data-booking-pages]"));
    const kop = await tekst(h, "[data-booking-pages]"); t.goed("zegt vanaf wanneer er geteld is, en wie nog geen bezoek had", /Counted since \d+ \w+, so not a full month yet/.test(kop) && /No visits in this period: Bella Vista Spa/.test(kop), kop);
    t.goed("eerst acht, meeste bezoeken bovenaan", (await aantal(h, "[data-page-row]")) === 8); await h.klik("[data-pages-all]"); await wacht(150);
    const rijen = await h.p.$$eval("[data-page-row]", (e) => e.map((x) => [x.dataset.pageRow, x.innerText.replace(/\s+/g, " ")])), van = (i) => rijen.find((r) => r[0] === B[i].owner_id)?.[1] || "", getallen = rijen.map((r) => B.find((b) => b.owner_id === r[0]).visits_30d);
    t.goed("daarna allemaal, op volgorde", rijen.length === B.filter((b) => b.visits_30d + b.online_30d + b.salon_30d > 0).length && getallen.every((n, i) => !i || n <= getallen[i - 1]), getallen.join());
    t.goed("percentage van de bezoeken klopt", van(0).endsWith("20%") && van(0).includes(`${B[0].online_30d} online, ${B[0].salon_30d} by the salon`), van(0)); t.goed("bij zes bezoeken nog geen percentage", /—$/.test(van(9)), van(9));
    await h.p.evaluate((x) => document.querySelector(`[data-page-row="${x}"] [data-salon-open]`).click(), B[0].owner_id); await wacht(300);
    t.goed("staat ook in het paneel van de salon", (await tekst(h, "[data-salon-visits]")).replace(/\D/g, "") === String(B[0].visits_30d) && (await tekst(h, "[data-salon-online]")) === `${B[0].online_30d} of ${B[0].online_30d + B[0].salon_30d}`); await h.dicht();
    const g = beheerGegevens({ storing: false }); g.admin_booking_sources = g.admin_booking_sources.map((r) => ({ ...r, visits_30d: 0, online_30d: 0, salon_30d: 0, since: null }));
    const l = await begin(t, "iphone", g, "[data-booking-pages]"); await wacht(400); t.goed("eerste dag: nog niets geteld", /Nothing counted yet/.test(await tekst(l, "[data-booking-pages]"))); await l.dicht();
  } },
  "beheer: notities": { doe: async (t) => {
    const h = await begin(t, "iphone"), vragen = (n) => (h.S.vragen || []).filter((v) => v.naam === n).map((v) => v.wat); await naar(h, "salons");
    const [een, twee] = await h.p.$$eval("[data-salon-row]", (e) => e.slice(0, 2).map((x) => x.querySelector("[data-salon-open]")?.dataset.salonOpen || x.dataset.salonOpen)); const pak = async (w) => { await h.p.evaluate((x) => document.querySelector(`[data-salon-row] [data-salon-open="${x}"], [data-salon-row][data-salon-open="${x}"]`).click(), w); await h.p.waitForSelector("[data-salon-notes]"); await wacht(150); }, dicht = async () => { await h.p.keyboard.press("Escape"); await wacht(200); };
    await pak(een); t.goed("leeg kun je niet bewaren", await h.p.$eval("[data-note-add]", (e) => e.disabled)); await h.p.type("[data-note-text]", "Wil een stempelkaart");
    // Half getypt en even weg: niet kwijt, en niet bij een andere salon.
    await dicht(); await pak(twee); t.goed("andere salon begint leeg", (await h.p.$eval("[data-note-text]", (e) => e.value)) === ""); await dicht(); await pak(een); t.goed("half getypt blijft staan", (await h.p.$eval("[data-note-text]", (e) => e.value)) === "Wil een stempelkaart");
    h.S.rpc.admin_salon_note_add_echt = h.S.rpc.admin_salon_note_add; h.S.rpc.admin_salon_note_add = "FOUT"; await h.zie("[data-note-add]"); t.goed("mislukt: melding en tekst blijft", await totdat(async () => /Not saved/.test(await tekst(h, "[data-note-error]")) && (await h.p.$eval("[data-note-text]", (e) => e.value)) === "Wil een stempelkaart"));
    h.S.rpc.admin_salon_note_add = h.S.rpc.admin_salon_note_add_echt; await h.zie("[data-note-add]"); t.goed("bewaard bij de juiste salon, veld leeg", await totdat(async () => /Wil een stempelkaart/.test(await tekst(h, "[data-salon-note]")) && (await h.p.$eval("[data-note-text]", (e) => e.value)) === "") && vragen("admin_salon_note_add").at(-1).p_owner === een && !(await h.p.$("[data-note-error]")));
    const bron = () => h.p.$$eval('[data-found-via][aria-checked="true"]', (e) => e.map((x) => x.dataset.foundVia).join()); await h.zie('[data-found-via="google"]'); t.goed("bron gekozen", await totdat(async () => (await bron()) === "google")); await h.zie('[data-found-via="tiktok"]'); t.goed("andere bron vervangt de eerste", await totdat(async () => (await bron()) === "tiktok")); await h.zie('[data-found-via="tiktok"]'); t.goed("nog een keer tikken wist hem", await totdat(async () => (await bron()) === ""));
    await h.zie("[data-note-delete]"); await wacht(150); t.goed("wissen vraagt eerst", !vragen("admin_salon_note_delete").length && !!(await h.p.$("[data-note-delete-yes]"))); await h.zie("[data-note-delete-yes]"); t.goed("daarna weg", await totdat(async () => !(await h.p.$("[data-salon-note]")))); const breed = await tebreed(h); t.goed("past op de telefoon", !breed, breed); await h.dicht();
  } },
  "beheer: bedragen kloppen": { doe: async (t) => {
    const G = beheerGegevens(), h = await begin(t, "laptop", G); const euro = (n) => "€" + n.toLocaleString("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), som = (l, k) => l.reduce((s, i) => s + i[k], 0);
    // 3 x Professional (35), 1 x Starter (19), 1 x Starter per jaar (190 / 12)
    const kaart = await h.p.evaluate(() => document.body.innerText.replace(/\s+/g, " ")); t.goed("maandinkomen", /Monthly income €140 5 paying salons/.test(kaart), kaart.slice(0, 300));
    const omzet = await tekst(h, "[data-salon-revenue]"); t.goed("omzet per munt, nooit bij elkaar", ["€113.530", "$40.150", "Afl. 23.100", "XCG 8.580"].every((x) => omzet.includes(x)), omzet);
    await naar(h, "billing", "invoices"); await h.klik('[data-rev-view="quarter"]'); await wacht(200);
    // Het drukste kwartaal: in de eerste dagen van een nieuw kwartaal staan er nog bijna geen facturen in.
    const perKw = {}; for (const i of G.admin_subscription_invoices) { const k = `Q${Math.ceil(+i.issued_on.slice(5, 7) / 3)} ${i.issued_on.slice(0, 4)}`; perKw[k] = (perKw[k] || 0) + 1; }
    const drukste = Object.entries(perKw).sort((a, b) => b[1] - a[1])[0][0]; await h.p.evaluate((k) => [...document.querySelectorAll("[data-rev-row] button")].find((b) => b.innerText.includes(k)).click(), drukste); await wacht(200);
    // Rubriek 1a van het gekozen kwartaal, nagerekend uit de losse facturen.
    const kwartaal = await h.p.$eval('[data-rev-row] button[aria-pressed="true"]', (e) => e.innerText.trim()), [, q, jaar] = /Q(\d) (\d{4})/.exec(kwartaal), lijst = G.admin_subscription_invoices.filter((i) => i.issued_on.slice(0, 4) === jaar && Math.ceil(+i.issued_on.slice(5, 7) / 3) === +q), nl = lijst.filter((i) => i.vat_treatment === "nl_vat");
    t.goed("er zijn facturen met en zonder btw", nl.length > 0 && nl.length < lijst.length);
    t.goed("1a omzet", (await tekst(h, "[data-vat-1a-omzet]")) === `€ ${Math.floor(som(nl, "amount_excl_vat")).toLocaleString("nl-NL")}`, await tekst(h, "[data-vat-1a-omzet]")); t.goed("1a btw", (await tekst(h, "[data-vat-1a-btw]")) === `€ ${Math.floor(som(nl, "vat_amount")).toLocaleString("nl-NL")}`, await tekst(h, "[data-vat-1a-btw]"));
    const blok = await tekst(h, "[data-vat-return]"); t.goed("precieze bedragen en buiten de EU", [euro(som(nl, "amount_excl_vat")), euro(som(nl, "vat_amount")), euro(som(lijst, "total_eur") - som(nl, "total_eur"))].every((x) => blok.includes(x)), blok);
    t.goed("totaal van de facturen", (await tekst(h, "[data-rev-period]")).includes(`${lijst.length} invoices, ${euro(som(lijst, "total_eur"))}`)); await h.dicht();
  } },
  "beheer: lege en rare gegevens": { doe: async (t) => {
    const h = await begin(t, "laptop", rareGegevens()), fouten = []; h.p.on("pageerror", (e) => fouten.push(e.message));
    for (const [tab, deel] of PAGINAS) { await naar(h, tab, deel); const kapot = await kapotteTekst(h); t.goed(`${deel || tab}: geen kapotte tekst`, !kapot, kapot); }
    const rij = (n) => h.p.$eval(`[data-cron-row="${n}"]`, (e) => `${e.dataset.cronLevel} ${e.innerText.replace(/\s+/g, " ")}`).catch(() => "ontbreekt");
    t.goed("mislukte taak: rood, met de fout", /^down .*geen verbinding/.test(await rij("send-reminders")), await rij("send-reminders")); t.goed("nooit gedraaid: rood", /^down .*never ran/.test(await rij("send-birthday-emails")), await rij("send-birthday-emails")); t.goed("half gelukt: oranje", /^recovered .*only in part/.test(await rij("prepay-watch")), await rij("prepay-watch"));
    await naar(h, "overview"); const let_op = await tekst(h, '[data-attention="cron"]'); t.goed("Needs attention: mislukt en stilgevallen uit elkaar", /Appointment reminders failed/.test(let_op) && /Backup last ran/.test(let_op), let_op);
    await naar(h, "salons"); await h.klik('[data-salon-row="zonder-naam"]'); await h.p.waitForSelector("[data-salon-detail]"); await wacht(200); const kapot = await kapotteTekst(h); t.goed("paneel van een lege salon", !kapot, kapot);
    t.goed("geen fouten in de pagina", !fouten.length, fouten.join(" | ")); await h.dicht();
  } },
  "beheer: als het laden mislukt": { doe: async (t) => {
    const G = beheerGegevens(); for (const k of ["admin_billing_overview", "admin_subscriptions_list", "admin_cron_summary", "admin_newsletters"]) G[k] = "FOUT";
    const h = await begin(t, "laptop", G, "[data-admin-load-errors]"); const s = await h.p.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
    t.goed("geen €0 en geen 0 salons", /Monthly income —/.test(s) && !/€0\b/.test(s) && !/0 paying/.test(s), s.slice(0, 500)); const sys = await tekst(h, "[data-system-summary]"); t.goed("systeem zegt niet dat alles goed is", (sys.match(/Could not load/g) || []).length === 2, sys);
    await naar(h, "salons"); t.goed("alleen de filters die nog kloppen", (await h.p.$$eval("[data-salon-filter]", (e) => e.map((x) => x.dataset.salonFilter).join())) === "all,new"); t.goed("lijst staat er wel", (await aantal(h, "[data-salon-row]")) > 0); await h.dicht();
  } },
};
