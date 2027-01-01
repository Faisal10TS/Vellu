// De link naar de boekingspagina kopiëren of delen (01-01-2027). Voorheen zei de
// app altijd "Gekopieerd!", ook als de browser het weigerde, en dan plakte de
// eigenaar iets anders in haar Instagram-bio. Nu alleen als het echt lukte.
// Gebruikt door OwnerApp, de startlijst en de introductie.

export const pageLinkOf = (slug) => `vellu.cc/${slug}`;

// Deelde of kopieerde de eigenaar haar link al eens op dit apparaat?
const sharedKey = (slug) => `vellu_shared_${slug}`;
export const wasShared = (slug) => { try { return !!localStorage.getItem(sharedKey(slug)); } catch { return false; } };
export const markShared = (slug) => { try { localStorage.setItem(sharedKey(slug), "1"); } catch { /* privémodus */ } };

// true = het staat echt op het klembord.
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* niet toegestaan of te oud: dan de klassieke manier */ }
  const was = document.activeElement;
  const el = document.createElement("textarea");
  try {
    el.value = text;
    el.setAttribute("readonly", ""); // anders komt op de telefoon het toetsenbord op
    el.style.cssText = "position:fixed;top:0;left:-9999px;font-size:16px;opacity:0";
    document.body.appendChild(el);
    el.select();
    el.setSelectionRange(0, text.length);
    return document.execCommand("copy") === true;
  } catch { return false; } finally {
    el.remove();
    try { was?.focus?.({ preventScroll: true }); } catch { /* element is al weg */ }
  }
}

// Delen via het menu van de telefoon. Een laptop kan het soms ook, maar daar is
// "Kopieer link" handiger.
export const canShare = () => {
  try { return typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches; } catch { return false; }
};
// "shared", "cancelled" (zelf weggetikt) of "failed"
export async function sharePage(slug, name) {
  try { await navigator.share({ title: name || "Vellu", url: `https://${pageLinkOf(slug)}` }); return "shared"; }
  catch (e) { return e?.name === "AbortError" ? "cancelled" : "failed"; }
}

// Lukt kopiëren echt niet, dan staat het adres in de melding.
export const copyFailedText = (lang, slug) => (lang === "nl" ? `Kopiëren lukte niet. Je link is ${pageLinkOf(slug)}`
  : lang === "es" ? `No se pudo copiar. Tu enlace es ${pageLinkOf(slug)}`
  : `Copying didn't work. Your link is ${pageLinkOf(slug)}`);
