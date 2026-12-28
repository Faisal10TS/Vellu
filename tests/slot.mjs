// Slot op live gaan. Git roept dit aan vlak vóór elke push, en geeft precies
// door welke versie waarheen gaat. Naar main (= live) mag alleen een versie
// waarvan alle tests geslaagd zijn. Andere branches gaan gewoon door.
// Aanzetten (één keer per computer): node tests/slot.mjs --aan
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { bewijsPad, git, vanVersie } from "./kenmerk.mjs";

if (process.argv[2] === "--aan") {
  const f = join(resolve(dirname(fileURLToPath(import.meta.url)), "..", git(["rev-parse", "--git-common-dir"])), "hooks", "pre-push");
  const inhoud = `#!/bin/sh
# Vellu: alleen een geteste versie mag live (tests/slot.mjs, uitleg in tests/README.md)
f="$(git rev-parse --show-toplevel)/tests/slot.mjs"
[ -f "$f" ] || exit 0
exec node "$f"
`;
  if (existsSync(f) && !readFileSync(f, "utf8").includes("tests/slot.mjs")) { console.error("Er staat al een andere controle in " + f + ". Niets aangepast."); process.exit(1); }
  writeFileSync(f, inhoud); chmodSync(f, 0o755); console.log("Slot staat aan: " + f); process.exit(0);
}

let dicht = false;
for (const regel of readFileSync(0, "utf8").split("\n").filter(Boolean)) {
  const [, versie, naar, live] = regel.split(" ");
  if (naar !== "refs/heads/main") continue;
  if (/^0+$/.test(versie)) { console.error("SLOT: main verwijderen mag niet."); dicht = true; continue; }
  const kenmerk = vanVersie(versie); let zelfde = false;
  try { zelfde = vanVersie(live) === kenmerk; } catch { /* live versie hier nog niet opgehaald: gewoon tests eisen */ }
  if (zelfde) { console.error("SLOT: aan de app verandert niets, mag door."); continue; }
  if (existsSync(bewijsPad(kenmerk))) { console.error(`SLOT: ${versie.slice(0, 7)} is getest (${JSON.parse(readFileSync(bewijsPad(kenmerk), "utf8")).wanneer}), mag live.`); continue; }
  dicht = true;
  console.error(`SLOT: ${versie.slice(0, 7)} gaat NIET live. Van deze versie zijn de tests niet geslaagd, of nog niet gedraaid.
      Draai eerst: node tests/run.mjs   (daarna opnieuw pushen)`);
}
process.exit(dicht ? 1 : 0);
