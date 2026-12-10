-- La prova di una fattura importata può avere il riferimento comune documento_id.
-- Risolvi il titolo dall'entità realmente presente, senza cambiare permessi o dati.
DO $fix$
DECLARE baseline pg_proc%rowtype; actual pg_proc%rowtype; body text;
BEGIN
 SELECT * INTO STRICT baseline FROM pg_proc WHERE oid='private.bank_movimento_links(uuid,uuid)'::regprocedure;
 IF md5(baseline.prosrc)='54760956ae6255d1b7157ac103bf3c7a' THEN RETURN;END IF;
 IF md5(baseline.prosrc)<>'09afdadea46e45347fe7204352343469' THEN RAISE EXCEPTION 'EIC_BANK_LABEL_UNREVIEWED';END IF;
 body:=replace(baseline.prosrc,$old$WHEN v_doc IS NOT NULL AND billing THEN 'Fattura '||doc.numero WHEN v_inv IS NOT NULL AND billing THEN 'Fattura '||inv.invoice_number$old$,$new$WHEN doc.id IS NOT NULL AND billing THEN 'Fattura '||doc.numero WHEN inv.id IS NOT NULL AND billing THEN 'Fattura '||inv.invoice_number$new$);
 EXECUTE replace(pg_get_functiondef(baseline.oid),baseline.prosrc,body);
 SELECT * INTO STRICT actual FROM pg_proc WHERE oid=baseline.oid;
 IF md5(actual.prosrc)<>'54760956ae6255d1b7157ac103bf3c7a' OR (to_jsonb(actual)-'prosrc') IS DISTINCT FROM (to_jsonb(baseline)-'prosrc') THEN RAISE EXCEPTION 'EIC_BANK_LABEL_METADATA';END IF;
END $fix$;
