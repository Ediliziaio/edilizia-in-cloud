-- A verified field state command may cause the native phase->order progress
-- rollup. This derived percentage is distinct from a manual CRM order edit.
-- No global commercial predicate, RLS policy, data-read grant or ACL is relaxed.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE TABLE private.authorization_field_progress_context(
 backend_id integer NOT NULL,transaction_id bigint NOT NULL,actor_id uuid NOT NULL,
 company_id uuid NOT NULL,origin_order_id uuid NOT NULL,order_id uuid NOT NULL,
 PRIMARY KEY(backend_id,transaction_id,actor_id,origin_order_id,order_id)
);
REVOKE ALL ON private.authorization_field_progress_context FROM PUBLIC,anon,authenticated,service_role;

-- Owner-only, invoker helpers: neither an RPC nor an actor supplied by the UI.
-- The producer is the owned state command, after all its domain/action checks.
CREATE FUNCTION private.authorization_field_progress_open(_company uuid,_order uuid,_actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $function$
DECLARE current_order uuid:=_order;parent_order uuid;actual_company uuid;seen uuid[]:='{}';
BEGIN
 IF _actor IS NULL OR _actor IS DISTINCT FROM auth.uid() OR _company IS NULL OR _order IS NULL THEN
  RAISE EXCEPTION 'Contesto di avanzamento non valido.' USING ERRCODE='42501';END IF;
 WHILE current_order IS NOT NULL LOOP
  IF current_order=ANY(seen) OR cardinality(seen)>=32 THEN RAISE EXCEPTION 'Collegamento delle commesse generali non valido.' USING ERRCODE='22023';END IF;
  SELECT o.company_id,o.commessa_generale_id INTO actual_company,parent_order FROM public.orders o WHERE o.id=current_order AND o.deleted_at IS NULL;
  IF NOT FOUND OR actual_company IS DISTINCT FROM _company THEN RAISE EXCEPTION 'La commessa generale non appartiene all’azienda.' USING ERRCODE='23514';END IF;
  INSERT INTO private.authorization_field_progress_context VALUES(pg_backend_pid(),txid_current(),_actor,_company,_order,current_order);
  seen:=array_append(seen,current_order);current_order:=parent_order;
 END LOOP;
END;
$function$;
CREATE FUNCTION private.authorization_field_progress_close(_company uuid,_order uuid,_actor uuid)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path=''
AS $function$
 DELETE FROM private.authorization_field_progress_context c WHERE c.backend_id=pg_backend_pid() AND c.transaction_id=txid_current()
 AND c.company_id=_company AND c.origin_order_id=_order AND c.actor_id=_actor AND c.actor_id=auth.uid();
$function$;
REVOKE ALL ON FUNCTION private.authorization_field_progress_open(uuid,uuid,uuid),private.authorization_field_progress_close(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

DO $binding$
DECLARE
 -- Main 20291229190000 ha aggiunto solo questo ramo per due tabelle email.
 -- Il lettore delle commesse deve essere identico nei due ordini di installazione.
 email_only CONSTANT text := $email$ -- Esito di un'email già spedita: vedi commercial_email_record_source.
 IF TG_OP='UPDATE' AND TG_TABLE_NAME IN('email_delivery_log','email_logs') AND private.commercial_system_writer()
  AND private.email_cambia_solo_esito(to_jsonb(OLD),d) THEN RETURN NEW;END IF;
$email$;
 order_source text;
 guard record;command record;order_trigger record;definition text;body text;prefix text;old_text text;
BEGIN
 SELECT p.* INTO STRICT guard FROM pg_proc p WHERE p.oid='private.commercial_scope_guard()'::regprocedure;
 SELECT p.* INTO STRICT command FROM pg_proc p WHERE p.oid='public.authorization_field_state_override(text,uuid,boolean)'::regprocedure;
 order_source:=guard.prosrc;
 IF md5(guard.prosrc)='4098f954e53476670f8bc37f7c8b47a8' THEN
  IF cardinality(string_to_array(guard.prosrc, 'BEGIN'||chr(10)||email_only))<>2 THEN
   RAISE EXCEPTION 'Unexpected email outcome branch in commercial guard.';
  END IF;
  order_source:=replace(guard.prosrc,'BEGIN'||chr(10)||email_only,'BEGIN'||chr(10));
 END IF;
 IF md5(order_source)<>'918c5409374176d8e2e1c8fbf9e12052' OR NOT guard.prosecdef OR guard.pronargs<>0
 OR guard.prorettype<>'trigger'::regtype OR guard.prokind<>'f' OR guard.proowner<>command.proowner THEN
  RAISE EXCEPTION 'Unreviewed commercial order guard; field rollup binding stopped.';END IF;
 SELECT * INTO STRICT order_trigger FROM pg_trigger WHERE tgrelid='public.orders'::regclass AND tgname='a_commercial_scope_guard';
 IF order_trigger.tgfoid<>guard.oid OR order_trigger.tgtype<>23 OR order_trigger.tgenabled<>'O'
 OR order_trigger.tgnargs<>0 OR order_trigger.tgqual IS NOT NULL OR order_trigger.tgconstraint<>0 THEN
  RAISE EXCEPTION 'Unreviewed commercial order trigger; field rollup binding stopped.';END IF;
 -- An unforgeable row in a private table, bounded by backend/transaction,
 -- verified actor, company, exact order/ancestry and exact changed columns.
 -- GUCs, headers, pg_trigger_depth and current_user never grant this exception.
 prefix:=$prefix$BEGIN
 IF TG_RELID='public.orders'::regclass AND TG_OP='UPDATE'
 AND NEW.id=OLD.id AND NEW.company_id=OLD.company_id
 AND(to_jsonb(NEW)-ARRAY['percentuale_avanzamento','updated_at'])=(to_jsonb(OLD)-ARRAY['percentuale_avanzamento','updated_at'])
 AND EXISTS(SELECT 1 FROM private.authorization_field_progress_context c WHERE c.backend_id=pg_backend_pid()
  AND c.transaction_id=txid_current() AND c.actor_id=auth.uid() AND c.company_id=OLD.company_id AND c.order_id=OLD.id)
 THEN RETURN NEW;END IF;
$prefix$;
 IF strpos(order_source,'BEGIN')=0 THEN RAISE EXCEPTION 'Commercial order guard entry missing.';END IF;
 body:=overlay(order_source placing prefix from strpos(order_source,'BEGIN') for 5);
 definition:=pg_get_functiondef(guard.oid);
 definition:=replace(definition,'FUNCTION private.commercial_scope_guard()','FUNCTION private.authorization_orders_field_progress_scope_guard()');
 IF strpos(definition,'FUNCTION private.authorization_orders_field_progress_scope_guard()')=0 THEN RAISE EXCEPTION 'Commercial order guard declaration missing.';END IF;
 definition:=replace(definition,guard.prosrc,body);
 EXECUTE definition;
 EXECUTE format('ALTER FUNCTION private.authorization_orders_field_progress_scope_guard() OWNER TO %I',pg_get_userbyid(guard.proowner));
 REVOKE ALL ON FUNCTION private.authorization_orders_field_progress_scope_guard() FROM PUBLIC,anon,authenticated,service_role;
 DROP TRIGGER a_commercial_scope_guard ON public.orders;
 CREATE TRIGGER a_commercial_scope_guard BEFORE INSERT OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION private.authorization_orders_field_progress_scope_guard();

 IF md5(command.prosrc)<>'860a2bf4bf318ff48c0e2ec464103224' OR NOT command.prosecdef THEN
  RAISE EXCEPTION 'Unreviewed field state command; rollup binding stopped.';END IF;
 body:=command.prosrc;
 old_text:='  UPDATE public.order_work_phases f SET status=';
 IF cardinality(string_to_array(body,old_text))<>2 THEN RAISE EXCEPTION 'Field phase update boundary missing.';END IF;
 body:=replace(body,old_text,'  PERFORM private.authorization_field_progress_open(company,target_order,actor);'||chr(10)||old_text);
 old_text:='  UPDATE public.order_work_subphases s SET fatta=_complete';
 IF cardinality(string_to_array(body,old_text))<>2 THEN RAISE EXCEPTION 'Field child update boundary missing.';END IF;
 body:=replace(body,old_text,'  PERFORM private.authorization_field_progress_open(company,target_order,actor);'||chr(10)||old_text);
 old_text:=' IF actual_complete IS DISTINCT FROM _complete THEN';
 IF cardinality(string_to_array(body,old_text))<>2 THEN RAISE EXCEPTION 'Field state confirmation boundary missing.';END IF;
 body:=replace(body,old_text,' PERFORM private.authorization_field_progress_close(company,target_order,actor);'||chr(10)||old_text);
 definition:=pg_get_functiondef(command.oid);definition:=replace(definition,command.prosrc,body);EXECUTE definition;
 IF(SELECT md5(prosrc) FROM pg_proc WHERE oid=guard.oid)<>md5(guard.prosrc)
 OR(SELECT proacl FROM pg_proc WHERE oid=guard.oid) IS DISTINCT FROM guard.proacl
 OR(SELECT proacl FROM pg_proc WHERE oid=command.oid) IS DISTINCT FROM command.proacl THEN
  RAISE EXCEPTION 'Global guard or field command ACL changed unexpectedly.';END IF;
END $binding$;
COMMIT;
