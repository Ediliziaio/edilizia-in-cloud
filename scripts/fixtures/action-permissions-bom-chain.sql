-- Disposable full-history proof. All identities and materials are synthetic.
-- Only initial identity/domain seed uses replica mode. Every tested command,
-- original trigger/calculator, factory, policy and permission save runs normally.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='45s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('af260000-0000-4000-a000-000000000001','Technical materials laboratory','bom-chain@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES('af260000-0000-4000-a000-000000000010','bom-chain-staff@example.test'),('af260000-0000-4000-a000-000000000011','bom-chain-admin@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 SELECT id,'af260000-0000-4000-a000-000000000001','Synthetic','Material',email,false FROM auth.users WHERE id IN('af260000-0000-4000-a000-000000000010','af260000-0000-4000-a000-000000000011');
INSERT INTO public.user_roles(user_id,role) VALUES('af260000-0000-4000-a000-000000000010','company_staff'),('af260000-0000-4000-a000-000000000011','company_admin');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_orders,can_edit_orders,can_validate_bom,can_view_costs,can_view_order_amounts,can_manage_purchasing)
 VALUES('af260000-0000-4000-a000-000000000010','af260000-0000-4000-a000-000000000001',false,true,true,true,true,true,true,false);
INSERT INTO public.orders(id,company_id,description,order_code,total_amount,vat_rate) VALUES('af260000-0000-4000-a000-000000000030','af260000-0000-4000-a000-000000000001','Synthetic technical material source','BOM-LAB',100,22);
INSERT INTO public.order_work_phases(id,company_id,order_id,name,position,status,percentuale) VALUES('af260000-0000-4000-a000-000000000040','af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000030','Native technical phase',0,'in_corso',0);
INSERT INTO public.order_items(id,order_id,phase_id,name,natura_riga,quantity,unit_price,purchase_price,vat_rate,unita_misura,specifiche)
 VALUES('af260000-0000-4000-a000-000000000050','af260000-0000-4000-a000-000000000030','af260000-0000-4000-a000-000000000040','Native technical material','materiale',1,100,20,22,'kg','Original specifications');
INSERT INTO public.scomposizioni_voce(id,company_id,nome,origine,attiva,parole_chiave) VALUES('af260000-0000-4000-a000-000000000060','af260000-0000-4000-a000-000000000001','Native proposed decomposition','ai',false,ARRAY['sample']);
INSERT INTO public.scomposizioni_voce_componenti(company_id,scomposizione_id,descrizione,quantita_per_unita,prezzo_unitario) VALUES('af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000060','Native technical component',2,42);
SET LOCAL session_replication_role=origin;
UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_validate_bom.%';
SET LOCAL request.headers='{"x-azienda-scheda":"af260000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
CREATE FUNCTION pg_temp.bom_chain_actor(id uuid) RETURNS void LANGUAGE plpgsql AS $actor$
BEGIN
 PERFORM set_config('request.jwt.claim.sub',id::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',id,'role','authenticated')::text,true);
END $actor$;
CREATE FUNCTION pg_temp.bom_chain_diagnostic(stage text,code text,context text) RETURNS text LANGUAGE sql AS $diag$
 WITH frames AS(SELECT DISTINCT m[1] routine FROM regexp_matches(context,'(?:PL/pgSQL|SQL) function ([a-z_][a-z_0-9]*(?:\.[a-z_][a-z_0-9]*)?)','g')m)
 SELECT 'EIC_AUTH_BOM_'||stage||' code='||code||' routines='||coalesce(string_agg(routine,',' ORDER BY routine),'none') FROM frames;
$diag$;
SELECT pg_temp.bom_chain_actor('af260000-0000-4000-a000-000000000010');
SAVEPOINT inherited_materials;
SET LOCAL ROLE authenticated;
DO $inherit$
DECLARE ctx text;
BEGIN
 IF public.authorization_bom_read_context() IS NOT NULL THEN RAISE EXCEPTION 'Inherited material reads built a new snapshot';END IF;
 PERFORM public.materiali_fase_cambia_stato('af260000-0000-4000-a000-000000000040','invia_validazione');
 PERFORM public.materiali_tecnico_aggiorna('af260000-0000-4000-a000-000000000050',1.375,'Inherited native specifications');
 PERFORM public.materiali_fase_cambia_stato('af260000-0000-4000-a000-000000000040','valida');
 PERFORM public.materiali_fase_cambia_stato('af260000-0000-4000-a000-000000000040','rimanda','Native correction note');
EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS ctx=PG_EXCEPTION_CONTEXT;RAISE EXCEPTION '%',pg_temp.bom_chain_diagnostic('inherited',SQLSTATE,ctx);
END $inherit$;
RESET ROLE;
ROLLBACK TO inherited_materials;
UPDATE public.staff_permissions SET can_edit_orders=false,can_validate_bom=false,can_view_costs=false,can_view_order_amounts=false WHERE user_id='af260000-0000-4000-a000-000000000010';
SELECT pg_temp.bom_chain_actor('af260000-0000-4000-a000-000000000011');
SET LOCAL ROLE authenticated;
DO $grant$
DECLARE revision bigint;ctx text;
BEGIN
 SELECT action_permissions_revision INTO revision FROM public.staff_permissions WHERE user_id='af260000-0000-4000-a000-000000000010' AND company_id='af260000-0000-4000-a000-000000000001';
 PERFORM public.authorization_save_user('af260000-0000-4000-a000-000000000001','af260000-0000-4000-a000-000000000010',revision,'{}','{"can_validate_bom.1":{"decision":"allow","scope":"company"},"can_validate_bom.2":{"decision":"allow","scope":"company"},"can_validate_bom.3":{"decision":"allow","scope":"company"},"can_validate_bom.4":{"decision":"allow","scope":"company"},"can_validate_bom.5":{"decision":"allow","scope":"company"}}');
EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS ctx=PG_EXCEPTION_CONTEXT;RAISE EXCEPTION '%',pg_temp.bom_chain_diagnostic('grant',SQLSTATE,ctx);
END $grant$;
RESET ROLE;
SELECT pg_temp.bom_chain_actor('af260000-0000-4000-a000-000000000010');
SET LOCAL ROLE authenticated;
DO $finite$
DECLARE ver timestamptz;result jsonb;ctx text;denied boolean:=false;substage text:='projection';
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.authorization_bom_order_items WHERE id='af260000-0000-4000-a000-000000000050' AND purchase_price IS NULL AND unit_price IS NULL) THEN RAISE EXCEPTION 'Material projection lost source or leaked money';END IF;
 substage:='update';
 SELECT updated_at INTO ver FROM public.authorization_bom_order_items WHERE id='af260000-0000-4000-a000-000000000050';
 PERFORM public.authorization_bom_command('item','af260000-0000-4000-a000-000000000050','aggiorna',ver,'{"quantita":1.375,"specifiche":"Finite correction"}');
 SELECT updated_at INTO ver FROM public.authorization_bom_order_items WHERE id='af260000-0000-4000-a000-000000000050';
 PERFORM public.authorization_bom_command('item','af260000-0000-4000-a000-000000000050','aggiorna',ver,'{"specifiche":"Only specifications"}');
 substage:='submit';
 PERFORM public.authorization_bom_command('phase','af260000-0000-4000-a000-000000000040','invia_validazione',NULL);
 SELECT updated_at INTO ver FROM public.materiali_fasi_validazione WHERE phase_id='af260000-0000-4000-a000-000000000040';
 substage:='validate';
 PERFORM public.authorization_bom_command('phase','af260000-0000-4000-a000-000000000040','valida',ver);
 SELECT updated_at INTO ver FROM public.materiali_fasi_validazione WHERE phase_id='af260000-0000-4000-a000-000000000040';
 substage:='reject';
 BEGIN PERFORM public.authorization_bom_command('phase','af260000-0000-4000-a000-000000000040','rimanda',ver,'{"nota":" "}');EXCEPTION WHEN invalid_parameter_value THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Native rejection note was bypassed';END IF;
 PERFORM public.authorization_bom_command('phase','af260000-0000-4000-a000-000000000040','rimanda',ver,'{"nota":"Technical correction required"}');
 substage:='proposal';
 IF EXISTS(SELECT 1 FROM public.scomposizioni_voce_componenti WHERE scomposizione_id='af260000-0000-4000-a000-000000000060') THEN RAISE EXCEPTION 'New approval reader bypassed the component money mask';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.authorization_bom_decompositions('af260000-0000-4000-a000-000000000001') proposal WHERE proposal->>'id'='af260000-0000-4000-a000-000000000060' AND proposal->'componenti'->0->>'descrizione'='Native technical component' AND(proposal->'componenti'->0->>'prezzo_unitario') IS NULL) THEN RAISE EXCEPTION 'Technical proposal lost components or exposed a native component price';END IF;
 SELECT updated_at INTO ver FROM public.scomposizioni_voce WHERE id='af260000-0000-4000-a000-000000000060';
 substage:='approve';
 PERFORM public.authorization_bom_command('decomposition','af260000-0000-4000-a000-000000000060','approva',ver);
EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS ctx=PG_EXCEPTION_CONTEXT;RAISE EXCEPTION '%',pg_temp.bom_chain_diagnostic('finite_'||substage,SQLSTATE,ctx);
END $finite$;
RESET ROLE;
DO $derived$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.order_items WHERE id='af260000-0000-4000-a000-000000000050' AND quantity=1.375 AND specifiche='Only specifications') THEN RAISE EXCEPTION 'Finite native correction not persisted';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.scomposizioni_voce WHERE id='af260000-0000-4000-a000-000000000060' AND attiva AND approvata_da='af260000-0000-4000-a000-000000000010') THEN RAISE EXCEPTION 'Native approval attribution missing';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.scomposizioni_voce_componenti WHERE scomposizione_id='af260000-0000-4000-a000-000000000060' AND prezzo_unitario=42) THEN RAISE EXCEPTION 'Technical approval rewrote a masked financial price';END IF;
 IF EXISTS(SELECT 1 FROM private.authorization_bom_commands) THEN RAISE EXCEPTION 'Material command proof leaked';END IF;
 IF EXISTS(SELECT 1 FROM public.staff_permissions WHERE user_id='af260000-0000-4000-a000-000000000010' AND(can_edit_orders OR can_validate_bom OR can_view_costs OR can_view_order_amounts)) THEN RAISE EXCEPTION 'Material action changed a broad native flag';END IF;
END $derived$;
SET LOCAL ROLE authenticated;
SELECT public.authorization_bom_command('phase','af260000-0000-4000-a000-000000000040','invia_validazione',(SELECT updated_at FROM public.materiali_fasi_validazione WHERE phase_id='af260000-0000-4000-a000-000000000040'));
RESET ROLE;
UPDATE public.staff_permissions SET can_edit_orders=true,can_validate_bom=true,can_view_costs=true,can_view_order_amounts=true,
 action_permissions='{"version":1,"actions":{"can_validate_bom.2":{"decision":"deny","scope":"company"},"can_validate_bom.3":{"decision":"deny","scope":"company"},"can_validate_bom.4":{"decision":"deny","scope":"company"},"can_validate_bom.5":{"decision":"deny","scope":"company"}}}' WHERE user_id='af260000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $denials$
DECLARE denied boolean:=false;ctx text;affected bigint;substage text:='denials_quantity';
BEGIN
 BEGIN
  UPDATE public.order_items SET quantity=7 WHERE id='af260000-0000-4000-a000-000000000050';
  GET DIAGNOSTICS affected=ROW_COUNT;
  -- RLS may hide the target before its physical trigger executes.
  denied:=affected=0;
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Physical quantity write bypassed material denial';END IF;
 substage:='denials_native_update';
 denied:=false;BEGIN PERFORM public.materiali_tecnico_aggiorna('af260000-0000-4000-a000-000000000050',7,'Denied');EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Native technical API bypassed material denial';END IF;
 substage:='denials_native_validate';
 denied:=false;BEGIN PERFORM public.materiali_fase_cambia_stato('af260000-0000-4000-a000-000000000040','valida');EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Native validation API bypassed denial';END IF;
EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS ctx=PG_EXCEPTION_CONTEXT;RAISE EXCEPTION '%',pg_temp.bom_chain_diagnostic(substage,SQLSTATE,ctx);
END $denials$;
RESET ROLE;
DO $denials_persisted$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.order_items WHERE id='af260000-0000-4000-a000-000000000050'
  AND quantity=1.375 AND specifiche='Only specifications') THEN
  RAISE EXCEPTION 'A denied entrypoint changed persisted material quantity or specifications';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.materiali_fasi_validazione WHERE phase_id='af260000-0000-4000-a000-000000000040' AND stato='da_validare') THEN
  RAISE EXCEPTION 'A denied validation changed the persisted native phase state';END IF;
END $denials_persisted$;
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"can_validate_bom.1":{"decision":"deny","scope":"company"}}}' WHERE user_id='af260000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $workspace_denied$
BEGIN
 IF EXISTS(SELECT 1 FROM public.order_items WHERE id='af260000-0000-4000-a000-000000000050')
 OR EXISTS(SELECT 1 FROM public.authorization_order_items WHERE id='af260000-0000-4000-a000-000000000050')
 OR EXISTS(SELECT 1 FROM public.order_items_senza_prezzi WHERE id='af260000-0000-4000-a000-000000000050')
 OR EXISTS(SELECT 1 FROM public.authorization_bom_order_items WHERE id='af260000-0000-4000-a000-000000000050') THEN RAISE EXCEPTION 'A generic material gateway bypassed workspace denial';END IF;
END $workspace_denied$;
RESET ROLE;
UPDATE public.staff_permissions SET action_permissions=NULL WHERE user_id='af260000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
SELECT public.materiali_fase_cambia_stato('af260000-0000-4000-a000-000000000040','valida');
RESET ROLE;
SELECT pg_temp.bom_chain_actor('af260000-0000-4000-a000-000000000011');
UPDATE public.order_items SET measure_status='rilevato',misure_rilevate='{"quantita":3.75}',misura_forma='pz' WHERE id='af260000-0000-4000-a000-000000000050';
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"can_validate_bom.2":{"decision":"deny","scope":"company"}}}' WHERE user_id='af260000-0000-4000-a000-000000000010';
-- Owner-side proof value: the actor's reader may legitimately mask prices.
SELECT set_config('eic.bom_before_amount',(SELECT round(quantity*unit_price,2)::text FROM public.order_items WHERE id='af260000-0000-4000-a000-000000000050'),true);
SELECT pg_temp.bom_chain_actor('af260000-0000-4000-a000-000000000010');
SET LOCAL ROLE authenticated;
DO $measurement_derivation$
DECLARE result jsonb;ctx text;denied boolean:=false;affected bigint;version timestamptz;substage text:='measurement_version';
BEGIN
 -- Same source as the official client: the BOM reader, not the raw table,
 -- whose native RLS may hide the row from a material-only actor.
 SELECT updated_at INTO version FROM public.authorization_bom_order_items WHERE id='af260000-0000-4000-a000-000000000050';
 IF version IS NULL THEN RAISE EXCEPTION 'Material reader did not expose the confirmed row version';END IF;
 substage:='measurement_confirm';
 result:=public.authorization_bom_confirm_measurements('af260000-0000-4000-a000-000000000030',jsonb_build_array(jsonb_build_object('id','af260000-0000-4000-a000-000000000050','version',version)));
 IF result->>'confermate'<>'1' THEN RAISE EXCEPTION 'Native measurement derivation did not confirm the row';END IF;
 substage:='measurement_denied_write';
 BEGIN
  UPDATE public.order_items SET quantity=7 WHERE id='af260000-0000-4000-a000-000000000050';
  GET DIAGNOSTICS affected=ROW_COUNT;
  -- RLS may hide the target before its physical trigger executes.
  denied:=affected=0;
 EXCEPTION WHEN insufficient_privilege THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Measurement proof escaped the native derivation';END IF;
EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS ctx=PG_EXCEPTION_CONTEXT;RAISE EXCEPTION '%',pg_temp.bom_chain_diagnostic(substage,SQLSTATE,ctx);
END $measurement_derivation$;
RESET ROLE;
DO $measurement_persisted$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.order_items WHERE id='af260000-0000-4000-a000-000000000050' AND quantity=3.75
  AND round(quantity*unit_price,2)=current_setting('eic.bom_before_amount')::numeric) THEN
  RAISE EXCEPTION 'Native measurement derivation, fixed customer amount or a denied physical write changed the row';END IF;
END $measurement_persisted$;
UPDATE public.staff_permissions SET can_view_orders=false,can_edit_orders=false,can_validate_bom=false,can_manage_purchasing=true,
 action_permissions='{"version":1,"actions":{"can_validate_bom.1":{"decision":"deny","scope":"company"}}}' WHERE user_id='af260000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $purchasing_source$
DECLARE ctx text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.acquisti_materiali_da_ordinare('af260000-0000-4000-a000-000000000001') WHERE id='af260000-0000-4000-a000-000000000050') THEN RAISE EXCEPTION 'Workspace denial revoked native authorized purchasing source';END IF;
 IF EXISTS(SELECT 1 FROM public.authorization_bom_order_items WHERE id='af260000-0000-4000-a000-000000000050') THEN RAISE EXCEPTION 'Purchasing-only actor received technical workspace';END IF;
EXCEPTION WHEN OTHERS THEN GET STACKED DIAGNOSTICS ctx=PG_EXCEPTION_CONTEXT;RAISE EXCEPTION '%',pg_temp.bom_chain_diagnostic('purchasing_source',SQLSTATE,ctx);
END $purchasing_source$;
RESET ROLE;
UPDATE public.staff_permissions SET can_manage_purchasing=false WHERE user_id='af260000-0000-4000-a000-000000000010';
SET LOCAL ROLE authenticated;
DO $revoked_source$
BEGIN
 IF EXISTS(SELECT 1 FROM public.acquisti_materiali_da_ordinare('af260000-0000-4000-a000-000000000001') WHERE id='af260000-0000-4000-a000-000000000050') THEN RAISE EXCEPTION 'Revoked purchasing source remained readable';END IF;
END $revoked_source$;
RESET ROLE;
SELECT 'bom_canonical PASS';
ROLLBACK;
