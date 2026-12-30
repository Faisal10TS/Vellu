// Getallen in Oswald op Vellu's website (11-12-2026, Faisal: "put the numbers
// here all in oswald"): elk cijfer in een tekst wordt een Oswald-span ('Vellu
// Display'), 1,3em zodat het even hoog is als de DM Sans-tekst ernaast;
// lineHeight 0 houdt de regel even hoog. Eén omhullende span: in een
// flex-ouder blijft het één item (anders gap tussen de woorden). Geen string
// of geen cijfer: ongewijzigd terug. Voor aria-labels de gewone tekst houden.
// fontSynthesis none: 'Vellu Display' gaat tot 500. In vette tekst (600, 700)
// maakte de browser zelf nepvet en liepen kleine cijfers dicht (30-12-2026,
// "Afrekenen · €70,00" was slecht te lezen); nu gewoon de echte 500.
// Eigen bestand: shared.jsx exporteert componenten (fast refresh).
const NUM_SPAN = { fontFamily: "var(--app-display-font, 'Cormorant Garamond', serif)", fontSize: "1.3em", lineHeight: 0, fontSynthesis: "none" };

export function nums(text) {
  if (typeof text !== "string" || !/\d/.test(text)) return text;
  return <span>{text.split(/(€?\d+(?:[.,:/]\d+)*%?)/).map((p, i) => (i % 2 ? <span key={i} style={NUM_SPAN}>{p}</span> : p))}</span>;
}
