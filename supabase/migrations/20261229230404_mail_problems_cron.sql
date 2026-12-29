-- Planner: elk uur op :50 kijkt check-mail-delivery welke mails niet aankwamen.
-- Zelfde opdracht als send-daily-followups (x-cron-secret uit de vault), alleen
-- een andere functie. Pas inplannen NA de deploy van check-mail-delivery
-- (verify_jwt=false). Bewaakt door cron-watchdog (3 uur).
do $$
declare
  v_cmd text;
begin
  select command into v_cmd from cron.job where jobname = 'send-daily-followups';
  if v_cmd is null or position('/functions/v1/send-followups' in v_cmd) = 0 then
    raise exception 'send-daily-followups: opdracht niet gevonden of anders dan verwacht';
  end if;
  if exists (select 1 from cron.job where jobname = 'check-mail-delivery-hourly') then
    perform cron.unschedule('check-mail-delivery-hourly');
  end if;
  perform cron.schedule('check-mail-delivery-hourly', '50 * * * *',
    replace(v_cmd, '/functions/v1/send-followups', '/functions/v1/check-mail-delivery'));
end $$;
