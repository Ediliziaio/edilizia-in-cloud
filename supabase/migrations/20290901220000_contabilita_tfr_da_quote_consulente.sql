-- L'accantonamento TFR di fine anno era sempre lordo/13,5. Se il consulente ha mandato le quote vere nelle buste
-- paga (hr_paghe_movimenti, tipo tfr_quota), si accantona la loro somma; la stima resta solo dove non ci sono.
DO $mig$
DECLARE
  -- I nomi delle due copie dipendono dall'OID locale della funzione pubblica.
  v_oid constant text := 'public.contabilita_fine_anno(uuid,integer,boolean)'::regprocedure::oid::text;
  v_def text; v_firma text;
  v_vecchio constant text := 'v_tfr := round(v_lordo / 13.5, 2);';
  v_nuovo constant text := 'v_tfr := coalesce(nullif((SELECT sum(m.importo) FROM public.hr_paghe_movimenti m WHERE m.company_id = p_company AND m.tipo = ''tfr_quota'' AND m.storno_di IS NULL AND extract(year FROM m.data) = p_anno AND NOT EXISTS (SELECT 1 FROM public.hr_paghe_movimenti s WHERE s.storno_di = m.id)), 0), round(v_lordo / 13.5, 2));';
BEGIN
  FOREACH v_firma IN ARRAY ARRAY['private.commercial_rls_rpc_' || v_oid || '(uuid,integer,boolean)', 'private.commercial_raw_rpc_' || v_oid || '(uuid,integer,boolean)'] LOOP
    IF to_regprocedure(v_firma) IS NULL THEN RAISE NOTICE '% non esiste: niente da correggere', v_firma; CONTINUE; END IF;
    SELECT pg_get_functiondef(v_firma::regprocedure) INTO v_def;
    IF position(v_nuovo in v_def) > 0 THEN CONTINUE; END IF;
    IF (length(v_def) - length(replace(v_def, v_vecchio, ''))) / length(v_vecchio) <> 1 THEN
      RAISE EXCEPTION 'riga del TFR non trovata o non unica in %', v_firma;
    END IF;
    EXECUTE replace(v_def, v_vecchio, v_nuovo);
  END LOOP;
END
$mig$;
