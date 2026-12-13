-- Saldi delle fatture ricevute: niente piano generico, un indice per le quote di banca (07/12/2026).
--
-- `private.fatture_ricevute_calcola_saldi` (letta dalla lista fatture ricevute, dallo scadenzario
-- e dai pagamenti) è una RETURN QUERY plpgsql. Dalla sesta chiamata nella stessa connessione
-- Postgres prova il piano generico e lo tiene: per l'azienda con 2.629 fatture ricevute il calcolo
-- passava da 0,2 a 40 secondi, e PostgREST riusa le connessioni. Così la pagina, aperta di
-- nuovo, finiva in timeout (8 s) dopo aver tenuto la CPU occupata, ed è uno dei pesi del blocco
-- del 07/12 (20:18-20:33 UTC). Con il piano su misura le chiamate restano a 0,2 s: provate otto
-- di fila.
--
-- `private.fornitore_quote_banca` si chiama per ogni fattura e per ogni rata e rileggeva tutte le
-- riconciliazioni dell'azienda (1.376 su Demo 2). L'indice parziale copre esattamente il suo filtro.
-- Saldi su Demo 2 come utente: 4,1 → 1,1 s; pagamenti da sistemare 1,5 → 1,0 s.
-- Risultati identici prima e dopo (impronta md5 di tutte le righe) su Demo 2 e sulle tre aziende
-- con più fatture ricevute.
SET LOCAL lock_timeout = '3s';

CREATE INDEX IF NOT EXISTS bank_reconciliations_quote_fornitore_idx
  ON public.bank_reconciliations (company_id, rata_fornitore_id, fattura_ricevuta_id)
  WHERE unmatched_at IS NULL AND (payment_source->>'tipo') = 'quota_fornitore';

ALTER FUNCTION private.fatture_ricevute_calcola_saldi(uuid, integer, uuid)
  SET plan_cache_mode = force_custom_plan;
