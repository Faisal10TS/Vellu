-- Welk account logt in met dit adres? Voor create-staff-account, als een eigenaar
-- het adres van een teamlid met een login wijzigt (30-12-2026).
-- GoTrue controleert dat bij admin.updateUserById niet vooraf en antwoordt bij een
-- bezet adres alleen "Error updating user" (500), zodat de salon "probeer het later
-- opnieuw" zou lezen terwijl later opnieuw proberen nooit helpt.
-- Alleen de server (service_role): anders kan iedereen adressen aftasten.
create or replace function public.login_id_by_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select u.id from auth.users u
   where lower(u.email) = lower(btrim(coalesce(p_email, '')))
   order by u.created_at
   limit 1;
$$;

comment on function public.login_id_by_email(text) is
  'Id van het account met dit login-adres, of null. Alleen service_role (create-staff-account, change_login en resend_login).';

revoke all on function public.login_id_by_email(text) from public, anon, authenticated;
grant execute on function public.login_id_by_email(text) to service_role;
