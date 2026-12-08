-- Betaallink zonder inloggen (08-12-2026, na Get Niq'd Up: ze kon niet
-- inloggen, en de mail "je betaling is niet gelukt" stuurde haar naar
-- vellu.cc/owner?tab=billing, waar je eerst moet inloggen).
--
-- De betaalmails (payment_failed, renewal_reminder, trial_expired,
-- trial_ending) krijgen een persoonlijke link www.vellu.cc/pay/<token>. Die
-- pagina start na een tik een Mollie-checkout voor het abonnement van precies
-- deze eigenaar (edge function pay-link). De link logt niemand in en kan niets
-- anders dan betalen.
--
-- Eén rij per verstuurde link:
--  - token_hash = sha256 (hex) van het token. Het token zelf staat nergens
--    opgeslagen; wie de database leest, kan er geen link mee maken.
--  - plan / billing_interval = waar de mail over ging (bijv. de mislukte
--    jaarbetaling). Het bedrag rekent pay-link zelf uit de prijstabel.
--  - expires_at = 7 dagen na het versturen. Daarna stuurt de pagina door naar
--    /owner.
--  - used_at = de betaling via deze link is gelukt (pay-link zet dat zodra
--    Mollie "paid" meldt). Een gebruikte link stuurt ook door naar /owner.
--  - mollie_payment_id = de laatste checkout via deze link, zodat een tweede
--    tik dezelfde open checkout hergebruikt in plaats van er nog een te maken.
--  - payments_created = plafond per link (pay-link stopt bij 5).
--  - locked_until = kort slot tijdens het aanmaken van een checkout, zodat twee
--    tikken tegelijk er niet twee maken.
--
-- Alleen de service role (send-emails en pay-link) leest en schrijft: RLS aan,
-- geen policies, geen rechten voor anon/authenticated.

create table if not exists public.pay_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  purpose text not null check (purpose in ('payment_failed', 'renewal_reminder', 'trial_expired', 'trial_ending')),
  plan text not null check (plan in ('starter', 'professional')),
  billing_interval text not null check (billing_interval in ('monthly', 'yearly')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  opened_at timestamptz,
  used_at timestamptz,
  mollie_payment_id text,
  payments_created integer not null default 0,
  locked_until timestamptz
);
create index if not exists pay_links_owner_idx on public.pay_links (owner_id, created_at desc);
create index if not exists pay_links_expires_idx on public.pay_links (expires_at);

alter table public.pay_links enable row level security;
revoke all on public.pay_links from public, anon, authenticated;
grant select, insert, update, delete on public.pay_links to service_role;

comment on table public.pay_links is
  'Betaallink zonder inloggen (vellu.cc/pay/<token>) in de betaalmails. Alleen sha256 van het token. Alleen service_role (send-emails, pay-link).';
