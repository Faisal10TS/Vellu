// De beheerpagina (vellu.cc/admin), met verzonnen salons.
import { open, wacht, totdat } from "./lib.mjs";
import { beheerGegevens, rareGegevens } from "./beheer-gegevens.mjs";

// [tab, onderdeel van Revenue, wat er dan moet staan]
const PAGINAS = [
  ["overview", null, ["[data-needs-attention]", "[data-recent-signups]", "[data-salon-revenue]"]], ["salons", null, ["[data-salon-row]", "[data-salon-search]"]],
  ["billing", "subs", ["[data-sub-status]", "[data-ending-trials]", "[data-sub-row]"]], ["billing", "invoices", ["[data-rev-table]", "[data-rev-row]", "[data-rev-invoices]", "[data-rev-xlsx]"]],
  ["billing", "payments", ["[data-pay-row]", "[data-pay-link-row]"]], ["billing", "cancel", ["[data-cancellations-table]"]],
  ["onboarding", null, ["[data-onboarding-row]", "[data-price-import-admin]"]], ["ratings", null, ["[data-admin-rating]", "[data-admin-site-toggle]", "[data-admin-invite]"]], ["system", null, ["[data-newsletter-row]", "[data-cron-row]"]],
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
    for (const [f, hoort] of [["paying", 5], ["trial", 4], ["risk", 3], ["new", 4], ["other", 2]]) { await h.klik(`[data-salon-filter="${f}"]`); await wacht(120); const n = await aantal(h, "[data-salon-row]"), k = +/(\d+)\s*$/.exec(await h.p.$eval(`[data-salon-filter="${f}"]`, (e) => e.innerText))?.[1]; t.goed(`filter ${f}: ${hoort} salons`, n === hoort && k === hoort, `${n} regels, knop ${k}`); }
    await naar(h, "billing", "subs"); await h.klik('[data-status-part="payment failed"]'); await wacht(200); t.goed("statusbalk opent de lijst van salons", (await aantal(h, "[data-salon-row]")) === 3 && (await h.p.$eval('[data-salon-filter="risk"]', (e) => e.getAttribute("aria-pressed") || e.getAttribute("aria-checked"))) === "true");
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
  "beheer: bedragen kloppen": { doe: async (t) => {
    const G = beheerGegevens(), h = await begin(t, "laptop", G); const euro = (n) => "€" + n.toLocaleString("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), som = (l, k) => l.reduce((s, i) => s + i[k], 0);
    // 3 x Professional (35), 1 x Starter (19), 1 x Starter per jaar (190 / 12)
    const kaart = await h.p.evaluate(() => document.body.innerText.replace(/\s+/g, " ")); t.goed("maandinkomen", /Monthly income €140 5 paying salons/.test(kaart), kaart.slice(0, 300));
    const omzet = await tekst(h, "[data-salon-revenue]"); t.goed("omzet per munt, nooit bij elkaar", ["€113.530", "$40.150", "Afl. 23.100", "XCG 8.580"].every((x) => omzet.includes(x)), omzet);
    await naar(h, "billing", "invoices"); await h.klik('[data-rev-view="quarter"]'); await wacht(200);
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
