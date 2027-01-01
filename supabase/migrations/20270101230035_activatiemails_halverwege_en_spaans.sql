-- Activatiemails (01-01-2027): nieuwe soort "halfway" (halverwege de proef), en
-- testmails ook in het Spaans voor de activatiemails en de welkomstmail.
-- Zonder deze migratie weigert de database de claim van "halfway"; de functie
-- slaat die salon dan over en gaat door met de rest. De namen zijn die Postgres
-- zelf gaf aan de checks uit 20261101134942 en 20260924080735.
alter table public.activation_nudges drop constraint if exists activation_nudges_kind_check;
alter table public.activation_nudges add constraint activation_nudges_kind_check
  check (kind in ('no_services', 'no_bookings', 'halfway'));

alter table public.activation_nudge_jobs drop constraint if exists activation_nudge_jobs_test_lang_check;
alter table public.activation_nudge_jobs add constraint activation_nudge_jobs_test_lang_check
  check (test_lang in ('nl', 'en', 'es'));

alter table public.app_source_send_jobs drop constraint if exists app_source_send_jobs_test_lang_check;
alter table public.app_source_send_jobs add constraint app_source_send_jobs_test_lang_check
  check (test_lang in ('nl', 'en', 'es'));
