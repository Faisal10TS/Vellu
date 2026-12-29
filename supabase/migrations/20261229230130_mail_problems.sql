-- Gewone mails die niet aankomen (29-12-2026, verzoek Faisal). Bevestigingen,
-- herinneringen, facturen: kwam er een terug, dan merkte niemand dat en miste de
-- klant haar afspraak. check-mail-delivery vraagt elk uur bij Resend na wat er
-- met de mails gebeurde en houdt hier per ADRES bij of het werkt. Eén rij = een
-- adres waar de nieuwste mail niet aankwam; komt er later wel een aan, dan gaat
-- de rij weg. Nieuwsbrieven tellen mee: ook dan is het adres fout.
--   bounced     teruggekomen (adres bestaat niet, mailbox vol, geweigerd)
--   suppressed  door Resend tegengehouden: dit adres kwam al eerder terug
--   unusable    nooit verstuurd, het adres kan niet werken (alleen uit de
--               nieuwsbrieven van vóór deze tabel)
-- "failed" van Resend staat er bewust niet bij: dat is meestal een storing of
-- een limiet aan onze kant, en dan is het adres van de klant gewoon goed.
create table if not exists public.mail_problems (
  id bigint generated always as identity primary key,
  email text not null unique check (email = lower(btrim(email)) and email <> ''),
  outcome text not null check (outcome in ('bounced', 'suppressed', 'unusable')),
  failed_at timestamptz not null,
  updated_at timestamptz not null default now()
);
alter table public.mail_problems enable row level security;
revoke all on table public.mail_problems from public, anon, authenticated;
comment on table public.mail_problems is 'E-mailadressen waar de nieuwste mail niet aankwam. Alleen via my_mail_problems en admin_mail_problems.';

-- "Geregeld" (of WhatsApp geopend) door de salon: dan staat de klant 90 dagen
-- niet meer op het dashboard, op geen enkel apparaat. Bij de afspraak blijft de
-- melding wel staan.
create table if not exists public.mail_problem_handled (
  id bigint generated always as identity primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email <> ''),
  handled_at timestamptz not null default now(),
  unique (owner_id, email)
);
alter table public.mail_problem_handled enable row level security;
revoke all on table public.mail_problem_handled from public, anon, authenticated;
comment on table public.mail_problem_handled is 'Klanten zonder werkende mail die de salon heeft afgehandeld. Alleen via mail_problem_done en my_mail_problems.';

-- Een adres dat Resend meteen weigert (een letter met een accent, een spatie):
-- daarvan komt nooit een uitkomst terug. Zonder @ is het geen adres ("." voor
-- een inloopklant) en dus ook geen probleem.
create or replace function public.mail_address_broken(p_email text)
 returns boolean
 language sql
 immutable
 set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(p_email, '') like '%@%'
     and lower(btrim(p_email)) !~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]{2,}$';
$function$;
revoke all on function public.mail_address_broken(text) from public, anon, authenticated;

-- Wat de nieuwsbrieven al wisten.
insert into public.mail_problems (email, outcome, failed_at)
select distinct on (lower(btrim(r.email))) lower(btrim(r.email)), r.delivery, coalesce(r.attempted_at, c.created_at)
  from public.newsletter_recipients r
  join public.newsletter_campaigns c on c.id = r.campaign_id
 where r.delivery in ('bounced', 'suppressed', 'unusable') and btrim(coalesce(r.email, '')) <> ''
 order by lower(btrim(r.email)), coalesce(r.attempted_at, c.created_at) desc
on conflict (email) do nothing;

-- Uitkomsten vastleggen, alleen voor check-mail-delivery. p_rows: per adres de
-- nieuwste uitkomst, [{email, outcome (null = aangekomen), at}]. Een oudere
-- uitkomst overschrijft nooit een nieuwere.
create or replace function public.record_mail_outcomes(p_rows jsonb)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_n integer;
begin
  delete from public.mail_problems m
   using jsonb_to_recordset(p_rows) as x(email text, outcome text, at timestamptz)
   where x.outcome is null and m.email = lower(btrim(x.email)) and m.failed_at < x.at;
  insert into public.mail_problems as m (email, outcome, failed_at)
  select distinct on (lower(btrim(x.email))) lower(btrim(x.email)), x.outcome, x.at
    from jsonb_to_recordset(p_rows) as x(email text, outcome text, at timestamptz)
   where x.outcome in ('bounced', 'suppressed') and btrim(coalesce(x.email, '')) <> '' and x.at is not null
   order by lower(btrim(x.email)), x.at desc
  on conflict (email) do update
     set outcome = excluded.outcome, failed_at = excluded.failed_at, updated_at = now()
   where excluded.failed_at >= m.failed_at;
  -- Een jaar niets meer naar gestuurd: dan weten we het niet meer.
  delete from public.mail_problems where failed_at < now() - interval '365 days';
  select count(*) into v_n from public.mail_problems;
  return v_n;
end $function$;
revoke all on function public.record_mail_outcomes(jsonb) from public, anon, authenticated;
grant execute on function public.record_mail_outcomes(jsonb) to service_role;

-- Voor de salon: de adressen van haar eigen komende afspraken waar mail niet
-- aankomt, [{email, done}]. Alleen adressen die ze zelf al heeft; de app zoekt
-- de afspraak erbij.
create or replace function public.my_mail_problems()
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  with adres as (
    select distinct lower(btrim(a.client_email)) as email
      from public.appointments a
     where a.owner_id = auth.uid()
       and a.date >= current_date - 1
       and not coalesce(a.is_sale, false)
       and a.status in ('confirmed', 'pending_payment')
       and a.client_email like '%@%'
  )
  select coalesce(jsonb_agg(jsonb_build_object('email', d.email, 'done', h.id is not null) order by d.email), '[]'::jsonb)
    from adres d
    left join public.mail_problems m on m.email = d.email
    left join public.mail_problem_handled h
      on h.owner_id = auth.uid() and h.email = d.email and h.handled_at > now() - interval '90 days'
   where m.id is not null or public.mail_address_broken(d.email);
$function$;
revoke all on function public.my_mail_problems() from public, anon;
grant execute on function public.my_mail_problems() to authenticated;

-- "Geregeld": alleen voor een klant van de salon zelf.
create or replace function public.mail_problem_done(p_email text)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if auth.uid() is null or not exists (
    select 1 from public.appointments a where a.owner_id = auth.uid() and lower(btrim(a.client_email)) = v_email and v_email <> ''
  ) then return false; end if;
  insert into public.mail_problem_handled as h (owner_id, email) values (auth.uid(), v_email)
  on conflict (owner_id, email) do update set handled_at = now();
  return true;
end $function$;
revoke all on function public.mail_problem_done(text) from public, anon;
grant execute on function public.mail_problem_done(text) to authenticated;

-- Voor de beheerder, per salon: komende afspraken van klanten die geen mail
-- krijgen, hoeveel klanten in totaal, en welke adressen van de salon zelf niet
-- werken ('salon', 'account', 'login'). Alleen aantallen, geen adressen.
create or replace function public.admin_mail_problems()
 returns table(owner_id uuid, business_name text, upcoming integer, clients integer, salon_mail text)
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return query
  with afspraak as (
    select a.owner_id as salon, lower(btrim(a.client_email)) as email,
           (a.date >= current_date and a.status in ('confirmed', 'pending_payment') and not coalesce(a.is_sale, false)) as komend
      from public.appointments a
      left join public.mail_problems m on m.email = lower(btrim(a.client_email))
     where m.id is not null or public.mail_address_broken(a.client_email)
  ), klant as (
    select afspraak.salon, afspraak.email from afspraak
    union
    select c.owner_id, lower(btrim(c.email))
      from public.manual_clients c
      left join public.mail_problems m on m.email = lower(btrim(c.email))
     where not coalesce(c.hidden, false)
       and (m.id is not null or public.mail_address_broken(c.email))
  ), eigen as (
    select x.salon, string_agg(x.welk, ',' order by x.nr) as welke
      from (select p.id as salon, w.nr, w.welk, w.adres
              from public.profiles p
              left join auth.users u on u.id = p.id
              cross join lateral (values (1, 'salon', p.salon_email::text), (2, 'account', p.email::text), (3, 'login', u.email::text)) as w(nr, welk, adres)) x
     where exists (select 1 from public.mail_problems m where m.email = lower(btrim(x.adres)))
     group by x.salon
  ), per_salon as (
    select p.id, p.business_name::text as naam,
           (select count(*)::integer from afspraak a where a.salon = p.id and a.komend) as komend,
           (select count(*)::integer from klant k where k.salon = p.id) as klanten,
           (select e.welke from eigen e where e.salon = p.id) as zelf
      from public.profiles p
     where not coalesce(p.is_demo, false)
       and p.deactivated_at is null
       and p.id in (select salon from klant union select salon from eigen)
  )
  select s.id, s.naam, s.komend, s.klanten, s.zelf from per_salon s
   order by (s.zelf is null), s.komend desc, s.klanten desc, s.naam;
end $function$;
revoke all on function public.admin_mail_problems() from public, anon;
grant execute on function public.admin_mail_problems() to authenticated;
