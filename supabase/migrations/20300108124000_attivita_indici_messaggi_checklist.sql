-- Posta, elenco e scheda leggono messaggi e checklist di ogni attività con
-- «where task_id = …»: sulle due tabelle c'era solo la chiave primaria, quindi
-- ogni riga dell'elenco le rileggeva per intero. In produzione, il 22/12/2026,
-- le voci di checklist sono circa 1.700 e i messaggi quasi zero: gli indici si
-- creano all'istante, e servono prima che le righe crescano.
-- Solo indici: nessun dato cambia. Idempotente.
set local lock_timeout = '3s';
create index if not exists idx_task_comments_task on public.task_comments (task_id, created_at desc);
create index if not exists idx_task_checklist_items_task on public.task_checklist_items (task_id);
