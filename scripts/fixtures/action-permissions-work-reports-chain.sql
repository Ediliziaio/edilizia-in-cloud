-- Disposable full-history proof. All identities and records are synthetic.
-- Identity/domain setup alone uses replica mode. Every tested writer, native
-- callback, source, permission save, Storage policy and RLS guard runs normally.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='45s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af220000-0000-4000-a000-000000000001','Work report chain laboratory','work-report-chain@example.test','active','comped','native');
INSERT INTO auth.users(id,email)
 SELECT ('af220000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid,'work-report-chain-'||n||'@example.test' FROM generate_series(10,12)n;
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 SELECT id,'af220000-0000-4000-a000-000000000001','Synthetic','Actor',email,false FROM auth.users WHERE id::text LIKE 'af220000-0000-4000-a000-%';
INSERT INTO public.user_roles(user_id,role) VALUES('af220000-0000-4000-a000-000000000010','company_admin'),('af220000-0000-4000-a000-000000000011','employee'),('af220000-0000-4000-a000-000000000012','company_staff'),('af220000-0000-4000-a000-000000000012','employee');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_orders,can_edit_orders,can_view_costs,can_view_order_amounts,can_view_margins,can_manage_purchasing)
 VALUES('af220000-0000-4000-a000-000000000011','af220000-0000-4000-a000-000000000001',false,true,false,false,false,false,false,false),('af220000-0000-4000-a000-000000000012','af220000-0000-4000-a000-000000000001',false,true,true,false,false,false,false,false);
INSERT INTO public.orders(id,company_id,description,total_amount)
 VALUES('af220000-0000-4000-a000-000000000030','af220000-0000-4000-a000-000000000001','Work report plain source',100);
INSERT INTO public.order_work_phases(id,company_id,order_id,name,position,status,percentuale)
 VALUES('af220000-0000-4000-a000-000000000040','af220000-0000-4000-a000-000000000001','af220000-0000-4000-a000-000000000030','Report phase',0,'in_corso',0),('af220000-0000-4000-a000-000000000041','af220000-0000-4000-a000-000000000001','af220000-0000-4000-a000-000000000030','Unrelated phase',1,'in_corso',0);
INSERT INTO public.employees(id,company_id,user_id,first_name,last_name,is_active)
 VALUES('af220000-0000-4000-a000-000000000060','af220000-0000-4000-a000-000000000001','af220000-0000-4000-a000-000000000011','Synthetic','Worker',true),('af220000-0000-4000-a000-000000000061','af220000-0000-4000-a000-000000000001','af220000-0000-4000-a000-000000000012','Synthetic','Office',true);
INSERT INTO public.order_employees(order_id,employee_id,phase_id)
 VALUES('af220000-0000-4000-a000-000000000030','af220000-0000-4000-a000-000000000060','af220000-0000-4000-a000-000000000040'),('af220000-0000-4000-a000-000000000030','af220000-0000-4000-a000-000000000061','af220000-0000-4000-a000-000000000040');
INSERT INTO public.order_campo_assignments(company_id,order_id,user_id,role_type,da_lavori)
 VALUES('af220000-0000-4000-a000-000000000001','af220000-0000-4000-a000-000000000030','af220000-0000-4000-a000-000000000011','employee',true),('af220000-0000-4000-a000-000000000001','af220000-0000-4000-a000-000000000030','af220000-0000-4000-a000-000000000012','employee',true);
INSERT INTO public.company_fasi_settings(company_id,chi_spunta) VALUES('af220000-0000-4000-a000-000000000001','tutti');
INSERT INTO public.giornale_lavori(id,company_id,order_id,data_lavori,lavorazioni_eseguite,created_by) VALUES('af220000-0000-4000-a000-000000000080','af220000-0000-4000-a000-000000000001','af220000-0000-4000-a000-000000000030',current_date,'Synthetic diary page','af220000-0000-4000-a000-000000000010');
SET LOCAL session_replication_role=origin;
UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_giornale_lavori.%' OR action_id='trasversale.5.4';
CREATE FUNCTION pg_temp.work_report_chain_actor(id uuid) RETURNS void LANGUAGE plpgsql AS $actor$
BEGIN
 PERFORM set_config('request.jwt.claim.sub',id::text,true);
 PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',id,'role','authenticated')::text,true);
END $actor$;
CREATE FUNCTION pg_temp.work_report_chain_diagnostic(stage text,code text,context text) RETURNS text LANGUAGE sql AS $diag$
 WITH frames AS(SELECT DISTINCT m[1] routine FROM regexp_matches(context,'(?:PL/pgSQL|SQL) function ([a-z_][a-z_0-9]*(?:\.[a-z_][a-z_0-9]*)?)','g')m)
 SELECT 'EIC_AUTH_WORK_REPORT_'||stage||' code='||code||' routines='||coalesce(string_agg(routine,',' ORDER BY routine),'none') FROM frames;
$diag$;
SET LOCAL request.headers='{"x-azienda-scheda":"af220000-0000-4000-a000-000000000001"}';
SELECT pg_temp.work_report_chain_actor('af220000-0000-4000-a000-000000000010');
SET LOCAL ROLE authenticated;
DO $grant$
DECLARE revision bigint;ctx text;
BEGIN
 SELECT action_permissions_revision INTO revision FROM public.staff_permissions WHERE user_id='af220000-0000-4000-a000-000000000011' AND company_id='af220000-0000-4000-a000-000000000001';
 PERFORM public.authorization_save_user('af220000-0000-4000-a000-000000000001','af220000-0000-4000-a000-000000000011',revision,'{}',
 '{"can_view_giornale_lavori.1":{"decision":"deny","scope":"company"},"can_view_giornale_lavori.2":{"decision":"allow","scope":"own"},"can_view_giornale_lavori.3":{"decision":"deny","scope":"own"},"can_view_giornale_lavori.4":{"decision":"allow","scope":"own"}}');
 SELECT action_permissions_revision INTO revision FROM public.staff_permissions WHERE user_id='af220000-0000-4000-a000-000000000012' AND company_id='af220000-0000-4000-a000-000000000001';
 PERFORM public.authorization_save_user('af220000-0000-4000-a000-000000000001','af220000-0000-4000-a000-000000000012',revision,'{}',
 '{"can_view_giornale_lavori.1":{"decision":"deny","scope":"company"},"can_view_giornale_lavori.5":{"decision":"allow","scope":"company"},"can_view_giornale_lavori.6":{"decision":"allow","scope":"company"},"can_view_giornale_lavori.7":{"decision":"allow","scope":"company"},"can_view_giornale_lavori.8":{"decision":"allow","scope":"company"},"can_view_giornale_lavori.9":{"decision":"allow","scope":"company"},"trasversale.5.4":{"decision":"deny","scope":"assigned"}}');
EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS ctx=PG_EXCEPTION_CONTEXT;RAISE EXCEPTION '%',pg_temp.work_report_chain_diagnostic('grant',SQLSTATE,ctx);
END $grant$;
RESET ROLE;
SELECT pg_temp.work_report_chain_actor('af220000-0000-4000-a000-000000000011');
SET LOCAL ROLE authenticated;
DO $own_lifecycle$
DECLARE ctx text;receipt uuid;
BEGIN
 INSERT INTO public.campo_rapportini_visibili(id,company_id,order_id,user_id,role_type,data_lavoro,stato,descrizione_lavori,ore_lavorate,invio_operazione_id,fasi_lavorate)
 VALUES('af220000-0000-4000-a000-000000000070','af220000-0000-4000-a000-000000000001','af220000-0000-4000-a000-000000000030','af220000-0000-4000-a000-000000000011','employee',current_date,'bozza','Synthetic native report',1,'af220000-0000-4000-a000-000000000071','[{"phase_id":"af220000-0000-4000-a000-000000000040","percentuale":100}]') RETURNING id INTO receipt;
 IF receipt IS DISTINCT FROM 'af220000-0000-4000-a000-000000000070'::uuid THEN RAISE EXCEPTION 'Missing own native receipt';END IF;
 BEGIN
  UPDATE public.campo_rapportini_visibili SET descrizione_lavori='Not authorized' WHERE id='af220000-0000-4000-a000-000000000070';
  RAISE EXCEPTION 'Own draft edit denial bypassed';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 UPDATE public.campo_rapportini_visibili SET stato='inviato' WHERE id='af220000-0000-4000-a000-000000000070';
 IF NOT EXISTS(SELECT 1 FROM public.campo_rapportini_visibili WHERE id='af220000-0000-4000-a000-000000000070' AND stato='inviato') THEN RAISE EXCEPTION 'State-only send failed';END IF;
EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS ctx=PG_EXCEPTION_CONTEXT;RAISE EXCEPTION '%',pg_temp.work_report_chain_diagnostic('own_lifecycle',SQLSTATE,ctx);
END $own_lifecycle$;
RESET ROLE;
SELECT pg_temp.work_report_chain_actor('af220000-0000-4000-a000-000000000012');
SET LOCAL ROLE authenticated;
DO $reject$
DECLARE revision timestamptz;ctx text;
BEGIN
 SELECT updated_at INTO revision FROM public.campo_rapportini_visibili WHERE id='af220000-0000-4000-a000-000000000070';
 BEGIN PERFORM public.authorization_work_report_office('af220000-0000-4000-a000-000000000070','reject',revision,'{}',' ');RAISE EXCEPTION 'Missing required rejection reason accepted';EXCEPTION WHEN invalid_parameter_value THEN NULL;END;
 PERFORM public.authorization_work_report_office('af220000-0000-4000-a000-000000000070','reject',revision,'{}','Synthetic rejection');
 IF NOT EXISTS(SELECT 1 FROM public.campo_rapportini_visibili WHERE id='af220000-0000-4000-a000-000000000070' AND stato='rifiutato' AND motivo_rifiuto='Synthetic rejection') THEN RAISE EXCEPTION 'Native rejection missing';END IF;
EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS ctx=PG_EXCEPTION_CONTEXT;RAISE EXCEPTION '%',pg_temp.work_report_chain_diagnostic('rejection',SQLSTATE,ctx);
END $reject$;
RESET ROLE;
SELECT pg_temp.work_report_chain_actor('af220000-0000-4000-a000-000000000011');
SET LOCAL ROLE authenticated;
UPDATE public.campo_rapportini_visibili SET stato='inviato',motivo_rifiuto=NULL WHERE id='af220000-0000-4000-a000-000000000070';
RESET ROLE;
-- Observe private proof only; this does not replace a business callback.
CREATE TEMP TABLE work_report_observed AS SELECT * FROM private.authorization_work_report_commands WITH NO DATA;
CREATE FUNCTION pg_temp.work_report_chain_observer() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $observer$
BEGIN INSERT INTO pg_temp.work_report_observed SELECT * FROM private.authorization_work_report_commands WHERE report=NEW.id;RETURN NEW;END $observer$;
CREATE TRIGGER a_work_report_chain_observer BEFORE UPDATE ON public.campo_rapportini FOR EACH ROW EXECUTE FUNCTION pg_temp.work_report_chain_observer();
CREATE FUNCTION pg_temp.work_report_chain_escape() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $escape$
BEGIN UPDATE public.order_work_phases SET status='completata',percentuale=100 WHERE id='af220000-0000-4000-a000-000000000041';RETURN NEW;END $escape$;
CREATE TRIGGER zz_work_report_chain_escape AFTER UPDATE ON public.campo_rapportini FOR EACH ROW EXECUTE FUNCTION pg_temp.work_report_chain_escape();
SELECT pg_temp.work_report_chain_actor('af220000-0000-4000-a000-000000000012');
SET LOCAL ROLE authenticated;
DO $bounded_failure$
DECLARE revision timestamptz;ctx text;
BEGIN
 IF public.has_permission_for_company(auth.uid(),'can_edit_orders','af220000-0000-4000-a000-000000000001') THEN RAISE EXCEPTION 'Synthetic coarse edit was promoted';END IF;
 SELECT updated_at INTO revision FROM public.campo_rapportini_visibili WHERE id='af220000-0000-4000-a000-000000000070';
 BEGIN
  PERFORM public.authorization_work_report_office('af220000-0000-4000-a000-000000000070','approve',revision);
  RAISE EXCEPTION 'Report intent escaped to another phase';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS ctx=PG_EXCEPTION_CONTEXT;RAISE EXCEPTION '%',pg_temp.work_report_chain_diagnostic('bounded_failure',SQLSTATE,ctx);
END $bounded_failure$;
RESET ROLE;
DO $rollback_check$
BEGIN
 IF EXISTS(SELECT 1 FROM private.authorization_work_report_commands) OR EXISTS(SELECT 1 FROM pg_temp.work_report_observed)
 OR EXISTS(SELECT 1 FROM public.campo_rapportini WHERE id='af220000-0000-4000-a000-000000000070' AND approvato)
 OR EXISTS(SELECT 1 FROM public.order_work_phases WHERE id IN('af220000-0000-4000-a000-000000000040','af220000-0000-4000-a000-000000000041') AND percentuale<>0) THEN RAISE EXCEPTION 'Incomplete report rollback';END IF;
END $rollback_check$;
DROP TRIGGER zz_work_report_chain_escape ON public.campo_rapportini;
SET LOCAL ROLE authenticated;
DO $native_approval$
DECLARE revision timestamptz;ctx text;
BEGIN
 SELECT updated_at INTO revision FROM public.campo_rapportini_visibili WHERE id='af220000-0000-4000-a000-000000000070';
 PERFORM public.authorization_work_report_office('af220000-0000-4000-a000-000000000070','approve',revision);
 BEGIN PERFORM public.authorization_field_state_command('phase','af220000-0000-4000-a000-000000000040',false);RAISE EXCEPTION 'Office report intent changed direct Campo permission';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS ctx=PG_EXCEPTION_CONTEXT;RAISE EXCEPTION '%',pg_temp.work_report_chain_diagnostic('native_approval',SQLSTATE,ctx);
END $native_approval$;
RESET ROLE;
DO $native_effects$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.campo_rapportini WHERE id='af220000-0000-4000-a000-000000000070' AND approvato AND approvato_da='af220000-0000-4000-a000-000000000012')
 OR NOT EXISTS(SELECT 1 FROM public.order_work_phases WHERE id='af220000-0000-4000-a000-000000000040' AND percentuale=100)
 OR EXISTS(SELECT 1 FROM public.order_work_phases WHERE id='af220000-0000-4000-a000-000000000041' AND percentuale<>0)
 OR EXISTS(SELECT 1 FROM private.authorization_work_report_commands) THEN RAISE EXCEPTION 'Native report approval effect/frame mismatch';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_temp.work_report_observed WHERE actor='af220000-0000-4000-a000-000000000012' AND company='af220000-0000-4000-a000-000000000001' AND report='af220000-0000-4000-a000-000000000070' AND order_id='af220000-0000-4000-a000-000000000030'
  AND report_version IS NOT NULL AND action='can_view_giornale_lavori.6' AND phase_ids=ARRAY['af220000-0000-4000-a000-000000000040']::uuid[]) THEN RAISE EXCEPTION 'Report proof binding mismatch';END IF;
END $native_effects$;
SET LOCAL ROLE authenticated;
DO $correction_annul$
DECLARE revision timestamptz;ctx text;
BEGIN
 SELECT updated_at INTO revision FROM public.campo_rapportini_visibili WHERE id='af220000-0000-4000-a000-000000000070';
 PERFORM public.authorization_work_report_office('af220000-0000-4000-a000-000000000070','correct',revision,'{"note":"Corrected by native office command"}','Synthetic reason');
 SELECT updated_at INTO revision FROM public.campo_rapportini_visibili WHERE id='af220000-0000-4000-a000-000000000070';
 PERFORM public.authorization_work_report_office('af220000-0000-4000-a000-000000000070','annul',revision,'{}','Synthetic cancellation');
EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS ctx=PG_EXCEPTION_CONTEXT;RAISE EXCEPTION '%',pg_temp.work_report_chain_diagnostic('correction_annul',SQLSTATE,ctx);
END $correction_annul$;
RESET ROLE;
DO $cancellation_effects$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.campo_rapportini WHERE id='af220000-0000-4000-a000-000000000070' AND NOT approvato AND annullato_at IS NOT NULL AND annullato_da='af220000-0000-4000-a000-000000000012')
 OR EXISTS(SELECT 1 FROM private.authorization_work_report_commands) THEN RAISE EXCEPTION 'Native cancellation effect or frame cleanup mismatch';END IF;
END $cancellation_effects$;
-- Standalone journal consultation needs no general Orders module grant.
SELECT pg_temp.work_report_chain_actor('af220000-0000-4000-a000-000000000010');
SET LOCAL ROLE authenticated;
DO $standalone_grant$
DECLARE revision bigint;
BEGIN
 SELECT action_permissions_revision INTO revision FROM public.staff_permissions WHERE user_id='af220000-0000-4000-a000-000000000012' AND company_id='af220000-0000-4000-a000-000000000001';
 PERFORM public.authorization_save_user('af220000-0000-4000-a000-000000000001','af220000-0000-4000-a000-000000000012',revision,'{"can_view_orders":false}','{"can_view_giornale_lavori.1":{"decision":"allow","scope":"company"}}');
END $standalone_grant$;
RESET ROLE;
SELECT pg_temp.work_report_chain_actor('af220000-0000-4000-a000-000000000012');
SET LOCAL ROLE authenticated;
DO $standalone_read$
DECLARE ctx text;
BEGIN
 IF public.has_permission_for_company(auth.uid(),'can_view_orders','af220000-0000-4000-a000-000000000001') OR NOT EXISTS(SELECT 1 FROM public.giornale_lavori WHERE id='af220000-0000-4000-a000-000000000080')
 THEN RAISE EXCEPTION 'Standalone journal grant requires unintended Orders consultation';END IF;
EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS ctx=PG_EXCEPTION_CONTEXT;RAISE EXCEPTION '%',pg_temp.work_report_chain_diagnostic('standalone_journal',SQLSTATE,ctx);
END $standalone_read$;
RESET ROLE;
SELECT pg_temp.work_report_chain_actor('af220000-0000-4000-a000-000000000010');
SET LOCAL ROLE authenticated;
DO $restore_journal_denial$
DECLARE revision bigint;
BEGIN
 SELECT action_permissions_revision INTO revision FROM public.staff_permissions WHERE user_id='af220000-0000-4000-a000-000000000012' AND company_id='af220000-0000-4000-a000-000000000001';
 PERFORM public.authorization_save_user('af220000-0000-4000-a000-000000000001','af220000-0000-4000-a000-000000000012',revision,'{"can_view_orders":true}','{"can_view_giornale_lavori.1":{"decision":"deny","scope":"company"}}');
END $restore_journal_denial$;
RESET ROLE;
SELECT pg_temp.work_report_chain_actor('af220000-0000-4000-a000-000000000012');
SET LOCAL ROLE authenticated;
DO $journal_denial$
BEGIN IF EXISTS(SELECT 1 FROM public.giornale_lavori WHERE id='af220000-0000-4000-a000-000000000080') THEN RAISE EXCEPTION 'Journal raw consultation denial bypassed';END IF;END $journal_denial$;
RESET ROLE;
-- The current verified WhatsApp actor is supplied only by the service caller.
SET LOCAL request.jwt.claim.sub='';
SET LOCAL request.jwt.claim.role='service_role';
SET LOCAL request.jwt.claims='{"role":"service_role"}';
SET LOCAL ROLE service_role;
DO $whatsapp$
DECLARE receipt jsonb;ctx text;
BEGIN
 receipt:=public.authorization_work_report_whatsapp_save('af220000-0000-4000-a000-000000000001','af220000-0000-4000-a000-000000000011','af220000-0000-4000-a000-000000000030',NULL,NULL,
 jsonb_build_object('data_lavoro',current_date-1,'role_type','employee','stato','inviato','ore_lavorate',2,'descrizione_lavori','Synthetic native WhatsApp report',
  -- Campi propri dell'azienda (main, 10/12/2026): la strada WhatsApp li deve salvare.
  'campi_extra',jsonb_build_array(jsonb_build_object('chiave','mq_oggi','etichetta','Metri quadri','tipo','numero','valore',12,'stampa',true))));
 IF nullif(receipt->>'id','') IS NULL THEN RAISE EXCEPTION 'WhatsApp receipt absent';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.campo_rapportini r WHERE r.id=(receipt->>'id')::uuid AND r.campi_extra->0->>'chiave'='mq_oggi') THEN
  RAISE EXCEPTION 'WhatsApp company fields not saved';END IF;
 IF public.authorization_work_diary_service_check('af220000-0000-4000-a000-000000000001','af220000-0000-4000-a000-000000000012') THEN RAISE EXCEPTION 'Journal denial bypassed by export service';END IF;
EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS ctx=PG_EXCEPTION_CONTEXT;RAISE EXCEPTION '%',pg_temp.work_report_chain_diagnostic('whatsapp',SQLSTATE,ctx);
END $whatsapp$;
RESET ROLE;
SELECT pg_temp.work_report_chain_actor('af220000-0000-4000-a000-000000000010');
SET LOCAL ROLE authenticated;
DO $revoke_send$
DECLARE revision bigint;
BEGIN
 SELECT action_permissions_revision INTO revision FROM public.staff_permissions WHERE user_id='af220000-0000-4000-a000-000000000011' AND company_id='af220000-0000-4000-a000-000000000001';
 PERFORM public.authorization_save_user('af220000-0000-4000-a000-000000000001','af220000-0000-4000-a000-000000000011',revision,'{}','{"can_view_giornale_lavori.4":{"decision":"deny","scope":"own"}}');
END $revoke_send$;
RESET ROLE;
SET LOCAL request.jwt.claim.sub='';
SET LOCAL request.jwt.claim.role='service_role';
SET LOCAL request.jwt.claims='{"role":"service_role"}';
SET LOCAL ROLE service_role;
DO $whatsapp_revoke$
DECLARE ctx text;
BEGIN
 BEGIN
  PERFORM public.authorization_work_report_whatsapp_save('af220000-0000-4000-a000-000000000001','af220000-0000-4000-a000-000000000011','af220000-0000-4000-a000-000000000030',NULL,NULL,jsonb_build_object('data_lavoro',current_date-1,'role_type','employee','stato','inviato','ore_lavorate',2,'descrizione_lavori','Denied report'));
  RAISE EXCEPTION 'WhatsApp send revocation bypassed';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS ctx=PG_EXCEPTION_CONTEXT;RAISE EXCEPTION '%',pg_temp.work_report_chain_diagnostic('whatsapp_revoke',SQLSTATE,ctx);
END $whatsapp_revoke$;
RESET ROLE;
DO $final_contract$
BEGIN
 IF(SELECT count(*) FROM public.campo_rapportini WHERE company_id='af220000-0000-4000-a000-000000000001' AND source='whatsapp')<>1
 OR EXISTS(SELECT 1 FROM private.authorization_work_report_commands)
 OR has_table_privilege('authenticated','private.authorization_work_report_commands','INSERT')
 OR has_function_privilege('authenticated','public.authorization_work_report_whatsapp_save(uuid,uuid,uuid,uuid,timestamptz,jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'Report service boundary/count/cleanup mismatch';END IF;
END $final_contract$;
SELECT 'work_reports_canonical PASS';
ROLLBACK;
