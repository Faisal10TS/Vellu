// supabase/functions/appointment-calendar/index.ts
// "Zet in je agenda" vanuit de klantmails (bevestiging en verzette afspraak,
// 29-11-2026). Dezelfde twee knoppen als op het scherm na het boeken:
//   ?t=<token>&k=google  -> 302 naar het Google Agenda-sjabloon
//   ?t=<token>&k=ics     -> het .ics-bestand (Apple Agenda / Outlook)
// <token> is het annuleertoken uit dezelfde mail (cancellation_tokens, 64 hex).
// Dat staat al in die mail, dus deze link geeft niemand iets nieuws: alleen
// behandeling, tijd en salon, geen klantgegevens. Alleen lezen.
// Alles komt op het moment van klikken uit de database, dus na verzetten klopt
// de tijd vanzelf. UID = <afspraak-id>@vellu.cc, gelijk aan het .ics van het
// succes-scherm (ClientApp DoneScreen): opnieuw toevoegen werkt de afspraak bij
// in plaats van hem dubbel te zetten.
// Geannuleerd, no-show, onbekend token of gedeactiveerde salon: door naar
// vellu.cc/cancel/<token>; die pagina zegt in de taal van de klant wat er is.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// Tijdzone per land: zelfde tabel als book-appointment, cancel-appointment en
// calendar-feed (samen wijzigen).
const TZ_BY_COUNTRY: Record<string, string> = {
  NL: "Europe/Amsterdam",
  BE: "Europe/Brussels",
  GB: "Europe/London",
  AW: "America/Curacao",
  CW: "America/Curacao",
  BQ: "America/Curacao",
  SX: "America/Curacao",
  US: "America/New_York",
};
const SALON_TZS: Record<string, string[]> = {
  US: ["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu"],
};
const tzFor = (code?: string | null, tz?: string | null) => {
  const cc = String(code || "").toUpperCase();
  if (tz && (SALON_TZS[cc] || []).includes(tz)) return tz;
  return TZ_BY_COUNTRY[cc] || "Europe/Amsterdam";
};

function tzOffsetMs(at: Date, tz: string) {
  try {
    const p: Record<string, string> = {};
    for (const part of new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(at)) p[part.type] = part.value;
    const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
    return asUtc - at.getTime();
  } catch { return 0; }
}

// Wandklok van de salon -> echt UTC-moment (twee rondes, zoals overal).
function localToUtc(dateStr: string, timeStr: string, tz: string) {
  const naive = new Date(`${dateStr}T${timeStr}:00Z`);
  if (isNaN(naive.getTime())) return null;
  const guess = new Date(naive.getTime() - tzOffsetMs(naive, tz));
  return new Date(naive.getTime() - tzOffsetMs(guess, tz));
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

// RFC 5545: tekst escapen en regels op 75 octets vouwen (zoals ClientApp).
const icsText = (s: unknown) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsFold = (line: string) => {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let chunk = "", bytes = 0, limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > limit) { parts.push(chunk); chunk = ""; bytes = 0; limit = 74; }
    chunk += ch; bytes += b;
  }
  parts.push(chunk);
  return parts.join("\r\n ");
};

const TOKEN_RE = /^[0-9a-f]{64}$/;
const NO_STORE = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" };
const redirect = (to: string) => new Response(null, { status: 302, headers: { Location: to, ...NO_STORE } });

serve(async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  const url = new URL(req.url);
  const token = String(url.searchParams.get("t") || "").toLowerCase();
  const kind = url.searchParams.get("k") === "google" ? "google" : "ics";
  if (!TOKEN_RE.test(token)) return redirect("https://vellu.cc/");
  const fallback = () => redirect(`https://vellu.cc/cancel/${token}`);

  try {
    const { data: tok } = await supabase.from("cancellation_tokens")
      .select("appointment_id").eq("token", token).limit(1).maybeSingle();
    if (!tok?.appointment_id) return fallback();
    const { data: a } = await supabase.from("appointments")
      .select("id, owner_id, date, time, service_name, service_duration, status, location_id, lang, is_sale")
      .eq("id", tok.appointment_id).maybeSingle();
    if (!a || a.is_sale === true || a.status === "cancelled" || a.status === "no_show") return fallback();
    const { data: s } = await supabase.from("profiles")
      .select("business_name, address, city, country_code, timezone, slug, deactivated_at")
      .eq("id", a.owner_id).maybeSingle();
    if (!s || s.deactivated_at) return fallback();

    let addr = String(s.address || "").trim(), city = String(s.city || "").trim();
    if (a.location_id) {
      const { data: loc } = await supabase.from("locations")
        .select("address, city").eq("id", a.location_id).eq("owner_id", a.owner_id).maybeSingle();
      // Per veld terugvallen op het salonprofiel, zoals het succes-scherm.
      if (loc) {
        addr = String(loc.address || "").trim() || addr;
        city = String(loc.city || "").trim() || city;
      }
    }

    const tz = tzFor(s.country_code, s.timezone);
    const time = /^(\d{1,2}):(\d{2})/.exec(String(a.time || ""));
    const start = time ? localToUtc(String(a.date), `${time[1].padStart(2, "0")}:${time[2]}`, tz) : null;
    if (!start) return fallback();
    const minutes = Math.max(5, parseInt(String(a.service_duration ?? "")) || 60);
    const end = new Date(start.getTime() + minutes * 60000);

    const lang = a.lang === "en" || a.lang === "es" ? a.lang : "nl";
    const salonName = String(s.business_name || "").trim() || "Salon";
    // service_name noemt de medewerker al per dienst ("Gellak (Noor)", zie
    // book-appointment stap "Build display name") en eindigt bij een
    // kortingscode op " [CODE]"; die code laat het succes-scherm ook weg.
    const what = String(a.service_name || "").replace(/\s*\[[^\]]*\]\s*$/, "").trim();
    const title = what ? `${what} @ ${salonName}` : salonName;
    const label = lang === "en" ? "Treatment" : lang === "es" ? "Servicio" : "Behandeling";
    const details = [what ? `${label}: ${what}` : "", s.slug ? `vellu.cc/${s.slug}` : ""].filter(Boolean).join("\n\n");
    const location = [salonName, addr, city].filter(Boolean).join(", ");

    if (kind === "google") {
      const g = "https://calendar.google.com/calendar/render?action=TEMPLATE"
        + `&text=${encodeURIComponent(title)}`
        + `&dates=${stamp(start)}/${stamp(end)}`
        + `&details=${encodeURIComponent(details)}`
        + `&location=${encodeURIComponent(location)}`;
      return redirect(g);
    }

    const ics = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Vellu//Beauty Booking//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "BEGIN:VEVENT",
      `UID:${a.id}@vellu.cc`, `DTSTAMP:${stamp(new Date())}`,
      `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`, `SUMMARY:${icsText(title)}`,
      `DESCRIPTION:${icsText(details)}`, `LOCATION:${icsText(location)}`,
      // Vooruitbetaal-reservering kan nog vervallen: voorlopig (zoals ClientApp).
      a.status === "pending_payment" ? "STATUS:TENTATIVE" : "STATUS:CONFIRMED",
      "END:VEVENT", "END:VCALENDAR",
    ].map(icsFold).join("\r\n") + "\r\n";
    const file = `vellu-${String(s.slug || "afspraak").replace(/[^a-z0-9-]/gi, "")}-${a.date}.ics`;
    return new Response(req.method === "HEAD" ? null : ics, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `inline; filename="${file}"`,
        ...NO_STORE,
      },
    });
  } catch (e) {
    console.error("appointment-calendar:", e);
    return fallback();
  }
});
