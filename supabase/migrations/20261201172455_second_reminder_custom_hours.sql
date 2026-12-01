-- Tweede herinnering met een eigen aantal uren (01-12-2026). Een salon wilde
-- bijvoorbeeld 3 uur van tevoren; tot nu toe mocht alleen 1, 2, 4, 12 of 24.
-- In Instellingen staat nu naast de vaste keuzes "Anders" met een urenveld.
--
-- Toegestaan: elk heel aantal uren van 1 t/m 47 (de eerste herinnering is in
-- de app hooguit 48 uur). Of de tweede korter is dan de eerste, blijft net als
-- voorheen aan de app en send-reminders (geen kruiscontrole hier: een salon
-- die eerst de eerste verkort, mag niet op een constraint stuklopen).
-- send-reminders rekent al met elk geheel getal; daar verandert niets.

alter table public.profiles drop constraint if exists profiles_reminder_hours_2_check;
alter table public.profiles add constraint profiles_reminder_hours_2_check
  check (reminder_hours_2 is null or reminder_hours_2 between 1 and 47);
comment on column public.profiles.reminder_hours_2 is
  'Optionele tweede klantherinnering, hele uren van tevoren (1 t/m 47; app: vaste keuzes of Anders). NULL = uit. Telt alleen als korter dan reminder_hours (send-reminders).';
