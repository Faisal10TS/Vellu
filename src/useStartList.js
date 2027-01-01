// Wanneer staat de startlijst op het dashboard, en welke stappen zijn klaar?
// (01-01-2027) Salons die in hun eerste weken zelf klanten en afspraken
// invoerden, bleven. De oude lijst verdwenen al na één testafspraak; deze blijft
// staan tot er 4 echte afspraken zijn. Hoe hij eruitziet: StartList.jsx.
import { useEffect, useMemo, useState } from "react";
import { supabase } from "./supabase.js";
import { isSaleRow } from "./shared.jsx";

export const START_APPTS = 4;   // zoveel echte afspraken, dan is de lijst weg
export const START_CLIENTS = 3; // zoveel klanten, dan is die stap klaar
// De app laadt afspraken van de laatste 90 dagen (loadedWindowFrom). Is het
// account ouder dan dit, dan zegt "weinig in het geheugen" nog niets.
const OLD_AFTER_DAYS = 80;

// Per salon bewaard op dit apparaat:
//   hidden  zelf verborgen
//   done    er stonden al eens 4 echte afspraken in
//   steps   welke van "clients" en "phone" vorige keer klaar waren
const keyOf = (what, ownerId) => `vellu_startlist_${what}_${ownerId}`;
const read = (what, ownerId) => { try { return (ownerId && localStorage.getItem(keyOf(what, ownerId))) || ""; } catch { return ""; } };
const keep = (what, ownerId, value) => { try { if (value) localStorage.setItem(keyOf(what, ownerId), value); else localStorage.removeItem(keyOf(what, ownerId)); } catch { /* privémodus: dan geldt het voor dit bezoek */ } };

// Kassaverkopen en geannuleerde afspraken tellen niet.
export const isRealAppt = (a) => !!a && !isSaleRow(a) && a.status !== "cancelled";

// Klanten bij elkaar: uit de afspraken en uit de eigen lijst (manual_clients),
// net als in Klanten. Zelfde e-mailadres is één klant; zonder adres telt de naam.
export function countClients(appts, manual) {
  const mails = new Set(), names = new Set();
  const norm = (s) => String(s || "").trim().toLowerCase();
  const all = [...appts.filter(a => !isSaleRow(a)).map(a => ({ email: a.client_email, name: a.client_name })), ...manual];
  for (const x of all) if (norm(x.email)) { mails.add(norm(x.email)); names.add(norm(x.name)); }
  let n = mails.size;
  for (const x of all) if (!norm(x.email) && norm(x.name) && !names.has(norm(x.name))) { names.add(norm(x.name)); n++; }
  return n;
}

// active: het dashboard staat in beeld (dan pas vragen we iets aan de database).
export function useStartList({ ownerId, createdAt, appts, apptsFailed = false, services, shared, loaded, active }) {
  const list = useMemo(() => appts || [], [appts]);
  const inMemory = useMemo(() => list.filter(isRealAppt).length, [list]);
  const ready = !!loaded && !!ownerId && !apptsFailed;
  const little = inMemory < START_APPTS;

  const [nowAtOpen] = useState(() => Date.now());
  const made = Date.parse(createdAt || "");
  const young = Number.isFinite(made) && nowAtOpen - made < OLD_AFTER_DAYS * 86400000;

  // Afspraken van vóór het geladen venster. null = nog niet bekend; false = de
  // telling mislukte, dan liever geen lijst dan een lijst bij een oude salon.
  const [older, setOlder] = useState(null);
  const count = !ready ? null : young || !little ? inMemory : typeof older === "number" ? inMemory + older : null;
  const enough = count !== null && count >= START_APPTS;

  // Stonden er al eens 4 in en annuleert er daarna een klant, dan begint de
  // salon niet opnieuw: de lijst blijft weg. Afspraken echt verwijderen (een
  // test, of een import die ongedaan is gemaakt) telt wel: dan komt hij terug.
  useEffect(() => { if (enough) keep("done", ownerId, "1"); }, [enough, ownerId]);
  const had4 = useMemo(() => !enough && read("done", ownerId) === "1", [enough, ownerId]);
  const entered = useMemo(() => list.filter(a => !isSaleRow(a)).length, [list]);
  const finished = had4 && (!young || entered >= START_APPTS);
  const few = count !== null && !enough && !finished;

  const unknown = ready && !young && little && !finished && older === null;
  const askOlder = unknown && active;
  useEffect(() => {
    if (!askOlder) return;
    let alive = true;
    supabase.from("appointments").select("id", { count: "exact", head: true })
      .eq("owner_id", ownerId).eq("is_sale", false).neq("status", "cancelled")
      .then(({ count, error }) => { if (alive) setOlder(!error && typeof count === "number" ? Math.max(0, count - inMemory) : false); }, () => { if (alive) setOlder(false); });
    return () => { alive = false; };
    // Alleen opnieuw als de vraag zelf opnieuw nodig is, niet bij elke afspraak erbij.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askOlder, ownerId]);

  const [hiddenNow, setHiddenNow] = useState(null); // keuze in dit bezoek; null = wat er bewaard is
  const hidden = useMemo(() => (hiddenNow === null ? read("hidden", ownerId) === "1" : hiddenNow), [hiddenNow, ownerId]);

  // Klanten en meldingen: twee kleine vragen, opnieuw bij elk bezoek aan het
  // dashboard. De lijst wacht er niet op, anders schuift alles eronder later
  // omlaag. Tot het antwoord er is (null) geldt wat er vorige keer klaar was.
  const [manual, setManual] = useState(null);
  const [pushOn, setPushOn] = useState(null);
  const check = few && active && !hidden;
  useEffect(() => {
    if (!check) return;
    let alive = true;
    supabase.from("manual_clients").select("name, email").eq("owner_id", ownerId).eq("hidden", false).limit(12)
      .then(({ data, error }) => { if (alive && !error) setManual(data || []); }, () => {});
    supabase.from("push_subscriptions").select("id", { count: "exact", head: true }).eq("user_id", ownerId)
      .then(({ count: n, error }) => { if (alive && !error) setPushOn((n || 0) > 0); }, () => {});
    return () => { alive = false; };
  }, [check, ownerId]);

  const before = useMemo(() => (few ? read("steps", ownerId) : ""), [few, ownerId]);
  const clients = useMemo(() => countClients(list, manual || []), [list, manual]);
  const clientsDone = clients >= START_CLIENTS || (manual === null && before.includes("clients"));
  const phoneDone = pushOn ?? before.includes("phone");
  useEffect(() => {
    if (manual !== null && pushOn !== null) keep("steps", ownerId, [clientsDone && "clients", phoneDone && "phone"].filter(Boolean).join(","));
  }, [manual, pushOn, clientsDone, phoneDone, ownerId]);
  const done = {
    services: (services || []).some(s => s.visible !== false),
    appts: enough,
    clients: clientsDone,
    phone: phoneDone,
    share: !!shared || list.some(a => a.booked_via === "online" && !isSaleRow(a)),
  };

  const setHidden = (on) => { setHiddenNow(on); keep("hidden", ownerId, on ? "1" : ""); };

  return {
    count, clients, done,
    // Alle stappen klaar kan hier niet: met 4 afspraken is `few` al onwaar.
    visible: few && !hidden,
    // Nog even uitzoeken of de lijst er hoort: zeg dan nog niet "Alles bij".
    pending: unknown && !hidden,
    // De regel "Startlijst verborgen" staat er alleen in het bezoek waarin je hem verborg.
    justHidden: few && hidden && hiddenNow === true,
    hide: () => setHidden(true),
    restore: () => setHidden(false),
    pushIsOn: () => setPushOn(true),
  };
}
