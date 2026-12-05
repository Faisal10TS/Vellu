-- Hoofdcategorieën (05-12-2026, verzoek van een salon met veel diensten:
-- "Face, Nails, Pedicures, hair removal"). Een hoofdcategorie groepeert
-- bestaande categorieën; diensten blijven aan hun categorie hangen.
-- Optioneel: een salon zonder hoofdcategorieën ziet alles zoals voorheen.
--
-- Volgorde: categorieën houden hun eigen `position` (één doorlopende lijst
-- per salon, zoals altijd). Een hoofdcategorie staat op de plek van haar
-- eerste categorie; `position` hier is alleen voor een lege hoofdcategorie.

create table public.service_category_groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name_nl text not null,
  name_en text,
  name_es text,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  -- doel van de samengestelde sleutel hieronder
  unique (id, owner_id)
);

create index service_category_groups_owner_idx
  on public.service_category_groups (owner_id, position);

alter table public.service_category_groups enable row level security;

-- Zelfde regels als service_categories: namen zijn publiek (boekingspagina),
-- alleen de eigenaar schrijft.
create policy "Public can read category groups" on public.service_category_groups
  for select using (true);
create policy "Owner can insert category groups" on public.service_category_groups
  for insert to authenticated with check ((select auth.uid()) = owner_id);
create policy "Owner can update category groups" on public.service_category_groups
  for update to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "Owner can delete category groups" on public.service_category_groups
  for delete to authenticated using ((select auth.uid()) = owner_id);

-- Zelfde rechten als service_categories: anon alleen lezen.
revoke all on public.service_category_groups from anon;
grant select on public.service_category_groups to anon;
grant select, insert, update, delete on public.service_category_groups to authenticated;

-- Categorie -> hoofdcategorie. Samengestelde sleutel: een categorie kan
-- alleen in een hoofdcategorie van dezelfde salon. Verwijderen van de
-- hoofdcategorie zet alleen group_id leeg (categorieën en diensten blijven).
alter table public.service_categories
  add column group_id uuid;
alter table public.service_categories
  add constraint service_categories_group_fk
  foreign key (group_id, owner_id)
  references public.service_category_groups (id, owner_id)
  on delete set null (group_id);

create index service_categories_group_id_idx
  on public.service_categories (group_id) where group_id is not null;
