-- Automazioni: indici per il tetto di messaggi per persona (19/12/2026).
-- Il tetto legge le iscrizioni di un elemento in un'azienda, poi i passi riusciti di quelle
-- iscrizioni nelle ultime 24 ore. Tabelle piccole (14 mila e 78 mila righe): niente CONCURRENTLY.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

CREATE INDEX IF NOT EXISTS automation_enrollments_azienda_elemento
  ON public.automation_enrollments (company_id, entity_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS automation_execution_log_iscrizione_recenti
  ON public.automation_execution_log (enrollment_id, created_at DESC)
  WHERE node_type = 'action' AND status = 'success';
