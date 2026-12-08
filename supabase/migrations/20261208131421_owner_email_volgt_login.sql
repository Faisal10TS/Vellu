-- Eigenaar wijzigt haar login-adres (Instellingen > Abonnement & account,
-- supabase.auth.updateUser({ email }) in OwnerApp.jsx): tot nu toe volgden
-- profiles.email en haar eigen rij in staff_members (user_id = owner_id) niet
-- mee. profiles.email is het adres voor Mollie, abonnementsfacturen,
-- betaal- en proefmails (zie profiles_guard_privileged: "alleen het adres van
-- je eigen login"), dus die mails gingen daarna naar het oude adres.
-- Gevonden 08-12-2026 bij het uitzoeken van een salon die niet kon inloggen.
--
-- Regel: een kopie volgt de login alleen als hij de login al volgde, dus als
-- hij gelijk was aan het OUDE login-adres (of leeg). Een bewust ander adres
-- blijft staan. Bestaande verschillen worden hier NIET rechtgezet; dat gaat
-- per salon en alleen na akkoord.
--
-- GoTrue zet auth.users.email pas om als de wijziging bevestigd is (de mail
-- naar het nieuwe adres), dus de trigger vuurt op de echte wissel, niet op het
-- aanvragen. Een fout in de synchronisatie mag de loginwissel nooit blokkeren:
-- die wordt als WARNING gelogd en de wissel gaat door.
-- De guards op profiles en staff_members laten dit door: ze kijken alleen naar
-- verzoeken als anon/authenticated, en deze functie draait als eigenaar
-- (SECURITY DEFINER).

create or replace function public.sync_owner_email_from_login()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_old text := lower(btrim(coalesce(old.email, '')));
  v_new text := lower(btrim(coalesce(new.email, '')));
begin
  if v_new = '' or v_new = v_old then
    return new;
  end if;

  begin
    update public.profiles p
       set email = new.email
     where p.id = new.id
       and (p.email is null or lower(btrim(p.email)) = v_old);

    update public.staff_members s
       set email = new.email
     where s.user_id = new.id
       and s.owner_id = new.id
       and (s.email is null or lower(btrim(s.email)) = v_old);
  exception when others then
    raise warning 'sync_owner_email_from_login(%): %', new.id, sqlerrm;
  end;

  return new;
end;
$function$;

comment on function public.sync_owner_email_from_login() is
  'Trigger op auth.users: na een bevestigde wissel van het login-adres volgen profiles.email en de eigen staff_members-rij van de eigenaar mee, maar alleen als ze gelijk waren aan het oude adres. Blokkeert de wissel nooit.';

revoke execute on function public.sync_owner_email_from_login() from public, anon, authenticated;
grant  execute on function public.sync_owner_email_from_login() to supabase_auth_admin, service_role;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.sync_owner_email_from_login();
