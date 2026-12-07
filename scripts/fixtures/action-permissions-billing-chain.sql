-- Disposable canonical database: all original RLS, triggers, source/business
-- routines and real configuration APIs. No helper substitution; full rollback.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='45s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af300000-0000-4000-a000-000000000001','Billing permission laboratory','billing-lab@example.test','active','comped','native'),
 ('af300000-0000-4000-a000-000000000002','Foreign billing laboratory','billing-other@example.test','active','comped','native');
INSERT INTO auth.users(id,email) SELECT('af300000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'billing-'||n||'@example.test' FROM generate_series(10,12)n;
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 SELECT('af300000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'af300000-0000-4000-a000-000000000001','Synthetic','Billing '||n,'billing-'||n||'@example.test',false FROM generate_series(10,12)n;
INSERT INTO public.user_roles(user_id,role) VALUES('af300000-0000-4000-a000-000000000010','company_admin'),('af300000-0000-4000-a000-000000000011','company_staff'),('af300000-0000-4000-a000-000000000012','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_billing,can_view_prima_nota,can_manage_payments,only_assigned)
 VALUES('af300000-0000-4000-a000-000000000011','af300000-0000-4000-a000-000000000001',false,true,false,false,false,false),
 ('af300000-0000-4000-a000-000000000012','af300000-0000-4000-a000-000000000001',false,true,false,false,false,false);
INSERT INTO public.hr_profili(id,company_id,user_id,nome,cognome,attivo)
 VALUES('af300000-0000-4000-a000-000000000021','af300000-0000-4000-a000-000000000001','af300000-0000-4000-a000-000000000011','Synthetic','Manager',true);
INSERT INTO public.hr_profili(id,company_id,user_id,nome,cognome,attivo,responsabile_id)
 VALUES('af300000-0000-4000-a000-000000000022','af300000-0000-4000-a000-000000000001','af300000-0000-4000-a000-000000000012','Synthetic','Child',true,'af300000-0000-4000-a000-000000000021');
INSERT INTO private.commercial_access_serialization(company_id) VALUES('af300000-0000-4000-a000-000000000001'),('af300000-0000-4000-a000-000000000002');
INSERT INTO public.invoices(id,company_id,client_company_name,invoice_number,issue_date,document_type,status,subtotal,tax_amount,total,paid_amount,external_provider,created_by)
 VALUES('af300000-0000-4000-a000-000000000030','af300000-0000-4000-a000-000000000001','Synthetic imported invoice','BILLING-XML','2026-01-01','invoice','issued',100,22,122,0,'xml_import','af300000-0000-4000-a000-000000000011');
-- invoice_lines inherits its tenant from the real invoice FK; no company_id column.
INSERT INTO public.invoice_lines(id,invoice_id,description,quantity,unit_price,tax_rate,line_net,line_tax,line_gross)
 VALUES('af300000-0000-4000-a000-000000000031','af300000-0000-4000-a000-000000000030','Synthetic imported service',1,100,22,100,22,122);
UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_billing.%';
SET LOCAL session_replication_role=origin;
CREATE TEMP TABLE billing_chain_receipts(kind text PRIMARY KEY,id uuid,version bigint);
GRANT SELECT,INSERT,UPDATE ON billing_chain_receipts TO authenticated;
GRANT SELECT ON billing_chain_receipts TO service_role;
SET LOCAL request.headers='{"x-azienda-scheda":"af300000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af300000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af300000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $real_save$
DECLARE c constant uuid:='af300000-0000-4000-a000-000000000001';u constant uuid:='af300000-0000-4000-a000-000000000011';changes jsonb;r jsonb;refused boolean:=false;
BEGIN
 BEGIN PERFORM public.authorization_save_user(c,u,0,'{}','{"can_view_billing.2":{"decision":"allow","scope":"company"}}');EXCEPTION WHEN invalid_parameter_value THEN refused:=true;END;
 IF NOT refused THEN RAISE EXCEPTION 'Billing mutation saved without consultation';END IF;
 SELECT jsonb_object_agg('can_view_billing.'||n,jsonb_build_object('decision','allow','scope','company')) INTO changes FROM generate_series(1,9)n;
 r:=public.authorization_save_user(c,u,0,'{}',changes);
 IF r->>'changed'<>'true' OR public.authorization_save_user(c,u,(r->>'revision')::bigint,'{}',changes)->>'changed'<>'false' THEN RAISE EXCEPTION 'Nine-action save/no-op failed';END IF;
 PERFORM public.authorization_save_delegation(c,u,0,ARRAY['can_view_billing.1','can_view_billing.2','can_view_billing.3','can_view_billing.4','can_view_billing.5','can_view_billing.6','can_view_billing.7','can_view_billing.8','can_view_billing.9'],NULL,true,'company','direct','{}'::uuid[]);
END $real_save$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','af300000-0000-4000-a000-000000000011',true),set_config('request.jwt.claims','{"sub":"af300000-0000-4000-a000-000000000011","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
DO $delegation_and_native_commands$
DECLARE c constant uuid:='af300000-0000-4000-a000-000000000001';changes jsonb;r jsonb;d uuid;v bigint;refused boolean:=false;
 data jsonb:='{"tipo":"fattura","cliente_snapshot":{"ragione_sociale":"Synthetic customer","codice_fiscale":"RSSMRA80A01H501U"},"righe":[{"descrizione":"Native service","quantita":1,"prezzo_unitario":100,"aliquota_iva":"22","imponibile":100,"imposta":22,"totale_riga":122}],"subtotale":100,"imponibile_totale":100,"iva_totale":22,"totale_documento":122,"totale_da_pagare":122,"data_emissione":"2026-01-03"}';
BEGIN
 SELECT jsonb_object_agg('can_view_billing.'||n,jsonb_build_object('decision','allow','scope','company')) INTO changes FROM generate_series(1,9)n;
 r:=public.authorization_save_user(c,'af300000-0000-4000-a000-000000000012',0,'{}',changes);
 IF r->>'changed'<>'true' THEN RAISE EXCEPTION 'Positive nine-action delegation failed';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.invoice_lines WHERE id='af300000-0000-4000-a000-000000000031') THEN RAISE EXCEPTION 'Positive imported invoice lines unavailable';END IF;
 IF EXISTS(SELECT 1 FROM public.staff_permissions WHERE user_id IN('af300000-0000-4000-a000-000000000011','af300000-0000-4000-a000-000000000012') AND can_view_billing) THEN RAISE EXCEPTION 'Billing grants changed legacy flag';END IF;
 r:=public.authorization_billing_create(c,data);d:=(r->>'id')::uuid;
 SELECT version INTO v FROM public.documenti_fiscali WHERE id=d AND stato='bozza' AND totale_da_pagare=122;
 IF v IS NULL THEN RAISE EXCEPTION 'Positive native create/read failed';END IF;
 INSERT INTO billing_chain_receipts VALUES('fiscal',d,v);
 r:=public.authorization_billing_edit(c,d,v,'{"note_interne":"Scoped native edit"}');
 IF r->>'saved'<>'true' THEN RAISE EXCEPTION 'Positive native editing failed';END IF;
 BEGIN PERFORM public.authorization_billing_edit('af300000-0000-4000-a000-000000000002',d,v,'{}');EXCEPTION WHEN insufficient_privilege THEN refused:=true;END;
 IF NOT refused THEN RAISE EXCEPTION 'Foreign fiscal edit accepted';END IF;
 r:=public.authorization_billing_emit(c,d,'2026-01-03');
 IF NOT EXISTS(SELECT 1 FROM public.documenti_fiscali WHERE id=d AND stato='emessa' AND numero_progressivo=1 AND importo_pagato=0) THEN RAISE EXCEPTION 'Positive native fiscal emission failed';END IF;
 INSERT INTO storage.objects(bucket_id,name) VALUES('fatture-allegati',c::text||'/documento_fiscale/'||d::text||'/billing-lab.pdf');
 INSERT INTO public.fattura_allegati(id,company_id,documento_fiscale_id,file_name,mime_type,size_bytes,storage_path,created_by,includi_nell_invio)
 VALUES('af300000-0000-4000-a000-000000000033',c,d,'billing-lab.pdf','application/pdf',10,c::text||'/documento_fiscale/'||d::text||'/billing-lab.pdf',auth.uid(),true);
 IF NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='fatture-allegati' AND name=c::text||'/documento_fiscale/'||d::text||'/billing-lab.pdf') THEN RAISE EXCEPTION 'Positive native attachment upload/read failed';END IF;
 IF public.authorization_billing_document_check(c,d,'can_view_billing.5') IS NOT TRUE OR public.authorization_billing_document_check(c,d,'can_view_billing.6') IS NOT TRUE THEN RAISE EXCEPTION 'Independent native SDI checks failed';END IF;
 r:=public.authorization_billing_create(c,data||jsonb_build_object('tipo','nota_credito','documento_correlato_id',d));
 IF NOT EXISTS(SELECT 1 FROM public.documenti_fiscali WHERE id=(r->>'id')::uuid AND tipo='nota_credito' AND stato='bozza') THEN RAISE EXCEPTION 'Positive credit-note construction failed';END IF;
 INSERT INTO billing_chain_receipts VALUES('credit',(r->>'id')::uuid,NULL);
 r:=public.authorization_billing_delete_draft(c,(r->>'id')::uuid);
 IF r->>'id' IS NULL OR NOT EXISTS(SELECT 1 FROM public.documenti_fiscali WHERE id=(SELECT id FROM billing_chain_receipts WHERE kind='credit') AND deleted_at IS NOT NULL AND stato='annullata') THEN RAISE EXCEPTION 'Positive native draft deletion failed';END IF;
 IF pg_has_role('authenticated','eic_billing_create_executor','MEMBER') OR pg_has_role('authenticated','eic_billing_edit_executor','MEMBER') OR has_function_privilege('authenticated','private.authorization_billing_number_native(uuid,text,integer,integer,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Finite billing internals exposed';END IF;
END $delegation_and_native_commands$;
RESET ROLE;
SAVEPOINT artifact_without_headers;
UPDATE public.staff_permissions SET action_permissions=jsonb_build_object('version',1,'actions',jsonb_build_object('can_view_billing.1',jsonb_build_object('decision','deny','scope','company'),'can_view_billing.9',jsonb_build_object('decision','allow','scope','company')))
 WHERE user_id='af300000-0000-4000-a000-000000000011' AND company_id='af300000-0000-4000-a000-000000000001';
INSERT INTO storage.objects(bucket_id,name)
 SELECT 'documenti-fiscali','af300000-0000-4000-a000-000000000001/'||id::text||'/billing-lab.html' FROM billing_chain_receipts WHERE kind='fiscal';
SET LOCAL ROLE authenticated;
DO $artifact_surface$
DECLARE c constant uuid:='af300000-0000-4000-a000-000000000001';d uuid;
BEGIN
 SELECT id INTO d FROM billing_chain_receipts WHERE kind='fiscal';
 IF EXISTS(SELECT 1 FROM public.invoice_lines WHERE id='af300000-0000-4000-a000-000000000031') THEN RAISE EXCEPTION 'Export grant revealed generic imported lines';END IF;
 IF EXISTS(SELECT 1 FROM public.documenti_fiscali WHERE id=d) THEN RAISE EXCEPTION 'Export grant revealed generic header';END IF;
 IF NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='documenti-fiscali' AND name=c::text||'/'||d::text||'/billing-lab.html') THEN RAISE EXCEPTION 'Independent export artifact unavailable';END IF;
END $artifact_surface$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $service_surface$
DECLARE c constant uuid:='af300000-0000-4000-a000-000000000001';d uuid;
BEGIN
 SELECT id INTO d FROM billing_chain_receipts WHERE kind='fiscal';
 IF public.authorization_billing_export_check(c,'af300000-0000-4000-a000-000000000011','fiscal',d,false,false) IS NOT TRUE THEN RAISE EXCEPTION 'Independent PDF service export denied';END IF;
 IF public.authorization_billing_export_check('af300000-0000-4000-a000-000000000002','af300000-0000-4000-a000-000000000011','fiscal',d,true,false) IS NOT FALSE THEN RAISE EXCEPTION 'Foreign PDF export accepted';END IF;
 IF public.authorization_billing_whatsapp_allowed(c,'af300000-0000-4000-a000-000000000011') IS NOT FALSE THEN RAISE EXCEPTION 'WhatsApp ignored consultation denial';END IF;
END $service_surface$;
RESET ROLE;
ROLLBACK TO artifact_without_headers;
RELEASE artifact_without_headers;
SAVEPOINT deny_operations;
UPDATE public.staff_permissions SET action_permissions=jsonb_build_object('version',1,'actions',(SELECT jsonb_object_agg('can_view_billing.'||n,jsonb_build_object('decision',CASE WHEN n=1 THEN 'allow' ELSE 'deny' END,'scope','company'))FROM generate_series(1,9)n))
 WHERE user_id='af300000-0000-4000-a000-000000000011' AND company_id='af300000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $deny_commands$
DECLARE c constant uuid:='af300000-0000-4000-a000-000000000001';d uuid;refused boolean;v bigint;n integer;
BEGIN
 SELECT id INTO d FROM billing_chain_receipts WHERE kind='fiscal';
 SELECT version INTO v FROM public.documenti_fiscali WHERE id=d;
 FOR n IN 2..8 LOOP
  refused:=false;BEGIN PERFORM public.authorization_billing_write_check(c,'can_view_billing.'||n);EXCEPTION WHEN insufficient_privilege THEN refused:=true;END;
  IF NOT refused THEN RAISE EXCEPTION 'Fiscal write denial ignored for activity %',n;END IF;
 END LOOP;
 IF public.authorization_billing_document_check(c,d,'can_view_billing.5') IS NOT FALSE OR public.authorization_billing_document_check(c,d,'can_view_billing.9') IS NOT FALSE THEN RAISE EXCEPTION 'SDI or export denial ignored';END IF;
 refused:=false;BEGIN PERFORM public.authorization_billing_edit(c,d,v,'{"note_interne":"Denied"}');EXCEPTION WHEN insufficient_privilege THEN refused:=true;END;
 IF NOT refused THEN RAISE EXCEPTION 'Denied native edit persisted';END IF;
 refused:=false;BEGIN PERFORM public.authorization_billing_annul_issued(c,d);EXCEPTION WHEN insufficient_privilege THEN refused:=true;END;
 IF NOT refused THEN RAISE EXCEPTION 'Denied native annulment persisted';END IF;
END $deny_commands$;
RESET ROLE;
-- The native invoice_payments_billing WITH CHECK (unchanged, as in production) admits
-- only admins, accountants or native can_view_billing: the callback actor needs both
-- native flags. Billing2-9 stay denied: mutation denials must not block a payment.
UPDATE public.staff_permissions SET can_manage_payments=true,can_view_billing=true WHERE user_id='af300000-0000-4000-a000-000000000011' AND company_id='af300000-0000-4000-a000-000000000001';
-- Simulate the following HTTP request after changing these synthetic entitlements.
SELECT set_config('permessi.a'||replace('af300000-0000-4000-a000-000000000011','-','')||'_can_manage_payments','',true);
SELECT set_config('permessi.a'||replace('af300000-0000-4000-a000-000000000011','-','')||'_can_view_billing','',true);
-- Owner-side evidence for the actor, reported only if the callback fails.
DO $source_payment_evidence$
DECLARE c constant uuid:='af300000-0000-4000-a000-000000000001';i public.invoices;a uuid:=auth.uid();
BEGIN
 SELECT * INTO i FROM public.invoices WHERE id='af300000-0000-4000-a000-000000000030';
 PERFORM set_config('eic.billing_callback_evidence',jsonb_build_object(
  'billing1',public.authorization_billing_context()->c::text->'can_view_billing.1',
  'history_source',public.authorization_billing_history_source(c,'invoice',i.id),
  'invoice_history_source',private.authorization_billing_invoice_history_source(c,i),
  'ancestor_view',private.commercial_ancestor_allowed(a,c,to_jsonb(i),'view'),
  'ancestor_values',private.commercial_ancestor_allowed(a,c,to_jsonb(i),'view_values'),
  'member',private.commercial_member(a,c),
  'invoice_lines',(SELECT count(*) FROM public.invoice_lines WHERE invoice_id=i.id),
  'puo_incassare',public.puo_incassare_fatture(c),
  'manage_payments',public.has_permission_for_company(a,'can_manage_payments',c))::text,true);
EXCEPTION WHEN OTHERS THEN PERFORM set_config('eic.billing_callback_evidence','evidence failed: '||SQLERRM,true);
END $source_payment_evidence$;
SET LOCAL ROLE authenticated;
DO $source_payment_callback$
DECLARE r jsonb;
BEGIN
 r:=public.registra_incasso_importato_idempotente('af300000-0000-4000-a000-000000000001','af300000-0000-4000-a000-000000000030','af300000-0000-4000-a000-000000000032',10,'2026-01-04','cash');
 IF r->>'esito'<>'registrato' THEN RAISE EXCEPTION 'Source-authorized imported payment callback denied by billing mutations';END IF;
EXCEPTION WHEN insufficient_privilege THEN
 RAISE EXCEPTION '% evidence=%',SQLERRM,current_setting('eic.billing_callback_evidence',true) USING ERRCODE='42501';
END $source_payment_callback$;
RESET ROLE;
ROLLBACK TO deny_operations;
RELEASE deny_operations;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
