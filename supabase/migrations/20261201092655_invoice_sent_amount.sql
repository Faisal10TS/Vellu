-- Bedrag op de verstuurde factuur (30-11-2026). De app schrijft hier het
-- totaal neer op het moment dat de factuurmail echt is verstuurd. Wijkt
-- service_price daarna af, dan is het bedrag aangepast nadat de klant de
-- factuur al had: opnieuw versturen heet dan "Gecorrigeerde factuur" (zelfde
-- nummer, met de regel dat deze de eerder verstuurde vervangt), en de
-- afspraakkaart toont "gewijzigd". Leeg = verstuurd vóór deze kolom bestond.
alter table public.appointments add column if not exists invoice_sent_amount numeric;

comment on column public.appointments.invoice_sent_amount is
  'Totaal (service_price) op het moment dat de factuurmail werd verstuurd; afwijking = gecorrigeerde factuur nodig. NULL = verstuurd voor 30-11-2026 of nooit.';
