-- Gli stipendi e gli F24 di dicembre si pagano a gennaio, quando nel nuovo anno non ci sono ancora cedolini:
-- con «cedolini dell'anno» a falso il pagamento finiva sul costo del personale (30.10), raddoppiando il costo
-- già registrato dai cedolini, e i tributi su 30.xx invece che sui debiti 13.12 e 13.20.
-- Ora conta anche l'anno precedente. Si cambia solo la riga di v_cedolini, nelle due copie della funzione.
DO $mig$
DECLARE
  -- I nomi delle due copie dipendono dall'OID locale della funzione pubblica.
  v_oid constant text := 'public.contabilita_genera_da_documenti(uuid,integer,uuid)'::regprocedure::oid::text;
  v_def text; v_firma text;
  v_vecchio constant text := 'v_cedolini := EXISTS (SELECT 1 FROM public.hr_cedolini h WHERE h.company_id = p_company AND h.anno = p_anno AND h.stato IN (''emesso'', ''pagato''))';
  v_nuovo constant text := 'v_cedolini := EXISTS (SELECT 1 FROM public.hr_cedolini h WHERE h.company_id = p_company AND h.anno BETWEEN p_anno - 1 AND p_anno AND h.stato IN (''emesso'', ''pagato''))';
BEGIN
  FOREACH v_firma IN ARRAY ARRAY['private.commercial_rls_rpc_' || v_oid || '(uuid,integer,uuid)', 'private.commercial_raw_rpc_' || v_oid || '(uuid,integer,uuid)'] LOOP
    IF to_regprocedure(v_firma) IS NULL THEN RAISE NOTICE '% non esiste: niente da correggere', v_firma; CONTINUE; END IF;
    SELECT pg_get_functiondef(v_firma::regprocedure) INTO v_def;
    IF position(v_nuovo in v_def) > 0 THEN
      RAISE NOTICE '% già aggiornata', v_firma;
      CONTINUE;
    END IF;
    IF (length(v_def) - length(replace(v_def, v_vecchio, ''))) / length(v_vecchio) <> 1 THEN
      RAISE EXCEPTION 'riga di v_cedolini non trovata o non unica in %', v_firma;
    END IF;
    EXECUTE replace(v_def, v_vecchio, v_nuovo);
  END LOOP;
END
$mig$;
