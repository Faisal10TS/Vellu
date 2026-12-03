-- Vergoeding bij laat annuleren + e-mail over de vergoeding (03-12-2026).
-- Verzoek van Eydy (Beauty by Eydy): de no-show-vergoeding geldt bij haar ook
-- als een klant te laat afzegt. Klanten kunnen binnen cancel_deadline_hours
-- niet zelf online annuleren (cancel-appointment weigert dan), dus een late
-- annulering komt altijd via de salon binnen: de eigenaar of een medewerker
-- markeert de annulering als "laat". Zelfde percentage als de no-show.
--
-- Een late annulering = status 'cancelled' met cancellation_reason
-- 'late_cancel'. Geen nieuwe status: alle filters die 'cancelled' kennen
-- (agenda, omzet, beschikbaarheid, rapporten) blijven zo kloppen.

alter table public.profiles
  add column if not exists late_cancel_fee_enabled boolean not null default false,
  add column if not exists fee_email_enabled boolean not null default false;

comment on column public.profiles.late_cancel_fee_enabled is
  'No-show-vergoeding (zelfde no_show_fee_pct) ook bij annuleren binnen cancel_deadline_hours. Werkt alleen als no_show_fee_enabled aan staat.';
comment on column public.profiles.fee_email_enabled is
  'Na het markeren van een no-show of late annulering met vergoeding krijgt de klant automatisch een e-mail met het bedrag en hoe te betalen.';

alter table public.appointments
  add column if not exists late_cancel_fee numeric(10,2),
  add column if not exists fee_email_sent_at timestamptz;

comment on column public.appointments.late_cancel_fee is
  'Vergoeding bij late annulering, vastgelegd door de trigger appointments_set_late_cancel_fee op het moment van markeren.';
comment on column public.appointments.fee_email_sent_at is
  'Wanneer de e-mail over de no-show- of late-annuleringsvergoeding naar de klant ging (send-emails, één keer per afspraak).';

-- Bedrag vastleggen op het moment van markeren, net als de no-show-vergoeding.
create or replace function public.tg_appointments_set_late_cancel_fee()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_enabled boolean;
  v_late    boolean;
  v_pct     integer;
begin
  if new.status = 'cancelled' and new.cancellation_reason = 'late_cancel' then
    -- Al eerder (op tijd) geannuleerd, bv. door de klant zelf terwijl het
    -- scherm van de salon achterliep: achteraf geen vergoeding erop zetten.
    if old.status = 'cancelled' and old.cancellation_reason is distinct from 'late_cancel' then
      raise exception 'already_cancelled' using errcode = '22023';
    end if;
    -- Alleen een lopende afspraak kan laat geannuleerd worden. Voltooid of
    -- no-show (ander scherm was sneller) = geen vergoeding en geen mail erbij.
    if old.status not in ('confirmed', 'pending_payment', 'cancelled') then
      raise exception 'status_changed' using errcode = '22023';
    end if;
    select coalesce(no_show_fee_enabled, false), coalesce(late_cancel_fee_enabled, false), coalesce(no_show_fee_pct, 0)
      into v_enabled, v_late, v_pct
      from public.profiles
     where id = new.owner_id;
    if v_enabled and v_late and v_pct > 0 and coalesce(new.service_price, 0) > 0 then
      new.late_cancel_fee := round(new.service_price * v_pct / 100.0, 2);
    else
      new.late_cancel_fee := null;
    end if;
  else
    new.late_cancel_fee := null;
  end if;
  return new;
end;
$function$;
revoke all on function public.tg_appointments_set_late_cancel_fee() from public, anon, authenticated;

drop trigger if exists appointments_set_late_cancel_fee on public.appointments;
create trigger appointments_set_late_cancel_fee
  before update of status, cancellation_reason on public.appointments
  for each row
  when ((old.status is distinct from new.status or old.cancellation_reason is distinct from new.cancellation_reason)
        and (new.cancellation_reason = 'late_cancel' or old.cancellation_reason = 'late_cancel'))
  execute function public.tg_appointments_set_late_cancel_fee();

-- Medewerkers zien geen bedragen als de omzet voor hen uit staat: ook dit
-- bedrag niet. Rest gelijk aan de live definitie.
create or replace function public.staff_hide_money(p_row jsonb)
returns jsonb
language sql
immutable
set search_path to 'public', 'pg_temp'
as $function$
  select (p_row - array['service_price', 'amount_paid', 'cash_received',
                        'discount_amount', 'no_show_fee', 'late_cancel_fee', 'tax_snapshot'])
         || jsonb_build_object(
              'products',
                case when jsonb_typeof(p_row -> 'products') = 'array' then
                  (select coalesce(jsonb_agg(case when jsonb_typeof(x.v) = 'object' then x.v - 'price' else x.v end
                                             order by x.o), '[]'::jsonb)
                     from jsonb_array_elements(p_row -> 'products') with ordinality as x(v, o))
                else p_row -> 'products' end,
              'service_breakdown',
                case when jsonb_typeof(p_row -> 'service_breakdown') = 'array' then
                  (select coalesce(jsonb_agg(case when jsonb_typeof(x.v) = 'object' then x.v - 'price' else x.v end
                                             order by x.o), '[]'::jsonb)
                     from jsonb_array_elements(p_row -> 'service_breakdown') with ordinality as x(v, o))
                else p_row -> 'service_breakdown' end,
              'pay_state', public.staff_pay_state(p_row))
$function$;

-- Medewerker mag een annulering als "laat" markeren: alleen de waarde
-- 'late_cancel', alleen samen met status 'cancelled' in hetzelfde verzoek.
-- Rest gelijk aan 20261112183118_medewerker_wijzigt_via_server.
create or replace function public.staff_update_appointment(p_id uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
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
end $$;
revoke all on function public.staff_update_appointment(uuid, jsonb) from public, anon;
grant execute on function public.staff_update_appointment(uuid, jsonb) to authenticated;

-- Boekingspagina: percentage bij laat annuleren (0 = uit). Alleen als de
-- no-show-vergoeding aan staat én er een annuleringstermijn is.
-- Kolom achteraan; rest gelijk aan 20261130200633_show_staff_services_on_booking.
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
    staff_may_set_client_stop,
    show_staff_services_on_booking,
        CASE
            WHEN no_show_fee_enabled AND late_cancel_fee_enabled AND COALESCE(cancel_deadline_hours, 0) > 0 THEN no_show_fee_pct
            ELSE 0
        END AS late_cancel_fee_pct
   FROM profiles;

-- Zelfde afsluiting als 20260818121729_publieke_views_alleen_lezen.
revoke insert, update, delete, truncate, references, trigger
  on public.public_salons from anon, authenticated;
grant select on public.public_salons to anon, authenticated;
