CREATE OR REPLACE FUNCTION public.riconcilia_movimento_su_documenti(p_transazione uuid, p_righe jsonb, p_nota text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  t public.bank_transactions;
  r record; d record; i record; s public.scadenze;
  v_company uuid; v_abbinato numeric; v_resto numeric; v_somma numeric; v_residuo numeric;
  v_data date; v_mov uuid; v_scad uuid; v_rec uuid; v_pn uuid; v_esito jsonb;
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_esterne jsonb := '[]'::jsonb;
  v_conta int := 0;
  v_segnata boolean; v_costo_segnato boolean;
BEGIN
 PERFORM public.richiedi_riconciliazione_banca((SELECT company_id FROM public.bank_transactions WHERE id=p_transazione));
  SELECT company_id INTO v_company FROM public.bank_transactions WHERE id = p_transazione;
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'Movimento bancario non trovato' USING ERRCODE = 'P0002';
  END IF;
  IF auth.uid() IS NULL OR public.user_can_access_company(v_company) IS NOT TRUE
     OR public.utente_sola_lettura(v_company) THEN
    RAISE EXCEPTION 'Riconciliazione non autorizzata' USING ERRCODE = '42501';
  END IF;
  IF p_righe IS NULL OR jsonb_typeof(p_righe) <> 'array' OR jsonb_array_length(p_righe) = 0 THEN
    RAISE EXCEPTION 'Scegli almeno un documento.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_righe) > 100 THEN
    RAISE EXCEPTION 'Troppi documenti in una volta: al massimo 100.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_company::text, 2810));
  SELECT * INTO t FROM public.bank_transactions WHERE id = p_transazione FOR UPDATE;

  IF t.transaction_type = 'credit' AND NOT public.puo_incassare_fatture(v_company) THEN
    RAISE EXCEPTION 'Non hai il permesso di registrare incassi.' USING ERRCODE = '42501';
  END IF;
  IF t.transaction_type = 'debit' AND NOT public.puo_gestire_scadenze(v_company) THEN
    RAISE EXCEPTION 'Non hai il permesso di registrare pagamenti.' USING ERRCODE = '42501';
  END IF;
  IF t.transaction_type NOT IN ('credit', 'debit') OR coalesce(t.currency, 'EUR') <> 'EUR' THEN
    RAISE EXCEPTION 'Questo movimento non si può ripartire.' USING ERRCODE = '22023';
  END IF;
  IF t.reconciliation_status = 'ignored'
     OR t.linked_invoice_id IS NOT NULL OR t.linked_installment_id IS NOT NULL
     OR t.linked_scadenza_id IS NOT NULL OR t.linked_cost_id IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.bank_reconciliations x
                 WHERE x.transaction_id = t.id AND x.unmatched_at IS NULL AND NOT x.ripartita) THEN
    RAISE EXCEPTION 'Questo movimento bancario è già abbinato.' USING ERRCODE = '23505';
  END IF;

  SELECT coalesce(sum(matched_amount), 0) INTO v_abbinato
    FROM public.bank_reconciliations
   WHERE transaction_id = t.id AND unmatched_at IS NULL AND ripartita;
  IF v_abbinato = 0 AND EXISTS (SELECT 1 FROM public.prima_nota_entries WHERE bank_transaction_id = t.id) THEN
    RAISE EXCEPTION 'Questo movimento bancario è già abbinato.' USING ERRCODE = '23505';
  END IF;
  v_resto := round(abs(t.amount) - v_abbinato, 2);
  v_data := coalesce(t.booking_date, (now() AT TIME ZONE 'Europe/Rome')::date);

  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_righe) AS x(tipo text, id uuid, importo numeric)
     WHERE x.id IS NULL OR x.importo IS NULL OR x.importo <= 0 OR x.importo <> round(x.importo, 2)
        OR x.tipo IS NULL
        OR (t.transaction_type = 'credit' AND x.tipo NOT IN ('documento', 'invoice', 'prova_fattura'))
        OR (t.transaction_type = 'debit' AND x.tipo NOT IN ('scadenza', 'rata_fornitore', 'ricevuta', 'prova_ricevuta'))) THEN
    RAISE EXCEPTION 'Righe non valide: controlla documenti e importi.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_righe) AS x(tipo text, id uuid, importo numeric)
     GROUP BY x.tipo, x.id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Lo stesso documento compare due volte.' USING ERRCODE = '22023';
  END IF;
  SELECT sum(x.importo) INTO v_somma
    FROM jsonb_to_recordset(p_righe) AS x(tipo text, id uuid, importo numeric);
  IF v_somma > v_resto THEN
    RAISE EXCEPTION 'Stai abbinando % € ma sul movimento restano % €.', v_somma, v_resto USING ERRCODE = '22023';
  END IF;

  FOR r IN
    SELECT x.tipo, x.id, x.importo, x.quote, x.richiesta
      FROM jsonb_to_recordset(p_righe) AS x(tipo text, id uuid, importo numeric, quote jsonb, richiesta uuid)
     ORDER BY x.tipo, x.id
  LOOP
    v_conta := v_conta + 1;

    IF r.tipo IN ('documento','prova_fattura') AND EXISTS (SELECT 1 FROM public.documenti_fiscali f WHERE f.company_id=v_company AND f.id=r.id) THEN
      PERFORM private.fattura_verifica_commesse_accesso(v_company,r.id);
    END IF;
    IF r.tipo IN ('invoice','prova_fattura') AND EXISTS (SELECT 1 FROM public.invoices f WHERE f.company_id=v_company AND f.id=r.id) THEN
      PERFORM private.fattura_importata_verifica_commesse(v_company,r.id);
    END IF;
    IF r.tipo IN ('prova_ricevuta','rata_fornitore','ricevuta','scadenza') THEN
      PERFORM private.banca_uscita_verifica_commesse(v_company,r.tipo,r.id);
    END IF;
    IF r.tipo = 'documento' THEN
      SELECT id, company_id, numero, stato, totale_da_pagare, importo_pagato INTO d
        FROM public.documenti_fiscali WHERE id = r.id AND deleted_at IS NULL FOR UPDATE;
      IF NOT FOUND OR d.company_id <> v_company THEN
        RAISE EXCEPTION 'Fattura non trovata' USING ERRCODE = 'P0002';
      END IF;
      IF d.stato IN ('bozza', 'annullata', 'stornata', 'in_invio') THEN
        RAISE EXCEPTION 'La fattura n. % adesso non si può incassare (stato: %).', d.numero, d.stato USING ERRCODE = '22023';
      END IF;
      v_residuo := round(coalesce(d.totale_da_pagare, 0) - coalesce(d.importo_pagato, 0)
                         - public.documento_stornato_totale(d.id), 2);
      IF r.importo > v_residuo THEN
        RAISE EXCEPTION 'Sulla fattura n. % restano % €: non puoi abbinarne %.', d.numero, v_residuo, r.importo USING ERRCODE = '22023';
      END IF;
      IF EXISTS (SELECT 1 FROM public.bank_reconciliations x
                  WHERE x.transaction_id = t.id AND x.documento_id = d.id AND x.unmatched_at IS NULL) THEN
        RAISE EXCEPTION 'La fattura n. % è già su questo movimento.', d.numero USING ERRCODE = '23505';
      END IF;
      if r.quote is not null then
       if r.richiesta is null then raise exception 'Identificativo richiesta quote obbligatorio' using errcode='22023';end if;
       v_mov:=public.registra_incasso_quote_commesse(v_company,d.id,r.richiesta,r.importo,'bonifico',v_data,
         left(coalesce(nullif(btrim(t.description),''),'Bonifico'),140),'[BANCA:'||t.id::text||']',r.quote);
      else
       v_mov := private.registra_incasso_atomico(v_company,d.id,r.importo,'bonifico',v_data,
        left(coalesce(nullif(btrim(t.description), ''), 'Bonifico'), 140),'[BANCA:' || t.id::text || ']');
      end if;
      UPDATE public.prima_nota_entries SET bank_transaction_id = t.id WHERE movimento_id = v_mov;
      SELECT CASE WHEN count(DISTINCT q.scadenza) = 1 THEN (array_agg(DISTINCT q.scadenza))[1] ELSE NULL END
        INTO v_scad
        FROM private.fattura_incasso_movimenti p
        JOIN private.fattura_incasso_scadenze q ON q.pn = p.pn
       WHERE p.movimento = v_mov;
      INSERT INTO public.bank_reconciliations (
        company_id, transaction_id, documento_id, scadenza_id, movimento_id, matched_amount,
        match_type, matched_at, matched_by, notes, ripartita)
      VALUES (v_company, t.id, d.id, v_scad, v_mov, r.importo, 'manual', now(), auth.uid(),
        'Fattura n. ' || d.numero || coalesce(' · ' || v_nota, ''), true);

    ELSIF r.tipo = 'invoice' THEN
      SELECT id, company_id, invoice_number, status, total, paid_amount, external_provider, deleted_at INTO i
        FROM public.invoices WHERE id = r.id FOR UPDATE;
      IF NOT FOUND OR i.company_id <> v_company OR i.deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'Fattura non trovata' USING ERRCODE = 'P0002';
      END IF;
      IF i.status NOT IN ('issued', 'sent', 'delivered', 'overdue') THEN
        RAISE EXCEPTION 'La fattura n. % adesso non si può incassare (stato: %).', i.invoice_number, i.status USING ERRCODE = '22023';
      END IF;
      v_residuo := round(coalesce(i.total, 0) - coalesce(i.paid_amount, 0), 2);
      IF r.importo > v_residuo THEN
        RAISE EXCEPTION 'Sulla fattura n. % restano % €: non puoi abbinarne %.', i.invoice_number, v_residuo, r.importo USING ERRCODE = '22023';
      END IF;
      IF EXISTS (SELECT 1 FROM public.bank_reconciliations x
                  WHERE x.transaction_id = t.id AND x.invoice_id = i.id AND x.unmatched_at IS NULL) THEN
        RAISE EXCEPTION 'La fattura n. % è già su questo movimento.', i.invoice_number USING ERRCODE = '23505';
      END IF;
      INSERT INTO public.bank_reconciliations (
        company_id, transaction_id, invoice_id, matched_amount, match_type, matched_at, matched_by, notes, ripartita)
      VALUES (v_company, t.id, i.id, r.importo, 'manual', now(), auth.uid(), v_nota, true)
      RETURNING id INTO v_rec;
      INSERT INTO public.invoice_payments (invoice_id, company_id, amount, payment_date, payment_method, reference, notes)
      VALUES (i.id, v_company, r.importo, v_data, 'bonifico', 'recon:' || v_rec::text, 'Riconciliazione bancaria (ripartita)');
      IF i.external_provider IS NOT NULL THEN
        v_esterne := v_esterne || jsonb_build_object(
          'invoice_id', i.id, 'numero', i.invoice_number, 'importo', r.importo, 'provider', i.external_provider,
          'saldata', r.importo >= v_residuo - 0.005);
      END IF;

    ELSIF r.tipo = 'prova_fattura' THEN
      -- 18/11/2026: fattura già segnata pagata senza banca. Il movimento ne è la prova: la fattura,
      -- lo scadenzario e i pagamenti non cambiano.
      SELECT x.id, x.company_id, x.numero,
             round(x.totale_da_pagare - coalesce(x.importo_pagato, 0) - coalesce(x.stornato, 0), 2) AS residuo
        INTO d FROM public.documenti_fiscali_elenco_operativo x WHERE x.id = r.id AND x.deleted_at IS NULL;
      IF NOT FOUND OR d.company_id <> v_company THEN
        RAISE EXCEPTION 'Fattura non trovata' USING ERRCODE = 'P0002';
      END IF;
      IF d.residuo > 0.005 THEN
        RAISE EXCEPTION 'La fattura n. % non risulta pagata: va incassata, non collegata come prova.', d.numero USING ERRCODE = '22023';
      END IF;
      IF EXISTS (SELECT 1 FROM public.bank_reconciliations x
                  WHERE x.company_id = v_company AND x.unmatched_at IS NULL AND r.id IN (x.invoice_id, x.documento_id)) THEN
        RAISE EXCEPTION 'La fattura n. % ha già un movimento di banca collegato.', d.numero USING ERRCODE = '23505';
      END IF;
      INSERT INTO public.bank_reconciliations (
        company_id, transaction_id, invoice_id, documento_id, matched_amount, match_type, matched_at, matched_by, notes, ripartita, payment_source)
      VALUES (v_company, t.id,
        CASE WHEN EXISTS (SELECT 1 FROM public.invoices WHERE id = r.id AND company_id = v_company) THEN r.id END,
        CASE WHEN EXISTS (SELECT 1 FROM public.documenti_fiscali WHERE id = r.id AND company_id = v_company) THEN r.id END,
        r.importo, 'manual', now(), auth.uid(),
        '[PROVA] Fattura n. ' || d.numero || ' già segnata pagata' || coalesce(' · ' || v_nota, ''), true,
        jsonb_build_object('tipo', 'prova', 'documento_id', r.id));

    ELSIF r.tipo = 'prova_ricevuta' THEN
      SELECT f.id, f.company_id, f.numero_fattura AS numero, f.pagata_il,
             round(coalesce(f.netto_a_pagare, f.totale_documento), 2) AS imp INTO d
        FROM public.fatture_ricevute f WHERE f.id = r.id FOR UPDATE;
      IF NOT FOUND OR d.company_id <> v_company THEN
        RAISE EXCEPTION 'Fattura del fornitore non trovata' USING ERRCODE = 'P0002';
      END IF;
      IF d.pagata_il IS NULL THEN
        RAISE EXCEPTION 'La fattura n. % del fornitore non risulta pagata: va pagata, non collegata come prova.', d.numero USING ERRCODE = '22023';
      END IF;
      -- 18/11/2026: una fattura pagata con più RiBa passa in più distinte: più prove, fino al suo importo.
      IF EXISTS (SELECT 1 FROM public.bank_reconciliations x
                  WHERE x.transaction_id = t.id AND x.unmatched_at IS NULL AND x.fattura_ricevuta_id = r.id) THEN
        RAISE EXCEPTION 'La fattura n. % del fornitore è già su questo movimento.', d.numero USING ERRCODE = '23505';
      END IF;
      IF (SELECT coalesce(sum(x.matched_amount), 0) FROM public.bank_reconciliations x
           WHERE x.company_id = v_company AND x.unmatched_at IS NULL AND x.fattura_ricevuta_id = r.id) + r.importo > coalesce(d.imp, 0) + 0.005 THEN
        RAISE EXCEPTION 'La fattura n. % del fornitore ha già movimenti di banca collegati per tutto il suo importo.', d.numero USING ERRCODE = '23505';
      END IF;
      INSERT INTO public.bank_reconciliations (
        company_id, transaction_id, fattura_ricevuta_id, matched_amount, match_type, matched_at, matched_by, notes, ripartita, payment_source)
      VALUES (v_company, t.id, r.id, r.importo, 'manual', now(), auth.uid(),
        '[PROVA] Fattura fornitore n. ' || d.numero || ' già segnata pagata' || coalesce(' · ' || v_nota, ''), true,
        jsonb_build_object('tipo', 'prova', 'fattura_ricevuta_id', r.id));

    ELSIF r.tipo IN ('rata_fornitore','ricevuta') THEN
      PERFORM private.fornitore_registra_quota_banca(v_company,t.id,r.tipo,r.id,r.importo,v_data,v_nota);

    ELSE
      SELECT * INTO s FROM public.scadenze WHERE id = r.id AND company_id = v_company FOR UPDATE;
      IF s.id IS NULL OR s.direction <> 'uscita' OR s.status = 'annullata' THEN
        RAISE EXCEPTION 'Scadenza non compatibile con questa uscita.' USING ERRCODE = '22023';
      END IF;
      v_residuo := round(coalesce(s.amount, 0) - coalesce(s.paid_amount, 0), 2);
      IF r.importo > v_residuo THEN
        RAISE EXCEPTION 'Su «%» restano % €: non puoi abbinarne %.', s.description, v_residuo, r.importo USING ERRCODE = '22023';
      END IF;
      IF EXISTS (SELECT 1 FROM public.bank_reconciliations x
                  WHERE x.transaction_id = t.id AND x.scadenza_id = s.id AND x.unmatched_at IS NULL) THEN
        RAISE EXCEPTION 'Questa scadenza è già su questo movimento.' USING ERRCODE = '23505';
      END IF;
      v_esito := public.mark_scadenza_paid_con_richiesta(
        s.id, r.importo, 'bonifico', v_data, NULL, 'banca',
        md5(t.id::text || ':' || s.id::text)::uuid)::jsonb;
      IF v_esito ? 'error' THEN RAISE EXCEPTION '%', v_esito ->> 'error'; END IF;
      v_pn := (v_esito ->> 'prima_nota_entry_id')::uuid;
      IF v_pn IS NULL THEN RAISE EXCEPTION 'Pagamento non registrato'; END IF;
      UPDATE public.prima_nota_entries SET bank_transaction_id = t.id WHERE id = v_pn AND company_id = v_company;
      INSERT INTO public.bank_reconciliations (
        company_id, transaction_id, scadenza_id, matched_amount, match_type, matched_at, matched_by, notes, ripartita)
      VALUES (v_company, t.id, s.id, r.importo, 'manual', now(), auth.uid(), '[PAGAMENTO_UNICO] ' || v_pn::text, true);
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'righe', v_conta,
    'abbinato', round(v_abbinato + v_somma, 2),
    'resto', round(v_resto - v_somma, 2),
    'esterne', v_esterne);
END $function$
