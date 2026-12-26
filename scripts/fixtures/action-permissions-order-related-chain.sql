-- Disposable canonical-history laboratory only. Real workflow, row policies,
-- phase-generation trigger, factory readers and constraints; complete rollback.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af230000-0000-4000-a000-000000000001','Order related laboratory','order-related@example.test','active','comped','native'),
 ('af230000-0000-4000-a000-000000000002','Foreign laboratory','order-related-foreign@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES('af230000-0000-4000-a000-000000000010','order-related-office@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 VALUES('af230000-0000-4000-a000-000000000010','af230000-0000-4000-a000-000000000001','Synthetic','Office','order-related-office@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES('af230000-0000-4000-a000-000000000010','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,
 can_view_orders,can_edit_orders,can_view_costs,can_view_order_amounts,can_view_margins,can_approve_variations,can_view_order_payment_status)
 VALUES('af230000-0000-4000-a000-000000000010','af230000-0000-4000-a000-000000000001',false,true,true,true,false,false,false,false,false);
INSERT INTO public.order_statuses(id,company_id,name,position)
 VALUES('af230000-0000-4000-a000-000000000020','af230000-0000-4000-a000-000000000001','Inizio',0);
INSERT INTO public.orders(id,company_id,description,order_code,total_amount,vat_rate,current_status_id)
 VALUES('af230000-0000-4000-a000-000000000030','af230000-0000-4000-a000-000000000001','Related synthetic order','LAB-RELATED',1000,22,'af230000-0000-4000-a000-000000000020');
INSERT INTO public.order_installments(order_id,position,amount,is_paid)
 VALUES('af230000-0000-4000-a000-000000000030',0,400,true),('af230000-0000-4000-a000-000000000030',1,600,false);
INSERT INTO public.ordini_variazione(id,company_id,order_id,numero_odv,titolo,descrizione,impatto_economico,status,created_by)
 VALUES('af230000-0000-4000-a000-000000000040','af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000030',1,'Extra interno','Synthetic approved native work',50,'bozza','af230000-0000-4000-a000-000000000010'),
 ('af230000-0000-4000-a000-000000000041','af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000030',2,'Extra firmato','Synthetic signed native work',25,'bozza','af230000-0000-4000-a000-000000000010');
INSERT INTO public.order_variation_documents(id,variation_id,company_id,order_id,source_revision,pdf_path,pdf_name,pdf_size,document_hash,public_terms,context,attachments,created_by)
 VALUES('af230000-0000-4000-a000-000000000050','af230000-0000-4000-a000-000000000041','af230000-0000-4000-a000-000000000001','af230000-0000-4000-a000-000000000030',1,
 'af230000-0000-4000-a000-000000000001/af230000-0000-4000-a000-000000000030/af230000-0000-4000-a000-000000000041/af230000-0000-4000-a000-000000000050/proposal.pdf','Synthetic.pdf',100,repeat('a',64),'{}','{}','[]','af230000-0000-4000-a000-000000000010');
UPDATE public.ordini_variazione SET current_document_id='af230000-0000-4000-a000-000000000050' WHERE id='af230000-0000-4000-a000-000000000041';
SET LOCAL session_replication_role=origin;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company']
 WHERE action_id IN('can_view_order_payment_status.1','can_approve_variations.1','can_approve_variations.2','can_view_orders.1');
SET LOCAL request.headers='{"x-azienda-scheda":"af230000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af230000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af230000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $inherited$
BEGIN
 IF public.authorization_variation_permissions('af230000-0000-4000-a000-000000000001')<>'{"evidence":true,"approve":false}'::jsonb THEN
  RAISE EXCEPTION 'Native upload and acceptance capacities were merged';END IF;
END $inherited$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"can_view_order_payment_status.1":{"decision":"allow","scope":"company"},"can_approve_variations.2":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af230000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $status_only$
DECLARE result jsonb;
BEGIN
 result:=public.commessa_stato_incassi('af230000-0000-4000-a000-000000000030');
 IF result<>'{"status":"parziale"}'::jsonb THEN RAISE EXCEPTION 'Native status-only aggregate not retained: %',result;END IF;
 IF EXISTS(SELECT 1 FROM public.orders_visibili WHERE id='af230000-0000-4000-a000-000000000030' AND total_amount IS NOT NULL) THEN
  RAISE EXCEPTION 'Status-only grant exposed a contract amount';END IF;
END $status_only$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $internal_approval$
DECLARE result jsonb;
BEGIN
 result:=public.variation_workflow_commit('approve_interno','af230000-0000-4000-a000-000000000010','af230000-0000-4000-a000-000000000030','af230000-0000-4000-a000-000000000040',0,'{"confirmed":true,"signer_name":"Synthetic customer"}');
 IF result->'variation'->>'approval_channel'<>'interno' OR result->'variation'->>'status'<>'approvato' THEN
  RAISE EXCEPTION 'Positive acceptance did not execute the original native workflow';END IF;
 PERFORM public.variation_workflow_commit('approve_interno','af230000-0000-4000-a000-000000000010','af230000-0000-4000-a000-000000000030','af230000-0000-4000-a000-000000000040',0,'{"confirmed":true}');
END $internal_approval$;
RESET ROLE;
DO $native_phase$
BEGIN
 IF(SELECT count(*) FROM public.order_work_phase_voci WHERE origine='variante' AND origine_codice='af230000-0000-4000-a000-000000000040')<>1
 OR NOT EXISTS(SELECT 1 FROM public.order_work_phase_voci WHERE origine='variante' AND origine_codice='af230000-0000-4000-a000-000000000040' AND importo=50) THEN
  RAISE EXCEPTION 'Acceptance lost or duplicated the actual native phase-generation trigger';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.user_action_log WHERE company_id='af230000-0000-4000-a000-000000000001' AND user_id='af230000-0000-4000-a000-000000000010' AND record_id='af230000-0000-4000-a000-000000000040' AND 'approve_interno'=ANY(campi_modificati)) THEN
  RAISE EXCEPTION 'Acceptance lost native actor attribution';END IF;
END $native_phase$;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"can_approve_variations.1":{"decision":"deny","scope":"company"},"can_approve_variations.2":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af230000-0000-4000-a000-000000000010';
SET LOCAL ROLE service_role;
DO $copy_denied$
DECLARE denied boolean:=false;
BEGIN
 BEGIN PERFORM public.variation_workflow_commit('evidence','af230000-0000-4000-a000-000000000010','af230000-0000-4000-a000-000000000030','af230000-0000-4000-a000-000000000041',0,'{}');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Service workflow bypassed the saved copy denial';END IF;
END $copy_denied$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"can_approve_variations.1":{"decision":"allow","scope":"company"},"can_approve_variations.2":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af230000-0000-4000-a000-000000000010';
DO $variation_storage_parent$
DECLARE result jsonb;denied boolean:=false;
BEGIN
 -- Parent recognition must work before the new evidence/document row exists,
 -- because the native edge uploads the file before committing its metadata.
 result:=private.commercial_storage_path_sources('order-variation-documents',
  'af230000-0000-4000-a000-000000000001/af230000-0000-4000-a000-000000000030/af230000-0000-4000-a000-000000000041/evidence/af230000-0000-4000-a000-000000000060.pdf');
 IF result->0->>'source_type'<>'ordini_variazione' OR result->0->>'source_id'<>'af230000-0000-4000-a000-000000000041' THEN
  RAISE EXCEPTION 'Native evidence path did not retain its actual variation parent';END IF;
 BEGIN PERFORM private.commercial_storage_path_sources('order-variation-documents',
  'af230000-0000-4000-a000-000000000002/af230000-0000-4000-a000-000000000030/af230000-0000-4000-a000-000000000041/evidence/af230000-0000-4000-a000-000000000060.pdf');
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Variation path crossed its actual tenant parent';END IF;
END $variation_storage_parent$;
SET LOCAL ROLE service_role;
DO $signed_approval$
DECLARE result jsonb;
BEGIN
 result:=public.variation_workflow_commit('evidence','af230000-0000-4000-a000-000000000010','af230000-0000-4000-a000-000000000030','af230000-0000-4000-a000-000000000041',0,
 jsonb_build_object('id','af230000-0000-4000-a000-000000000060','pdf_path','af230000-0000-4000-a000-000000000001/af230000-0000-4000-a000-000000000030/af230000-0000-4000-a000-000000000041/evidence/af230000-0000-4000-a000-000000000060.pdf','file_name','Signed.pdf','file_size',100,'document_hash',repeat('b',64),'proposal_hash',repeat('a',64)));
 IF result->'variation'->>'status'<>'bozza' OR result->'evidence'->>'uploaded_by'<>'af230000-0000-4000-a000-000000000010' THEN
  RAISE EXCEPTION 'Copy storage changed acceptance or actor';END IF;
 result:=public.variation_workflow_commit('approve_offline','af230000-0000-4000-a000-000000000010','af230000-0000-4000-a000-000000000030','af230000-0000-4000-a000-000000000041',0,
 '{"evidence_id":"af230000-0000-4000-a000-000000000060","signer_name":"Synthetic signer","signed_on":"2026-12-01","confirmed":true}');
 IF result->'variation'->>'status'<>'approvato' OR result->'variation'->>'approval_channel'<>'offline'
 OR result->'variation'->>'approved_document_hash'<>repeat('a',64) THEN
  RAISE EXCEPTION 'Offline acceptance lost its actual signed original';END IF;
END $signed_approval$;
RESET ROLE;
DO $preserved$
DECLARE denied boolean:=false;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.orders WHERE id='af230000-0000-4000-a000-000000000030' AND total_amount=1000) THEN
  RAISE EXCEPTION 'Permission or acceptance rewrote native base contract amount';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.order_work_phase_voci WHERE origine='variante' AND origine_codice='af230000-0000-4000-a000-000000000041' AND importo=25) THEN
  RAISE EXCEPTION 'Offline acceptance lost the actual native phase generation';END IF;
 BEGIN UPDATE public.staff_permissions SET can_edit_orders=false WHERE user_id='af230000-0000-4000-a000-000000000010';
 EXCEPTION WHEN invalid_parameter_value THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Candidate policy allowed removal of a required native dependency';END IF;
END $preserved$;
SELECT 'order_related_canonical PASS' AS result;
ROLLBACK;
