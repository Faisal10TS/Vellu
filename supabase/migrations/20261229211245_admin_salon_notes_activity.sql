-- Beheerpagina (vellu.cc/admin), 29-12-2026: notities per salon, hoe een salon
-- Vellu vond, en hoeveel nieuwe boekingen er binnenkomen vergeleken met normaal.
-- Alles alleen voor de beheerder: de tabel heeft geen policies en geen rechten
-- voor anon/authenticated, de functies kijken eerst naar is_admin().

-- kind 'note'       een notitie; er kunnen er meer zijn
--      'found_via'  hoe de salon Vellu vond; hoogstens één per salon, body is een
--                   vaste sleutel (FOUND_VIA in src/AdminDashboard.jsx)
-- Wordt de salon verwijderd, dan gaan zijn notities mee.
create table if not exists public.admin_salon_notes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'note' check (kind in ('note', 'found_via')),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists admin_salon_notes_owner_idx on public.admin_salon_notes (owner_id, created_at desc);
create unique index if not exists admin_salon_notes_found_via_key on public.admin_salon_notes (owner_id) where kind = 'found_via';
alter table public.admin_salon_notes enable row level security;
revoke all on table public.admin_salon_notes from public, anon, authenticated;

-- Eén jsonb, dus geen grens van 1000 rijen. Nieuwste eerst.
create or replace function public.admin_salon_notes_list()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'owner_id', n.owner_id, 'kind', n.kind, 'body', n.body, 'created_at', n.created_at)
                                    order by n.created_at desc, n.id), '[]'::jsonb)
            from public.admin_salon_notes n);
end $function$;

create or replace function public.admin_salon_note_add(p_owner uuid, p_body text)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_id uuid;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  insert into public.admin_salon_notes (owner_id, kind, body) values (p_owner, 'note', btrim(p_body)) returning id into v_id;
  return v_id;
end $function$;

create or replace function public.admin_salon_note_delete(p_id uuid)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  delete from public.admin_salon_notes n where n.id = p_id and n.kind = 'note';
  return found;
end $function$;

-- Hoe vond deze salon Vellu? Leeg = wissen.
create or replace function public.admin_salon_found_via(p_owner uuid, p_source text)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if coalesce(btrim(p_source), '') = '' then
    delete from public.admin_salon_notes n where n.owner_id = p_owner and n.kind = 'found_via';
    return true;
  end if;
  if p_source not in ('instagram', 'facebook', 'tiktok', 'google', 'salon', 'outreach', 'other') then
    raise exception 'unknown_source';
  end if;
  insert into public.admin_salon_notes (owner_id, kind, body) values (p_owner, 'found_via', p_source)
  on conflict (owner_id) where kind = 'found_via' do update set body = excluded.body, created_at = now();
  return true;
end $function$;

-- Nieuwe boekingen per salon: de laatste 14 dagen, en wat normaal is.
-- "Normaal" = de middelste van de drie blokken van 14 dagen daarvoor (alleen
-- blokken waarin de salon al boekingen had), zodat één drukke of stille periode
-- het beeld niet scheeftrekt. Kassaverkopen tellen niet mee. Wat in één keer is
-- ingelezen of als reeks is gemaakt (zelfde created_at) telt als één boeking.
create or replace function public.admin_salon_activity()
 returns table(owner_id uuid, new_14d integer, usual_14d numeric)
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return query
  with b as (
    select a.owner_id as salon, a.created_at as t
      from public.appointments a
     where not coalesce(a.is_sale, false)
     group by a.owner_id, a.created_at
  ), eerste as (
    select b.salon, min(b.t) as t from b group by b.salon
  )
  select p.id,
         (select count(*)::integer from b where b.salon = p.id and b.t > now() - interval '14 days'),
         (select percentile_cont(0.5) within group (order by blok.n)::numeric
            from (select (select count(*) from b
                           where b.salon = p.id
                             and b.t > now() - make_interval(days => 14 * (k + 1))
                             and b.t <= now() - make_interval(days => 14 * k)) as n
                    from generate_series(1, 3) as k
                   where e.t <= now() - make_interval(days => 14 * (k + 1))) blok)
    from public.profiles p
    left join eerste e on e.salon = p.id
   where not coalesce(p.is_demo, false);
end $function$;

revoke all on function public.admin_salon_notes_list() from public, anon;
revoke all on function public.admin_salon_note_add(uuid, text) from public, anon;
revoke all on function public.admin_salon_note_delete(uuid) from public, anon;
revoke all on function public.admin_salon_found_via(uuid, text) from public, anon;
revoke all on function public.admin_salon_activity() from public, anon;
grant execute on function public.admin_salon_notes_list() to authenticated;
grant execute on function public.admin_salon_note_add(uuid, text) to authenticated;
grant execute on function public.admin_salon_note_delete(uuid) to authenticated;
grant execute on function public.admin_salon_found_via(uuid, text) to authenticated;
grant execute on function public.admin_salon_activity() to authenticated;
