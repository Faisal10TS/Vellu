-- Prijs op aanvraag per dienst (27-12-2026, cursussen van Tammy Taylor Bonaire).
-- true = de dienst staat op de boekingspagina met "Prijs op aanvraag" en een
-- contactknop, zonder bedrag en zonder duur, en is niet online te boeken
-- (book-appointment weigert hem). Inplannen vanuit de eigen agenda blijft kunnen.
alter table public.services
  add column if not exists price_on_request boolean not null default false;
