// De app van een teamlid (/staff), op de telefoon en op de laptop.
import { open, totdat, wacht } from "./lib.mjs";

const SALON = "00000000-0000-4000-8000-0000000000aa"; // de salon waar ze werkt, niet haar eigen login
export const alsTeamlid = (S) => {
  const lid = { id: "m1", owner_id: SALON, name: "Stylist Een", role: "Nagels", email: "een@example.test", active: true, created_at: "2026-01-01T00:00:00Z" };
  S.team = [{ ...lid, user_id: S.uid }, { ...lid, id: "m2", name: "Stylist Twee", user_id: null }];
  S.rijen = { public_staff: S.team, staff_members: [S.team[0]] };
  S.rpc = { staff_salon_profile: () => ({ ...S.profiel, id: SALON }), staff_list_appointments: [], staff_my_reviews: [], staff_invoicing_allowed: true, staff_hours_allowed: true, staff_block_allowed: true };
};
export const openTeamlid = async (t, o = {}) => {
  const h = await open(t, { scherm: "pagina", adres: "/staff", vooraf: alsTeamlid, ...o });
  await h.p.waitForFunction(() => /Stylist Een/.test(document.body.innerText), { timeout: 40000 }); await wacht(1000); return h;
};
// Taalknoppen die echt te zien en aan te tikken zijn: binnen beeld en niets eroverheen.
const talen = (p) => p.evaluate(() => [...document.querySelectorAll(".lang-btn")].filter((b) => { const r = b.getBoundingClientRect(), op = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.width && r.left >= 0 && r.right <= innerWidth && b.contains(op); }).map((b) => b.textContent.trim()).filter(Boolean).join(" "));
const kies = (p, naam) => p.evaluate((n) => [...document.querySelectorAll(".lang-btn")].find((b) => b.textContent.trim() === n && b.offsetParent)?.click(), naam);
const tekst = (p) => p.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
const MENU = "[data-mobile-nav] > *, nav .nav-item";

const rondje = (apparaat) => async (t) => {
  const h = await openTeamlid(t, { apparaat, taal: "en" }), p = h.p, ziet = (r) => totdat(async () => r.test(await tekst(p)));
  t.goed("drie talen in beeld", (await talen(p)) === "NL EN ES", await talen(p)); t.goed("begint in het Engels", /Welcome/.test(await tekst(p)));
  await kies(p, "NL"); t.goed("Nederlands: meteen", await ziet(/Welkom/)); await kies(p, "ES"); t.goed("Spaans: meteen", await ziet(/Bienvenid/), (await tekst(p)).slice(0, 200));
  const n = (await p.$$(MENU)).length; t.goed("menu gevonden", n >= 4, n);
  for (let i = 0; i < n; i++) {
    await p.evaluate((m, i) => document.querySelectorAll(m)[i].click(), MENU, i); await wacht(600);
    // Ver naar beneden schuiven: de taalknop moet blijven staan.
    await p.evaluate(() => document.querySelectorAll("[data-app-shell] > div").forEach((e) => { if (e.scrollHeight > e.clientHeight + 20) e.scrollTop = 400; })); await wacht(150);
    const s = await tekst(p); t.goed(`scherm ${i + 1} gaat open, taalknop blijft staan`, s.length > 100 && !/Algo salió mal|Something went wrong/.test(s) && (await talen(p)) === "NL EN ES", `${await talen(p)} | ${s.slice(0, 120)}`);
  }
  await h.dicht();
};

export const delen = {
  "teamlid: taal kiezen op de telefoon": { doe: rondje("iphone") },
  "teamlid: taal kiezen op de laptop": { doe: rondje("laptop") },
  "teamlid: smalle telefoon, onthouden, licht en donker": { doe: async (t) => {
    const h = await openTeamlid(t, { apparaat: "iphone", vooraf: (S) => { alsTeamlid(S); S.profiel.business_name = "Een Salon Met Een Heel Erg Lange Naam Bonaire"; } }), p = h.p;
    await p.setViewport({ width: 320, height: 568, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); await wacht(400);
    t.goed("320 breed, lange salonnaam: alles past", (await talen(p)) === "NL EN ES" && (await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)), await talen(p));
    const licht = () => p.evaluate(() => getComputedStyle(document.querySelector("[data-app-header]")).backgroundColor), was = await licht();
    await p.click("[data-app-header] button[aria-pressed=false]"); t.goed("donker werkt", await totdat(async () => (await licht()) !== was), await licht());
    await kies(p, "ES"); await wacht(300); t.goed("taal bewaard op dit apparaat", (await p.evaluate(() => localStorage.getItem("vellu_lang"))) === "es"); await h.dicht();
  } },
};
