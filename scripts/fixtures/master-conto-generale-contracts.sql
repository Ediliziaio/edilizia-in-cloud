-- Disposable canonical full history ONLY. Invented tenants/actors and real native commands.
-- No customer identities, replacement permission helpers, new grants or production execution.
BEGIN;
SET LOCAL lock_timeout='5s';SET LOCAL statement_timeout='60s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,contabilita_generale_attiva)VALUES
 ('ae130000-0000-4000-a000-000000000001','Cost account laboratory','coa@example.test','active','comped',true),
 ('ae130000-0000-4000-a000-000000000002','Foreign cost laboratory','coa-foreign@example.test','active','comped',true);
INSERT INTO auth.users(id)SELECT('ae130000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid FROM generate_series(10,14)n;
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)SELECT id,
 CASE WHEN id IN('ae130000-0000-4000-a000-000000000013','ae130000-0000-4000-a000-000000000014')THEN 'ae130000-0000-4000-a000-000000000002'::uuid ELSE 'ae130000-0000-4000-a000-000000000001'::uuid END,
 'Synthetic','CostAccount',id||'@example.test',false FROM auth.users WHERE id::text LIKE'ae130000-%';
INSERT INTO public.user_roles(user_id,role)SELECT id,CASE WHEN id='ae130000-0000-4000-a000-000000000010'THEN 'company_admin'::public.app_role WHEN id='ae130000-0000-4000-a000-000000000014'THEN 'accountant'::public.app_role ELSE 'company_staff'::public.app_role END FROM public.profiles WHERE id::text LIKE'ae130000-%';
INSERT INTO public.staff_permissions(user_id,company_id,permessi_dettagliati,sola_lettura)SELECT id,company_id,true,id='ae130000-0000-4000-a000-000000000012'::uuid FROM public.profiles WHERE id::text LIKE'ae130000-%'AND id<>'ae130000-0000-4000-a000-000000000010';
DO $flags$DECLARE assignments text;BEGIN
 SELECT string_agg(format('%I=false',attname),',')INTO assignments FROM pg_attribute WHERE attrelid='public.staff_permissions'::regclass AND attname LIKE'can_%'AND atttypid='boolean'::regtype AND attnum>0 AND NOT attisdropped;
 EXECUTE 'UPDATE public.staff_permissions SET '||assignments||' WHERE user_id::text LIKE ''ae130000-%''';
END $flags$;
UPDATE public.staff_permissions SET can_view_costs=true WHERE user_id IN('ae130000-0000-4000-a000-000000000011','ae130000-0000-4000-a000-000000000012','ae130000-0000-4000-a000-000000000013');
INSERT INTO public.accountant_firms(id,name,owner_user_id,status,contract_status,dpa_status)VALUES('ae130000-0000-4000-a000-000000000060','Synthetic readonly firm','ae130000-0000-4000-a000-000000000014','active','approved','approved');
INSERT INTO public.accountant_firm_members(firm_id,user_id,role,status)VALUES('ae130000-0000-4000-a000-000000000060','ae130000-0000-4000-a000-000000000014','viewer','active');
INSERT INTO public.accountant_company_access(firm_id,company_id,status,access_mode)VALUES('ae130000-0000-4000-a000-000000000060','ae130000-0000-4000-a000-000000000001','active','read_only');
INSERT INTO private.commercial_access_serialization(company_id)VALUES('ae130000-0000-4000-a000-000000000001'),('ae130000-0000-4000-a000-000000000002');
INSERT INTO public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,cedente_piva,imponibile_totale,iva_totale,totale_documento,categoria_ai,conto_costo_origine,stato,tipo_documento,righe,conti_righe)
SELECT('ae130000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'ae130000-0000-4000-a000-000000000001','SYN-COA-'||n,'2026-01-03','Synthetic supplier','11111111111',100,22,122,'materiali','manuale','contabilizzata','TD01','[{"numero_linea":1,"imponibile":100,"aliquota_iva":22}]','{}' FROM generate_series(20,23)n;
INSERT INTO public.company_costs(id,company_id,name,cost_type,amount,category,recurrence,is_paid,due_date)VALUES('ae130000-0000-4000-a000-000000000050','ae130000-0000-4000-a000-000000000001','Synthetic report parts','variable',100,'materiali','once',false,'2026-02-02');
UPDATE public.fatture_ricevute SET company_cost_id='ae130000-0000-4000-a000-000000000050',righe='[{"numero_linea":1,"imponibile":30,"aliquota_iva":22},{"numero_linea":2,"imponibile":70,"aliquota_iva":22}]',conti_righe='{"1":"trasporti"}'WHERE id='ae130000-0000-4000-a000-000000000021';
-- Same UUID in another source kind must never be amended by the finite received command.
INSERT INTO public.invoices(id,company_id,client_company_name,invoice_number,issue_date,document_type,status,subtotal,tax_amount,total,paid_amount,external_provider)
VALUES('ae130000-0000-4000-a000-000000000020','ae130000-0000-4000-a000-000000000001','Synthetic unrelated client','SYN-SAME-ID','2026-01-03','invoice','issued',900,0,900,0,'xml_import');
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"ae130000-0000-4000-a000-000000000010"}';
SET LOCAL request.jwt.claim.sub='ae130000-0000-4000-a000-000000000010';SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL request.method='POST';
SET LOCAL ROLE authenticated;
SELECT public.contabilita_piano_standard('ae130000-0000-4000-a000-000000000001');
-- This is ordinary native generation by the real administrator, not a fixture replacement.
SELECT public.contabilita_genera_da_documenti('ae130000-0000-4000-a000-000000000001',2026,'ae130000-0000-4000-a000-000000000020');
SELECT public.contabilita_genera_da_documenti('ae130000-0000-4000-a000-000000000001',2026,'ae130000-0000-4000-a000-000000000021');
RESET ROLE;
DO $precondition$BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.contabilita_scritture WHERE company_id='ae130000-0000-4000-a000-000000000001'AND origine='fattura_ricevuta'AND origine_id='ae130000-0000-4000-a000-000000000020')THEN RAISE EXCEPTION 'EIC_COA_FIXTURE native received posting absent';END IF;
END $precondition$;
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"ae130000-0000-4000-a000-000000000011"}';
SET LOCAL request.jwt.claim.sub='ae130000-0000-4000-a000-000000000011';SET LOCAL ROLE authenticated;
DO $actual$DECLARE c constant uuid:='ae130000-0000-4000-a000-000000000001';f constant uuid:='ae130000-0000-4000-a000-000000000020';target uuid;r jsonb;before_out jsonb;after_out jsonb;BEGIN
 IF public.contabilita_puo_scrivere(c)IS NOT FALSE THEN RAISE EXCEPTION 'EIC_COA_FIXTURE Cost actor accidentally has general accounting write';END IF;
 r:=public.fattura_conto_generale_leggi(c,f);
 SELECT (x->>'id')::uuid INTO target FROM jsonb_array_elements(r->'conti')x WHERE x->>'codice'='30.06';
 IF target IS NULL OR(r->>'modificabile')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'EIC_COA_FIXTURE Cost actor cannot read eligible account';END IF;
 BEGIN UPDATE public.fatture_ricevute SET conto_generale_id=target WHERE id=f;RAISE EXCEPTION 'EIC_COA_FIXTURE raw header change allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 r:=public.fattura_conto_generale_salva(c,f,target,NULL,(public.fattura_conto_generale_leggi(c,f)->>'version'));
 IF r->>'conto_generale_id'<>target::text OR(r->>'stornate')::int<>1 THEN RAISE EXCEPTION 'EIC_COA_FIXTURE posted Cost-only amendment failed %',r;END IF;
 r:=public.fattura_conto_generale_salva(c,f,target,NULL,(public.fattura_conto_generale_leggi(c,f)->>'version'));
 IF(r->>'invariata')::boolean IS NOT TRUE OR(r->>'stornate')::int<>0 THEN RAISE EXCEPTION 'EIC_COA_FIXTURE lost-response retry duplicated posting';END IF;
 BEGIN PERFORM public.fattura_conto_generale_salva(c,f,'ae130000-0000-4000-a000-000000000099',target,(public.fattura_conto_generale_leggi(c,f)->>'version'));RAISE EXCEPTION 'EIC_COA_FIXTURE invalid account allowed';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 r:=public.fattura_conto_generale_leggi(c,'ae130000-0000-4000-a000-000000000021');
 r:=public.fattura_conto_generale_salva(c,'ae130000-0000-4000-a000-000000000021',target,NULL,(r->>'version'));
 IF(r->>'stornate')::int<>1 THEN RAISE EXCEPTION 'EIC_COA_FIXTURE mixed per-line amendment failed';END IF;
 IF public.contabilita_puo_scrivere(c)IS NOT FALSE THEN RAISE EXCEPTION 'EIC_COA_FIXTURE generic accounting privilege leaked';END IF;
END $actual$;
RESET ROLE;
DO $ledger$DECLARE c constant uuid:='ae130000-0000-4000-a000-000000000001';f constant uuid:='ae130000-0000-4000-a000-000000000020';n int;BEGIN
 SELECT count(*)INTO n FROM public.contabilita_scritture s WHERE company_id=c AND origine='fattura_ricevuta'AND origine_id=f AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di=s.id);
 IF n<>1 THEN RAISE EXCEPTION 'EIC_COA_FIXTURE active received postings %',n;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.contabilita_scritture s JOIN public.contabilita_righe r ON r.scrittura_id=s.id JOIN public.contabilita_conti a ON a.id=r.conto_id WHERE s.company_id=c AND s.origine='fattura_ricevuta'AND s.origine_id=f AND a.codice='30.06'AND r.dare=100 AND NOT EXISTS(SELECT 1 FROM public.contabilita_scritture t WHERE t.storno_di=s.id))THEN RAISE EXCEPTION 'EIC_COA_FIXTURE selected account absent from native journal';END IF;
 IF EXISTS(SELECT 1 FROM public.fatture_ricevute WHERE company_id=c AND id NOT IN(f,'ae130000-0000-4000-a000-000000000021'::uuid)AND(categoria_ai<>'materiali'OR conto_generale_id IS NOT NULL))THEN RAISE EXCEPTION 'EIC_COA_FIXTURE another invoice changed';END IF;
 IF EXISTS(SELECT 1 FROM public.invoices WHERE company_id=c AND id=f AND(total<>900 OR paid_amount<>0))THEN RAISE EXCEPTION 'EIC_COA_FIXTURE other source-kind changed';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.company_costs cc WHERE cc.id='ae130000-0000-4000-a000-000000000050'AND cc.amount=100 AND(SELECT sum((p->>'importo')::numeric)FROM jsonb_array_elements(cc.ripartizione_categorie)p)=100
 AND EXISTS(SELECT 1 FROM jsonb_array_elements(cc.ripartizione_categorie)p WHERE p->>'categoria'='trasporti'AND(p->>'importo')::numeric=30)
 AND EXISTS(SELECT 1 FROM jsonb_array_elements(cc.ripartizione_categorie)p WHERE p->>'categoria'=cc.category AND(p->>'importo')::numeric=70))THEN RAISE EXCEPTION 'EIC_COA_FIXTURE reporting parts stale or duplicated';END IF;
 IF(SELECT conti_righe FROM public.fatture_ricevute WHERE id='ae130000-0000-4000-a000-000000000021')<>'{"1":"trasporti"}'::jsonb THEN RAISE EXCEPTION 'EIC_COA_FIXTURE per-line override lost';END IF;
END $ledger$;
SET LOCAL session_replication_role=replica;
INSERT INTO public.contabilita_esercizi(company_id,anno,chiuso_il)VALUES('ae130000-0000-4000-a000-000000000001',2026,now())ON CONFLICT(company_id,anno)DO UPDATE SET chiuso_il=excluded.chiuso_il;
SET LOCAL session_replication_role=origin;
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"ae130000-0000-4000-a000-000000000011"}';SET LOCAL request.jwt.claim.sub='ae130000-0000-4000-a000-000000000011';SET LOCAL ROLE authenticated;
DO $closed$DECLARE c constant uuid:='ae130000-0000-4000-a000-000000000001';f constant uuid:='ae130000-0000-4000-a000-000000000020';r jsonb;target uuid;BEGIN
 r:=public.fattura_conto_generale_leggi(c,f);SELECT(x->>'id')::uuid INTO target FROM jsonb_array_elements(r->'conti')x WHERE x->>'codice'='30.02';
 BEGIN PERFORM public.fattura_conto_generale_salva(c,f,target,(r->>'conto_generale_id')::uuid,(r->>'version'));RAISE EXCEPTION 'EIC_COA_FIXTURE closed exercise amended';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 IF(public.fattura_conto_generale_leggi(c,f)->>'conto_generale_id')IS DISTINCT FROM(r->>'conto_generale_id')THEN RAISE EXCEPTION 'EIC_COA_FIXTURE closed-period failure changed header';END IF;
END $closed$;
RESET ROLE;
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"ae130000-0000-4000-a000-000000000012"}';SET LOCAL request.jwt.claim.sub='ae130000-0000-4000-a000-000000000012';SET LOCAL ROLE authenticated;
DO $readonly$DECLARE r jsonb;c constant uuid:='ae130000-0000-4000-a000-000000000001';f constant uuid:='ae130000-0000-4000-a000-000000000020';BEGIN
 r:=public.fattura_conto_generale_leggi(c,f);IF(r->>'modificabile')::boolean IS NOT FALSE THEN RAISE EXCEPTION 'EIC_COA_FIXTURE readonly picker enabled';END IF;
 BEGIN PERFORM public.fattura_conto_generale_salva(c,f,(r->'conti'->0->>'id')::uuid,(r->>'conto_generale_id')::uuid,(r->>'version'));RAISE EXCEPTION 'EIC_COA_FIXTURE readonly changed account';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $readonly$;
RESET ROLE;
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"ae130000-0000-4000-a000-000000000014"}';SET LOCAL request.jwt.claim.sub='ae130000-0000-4000-a000-000000000014';
DO $not_crm_member$BEGIN
 IF private.commercial_member(auth.uid(),'ae130000-0000-4000-a000-000000000001')IS NOT FALSE THEN RAISE EXCEPTION 'EIC_COA_FIXTURE accountant unexpectedly became CRM member';END IF;
 IF private.commercial_actor_scope_allowed(auth.uid(),'ae130000-0000-4000-a000-000000000001',NULL,NULL,NULL,'view')IS NOT FALSE THEN RAISE EXCEPTION 'EIC_COA_FIXTURE accountant unexpectedly passed CRM scope';END IF;
END $not_crm_member$;
SET LOCAL ROLE authenticated;
DO $accountant_readonly$DECLARE c constant uuid:='ae130000-0000-4000-a000-000000000001';f constant uuid:='ae130000-0000-4000-a000-000000000020';r jsonb;BEGIN
 IF NOT public.user_can_read_accountant_company(c)OR public.contabilita_puo_scrivere(c)IS NOT FALSE OR public.has_permission_for_company(auth.uid(),'can_view_costs',c)IS TRUE OR public.get_my_company_id()=c THEN RAISE EXCEPTION 'EIC_COA_FIXTURE readonly accountant precondition';END IF;
 r:=public.fattura_conto_generale_leggi(c,f);
 IF r->'conto_effettivo'->>'id'IS NULL OR(r->>'modificabile')::boolean IS NOT FALSE THEN RAISE EXCEPTION 'EIC_COA_FIXTURE readonly accountant denied or editable';END IF;
 PERFORM public.fattura_conto_generale_leggi(c,'ae130000-0000-4000-a000-000000000021');
 BEGIN PERFORM public.fattura_conto_generale_salva(c,f,(r->'conti'->0->>'id')::uuid,(r->>'conto_generale_id')::uuid,r->>'version');RAISE EXCEPTION 'EIC_COA_FIXTURE readonly accountant wrote';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $accountant_readonly$;
RESET ROLE;
ROLLBACK;
