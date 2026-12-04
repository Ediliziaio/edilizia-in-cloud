BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
SET LOCAL search_path=public,extensions;
-- Solo contratti e corpi di funzioni: nessuna riga aziendale viene aggiornata.
-- La CLI ha generato la migrazione; versione riallineata alla cronologia applicativa 2029.
DO $quote$
DECLARE spec jsonb; patch jsonb; sig regprocedure; base record; f record; after_fn record;
 names oid[]; native_oid oid; rls_oid oid; suffix text; body text; definition text; canonical text; n_registry integer;
BEGIN
 FOR spec IN SELECT value FROM jsonb_array_elements($patches$[
  {
    "signature": "public.riconcilia_movimento_su_documenti(uuid,jsonb,text)",
    "hash": "d1253c2c7f7892794edb5f8e90c621d5",
    "patches": [
      {
        "old": "      SELECT x.id, x.company_id, x.numero,",
        "new": "      -- Stabilizza il saldo durante la conferma, senza modificarlo.\n      PERFORM 1 FROM public.invoices f WHERE f.id=r.id AND f.company_id=v_company FOR UPDATE;\n      PERFORM 1 FROM public.documenti_fiscali f WHERE f.id=r.id AND f.company_id=v_company FOR UPDATE;\n      SELECT x.id, x.company_id, x.numero,"
      },
      {
        "old": "INTO d FROM public.documenti_fiscali_elenco_operativo x WHERE x.id = r.id AND x.deleted_at IS NULL;",
        "new": "INTO d FROM public.documenti_fiscali_elenco_operativo x WHERE x.id = r.id AND x.deleted_at IS NULL\n         AND x.stato NOT IN('bozza','annullata','stornata','in_invio');"
      },
      {
        "old": "round(x.totale_da_pagare - coalesce(x.importo_pagato, 0) - coalesce(x.stornato, 0), 2) AS residuo",
        "new": "round(x.totale_da_pagare - coalesce(x.importo_pagato, 0) - coalesce(x.stornato, 0), 2) AS residuo,\n             greatest(0,least(coalesce(x.totale_da_pagare,0),coalesce(x.importo_pagato,0))) AS provabile"
      },
      {
        "old": "WHERE x.company_id = v_company AND x.unmatched_at IS NULL AND r.id IN (x.invoice_id, x.documento_id)) THEN\n        RAISE EXCEPTION 'La fattura n. % ha già un movimento di banca collegato.', d.numero USING ERRCODE = '23505';\n      END IF;",
        "new": "WHERE x.company_id = v_company AND x.transaction_id=t.id AND x.unmatched_at IS NULL AND r.id IN (x.invoice_id, x.documento_id)) THEN\n        RAISE EXCEPTION 'La fattura n. % è già su questo movimento.', d.numero USING ERRCODE = '23505';\n      END IF;\n      -- Prove multiple: il lock aziendale già acquisito serializza anche due conti diversi.\n      SELECT coalesce(sum(x.matched_amount),0) INTO v_residuo FROM public.bank_reconciliations x\n       WHERE x.company_id=v_company AND x.unmatched_at IS NULL AND r.id IN(x.invoice_id,x.documento_id);\n      IF v_residuo+r.importo>d.provabile THEN\n        RAISE EXCEPTION 'Le prove bancarie superano l importo effettivamente incassato della fattura n. %.',d.numero USING ERRCODE='22023';\n      END IF;"
      }
    ],
    "after": "e9b8dc399f1d485e024321b1d0b5376c"
  },
  {
    "signature": "public.bank_candidati_movimento(uuid,uuid,text,boolean)",
    "hash": "c503a95c4269897ee46ee866435372a4",
    "patches": [
      {
        "old": "AND stato IN('emessa','inviata_sdi','consegnata','accettata','scaduta','parzialmente_pagata')\n   UNION ALL",
        "new": "AND stato IN('emessa','inviata_sdi','consegnata','accettata','scaduta','parzialmente_pagata')\n   UNION ALL\n   SELECT d.id,'prova_fattura','Prova bancaria · Fattura '||d.numero,\n    concat_ws(' · ',coalesce(d.cliente_snapshot->>'ragione_sociale',d.cliente_snapshot->>'company_name'),d.data_scadenza),\n    greatest(0,least(coalesce(d.totale_da_pagare,0),coalesce(d.importo_pagato,0))-coalesce((\n      SELECT sum(br.matched_amount) FROM public.bank_reconciliations br WHERE br.company_id=p_company\n       AND br.unmatched_at IS NULL AND d.id IN(br.invoice_id,br.documento_id)),0)),false\n   FROM public.documenti_fiscali_elenco_operativo d\n   WHERE d.company_id=p_company AND d.deleted_at IS NULL AND v_incassi\n    AND d.tipo IN('fattura','fattura_pa','parcella','fattura_accompagnatoria','fattura_riepilogativa','nota_debito')\n    AND d.stato NOT IN('bozza','annullata','stornata','in_invio')\n    AND coalesce(d.totale_da_pagare,0)-coalesce(d.importo_pagato,0)-coalesce(d.stornato,0)<=0.005\n    AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.company_id=p_company\n     AND br.transaction_id=p_tx AND br.unmatched_at IS NULL AND d.id IN(br.invoice_id,br.documento_id))\n   UNION ALL"
      },
      {
        "old": "'etichetta',CASE WHEN segnata_pagata THEN",
        "new": "'etichetta',CASE WHEN tipo='prova_fattura' THEN 'Già incassata · collega la prova, senza nuovo incasso' WHEN segnata_pagata THEN"
      }
    ],
    "after": "f3ca99c5a8f8e1d3dec53052fc262a91"
  },
  {
    "signature": "private.tes_classifica(uuid,uuid)",
    "hash": "bc016ca9056a8c064edec778e97fb9cf",
    "patches": [
      {
        "old": "SELECT d.id, d.numero, round(d.totale_da_pagare,2) tot INTO pend",
        "new": "SELECT d.id, d.numero, round(greatest(0,least(coalesce(d.totale_da_pagare,0),coalesce(d.importo_pagato,0))-coalesce((SELECT sum(br.matched_amount) FROM public.bank_reconciliations br WHERE br.company_id=p_company AND br.unmatched_at IS NULL AND d.id IN(br.invoice_id,br.documento_id)),0)),2) tot INTO pend"
      },
      {
        "old": "AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations r WHERE r.company_id=p_company AND r.unmatched_at IS NULL AND d.id IN(r.invoice_id,r.documento_id))",
        "new": "AND amt<=greatest(0,least(coalesce(d.totale_da_pagare,0),coalesce(d.importo_pagato,0))-coalesce((SELECT sum(br.matched_amount) FROM public.bank_reconciliations br WHERE br.company_id=p_company AND br.unmatched_at IS NULL AND d.id IN(br.invoice_id,br.documento_id)),0))\n     AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations r WHERE r.company_id=p_company AND r.transaction_id=p_tx AND r.unmatched_at IS NULL AND d.id IN(r.invoice_id,r.documento_id))"
      }
    ],
    "after": "5466b8613bc05794af6493302dd34fec"
  },
  {
    "signature": "private.fornitore_registra_quota_banca(uuid,uuid,text,uuid,numeric,date,text)",
    "hash": "1673cc0fe28b45fc80636de4729eda82",
    "patches": [
      {
        "old": "  titolo text;",
        "new": "  titolo text;\n  data_saldo date;\n  data_saldo_fattura date;"
      },
      {
        "old": "  chiude:=p_importo=residuo;",
        "new": "  -- Il recupero storico riguarda solo il documento confermato da questa operazione.\n  update public.bank_reconciliations br\n   set payment_source=br.payment_source||jsonb_build_object('contabilita_quote_versione',1)\n   where br.company_id=p_company AND br.fattura_ricevuta_id=f.id\n    AND br.payment_source->>'tipo'='quota_fornitore' AND br.unmatched_at IS NULL\n    AND br.payment_source->>'contabilita_quote_versione' IS DISTINCT FROM '1';\n  SELECT greatest(p_data,max(t.booking_date)) INTO data_saldo\n   FROM public.bank_reconciliations br JOIN public.bank_transactions t ON t.id=br.transaction_id AND t.company_id=br.company_id\n   WHERE br.company_id=p_company AND br.unmatched_at IS NULL\n    AND ((r.id IS NOT NULL AND br.rata_fornitore_id=r.id) OR (r.id IS NULL AND br.fattura_ricevuta_id=f.id));\n  SELECT greatest(data_saldo,max(t.booking_date)) INTO data_saldo_fattura\n   FROM public.bank_reconciliations br JOIN public.bank_transactions t ON t.id=br.transaction_id AND t.company_id=br.company_id\n   WHERE br.company_id=p_company AND br.unmatched_at IS NULL AND br.fattura_ricevuta_id=f.id;\n  chiude:=p_importo=residuo;"
      },
      {
        "old": "set stato='pagata',pagata_il=p_data",
        "new": "set stato='pagata',pagata_il=data_saldo"
      },
      {
        "old": "set pagata_il=p_data,pagamento_segnato_da",
        "new": "set pagata_il=data_saldo_fattura,pagamento_segnato_da"
      },
      {
        "old": "set is_paid=true,paid_date=p_data",
        "new": "set is_paid=true,paid_date=data_saldo_fattura"
      },
      {
        "old": "jsonb_build_object('tipo','quota_fornitore','chiude',chiude",
        "new": "jsonb_build_object('tipo','quota_fornitore','contabilita_quote_versione',CASE WHEN f.id IS NOT NULL THEN 1 END,'data_saldo',data_saldo,'data_saldo_fattura',data_saldo_fattura,'chiude',chiude"
      }
    ],
    "after": "b28aaae77a67222f5170598c59e610dd"
  },
  {
    "signature": "private.fornitore_scollega_quota_banca(public.bank_reconciliations)",
    "hash": "14c89beecbbd0242d93470bde1acbe04",
    "patches": [
      {
        "old": "(x.payment_source->>'data')::date",
        "new": "coalesce((x.payment_source->>'data_saldo_fattura')::date,(x.payment_source->>'data_saldo')::date,(x.payment_source->>'data')::date)"
      },
      {
        "old": "(chiusura.payment_source->>'data')::date",
        "new": "coalesce((chiusura.payment_source->>'data_saldo')::date,(chiusura.payment_source->>'data')::date)"
      },
      {
        "old": "(segnata.payment_source->>'data')::date",
        "new": "coalesce((segnata.payment_source->>'data_saldo_fattura')::date,(segnata.payment_source->>'data_saldo')::date,(segnata.payment_source->>'data')::date)"
      }
    ],
    "after": "5a45b942e0db81b2f1e64fc18aaeb06c"
  },
  {
    "signature": "public.contabilita_genera_da_documenti(uuid,integer,uuid)",
    "hash": "e81730848c324852626223a7ab4f78d4",
    "patches": [
      {
        "old": "AND coalesce(f.totale_documento, 0) > 0\n  UNION ALL",
        "new": "AND coalesce(f.totale_documento, 0) > 0 AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.company_id=p_company AND br.fattura_ricevuta_id=f.id AND br.payment_source->>'tipo'='quota_fornitore' AND br.payment_source->>'contabilita_quote_versione'='1' AND br.unmatched_at IS NULL)\n  UNION ALL\n  -- Ogni quota bancaria verificata è un fatto distinto, anche prima del saldo.\n  SELECT 'pagamento_banca',br.id,greatest(t.booking_date,f.data_fattura),4\n   FROM public.bank_reconciliations br\n   JOIN public.bank_transactions t ON t.id=br.transaction_id AND t.company_id=br.company_id\n   JOIN public.fatture_ricevute f ON f.id=br.fattura_ricevuta_id AND f.company_id=br.company_id\n   WHERE br.company_id=p_company AND br.payment_source->>'tipo'='quota_fornitore' AND br.payment_source->>'contabilita_quote_versione'='1' AND br.unmatched_at IS NULL\n    AND f.stato NOT IN('rifiutata','annullata','scartata','eliminata') AND br.matched_amount>0\n    AND greatest(t.booking_date,f.data_fattura) BETWEEN v_dal AND v_al\n    AND (p_solo IS NULL OR p_solo IN(br.id,f.id))\n  UNION ALL"
      },
      {
        "old": "'incasso', 'prima_nota')\n     AND (p_solo",
        "new": "'incasso', 'prima_nota', 'pagamento_banca')\n     AND (p_solo"
      },
      {
        "old": "AND coalesce(f.pagata_il, cc.paid_date) IS NOT NULL AND f.stato <> 'rifiutata')",
        "new": "AND coalesce(f.pagata_il, cc.paid_date) IS NOT NULL AND f.stato <> 'rifiutata' AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.company_id=p_company AND br.fattura_ricevuta_id=f.id AND br.payment_source->>'tipo'='quota_fornitore' AND br.payment_source->>'contabilita_quote_versione'='1' AND br.unmatched_at IS NULL))\n       WHEN 'pagamento_banca' THEN EXISTS(SELECT 1 FROM public.bank_reconciliations br\n         JOIN public.fatture_ricevute f ON f.id=br.fattura_ricevuta_id AND f.company_id=br.company_id\n         WHERE br.id=s.origine_id AND br.company_id=p_company AND br.payment_source->>'tipo'='quota_fornitore' AND br.payment_source->>'contabilita_quote_versione'='1'\n          AND br.unmatched_at IS NULL AND br.matched_amount>0 AND f.stato NOT IN('rifiutata','annullata','scartata','eliminata'))"
      },
      {
        "old": "AND (p_solo IS NULL OR s.origine_id = p_solo)",
        "new": "AND (p_solo IS NULL OR s.origine_id = p_solo OR (s.origine='pagamento_banca' AND EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.id=s.origine_id AND br.company_id=p_company AND br.fattura_ricevuta_id=p_solo)))"
      },
      {
        "old": "WHERE p_solo IS NULL OR ev.id = p_solo OR ev.tipo = 'sparita'",
        "new": "WHERE p_solo IS NULL OR ev.id = p_solo OR ev.tipo = 'sparita'\n   OR (ev.tipo='pagamento_banca' AND EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.id=ev.id AND br.company_id=p_company AND br.fattura_ricevuta_id=p_solo))"
      },
      {
        "old": "'sparita', 'prima_nota') AND public.contabilita_documento_registrato",
        "new": "'sparita', 'prima_nota', 'pagamento_banca') AND public.contabilita_documento_registrato"
      },
      {
        "old": "      ELSIF e.tipo = 'pagamento' THEN",
        "new": "      ELSIF e.tipo = 'pagamento_banca' THEN\n        SELECT br.*, t.booking_date, coalesce(a.display_name,a.account_name) banca_nome,\n         f.numero_fattura,f.cedente_ragione_sociale,f.netto_a_pagare,f.totale_documento,\n         f.ritenuta_importo,f.trattenuta_garanzia,f.tipo_documento,f.imponibile_totale\n         INTO r FROM public.bank_reconciliations br\n         JOIN public.bank_transactions t ON t.id=br.transaction_id AND t.company_id=br.company_id\n         JOIN public.bank_accounts a ON a.id=t.account_id AND a.company_id=br.company_id\n         JOIN public.fatture_ricevute f ON f.id=br.fattura_ricevuta_id AND f.company_id=br.company_id\n         WHERE br.id=e.id AND br.company_id=p_company AND br.unmatched_at IS NULL;\n        IF NOT FOUND THEN CONTINUE; END IF;\n        IF NOT public.contabilita_documento_registrato(p_company,'fattura_ricevuta',r.fattura_ricevuta_id) THEN\n          s_testata:=s_testata+1;CONTINUE;\n        END IF;\n        -- Prima si annulla il vecchio saldo cumulativo. Se lo storno fallisce,\n        -- questa quota non viene registrata: non può nascere un doppio pagamento.\n        IF public.contabilita_documento_registrato(p_company,'pagamento',r.fattura_ricevuta_id) THEN\n          PERFORM public.contabilita_storna_viva(p_company,'pagamento',r.fattura_ricevuta_id,'Pagamento suddiviso nelle quote bancarie verificate');\n        END IF;\n        tot:=r.matched_amount;\n        rit:=coalesce(r.ritenuta_importo,0);\n        netto:=coalesce(r.netto_a_pagare,r.totale_documento-rit-coalesce(r.trattenuta_garanzia,0));\n        IF r.tipo_documento IN('TD17','TD18','TD19') OR netto<=0 THEN rit:=0;END IF;\n        IF rit>0 THEN\n          -- Differenza di arrotondamenti cumulativi: le ritenute quadrano al centesimo.\n          SELECT coalesce(sum(br.matched_amount),0) INTO imp FROM public.bank_reconciliations br\n           JOIN public.bank_transactions t ON t.id=br.transaction_id AND t.company_id=br.company_id\n           WHERE br.company_id=p_company AND br.fattura_ricevuta_id=r.fattura_ricevuta_id\n            AND br.unmatched_at IS NULL AND br.payment_source->>'tipo'='quota_fornitore'\n            AND (t.booking_date,br.id)<(r.booking_date,r.id);\n          rit:=round(rit*least(netto,imp+tot)/netto,2)-round(rit*least(netto,imp)/netto,2);\n        END IF;\n        IF rit<>0 AND NOT k?'13.12' THEN RAISE EXCEPTION 'Manca il conto delle ritenute da versare';END IF;\n        SELECT id::text INTO v_conto FROM public.contabilita_conti\n         WHERE company_id=p_company AND natura='attivo' AND movimentabile AND attivo\n          AND nullif(btrim(r.banca_nome),'') IS NOT NULL AND lower(btrim(descrizione))=lower(btrim(r.banca_nome))\n         ORDER BY codice LIMIT 1;\n        v_righe:=public.contabilita_riga(k->>'13.04','dare',tot+rit,r.cedente_ragione_sociale)\n         ||public.contabilita_riga(coalesce(v_conto,k->>'06.01'),'avere',tot,NULL)\n         ||public.contabilita_riga(k->>'13.12','avere',rit,CASE WHEN rit<>0 THEN 'ritenuta da versare' END);\n        SELECT s.* INTO v_viva FROM public.contabilita_scritture s WHERE s.company_id=p_company\n         AND s.origine=v_origine AND s.origine_id=e.id\n         AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture z WHERE z.storno_di=s.id)\n         ORDER BY s.created_at DESC LIMIT 1;\n        IF v_viva.id IS NOT NULL THEN\n          IF public.contabilita_righe_uguali(v_viva.id,v_righe) THEN s_gia:=s_gia+1;CONTINUE;END IF;\n          IF public.contabilita_rivedi_provvisoria(v_viva.id,v_righe,'Quota bancaria aggiornata') THEN\n            n_rif:=n_rif+1;CONTINUE;\n          END IF;\n          PERFORM public.contabilita_storna_viva(p_company,v_origine,e.id,'Quota bancaria aggiornata');\n        END IF;\n        PERFORM public.contabilita_inserisci_scrittura(p_company,public.contabilita_data_utile(p_company,e.data),\n         'Pagamento fornitore · quota bancaria',r.cedente_ragione_sociale,r.numero_fattura,NULL,\n         v_righe,v_origine,e.id,NULL);\n        n_pag:=n_pag+1;\n\n      ELSIF e.tipo = 'pagamento' THEN"
      },
      {
        "old": "SELECT s.* INTO v_viva FROM public.contabilita_scritture s WHERE s.id = e.id;",
        "new": "SELECT s.* INTO v_viva FROM public.contabilita_scritture s WHERE s.id = e.id;\n        IF v_viva.id IS NULL OR EXISTS(SELECT 1 FROM public.contabilita_scritture z WHERE z.storno_di=v_viva.id) THEN s_gia:=s_gia+1;CONTINUE;END IF;"
      }
    ],
    "after": "3015c220fc86b75e35e1b48d183373a4"
  }
]$patches$::jsonb) LOOP
  sig:=to_regprocedure(spec->>'signature');
  IF sig IS NULL THEN RAISE EXCEPTION 'EIC_BANK_QUOTES_MISSING %',spec->>'signature';END IF;
  SELECT * INTO STRICT base FROM pg_proc WHERE oid=sig;
  names:=ARRAY[base.oid];native_oid:=NULL;rls_oid:=NULL;
  IF (spec->>'signature') LIKE 'public.%' AND NOT base.prosecdef THEN
    SELECT m[1] INTO suffix FROM regexp_matches(base.prosrc,'private[.]commercial_rls_rpc_([0-9]+)[(]') m;
    IF suffix IS NULL OR position('private.commercial_rpc_restricted(' IN base.prosrc)=0 THEN
      RAISE EXCEPTION 'EIC_BANK_QUOTES_DISPATCH %',sig;
    END IF;
    SELECT oid INTO native_oid FROM pg_proc WHERE pronamespace='private'::regnamespace
     AND proname='commercial_raw_rpc_'||suffix AND proargtypes=base.proargtypes AND prosecdef;
    SELECT oid INTO rls_oid FROM pg_proc WHERE pronamespace='private'::regnamespace
     AND proname='commercial_rls_rpc_'||suffix AND proargtypes=base.proargtypes AND NOT prosecdef;
    IF native_oid IS NULL OR rls_oid IS NULL THEN RAISE EXCEPTION 'EIC_BANK_QUOTES_IMPLEMENTATION %',sig;END IF;
    names:=ARRAY[native_oid,rls_oid];
  END IF;
  FOR f IN SELECT * FROM pg_proc WHERE oid=ANY(names) ORDER BY oid LOOP
    IF md5(f.prosrc)=spec->>'after' THEN CONTINUE;END IF;
    IF md5(f.prosrc)<>spec->>'hash' THEN RAISE EXCEPTION 'EIC_BANK_QUOTES_UNREVIEWED %',f.oid::regprocedure;END IF;
    body:=f.prosrc;
    FOR patch IN SELECT value FROM jsonb_array_elements(spec->'patches') LOOP
      IF cardinality(string_to_array(body,patch->>'old'))<>2 THEN RAISE EXCEPTION 'EIC_BANK_QUOTES_PATCH %',sig;END IF;
      body:=replace(body,patch->>'old',patch->>'new');
    END LOOP;
    definition:=pg_get_functiondef(f.oid);
    IF cardinality(string_to_array(definition,f.prosrc))<>2 THEN RAISE EXCEPTION 'EIC_BANK_QUOTES_DEFINITION %',sig;END IF;
    EXECUTE replace(definition,f.prosrc,body);
    SELECT * INTO STRICT after_fn FROM pg_proc WHERE oid=f.oid;
    IF md5(after_fn.prosrc)<>spec->>'after' OR (to_jsonb(f)-'prosrc') IS DISTINCT FROM (to_jsonb(after_fn)-'prosrc') THEN
      RAISE EXCEPTION 'EIC_BANK_QUOTES_METADATA %',sig;
    END IF;
  END LOOP;
  -- Il factory conserva la definizione nativa: un futuro riallineamento non deve
  -- ripristinare il vecchio limite o perdere la contabilizzazione delle quote.
  IF native_oid IS NOT NULL AND to_regclass('private.commercial_rpc_versions') IS NOT NULL THEN
    SELECT count(*) INTO n_registry FROM private.commercial_rpc_versions v WHERE to_regprocedure(v.signature)=sig AND v.implementation='conditional_invoker';
    IF n_registry<>1 THEN RAISE EXCEPTION 'EIC_BANK_QUOTES_REGISTRY %',sig;END IF;
    SELECT replace(pg_get_functiondef(p.oid),'FUNCTION private.'||p.proname||'(', 'FUNCTION public.'||base.proname||'(')
     INTO canonical FROM pg_proc p WHERE p.oid=native_oid;
    IF position('FUNCTION public.'||base.proname||'(' IN canonical)=0 THEN RAISE EXCEPTION 'EIC_BANK_QUOTES_CANONICAL %',sig;END IF;
    UPDATE private.commercial_rpc_versions v SET original_definition=canonical WHERE to_regprocedure(v.signature)=sig AND v.original_definition IS DISTINCT FROM canonical;
  END IF;
 END LOOP;
END $quote$;
COMMIT;
