// Instellingen → Diensten & producten → Voorraad (01-01-2027).
// Een salon telde haar voorraad na en kwam steeds lager uit dan "Waarde
// voorraad": er stond nog een product met een aantal in dat ze zelf niet
// gescand had. Daarom per product laten zien waar het bedrag uit bestaat.
// En "Alles op 0", om schoon aan een telling te beginnen.
import { useState, useId } from "react";
import { supabase } from "./supabase.js";
import { fetchAllRows, fmtAmt } from "./shared.jsx";
import { timed } from "./timed.js";
import { useSetUI, SetRow, SetButton, Chevron } from "./settingsUI.jsx";

const STEP = 25;
const num = (v) => parseFloat(v) || 0;
const chunked = async (list, size, fn) => { for (let i = 0; i < list.length; i += size) await Promise.all(list.slice(i, i + size).map(fn)); };

// products: alleen die met een aantal. since: start van de lopende telling.
export function StockValueList({ products, cur, since, nameOf }) {
  const { c, lang, isMobile } = useSetUI();
  const T = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  const [open, setOpen] = useState(false);
  const [max, setMax] = useState(STEP);
  const rid = useId();
  const rows = products.filter(p => p.stock > 0).map(p => ({ p, buy: num(p.purchase_price) * p.stock, sale: num(p.price) * p.stock }))
    .sort((a, b) => b.buy - a.buy || b.sale - a.sale || String(nameOf(a.p)).localeCompare(String(nameOf(b.p))));
  const zero = products.length - rows.length;
  const pieces = rows.reduce((s, r) => s + r.p.stock, 0);
  const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
  const withBuy = sum("buy") > 0;
  const counted = (p) => !!p.stock_counted_at && Date.parse(p.stock_counted_at) >= Date.parse(since);
  const cell = (label, calc, val) => (
    <div style={{ minWidth: 0, width: isMobile ? "auto" : 160, flex: isMobile ? 1 : "none", textAlign: isMobile ? "left" : "right", fontVariantNumeric: "tabular-nums" }}>
      <div style={{ fontSize: 11, color: c.textMuted, whiteSpace: "nowrap" }}>{calc ? `${label} ${calc}` : label}</div>
      <div style={{ fontSize: 13, fontWeight: 600, color: c.text, whiteSpace: "nowrap", marginTop: 1 }}>{val}</div>
    </div>
  );
  const line = { display: "flex", flexDirection: isMobile ? "column" : "row", alignItems: isMobile ? "stretch" : "center", gap: isMobile ? 6 : 14, padding: "10px 0", borderTop: `1px solid ${c.border}` };
  const buyL = T("Inkoop", "Purchase", "Compra"), saleL = T("Verkoop", "Sale", "Venta");
  const pcs = (n) => T(`${n} ${n === 1 ? "stuk" : "stuks"}`, `${n} ${n === 1 ? "piece" : "pieces"}`, `${n} ${n === 1 ? "unidad" : "unidades"}`);
  return (
    <div>
      <button type="button" data-stock-value-open aria-expanded={open} aria-controls={rid} onClick={() => { setOpen(o => !o); setMax(STEP); }}
        style={{ background: "none", border: "none", padding: "4px 0", cursor: "pointer", fontFamily: "inherit", fontSize: 12, color: c.textSub, display: "inline-flex", alignItems: "center", gap: 5, textDecoration: "underline", textUnderlineOffset: 3 }}>
        {open ? T("Verberg producten", "Hide products", "Ocultar productos") : T("Bekijk per product", "View per product", "Ver por producto")}
        <Chevron open={open} />
      </button>
      {open && (
        <div id={rid} data-stock-value-list style={{ marginTop: 8 }}>
          {rows.slice(0, max).map(({ p, buy, sale }) => (
            <div key={p.id} data-stock-value-row style={line}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, color: c.text, lineHeight: 1.35, overflowWrap: "anywhere" }}>{nameOf(p)}</div>
                <div style={{ fontSize: 11.5, color: c.textMuted, marginTop: 2 }}>
                  {pcs(p.stock)}{p.active === false ? T(" · staat uit, telt niet mee bij Voorraad tellen", " · switched off, not part of Count stock", " · desactivado, no entra en Contar existencias") : since && !counted(p) && <span style={{ color: c.warning }}>{T(" · nog niet geteld", " · not counted yet", " · sin contar")}</span>}
                </div>
              </div>
              <div style={{ display: "flex", gap: 14 }}>
                {cell(saleL, `${p.stock} × ${fmtAmt(cur, num(p.price))}`, fmtAmt(cur, sale))}
                {withBuy && (p.purchase_price == null
                  ? cell(buyL, null, <span style={{ fontWeight: 400, color: c.textMuted }}>{T("niet ingevuld", "not set", "sin indicar")}</span>)
                  : cell(buyL, `${p.stock} × ${fmtAmt(cur, num(p.purchase_price))}`, fmtAmt(cur, buy)))}
              </div>
            </div>
          ))}
          {rows.length > max && (
            <div style={{ padding: "4px 0 12px" }}>
              <SetButton data-stock-value-more onClick={() => setMax(m => m + 100)}>{T(`Toon meer (${rows.length - max})`, `Show more (${rows.length - max})`, `Mostrar más (${rows.length - max})`)}</SetButton>
            </div>
          )}
          <div data-stock-value-total style={{ ...line, borderTop: `1px solid ${c.textMuted}` }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: c.text }}>{T("Totaal", "Total", "Total")}</div>
              <div style={{ fontSize: 11.5, color: c.textMuted, marginTop: 2 }}>
                {T(`${rows.length} ${rows.length === 1 ? "product" : "producten"}, ${pcs(pieces)}`, `${rows.length} ${rows.length === 1 ? "product" : "products"}, ${pcs(pieces)}`, `${rows.length} ${rows.length === 1 ? "producto" : "productos"}, ${pcs(pieces)}`)}
                {zero > 0 && T(`. ${zero} op 0.`, `. ${zero} at 0.`, `. ${zero} en 0.`)}
              </div>
            </div>
            <div style={{ display: "flex", gap: 14 }}>
              {cell(saleL, null, fmtAmt(cur, sum("sale")))}
              {withBuy && cell(buyL, null, fmtAmt(cur, sum("buy")))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Alles op 0. Alleen producten waar een aantal bij staat: een leeg aantal
// betekent "niet bijhouden", en met een 0 zou de kassa bij elk van die
// producten "uitverkocht" melden. Loopt er een telling, dan begint die opnieuw
// (nieuwe starttijd), zodat een telscherm op een ander apparaat dat ook ziet.
// undo = { rows: aantallen van ervoor, since: start van de telling die toen begon,
// restart: die telling moet nog opnieuw beginnen }. In de app bewaard, want deze
// regel verdwijnt bij een ander tabblad.
export function StockZeroRow({ ownerId, products, since: shownSince, confirm, toast, undo, setUndo, onChanged }) {
  const { lang } = useSetUI();
  const T = (nl, en, es) => (lang === "nl" ? nl : lang === "es" ? es : en);
  const [busy, setBusy] = useState(false);
  const wrong = () => toast.show(T("Er ging iets mis. Probeer het opnieuw.", "Something went wrong. Please try again.", "Algo salió mal. Inténtalo de nuevo."), "error");
  const readSince = async () => {
    const { data, error } = await timed(supabase.from("profiles").select("stock_count_started_at").eq("id", ownerId)).maybeSingle();
    if (error || !data) throw error || new Error("profiel");
    return data.stock_count_started_at || null;
  };

  // Wat er nu in de database staat: dit scherm kan al een tijd openstaan.
  const readNow = async () => {
    const [since, res] = await Promise.all([readSince(), fetchAllRows(() => timed(supabase.from("products").select("id, stock, stock_counted_at").eq("owner_id", ownerId).not("stock", "is", null).order("id")))]);
    if (res.error) throw res.error;
    return { since, key: JSON.stringify([since, res.data]), rows: withCounted(since, res.data) };
  };
  const inUse = (r) => r.stock > 0 || r.counted;
  const sameTime = (a, b) => !!a && !!b && Date.parse(a) === Date.parse(b);
  // De lopende telling (begonnen op `old`) begint opnieuw. Kan gerust nog een
  // keer: is er intussen al een nieuwe starttijd, dan blijft die staan.
  const restart = async (old) => {
    let now = await readSince();
    if (sameTime(now, old)) {
      const { error } = await timed(supabase.rpc("finish_stock_count", { p_zero_rest: false }));
      if (error) throw error;
      now = null;
    }
    if (now) return now;
    const { data, error } = await timed(supabase.rpc("start_stock_count"));
    if (error) throw error;
    return data;
  };
  // Passen de bewaarde aantallen nog? Niet meer als er daarna een telling is
  // afgerond of opnieuw begonnen: dan zijn ze ouder dan wat er geteld is. Op 0
  // zetten maakt elke teltijd leeg, dus een teltijd van vóór de lopende telling
  // is van daarna, behalve als hij bij het bewaren al zo was (niet gewist).
  const expired = (u, now) => {
    if (u.since && now.since && !u.restart) return !sameTime(now.since, u.since);
    const was = new Map(u.rows.map(r => [r.id, r.stock_counted_at]));
    return now.rows.some(r => r.stock_counted_at && !r.counted && !sameTime(r.stock_counted_at, was.get(r.id)));
  };
  const withCounted = (since, rows) => rows.map(r => ({ ...r, counted: !!(since && r.stock_counted_at && Date.parse(r.stock_counted_at) >= Date.parse(since)) }));
  // Nog zoals het op 0 is gezet. at: verkocht of teruggeboekt op dit apparaat
  // (adjustStock houdt dat bij), dus niet geteld of ingevuld.
  const untouched = (r, x) => !!x && x.stock === (r.at || 0) && !x.stock_counted_at;
  // Het scherm gelijk aan de database.
  const show = (now) => { const m = new Map(now.rows.map(r => [r.id, { stock: r.stock, stock_counted_at: r.stock_counted_at }])); onChanged(p => (m.has(p.id) ? { ...p, ...m.get(p.id) } : p), now.since); };
  const question = ({ rows }) => {
    const filled = rows.filter(r => r.stock > 0), counted = rows.filter(r => r.counted).length;
    const pieces = filled.reduce((s, r) => s + r.stock, 0), n = filled.length;
    return T(`${n} ${n === 1 ? "product" : "producten"} (samen ${pieces} ${pieces === 1 ? "stuk" : "stuks"}) op 0 zetten?`, `Set ${n} ${n === 1 ? "product" : "products"} (${pieces} ${pieces === 1 ? "piece" : "pieces"} in total) to 0?`, `¿Poner ${n} ${n === 1 ? "producto" : "productos"} (${pieces} ${pieces === 1 ? "unidad" : "unidades"} en total) a 0?`)
      + (counted ? T(` Er loopt een telling: de ${counted} die je al geteld hebt, moet je dan opnieuw tellen.`, ` A count is in progress: you'll have to count the ${counted} you already counted again.`, ` Hay un recuento en curso: tendrás que volver a contar los ${counted} que ya contaste.`) : "");
  };

  const zeroAll = async () => {
    if (busy) return;
    setBusy(true);
    try {
      let now = await readNow();
      // Telt of verkoopt iemand nog terwijl de vraag openstaat, dan klopt de
      // vraag niet meer en zou dat aantal ongemerkt verdwijnen: opnieuw vragen.
      while (now.rows.some(inUse)) {
        if (!(await confirm(question(now), { confirmText: T("Zet op 0", "Set to 0", "Poner a 0") }))) return;
        const again = await readNow(), same = again.key === now.key;
        now = again;
        if (same) break;
      }
      const prev = undo && !expired(undo, now) ? undo : null;
      if (!now.rows.some(inUse) && !prev?.restart) { show(now); toast.show(T("Alles staat al op 0", "Everything is already at 0", "Todo está ya en 0")); return; }
      // Wat al op 0 stond, houdt het aantal dat we de vorige keer bewaarden.
      const before = new Map((prev?.rows || []).map(r => [r.id, r]));
      const rows = now.rows.map(r => { const b = before.get(r.id); return b && untouched(b, r) ? { ...b, at: 0 } : r; });
      const again = !!now.since || !!prev?.restart;
      // Bewaren vóór het wissen: valt alleen het antwoord weg, dan kan ze nog terug.
      setUndo({ rows, since: now.since, restart: again });
      const { error } = await timed(supabase.from("products").update({ stock: 0, stock_counted_at: null }).eq("owner_id", ownerId).not("stock", "is", null));
      if (error) {
        // Het is één opdracht: alles is gewist of niets. Staat er nog iets
        // precies zoals het was, dan is hij niet aangekomen. Zonder foutcode viel
        // de verbinding weg en kan hij nog binnenkomen: dan "Zet terug" houden.
        const after = await readNow(), was = new Map(now.rows.filter(inUse).map(r => [r.id, r]));
        if (after.rows.some(r => was.get(r.id)?.stock === r.stock && was.get(r.id)?.stock_counted_at === r.stock_counted_at)) { if (error.code) setUndo(prev); throw error; }
      }
      let since = now.since, late = false;
      if (again) {
        try { since = await restart(now.since).catch(() => restart(now.since)); }
        catch (e) { console.error("telling opnieuw beginnen:", e); late = true; }
      }
      setUndo({ rows, since, restart: late });
      onChanged(p => (p.stock == null ? p : { ...p, stock: 0, stock_counted_at: null }), since);
      if (late) toast.show(T("De voorraad staat op 0, maar de telling is nog niet opnieuw begonnen. Druk nog een keer op Zet op 0.", "The stock is at 0, but the count hasn't restarted yet. Press Set to 0 once more.", "Las existencias están a 0, pero el recuento aún no ha empezado de nuevo. Pulsa otra vez Poner a 0."), "error");
      else toast.show(T("Alle voorraad staat op 0", "All stock is at 0", "Todas las existencias están a 0"));
    } catch (e) { console.error("voorraad op 0:", e); wrong(); } finally { setBusy(false); }
  };

  // Terugzetten, maar nooit over iets heen dat daarna is geteld of ingevuld.
  const undoAll = async () => {
    if (busy || !undo) return;
    setBusy(true);
    try {
      const now = await readNow();
      if (expired(undo, now)) {
        setUndo(null); show(now);
        toast.show(T("Niet teruggezet: er is daarna een telling afgerond of opnieuw begonnen", "Not put back: a count was finished or restarted since", "No se ha recuperado: después se terminó o reinició un recuento"), "error");
        return;
      }
      const want = undo.rows.filter(inUse);
      let since = now.since;
      // Bij het op 0 zetten stopte de telling wel, maar begon hij niet opnieuw.
      if (undo.restart && !since && want.some(r => r.counted)) since = await restart(null);
      const is = new Map(now.rows.map(r => [r.id, r]));
      await chunked(want.filter(r => untouched(r, is.get(r.id))), 25, async (r) => {
        const { error } = r.counted && since
          ? await timed(supabase.rpc("count_product_stock", { p_product_id: r.id, p_amount: r.stock, p_mode: "first" }))
          : await timed(supabase.from("products").update({ stock: r.stock }).eq("id", r.id).eq("stock", r.at || 0).is("stock_counted_at", null).select("id"));
        if (error) console.error("voorraad terugzetten:", r.id, error);
      });
      // Niet afgaan op de antwoorden (een ervan kan weggevallen zijn), maar
      // kijken wat er nu staat.
      const after = await readNow(), got = new Map(after.rows.map(r => [r.id, r]));
      show(after);
      const isBack = (r) => { const x = got.get(r.id); return !!x && x.stock === r.stock && !(r.counted && since && !x.stock_counted_at); };
      const left = want.filter(r => !isBack(r) && untouched(r, got.get(r.id))), back = want.filter(isBack).length, not = want.length - back;
      setUndo(left.length ? { rows: left, since: after.since, restart: false } : null);
      if (left.length) wrong();
      else if (!back) toast.show(T("Er is niets teruggezet: alles is daarna geteld of aangepast", "Nothing was put back: everything was counted or changed since", "No se ha recuperado nada: todo se contó o cambió después"), "error");
      else if (not) toast.show(T(`${back} teruggezet. ${not} niet: daarna geteld of aangepast.`, `${back} put back. ${not} not: counted or changed since.`, `${back} recuperados. ${not} no: se contaron o cambiaron después.`));
      else toast.show(T("Je aantallen staan er weer", "Your amounts are back", "Tus cantidades han vuelto"));
    } catch (e) { console.error("voorraad terugzetten:", e); wrong(); } finally { setBusy(false); }
  };

  const filled = products.some(p => p.stock > 0);
  // Hoort bij een telling die voorbij is: dan de knop niet meer aanbieden.
  const canUndo = !!undo && !expired(undo, { since: shownSince, rows: withCounted(shownSince, products) });
  return (
    <SetRow label={T("Alles op 0", "Set everything to 0", "Poner todo a 0")} stack={canUndo ? "mobile" : undefined}
      hint={canUndo ? T("Per ongeluk gedaan? Tot je Vellu sluit kun je de oude aantallen terugzetten. Wat je daarna hebt geteld, blijft staan.", "Done by accident? Until you close Vellu you can put the old amounts back. Anything you counted since stays.", "¿Fue sin querer? Hasta que cierres Vellu puedes recuperar las cantidades anteriores. Lo que hayas contado después se queda.")
        : T("Om helemaal opnieuw te beginnen. Producten zonder aantal blijven zoals ze zijn.", "To start from scratch. Products without an amount stay as they are.", "Para empezar de cero. Los productos sin cantidad se quedan como están.")}
      control={<>
        {canUndo && <SetButton data-stock-zero-undo disabled={busy} onClick={undoAll}>{busy ? "…" : T("Zet terug", "Put back", "Recuperar")}</SetButton>}
        {(!canUndo || filled || undo.restart) && <SetButton tone="danger" data-stock-zero disabled={busy} onClick={zeroAll}>{busy && !canUndo ? "…" : T("Zet op 0", "Set to 0", "Poner a 0")}</SetButton>}
      </>} />
  );
}
