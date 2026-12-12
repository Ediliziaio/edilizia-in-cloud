-- La lista di abbinamento di un movimento bancario prendeva i primi 100 documenti per vicinanza
-- dell'importo, su tutte le rate e fatture aperte dell'azienda. Su Impresa Vulcano una distinta
-- RiBa da 94.198 € aveva 86 rate nella sua finestra di scadenze e solo 8 entravano nei 100: le
-- altre sparivano finché non le si cercava per nome. Ora il primo criterio è la data del
-- documento vicina alla data del movimento, poi l'importo. Entrambe le varianti (legacy e
-- per-riga) hanno lo stesso corpo: cambia solo l'intestazione di sicurezza, che non si tocca.

CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_1186187(p_company uuid, p_tx uuid, p_search text DEFAULT ''::text, p_existing boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
DECLARE
  t public.bank_transactions;
  result jsonb;
  q text:=lower(btrim(p_search));
  v_scadenze boolean;
  v_incassi boolean;
  v_cerca_testo boolean;
  v_anticipi boolean;
BEGIN
 PERFORM private.bank_operativa_access(p_company,true);
 SELECT * INTO t FROM public.bank_transactions WHERE id=p_tx AND company_id=p_company;
 IF NOT FOUND THEN RAISE EXCEPTION 'Movimento non disponibile';END IF;
 IF coalesce(t.currency,'EUR')<>'EUR' THEN RAISE EXCEPTION 'Per movimenti in altre valute serve verificare il cambio: non vengono convertiti automaticamente';END IF;
 IF p_existing THEN
  IF public.has_permission_for_company(auth.uid(),'can_view_prima_nota',p_company) IS NOT TRUE THEN RAISE EXCEPTION 'Non hai accesso al registro pagamenti' USING ERRCODE='42501';END IF;
  SELECT coalesce(jsonb_agg(j),'[]') INTO result FROM(
   SELECT jsonb_build_object('id',p.id,'tipo','pagamento','key','pagamento:'||p.id,'titolo',p.description,'sottotitolo',concat(p.entry_date,' · ',p.payment_method),'residuo',p.amount) j
   FROM public.prima_nota_entries p WHERE p.company_id=p_company AND p.amount>0 AND p.reversal_of IS NULL AND p.bank_transaction_id IS NULL
   AND coalesce(lower(p.payment_method),'') NOT IN('contanti','cash')
   AND p.direction=CASE WHEN t.transaction_type='credit' THEN 'entrata' ELSE 'uscita' END
   AND NOT EXISTS(SELECT 1 FROM public.prima_nota_entries z WHERE z.company_id=p_company AND z.reversal_of=p.id)
   AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations r WHERE r.company_id=p_company AND r.unmatched_at IS NULL AND (r.prima_nota_id=p.id OR (p.movimento_id IS NOT NULL AND r.movimento_id=p.movimento_id)))
   AND (q='' OR strpos(lower(concat_ws(' ',p.description,p.notes,p.reference_number,p.amount,p.entry_date)),q)>0)
   ORDER BY p.entry_date DESC,p.id LIMIT 100) z;
 ELSE
  v_scadenze := t.transaction_type='debit' AND public.puo_gestire_scadenze(p_company);
  v_incassi := t.transaction_type='credit' AND public.puo_incassare_fatture(p_company)
               AND public.has_permission_for_company(auth.uid(),'can_view_billing',p_company);
  v_cerca_testo := q<>'' AND q !~ '^[0-9][0-9.,]*$';
  v_anticipi := v_scadenze AND (public.ai_is_service_role() OR public.puo_vedere_scadenze(p_company));

  WITH rate_filtrate AS MATERIALIZED (
   SELECT r AS rata, r.id,
     'Rata '||r.numero||' · '||coalesce(f.numero_fattura,c.name) AS titolo,
     concat_ws(' · ',coalesce(s.name,f.cedente_ragione_sociale),r.scadenza) AS sottotitolo
   FROM public.rate_fornitori r
   JOIN public.company_costs c ON c.id=r.company_cost_id AND c.company_id=r.company_id AND c.annullato_il IS NULL
   LEFT JOIN public.fatture_ricevute f ON f.id=r.fattura_ricevuta_id AND f.company_id=r.company_id
   LEFT JOIN public.suppliers s ON s.id=coalesce(c.supplier_id,f.fornitore_id) AND s.company_id=r.company_id
   WHERE r.company_id=p_company AND r.stato NOT IN('stornata','da_bloccare','richiamata') AND v_scadenze
     AND NOT EXISTS(select 1 from public.scadenze x where x.company_id=p_company and x.cost_id=c.id
       and x.direction='uscita' and x.status in ('da_pagare','parziale'))
     AND (NOT v_cerca_testo OR strpos(lower(concat_ws(' ',
           'Rata '||r.numero||' · '||coalesce(f.numero_fattura,c.name),
           coalesce(s.name,f.cedente_ragione_sociale),r.scadenza)),q)>0)
  ), anticipi_costo AS MATERIALIZED (
   SELECT a.costo_id, sum(a.importo) saldo
   FROM private.anticipi_compensazioni_al(p_company,current_date) a
   WHERE v_anticipi AND EXISTS(SELECT 1 FROM rate_filtrate)
   GROUP BY a.costo_id
  ), candidates AS MATERIALIZED (
   SELECT id,CASE origine WHEN 'nativa' THEN 'documento' ELSE 'invoice' END tipo,numero titolo,
    concat_ws(' · ',coalesce(nullif(cliente_snapshot->>'ragione_sociale',''),nullif(cliente_snapshot->>'company_name',''),nullif(concat_ws(' ',cliente_snapshot->>'nome',cliente_snapshot->>'cognome'),'')),data_scadenza) sottotitolo,greatest(0,coalesce(totale_da_pagare,0)-coalesce(importo_pagato,0)-coalesce(stornato,0)) residuo, false segnata_pagata, data_scadenza data_rif
   FROM public.documenti_fiscali_elenco_operativo WHERE company_id=p_company AND deleted_at IS NULL AND v_incassi
   AND tipo IN('fattura','fattura_pa','parcella','fattura_accompagnatoria','acconto_fattura','acconto_parcella','fattura_differita_b','fattura_riepilogativa','nota_debito')
   AND stato IN('emessa','inviata_sdi','consegnata','accettata','scaduta','parzialmente_pagata')
   UNION ALL
   SELECT d.id,'prova_fattura','Prova bancaria · Fattura '||d.numero,
    concat_ws(' · ',coalesce(d.cliente_snapshot->>'ragione_sociale',d.cliente_snapshot->>'company_name'),d.data_scadenza),
    greatest(0,least(coalesce(d.totale_da_pagare,0),coalesce(d.importo_pagato,0))-coalesce((
      SELECT sum(br.matched_amount) FROM public.bank_reconciliations br WHERE br.company_id=p_company
       AND br.unmatched_at IS NULL AND d.id IN(br.invoice_id,br.documento_id)),0)),false, d.data_scadenza
   FROM public.documenti_fiscali_elenco_operativo d
   WHERE d.company_id=p_company AND d.deleted_at IS NULL AND v_incassi
    AND d.tipo IN('fattura','fattura_pa','parcella','fattura_accompagnatoria','fattura_riepilogativa','nota_debito')
    AND d.stato NOT IN('bozza','annullata','stornata','in_invio')
    AND coalesce(d.totale_da_pagare,0)-coalesce(d.importo_pagato,0)-coalesce(d.stornato,0)<=0.005
    AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.company_id=p_company
     AND br.transaction_id=p_tx AND br.unmatched_at IS NULL AND d.id IN(br.invoice_id,br.documento_id))
   UNION ALL
   SELECT s.id,'scadenza',s.description,concat_ws(' · ',f.name,s.due_date),s.amount-coalesce(s.paid_amount,0), false, s.due_date
   FROM public.scadenze s LEFT JOIN public.suppliers f ON f.id=s.supplier_id AND f.company_id=s.company_id
   WHERE s.company_id=p_company AND s.direction='uscita' AND s.status IN('da_pagare','parziale') AND coalesce(s.is_previsionale,false)=false AND v_scadenze
   UNION ALL
   SELECT rf.id,'rata_fornitore',rf.titolo,rf.sottotitolo,
     private.fornitore_residuo_rata_con_anticipi(rf.rata,ac.saldo),(rf.rata).stato='pagata', (rf.rata).scadenza
   FROM rate_filtrate rf
   LEFT JOIN anticipi_costo ac ON ac.costo_id=(rf.rata).company_cost_id
   UNION ALL
   SELECT f.id,'ricevuta','Fattura '||f.numero_fattura,concat_ws(' · ',f.cedente_ragione_sociale,f.data_fattura),saldi.residuo, false, f.data_fattura
   FROM private.fatture_ricevute_calcola_saldi(p_company,null,null) saldi
   JOIN public.fatture_ricevute f ON f.id=saldi.id AND f.company_id=p_company
   WHERE v_scadenze
     AND f.pagata_il IS NULL AND saldi.residuo>0 AND saldi.rate_totali=0
     AND NOT EXISTS(select 1 from public.scadenze x where x.company_id=p_company and x.cost_id=f.company_cost_id
       and x.direction='uscita' and x.status in ('da_pagare','parziale'))
  ) SELECT coalesce(jsonb_agg(j),'[]') INTO result FROM(
   SELECT jsonb_build_object('id',id,'tipo',tipo,'key',tipo||':'||id,'titolo',titolo,'sottotitolo',sottotitolo,'residuo',residuo,'affine',id=ANY(coalesce(t.reconciliation_suggestions,ARRAY[]::uuid[])),
     'etichetta',CASE WHEN tipo='prova_fattura' THEN 'Già incassata · collega la prova, senza nuovo incasso' WHEN segnata_pagata THEN 'Segnata pagata · pagamento non registrato'
                      WHEN id=ANY(coalesce(t.reconciliation_suggestions,ARRAY[]::uuid[])) THEN 'Suggerita · da verificare' END) j FROM candidates
   WHERE residuo>0 AND (q='' OR strpos(lower(concat_ws(' ',titolo,sottotitolo,residuo)),q)>0)
   ORDER BY coalesce(abs(data_rif-coalesce(t.value_date,t.booking_date)),100000), abs(residuo-abs(t.amount)), id
   LIMIT 100) z;
 END IF;
 RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_1186187(p_company uuid, p_tx uuid, p_search text DEFAULT ''::text, p_existing boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
DECLARE
  t public.bank_transactions;
  result jsonb;
  q text:=lower(btrim(p_search));
  v_scadenze boolean;
  v_incassi boolean;
  v_cerca_testo boolean;
  v_anticipi boolean;
BEGIN
 PERFORM private.bank_operativa_access(p_company,true);
 SELECT * INTO t FROM public.bank_transactions WHERE id=p_tx AND company_id=p_company;
 IF NOT FOUND THEN RAISE EXCEPTION 'Movimento non disponibile';END IF;
 IF coalesce(t.currency,'EUR')<>'EUR' THEN RAISE EXCEPTION 'Per movimenti in altre valute serve verificare il cambio: non vengono convertiti automaticamente';END IF;
 IF p_existing THEN
  IF public.has_permission_for_company(auth.uid(),'can_view_prima_nota',p_company) IS NOT TRUE THEN RAISE EXCEPTION 'Non hai accesso al registro pagamenti' USING ERRCODE='42501';END IF;
  SELECT coalesce(jsonb_agg(j),'[]') INTO result FROM(
   SELECT jsonb_build_object('id',p.id,'tipo','pagamento','key','pagamento:'||p.id,'titolo',p.description,'sottotitolo',concat(p.entry_date,' · ',p.payment_method),'residuo',p.amount) j
   FROM public.prima_nota_entries p WHERE p.company_id=p_company AND p.amount>0 AND p.reversal_of IS NULL AND p.bank_transaction_id IS NULL
   AND coalesce(lower(p.payment_method),'') NOT IN('contanti','cash')
   AND p.direction=CASE WHEN t.transaction_type='credit' THEN 'entrata' ELSE 'uscita' END
   AND NOT EXISTS(SELECT 1 FROM public.prima_nota_entries z WHERE z.company_id=p_company AND z.reversal_of=p.id)
   AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations r WHERE r.company_id=p_company AND r.unmatched_at IS NULL AND (r.prima_nota_id=p.id OR (p.movimento_id IS NOT NULL AND r.movimento_id=p.movimento_id)))
   AND (q='' OR strpos(lower(concat_ws(' ',p.description,p.notes,p.reference_number,p.amount,p.entry_date)),q)>0)
   ORDER BY p.entry_date DESC,p.id LIMIT 100) z;
 ELSE
  v_scadenze := t.transaction_type='debit' AND public.puo_gestire_scadenze(p_company);
  v_incassi := t.transaction_type='credit' AND public.puo_incassare_fatture(p_company)
               AND public.has_permission_for_company(auth.uid(),'can_view_billing',p_company);
  v_cerca_testo := q<>'' AND q !~ '^[0-9][0-9.,]*$';
  v_anticipi := v_scadenze AND (public.ai_is_service_role() OR public.puo_vedere_scadenze(p_company));

  WITH rate_filtrate AS MATERIALIZED (
   SELECT r AS rata, r.id,
     'Rata '||r.numero||' · '||coalesce(f.numero_fattura,c.name) AS titolo,
     concat_ws(' · ',coalesce(s.name,f.cedente_ragione_sociale),r.scadenza) AS sottotitolo
   FROM public.rate_fornitori r
   JOIN public.company_costs c ON c.id=r.company_cost_id AND c.company_id=r.company_id AND c.annullato_il IS NULL
   LEFT JOIN public.fatture_ricevute f ON f.id=r.fattura_ricevuta_id AND f.company_id=r.company_id
   LEFT JOIN public.suppliers s ON s.id=coalesce(c.supplier_id,f.fornitore_id) AND s.company_id=r.company_id
   WHERE r.company_id=p_company AND r.stato NOT IN('stornata','da_bloccare','richiamata') AND v_scadenze
     AND NOT EXISTS(select 1 from public.scadenze x where x.company_id=p_company and x.cost_id=c.id
       and x.direction='uscita' and x.status in ('da_pagare','parziale'))
     AND (NOT v_cerca_testo OR strpos(lower(concat_ws(' ',
           'Rata '||r.numero||' · '||coalesce(f.numero_fattura,c.name),
           coalesce(s.name,f.cedente_ragione_sociale),r.scadenza)),q)>0)
  ), anticipi_costo AS MATERIALIZED (
   SELECT a.costo_id, sum(a.importo) saldo
   FROM private.anticipi_compensazioni_al(p_company,current_date) a
   WHERE v_anticipi AND EXISTS(SELECT 1 FROM rate_filtrate)
   GROUP BY a.costo_id
  ), candidates AS MATERIALIZED (
   SELECT id,CASE origine WHEN 'nativa' THEN 'documento' ELSE 'invoice' END tipo,numero titolo,
    concat_ws(' · ',coalesce(nullif(cliente_snapshot->>'ragione_sociale',''),nullif(cliente_snapshot->>'company_name',''),nullif(concat_ws(' ',cliente_snapshot->>'nome',cliente_snapshot->>'cognome'),'')),data_scadenza) sottotitolo,greatest(0,coalesce(totale_da_pagare,0)-coalesce(importo_pagato,0)-coalesce(stornato,0)) residuo, false segnata_pagata, data_scadenza data_rif
   FROM public.documenti_fiscali_elenco_operativo WHERE company_id=p_company AND deleted_at IS NULL AND v_incassi
   AND tipo IN('fattura','fattura_pa','parcella','fattura_accompagnatoria','acconto_fattura','acconto_parcella','fattura_differita_b','fattura_riepilogativa','nota_debito')
   AND stato IN('emessa','inviata_sdi','consegnata','accettata','scaduta','parzialmente_pagata')
   UNION ALL
   SELECT d.id,'prova_fattura','Prova bancaria · Fattura '||d.numero,
    concat_ws(' · ',coalesce(d.cliente_snapshot->>'ragione_sociale',d.cliente_snapshot->>'company_name'),d.data_scadenza),
    greatest(0,least(coalesce(d.totale_da_pagare,0),coalesce(d.importo_pagato,0))-coalesce((
      SELECT sum(br.matched_amount) FROM public.bank_reconciliations br WHERE br.company_id=p_company
       AND br.unmatched_at IS NULL AND d.id IN(br.invoice_id,br.documento_id)),0)),false, d.data_scadenza
   FROM public.documenti_fiscali_elenco_operativo d
   WHERE d.company_id=p_company AND d.deleted_at IS NULL AND v_incassi
    AND d.tipo IN('fattura','fattura_pa','parcella','fattura_accompagnatoria','fattura_riepilogativa','nota_debito')
    AND d.stato NOT IN('bozza','annullata','stornata','in_invio')
    AND coalesce(d.totale_da_pagare,0)-coalesce(d.importo_pagato,0)-coalesce(d.stornato,0)<=0.005
    AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations br WHERE br.company_id=p_company
     AND br.transaction_id=p_tx AND br.unmatched_at IS NULL AND d.id IN(br.invoice_id,br.documento_id))
   UNION ALL
   SELECT s.id,'scadenza',s.description,concat_ws(' · ',f.name,s.due_date),s.amount-coalesce(s.paid_amount,0), false, s.due_date
   FROM public.scadenze s LEFT JOIN public.suppliers f ON f.id=s.supplier_id AND f.company_id=s.company_id
   WHERE s.company_id=p_company AND s.direction='uscita' AND s.status IN('da_pagare','parziale') AND coalesce(s.is_previsionale,false)=false AND v_scadenze
   UNION ALL
   SELECT rf.id,'rata_fornitore',rf.titolo,rf.sottotitolo,
     private.fornitore_residuo_rata_con_anticipi(rf.rata,ac.saldo),(rf.rata).stato='pagata', (rf.rata).scadenza
   FROM rate_filtrate rf
   LEFT JOIN anticipi_costo ac ON ac.costo_id=(rf.rata).company_cost_id
   UNION ALL
   SELECT f.id,'ricevuta','Fattura '||f.numero_fattura,concat_ws(' · ',f.cedente_ragione_sociale,f.data_fattura),saldi.residuo, false, f.data_fattura
   FROM private.fatture_ricevute_calcola_saldi(p_company,null,null) saldi
   JOIN public.fatture_ricevute f ON f.id=saldi.id AND f.company_id=p_company
   WHERE v_scadenze
     AND f.pagata_il IS NULL AND saldi.residuo>0 AND saldi.rate_totali=0
     AND NOT EXISTS(select 1 from public.scadenze x where x.company_id=p_company and x.cost_id=f.company_cost_id
       and x.direction='uscita' and x.status in ('da_pagare','parziale'))
  ) SELECT coalesce(jsonb_agg(j),'[]') INTO result FROM(
   SELECT jsonb_build_object('id',id,'tipo',tipo,'key',tipo||':'||id,'titolo',titolo,'sottotitolo',sottotitolo,'residuo',residuo,'affine',id=ANY(coalesce(t.reconciliation_suggestions,ARRAY[]::uuid[])),
     'etichetta',CASE WHEN tipo='prova_fattura' THEN 'Già incassata · collega la prova, senza nuovo incasso' WHEN segnata_pagata THEN 'Segnata pagata · pagamento non registrato'
                      WHEN id=ANY(coalesce(t.reconciliation_suggestions,ARRAY[]::uuid[])) THEN 'Suggerita · da verificare' END) j FROM candidates
   WHERE residuo>0 AND (q='' OR strpos(lower(concat_ws(' ',titolo,sottotitolo,residuo)),q)>0)
   ORDER BY coalesce(abs(data_rif-coalesce(t.value_date,t.booking_date)),100000), abs(residuo-abs(t.amount)), id
   LIMIT 100) z;
 END IF;
 RETURN result;
END $function$;
