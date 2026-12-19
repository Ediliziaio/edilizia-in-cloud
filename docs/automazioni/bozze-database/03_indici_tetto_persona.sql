-- BOZZA, NON APPLICATA. Vedi LEGGIMI.md.
-- Il tetto per persona legge: le iscrizioni di un elemento in un'azienda, poi i passi riusciti
-- di quelle iscrizioni nelle ultime 24 ore. Prima di crearli, controllare che non esistano già
-- indici equivalenti (\d public.automation_enrollments, \d public.automation_execution_log).
-- CONCURRENTLY non può stare in una transazione: va lanciato da solo, non con apply_migration.

CREATE INDEX CONCURRENTLY IF NOT EXISTS automation_enrollments_azienda_elemento
  ON public.automation_enrollments (company_id, entity_id, updated_at DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS automation_execution_log_iscrizione_recenti
  ON public.automation_execution_log (enrollment_id, created_at DESC)
  WHERE node_type = 'action' AND status = 'success';
