// Instagram-veld van een salon -> de gebruikersnaam voor de link, of "" als
// het geen gebruikersnaam is.
//
// WAAROM (14-12-2026): eigenaren typen soms hun weergavenaam ("Lashes by
// Andria") in plaats van hun gebruikersnaam. De boekingspagina nam toen het
// stuk tot de eerste spatie en linkte naar instagram.com/Lashes: een vreemd
// account. Nu moet de hele invoer een gebruikersnaam zijn, anders geen link.
//
// Goed: "naam", "@naam", " @naam ", "instagram.com/naam",
// "https://www.instagram.com/naam/?igsh=..." (een geplakte profiellink) en de
// app-link "instagram.com/_u/naam".
// Geen link: spaties, andere sites, links naar een post of reel, alleen het
// domein, en punten aan het begin, het eind of dubbel (bestaat niet op
// Instagram, meestal een leesteken: "@naam.").
// Veilig in een href: alleen letters, cijfers, punt en underscore komen terug.
// Ook gebruikt door salonSchema.js (JSON-LD), zodat die altijd gelijk is aan
// de link op de pagina.
const NOT_A_PROFILE = new Set(["p", "reel", "reels", "explore", "stories", "tv", "accounts", "direct", "share", "s"]);

export function igHandle(raw) {
  let s = String(raw ?? "").trim();
  const url = s.match(/^(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\/+(?:_u\/+)?@?([^/?#\s]+)/i);
  if (url) {
    if (NOT_A_PROFILE.has(url[1].toLowerCase())) return "";
    s = url[1];
  } else {
    if (/instagram\.com/i.test(s)) return "";
    s = s.replace(/^@/, "");
  }
  if (!/^[A-Za-z0-9._]{1,30}$/.test(s)) return "";
  if (/^\.|\.$|\.\./.test(s)) return "";
  return s;
}
