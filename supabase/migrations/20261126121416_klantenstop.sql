-- Klantenstop (25-11-2026). Een salon die vol zit met vaste klanten zet in
-- Instellingen → Planning & boekingen de klantenstop aan. Dan kunnen alleen
-- bestaande klanten nog online boeken (book-appointment) of zich op de
-- wachtlijst zetten (waitlist-notify), en de "er is een plek vrij"-mail slaat
-- wie geen klant is over. De salon zelf plant in de agenda nog steeds iedereen
-- in; die weg loopt niet via deze functions.
--
-- Bestaande klant = wat de eigenaar onder Klanten ziet:
-- - een afspraak bij DEZE salon (niet geannuleerd) of een eigen klantkaart
--   (manual_clients, zelf toegevoegd of geïmporteerd) met hetzelfde
--   e-mailadres;
-- - of, voor wie de salon GEEN e-mailadres heeft (afspraak of kaart zonder
--   e-mail, typisch iemand die via WhatsApp boekt), hetzelfde telefoonnummer.
--   "Geen e-mailadres" = leeg, iets wat geen adres is ("-", "geen", "x"), of
--   het eigen adres van de salon (eigenaren vullen dat in bij WhatsApp-klanten
--   omdat het veld verplicht lijkt; gemeten 26-11: 5 klanten).
--   Staat er bij die afspraak of kaart wél een e-mailadres, dan moet de klant
--   dat adres gebruiken. Anders kon iedereen met zijn eigen adres plus het
--   nummer van een klant binnenkomen, en uitproberen welke nummers klant zijn
--   zonder dat die klant er ooit iets van merkt.
-- Telt NIET:
-- - wachtlijstrijen (anders wordt iedereen klant door zich aan te melden);
-- - geannuleerde afspraken (de eigenaar annuleert "sorry, we zitten vol";
--   vervallen vooruitbetaal-reserveringen worden ook 'cancelled');
-- - rijen in public.clients zonder afspraak of kaart: onzichtbaar voor de
--   eigenaar, dus ook geen klant;
-- - het eigen e-mailadres en nummer van de salon (staan op de boekingspagina;
--   eigenaren zetten ze zelf op afspraken en testboekingen);
-- - wie de eigenaar uit Klanten haalde (verborgen kaart, manual_clients.hidden):
--   die kaart werkt als veto, ook als er nog afspraken van die persoon staan.

alter table public.profiles
  add column if not exists new_clients_paused boolean not null default false;
comment on column public.profiles.new_clients_paused is
  'Klantenstop (sinds 25-11-2026): true = online boeken, de wachtlijst en de plek-vrij-mail alleen voor bestaande klanten van deze salon (salon_has_client). De salon zelf plant iedereen in.';

-- Telefoonnummers staan op allerlei manieren opgeslagen: "06 1234 5678" naast
-- "+31 6 12345678", "717 1234" naast "+599 717 1234". Daarom alleen de cijfers,
-- en daarvan de laatste n, met n = de kortste van de twee, hoogstens 9. Minder
-- dan 7 cijfers telt nooit (rommel als "0" of "-"). Gemeten op de echte data
-- (25-11): vindt 79 van de 113 paren waarin dezelfde klant met twee schrijfwijzen
-- staat; de rest zijn echt verschillende nummers.
create or replace function public.phone_digits_match(a text, b text)
returns boolean
language sql
immutable
parallel safe
set search_path to 'pg_catalog', 'pg_temp'
as $$
  select case when a is null or b is null then false else (
    select least(9, length(x), length(y)) >= 7
       and right(x, least(9, length(x), length(y))) = right(y, least(9, length(x), length(y)))
      from (select regexp_replace(a, '\D', '', 'g') as x, regexp_replace(b, '\D', '', 'g') as y) d
  ) end
$$;
revoke all on function public.phone_digits_match(text, text) from public, anon, authenticated;
grant execute on function public.phone_digits_match(text, text) to service_role;

-- Is dit e-mailadres of nummer al klant van deze salon (regels bovenaan)?
-- Alleen voor de server (book-appointment en waitlist-notify met de service
-- role) en via waitlist_entries_allowed hieronder. NOOIT rechtstreeks aan anon
-- of authenticated geven: dan is het een anonieme ledenlijst-opzoeking,
-- precies het lek dat in april is weggehaald. Geeft alleen ja/nee terug, nooit
-- een rij. Een veld met twee nummers ("7171234/7861234") telt per nummer.
create or replace function public.salon_has_client(p_owner uuid, p_email text, p_phone text)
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
      from inp join public.profiles p on p.id = p_owner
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
                         and lower(btrim(a.client_email)) = k.e)
           or exists (select 1 from public.manual_clients m
                       where m.owner_id = p_owner and m.hidden is not true
                         and lower(btrim(m.email)) = k.e)))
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
                             and public.phone_digits_match(part.x, k.d))
               or exists (select 1 from public.manual_clients m, regexp_split_to_table(m.phone, '[/,;]') part(x)
                           where m.owner_id = p_owner and m.hidden is not true
                             and m.phone is not null
                             and (coalesce(btrim(m.email), '') = ''
                            or btrim(m.email) !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
                            or lower(btrim(m.email)) = k.o1 or lower(btrim(m.email)) = k.o2)
                             and public.phone_digits_match(part.x, k.d))))
       )
      from k
  ), false)
$$;
revoke all on function public.salon_has_client(uuid, text, text) from public, anon, authenticated;
grant execute on function public.salon_has_client(uuid, text, text) to service_role;

-- Welke van deze wachtlijstrijen mogen de "er is een plek vrij"-mail krijgen?
-- Staat de klantenstop uit: allemaal. Staat hij aan: alleen wie klant is
-- (salon_has_client). Zo krijgt bij een annulering de eerste KLANT op de lijst
-- de mail, niet iemand die zich vóór de stop aanmeldde en daarna toch geweigerd
-- wordt. Die rij blijft gewoon 'waiting' (gaat de stop weer uit, dan telt ze
-- weer mee). Voor de eigenaar en haar actieve teamleden (OwnerApp en StaffApp
-- bij annuleren in de agenda) en de service role (cancel-appointment,
-- prepay-watch). Alleen rijen van de eigen salon komen terug; de eigenaar ziet
-- haar wachtlijst en klanten toch al.
create or replace function public.waitlist_entries_allowed(p_ids uuid[])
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
$$;
revoke all on function public.waitlist_entries_allowed(uuid[]) from public, anon;
grant execute on function public.waitlist_entries_allowed(uuid[]) to authenticated, service_role;

-- De boekingspagina moet weten dat de stop aan staat (melding vooraf). Kolom
-- achteraan: create or replace view kan alleen aanvullen.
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
    new_clients_paused
   FROM profiles;

-- Zelfde afsluiting als 20260818121729_publieke_views_alleen_lezen: een view
-- over één tabel is schrijfbaar en draait als eigenaar, dus anon/authenticated
-- alleen lezen.
revoke insert, update, delete, truncate, references, trigger
  on public.public_salons from anon, authenticated;
grant select on public.public_salons to anon, authenticated;
