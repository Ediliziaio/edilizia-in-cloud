-- Solo il servizio autenticato può prenotare la generazione pilota.
-- Nessuna foto, chiave o URL di download memorizzata.
create table if not exists public.planimetria_video_pilota (
  company_id uuid primary key references public.companies(id) on delete cascade,
  autore uuid not null,
  pianta uuid not null,
  versione integer not null check (versione > 0),
  creato timestamptz not null default now(),
  polling text,
  stato text not null default 'invio' check(stato in ('invio','attesa','completato','fallito','incerto'))
);
alter table public.planimetria_video_pilota enable row level security;
revoke all on public.planimetria_video_pilota from public,anon,authenticated;
grant select,insert,update on public.planimetria_video_pilota to service_role;
