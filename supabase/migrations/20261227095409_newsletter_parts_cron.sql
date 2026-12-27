-- Planner voor de nieuwsbrief in delen (27-12-2026): elk uur op :10 kijkt
-- send-newsletter of er een volgend deel aan de beurt is (next_part_at =
-- 10:00 salontijd). Zelfde opdracht als send-daily-followups (x-cron-secret
-- uit de vault), alleen een andere functie en body. Pas inplannen NA de deploy
-- van send-newsletter met de delen (verify_jwt=false). Bewaakt door
-- cron-watchdog (newsletter-parts, 3 uur).
do $$
declare
  v_cmd text;
begin
  select command into v_cmd from cron.job where jobname = 'send-daily-followups';
  if v_cmd is null or position('body := ''{}''' in v_cmd) = 0
     or position('/functions/v1/send-followups' in v_cmd) = 0 then
    raise exception 'send-daily-followups: opdracht niet gevonden of anders dan verwacht';
  end if;
  if exists (select 1 from cron.job where jobname = 'newsletter-parts-hourly') then
    perform cron.unschedule('newsletter-parts-hourly');
  end if;
  perform cron.schedule('newsletter-parts-hourly', '10 * * * *',
    replace(replace(v_cmd, '/functions/v1/send-followups', '/functions/v1/send-newsletter'),
      'body := ''{}''', 'body := ''{"action":"parts"}'''));
end $$;
