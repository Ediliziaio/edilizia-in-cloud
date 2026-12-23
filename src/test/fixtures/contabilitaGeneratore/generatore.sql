-- Il corpo di contabilita_genera_da_documenti in produzione il 22/12/2026, prima di 20300115093000.
CREATE OR REPLACE FUNCTION public.contabilita_genera_da_documenti(p_company uuid, p_anno integer, p_solo uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  k jsonb;
  v_dal date := make_date(p_anno, 1, 1);
  v_al date := make_date(p_anno, 12, 31);
  e record; r record; v_righe jsonb; v_nc boolean; v_conto text; v_causale text; v_origine text;
  n_em int := 0; n_ric int := 0; n_inc int := 0; n_pag int := 0; n_alt int := 0;
  s_testata int := 0; s_gia int := 0; s_errori jsonb := '[]'::jsonb;
  v_avvisi jsonb := '[]'::jsonb; v_da_verificare text; v_dif_conto text; v_n6 boolean; v_rc_imp numeric; v_rc_iva numeric; v_rc_detr numeric; v_cat text; v_sconto numeric; v_conto_sconto text;
  imp numeric; iva numeric; tot numeric; dif numeric; rit numeric; netto numeric; v_split boolean;
  v_ricavo_altro text; v_costo_altro text; v_indetraibile numeric; v_banca text; v_contro text; n_mov int := 0; s_giro int := 0; v_cedolini boolean; n_ced int := 0; v_viva public.contabilita_scritture; v_f24 jsonb; v_trib record; n_rif int := 0; v_banca_f24 numeric;
BEGIN
  IF NOT public.contabilita_puo_scrivere(p_company) AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  IF p_anno IS NULL OR p_anno NOT BETWEEN 2000 AND 2100 THEN RAISE EXCEPTION 'Esercizio non valido' USING ERRCODE = '22023'; END IF;
  -- Due generazioni insieme non registrano due volte lo stesso documento.
  PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || p_company, 0));

  PERFORM private.fattura_collisioni_prepara_contabilita(p_company,p_anno,false,true);
  SELECT coalesce(jsonb_object_agg(chiave, id), '{}'::jsonb) INTO k FROM (
    SELECT DISTINCT ON (chiave) chiave, id FROM (
      SELECT coalesce(codice_standard, codice) AS chiave, id, codice_standard IS NOT NULL AS esplicito, codice
        FROM public.contabilita_conti WHERE company_id = p_company AND movimentabile AND attivo
    ) x ORDER BY chiave, esplicito DESC, codice
  ) y;
  IF NOT (k ? '05.01' AND k ? '20.01' AND k ? '13.10' AND k ? '05.10' AND k ? '13.04' AND k ? '06.01' AND k ? '30.01') THEN
    RAISE EXCEPTION 'Mancano i conti per clienti, fornitori, banca, IVA, ricavi e acquisti (05.01, 05.10, 06.01, 13.04, 13.10, 20.01, 30.01): carica il piano standard o indica a quali conti corrispondono' USING ERRCODE = '22023';
  END IF;
  -- Con i cedolini in contabilità il costo del personale nasce lì: stipendi pagati e F24
  -- di ritenute e contributi chiudono i debiti verso dipendenti, Erario e INPS.
  v_cedolini := EXISTS (SELECT 1 FROM public.hr_cedolini h WHERE h.company_id = p_company AND h.anno BETWEEN p_anno - 1 AND p_anno AND h.stato IN ('emesso', 'pagato') AND private.paghe_fonte_automatica(p_company,make_date(h.anno,h.mese,1))) OR EXISTS (SELECT FROM public.contabilita_scritture ps WHERE ps.company_id=p_company AND ps.origine='cedolini' AND ps.esercizio BETWEEN p_anno-1 AND p_anno AND NOT EXISTS(SELECT FROM public.contabilita_scritture st WHERE st.storno_di=ps.id));
  v_ricavo_altro := CASE WHEN k ? '20.04' THEN '20.04' ELSE '20.01' END;
  v_costo_altro := CASE WHEN k ? '30.40' THEN '30.40' ELSE '30.01' END;
  -- Dove va quello che il programma non sa classificare: un conto da guardare, non un ricavo o un costo.
  v_da_verificare := CASE WHEN k ? '13.90' THEN '13.90' END;

  -- Tutti i fatti dell'esercizio, in ordine di data: così anche i numeri seguono il calendario.
  FOR e IN SELECT * FROM (
  SELECT 'emessa', v.id, v.data_emissione, 1 FROM public.fatture_vendite_iva v
   WHERE v.company_id = p_company AND v.deleted_at IS NULL AND v.data_emissione BETWEEN v_dal AND v_al
     AND v.tipo IN ('fattura', 'fattura_pa', 'fattura_riepilogativa', 'fattura_accompagnatoria', 'parcella', 'nota_credito', 'nota_debito')
     AND coalesce(v.stato, '') NOT IN ('bozza', 'annullata', 'stornata', 'draft', 'cancelled', 'canceled', 'void', 'deleted', 'rifiutata', 'scartata')
  UNION ALL
  SELECT 'ricevuta', f.id, f.data_fattura, 2 FROM public.fatture_ricevute f
   WHERE f.company_id = p_company AND f.stato <> 'rifiutata' AND f.data_fattura BETWEEN v_dal AND v_al
  UNION ALL
  -- Un incasso o un pagamento datato prima della sua fattura si registra alla data della fattura:
  -- prima saltava un giro (la fattura non c'era ancora), o restava nell'anno prima per sempre.
  SELECT 'incasso', p.id, greatest(p.payment_date, i.issue_date), 3 FROM public.invoice_payments p JOIN public.invoices i ON i.id = p.invoice_id
   WHERE p.company_id = p_company AND greatest(p.payment_date, i.issue_date) BETWEEN v_dal AND v_al AND p.amount <> 0
     -- Le fatture native hanno gli incassi nella prima nota del documento: qui sarebbero doppi.
     AND NOT EXISTS (SELECT 1 FROM public.documenti_fiscali d WHERE d.id = p.invoice_id)
  UNION ALL
  SELECT 'incasso_fattura', i.id, greatest(least(coalesce(i.payment_date, i.due_date, i.issue_date), current_date), i.issue_date), 3 FROM public.invoices i
   WHERE i.company_id = p_company AND i.deleted_at IS NULL AND i.document_type IN ('invoice', 'credit_note')
     -- Anche le fatture tornate a zero: un incasso registrato e poi tolto va stornato.
     AND (coalesce(i.paid_amount, 0) > 0 OR EXISTS (SELECT 1 FROM public.contabilita_scritture s
            WHERE s.company_id = p_company AND s.origine = 'incasso_fattura' AND s.origine_id = i.id))
     AND greatest(least(coalesce(i.payment_date, i.due_date, i.issue_date), current_date), i.issue_date) BETWEEN v_dal AND v_al
     AND NOT EXISTS (SELECT 1 FROM public.invoice_payments p WHERE p.invoice_id = i.id)
     AND NOT EXISTS (SELECT 1 FROM public.documenti_fiscali d WHERE d.id = i.id)
  UNION ALL
  SELECT 'incasso_documento', pn.id, pn.entry_date, 3 FROM public.prima_nota_entries pn
   WHERE pn.company_id = p_company AND pn.documento_fiscale_id IS NOT NULL AND pn.entry_date BETWEEN v_dal AND v_al AND pn.amount <> 0
  UNION ALL
  SELECT 'ritenuta_subita', d.id, coalesce((d.pagato_at AT TIME ZONE 'Europe/Rome')::date, d.data_emissione), 4 FROM public.documenti_fiscali d
   WHERE d.company_id = p_company AND d.deleted_at IS NULL AND d.stato = 'pagata' AND coalesce(d.ritenuta_importo, 0) > 0
     AND coalesce((d.pagato_at AT TIME ZONE 'Europe/Rome')::date, d.data_emissione) BETWEEN v_dal AND v_al
  UNION ALL
  -- La data del pagamento: quella della fattura, altrimenti quella del costo collegato segnato pagato
  -- (le importazioni la mettono lì). Mai prima della fattura.
  SELECT 'pagamento', f.id, greatest(coalesce(f.pagata_il, cc.paid_date), f.data_fattura), 4 FROM public.fatture_ricevute f
    LEFT JOIN public.company_costs cc ON cc.id = f.company_cost_id AND cc.company_id = f.company_id AND cc.is_paid
   WHERE f.company_id = p_company AND coalesce(f.pagata_il, cc.paid_date) IS NOT NULL
     AND greatest(coalesce(f.pagata_il, cc.paid_date), f.data_fattura) BETWEEN v_dal AND v_al AND f.stato <> 'rifiutata'
     AND f.tipo_documento NOT IN ('TD04', 'TD08', 'TD16', 'passive_credit_note')
     -- Pagata dalla prima nota (pagamento del costo): lì c'è ogni versamento, con la sua data.
     AND NOT EXISTS (SELECT 1 FROM public.prima_nota_entries pn WHERE pn.company_id = p_company AND pn.cost_id = f.company_cost_id AND f.company_cost_id IS NOT NULL
                    AND pn.invoice_id IS NULL AND pn.documento_fiscale_id IS NULL)
     AND coalesce(f.totale_documento, 0) > 0 AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.company_id=p_company AND br.fattura_ricevuta_id=f.id AND br.payment_source->>'tipo'='quota_fornitore' AND br.payment_source->>'contabilita_quote_versione'='1' AND br.unmatched_at IS NULL)
  UNION ALL
  -- Ogni quota bancaria verificata è un fatto distinto, anche prima del saldo.
  SELECT 'pagamento_banca',br.id,greatest(t.booking_date,f.data_fattura),4
   FROM public.bank_reconciliations br
   JOIN public.bank_transactions t ON t.id=br.transaction_id AND t.company_id=br.company_id
   JOIN public.fatture_ricevute f ON f.id=br.fattura_ricevuta_id AND f.company_id=br.company_id
   WHERE br.company_id=p_company AND br.payment_source->>'tipo'='quota_fornitore' AND br.payment_source->>'contabilita_quote_versione'='1' AND br.unmatched_at IS NULL
    AND f.stato NOT IN('rifiutata','annullata','scartata','eliminata') AND br.matched_amount>0
    AND greatest(t.booking_date,f.data_fattura) BETWEEN v_dal AND v_al
    AND (p_solo IS NULL OR p_solo IN(br.id,f.id))
  UNION ALL
  -- Movimenti di prima nota che nessun documento racconta già: pagamenti dei costi, stipendi,
  -- F24, incassi e uscite senza fattura. Fuori gli incassi delle fatture (registro pagamenti e
  -- prima nota del documento) e i movimenti ricostruiti dagli F24 registrati a parte.
  SELECT 'prima_nota', pn.id, pn.entry_date, 5 FROM public.prima_nota_entries pn
   WHERE pn.company_id = p_company AND pn.entry_date BETWEEN v_dal AND v_al AND pn.amount <> 0
     AND pn.documento_fiscale_id IS NULL AND pn.invoice_id IS NULL AND pn.auto_source IS DISTINCT FROM 'bank_alignment'
     -- Un movimento «sciolto» che ha la sua gemella in un pagamento o incasso registrato dal documento
     -- (stesso importo entro 7 giorni, abbinati uno a uno) è lo stesso soldo: conta il documento.
     AND pn.id NOT IN (SELECT gm.id FROM public.contabilita_prima_nota_gemelle(p_company) gm)
  UNION ALL
  -- I cedolini del mese, tutti insieme: costo del personale e debiti che nascono.
  SELECT 'cedolini', md5('cedolini:' || p_company || ':' || h.anno || ':' || h.mese)::uuid,
         (make_date(h.anno, h.mese, 1) + interval '1 month - 1 day')::date, 5
    FROM public.hr_cedolini h
   WHERE h.company_id = p_company AND h.anno = p_anno AND h.stato IN ('emesso', 'pagato')
   GROUP BY h.anno, h.mese
  UNION
  SELECT 'cedolini', s.origine_id, s.data_registrazione, 5 FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.origine = 'cedolini' AND s.esercizio = p_anno
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
  UNION ALL
  SELECT 'f24', f.id, f.data_pagamento, 5 FROM public.f24_entries f
   WHERE f.company_id = p_company AND f.stato = 'pagato' AND f.data_pagamento BETWEEN v_dal AND v_al AND coalesce(f.importo, 0) <> 0
     -- Lo stesso versamento già in prima nota (stesso giorno, stesso importo): conta lì.
     AND NOT EXISTS (SELECT 1 FROM public.prima_nota_entries pn WHERE pn.company_id = p_company AND pn.direction = 'uscita'
                      AND pn.entry_date = f.data_pagamento AND pn.cost_id IS NULL
                      AND (abs(pn.amount - f.importo) < 0.01
                           -- Con più righe dello stesso importo il movimento ne copre una sola, la prima.
                           AND f.id = (SELECT h.id FROM public.f24_entries h WHERE h.company_id = p_company AND h.stato = 'pagato'
                                        AND h.data_pagamento = f.data_pagamento AND abs(h.importo - pn.amount) < 0.01 ORDER BY h.id LIMIT 1)
                        -- Un solo movimento per tutto l'F24 del giorno (più tributi): conta lì, diviso per tributo.
                        OR abs(pn.amount - (SELECT sum(g.importo) FROM public.f24_entries g WHERE g.company_id = p_company
                                              AND g.stato = 'pagato' AND g.data_pagamento = f.data_pagamento)) < 0.01))
  UNION ALL
  -- Scritture vive il cui documento non c'è più (annullato, rifiutato, cancellato, pagamento tolto):
  -- si stornano. L'id è quello della scrittura; con p_solo si guarda il documento.
  SELECT 'sparita', s.id, s.data_registrazione, 0 FROM public.contabilita_scritture s
   WHERE s.company_id = p_company AND s.esercizio = p_anno
     AND s.origine IN ('fattura_emessa', 'fattura_ricevuta', 'pagamento', 'incasso', 'prima_nota', 'pagamento_banca', 'incasso_documento', 'ritenuta_subita', 'f24')
     AND (p_solo IS NULL OR s.origine_id = p_solo OR (s.origine='pagamento_banca' AND EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.id=s.origine_id AND br.company_id=p_company AND br.fattura_ricevuta_id=p_solo)))
     AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
     AND NOT CASE s.origine
       WHEN 'fattura_emessa' THEN EXISTS (SELECT 1 FROM public.fatture_vendite_iva v WHERE v.id = s.origine_id AND v.company_id = p_company
              AND v.deleted_at IS NULL
              AND v.tipo IN ('fattura', 'fattura_pa', 'fattura_riepilogativa', 'fattura_accompagnatoria', 'parcella', 'nota_credito', 'nota_debito')
              AND coalesce(v.stato, '') NOT IN ('bozza', 'annullata', 'stornata', 'draft', 'cancelled', 'canceled', 'void', 'deleted', 'rifiutata', 'scartata'))
       WHEN 'fattura_ricevuta' THEN EXISTS (SELECT 1 FROM public.fatture_ricevute f WHERE f.id = s.origine_id AND f.company_id = p_company AND f.stato <> 'rifiutata')
       WHEN 'pagamento' THEN EXISTS (SELECT 1 FROM public.fatture_ricevute f
              LEFT JOIN public.company_costs cc ON cc.id = f.company_cost_id AND cc.company_id = f.company_id AND cc.is_paid
              WHERE f.id = s.origine_id AND f.company_id = p_company
              AND coalesce(f.pagata_il, cc.paid_date) IS NOT NULL AND f.stato <> 'rifiutata' AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.company_id=p_company AND br.fattura_ricevuta_id=f.id AND br.payment_source->>'tipo'='quota_fornitore' AND br.payment_source->>'contabilita_quote_versione'='1' AND br.unmatched_at IS NULL))
              -- pagamento_gia_in_prima_nota: lo stesso pagamento è vivo dalla prima nota del costo.
              AND (EXISTS (SELECT 1 FROM private.contabilita_doppi_sospesi ds WHERE ds.scrittura_id = s.id)
                   OR private.contabilita_pagamento_in_prima_nota(s.id) IS NOT TRUE)
       WHEN 'pagamento_banca' THEN EXISTS(SELECT 1 FROM public.bank_reconciliations br
         JOIN public.fatture_ricevute f ON f.id=br.fattura_ricevuta_id AND f.company_id=br.company_id
         WHERE br.id=s.origine_id AND br.company_id=p_company AND br.payment_source->>'tipo'='quota_fornitore' AND br.payment_source->>'contabilita_quote_versione'='1'
          AND br.unmatched_at IS NULL AND br.matched_amount>0 AND f.stato NOT IN('rifiutata','annullata','scartata','eliminata'))
       WHEN 'incasso_documento' THEN EXISTS (SELECT 1 FROM public.prima_nota_entries p WHERE p.id = s.origine_id
              AND p.company_id = p_company AND p.documento_fiscale_id IS NOT NULL AND p.amount <> 0)
       WHEN 'ritenuta_subita' THEN EXISTS (SELECT 1 FROM public.documenti_fiscali d WHERE d.id = s.origine_id
              AND d.company_id = p_company AND d.deleted_at IS NULL AND d.stato = 'pagata' AND coalesce(d.ritenuta_importo, 0) > 0)
       WHEN 'f24' THEN EXISTS (SELECT 1 FROM public.f24_entries f WHERE f.id = s.origine_id
              AND f.company_id = p_company AND f.stato = 'pagato' AND coalesce(f.importo, 0) <> 0)
       WHEN 'incasso' THEN EXISTS (SELECT 1 FROM public.invoice_payments p WHERE p.id = s.origine_id AND p.company_id = p_company AND p.amount <> 0)
       -- Un movimento che ha trovato dopo la sua gemella sul documento esce: il soldo lo conta il documento.
       WHEN 'prima_nota' THEN EXISTS (SELECT 1 FROM public.prima_nota_entries pn WHERE pn.id = s.origine_id AND pn.company_id = p_company AND pn.amount <> 0)
              AND s.origine_id NOT IN (SELECT gm.id FROM public.contabilita_prima_nota_gemelle(p_company) gm)
     END
  ) ev(tipo, id, data, ordine)
  WHERE p_solo IS NULL OR ev.id = p_solo OR ev.tipo = 'sparita'
   OR (ev.tipo='pagamento_banca' AND EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.id=ev.id AND br.company_id=p_company AND br.fattura_ricevuta_id=p_solo))
  ORDER BY ev.data, ev.ordine, ev.id
  LOOP
    k:=k-'__conto_fattura';
    v_origine := CASE e.tipo WHEN 'emessa' THEN 'fattura_emessa' WHEN 'ricevuta' THEN 'fattura_ricevuta' ELSE e.tipo END;
    -- Fatture, incassi di fatture importate, cedolini e prima nota si ricalcolano a ogni giro e si
    -- rifanno se il documento è cambiato; il resto, una volta registrato, resta.
    IF e.tipo NOT IN ('cedolini', 'incasso_fattura', 'emessa', 'ricevuta', 'sparita', 'prima_nota', 'pagamento_banca', 'f24') AND public.contabilita_documento_registrato(p_company, v_origine, e.id) THEN
      s_gia := s_gia + 1;
      CONTINUE;
    END IF;
    v_righe := '[]'::jsonb;
    BEGIN
      IF e.tipo = 'emessa' THEN
        SELECT * INTO r FROM public.fatture_vendite_iva
  WHERE id=e.id AND company_id=p_company AND deleted_at IS NULL AND data_emissione=e.data
    AND tipo IN ('fattura', 'fattura_pa', 'fattura_riepilogativa', 'fattura_accompagnatoria', 'parcella', 'nota_credito', 'nota_debito')
    AND coalesce(stato, '') NOT IN ('bozza', 'annullata', 'stornata', 'draft', 'cancelled', 'canceled', 'void', 'deleted', 'rifiutata', 'scartata');
        IF r.imponibile_totale IS NULL OR r.totale_documento IS NULL THEN s_testata := s_testata + 1; CONTINUE; END IF;
        -- Importi con segno: positivi = fattura, negativi = nota di credito (anche riga per riga).
        imp := r.imponibile_totale; iva := coalesce(r.iva_totale, 0); tot := r.totale_documento;
        -- Nota di credito: ogni importo col suo segno, anche se arriva positivo o misto (Fatture in Cloud).
        IF r.tipo = 'nota_credito' THEN imp := -abs(imp); iva := -abs(iva); tot := -abs(tot); END IF;
        v_nc := imp + iva < 0;
        -- Split payment: dichiarato sul documento, oppure fattura alla PA (codice destinatario di 6
        -- caratteri) importata, dove l'esigibilità non arriva.
        DECLARE quota_split numeric;
        BEGIN
          quota_split := CASE WHEN r.esigibilita_iva = 'S' THEN iva ELSE
            coalesce((SELECT sign(iva) * public.contabilita_quota_split_importata(i.external_tax_summary,iva,i.client_sdi_code)
                      FROM public.invoices i WHERE i.id=e.id AND i.company_id=p_company AND r.origine='importata'),0) END;
          v_split := quota_split <> 0;
          tot := tot - quota_split;
          iva := iva - quota_split;
        END;  -- il cliente paga senza IVA, la versa l'ente
        dif := round(tot - imp - iva, 2);
        IF imp = 0 AND iva = 0 AND tot = 0 THEN CONTINUE; END IF;
        -- Solo il totale, senza imponibile né IVA: non si sa cosa sia. Non si registra (e se c'era, si storna).
        IF imp = 0 AND iva = 0 THEN
          PERFORM public.contabilita_storna_viva(p_company, v_origine, e.id, 'Documento senza imponibile né IVA: da completare');
          s_testata := s_testata + 1;
          v_avvisi := v_avvisi || to_jsonb(format('Fattura emessa %s del %s: c''è solo il totale (%s €), senza imponibile né IVA. Non è nel giornale.',
            r.numero, to_char(r.data_emissione, 'DD/MM/YYYY'), tot));
          CONTINUE;
        END IF;
        -- La differenza fra totale e imponibile più IVA: il bollo (2 €) e i centesimi sono altri ricavi;
        -- oltre 1 € è da guardare (acconti, sconti, spese) e va su «Partite da verificare».
        v_dif_conto := v_ricavo_altro;
        IF abs(dif) > 1 AND abs(abs(dif) - 2) >= 0.005 AND v_da_verificare IS NOT NULL THEN
          v_dif_conto := v_da_verificare;
          v_avvisi := v_avvisi || to_jsonb(format('Fattura emessa %s del %s: %s € fra totale e imponibile più IVA, su «Partite da verificare».',
            r.numero, to_char(r.data_emissione, 'DD/MM/YYYY'), dif));
        ELSIF abs(dif) > 1 AND abs(abs(dif) - 2) >= 0.005 THEN
          v_avvisi := v_avvisi || to_jsonb(format('Fattura emessa %s del %s: %s € fra totale e imponibile più IVA, messi fra gli altri ricavi (manca il conto «Partite da verificare», 13.90).',
            r.numero, to_char(r.data_emissione, 'DD/MM/YYYY'), dif));
        END IF;
        -- Sconto in fattura dei bonus edilizi (art. 121): la riga negativa non abbassa il ricavo, è un
        -- credito d'imposta che l'azienda userà in compensazione negli F24 o cederà.
        SELECT coalesce(sum(abs(l.line_net)), 0) INTO v_sconto FROM public.invoice_lines l
         WHERE l.invoice_id = e.id AND l.line_net < 0 AND l.description ~* '(sconto in fattura|art\.? ?121|cessione del credito)';
        IF v_nc THEN v_sconto := -v_sconto; END IF;
        v_conto_sconto := CASE WHEN k ? '05.13' THEN '05.13' WHEN k ? '05.12' THEN '05.12' ELSE v_da_verificare END;
        IF v_sconto <> 0 AND v_conto_sconto IS NULL THEN
          v_avvisi := v_avvisi || to_jsonb(format('Fattura emessa %s del %s: sconto in fattura di %s € lasciato a riduzione del ricavo (manca il conto dei crediti d''imposta).',
            r.numero, to_char(r.data_emissione, 'DD/MM/YYYY'), v_sconto));
          v_sconto := 0;
        END IF;
        v_righe := public.contabilita_riga(k->>'05.01', 'dare', tot, r.cliente_snapshot->>'ragione_sociale')
                || public.contabilita_riga(k->>v_conto_sconto, 'dare', v_sconto, 'credito d''imposta da sconto in fattura')
                || public.contabilita_riga(k->>'20.01', 'avere', imp + v_sconto, NULL)
                || public.contabilita_riga(k->>'13.10', 'avere', iva, NULL)
                || public.contabilita_riga(k->>v_dif_conto, 'avere', dif, CASE WHEN v_dif_conto = v_da_verificare THEN 'differenza da verificare'
                     WHEN dif * sign(tot) > 0 THEN 'bollo e spese fuori imponibile' ELSE 'arrotondamenti e abbuoni' END);
        v_causale := CASE WHEN v_nc THEN 'Nota di credito emessa' WHEN v_split THEN 'Fattura emessa (split payment)' ELSE 'Fattura emessa' END;
        -- Già registrata: se il documento è cambiato dopo (importi, conto, righe) si storna e si rifà.
        SELECT s.* INTO v_viva FROM public.contabilita_scritture s
         WHERE s.company_id = p_company AND s.origine = v_origine AND s.origine_id = e.id
           AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
         ORDER BY s.created_at DESC LIMIT 1;
        IF v_viva.id IS NOT NULL THEN
          IF public.contabilita_righe_uguali(v_viva.id, v_righe) THEN s_gia := s_gia + 1; CONTINUE; END IF;
          -- revisioni automatiche delle provvisorie
          IF public.contabilita_rivedi_provvisoria(v_viva.id,v_righe,'Dati della fonte aggiornati: revisione della scrittura provvisoria') THEN
            n_rif:=n_rif+1; CONTINUE;
          END IF;
          PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, v_viva.data_registrazione),
            'Storno n. ' || v_viva.numero || '/' || v_viva.esercizio, 'Documento cambiato dopo la registrazione', v_viva.documento_numero, v_viva.documento_data,
            (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
               FROM public.contabilita_righe WHERE scrittura_id = v_viva.id), 'storno', v_viva.id, v_viva.id);
          n_rif := n_rif + 1;
        END IF;
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, r.data_emissione), v_causale, r.cliente_snapshot->>'ragione_sociale',
          r.numero, r.data_emissione, v_righe, v_origine, e.id, NULL);
        n_em := n_em + 1;

      ELSIF e.tipo = 'ricevuta' THEN
        SELECT f.*, c.category INTO r FROM public.fatture_ricevute f LEFT JOIN public.company_costs c ON c.id = f.company_cost_id WHERE f.id = e.id;
        IF r.imponibile_totale IS NULL OR r.iva_totale IS NULL THEN s_testata := s_testata + 1; CONTINUE; END IF;
        imp := r.imponibile_totale; iva := r.iva_totale; tot := coalesce(r.totale_documento, r.imponibile_totale + r.iva_totale);
        -- Nota di credito (anche quelle di Fatture in Cloud): ogni importo col suo segno.
        IF r.tipo_documento IN ('TD04', 'TD08', 'passive_credit_note') THEN imp := -abs(imp); iva := -abs(iva); tot := -abs(tot); END IF;
        v_nc := imp + iva < 0;
        IF imp = 0 AND iva = 0 THEN
          IF coalesce(tot, 0) <> 0 THEN
            PERFORM public.contabilita_storna_viva(p_company, v_origine, e.id, 'Documento senza imponibile né IVA: da completare');
            s_testata := s_testata + 1;
            v_avvisi := v_avvisi || to_jsonb(format('Fattura ricevuta %s del %s: c''è solo il totale (%s €), senza imponibile né IVA. Non è nel giornale.',
              r.numero_fattura, to_char(r.data_fattura, 'DD/MM/YYYY'), tot));
          END IF;
          CONTINUE;
        END IF;
        -- Reverse charge interno (edilizia, N6.x) senza la sua integrazione TD16: l'IVA si integra qui.
        SELECT coalesce(sum(coalesce(nullif(x->>'imponibile', '')::numeric, 0)), 0) INTO v_rc_imp
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.righe) = 'array' THEN r.righe ELSE '[]'::jsonb END) x
         WHERE x->>'natura_iva' LIKE 'N6%';
        IF v_rc_imp = 0 THEN
          SELECT coalesce(sum(coalesce(nullif(x->>'imponibile', '')::numeric, 0)), 0) INTO v_rc_imp
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r.riepilogo_iva) = 'array' THEN r.riepilogo_iva ELSE '[]'::jsonb END) x
           WHERE x->>'natura' LIKE 'N6%';
        END IF;
        v_rc_imp := abs(v_rc_imp) * CASE WHEN v_nc THEN -1 ELSE 1 END;
        v_n6 := v_rc_imp <> 0 AND r.tipo_documento NOT IN ('TD16', 'TD17', 'TD18', 'TD19', 'self_invoice')
          AND NOT EXISTS (SELECT 1 FROM public.fatture_ricevute g WHERE g.company_id = p_company AND g.tipo_documento = 'TD16'
                            AND g.cedente_piva IS NOT DISTINCT FROM r.cedente_piva AND abs(abs(g.imponibile_totale) - abs(v_rc_imp)) < 0.01);
        IF r.tipo_documento = 'TD16' OR (r.tipo_documento = 'self_invoice' AND EXISTS (
             -- Autofattura di cui c'è anche la fattura del fornitore: costo e debito vengono da quella.
             SELECT 1 FROM public.fatture_ricevute g WHERE g.company_id = p_company AND g.id <> r.id AND g.tipo_documento <> 'self_invoice'
                AND g.cedente_piva IS NOT DISTINCT FROM r.cedente_piva AND abs(abs(g.imponibile_totale) - abs(imp)) < 0.01
                AND abs(g.data_fattura - r.data_fattura) <= 31)) THEN
          -- Reverse charge interno: il costo e il debito verso il fornitore vengono dalla sua fattura.
          IF iva = 0 THEN CONTINUE; END IF;
          v_righe := public.contabilita_riga(k->>'05.10', 'dare', iva, r.cedente_ragione_sociale)
                  || public.contabilita_riga(k->>'13.10', 'avere', iva, NULL);
          v_causale := CASE WHEN r.tipo_documento = 'TD16' THEN 'Integrazione IVA reverse charge (TD16)' ELSE 'Integrazione IVA (autofattura)' END;
        ELSE
          v_cat := coalesce(r.category, r.categoria_ai);
          -- Senza categoria, una fattura in reverse charge edile è un subappalto.
          v_conto := public.contabilita_ruolo_disponibile(k, CASE WHEN v_cat IS NULL AND v_n6 THEN '30.02' ELSE CASE WHEN lower(btrim(coalesce(v_cat,''))) IN ('manutenzione','manutenzioni','professionista','professionisti','pedaggi','telepass') THEN private.contabilita_categoria_verificata(v_cat,EXISTS(SELECT 1 FROM public.contabilita_scritture legacy WHERE legacy.company_id=p_company AND legacy.origine='fattura_ricevuta' AND legacy.origine_id=r.id AND legacy.storno_di IS NULL AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture reverse_entry WHERE reverse_entry.storno_di=legacy.id))) ELSE public.contabilita_conto_da_categoria(v_cat) END  END);
          k:=k-'__conto_fattura';
          IF r.conto_generale_id IS NOT NULL THEN
            IF NOT EXISTS(SELECT 1 FROM public.contabilita_conti a WHERE a.id=r.conto_generale_id AND a.company_id=p_company AND a.attivo AND a.movimentabile AND a.natura='costo')THEN RAISE EXCEPTION 'Conto generale della fattura non più utilizzabile' USING ERRCODE='22023';END IF;
            k:=k||jsonb_build_object('__conto_fattura',r.conto_generale_id);v_conto:='__conto_fattura';
          END IF;
          -- IVA detraibile solo in parte (detraibilita_percentuale): la quota indetraibile è costo.
          v_indetraibile := round(iva * (100 - least(100, greatest(0, coalesce(r.detraibilita_percentuale, 100)))) / 100, 2);
          -- Il costo si divide per conto, riga per riga (conti_righe); il resto sul conto della fattura.
          v_righe := public.contabilita_righe_costo(k, r.righe, r.conti_righe, imp, v_indetraibile, v_conto, r.cedente_ragione_sociale)
                  || public.contabilita_riga(k->>'05.10', 'dare', iva - v_indetraibile, NULL);
          IF r.tipo_documento IN ('TD17', 'TD18', 'TD19', 'self_invoice') AND iva <> 0 THEN
            -- Integrazione estera e autofattura: il fornitore è debitore del solo imponibile, l'IVA va anche fra i debiti.
            v_righe := v_righe || public.contabilita_riga(k->>'13.04', 'avere', imp, r.cedente_ragione_sociale)
                               || public.contabilita_riga(k->>'13.10', 'avere', iva, NULL);
            v_causale := 'Integrazione reverse charge';
          ELSE
            -- Qualche fornitore scrive il totale già al netto della ritenuta d'acconto: il debito verso di
            -- lui è comunque imponibile più IVA (la ritenuta si toglie al pagamento, verso l'Erario), e
            -- la differenza non è un abbuono.
            IF coalesce(r.ritenuta_importo, 0) > 0 AND abs(tot - imp - iva + r.ritenuta_importo * sign(tot)) < 0.02 THEN
              tot := imp + iva;
            END IF;
            dif := round(tot - imp - iva, 2);
            -- La differenza: bollo e centesimi sono oneri diversi; la cassa previdenziale fuori imponibile
            -- è costo della fattura; il resto oltre 1 € va su «Partite da verificare».
            v_dif_conto := v_costo_altro;
            IF abs(dif) > 1 AND abs(abs(dif) - abs(coalesce(r.bollo_importo, 0))) >= 0.01 THEN
              IF coalesce(r.cassa_previdenziale, 0) <> 0 AND (abs(abs(dif) - abs(r.cassa_previdenziale)) < 0.02
                   OR abs(abs(dif) - round(abs(r.cassa_previdenziale) * 1.22, 2)) < 0.02) THEN
                v_dif_conto := v_conto;
              ELSIF v_da_verificare IS NOT NULL THEN
                v_dif_conto := v_da_verificare;
                v_avvisi := v_avvisi || to_jsonb(format('Fattura ricevuta %s del %s: %s € fra totale e imponibile più IVA, su «Partite da verificare».',
                  r.numero_fattura, to_char(r.data_fattura, 'DD/MM/YYYY'), dif));
              ELSE
                v_avvisi := v_avvisi || to_jsonb(format('Fattura ricevuta %s del %s: %s € fra totale e imponibile più IVA, messi fra gli oneri diversi (manca il conto «Partite da verificare», 13.90).',
                  r.numero_fattura, to_char(r.data_fattura, 'DD/MM/YYYY'), dif));
              END IF;
            END IF;
            v_righe := v_righe || public.contabilita_riga(k->>'13.04', 'avere', tot, r.cedente_ragione_sociale)
                               || public.contabilita_riga(k->>v_dif_conto, 'dare', dif, CASE WHEN v_dif_conto = v_da_verificare THEN 'differenza da verificare'
                                    WHEN v_dif_conto = v_conto THEN 'cassa previdenziale' WHEN dif * sign(tot) > 0 THEN 'bollo e spese fuori imponibile' ELSE 'arrotondamenti e abbuoni' END);
            v_causale := CASE WHEN v_nc THEN 'Nota di credito ricevuta' ELSE 'Fattura ricevuta' END;
            IF v_n6 THEN
              -- Reverse charge edile: l'IVA si integra (a debito e, per la parte detraibile, a credito).
              v_rc_iva := round(v_rc_imp * 22 / 100, 2);
              v_rc_detr := round(v_rc_iva * least(100, greatest(0, coalesce(r.detraibilita_percentuale, 100))) / 100, 2);
              v_righe := v_righe || public.contabilita_riga(k->>'05.10', 'dare', v_rc_detr, 'IVA reverse charge integrata')
                                 || public.contabilita_riga(k->>v_conto, 'dare', v_rc_iva - v_rc_detr, 'IVA reverse charge indetraibile')
                                 || public.contabilita_riga(k->>'13.10', 'avere', v_rc_iva, 'IVA reverse charge integrata');
              v_causale := CASE WHEN v_nc THEN 'Nota di credito ricevuta (reverse charge)' ELSE 'Fattura ricevuta (reverse charge)' END;
            END IF;
          END IF;
        END IF;
        -- Già registrata: se il documento è cambiato dopo (importi, conto, righe) si storna e si rifà.
        SELECT s.* INTO v_viva FROM public.contabilita_scritture s
         WHERE s.company_id = p_company AND s.origine = v_origine AND s.origine_id = e.id
           AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
         ORDER BY s.created_at DESC LIMIT 1;
        IF v_viva.id IS NOT NULL THEN
          IF public.contabilita_righe_uguali(v_viva.id, v_righe) THEN s_gia := s_gia + 1; CONTINUE; END IF;
          -- revisioni automatiche delle provvisorie
          IF public.contabilita_rivedi_provvisoria(v_viva.id,v_righe,'Dati della fonte aggiornati: revisione della scrittura provvisoria') THEN
            n_rif:=n_rif+1; CONTINUE;
          END IF;
          PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, v_viva.data_registrazione),
            'Storno n. ' || v_viva.numero || '/' || v_viva.esercizio, 'Documento cambiato dopo la registrazione', v_viva.documento_numero, v_viva.documento_data,
            (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
               FROM public.contabilita_righe WHERE scrittura_id = v_viva.id), 'storno', v_viva.id, v_viva.id);
          n_rif := n_rif + 1;
        END IF;
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, r.data_fattura), v_causale, r.cedente_ragione_sociale,
          r.numero_fattura, r.data_fattura, v_righe, v_origine, e.id, NULL);
        n_ric := n_ric + 1;

      ELSIF e.tipo = 'incasso' THEN
        SELECT p.amount, p.payment_date, p.invoice_id, i.invoice_number, i.client_company_name, i.document_type INTO r
          FROM public.invoice_payments p JOIN public.invoices i ON i.id = p.invoice_id WHERE p.id = e.id;
        IF NOT public.contabilita_documento_registrato(p_company, 'fattura_emessa', r.invoice_id) THEN s_testata := s_testata + 1; CONTINUE; END IF;
        -- Su una nota di credito il «pagamento» è un rimborso al cliente.
        tot := CASE WHEN r.document_type IN ('credit_note', 'TD04', 'TD08') THEN -r.amount ELSE r.amount END;
        v_righe := public.contabilita_riga(public.contabilita_liquidita_incasso(p_company,e.id,k->>'06.01',k->>'06.02')::text, 'dare', tot, NULL)
                || public.contabilita_riga(k->>'05.01', 'avere', tot, r.client_company_name);
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, e.data),
          CASE WHEN tot < 0 THEN 'Rimborso nota di credito' ELSE 'Incasso fattura' END, r.client_company_name,
          r.invoice_number, NULL, v_righe, v_origine, e.id, NULL);
        n_inc := n_inc + 1;

      ELSIF e.tipo = 'incasso_fattura' THEN
        SELECT i.paid_amount, i.invoice_number, i.client_company_name, i.document_type INTO r FROM public.invoices i WHERE i.id = e.id;
        IF NOT public.contabilita_documento_registrato(p_company, 'fattura_emessa', e.id) THEN s_testata := s_testata + 1; CONTINUE; END IF;
        -- Nota di credito «pagata»: rimborsata o compensata, in ogni caso esce dal credito verso il cliente.
        tot := CASE WHEN r.document_type = 'credit_note' THEN -coalesce(r.paid_amount, 0) ELSE coalesce(r.paid_amount, 0) END;
        -- Fattura alla PA in split payment: l'ente paga il solo imponibile, anche se l'import la segna
        -- pagata per intero (l'IVA la versa lui all'Erario).
        DECLARE quota_split numeric; lordo numeric;
        BEGIN
          SELECT public.contabilita_quota_split_importata(i.external_tax_summary,i.tax_amount,i.client_sdi_code),abs(i.total)
            INTO quota_split,lordo FROM public.invoices i WHERE i.id=e.id AND i.company_id=p_company;
          IF quota_split > 0 THEN
            tot := sign(tot) * least(abs(tot), greatest(0,lordo-quota_split));
          END IF;
        END;
        -- L'incassato cresce a rate (500, poi altri 500) o torna indietro: si registra la differenza con
        -- quanto è già nel giornale per questa fattura (incassi e loro storni, sul credito verso il cliente).
        tot := tot - coalesce((SELECT sum(rr.avere - rr.dare) FROM public.contabilita_righe rr
                                 JOIN public.contabilita_scritture s ON s.id = rr.scrittura_id
                                WHERE s.company_id = p_company AND rr.conto_id = (k->>'05.01')::uuid
                                  AND ((s.origine = 'incasso_fattura' AND s.origine_id = e.id)
                                    OR (s.origine = 'storno' AND s.storno_di IN (SELECT x.id FROM public.contabilita_scritture x
                                          WHERE x.company_id = p_company AND x.origine = 'incasso_fattura' AND x.origine_id = e.id)))), 0);
        IF abs(tot) < 0.005 THEN s_gia := s_gia + 1; CONTINUE; END IF;
        v_righe := public.contabilita_riga(public.contabilita_liquidita_incasso(p_company,e.id,k->>'06.01',k->>'06.02')::text, 'dare', tot, NULL)
                || public.contabilita_riga(k->>'05.01', 'avere', tot, r.client_company_name);
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, e.data),
          CASE WHEN r.document_type = 'credit_note' AND tot < 0 THEN 'Rimborso nota di credito'
               WHEN r.document_type = 'credit_note' THEN 'Rimborso nota di credito annullato'
               WHEN tot < 0 THEN 'Incasso fattura annullato' ELSE 'Incasso fattura' END, r.client_company_name,
          r.invoice_number, NULL, v_righe, v_origine, e.id, NULL);
        n_inc := n_inc + 1;

      ELSIF e.tipo = 'incasso_documento' THEN
        SELECT pn.amount, pn.direction, pn.documento_fiscale_id, pn.account_label, pn.conto_liquidita_id, d.numero, d.cliente_snapshot->>'ragione_sociale' AS cliente INTO r
          FROM public.prima_nota_entries pn JOIN public.documenti_fiscali d ON d.id = pn.documento_fiscale_id WHERE pn.id = e.id;
        IF NOT public.contabilita_documento_registrato(p_company, 'fattura_emessa', r.documento_fiscale_id) THEN s_testata := s_testata + 1; CONTINUE; END IF;
        -- Un'uscita legata al documento è l'annullamento di un incasso: va al contrario.
        
        v_conto := CASE WHEN lower(coalesce(r.account_label,'')) LIKE 'cassa%' AND k ? '06.02' THEN '06.02' ELSE '06.01' END;
        -- liquidità dell'incasso nativo: il conto esplicito prevale sul ruolo generico
        IF r.conto_liquidita_id IS NOT NULL THEN
          k:=k||jsonb_build_object('liquidita incasso',r.conto_liquidita_id::text);v_conto:='liquidita incasso';
        END IF;
        v_righe := jsonb_build_array(
          jsonb_build_object('conto_id', k->>v_conto, CASE WHEN r.direction = 'entrata' THEN 'dare' ELSE 'avere' END, abs(r.amount)),
          jsonb_build_object('conto_id', k->>'05.01', CASE WHEN r.direction = 'entrata' THEN 'avere' ELSE 'dare' END, abs(r.amount), 'descrizione', r.cliente));
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, e.data),
          CASE WHEN r.direction = 'entrata' THEN 'Incasso fattura' ELSE 'Annullamento incasso' END, r.cliente,
          r.numero, NULL, v_righe, v_origine, e.id, NULL);
        n_inc := n_inc + 1;

      ELSIF e.tipo = 'ritenuta_subita' THEN
        SELECT d.ritenuta_importo, d.numero, d.cliente_snapshot->>'ragione_sociale' AS cliente INTO r FROM public.documenti_fiscali d WHERE d.id = e.id;
        IF NOT public.contabilita_documento_registrato(p_company, 'fattura_emessa', e.id) THEN s_testata := s_testata + 1; CONTINUE; END IF;
        IF NOT k ? '05.12' THEN RAISE EXCEPTION 'manca il conto delle ritenute subite (ruolo 05.12)'; END IF;
        v_righe := jsonb_build_array(
          jsonb_build_object('conto_id', k->>'05.12', 'dare', r.ritenuta_importo, 'descrizione', 'ritenuta d''acconto subita'),
          jsonb_build_object('conto_id', k->>'05.01', 'avere', r.ritenuta_importo, 'descrizione', r.cliente));
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, e.data), 'Ritenuta d''acconto subita', r.cliente,
          r.numero, NULL, v_righe, v_origine, e.id, NULL);
        n_alt := n_alt + 1;

      ELSIF e.tipo = 'pagamento_banca' THEN
        SELECT br.*, t.booking_date, coalesce(a.display_name,a.account_name) banca_nome,
         f.numero_fattura,f.cedente_ragione_sociale,f.netto_a_pagare,f.totale_documento,
         f.ritenuta_importo,f.trattenuta_garanzia,f.tipo_documento,f.imponibile_totale
         INTO r FROM public.bank_reconciliations br
         JOIN public.bank_transactions t ON t.id=br.transaction_id AND t.company_id=br.company_id
         JOIN public.bank_accounts a ON a.id=t.account_id AND a.company_id=br.company_id
         JOIN public.fatture_ricevute f ON f.id=br.fattura_ricevuta_id AND f.company_id=br.company_id
         WHERE br.id=e.id AND br.company_id=p_company AND br.unmatched_at IS NULL;
        IF NOT FOUND THEN CONTINUE; END IF;
        IF NOT public.contabilita_documento_registrato(p_company,'fattura_ricevuta',r.fattura_ricevuta_id) THEN
          s_testata:=s_testata+1;CONTINUE;
        END IF;
        -- Prima si annulla il vecchio saldo cumulativo. Se lo storno fallisce,
        -- questa quota non viene registrata: non può nascere un doppio pagamento.
        IF public.contabilita_documento_registrato(p_company,'pagamento',r.fattura_ricevuta_id) THEN
          PERFORM public.contabilita_storna_viva(p_company,'pagamento',r.fattura_ricevuta_id,'Pagamento suddiviso nelle quote bancarie verificate');
        END IF;
        tot:=r.matched_amount;
        rit:=coalesce(r.ritenuta_importo,0);
        netto:=coalesce(r.netto_a_pagare,r.totale_documento-rit-coalesce(r.trattenuta_garanzia,0));
        IF r.tipo_documento IN('TD17','TD18','TD19') OR netto<=0 THEN rit:=0;END IF;
        IF rit>0 THEN
          -- Differenza di arrotondamenti cumulativi: le ritenute quadrano al centesimo.
          SELECT coalesce(sum(br.matched_amount),0) INTO imp FROM public.bank_reconciliations br
           JOIN public.bank_transactions t ON t.id=br.transaction_id AND t.company_id=br.company_id
           WHERE br.company_id=p_company AND br.fattura_ricevuta_id=r.fattura_ricevuta_id
            AND br.unmatched_at IS NULL AND br.payment_source->>'tipo'='quota_fornitore'
            AND (t.booking_date,br.id)<(r.booking_date,r.id);
          rit:=round(rit*least(netto,imp+tot)/netto,2)-round(rit*least(netto,imp)/netto,2);
        END IF;
        IF rit<>0 AND NOT k?'13.12' THEN RAISE EXCEPTION 'Manca il conto delle ritenute da versare';END IF;
        SELECT id::text INTO v_conto FROM public.contabilita_conti
         WHERE company_id=p_company AND natura='attivo' AND movimentabile AND attivo
          AND nullif(btrim(r.banca_nome),'') IS NOT NULL AND lower(btrim(descrizione))=lower(btrim(r.banca_nome))
         ORDER BY codice LIMIT 1;
        v_righe:=public.contabilita_riga(k->>'13.04','dare',tot+rit,r.cedente_ragione_sociale)
         ||public.contabilita_riga(coalesce(v_conto,k->>'06.01'),'avere',tot,NULL)
         ||public.contabilita_riga(k->>'13.12','avere',rit,CASE WHEN rit<>0 THEN 'ritenuta da versare' END);
        SELECT s.* INTO v_viva FROM public.contabilita_scritture s WHERE s.company_id=p_company
         AND s.origine=v_origine AND s.origine_id=e.id
         AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture z WHERE z.storno_di=s.id)
         ORDER BY s.created_at DESC LIMIT 1;
        IF v_viva.id IS NOT NULL THEN
          IF public.contabilita_righe_uguali(v_viva.id,v_righe) THEN s_gia:=s_gia+1;CONTINUE;END IF;
          IF public.contabilita_rivedi_provvisoria(v_viva.id,v_righe,'Quota bancaria aggiornata') THEN
            n_rif:=n_rif+1;CONTINUE;
          END IF;
          PERFORM public.contabilita_storna_viva(p_company,v_origine,e.id,'Quota bancaria aggiornata');
        END IF;
        PERFORM public.contabilita_inserisci_scrittura(p_company,public.contabilita_data_utile(p_company,e.data),
         'Pagamento fornitore · quota bancaria',r.cedente_ragione_sociale,r.numero_fattura,NULL,
         v_righe,v_origine,e.id,NULL);
        n_pag:=n_pag+1;

      ELSIF e.tipo = 'pagamento' THEN
        SELECT f.totale_documento, f.netto_a_pagare, f.ritenuta_importo, f.trattenuta_garanzia, f.numero_fattura, f.cedente_ragione_sociale,
               f.tipo_documento, f.imponibile_totale INTO r
          FROM public.fatture_ricevute f WHERE f.id = e.id;
        IF NOT public.contabilita_documento_registrato(p_company, 'fattura_ricevuta', e.id) THEN s_testata := s_testata + 1; CONTINUE; END IF;
        rit := coalesce(r.ritenuta_importo, 0);
        netto := coalesce(r.netto_a_pagare, r.totale_documento - rit - coalesce(r.trattenuta_garanzia, 0));
        -- Integrazione estera: al fornitore si deve l'imponibile, l'IVA è solo in contabilità.
        IF r.tipo_documento IN ('TD17', 'TD18', 'TD19') THEN rit := 0; netto := coalesce(r.imponibile_totale, 0); END IF;
        IF netto <= 0 AND rit <= 0 THEN CONTINUE; END IF;
        IF rit > 0 AND NOT k ? '13.12' THEN RAISE EXCEPTION 'manca il conto delle ritenute da versare (ruolo 13.12)'; END IF;
        v_righe := jsonb_build_array(jsonb_build_object('conto_id', k->>'13.04', 'dare', netto + rit, 'descrizione', r.cedente_ragione_sociale));
        IF netto > 0 THEN v_righe := v_righe || jsonb_build_array(jsonb_build_object('conto_id', k->>'06.01', 'avere', netto)); END IF;
        IF rit > 0 THEN v_righe := v_righe || jsonb_build_array(jsonb_build_object('conto_id', k->>'13.12', 'avere', rit, 'descrizione', 'ritenuta d''acconto da versare')); END IF;
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, e.data), 'Pagamento fornitore', r.cedente_ragione_sociale,
          r.numero_fattura, NULL, v_righe, v_origine, e.id, NULL);
        n_pag := n_pag + 1;

      ELSIF e.tipo = 'prima_nota' THEN
        SELECT pn.*, c.category AS costo_categoria, c.name AS costo_nome, case when c.senza_fattura and c.company_id=p_company then c.conto_generale_id end as conto_uscita_esplicito, f.id AS fattura_id, f.cedente_ragione_sociale, f.netto_a_pagare,
               f.ritenuta_importo, f.totale_documento AS fattura_totale, f.trattenuta_garanzia, f.tipo_documento, f.imponibile_totale AS fattura_imponibile
          INTO r
          FROM public.prima_nota_entries pn
          LEFT JOIN public.company_costs c ON c.id = pn.cost_id
          LEFT JOIN LATERAL (SELECT * FROM public.fatture_ricevute x WHERE x.company_cost_id = pn.cost_id AND pn.cost_id IS NOT NULL
                                AND x.stato <> 'rifiutata'
                              ORDER BY x.data_fattura LIMIT 1) f ON true
         WHERE pn.id = e.id;
        v_banca := CASE WHEN lower(coalesce(r.account_label, '')) LIKE 'cassa%' AND k ? '06.02' THEN '06.02' ELSE '06.01' END;
        -- Più conti correnti: se il piano ha un conto con il nome della banca del movimento, è quello.
        SELECT id::text INTO v_conto FROM public.contabilita_conti
         WHERE company_id = p_company AND natura = 'attivo' AND movimentabile AND attivo
           AND btrim(coalesce(r.account_label, '')) <> '' AND lower(btrim(descrizione)) = lower(btrim(r.account_label))
         ORDER BY codice LIMIT 1;
        IF v_conto IS NOT NULL THEN k := k || jsonb_build_object('banca del movimento', v_conto); v_banca := 'banca del movimento'; END IF;

        -- conto di liquidità scelto esplicitamente
        IF r.conto_liquidita_id IS NOT NULL THEN
          IF NOT EXISTS(SELECT 1 FROM public.contabilita_conti c WHERE c.id=r.conto_liquidita_id AND c.company_id=p_company AND c.movimentabile AND c.attivo) THEN
            RAISE EXCEPTION 'Il conto di liquidità del movimento non è più disponibile';
          END IF;
          k:=k||jsonb_build_object('liquidita scelta',r.conto_liquidita_id::text); v_banca:='liquidita scelta';
        END IF;
        -- Importo con segno dal punto di vista della contropartita: uscita = dare, entrata (anche storno) = avere.
        tot := CASE WHEN r.direction = 'uscita' THEN abs(r.amount) ELSE -abs(r.amount) END;
        IF lower(coalesce(r.category, '')) ~ 'giroconto' THEN s_giro := s_giro + 1; CONTINUE; END IF;
        IF r.fattura_id IS NOT NULL THEN
          -- Pagamento (o storno del pagamento) di una fattura ricevuta: chiude il fornitore.
          IF NOT public.contabilita_documento_registrato(p_company, 'fattura_ricevuta', r.fattura_id) THEN s_testata := s_testata + 1; CONTINUE; END IF;
          IF public.contabilita_documento_registrato(p_company, 'pagamento', r.fattura_id) THEN s_gia := s_gia + 1; CONTINUE; END IF;
          rit := coalesce(r.ritenuta_importo, 0);
          netto := coalesce(r.netto_a_pagare, r.fattura_totale - rit - coalesce(r.trattenuta_garanzia, 0));
          IF r.tipo_documento IN ('TD17', 'TD18', 'TD19') OR coalesce(netto, 0) <= 0 THEN rit := 0; END IF;
          -- La ritenuta segue il pagamento in proporzione: col saldo è tutta versata all'Erario.
          rit := CASE WHEN rit > 0 THEN round(rit * tot / netto, 2) ELSE 0 END;
          IF rit <> 0 AND NOT k ? '13.12' THEN RAISE EXCEPTION 'manca il conto delle ritenute da versare (ruolo 13.12)'; END IF;
          v_righe := public.contabilita_riga(k->>'13.04', 'dare', tot + rit, r.cedente_ragione_sociale)
                  || public.contabilita_riga(k->>v_banca, 'avere', tot, NULL)
                  || public.contabilita_riga(k->>'13.12', 'avere', rit, CASE WHEN rit <> 0 THEN 'ritenuta d''acconto da versare' END);
          v_causale := CASE WHEN tot > 0 THEN 'Pagamento fornitore' ELSE 'Storno pagamento fornitore' END;
          v_contro := r.cedente_ragione_sociale;
        ELSIF r.direction = 'uscita' AND r.conto_uscita_esplicito IS NOT NULL
          AND NOT (coalesce(v_cedolini,false) AND lower(coalesce(r.category,'')) ~ '(stipend|salari|retribuz)' AND k ? '13.30') THEN
          IF NOT EXISTS (SELECT 1 FROM public.contabilita_conti cc WHERE cc.company_id=p_company
            AND cc.id=r.conto_uscita_esplicito AND cc.attivo AND cc.movimentabile AND cc.natura='costo') THEN
            RAISE EXCEPTION 'Verifica il conto di costo della uscita %', r.cost_id;
          END IF;
          v_contro := coalesce(r.costo_nome, r.description);
          v_righe := public.contabilita_riga(r.conto_uscita_esplicito::text,'dare',tot,v_contro)
                  || public.contabilita_riga(k->>v_banca,'avere',tot,NULL);
        ELSE
          v_contro := coalesce(r.costo_nome, r.description);
          v_conto := CASE
            WHEN r.scadenza_id IS NOT NULL AND k ? '13.30' AND EXISTS (
              SELECT 1 FROM public.hr_cedolini paga
              WHERE paga.company_id = p_company AND paga.scadenza_id = r.scadenza_id
                AND paga.stato IN ('emesso','pagato')
            ) THEN '13.30' /* netto da scadenza cedolino */
            WHEN v_cedolini AND lower(coalesce(r.category, '')) ~ '(stipend|salari|retribuz)' AND k ? '13.30' THEN '13.30'
            WHEN r.cost_id IS NOT NULL THEN public.contabilita_conto_da_categoria(coalesce(r.costo_categoria, r.category))
            WHEN lower(coalesce(r.category, '')) ~ '(pagamento_fornitore|^fornitor)' THEN '13.04'
            WHEN lower(coalesce(r.category, '')) ~ '^incass' THEN '05.01'
            WHEN r.direction = 'entrata' AND lower(coalesce(r.category, '')) ~ 'client' THEN '05.01'
            -- Credito d'imposta ceduto a una banca: entra il prezzo, esce il credito.
            WHEN r.direction = 'entrata' AND r.cost_id IS NULL AND lower(coalesce(r.category, '') || ' ' || coalesce(r.description, '')) ~ 'cessione (del |dei )?credit' THEN
              CASE WHEN k ? '05.13' THEN '05.13' ELSE '05.12' END
            -- Movimenti che non sono né ricavi né costi: denaro preso o reso in prestito, soci, utili.
            WHEN r.cost_id IS NULL AND lower(coalesce(r.category, '') || ' ' || coalesce(r.description, '')) !~ '(spes[ae]|interess|commission|istruttori)'
                 AND (lower(coalesce(r.category, '')) ~ '(finanziament|mutuo|prestit)'
                 OR lower(coalesce(r.description, '')) ~ '(erogazione|rata)( del| di)? (mutuo|finanziamento|prestito)') THEN '13.02'
            WHEN r.cost_id IS NULL AND lower(coalesce(r.category, '') || ' ' || coalesce(r.description, '')) ~ '(anticipo (su )?fattur|anticipo sbf|\msbf\M)'
                 AND lower(coalesce(r.category, '') || ' ' || coalesce(r.description, '')) !~ '(spes[ae]|interess|commission)' THEN '13.01'
            WHEN r.cost_id IS NULL AND lower(coalesce(r.category, '') || ' ' || coalesce(r.description, '')) ~ '(versament[oi] (dei |del )?soci|conto capitale|aumento (di )?capitale)' THEN '10.03'
            WHEN r.cost_id IS NULL AND r.direction = 'uscita' AND lower(coalesce(r.category, '') || ' ' || coalesce(r.description, '')) ~ '(dividend|distribuzione (degli )?utili)' THEN '10.04'
            -- Un pagamento di tasse senza il suo F24: il conto dalla descrizione; se non si capisce, da guardare.
            WHEN lower(coalesce(r.category, '')) ~ '(fiscal|f24|tribut|impost|tass)' AND r.cost_id IS NULL THEN
              CASE WHEN lower(coalesce(r.description, '')) ~ '\miva\M' AND k ? '13.11' THEN '13.11'
                   WHEN lower(coalesce(r.description, '')) ~ '(ires|irap|acconto)' AND k ? '05.12' THEN '05.12'
                   WHEN lower(coalesce(r.description, '')) ~ '(ritenut|1040|1001)' AND k ? '13.12' THEN '13.12'
                   WHEN lower(coalesce(r.description, '')) ~ '(inps|contribut|dm10)' AND v_cedolini AND k ? '13.20' THEN '13.20'
                   WHEN lower(coalesce(r.description, '')) ~ '(inps|contribut|dm10)' AND k ? '30.11' THEN '30.11'
                   WHEN v_da_verificare IS NOT NULL THEN v_da_verificare
                   WHEN k ? '13.13' THEN '13.13' WHEN k ? '13.11' THEN '13.11' ELSE '30.40' END
            WHEN r.cost_id IS NOT NULL THEN public.contabilita_conto_da_categoria(coalesce(r.costo_categoria, r.category))
            -- Un'entrata che non si sa cosa sia non è un ricavo: si guarda.
            WHEN r.direction = 'entrata' THEN coalesce(v_da_verificare, v_ricavo_altro)
            WHEN lower(coalesce(r.category, '')) IN ('', 'altro', 'altre') THEN v_costo_altro
            ELSE public.contabilita_conto_da_categoria(r.category)
          END;
          IF NOT k ? v_conto THEN
            IF v_conto IN ('13.02', '13.01', '10.03', '10.04') THEN
              v_avvisi := v_avvisi || to_jsonb(format('Movimento del %s (%s €): serve il conto %s nel piano, registrato su %s.',
                to_char(r.entry_date, 'DD/MM/YYYY'), abs(r.amount), v_conto, coalesce(v_da_verificare, 'altri ricavi/oneri diversi')));
            END IF;
            v_conto := coalesce(v_da_verificare, CASE WHEN r.direction = 'entrata' THEN v_ricavo_altro ELSE v_costo_altro END);
          END IF;
          IF v_conto = v_da_verificare OR (v_da_verificare IS NULL AND r.direction = 'entrata' AND v_conto = v_ricavo_altro AND r.cost_id IS NULL
               AND lower(coalesce(r.category, '')) !~ '(ricav|vendit|rimbors|interess|contribut)') THEN
            v_avvisi := v_avvisi || to_jsonb(format('Movimento di prima nota del %s (%s €, «%s»): %s, va classificato.',
              to_char(r.entry_date, 'DD/MM/YYYY'), abs(r.amount), coalesce(r.description, r.category, ''),
              CASE WHEN v_conto = v_da_verificare THEN 'su «Partite da verificare»' ELSE 'messo fra gli altri ricavi (manca il conto «Partite da verificare», 13.90)' END));
          END IF;
          v_righe := coalesce(CASE WHEN r.direction = 'uscita' THEN private.paghe_righe_cassa_edile(p_company, k, r.scadenza_id, tot, v_contro) END,
                    public.contabilita_riga(k->>v_conto, 'dare', tot, v_contro))
                  || public.contabilita_riga(k->>v_banca, 'avere', tot, NULL);
          -- Il movimento paga un F24 registrato (stesso giorno, l'importo di un tributo o di tutto
          -- l'F24 del giorno): ogni tributo va sul suo conto, come se l'F24 si registrasse da sé.
          IF r.direction = 'uscita' AND r.cost_id IS NULL THEN
            SELECT jsonb_agg(jsonb_build_object('id', g.id, 't', g.tributo_code, 'd', g.tributo_descrizione, 'i', g.importo) ORDER BY g.tributo_code, g.id) INTO v_f24
              FROM public.f24_entries g
             WHERE g.company_id = p_company AND g.stato = 'pagato' AND g.data_pagamento = r.entry_date AND coalesce(g.importo, 0) <> 0
               AND (abs((SELECT sum(h.importo) FROM public.f24_entries h WHERE h.company_id = p_company AND h.stato = 'pagato'
                           AND h.data_pagamento = r.entry_date) - abs(r.amount)) < 0.01
                 OR g.id = (SELECT h.id FROM public.f24_entries h WHERE h.company_id = p_company AND h.stato = 'pagato'
                             AND h.data_pagamento = r.entry_date AND abs(h.importo - abs(r.amount)) < 0.01 ORDER BY h.id LIMIT 1));
            IF v_f24 IS NULL AND r.scadenza_id IS NOT NULL THEN
              -- F24 caricato dal PDF: una riga per codice tributo, debito meno credito.
              SELECT jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 't', x.t, 'd', x.d, 'i', x.i) ORDER BY x.sezione, x.rid) INTO v_f24
                FROM (SELECT CASE WHEN l.codice IN ('1701', '1704') AND NOT private.paghe_credito_su_0512(p_company, v.anno, v.mese, r.id) THEN '1001'
                                  WHEN l.sezione = 'inps' AND coalesce(l.causale, '') <> '' THEN l.causale
                                  ELSE l.codice END AS t,
                             concat_ws(' ', l.sezione, nullif(l.ente, ''), CASE WHEN l.codice IN ('1701', '1704') THEN l.codice END) AS d,
                             round(l.debito - l.credito, 2) AS i, l.sezione, l.id AS rid
                        FROM public.f24_versamenti v
                        JOIN public.f24_versamenti_righe l ON l.versamento_id = v.id
                       WHERE v.company_id = p_company AND v.scadenza_id = r.scadenza_id
                         AND abs(v.saldo - abs(r.amount)) < 0.01
                         AND (l.debito <> 0 OR l.credito <> 0)) x;
            END IF;
            IF v_f24 IS NOT NULL THEN
              -- Un tributo già registrato da solo (l'F24 è arrivato prima del movimento) ha già tolto
              -- la sua parte dalla banca: qui restano gli altri.
              SELECT jsonb_agg(t) INTO v_f24 FROM jsonb_array_elements(v_f24) t
               WHERE NOT public.contabilita_documento_registrato(p_company, 'f24', (t->>'id')::uuid);
              IF v_f24 IS NULL THEN s_gia := s_gia + 1; CONTINUE; END IF;
              SELECT sum((t->>'i')::numeric) INTO v_banca_f24 FROM jsonb_array_elements(v_f24) t;
              v_righe := public.contabilita_riga(k->>v_banca, 'avere', v_banca_f24 * sign(tot), NULL);
              FOR v_trib IN SELECT value AS t FROM jsonb_array_elements(v_f24) LOOP
                v_righe := v_righe || public.contabilita_riga(k->>(CASE /* credito IVA in compensazione */ WHEN (v_trib.t->>'i')::numeric < 0 AND k ? '05.11'
                         AND public.contabilita_ruolo_tributo(k, v_trib.t->>'t', v_cedolini) = '13.11' THEN '05.11'
                         ELSE public.contabilita_ruolo_tributo(k, v_trib.t->>'t', v_cedolini) END), 'dare',
                  (v_trib.t->>'i')::numeric * sign(tot), concat_ws(' ', 'tributo', v_trib.t->>'t', v_trib.t->>'d'));
              END LOOP;
              v_conto := '13.11';
            END IF;
          END IF;
          v_causale := CASE
            WHEN v_conto = '13.04' THEN 'Pagamento fornitore'
            WHEN v_conto = '05.01' THEN 'Incasso da cliente'
            WHEN v_conto = '13.30' THEN 'Pagamento stipendi'
            WHEN v_conto IN ('13.13', '13.11') THEN 'Versamento F24'
            WHEN r.direction = 'entrata' THEN 'Entrata di prima nota'
            ELSE 'Uscita di prima nota' END;
        END IF;
        -- Già registrato: se il movimento è cambiato (importo, categoria, la fattura arrivata dopo che lo
        -- spiega) si storna e si rifà, come i documenti.
        SELECT s.* INTO v_viva FROM public.contabilita_scritture s
         WHERE s.company_id = p_company AND s.origine = v_origine AND s.origine_id = e.id
           AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
         ORDER BY s.created_at DESC LIMIT 1;
        IF v_viva.id IS NOT NULL THEN
          IF public.contabilita_righe_uguali(v_viva.id, v_righe) THEN s_gia := s_gia + 1; CONTINUE; END IF;
          -- revisioni automatiche delle provvisorie
          IF public.contabilita_rivedi_provvisoria(v_viva.id,v_righe,'Dati della fonte aggiornati: revisione della scrittura provvisoria') THEN
            n_rif:=n_rif+1; CONTINUE;
          END IF;
          PERFORM public.contabilita_storna_viva(p_company, v_origine, e.id, 'Movimento cambiato dopo la registrazione');
          n_rif := n_rif + 1;
        END IF;
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, e.data), v_causale, coalesce(r.description, v_contro),
          r.reference_number, NULL, v_righe, v_origine, e.id, NULL);
        n_mov := n_mov + 1;

      ELSIF e.tipo = 'cedolini' THEN IF NOT private.paghe_fonte_automatica(p_company,e.data::date) THEN CONTINUE; END IF;
        SELECT sum(coalesce(h.lordo, 0)) AS lordo, sum(coalesce(h.ritenute_irpef, 0)) AS irpef,
               sum(coalesce(h.contributi_dipendente, 0)) AS cdip, sum(coalesce(h.contributi_datore, 0)) AS cdat,
               sum(coalesce(h.netto, coalesce(h.lordo, 0) - coalesce(h.ritenute_irpef, 0) - coalesce(h.contributi_dipendente, 0))) AS netto,
               count(*) AS n
          INTO r FROM public.hr_cedolini h
         WHERE h.company_id = p_company AND h.anno = extract(year FROM e.data)::int AND h.mese = extract(month FROM e.data)::int
           AND h.stato IN ('emesso', 'pagato');
        IF NOT (k ? '13.12' AND k ? '13.20' AND k ? '13.30') THEN
          RAISE EXCEPTION 'con i cedolini servono i conti Erario c/ritenute, debiti verso istituti previdenziali e debiti verso dipendenti (ruoli 13.12, 13.20, 13.30)';
        END IF;
        -- Il netto è quello del cedolino; quello che il lordo non spiega (altre trattenute) va fra i debiti diversi.
        dif := round(r.lordo - r.irpef - r.cdip - r.netto, 2);
        v_righe := public.contabilita_riga(k->>'30.10', 'dare', r.lordo, 'retribuzioni lorde')
                || public.contabilita_riga(k->>(CASE WHEN k ? '30.11' THEN '30.11' ELSE '30.10' END), 'dare', r.cdat, 'contributi a carico dell''azienda')
                || public.contabilita_riga(k->>'13.12', 'avere', r.irpef, 'ritenute IRPEF dei dipendenti')
                || public.contabilita_riga(k->>'13.20', 'avere', r.cdip + r.cdat, 'contributi da versare')
                || public.contabilita_riga(k->>'13.30', 'avere', r.netto, 'netto da pagare ai dipendenti')
                || public.contabilita_riga(k->>(CASE WHEN k ? '13.31' THEN '13.31' ELSE '13.30' END), 'avere', dif, 'altre trattenute');
        v_righe := public.paghe_righe_confermate(p_company,e.id,v_righe); -- Il mese si registra una volta, ma i cedolini cambiano (una bozza emessa dopo, una correzione):
        -- se la scrittura viva non corrisponde più, si storna e si rifà.
        SELECT s.* INTO v_viva FROM public.contabilita_scritture s
         WHERE s.company_id = p_company AND s.origine = 'cedolini' AND s.origine_id = e.id
           AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
         ORDER BY s.created_at DESC LIMIT 1;
        IF v_viva.id IS NOT NULL THEN
          IF (SELECT jsonb_agg(jsonb_build_array(conto_id, dare, avere) ORDER BY conto_id, dare, avere) FROM public.contabilita_righe WHERE scrittura_id = v_viva.id)
             = (SELECT jsonb_agg(jsonb_build_array((x->>'conto_id')::uuid, coalesce((x->>'dare')::numeric, 0), coalesce((x->>'avere')::numeric, 0))
                                 ORDER BY (x->>'conto_id')::uuid, coalesce((x->>'dare')::numeric, 0), coalesce((x->>'avere')::numeric, 0))
                  FROM jsonb_array_elements(v_righe) x) THEN
            s_gia := s_gia + 1; CONTINUE;
          END IF;
          IF r.n>0 AND public.contabilita_rivedi_provvisoria(v_viva.id,v_righe,'Cedolini del mese aggiornati') THEN
            n_rif:=n_rif+1; CONTINUE;
          END IF;
          PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, v_viva.data_registrazione),
            'Storno n. ' || v_viva.numero || '/' || v_viva.esercizio, 'Cedolini del mese cambiati', NULL, NULL,
            (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
               FROM public.contabilita_righe WHERE scrittura_id = v_viva.id),
            'storno', v_viva.id, v_viva.id);
        END IF;
        IF r.n = 0 THEN CONTINUE; END IF;
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, e.data), 'Cedolini del mese',
          r.n || ' cedolini di ' || to_char(e.data, 'MM/YYYY'), NULL, NULL, v_righe, v_origine, e.id, NULL);
        n_ced := n_ced + 1;

      ELSIF e.tipo = 'sparita' THEN
        SELECT s.* INTO v_viva FROM public.contabilita_scritture s WHERE s.id = e.id;
        IF v_viva.id IS NULL OR EXISTS(SELECT 1 FROM public.contabilita_scritture z WHERE z.storno_di=v_viva.id) THEN s_gia:=s_gia+1;CONTINUE;END IF;
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, v_viva.data_registrazione),
          'Storno n. ' || v_viva.numero || '/' || v_viva.esercizio, 'Documento annullato, rifiutato o cancellato', v_viva.documento_numero, v_viva.documento_data,
          (SELECT jsonb_agg(jsonb_build_object('conto_id', conto_id, 'dare', avere, 'avere', dare, 'descrizione', descrizione) ORDER BY riga)
             FROM public.contabilita_righe WHERE scrittura_id = v_viva.id), 'storno', v_viva.id, v_viva.id);
        n_rif := n_rif + 1;

      ELSIF e.tipo = 'f24' THEN
        SELECT * INTO r FROM public.f24_entries WHERE id = e.id;
        v_conto := public.contabilita_ruolo_tributo(k, r.tributo_code, v_cedolini);
        v_righe := public.contabilita_riga(k->>v_conto, 'dare', r.importo, concat_ws(' ', 'tributo', r.tributo_code, r.tributo_descrizione))
                || public.contabilita_riga(k->>'06.01', 'avere', r.importo, NULL);
        -- La prima nota paghe arrivata dopo cambia il conto: si rivede o si rifà, come i movimenti.
        SELECT s.* INTO v_viva FROM public.contabilita_scritture s
         WHERE s.company_id = p_company AND s.origine = v_origine AND s.origine_id = e.id
           AND NOT EXISTS (SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di = s.id)
         ORDER BY s.created_at DESC LIMIT 1;
        IF v_viva.id IS NOT NULL THEN
          IF public.contabilita_righe_uguali(v_viva.id, v_righe) THEN s_gia := s_gia + 1; CONTINUE; END IF;
          IF public.contabilita_rivedi_provvisoria(v_viva.id, v_righe, 'F24 ricalcolato: è cambiato il conto del tributo') THEN
            n_rif := n_rif + 1; CONTINUE;
          END IF;
          PERFORM private.contabilita_storna_viva(p_company, v_origine, e.id, 'F24 ricalcolato: è cambiato il conto del tributo');
          n_rif := n_rif + 1;
        END IF;
        PERFORM public.contabilita_inserisci_scrittura(p_company, public.contabilita_data_utile(p_company, e.data), 'Versamento F24',
          concat_ws(' ', 'F24', lpad(r.mese::text, 2, '0') || '/' || r.anno, r.tributo_code), r.tributo_code, NULL, v_righe, v_origine, e.id, NULL);
        n_mov := n_mov + 1;
      END IF;
    EXCEPTION WHEN others THEN
      s_errori := s_errori || jsonb_build_array(format('%s %s del %s: %s', e.tipo, e.id, to_char(e.data, 'DD/MM/YYYY'), SQLERRM));
    END;
  END LOOP;

  RETURN jsonb_build_object(
    'fatture_emesse', n_em, 'fatture_ricevute', n_ric, 'incassi', n_inc, 'pagamenti', n_pag, 'altre', n_alt,
    'movimenti', n_mov, 'giroconti_saltati', s_giro, 'cedolini', n_ced,
    'saltate_solo_testata', s_testata, 'gia_generate', s_gia, 'riallineate', n_rif, 'errori', s_errori,
    'avvisi', v_avvisi);
END 
$function$;
