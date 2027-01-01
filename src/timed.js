// Breekt een vraag af na 15 s, zodat een slechte verbinding achter in de
// winkel geen eeuwig draaiende knop geeft (supabase-js heeft geen time-out;
// AbortSignal.timeout ontbreekt op oudere iPhones).
export const timed = (q) => {
  if (typeof AbortController === "undefined") return q;
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 15000);
  return q.abortSignal(ac.signal);
};
