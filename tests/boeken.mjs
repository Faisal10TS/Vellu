// Wat een klant ziet: de boekingspagina, een hele boeking, en de website.
import { open, wacht } from "./lib.mjs";

const zie = (p) => p.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
const knop = (p, tekst) => p.evaluate((s) => { const b = [...document.querySelectorAll("button")].find((x) => new RegExp(s, "i").test(x.textContent.trim()) && x.offsetParent && !x.disabled); b?.click(); return !!b; }, tekst);

const boeking = (apparaat) => async (t) => {
  const h = await open(t, { scherm: "boeken", apparaat, adres: "/voorbeeldsalon", ingelogd: false }), p = h.p;
  await p.waitForFunction(() => /Manicure/.test(document.body.innerText), { timeout: 15000 }); t.goed("salon met diensten en prijzen", /Voorbeeldsalon/i.test(await zie(p)) && /Pedicure 45 min \$45/.test(await zie(p)), (await zie(p)).slice(0, 300));
  // De knop Boeken in de kaart van Pedicure: het kleinste blok met die naam én een knop.
  await p.evaluate(() => { let e = [...document.querySelectorAll("*")].find((x) => x.offsetParent && !x.children.length && x.textContent.trim() === "Pedicure"); while (!e.querySelector("button")) e = e.parentElement; [...e.querySelectorAll("button")].find((b) => /Boeken/i.test(b.textContent)).click(); }); await wacht(1200); t.goed("Boeken bij een dienst: die staat al gekozen", /1 behandeling geselecteerd/i.test(await zie(p)));
  await knop(p, "^Volgende"); await p.waitForFunction(() => /Kies een Datum/i.test(document.body.innerText), { timeout: 8000 }); await wacht(800);
  // De vierde open dag, op wat er op de knop staat ("do 31"): telefoon en laptop hebben andere knoppen.
  const dag = await p.evaluate(() => { const d = [...document.querySelectorAll("button, [role=button]")].filter((x) => x.offsetParent && x.getAttribute("aria-disabled") !== "true" && !x.disabled && /^(ma|di|wo|do|vr|za|zo)\s*\d{1,2}(\D|$)/i.test(x.innerText.replace(/\s+/g, " ").trim())); d[3]?.click(); return d.length; }); t.goed("er zijn dagen te kiezen", dag > 3, String(dag)); await wacht(1000);
  const tijd = await p.evaluate(() => { const e = [...document.querySelectorAll("*")].find((x) => x.offsetParent && !x.children.length && /^11:00$/.test(x.textContent.trim())); e?.click(); return !!e; }); t.goed("er zijn tijden te kiezen", tijd); await wacht(600);
  await knop(p, "^Volgende"); await p.waitForSelector("#vl-f-first", { timeout: 8000 });
  await p.type("#vl-f-first", "Test"); await p.type("#vl-f-last", "Klant"); await p.type("#vl-f-email", "klant@example.test"); await knop(p, "^Volgende"); await wacht(1200);
  t.goed("overzicht vóór het bevestigen klopt", /Pedicure \$45/.test(await zie(p)) && /11:00/.test(await zie(p)) && /totaal \$45/i.test(await zie(p)), (await zie(p)).slice(0, 400)); t.goed("nog niets verstuurd", !h.S.boeking);
  await p.evaluate(() => [...document.querySelectorAll("input[type=checkbox]")].filter((x) => !x.checked).forEach((x) => x.click())); await wacht(200); await knop(p, "^(Bevestig|Boek|Afspraak bevestigen)"); await wacht(1500);
  const keer = (h.S.vragen || []).filter((x) => x.naam === "count_page_visit"); t.goed("bezoek één keer geteld, zonder iets over de klant", keer.length === 1 && JSON.stringify(keer[0].wat) === '{"p_slug":"voorbeeldsalon"}', JSON.stringify(keer));
  const b = h.S.boeking; t.goed("boeking verstuurd met de juiste gegevens", b?.salon_slug === "voorbeeldsalon" && b?.service_ids?.join() === "s2" && b?.time === "11:00" && b?.client?.email === "klant@example.test", JSON.stringify(b || {}).slice(0, 400));
  t.goed("bevestiging in beeld", !(await p.$("#vl-f-first")) && /bevestigd|geboekt|bedankt|ontvangen|tot dan/i.test(await zie(p)), (await zie(p)).slice(0, 400)); await h.dicht();
};

export const delen = {
  "klant boekt op de telefoon": { doe: boeking("iphone") },
  "klant boekt op de laptop": { doe: boeking("laptop") },
  "reviewlink telt niet als bezoek": { doe: async (t) => {
    const h = await open(t, { scherm: "boeken", apparaat: "iphone", adres: "/voorbeeldsalon?review=true", ingelogd: false }); await wacht(3000);
    t.goed("niet geteld", (await zie(h.p)).length > 80 && !(h.S.vragen || []).some((x) => x.naam === "count_page_visit")); await h.dicht();
  } },
  // Een logo zonder achtergrond liet de omslagfoto erdoorheen schijnen (01-01-2027).
  "logo zonder achtergrond: dicht vlak, nooit de omslagfoto erdoorheen": { doe: async (t) => {
    const logo = (kleur, vlak = "") => "data:image/svg+xml;base64," + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240">${vlak}<circle cx="120" cy="120" r="70" fill="none" stroke="${kleur}" stroke-width="16"/></svg>`).toString("base64");
    const WIT = "rgb(255, 255, 255)", DONKER = "rgb(23, 20, 18)";
    const proef = async (naam, { donker = false, apparaat = "laptop", logo_url, wil }) => {
      const h = await open(t, { scherm: "boeken", apparaat, donker, adres: "/voorbeeldsalon", ingelogd: false, vooraf: (S) => Object.assign(S.profiel, { logo_url, booking_theme: donker ? "dark" : "light" }) }), p = h.p;
      await p.waitForSelector(".profile-hero-logo", { timeout: 15000 }); await wacht(700);
      const kleur = await p.$$eval(".profile-hero-logo, img.profile-header-logo", (l) => l.map((x) => getComputedStyle(x).backgroundColor));
      t.goed(naam, kleur.length === (logo_url ? 2 : 1) && kleur.every((k) => (wil ? k === wil : /^rgb\(/.test(k))), kleur.join(" | ")); await h.dicht();
    };
    await proef("roze logo op de lichte pagina: wit", { logo_url: logo("#f89ca7"), wil: WIT });
    await proef("roze logo op de donkere pagina: donker", { logo_url: logo("#f89ca7"), donker: true, wil: DONKER });
    await proef("wit logo op de lichte pagina: donker, anders zie je het niet", { logo_url: logo("#ffffff"), apparaat: "iphone", wil: DONKER });
    await proef("zwart logo op de donkere pagina: wit", { logo_url: logo("#000000"), apparaat: "iphone", donker: true, wil: WIT });
    await proef("logo met een eigen achtergrond: gewoon het thema", { logo_url: logo("#ffffff", '<rect width="240" height="240" fill="#fff"/>'), wil: WIT });
    await proef("zonder logo, alleen de letter: ook dicht", { logo_url: "" });
  } },
  "website en losse pagina's": { doe: async (t) => {
    for (const [adres, apparaat] of [["/", "laptop"], ["/", "iphone"], ["/owner?login", "iphone"], ["/staff", "laptop"], ["/privacy", "iphone"], ["/voorwaarden", "laptop"], ["/contact", "iphone"]]) {
      const h = await open(t, { scherm: "pagina", apparaat, adres, ingelogd: false }); await wacht(2500); const s = await zie(h.p);
      t.goed(`${adres} op de ${apparaat}`, s.length > 80 && !/Er ging iets mis|Something went wrong/.test(s), s.slice(0, 200)); await h.dicht();
    }
  } },
};
