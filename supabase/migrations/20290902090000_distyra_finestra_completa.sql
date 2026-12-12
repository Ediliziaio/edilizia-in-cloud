-- Nessun backfill da max(booking_date): può appartenere a una pagina incompleta.
alter table public.bank_accounts add column if not exists distyra_completa_al date;
comment on column public.bank_accounts.distyra_completa_al is
  'Ultimo giorno incluso in una lettura Distyra completata. NULL richiede una lettura dello storico.';
