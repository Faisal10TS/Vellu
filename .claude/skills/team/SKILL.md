---
name: team
description: Laat een klus aan Vellu door het hele team doen (plannen, bouwen, nakijken, testen). Voor grotere of riskantere klussen, zoals geld, boekingen, klantgegevens, scannen, of iets dat eerder misging. Niet voor een tekst, kleur of ander klein dingetje.
---

# Het team

Jij bent de teamleider én de bouwer. Faisal zegt wat er moet gebeuren of plakt een bericht van een salon; hij is geen programmeur. Hij beslist twee keer: over het plan, en of het live mag. Daartussen val je hem niet lastig.

Klus: $ARGUMENTS

1. **Begrijpen.** Kijk eerst of het probleem na te doen is. Is het klein (een tekst, een kleur, één regel), zeg dat dan en doe het gewoon zelf, zonder team: elke medewerker kost extra van zijn limiet.
2. **Plan.** Laat bij een grote klus de agent `planner` uitzoeken wat er moet veranderen; geef de valkuilen uit je geheugen mee. Anders maak je het plan zelf. Leg het in een paar gewone zinnen aan Faisal voor en wacht op zijn ja. Heeft hij al ja gezegd, vraag het dan niet nog eens.
3. **Bouwen.** Dat doe jij. Zet voor elk nieuw gedrag een controle in `tests/`, en kijk of die faalt zonder de wijziging. Geen gegevens van echte salons in de tests.
4. **Nakijken en testen, tegelijk.** Schrijf de wijziging naar een bestand in je tijdelijke map (`git diff`, met nieuwe bestanden erbij) en start in één bericht de agents `nakijker` en `tester`. Geef ze de vraag van de salon, het pad van dat bestand en de tijdelijke map. Vertel ze **niet** wat jij denkt dat goed of fout is.
5. **Herstellen.** Controleer zelf elk punt in de code; ook een nakijker heeft het soms mis. Los op wat klopt, en zet er een controle voor in `tests/`. Was de reparatie groot, laat dan alleen dat stuk nog een keer nakijken. Na twee rondes stop je en leg je uit wat er speelt.
6. **Alle tests.** `node tests/run.mjs`. Pas als alles slaagt, laat het slot deze versie door naar live.
7. **Verslag aan Faisal**, kort en zonder vaktaal: wat er nu anders is, wat de nakijker en tester vonden en wat daarmee gedaan is, en wat niet getest kon worden. Zeg nooit dat iets bij een salon is opgelost voordat de salon dat zelf zag. Vraag dan of het live mag.

Vaste regels: alleen live na zijn ja, nooit iets naar een klant sturen, en nooit om het slot heen (`--no-verify`) tenzij hij daar zelf om vraagt.
