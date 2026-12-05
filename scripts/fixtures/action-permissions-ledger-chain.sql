-- Disposable canonical database only: original policies, financial commands,
-- source callbacks and the command executor. Invented data; full rollback.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af220000-0000-4000-a000-000000000001','Ledger permission laboratory','ledger-lab@example.test','active','comped','native'),
 ('af220000-0000-4000-a000-000000000002','Foreign ledger laboratory','ledger-other@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES('af220000-0000-4000-a000-000000000010','ledger-office@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 VALUES('af220000-0000-4000-a000-000000000010','af220000-0000-4000-a000-000000000001','Synthetic','Ledger','ledger-office@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES('af220000-0000-4000-a000-000000000010','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,
 can_view_prima_nota,can_manage_payments,can_view_billing,can_view_order_amounts,can_view_costs,only_assigned)
 VALUES('af220000-0000-4000-a000-000000000010','af220000-0000-4000-a000-000000000001',false,true,true,true,true,true,true,false);
INSERT INTO private.commercial_access_serialization(company_id) VALUES('af220000-0000-4000-a000-000000000001'),('af220000-0000-4000-a000-000000000002');
INSERT INTO public.invoices(id,company_id,client_company_name,invoice_number,issue_date,document_type,status,subtotal,tax_amount,total,paid_amount,external_provider,created_by)
 VALUES('af220000-0000-4000-a000-000000000020','af220000-0000-4000-a000-000000000001','Synthetic invoice','LEDGER-XML','2026-01-01','invoice','issued',100,0,100,0,'xml_import','af220000-0000-4000-a000-000000000010');
SET LOCAL session_replication_role=origin;
CREATE TEMP TABLE ledger_chain_receipts(id uuid);
GRANT SELECT,INSERT,DELETE ON ledger_chain_receipts TO authenticated;
SET LOCAL request.headers='{"x-azienda-scheda":"af220000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='af220000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"af220000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $inherited$
DECLARE c constant uuid:='af220000-0000-4000-a000-000000000001';r jsonb;row_id uuid;ver timestamptz;
BEGIN
 IF public.authorization_ledger_context()<>'{}'::jsonb THEN RAISE EXCEPTION 'Inherited ledger builds override context';END IF;
 r:=public.prima_nota_registra_manuale(c,'af220000-0000-4000-a000-000000000030','{"direction":"entrata","category":"altro","description":"Inherited native movement","amount":10,"entry_date":"2026-01-02","account_label":"cassa"}',NULL,false,false);
 IF r->>'esito'<>'creata' THEN RAISE EXCEPTION 'Inherited manual creation lost';END IF;
 row_id:=(r->>'id')::uuid;INSERT INTO ledger_chain_receipts VALUES(row_id);
 SELECT updated_at INTO ver FROM public.prima_nota_entries WHERE id=row_id;
 PERFORM public.prima_nota_modifica(row_id,jsonb_build_object('direction','entrata','category','altro','description','Inherited edited','amount',11,'entry_date','2026-01-02','account_label','cassa','versione',ver));
 IF NOT EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE id=row_id AND amount=11) THEN RAISE EXCEPTION 'Inherited manual edit lost';END IF;
END $inherited$;
RESET ROLE;
SAVEPOINT independent_commands;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company']
 WHERE action_id IN('can_view_prima_nota.1','can_view_prima_nota.2','can_view_prima_nota.3','can_view_prima_nota.5');
UPDATE public.staff_permissions SET can_view_prima_nota=false,action_permissions='{"version":1,"actions":{"can_view_prima_nota.1":{"decision":"allow","scope":"company"},"can_view_prima_nota.2":{"decision":"allow","scope":"company"},"can_view_prima_nota.3":{"decision":"allow","scope":"company"},"can_view_prima_nota.5":{"decision":"allow","scope":"company"}}}'
 WHERE user_id='af220000-0000-4000-a000-000000000010' AND company_id='af220000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $positive$
DECLARE c constant uuid:='af220000-0000-4000-a000-000000000001';r jsonb;again jsonb;row_id uuid;ver timestamptz;denied boolean:=false;
BEGIN
 IF pg_has_role('authenticated','eic_ledger_executor','MEMBER') OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname='eic_ledger_executor' AND(rolcanlogin OR rolbypassrls OR rolsuper OR rolcreaterole)) THEN RAISE EXCEPTION 'Ledger executor exposed';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE description='Inherited edited') THEN RAISE EXCEPTION 'Independent consultation unavailable';END IF;
 BEGIN INSERT INTO public.prima_nota_entries(company_id,direction,description,amount,entry_date,is_auto) VALUES(c,'entrata','Raw bypass',1,'2026-01-03',false);
 EXCEPTION WHEN insufficient_privilege OR SQLSTATE 'PT409' THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Positive creation opened raw REST';END IF;
 r:=public.authorization_ledger_register(c,'af220000-0000-4000-a000-000000000031','{"direction":"entrata","category":"altro","description":"Scoped native movement","amount":22,"entry_date":"2026-01-03","account_label":"cassa"}',NULL,false,false);
 row_id:=(r->>'id')::uuid;
 IF r->>'esito'<>'creata' OR row_id IS NULL THEN RAISE EXCEPTION 'Independent native creation unconfirmed';END IF;
 again:=public.authorization_ledger_register(c,'af220000-0000-4000-a000-000000000031','{"direction":"entrata","category":"altro","description":"Scoped native movement","amount":22,"entry_date":"2026-01-03","account_label":"cassa"}',NULL,false,false);
 IF again->>'id'<>row_id::text OR again->>'esito'<>'gia_registrata' THEN RAISE EXCEPTION 'Scoped manual retry duplicated the entry';END IF;
 SELECT updated_at INTO ver FROM public.prima_nota_entries WHERE id=row_id;
 PERFORM public.authorization_ledger_edit(row_id,jsonb_build_object('direction','entrata','category','altro','description','Scoped edited','amount',23,'entry_date','2026-01-03','account_label','cassa','versione',ver));
 r:=public.authorization_ledger_note(row_id,'Verified note');
 IF r->>'saved'<>'true' OR NOT EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE id=row_id AND amount=23 AND notes='Verified note') THEN RAISE EXCEPTION 'Scoped edit/note unconfirmed';END IF;
 SELECT updated_at INTO ver FROM public.prima_nota_entries WHERE id=row_id;
 r:=public.authorization_ledger_remove(row_id,ver);
 IF r->>'eliminata'<>'true' OR EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE id=row_id) THEN RAISE EXCEPTION 'Scoped deletion unconfirmed';END IF;
 IF public.authorization_ledger_remove(row_id,ver)->>'gia_eliminata'<>'true' THEN RAISE EXCEPTION 'Deletion retry lost native tombstone';END IF;
 denied:=false;BEGIN PERFORM public.authorization_ledger_register('af220000-0000-4000-a000-000000000002','af220000-0000-4000-a000-000000000032','{"direction":"entrata","category":"altro","description":"Foreign","amount":1,"entry_date":"2026-01-03"}',NULL,false,false);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Foreign ledger write allowed';END IF;
END $positive$;
RESET ROLE;
ROLLBACK TO independent_commands;
RELEASE independent_commands;
SAVEPOINT independent_split;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company']
 WHERE action_id IN('can_view_prima_nota.1','can_view_prima_nota.2','can_view_prima_nota.4');
UPDATE public.staff_permissions SET can_view_prima_nota=false,action_permissions='{"version":1,"actions":{"can_view_prima_nota.1":{"decision":"allow","scope":"company"},"can_view_prima_nota.2":{"decision":"allow","scope":"company"},"can_view_prima_nota.3":{"decision":"deny","scope":"company"},"can_view_prima_nota.4":{"decision":"allow","scope":"company"},"can_view_prima_nota.5":{"decision":"deny","scope":"company"}}}'
 WHERE user_id='af220000-0000-4000-a000-000000000010' AND company_id='af220000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $split_and_reverse$
DECLARE c constant uuid:='af220000-0000-4000-a000-000000000001';key constant uuid:='af220000-0000-4000-a000-000000000036';
 header jsonb:='{"direction":"entrata","data":"2026-01-03","importo":25,"descrizione":"Canonical split","account_label":"cassa"}';
 parts jsonb:='[{"tipo":"libera","importo":10,"categoria":"altro"},{"tipo":"libera","importo":15,"categoria":"altro"}]';
 first jsonb;again jsonb;n integer;denied boolean:=false;
BEGIN
 first:=public.authorization_ledger_split(c,header,parts,key);
 IF first->>'gruppo_id' IS NULL OR jsonb_array_length(first->'righe')<>2 THEN RAISE EXCEPTION 'Native split receipt missing';END IF;
 again:=public.authorization_ledger_split(c,header,parts,key);
 IF again->>'gruppo_id' IS DISTINCT FROM first->>'gruppo_id' OR again->>'gia_registrato'<>'true' THEN RAISE EXCEPTION 'Native split retry duplicated rows';END IF;
 IF public.authorization_ledger_recover_split(c,key)<>'registrato' THEN RAISE EXCEPTION 'Native split recovery failed';END IF;
 DELETE FROM public.prima_nota_entries WHERE gruppo_id=(first->>'gruppo_id')::uuid;
 IF (SELECT count(*) FROM public.prima_nota_entries WHERE gruppo_id=(first->>'gruppo_id')::uuid)<>2 THEN RAISE EXCEPTION 'Reversal grant opened raw deletion';END IF;
 n:=public.authorization_ledger_reverse_group((first->>'gruppo_id')::uuid,'Canonical duplicate');
 IF n<>2 OR EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE gruppo_id=(first->>'gruppo_id')::uuid)
  OR NOT EXISTS(SELECT 1 FROM public.prima_nota_gruppi WHERE id=(first->>'gruppo_id')::uuid AND annullato_motivo='Canonical duplicate') THEN
  RAISE EXCEPTION 'Native reversal with edit/delete denied failed';END IF;
 BEGIN PERFORM public.authorization_ledger_split('af220000-0000-4000-a000-000000000002',header,parts,key);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Foreign split allowed';END IF;
END $split_and_reverse$;
SET CONSTRAINTS ALL IMMEDIATE;
RESET ROLE;
ROLLBACK TO independent_split;
RELEASE independent_split;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"can_view_prima_nota.2":{"decision":"deny","scope":"company"},"can_view_prima_nota.3":{"decision":"deny","scope":"company"},"can_view_prima_nota.5":{"decision":"deny","scope":"company"}}}'
 WHERE user_id='af220000-0000-4000-a000-000000000010' AND company_id='af220000-0000-4000-a000-000000000001';
SET LOCAL ROLE authenticated;
DO $denials_and_callback$
DECLARE c constant uuid:='af220000-0000-4000-a000-000000000001';denied boolean:=false;r jsonb;
BEGIN
 BEGIN PERFORM public.prima_nota_registra_manuale(c,'af220000-0000-4000-a000-000000000033','{"direction":"entrata","category":"altro","description":"Denied preview","amount":1,"entry_date":"2026-01-03"}',NULL,false,true);
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Denied creation disclosed duplicate preview';END IF;
 UPDATE public.prima_nota_entries SET notes='Forbidden' WHERE id IN(SELECT id FROM ledger_chain_receipts);
 IF EXISTS(SELECT 1 FROM public.prima_nota_entries WHERE notes='Forbidden') THEN RAISE EXCEPTION 'Denied direct note update persisted';END IF;
 r:=public.registra_incasso_importato_idempotente(c,'af220000-0000-4000-a000-000000000020','af220000-0000-4000-a000-000000000034',10,'2026-01-04','cash');
 IF r->>'esito' IS DISTINCT FROM 'registrato' THEN RAISE EXCEPTION 'Independent invoice payment callback blocked';END IF;
END $denials_and_callback$;
RESET ROLE;
DO $post$
BEGIN
 IF(SELECT paid_amount FROM public.invoices WHERE id='af220000-0000-4000-a000-000000000020')<>10
 OR(SELECT coalesce(sum(amount),0) FROM public.prima_nota_entries WHERE invoice_id='af220000-0000-4000-a000-000000000020')<>10 THEN RAISE EXCEPTION 'Automatic invoice payment lost its ledger effect';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.staff_permissions WHERE user_id='af220000-0000-4000-a000-000000000010' AND can_view_prima_nota) THEN RAISE EXCEPTION 'Command changed a legacy permission';END IF;
END $post$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
