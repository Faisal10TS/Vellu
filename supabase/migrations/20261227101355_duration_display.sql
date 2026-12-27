-- Hoe klanten de duur van een behandeling zien (27-12-2026): "minutes" = 90 min
-- (zoals het was, standaard), "hours" = 1 uur 30 min. Instellingen > Salon >
-- Stijl. Alleen weergave op de boekingspagina, in de HTML voor crawlers en in de
-- bevestigingsmail; opgeslagen duren blijven minuten.

alter table public.profiles
  add column if not exists duration_display text not null default 'minutes';
alter table public.profiles drop constraint if exists profiles_duration_display_check;
alter table public.profiles add constraint profiles_duration_display_check
  check (duration_display in ('minutes', 'hours'));

-- Kolom achteraan; rest gelijk aan 20261203114359_late_cancel_fee.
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
        END AS late_cancel_fee_pct,
    duration_display
   FROM profiles;

-- Zelfde afsluiting als 20260818121729_publieke_views_alleen_lezen.
revoke insert, update, delete, truncate, references, trigger
  on public.public_salons from anon, authenticated;
grant select on public.public_salons to anon, authenticated;
