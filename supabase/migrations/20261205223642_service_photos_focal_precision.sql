-- Bijsnijden (05-12-2026): bij 4x zoom is 1% van focal_x/focal_y al ~9 pixels
-- in een vierkant van 300px. Met hele getallen versprong de opgeslagen uitsnede
-- dus t.o.v. wat de salon sleepte. Twee decimalen is ruim genoeg; bestaande
-- waarden (hele getallen) blijven gelijk.
alter table public.service_photos
  alter column focal_x type numeric(5,2),
  alter column focal_y type numeric(5,2);
