-- Moment van de reviewmail instelbaar (12-12-2026, feedback Get Niq'd Up).
--
-- profiles.review_request_delay: NULL = de dag na de afspraak (zoals altijd,
-- send-followups 10:30 UTC); een getal = minuten na het bezoek (de app biedt
-- 0 = direct, 120 = 2 uur later en "Anders": hele uren 1-12, dus 60-720).
-- Dat vroege moment geldt alleen voor
-- afspraken die op Voltooid staan; de rest gaat nog steeds de dag erna.
--
-- appointments.completed_at: wanneer de afspraak op Voltooid ging. Zet en wist
-- alleen deze trigger (wat de app meestuurt telt niet). Oudere afgeronde
-- afspraken houden NULL en krijgen dus nooit een vroege mail.
alter table public.profiles
  add column if not exists review_request_delay integer;
alter table public.profiles
  drop constraint if exists profiles_review_request_delay_check;
alter table public.profiles
  add constraint profiles_review_request_delay_check
  check (review_request_delay is null or review_request_delay between 0 and 720);

alter table public.appointments
  add column if not exists completed_at timestamptz;

create or replace function public.tg_appointments_completed_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.status = 'completed' then
    if tg_op = 'UPDATE' and old.status = 'completed' then
      new.completed_at := old.completed_at;
    else
      new.completed_at := now();
    end if;
  else
    new.completed_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists appointments_completed_at on public.appointments;
create trigger appointments_completed_at
  before insert or update on public.appointments
  for each row execute function public.tg_appointments_completed_at();

-- Vroege run van send-followups: alleen afgeronde afspraken zonder mail.
create index if not exists appointments_followup_early_idx
  on public.appointments (owner_id, date)
  where status = 'completed' and completed_at is not null and followup_sent is not true;