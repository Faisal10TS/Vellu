// Wat voor apparaat en browser is dit? Los bestand, zodat tests/reken.mjs het kan
// nakijken. De namen zijn die van de tabel salon_computers.
export function deviceOf({ ua = "", touch = 0, standalone = false } = {}) {
  const os = /iPhone|iPod/.test(ua) ? "iphone"
    : /iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1) ? "ipad" // een iPad noemt zich Mac
    : /CrOS/.test(ua) ? "chromebook"
    : /Android/.test(ua) ? (/Mobile/.test(ua) ? "android" : "android_tablet")
    : /Windows/.test(ua) ? "windows"
    : /Macintosh/.test(ua) ? "mac"
    // Samsung-tablets en "Computersite" laten het woord Android weg; vingers verraden ze.
    : /Linux|X11/.test(ua) ? (touch > 1 ? "android_tablet" : "linux") : "other";
  // Volgorde telt: Edge, Opera en Samsung noemen zich ook Chrome, en alles noemt zich Safari.
  const browser = /Edg(e|A|iOS)?\//.test(ua) ? "edge"
    : /OPR\/|OPiOS\/|OPT\//.test(ua) ? "opera"
    : /SamsungBrowser\//.test(ua) ? "samsung"
    : /Firefox\/|FxiOS\//.test(ua) ? "firefox"
    : /Chrome\/|CriOS\//.test(ua) ? "chrome"
    : /Safari\//.test(ua) ? "safari" : "other";
  return { os, browser, app: !!standalone };
}
