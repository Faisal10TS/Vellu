-- Tweede herinnering (01-12-2026). Beauty by Eydy wilde naast de herinnering
-- 24 uur van tevoren nog een op de dag zelf (bijv. 4 of 2 uur van tevoren).
--
-- profiles.reminder_hours_2: optioneel tweede moment in uren van tevoren.
--   NULL = geen tweede herinnering. De app biedt alleen waarden die korter
--   zijn dan reminder_hours; send-reminders negeert een tweede die niet
--   korter is (dus geen kruiscontrole hier: een salon die eerst de eerste
--   verkort, mag niet op een constraint stuklopen).
-- appointments.reminder_2_sent: claimvlag voor de tweede, zoals reminder_sent
--   voor de eerste.
-- appointments.reminders_from: sinds wanneer de afspraak in deze vorm staat
--   (verzet, e-mailadres erbij, vooruitbetaling bevestigd). NULL = created_at.
--   send-reminders laat de eerste herinnering vallen als dit NA het moment van
--   de eerste ligt en er nog een tweede volgt ("geboekt toen het moment al
--   voorbij was"). Een mislukte of gemiste ronde valt daar niet onder: die
--   eerste gaat alsnog, tenzij de tweede dan binnen anderhalf uur volgt.
-- appointments.reminders_off: import waarbij de salon "geen herinneringen"
--   koos. Zonder dit vlaggetje is zo'n rij niet te onderscheiden van "nog geen
--   e-mailadres", en zou een later toegevoegd adres de herinneringen alsnog
--   aanzetten. Verzetten zet ze wel weer aan, net als bij elke afspraak.
-- Trigger (één functie, twee triggers):
--   INSERT met reminder_sent = true betekent altijd "niet herinneren" (er is
--     nog niets verstuurd): geen e-mailadres, of import zonder herinneringen.
--     Dan ook de tweede dicht, ook als een oude app-versie het veld niet kent.
--   Verzet (datum of tijd) = beide herinneringen opnieuw. De app en
--     reschedule-appointment zetten reminder_sent al zelf terug; de trigger
--     doet het voor beide vlaggen op één plek, ook voor elke andere route.
--   Komt er een bruikbaar e-mailadres bij een afspraak die er geen had, dan
--     gaan beide herinneringen alsnog (de vlag stond op "niet herinneren"),
--     behalve bij reminders_off.
--   Vooruitbetaling bevestigd (pending_payment -> confirmed): alleen
--     reminders_from, de vlaggen stonden al open.
-- Backfill, twee stappen, alleen rijen met reminder_sent = true:
--   1. Verder weg dan 2 dagen (buiten het grootste venster van 48 uur, dus
--      nog nooit een herinnering), met een bruikbaar adres en een
--      annuleertoken (dus geen import: die maakt geen tokens): dat is "zonder
--      e-mailadres aangemaakt, adres later via de klantkaart erbij". Precies
--      wat de trigger vanaf nu doet: beide herinneringen weer open. Raakte op
--      01-12 vier afspraken van één salon.
--   2. De overige rijen waarvan de eerste nog niet echt verstuurd KAN zijn
--      (verder weg dan 2 dagen, of geen bruikbaar adres, of nooit een
--      bevestiging) waren een bewuste "niet herinneren": die krijgen ook geen
--      tweede. Rijen binnen het venster die al echt een herinnering kregen
--      blijven open voor een tweede.

alter table public.profiles add column if not exists reminder_hours_2 integer;
alter table public.profiles drop constraint if exists profiles_reminder_hours_2_check;
alter table public.profiles add constraint profiles_reminder_hours_2_check
  check (reminder_hours_2 is null or reminder_hours_2 in (1, 2, 4, 12, 24));
comment on column public.profiles.reminder_hours_2 is
  'Optionele tweede klantherinnering, uren van tevoren (1/2/4/12/24). NULL = uit. Telt alleen als korter dan reminder_hours (send-reminders).';

alter table public.appointments add column if not exists reminder_2_sent boolean not null default false;
comment on column public.appointments.reminder_2_sent is
  'Tweede herinnering verstuurd of afgehandeld (send-reminders claimt hierop). Gaat terug naar false bij verzetten of als er een e-mailadres bijkomt (tg_appointments_reminder_flags).';

alter table public.appointments add column if not exists reminders_from timestamptz;
comment on column public.appointments.reminders_from is
  'Sinds wanneer de afspraak in deze vorm staat (verzet, e-mailadres erbij, vooruitbetaling bevestigd); NULL = created_at. send-reminders: ligt dit na het moment van de eerste herinnering en volgt er een tweede, dan alleen de tweede.';

alter table public.appointments add column if not exists reminders_off boolean not null default false;
comment on column public.appointments.reminders_off is
  'Import zonder herinneringen (AfsprakenImport): een later toegevoegd e-mailadres zet de herinneringen niet aan. Verzetten wel (tg_appointments_reminder_flags).';

update public.appointments a
   set reminder_sent = false,
       reminder_2_sent = false,
       reminders_from = now()
 where a.reminder_sent is true
   and a.date > current_date + 2
   and coalesce(a.client_email, '') ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$'
   and exists (select 1 from public.cancellation_tokens t where t.appointment_id = a.id);

update public.appointments a
   set reminder_2_sent = true
 where a.reminder_sent is true
   and a.reminder_2_sent is false
   and a.date >= current_date - 1
   and (a.date > current_date + 2
        or coalesce(a.client_email, '') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$'
        or not exists (select 1 from public.cancellation_tokens t where t.appointment_id = a.id));

create or replace function public.tg_appointments_reminder_flags()
 returns trigger
 language plpgsql
 set search_path to 'public', 'pg_temp'
as $function$
declare
  -- Zelfde regel als VALID_EMAIL in send-reminders.
  email_re constant text := '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$';
begin
  if tg_op = 'INSERT' then
    if new.reminder_sent is true then
      new.reminder_2_sent := true;
    end if;
    return new;
  end if;

  if new.date is distinct from old.date
     or left(new.time, 5) is distinct from left(old.time, 5) then
    new.reminder_sent := false;
    new.reminder_2_sent := false;
    new.reminders_from := now();
  elsif new.reminders_off is not true
        and coalesce(old.client_email, '') !~ email_re
        and coalesce(new.client_email, '') ~ email_re then
    new.reminder_sent := false;
    new.reminder_2_sent := false;
    new.reminders_from := now();
  end if;

  if old.status = 'pending_payment' and new.status = 'confirmed' then
    new.reminders_from := now();
  end if;
  return new;
end $function$;
revoke all on function public.tg_appointments_reminder_flags() from public, anon, authenticated;

drop trigger if exists appointments_reminder_flags_insert on public.appointments;
create trigger appointments_reminder_flags_insert
  before insert on public.appointments
  for each row when (new.reminder_sent is true)
  execute function public.tg_appointments_reminder_flags();

drop trigger if exists appointments_reminder_flags_update on public.appointments;
create trigger appointments_reminder_flags_update
  before update of date, time, client_email, status on public.appointments
  for each row when (
    new.date is distinct from old.date
    or left(new.time, 5) is distinct from left(old.time, 5)
    or new.client_email is distinct from old.client_email
    or (old.status = 'pending_payment' and new.status = 'confirmed')
  )
  execute function public.tg_appointments_reminder_flags();
