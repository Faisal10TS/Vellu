-- Dienstfoto's zelf bijsnijden (05-12-2026). Naast focal_x/focal_y (het midden
-- van de uitsnede, in %) komt de zoom. null = nooit met de bijsnijder bewerkt:
-- de kleine vierkantjes gebruiken alleen het focuspunt en de grote weergave
-- toont de hele foto (zoals vroeger). Een getal 1-4 = bijgesneden: elk vierkant
-- en ook de grote weergave tonen precies die uitsnede. Niets aan het bestand
-- zelf verandert, dus de salon kan altijd terug naar de hele foto.
alter table public.service_photos
  add column if not exists zoom numeric(4,2)
  constraint service_photos_zoom_range check (zoom is null or (zoom >= 1 and zoom <= 4));
