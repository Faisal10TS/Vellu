// Tik in de dagweergave van de agenda = nieuwe afspraak op de tijd waar je tikt
// (25-12-2026, TTNB: "when you click at 4pm the option to book 4pm will open").
// Tot dan opende een vrij blok altijd op zijn begintijd, waar je ook tikte.
//
// Alles in minuten sinds middernacht. Halve uren: de uurlijnen zijn wat je
// ziet, en fijner is op een telefoon niet te raken. Andere tijd nodig? Die
// kies je in het formulier (het begin van het vrije blok staat daar altijd bij).
const STEP = 30;
// Een half uur dat vlak voor het einde van de vrije ruimte valt telt niet mee.
const MIN_LEFT = 15;
// Het randje tussen een kaart en het vrije blok eronder hoort bij dat blok.
const SEAM = 3;

// Het dichtstbijzijnde halve uur, los van wat er al staat (uurlabels links).
export function nearestHalfHour(raw, from, to) {
  const m = Math.round(raw / STEP) * STEP;
  // Het onderste label (sluitingstijd) mag ook; 24:00 is de volgende dag.
  return Math.max(from, Math.min(to >= 1440 ? to - STEP : to, m));
}

// raw  = de tijd op de plek van de tik
// gap  = [begin, einde] van het vrije blok waarin getikt is, of null
// busy = [[begin, einde], ...] van afspraken en blokkades
// from/to = het venster van de tijdlijn (hele uren)
//
// De uitkomst blijft in de vrije ruimte waar je tikt: nooit een tijd die al
// bezet is, en het begin van die ruimte (bijv. 14:45, einde vorige afspraak)
// blijft ook te kiezen. null = hier is niets vrij, dan doet de tik niets.
export function tapTimeOf(raw, { gap = null, busy = [], from, to }) {
  let lo = from, hi = to, start = null;
  let at = raw;
  if (gap) {
    [lo, hi] = gap;
    start = lo;
    at = Math.max(lo, Math.min(hi, raw));
  } else {
    at = Math.max(from, Math.min(to, raw));
    // Naast een afspraak (banen van twee stylisten): gewoon het halve uur.
    if (busy.some(([s, e]) => at > s && at < e - SEAM)) return nearestHalfHour(at, from, to);
    for (const [s, e] of busy) {
      if (e - SEAM <= at && e > lo) { lo = e; start = e; }
      if (s >= at && s < hi) hi = s;
    }
  }
  // Direct na de laatste afspraak op sluitingstijd mag ook.
  const startOk = start !== null && (hi - start >= MIN_LEFT || (start === to && to < 1440));
  const options = startOk ? [start] : [];
  for (let m = Math.ceil(lo / STEP) * STEP; m <= hi - MIN_LEFT; m += STEP) if (m !== start) options.push(m);
  if (options.length === 0) return null;
  return options.reduce((best, m) => (Math.abs(m - at) < Math.abs(best - at) ? m : best), options[0]);
}
