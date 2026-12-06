-- Zelf blokkeren door teamleden aan/uit (06-12-2026, verzoek van een salon:
-- "de eigenaar kan aanzetten dat de medewerkers zelf blokkeren, of het uitzetten
-- en dan blokkeert zij voor hen"). Standaard aan: voor bestaande salons verandert
-- niets. Uit = een teamlid kan haar eigen blokkades (kind 'block', ook de
-- behandeling-blokkades) niet toevoegen, wijzigen of weghalen; de eigenaar
-- blokkeert voor haar via Blokkeer + het teamlid kiezen (policy "Owner manages
-- staff day overrides" blijft zoals hij is). Extra werkdagen (kind 'exception')
-- vallen er niet onder.
alter table public.profiles
  add column if not exists staff_can_block boolean not null default true;

-- Teamleden mogen profiles niet direct lezen; deze helper geeft alleen dit ene
-- vinkje terug. Onbekende salon = true, net als de standaard.
create or replace function public.staff_block_allowed(p_owner uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce((select p.staff_can_block from public.profiles p where p.id = p_owner), true)
$$;
revoke all on function public.staff_block_allowed(uuid) from public, anon;
grant execute on function public.staff_block_allowed(uuid) to authenticated;

drop policy if exists "Staff insert own blocks" on public.staff_day_overrides;
create policy "Staff insert own blocks" on public.staff_day_overrides
  for insert to authenticated
  with check (
    exists (select 1 from public.staff_members sm
             where sm.id = staff_day_overrides.staff_id and sm.user_id = auth.uid()
               and sm.active is not false and sm.owner_id = staff_day_overrides.owner_id)
    and (staff_day_overrides.kind <> 'block' or public.staff_block_allowed(staff_day_overrides.owner_id))
  );

drop policy if exists "Staff update own blocks" on public.staff_day_overrides;
create policy "Staff update own blocks" on public.staff_day_overrides
  for update to authenticated
  using (
    exists (select 1 from public.staff_members sm
             where sm.id = staff_day_overrides.staff_id and sm.user_id = auth.uid()
               and sm.active is not false and sm.owner_id = staff_day_overrides.owner_id)
    and (staff_day_overrides.kind <> 'block' or public.staff_block_allowed(staff_day_overrides.owner_id))
  )
  with check (
    exists (select 1 from public.staff_members sm
             where sm.id = staff_day_overrides.staff_id and sm.user_id = auth.uid()
               and sm.owner_id = staff_day_overrides.owner_id)
    and (staff_day_overrides.kind <> 'block' or public.staff_block_allowed(staff_day_overrides.owner_id))
  );

drop policy if exists "Staff delete own blocks" on public.staff_day_overrides;
create policy "Staff delete own blocks" on public.staff_day_overrides
  for delete to authenticated
  using (
    exists (select 1 from public.staff_members sm
             where sm.id = staff_day_overrides.staff_id and sm.user_id = auth.uid()
               and sm.active is not false)
    and (staff_day_overrides.kind <> 'block' or public.staff_block_allowed(staff_day_overrides.owner_id))
  );
