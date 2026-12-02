-- Eerdere blokkades opruimen (02-12-2026). TTNB had in Instellingen →
-- Planning & boekingen "Toon eerdere blokkades (85)" en moest ze één voor één
-- verwijderen. Nu:
--   1. een knop "Verwijder alle eerdere blokkades" (en hetzelfde voor
--      uitzonderingsdagen), via delete_my_past_blocks;
--   2. per salon een schakelaar profiles.auto_delete_past_blocks (standaard
--      uit): voorbije blokkades gaan vanzelf weg. pg_cron
--      past-blocks-cleanup-hourly draait elk uur op :40 (purge_past_blocks_cron)
--      en rekent "vandaag" per salon in de eigen tijdzone, dus in elke
--      tijdzone gaat een blokkade kort na middernacht (salontijd) weg.
--
-- "Eerder" is precies wat de lijst in OwnerApp zo noemt: een blokkade
-- (een reeks aaneengesloten dagen met dezelfde medewerker, tijden, reden en
-- hetzelfde aanmaakmoment; bij de oude JSON-blokkades dezelfde from/to/
-- medewerker, of één dag bij een tijdblok) is voorbij als de LAATSTE dag vóór
-- vandaag ligt, in de tijdzone van de salon (salon_tz_of). Een reeks die
-- vandaag of later doorloopt blijft dus helemaal staan, ook haar dagen van
-- vóór vandaag. Uitzonderingsdagen staan los per dag: voorbij als de datum
-- vóór vandaag ligt.
-- Nooit geraakt: blokkades per dienst (service_id) en terugkerende
-- blokkades per weekdag (weekday), en salons die gedeactiveerd zijn.

alter table public.profiles add column if not exists auto_delete_past_blocks boolean not null default false;
comment on column public.profiles.auto_delete_past_blocks is
  'Salon wil voorbije blokkades automatisch verwijderd (pg_cron past-blocks-cleanup-hourly → purge_past_blocks_cron, kort na middernacht salontijd). Standaard uit; de app slaat de schakelaar direct op.';

-- Datumsleutel uit day_overrides veilig omzetten: een rare sleutel mag de
-- opruimronde niet laten vallen, die blijft gewoon staan.
create or replace function public.try_iso_date(p text)
 returns date
 language plpgsql
 immutable
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  return p::date;
exception when others then
  return null;
end
$function$;
revoke all on function public.try_iso_date(text) from public, anon, authenticated;

-- De kern, voor één salon. p_what: 'blocks' of 'exceptions'. Met p_dry_run
-- alleen tellen. Geeft terug: groups (zoals de lijst ze telt), row_ids
-- (staff_day_overrides, bij echt verwijderen: wat er werkelijk weg is) en
-- json_keys (profiles.day_overrides), zodat de app precies die uit haar eigen
-- staat kan halen.
create or replace function public.past_blocks_purge(p_owner uuid, p_what text, p_dry_run boolean)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_today date := (now() at time zone public.salon_tz_of(p_owner))::date;
  v_row_ids uuid[] := '{}';
  v_json_keys text[] := '{}';
  v_row_groups int := 0;
  v_json_groups int := 0;
  v_overrides jsonb;
begin
  if p_what is null or p_what not in ('blocks', 'exceptions') then
    raise exception 'past_blocks_purge: onbekend soort %', p_what;
  end if;
  -- Alleen een object heeft datumsleutels; iets anders (null, array) telt als leeg,
  -- anders valt jsonb_each om. Bij echt verwijderen de salonrij vastzetten tot
  -- het einde van de transactie: een gelijktijdige opslag van day_overrides
  -- wacht dan, zodat de sleutels die we hier kiezen nog kloppen bij het wissen.
  -- FOR NO KEY UPDATE (zelfde slot als de update hieronder) en niet FOR
  -- UPDATE: nieuwe boekingen/rijen van deze salon (foreign key naar profiles)
  -- hoeven daar dan niet op te wachten.
  if p_dry_run then
    select case when jsonb_typeof(day_overrides) = 'object' then day_overrides else '{}'::jsonb end
      into v_overrides from public.profiles where id = p_owner;
  else
    select case when jsonb_typeof(day_overrides) = 'object' then day_overrides else '{}'::jsonb end
      into v_overrides from public.profiles where id = p_owner for no key update;
  end if;
  if not found then
    return jsonb_build_object('groups', 0, 'row_ids', '[]'::jsonb, 'json_keys', '[]'::jsonb);
  end if;

  if p_what = 'blocks' then
    -- Rijen: zelfde groepering als de lijst (medewerker, tijden, reden,
    -- aanmaakmoment), reeksen van aaneengesloten dagen via date - dense_rank.
    with r as (
      select s.id, s.date,
             concat_ws('|', coalesce(s.staff_id::text, ''), coalesce(s.block_time_start::text, ''),
                       coalesce(s.block_time_end::text, ''), coalesce(s.reason, ''), coalesce(s.created_at::text, s.id::text)) as gk
        from public.staff_day_overrides s
       where s.owner_id = p_owner and s.date is not null
         and s.service_id is null and s.weekday is null
         and coalesce(s.kind, 'block') = 'block'
    ), isl as (
      select id, date, gk, date - (dense_rank() over (partition by gk order by date))::int as island from r
    ), runs as (
      select id, gk, island, max(date) over (partition by gk, island) as run_end from isl
    )
    select coalesce(array_agg(id), '{}'), count(distinct gk || '#' || island::text)
      into v_row_ids, v_row_groups
      from runs where run_end < v_today;

    -- Oude JSON-blokkades: tijdblok = één dag; dagblok = zelfde from/to/
    -- medewerker, weer in reeksen van aaneengesloten dagen.
    with j as (
      select e.key, public.try_iso_date(e.key) as d,
             case when nullif(e.value->>'block_time_start', '') is not null then 't|' || e.key
                  else 'd|' || coalesce(nullif(e.value->>'from', ''), e.key) || '|' || coalesce(e.value->>'to', '') || '|' || coalesce(e.value->>'staff_id', '') end as gk
        from jsonb_each(v_overrides) e
       where jsonb_typeof(e.value) = 'object' and e.value->>'type' = 'blocked'
    ), isl as (
      select key, d, gk, d - (dense_rank() over (partition by gk order by d))::int as island from j where d is not null
    ), runs as (
      select key, gk, island, max(d) over (partition by gk, island) as run_end from isl
    )
    select coalesce(array_agg(key), '{}'), count(distinct gk || '#' || island::text)
      into v_json_keys, v_json_groups
      from runs where run_end < v_today;
  else
    select coalesce(array_agg(s.id), '{}'), count(*)
      into v_row_ids, v_row_groups
      from public.staff_day_overrides s
     where s.owner_id = p_owner and s.kind = 'exception' and s.date < v_today
       and s.service_id is null and s.weekday is null;
    select coalesce(array_agg(e.key), '{}'), count(*)
      into v_json_keys, v_json_groups
      from jsonb_each(v_overrides) e
     where jsonb_typeof(e.value) = 'object' and e.value->>'type' = 'exception'
       and public.try_iso_date(e.key) < v_today;
  end if;

  if not p_dry_run then
    if cardinality(v_row_ids) > 0 then
      -- De filters nog een keer: een rij die intussen is gewijzigd (andere
      -- datum, dienst, wekelijks, ander soort) blijft staan. row_ids wordt wat
      -- er echt weg is.
      with d as (
        delete from public.staff_day_overrides s
         where s.owner_id = p_owner and s.id = any(v_row_ids)
           and s.date < v_today and s.service_id is null and s.weekday is null
           and case when p_what = 'blocks' then coalesce(s.kind, 'block') = 'block' else s.kind = 'exception' end
        returning s.id
      )
      select coalesce(array_agg(id), '{}') into v_row_ids from d;
    end if;
    if cardinality(v_json_keys) > 0 then
      -- In SQL op de huidige waarde (rij staat vast, zie boven).
      update public.profiles set day_overrides = day_overrides - v_json_keys
       where id = p_owner and jsonb_typeof(day_overrides) = 'object';
    end if;
  end if;

  return jsonb_build_object(
    'groups', v_row_groups + v_json_groups,
    'row_ids', to_jsonb(v_row_ids),
    'json_keys', to_jsonb(v_json_keys),
    'today', to_char(v_today, 'YYYY-MM-DD'));
end
$function$;
revoke all on function public.past_blocks_purge(uuid, text, boolean) from public, anon, authenticated;

-- Voor de knop in Instellingen: alleen je eigen salon, en alleen als die
-- actief is. p_owner moet gelijk zijn aan de ingelogde gebruiker (zelfde
-- regel als de update op profiles), anders een fout in plaats van stil niets.
create or replace function public.delete_my_past_blocks(p_owner uuid, p_what text, p_dry_run boolean default false)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is null or p_owner is distinct from auth.uid() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_owner and deactivated_at is null) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return public.past_blocks_purge(p_owner, p_what, coalesce(p_dry_run, false));
end
$function$;
revoke all on function public.delete_my_past_blocks(uuid, text, boolean) from public, anon;
grant execute on function public.delete_my_past_blocks(uuid, text, boolean) to authenticated;

-- Opruimronde (elk uur): alleen salons met de schakelaar aan en niet
-- gedeactiveerd; alleen blokkades (de schakelaar gaat over blokkades). Een
-- fout bij één salon stopt de rest niet. Schrijft naar cron_health
-- (past-blocks-cleanup), zodat de job in het admin-dashboard en de
-- cron-watchdog staat: alles mis = error, een deel mis = degraded.
create or replace function public.purge_past_blocks_cron()
 returns integer
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  r record;
  v_res jsonb;
  v_items int := 0;
  v_tried int := 0;
  v_errors int := 0;
  v_failed text := '';
  v_last_error text;
  v_t0 timestamptz := clock_timestamp();
begin
  for r in select id from public.profiles where auto_delete_past_blocks is true and deactivated_at is null loop
    v_tried := v_tried + 1;
    begin
      v_res := public.past_blocks_purge(r.id, 'blocks', false);
      v_items := v_items + coalesce((v_res->>'groups')::int, 0);
    exception when others then
      v_errors := v_errors + 1;
      v_failed := v_failed || case when v_failed = '' then '' else ', ' end || r.id::text;
      v_last_error := sqlerrm;
    end;
  end loop;
  begin
    insert into public.cron_health (job_name, status, duration_ms, items_processed, error_message)
    values ('past-blocks-cleanup',
            case when v_errors = 0 then 'success' when v_errors = v_tried then 'error' else 'degraded' end,
            (extract(epoch from clock_timestamp() - v_t0) * 1000)::int, v_items,
            case when v_errors = 0 then null
                 else left(v_errors || '/' || v_tried || ' salon(s): ' || coalesce(v_last_error, '') || ' [' || v_failed || ']', 500) end);
  exception when others then
    null; -- logtabel mag de opruimronde nooit laten falen
  end;
  return v_items;
end
$function$;
revoke all on function public.purge_past_blocks_cron() from public, anon, authenticated;

-- Elk uur op :40 (andere jobs draaien op :00, :20 en :25). "Vandaag" is per
-- salon de eigen datum, dus een blokkade van gisteren gaat in elke tijdzone
-- binnen het eerste uur na middernacht weg.
select cron.schedule('past-blocks-cleanup-hourly', '40 * * * *', $$select public.purge_past_blocks_cron()$$);
