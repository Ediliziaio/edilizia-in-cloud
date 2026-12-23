-- Il pagamento di un F24 caricato dal PDF (f24_versamenti) si registra in contabilità riga per riga,
-- ogni codice sul suo conto, come già avviene per i tributi di f24_entries.
--
-- Prima: il pagamento passava dallo scadenzario come uscita di prima nota «fiscale» generica e il conto
-- veniva scelto dalle parole della descrizione («INPS» → tutto su 13.20). Su C.R.E.A. (F24 di settembre 2026,
-- 5.713,23 €) l'Erario c/ritenute restava aperto e i debiti previdenziali andavano in negativo.
--
-- Ora: se la prima nota è collegata (scadenza_id) a un F24 il cui saldo coincide con l'importo, la scrittura
-- ha una riga per codice tributo (debito − credito), con causale «Versamento F24». Le righe INPS usano la
-- causale del contributo (DM10, CXX…) al posto del codice sede; i crediti 1701 e 1704 (recuperi sulle
-- ritenute dei dipendenti) seguono il conto delle ritenute (1001).
-- Il corpo della funzione di generazione è molto lungo: si cambia solo il punto che cerca i tributi pagati.
-- Le copie sono due (aziende con accessi per riga e senza: commercial_rls_rpc / commercial_raw_rpc): si cambiano entrambe.
DO $mig$
DECLARE
  -- I nomi delle due copie dipendono dall'OID locale della funzione pubblica.
  v_oid constant text := 'public.contabilita_genera_da_documenti(uuid,integer,uuid)'::regprocedure::oid::text;
  v_def text; v_firma text;
  v_ancora constant text := E'            IF v_f24 IS NOT NULL THEN\n              -- Un tributo già registrato da solo';
  v_nuovo constant text := E'            IF v_f24 IS NULL AND r.scadenza_id IS NOT NULL THEN
              -- F24 caricato dal PDF: una riga per codice tributo, debito meno credito.
              SELECT jsonb_agg(jsonb_build_object(''id'', gen_random_uuid(), ''t'', x.t, ''d'', x.d, ''i'', x.i) ORDER BY x.sezione, x.rid) INTO v_f24
                FROM (SELECT CASE WHEN l.codice IN (''1701'', ''1704'') THEN ''1001''
                                  WHEN l.sezione = ''inps'' AND coalesce(l.causale, '''') <> '''' THEN l.causale
                                  ELSE l.codice END AS t,
                             concat_ws('' '', l.sezione, nullif(l.ente, ''''), CASE WHEN l.codice IN (''1701'', ''1704'') THEN l.codice END) AS d,
                             round(l.debito - l.credito, 2) AS i, l.sezione, l.id AS rid
                        FROM public.f24_versamenti v
                        JOIN public.f24_versamenti_righe l ON l.versamento_id = v.id
                       WHERE v.company_id = p_company AND v.scadenza_id = r.scadenza_id
                         AND abs(v.saldo - abs(r.amount)) < 0.01
                         AND (l.debito <> 0 OR l.credito <> 0)) x;
            END IF;
' || v_ancora;
BEGIN
  FOREACH v_firma IN ARRAY ARRAY['private.commercial_rls_rpc_' || v_oid || '(uuid,integer,uuid)', 'private.commercial_raw_rpc_' || v_oid || '(uuid,integer,uuid)'] LOOP
    IF to_regprocedure(v_firma) IS NULL THEN RAISE NOTICE '% non esiste: niente da correggere', v_firma; CONTINUE; END IF;
    SELECT pg_get_functiondef(v_firma::regprocedure) INTO v_def;
    IF position('public.f24_versamenti_righe' in v_def) > 0 THEN
      RAISE NOTICE '% già aggiornata', v_firma;
      CONTINUE;
    END IF;
    IF (length(v_def) - length(replace(v_def, v_ancora, ''))) / length(v_ancora) <> 1 THEN
      RAISE EXCEPTION 'punto di aggancio non trovato o non unico in %: la funzione è cambiata', v_firma;
    END IF;
    EXECUTE replace(v_def, v_ancora, v_nuovo);
  END LOOP;
END
$mig$;
