-- Annuleertokens alleen nog voor de eigenaar (05-12-2026).
-- Een medewerker kon via RLS (can_touch_appointment = eigenaar OF medewerker
-- die de afspraak mag behandelen) het annuleertoken van haar afspraak lezen of
-- er zelf een maken. Met dat token gaf cancel-appointment {action:'check'} de
-- prijs (service_price) en het e-mailadres van de klant terug, ook als de
-- eigenaar "Omzet & prijzen" of "Klantgegevens" voor het team had uitgezet.
-- Nu:
--  - lezen, maken en bijwerken van tokens: alleen de eigenaar van de afspraak;
--  - staff_create_appointment maakt het token zelf (best effort), met dezelfde
--    vervaltijd als book-appointment en de eigenaar-app (begin van de afspraak
--    in de tijdzone van de salon); de medewerkers-app maakt er geen meer;
--  - een trigger zet de tokens op used zodra een afspraak op 'cancelled' gaat
--    (deed de medewerkers-app met een eigen update; de eigenaar-app,
--    cancel-appointment en prepay-watch doen het al, voor hen verandert niets);
--  - send-emails zoekt voor een medewerker het open token zelf op
--    (booking_confirmation en appointment_updated).
-- Tokens die een medewerker al gelezen kan hebben blijven geldig: vervangen
-- zou de links in al verstuurde klantmails breken.

drop policy if exists owner_staff_select_cancellation_tokens on public.cancellation_tokens;
drop policy if exists owner_staff_insert_cancellation_tokens on public.cancellation_tokens;
drop policy if exists owner_staff_update_cancellation_tokens on public.cancellation_tokens;

create policy owner_select_cancellation_tokens on public.cancellation_tokens
  for select to authenticated
  using (exists (select 1 from public.appointments a
                  where a.id = cancellation_tokens.appointment_id
                    and a.owner_id = (select auth.uid())));

create policy owner_insert_cancellation_tokens on public.cancellation_tokens
  for insert to authenticated
  with check (exists (select 1 from public.appointments a
                       where a.id = cancellation_tokens.appointment_id
                         and a.owner_id = (select auth.uid())));

create policy owner_update_cancellation_tokens on public.cancellation_tokens
  for update to authenticated
  using (exists (select 1 from public.appointments a
                  where a.id = cancellation_tokens.appointment_id
                    and a.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.appointments a
                       where a.id = cancellation_tokens.appointment_id
                         and a.owner_id = (select auth.uid())));

-- Geannuleerd = annuleerlink dicht, wie er ook annuleert.
create or replace function public.tg_appointments_cancel_token_used()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  update public.cancellation_tokens
     set used = true
   where appointment_id = new.id
     and used is not true;
  return null;
end;
$function$;
revoke all on function public.tg_appointments_cancel_token_used() from public, anon, authenticated;

drop trigger if exists appointments_cancel_token_used on public.appointments;
create trigger appointments_cancel_token_used
  after update of status on public.appointments
  for each row
  when (new.status = 'cancelled' and old.status is distinct from 'cancelled')
  execute function public.tg_appointments_cancel_token_used();

-- Gelijk aan de live definitie (20261112183118_medewerker_wijzigt_via_server),
-- plus het annuleertoken na de insert. De afspraak-json krijgt
-- cancel_token_made (true/false) erbij: een app-versie die nog op de oude
-- databasefunctie draait (dat veld ontbreekt) maakt het token dan zelf.
create or replace function public.staff_create_appointment(p_appt jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_owner uuid;
  v_staff_id uuid;
  v_staff_name text;
  v_email text := lower(btrim(coalesce(p_appt ->> 'client_email', '')));
  v_name text := btrim(coalesce(p_appt ->> 'client_name', ''));
  v_phone text := nullif(btrim(coalesce(p_appt ->> 'client_phone', '')), '');
  v_service uuid;
  v_price numeric;
  v_dur integer;
  v_date date;
  v_time text := btrim(coalesce(p_appt ->> 'time', ''));
  v_lang text := nullif(btrim(coalesce(p_appt ->> 'lang', '')), '');
  v_bday date;
  v_client uuid;
  v_id uuid;
  v_tok boolean := false;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_appt is null or jsonb_typeof(p_appt) <> 'object' then
    raise exception 'invalid_value' using errcode = '22023';
  end if;
  v_owner := nullif(p_appt ->> 'owner_id', '')::uuid;
  select sm.id, sm.name into v_staff_id, v_staff_name
    from public.staff_members sm
   where sm.user_id = auth.uid() and sm.active is true and sm.owner_id = v_owner
   limit 1;
  if v_staff_id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  if v_name = '' then
    raise exception 'name_required' using errcode = '22023';
  end if;
  v_date := nullif(p_appt ->> 'date', '')::date;
  if v_date is null or v_time !~ '^[0-2][0-9]:[0-5][0-9](:[0-5][0-9])?$' then
    raise exception 'invalid_datetime' using errcode = '22023';
  end if;
  v_service := nullif(p_appt ->> 'service_id', '')::uuid;
  if v_service is not null and not exists (
       select 1 from public.services s where s.id = v_service and s.owner_id = v_owner) then
    raise exception 'invalid_service' using errcode = '22023';
  end if;
  v_price := coalesce(nullif(p_appt ->> 'service_price', '')::numeric, 0);
  v_dur := coalesce(nullif(p_appt ->> 'service_duration', '')::integer, 60);
  if v_price < 0 or v_price > 1000000 or v_dur <= 0 or v_dur > 1440 then
    raise exception 'invalid_value' using errcode = '22023';
  end if;
  if v_lang is not null and v_lang not in ('nl', 'en', 'es') then
    v_lang := null;
  end if;
  v_bday := nullif(btrim(coalesce(p_appt ->> 'client_birthday', '')), '')::date;

  v_client := public.client_for_salon(
    v_owner, v_email,
    coalesce(nullif(btrim(p_appt ->> 'client_first'), ''), split_part(v_name, ' ', 1)),
    coalesce(btrim(p_appt ->> 'client_last'), ''),
    v_phone, null, v_bday);

  insert into public.appointments (
    owner_id, service_id, client_id, service_name, service_price, service_duration,
    date, time, client_name, client_email, client_phone,
    payment_method, status, invoice_sent, staff_id, staff_name, lang)
  values (
    v_owner, v_service, v_client, left(coalesce(p_appt ->> 'service_name', ''), 300), round(v_price, 2), v_dur,
    v_date, v_time, left(v_name, 200), v_email, v_phone,
    'on-arrival', 'confirmed', false, v_staff_id, v_staff_name, v_lang)
  returning id into v_id;

  -- Annuleertoken voor de bevestigingsmail (send-emails zoekt het op). Niet
  -- bij "klant niet mailen" (notify_client false), net als de app eerst deed.
  -- Mislukt het, dan staat de afspraak er toch en gaat de mail zonder link.
  if coalesce(p_appt ->> 'notify_client', '') <> 'false' then
    begin
      insert into public.cancellation_tokens (appointment_id, token, expires_at)
      values (v_id, encode(extensions.gen_random_bytes(32), 'hex'),
              (v_date + v_time::time) at time zone public.salon_tz_of(v_owner));
      v_tok := true;
    exception when others then
      raise warning 'staff_create_appointment: geen annuleertoken voor %: %', v_id, sqlerrm;
    end;
  end if;

  return public.staff_appointment_json(v_id) || jsonb_build_object('cancel_token_made', v_tok);
end $$;
revoke all on function public.staff_create_appointment(jsonb) from public, anon;
grant execute on function public.staff_create_appointment(jsonb) to authenticated;
