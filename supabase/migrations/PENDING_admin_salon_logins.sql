-- Supporthulp in /admin (08-12-2026, na Get Niq'd Up: ze typte haar Gmail-adres
-- zonder puntje, Supabase Auth vergelijkt exact, dus er kwam geen herstelmail).
-- Uitzoeken kostte toen een handmatige duik in auth_logs en auth.users. Deze RPC
-- geeft het salonpaneel in vellu.cc/admin per salon het EXACTE login-adres uit
-- auth.users (niet profiles.email), naast het profieladres en het salonadres,
-- plus wanneer de laatste herstelmail ging, de laatste inlog en of de eigenaar
-- nog ergens is ingelogd (een sessie wordt ongeveer elk uur ververst zolang de
-- app openstaat; uitloggen wist hem).
--
-- Alleen voor beheerders (is_admin), zoals elke admin_*-RPC. De demosalon staat
-- er niet in (zelfde filter als admin_salons_list).
--
-- BESTANDSNAAM: nog niet toegepast. Na apply_migration hernoemen naar
-- <versie uit schema_migrations>_admin_salon_logins.sql (zie README.md).

create or replace function public.admin_salon_logins()
returns table(
  owner_id uuid,
  login_email text,
  profile_email text,
  salon_email text,
  email_confirmed_at timestamptz,
  recovery_sent_at timestamptz,
  last_sign_in_at timestamptz,
  banned_until timestamptz,
  sessions_30d integer,
  session_last_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  -- Elke kolom gekwalificeerd: de uitvoerkolommen zijn pl/pgsql-variabelen.
  return query
  select
    p.id,
    u.email::text,
    p.email,
    p.salon_email,
    u.email_confirmed_at,
    u.recovery_sent_at,
    u.last_sign_in_at,
    u.banned_until,
    -- Sessies die de laatste 30 dagen nog ververst zijn: oude sessies van
    -- toestellen die nooit uitlogden blijven anders eeuwig meetellen.
    (select count(*)::int from auth.sessions s1
      where s1.user_id = p.id
        and s1.updated_at > now() - interval '30 days'
        and (s1.not_after is null or s1.not_after > now())),
    (select max(s2.updated_at) from auth.sessions s2 where s2.user_id = p.id)
  from public.profiles p
  left join auth.users u on u.id = p.id
  where not p.is_demo
  order by p.created_at desc;
end;
$function$;

revoke all on function public.admin_salon_logins() from public, anon;
grant execute on function public.admin_salon_logins() to authenticated, service_role;

comment on function public.admin_salon_logins() is
  'Admin: per salon het exacte login-adres (auth.users), profiel- en salonadres, laatste herstelmail, laatste inlog en open sessies. Alleen is_admin().';
