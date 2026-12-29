// Van de lijst van Resend (GET /emails, nieuwste eerst) naar één uitkomst per
// adres. Los bestand zonder Deno, zodat tests/mailcontrole.mjs het kan draaien.

// Alleen deze standen zeggen iets over het adres. "sent", "queued",
// "scheduled" en "delivery_delayed" zijn nog onderweg: dan telt de mail ervoor.
// "failed" is meestal een storing of een limiet aan onze kant, niet het adres.
const FAILED = ["bounced", "suppressed"];
const ARRIVED = ["delivered", "opened", "clicked", "complained"];

export type Outcome = { email: string; outcome: string | null; at: string };

// Resend schrijft "2026-04-03 22:13:42.674981+00".
export function parseAt(s: unknown): number {
  return Date.parse(String(s ?? "").replace(" ", "T").replace(/\+00$/, "Z"));
}

// Voegt een bladzijde toe aan `seen`. De eerste (nieuwste) uitkomst van een
// adres telt; een mail aan meer dan één adres zegt niet bij wie het misging.
// Mails die Resend zelf niet kon versturen: een storing, geen fout adres.
export const countFailed = (rows: any[], since: number): number =>
  rows.filter((m) => m?.last_event === "failed" && parseAt(m.created_at) >= since).length;

export function addPage(seen: Map<string, Outcome>, rows: any[]): void {
  for (const m of rows) {
    const to = Array.isArray(m?.to) ? m.to : [m?.to];
    if (to.length !== 1) continue;
    const email = String(to[0] ?? "").replace(/^.*<([^<>]+)>\s*$/, "$1").trim().toLowerCase();
    const at = parseAt(m.created_at);
    if (!email.includes("@") || !Number.isFinite(at) || seen.has(email)) continue;
    const bad = FAILED.includes(m.last_event);
    if (!bad && !ARRIVED.includes(m.last_event)) continue;
    seen.set(email, { email, outcome: bad ? m.last_event : null, at: new Date(at).toISOString() });
  }
}
