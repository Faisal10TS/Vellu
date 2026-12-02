-- Reviews per medewerker (02-12-2026).
--
-- Een salon met meerdere medewerkers wil dat klanten per medewerker een
-- beoordeling achterlaten. De review blijft één rij in reviews (één token per
-- afspraak, één opmerking); de sterren per medewerker staan in review_staff.
-- reviews.rating blijft het salongetal: het afgeronde gemiddelde van de
-- sterren per medewerker (bij één medewerker gewoon haar sterren).
--
-- Anoniem blijft anoniem: de boekingspagina koppelt een anonieme review aan
-- niemand, en de medewerkers-app toont bij een anonieme review alleen de maand.

-- 1. Sterren per medewerker. Schrijven gaat alleen via submit_review (security
--    definer); de eigenaar mag lezen. Een definitief verwijderde medewerker
--    neemt haar rijen mee; de review zelf blijft staan.
--    Eigen id-kolom: db-backup sorteert elke tabel op id (backup_table_list
--    neemt nieuwe tabellen vanzelf mee).
create table public.review_staff (
  id         uuid primary key default gen_random_uuid(),
  review_id  uuid not null references public.reviews(id) on delete cascade,
  staff_id   uuid not null references public.staff_members(id) on delete cascade,
  owner_id   uuid not null references public.profiles(id) on delete cascade,
  rating     integer not null check (rating between 1 and 5),
  created_at timestamptz not null default now(),
  unique (review_id, staff_id)
);
create index review_staff_staff_idx on public.review_staff (staff_id);
create index review_staff_owner_idx on public.review_staff (owner_id);
alter table public.review_staff enable row level security;
create policy "Owner reads review_staff" on public.review_staff
  for select to authenticated using (owner_id = auth.uid());
revoke all on public.review_staff from public, anon, authenticated;
grant select on public.review_staff to authenticated;

-- 2. reviews: de eigenaar mocht via "Owner manages reviews" (FOR ALL) ook
--    zelf reviews invoegen en sterren of de anoniem-vlag aanpassen. Geen
--    scherm doet dat; voortaan alleen lezen en verwijderen. Schrijven gaat via
--    submit_review.
drop policy "Owner manages reviews" on public.reviews;
create policy "Owner reads reviews" on public.reviews
  for select to authenticated using (owner_id = auth.uid());
create policy "Owner deletes reviews" on public.reviews
  for delete to authenticated using (owner_id = auth.uid());
revoke insert, update, truncate, references, trigger on public.reviews from anon, authenticated;

-- 3. Wie heeft deze afspraak gedaan? Zelfde regel als get_booked_slots_range:
--    per onderdeel part.staff_id, anders staff_assignments[service_id], anders
--    appointments.staff_id; zonder onderdelen appointments.staff_id. Alleen
--    medewerkers die nog bestaan bij dezelfde salon; Kassa-verkopen tellen niet.
--    Volgorde = eerste onderdeel waarin iemand voorkomt. Elke cast staat achter
--    een regex of jsonb_typeof: rommel in de jsonb mag nooit een fout geven.
create function public.appointment_staff_ids(p_appointment uuid)
returns uuid[]
language sql
stable
set search_path to 'public', 'pg_temp'
as $$
  with a as (
    select ap.id, ap.owner_id, ap.staff_id, ap.staff_assignments as sa,
           case when jsonb_typeof(ap.service_breakdown) = 'array' then ap.service_breakdown else '[]'::jsonb end as sb
      from public.appointments ap
     where ap.id = p_appointment
       and coalesce(ap.is_sale, false) = false
  ), parts as (
    select o.ord::int as ord,
           case when coalesce(o.e ->> 'staff_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  then (o.e ->> 'staff_id')::uuid
                when jsonb_typeof(a.sa) = 'object'
                     and coalesce(a.sa ->> (o.e ->> 'service_id'), '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  then (a.sa ->> (o.e ->> 'service_id'))::uuid
                else a.staff_id end as sid
      from a
      cross join lateral jsonb_array_elements(a.sb) with ordinality o(e, ord)
     where jsonb_typeof(o.e) = 'object'
    union all
    select 0, a.staff_id from a where jsonb_array_length(a.sb) = 0
  ), firsts as (
    select p.sid, min(p.ord) as ord from parts p where p.sid is not null group by p.sid
  )
  select coalesce(array_agg(f.sid order by f.ord, f.sid), '{}'::uuid[])
    from firsts f
    join public.staff_members sm on sm.id = f.sid
    join a on a.owner_id = sm.owner_id
$$;
revoke all on function public.appointment_staff_ids(uuid) from public, anon, authenticated;
grant execute on function public.appointment_staff_ids(uuid) to service_role;

-- 4. Wat het reviewformulier vooraf mag weten: of de link nog geldig is en
--    wie de klant heeft geholpen (naam + foto, zoals op de boekingspagina).
--    Alleen de status als de link niet (meer) bruikbaar is. Nooit naam of
--    e-mail van de klant, geen dienst, datum of prijs.
create function public.review_token_info(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_tok   public.review_tokens%rowtype;
  v_staff jsonb := '[]'::jsonb;
begin
  select * into v_tok from public.review_tokens where token = p_token;
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  if v_tok.used_at is not null then return jsonb_build_object('status', 'used'); end if;
  if v_tok.expires_at < now() then return jsonb_build_object('status', 'expired'); end if;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('id', sm.id, 'name', sm.name, 'avatar_url', sm.avatar_url) order by x.ord), '[]'::jsonb)
      into v_staff
      from unnest(public.appointment_staff_ids(v_tok.appointment_id)) with ordinality x(sid, ord)
      join public.staff_members sm on sm.id = x.sid;
  exception when others then
    v_staff := '[]'::jsonb;
  end;

  return jsonb_build_object('status', 'ok', 'staff', v_staff);
end;
$$;
revoke all on function public.review_token_info(text) from public;
grant execute on function public.review_token_info(text) to anon, authenticated, service_role;

-- 5. submit_review krijgt p_staff_ratings ({"<staff_id>": 1..5}). De oude
--    signatuur moet eerst weg (zonder IF EXISTS: klopt hij niet, dan faalt de
--    migratie in plaats van twee overloads achter te laten). Een oude pagina
--    die vier argumenten stuurt komt via de default gewoon hier uit.
--    Regels: wie er beoordeeld wordt komt uit de afspraak, nooit uit het
--    formulier (vreemde id's tellen niet). Per medewerker telt een geldige
--    waarde 1..5 uit p_staff_ratings, anders p_rating. Stuurde het formulier
--    sterren per medewerker, dan wordt reviews.rating het afgeronde gemiddelde;
--    anders p_rating. Lukt het koppelen niet, dan wordt de review toch bewaard
--    (zonder sterren per medewerker): een klant mag haar review nooit kwijtraken.
drop function public.submit_review(text, integer, text, boolean);
create function public.submit_review(p_token text, p_rating integer, p_comment text default null,
                                     p_anonymous boolean default false, p_staff_ratings jsonb default null)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_tok     public.review_tokens%rowtype;
  v_name    text;
  v_staff   uuid[] := '{}'::uuid[];
  v_sid     uuid;
  v_val     jsonb;
  v_r       integer;
  v_ratings integer[] := '{}'::integer[];
  v_overall integer := p_rating;
  v_review  uuid;
begin
  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'invalid_rating';
  end if;

  -- FOR UPDATE: dubbele tap mag nooit twee reviews opleveren.
  select * into v_tok from public.review_tokens where token = p_token for update;
  if not found then raise exception 'invalid_token'; end if;
  if v_tok.used_at is not null then raise exception 'token_used'; end if;
  if v_tok.expires_at < now() then raise exception 'token_expired'; end if;

  -- Naam uit de afspraak, niet uit het formulier.
  select nullif(btrim(a.client_name), '') into v_name
    from public.appointments a where a.id = v_tok.appointment_id;
  v_name := coalesce(v_name, split_part(v_tok.client_email, '@', 1));

  begin
    v_staff := coalesce(public.appointment_staff_ids(v_tok.appointment_id), '{}'::uuid[]);
  exception when others then
    v_staff := '{}'::uuid[];
  end;

  foreach v_sid in array v_staff loop
    v_r := p_rating;
    if jsonb_typeof(p_staff_ratings) = 'object' then
      v_val := p_staff_ratings -> v_sid::text;
      if jsonb_typeof(v_val) = 'number' and (v_val #>> '{}') ~ '^[1-5]$' then
        v_r := (v_val #>> '{}')::integer;
      end if;
    end if;
    v_ratings := v_ratings || v_r;
  end loop;
  if jsonb_typeof(p_staff_ratings) = 'object' and cardinality(v_ratings) > 0 then
    select round(avg(x))::integer into v_overall from unnest(v_ratings) x;
  end if;

  insert into public.reviews (appointment_id, owner_id, client_name, client_email, rating, comment, anonymous)
  values (v_tok.appointment_id, v_tok.owner_id, v_name,
          lower(btrim(v_tok.client_email)), v_overall,
          nullif(btrim(coalesce(p_comment, '')), ''),
          coalesce(p_anonymous, false))
  returning id into v_review;

  begin
    insert into public.review_staff (review_id, staff_id, owner_id, rating)
    select v_review, s.sid, sm.owner_id, v_ratings[s.i::integer]
      from unnest(v_staff) with ordinality s(sid, i)
      join public.staff_members sm on sm.id = s.sid;
  exception when others then
    raise warning 'submit_review: sterren per medewerker niet opgeslagen voor review %: %', v_review, sqlerrm;
  end;

  update public.review_tokens set used_at = now() where token = p_token;
end;
$$;
revoke all on function public.submit_review(text, integer, text, boolean, jsonb) from public;
grant execute on function public.submit_review(text, integer, text, boolean, jsonb) to anon, authenticated, service_role;

-- 6. Bestaande reviews: de medewerker(s) van hun afspraak met het salongetal.
insert into public.review_staff (review_id, staff_id, owner_id, rating, created_at)
select r.id, s.sid, sm.owner_id, r.rating, coalesce(r.created_at, now())
  from public.reviews r
  cross join lateral unnest(public.appointment_staff_ids(r.appointment_id)) s(sid)
  join public.staff_members sm on sm.id = s.sid
 where r.appointment_id is not null
on conflict (review_id, staff_id) do nothing;

-- 7. Schakelaar van de salon (Instellingen > Team): beoordeling per teamlid op
--    de boekingspagina. Telt alleen bij 2+ actieve teamleden.
alter table public.profiles add column staff_reviews_public boolean not null default true;

-- 8. Publieke view: kolom staff achteraan ([{id, rating}]); null als de salon
--    de schakelaar uit heeft of de review anoniem is. Bestaande kolommen
--    blijven gelijk en op dezelfde plek (create or replace, nooit drop: een
--    nieuwe view krijgt de standaardrechten = schrijven voor authenticated).
--    De left join maakt de view bovendien niet meer automatisch bijwerkbaar.
--    created_at van een ANONIEME review: alleen het maandbegin (UTC), net als
--    in de medewerkers-app; met de exacte dag kon een teamlid haar anonieme
--    review aan een afspraak in haar agenda koppelen.
create or replace view public.public_reviews as
  select r.id,
         r.owner_id,
         case when r.anonymous then null else split_part(btrim(r.client_name), ' '::text, 1) end as client_name,
         r.rating,
         r.comment,
         case when r.anonymous then date_trunc('month', r.created_at, 'UTC') else r.created_at end as created_at,
         r.anonymous,
         case when coalesce(p.staff_reviews_public, true) and not r.anonymous
              then (select jsonb_agg(jsonb_build_object('id', rs.staff_id, 'rating', rs.rating) order by rs.staff_id)
                      from public.review_staff rs where rs.review_id = r.id)
         end as staff
  from public.reviews r
  left join public.profiles p on p.id = r.owner_id;
revoke insert, update, delete, truncate, references, trigger on public.public_reviews from anon, authenticated;
grant select on public.public_reviews to anon, authenticated;

-- 9. Medewerkers-app: alleen je eigen sterren, voor je actieve medewerkersrij
--    (zelfde rij als staff_list_appointments). Naam zoals op de boekingspagina
--    (voornaam, leeg als anoniem). Bij een anonieme review alleen de maand, en
--    binnen de maand na de reviews met datum, op sterren: de plek in de lijst
--    verraadt de dag dan ook niet. id = de review_staff-rij, NIET de review:
--    met de review-id gaf public_reviews de exacte tijd terug.
create function public.staff_my_reviews()
returns table (id uuid, rating integer, comment text, created_at timestamptz, client_name text, anonymous boolean)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with me as (
    select sm.owner_id, sm.id as staff_id
      from public.staff_members sm
      join public.profiles p on p.id = sm.owner_id
     where sm.user_id = auth.uid()
       and auth.uid() is not null
       and sm.active = true
       and p.deactivated_at is null
     limit 1
  )
  select rs.id,
         rs.rating,
         r.comment,
         case when r.anonymous then date_trunc('month', r.created_at, 'UTC') else r.created_at end,
         case when r.anonymous then null else split_part(btrim(r.client_name), ' '::text, 1) end,
         r.anonymous
    from me
    join public.review_staff rs on rs.staff_id = me.staff_id and rs.owner_id = me.owner_id
    join public.reviews r on r.id = rs.review_id
   order by date_trunc('month', r.created_at, 'UTC') desc nulls last,
            r.anonymous,
            case when r.anonymous then null else r.created_at end desc nulls last,
            rs.rating desc,
            rs.id
$$;
revoke all on function public.staff_my_reviews() from public, anon;
grant execute on function public.staff_my_reviews() to authenticated;
