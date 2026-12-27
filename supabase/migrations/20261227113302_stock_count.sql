-- Voorraad tellen in de app (27-12-2026, inventarisatie Tammy Taylor Bonaire).
-- Een telling loopt vanaf profiles.stock_count_started_at tot hij is afgerond
-- (weer null). Een product is geteld als stock_counted_at daarna ligt. Alle
-- tijden komen van de database, niet van de telefoon, en elke telling is één
-- UPDATE: meerdere apparaten kunnen tegelijk tellen.
alter table public.products add column if not exists stock_counted_at timestamptz;
alter table public.profiles add column if not exists stock_count_started_at timestamptz;

-- Begint een telling, of geeft de lopende terug.
create or replace function public.start_stock_count()
returns timestamptz
language sql
set search_path to 'public', 'pg_temp'
as $$
  update public.profiles
     set stock_count_started_at = coalesce(stock_count_started_at, now())
   where id = auth.uid()
  returning stock_count_started_at
$$;

-- p_mode: 'first'   = eerste keer in deze telling. Is het product intussen al
--                     geteld (ander apparaat), dan gebeurt er niets en komt
--                     applied = false terug met de huidige stand.
--         'add'     = optellen (zelfde product op een tweede plek)
--         'replace' = vervangen
create or replace function public.count_product_stock(p_product_id uuid, p_amount integer, p_mode text)
returns table (stock integer, counted_at timestamptz, applied boolean)
language plpgsql
set search_path to 'public', 'pg_temp'
as $$
declare
  v_since timestamptz;
begin
  if p_amount is null or p_amount < 0 or p_amount > 99999 then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;
  if p_mode is null or p_mode not in ('first', 'add', 'replace') then
    raise exception 'invalid_mode' using errcode = '22023';
  end if;
  select stock_count_started_at into v_since from public.profiles where id = auth.uid();
  if v_since is null then
    raise exception 'no_stock_count' using errcode = 'P0001';
  end if;
  return query
    update public.products p
       set stock = case when p_mode = 'add' then least(99999, coalesce(p.stock, 0) + p_amount) else p_amount end,
           stock_counted_at = clock_timestamp()
     where p.id = p_product_id
       and p.owner_id = auth.uid()
       and (p_mode <> 'first' or p.stock_counted_at is null or p.stock_counted_at < v_since)
    returning p.stock, p.stock_counted_at, true;
  if not found then
    return query
      select p.stock, p.stock_counted_at, false
        from public.products p
       where p.id = p_product_id and p.owner_id = auth.uid();
  end if;
end;
$$;

-- Rondt de telling af. p_zero_rest = true zet elk actief product dat niet
-- geteld is op 0. Geeft het aantal op 0 gezette producten terug.
create or replace function public.finish_stock_count(p_zero_rest boolean)
returns integer
language plpgsql
set search_path to 'public', 'pg_temp'
as $$
declare
  v_since timestamptz;
  v_n integer := 0;
begin
  select stock_count_started_at into v_since from public.profiles where id = auth.uid() for update;
  if v_since is null then
    return 0;
  end if;
  if p_zero_rest is true then
    update public.products
       set stock = 0, stock_counted_at = clock_timestamp()
     where owner_id = auth.uid() and active
       and (stock_counted_at is null or stock_counted_at < v_since);
    get diagnostics v_n = row_count;
  end if;
  update public.profiles set stock_count_started_at = null where id = auth.uid();
  return v_n;
end;
$$;

revoke all on function public.start_stock_count() from public, anon;
revoke all on function public.count_product_stock(uuid, integer, text) from public, anon;
revoke all on function public.finish_stock_count(boolean) from public, anon;
grant execute on function public.start_stock_count() to authenticated;
grant execute on function public.count_product_stock(uuid, integer, text) to authenticated;
grant execute on function public.finish_stock_count(boolean) to authenticated;
