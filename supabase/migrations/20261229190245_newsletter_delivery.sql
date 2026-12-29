-- Wie kreeg de nieuwsbrief niet? (29-12-2026, Tammy Taylor Bonaire: 48 van de
-- eerste 500 kwamen terug en de salon zag daar niets van.)
-- send-newsletter kijkt tot vier dagen na het laatste deel bij Resend na wat er
-- met elke mail gebeurde en zet dat per ontvanger in `delivery`:
--   bounced     teruggekomen (adres bestaat niet, mailbox vol, geweigerd)
--   suppressed  door Resend tegengehouden: dit adres kwam al eerder terug
--   failed      door Resend aangenomen maar niet verstuurd
--   unusable    nooit verstuurd omdat het adres niet kan werken (geen mailserver,
--               door Resend geweigerd, of vooraf afgekeurd)
--   null        geen probleem met het adres bekend. Status 'failed' met delivery
--               null is dus een storing, geen fout adres.
alter table public.newsletter_recipients
  add column if not exists delivery text
  check (delivery in ('bounced', 'suppressed', 'failed', 'unusable'));

-- Voor de salon: haar eigen klanten bij wie de laatste nieuwsbrief niet aankwam,
-- met naam en telefoonnummer. Per adres telt de nieuwste nieuwsbrief die er iets
-- over zegt: verstuurd én daarna nagekeken, of een probleem met het adres. Net
-- verstuurd zegt dus nog niets: de vorige uitkomst blijft staan tot er geteld is.
-- Wie nog moet, bij een
-- gestopte nieuwsbrief niet meer aan de beurt kwam of door een storing niets
-- kreeg, zegt niets over het adres en telt niet mee. Is
-- het adres op de klantkaart aangepast of de klant verwijderd, dan verdwijnt hij
-- vanzelf uit de lijst. Eén jsonb, dus geen grens van 1000 rijen. Ontvangers
-- worden 60 dagen na afloop verwijderd (send-newsletter), verder terug kijkt
-- deze lijst ook niet.
create or replace function public.newsletter_undelivered()
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  with nieuwste as (
    select distinct on (lower(btrim(r.email)))
           lower(btrim(r.email)) as em, r.delivery
      from public.newsletter_campaigns c
      join public.newsletter_recipients r on r.campaign_id = c.id
     where c.owner_id = auth.uid()
       and c.created_at > now() - interval '60 days'
       and (r.delivery is not null
            or (r.status = 'sent' and r.resend_id is not null and c.checked_at > r.attempted_at))
     order by lower(btrim(r.email)), c.created_at desc
  ), mis as (
    select em from nieuwste where delivery is not null
  ), kaart as (
    select distinct on (lower(btrim(m.email)))
           lower(btrim(m.email)) as em, m.name, m.phone, coalesce(m.hidden, false) as hidden,
           coalesce(m.is_business, false) as zakelijk, m.contact_name
      from public.manual_clients m
     where m.owner_id = auth.uid()
       and lower(btrim(m.email)) in (select em from mis)
     order by lower(btrim(m.email)), coalesce(m.hidden, false),
              (coalesce(btrim(m.phone), '') = ''), m.created_at desc
  ), afspraak as (
    select distinct on (lower(btrim(a.client_email)))
           lower(btrim(a.client_email)) as em, a.client_name as name, a.client_phone as phone
      from public.appointments a
     where a.owner_id = auth.uid()
       and lower(btrim(a.client_email)) in (select em from mis)
     order by lower(btrim(a.client_email)),
              (coalesce(btrim(a.client_phone), '') = ''), a.date desc
  ), lijst as (
    select mis.em as email,
           coalesce(nullif(nullif(btrim(k.name), ''), '—'), nullif(nullif(btrim(a.name), ''), '—'), '') as name,
           coalesce(nullif(btrim(k.phone), ''), nullif(btrim(a.phone), ''), '') as phone,
           -- Aanhef voor WhatsApp: bij een zakelijke klant de contactpersoon.
           case when k.zakelijk then coalesce(btrim(k.contact_name), '') else null end as contact
      from mis
      left join kaart k on k.em = mis.em
      left join afspraak a on a.em = mis.em
     where (k.em is not null or a.em is not null)
       and not coalesce(k.hidden, false)
  )
  select coalesce(jsonb_agg(jsonb_build_object('email', email, 'name', name, 'phone', phone, 'greet', coalesce(contact, name))
                            order by (name = ''), lower(name), email), '[]'::jsonb)
    from lijst;
$function$;
revoke all on function public.newsletter_undelivered() from public, anon;
grant execute on function public.newsletter_undelivered() to authenticated;

-- Voor de beheerder: de nieuwsbrieven van de laatste 90 dagen met hoeveel er
-- verstuurd en teruggekomen zijn. Alleen aantallen, geen adressen van klanten.
create or replace function public.admin_newsletters()
 returns table(id uuid, owner_id uuid, business_name text, subject text, status text, paused_reason text,
               total integer, skipped integer, sent integer, failed integer, bounced integer, suppressed integer,
               complained integer, parts_done integer, parts_total integer, created_at timestamptz,
               next_part_at timestamptz, finished_at timestamptz, checked_at timestamptz)
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return query
  select c.id, c.owner_id, p.business_name::text, c.subject, c.status, c.paused_reason,
         c.total, c.skipped, c.sent, c.failed, c.bounced,
         (select count(*)::integer from public.newsletter_recipients r where r.campaign_id = c.id and r.delivery = 'suppressed'),
         c.complained, c.parts_done, c.parts_total, c.created_at,
         c.next_part_at, c.finished_at, c.checked_at
    from public.newsletter_campaigns c
    join public.profiles p on p.id = c.owner_id
   where c.status <> 'preparing'
     and c.created_at > now() - interval '90 days'
     and not coalesce(p.is_demo, false)
   order by c.created_at desc, c.id desc
   limit 100;
end $function$;
revoke all on function public.admin_newsletters() from public, anon;
grant execute on function public.admin_newsletters() to authenticated;
