-- PROPOSTA, NON APPLICATA. Non spostare in supabase/migrations: cancella righe.
-- Toglie i prezzari ARCHIVIATI (le aziende non li vedono), a lotti di 5.000 voci.
-- Prima: esportare le fonti archiviate e avere il sì esplicito del titolare.
-- Rilanciare il blocco 1 finché dice 0, poi il blocco 2.
-- Lo spazio liberato resta alla tabella e viene riusato dai prossimi prezzari:
-- il file sul disco si accorcia solo con una riscrittura completa, che blocca la tabella.

-- blocco 1
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
WITH lotto AS (
  SELECT v.id FROM public.prezzario_voce v
  JOIN public.prezzario_fonte f ON f.id = v.fonte_id
  WHERE f.stato = 'archiviato' LIMIT 5000
), tolte AS (
  DELETE FROM public.prezzario_voce v USING lotto WHERE v.id = lotto.id RETURNING 1
)
SELECT count(*) AS voci_tolte FROM tolte;
COMMIT;

-- blocco 2: solo le fonti archiviate rimaste senza voci (una fonte vuota non va ripubblicata)
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DELETE FROM public.prezzario_fonte f
WHERE f.stato = 'archiviato'
  AND NOT EXISTS (SELECT 1 FROM public.prezzario_voce v WHERE v.fonte_id = f.id);
COMMIT;
