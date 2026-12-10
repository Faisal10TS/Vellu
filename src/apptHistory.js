// Alle afspraken van een salon, smalle kolommen, één keer per sessie.
//
// Het geheugen van de app (salonData.appointments) houdt alleen de laatste 90
// dagen en de toekomst bij. Analytics (ritme, terugkomen, beste klanten) en
// "aan de beurt" op het dashboard hebben de hele geschiedenis nodig. Beide
// lezen hem hier, zodat hij maar één keer per sessie wordt opgehaald.
// Gebruikers voegen de rijen uit het geheugen er zelf overheen (op id): wat
// er vandaag verandert, staat daar al.

import { supabase, fetchAllRows } from "./shared.jsx";

export const HIST_COLS = "id, date, time, status, service_id, service_name, service_price, service_duration, service_breakdown, staff_id, staff_name, staff_assignments, client_name, client_email, client_phone, products, is_sale, created_at, cancellation_reason, rebook_nudge_sent, lang";

const cache = new Map(); // ownerId -> Promise<{ data, error }>

export function loadApptHistory(ownerId) {
  if (!ownerId) return Promise.resolve({ data: [], error: null });
  let p = cache.get(ownerId);
  if (!p) {
    p = fetchAllRows(() => supabase.from("appointments").select(HIST_COLS).eq("owner_id", ownerId).order("id"))
      .then((r) => {
        // Mislukt? Niet bewaren: de volgende keer opnieuw proberen.
        if (r?.error) cache.delete(ownerId);
        return { data: r?.data || [], error: r?.error || null };
      })
      .catch((error) => { cache.delete(ownerId); return { data: [], error }; });
    cache.set(ownerId, p);
  }
  return p;
}

// Geschiedenis + geheugen, op id; de rij uit het geheugen wint.
export function mergeHistory(history, appts) {
  const m = new Map();
  for (const a of history || []) m.set(a.id, a);
  for (const a of appts || []) m.set(a.id, a);
  return [...m.values()];
}
