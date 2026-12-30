-- Default conservativi per nuove pagine manuali. Le bozze automatiche restano interne.
alter table public.companies
  add column if not exists giornale_cliente_default boolean not null default false,
  add column if not exists giornale_pdf_firmate boolean not null default true,
  add column if not exists rendiconto_indicatori boolean not null default true;

-- Il riferimento temporale resta quello della proposta applicata, anche se il rapporto cambia.
alter table public.giornale_lavori add column if not exists versioni_rapportini jsonb not null default '{}'::jsonb
  check (jsonb_typeof(versioni_rapportini)='object');
