// Nieuwjaarsgroet voor iedereen die met Vellu werkt (eigenaren en teamleden),
// GreetingModal.jsx. Eén keer per account per apparaat, en alleen van `from`
// t/m `until` (datum op het apparaat zelf). Volgend jaar: pas id en datums aan.
const GREETING = { id: "2027", from: "2027-01-01", until: "2027-01-07" };
const keyOf = (userId) => `vellu_greeting_seen_${userId}`;

// Een salon die zich in het nieuwe jaar aanmeldde (of een teamlid dat toen werd
// toegevoegd) krijgt hem niet: "bedankt dat je Vellu gebruikt" klopt dan nog niet.
export function greetingDue(userId, createdAt) {
  if (!userId) return false;
  const d = new Date(), pad = (n) => String(n).padStart(2, "0");
  const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (today < GREETING.from || today > GREETING.until) return false;
  if (createdAt && String(createdAt).slice(0, 10) >= GREETING.from) return false;
  // Kan dit apparaat niets onthouden, dan liever geen groet dan elke keer een.
  try { return localStorage.getItem(keyOf(userId)) !== GREETING.id; } catch { return false; }
}
export const greetingSeen = (userId) => { try { localStorage.setItem(keyOf(userId), GREETING.id); } catch { /* private mode */ } };
