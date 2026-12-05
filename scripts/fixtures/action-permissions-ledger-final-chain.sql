-- Disposable canonical database only: final PN attachment and metadata surfaces.
-- Original source RLS, triggers and commands remain installed; full rollback.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='45s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode) VALUES
 ('af250000-0000-4000-a000-000000000001','PN final laboratory','pn-final@example.test','active','comped','native'),
 ('af250000-0000-4000-a000-000000000002','Foreign PN final laboratory','pn-final-foreign@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES('af250000-0000-4000-a000-000000000010','pn-final-office@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked) VALUES
 ('af250000-0000-4000-a000-000000000010','af250000-0000-4000-a000-000000000001','Synthetic','Metadata','pn-final-office@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES('af250000-0000-4000-a000-000000000010','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,
 can_view_prima_nota,can_manage_payments,can_view_billing,can_view_order_amounts,can_view_orders,can_edit_orders,only_assigned,action_permissions)
 VALUES('af250000-0000-4000-a000-000000000010','af250000-0000-4000-a000-000000000001',false,true,false,true,true,true,true,true,false,
 '{"version":1,"actions":{"can_view_prima_nota.1":{"decision":"allow","scope":"company"},"can_view_prima_nota.2":{"decision":"deny","scope":"company"},"can_view_prima_nota.3":{"decision":"allow","scope":"company"},"can_view_prima_nota.5":{"decision":"allow","scope":"company"}}}');
INSERT INTO private.commercial_access_serialization(company_id) VALUES('af250000-0000-4000-a000-000000000001'),('af250000-0000-4000-a000-000000000002');
INSERT INTO public.company_feature_overrides(company_id,feature_key,is_enabled) VALUES('af250000-0000-4000-a000-000000000001','crm_advanced_access',true);
INSERT INTO public.marketing_pipelines(id,company_id,name,position) VALUES('af250000-0000-4000-a000-000000000080','af250000-0000-4000-a000-000000000001','Protected metadata source',0);
INSERT INTO public.commercial_resource_policies(company_id,resource_type,resource_id,mode) VALUES('af250000-0000-4000-a000-000000000001','pipeline','af250000-0000-4000-a000-000000000080','admin');
INSERT INTO public.orders(id,company_id,description,order_code,total_amount,commercial_pipeline_id) VALUES
 ('af250000-0000-4000-a000-000000000020','af250000-0000-4000-a000-000000000001','Visible new source','PN-META-OWN',100,NULL),
 ('af250000-0000-4000-a000-000000000021','af250000-0000-4000-a000-000000000002','Foreign new source','PN-META-FOREIGN',100,NULL),
 ('af250000-0000-4000-a000-000000000022','af250000-0000-4000-a000-000000000001','Private new source','PN-META-PRIVATE',100,'af250000-0000-4000-a000-000000000080');
INSERT INTO public.prima_nota_entries(id,company_id,direction,description,amount,entry_date,is_auto,auto_source,notes) VALUES
 ('af250000-0000-4000-a000-000000000030','af250000-0000-4000-a000-000000000001','uscita','Existing automatic source',25,'2026-01-03',true,'synthetic_metadata','Original'),
 ('af250000-0000-4000-a000-000000000031','af250000-0000-4000-a000-000000000001','uscita','Existing manual source',10,'2026-01-03',false,NULL,NULL);
UPDATE public.prima_nota_entries SET payment_method='cash' WHERE id='af250000-0000-4000-a000-000000000030';
INSERT INTO storage.buckets(id,name,public) VALUES('prima-nota-attachments','prima-nota-attachments',false) ON CONFLICT(id) DO NOTHING;
INSERT INTO storage.objects(bucket_id,name) VALUES
 ('prima-nota-attachments','af250000-0000-4000-a000-000000000001/existing.pdf'),
 ('prima-nota-attachments','af250000-0000-4000-a000-000000000002/foreign.pdf');
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id LIKE 'can_view_prima_nota.%';
SET LOCAL session_replication_role=origin;
SET LOCAL request.headers='{"x-azienda-scheda":"af250000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af250000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af250000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $finite_metadata$
DECLARE c constant uuid:='af250000-0000-4000-a000-000000000001';e constant uuid:='af250000-0000-4000-a000-000000000030';m constant uuid:='af250000-0000-4000-a000-000000000031';target uuid;denied boolean;r jsonb;ver timestamptz;n integer;
 before jsonb:='{"order_id":null,"notes":"Original","attachment_url":null}';
BEGIN
 IF(SELECT entry_count FROM public.prima_nota_riepilogo_filtrato(c))<>2
  OR NOT EXISTS(SELECT 1 FROM public.prima_nota_metodi_pagamento(c) WHERE metodo='cash') THEN RAISE EXCEPTION 'Positive consultation did not reach actual summary/method readers';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.orders WHERE id='af250000-0000-4000-a000-000000000020')
  OR EXISTS(SELECT 1 FROM public.orders WHERE id='af250000-0000-4000-a000-000000000022') THEN RAISE EXCEPTION 'Native source visibility precondition differs';END IF;
 FOREACH target IN ARRAY ARRAY['af250000-0000-4000-a000-000000000021'::uuid,'af250000-0000-4000-a000-000000000022'::uuid] LOOP
  denied:=false;BEGIN PERFORM public.authorization_ledger_links(e,before,jsonb_build_object('order_id',target));EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
  IF NOT denied THEN RAISE EXCEPTION 'Foreign/private new source accepted';END IF;
 END LOOP;
 denied:=false;BEGIN PERFORM public.authorization_ledger_links(e,before,'{"amount":999}');EXCEPTION WHEN invalid_parameter_value THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Metadata command accepted a financial patch';END IF;
 denied:=false;BEGIN PERFORM public.authorization_ledger_links(e,'{"notes":"Stale"}','{"notes":"Stale overwrite"}');EXCEPTION WHEN SQLSTATE 'PT409' THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Metadata command ignored concurrent edit';END IF;
 r:=public.authorization_ledger_links(e,before,jsonb_build_object('order_id','af250000-0000-4000-a000-000000000020','notes','Updated','attachment_url','prima-nota-attachments/'||c::text||'/new.pdf','attachment_name','new.pdf'));
 IF r->>'saved'<>'true' OR NOT EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE id=e AND amount=25 AND auto_source='synthetic_metadata' AND is_auto AND notes='Updated' AND order_id='af250000-0000-4000-a000-000000000020') THEN RAISE EXCEPTION 'Native metadata update changed origin or did not save';END IF;
 UPDATE public.prima_nota_entries SET notes='Raw positive write' WHERE id=e;GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>0 THEN RAISE EXCEPTION 'Metadata grant opened raw UPDATE';END IF;
 SELECT updated_at INTO ver FROM public.prima_nota_entries WHERE id=m;
 PERFORM public.authorization_ledger_edit(m,jsonb_build_object('direction','uscita','amount',12,'description','Independent existing edit','entry_date','2026-01-03','versione',ver));
 PERFORM public.authorization_ledger_note(m,'Independent note');
 IF NOT EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE id=m AND amount=12 AND notes='Independent note') THEN RAISE EXCEPTION 'Native edit incorrectly required creation';END IF;
 INSERT INTO storage.objects(bucket_id,name) VALUES('prima-nota-attachments',c::text||'/edited.pdf');
 IF(SELECT count(*) FROM storage.objects WHERE bucket_id='prima-nota-attachments')<>2 THEN RAISE EXCEPTION 'PN attachment tenant/read policy differs';END IF;
 denied:=false;BEGIN INSERT INTO storage.objects(bucket_id,name) VALUES('prima-nota-attachments','af250000-0000-4000-a000-000000000002/forged.pdf');EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'PN action bypassed native storage tenant';END IF;
END $finite_metadata$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"can_view_prima_nota.1":{"decision":"allow","scope":"company"},"can_view_prima_nota.2":{"decision":"deny","scope":"company"},"can_view_prima_nota.3":{"decision":"deny","scope":"company"},"can_view_prima_nota.5":{"decision":"allow","scope":"company"}}}' WHERE user_id='af250000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $independent_delete$
DECLARE m constant uuid:='af250000-0000-4000-a000-000000000031';ver timestamptz;r jsonb;denied boolean:=false;
BEGIN
 SELECT updated_at INTO ver FROM public.prima_nota_entries WHERE id=m;r:=public.authorization_ledger_remove(m,ver);
 IF r->>'eliminata'<>'true' OR public.authorization_ledger_remove(m,ver)->>'gia_eliminata'<>'true' THEN RAISE EXCEPTION 'Native deletion required creation/edit or lost its tombstone';END IF;
 BEGIN INSERT INTO storage.objects(bucket_id,name) VALUES('prima-nota-attachments','af250000-0000-4000-a000-000000000001/forbidden.pdf');EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Storage upload ignored create/edit denials';END IF;
END $independent_delete$;
RESET ROLE;
-- Remove the new grant before denying consultation: candidate-policy dependency
-- validation must not be bypassed to manufacture an impossible new grant.
UPDATE public.staff_permissions SET can_view_prima_nota=true,action_permissions='{"version":1,"actions":{"can_view_prima_nota.1":{"decision":"deny","scope":"company"}}}' WHERE user_id='af250000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $denied_download$
BEGIN
 IF EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='prima-nota-attachments') THEN RAISE EXCEPTION 'Actual download/signing SELECT ignored PN read denial';END IF;
END $denied_download$;
RESET ROLE;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
