-- Op welke apparaten staat de saloncomputer aan? (30-12-2026, verzoek Faisal)
-- Het slot zelf blijft per apparaat, met de pincode alleen in die browser. Hier
-- staat alleen DAT hij aanstaat, op wat voor apparaat en wanneer Vellu daar het
-- laatst openging, zodat de eigenaar dat op haar andere apparaten ziet. Een
-- apparaat meldt zich zelf bij het openen van de app; wie hem voor deze tabel
-- aanzette dus ook.
create table if not exists public.salon_computers (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  device_id uuid not null,
  os text not null check (os in ('windows', 'mac', 'ipad', 'iphone', 'android', 'android_tablet', 'chromebook', 'linux', 'other')),
  browser text not null check (browser in ('chrome', 'edge', 'safari', 'firefox', 'opera', 'samsung', 'other')),
  as_app boolean not null default false,
  turned_on_at timestamptz not null default now(),
  last_open_at timestamptz not null default now(),
  primary key (owner_id, device_id)
);
alter table public.salon_computers enable row level security;
revoke all on table public.salon_computers from public, anon, authenticated;
comment on table public.salon_computers is 'Apparaten waarop de saloncomputer aanstaat. Alleen via salon_computer_seen, salon_computer_off en my_salon_computers.';

-- Dit apparaat heeft de saloncomputer aan. Onbekende namen worden 'other', zodat
-- een nieuwe browser nooit een fout geeft.
create or replace function public.salon_computer_seen(p_device uuid, p_os text, p_browser text, p_app boolean, p_since timestamptz default null)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_owner uuid := auth.uid();
begin
  if p_device is null or v_owner is null or not exists (select 1 from public.profiles p where p.id = v_owner) then return false; end if;
  insert into public.salon_computers as s (owner_id, device_id, os, browser, as_app, turned_on_at)
  values (v_owner, p_device,
          case when p_os in ('windows', 'mac', 'ipad', 'iphone', 'android', 'android_tablet', 'chromebook', 'linux') then p_os else 'other' end,
          case when p_browser in ('chrome', 'edge', 'safari', 'firefox', 'opera', 'samsung') then p_browser else 'other' end,
          coalesce(p_app, false),
          -- De klok van een salon-pc kan verkeerd staan: nooit in de toekomst, en
          -- nooit van voor de saloncomputer bestond.
          case when p_since between timestamptz '2026-12-06' and now() then p_since else now() end)
  on conflict (owner_id, device_id) do update
     set os = excluded.os, browser = excluded.browser, as_app = excluded.as_app, last_open_at = now();
  -- Lang niet geopend is niet meer in gebruik; en nooit meer dan 30 per salon.
  delete from public.salon_computers s
   where s.owner_id = v_owner
     and (s.last_open_at < now() - interval '60 days'
       or s.device_id not in (select x.device_id from public.salon_computers x where x.owner_id = v_owner order by x.last_open_at desc, x.device_id limit 30));
  return true;
end $function$;
revoke all on function public.salon_computer_seen(uuid, text, text, boolean, timestamptz) from public, anon;
grant execute on function public.salon_computer_seen(uuid, text, text, boolean, timestamptz) to authenticated;

-- Uitgezet op dit apparaat.
create or replace function public.salon_computer_off(p_device uuid)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is null then return false; end if;
  delete from public.salon_computers s where s.owner_id = auth.uid() and s.device_id = p_device;
  return true;
end $function$;
revoke all on function public.salon_computer_off(uuid) from public, anon;
grant execute on function public.salon_computer_off(uuid) to authenticated;

-- Voor de kaart Saloncomputer: alle apparaten van de salon, laatst geopend eerst.
create or replace function public.my_salon_computers()
 returns table(device_id uuid, os text, browser text, as_app boolean, turned_on_at timestamptz, last_open_at timestamptz)
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select s.device_id, s.os, s.browser, s.as_app, s.turned_on_at, s.last_open_at
    from public.salon_computers s
   where s.owner_id = auth.uid() and s.last_open_at > now() - interval '60 days'
   order by s.last_open_at desc, s.device_id;
$function$;
revoke all on function public.my_salon_computers() from public, anon;
grant execute on function public.my_salon_computers() to authenticated;
