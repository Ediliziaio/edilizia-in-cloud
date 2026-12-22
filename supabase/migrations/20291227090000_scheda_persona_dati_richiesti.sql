-- Scheda persona: i dati che ogni azienda vuole completi e la provincia di residenza.
-- NON ancora applicata (22/12/2026). L'app funziona anche senza: usa i dati consigliati e non mostra la provincia.
-- Tabella a sé: in hr_impostazioni_benefit una riga nuova nasce con i buoni pasto accesi.
set local lock_timeout = '3s';
create table if not exists public.hr_scheda_regole (
  company_id uuid primary key references public.companies(id) on delete cascade,
  dati_richiesti text[] not null,
  updated_at timestamptz not null default now()
);
alter table public.hr_scheda_regole enable row level security;
revoke all on public.hr_scheda_regole from anon;
grant select, insert, update on public.hr_scheda_regole to authenticated;
drop policy if exists hr_scheda_regole_lettura on public.hr_scheda_regole;
create policy hr_scheda_regole_lettura on public.hr_scheda_regole for select to authenticated
  using (company_id in (select unnest(public.aziende_con_permesso('can_view_persone'))) and not (select public.utente_e_cliente_esterno()));
drop policy if exists hr_scheda_regole_gestione on public.hr_scheda_regole;
create policy hr_scheda_regole_gestione on public.hr_scheda_regole for all to authenticated
  using (company_id in (select unnest(public.aziende_con_permesso('can_edit_persone'))) and not (select public.utente_e_cliente_esterno()))
  with check (company_id in (select unnest(public.aziende_con_permesso('can_edit_persone'))) and not (select public.utente_e_cliente_esterno()));
drop policy if exists blocco_utente_bloccato on public.hr_scheda_regole;
create policy blocco_utente_bloccato on public.hr_scheda_regole as restrictive for all to authenticated
  using (not (select public.utente_bloccato()));
alter table public.hr_profili add column if not exists provincia_residenza text;
