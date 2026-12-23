-- One-off maintenance, never an exposed RPC. Caller supplies a reviewed manifest
-- and a durable audit tag in a REPEATABLE READ transaction. No trigger bypass.
DO $repair$
DECLARE
  manifest jsonb := nullif(current_setting('eic.audit_conti_manifest',true),'')::jsonb;
  tag text := nullif(current_setting('eic.audit_conti_tag',true),'');
  item jsonb; company uuid; invoice uuid; target uuid; old_core uuid;
  f public.fatture_ricevute; cc public.company_costs; s public.contabilita_scritture;
  target_row public.contabilita_conti; previous_audit public.central_audit_log;
  audit_notes text; protected_before jsonb; protected_after jsonb; companies uuid[];
  before_lines jsonb; reversed_lines jsonb; corrected_lines jsonb;
  original_state jsonb; reversal_id uuid; replacement_id uuid;
  n integer; repaired integer := 0; already_done integer := 0;
BEGIN
  IF current_user<>session_user OR coalesce(current_setting('role',true),'none') NOT IN('none','')
     OR auth.uid() IS NOT NULL OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=session_user AND(rolsuper OR rolbypassrls))
     OR current_setting('transaction_isolation')<>'repeatable read' THEN
    RAISE EXCEPTION 'Verified maintenance requires an independent privileged SQL transaction' USING ERRCODE='42501';
  END IF;
  IF jsonb_typeof(manifest) IS DISTINCT FROM 'array' OR jsonb_array_length(manifest)=0
     OR tag IS NULL OR tag !~ '^AUDIT-CONTI-[A-Z0-9-]+$' THEN
    RAISE EXCEPTION 'Missing verified repair manifest' USING ERRCODE='22023';
  END IF;
  IF (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(manifest))<>jsonb_array_length(manifest) THEN
    RAISE EXCEPTION 'Duplicate invoice in repair manifest' USING ERRCODE='22023';
  END IF;
  -- Two reviewed bodies: before and after 20300115092000. For this command the newer one only adds a refusal
  -- of implausible years (everything rolls back); it lifts an exclusion only for entries requested by a
  -- person, never for origine='fattura_ricevuta', the only origin repaired here.
  IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid='public.contabilita_inserisci_scrittura(uuid,date,text,text,text,date,jsonb,text,uuid,uuid)'::regprocedure
                AND md5(prosrc) IN('60d7615dea8b6a397de3afe6fe34a952','d159c43593946f8b765fa731d4f584b6') AND prosecdef)
     OR has_function_privilege('authenticated','public.contabilita_inserisci_scrittura(uuid,date,text,text,text,date,jsonb,text,uuid,uuid)','EXECUTE')
     OR has_function_privilege('anon','public.contabilita_inserisci_scrittura(uuid,date,text,text,text,date,jsonb,text,uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Unexpected native journal command contract';
  END IF;
  SELECT array_agg(DISTINCT(value->>'company_id')::uuid) INTO companies FROM jsonb_array_elements(manifest);
  SELECT jsonb_build_object(
    'invoices',(SELECT md5(coalesce(string_agg(md5((to_jsonb(x)-ARRAY['external_raw_xml','external_raw_document','external_raw_data'])::text),',' ORDER BY id),'')) FROM public.invoices x WHERE company_id=ANY(companies)),
    'documents',(SELECT md5(coalesce(string_agg(md5((to_jsonb(x)-ARRAY['righe','riepilogo_iva','allegati','cliente_snapshot'])::text),',' ORDER BY id),'')) FROM public.documenti_fiscali x WHERE company_id=ANY(companies)),
    'payments',(SELECT md5(coalesce(string_agg(md5(to_jsonb(x)::text),',' ORDER BY id),'')) FROM public.invoice_payments x WHERE company_id=ANY(companies)),
    'cash',(SELECT md5(coalesce(string_agg(md5(to_jsonb(x)::text),',' ORDER BY id),'')) FROM public.prima_nota_entries x WHERE company_id=ANY(companies)),
    'bank',(SELECT md5(coalesce(string_agg(md5((to_jsonb(x)-ARRAY['metadata','reconciliation_suggestions'])::text),',' ORDER BY id),'')) FROM public.bank_transactions x WHERE company_id=ANY(companies)),
    'matches',(SELECT md5(coalesce(string_agg(md5(to_jsonb(x)::text),',' ORDER BY id),'')) FROM public.bank_reconciliations x WHERE company_id=ANY(companies))
  ) INTO protected_before;
  FOR item IN SELECT value FROM jsonb_array_elements(manifest) ORDER BY value->>'company_id',value->>'id' LOOP
    company:=(item->>'company_id')::uuid; invoice:=(item->>'id')::uuid;
    target:=(item->>'target_id')::uuid; old_core:=(item->>'old_core_id')::uuid;
    IF company IS NULL OR invoice IS NULL OR target IS NULL OR old_core IS NULL OR target=old_core
       OR length(coalesce(item->>'reason',''))<10 THEN RAISE EXCEPTION 'Incomplete repair entry'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:'||company,0));
    audit_notes:=tag||': '||(item->>'reason')||'; manifest='||md5(item::text)||'; original='||(item->>'journal_id');
    SELECT * INTO previous_audit FROM public.central_audit_log
      WHERE company_id=company AND table_name='public.fatture_ricevute' AND operation='UPDATE' AND row_pk=invoice::text AND request_id=tag;
    IF FOUND THEN
      IF previous_audit.notes IS DISTINCT FROM audit_notes THEN
        RAISE EXCEPTION 'Previously applied repair differs from this manifest' USING ERRCODE='40001';
      END IF;
      already_done:=already_done+1;CONTINUE;
    END IF;
    SELECT * INTO f FROM public.fatture_ricevute WHERE id=invoice AND company_id=company FOR UPDATE NOWAIT;
    IF NOT FOUND OR md5(to_jsonb(f)::text) IS DISTINCT FROM item->>'fattura_hash'
       OR f.conto_generale_id IS NOT NULL OR f.stato='rifiutata'
       OR (f.conti_righe IS NOT NULL AND f.conti_righe NOT IN('{}'::jsonb,'null'::jsonb)) THEN
      RAISE EXCEPTION 'Invoice changed or has an explicit classification' USING ERRCODE='40001';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM public.companies WHERE id=company AND contabilita_generale_attiva) THEN
      RAISE EXCEPTION 'Accounting is not active';
    END IF;
    IF f.company_cost_id IS NOT NULL THEN
      SELECT * INTO cc FROM public.company_costs WHERE id=f.company_cost_id AND company_id=company FOR UPDATE NOWAIT;
      IF NOT FOUND OR md5(to_jsonb(cc)::text) IS DISTINCT FROM item->>'costo_hash'
         OR (SELECT count(*) FROM public.fatture_ricevute WHERE company_cost_id=f.company_cost_id)<>1 THEN
        RAISE EXCEPTION 'Shared or changed cost' USING ERRCODE='40001';
      END IF;
    ELSE
      cc:=NULL;
      IF item->>'costo_hash' IS DISTINCT FROM md5('null') THEN RAISE EXCEPTION 'Cost reference changed'; END IF;
    END IF;
    SELECT * INTO target_row FROM public.contabilita_conti WHERE id=target AND company_id=company FOR SHARE;
    IF NOT FOUND OR NOT target_row.attivo OR NOT target_row.movimentabile OR target_row.natura<>'costo'
       OR target_row.codice IS DISTINCT FROM item->>'target_code'
       OR md5(to_jsonb(target_row)::text) IS DISTINCT FROM item->>'target_hash' THEN
      RAISE EXCEPTION 'Target account changed' USING ERRCODE='40001';
    END IF;
    SELECT * INTO s FROM public.contabilita_scritture WHERE id=(item->>'journal_id')::uuid
      AND company_id=company AND origine='fattura_ricevuta' AND origine_id=invoice AND storno_di IS NULL FOR UPDATE NOWAIT;
    IF NOT FOUND OR s.a_mano OR EXISTS(SELECT 1 FROM public.contabilita_scritture WHERE storno_di=s.id)
       OR (SELECT count(*) FROM public.contabilita_scritture active WHERE active.company_id=company AND active.origine='fattura_ricevuta' AND active.origine_id=invoice AND active.storno_di IS NULL AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture z WHERE z.storno_di=active.id))<>1 THEN
      RAISE EXCEPTION 'Journal changed, is manual or is ambiguous' USING ERRCODE='40001';
    END IF;
    SELECT jsonb_agg(to_jsonb(r) ORDER BY r.riga) INTO before_lines FROM public.contabilita_righe r WHERE r.scrittura_id=s.id;
    original_state:=to_jsonb(s)||jsonb_build_object('righe',before_lines);
    IF md5(original_state::text) IS DISTINCT FROM item->>'journal_hash' OR jsonb_array_length(before_lines)<2
       OR NOT EXISTS(SELECT 1 FROM public.contabilita_righe WHERE scrittura_id=s.id AND conto_id=old_core)
       OR NOT EXISTS(SELECT 1 FROM public.contabilita_conti WHERE id=old_core AND company_id=company AND natura='costo')
       OR EXISTS(SELECT 1 FROM public.contabilita_righe r JOIN public.contabilita_conti c ON c.id=r.conto_id WHERE r.scrittura_id=s.id AND(r.company_id<>company OR c.company_id<>company)) THEN
      RAISE EXCEPTION 'Source journal fingerprint changed' USING ERRCODE='40001';
    END IF;
    SELECT jsonb_agg(jsonb_build_object('conto_id',r.conto_id,'dare',r.avere,'avere',r.dare,'descrizione',r.descrizione)ORDER BY r.riga),
           jsonb_agg(jsonb_build_object('conto_id',CASE WHEN r.conto_id=old_core THEN target ELSE r.conto_id END,'dare',r.dare,'avere',r.avere,'descrizione',r.descrizione)ORDER BY r.riga)
      INTO reversed_lines,corrected_lines FROM public.contabilita_righe r WHERE r.scrittura_id=s.id;
    UPDATE public.fatture_ricevute SET conto_generale_id=target,categoria_ai=target_row.descrizione,conto_costo_origine='manuale'
      WHERE id=invoice AND company_id=company;
    IF f.company_cost_id IS NOT NULL THEN
      UPDATE public.company_costs SET category=target_row.descrizione WHERE id=f.company_cost_id AND company_id=company;
    END IF;
    reversal_id:=public.contabilita_inserisci_scrittura(company,s.data_registrazione,'Storno n. '||s.numero||'/'||s.esercizio,
      tag||': '||(item->>'reason'),s.documento_numero,s.documento_data,reversed_lines,'storno',s.id,s.id);
    replacement_id:=public.contabilita_inserisci_scrittura(company,s.data_registrazione,s.causale,s.descrizione,
      s.documento_numero,s.documento_data,corrected_lines,s.origine,s.origine_id,NULL);
    IF reversal_id IS NULL OR replacement_id IS NULL THEN RAISE EXCEPTION 'Excluded or incomplete journal repair'; END IF;
    -- The native XML trigger refreshes only its calculation timestamp on every UPDATE.
    -- XML bytes, digest and signature classification remain fully compared.
    IF (SELECT to_jsonb(x)-ARRAY['conto_generale_id','categoria_ai','conto_costo_origine','updated_at','impronta_at'] FROM public.fatture_ricevute x WHERE id=invoice)
       IS DISTINCT FROM (to_jsonb(f)-ARRAY['conto_generale_id','categoria_ai','conto_costo_origine','updated_at','impronta_at']) THEN
      RAISE EXCEPTION 'Unintended invoice field change';
    END IF;
    IF f.company_cost_id IS NOT NULL AND
       (SELECT to_jsonb(x)-ARRAY['category','ripartizione_categorie','updated_at'] FROM public.company_costs x WHERE id=f.company_cost_id)
       IS DISTINCT FROM (to_jsonb(cc)-ARRAY['category','ripartizione_categorie','updated_at']) THEN
      RAISE EXCEPTION 'Unintended cost field change';
    END IF;
    SELECT count(*) INTO n FROM public.contabilita_scritture active WHERE active.company_id=company AND active.origine='fattura_ricevuta' AND active.origine_id=invoice AND active.storno_di IS NULL AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture z WHERE z.storno_di=active.id);
    IF n<>1 THEN RAISE EXCEPTION 'Repair did not produce exactly one active posting'; END IF;
    INSERT INTO public.central_audit_log(company_id,table_name,operation,row_pk,before_data,after_data,actor_user_id,actor_role,request_id,notes)
      VALUES(company,'public.fatture_ricevute','UPDATE',invoice::text,to_jsonb(f)-'xml_raw',
        (SELECT to_jsonb(x)-'xml_raw' FROM public.fatture_ricevute x WHERE id=invoice),NULL,current_user,tag,audit_notes);
    IF f.company_cost_id IS NOT NULL THEN
      INSERT INTO public.central_audit_log(company_id,table_name,operation,row_pk,before_data,after_data,actor_user_id,actor_role,request_id,notes)
        VALUES(company,'public.company_costs','UPDATE',cc.id::text,to_jsonb(cc),
          (SELECT to_jsonb(x) FROM public.company_costs x WHERE id=cc.id),NULL,current_user,tag,audit_notes);
    END IF;
    INSERT INTO public.central_audit_log(company_id,table_name,operation,row_pk,before_data,after_data,actor_user_id,actor_role,request_id,notes)
      SELECT company,'public.contabilita_scritture','INSERT',x.id::text,NULL,
        to_jsonb(x)||jsonb_build_object('righe',(SELECT jsonb_agg(to_jsonb(r) ORDER BY r.riga) FROM public.contabilita_righe r WHERE r.scrittura_id=x.id)),
        NULL,current_user,tag,audit_notes FROM public.contabilita_scritture x WHERE x.id IN(reversal_id,replacement_id);
    repaired:=repaired+1;
  END LOOP;
  SELECT jsonb_build_object(
    'invoices',(SELECT md5(coalesce(string_agg(md5((to_jsonb(x)-ARRAY['external_raw_xml','external_raw_document','external_raw_data'])::text),',' ORDER BY id),'')) FROM public.invoices x WHERE company_id=ANY(companies)),
    'documents',(SELECT md5(coalesce(string_agg(md5((to_jsonb(x)-ARRAY['righe','riepilogo_iva','allegati','cliente_snapshot'])::text),',' ORDER BY id),'')) FROM public.documenti_fiscali x WHERE company_id=ANY(companies)),
    'payments',(SELECT md5(coalesce(string_agg(md5(to_jsonb(x)::text),',' ORDER BY id),'')) FROM public.invoice_payments x WHERE company_id=ANY(companies)),
    'cash',(SELECT md5(coalesce(string_agg(md5(to_jsonb(x)::text),',' ORDER BY id),'')) FROM public.prima_nota_entries x WHERE company_id=ANY(companies)),
    'bank',(SELECT md5(coalesce(string_agg(md5((to_jsonb(x)-ARRAY['metadata','reconciliation_suggestions'])::text),',' ORDER BY id),'')) FROM public.bank_transactions x WHERE company_id=ANY(companies)),
    'matches',(SELECT md5(coalesce(string_agg(md5(to_jsonb(x)::text),',' ORDER BY id),'')) FROM public.bank_reconciliations x WHERE company_id=ANY(companies))
  ) INTO protected_after;
  IF protected_before IS DISTINCT FROM protected_after THEN RAISE EXCEPTION 'A protected financial source was changed'; END IF;
  RAISE NOTICE 'Verified account repairs: %, already applied: %',repaired,already_done;
END $repair$;
