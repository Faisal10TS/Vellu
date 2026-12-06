-- Werktijden en factuurgegevens alleen door de eigenaar (06-12-2026, verzoek
-- van een salon over het teamlid-account: "teamleden vullen niet zelf hun
-- factuurnummer in, alles valt onder de eigenaar; ook de uren stelt de
-- eigenaar in").
--
-- 1. profiles.staff_can_set_hours, standaard aan: voor bestaande salons
--    verandert niets. Uit = een teamlid wijzigt haar eigen werktijden niet en
--    voegt geen extra werkdagen (kind 'exception') toe, wijzigt of verwijdert
--    ze niet; de eigenaar doet dat via Team > Bewerk en Planning >
--    Uitzonderingsdagen (policy "Owner manages staff day overrides" blijft).
--    Blokkades die de eigenaar voor haar maakte kan ze dan ook niet wijzigen
--    of weghalen (anders wordt die tijd weer boekbaar). Haar eigen blokkades
--    wel, zolang staff_can_block aan staat. Daarvoor krijgt
--    staff_day_overrides de kolom created_by; bestaande rijen blijven NULL en
--    tellen als gemaakt door de salon.
-- 2. "Facturen versturen" uit (staff_can_invoice, bestond al) geldt nu ook op
--    de server. Tot nu toe verborg alleen de app het tabblad Facturatie. Uit =
--    geen eigen factuurgegevens of voorvoegsel wijzigen, geen nummer uit de
--    eigen teller, en geen invoice_number of invoice_sent via
--    staff_update_appointment. send-emails weigerde de factuurmail al.
-- 3. created_by zet de server: bij aanmaken wie het doet, bij wijzigen blijft
--    het staan, en past de eigenaar een rij aan, dan wordt die van de salon.
--    Zo kan een teamlid een blokkade van de salon niet "van haar" maken.
-- 4. Policy "Owner manages staff day overrides" controleerde staff_id niet:
--    elke ingelogde gebruiker met een eigen profielrij kon een blokkade aan
--    een teamlid van een andere salon hangen (de boekingsserver leest
--    blokkades op staff_id), en een teamlid kon haar blokkade naar een eigen
--    owner_id verhuizen. Nu moet het teamlid bij de salon van de rij horen.
alter table public.profiles
  add column if not exists staff_can_set_hours boolean not null default true;

-- Eerst zonder standaard: bestaande rijen blijven NULL (= salon), ook als
-- deze sessie toevallig een gebruiker heeft. Daarna de standaard; de trigger
-- hieronder zet hem voor app-verkeer toch zelf.
alter table public.staff_day_overrides
  add column if not exists created_by uuid;
alter table public.staff_day_overrides
  alter column created_by set default auth.uid();

-- Alleen voor app-verkeer (anon/authenticated); service-role en cron (zoals
-- past_blocks_purge) laten we met rust.
create or replace function public.staff_day_overrides_created_by()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  elsif auth.uid() is not distinct from old.owner_id then
    new.created_by := auth.uid();
  else
    new.created_by := old.created_by;
  end if;
  return new;
end;
$function$;
revoke all on function public.staff_day_overrides_created_by() from public, anon, authenticated;

drop trigger if exists staff_day_overrides_created_by on public.staff_day_overrides;
create trigger staff_day_overrides_created_by
  before insert or update on public.staff_day_overrides
  for each row execute function public.staff_day_overrides_created_by();

-- Teamleden mogen profiles niet direct lezen; deze helpers geven alleen dat
-- ene vinkje terug. Onbekende salon = true, net als de standaard.
create or replace function public.staff_hours_allowed(p_owner uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce((select p.staff_can_set_hours from public.profiles p where p.id = p_owner), true)
$$;
revoke all on function public.staff_hours_allowed(uuid) from public, anon;
grant execute on function public.staff_hours_allowed(uuid) to authenticated;

create or replace function public.staff_invoicing_allowed(p_owner uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce((select p.staff_can_invoice from public.profiles p where p.id = p_owner), true)
$$;
revoke all on function public.staff_invoicing_allowed(uuid) from public, anon;
grant execute on function public.staff_invoicing_allowed(uuid) to authenticated;

-- Live definitie (20261206) + werktijden- en factuurgegevenscontrole in het
-- teamlid-deel. De eigenaar stapt er zoals altijd eerder uit.
create or replace function public.staff_members_guard()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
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
  -- Werktijden (06-12-2026): alleen als de salon het teamleden toestaat.
  if new.working_hours is distinct from old.working_hours
     and not public.staff_hours_allowed(old.owner_id) then
    raise exception 'staff_members: werktijden stelt in deze salon alleen de eigenaar in'
      using errcode = '42501';
  end if;
  -- Factuurgegevens (06-12-2026): alleen als teamleden zelf facturen versturen.
  if (new.address is distinct from old.address
      or new.kvk_number is distinct from old.kvk_number
      or new.btw_id is distinct from old.btw_id
      or new.iban is distinct from old.iban
      or new.iban_holder is distinct from old.iban_holder
      or new.payment_link is distinct from old.payment_link
      or new.invoice_prefix is distinct from old.invoice_prefix)
     and not public.staff_invoicing_allowed(old.owner_id) then
    raise exception 'staff_members: factuurgegevens beheert in deze salon de eigenaar'
      using errcode = '42501';
  end if;
  new.next_invoice_number := old.next_invoice_number;
  if (to_jsonb(new) - v_staff_editable) is distinct from (to_jsonb(old) - v_staff_editable) then
    raise exception 'staff_members: naam, rol, e-mail, bio, foto, actief en volgorde wijzigt alleen de eigenaar'
      using errcode = '42501';
  end if;
  return new;
end;
$function$;

-- Live definitie + weigeren als de salon "Facturen versturen" uit heeft.
create or replace function public.next_staff_invoice_number(p_staff uuid)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_n integer;
  v_owner uuid;
begin
  select sm.owner_id into v_owner
    from public.staff_members sm
   where sm.id = p_staff and sm.user_id = auth.uid();
  if not found then
    raise exception 'forbidden';
  end if;
  if v_owner is distinct from auth.uid() and not public.staff_invoicing_allowed(v_owner) then
    raise exception 'forbidden_invoicing' using errcode = '42501';
  end if;

  update public.staff_members
     set next_invoice_number = coalesce(next_invoice_number, 0) + 1
   where id = p_staff
  returning next_invoice_number - 1 into v_n;

  if v_n is null then raise exception 'staff_not_found'; end if;
  return greatest(v_n, 1);
end;
$function$;

-- Live definitie + factuurvelden weigeren als de salon "Facturen versturen"
-- uit heeft.
create or replace function public.staff_update_appointment(p_id uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_owner uuid;
  v_rev boolean;
  v_bad text;
  v_sets text[] := '{}';
  v_txt text;
  v_num numeric;
  v_ts timestamptz;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then
    raise exception 'empty_patch' using errcode = '22023';
  end if;
  select string_agg(k, ', ') into v_bad
    from jsonb_object_keys(p_patch) k
   where k <> all (array['status', 'visit_advice', 'advice_followed', 'invoice_number', 'invoice_sent',
                         'service_price', 'amount_paid', 'paid_at', 'cancellation_reason']);
  if v_bad is not null then
    raise exception 'field_not_allowed: %', v_bad using errcode = '42501';
  end if;
  if not public.staff_can_handle_appointment(p_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select a.owner_id into v_owner from public.appointments a where a.id = p_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select coalesce(p.staff_view_revenue, true) into v_rev from public.profiles p where p.id = v_owner;
  if not v_rev and p_patch ?| array['service_price', 'amount_paid', 'paid_at'] then
    raise exception 'forbidden_money' using errcode = '42501';
  end if;
  if p_patch ?| array['invoice_number', 'invoice_sent']
     and v_owner is distinct from auth.uid()
     and not public.staff_invoicing_allowed(v_owner) then
    raise exception 'forbidden_invoicing' using errcode = '42501';
  end if;

  if p_patch ? 'status' then
    v_txt := p_patch ->> 'status';
    if v_txt is null or v_txt not in ('cancelled', 'no_show') then
      raise exception 'invalid_status' using errcode = '22023';
    end if;
    v_sets := v_sets || format('status = %L', v_txt);
  end if;
  if p_patch ? 'cancellation_reason' then
    if (p_patch ->> 'cancellation_reason') is distinct from 'late_cancel'
       or (p_patch ->> 'status') is distinct from 'cancelled' then
      raise exception 'invalid_value' using errcode = '22023';
    end if;
    v_sets := v_sets || format('cancellation_reason = %L', 'late_cancel');
  end if;
  if p_patch ? 'visit_advice' then
    v_sets := v_sets || format('visit_advice = %L', nullif(left(btrim(coalesce(p_patch ->> 'visit_advice', '')), 600), ''));
  end if;
  if p_patch ? 'advice_followed' then
    if jsonb_typeof(p_patch -> 'advice_followed') not in ('boolean', 'null') then
      raise exception 'invalid_value' using errcode = '22023';
    end if;
    v_sets := v_sets || format('advice_followed = %L::boolean', p_patch ->> 'advice_followed');
  end if;
  if p_patch ? 'invoice_number' then
    v_txt := nullif(btrim(coalesce(p_patch ->> 'invoice_number', '')), '');
    if length(v_txt) > 40 then
      raise exception 'invalid_value' using errcode = '22023';
    end if;
    v_sets := v_sets || format('invoice_number = %L', v_txt);
  end if;
  if p_patch ? 'invoice_sent' then
    if jsonb_typeof(p_patch -> 'invoice_sent') <> 'boolean' then
      raise exception 'invalid_value' using errcode = '22023';
    end if;
    v_sets := v_sets || format('invoice_sent = %L::boolean', p_patch ->> 'invoice_sent');
  end if;
  if p_patch ? 'service_price' then
    v_num := (p_patch ->> 'service_price')::numeric;
    if v_num is null or v_num < 0 or v_num > 1000000 then
      raise exception 'invalid_value' using errcode = '22023';
    end if;
    v_sets := v_sets || format('service_price = %s', round(v_num, 2));
  end if;
  if p_patch ? 'amount_paid' then
    v_num := (p_patch ->> 'amount_paid')::numeric;
    if v_num is not null and (v_num < 0 or v_num > 1000000) then
      raise exception 'invalid_value' using errcode = '22023';
    end if;
    v_sets := v_sets || format('amount_paid = %s', coalesce(round(v_num, 2)::text, 'null'));
  end if;
  if p_patch ? 'paid_at' then
    v_ts := (p_patch ->> 'paid_at')::timestamptz;
    v_sets := v_sets || format('paid_at = %L::timestamptz', v_ts);
  end if;

  -- Alleen de meegegeven kolommen in de SET: triggers op "UPDATE OF status"
  -- (stempelkaart, codes vrijgeven) lopen zo niet bij het opslaan van een notitie.
  execute format('update public.appointments set %s where id = $1', array_to_string(v_sets, ', ')) using p_id;
  return public.staff_appointment_json(p_id);
end $function$;

-- Policies uit 20261206095426_staff_can_block, plus: extra werkdagen alleen
-- als de salon teamleden hun werktijden laat instellen, en blokkades die de
-- salon maakte (created_by is niet het teamlid) alleen dan wijzigen/weghalen.
-- Weghalen vraagt nu ook dat de rij bij haar salon hoort, net als de andere twee.
-- Eigenaar: zoals voorheen, maar een rij met een teamlid moet een teamlid van
-- haar eigen salon zijn.
drop policy if exists "Owner manages staff day overrides" on public.staff_day_overrides;
create policy "Owner manages staff day overrides" on public.staff_day_overrides
  for all to authenticated
  using (auth.uid() = owner_id)
  with check (
    auth.uid() = owner_id
    and (staff_day_overrides.staff_id is null
         or exists (select 1 from public.staff_members sm
                     where sm.id = staff_day_overrides.staff_id
                       and sm.owner_id = staff_day_overrides.owner_id))
  );

drop policy if exists "Staff insert own blocks" on public.staff_day_overrides;
create policy "Staff insert own blocks" on public.staff_day_overrides
  for insert to authenticated
  with check (
    exists (select 1 from public.staff_members sm
             where sm.id = staff_day_overrides.staff_id and sm.user_id = auth.uid()
               and sm.active is not false and sm.owner_id = staff_day_overrides.owner_id)
    and (staff_day_overrides.kind <> 'block' or public.staff_block_allowed(staff_day_overrides.owner_id))
    and (staff_day_overrides.kind <> 'exception' or public.staff_hours_allowed(staff_day_overrides.owner_id))
  );

drop policy if exists "Staff update own blocks" on public.staff_day_overrides;
create policy "Staff update own blocks" on public.staff_day_overrides
  for update to authenticated
  using (
    exists (select 1 from public.staff_members sm
             where sm.id = staff_day_overrides.staff_id and sm.user_id = auth.uid()
               and sm.active is not false and sm.owner_id = staff_day_overrides.owner_id)
    and (staff_day_overrides.kind <> 'block' or public.staff_block_allowed(staff_day_overrides.owner_id))
    and (staff_day_overrides.kind <> 'exception' or public.staff_hours_allowed(staff_day_overrides.owner_id))
    and (staff_day_overrides.kind <> 'block' or staff_day_overrides.created_by = auth.uid()
         or public.staff_hours_allowed(staff_day_overrides.owner_id))
  )
  with check (
    exists (select 1 from public.staff_members sm
             where sm.id = staff_day_overrides.staff_id and sm.user_id = auth.uid()
               and sm.owner_id = staff_day_overrides.owner_id)
    and (staff_day_overrides.kind <> 'block' or public.staff_block_allowed(staff_day_overrides.owner_id))
    and (staff_day_overrides.kind <> 'exception' or public.staff_hours_allowed(staff_day_overrides.owner_id))
    and (staff_day_overrides.kind <> 'block' or staff_day_overrides.created_by = auth.uid()
         or public.staff_hours_allowed(staff_day_overrides.owner_id))
  );

drop policy if exists "Staff delete own blocks" on public.staff_day_overrides;
create policy "Staff delete own blocks" on public.staff_day_overrides
  for delete to authenticated
  using (
    exists (select 1 from public.staff_members sm
             where sm.id = staff_day_overrides.staff_id and sm.user_id = auth.uid()
               and sm.active is not false and sm.owner_id = staff_day_overrides.owner_id)
    and (staff_day_overrides.kind <> 'block' or public.staff_block_allowed(staff_day_overrides.owner_id))
    and (staff_day_overrides.kind <> 'exception' or public.staff_hours_allowed(staff_day_overrides.owner_id))
    and (staff_day_overrides.kind <> 'block' or staff_day_overrides.created_by = auth.uid()
         or public.staff_hours_allowed(staff_day_overrides.owner_id))
  );
