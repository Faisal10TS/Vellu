-- Nieuwsbrief in delen (27-12-2026, Tammy Taylor Bonaire: 1.944 adressen).
-- Een lijst van meer dan 500 ontvangers gaat niet meer in één keer weg: het
-- eerste deel meteen, daarna elke dag het volgende, vanzelf (pg_cron
-- newsletter-parts-hourly -> send-newsletter). Reden: Resend kan het hele
-- account pauzeren boven 4% bounces of 0,08% spamklachten, en dan liggen de
-- bevestigingen van ALLE salons stil. Vóór elk volgend deel telt
-- send-newsletter de bounces; te veel = status 'paused' + mail aan de beheerder.
-- Lijsten tot 500 blijven werken zoals ze deden en komen hier niet in.

create table if not exists public.newsletter_campaigns (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null,
  message text not null,
  segment text not null default 'all',
  -- preparing: ontvangers worden nog weggeschreven (cron slaat hem over)
  -- sending:   loopt; next_part_at zegt wanneer het volgende deel mag
  -- paused:    te veel bounces/klachten of een probleem bij Resend
  -- stopped:   door de salon gestopt (of salon gedeactiveerd)
  status text not null default 'preparing'
    check (status in ('preparing', 'sending', 'paused', 'done', 'stopped')),
  total integer not null default 0,
  skipped integer not null default 0,
  sent integer not null default 0,
  failed integer not null default 0,
  part_size integer not null default 500 check (part_size between 1 and 1000),
  parts_total integer not null default 0,
  parts_done integer not null default 0,
  next_part_at timestamptz,
  last_part_at timestamptz,
  ends_on date,
  bounced integer not null default 0,
  complained integer not null default 0,
  checked_at timestamptz,
  paused_reason text,
  -- Beheerder heeft na een pauze besloten toch door te gaan.
  skip_check boolean not null default false,
  -- Slot: wie een deel verstuurt, zet claimed_at. Ouder dan 10 minuten telt als
  -- vastgelopen en mag opnieuw geclaimd worden.
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

-- Hooguit één lopende nieuwsbrief per salon.
create unique index if not exists newsletter_campaigns_one_active
  on public.newsletter_campaigns (owner_id)
  where status in ('preparing', 'sending', 'paused');
create index if not exists newsletter_campaigns_due
  on public.newsletter_campaigns (next_part_at)
  where status = 'sending';
create index if not exists newsletter_campaigns_owner_created
  on public.newsletter_campaigns (owner_id, created_at desc);

create table if not exists public.newsletter_recipients (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.newsletter_campaigns(id) on delete cascade,
  email text not null,
  pos integer not null,
  -- sending = aangeboden aan Resend, antwoord nog niet vastgelegd. Een volgende
  -- run biedt precies die groep opnieuw aan met dezelfde Idempotency-Key, dus
  -- zonder kans op een dubbele mail.
  status text not null default 'pending'
    check (status in ('pending', 'sending', 'sent', 'failed', 'opted_out')),
  resend_id text,
  attempted_at timestamptz,
  constraint newsletter_recipients_campaign_email_key unique (campaign_id, email),
  constraint newsletter_recipients_campaign_pos_key unique (campaign_id, pos)
);

alter table public.newsletter_campaigns enable row level security;
alter table public.newsletter_recipients enable row level security;

revoke all on public.newsletter_campaigns from public, anon, authenticated;
revoke all on public.newsletter_recipients from public, anon, authenticated;
grant all on public.newsletter_campaigns to service_role;
grant all on public.newsletter_recipients to service_role;

-- De eigenaar leest alleen de voortgang van haar eigen nieuwsbrief; schrijven
-- (starten, stoppen) loopt via send-newsletter. De ontvangers leest niemand.
grant select on public.newsletter_campaigns to authenticated;
drop policy if exists newsletter_campaigns_owner_select on public.newsletter_campaigns;
create policy newsletter_campaigns_owner_select on public.newsletter_campaigns
  for select to authenticated
  using (owner_id = (select auth.uid()));
