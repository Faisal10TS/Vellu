-- Icoon per dienst (30-11-2026): wat er staat als een dienst geen foto heeft.
-- null = automatisch (op dienstnaam en categorie), 'none' = alleen de naam,
-- anders een sleutel uit SERVICE_ICON_PATHS in src/shared.jsx. Een onbekende
-- sleutel toont de frontend als automatisch.
alter table public.services add column if not exists icon text;
alter table public.services add constraint services_icon_format
  check (icon is null or icon ~ '^[a-z0-9_-]{1,32}$');
comment on column public.services.icon is
  'Icon shown when the service has no photo: null = automatic guess, ''none'' = name only, otherwise a key from SERVICE_ICON_PATHS (src/shared.jsx).';
