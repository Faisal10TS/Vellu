// Factuurbedragen van een medewerker, uitgerekend door de SERVER (05-12-2026).
//
// Aanleiding: Tammy Taylor Bonaire zette "Omzet & prijzen" voor het team uit en
// "Facturen versturen" aan. De medewerkersapp kent dan geen bedragen (de rpc
// staff_list_appointments stript ze via staff_hide_money) en kon dus geen
// factuur opbouwen: bij elke afspraak stond "Facturen verstuurt de salon",
// terwijl de eigenaar het versturen juist had aangezet. Nu stuurt de app in dat
// geval alleen de afspraak en het factuurnummer, en rekent send-emails hier
// haar bedragen uit. De medewerker ziet ze nergens: het antwoord is alleen
// {success:true} en de factuur gaat alleen naar de klant.
//
// Dit is een KOPIE van de regels die de app gebruikt als omzet wél zichtbaar is:
// src/shared.jsx (normLabel, catalogPartPrice, partPricesOf, staffShareOf,
// partLabelOf, paidAmountOf, outstandingOf, OPEN_PAY_METHODS) en src/StaffApp.jsx
// (mySlots, myInvoiceName en de bedragen in staffSendInvoice). Pas je de regels
// daar aan, doe het dan hier ook; anders krijgt een medewerker zonder zicht op
// omzet een andere factuur dan een collega die de bedragen wel ziet.

// deno-lint-ignore-file no-explicit-any

const normLabel = (s: any) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

const catalogPartPrice = (p: any, services: any[], staff: any[]) => {
  const svc = (services || []).find((s: any) => s.id === p?.service_id);
  if (!svc) return null;
  const label = String(p?.label || "");
  const dash = label.indexOf(" — ");
  const head = dash >= 0 ? label.slice(0, dash) : label;
  const rest = dash >= 0 ? label.slice(dash + 3) : "";
  const src = dash >= 0 ? rest : head;
  const plus = src.indexOf(" + ");
  const variantName = dash >= 0 ? (plus >= 0 ? src.slice(0, plus) : src) : "";
  const extrasStr = plus >= 0 ? src.slice(plus + 3) : "";
  const same = (x: any, name: string) => normLabel(x?.name_nl) === name || normLabel(x?.name_en) === name || normLabel(x?.name_es) === name;
  let variant: any = null;
  if (variantName) {
    variant = (svc.variants || []).find((v: any) => same(v, normLabel(variantName))) || null;
    if (!variant) return null;
  }
  const member = (staff || []).find((m: any) => m.id === p?.staff_id);
  const override = (member?.price_overrides || []).find((o: any) => o.service_id === svc.id && (variant ? o.variant_id === variant.id : !o.variant_id));
  let price = override ? parseFloat(override.price) : (variant ? parseFloat(variant.price) : parseFloat(svc.price));
  if (!Number.isFinite(price)) return null;
  if (extrasStr) {
    for (const raw of extrasStr.split(", ")) {
      const qm = raw.match(/\s*×\s*(\d+)\s*$/);
      const name = qm ? raw.slice(0, qm.index) : raw;
      const ex = (svc.extras || []).find((e: any) => same(e, normLabel(name)));
      if (!ex) return null;
      price += (parseFloat(ex.price) || 0) * (qm ? Math.max(1, parseInt(qm[1]) || 1) : 1);
    }
  }
  return Math.round(price * 100) / 100;
};

export const partPricesOf = (a: any, services: any[] = [], staff: any[] = []) => {
  const bd = Array.isArray(a?.service_breakdown) ? a.service_breakdown : [];
  if (bd.length === 0) return null;
  const productsSum = (Array.isArray(a?.products) ? a.products : []).reduce((s: number, it: any) => s + (parseFloat(it?.price) || 0) * (parseInt(it?.qty) || 1), 0);
  const total = Math.max(0, (parseFloat(a?.service_price || 0) || 0) - productsSum);
  const raw = bd.map((p: any) => {
    const stored = parseFloat(p?.price);
    return Number.isFinite(stored) ? stored : catalogPartPrice(p, services, staff);
  });
  if (raw.some((v: any) => v == null || !Number.isFinite(v))) return null;
  const gross = raw.reduce((s: number, v: number) => s + v, 0);
  if (gross <= 0) return null;
  const scaled = raw.map((v: number) => Math.round((v / gross) * total * 100) / 100);
  const diff = Math.round((total - scaled.reduce((s: number, v: number) => s + v, 0)) * 100) / 100;
  scaled[scaled.length - 1] = Math.round((scaled[scaled.length - 1] + diff) * 100) / 100;
  return scaled;
};

export const staffShareOf = (a: any, staffId: string, services: any[], staff: any[]) => {
  const total = parseFloat(a?.service_price || 0) || 0;
  if (!staffId) return total;
  const bd = Array.isArray(a?.service_breakdown) ? a.service_breakdown : [];
  if (bd.length < 2) return total;
  const stylists = new Set(bd.map((p: any) => p?.staff_id).filter(Boolean));
  if (stylists.size < 2) return total;
  const parts = partPricesOf(a, services, staff);
  if (!parts) return total;
  const mine = bd.reduce((s: number, p: any, i: number) => s + (p?.staff_id === staffId ? parts[i] : 0), 0);
  return Math.round(mine * 100) / 100;
};

export const partLabelOf = (a: any, i: number, staff: any[] = []) => {
  const bd = Array.isArray(a?.service_breakdown) ? a.service_breakdown : [];
  const base = String(bd[i]?.label || "");
  const full = String(a?.service_name || "").split(" · ")[i];
  if (!full) return base || String(a?.service_name || "");
  let s = full.replace(/\s\[[^\]]*\]$/, "");
  const names = (staff || []).map((m: any) => (typeof m === "string" ? m : m?.name)).filter(Boolean);
  for (const n of names) {
    const tag = ` (${n})`;
    const k = s.lastIndexOf(tag);
    if (k >= 0 && (k + tag.length === s.length || s.slice(k + tag.length).startsWith(" + "))) { s = s.slice(0, k) + s.slice(k + tag.length); break; }
  }
  if (base && !s.startsWith(base)) return base;
  return s || base;
};

export const paidAmountOf = (a: any) => {
  if (!a) return 0;
  if (a.amount_paid != null && a.amount_paid !== "") return Math.max(0, parseFloat(a.amount_paid) || 0);
  return a.paid_at ? (parseFloat(a.service_price || 0) || 0) : 0;
};
export const outstandingOf = (a: any) => Math.round(((parseFloat(a?.service_price || 0) || 0) - paidAmountOf(a)) * 100) / 100;
export const OPEN_PAY_METHODS = new Set<any>(["account", "online", "", null]);

// Heeft partPricesOf de catalogus nodig? Alleen bij twee of meer delen waarvan
// er minstens één geen opgeslagen prijs heeft (oudere boekingen). Dan haalt
// send-emails diensten, varianten, extra's en teamprijzen op; anders niet.
export const needsCatalog = (a: any) => {
  const bd = Array.isArray(a?.service_breakdown) ? a.service_breakdown : [];
  return bd.length >= 2 && bd.some((p: any) => !Number.isFinite(parseFloat(p?.price)));
};

// Wat StaffApp.staffSendInvoice voor deze medewerker als bedragen meestuurt.
// me = { id, name } van haar staff_members-rij; staffNames = namen van het team
// (haar eigen naam eerst) om "(Naam)" uit de dienstnaam te halen.
export const staffInvoiceMoney = (a: any, me: { id: string; name: string }, services: any[], staff: any[], staffNames: string[]) => {
  const total = parseFloat(a?.service_price || 0) || 0;
  const share = staffShareOf(a, me.id, services, staff);
  // mySlots: haar delen van de boeking, elk met label en (bij meerdere delen) prijs.
  const bd = Array.isArray(a?.service_breakdown) ? a.service_breakdown : [];
  const mine = bd.map((p: any, i: number) => ({ p, i })).filter(({ p }: any) => p?.staff_id === me.id);
  const prices = bd.length >= 2 ? partPricesOf(a, services, staff) : null;
  const slots = mine.length === 0
    ? [{ label: a?.service_name, price: undefined as any }]
    : mine.map(({ i }: any) => ({ label: partLabelOf(a, i, staffNames), price: prices ? prices[i] : null }));
  // myInvoiceName: bij een gedeelde boeking alleen háár behandelingen.
  const serviceName = Math.abs(share - total) < 0.005
    ? a?.service_name
    : (slots.map((s: any) => s.label).filter(Boolean).join(" · ") || a?.service_name);
  const items = slots.length >= 2 && slots.every((s: any) => s.price != null)
    ? slots.map((s: any) => ({ name: s.label, staff: me.name, price: s.price }))
    : null;
  // Haar deel van wat er al betaald is, naar rato en nooit meer dan haar deel.
  const paidAll = paidAmountOf(a);
  const myPaid = total > 0 ? Math.min(share, Math.round((paidAll * share / total) * 100) / 100) : 0;
  const pm = a?.payment_method ?? null;
  const openAll = outstandingOf(a);
  const sendPaid = pm === "prepaid" || (paidAll > 0 && (OPEN_PAY_METHODS.has(pm) || Math.abs(openAll) > 0.005));
  return {
    price: share,
    service_name: serviceName,
    items,
    amount_paid: sendPaid ? myPaid : 0,
    paid_in_full: !sendPaid && !OPEN_PAY_METHODS.has(pm) && openAll <= 0.005,
    payment_request: OPEN_PAY_METHODS.has(pm),
  };
};
