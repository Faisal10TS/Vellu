// Voorraad tellen (27-12-2026, inventarisatie van Tammy Taylor Bonaire: 763
// producten). Volledig scherm: barcode scannen of zoeken, aantal intikken,
// volgende. Elk aantal gaat meteen naar de database (count_product_stock), dus
// stoppen en later of op een ander apparaat verdergaan kan altijd.
//
// - Een telling loopt vanaf profiles.stock_count_started_at tot "Afronden".
//   Geteld = products.stock_counted_at ligt daarna. Tijden van de database.
// - Zelfde product op een tweede plek: "Erbij" telt op, "Vervang" overschrijft.
//   Is het intussen op een ander apparaat geteld, dan komt applied=false terug
//   en vraagt het scherm wat de bedoeling is.
// - Eigen cijferblok in plaats van een invoerveld: na een scan opent iOS het
//   toetsenbord niet vanzelf. Een gewoon toetsenbord werkt ook.
// - Een vaste scanner werkt altijd, waar de cursor ook staat (scanInput.js).
//   Is er al een aantal ingetikt, dan gaat dat niet verloren: eerst opslaan.
// - De camera blijft aan terwijl je een aantal intikt, anders vraagt een iPhone
//   telkens opnieuw om toestemming en kost elk product een seconde extra.
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { supabase } from "./supabase.js";
import { NavIcon, selRing, fetchAllRows, dateLocale } from "./shared.jsx";
import { cleanCode, codeHits, normCode, looksScannable, onComputer, openScanCamera, useScannerKeys, SCAN_GAP } from "./scanInput.js";
import ScannerReady, { BackToScanner } from "./ScannerReady.jsx";
import { timed } from "./timed.js";

const COLS = "id, name_nl, name_en, name_es, barcode, supplier, photo_url, active, stock, stock_counted_at, position";
const PAGE = 40;

const plain = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function ScanStrip({ onCode, hidden, lang, c, accent }) {
  const videoRef = useRef(null);
  const last = useRef({ code: "", seen: 0 });
  const cb = useRef(onCode);
  const off = useRef(hidden);
  const [err, setErr] = useState("");
  useEffect(() => { cb.current = onCode; off.current = hidden; }, [onCode, hidden]);
  // Sommige telefoons pauzeren een video die even niet in beeld was.
  useEffect(() => { if (!hidden) videoRef.current?.play?.().catch(() => {}); }, [hidden]);
  useEffect(() => {
    let stopped = false, controls = null;
    (async () => {
      try {
        const got = await openScanCamera(videoRef.current, (code) => {
          // Zolang hetzelfde product voor de camera ligt telt het één keer.
          const now = Date.now(), same = code === last.current.code && now - last.current.seen < 2500;
          last.current = { code, seen: now };
          if (same || off.current) return;
          try { navigator.vibrate?.(60); } catch { /* iOS */ }
          cb.current(code);
        });
        if (stopped) got.stop(); else controls = got;
      } catch (e) {
        if (!stopped) setErr(e?.name === "NotAllowedError" ? "denied" : "none");
      }
    })();
    return () => { stopped = true; try { controls?.stop(); } catch { /* al weg */ } };
  }, []);
  const L = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  if (err) return hidden ? null : (
    <div style={{ margin: "0 16px 12px", fontSize: 13, lineHeight: 1.5, color: c.text, background: `${c.warning}14`, border: `1px solid ${c.warning}44`, borderRadius: 10, padding: "10px 12px" }}>
      {err === "denied"
        ? L("De camera staat uit. Sta hem toe in de instellingen van je telefoon of browser, of zoek op naam.", "The camera is off. Allow it in your phone or browser settings, or search by name.", "La cámara está desactivada. Permítela en los ajustes del teléfono o del navegador, o busca por nombre.")
        : L("Geen camera gevonden. Zoek op naam of typ de code.", "No camera found. Search by name or type the code.", "No se encontró ninguna cámara. Busca por nombre o escribe el código.")}
    </div>
  );
  return (
    <div aria-hidden={hidden} style={{ position: "relative", margin: hidden ? 0 : "0 16px 12px", height: hidden ? 1 : 190, opacity: hidden ? 0 : 1, borderRadius: 12, overflow: "hidden", background: "#000", flexShrink: 0 }}>
      <video ref={videoRef} muted playsInline style={{ width: "100%", height: 190, objectFit: "cover", display: "block" }} />
      <div style={{ position: "absolute", left: "10%", right: "10%", top: "50%", height: 2, background: accent, boxShadow: `0 0 12px ${accent}` }} />
    </div>
  );
}

export default function StockCount({ ownerId, products, onSync, onClose, lang, c, accent, isMobile, toast }) {
  const L = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  const num = (n) => Number(n || 0).toLocaleString(dateLocale(lang));
  const nameOf = (p) => (lang === "nl" ? (p.name_nl || p.name_en) : lang === "es" ? (p.name_es || p.name_en || p.name_nl) : (p.name_en || p.name_nl)) || "";

  const [rows, setRows] = useState(() => (products || []).filter(p => p.active !== false));
  const [since, setSince] = useState(undefined); // undefined = laden, null = geen telling
  const [loadErr, setLoadErr] = useState(false);
  const [tab, setTab] = useState("todo"); // todo | done | all
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [scanning, setScanning] = useState(false);
  const [cam, setCam] = useState(() => !onComputer()); // computer: eerst de vaste scanner
  const [open, setOpen] = useState(null); // { id, via, code }
  const [choose, setChoose] = useState(null); // producten met dezelfde code
  const [unknown, setUnknown] = useState(""); // gescande code zonder product
  const [amount, setAmount] = useState("");
  const [link, setLink] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [clash, setClash] = useState(false); // net op een ander apparaat geteld
  const [last, setLast] = useState(null);
  const [finish, setFinish] = useState(""); // "" | "ask" | "zero"
  const searchRef = useRef(null);

  const isCounted = useCallback((p) => !!(since && p?.stock_counted_at && Date.parse(p.stock_counted_at) >= Date.parse(since)), [since]);
  const merge = useCallback((list) => setRows(cur => {
    const m = new Map(list.map(x => [x.id, x]));
    return cur.map(p => (m.has(p.id) ? { ...p, ...m.get(p.id) } : p));
  }), []);

  // Tot welk moment we tellingen van andere apparaten binnen hebben. Niet uit
  // de eigen rijen afleiden: een eigen telling is vaak nieuwer dan een die nog
  // niet is opgehaald, en die werd dan nooit meer gezien.
  const seenRef = useRef("");
  const seenFrom = (list) => { for (const p of list) if (p.stock_counted_at && (!seenRef.current || Date.parse(p.stock_counted_at) > Date.parse(seenRef.current))) seenRef.current = p.stock_counted_at; };

  // ── Laden: altijd vers uit de database (de app kan al dagen openstaan) ──
  const sinceRef = useRef(null), staleRef = useRef(false), restartedRef = useRef(null);
  const load = useCallback(async () => {
    setLoadErr(false);
    const [prof, prods] = await Promise.all([
      timed(supabase.from("profiles").select("stock_count_started_at").eq("id", ownerId).maybeSingle()),
      fetchAllRows(() => timed(supabase.from("products").select(COLS).eq("owner_id", ownerId).order("position").order("id"))),
    ]);
    staleRef.current = !!(prof.error || prods.error); // mislukt: de controle hieronder haalt het in
    if (staleRef.current) { setLoadErr(true); return null; }
    restartedRef.current?.(prof.data?.stock_count_started_at);
    const list = (prods.data || []).filter(p => p.active !== false);
    seenFrom(list);
    setRows(list);
    setSince(prof.data?.stock_count_started_at || null);
    return list;
  }, [ownerId]);
  useEffect(() => { load(); }, [load]);

  // Wat een ander apparaat intussen telde, en of de telling nog loopt.
  // Op een ander apparaat opnieuw begonnen ("Alles op 0"): wat hier openstaat
  // dicht, want een half ingetikt "erbij" werd anders het hele aantal.
  useEffect(() => { sinceRef.current = since || null; }, [since]);
  useEffect(() => { restartedRef.current = (now) => {
    if (!now || !sinceRef.current || Date.parse(now) === Date.parse(sinceRef.current)) return false;
    sinceRef.current = now; setSince(now);
    setOpen(null); setChoose(null); setFinish(""); setAmount(""); setNote(""); setClash(false); setLast(null); setTab("todo");
    toast.show(L("De telling is op een ander apparaat opnieuw begonnen. Tel alles opnieuw.", "The count was restarted on another device. Count everything again.", "El recuento se ha reiniciado en otro dispositivo. Vuelve a contarlo todo."), "error");
    return true;
  }; });
  const rowsRef = useRef(rows);
  useEffect(() => { rowsRef.current = rows; }, [rows]);
  useEffect(() => {
    if (!since) return;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      // 10 s overlap: twee tellingen tegelijk komen niet altijd op volgorde binnen.
      const from = new Date(Math.max(Date.parse(since), (Date.parse(seenRef.current) || 0) - 10000)).toISOString();
      const [prof, res] = await Promise.all([
        supabase.from("profiles").select("stock_count_started_at").eq("id", ownerId).maybeSingle(),
        supabase.from("products").select("id, stock, stock_counted_at, barcode").eq("owner_id", ownerId).gte("stock_counted_at", from).order("stock_counted_at").limit(1000),
      ]);
      if (!res.error && res.data?.length) {
        seenFrom(res.data);
        // Een traag antwoord zet een verser aantal op dit scherm niet terug.
        const mine = new Map(rowsRef.current.map(p => [p.id, Date.parse(p.stock_counted_at) || 0]));
        merge(res.data.filter(r => Date.parse(r.stock_counted_at) >= (mine.get(r.id) || 0)));
      }
      if (prof.error || !prof.data) return;
      const now = prof.data.stock_count_started_at;
      if (!now) { setOpen(null); setScanning(false); setFinish(""); setSince(null); }
      else if (restartedRef.current?.(now) || staleRef.current) load();
    };
    const iv = setInterval(tick, 30000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(iv); document.removeEventListener("visibilitychange", tick); };
  }, [since, ownerId, merge, load]);

  // Scherm aan houden tijdens het tellen (waar de browser dat kan).
  useEffect(() => {
    if (!since) return;
    let lock = null, gone = false;
    navigator.wakeLock?.request?.("screen").then(l => { if (gone) l.release(); else lock = l; }).catch(() => {});
    return () => { gone = true; lock?.release?.().catch(() => {}); };
  }, [since]);

  // Wat er geteld is terug naar de app. Ook als het venster van buitenaf
  // dichtgaat (tik op een melding): anders houdt de app de oude voorraad en
  // barcode vast, en zet het bewerken van zo'n product ze weer terug.
  const synced = useRef(false), syncRef = useRef(null);
  const sync = (list, started) => { synced.current = true; onSync(list, started); };
  useEffect(() => { syncRef.current = since === undefined ? null : () => onSync(rowsRef.current, since); });
  useEffect(() => () => { if (!synced.current) syncRef.current?.(); }, []);
  const close = () => { if (since !== undefined) sync(rowsRef.current, since); onClose(); };

  const total = rows.length;
  const done = useMemo(() => rows.filter(isCounted).length, [rows, isCounted]);
  const left = total - done;

  const list = useMemo(() => {
    const words = plain(q).split(/\s+/).filter(Boolean);
    // Een code zoeken we alleen als de vraag zelf een code is: anders vindt
    // "peach 15" elk product met een 15 ergens in de barcode.
    const code = words.length === 1 && /\d{3,}/.test(words[0]) ? words[0] : "";
    const hits = rows.filter(p => {
      if (words.length) {
        const hay = plain([p.name_nl, p.name_en, p.name_es, p.supplier].join(" "));
        return words.every(w => hay.includes(w)) || (!!code && plain(p.barcode).includes(code));
      }
      return tab === "all" || (tab === "done") === isCounted(p);
    });
    if (!words.length) return hits;
    // Best passende naam bovenaan: precies, dan begint met, dan de rest.
    const want = words.join(" ");
    const rank = (p) => { const ns = [p.name_nl, p.name_en, p.name_es].filter(Boolean).map(x => plain(x).trim()); return ns.includes(want) ? 0 : ns.some(x => x.startsWith(want)) ? 1 : 2; };
    return hits.map(p => [rank(p), p]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  }, [rows, q, tab, isCounted]);

  // ── Product openen ──────────────────────────────────────────────────
  const openProduct = (p, via, code = "") => {
    setChoose(null); setUnknown(""); setNote(""); setAmount(""); setClash(false);
    // Nieuwe barcode bewaren: standaard aan als het product er nog geen heeft.
    setLink(!!code && !String(p.barcode || "").trim());
    setOpen({ id: p.id, via, code });
  };
  const onCode = (code, via) => {
    const hits = codeHits(rows, code);
    setQ("");
    if (hits.length === 1) openProduct(hits[0], via);
    else if (hits.length > 1) setChoose(hits);
    else { setUnknown(cleanCode(code)); setLimit(PAGE); }
  };
  const submitSearch = () => {
    const v = q.trim();
    if (!v) return;
    if (unknown) { if (list.length === 1) openProduct(list[0], scanning ? "scan" : "list", unknown); return; }
    if (codeHits(rows, v).length || looksScannable(cleanCode(v))) { onCode(v, "scan"); return; }
    if (list.length === 1) { setQ(""); openProduct(list[0], "list"); }
  };

  const cur = open ? rows.find(p => p.id === open.id) : null;
  const already = cur && isCounted(cur);
  const n = amount === "" ? null : parseInt(amount, 10);
  const backToWork = () => { setOpen(null); setAmount(""); setNote(""); };
  const atSearch = !!since && !open && !choose && !finish;
  useEffect(() => { if (atSearch && !isMobile) searchRef.current?.focus(); }, [atSearch, unknown, isMobile, scanning, cam]);

  const save = async (mode) => {
    if (busy || !cur || n == null) return;
    setBusy(true); setNote("");
    const expected = mode === "add" ? (cur.stock || 0) + n : n;
    const finishSave = async (row) => {
      merge([{ id: cur.id, stock: row.stock, stock_counted_at: row.stock_counted_at }]);
      setLast({ id: cur.id, name: nameOf(cur), stock: row.stock });
      if (open.code && link) {
        const { error } = await timed(supabase.from("products").update({ barcode: open.code }).eq("id", cur.id));
        if (error) toast.show(L("Het aantal is opgeslagen, de barcode niet.", "The amount was saved, the barcode wasn't.", "La cantidad se guardó, el código de barras no."), "error");
        else merge([{ id: cur.id, barcode: open.code }]);
      }
      backToWork();
    };
    try {
      const { data, error } = await timed(supabase.rpc("count_product_stock", { p_product_id: cur.id, p_amount: n, p_mode: mode }));
      const row = data?.[0];
      if (!error && row?.applied) {
        await finishSave({ stock: row.stock, stock_counted_at: row.counted_at });
        // Opgeteld bij iets anders dan hier op het scherm stond (elders geteld,
        // verkocht of op 0 gezet): zeggen, en alles vers ophalen.
        if (row.stock !== expected) { toast.show(L(`Let op: het zijn er nu ${num(row.stock)}. Het aantal was op een ander apparaat veranderd.`, `Note: the amount is now ${num(row.stock)}. It had been changed on another device.`, `Atención: ahora son ${num(row.stock)}. La cantidad había cambiado en otro dispositivo.`), "error"); load(); }
        return;
      }
      if (!error && row) {
        merge([{ id: cur.id, stock: row.stock, stock_counted_at: row.counted_at }]);
        setClash(true);
        setNote(L(`Dit product is net op een ander apparaat geteld: ${num(row.stock)}. Hoort jouw aantal erbij, of moet het in plaats daarvan?`, `This product was just counted on another device: ${num(row.stock)}. Add your amount, or use it instead?`, `Este producto se acaba de contar en otro dispositivo: ${num(row.stock)}. ¿Sumar tu cantidad o usarla en su lugar?`));
        return;
      }
      if (/no_stock_count/.test(error?.message || "")) { setOpen(null); setScanning(false); setSince(null); return; }
      if (!error) { setNote(L("Dit product bestaat niet meer.", "This product no longer exists.", "Este producto ya no existe.")); return; }
      // Verbinding weg: is het toch aangekomen? Eerst kijken, dan pas "opnieuw",
      // anders telt "Erbij" twee keer.
      const { data: now } = await timed(supabase.from("products").select("id, stock, stock_counted_at").eq("id", cur.id).maybeSingle());
      if (now && now.stock_counted_at !== (cur.stock_counted_at || null) && now.stock === expected) { await finishSave(now); return; }
      if (now) merge([now]);
      // Er is wel iets veranderd, maar niet naar wat we verwachtten: niet zeggen
      // dat het niet is opgeslagen, want dan telt het misschien dubbel.
      if (now && mode !== "replace" && now.stock_counted_at && now.stock_counted_at !== (cur.stock_counted_at || null)) {
        setNote(L(`Er staat nu ${num(now.stock)}. Kijk eerst of jouw aantal er al bij zit.`, `It now says ${num(now.stock)}. Check first whether your amount is already in it.`, `Ahora hay ${num(now.stock)}. Comprueba primero si tu cantidad ya está incluida.`));
        return;
      }
      setNote(L("Niet opgeslagen. Controleer je internet en druk nog een keer.", "Not saved. Check your internet and press again.", "No se guardó. Revisa tu conexión y pulsa de nuevo."));
    } catch {
      setNote(L("Niet opgeslagen. Controleer je internet en druk nog een keer.", "Not saved. Check your internet and press again.", "No se guardó. Revisa tu conexión y pulsa de nuevo."));
    } finally { setBusy(false); }
  };
  const mainMode = !already ? "first" : clash || open?.via === "scan" ? "add" : "replace";

  const press = (k) => setAmount(a => (k === "del" ? a.slice(0, -1) : (a === "0" ? "" : a) + k).slice(0, 5));

  // Vaste scanner: opent het product, ook als de cursor ergens anders staat.
  // Ligt er al een product open zonder aantal, dan is dit gewoon het volgende.
  const burst = useRef({ n: 0, at: 0, before: "", log: [] }); // log = het aantal vóór elke toets
  useScannerKeys({
    enabled: true,
    onScan: (code, from) => {
      if (!since || finish || busy) return;
      if (!cur) { onCode(code, "scan"); return; }
      // Kwam er sinds het eerste teken geen toets bij het aantal, dan klopt het nog.
      const typed = burst.current.log.find(([t]) => t >= from)?.[1] ?? amount;
      setAmount(typed);
      // Scanner op een standaard leest een product dat blijft liggen vaker.
      if (codeHits([cur], code).length || (open.code && normCode(open.code) === normCode(code))) return;
      if (typed === "") { onCode(code, "scan"); return; }
      setNote(L("Dat was een ander product. Sla dit aantal eerst op en scan dan opnieuw.", "That was another product. Save this amount first, then scan again.", "Ese era otro producto. Guarda primero esta cantidad y escanea de nuevo."));
    },
  });

  // Gewoon toetsenbord. Cijfers in scannertempo horen niet bij het aantal.
  const keyRef = useRef(null);
  useEffect(() => {
    keyRef.current = (e) => {
      if (e.key === "Escape") { e.preventDefault(); if (finish) setFinish(""); else if (cur) backToWork(); else if (choose || unknown) { setChoose(null); setUnknown(""); } else close(); return; }
      if (!cur || finish || e.metaKey || e.ctrlKey || e.altKey) return;
      const b = burst.current;
      if (e.key.length === 1) {
        if (e.timeStamp - b.at <= SCAN_GAP) b.n += 1; else { b.n = 1; b.before = amount; }
        b.at = e.timeStamp; b.log = [...b.log.slice(-39), [e.timeStamp, amount]];
        if (!/^\d$/.test(e.key)) return;
        e.preventDefault();
        if (b.n >= 6) setAmount(b.before); else press(e.key);
      } else if (e.key === "Backspace") { e.preventDefault(); press("del"); }
      else if (e.key === "Enter") { e.preventDefault(); save(mainMode); }
    };
  });
  useEffect(() => {
    const h = (e) => keyRef.current?.(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const start = async () => {
    setBusy(true);
    const { data, error } = await timed(supabase.rpc("start_stock_count"));
    // Vers: stond dit scherm al open, dan kan de voorraad intussen veranderd zijn.
    if (!error && data) await load().catch(() => null);
    setBusy(false);
    if (error || !data) { toast.show(L("Beginnen is niet gelukt. Probeer het opnieuw.", "Couldn't start. Please try again.", "No se pudo empezar. Inténtalo de nuevo."), "error"); return; }
    setSince(data); setTab("todo");
  };
  const end = async (zero) => {
    setBusy(true);
    const { data, error } = await timed(supabase.rpc("finish_stock_count", { p_zero_rest: zero }));
    if (error) { setBusy(false); toast.show(L("Afronden is niet gelukt. Probeer het opnieuw.", "Couldn't finish. Please try again.", "No se pudo finalizar. Inténtalo de nuevo."), "error"); return; }
    const fresh = await load().catch(() => null);
    setBusy(false);
    toast.show(zero && data > 0
      ? L(`Telling afgerond, ${num(data)} producten op 0 gezet`, `Count finished, ${num(data)} products set to 0`, `Recuento finalizado, ${num(data)} productos puestos a 0`)
      : L("Telling afgerond", "Count finished", "Recuento finalizado"));
    sync(fresh || rowsRef.current, null);
    onClose();
  };

  // ── Opmaak ──────────────────────────────────────────────────────────
  const head = { fontFamily: "var(--app-display-font, 'Oswald', sans-serif)", fontWeight: 400, letterSpacing: "0.01em", lineHeight: 1.15, color: c.text, margin: 0 };
  const btn = { width: "100%", minHeight: 48, borderRadius: 8, fontSize: 13, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 };
  const iconBtn = { width: 40, height: 40, borderRadius: 8, border: `1px solid ${c.inputBorder}`, background: "transparent", color: c.text, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 };
  const chip = (k, label, count) => (
    <button key={k} type="button" aria-pressed={tab === k} onClick={() => { setTab(k); setLimit(PAGE); }}
      style={{ flex: 1, minHeight: 38, padding: "0 6px", borderRadius: 8, cursor: "pointer", fontFamily: "inherit", fontSize: 12.5, fontWeight: 600, whiteSpace: "nowrap",
        background: tab === k ? accent : "transparent", color: tab === k ? c.btnOnDark : c.textSub, border: `1px solid ${tab === k ? accent : c.inputBorder}`, boxShadow: tab === k ? selRing(accent, c.bg) : "none" }}>
      {label} ({num(count)})
    </button>
  );
  const productRow = (p, onPick) => {
    const cnt = isCounted(p);
    return (
      <button key={p.id} type="button" data-count-row onClick={() => onPick(p)}
        style={{ width: "100%", textAlign: "left", display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", marginBottom: 6, minHeight: 58, background: c.bgCard, border: `1px solid ${c.border}`, borderRadius: 10, cursor: "pointer", fontFamily: "inherit", color: c.text }}>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", overflowWrap: "anywhere", fontSize: 14, fontWeight: 500, lineHeight: 1.3 }}>{nameOf(p)}</span>
          {p.barcode && <span style={{ display: "block", fontSize: 11.5, color: c.textMuted, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.barcode}</span>}
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0, fontSize: cnt ? 18 : 12, fontWeight: cnt ? 600 : 400, color: cnt ? c.text : c.textMuted, fontVariantNumeric: "tabular-nums" }}>
          {cnt && <NavIcon name="check" size={14} color={c.success || "#2F855A"} />}
          {cnt ? num(p.stock) : p.stock != null ? L(`stond op ${num(p.stock)}`, `was ${num(p.stock)}`, `antes ${num(p.stock)}`) : "—"}
        </span>
      </button>
    );
  };
  const more = (all) => all.length > limit && (
    <button type="button" className="btn-ghost" style={{ ...btn, marginTop: 6 }} onClick={() => setLimit(l => l + PAGE)}>{L(`Toon meer (nog ${num(all.length - limit)})`, `Show more (${num(all.length - limit)} left)`, `Mostrar más (quedan ${num(all.length - limit)})`)}</button>
  );
  const search = (placeholder) => (
    <form onSubmit={e => { e.preventDefault(); submitSearch(); }} style={{ position: "relative", flex: 1, minWidth: 0 }}>
      <span aria-hidden="true" style={{ position: "absolute", left: 12, top: 0, bottom: 0, display: "flex", alignItems: "center" }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={c.textMuted} strokeWidth="1.8" strokeLinecap="round"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></svg></span>
      <input ref={searchRef} className="input-field" data-count-search value={q} onChange={e => { setQ(e.target.value); setLimit(PAGE); }} placeholder={placeholder} aria-label={placeholder}
        enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} style={{ width: "100%", height: 46, padding: "0 12px 0 36px", fontSize: 16 }} />
    </form>
  );

  let body;
  if (since === undefined) {
    body = (
      <div style={{ padding: "48px 24px", textAlign: "center", fontSize: 14, color: c.textSub, lineHeight: 1.5 }}>
        {loadErr ? <>
          <div style={{ marginBottom: 16 }}>{L("Je producten laden is niet gelukt. Controleer je internet.", "Couldn't load your products. Check your internet.", "No se pudieron cargar tus productos. Revisa tu conexión.")}</div>
          <button type="button" className="btn-primary" style={{ ...btn, maxWidth: 240 }} onClick={() => load()}>{L("Opnieuw proberen", "Try again", "Reintentar")}</button>
        </> : L("Producten laden…", "Loading products…", "Cargando productos…")}
      </div>
    );
  } else if (since === null) {
    const step = (i, text) => (
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start", marginBottom: 14, fontSize: 14.5, lineHeight: 1.45, color: c.text }}>
        <span style={{ ...head, fontSize: 17, width: 30, height: 30, borderRadius: 8, background: `${accent}1f`, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{i}</span>
        <span style={{ paddingTop: 4 }}>{text}</span>
      </div>
    );
    body = (
      <div style={{ padding: "20px 20px 28px" }}>
        {step(1, L("Scan de barcode, of zoek het product op naam.", "Scan the barcode, or search the product by name.", "Escanea el código de barras o busca el producto por nombre."))}
        {step(2, L("Tik in hoeveel er liggen.", "Enter how many there are.", "Introduce cuántos hay."))}
        {step(3, L("Sla op en pak het volgende.", "Save and take the next one.", "Guarda y pasa al siguiente."))}
        <div style={{ fontSize: 13, color: c.textSub, lineHeight: 1.5, margin: "4px 0 20px" }}>
          {L("Alles wordt meteen bewaard. Je kunt stoppen en later verdergaan, of met meer telefoons tegelijk tellen.", "Everything is saved right away. You can stop and continue later, or count with several phones at once.", "Todo se guarda al momento. Puedes parar y seguir más tarde, o contar con varios teléfonos a la vez.")}
        </div>
        <button type="button" className="btn-primary" data-count-start disabled={busy || total === 0} style={btn} onClick={start}>
          {L(`Begin met tellen (${num(total)} producten)`, `Start counting (${num(total)} products)`, `Empezar a contar (${num(total)} productos)`)}
        </button>
      </div>
    );
  } else if (finish) {
    body = (
      <div style={{ padding: "20px 20px 28px" }}>
        <h3 style={{ ...head, fontSize: 22, marginBottom: 10 }}>
          {left === 0 ? L("Alles is geteld", "Everything is counted", "Todo está contado") : L(`${num(left)} producten zijn nog niet geteld`, `${num(left)} products haven't been counted yet`, `Quedan ${num(left)} productos sin contar`)}
        </h3>
        <div style={{ fontSize: 14, color: c.textSub, lineHeight: 1.5, marginBottom: 20 }}>
          {left === 0 ? L("Rond de telling af. Je aantallen staan al in Vellu.", "Finish the count. Your amounts are already in Vellu.", "Finaliza el recuento. Tus cantidades ya están en Vellu.")
            : finish === "zero" ? L(`Je zet ${num(left)} producten op 0. In de Kassa staan ze dan als uitverkocht. Dit kan niet in één keer worden teruggedraaid.`, `You're setting ${num(left)} products to 0. They'll show as sold out in Sales. This can't be undone in one go.`, `Vas a poner ${num(left)} productos a 0. Aparecerán como agotados en Caja. No se puede deshacer de una vez.`)
            : L("Liggen ze er niet meer? Zet ze dan op 0. Of laat ze zoals ze zijn.", "Are they no longer there? Then set them to 0. Or leave them as they are.", "¿Ya no están? Ponlos a 0. O déjalos como están.")}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {left === 0 ? <button type="button" className="btn-primary" disabled={busy} style={btn} onClick={() => end(false)}>{L("Afronden", "Finish", "Finalizar")}</button>
            : finish === "zero" ? <button type="button" className="btn-ghost" data-count-zero disabled={busy} style={{ ...btn, color: c.danger, borderColor: `${c.danger}66` }} onClick={() => end(true)}>{L(`Ja, zet ${num(left)} producten op 0`, `Yes, set ${num(left)} products to 0`, `Sí, poner ${num(left)} productos a 0`)}</button>
            : <>
              <button type="button" className="btn-primary" disabled={busy} style={btn} onClick={() => end(false)}>{L("Afronden en zo laten", "Finish and leave them", "Finalizar y dejarlos así")}</button>
              <button type="button" className="btn-ghost" disabled={busy} style={btn} onClick={() => setFinish("zero")}>{L("Zet ze op 0", "Set them to 0", "Ponerlos a 0")}</button>
            </>}
          <button type="button" className="btn-ghost" disabled={busy} style={btn} onClick={() => setFinish("")}>{L("Verder tellen", "Keep counting", "Seguir contando")}</button>
        </div>
      </div>
    );
  } else if (cur) {
    const key = (k, child, label) => (
      <button key={k} type="button" aria-label={label} onClick={() => press(k)}
        style={{ height: 56, borderRadius: 8, border: `1px solid ${c.inputBorder}`, background: c.bgCard, color: c.text, fontSize: 22, fontFamily: "inherit", fontWeight: 500, cursor: "pointer", touchAction: "manipulation", display: "flex", alignItems: "center", justifyContent: "center" }}>{child}</button>
    );
    body = (
      <div data-count-card style={{ padding: "4px 16px 20px" }}>
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 12 }}>
          {cur.photo_url && <img src={cur.photo_url} alt="" onError={e => { e.target.style.display = "none"; }} style={{ width: 54, height: 54, borderRadius: 8, objectFit: "cover", border: `1px solid ${c.border}`, flexShrink: 0 }} />}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 17, fontWeight: 600, lineHeight: 1.3, color: c.text, overflowWrap: "anywhere" }}>{nameOf(cur)}</div>
            <div style={{ fontSize: 13, color: c.textSub, marginTop: 3 }}>
              {already ? L(`Al geteld: ${num(cur.stock)}`, `Already counted: ${num(cur.stock)}`, `Ya contado: ${num(cur.stock)}`)
                : cur.stock != null ? L(`Stond op ${num(cur.stock)}`, `Was ${num(cur.stock)}`, `Antes ${num(cur.stock)}`) : L("Nog niet geteld", "Not counted yet", "Aún sin contar")}
            </div>
          </div>
        </div>
        <div data-count-amount aria-live="polite" style={{ ...head, fontSize: 44, textAlign: "center", height: 64, lineHeight: "62px", borderRadius: 10, border: `1px solid ${amount ? accent : c.inputBorder}`, background: c.inputBg, marginBottom: 10, color: amount ? c.text : c.textMuted }}>{amount || "0"}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginBottom: 12 }}>
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map(k => key(k, k))}
          <span />
          {key("0", "0")}
          {key("del", <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9l-6-7z" /><path d="M12 9.5l5 5M17 9.5l-5 5" /></svg>, L("Wis laatste cijfer", "Delete last digit", "Borrar último dígito"))}
        </div>
        {open.code && (
          <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13, lineHeight: 1.45, color: c.text, marginBottom: 12, cursor: "pointer" }}>
            <input type="checkbox" checked={link} onChange={e => setLink(e.target.checked)} style={{ width: 20, height: 20, accentColor: accent, flexShrink: 0, margin: 0 }} />
            <span>{cur.barcode
              ? L(`Vervang de code ${cur.barcode} door de gescande barcode ${open.code}`, `Replace the code ${cur.barcode} with the scanned barcode ${open.code}`, `Sustituir el código ${cur.barcode} por el código escaneado ${open.code}`)
              : L(`Bewaar barcode ${open.code} bij dit product`, `Save barcode ${open.code} with this product`, `Guardar el código ${open.code} en este producto`)}</span>
          </label>
        )}
        {note && <div role="alert" style={{ fontSize: 13, lineHeight: 1.45, color: c.text, background: `${c.warning}14`, border: `1px solid ${c.warning}44`, borderRadius: 10, padding: "10px 12px", marginBottom: 12 }}>{note}</div>}
        {!already ? (
          <button type="button" className="btn-primary" data-count-save="first" disabled={busy || n == null} style={btn} onClick={() => save("first")}>{busy ? L("Opslaan…", "Saving…", "Guardando…") : L("Opslaan", "Save", "Guardar")}</button>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {[["add", L(`Erbij: ${num(cur.stock)} + ${num(n || 0)} = ${num((cur.stock || 0) + (n || 0))}`, `Add: ${num(cur.stock)} + ${num(n || 0)} = ${num((cur.stock || 0) + (n || 0))}`, `Sumar: ${num(cur.stock)} + ${num(n || 0)} = ${num((cur.stock || 0) + (n || 0))}`)],
              ["replace", L(`Vervang ${num(cur.stock)} door ${num(n || 0)}`, `Replace ${num(cur.stock)} with ${num(n || 0)}`, `Cambiar ${num(cur.stock)} por ${num(n || 0)}`)]]
              .sort((a, b) => (b[0] === mainMode) - (a[0] === mainMode))
              .map(([m, label]) => <button key={m} type="button" data-count-save={m} className={m === mainMode ? "btn-primary" : "btn-ghost"} disabled={busy || n == null} style={btn} onClick={() => save(m)}>{label}</button>)}
          </div>
        )}
      </div>
    );
  } else if (choose) {
    body = (
      <div style={{ padding: "4px 16px 24px" }}>
        <div style={{ fontSize: 14, lineHeight: 1.45, color: c.text, marginBottom: 12 }}>{L(`Deze barcode staat bij ${choose.length} producten. Welke heb je vast?`, `This barcode belongs to ${choose.length} products. Which one are you holding?`, `Este código está en ${choose.length} productos. ¿Cuál tienes en la mano?`)}</div>
        {choose.map(p => productRow(rows.find(x => x.id === p.id) || p, x => openProduct(x, "scan")))}
      </div>
    );
  } else if (unknown) {
    body = (
      <div style={{ padding: "4px 16px 24px" }}>
        <div style={{ fontSize: 14, lineHeight: 1.45, color: c.text, marginBottom: 12 }}>
          <strong style={{ fontWeight: 600 }}>{L("Deze barcode staat nog niet in Vellu", "This barcode isn't in Vellu yet", "Este código aún no está en Vellu")}</strong> ({unknown}).{" "}
          {L("Zoek het product op naam, dan bewaren we de barcode erbij.", "Search the product by name and we'll save the barcode with it.", "Busca el producto por nombre y guardamos el código.")}
        </div>
        {search(L("Zoek op naam", "Search by name", "Buscar por nombre"))}
        <div style={{ height: 10 }} />
        {q.trim() && list.slice(0, limit).map(p => productRow(p, x => { setQ(""); openProduct(x, scanning ? "scan" : "list", unknown); }))}
        {q.trim() && list.length === 0 && <div style={{ fontSize: 13, color: c.textSub, lineHeight: 1.5, padding: "8px 2px" }}>{L("Niets gevonden. Een nieuw product voeg je toe bij Producten.", "Nothing found. You can add a new product under Products.", "Sin resultados. Los productos nuevos se añaden en Productos.")}</div>}
        {q.trim() && more(list)}
      </div>
    );
  } else {
    body = (
      <div style={{ padding: "0 16px 28px" }}>
        {last && (
          <div data-count-last style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, color: c.text, background: `${c.success || "#2F855A"}14`, border: `1px solid ${c.success || "#2F855A"}44`, borderRadius: 10, padding: "8px 8px 8px 12px", marginBottom: 12 }}>
            <NavIcon name="check" size={14} color={c.success || "#2F855A"} />
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{last.name}</span>
            <strong style={{ fontWeight: 600, fontSize: 16, fontVariantNumeric: "tabular-nums" }}>{num(last.stock)}</strong>
            <button type="button" className="btn-ghost" style={{ width: "auto", padding: "7px 11px", fontSize: 11, borderRadius: 8 }} onClick={() => { const p = rows.find(x => x.id === last.id); if (p) openProduct(p, "list"); }}>{L("Wijzig", "Change", "Cambiar")}</button>
          </div>
        )}
        {!q.trim() && <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
          {chip("todo", L("Nog tellen", "To count", "Por contar"), left)}
          {chip("done", L("Geteld", "Counted", "Contados"), done)}
          {chip("all", L("Alles", "All", "Todo"), total)}
        </div>}
        {list.slice(0, limit).map(p => productRow(p, x => { setQ(""); openProduct(x, "list"); }))}
        {list.length === 0 && <div style={{ textAlign: "center", fontSize: 14, color: c.textSub, padding: "28px 12px", lineHeight: 1.5 }}>
          {q.trim() ? L("Geen product gevonden.", "No product found.", "No se encontró ningún producto.") : tab === "todo" ? L("Alles is geteld. Rond de telling af.", "Everything is counted. Finish the count.", "Todo está contado. Finaliza el recuento.") : L("Nog niets geteld.", "Nothing counted yet.", "Aún no hay nada contado.")}
        </div>}
        {more(list)}
      </div>
    );
  }

  const running = !!since;
  const deep = cur || choose || unknown || finish;
  return createPortal((
    <div style={{ position: "fixed", inset: 0, zIndex: 400, background: isMobile ? c.bg : c.overlay, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "var(--body-font, 'Jost', sans-serif)", color: c.text }}>
      <div role="dialog" aria-modal="true" aria-label={L("Voorraad tellen", "Count stock", "Contar existencias")} data-stock-count
        style={isMobile
          ? { width: "100%", height: "100%", display: "flex", flexDirection: "column", background: c.bg, paddingTop: "env(safe-area-inset-top, 0px)" }
          : { width: 560, maxWidth: "94vw", height: "min(86vh, 800px)", display: "flex", flexDirection: "column", background: c.bg, border: `1px solid ${c.border}`, borderRadius: 14, overflow: "hidden" }}>
        <div style={{ padding: "12px 16px", flexShrink: 0, touchAction: "none" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {deep && running && <button type="button" style={iconBtn} aria-label={L("Terug", "Back", "Volver")} onClick={() => { if (finish) setFinish(""); else if (cur) backToWork(); else { setChoose(null); setUnknown(""); setQ(""); } }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
            </button>}
            <h2 style={{ ...head, fontSize: 24, flex: 1, minWidth: 0 }}>{L("Voorraad tellen", "Count stock", "Contar existencias")}</h2>
            <button type="button" style={iconBtn} aria-label={L("Sluiten", "Close", "Cerrar")} data-count-close onClick={close}><NavIcon name="xmark" size={16} color="currentColor" /></button>
          </div>
          {running && (
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 10 }}>
              <div style={{ flex: 1 }}>
                <div role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} style={{ height: 8, borderRadius: 4, background: c.inputBorder, overflow: "hidden" }}>
                  <div style={{ width: `${total ? (100 * done) / total : 0}%`, height: "100%", background: accent, borderRadius: 4 }} />
                </div>
                <div data-count-progress style={{ fontSize: 12.5, color: c.textSub, marginTop: 5 }}>{L(`${num(done)} van ${num(total)} geteld`, `${num(done)} of ${num(total)} counted`, `${num(done)} de ${num(total)} contados`)}</div>
              </div>
              {!deep && <button type="button" className="btn-ghost" data-count-finish style={{ width: "auto", padding: "9px 13px", fontSize: 11, borderRadius: 8 }} onClick={() => setFinish("ask")}>{L("Afronden", "Finish", "Finalizar")}</button>}
            </div>
          )}
        </div>
        {running && scanning && cam && <ScanStrip onCode={code => onCode(code, "scan")} hidden={!!deep} lang={lang} c={c} accent={accent} />}
        {running && scanning && cam && !deep && onComputer() && <BackToScanner lang={lang} c={c} style={{ margin: "-12px 16px 6px", flexShrink: 0 }} onClick={() => setCam(false)} />}
        {running && scanning && !cam && !deep && <ScannerReady lang={lang} c={c} accent={accent} style={{ margin: "0 16px 12px" }} onCamera={() => setCam(true)} />}
        {running && !deep && (
          <div style={{ display: "flex", gap: 8, padding: "0 16px 12px", flexShrink: 0 }}>
            {search(isMobile ? L("Typ een naam", "Type a name", "Escribe") : L("Typ een productnaam", "Type a product name", "Escribe un producto"))}
            <button type="button" className={scanning ? "btn-ghost" : "btn-primary"} data-count-scan onClick={() => setScanning(s => !s)}
              style={{ width: "auto", height: 46, padding: "0 16px", borderRadius: 8, fontSize: 12, flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 8 }}>
              <NavIcon name="barcode" size={21} color="currentColor" />
              {scanning ? L("Stop", "Stop", "Parar") : L("Scan product", "Scan product", "Escanear")}
            </button>
          </div>
        )}
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>{body}</div>
      </div>
    </div>
  ), document.body);
}
