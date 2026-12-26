-- Nell'installazione in ordine cronologico la copia con permessi precede
-- l'aggiunta delle rate autonome al calcolo nativo. Allinea i due percorsi.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
DO $sync$
DECLARE
  target regprocedure:='private.authorization_payments_spend_native(uuid,uuid,numeric,date,text,text,uuid,uuid)'::regprocedure;
  punto constant text:='pagato:=pagato+v_compensato;';
  esteso constant text:=punto||chr(10)||'pagato:=pagato+(select q.importo from private.quote_rate_autonome(c.company_id,c.id) q);';
  ddl text:=pg_get_functiondef(target);
BEGIN
  IF cardinality(string_to_array(pg_get_functiondef('public.registra_pagamento_costo(uuid,uuid,numeric,date,text,text,uuid,uuid)'::regprocedure),esteso))<>2
     OR cardinality(string_to_array(ddl,punto))<>2 THEN
    RAISE EXCEPTION 'Verificare il calcolo dei pagamenti su rate miste' USING ERRCODE='55000';
  END IF;
  IF strpos(ddl,'private.quote_rate_autonome(')=0 THEN
    EXECUTE replace(ddl,punto,esteso);
  END IF;
  IF cardinality(string_to_array(pg_get_functiondef(target),esteso))<>2
     OR cardinality(string_to_array(pg_get_functiondef(target),'private.quote_rate_autonome('))<>2 THEN
    RAISE EXCEPTION 'Calcolo rate autonome non allineato' USING ERRCODE='55000';
  END IF;
END $sync$;
COMMIT;
