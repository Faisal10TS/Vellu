# Vellu-appicoon

Sinds 14-12-2026 is het appicoon het woordmerk **"vellu" in Oswald 500**, crème
(`#F4EFE6`) op espresso (`#5B4C3A`). Daarvoor was het een schreef-"V".

`make.mjs` maakt alle bestanden in `public/`:

| Bestand | Waar |
| --- | --- |
| `icon-192-v2.png`, `icon-512-v2.png` | manifest (gewoon), installatievenster, pushmelding (groot icoon), JSON-LD-logo |
| `icon-maskable-512-v2.png` | manifest (maskable): vol vierkant, letters binnen de veilige cirkel van 80% |
| `apple-touch-icon-v2.png` | iPhone-beginscherm (180x180, vol vierkant: iOS rondt zelf af) |
| `favicon-v2.svg`, `favicon-32-v2.png`, `favicon-16-v2.png` | tabblad; de letters staan groter (86% breed) want 16 px |
| `badge-96-v2.png` | klein icoontje in de Android-statusbalk bij een pushmelding: witte letters op transparant (Android gebruikt alleen de transparantie) |

De SVG bevat de letters als paden, want een favicon laadt geen lettertype.

## Opnieuw maken

```sh
# eenmalig, in een werkmap buiten de repo:
npm i puppeteer-core fontkit wawoff2
# vanuit de repo-root:
ICON_DEPS=<pad naar werkmap> node scripts/app-icon/make.mjs
```

Chrome moet geïnstalleerd zijn (`CHROME=` als hij niet op het standaardpad staat).

## Ontwerp wijzigen

Verhoog dan ook de bestandsnamen (`-v3`) in `make.mjs`, `public/manifest.json`,
`index.html`, `public/sw.js`, `src/ClientApp.jsx`, `src/InstallAppPrompt.jsx`,
`src/LandingAtelier.jsx` (JSON-LD) en de cache-regel in `vercel.json`. Reden:

- Chrome haalt het icoon van een geïnstalleerde app alleen opnieuw op als de
  URL in het manifest verandert;
- deze bestanden staan 7 dagen in de browsercache.

Op een iPhone verandert een al toegevoegd beginschermicoon nooit vanzelf: de
gebruiker moet Vellu opnieuw aan het beginscherm toevoegen.
