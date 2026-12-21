-- Aanmelden zonder plaats: geen "Nederland" meer als plaats (21-12-2026).
-- Tot nu toe kreeg een nieuw salonprofiel zonder plaats in de aanmeldgegevens
-- de plaats 'Nederland', ook voor een salon op Curaçao, Aruba of Bonaire.
-- Nu: geen plaats (NULL); een plaats van alleen spaties telt ook als geen.
-- Verder ongewijzigd ten opzichte van 20261005155531_fix_all_b.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
DECLARE
  v_slug text;
BEGIN
  IF coalesce(NEW.raw_user_meta_data ->> 'staff_invite', '') = 'true'
     OR EXISTS (SELECT 1 FROM public.staff_members WHERE user_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  v_slug := COALESCE(NEW.raw_user_meta_data->>'slug', split_part(NEW.email, '@', 1));
  IF public.slug_is_reserved(v_slug) THEN
    v_slug := btrim(v_slug) || '-' || left(replace(NEW.id::text, '-', ''), 4);
  END IF;

  INSERT INTO public.profiles (id, email, business_name, slug, city)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'business_name', 'Mijn Salon'),
    v_slug,
    NULLIF(btrim(NEW.raw_user_meta_data->>'city'), '')
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$function$;
