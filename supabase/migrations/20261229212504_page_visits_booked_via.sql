-- Bezoekersteller van de boekingspagina + wie de afspraak maakte (29-12-2026).

-- 1. Wie maakte de afspraak?
--   online  de klant zelf op de boekingspagina (book-appointment, service_role)
--   salon   de eigenaar of een teamlid in de app
--   import  ingelezen uit een ander systeem (AfsprakenImport.jsx)
--   null    kassaverkoop, of van vóór deze migratie (niet meer te achterhalen)
-- De database bepaalt het zelf, zodat geen enkele weg het kan vergeten.
alter table public.appointments add column if not exists booked_via text
  constraint appointments_booked_via_check check (booked_via in ('online', 'salon', 'import'));

create or replace function public.tg_appointments_booked_via()
 returns trigger
 language plpgsql
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if coalesce(new.is_sale, false) then
    new.booked_via := null;
  elsif auth.uid() is not null then
    if new.booked_via is distinct from 'import' then new.booked_via := 'salon'; end if;
  elsif current_user = 'service_role' or auth.role() = 'service_role' then
    new.booked_via := 'online';
  end if;
  return new;
end $function$;
revoke all on function public.tg_appointments_booked_via() from public, anon, authenticated;
drop trigger if exists appointments_booked_via on public.appointments;
create trigger appointments_booked_via before insert on public.appointments
  for each row execute function public.tg_appointments_booked_via();

-- 2. Hoe vaak wordt een boekingspagina geopend? Alleen een aantal per salon per
-- dag: geen cookies, geen IP-adres, niets over de bezoeker.
create table if not exists public.booking_page_visits (
  id uuid primary key default gen_random_uuid(), -- db-backup sorteert op id
  owner_id uuid not null references public.profiles(id) on delete cascade,
  day date not null, -- in de tijd van de salon
  visits integer not null default 0 check (visits >= 0),
  unique (owner_id, day)
);
alter table public.booking_page_visits enable row level security;
revoke all on table public.booking_page_visits from public, anon, authenticated;

-- Aangeroepen door de boekingspagina zelf (src/pageVisit.js). Wie is ingelogd
-- (eigenaar, team, beheerder) telt niet mee; de demo en gesloten salons ook niet.
-- Bovengrens per dag, zodat iemand die blijft drukken geen onzin kan maken.
create or replace function public.count_page_visit(p_slug text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_id uuid;
begin
  if auth.uid() is not null then return; end if;
  select p.id into v_id from public.profiles p
   where p.slug = lower(btrim(p_slug)) and p.deactivated_at is null and not coalesce(p.is_demo, false);
  if v_id is null then return; end if;
  insert into public.booking_page_visits as v (owner_id, day, visits)
  values (v_id, (now() at time zone public.salon_tz_of(v_id))::date, 1)
  on conflict (owner_id, day) do update set visits = v.visits + 1 where v.visits < 5000;
end $function$;
revoke all on function public.count_page_visit(text) from public;
grant execute on function public.count_page_visit(text) to anon, authenticated;

-- 3. Voor de beheerder: de laatste 30 dagen per salon. `since` = de eerste dag
-- waarop geteld is (over alle salons), zodat de pagina kan zeggen vanaf wanneer.
create or replace function public.admin_booking_sources()
 returns table(owner_id uuid, visits_30d integer, online_30d integer, salon_30d integer, since date)
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return query
  select p.id,
         (select coalesce(sum(v.visits), 0)::integer from public.booking_page_visits v where v.owner_id = p.id and v.day > current_date - 30),
         (select count(*)::integer from public.appointments a where a.owner_id = p.id and a.booked_via = 'online' and a.created_at > now() - interval '30 days'),
         (select count(*)::integer from public.appointments a where a.owner_id = p.id and a.booked_via = 'salon' and a.created_at > now() - interval '30 days'),
         (select min(v.day) from public.booking_page_visits v)
    from public.profiles p
   where not coalesce(p.is_demo, false);
end $function$;
revoke all on function public.admin_booking_sources() from public, anon;
grant execute on function public.admin_booking_sources() to authenticated;
