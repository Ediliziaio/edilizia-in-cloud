-- Si poteva chiudere un esercizio con la generazione delle scritture in errore (es. fatture con lo stesso numero):
-- i documenti non registrati restavano fuori da un anno ormai immutabile. Ora la chiusura vera si ferma e dice perché.
DO $mig$
DECLARE
  v_def text; v_firma text;
  v_ancora constant text := E'RAISE EXCEPTION ''L''''esercizio % è già chiuso: riaprilo prima di chiudere il %'', p_anno + 1, p_anno USING ERRCODE = ''22023'';\n  END IF;\n';
  v_nuovo constant text := v_ancora || E'  IF NOT p_anteprima AND EXISTS (SELECT 1 FROM public.contabilita_esercizi e WHERE e.company_id = p_company AND e.anno = p_anno\n       AND (e.generato_esito ? ''errore'' OR jsonb_array_length(coalesce(e.generato_esito->''errori'', ''[]''::jsonb)) > 0)) THEN\n    RAISE EXCEPTION ''La generazione delle scritture del % è in errore: risolvi prima, poi chiudi l''''esercizio'', p_anno USING ERRCODE = ''22023'';\n  END IF;\n';
BEGIN
  FOREACH v_firma IN ARRAY ARRAY[format('private.commercial_rls_rpc_%s(uuid,integer,boolean)', to_regprocedure('public.contabilita_chiudi_esercizio(uuid,integer,boolean)')::oid), format('private.commercial_raw_rpc_%s(uuid,integer,boolean)', to_regprocedure('public.contabilita_chiudi_esercizio(uuid,integer,boolean)')::oid)] LOOP
    IF to_regprocedure(v_firma) IS NULL THEN RAISE NOTICE '% non esiste: niente da correggere', v_firma; CONTINUE; END IF;
    SELECT pg_get_functiondef(v_firma::regprocedure) INTO v_def;
    IF position('è in errore: risolvi prima' in v_def) > 0 THEN CONTINUE; END IF;
    IF (length(v_def) - length(replace(v_def, v_ancora, ''))) / length(v_ancora) <> 1 THEN
      RAISE EXCEPTION 'punto di inserimento non trovato o non unico in %', v_firma;
    END IF;
    EXECUTE replace(v_def, v_ancora, v_nuovo);
  END LOOP;
END
$mig$;
