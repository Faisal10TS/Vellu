-- Kortingscode in de salon inwisselen (12-12-2026).
-- De verjaardags- en stempelkaartmails zeggen "vul de code in bij het boeken of
-- noem hem in de salon", maar de eigenaar kon een code niet afboeken: RLS geeft
-- haar alleen SELECT op birthday_discount_codes. Een in de salon gebruikte code
-- bleef dus online bruikbaar tot hij verliep.
--
-- p_used = true : open code (used_at leeg) van deze eigenaar wordt gebruikt.
-- p_used = false: terugdraaien, alleen voor een code die in de salon is
--                 ingewisseld (niet aan een boeking gekoppeld) en nog geldig is,
--                 met dezelfde dag speling als book-appointment en
--                 validate_birthday_discount (de database rekent in UTC, een
--                 salon ten westen daarvan zit 's avonds al op "morgen").
-- Geeft de nieuwe used_at terug (null na terugdraaien). Geen rij = fout
-- 'code_not_open' / 'code_not_redeemed', zodat de app het verschil ziet.
create or replace function public.mark_discount_code_used(p_code_id uuid, p_used boolean default true)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_used timestamptz;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if coalesce(p_used, true) then
    update public.birthday_discount_codes
       set used_at = now()
     where id = p_code_id
       and owner_id = v_uid
       and used_at is null
    returning id, used_at into v_id, v_used;
    if v_id is null then
      raise exception 'code_not_open' using errcode = 'P0002';
    end if;
    return v_used;
  else
    update public.birthday_discount_codes
       set used_at = null
     where id = p_code_id
       and owner_id = v_uid
       and used_at is not null
       and used_by_appointment is null
       and (expires_on is null or expires_on >= current_date - 1)
    returning id into v_id;
    if v_id is null then
      raise exception 'code_not_redeemed' using errcode = 'P0002';
    end if;
    return null;
  end if;
end;
$$;

revoke all on function public.mark_discount_code_used(uuid, boolean) from public, anon;
grant execute on function public.mark_discount_code_used(uuid, boolean) to authenticated;
