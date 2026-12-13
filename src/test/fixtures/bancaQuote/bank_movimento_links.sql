CREATE OR REPLACE FUNCTION private.bank_movimento_links(p_company uuid, p_tx uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE t public.bank_transactions; r record; doc public.documenti_fiscali; inv public.invoices; s public.scadenze; pn public.prima_nota_entries; c public.company_costs;
 v_doc uuid; v_inv uuid; j jsonb; target jsonb; job uuid; jobs jsonb; financial jsonb:='[]'; contexts jsonb:='[]'; history jsonb:='[]'; matched numeric:=0; restricted boolean:=false; titolo text; url text; tipo text;
 billing boolean:=public.has_permission_for_company(auth.uid(),'can_view_billing',p_company); costs boolean:=public.puo_vedere_costi(auth.uid(), p_company);
BEGIN
 SELECT * INTO t FROM public.bank_transactions WHERE id=p_tx AND company_id=p_company;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF t.metadata->>'provider'='saltedge' AND t.metadata->>'currency_code'=t.currency AND jsonb_typeof(t.metadata->'amount')='number' THEN t.amount:=(t.metadata->>'amount')::numeric; END IF;
 FOR r IN SELECT * FROM public.bank_reconciliations WHERE transaction_id=t.id AND company_id=p_company ORDER BY matched_at,id LOOP
  doc:=NULL;inv:=NULL;s:=NULL;pn:=NULL;c:=NULL;jobs:='[]';v_doc:=coalesce(r.documento_id,(r.payment_source->>'documento_id')::uuid);v_inv:=coalesce(r.invoice_id,(r.payment_source->>'invoice_id')::uuid);url:=NULL;
  IF r.prima_nota_id IS NOT NULL THEN SELECT * INTO pn FROM public.prima_nota_entries WHERE id=r.prima_nota_id AND company_id=p_company;v_doc:=coalesce(v_doc,pn.documento_fiscale_id);v_inv:=coalesce(v_inv,pn.invoice_id);END IF;
  IF r.movimento_id IS NOT NULL THEN SELECT documento_id INTO v_doc FROM public.movimenti_cassa_native WHERE id=r.movimento_id AND company_id=p_company;END IF;
  IF coalesce(r.scadenza_id,(r.payment_source->>'scadenza_id')::uuid) IS NOT NULL THEN SELECT * INTO s FROM public.scadenze WHERE id=coalesce(r.scadenza_id,(r.payment_source->>'scadenza_id')::uuid) AND company_id=p_company;v_inv:=coalesce(v_inv,s.invoice_id);END IF;
  IF v_doc IS NOT NULL THEN SELECT * INTO doc FROM public.documenti_fiscali WHERE id=v_doc AND company_id=p_company;END IF;
  IF v_inv IS NOT NULL THEN SELECT * INTO inv FROM public.invoices WHERE id=v_inv AND company_id=p_company;END IF;
  IF coalesce(s.cost_id,pn.cost_id,(r.payment_source->>'cost_id')::uuid) IS NOT NULL THEN SELECT * INTO c FROM public.company_costs WHERE id=coalesce(s.cost_id,pn.cost_id,(r.payment_source->>'cost_id')::uuid) AND company_id=p_company;END IF;
  tipo:=CASE WHEN r.prima_nota_id IS NOT NULL OR r.payment_source IS NOT NULL THEN 'pagamento' WHEN v_doc IS NOT NULL THEN 'documento' WHEN v_inv IS NOT NULL THEN 'invoice' ELSE 'scadenza' END;
  titolo:=CASE WHEN v_doc IS NOT NULL AND billing THEN 'Fattura '||doc.numero WHEN v_inv IS NOT NULL AND billing THEN 'Fattura '||inv.invoice_number WHEN r.prima_nota_id IS NOT NULL AND public.has_permission_for_company(auth.uid(),'can_view_prima_nota',p_company) THEN pn.description WHEN costs THEN coalesce(s.description,c.name,'Pagamento') ELSE 'Documento riservato' END;
  IF billing AND doc.id IS NOT NULL THEN url:='/azienda/documenti/'||v_doc||'/dettaglio';ELSIF billing AND inv.id IS NOT NULL THEN url:='/azienda/documenti/importata/'||v_inv;ELSIF costs AND r.scadenza_id IS NOT NULL THEN url:='/azienda/scadenzario';END IF;
  FOR job IN SELECT x FROM (
    SELECT lq.ordine_id AS x FROM private.fattura_ledger_eventi le JOIN private.fattura_ledger_quote lq ON lq.evento_id=le.id
     WHERE le.company_id=p_company AND le.fattura_id=v_doc AND le.sorgente='movimento:'||r.movimento_id::text AND le.tipo='incasso'
       AND NOT EXISTS(SELECT 1 FROM private.fattura_ledger_eventi rev WHERE rev.company_id=p_company AND rev.storna_evento_id=le.id)
    UNION
    SELECT legacy.x FROM (SELECT doc.ordine_id x UNION SELECT inv.order_id UNION SELECT s.order_id UNION SELECT c.order_id UNION SELECT pn.order_id UNION SELECT (r.payment_source->>'order_id')::uuid UNION SELECT fo.ordine_id FROM public.fattura_ordine fo WHERE fo.fattura_id=v_doc AND fo.company_id=p_company) legacy
     WHERE NOT EXISTS(SELECT 1 FROM private.fattura_ledger_eventi le WHERE le.company_id=p_company AND le.fattura_id=v_doc AND le.sorgente='movimento:'||r.movimento_id::text AND le.tipo='incasso')
       AND (v_doc IS NULL OR (NOT EXISTS(SELECT 1 FROM private.fattura_commessa_ripartizioni fr WHERE fr.company_id=p_company AND fr.fattura_id=v_doc)
         AND (SELECT count(DISTINCT id) FROM (SELECT doc.ordine_id AS id UNION SELECT fo.ordine_id FROM public.fattura_ordine fo WHERE fo.fattura_id=v_doc AND fo.company_id=p_company) linked WHERE id IS NOT NULL)<=1))
  ) q WHERE x IS NOT NULL LOOP
   target:=private.bank_target(p_company,'commessa',job);IF target IS NOT NULL THEN jobs:=jobs||target;END IF;
  END LOOP;
  IF r.payment_source->>'tipo'='quota_fornitore' THEN
    tipo:='quota_fornitore';
    IF billing OR costs THEN
      titolo:=CASE WHEN r.rata_fornitore_id IS NULL THEN 'Fattura fornitore' ELSE 'Rata fornitore' END;
      IF r.fattura_ricevuta_id IS NOT NULL AND billing THEN
        SELECT titolo||' n. '||f.numero_fattura INTO titolo FROM public.fatture_ricevute f
        WHERE f.id=r.fattura_ricevuta_id AND f.company_id=p_company;
        url:='/azienda/documenti/fatture-ricevute';
      END IF;
    END IF;
  END IF;
  j:=jsonb_build_object('id',r.id,'kind',tipo,'label',coalesce(titolo,'Documento non disponibile'),'amount',r.matched_amount,'url',url,'jobs',jobs,'note',r.notes,'matched_at',r.matched_at,'unmatched_at',r.unmatched_at,'split',r.ripartita,'match_type',r.match_type,'adjustment',EXISTS(SELECT 1 FROM private.bank_adjustment_payments a WHERE a.prima_nota_id=r.prima_nota_id AND a.company_id=p_company),'existing_payment',r.prima_nota_id IS NOT NULL OR
    (r.payment_source IS NOT NULL AND r.payment_source->>'tipo' IS DISTINCT FROM 'quota_fornitore'));
  IF r.unmatched_at IS NULL THEN financial:=financial||j;matched:=matched+r.matched_amount;ELSE history:=history||j;END IF;
 END LOOP;
 -- Preserve visibility of legacy direct links that predate reconciliation rows.
 IF financial='[]'::jsonb AND (t.linked_invoice_id IS NOT NULL OR t.linked_cost_id IS NOT NULL OR t.linked_installment_id IS NOT NULL OR t.linked_scadenza_id IS NOT NULL) THEN
  titolo:='Collegamento storico';url:=NULL;jobs:='[]';
  IF t.linked_invoice_id IS NOT NULL AND billing THEN SELECT 'Fattura '||invoice_number,'/azienda/documenti/importata/'||id INTO titolo,url FROM public.invoices WHERE id=t.linked_invoice_id AND company_id=p_company;END IF;
  IF t.linked_cost_id IS NOT NULL AND costs THEN SELECT * INTO c FROM public.company_costs WHERE id=t.linked_cost_id AND company_id=p_company;titolo:=coalesce(c.name,titolo);target:=private.bank_target(p_company,'commessa',c.order_id);IF target IS NOT NULL THEN jobs:=jobs||target;END IF;END IF;
  financial:=jsonb_build_array(jsonb_build_object('id',NULL,'kind','storico','label',titolo,'amount',abs(t.amount),'url',url,'jobs',jobs,'split',false));matched:=abs(t.amount);
 END IF;
 FOR r IN SELECT * FROM public.bank_transaction_contexts WHERE transaction_id=t.id AND company_id=p_company AND removed_at IS NULL ORDER BY created_at,id LOOP
  target:=private.bank_target(p_company,r.kind,r.target_id);
  IF target IS NULL THEN
   IF (r.kind IN('dipendente','cedolino') AND (public.e_amministratore_di(p_company) OR public.is_super_admin(auth.uid())) IS NOT TRUE) OR (r.kind='commessa' AND public.has_permission_for_company(auth.uid(),'can_view_orders',p_company) IS NOT TRUE) OR (r.kind='mezzo' AND public.has_permission_for_company(auth.uid(),'can_view_mezzi',p_company) IS NOT TRUE) OR (r.kind='fornitore' AND (billing OR costs) IS NOT TRUE) OR (r.kind IN('oda','f24','cespite') AND private.bank_tipo_visibile(p_company,r.kind) IS NOT TRUE) THEN restricted:=true;
   ELSE target:=jsonb_build_object('id',r.target_id,'kind',r.kind,'label','Riferimento non più disponibile','url',NULL); END IF;
  END IF;
  IF target IS NOT NULL THEN contexts:=contexts||(target||jsonb_build_object('context_id',r.id,'amount',r.amount,'note',r.note));END IF;
 END LOOP;
 RETURN jsonb_build_object('financial',financial,'contexts',contexts,'restricted_contexts',restricted,'history',history,'matched',least(abs(t.amount),matched),'remaining',CASE WHEN t.chiuso_senza_documento IS NOT NULL THEN 0 ELSE greatest(0,abs(t.amount)-matched) END,'revision',t.operativita_revision);
END $function$

