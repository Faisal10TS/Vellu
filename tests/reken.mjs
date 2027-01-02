// Regels zonder scherm: barcodes vergelijken, belasting, automatisch betalen.
import { execFileSync } from "node:child_process";
import { PROJECT, ZEEP, SERUM, VREEMD } from "./lib.mjs";

const script = (pad) => async (t) => { try { execFileSync(process.execPath, [pad], { cwd: PROJECT, encoding: "utf8", stdio: "pipe" }); t.goed(pad, true); } catch (e) { t.goed(pad, false, String(e.stdout || e).slice(-600)); } };

export const delen = {
  "barcodes vergelijken": { chrome: false, doe: async (t) => {
    const { codeHits, cleanCode } = await import("../src/scanInput.js");
    // 1 en 2: zelfde cijfers, maar de letters erachter maken het een ander product.
    // 3 en 4: een serie met /21 en /22. 5: in de lijst ontbreekt het laatste cijfer.
    const L = [{ id: 1, barcode: "874913620758" }, { id: 2, barcode: "874913620758RX" }, { id: 3, barcode: "86966900021/21" }, { id: 4, barcode: "86966900021/22" }, { id: 5, barcode: VREEMD.slice(0, -1) }, { id: 6, barcode: ZEEP }, { id: 7, barcode: SERUM.slice(1) }, { id: 8, barcode: "5413 7092 8461 2x" }, { id: 9, barcode: null }];
    const is = (code, ...ids) => { const r = codeHits(L, code).map((x) => x.id); t.goed(`${code} hoort bij ${ids.join(" en ") || "niets"}`, r.join() === ids.join(), "kreeg " + (r.join() || "niets")); };
    is("874913620758", 1); is("874913620758RX", 2); is("874913620758rx", 2); is("86966900021/21", 3); is("86966900021/22", 4); is("86966900021");
    is(ZEEP, 6); is("F" + ZEEP, 6); is("]E0" + ZEEP, 6); is(ZEEP.slice(0, -1), 6); is(SERUM, 7); is(SERUM.slice(1), 7); is("0" + SERUM, 7);
    is(VREEMD.slice(0, -1), 5); is(VREEMD); is(""); is("   "); is(null);
    // Zoals een Belgisch of Frans toetsenbord ZEEP en 4021 typt.
    is(`('&"èàçé!'§&é`, 6); is(`('&"èàçé_'-&é`, 6); t.goed("Frans: 4021", cleanCode("'àé&") === "4021", cleanCode("'àé&"));
    const oud = [{ id: 1, barcode: `('&"èàçé_'-&é` }]; t.goed("code die ooit zo is opgeslagen", codeHits(oud, ZEEP).length === 1);
    for (const s of ["éé", "çà", "éàç", "----", "Crème brûlée", "là-bas", "l'été", "KB-7Q2X9A"]) t.goed(s + " blijft zoals het is", cleanCode(s) === s, cleanCode(s));
    t.goed("opschonen: teken ervoor eraf", cleanCode("F" + ZEEP) === ZEEP); t.goed("opschonen: letters erachter blijven", cleanCode("874913620758RX") === "874913620758RX"); t.goed("opschonen: eigen code blijft", cleanCode("X004NQ11BF") === "X004NQ11BF");
  } },
  "soort apparaat en browser": { chrome: false, doe: async (t) => {
    const { deviceOf } = await import("../src/deviceKind.js"), K = "AppleWebKit/537.36 (KHTML, like Gecko)", W = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " + K, M = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", I = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)", A = "Mozilla/5.0 (Linux; Android 15; SM-X200) " + K;
    const is = (ua, wat, touch = 0) => { const d = deviceOf({ ua, touch }), k = d.os + " " + d.browser; t.goed(wat, k === wat, "kreeg " + k); };
    is(W + " Chrome/143.0.0.0 Safari/537.36", "windows chrome"); is(W + " Chrome/143.0.0.0 Safari/537.36", "windows chrome", 10); is(W + " Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0", "windows edge"); is(W + " Chrome/143.0.0.0 Safari/537.36 OPR/120.0.0.0", "windows opera"); is("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0", "windows firefox");
    is(M + " Version/18.0 Safari/605.1.15", "mac safari"); is(M + " Version/18.0 Safari/605.1.15", "ipad safari", 5); is(M, "ipad other", 5); is("Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.0.0 Mobile/15E148 Safari/604.1", "ipad chrome", 5);
    is(I + " Version/18.0 Mobile/15E148 Safari/604.1", "iphone safari", 5); is(I + " EdgiOS/143.0.0.0 Version/18.0 Mobile/15E148 Safari/604.1", "iphone edge", 5); is(I + " FxiOS/140.0 Mobile/15E148 Safari/605.1.15", "iphone firefox", 5);
    is(A + " Chrome/143.0.0.0 Mobile Safari/537.36", "android chrome", 5); is(A + " Chrome/143.0.0.0 Safari/537.36", "android_tablet chrome", 5); is(A + " SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36", "android samsung", 5); is("Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) " + K + " Chrome/143.0.0.0 Safari/537.36", "chromebook chrome"); is("Mozilla/5.0 (X11; Linux x86_64) " + K + " Chrome/143.0.0.0 Safari/537.36", "linux chrome"); is("Mozilla/5.0 (X11; Linux x86_64) " + K + " SamsungBrowser/28.0 Chrome/130.0.0.0 Safari/537.36", "android_tablet samsung", 5); is("", "other other");
    t.goed("geopend als app", deviceOf({ ua: M, standalone: true }).app === true && deviceOf({ ua: M }).app === false);
  } },
  "korting per product in de Kassa": { chrome: false, doe: async (t) => {
    const { saleDiscount, withDiscount, saleWhat } = await import("../src/saleDiscount.js"), { productReportData, discountOf } = await import("../src/reportData.js"), { receiptHTML } = await import("../src/productReport.js"), { computeTax, linesFromSale } = await import("../src/taxEngine.js");
    const R = [{ id: "a", gross: 40 }, { id: "b", gross: 30 }, { id: "c", gross: 9.9 }], is = (wat, kreeg, moet) => t.goed(wat, JSON.stringify(kreeg) === JSON.stringify(moet), "kreeg " + JSON.stringify(kreeg));
    is("25% op alles, zoals altijd", saleDiscount(R, "25", true).total, 19.98); is("25% zonder b", saleDiscount(R, "25", true, { b: true }).total, 12.48);
    is("b krijgt niets", saleDiscount(R, "25", true, { b: true }).per.b, undefined); is("alles uit", saleDiscount(R, "25", true, { a: true, b: true, c: true }).total, 0);
    is("vast bedrag nooit meer dan wat korting krijgt", saleDiscount(R, "50", false, { a: true, b: true }).total, 9.9); is("leeg, letters en min", [saleDiscount(R, "", true).total, saleDiscount(R, "x", false).total, saleDiscount(R, "-5", false).total], [0, 0, 0]); is("150% is 100%", saleDiscount(R, "150", true).total, 79.9);
    // Honderden mandjes: de delen tellen precies op, geen regel krijgt meer dan hij kost, en alles aan = het oude rekenwerk.
    let fout = ""; for (let i = 1; i <= 600 && !fout; i++) {
      const L = Array.from({ length: 1 + (i % 7) }, (_, k) => ({ id: "r" + k, gross: ((i * 37 + k * 411) % 9000) / 100 + 0.05 })), skip = Object.fromEntries(L.filter((_, k) => (i >> k) & 1).map((l) => [l.id, true])), pct = i % 2 === 0, raw = pct ? (i % 101) : (i % 90) + 0.35;
      const d = saleDiscount(L, String(raw), pct, skip), som = Math.round(Object.values(d.per).reduce((n, x) => n + x, 0) * 100) / 100; if (som !== d.total) fout = `${i}: delen ${som}, totaal ${d.total}`;
      if (L.some((l) => (d.per[l.id] || 0) > l.gross + 1e-9 || (skip[l.id] && d.per[l.id]))) fout = `${i}: regel krijgt te veel`;
      const sub = L.reduce((n, l) => n + l.gross, 0), oud = +Math.min(Math.max(0, pct ? Math.round(+(sub * raw).toFixed(6)) / 100 : raw), sub).toFixed(2); if (saleDiscount(L, String(raw), pct).total !== oud) fout = `${i}: ${saleDiscount(L, String(raw), pct).total} was ${oud}`;
    } t.goed("600 mandjes kloppen op de cent", !fout, fout);
    const P = [{ id: "a", name: "Lak", price: 20, qty: 2 }, { id: "b", name: "Cabinecrème", price: 30, qty: 1 }, { id: "c", name: "Vijl", price: 9.9, qty: 1 }], alles = withDiscount(P, saleDiscount(R, "25", true), "nl"), deel = withDiscount(P, saleDiscount(R, "25", true, { b: true }), "nl");
    is("alles: één regel onderaan", alles.map((x) => x.name + " " + x.price), ["Lak 20", "Cabinecrème 30", "Vijl 9.9", "Korting -19.98"]); is("per product eronder", deel.map((x) => x.name + " " + x.price), ["Lak 20", "Korting 25% -10", "Cabinecrème 30", "Vijl 9.9", "Korting 25% -2.48"]);
    is("een kadobon krijgt nooit korting", withDiscount([...P, { id: "giftcard", kind: "voucher_sale", name: "Kadobon", price: 50, qty: 1 }], saleDiscount(R, "10", true, { b: true }), "es").map((x) => x.name), ["Lak", "Descuento 10%", "Cabinecrème", "Vijl", "Descuento 10%", "Kadobon"]);
    is("op één regel", saleWhat(deel), "Lak ×2, Cabinecrème, Vijl, Korting 25%"); is("oude verkoop blijft gelijk", saleWhat(alles), "Lak ×2, Cabinecrème, Vijl, Korting");
    const rij = { id: "x1", date: "2027-01-02", time: "10:00", is_sale: true, service_price: 67.42, products: deel, payment_method: "pin" }, D = productReportData({ appointments: [rij], cfg: { registered: true, productRate: 21, serviceRate: 21, showTax: true, showTaxInternal: true }, lang: "nl" });
    is("rapport: korting is één rij, drie artikelen plus één extra lak", [D.products.find((x) => x.name === "Korting")?.revenue, D.totalQty, Math.round(D.totalRevenue * 100) / 100], [-12.48, 4, 67.42]); is("omzetrapport ziet de hele korting", discountOf(rij).amount, 12.48);
    const T = computeTax(linesFromSale(rij), { registered: true, productRate: 21, serviceRate: 21, showTax: true }); is("belasting over het bedrag na korting", [T.taxableGross, T.grandTotal, T.lines.length], [67.42, 67.42, 5]);
    const bon = receiptHTML({ salon: { name: "Voorbeeld" }, sale: rij, lang: "nl", taxCfg: {} }).replace(/<[^>]+>/g, " ").replace(/\s+/g, " "); t.goed("op de bon staat de korting onder het product", /2 x Lak .?40,00 Korting 25% -.?10,00 Cabinecrème .?30,00 Vijl .?9,90 Korting 25% -.?2,48/.test(bon), bon.slice(0, 300));
  } },
  "belasting per land": { chrome: false, doe: script("scripts/tax-engine-check.mjs") },
  "automatisch betalen": { chrome: false, doe: script("src/autopay.test.mjs") },
};
