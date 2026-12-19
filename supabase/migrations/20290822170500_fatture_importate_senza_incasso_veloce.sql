-- «Fatture importate senza incasso»: i movimenti bancari si cercano per indice (07/12/2026).
--
-- L'ultima condizione cercava i movimenti di banca con
--   t.linked_scadenza_id in (…) or t.linked_installment_id in (…)
-- e con l'OR Postgres non può usare né l'uno né l'altro indice: per ogni fattura rileggeva tutti i
-- movimenti bancari con le regole di lettura. Per due utenti la funzione finiva SEMPRE nel timeout
-- di 8 secondi (oltre 40 s misurati per uno dei due), tenendo la CPU occupata a ogni apertura.
-- Ora due NOT EXISTS separati, uno per le scadenze e uno per le rate: NOT EXISTS(A or B) è lo
-- stesso di NOT EXISTS(A) and NOT EXISTS(B). Risultati identici (impronta md5) su tutte le 11
-- aziende con fatture importate e come utente; 6,7 s → 0,09 s e > 40 s → 0,3 s.
SET LOCAL lock_timeout = '3s';

DO $x$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.fatture_importate_senza_incasso(uuid)'::regprocedure);
  IF position('t.linked_installment_id in' IN d) > 0 THEN
    d := regexp_replace(d,
      'and not exists \(select 1 from public\.bank_transactions t\s+where t\.linked_scadenza_id in \(select s\.id from public\.scadenze s where s\.invoice_id = i\.id\)\s+or t\.linked_installment_id in \(select r\.id from public\.order_installments r where r\.invoice_id = i\.id\)\)',
      'and not exists (select 1 from public.scadenze s join public.bank_transactions t on t.linked_scadenza_id = s.id where s.invoice_id = i.id)
     and not exists (select 1 from public.order_installments r join public.bank_transactions t on t.linked_installment_id = r.id where r.invoice_id = i.id)');
    IF position('t.linked_installment_id in' IN d) > 0 THEN
      RAISE EXCEPTION 'fatture_importate_senza_incasso: condizione non sostituita';
    END IF;
    EXECUTE d;
  END IF;
END $x$;
