// Barcodes binnenkrijgen: vaste scanner (USB/bluetooth) en camera. Gedeeld door
// de Kassa, het productformulier en Voorraad tellen (27-12-2026, Tammy Taylor
// Bonaire heeft een Metrologic op de laptop: "Scan" opende daar de webcam en
// wat de scanner las kwam nergens aan).
import { useEffect, useRef } from "react";

// Controlecijfer: het laatste cijfer van een winkelbarcode volgt uit de rest.
const checkDigit = (s) => (10 - ([...s].reverse().reduce((n, d, i) => n + d * (i % 2 ? 1 : 3), 0) % 10)) % 10;
const checkOk = (s) => /^(\d{8}|\d{12,14})$/.test(s) && checkDigit(s.slice(0, -1)) === +s.slice(-1);

// Op een Belgisch of Frans toetsenbord (AZERTY) staan op de cijferrij zonder Shift
// deze tekens. Voor tekst die al in een veld staat: alleen omzetten als het HELE
// stuk eruit bestaat, want "l'été" is gewoon een woord. Bij een scan weten we meer:
// zie usKey hieronder.
const ROW = { "&": 1, "é": 2, '"': 3, "'": 4, "(": 5, "-": 6, "§": 6, "è": 7, "_": 8, "!": 8, "ç": 9, "à": 0 };
const rowDigits = (s) => (/^[&é"'(\-§è_!çà]{4,}$/i.test(s) && new Set(s).size > 1 ? [...s.toLowerCase()].map((x) => ROW[x]).join("") : s);

// Sommige scanners zetten iets om de code heen: "]E0" (soort barcode) of een
// letter ("F"). Alleen weghalen als er een geldige winkelbarcode overblijft, en
// letters erachter nooit: 874818012315 en 874818012315RX zijn bij Tammy Taylor
// Bonaire twee producten.
export const cleanCode = (s) => {
  const t = rowDigits(String(s || "").trim()), b = t.replace(/\s/g, "");
  const m = /^[^\da-z][a-z]\d(\d{8}|\d{12,14})$/i.exec(b) || /^\D{0,2}(\d{12,14})[^\da-z]{0,2}$/i.exec(b);
  return m && checkOk(m[1]) ? m[1] : t;
};
// Code vergelijken: spaties weg, en bij een echte barcode ook de nullen vooraan
// (een UPC van 12 cijfers komt uit sommige scanners als EAN met een 0 ervoor).
export const normCode = (s) => {
  const t = String(s || "").replace(/\s/g, "").toUpperCase();
  return /^\d{8,}$/.test(t) ? t.replace(/^0+/, "") : t;
};
// Welke producten horen bij deze code? Eerst ALTIJD precies. Past er niets, dan
// zonder de tekens eromheen, en daarna met het controlecijfer erbij (sommige
// scanners sturen dat niet mee). Niet andersom: een code in de lijst waar een
// cijfer aan ontbreekt kan van een ander product zijn. Dan liever "onbekend".
export const codeHits = (list, code) => {
  const raw = normCode(code), exact = raw ? (list || []).filter((p) => p.barcode && normCode(p.barcode) === raw) : [];
  if (exact.length || !raw) return exact;
  const k = normCode(cleanCode(code)), at = (v) => (list || []).filter((p) => p.barcode && normCode(cleanCode(p.barcode)) === v);
  const hits = at(k);
  return hits.length || !/^\d{7,13}$/.test(k) ? hits : at(k + checkDigit(k));
};
export const looksScannable = (s) => /^(\d{8}|\d{12,14})$/.test(String(s || "").replace(/\s/g, ""));

// Op een computer staat ALTIJD eerst de vaste scanner klaar, nooit vanzelf de
// camera. Dat ging mis bij Tammy Taylor Bonaire (28-12-2026) omdat we (1) de
// camera onthielden na één klik op "Gebruik de camera" en (2) op "pointer: fine"
// keken, wat op een Windows-laptop met aanraakscherm onwaar kan zijn. Dus: niets
// onthouden, en op het soort apparaat kijken.
export const onComputer = () => {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/Windows NT|CrOS/.test(ua)) return true;
  if (/Android|iPhone|iPad|iPod/.test(ua)) return false;
  if (/Macintosh/.test(ua)) return !(navigator.maxTouchPoints > 1); // een iPad noemt zich Mac
  return !!window.matchMedia?.("(pointer: fine)").matches; // Linux; ook Android-tablets in bureaubladweergave
};

// ── Vaste scanner ─────────────────────────────────────────────────────
// Zo'n scanner is voor de computer een toetsenbord: hij typt de code razendsnel
// en (meestal) een Enter. We herkennen hem aan het tempo, dus het maakt niet uit
// waar de cursor staat. Tijden komen van het toetsenbord zelf (e.timeStamp):
// hapert de pagina even, dan lijkt gewoon typen niet ineens een scanner.
export const SCAN_GAP = 50; // ms tussen twee tekens; typen haalt dat niet
// Een trage of haperende scanner komt boven die 50 ms uit. Dan plakken we de
// stukken aan elkaar, maar alleen als het samen een geldige barcode is
// (controlecijfer klopt): gewoon typen wordt zo nooit voor een scan aangezien.
const SLOW_GAP = 250;
const isCode = (s) => /\d/.test(s) && (s.length >= 6 || /^\d{4,5}$/.test(s));
// Een scanner drukt op de toets van een Amerikaans toetsenbord. Staat de computer
// op AZERTY, dan maakt die van "1" een "&" en van "A" een "Q". Daarom lezen we ook
// mee welke TOETS het was. Dat gebruiken we per hele scan, en alleen als er een
// cijfertoets zonder Shift bij zat die geen cijfer gaf: dat bestaat op een gewoon
// toetsenbord niet. Nooit per teken: dan wordt RQ5518 een ander product (RA5518),
// en van een goed ingestelde Franse scanner wordt VB-7310 ineens VB67310.
const NONE = "\0"; // deze toets zegt niets, dan houden we wat er binnenkwam
const SIGN = { Minus: "-", Slash: "/", Period: ".", BracketRight: "]", Space: " " }, SHIFTED = { Minus: "_", Equal: "+" };
const usKey = (e) => {
  const c = e.code || "";
  if (/^Key[A-Z]$/.test(c)) return e.shiftKey ? c[3] : c[3].toLowerCase();
  if (e.shiftKey) return SHIFTED[c] || NONE;
  if (/^Digit\d$/.test(c)) return /\d/.test(e.key) ? NONE : c[5];
  return SIGN[c] || NONE;
};
const readAs = (raw, us) => (/\d/.test(us) && !us.includes(NONE) ? us : raw);
const setField = (el, value) => {
  const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
};
const fieldOf = (el) => (el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(checkbox|radio|button|submit|range|color|file)$/.test(el.type))) ? el : null);

// takes(code, veld, twijfel) = hoort deze scan bij dit scherm? Bij twijfel is de
// code misschien niet compleet, of door iemand getypt. Zo nee, dan blijft de code
// gewoon in het veld staan waar de cursor stond (bijv. een kadoboncode). Zo ja,
// dan krijgt dat veld zijn oude tekst terug en gaat de code naar onScan, met
// het tijdstip van het eerste teken en dat veld erbij.
export function useScannerKeys({ enabled, takes, onScan }) {
  const cb = useRef({ takes, onScan });
  useEffect(() => { cb.current = { takes, onScan }; });
  useEffect(() => {
    if (!enabled) return;
    // buf = het stuk in scannertempo, lead = wat er vlak daarvoor al binnen was.
    // usBuf en usLead: dezelfde toetsen op een Amerikaans toetsenbord.
    let buf = "", lead = "", usBuf = "", usLead = "", at = 0, el = null, before = "", began = 0, first = "", firstAt = 0, timer = 0, cut = false, restTill = 0; // cut: vlak hiervoor kwam er iets binnen dat we los hebben gelaten; restTill: tot dan hoort een Enter nog bij de scan
    const clear = () => { buf = ""; lead = ""; usBuf = ""; usLead = ""; el = null; clearTimeout(timer); };
    const now = () => readAs(buf, usBuf), all = () => readAs(lead + buf, usLead + usBuf);
    const joined = () => !!lead && all().length >= 12 && checkOk(all());
    const finish = () => {
      // Niet aan te tonen dat het samen klopt? Alleen een losse geldige code mag
      // dan zonder het stuk ervoor (dat was gewoon typen); anders hoort het erbij.
      const whole = !!lead && (joined() || !checkOk(cleanCode(now()))), code = whole ? all() : now(), field = el, was = whole ? first : before, from = whole ? firstAt : began;
      // Traag en gewoon in cijfers: dat kan ook iemand zijn die vlot typt. Of er
      // ging vlak hiervoor iets anders vooraf ("V", hapering, "B-7310").
      const unsure = cut || (whole && code === lead + buf);
      clear();
      if (cb.current.takes && !cb.current.takes(code, field, unsure)) return false;
      // badInput: in een leeg getalveld blijft anders het "-" van een Franse 6 staan.
      if (field?.isConnected && (field.value !== was || field.validity?.badInput)) setField(field, was);
      cb.current.onScan(code, from, field);
      return true;
    };
    const add = (ch, t, us = NONE) => {
      if (!buf || t - at > SCAN_GAP) {
        if (buf && t - at <= SLOW_GAP && /^\d{1,13}$/.test(all())) { lead += buf; usLead += usBuf; }
        else { cut = t - at <= SLOW_GAP; clear(); el = fieldOf(document.activeElement); first = el ? el.value : ""; firstAt = t; }
        buf = ""; usBuf = ""; before = el ? el.value : ""; began = t;
      }
      buf += ch; usBuf += us; at = t;
      clearTimeout(timer);
      // Scanner die geen Enter stuurt: na een korte stilte is de code compleet.
      // Klopt het controlecijfer (nog) niet, dan iets langer wachten op de rest.
      if (/\d{8,}/.test(now()) || joined()) timer = setTimeout(() => { if (finish()) restTill = performance.now() + 400; }, checkOk(cleanCode(all())) ? 180 : 320);
    };
    // Alt-stand: de scanner typt elk teken als Alt + een getal op het numerieke
    // blok (Alt+0053 = "5"). Het teken is er pas als Alt weer los is.
    let altNum = "";
    const onUp = (e) => {
      if (e.key !== "Alt") return;
      const n = +altNum; altNum = "";
      if (n > 32 && n < 127) add(String.fromCharCode(n), e.timeStamp); else clear();
    };
    const onKey = (e) => {
      if (e.key === "Alt" && !e.repeat) { altNum = ""; return; }
      if (e.altKey && !e.ctrlKey && /^Numpad\d$/.test(e.code)) { altNum += e.code.slice(-1); return; }
      if (e.metaKey || e.altKey || e.repeat) { clear(); return; }
      if (/^(Shift|CapsLock|NumLock|Control)$/.test(e.key)) return;
      // Klaar: Enter of Tab, en bij sommige scanners Ctrl+M, Ctrl+J of Ctrl+C.
      if (e.key === "Enter" || e.key === "Tab" || (e.ctrlKey && (/^[a-z]$/i.test(e.key) || /^Key[A-Z]$/.test(e.code)))) {
        // Vlak na een scan is dit de rest van dezelfde afsluiting (bijv. Enter + Ctrl+J).
        // Kort houden: wie meteen zelf op Enter drukt, wil het aantal opslaan.
        const rest = !buf && e.timeStamp < restTill;
        if (rest || ((isCode(now()) ? e.timeStamp - at < 150 || joined() : joined()) && e.timeStamp - at <= SLOW_GAP && finish())) { e.preventDefault(); e.stopImmediatePropagation(); restTill = e.timeStamp + 100; return; }
        clear(); return;
      }
      // Een spatie midden in een scan ("SKU 01") drukt anders op de knop waar de
      // cursor nog op staat: een product te veel, of ineens geen korting. Ook niet
      // doorgeven: onze schakelaars luisteren zelf naar de spatie.
      if (e.key === " " && buf && e.timeStamp - at <= SCAN_GAP && !fieldOf(document.activeElement)) { e.preventDefault(); e.stopPropagation(); }
      if (e.key.length === 1 && !e.ctrlKey) { add(e.key, e.timeStamp, usKey(e)); return; }
      clear();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onUp, true);
    return () => { clear(); window.removeEventListener("keydown", onKey, true); window.removeEventListener("keyup", onUp, true); };
  }, [enabled]);
}

// ── Camera ────────────────────────────────────────────────────────────
// Eén beeld aflezen op streepjescodes. Alleen streepjes: op veel flesjes staat
// er een QR-code naast, en dat is een webadres. ZXing kijkt standaard naar 25
// rijen; TRY_HARDER naar honderden, wat een gewone telefoon te zwaar is. Daarom
// 120 rijen over het hele beeld, en elke derde keer een kwartslag gedraaid, voor
// een barcode die rechtop op een flesje staat.
const ROWS = 120;
export function barReader(Z) {
  const { BarcodeFormat: F, DecodeHintType: H } = Z;
  const hints = new Map([[H.TRY_HARDER, true], [H.POSSIBLE_FORMATS, [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128, F.CODE_39]]]);
  const bars = new Z.MultiFormatOneDReader(hints);
  let turn = 0;
  return (canvas) => {
    const w = canvas.width, h = canvas.height, px = canvas.getContext("2d").getImageData(0, 0, w, h).data;
    const turned = ++turn % 3 === 0, W = turned ? h : w, across = turned ? w : h, rows = Math.min(ROWS, across);
    const gray = (x, y) => { const i = (turned ? x * w + y : y * w + x) * 4; return 306 * px[i] + 601 * px[i + 1] + 117 * px[i + 2]; };
    const out = new Uint8ClampedArray(W * rows);
    for (let r = 0; r < rows; r++) {
      const y = Math.floor(((r + 0.5) * across) / rows), y2 = Math.min(across - 1, y + 1); // twee rijen gemiddeld: minder ruis
      for (let x = 0; x < W; x++) out[r * W + x] = (gray(x, y) + gray(x, y2)) >> 11;
    }
    // Bij elke andere fout dan "niets gevonden" stopt ZXing met scannen.
    try { return bars.decode(new Z.BinaryBitmap(new Z.GlobalHistogramBinarizer(new Z.RGBLuminanceSource(out, W, rows))), hints); }
    catch { throw new Z.NotFoundException(); }
  };
}

// ZXing wordt pas geladen als iemand scant (~100 KB). Een code telt pas als hij
// twee keer hetzelfde gelezen is: een half gelezen barcode kan toevallig kloppen.
export async function openScanCamera(video, onCode) {
  const [{ BrowserCodeReader }, Z] = await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
  const reader = new BrowserCodeReader(new Z.MultiFormatOneDReader(new Map()), new Map(), { delayBetweenScanAttempts: 100, delayBetweenScanSuccess: 100 });
  reader.decodeFromCanvas = barReader(Z); // zelfde camera-afhandeling, eigen aflezing
  let prev = "", prevAt = 0;
  return reader.decodeFromConstraints({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } } }, video, (res) => {
    const code = String(res?.getText?.() || "").trim();
    if (!code) return;
    const now = Date.now(), twice = code === prev && now - prevAt < 1500;
    prev = code; prevAt = now;
    if (twice) onCode(code);
  });
}
