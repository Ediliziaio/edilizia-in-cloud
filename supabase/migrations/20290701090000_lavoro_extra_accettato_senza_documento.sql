-- Lavoro extra accettato in azienda, senza documento (29/11/2026, richiesta di Florin).
-- Prima c'erano due strade sole, e tutte e due passavano dal PDF: mandarlo al cliente da firmare col codice,
-- oppure caricare la copia firmata su carta. Un lavoro extra già concordato a voce in cantiere doveva comunque
-- generare un documento che nessuno avrebbe firmato.
-- Da qui: `approve_interno`. Stesso permesso della copia firmata (`can_approve_variations`), nessun documento,
-- nessuna firma, nessun file conservato. Resta scritto chi e quando (`approval_recorded_at`, il registro azioni) e
-- il canale `interno`, così la scheda lo dice invece di far credere che il cliente abbia firmato.
-- L'importo entra nel contratto e il trigger `variante_approvata_crea_lavori` crea la fase nelle Lavorazioni,
-- esattamente come per le altre due strade. Idempotente.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

alter table public.ordini_variazione drop constraint if exists ordini_variazione_approval_channel_check;
alter table public.ordini_variazione add constraint ordini_variazione_approval_channel_check
  check (approval_channel = any (array['online'::text, 'offline'::text, 'interno'::text]));

CREATE OR REPLACE FUNCTION public.variation_workflow_commit(p_action text,p_actor uuid,p_order uuid,p_id uuid,p_revision integer,p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE o public.orders%ROWTYPE; v public.ordini_variazione%ROWTYPE; w public.order_variation_workspaces%ROWTYPE;
 d public.order_variation_documents%ROWTYPE; e public.order_variation_evidence%ROWTYPE; item jsonb; base_net numeric; next_num integer; token text;
BEGIN
 IF p_actor IS NULL OR p_id IS NULL OR p_order IS NULL OR p_revision IS NULL OR p_revision<0 OR p_action NOT IN ('save','document','publish','evidence','approve_offline','approve_interno','cancel') THEN RAISE EXCEPTION 'Richiesta non valida'; END IF;
 -- Lock the parent first, including on signing, to serialize numbering and budget reductions.
 SELECT * INTO o FROM public.orders WHERE id=p_order FOR UPDATE;
 IF NOT FOUND OR NOT public.has_permission_for_company(p_actor,'can_edit_orders',o.company_id) OR EXISTS (SELECT 1 FROM public.profiles WHERE id=p_actor AND coalesce(is_blocked,false)) THEN RAISE EXCEPTION 'Commessa non autorizzata'; END IF;
 IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=p_actor AND role::text IN ('customer','cliente')) THEN RAISE EXCEPTION 'Utente esterno non autorizzato'; END IF;
 SELECT * INTO v FROM public.ordini_variazione WHERE id=p_id AND order_id=o.id AND company_id=o.company_id FOR UPDATE;
 SELECT * INTO w FROM public.order_variation_workspaces WHERE variation_id=p_id AND order_id=o.id AND company_id=o.company_id FOR UPDATE;
 SELECT o.total_amount+coalesce(sum(x.impatto_economico),0) INTO base_net FROM public.ordini_variazione x WHERE x.order_id=o.id AND x.company_id=o.company_id AND x.status='approvato';
 IF p_action='save' THEN
  IF jsonb_typeof(p_payload->'content')<>'object' OR jsonb_typeof(p_payload->'context')<>'object' OR jsonb_typeof(p_payload->'terms')<>'object' THEN RAISE EXCEPTION 'Bozza non valida'; END IF;
  IF v.id IS NOT NULL AND (v.status<>'bozza' OR w.variation_id IS NULL) THEN RAISE EXCEPTION 'La proposta non è modificabile. Crea una nuova edizione'; END IF;
  IF w.variation_id IS NOT NULL AND w.revision<>p_revision THEN
   IF w.content=p_payload->'content' AND w.context=p_payload->'context' THEN RETURN jsonb_build_object('variation',to_jsonb(v),'workspace',to_jsonb(w)); END IF;
   RAISE EXCEPTION 'Bozza modificata da un altro utente. Riaprila';
  END IF;
  IF w.variation_id IS NULL AND p_revision<>0 THEN RAISE EXCEPTION 'Versione iniziale non valida'; END IF;
  IF nullif(p_payload->'content'->>'phaseId','') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.order_work_phases f WHERE f.id=(p_payload->'content'->>'phaseId')::uuid AND f.order_id=o.id AND f.company_id=o.company_id) THEN RAISE EXCEPTION 'Lavorazione di un’altra commessa'; END IF;
  IF v.id IS NULL THEN
   SELECT coalesce(max(numero_odv),0)+1 INTO next_num FROM public.ordini_variazione WHERE order_id=o.id;
   INSERT INTO public.ordini_variazione(id,order_id,company_id,numero_odv,titolo,descrizione,impatto_economico,impatto_giorni,status,created_by)
   VALUES(p_id,o.id,o.company_id,next_num,p_payload->'terms'->>'titolo',p_payload->'terms'->>'descrizione',0,0,'bozza',p_actor) RETURNING * INTO v;
  END IF;
  UPDATE public.ordini_variazione SET titolo=p_payload->'terms'->>'titolo',descrizione=p_payload->'terms'->>'descrizione',motivazione=p_payload->'terms'->>'motivazione',
   impatto_economico=(p_payload->'terms'->>'impatto_economico')::numeric,impatto_giorni=(p_payload->'terms'->>'impatto_giorni')::integer,richiesto_da=p_payload->'terms'->>'richiesto_da',
   work_phase_id=nullif(p_payload->'content'->>'phaseId','')::uuid,day_unit=p_payload->'content'->>'dayUnit',current_document_id=NULL,note_interne=NULL
   WHERE id=v.id RETURNING * INTO v;
  INSERT INTO public.order_variation_workspaces(variation_id,order_id,company_id,revision,content,context)
   VALUES(v.id,o.id,o.company_id,1,p_payload->'content',p_payload->'context')
   ON CONFLICT(variation_id) DO UPDATE SET content=excluded.content,context=excluded.context,revision=order_variation_workspaces.revision+1,current_document_id=NULL,updated_at=now() RETURNING * INTO w;
 ELSIF p_action='document' THEN
  IF v.status IS DISTINCT FROM 'bozza' OR w.variation_id IS NULL OR w.revision<>p_revision THEN RAISE EXCEPTION 'Bozza cambiata durante la generazione. Riaprila'; END IF;
  IF (w.context->>'currentNet')::numeric IS DISTINCT FROM base_net THEN RAISE EXCEPTION 'Importo della commessa cambiato. Salva di nuovo la bozza'; END IF;
  IF base_net+v.impatto_economico<0 THEN RAISE EXCEPTION 'La riduzione supera il contratto'; END IF;
  IF (p_payload->'public_terms'->>'titolo',p_payload->'public_terms'->>'descrizione',(p_payload->'public_terms'->>'impatto_economico')::numeric,(p_payload->'public_terms'->>'impatto_giorni')::integer) IS DISTINCT FROM (v.titolo,v.descrizione,v.impatto_economico,v.impatto_giorni) THEN RAISE EXCEPTION 'Il PDF non corrisponde alla bozza registrata'; END IF;
  INSERT INTO public.order_variation_documents(id,variation_id,company_id,order_id,source_revision,pdf_path,pdf_name,pdf_size,document_hash,public_terms,context,attachments,created_by)
   VALUES((p_payload->>'id')::uuid,v.id,o.company_id,o.id,w.revision,p_payload->>'pdf_path',p_payload->>'pdf_name',(p_payload->>'pdf_size')::integer,p_payload->>'document_hash',p_payload->'public_terms',w.context,coalesce(p_payload->'attachments','[]'),p_actor)
   ON CONFLICT(variation_id,source_revision) DO NOTHING;
  SELECT * INTO d FROM public.order_variation_documents WHERE variation_id=v.id AND source_revision=w.revision;
  UPDATE public.order_variation_workspaces SET current_document_id=d.id WHERE variation_id=v.id RETURNING * INTO w;
  UPDATE public.ordini_variazione SET current_document_id=d.id WHERE id=v.id RETURNING * INTO v;
  INSERT INTO public.order_attachments(id,order_id,file_name,file_url,file_type,file_size,uploaded_by,visible_to_customer)
   VALUES(d.id,o.id,d.pdf_name,'order-variation-documents/'||d.pdf_path,'application/pdf',d.pdf_size,p_actor,false) ON CONFLICT(id) DO NOTHING;
  FOR item IN SELECT value FROM jsonb_array_elements(d.attachments) LOOP
   IF item->>'path' <> o.company_id::text||'/'||o.id::text||'/'||v.id::text||'/'||d.id::text||'/'||(item->>'id')||'.pdf' THEN RAISE EXCEPTION 'Percorso allegato non valido'; END IF;
   INSERT INTO public.order_attachments(id,order_id,file_name,file_url,file_type,file_size,uploaded_by,visible_to_customer)
    VALUES((item->>'id')::uuid,o.id,item->>'name','order-variation-documents/'||(item->>'path'),'application/pdf',(item->>'size')::integer,p_actor,false) ON CONFLICT(id) DO NOTHING;
  END LOOP;
 ELSIF p_action='publish' THEN
  SELECT * INTO d FROM public.order_variation_documents WHERE id=v.current_document_id AND variation_id=v.id AND company_id=o.company_id AND order_id=o.id;
  IF v.status='in_attesa' AND d.id IS NOT NULL AND v.link_revoked_at IS NULL AND v.link_expires_at>now() AND d.document_hash=p_payload->>'document_hash' THEN RETURN jsonb_build_object('variation',to_jsonb(v),'workspace',to_jsonb(w),'document',to_jsonb(d)); END IF;
  IF v.status IS DISTINCT FROM 'bozza' OR w.revision<>p_revision OR d.id IS NULL OR d.source_revision<>w.revision OR d.document_hash IS DISTINCT FROM p_payload->>'document_hash' THEN RAISE EXCEPTION 'Controlla e conserva il PDF aggiornato prima di creare il link'; END IF;
  IF base_net+v.impatto_economico<0 THEN RAISE EXCEPTION 'La riduzione supera il contratto'; END IF;
  token=gen_random_uuid()::text;
  UPDATE public.ordini_variazione SET status='in_attesa',firma_token=token,link_expires_at=now()+interval '30 days',richiesto_il=now(),link_revoked_at=NULL WHERE id=v.id RETURNING * INTO v;
 ELSIF p_action='evidence' THEN
  SELECT * INTO d FROM public.order_variation_documents WHERE id=v.current_document_id AND variation_id=v.id AND company_id=o.company_id AND order_id=o.id;
  IF v.status NOT IN ('bozza','in_attesa') OR d.id IS NULL OR d.document_hash IS DISTINCT FROM p_payload->>'proposal_hash' THEN RAISE EXCEPTION 'La proposta è cambiata. Riapri il documento prima di caricare la copia'; END IF;
  INSERT INTO public.order_variation_evidence(id,variation_id,document_id,company_id,order_id,pdf_path,file_name,file_size,document_hash,uploaded_by)
   VALUES((p_payload->>'id')::uuid,v.id,d.id,o.company_id,o.id,p_payload->>'pdf_path',p_payload->>'file_name',(p_payload->>'file_size')::integer,p_payload->>'document_hash',p_actor) RETURNING * INTO e;
  INSERT INTO public.order_attachments(id,order_id,file_name,file_url,file_type,file_size,uploaded_by,visible_to_customer)
   VALUES(e.id,o.id,'Copia caricata - '||left(e.file_name,150),'order-variation-documents/'||e.pdf_path,'application/pdf',e.file_size,p_actor,false);
 ELSIF p_action='approve_offline' THEN
  IF NOT public.has_permission_for_company(p_actor,'can_approve_variations',o.company_id) THEN RAISE EXCEPTION 'Non hai il permesso di registrare approvazioni'; END IF;
  SELECT * INTO e FROM public.order_variation_evidence WHERE id=(p_payload->>'evidence_id')::uuid AND variation_id=v.id AND company_id=o.company_id AND order_id=o.id AND document_id=v.current_document_id;
  SELECT * INTO d FROM public.order_variation_documents WHERE id=v.current_document_id AND variation_id=v.id;
  IF p_payload->>'confirmed' IS DISTINCT FROM 'true' OR e.id IS NULL OR d.id IS NULL OR length(btrim(coalesce(p_payload->>'signer_name','')))<2 OR length(p_payload->>'signer_name')>200 OR coalesce(p_payload->>'signed_on','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR (p_payload->>'signed_on')::date>(now() AT TIME ZONE 'Europe/Rome')::date THEN RAISE EXCEPTION 'Conferma la copia firmata, il firmatario e la data'; END IF;
  IF v.status='approvato' AND v.approval_evidence_id=e.id THEN RETURN jsonb_build_object('variation',to_jsonb(v),'workspace',to_jsonb(w),'document',to_jsonb(d),'evidence',to_jsonb(e)); END IF;
  IF v.status NOT IN ('bozza','in_attesa') OR base_net+v.impatto_economico<0 THEN RAISE EXCEPTION 'Variante non più approvabile'; END IF;
  UPDATE public.ordini_variazione SET status='approvato',approval_channel='offline',approval_evidence_id=e.id,approved_document_hash=d.document_hash,
   firmato_da=btrim(p_payload->>'signer_name'),offline_signed_on=(p_payload->>'signed_on')::date,approval_recorded_at=now(),link_revoked_at=now() WHERE id=v.id RETURNING * INTO v;
 ELSIF p_action='approve_interno' THEN
  -- Accettato in azienda, senza documento e senza firma (29/11/2026). Serve lo stesso permesso della copia
  -- firmata: cambia solo che non c'è carta da conservare. L'importo entra nel contratto e il trigger
  -- `variante_approvata_crea_lavori` crea la fase nelle Lavorazioni, come per le altre due strade.
  IF NOT public.has_permission_for_company(p_actor,'can_approve_variations',o.company_id) THEN RAISE EXCEPTION 'Non hai il permesso di registrare approvazioni'; END IF;
  IF v.id IS NULL THEN RAISE EXCEPTION 'Variante non trovata'; END IF;
  IF p_payload->>'confirmed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Conferma l''accettazione del lavoro extra'; END IF;
  IF NOT (v.status='approvato' AND v.approval_channel='interno') THEN
   IF v.status NOT IN ('bozza','in_attesa') OR base_net+v.impatto_economico<0 THEN RAISE EXCEPTION 'Variante non più approvabile'; END IF;
   UPDATE public.ordini_variazione SET status='approvato',approval_channel='interno',
    firmato_da=nullif(btrim(coalesce(p_payload->>'signer_name','')),''),offline_signed_on=(now() AT TIME ZONE 'Europe/Rome')::date,
    approval_recorded_at=now(),link_revoked_at=now() WHERE id=v.id RETURNING * INTO v;
  END IF;
 ELSIF p_action='cancel' THEN
  IF v.status NOT IN ('bozza','in_attesa','annullato') THEN RAISE EXCEPTION 'La variante non può essere annullata'; END IF;
  UPDATE public.ordini_variazione SET status='annullato',link_revoked_at=now() WHERE id=v.id RETURNING * INTO v;
 END IF;
 IF v.id IS NULL THEN RAISE EXCEPTION 'Variante non trovata'; END IF;
 IF d.id IS NULL AND v.current_document_id IS NOT NULL THEN SELECT * INTO d FROM public.order_variation_documents WHERE id=v.current_document_id AND variation_id=v.id AND company_id=o.company_id AND order_id=o.id; END IF;
 INSERT INTO public.user_action_log(company_id,user_id,azione,tabella,record_id,etichetta,campi_modificati)
 VALUES(o.company_id,p_actor,'update','ordini_variazione',v.id::text,'Variante #'||v.numero_odv||' · '||p_action,ARRAY[p_action]);
 RETURN jsonb_build_object('variation',to_jsonb(v),'workspace',CASE WHEN w.variation_id IS NULL THEN NULL ELSE to_jsonb(w) END,'document',CASE WHEN d.id IS NULL THEN NULL ELSE to_jsonb(d) END,'evidence',CASE WHEN e.id IS NULL THEN NULL ELSE to_jsonb(e) END);
END $$;
REVOKE ALL ON FUNCTION public.variation_workflow_commit(text,uuid,uuid,uuid,integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.variation_workflow_commit(text,uuid,uuid,uuid,integer,jsonb) TO service_role;
