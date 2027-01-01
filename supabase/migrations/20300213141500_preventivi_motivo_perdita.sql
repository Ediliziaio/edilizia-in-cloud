-- Perché un preventivo è stato perso, quando lo segna l'ufficio. Vale per tutti i preventivatori: la tabella delle
-- fasi ha già una riga per documento e i permessi del progetto. Il rifiuto del cliente resta su quotes.refused_*.
-- Il motivo è lo stesso valore di marketing_opportunities.lost_reason_category: standard, o il nome di quello aziendale.
set local lock_timeout = '3s';

alter table public.preventivi_fasi
  add column if not exists motivo_perdita text,
  add column if not exists dettaglio_perdita text;

alter table public.preventivi_fasi drop constraint if exists preventivi_fasi_motivo_perdita_lungo;
alter table public.preventivi_fasi add constraint preventivi_fasi_motivo_perdita_lungo
  check (char_length(motivo_perdita) <= 80 and char_length(dettaglio_perdita) <= 500);

-- INSERT e SELECT sono già su tutta la tabella; l'UPDATE è per colonna.
grant update (motivo_perdita, dettaglio_perdita) on public.preventivi_fasi to authenticated;
