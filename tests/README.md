# Vaste tests van Vellu

De tests klikken door de echte, gebouwde app met een verzonnen salon. Elk verzoek naar buiten wordt onderschept: er gaat nooit iets naar de echte database, en er staan geen gegevens van echte salons in.

```
node tests/run.mjs            alles (ongeveer 3 minuten)
node tests/run.mjs tellen     alleen wat "tellen" in de naam heeft
node tests/run.mjs --lijst    welke onderdelen er zijn
node tests/run.mjs --openhouden   app klaarzetten om zelf proefjes op te doen (`proefje()` in lib.mjs)
```

Eén keer per computer: `npm ci --prefix tests` en `node tests/slot.mjs --aan`.

| Bestand | Wat het bewaakt |
|---|---|
| `schermen.mjs` | elk scherm en elk tabblad van Instellingen gaat open, laptop en telefoon |
| `boeken.mjs` | een klant boekt een afspraak; de website en losse pagina's |
| `scanner.mjs` | barcodescanner en camera, op alle plekken en in alle bekende standen |
| `tellen.mjs` | voorraad tellen, en dat bewerken, verkopen of een ander apparaat een telling niet wist |
| `kassa.mjs` | korting per product, een kadobon die niet blijft hangen voor de volgende klant, betaalwijze kiezen en achteraf wijzigen, factuur mailen, op een saloncomputer die op slot staat |
| `nieuweversie.mjs` | Vellu openen terwijl er net een nieuwe versie live gaat: een onderdeel ontbreekt even, blijft weg, of de browser onthoudt dat het weg was. Ook iets kleins (scanner, Excel) dat niet laadt terwijl iemand werkt |
| `medewerker.mjs` | de app van een teamlid: elk scherm gaat open, taal en licht of donker op telefoon en laptop |
| `team.mjs` | medewerker bewerken: één Opslaan-knop, en niets gaat stil verloren |
| `planning.mjs` | hetzelfde voor blokkades en uitzonderingsdagen |
| `teamlogin.mjs` | een teamlid met een login: ander adres, nieuwe link, van wie het account is (de echte serverfunctie), weggaan tijdens Opslaan; en de wachtwoordregel |
| `saloncomputer.mjs` | de eigenaar ziet op welke andere apparaten de saloncomputer aanstaat; aan- en uitzetten wordt gemeld |
| `terug.mjs` | de terugpijl van de browser: vorige scherm in plaats van de homepage, eerst het open venster dicht, niet opgeslagen, saloncomputer, uitloggen, teamlid en beheer |
| `start.mjs` | een nieuwe salon: de startlijst op het dashboard (wanneer hij er staat, elke knop, link delen, meldingen), het eind van de introductie, de links uit de mails (ook op een saloncomputer die op slot staat), de eerste afspraken toevoegen, en de uitleg om Vellu op de telefoon te zetten |
| `rondleiding.mjs` | de rondleiding: elke kaart wijst iets aan dat echt in beeld is (telefoon, ipad, laptop, drie talen), Starter zonder Kassa, overslaan, toetsenbord |
| `melding.mjs` | tik op een melding op de telefoon opent die afspraak in de agenda |
| `nieuwsbrief.mjs` | de salon ziet wie de nieuwsbrief niet kreeg, de beheerder hoeveel er terugkwamen |
| `mail.mjs` | mails die niet aankomen: het nakijken bij Resend (nagebouwd), de melding bij de afspraak en op het dashboard |
| `beheer.mjs` | vellu.cc/admin: elke pagina gaat open, de links kloppen, en een salon uitzetten vraagt eerst (gegevens in `beheer-gegevens.mjs`) |
| `reken.mjs` | barcodes vergelijken, korting per product, belasting per land, automatisch betalen |
| `lib.mjs` | de verzonnen salon en de hulpjes om erdoorheen te klikken |

## Het slot

Een push naar `main` zet de app live. `slot.mjs` draait vlak daarvoor en laat alleen een versie door waarvan **alle** tests geslaagd zijn. Dat onthoudt hij per inhoud, niet per commit: eerst testen en dan committen mag, maar één gewijzigde regel daarna betekent opnieuw testen. Andere branches gaan altijd door, en ook een push waarbij aan de app niets verandert.

Wat het slot niet ziet: databasewijzigingen en server-functies (`supabase/`), die gaan niet via een push live.

## Een controle erbij

Elk bestand geeft `delen` terug: een naam en een functie die `t.goed("wat er moet kloppen", ja_of_nee, uitleg)` aanroept. Kijk bij een nieuwe controle altijd of hij ook echt faalt als je de app met opzet stukmaakt.
