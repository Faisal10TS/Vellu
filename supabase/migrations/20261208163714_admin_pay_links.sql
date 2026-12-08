-- Betaallinks in vellu.cc/admin (08-12-2026). Sinds vandaag krijgen de mails
-- payment_failed, renewal_reminder, trial_ending en trial_expired een knop naar
-- vellu.cc/pay/<token> (migratie pay_links). Die tabel is alleen voor de service
-- role; deze RPC laat de beheerder per link zien: welke salon, welke mail, of de
-- link geopend is, of er een checkout gestart is en of er mee betaald is.
-- Nooit het token of de hash: de link zelf is niet terug te halen.
--
-- last_payment_status: de laatste status die Mollie voor de laatste checkout via
-- deze link meldde (payment_events), zodat "gestart, niet betaald" te
-- onderscheiden is van "nog bezig".
--
-- Alleen voor beheerders (is_admin), zoals elke admin_*-RPC. De demosalon staat
-- er niet in. send-emails ruimt links 30 dagen na verlopen op, dus dit is
-- ongeveer de laatste vijf weken.

create or replace function public.admin_pay_links()
returns table(
  id uuid,
  created_at timestamptz,
  owner_id uuid,
  business_name text,
  slug text,
  purpose text,
  plan text,
  billing_interval text,
  expires_at timestamptz,
  opened_at timestamptz,
  used_at timestamptz,
  payments_created integer,
  last_payment_status text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $function$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  -- Elke kolom gekwalificeerd: de uitvoerkolommen zijn pl/pgsql-variabelen.
  return query
  select
    l.id,
    l.created_at,
    l.owner_id,
    p.business_name,
    p.slug,
    l.purpose,
    l.plan,
    l.billing_interval,
    l.expires_at,
    l.opened_at,
    l.used_at,
    l.payments_created,
    (select e.status from public.payment_events e
      where l.mollie_payment_id is not null
        and e.mollie_payment_id = l.mollie_payment_id
      order by e.created_at desc
      limit 1)
  from public.pay_links l
  join public.profiles p on p.id = l.owner_id
  where not coalesce(p.is_demo, false)
  order by l.created_at desc
  limit 500;
end;
$function$;

revoke all on function public.admin_pay_links() from public, anon;
grant execute on function public.admin_pay_links() to authenticated, service_role;

comment on function public.admin_pay_links() is
  'Admin: betaallinks uit de betaalmails (pay_links) met salon, mail, geopend, checkout gestart en betaald. Nooit token of hash. Alleen is_admin().';
