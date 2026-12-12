-- Orders: preserve native business validation and inherited company rights.
-- This resource stays unready until all readers and writers are integrated.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_order_operations(_operation text,_before jsonb,_after jsonb)
RETURNS text[] LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE changed text[];needed text[]:='{}';
BEGIN
 IF _operation='INSERT' THEN RETURN ARRAY['can_view_orders.2'];END IF;
 IF _operation='DELETE' THEN RETURN ARRAY['can_delete_orders.1'];END IF;
 IF _operation<>'UPDATE' THEN RAISE EXCEPTION 'Operazione commessa non valida.' USING ERRCODE='22023';END IF;
 SELECT coalesce(array_agg(k ORDER BY k),'{}') INTO changed FROM (
  SELECT key AS k FROM jsonb_object_keys(coalesce(_before,'{}')||coalesce(_after,'{}')) key
  WHERE _before->key IS DISTINCT FROM _after->key
 ) d;
 IF changed && ARRAY['deleted_at','deleted_by'] THEN needed:=needed||ARRAY['can_delete_orders.1'];END IF;
 IF changed && ARRAY['assigned_to','capomastro_user_id'] THEN needed:=needed||ARRAY['can_view_orders.6'];END IF;
 IF changed && ARRAY['customer_id','client_name','client_email','client_phone','client_company','client_address'] THEN
  needed:=needed||ARRAY['can_view_orders.5'];END IF;
 -- Payment facts are governed by the native financial permissions. Native
 -- rate/payment callbacks must not require permission to edit the job header.
 IF EXISTS(SELECT 1 FROM unnest(changed) k WHERE k<>ALL(ARRAY[
  'updated_at','version','percentuale_avanzamento','work_geocoded_at',
  'distanza_sede_km','distanza_sede_minuti','distanza_sede_il',
  'deposit_amount','deposit_paid','deposit_paid_date','deposit_expected_date',
  'deposit_2_amount','deposit_2_paid','deposit_2_paid_date','deposit_2_expected_date',
  'balance_amount','balance_paid','balance_paid_date','balance_expected_date',
  'financing_amount','financing_paid','financing_paid_date','financing_expected_date',
  'deleted_at','deleted_by','assigned_to','capomastro_user_id',
  'customer_id','client_name','client_email','client_phone','client_company','client_address'])) THEN
  needed:=needed||ARRAY['can_view_orders.3'];
 END IF;
 RETURN needed;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_operations(text,jsonb,jsonb) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.authorization_orders_lock(_company uuid,_actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||_company::text,0));
 PERFORM 1 FROM public.profiles WHERE id=_actor FOR SHARE;
 PERFORM 1 FROM public.user_roles WHERE user_id=_actor ORDER BY role::text FOR SHARE;
 PERFORM 1 FROM public.multi_company_access WHERE user_id=_actor AND company_id=_company FOR SHARE;
 PERFORM 1 FROM public.staff_permissions WHERE user_id=_actor AND company_id=_company FOR SHARE;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_orders_lock(uuid,uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.authorization_orders_snapshot(_company uuid,_actor uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE snapshot jsonb;
BEGIN
 snapshot:=private.authorization_build_snapshot(_actor,_company);
 RETURN snapshot||jsonb_build_object('order_native',jsonb_build_object(_company::text,jsonb_build_object(
  'can_view_orders',public.has_permission_for_company(_actor,'can_view_orders',_company),
  'can_edit_orders',public.has_permission_for_company(_actor,'can_edit_orders',_company),
  'can_delete_orders',public.has_permission_for_company(_actor,'can_delete_orders',_company),
  'eligible',private.authorization_sedi_grant_eligible(_company,_actor,'company'))));
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_orders_snapshot(uuid,uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.authorization_order_allowed(_snapshot jsonb,_company uuid,_action text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=(_snapshot->>'user_id')::uuid;native boolean;domain boolean;permission text;facts jsonb;
BEGIN
 IF _action<>ALL(ARRAY['can_view_orders.1','can_view_orders.2','can_view_orders.3',
  'can_view_orders.4','can_view_orders.5','can_view_orders.6','can_delete_orders.1']) THEN RETURN false;END IF;
 permission:=CASE WHEN _action='can_view_orders.1' THEN 'can_view_orders'
   WHEN _action='can_delete_orders.1' THEN 'can_delete_orders' ELSE 'can_edit_orders' END;
 facts:=_snapshot->'order_native'->_company::text;
 native:=CASE WHEN facts IS NOT NULL THEN coalesce((facts->>permission)::boolean,false)
  ELSE public.has_permission_for_company(actor,permission,_company) END;
 domain:=(native OR CASE WHEN facts IS NOT NULL THEN coalesce((facts->>'eligible')::boolean,false)
  ELSE private.authorization_sedi_grant_eligible(_company,actor,'company') END)
  AND(_action='can_view_orders.1' OR coalesce((_snapshot->>'platform_admin')::boolean,false)
   OR NOT coalesce((_snapshot->'companies'->_company::text->>'read_only')::boolean,true));
 -- The two specific header operations inherit the general edit decision.
 -- An explicit specific decision is evaluated last, so it remains independent.
 IF _action IN('can_view_orders.5','can_view_orders.6') THEN
  native:=public.authorization_allowed(_snapshot,'can_view_orders.3',_company,native,domain,true);
 END IF;
 RETURN public.authorization_allowed(_snapshot,_action,_company,native,domain,true);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_allowed(jsonb,uuid,text) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.authorization_orders_has_rules(_company uuid,_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT EXISTS(SELECT 1 FROM public.staff_permissions s
  CROSS JOIN LATERAL jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r
  WHERE s.user_id=_actor AND s.company_id=_company
  AND r.key=ANY(ARRAY['can_view_orders.1','can_view_orders.2','can_view_orders.3',
   'can_view_orders.4','can_view_orders.5','can_view_orders.6','can_delete_orders.1'])
  AND r.value->>'decision' IS DISTINCT FROM 'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_orders_has_rules(uuid,uuid) FROM PUBLIC,anon,authenticated;

-- A fence adds denials to existing native entrypoints. Calling it directly
-- grants no authority, sets no client-spoofable context and returns no row data.
CREATE FUNCTION public.authorization_orders_legacy_fence(
 _company uuid,_order uuid,_operation text,_patch jsonb DEFAULT NULL,_general boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();snapshot jsonb;before_row jsonb;actions text[];action text;
BEGIN
 IF actor IS NULL THEN RETURN;END IF;
 IF _operation<>ALL(ARRAY['create','save','status','trash']) THEN
  RAISE EXCEPTION 'Operazione commessa non valida.' USING ERRCODE='22023';END IF;
 IF _order IS NOT NULL THEN
  SELECT o.company_id,to_jsonb(o) INTO _company,before_row FROM public.orders o WHERE o.id=_order;
 END IF;
 IF _company IS NULL OR NOT private.authorization_orders_has_rules(_company,actor) THEN RETURN;END IF;
 PERFORM private.authorization_orders_lock(_company,actor);
 snapshot:=private.authorization_orders_snapshot(_company,actor);
 IF _operation='status' AND NOT coalesce((snapshot->>'blocked')::boolean,true)
  AND(coalesce((snapshot->>'platform_admin')::boolean,false)
   OR NOT coalesce((snapshot->'companies'->_company::text->>'read_only')::boolean,true))
  AND private.authorization_order_native_status(_company,_order,before_row,before_row||coalesce(_patch,'{}')) THEN RETURN;END IF;
 actions:=CASE _operation WHEN 'create' THEN ARRAY['can_view_orders.2']
  WHEN 'status' THEN ARRAY['can_view_orders.3'] WHEN 'trash' THEN ARRAY['can_delete_orders.1']
  ELSE private.authorization_order_operations('UPDATE',coalesce(before_row,'{}'),coalesce(before_row,'{}')||coalesce(_patch,'{}')) END;
 IF _general THEN actions:=actions||ARRAY['can_view_orders.3'];END IF;
 FOREACH action IN ARRAY actions LOOP
  IF NOT private.authorization_order_allowed(snapshot,_company,action) THEN
   RAISE EXCEPTION 'Operazione commessa non autorizzata.' USING ERRCODE='42501';END IF;
 END LOOP;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_orders_legacy_fence(uuid,uuid,text,jsonb,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_orders_legacy_fence(uuid,uuid,text,jsonb,boolean) TO authenticated,service_role;

-- The physical guard covers direct REST writes and writes through owner RPCs.
-- No native grant, policy or business callback is replaced here.
CREATE UNLOGGED TABLE private.authorization_orders_frames(
 backend integer NOT NULL,transaction_id bigint NOT NULL,depth integer NOT NULL,
 actor uuid,companies jsonb NOT NULL DEFAULT '{}'::jsonb,
 PRIMARY KEY(backend,transaction_id,depth));
ALTER TABLE private.authorization_orders_frames ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.authorization_orders_frames FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.authorization_orders_statement()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE d integer;
BEGIN
 SELECT coalesce(max(depth),0) INTO d FROM private.authorization_orders_frames
  WHERE backend=pg_backend_pid() AND transaction_id=txid_current();
 IF TG_WHEN='AFTER' THEN
  DELETE FROM private.authorization_orders_frames
   WHERE backend=pg_backend_pid() AND transaction_id=txid_current() AND depth=d;
 ELSE
  INSERT INTO private.authorization_orders_frames(backend,transaction_id,depth,actor)
   VALUES(pg_backend_pid(),txid_current(),d+1,private.authorization_request_actor());
 END IF;
 RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_orders_statement() FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.authorization_orders_statement_snapshot(_company uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE frame private.authorization_orders_frames;snapshot jsonb;
BEGIN
 SELECT * INTO frame FROM private.authorization_orders_frames
  WHERE backend=pg_backend_pid() AND transaction_id=txid_current() ORDER BY depth DESC LIMIT 1;
 IF NOT FOUND OR frame.actor IS DISTINCT FROM private.authorization_request_actor() THEN
  RAISE EXCEPTION 'Contesto commessa non verificato.' USING ERRCODE='42501';END IF;
 IF frame.companies ? _company::text THEN
  RETURN nullif(frame.companies->_company::text,'null'::jsonb);END IF;
 IF frame.actor IS NOT NULL THEN
  PERFORM private.authorization_orders_lock(_company,frame.actor);
  IF private.authorization_orders_has_rules(_company,frame.actor) THEN
   snapshot:=private.authorization_orders_snapshot(_company,frame.actor);END IF;
 END IF;
 UPDATE private.authorization_orders_frames SET companies=companies||jsonb_build_object(_company::text,snapshot)
  WHERE backend=frame.backend AND transaction_id=frame.transaction_id AND depth=frame.depth;
 RETURN snapshot;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_orders_statement_snapshot(uuid) FROM PUBLIC,anon,authenticated;

-- Real task/ticket callbacks may advance an order after an independently
-- authorized activity. A trigger-depth number or a client GUC is insufficient.
CREATE UNLOGGED TABLE private.authorization_order_causes(
 backend integer NOT NULL,transaction_id bigint NOT NULL,depth integer NOT NULL,
 actor uuid,relation_id oid NOT NULL,PRIMARY KEY(backend,transaction_id,depth));
ALTER TABLE private.authorization_order_causes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.authorization_order_causes FROM PUBLIC,anon,authenticated;
CREATE FUNCTION private.authorization_orders_cause()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE d integer;
BEGIN
 IF TG_RELID IS DISTINCT FROM to_regclass('public.tasks') AND TG_RELID IS DISTINCT FROM to_regclass('public.tickets') THEN
  RAISE EXCEPTION 'Sorgente commessa non valida.' USING ERRCODE='42501';END IF;
 SELECT coalesce(max(depth),0) INTO d FROM private.authorization_order_causes
  WHERE backend=pg_backend_pid() AND transaction_id=txid_current();
 IF TG_WHEN='AFTER' THEN
  DELETE FROM private.authorization_order_causes
   WHERE backend=pg_backend_pid() AND transaction_id=txid_current() AND depth=d;
 ELSE
  INSERT INTO private.authorization_order_causes VALUES(pg_backend_pid(),txid_current(),d+1,private.authorization_request_actor(),TG_RELID);
 END IF;
 RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_orders_cause() FROM PUBLIC,anon,authenticated;
DO $causes$ DECLARE relation regclass; BEGIN
 FOREACH relation IN ARRAY ARRAY[to_regclass('public.tasks'),to_regclass('public.tickets')] LOOP
  IF relation IS NULL THEN CONTINUE;END IF;
  EXECUTE format('CREATE TRIGGER authorization_orders_cause_before BEFORE INSERT OR UPDATE OR DELETE ON %s FOR EACH STATEMENT EXECUTE FUNCTION private.authorization_orders_cause()',relation);
  EXECUTE format('CREATE TRIGGER authorization_orders_cause_after AFTER INSERT OR UPDATE OR DELETE ON %s FOR EACH STATEMENT EXECUTE FUNCTION private.authorization_orders_cause()',relation);
 END LOOP;
END $causes$;

CREATE FUNCTION private.authorization_order_native_status(_company uuid,_order uuid,_before jsonb,_after jsonb)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF pg_trigger_depth()<1 OR (_before-ARRAY['current_status_id','status','fulfillment_status','percentuale_avanzamento','updated_at','version'])
  IS DISTINCT FROM (_after-ARRAY['current_status_id','status','fulfillment_status','percentuale_avanzamento','updated_at','version']) THEN RETURN false;END IF;
 IF EXISTS(SELECT 1 FROM private.authorization_order_causes
  WHERE backend=pg_backend_pid() AND transaction_id=txid_current() AND actor=private.authorization_request_actor()) THEN RETURN true;END IF;
 IF to_regclass('private.authorization_field_progress_context') IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM private.authorization_field_progress_context
   WHERE backend_id=pg_backend_pid() AND transaction_id=txid_current()
   AND actor_id=private.authorization_request_actor() AND company_id=_company AND order_id=_order) THEN RETURN true;END IF;
 END IF;
 IF to_regclass('private.authorization_field_mutation_frames') IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM private.authorization_field_mutation_frames
   WHERE backend_id=pg_backend_pid() AND transaction_id=txid_current() AND actor_id=private.authorization_request_actor()
   AND relation_id=ANY(ARRAY[to_regclass('public.order_work_phases'),to_regclass('public.order_work_subphases')]::oid[])) THEN RETURN true;END IF;
 END IF;
 RETURN false;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_native_status(uuid,uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION private.authorization_orders_row()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();company uuid;snapshot jsonb;actions text[];action text;
BEGIN
 IF actor IS NULL THEN RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;END IF;
 company:=CASE WHEN TG_OP='DELETE' THEN OLD.company_id ELSE NEW.company_id END;
 IF TG_OP='UPDATE' AND NEW.company_id IS DISTINCT FROM OLD.company_id
  AND(private.authorization_orders_has_rules(OLD.company_id,actor) OR private.authorization_orders_has_rules(NEW.company_id,actor)) THEN
  RAISE EXCEPTION 'Non puoi trasferire la commessa a un’altra azienda.' USING ERRCODE='42501';END IF;
 -- Preserve a genuine company FK cascade. Membership is not a manual grant
 -- to delete a customer job; the parent must actually be gone in this command.
 IF TG_OP='DELETE' AND pg_trigger_depth()>1 AND NOT EXISTS(SELECT 1 FROM public.companies WHERE id=OLD.company_id) THEN RETURN OLD;END IF;
 snapshot:=private.authorization_orders_statement_snapshot(company);
 IF snapshot IS NULL THEN RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;END IF;
 IF coalesce((snapshot->>'blocked')::boolean,true)
  OR NOT coalesce((snapshot->>'platform_admin')::boolean,false)
   AND coalesce((snapshot->'companies'->company::text->>'read_only')::boolean,true) THEN
  RAISE EXCEPTION 'Scrittura commessa non autorizzata.' USING ERRCODE='42501';END IF;
 actions:=private.authorization_order_operations(TG_OP,CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END,
   CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END);
 IF TG_OP='UPDATE' AND(NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at
  OR NEW.created_by IS DISTINCT FROM OLD.created_by) THEN
  RAISE EXCEPTION 'Identità della commessa non modificabile.' USING ERRCODE='42501';END IF;
 IF TG_OP='UPDATE' AND private.authorization_order_native_status(company,OLD.id,to_jsonb(OLD),to_jsonb(NEW)) THEN RETURN NEW;END IF;
 FOREACH action IN ARRAY actions LOOP
  IF NOT private.authorization_order_allowed(snapshot,company,action) THEN
   RAISE EXCEPTION 'Operazione commessa non autorizzata.' USING ERRCODE='42501';END IF;
 END LOOP;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_orders_row() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER authorization_orders_before BEFORE INSERT OR UPDATE OR DELETE ON public.orders
 FOR EACH STATEMENT EXECUTE FUNCTION private.authorization_orders_statement();
CREATE TRIGGER authorization_orders_after AFTER INSERT OR UPDATE OR DELETE ON public.orders
 FOR EACH STATEMENT EXECUTE FUNCTION private.authorization_orders_statement();
CREATE TRIGGER zz_authorization_orders_row BEFORE INSERT OR UPDATE OR DELETE ON public.orders
 FOR EACH ROW EXECUTE FUNCTION private.authorization_orders_row();

COMMIT;
