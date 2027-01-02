// De rondleiding (src/AppTour.jsx, tourSteps in src/OwnerApp.jsx). Hij wees op de
// telefoon bij 6 van de 10 kaarten naar niets en sloeg Kassa over (02-01-2027).
// Elke kaart moet iets aanwijzen dat echt in beeld is, en er niet overheen liggen.
import { afspraak, open, wacht, totdat } from "./lib.mjs";

const vers = (plan) => (S) => { S.profiel.created_at = new Date().toISOString(); S.profiel.plan = plan; S.afspraken = []; S.diensten = []; };
const geen = () => { localStorage.setItem("vellu_install_dismissed_owner", "true"); };

// De uitlichting schuift naar de volgende plek: meten als hij er is, stilstaat en niet
// meer onderweg is (op een trage computer staat hij ook stil vóór hij vertrekt).
const stil = async (p) => {
  const nu = () => p.evaluate(() => { const k = document.querySelector("[data-app-tour]"); if (!k) return "weg"; const r = (e) => { const q = e.getBoundingClientRect(); return [q.left, q.top, q.width, q.height].map(Math.round); }; return JSON.stringify([k.dataset.appTour, k.firstElementChild.style.boxShadow.includes("9999px") && !k.getAnimations({ subtree: true }).some((a) => a.playState === "running"), r(k.firstElementChild), r(k.querySelector("[role=dialog]"))]); });
  let was = await nu(), gelijk = 0; for (let i = 0; i < 90 && gelijk < 3; i++) { await wacht(90); const x = await nu(); gelijk = x === was && (x === "weg" || x.includes("true")) ? gelijk + 1 : 0; was = x; }
};
// Wat staat er nu: kaart, wat er aangewezen wordt, en welk element daar staat.
const lees = (p) => p.evaluate(() => {
  const k = document.querySelector("[data-app-tour]"); if (!k) return null;
  const d = k.querySelector("[role=dialog]"), b = d.getBoundingClientRect(), r = k.firstElementChild.getBoundingClientRect(), raak = k.firstElementChild.style.boxShadow.includes("9999px");
  const in_ = (e) => { const q = e.getBoundingClientRect(); return q.width > 0 && q.left >= r.left - 1 && q.right <= r.right + 1 && q.top >= r.top - 1 && q.bottom <= r.bottom + 1; };
  return {
    stap: +k.dataset.appTour, kop: d.getAttribute("aria-label"), tekst: d.innerText.replace(/\s+/g, " "), raak,
    wijst: raak ? [...document.querySelectorAll("[data-tour]")].filter((e) => in_(e)).map((e) => e.dataset.tour).join(",") : "",
    past: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight && d.scrollWidth <= d.clientWidth,
    los: !raak || b.right <= r.left + 1 || b.left >= r.right - 1 || b.bottom <= r.top + 1 || b.top >= r.bottom - 1,
    bedekt: raak ? Math.max(0, Math.min(b.right, r.right) - Math.max(b.left, r.left)) * Math.max(0, Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top)) / (r.width * r.height) : 0,
    focus: d.contains(document.activeElement), menu: !!document.querySelector("[data-more-sheet]"),
  };
});
const begin = async (t, { maat, ...o }, plan = "professional") => {
  const h = await open(t, { scherm: "dashboard", opstart: geen, vooraf: vers(plan), ...o }); if (maat) await h.p.setViewport({ width: maat[0], height: maat[1], deviceScaleFactor: 1, isMobile: maat[0] < 900, hasTouch: maat[0] < 900 }); h.wachtOp = (s, ms = 8000) => totdat(() => h.p.$(s), ms);
  await h.wachtOp("[data-start-action=tour]", 15000); await h.p.$eval("[data-start-action=tour]", (e) => e.click()); await h.wachtOp("[data-app-tour]"); await wacht(500); return h;
};
// Doorlopen met de knop, niet met de pijltjes: zo doet een salon het ook.
const verder = async (p) => { await p.evaluate(() => [...document.querySelectorAll("[data-app-tour] [role=dialog] button")].pop().click()); await wacht(150); await stil(p); };
const loop = async (h) => { const uit = []; for (let i = 0; i < 12; i++) { await stil(h.p); const s = await lees(h.p); if (!s) break; uit.push(s); await verder(h.p); } return uit; };

const TABS = "[data-tour=settings-tabs] button, [data-tour=settings-tabs] [role=tab]";
// Tikt op de knop met deze tekst, zodra hij er staat.
const tik = (p, r, in_ = "button") => totdat(() => p.evaluate((r, s) => { const e = [...document.querySelectorAll(s)].find((x) => x.getBoundingClientRect().width > 0 && new RegExp(r).test(x.textContent.trim())); e?.click(); return !!e; }, r, in_), 15000);
const TEL = "nav-dashboard|nav-agenda|nav-kassa|nav-klanten|nav-analytics,nav-facturen,nav-instellingen|help";

export const delen = {
  ...Object.fromEntries([["telefoon", "iphone", "nl", false], ["laptop", "laptop", "en", false], ["telefoon, Spaans, donker", "iphone", "es", true], ["ipad", "ipad", "nl", false]].map(([naam, apparaat, taal, donker]) => [`rondleiding: elke kaart wijst iets aan, ${naam}`, { doe: async (t) => {
    const h = await begin(t, { apparaat, taal, donker }), s = await loop(h);
    t.goed("zes kaarten, elk op de goede plek", s.map((x) => x.wijst).join("|") === TEL, s.map((x) => `${x.kop}: ${x.wijst}`).join(" | "));
    t.goed("kaart past en ligt nooit over wat hij aanwijst", s.every((x) => x.past && x.los), JSON.stringify(s.filter((x) => !x.past || !x.los).map((x) => x.kop)));
    t.goed("de cursor blijft op de kaart, ook bij de kassa", s.every((x) => x.focus), JSON.stringify(s.filter((x) => !x.focus).map((x) => x.kop)));
    t.goed("geen lange streepjes of pijltjes in de tekst", s.every((x) => !/[—→]/.test(x.tekst)));
    t.goed("aan het eind: menu dicht, startlijst in beeld, hulpknop terug", await h.p.evaluate(() => !document.querySelector("[data-app-tour], [data-more-sheet]") && !!document.querySelector("[data-start-action=tour]") && !!document.querySelector("[data-tour=help]")));
    await h.dicht();
  } }])),

  // Gemeten: op 375x553 (kleine iPhone in Safari) lag de kaart over het hele Meer-menu,
  // liggend over de hulpknop.
  ...Object.fromEntries([[[375, 553], "nl", 0], [[360, 560], "es", 0], [[320, 568], "es", 0.1], [[844, 390], "nl", 0.5]].map(([maat, taal, mag]) => [`rondleiding: scherm van ${maat.join("x")}`, { doe: async (t) => {
      const h = await begin(t, { apparaat: "iphone", taal, maat }), s = await loop(h), wat = maat.join("x") + " " + taal; if (maat[0] === 375) await h.plaat("klein");
      t.goed(`${wat}: zes kaarten, allemaal binnen beeld`, s.length === 6 && s.every((x) => x.past && x.raak), JSON.stringify(s.filter((x) => !x.past || !x.raak)));
      t.goed(`${wat}: niets ligt over wat hij aanwijst`, s.every((x) => x.bedekt <= (x.menu ? mag : 0)), s.map((x) => `${x.kop} ${Math.round(x.bedekt * 100)}%`).join(", ")); await h.dicht();
  } }])),

  "rondleiding: iPad draaien op de kaart met het menu": { doe: async (t) => {
    const h = await begin(t, { apparaat: "ipad" }), p = h.p, draai = async (w, hg) => { await p.setViewport({ width: w, height: hg }); await wacht(600); await stil(p); return lees(p); }; for (let i = 0; i < 4; i++) await verder(p);
    const DRIE = "nav-analytics,nav-facturen,nav-instellingen"; let s = await draai(820, 1180); t.goed("staand: menu open en aangewezen", s.menu && s.wijst === DRIE && s.past && s.los && /onder Meer/.test(s.kop), JSON.stringify(s));
    s = await draai(1180, 820); t.goed("liggend: zijmenu aangewezen, menu weg", !s.menu && s.wijst === DRIE && s.past && s.los && s.kop === "De rest", JSON.stringify(s)); await h.dicht();
  } },

  // "Tik hier en stel je vraag" moet ook echt werken.
  "rondleiding: tikken op de hulpknop opent de chat": { doe: async (t) => {
    for (const apparaat of ["iphone", "laptop"]) {
      const h = await begin(t, { apparaat }), p = h.p; for (let i = 0; i < 5; i++) await verder(p); const s = await lees(p); t.goed(`${apparaat}: naam van het tabblad klopt`, (apparaat === "iphone" ? /onder Abonnement\./ : /onder Abonnement & account\./).test(s.tekst), s.tekst);
      const q = await p.$eval("[data-tour=help]", (e) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); await p.mouse.click(...q); await wacht(900);
      t.goed(`${apparaat}: rondleiding dicht, chat open`, await p.evaluate(() => !document.querySelector("[data-app-tour]") && !!document.querySelector("[data-support-chat]"))); await h.dicht();
    }
  } },

  // "Wat is er nieuw" en de groet halen de chat weg; die wachten dan tot de volgende keer.
  "rondleiding: de chat blijft open als er nog nieuws klaarstaat": { doe: async (t) => {
    const naEind = async (wijze) => {
      const h = await open(t, { scherm: "instellingen", opstart: geen, vooraf: (S) => { S.profiel.created_at = new Date(Date.now() - 400 * 864e5).toISOString(); } }), p = h.p;
      await tik(p, "^Abonnement", TABS); await tik(p, "^Start de rondleiding$"); await totdat(() => p.$("[data-app-tour]"), 8000); await stil(p);
      await p.evaluate((u) => { localStorage.removeItem("vellu_release_seen_" + u); }, h.S.uid); for (let i = 0; i < 5; i++) await verder(p);
      if (wijze === "hulp") await p.click("[data-tour-tap]"); else await verder(p); await wacht(1600);
      const uit = await p.evaluate(() => ({ chat: !!document.querySelector("[data-support-chat]"), nieuws: !!document.querySelector("[role=dialog][aria-label='Wat is er nieuw']") })); await h.dicht(); return uit;
    };
    const hulp = await naEind("hulp"), klaar = await naEind("klaar");
    t.goed("tik op de hulpknop: chat blijft, geen nieuws eroverheen", hulp.chat && !hulp.nieuws, JSON.stringify(hulp)); t.goed("Klaar: dan komt het nieuws wel", !klaar.chat && klaar.nieuws, JSON.stringify(klaar));
  } },

  "rondleiding: salon met afspraken en iets niet opgeslagen": { doe: async (t) => {
    const h = await open(t, { scherm: "instellingen", opstart: geen, vooraf: (S) => { S.afspraken = Array.from({ length: 5 }, (_, i) => afspraak({ id: "r" + i, time: `1${i}:00`, client_name: "Klant " + i, client_email: `klant${i}@example.test`, service_duration: 60, service_price: 40, is_sale: false, booked_via: "salon" })); S.rijen = { ...S.rijen, appointments: S.afspraken }; } }), p = h.p;
    const vuil = async () => { await tik(p, "^Salon", TABS); await totdat(() => p.$("input[value='Voorbeeldsalon']"), 8000); const veld = await p.$("input[value='Voorbeeldsalon']"); await veld.click(); await p.keyboard.type("x"); await wacht(300); await tik(p, "^Abonnement", TABS); await tik(p, "^Start de rondleiding$"); await wacht(700); };
    await vuil(); t.goed("eerst de vraag", !(await lees(p)) && /Wijzigingen opslaan\?/.test(await p.evaluate(() => document.body.innerText)));
    await tik(p, "^Niet opslaan$"); await totdat(() => p.$("[data-app-tour]"), 8000); await stil(p); let s = await lees(p); t.goed("daarna start hij alsnog", s?.stap === 0, JSON.stringify(s));
    s = (await loop(h)).pop(); t.goed("laatste knop heet Klaar", /Klaar$/.test(s.tekst), s.tekst); t.goed("klaar, op het dashboard", !(await lees(p)) && (await p.evaluate(() => history.state?.vl)) === "owner:dashboard");
    await h.dicht();
  } },

  // Op een saloncomputer gaat het slot er bij Agenda vanzelf op; dan vroeg de
  // rondleiding om de pincode terwijl je die niet kon typen.
  "rondleiding: saloncomputer": { doe: async (t) => {
    const h = await begin(t, { apparaat: "laptop", vooraf: (S) => { vers("professional")(S); S.team = [{ id: "m1", name: "Stylist Een", role: "Nagels", email: "een@example.test", owner_id: S.uid, active: true, position: 0, staff_services: [], staff_service_prices: [] }]; S.rpc = { my_salon_computers: () => [], salon_computer_seen: true, salon_computer_off: true }; } }), p = h.p;
    const pin = async (n) => { for (let i = 0; i < n; i++) { await p.waitForSelector("[data-pin-input]", { timeout: 5000 }); await p.type("[data-pin-input]", "2468"); await wacht(600); } }, dicht = () => p.evaluate(() => !document.querySelector("[data-app-tour]")), slot = () => p.$("[data-nav-locked=dashboard]");
    await p.keyboard.press("Escape"); await wacht(500); await h.nav("instellingen"); await p.evaluate(() => [...document.querySelectorAll("[data-tour=settings-tabs] button, [data-tour=settings-tabs] [role=tab]")].find((x) => /^Team/.test(x.textContent.trim())).click()); await p.waitForSelector("[data-salon-pc-on]", { timeout: 8000 }); await h.klik("[data-salon-pc-on]"); await pin(2); await wacht(600);
    await h.nav("agenda"); await wacht(400); t.goed("op slot", !!(await slot())); await h.nav("dashboard"); await pin(1); await wacht(600); await p.$eval("[data-start-action=tour]", (e) => e.click()); await wacht(700);
    const s = await loop(h); t.goed("alle zes kaarten, zonder pincode ertussen", s.length === 6 && s.map((x) => x.wijst).join("|") === TEL, s.map((x) => x.wijst).join("|")); t.goed("klaar: op het dashboard, nog open", await dicht() && !(await slot()));
    await p.$eval("[data-start-action=tour]", (e) => e.click()); await wacht(600); await verder(p); await verder(p);
    await p.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange")); }); await wacht(700); t.goed("scherm uit: op slot en de rondleiding is weg", await dicht() && !!(await slot()));
    await h.nav("instellingen"); await pin(1); await wacht(500); t.goed("de pincode typen werkt daarna gewoon", !(await slot()) && (await p.evaluate(() => history.state?.vl || "")).startsWith("owner:instellingen")); await h.dicht();
  } },

  "rondleiding: Overslaan en Esc halverwege, en Starter zonder Kassa": { doe: async (t) => {
    const h = await begin(t, { apparaat: "iphone" }, "starter"), p = h.p, weg = () => p.evaluate(() => !document.querySelector("[data-app-tour], [data-more-sheet]") && !!document.querySelector("[data-start-action=tour]"));
    for (let i = 0; i < 3; i++) await verder(p); let s = await lees(p); t.goed("Starter: geen Kassa, menu open bij de vierde kaart", s.stap === 3 && s.menu && /4\/5/.test(s.tekst) && !/Analytics/.test(s.tekst), JSON.stringify(s));
    await p.evaluate(() => [...document.querySelectorAll("[data-app-tour] button")].find((b) => /Overslaan/.test(b.textContent)).click()); await wacht(600); t.goed("Overslaan: menu dicht en terug bij de startlijst", await weg());
    await p.$eval("[data-start-action=tour]", (e) => e.click()); await wacht(600); s = await lees(p); t.goed("opnieuw: begint weer bij de eerste kaart", s?.stap === 0, JSON.stringify(s));
    await verder(p); await p.evaluate(() => document.querySelectorAll("[data-app-tour] [role=dialog] button")[1].focus()); await p.keyboard.press("Enter"); await wacht(500); t.goed("Enter op Terug gaat terug", (await lees(p)).stap === 0);
    await verder(p); await p.keyboard.press("Escape"); await wacht(600); t.goed("Esc: terug bij de startlijst", await weg()); await h.dicht();
  } },
};
