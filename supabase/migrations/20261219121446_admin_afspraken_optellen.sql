-- Admin: het afsprakentotal in de salonlijst telde alles (elke status), de
-- regel eronder alleen "done" (completed) en "upcoming" (confirmed, vanaf
-- vandaag). Lashes by Andria: 9 met "4 done · 2 upcoming" — de andere 3 waren
-- geannuleerd. Drie tellers erbij zodat de regel altijd optelt:
--   cancelled_count  — status cancelled
--   no_show_count    — status no_show
--   past_open_count  — confirmed met een datum vóór vandaag (niet afgesloten)
-- Samen met completed_count en upcoming_count is dat precies appt_count.
-- RETURNS TABLE wijzigen = drop + recreate, met dezelfde rechten. De nieuwe
-- kolommen staan achteraan; de app leest op naam.
drop function if exists public.admin_salons_list();
create function public.admin_salons_list()
returns table(id uuid, slug text, business_name text, email text, city text, plan text, plan_expires_at timestamp with time zone, created_at timestamp with time zone, staff_count integer, appt_count integer, completed_count integer, upcoming_count integer, total_revenue numeric, last_activity timestamp with time zone, google_connected boolean, referred_by uuid, referral_code text, last_seen timestamp with time zone, subscription_status text, deactivated_at timestamp with time zone, deactivated_reason text, country_code text, cancelled_count integer, no_show_count integer, past_open_count integer)
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return query
  select
    p.id, p.slug, p.business_name, p.email, p.city,
    p.plan, p.plan_expires_at, p.created_at,
    (select count(*)::int from staff_members sm where sm.owner_id = p.id),
    (select count(*)::int from appointments a1 where a1.owner_id = p.id),
    (select count(*)::int from appointments a2 where a2.owner_id = p.id and a2.status = 'completed'),
    (select count(*)::int from appointments a3 where a3.owner_id = p.id and a3.status = 'confirmed' and a3.date >= current_date),
    (select coalesce(sum(a4.service_price), 0) from appointments a4 where a4.owner_id = p.id and a4.status = 'completed'),
    (select max(a5.created_at) from appointments a5 where a5.owner_id = p.id),
    coalesce(p.google_calendar_connected, false),
    p.referred_by, p.referral_code,
    greatest((select u.last_sign_in_at from auth.users u where u.id = p.id),
             (select max(s.updated_at) from auth.sessions s where s.user_id = p.id)),
    p.subscription_status, p.deactivated_at,
    (select n.reason from salon_deactivation_notes n where n.owner_id = p.id),
    p.country_code::text,
    (select count(*)::int from appointments a6 where a6.owner_id = p.id and a6.status = 'cancelled'),
    (select count(*)::int from appointments a7 where a7.owner_id = p.id and a7.status = 'no_show'),
    (select count(*)::int from appointments a8 where a8.owner_id = p.id and a8.status = 'confirmed' and a8.date < current_date)
  from profiles p
  where not p.is_demo
  order by p.created_at desc;
end;
$function$;
revoke all on function public.admin_salons_list() from public, anon;
grant execute on function public.admin_salons_list() to authenticated, service_role;
