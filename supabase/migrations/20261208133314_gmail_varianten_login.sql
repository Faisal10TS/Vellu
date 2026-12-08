-- Gmail-puntjes en inloggen (08-12-2026, na Get Niq'd Up: login get.niqdup@gmail.com,
-- ze typte getniqdup@gmail.com; Supabase Auth vergelijkt exact, Gmail negeert
-- puntjes, dus de herstelmail ging nergens heen).
--
-- 1. public.gmail_canon(email): de vorm die Gmail zelf gebruikt (kleine letters,
--    zonder puntjes en +label, googlemail.com = gmail.com). Alleen voor strikte
--    ASCII-adressen op gmail.com/googlemail.com; al het andere -> NULL (andere
--    providers zien puntjes WEL als verschillende postbussen).
-- 2. public.reset_target_for_email(email): voor request-password-reset. Geeft
--    het account-id terug ALLEEN als het ingetypte adres geen exact account
--    heeft maar precies één account dezelfde Gmail-vorm heeft. Alleen
--    service_role mag hem aanroepen (anders is het een opzoekdienst).
-- 3. public.hook_before_user_created(event): Supabase Auth-hook die een nieuw
--    account weigert als er al een account met dezelfde Gmail-vorm is.
--    Uitzondering: aanmeldingen via een teamuitnodiging (user_metadata.staff_invite)
--    en logins van create-staff-account: wie al een eigen salon heeft, moet voor een
--    teamaccount een ander adres gebruiken (claim_staff_invite -> has_salon), en een
--    Gmail-variant is daarvoor een geldige keuze. Een interne fout laat de aanmelding
--    altijd door. De hook werkt pas na Dashboard > Authentication > Hooks >
--    Before User Created (pg-functions://postgres/public/hook_before_user_created).

create or replace function public.gmail_canon(p_email text)
returns text
language sql
immutable
parallel safe
set search_path = pg_catalog, pg_temp
as $function$
  select case
    when e ~ '^[a-z0-9.]+(\+[a-z0-9._-]*)?@(gmail|googlemail)\.com$'
      then nullif(replace(split_part(split_part(e, '@', 1), '+', 1), '.', ''), '') || '@gmail.com'
    else null
  end
  from (select lower(btrim(coalesce(p_email, ''))) as e) s
$function$;

comment on function public.gmail_canon(text) is
  'Gmail-vorm van een adres (kleine letters, zonder puntjes en +label, googlemail.com -> gmail.com); NULL voor alles wat geen strikt ASCII gmail/googlemail-adres is.';

create or replace function public.reset_target_for_email(p_email text)
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
declare
  v_e text := lower(btrim(coalesce(p_email, '')));
  v_c text;
  v_n int;
  v_id uuid;
begin
  if v_e = '' then
    return null;
  end if;
  -- Exact account: de gewone herstelaanvraag regelt dat al.
  if exists (select 1 from auth.users u where lower(u.email) = v_e) then
    return null;
  end if;
  v_c := public.gmail_canon(v_e);
  if v_c is null then
    return null;
  end if;
  select count(*), (array_agg(u.id))[1]
    into v_n, v_id
    from auth.users u
   where u.email is not null
     and u.deleted_at is null
     and (u.banned_until is null or u.banned_until < now())
     and public.gmail_canon(u.email) = v_c;
  if v_n = 1 then
    return v_id;
  end if;
  return null;
end;
$function$;

-- Eventformaat (GoTrue): event->user->email (al lowercase), event->user->user_metadata
-- = signUp options.data. Exacte dubbelen komen hier niet: GoTrue geeft dan zelf 422.
-- admin.createUser (create-staff-account) roept de hook niet aan.
create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $function$
declare
  v_e text;
  v_c text;
begin
  v_e := lower(btrim(coalesce(event->'user'->>'email', '')));
  if v_e = '' then
    return '{}'::jsonb;
  end if;
  if coalesce(event->'user'->'user_metadata'->>'staff_invite', '') in ('true', 't', '1') then
    return '{}'::jsonb;
  end if;
  v_c := public.gmail_canon(v_e);
  if v_c is null then
    return '{}'::jsonb;
  end if;
  if exists (
    select 1 from auth.users u
     where u.email is not null
       and lower(u.email) <> v_e
       and public.gmail_canon(u.email) = v_c
  ) then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 409,
      'message', 'email_variant_exists'));
  end if;
  return '{}'::jsonb;
exception when others then
  -- Nooit alle aanmeldingen blokkeren door een fout in deze controle.
  return '{}'::jsonb;
end;
$function$;

revoke execute on function public.reset_target_for_email(text) from public, anon, authenticated;
revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.reset_target_for_email(text) to service_role;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
grant execute on function public.gmail_canon(text) to supabase_auth_admin, service_role;

-- Vangnet: pg_default_acl geeft nieuwe public-functies EXECUTE aan anon en
-- authenticated. Faalt de migratie als dat ergens is blijven staan.
do $check$
begin
  if has_function_privilege('anon', 'public.reset_target_for_email(text)', 'execute')
     or has_function_privilege('authenticated', 'public.reset_target_for_email(text)', 'execute')
     or has_function_privilege('anon', 'public.hook_before_user_created(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.hook_before_user_created(jsonb)', 'execute')
  then
    raise exception 'gmail-functies zijn aanroepbaar door anon/authenticated';
  end if;
end
$check$;
