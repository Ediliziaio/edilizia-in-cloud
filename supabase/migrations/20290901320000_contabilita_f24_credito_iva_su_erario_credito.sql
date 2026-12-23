-- Credito IVA usato in compensazione nell'F24 (codici IVA a credito, per esempio 6099 dalla dichiarazione
-- annuale o 6031… da un trimestre a credito): si scarica dal conto 05.11 «Erario c/IVA a credito».
--
-- Prima: il codice decideva il conto senza guardare se la riga era a debito o a credito, e i codici IVA
-- andavano sempre su 13.11 «Erario c/IVA a debito». Un F24 con 1.800 € di IVA (6012) e 1.000 € di credito
-- IVA compensato (6099) lasciava 1.000 € di debito su 13.11 e 1.000 € di credito su 05.11 che non esistevano
-- più. La scrittura quadrava, quindi nessun controllo lo vedeva. Provato il 10/12/2026 su C.R.E.A., in una
-- transazione annullata.
--
-- Ora: se l'importo del tributo nell'F24 è a credito (debito − credito < 0) e il conto del codice è 13.11,
-- la riga va su 05.11 (dove la liquidazione IVA mette il credito, `contabilita_liquida_iva`). Senza il conto
-- 05.11 resta su 13.11, come prima. I crediti dei bonus edilizi (05.13) e gli altri crediti d'imposta (05.12)
-- erano già corretti e non cambiano.
--
-- Il corpo della funzione di generazione è molto lungo: si cambia solo il punto che sceglie il conto del
-- tributo. Le copie sono tre (accessi per riga, senza, e la funzione di generazione da cui nascono).
DO $mig$
DECLARE
  -- I nomi delle due copie dipendono dall'OID locale della funzione pubblica.
  v_oid constant text := 'public.contabilita_genera_da_documenti(uuid,integer,uuid)'::regprocedure::oid::text;
  v_def text; v_firma text; v_pref text; v_ancora text; v_nuovo text;
BEGIN
  FOREACH v_firma IN ARRAY ARRAY['private.commercial_rls_rpc_' || v_oid || '(uuid,integer,uuid)',
                                 'private.commercial_raw_rpc_' || v_oid || '(uuid,integer,uuid)',
                                 'private.fattura_conto_generale_genera(uuid,integer,uuid)'] LOOP
    IF to_regprocedure(v_firma) IS NULL THEN RAISE NOTICE '% non esiste: niente da correggere', v_firma; CONTINUE; END IF;
    SELECT pg_get_functiondef(v_firma::regprocedure) INTO v_def;
    IF position('/* credito IVA in compensazione */' in v_def) > 0 THEN
      RAISE NOTICE '% già aggiornata', v_firma;
      CONTINUE;
    END IF;
    v_pref := CASE WHEN position('k->>private.contabilita_ruolo_tributo(k, v_trib.t->>''t'', v_cedolini)' in v_def) > 0
                   THEN 'private' ELSE 'public' END;
    v_ancora := format('k->>%s.contabilita_ruolo_tributo(k, v_trib.t->>''t'', v_cedolini)', v_pref);
    IF (length(v_def) - length(replace(v_def, v_ancora, ''))) / length(v_ancora) <> 1 THEN
      RAISE EXCEPTION 'punto di aggancio non trovato o non unico in %: la funzione è cambiata', v_firma;
    END IF;
    v_nuovo := format('k->>(CASE /* credito IVA in compensazione */ WHEN (v_trib.t->>''i'')::numeric < 0 AND k ? ''05.11''
                         AND %1$s.contabilita_ruolo_tributo(k, v_trib.t->>''t'', v_cedolini) = ''13.11'' THEN ''05.11''
                         ELSE %1$s.contabilita_ruolo_tributo(k, v_trib.t->>''t'', v_cedolini) END)', v_pref);
    EXECUTE replace(v_def, v_ancora, v_nuovo);
  END LOOP;
END
$mig$;
