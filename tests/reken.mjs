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
  "belasting per land": { chrome: false, doe: script("scripts/tax-engine-check.mjs") },
  "automatisch betalen": { chrome: false, doe: script("src/autopay.test.mjs") },
};
