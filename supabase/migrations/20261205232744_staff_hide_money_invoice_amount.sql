-- Medewerkers met "Omzet & prijzen" uit konden via staff_list_appointments
-- (en staff_appointment_json) nog twee geldvelden lezen (05-12-2026):
--  - invoice_sent_amount: het bedrag op de verstuurde factuur. De eigenaar-app
--    schrijft het bij ELKE factuur die de eigenaar verstuurt (in de praktijk
--    gelijk aan service_price) en vult het achteraf in bij het corrigeren van
--    een factuur van een medewerker (pinSentAmount).
--  - discount_reason: vrije tekst bij een korting van de eigenaar, bevat vaak
--    een bedrag. Met omzet zichtbaar blijft hij er (de omzet-PDF van de
--    medewerker toont hem onder de korting).
-- Met omzet uit heeft een medewerker geen directe SELECT op appointments
-- (policy staff_read_appointments_when_allowed vraagt omzet EN klantgegevens
-- zichtbaar), dus deze functie is de enige weg en dit sluit het lek.
-- Rest gelijk aan de live definitie (20261203114359_late_cancel_fee).
create or replace function public.staff_hide_money(p_row jsonb)
returns jsonb
language sql
immutable
set search_path to 'public', 'pg_temp'
as $function$
  select (p_row - array['service_price', 'amount_paid', 'cash_received',
                        'discount_amount', 'discount_reason', 'no_show_fee',
                        'late_cancel_fee', 'tax_snapshot', 'invoice_sent_amount'])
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

revoke all on function public.staff_hide_money(jsonb) from public, anon, authenticated;
