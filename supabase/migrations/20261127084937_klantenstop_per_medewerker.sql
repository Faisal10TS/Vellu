-- Klantenstop per medewerker (26-11-2026). Naast de salonbrede klantenstop
-- (20261126121416_klantenstop) kiest elke medewerker zelf wie haar online mag
-- boeken of zich voor haar op de wachtlijst mag zetten:
-- - 'open'  (standaard): iedereen;
-- - 'salon': alleen bestaande klanten van de SALON (salon_has_client, ongewijzigd);
-- - 'own'  : alleen eigen klanten = wie een (niet geannuleerde) afspraak bij HAAR
--            had, plus wie zichtbaar onder Klanten staat (manual_clients) en
--            nog bij niemand een afspraak had (kaart-klant).
-- De salonbrede stop (profiles.new_clients_paused) blijft de baas: staat die
-- aan, dan moet iedereen klant van de salon zijn, wat de medewerkers ook
-- kiezen. Een keuze per medewerker komt er alleen bovenop, versoepelt nooit.
--
-- Wie mag het instellen: de eigenaar altijd (Team). De medewerker zelf
-- (StaffApp, werktijden) alleen als de salon staff_may_set_client_stop aan
-- heeft laten staan. Dat houdt de guard op staff_members tegen, niet alleen de
-- knop.
--
-- De keuze per medewerker is publieke salonconfiguratie (public_staff): de
-- boekingspagina zet er een regel bij de medewerker voor. Wie wel of niet klant
-- is, blijft alleen bij de server (ja/nee, nooit een rij), zoals in
-- 20261126121416.

alter table public.staff_members
  add column if not exists new_clients_mode text not null default 'open'
  check (new_clients_mode in ('open', 'salon', 'own'));
comment on column public.staff_members.new_clients_mode is
  'Klantenstop per medewerker (sinds 26-11-2026): open = iedereen boekt haar online; salon = alleen klanten van de salon (salon_has_client); own = alleen eigen klanten (staff_has_client). De salonbrede stop (profiles.new_clients_paused) gaat altijd voor.';

alter table public.profiles
  add column if not exists staff_may_set_client_stop boolean not null default true;
comment on column public.profiles.staff_may_set_client_stop is
  'Klantenstop per medewerker (sinds 26-11-2026): true = een medewerker mag haar eigen new_clients_mode wijzigen (StaffApp); false = alleen de eigenaar. Afgedwongen in staff_members_guard.';

-- Is dit e-mailadres of nummer een eigen klant van deze medewerker? Zelfde
-- regels als salon_has_client (v2.1, 20261126121416): eigen adres en nummer van
-- de salon tellen niet, "geen bruikbaar adres" alleen dan via het nummer, een
-- verborgen kaart werkt als veto (adres op beide wegen, nummer op de
-- nummerweg). Het verschil: een afspraak telt alleen als die van DEZE
-- medewerker is (staff_id, een deel in staff_assignments of een regel in
-- service_breakdown). Een zichtbare kaart onder Klanten telt alleen voor een
-- kaart-klant (nog geen afspraak bij de salon). Geen actieve medewerker van deze salon
-- = false. Alleen voor de service role (en via client_may_book_staff /
-- waitlist_entries_allowed hieronder), nooit voor anon of authenticated.
create or replace function public.staff_has_client(p_owner uuid, p_staff uuid, p_email text, p_phone text)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with inp as (
    select nullif(lower(btrim(coalesce(p_email, ''))), '') as e,
           regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') as d
  ),
  k as (
    select
      nullif(lower(btrim(coalesce(p.email, ''))), '') as o1,
      nullif(lower(btrim(coalesce(p.salon_email, ''))), '') as o2,
      case when inp.e is not null
            and inp.e is distinct from nullif(lower(btrim(coalesce(p.email, ''))), '')
            and inp.e is distinct from nullif(lower(btrim(coalesce(p.salon_email, ''))), '')
           then inp.e end as e,
      case when length(inp.d) >= 7
            and not exists (
              select 1 from regexp_split_to_table(coalesce(p.salon_phone, '') || ';' || coalesce(p.whatsapp_number, ''), '[/,;]') s(x)
               where public.phone_digits_match(s.x, inp.d))
           then inp.d end as d
      from inp
      join public.profiles p on p.id = p_owner
      -- Alleen een actieve medewerker van deze salon.
      join public.staff_members sm on sm.id = p_staff and sm.owner_id = p_owner and sm.active is true
  )
  select coalesce((
    select
       -- Veto op het adres: de eigenaar haalde de persoon met dit adres weg
       -- uit Klanten. Geldt voor beide wegen hieronder.
       not exists (
         select 1 from public.manual_clients m
          where k.e is not null and m.owner_id = p_owner and m.hidden is true
            and lower(btrim(m.email)) = k.e)
       and (
         -- Weg 1: het e-mailadres.
         (k.e is not null and (
              exists (select 1 from public.appointments a
                       where a.owner_id = p_owner
                         and a.status is distinct from 'cancelled'
                         and lower(btrim(a.client_email)) = k.e
                         -- Afspraak van deze medewerker (ook een deel van een
                         -- gedeelde boeking).
                         and (a.staff_id = p_staff
                              or exists (select 1 from jsonb_each_text(case when jsonb_typeof(a.staff_assignments) = 'object' then a.staff_assignments else '{}'::jsonb end) v
                                          where v.value = p_staff::text)
                              or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(a.service_breakdown) = 'array' then a.service_breakdown else '[]'::jsonb end) sb(el)
                                          where sb.el ->> 'staff_id' = p_staff::text)))
           -- Kaart telt alleen voor een kaart-klant: nog geen (niet
           -- geannuleerde) afspraak bij de salon met dit adres. Een kaart
           -- ontstaat ook vanzelf als de eigenaar een klant bewerkt; anders
           -- werd de klant van een collega zo "eigen klant" van iedereen.
           or (exists (select 1 from public.manual_clients m
                        where m.owner_id = p_owner and m.hidden is not true
                          and lower(btrim(m.email)) = k.e)
               and not exists (select 1 from public.appointments a
                                where a.owner_id = p_owner
                                  and a.status is distinct from 'cancelled'
                                  and lower(btrim(a.client_email)) = k.e))))
         -- Weg 2: het nummer, alleen tegen rijen zonder bruikbaar e-mailadres,
         -- en niet als de eigenaar zo iemand (kaart zonder adres) weghaalde.
         or (k.d is not null
             and not exists (
               select 1 from public.manual_clients m, regexp_split_to_table(m.phone, '[/,;]') part(x)
                where m.owner_id = p_owner and m.hidden is true and m.phone is not null
                  and (coalesce(btrim(m.email), '') = ''
                            or btrim(m.email) !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
                            or lower(btrim(m.email)) = k.o1 or lower(btrim(m.email)) = k.o2)
                  and public.phone_digits_match(part.x, k.d))
             and (
                  exists (select 1 from public.appointments a, regexp_split_to_table(a.client_phone, '[/,;]') part(x)
                           where a.owner_id = p_owner
                             and a.status is distinct from 'cancelled'
                             and a.client_phone is not null
                             and (coalesce(btrim(a.client_email), '') = ''
                            or btrim(a.client_email) !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
                            or lower(btrim(a.client_email)) = k.o1 or lower(btrim(a.client_email)) = k.o2)
                             and public.phone_digits_match(part.x, k.d)
                             and (a.staff_id = p_staff
                                  or exists (select 1 from jsonb_each_text(case when jsonb_typeof(a.staff_assignments) = 'object' then a.staff_assignments else '{}'::jsonb end) v
                                              where v.value = p_staff::text)
                                  or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(a.service_breakdown) = 'array' then a.service_breakdown else '[]'::jsonb end) sb(el)
                                              where sb.el ->> 'staff_id' = p_staff::text)))
               -- Kaart alleen voor een kaart-klant (zie weg 1): geen afspraak
               -- bij de salon die de nummerweg zou vinden, bij wie dan ook.
               or (exists (select 1 from public.manual_clients m, regexp_split_to_table(m.phone, '[/,;]') part(x)
                           where m.owner_id = p_owner and m.hidden is not true
                             and m.phone is not null
                             and (coalesce(btrim(m.email), '') = ''
                            or btrim(m.email) !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
                            or lower(btrim(m.email)) = k.o1 or lower(btrim(m.email)) = k.o2)
                             and public.phone_digits_match(part.x, k.d))
                   and not exists (select 1 from public.appointments a, regexp_split_to_table(a.client_phone, '[/,;]') part(x)
                                    where a.owner_id = p_owner
                                      and a.status is distinct from 'cancelled'
                                      and a.client_phone is not null
                                      and (coalesce(btrim(a.client_email), '') = ''
                                           or btrim(a.client_email) !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
                                           or lower(btrim(a.client_email)) = k.o1 or lower(btrim(a.client_email)) = k.o2)
                                      and public.phone_digits_match(part.x, k.d)))))
       )
      from k
  ), false)
$$;
revoke all on function public.staff_has_client(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.staff_has_client(uuid, uuid, text, text) to service_role;

-- Mag deze klant bij deze medewerker boeken? Kijkt haar keuze op en roept de
-- juiste controle aan, zodat book-appointment en waitlist-notify per medewerker
-- één aanroep doen. Medewerker niet van deze salon of niet actief = false.
-- Alleen voor de service role (en via waitlist_entries_allowed).
create or replace function public.client_may_book_staff(p_owner uuid, p_staff uuid, p_email text, p_phone text)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce((
    select case sm.new_clients_mode
             when 'open' then true
             when 'salon' then public.salon_has_client(p_owner, p_email, p_phone)
             when 'own' then public.staff_has_client(p_owner, p_staff, p_email, p_phone)
             else false
           end
      from public.staff_members sm
     where sm.id = p_staff and sm.owner_id = p_owner and sm.active is true
  ), false)
$$;
revoke all on function public.client_may_book_staff(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.client_may_book_staff(uuid, uuid, text, text) to service_role;

-- waitlist_entries_allowed krijgt de medewerkers van de vrijgekomen afspraak
-- mee (p_staff, dezelfde lijst als de matcher in cancel-appointment,
-- prepay-watch, OwnerApp en StaffApp). Eerst de oude (uuid[])-versie weg, anders
-- staan er twee naast elkaar en weet PostgREST niet welke; aanroepen met alleen
-- p_ids blijven werken (p_staff default null).
-- Een rij mag de mail krijgen als de salonbrede stop uit staat of de klant
-- klant van de salon is, EN (alleen actieve medewerkers van die salon tellen,
-- vreemde id's vallen weg):
-- 1. de rij koos een medewerker: zij neemt deze klant aan
--    (client_may_book_staff; open = altijd);
-- 2. anders, p_staff (de medewerkers van de vrijgekomen afspraak) niet leeg:
--    minstens één van hen neemt deze klant aan;
-- 3. anders ("geen voorkeur" op een vrijgekomen afspraak zonder medewerker):
--    zoals book-appointment en waitlist-notify, per dienst van de rij
--    (service_ids; zonder diensten één groep met alle actieve medewerkers) de
--    medewerkers die hem doen (staff_services, geen lijst = alles). Een groep
--    met medewerkers waarvan niemand deze klant aanneemt, houdt de rij tegen.
--    Staat er in een groep iemand open, dan haalt die het altijd.
-- Verder alles als in 20261126121416: zelfde aanroepers, 1..500 id's, zelfde
-- volgorde, alleen rijen van de eigen salon.
drop function if exists public.waitlist_entries_allowed(uuid[]);
create or replace function public.waitlist_entries_allowed(p_ids uuid[], p_staff uuid[] default null)
returns uuid[]
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(array_agg(w.id order by w.created_at, w.id), '{}'::uuid[])
    from public.waitlist w
    join public.profiles p on p.id = w.owner_id
   where coalesce(cardinality(p_ids), 0) between 1 and 500
     and w.id = any(p_ids)
     and (   coalesce(auth.jwt() ->> 'role', '') = 'service_role'
          or w.owner_id = auth.uid()
          or exists (select 1 from public.staff_members sm
                      where sm.user_id = auth.uid() and sm.active is not false
                        and sm.owner_id = w.owner_id))
     and (   p.new_clients_paused is not true
          or public.salon_has_client(w.owner_id, w.client_email, w.client_phone))
     and (case
            -- 1. Gekozen (actieve) medewerker.
            when exists (select 1 from public.staff_members s
                          where s.owner_id = w.owner_id and s.active is true and s.id = w.staff_id)
              then public.client_may_book_staff(w.owner_id, w.staff_id, w.client_email, w.client_phone)
            -- 2. Medewerkers van de vrijgekomen afspraak.
            when exists (select 1 from public.staff_members s
                          where s.owner_id = w.owner_id and s.active is true
                            and s.id = any(coalesce(p_staff, '{}'::uuid[])))
              then exists (select 1 from public.staff_members s
                            where s.owner_id = w.owner_id and s.active is true
                              and s.id = any(coalesce(p_staff, '{}'::uuid[]))
                              and public.client_may_book_staff(w.owner_id, s.id, w.client_email, w.client_phone))
            -- 3. Per dienst van de rij: geen groep met medewerkers waarvan
            --    niemand deze klant aanneemt.
            else not exists (
              select 1
                from unnest(case when coalesce(cardinality(w.service_ids), 0) = 0
                                 then array[null::uuid] else w.service_ids end) d(sid)
               where exists (select 1 from public.staff_members s
                              where s.owner_id = w.owner_id and s.active is true
                                and (d.sid is null
                                     or not exists (select 1 from public.staff_services x where x.staff_id = s.id)
                                     or exists (select 1 from public.staff_services x
                                                 where x.staff_id = s.id and x.service_id = d.sid)))
                 and not exists (select 1 from public.staff_members s
                                  where s.owner_id = w.owner_id and s.active is true
                                    and (d.sid is null
                                         or not exists (select 1 from public.staff_services x where x.staff_id = s.id)
                                         or exists (select 1 from public.staff_services x
                                                     where x.staff_id = s.id and x.service_id = d.sid))
                                    and (s.new_clients_mode = 'open'
                                         or public.client_may_book_staff(w.owner_id, s.id, w.client_email, w.client_phone))))
          end)
$$;
revoke all on function public.waitlist_entries_allowed(uuid[], uuid[]) from public, anon;
grant execute on function public.waitlist_entries_allowed(uuid[], uuid[]) to authenticated, service_role;

-- De boekingspagina zet een regel bij een medewerker die niet open staat.
-- Kolom achteraan: create or replace view kan alleen aanvullen. Rest gelijk aan
-- 20261005154421_fix_all_a2_db_6_11.
create or replace view public.public_staff as
 SELECT id,
    owner_id,
    name,
    role,
    bio,
    avatar_url,
    working_hours,
    active,
    "position",
    user_id = owner_id AS is_owner,
    NULLIF(iban, ''::text) IS NOT NULL OR NULLIF(payment_link, ''::text) IS NOT NULL AS has_pay,
    new_clients_mode
   FROM staff_members;

-- De medewerkers-app moet weten of ze het zelf mag instellen (profiles leest
-- een medewerker niet). Kolom achteraan; rest gelijk aan 20261126121416.
create or replace view public.public_salons as
 SELECT id,
    slug,
    business_name,
    owner_name,
    city,
    country_code,
    address,
    accent_color,
    business_hours,
    account_type,
    page_font,
    slot_interval_minutes,
    show_owner_on_booking,
    booking_policy,
    booking_policy_en,
    salon_phone,
    salon_instagram,
    salon_email,
    whatsapp_number,
    phone_required,
    waitlist_enabled,
    break_minutes,
    logo_url,
    cover_image_url,
    cover_focal_y,
        CASE jsonb_typeof(day_overrides)
            WHEN 'object'::text THEN ( SELECT COALESCE(jsonb_object_agg(e.key,
                    CASE
                        WHEN jsonb_typeof(e.value) = 'object'::text THEN e.value - 'reason'::text - 'staff_name'::text
                        ELSE e.value
                    END), '{}'::jsonb) AS "coalesce"
               FROM jsonb_each(profiles.day_overrides) e(key, value))
            WHEN 'array'::text THEN ( SELECT COALESCE(jsonb_agg(
                    CASE
                        WHEN jsonb_typeof(e.value) = 'object'::text THEN e.value - 'reason'::text - 'staff_name'::text
                        ELSE e.value
                    END ORDER BY e.ord), '[]'::jsonb) AS "coalesce"
               FROM jsonb_array_elements(profiles.day_overrides) WITH ORDINALITY e(value, ord))
            ELSE day_overrides
        END AS day_overrides,
    min_advance_hours,
    max_advance_days,
    directory_visible,
    subscription_status,
    created_at,
        CASE
            WHEN COALESCE(is_demo, false) THEN NULL::text
            ELSE referral_code
        END AS referral_code,
    NULLIF(btrim(payment_link), ''::text) IS NOT NULL OR NULLIF(btrim(iban), ''::text) IS NOT NULL AS payment_configured,
    ( SELECT COALESCE(jsonb_agg(c.value), '[]'::jsonb) AS "coalesce"
           FROM jsonb_array_elements(COALESCE(profiles.discount_codes, '[]'::jsonb)) c(value)
          WHERE ((c.value ->> 'active'::text)::boolean) IS TRUE AND (c.value ->> 'source'::text) IS DISTINCT FROM 'birthday'::text) AS discount_codes,
    cover_zoom,
    cover_focal_x,
    ask_birthday_on_booking AND birthday_feature_enabled AS ask_birthday_on_booking,
    loyalty_enabled AND COALESCE(loyalty_scope, 'all'::text) = 'all'::text AS loyalty_enabled,
    loyalty_visits,
    loyalty_discount_pct,
    prepay_enabled AND (payment_link IS NOT NULL OR iban IS NOT NULL OR (EXISTS ( SELECT 1
           FROM staff_members s
          WHERE s.owner_id = profiles.id AND s.active IS TRUE AND (NULLIF(s.iban, ''::text) IS NOT NULL OR NULLIF(s.payment_link, ''::text) IS NOT NULL)))) AS prepay_enabled,
    booking_theme,
        CASE
            WHEN no_show_fee_enabled THEN no_show_fee_pct
            ELSE 0
        END AS no_show_fee_pct,
    cancel_deadline_hours,
    COALESCE(is_demo, false) AS is_demo,
    deactivated_at IS NOT NULL AS deactivated,
    booking_policy_es,
    timezone,
    new_clients_paused,
    staff_may_set_client_stop
   FROM profiles;

-- Zelfde afsluiting als 20260818121729_publieke_views_alleen_lezen: een view
-- over één tabel is schrijfbaar en draait als eigenaar, dus anon/authenticated
-- alleen lezen.
revoke insert, update, delete, truncate, references, trigger
  on public.public_staff from anon, authenticated;
grant select on public.public_staff to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger
  on public.public_salons from anon, authenticated;
grant select on public.public_salons to anon, authenticated;

-- Guard van 20261005155531_fix_all_b, met één regel erbij: new_clients_mode
-- mag een medewerker op haar eigen rij wijzigen, maar alleen als haar salon
-- staff_may_set_client_stop aan heeft. De guard draait als de medewerker en
-- profiles laat haar het salonprofiel niet lezen (RLS "Own profile"), dus de
-- vlag komt uit public_salons. De eigenaar merkt hier niets van. Verder
-- ongewijzigd.
create or replace function public.staff_members_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  -- Wat een medewerker op haar EIGEN rij mag wijzigen.
  v_staff_editable text[] := array[
    'working_hours', 'calendar_feed_token', 'address', 'kvk_number', 'btw_id',
    'iban', 'iban_holder', 'payment_link', 'invoice_prefix', 'next_invoice_number',
    'new_clients_mode'
  ];
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if v_uid is null or new.owner_id is distinct from v_uid then
      raise exception 'staff_members: je kunt alleen medewerkers aan je eigen salon toevoegen'
        using errcode = '42501';
    end if;
    -- Alleen jezelf (eigenaar op het eigen rooster); een ander koppelen gaat
    -- via de uitnodiging.
    if new.user_id is not null and new.user_id is distinct from v_uid then
      raise exception 'staff_members: een login koppelen gaat alleen via de uitnodiging'
        using errcode = '42501';
    end if;
    if new.user_id is not null
       and exists (select 1 from public.staff_members s where s.owner_id = v_uid and s.user_id = v_uid) then
      raise exception 'staff_members: je staat al op je eigen rooster'
        using errcode = '42501';
    end if;
    if new.invite_token_hash is not null or new.invite_expires_at is not null then
      raise exception 'staff_members: uitnodigingen maakt alleen Vellu aan'
        using errcode = '42501';
    end if;
    return new;
  end if;

  -- UPDATE
  if new.id is distinct from old.id
     or new.owner_id is distinct from old.owner_id
     or new.created_at is distinct from old.created_at then
    raise exception 'staff_members: id, owner_id en created_at kunnen niet worden gewijzigd'
      using errcode = '42501';
  end if;

  -- Koppelen gaat via claim_staff_invite() of create-staff-account; de
  -- browser mag alleen de eigenaar aan haar eigen rij koppelen.
  if new.user_id is distinct from old.user_id then
    if not (old.user_id is null
            and v_uid is not null
            and new.user_id = v_uid
            and old.owner_id = v_uid
            and not exists (select 1 from public.staff_members s
                             where s.owner_id = v_uid and s.user_id = v_uid and s.id <> old.id)) then
      raise exception 'staff_members: een login koppelen gaat alleen via de uitnodiging'
        using errcode = '42501';
    end if;
  end if;

  if new.invite_token_hash is distinct from old.invite_token_hash
     or new.invite_expires_at is distinct from old.invite_expires_at then
    raise exception 'staff_members: uitnodigingen maakt alleen Vellu aan'
      using errcode = '42501';
  end if;

  -- Een uitnodiging hoort bij één adres en een actief teamlid: verandert het
  -- e-mailadres of zet de eigenaar haar op inactief, dan vervalt de link (O7-07).
  if new.email is distinct from old.email or new.active is false then
    new.invite_token_hash := null;
    new.invite_expires_at := null;
  end if;

  -- De eigenaar (ook op haar eigen medewerker-rij, user_id = owner_id).
  if v_uid is not distinct from old.owner_id then
    return new;
  end if;

  -- Medewerker op haar eigen rij.
  -- Klantenstop per medewerker (26-11-2026): alleen als de salon het toestaat.
  if new.new_clients_mode is distinct from old.new_clients_mode
     and not coalesce((select ps.staff_may_set_client_stop from public.public_salons ps
                        where ps.id = old.owner_id), false) then
    raise exception 'staff_members: nieuwe klanten stelt in deze salon alleen de eigenaar in'
      using errcode = '42501';
  end if;
  new.next_invoice_number := old.next_invoice_number;
  if (to_jsonb(new) - v_staff_editable) is distinct from (to_jsonb(old) - v_staff_editable) then
    raise exception 'staff_members: naam, rol, e-mail, bio, foto, actief en volgorde wijzigt alleen de eigenaar'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.staff_members_guard() from public, anon, authenticated;
