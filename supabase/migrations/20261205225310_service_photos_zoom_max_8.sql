-- Bijsnijden (05-12-2026): salons willen verder inzoomen dan 4x. Het maximum
-- gaat naar 8x (src/photoCrop.js MAX_ZOOM). Alleen de grens wordt ruimer;
-- bestaande waarden blijven geldig.
alter table public.service_photos drop constraint if exists service_photos_zoom_range;
alter table public.service_photos
  add constraint service_photos_zoom_range check (zoom is null or (zoom >= 1 and zoom <= 8));
