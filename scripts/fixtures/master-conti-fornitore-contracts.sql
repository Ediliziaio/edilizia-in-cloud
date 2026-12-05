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
-- First classifications use the repaired canonical aliases; old posted rows stay legacy.
SET LOCAL session_replication_role=replica;
UPDATE public.fatture_ricevute SET categoria_ai='manutenzioni' WHERE id IN('ae130000-0000-4000-a000-000000000022','ae130000-0000-4000-a000-000000000023');
INSERT INTO public.suppliers(id,company_id,name)VALUES('ae130000-0000-4000-a000-000000000070','ae130000-0000-4000-a000-000000000001','Synthetic recurring supplier');
UPDATE public.fatture_ricevute SET fornitore_id='ae130000-0000-4000-a000-000000000070'WHERE id IN('ae130000-0000-4000-a000-000000000020','ae130000-0000-4000-a000-000000000022','ae130000-0000-4000-a000-000000000023');
SET LOCAL session_replication_role=origin;
DO $legacy$DECLARE c constant uuid:='ae130000-0000-4000-a000-000000000001';k jsonb;BEGIN
 k:=public.contabilita_conti_per_ruolo(c);
 PERFORM public.contabilita_inserisci_scrittura(c,'2026-01-03','Legacy maintenance','Historical rule','SYN-COA-23','2026-01-03',jsonb_build_array(
  jsonb_build_object('conto_id',k->>'30.04','dare',100,'avere',0),jsonb_build_object('conto_id',k->>'05.10','dare',22,'avere',0),jsonb_build_object('conto_id',k->>'13.04','dare',0,'avere',122)),
 'fattura_ricevuta','ae130000-0000-4000-a000-000000000023',NULL);
END $legacy$;
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"ae130000-0000-4000-a000-000000000010"}';
SET LOCAL request.jwt.claim.sub='ae130000-0000-4000-a000-000000000010';SET LOCAL ROLE authenticated;
DO $first$DECLARE c constant uuid:='ae130000-0000-4000-a000-000000000001';r jsonb;BEGIN
 r:=public.fattura_conto_generale_leggi(c,'ae130000-0000-4000-a000-000000000022');
 IF r->'conto_effettivo'->>'codice'<>'30.03'THEN RAISE EXCEPTION 'EIC_COA_FIXTURE new maintenance rule not repaired';END IF;
 r:=public.contabilita_genera_da_documenti(c,2026,'ae130000-0000-4000-a000-000000000022');
 IF coalesce(jsonb_array_length(r->'errori'),0)>0 THEN RAISE EXCEPTION 'EIC_COA_FIXTURE first posting failed';END IF;
 r:=public.contabilita_genera_da_documenti(c,2026,'ae130000-0000-4000-a000-000000000023');
 IF coalesce((r->>'stornate')::integer,0)<>0 OR coalesce(jsonb_array_length(r->'errori'),0)>0 THEN RAISE EXCEPTION 'EIC_COA_FIXTURE old maintenance posting reclassified';END IF;
END $first$;
RESET ROLE;
DO $classifications$DECLARE c constant uuid:='ae130000-0000-4000-a000-000000000001';BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.contabilita_scritture s JOIN public.contabilita_righe r ON r.scrittura_id=s.id JOIN public.contabilita_conti a ON a.id=r.conto_id WHERE s.company_id=c AND s.origine_id='ae130000-0000-4000-a000-000000000022'AND a.codice='30.03'AND r.dare=100)THEN RAISE EXCEPTION 'EIC_COA_FIXTURE new actual journal wrong';END IF;
 IF(SELECT count(*)FROM public.contabilita_scritture WHERE company_id=c AND origine_id='ae130000-0000-4000-a000-000000000023')<>1 THEN RAISE EXCEPTION 'EIC_COA_FIXTURE legacy journal changed';END IF;
END $classifications$;
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"ae130000-0000-4000-a000-000000000011"}';
SET LOCAL request.jwt.claim.sub='ae130000-0000-4000-a000-000000000011';SET LOCAL ROLE authenticated;
DO $supplier$DECLARE c constant uuid:='ae130000-0000-4000-a000-000000000001';f constant uuid:='ae130000-0000-4000-a000-000000000020';a jsonb;r jsonb;target uuid;BEGIN
 r:=public.fattura_conto_generale_leggi(c,f);SELECT(x->>'id')::uuid INTO target FROM jsonb_array_elements(r->'conti')x WHERE x->>'codice'='30.03';
 a:=public.fattura_conto_fornitore_anteprima(c,f,target,false);
 BEGIN PERFORM public.fattura_conto_fornitore_salva(c,f,target,'future','stale');RAISE EXCEPTION 'EIC_COA_FIXTURE stale supplier token accepted';EXCEPTION WHEN SQLSTATE 'PT409'THEN NULL;END;
 r:=public.fattura_conto_fornitore_salva(c,f,target,'future',a->>'token');
 IF(r->>'regola_aggiornata')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'EIC_COA_FIXTURE supplier default absent';END IF;
 BEGIN PERFORM public.fattura_conto_fornitore_salva(c,f,target,'future',a->>'token');RAISE EXCEPTION 'EIC_COA_FIXTURE duplicate request accepted';EXCEPTION WHEN SQLSTATE 'PT409'THEN NULL;END;
 BEGIN PERFORM public.fattura_conto_fornitore_salva(c,f,target,'bad','bad');RAISE EXCEPTION 'EIC_COA_FIXTURE bad scope accepted';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 BEGIN INSERT INTO public.fornitori_conti_generali(company_id,fornitore_id,conto_id)VALUES(c,'ae130000-0000-4000-a000-000000000070',target);RAISE EXCEPTION 'EIC_COA_FIXTURE raw supplier override allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF public.contabilita_puo_scrivere(c)IS NOT FALSE THEN RAISE EXCEPTION 'EIC_COA_FIXTURE generic privilege leaked';END IF;
END $supplier$;
RESET ROLE;
DO $future_only$BEGIN
 IF EXISTS(SELECT 1 FROM public.fatture_ricevute WHERE id IN('ae130000-0000-4000-a000-000000000022','ae130000-0000-4000-a000-000000000023')AND conto_generale_id IS NOT NULL)THEN RAISE EXCEPTION 'EIC_COA_FIXTURE future rule rewrote history';END IF;
END $future_only$;
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"ae130000-0000-4000-a000-000000000010"}';
SET LOCAL request.jwt.claim.sub='ae130000-0000-4000-a000-000000000010';SET LOCAL ROLE authenticated;
INSERT INTO public.fatture_ricevute(id,company_id,fornitore_id,numero_fattura,data_fattura,cedente_ragione_sociale,cedente_piva,imponibile_totale,iva_totale,totale_documento,stato,tipo_documento,righe,conti_righe)
VALUES('ae130000-0000-4000-a000-000000000024','ae130000-0000-4000-a000-000000000001','ae130000-0000-4000-a000-000000000070','SYN-FUTURE','2026-02-01','Synthetic recurring supplier','11111111111',100,22,122,'non_letta','TD01','[]','{}');
DO $inherited$BEGIN
 IF(public.fattura_conto_generale_leggi('ae130000-0000-4000-a000-000000000001','ae130000-0000-4000-a000-000000000024')->'conto_effettivo'->>'codice')<>'30.03'THEN RAISE EXCEPTION 'EIC_COA_FIXTURE future invoice did not inherit exact COA';END IF;
END $inherited$;
-- Turning accounting off preserves existing account choices but stops new inherited FKs.
UPDATE public.companies SET contabilita_generale_attiva=false WHERE id='ae130000-0000-4000-a000-000000000001';
INSERT INTO public.fatture_ricevute(id,company_id,fornitore_id,numero_fattura,data_fattura,cedente_ragione_sociale,cedente_piva,imponibile_totale,iva_totale,totale_documento,stato,tipo_documento,righe,conti_righe)
VALUES('ae130000-0000-4000-a000-000000000025','ae130000-0000-4000-a000-000000000001','ae130000-0000-4000-a000-000000000070','SYN-OFF','2026-02-02','Synthetic recurring supplier','11111111111',100,22,122,'non_letta','TD01','[]','{}');
DO $disabled$BEGIN
 IF(public.fattura_conto_generale_leggi('ae130000-0000-4000-a000-000000000001','ae130000-0000-4000-a000-000000000025')->>'conto_generale_id')IS NOT NULL THEN RAISE EXCEPTION 'EIC_COA_FIXTURE disabled accounting inherited FK';END IF;
 IF(public.fattura_conto_generale_leggi('ae130000-0000-4000-a000-000000000001','ae130000-0000-4000-a000-000000000024')->'conto_effettivo'->>'codice')<>'30.03'THEN RAISE EXCEPTION 'EIC_COA_FIXTURE disabled accounting lost historical FK';END IF;
END $disabled$;
UPDATE public.companies SET contabilita_generale_attiva=true WHERE id='ae130000-0000-4000-a000-000000000001';
RESET ROLE;
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"ae130000-0000-4000-a000-000000000011"}';
SET LOCAL request.jwt.claim.sub='ae130000-0000-4000-a000-000000000011';SET LOCAL ROLE authenticated;
DO $historical$DECLARE c constant uuid:='ae130000-0000-4000-a000-000000000001';f constant uuid:='ae130000-0000-4000-a000-000000000020';target uuid;a jsonb;r jsonb;BEGIN
 r:=public.fattura_conto_generale_leggi(c,f);SELECT(x->>'id')::uuid INTO target FROM jsonb_array_elements(r->'conti')x WHERE x->>'codice'='30.06';
 a:=public.fattura_conto_fornitore_anteprima(c,f,target,true);
 IF jsonb_array_length(a->'righe')<>5 THEN RAISE EXCEPTION 'EIC_COA_FIXTURE incomplete history preview %',jsonb_array_length(a->'righe');END IF;
 r:=public.fattura_conto_fornitore_salva(c,f,target,'storico',a->>'token');
 a:=public.documenti_conti_elenco(c,ARRAY[f],ARRAY[]::uuid[],ARRAY[]::uuid[]);
 IF a->0->'conto'->>'codice'<>'30.06'THEN RAISE EXCEPTION 'EIC_COA_FIXTURE list account disagrees with command';END IF;
END $historical$;
RESET ROLE;
SET LOCAL request.jwt.claims='{"role":"authenticated","sub":"ae130000-0000-4000-a000-000000000012"}';
SET LOCAL request.jwt.claim.sub='ae130000-0000-4000-a000-000000000012';SET LOCAL ROLE authenticated;
DO $readonly_supplier$BEGIN
 BEGIN PERFORM public.fattura_conto_fornitore_anteprima('ae130000-0000-4000-a000-000000000001','ae130000-0000-4000-a000-000000000020','ae130000-0000-4000-a000-000000000099',false);RAISE EXCEPTION 'EIC_COA_FIXTURE readonly supplier change allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $readonly_supplier$;
RESET ROLE;
ROLLBACK;
