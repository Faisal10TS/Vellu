-- Eén review per bezoekdag (03-12-2026).
--
-- Een klant die op één dag bij twee teamleden komt, heeft vaak twee losse
-- afspraken (09:00 bij de een, 11:30 bij de ander). Tot nu toe kreeg ze dan
-- twee reviewmails met elk een eigen link, en telde haar review alleen voor
-- het teamlid van de link waarop ze tikte. Voortaan is een review van een
-- BEZOEKDAG: zelfde salon, zelfde datum, zelfde klant. "Zelfde klant" =
-- zelfde e-mailadres (zonder hoofdletters/spaties) EN zelfde voornaam: een
-- moeder die haar dochter onder haar eigen adres boekt, blijven twee klanten
-- met elk een eigen mail en review (zoals vóór vandaag). Het formulier vraagt
-- sterren voor iedereen die de klant die dag hielp, en één review sluit de
-- hele dag af (ook links die al los verstuurd waren).
--
-- De link zelf blijft aan één afspraak hangen (unieke index op
-- review_tokens.appointment_id); welke afspraken er nog meer bij die dag
-- horen, en of de dag al beoordeeld is, rekent de server telkens opnieuw uit.
-- Er wordt dus niets op de andere afspraken gestempeld: wordt een van hen
-- later naar een andere dag verzet, dan neemt hij geen "al beoordeeld" mee.
-- Wie er beoordeeld wordt, komt nog steeds uit de afspraken, nooit uit het
-- formulier.

-- 0. De sleutels van een klant, net als in send-followups en
--    request-review-link: e-mail getrimd en in kleine letters; voornaam = het
--    eerste woord van de naam, in kleine letters (leeg mag).
create function public.review_day_mail_key(p_email text)
returns text
language sql
immutable
set search_path to 'public', 'pg_temp'
as $$
  select lower(regexp_replace(coalesce(p_email, ''), '^\s+|\s+$', '', 'g'))
$$;

create function public.review_day_name_key(p_name text)
returns text
language sql
immutable
set search_path to 'public', 'pg_temp'
as $$
  select lower(split_part(regexp_replace(regexp_replace(coalesce(p_name, ''), '^\s+|\s+$', '', 'g'), '\s+', ' ', 'g'), ' ', 1))
$$;

-- 1. ALLE afspraken van de bezoekdag van een afspraak, welke status ook: daar
--    kijkt "is deze dag al beoordeeld?" naar. Zonder e-mailadres alleen de
--    afspraak zelf. Volgorde: op tijd.
create function public.review_day_all(p_appointment uuid)
returns uuid[]
language sql
stable
set search_path to 'public', 'pg_temp'
as $$
  with a as (
    select ap.id, ap.owner_id, ap.date,
           public.review_day_mail_key(ap.client_email) as em,
           public.review_day_name_key(ap.client_name) as nk
      from public.appointments ap
     where ap.id = p_appointment
  ), day as (
    select a.id from a
    union
    select b.id
      from a
      join public.appointments b
        on b.owner_id = a.owner_id
       and b.date = a.date
       and a.em <> ''
       and public.review_day_mail_key(b.client_email) = a.em
       and public.review_day_name_key(b.client_name) = a.nk
  )
  select coalesce(array_agg(ap.id order by lpad(coalesce(substring(ap.time from '^\s*(\d{1,2}:\d{2})'), '99:99'), 5, '0'), ap.id), '{}'::uuid[])
    from day d
    join public.appointments ap on ap.id = d.id
$$;

-- 2. De afspraken van die dag die meetellen voor de sterren: geen
--    kassaverkoop (ook niet een oude zonder is_sale-vlag: geen dienst, geen
--    duur, wel producten), niet geannuleerd of no-show. Dat geldt ook voor de
--    afspraak van de link zelf; blijft er dan niets over, dan alleen die
--    afspraak (een losse afspraak werkt dus als vóór vandaag).
create function public.review_day_appointments(p_appointment uuid)
returns uuid[]
language sql
stable
set search_path to 'public', 'pg_temp'
as $$
  with rated as (
    select d.id, d.ord
      from unnest(public.review_day_all(p_appointment)) with ordinality d(id, ord)
      join public.appointments b on b.id = d.id
     where coalesce(b.is_sale, false) = false
       and coalesce(b.status, '') not in ('cancelled', 'no_show')
       and not coalesce(b.service_id is null
                        and coalesce(b.service_duration, 0) = 0
                        and jsonb_typeof(b.products) = 'array'
                        and jsonb_array_length(b.products) > 0, false)
  )
  select case when exists (select 1 from rated)
              then (select array_agg(r.id order by r.ord) from rated r)
              else array_remove(array[(select ap.id from public.appointments ap where ap.id = p_appointment)], null)
         end
$$;

-- 3. Iedereen die de klant die dag hielp: appointment_staff_ids van elke
--    afspraak uit 2, ieder één keer, in de volgorde van de dag.
create function public.review_day_staff_ids(p_appointment uuid)
returns uuid[]
language sql
stable
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(array_agg(f.sid order by f.ord_a, f.ord_s, f.sid), '{}'::uuid[])
    from (
      select distinct on (x.sid) x.sid, d.ord as ord_a, x.ord as ord_s
        from unnest(public.review_day_appointments(p_appointment)) with ordinality d(id, ord)
        cross join lateral unnest(public.appointment_staff_ids(d.id)) with ordinality x(sid, ord)
       order by x.sid, d.ord, x.ord
    ) f
$$;

-- 4. Is deze bezoekdag al beoordeeld? Een review op een van de afspraken uit
--    1, of een ingewisselde link van een van die afspraken (dat vangt ook een
--    review die de eigenaar daarna verwijderde, net als request-review-link).
create function public.review_day_reviewed(p_day uuid[])
returns boolean
language sql
stable
set search_path to 'public', 'pg_temp'
as $$
  select exists (select 1 from public.reviews r where r.appointment_id = any(p_day))
      or exists (select 1 from public.review_tokens t where t.appointment_id = any(p_day) and t.used_at is not null)
$$;

revoke all on function public.review_day_mail_key(text) from public, anon, authenticated;
revoke all on function public.review_day_name_key(text) from public, anon, authenticated;
revoke all on function public.review_day_all(uuid) from public, anon, authenticated;
revoke all on function public.review_day_appointments(uuid) from public, anon, authenticated;
revoke all on function public.review_day_staff_ids(uuid) from public, anon, authenticated;
revoke all on function public.review_day_reviewed(uuid[]) from public, anon, authenticated;
grant execute on function public.review_day_mail_key(text) to service_role;
grant execute on function public.review_day_name_key(text) to service_role;
grant execute on function public.review_day_all(uuid) to service_role;
grant execute on function public.review_day_appointments(uuid) to service_role;
grant execute on function public.review_day_staff_ids(uuid) to service_role;
grant execute on function public.review_day_reviewed(uuid[]) to service_role;

-- 5. review_token_info: sterren voor iedereen van de bezoekdag, en "used" als
--    de dag al via een andere link beoordeeld is (dat gaat vóór "verlopen":
--    een nieuwe link opvragen heeft dan geen zin). Lukt het uitrekenen van de
--    dag niet, dan alleen deze afspraak, zoals vóór vandaag (met een warning
--    in de log, zodat dat niet stil gebeurt).
create or replace function public.review_token_info(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_tok   public.review_tokens%rowtype;
  v_all   uuid[];
  v_staff jsonb := '[]'::jsonb;
begin
  select * into v_tok from public.review_tokens where token = p_token;
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  if v_tok.used_at is not null then return jsonb_build_object('status', 'used'); end if;

  begin
    v_all := public.review_day_all(v_tok.appointment_id);
  exception when others then
    raise warning 'review_token_info: bezoekdag niet uit te rekenen voor afspraak %: %', v_tok.appointment_id, sqlerrm;
    v_all := array_remove(array[v_tok.appointment_id], null);
  end;
  if public.review_day_reviewed(v_all) then return jsonb_build_object('status', 'used'); end if;
  if v_tok.expires_at < now() then return jsonb_build_object('status', 'expired'); end if;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('id', sm.id, 'name', sm.name, 'avatar_url', sm.avatar_url) order by x.ord), '[]'::jsonb)
      into v_staff
      from unnest(public.review_day_staff_ids(v_tok.appointment_id)) with ordinality x(sid, ord)
      join public.staff_members sm on sm.id = x.sid;
  exception when others then
    raise warning 'review_token_info: teamleden niet uit te rekenen voor afspraak %: %', v_tok.appointment_id, sqlerrm;
    v_staff := '[]'::jsonb;
  end;

  return jsonb_build_object('status', 'ok', 'staff', v_staff);
end;
$$;

-- 6. submit_review: de review telt voor de hele bezoekdag. Eén slot per dag
--    (salon + datum + adres + voornaam), zodat twee links van dezelfde dag
--    tegelijk insturen nooit twee reviews geeft; daarna nog het slot op de
--    link zelf (dubbele tap). Daarna is de dag beoordeeld: elke andere link
--    van die dag geeft "used" (uitgerekend, niet gestempeld).
--    Verder als op 02-12: per teamlid een geldige 1..5 uit p_staff_ratings,
--    anders p_rating; salongetal = afgerond gemiddelde als er sterren per
--    teamlid kwamen; mislukt het koppelen, dan blijft de review toch bewaard.
create or replace function public.submit_review(p_token text, p_rating integer, p_comment text default null,
                                                p_anonymous boolean default false, p_staff_ratings jsonb default null)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_tok     public.review_tokens%rowtype;
  v_key     text;
  v_all     uuid[];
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

  select coalesce(a.owner_id::text || '|' || a.date::text || '|'
                    || nullif(public.review_day_mail_key(a.client_email), '') || '|'
                    || public.review_day_name_key(a.client_name),
                  'token|' || t.token)
    into v_key
    from public.review_tokens t
    left join public.appointments a on a.id = t.appointment_id
   where t.token = p_token;
  if not found then raise exception 'invalid_token'; end if;
  perform pg_advisory_xact_lock(hashtextextended('submit_review|' || v_key, 0));

  select * into v_tok from public.review_tokens where token = p_token for update;
  if not found then raise exception 'invalid_token'; end if;
  if v_tok.used_at is not null then raise exception 'token_used'; end if;

  begin
    v_all := public.review_day_all(v_tok.appointment_id);
  exception when others then
    raise warning 'submit_review: bezoekdag niet uit te rekenen voor afspraak %: %', v_tok.appointment_id, sqlerrm;
    v_all := array_remove(array[v_tok.appointment_id], null);
  end;
  if public.review_day_reviewed(v_all) then raise exception 'token_used'; end if;
  if v_tok.expires_at < now() then raise exception 'token_expired'; end if;

  -- Naam uit de afspraak, niet uit het formulier.
  select nullif(btrim(a.client_name), '') into v_name
    from public.appointments a where a.id = v_tok.appointment_id;
  v_name := coalesce(v_name, split_part(v_tok.client_email, '@', 1));

  begin
    v_staff := coalesce(public.review_day_staff_ids(v_tok.appointment_id), '{}'::uuid[]);
  exception when others then
    raise warning 'submit_review: teamleden niet uit te rekenen voor afspraak %: %', v_tok.appointment_id, sqlerrm;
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

-- 7. De link van een bezoekdag hangt aan één afspraak (de eerste van de dag).
--    Wordt juist die afspraak verzet of verwijderd voordat de klant de review
--    schreef, dan verhuist de link naar de eerstvolgende afspraak van die dag
--    die nog geen link heeft: de mail noemde de hele dag, dus de link moet
--    bij die dag blijven, en niet meeverhuizen of verdwijnen. Een verzette
--    afspraak krijgt dan later zijn eigen mail voor de nieuwe datum (de
--    bestaande regel van 19-10). Gaat hier iets mis, dan nooit het verzetten
--    of verwijderen zelf tegenhouden.
create function public.review_token_follow_day(p_from uuid, p_owner uuid, p_date date, p_email text, p_name text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_to uuid;
begin
  if p_from is null or public.review_day_mail_key(p_email) = '' then return; end if;
  if not exists (select 1 from public.review_tokens t where t.appointment_id = p_from and t.used_at is null) then return; end if;
  select b.id into v_to
    from public.appointments b
   where b.owner_id = p_owner
     and b.date = p_date
     and b.id <> p_from
     and public.review_day_mail_key(b.client_email) = public.review_day_mail_key(p_email)
     and public.review_day_name_key(b.client_name) = public.review_day_name_key(p_name)
     and coalesce(b.is_sale, false) = false
     and coalesce(b.status, '') not in ('cancelled', 'no_show')
     and not coalesce(b.service_id is null
                      and coalesce(b.service_duration, 0) = 0
                      and jsonb_typeof(b.products) = 'array'
                      and jsonb_array_length(b.products) > 0, false)
     and not exists (select 1 from public.review_tokens t where t.appointment_id = b.id)
   order by lpad(coalesce(substring(b.time from '^\s*(\d{1,2}:\d{2})'), '99:99'), 5, '0'), b.id
   limit 1;
  if v_to is null then return; end if;
  update public.review_tokens set appointment_id = v_to
   where appointment_id = p_from and used_at is null;
end;
$$;
revoke all on function public.review_token_follow_day(uuid, uuid, date, text, text) from public, anon, authenticated;
grant execute on function public.review_token_follow_day(uuid, uuid, date, text, text) to service_role;

-- Verzetten: eerst de link bij de oude dag laten, dan de regel van 19-10
-- (ongewijzigd): heeft de verzette afspraak zelf geen review en geen
-- ingewisselde link, dan komt de reviewmail opnieuw na de nieuwe datum.
create or replace function public.tg_appointments_followup_reset_on_move()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_time  text;
  v_visit timestamptz;
begin
  begin
    perform public.review_token_follow_day(old.id, old.owner_id, old.date, old.client_email, old.client_name);
  exception when others then
    raise warning 'followup_reset_on_move: link niet bij de oude dag gehouden voor %: %', old.id, sqlerrm;
  end;

  if new.date > old.date
     and new.date >= current_date - 3
     and coalesce(old.followup_sent, false)
     and coalesce(new.followup_sent, false)
     and not exists (select 1 from public.reviews r where r.appointment_id = new.id)
     and not exists (select 1 from public.review_tokens t where t.appointment_id = new.id and t.used_at is not null)
  then
    v_time := coalesce(substring(coalesce(new.time, '') from '^\d{1,2}:\d{2}'), '00:00');
    v_visit := (new.date + v_time::time) at time zone public.salon_tz_of(new.owner_id);
    if (old.followup_sent_at is null and new.date >= current_date)
       or (old.followup_sent_at is not null and old.followup_sent_at < v_visit)
    then
      new.followup_sent := false;
      new.followup_sent_at := null;
      update public.review_tokens t
         set expires_at = greatest(t.expires_at, (new.date + 60)::timestamptz)
       where t.appointment_id = new.id and t.used_at is null;
    end if;
  end if;
  return new;
end $function$;

-- Verwijderen: de link schuift door vóór de cascade hem meeneemt.
create function public.tg_appointments_review_token_keep_on_delete()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  begin
    perform public.review_token_follow_day(old.id, old.owner_id, old.date, old.client_email, old.client_name);
  exception when others then
    raise warning 'review_token_keep_on_delete: link niet bij de dag gehouden voor %: %', old.id, sqlerrm;
  end;
  return old;
end $function$;

create trigger appointments_review_token_keep_on_delete
  before delete on public.appointments
  for each row execute function public.tg_appointments_review_token_keep_on_delete();

-- 8. Oude reviews: kwam de klant die dag ook bij een ander teamlid (een eigen
--    afspraak zonder eigen review), dan telt haar review nu ook voor dat
--    teamlid, met het sterrental van de review (zoals de backfill van 02-12:
--    toen was het één cijfer voor de hele salon). Alleen dagen met precies één
--    review; schreef de klant er twee, dan blijft elk bij de eigen afspraak.
--    Ook niet als een andere afspraak van die dag een ingewisselde link heeft
--    zonder review: dan schreef ze daar een eigen review die later verwijderd
--    is, en ging deze review niet over dat teamlid.
with day_reviews as (
  select r.id as review_id, r.rating, r.created_at, r.appointment_id,
         count(*) over (partition by a.owner_id, a.date,
                                     public.review_day_mail_key(a.client_email),
                                     public.review_day_name_key(a.client_name)) as n
    from public.reviews r
    join public.appointments a on a.id = r.appointment_id
   where public.review_day_mail_key(a.client_email) <> ''
)
insert into public.review_staff (review_id, staff_id, owner_id, rating, created_at)
select d.review_id, s.sid, sm.owner_id, d.rating, coalesce(d.created_at, now())
  from day_reviews d
  cross join lateral unnest(public.review_day_staff_ids(d.appointment_id)) s(sid)
  join public.staff_members sm on sm.id = s.sid
 where d.n = 1
   and not exists (select 1
                     from public.review_tokens t
                    where t.appointment_id = any(public.review_day_all(d.appointment_id))
                      and t.appointment_id <> d.appointment_id
                      and t.used_at is not null)
on conflict (review_id, staff_id) do nothing;
