-- Vroege run van send-followups (12-12-2026): elk kwartier, op :07/:22/:37/:52,
-- zodat hij niet samenvalt met de dagrun (:30) en de herinneringen (:00).
-- Zelfde opdracht als send-daily-followups (x-cron-secret uit de vault), alleen
-- met body {"mode":"early"}. Pas inplannen NA de deploy van send-followups met
-- de vroege run: een oudere versie negeert de body en zou elk kwartier de
-- dagrun doen. Bewaakt door cron-watchdog (send-followups-early, 2 uur).
do $$
declare
  v_cmd text;
begin
  select command into v_cmd from cron.job where jobname = 'send-daily-followups';
  if v_cmd is null or position('body := ''{}''' in v_cmd) = 0 then
    raise exception 'send-daily-followups: opdracht niet gevonden of zonder body := ''{}''';
  end if;
  if exists (select 1 from cron.job where jobname = 'send-followups-early') then
    perform cron.unschedule('send-followups-early');
  end if;
  perform cron.schedule('send-followups-early', '7,22,37,52 * * * *',
    replace(v_cmd, 'body := ''{}''', 'body := ''{"mode":"early"}'''));
end $$;