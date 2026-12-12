-- Stempelkaart voor de klant (12-12-2026, verzoek Get Niq'd Up).
--
-- 1. Een eigen pagina per klant per salon: www.vellu.cc/card/<token>. Een vaste
--    link (loyalty_card_tokens), zodat elke mail en de deelknop in de salon-app
--    dezelfde kaart openen. De pagina leest alles via loyalty_card_info (anon);
--    de tabel zelf is voor niemand leesbaar.
-- 2. Stempels met de hand (loyalty_stamp_adjustments): een papieren kaart
--    overnemen ("start", bijv. 3 van 5) en +1 / -1. Ze tellen mee zoals
--    bezoeken: vanaf de ingangsdatum, per kaart (salon of per teamlid). Maakt
--    een stempel met de hand de kaart vol, dan komt de code meteen, net als na
--    een afgerond bezoek.
-- 3. profiles.loyalty_show_code: toont de kaartpagina een open code, of alleen
--    dat er korting klaarstaat. De salon kiest (standaard: tonen).
--
-- De telregel staat op een plek in de database (loyalty_card_counts) en wordt
-- gebruikt door de trigger, de stempels met de hand en de kaartpagina.
-- Spiegels die gelijk moeten blijven: OwnerApp (klantkaart, stampState) en
-- send-followups (loyaltyStampCards, stempelblok in de reviewmail).

alter table public.profiles add column if not exists loyalty_show_code boolean not null default true;
-- Code ontstaan met stempels met de hand erbij: de codemail zegt dan niet
-- "je 10e bezoek" (loyalty-notify), want zoveel bezoeken waren het niet.
alter table public.birthday_discount_codes add column if not exists stamps_manual integer;

create table public.loyalty_stamp_adjustments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  client_email text not null check (client_email <> '' and client_email = lower(btrim(client_email))),
  staff_id uuid references public.staff_members(id) on delete cascade,
  kind text not null check (kind in ('start', 'manual')),
  delta integer not null,
  -- Datum op de klok van de salon: telt mee als created_on >= ingangsdatum
  -- (de ingangsdatum is ook een salondatum).
  created_on date not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  constraint loyalty_stamp_adjustments_delta check (
    (kind = 'manual' and delta in (-1, 1)) or (kind = 'start' and delta between 1 and 1000))
);
-- Een papieren kaart per kaart (salon of teamlid); opnieuw zetten vervangt hem.
create unique index loyalty_stamp_adjustments_one_start
  on public.loyalty_stamp_adjustments (owner_id, client_email, coalesce(staff_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where kind = 'start';
create index loyalty_stamp_adjustments_card on public.loyalty_stamp_adjustments (owner_id, client_email, staff_id);
alter table public.loyalty_stamp_adjustments enable row level security;
create policy "owner reads own stamp adjustments" on public.loyalty_stamp_adjustments
  for select to authenticated using (owner_id = (select auth.uid()));
revoke all on table public.loyalty_stamp_adjustments from anon, authenticated;
grant select on table public.loyalty_stamp_adjustments to authenticated;

-- Een link per adres (loyalty_card_token_for geeft de oudste en maakt een
-- nieuwe onder een slot). Geen unique: dat slot is de bewaking. Na een
-- adreswijziging of samenvoegen gaan de links van het oude adres weg (zie
-- loyalty_move_client).
create table public.loyalty_card_tokens (
  token text primary key check (token ~ '^[0-9a-f]{64}$'),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  client_email text not null check (client_email <> '' and client_email = lower(btrim(client_email))),
  created_at timestamptz not null default now()
);
create index loyalty_card_tokens_client on public.loyalty_card_tokens (owner_id, client_email, created_at);
alter table public.loyalty_card_tokens enable row level security;
revoke all on table public.loyalty_card_tokens from anon, authenticated;

-- Tijdzone van de salon (zelfde regel als tzFor in de app en de
-- edge-functies: een eigen zone telt alleen in de VS, anders het land, anders
-- Amsterdam).
create or replace function public.loyalty_salon_tz(p_owner uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select case
       when p.country_code = 'US' and p.timezone in ('America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix',
                                                    'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu') then p.timezone
       when p.country_code = 'NL' then 'Europe/Amsterdam'
       when p.country_code = 'BE' then 'Europe/Brussels'
       when p.country_code = 'GB' then 'Europe/London'
       when p.country_code in ('AW', 'CW', 'BQ', 'SX') then 'America/Curacao'
       when p.country_code = 'US' then 'America/New_York'
     end from public.profiles p where p.id = p_owner),
    'Europe/Amsterdam')
$$;

-- Vandaag op de klok van de salon.
create or replace function public.loyalty_salon_today(p_owner uuid)
returns date
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select (now() at time zone public.loyalty_salon_tz(p_owner))::date
$$;

-- Slot per klant (adres) van een salon: stempels met de hand, verhuizen en
-- opruimen van dezelfde klant wachten op elkaar. Volgorde overal: eerst dit
-- slot, dan pas het slot van een kaart (loyalty-card:...).
create or replace function public.loyalty_lock_client(p_owner uuid, p_email text)
returns void
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select pg_advisory_xact_lock(hashtextextended('loyalty-client:' || p_owner::text || ':' || coalesce(p_email, ''), 0))
$$;

-- Is dit adres een klant van deze salon (afspraak of klantrij)? Stempels en
-- een kaartlink alleen voor echte klanten.
create or replace function public.loyalty_is_client(p_owner uuid, p_email text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.appointments a where a.owner_id = p_owner and lower(btrim(coalesce(a.client_email, ''))) = p_email)
      or exists (select 1 from public.manual_clients m where m.owner_id = p_owner and lower(btrim(coalesce(m.email, ''))) = p_email)
$$;

-- Doet deze klant mee? Stempelkaart aan, regels compleet, salon niet
-- gedeactiveerd, een adres dat loyalty-notify kan mailen, bij "alleen gekozen
-- klanten" het vinkje op de klantkaart, en per teamlid minstens een actief
-- teamlid dat voor deze klant niet is uitgezet. p_email is al de sleutel
-- (lower + btrim).
create or replace function public.loyalty_participates(p_owner uuid, p_email text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(p_email, '') ~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$'
     and exists (
       select 1 from public.profiles p
        where p.id = p_owner
          and p.deactivated_at is null
          and coalesce(p.loyalty_enabled, false)
          and coalesce(p.loyalty_visits, 0) >= 1
          and coalesce(p.loyalty_discount_pct, 0) >= 1
          and (coalesce(p.loyalty_scope, 'all') <> 'selected' or exists (
                select 1 from public.manual_clients m
                 where m.owner_id = p.id and lower(btrim(coalesce(m.email, ''))) = p_email
                   and coalesce(m.loyalty_opt_in, false)))
          and (not coalesce(p.loyalty_per_staff, false) or exists (
                select 1 from public.staff_members s
                 where s.owner_id = p.id and coalesce(s.active, true)
                   and not exists (
                     select 1 from public.manual_clients m
                      where m.owner_id = p.id and lower(btrim(coalesce(m.email, ''))) = p_email
                        and s.id = any(coalesce(m.loyalty_staff_off, '{}'::uuid[]))))))
$$;

-- Ingangsdatum: die van de klant (laatste bij dubbele klantrijen), anders die
-- van de salon, anders geen grens.
create or replace function public.loyalty_since_of(p_owner uuid, p_email text)
returns date
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select max(m.loyalty_since) from public.manual_clients m
      where m.owner_id = p_owner and lower(btrim(coalesce(m.email, ''))) = p_email),
    (select p.loyalty_since from public.profiles p where p.id = p_owner))
$$;

-- De telregel van een kaart (p_staff null = de salonkaart): afgeronde
-- bezoeken (geen kassaverkoop) + stempels met de hand, en uitgegeven codes
-- (ook gebruikte en verlopen), alles vanaf de ingangsdatum. Alle drie op de
-- datum van de salon: afspraakdatum, created_on, en de dag van uitgifte op de
-- klok van de salon (niet in UTC, anders viel een code rond middernacht aan
-- de andere kant van de ingangsdatum dan de stempels die hem gaven).
create or replace function public.loyalty_card_counts(p_owner uuid, p_email text, p_staff uuid, p_since date,
  out visits integer, out adjust integer, out issued integer)
language sql
security definer
set search_path = public, pg_temp
as $$
  select
    (select count(*)::integer from public.appointments a
      where a.owner_id = p_owner and lower(btrim(a.client_email)) = p_email
        and a.status = 'completed' and coalesce(a.is_sale, false) = false
        and (p_since is null or a.date >= p_since)
        and (p_staff is null or a.staff_id = p_staff or exists (
              select 1 from jsonb_array_elements(coalesce(a.service_breakdown, '[]'::jsonb)) q where q->>'staff_id' = p_staff::text))),
    (select coalesce(sum(d.delta), 0)::integer from public.loyalty_stamp_adjustments d
      where d.owner_id = p_owner and d.client_email = p_email and d.staff_id is not distinct from p_staff
        and (p_since is null or d.created_on >= p_since)),
    (select count(*)::integer from public.birthday_discount_codes b
      where b.owner_id = p_owner and b.client_email = p_email and b.kind = 'loyalty'
        and b.staff_id is not distinct from p_staff
        and (p_since is null or (b.created_at at time zone public.loyalty_salon_tz(p_owner))::date >= p_since))
$$;

-- Geeft de code die deze kaart nog tegoed heeft (hooguit een per aanroep,
-- zoals de trigger altijd deed). Onder een slot per kaart: twee afrondingen,
-- of een afronding en een stempel met de hand tegelijk, geven nooit twee
-- codes. Wacht hooguit 3 seconden op dat slot. De aanroeper heeft al
-- gecontroleerd of de klant meedoet. Geeft het id van de nieuwe code, of null.
create or replace function public.loyalty_issue_owed(p_owner uuid, p_email text, p_staff uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
set lock_timeout = '3s'
as $$
declare
  v_prof   record;
  v_since  date;
  v_cnt    record;
  v_total  integer;
  v_prefix text;
  v_code   text;
  v_suffix text;
  v_id     uuid;
  i        integer;
begin
  select p.loyalty_enabled, p.loyalty_visits, p.loyalty_discount_pct, p.loyalty_code_days, p.loyalty_code_prefix
    into v_prof from public.profiles p where p.id = p_owner;
  if not found or not coalesce(v_prof.loyalty_enabled, false)
     or coalesce(v_prof.loyalty_visits, 0) < 1 or coalesce(v_prof.loyalty_discount_pct, 0) < 1 then
    return null;
  end if;
  -- Een kaart van een teamlid dat niet (meer) bij deze salon hoort: niets.
  if p_staff is not null and not exists (select 1 from public.staff_members s where s.id = p_staff and s.owner_id = p_owner) then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('loyalty-card:' || p_owner::text || ':' || p_email || ':' || coalesce(p_staff::text, 'salon'), 0));
  v_since := public.loyalty_since_of(p_owner, p_email);
  select * into v_cnt from public.loyalty_card_counts(p_owner, p_email, p_staff, v_since);
  v_total := greatest(v_cnt.visits + v_cnt.adjust, 0);
  if (v_total / v_prof.loyalty_visits) <= v_cnt.issued then return null; end if;
  v_prefix := coalesce(nullif(left(regexp_replace(upper(coalesce(v_prof.loyalty_code_prefix, '')), '[^A-Z0-9]', '', 'g'), 8), ''), 'STEMPEL');
  for i in 1..8 loop
    v_suffix := '';
    while length(v_suffix) < 5 loop
      v_suffix := v_suffix || substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1);
    end loop;
    v_code := v_prefix || '-' || v_prof.loyalty_discount_pct || '-' || v_suffix;
    begin
      insert into public.birthday_discount_codes (owner_id, code, client_email, discount_pct, expires_on, kind, reward_no, visits_at, staff_id, stamps_manual)
      values (p_owner, v_code, p_email, v_prof.loyalty_discount_pct,
              current_date + greatest(7, coalesce(v_prof.loyalty_code_days, 90)), 'loyalty', v_cnt.issued + 1, v_total, p_staff,
              nullif(v_cnt.adjust, 0))
      returning id into v_id;
      return v_id;
    exception when unique_violation then
      null; -- naam bezet: nieuwe staart
    end;
  end loop;
  return null;
end $$;

-- De trigger: zelfde poortjes als voorheen (alleen de stap naar Voltooid,
-- geen kassaverkoop, echt adres, stempelkaart aan, bij "gekozen klanten" het
-- vinkje, per teamlid de stylisten van deze afspraak min de uitgezette). Het
-- tellen en de code zelf doet loyalty_issue_owed, nu met de stempels met de
-- hand erbij. Een fout in de stempelkaart mag het afronden van een afspraak
-- nooit tegenhouden (bijv. een verwijderd teamlid in de breakdown gaf een
-- foreign-key-fout): dan een waarschuwing in de log, de afspraak gaat door en
-- de code komt bij de volgende afronding of stempel.
create or replace function public.tg_appointments_loyalty_stamp()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_prof      record;
  v_email     text;
  v_staff     uuid;
  v_staff_ids uuid[];
  v_off       uuid[];
begin
  if new.status <> 'completed' or old.status is not distinct from 'completed' then return new; end if;
  if coalesce(new.is_sale, false) then return new; end if;
  v_email := lower(btrim(coalesce(new.client_email, '')));
  if v_email = '' then return new; end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then return new; end if;
  select p.loyalty_enabled, p.loyalty_visits, p.loyalty_discount_pct, p.loyalty_per_staff, p.loyalty_scope
    into v_prof from public.profiles p where p.id = new.owner_id;
  if not found or not coalesce(v_prof.loyalty_enabled, false)
     or coalesce(v_prof.loyalty_visits, 0) < 1 or coalesce(v_prof.loyalty_discount_pct, 0) < 1 then
    return new;
  end if;
  -- Alleen gekozen klanten: zonder vinkje op de klantkaart geen stempel.
  if coalesce(v_prof.loyalty_scope, 'all') = 'selected' and not exists (
       select 1 from public.manual_clients m
        where m.owner_id = new.owner_id and lower(btrim(coalesce(m.email, ''))) = v_email
          and coalesce(m.loyalty_opt_in, false)) then
    return new;
  end if;

  if coalesce(v_prof.loyalty_per_staff, false) then
    -- Elke stylist die in deze afspraak een deel deed krijgt een stempel op
    -- haar eigen kaart; zonder breakdown telt de primaire stylist.
    select coalesce(array_agg(distinct (p->>'staff_id')::uuid), '{}'::uuid[]) into v_staff_ids
      from jsonb_array_elements(coalesce(new.service_breakdown, '[]'::jsonb)) p
     where coalesce(p->>'staff_id', '') ~ '^[0-9a-fA-F-]{36}$';
    if coalesce(array_length(v_staff_ids, 1), 0) = 0 and new.staff_id is not null then v_staff_ids := array[new.staff_id]; end if;
    -- Per teamlid uitgezet op de klantkaart: die stylist(en) overslaan.
    select coalesce(array_agg(distinct x), '{}'::uuid[]) into v_off
      from public.manual_clients m, unnest(coalesce(m.loyalty_staff_off, '{}'::uuid[])) x
     where m.owner_id = new.owner_id and lower(btrim(coalesce(m.email, ''))) = v_email;
    if coalesce(array_length(v_off, 1), 0) > 0 then
      select coalesce(array_agg(y), '{}'::uuid[]) into v_staff_ids
        from unnest(v_staff_ids) y where not (y = any(v_off));
    end if;
    if coalesce(array_length(v_staff_ids, 1), 0) = 0 then return new; end if;
  else
    v_staff_ids := array[null::uuid];
  end if;

  foreach v_staff in array v_staff_ids loop
    begin
      perform public.loyalty_issue_owed(new.owner_id, v_email, v_staff);
    exception when others then
      raise warning 'loyalty stamp skipped for appointment %: %', new.id, sqlerrm;
    end;
  end loop;
  return new;
end $function$;

-- Alle kaarten van een klant, met dezelfde standregel als de klantkaart in de
-- app (stampState): vol zonder code = de code komt bij het volgende afgeronde
-- bezoek; precies vol met een open code = "code". Open codes (nog niet
-- gebruikt, niet verlopen op de salondatum) staan apart in "codes", los van
-- de stand: een code blijft zichtbaar ook als de klant intussen weer kwam.
-- Per teamlid: actieve, niet uitgezette teamleden waar iets op staat; staat
-- er nergens iets, dan al die teamleden met een lege kaart. Een uitgezet of
-- niet-actief teamlid met een open code komt erbij met collecting = false
-- (alleen de code). p_reveal = de code zelf meegeven.
create or replace function public.loyalty_cards(p_owner uuid, p_email text, p_reveal boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_prof  record;
  v_since date;
  v_today date;
  v_off   uuid[];
  v_out   jsonb := '[]'::jsonb;
  v_empty jsonb := '[]'::jsonb;
  v_card  record;
  v_cnt   record;
  v_codes jsonb;
  v_need  integer;
  v_total integer;
  v_left  integer;
  v_fill  integer;
  v_state text;
  v_just  boolean;
  v_obj   jsonb;
begin
  if not public.loyalty_participates(p_owner, p_email) then return v_out; end if;
  select p.loyalty_visits, p.loyalty_per_staff into v_prof from public.profiles p where p.id = p_owner;
  v_need := v_prof.loyalty_visits;
  v_since := public.loyalty_since_of(p_owner, p_email);
  v_today := public.loyalty_salon_today(p_owner);
  select coalesce(array_agg(distinct x), '{}'::uuid[]) into v_off
    from public.manual_clients m, unnest(coalesce(m.loyalty_staff_off, '{}'::uuid[])) x
   where m.owner_id = p_owner and lower(btrim(coalesce(m.email, ''))) = p_email;
  for v_card in
    select null::uuid as staff_id, null::text as staff_name, true as collecting, 0 as pos
     where not coalesce(v_prof.loyalty_per_staff, false)
    union all
    select s.id, s.name, coalesce(s.active, true) and not (s.id = any(v_off)), coalesce(s.position, 0)
      from public.staff_members s
     where coalesce(v_prof.loyalty_per_staff, false) and s.owner_id = p_owner
    order by 4, 2
  loop
    select coalesce(jsonb_agg(jsonb_build_object(
             'code', case when p_reveal then b.code end,
             'pct', b.discount_pct,
             'expires_on', b.expires_on) order by b.expires_on desc, b.created_at desc), '[]'::jsonb)
      into v_codes
      from public.birthday_discount_codes b
     where b.owner_id = p_owner and b.client_email = p_email and b.kind = 'loyalty'
       and b.staff_id is not distinct from v_card.staff_id
       and b.used_at is null and b.expires_on >= v_today;
    if not v_card.collecting then
      if jsonb_array_length(v_codes) > 0 then
        v_out := v_out || jsonb_build_array(jsonb_build_object('staff_id', v_card.staff_id, 'staff_name', v_card.staff_name,
          'collecting', false, 'state', 'off', 'codes', v_codes));
      end if;
      continue;
    end if;
    select * into v_cnt from public.loyalty_card_counts(p_owner, p_email, v_card.staff_id, v_since);
    v_total := greatest(v_cnt.visits + v_cnt.adjust, 0);
    if (v_total / v_need) > v_cnt.issued then
      v_state := 'full'; v_fill := v_need; v_left := 0;
    else
      v_left := greatest(1, (v_cnt.issued + 1) * v_need - v_total);
      v_just := jsonb_array_length(v_codes) > 0 and v_total > 0 and v_total % v_need = 0;
      v_fill := case when v_just then v_need else greatest(0, v_need - v_left) end;
      v_state := case when v_just then 'code' else 'progress' end;
    end if;
    v_obj := jsonb_build_object(
      'staff_id', v_card.staff_id, 'staff_name', v_card.staff_name, 'collecting', true,
      'total', v_total, 'issued', v_cnt.issued, 'filled', v_fill, 'left', v_left, 'state', v_state, 'codes', v_codes);
    if v_card.staff_id is null or v_total > 0 or jsonb_array_length(v_codes) > 0 then
      v_out := v_out || jsonb_build_array(v_obj);
    else
      v_empty := v_empty || jsonb_build_array(v_obj);
    end if;
  end loop;
  -- Per teamlid nog niets gespaard: de lege kaarten van wie ze kan sparen.
  if not exists (select 1 from jsonb_array_elements(v_out) e where (e->>'collecting')::boolean) then
    v_out := v_empty || v_out;
  end if;
  return v_out;
end $$;

-- De kaartpagina (anon): alleen met een geldig token. Geen naam, e-mailadres
-- of telefoonnummer van de klant in het antwoord. Salon gedeactiveerd of weg
-- = "invalid" zonder salongegevens; stempelkaart uit of klant doet niet meer
-- mee = "off" met de salon (voor de knop naar de boekingspagina).
create or replace function public.loyalty_card_info(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_tok   record;
  v_prof  record;
  v_salon jsonb;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status', 'invalid'); end if;
  select t.owner_id, t.client_email into v_tok from public.loyalty_card_tokens t where t.token = p_token;
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  select p.slug, p.business_name, p.accent_color, p.booking_theme, p.logo_url, p.page_font, p.country_code,
         p.deactivated_at, p.loyalty_visits, p.loyalty_discount_pct, p.loyalty_per_staff, p.loyalty_show_code
    into v_prof from public.profiles p where p.id = v_tok.owner_id;
  if not found or v_prof.deactivated_at is not null then return jsonb_build_object('status', 'invalid'); end if;
  v_salon := jsonb_build_object('slug', v_prof.slug, 'name', v_prof.business_name, 'accent_color', v_prof.accent_color,
    'booking_theme', v_prof.booking_theme, 'logo_url', v_prof.logo_url, 'page_font', v_prof.page_font,
    'country_code', v_prof.country_code);
  -- Ook "off" als het adres geen klant meer is (adres leeggemaakt, klant
  -- verwijderd): de link toont dan geen stand meer. Komt hetzelfde adres
  -- terug, dan werkt de link weer (zelfde klant, zelfde stempels).
  if not public.loyalty_participates(v_tok.owner_id, v_tok.client_email)
     or not public.loyalty_is_client(v_tok.owner_id, v_tok.client_email) then
    return jsonb_build_object('status', 'off', 'salon', v_salon);
  end if;
  return jsonb_build_object('status', 'ok', 'salon', v_salon,
    'need', v_prof.loyalty_visits, 'pct', v_prof.loyalty_discount_pct,
    'per_staff', coalesce(v_prof.loyalty_per_staff, false),
    'show_code', coalesce(v_prof.loyalty_show_code, true),
    'cards', public.loyalty_cards(v_tok.owner_id, v_tok.client_email, coalesce(v_prof.loyalty_show_code, true)));
end $$;

-- Vaste link voor een klant: de oudste bestaande, anders een nieuwe (onder het
-- klantslot, zodat twee mails tegelijk niet twee links maken). Alleen voor een
-- klant die meedoet (anders null). Intern: loyalty_card_link en de
-- mailfuncties (service_role).
create or replace function public.loyalty_card_token_for(p_owner uuid, p_email text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_tok   text;
begin
  if p_owner is null or v_email = '' then return null; end if;
  -- Onder het klantslot: een verhuizing tegelijk (die de links van het oude
  -- adres weghaalt) en twee mails tegelijk (die anders twee links maakten)
  -- wachten op elkaar.
  perform public.loyalty_lock_client(p_owner, v_email);
  if not public.loyalty_participates(p_owner, v_email) or not public.loyalty_is_client(p_owner, v_email) then
    return null;
  end if;
  select t.token into v_tok from public.loyalty_card_tokens t
   where t.owner_id = p_owner and t.client_email = v_email order by t.created_at, t.token limit 1;
  if found then return v_tok; end if;
  v_tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.loyalty_card_tokens (token, owner_id, client_email) values (v_tok, p_owner, v_email);
  return v_tok;
end $$;

-- Deelknop in de salon-app: de link van deze klant (alleen de eigenaar).
create or replace function public.loyalty_card_link(p_email text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid := (select auth.uid());
  v_tok   text;
begin
  if v_owner is null or not exists (select 1 from public.profiles p where p.id = v_owner) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_tok := public.loyalty_card_token_for(v_owner, p_email);
  if v_tok is null then raise exception 'not_participating' using errcode = 'P0001'; end if;
  return v_tok;
end $$;

-- Stempels met de hand (alleen de eigenaar, alleen voor een klant van de salon).
--   p_kind 'manual', p_value 1 of -1: een stempel erbij of eraf. Eraf kan alleen
--     als er op de huidige kaart een stempel staat (een uitgegeven code wordt
--     nooit teruggedraaid): nothing_to_remove.
--   p_kind 'start', p_value 0..aantal nodig: papieren kaart overnemen (0 = weg).
--     Lager zetten kan niet onder wat al een code opleverde: stamps_used.
-- Per teamlid: p_staff_id = het teamlid (actief, niet uitgezet); anders null.
-- Komt de kaart hierdoor vol, dan komt de code meteen; een stempel eraf maakt
-- nooit een code. Antwoord: {"code_id": uuid of null}.
create or replace function public.loyalty_adjust(p_email text, p_staff_id uuid, p_kind text, p_value integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid := (select auth.uid());
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_prof  record;
  v_since date;
  v_cnt   record;
  v_old   integer;
  v_id    uuid;
  v_up    boolean := false;
begin
  if v_owner is null or not exists (select 1 from public.profiles p where p.id = v_owner) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- Eerst het slot van deze klant (verhuizen en opruimen wachten hierop, en
  -- andersom), dan pas kijken of het adres nog een klant is.
  perform public.loyalty_lock_client(v_owner, v_email);
  if not public.loyalty_participates(v_owner, v_email) or not public.loyalty_is_client(v_owner, v_email) then
    raise exception 'not_participating' using errcode = 'P0001';
  end if;
  select p.loyalty_visits, p.loyalty_per_staff into v_prof from public.profiles p where p.id = v_owner;
  if coalesce(v_prof.loyalty_per_staff, false) then
    if p_staff_id is null
       or not exists (select 1 from public.staff_members s where s.id = p_staff_id and s.owner_id = v_owner and coalesce(s.active, true))
       or exists (select 1 from public.manual_clients m
                   where m.owner_id = v_owner and lower(btrim(coalesce(m.email, ''))) = v_email
                     and p_staff_id = any(coalesce(m.loyalty_staff_off, '{}'::uuid[]))) then
      raise exception 'bad_staff' using errcode = 'P0001';
    end if;
  elsif p_staff_id is not null then
    raise exception 'bad_staff' using errcode = 'P0001';
  end if;
  -- Null telt als fout (anders liet de drievoudige logica van SQL een lege
  -- waarde door en verdween de papieren kaart zonder controle).
  if p_kind is null or p_value is null or v_prof.loyalty_visits is null
     or not ((p_kind = 'manual' and p_value in (1, -1)) or (p_kind = 'start' and p_value between 0 and v_prof.loyalty_visits)) then
    raise exception 'bad_value' using errcode = 'P0001';
  end if;
  -- Dan het slot van deze kaart, dan pas tellen en controleren.
  perform pg_advisory_xact_lock(hashtextextended('loyalty-card:' || v_owner::text || ':' || v_email || ':' || coalesce(p_staff_id::text, 'salon'), 0));
  v_since := public.loyalty_since_of(v_owner, v_email);
  select * into v_cnt from public.loyalty_card_counts(v_owner, v_email, p_staff_id, v_since);
  if p_kind = 'manual' then
    if p_value = -1 and greatest(v_cnt.visits + v_cnt.adjust, 0) - v_cnt.issued * v_prof.loyalty_visits <= 0 then
      raise exception 'nothing_to_remove' using errcode = 'P0001';
    end if;
    insert into public.loyalty_stamp_adjustments (owner_id, client_email, staff_id, kind, delta, created_on, created_by)
    values (v_owner, v_email, p_staff_id, 'manual', p_value, public.loyalty_salon_today(v_owner), v_owner);
    v_up := p_value = 1;
  else
    select coalesce(sum(d.delta), 0) into v_old from public.loyalty_stamp_adjustments d
     where d.owner_id = v_owner and d.client_email = v_email and d.staff_id is not distinct from p_staff_id
       and d.kind = 'start' and (v_since is null or d.created_on >= v_since);
    if p_value < v_old and v_cnt.visits + v_cnt.adjust - v_old + p_value < v_cnt.issued * v_prof.loyalty_visits then
      raise exception 'stamps_used' using errcode = 'P0001';
    end if;
    delete from public.loyalty_stamp_adjustments d
     where d.owner_id = v_owner and d.client_email = v_email and d.staff_id is not distinct from p_staff_id and d.kind = 'start';
    if p_value > 0 then
      insert into public.loyalty_stamp_adjustments (owner_id, client_email, staff_id, kind, delta, created_on, created_by)
      values (v_owner, v_email, p_staff_id, 'start', p_value, public.loyalty_salon_today(v_owner), v_owner);
    end if;
    v_up := p_value > v_old;
  end if;
  if v_up then v_id := public.loyalty_issue_owed(v_owner, v_email, p_staff_id); end if;
  return jsonb_build_object('code_id', v_id);
end $$;

-- Adres van een klant gewijzigd of klanten samengevoegd (alleen de eigenaar).
-- Alleen als de klant echt verhuisd is: geen afspraak meer op het oude adres,
-- het nieuwe adres is een klant, en de afspraken gingen mee of er staat
-- niemand anders meer op het oude adres (bij samenvoegen tellen de
-- klantrijen van de bron, p_skip_manual, niet mee: die gaan direct daarna
-- weg). Een gedeeld adres zonder afspraken (gezin, organisatie) blijft dus
-- staan zoals het is. Dan gaan mee naar het nieuwe adres:
--  - de stempels met de hand (twee papieren kaarten op dezelfde kaart: de
--    hoogste blijft);
--  - alle kortingscodes (ook gebruikte en verlopen, zoals move_client_codes,
--    maar ook zonder afspraken op het nieuwe adres): bleven ze achter, dan
--    gaven dezelfde stempels op het nieuwe adres nog een code.
-- De kaartlinks van het oude adres gaan weg, ze verhuizen niet: was het oude
-- adres een tikfout, dan had een vreemde de link en zag die anders de kaart
-- (en de code) van de echte klant. Het nieuwe adres krijgt bij de volgende
-- mail of deelknop een eigen link. Geeft het aantal verplaatste rijen.
create or replace function public.loyalty_move_client(p_from text, p_to text, p_skip_manual uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid := (select auth.uid());
  v_from  text := lower(btrim(coalesce(p_from, '')));
  v_to    text := lower(btrim(coalesce(p_to, '')));
  v_skip  uuid[] := coalesce(p_skip_manual, '{}'::uuid[]);
  v_n     integer := 0;
  v_m     integer;
  v_s     record;
begin
  if v_owner is null or not exists (select 1 from public.profiles p where p.id = v_owner) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_from = '' or v_from = v_to or v_to !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then return 0; end if;
  -- Beide klantsloten, altijd in dezelfde volgorde (geen deadlock met een
  -- tweede verhuizing de andere kant op).
  perform public.loyalty_lock_client(v_owner, least(v_from, v_to));
  perform public.loyalty_lock_client(v_owner, greatest(v_from, v_to));
  -- Nog afspraken op het oude adres: daar hoort de historie, niets verhuist.
  if exists (select 1 from public.appointments a
              where a.owner_id = v_owner and lower(btrim(coalesce(a.client_email, ''))) = v_from) then
    return 0;
  end if;
  if not public.loyalty_is_client(v_owner, v_to) then return 0; end if;
  -- Gingen er afspraken mee (het nieuwe adres heeft afspraken; een andere
  -- kaart met afspraken kan het niet zijn, daar verwijst de app naar
  -- Samenvoegen), dan gaan de codes en stempels mee met de bezoeken, ook als
  -- er nog iemand anders op het oude adres staat: zo blijven bezoeken, codes
  -- en stempels samen (dezelfde regel als move_client_codes, die de app
  -- daarom niet meer apart aanroept). Zonder afspraken en met nog iemand
  -- anders op het oude adres (gezin, organisatie) is niet te zeggen van wie de
  -- stempels zijn: dan verhuist niets.
  if not exists (select 1 from public.appointments a
                  where a.owner_id = v_owner and lower(btrim(coalesce(a.client_email, ''))) = v_to)
     and exists (select 1 from public.manual_clients m
                  where m.owner_id = v_owner and lower(btrim(coalesce(m.email, ''))) = v_from
                    and not (m.id = any(v_skip))) then
    return 0;
  end if;
  for v_s in
    select d.id, d.staff_id, d.delta, d.created_on from public.loyalty_stamp_adjustments d
     where d.owner_id = v_owner and d.client_email = v_from and d.kind = 'start'
  loop
    update public.loyalty_stamp_adjustments e
       set delta = greatest(e.delta, v_s.delta), created_on = greatest(e.created_on, v_s.created_on)
     where e.owner_id = v_owner and e.client_email = v_to and e.kind = 'start' and e.staff_id is not distinct from v_s.staff_id;
    if found then delete from public.loyalty_stamp_adjustments where id = v_s.id; v_n := v_n + 1; end if;
  end loop;
  update public.loyalty_stamp_adjustments d set client_email = v_to
   where d.owner_id = v_owner and d.client_email = v_from;
  get diagnostics v_m = row_count;
  v_n := v_n + v_m;
  update public.birthday_discount_codes b set client_email = v_to
   where b.owner_id = v_owner and lower(btrim(b.client_email)) = v_from;
  get diagnostics v_m = row_count;
  v_n := v_n + v_m;
  delete from public.loyalty_card_tokens t where t.owner_id = v_owner and t.client_email = v_from;
  return v_n;
end $$;

-- Klant definitief verwijderd (alleen de eigenaar):
-- staat dit adres nergens meer (geen afspraak, geen klantrij), dan gaan de
-- kaartlinks weg. De stempels met de hand gaan alleen weg als er op dit adres
-- nooit een stempelkaartcode is uitgegeven: codes blijven altijd bestaan, en
-- zonder de stempels die ze gaven klopte de telling niet meer als het adres
-- later terugkomt (dan stond er een code tegenover nul stempels). Geeft true
-- als er is opgeruimd.
create or replace function public.loyalty_forget_client(p_email text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid := (select auth.uid());
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_owner is null or not exists (select 1 from public.profiles p where p.id = v_owner) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_email = '' then return false; end if;
  perform public.loyalty_lock_client(v_owner, v_email);
  if public.loyalty_is_client(v_owner, v_email) then return false; end if;
  if not exists (select 1 from public.birthday_discount_codes b
                  where b.owner_id = v_owner and lower(btrim(b.client_email)) = v_email and b.kind = 'loyalty') then
    delete from public.loyalty_stamp_adjustments d where d.owner_id = v_owner and d.client_email = v_email;
  end if;
  delete from public.loyalty_card_tokens t where t.owner_id = v_owner and t.client_email = v_email;
  return true;
end $$;

-- Rechten: in dit project geven de standaardrechten anon, authenticated en
-- service_role EXECUTE op elke nieuwe functie. Alles dicht en alleen open wat
-- nodig is; de interne functies draaien alleen binnen de trigger en de RPC's
-- hieronder (security definer, eigenaar postgres).
revoke all on function public.loyalty_salon_tz(uuid) from public, anon, authenticated, service_role;
revoke all on function public.loyalty_salon_today(uuid) from public, anon, authenticated, service_role;
revoke all on function public.loyalty_lock_client(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.loyalty_is_client(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.loyalty_participates(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.loyalty_since_of(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.loyalty_card_counts(uuid, text, uuid, date) from public, anon, authenticated, service_role;
revoke all on function public.loyalty_issue_owed(uuid, text, uuid) from public, anon, authenticated, service_role;
revoke all on function public.loyalty_cards(uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.loyalty_card_token_for(uuid, text) from public, anon, authenticated;
revoke all on function public.loyalty_card_info(text) from public, anon, authenticated;
revoke all on function public.loyalty_card_link(text) from public, anon, authenticated;
revoke all on function public.loyalty_adjust(text, uuid, text, integer) from public, anon, authenticated;
revoke all on function public.loyalty_move_client(text, text, uuid[]) from public, anon, authenticated;
revoke all on function public.loyalty_forget_client(text) from public, anon, authenticated;
grant execute on function public.loyalty_cards(uuid, text, boolean) to service_role;
grant execute on function public.loyalty_card_token_for(uuid, text) to service_role;
grant execute on function public.loyalty_card_info(text) to anon, authenticated, service_role;
grant execute on function public.loyalty_card_link(text) to authenticated;
grant execute on function public.loyalty_adjust(text, uuid, text, integer) to authenticated;
grant execute on function public.loyalty_move_client(text, text, uuid[]) to authenticated;
grant execute on function public.loyalty_forget_client(text) to authenticated;

-- Controle: geen interne functie bereikbaar voor anon of ingelogde accounts.
do $$
declare v_bad text;
begin
  select string_agg(p.proname, ', ') into v_bad
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('loyalty_salon_tz', 'loyalty_salon_today', 'loyalty_lock_client', 'loyalty_is_client', 'loyalty_participates', 'loyalty_since_of',
                       'loyalty_card_counts', 'loyalty_issue_owed', 'loyalty_cards', 'loyalty_card_token_for')
     and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'));
  if v_bad is not null then raise exception 'loyalty functions still executable by anon/authenticated: %', v_bad; end if;
  select string_agg(p.proname, ', ') into v_bad
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('loyalty_card_link', 'loyalty_adjust', 'loyalty_move_client', 'loyalty_forget_client')
     and has_function_privilege('anon', p.oid, 'execute');
  if v_bad is not null then raise exception 'loyalty owner functions executable by anon: %', v_bad; end if;
end $$;