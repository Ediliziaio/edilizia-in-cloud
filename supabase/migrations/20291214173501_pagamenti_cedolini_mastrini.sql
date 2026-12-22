-- La prima nota dello scadenzario ha categoria "costo" anche per il netto
-- di un cedolino. Il legame strutturato precede le euristiche testuali.
-- Non riscrive il giornale storico.
DO $mig$
DECLARE
  firma text;
  definizione text;
  ancora constant text := $old$WHEN v_cedolini AND lower(coalesce(r.category, '')) ~ '(stipend|salari|retribuz)' AND k ? '13.30' THEN '13.30'$old$;
  ramo constant text := $new$WHEN r.scadenza_id IS NOT NULL AND k ? '13.30' AND EXISTS (
              SELECT 1 FROM public.hr_cedolini paga
              WHERE paga.company_id = p_company AND paga.scadenza_id = r.scadenza_id
                AND paga.stato IN ('emesso','pagato')
            ) THEN '13.30' /* netto da scadenza cedolino */
            $new$;
BEGIN
  FOREACH firma IN ARRAY ARRAY[
    format('private.commercial_rls_rpc_%s(uuid,integer,uuid)', to_regprocedure('public.contabilita_genera_da_documenti(uuid,integer,uuid)')::oid),
    format('private.commercial_raw_rpc_%s(uuid,integer,uuid)', to_regprocedure('public.contabilita_genera_da_documenti(uuid,integer,uuid)')::oid),
    'private.fattura_conto_generale_genera(uuid,integer,uuid)',
    'public.contabilita_genera_da_documenti(uuid,integer,uuid)'
  ] LOOP
    IF to_regprocedure(firma) IS NULL THEN CONTINUE; END IF;
    definizione := pg_get_functiondef(to_regprocedure(firma));
    IF position(ramo in definizione) > 0 THEN CONTINUE; END IF;
    -- In produzione l'API pubblica può essere soltanto il wrapper delle due copie.
    IF firma LIKE 'public.%' AND position('v_cedolini' in definizione) = 0 THEN CONTINUE; END IF;
    IF array_length(string_to_array(definizione, ancora),1) IS DISTINCT FROM 2
       OR position('pn.*' in definizione) = 0 THEN
      RAISE EXCEPTION 'Verificare il ramo prima nota in %', firma;
    END IF;
    EXECUTE replace(definizione, ancora, ramo || ancora);
  END LOOP;
END $mig$;
