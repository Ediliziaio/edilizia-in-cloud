-- QR configuration only. Warehouse searches, public redirects and their
-- counters keep their native authority. No global permission helper changes.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

INSERT INTO private.authorization_actions(action_id,resource,label,area,legacy_view,legacy_edit,mutation,read_only_blocked)
VALUES
 ('trasversale.11.1','Codici QR aziendali','Consultare configurazioni QR','Configurazione aziendale','canViewSettingsOrders','canEditSettingsOrders',false,false),
 ('trasversale.11.2','Codici QR aziendali','Creare QR','Configurazione aziendale','canViewSettingsOrders','canEditSettingsOrders',true,true),
 ('trasversale.11.3','Codici QR aziendali','Modificare QR','Configurazione aziendale','canViewSettingsOrders','canEditSettingsOrders',true,true),
 ('trasversale.11.4','Codici QR aziendali','Archiviare o ripristinare QR','Configurazione aziendale','canViewSettingsOrders','canEditSettingsOrders',true,true),
 ('trasversale.11.5','Codici QR aziendali','Copiare o scaricare QR','Configurazione aziendale','canViewSettingsOrders','canEditSettingsOrders',false,false)
ON CONFLICT(action_id) DO NOTHING;
UPDATE private.authorization_actions SET resource='Codici QR aziendali' WHERE action_id='can_view_settings_orders.7';

CREATE OR REPLACE FUNCTION private.authorization_qr_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT private.authorization_sedi_grant_eligible(_company,_actor,_scope);
$fn$;
REVOKE ALL ON FUNCTION private.authorization_qr_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_qr_write_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT private.authorization_qr_eligible(_company,_actor,_scope)
 AND NOT coalesce((SELECT s.sola_lettura FROM public.staff_permissions s WHERE s.user_id=_actor AND s.company_id=_company),false);
$fn$;
REVOKE ALL ON FUNCTION private.authorization_qr_write_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_qr_lock(_company uuid,_actor uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||_company::text,0));
 PERFORM 1 FROM public.profiles p WHERE p.id=_actor FOR SHARE;
 PERFORM 1 FROM public.user_roles r WHERE r.user_id=_actor ORDER BY r.role::text FOR SHARE;
 PERFORM 1 FROM public.multi_company_access m WHERE m.user_id=_actor AND m.company_id=_company FOR SHARE;
 PERFORM 1 FROM public.staff_permissions s WHERE s.user_id=_actor AND s.company_id=_company FOR SHARE;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_qr_lock(uuid,uuid) FROM PUBLIC,anon,authenticated;

-- Pure decision against a server-built snapshot, never a browser capability.
-- The original management action remains the default for its new subactions.
CREATE OR REPLACE FUNCTION private.authorization_qr_allowed(_snapshot jsonb,_company uuid,_action text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=(_snapshot->>'user_id')::uuid;domain boolean;native boolean;write boolean;
BEGIN
 IF _action NOT IN('can_view_settings_orders.7','trasversale.11.1','trasversale.11.2','trasversale.11.3','trasversale.11.4','trasversale.11.5') THEN RETURN false;END IF;
 write:=_action IN('can_view_settings_orders.7','trasversale.11.2','trasversale.11.3','trasversale.11.4');
 native:=public.has_permission_for_company(actor,CASE WHEN write THEN 'can_edit_settings_orders' ELSE 'can_view_settings_orders' END,_company);
 domain:=(native OR private.authorization_qr_eligible(_company,actor,'company'))
  AND (NOT write OR NOT coalesce((_snapshot->'companies'->_company::text->>'read_only')::boolean,false));
 IF _action<>'can_view_settings_orders.7' THEN
  native:=native OR public.authorization_allowed(_snapshot,'can_view_settings_orders.7',_company,
   public.has_permission_for_company(actor,'can_edit_settings_orders',_company),
   (public.has_permission_for_company(actor,'can_edit_settings_orders',_company) OR private.authorization_qr_write_eligible(_company,actor,'company'))
    AND NOT coalesce((_snapshot->'companies'->_company::text->>'read_only')::boolean,false),true);
  -- A management denial narrows writes. A more specific explicit rule is
  -- evaluated last, so an administrator can enable a single operation.
  IF write THEN native:=public.authorization_allowed(_snapshot,'can_view_settings_orders.7',_company,
   public.has_permission_for_company(actor,'can_edit_settings_orders',_company),domain,true);END IF;
 END IF;
 RETURN public.authorization_allowed(_snapshot,_action,_company,native,domain,true);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_qr_allowed(jsonb,uuid,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_qr_version(_row public.company_qr_codes)
RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$
 SELECT md5(jsonb_build_object('id',_row.id,'company_id',_row.company_id,'name',_row.name,'description',_row.description,
  'qr_type',_row.qr_type,'destination_url',_row.destination_url,'linked_entity_type',_row.linked_entity_type,'linked_entity_id',_row.linked_entity_id,
  'public_token',_row.public_token,'access_level',_row.access_level,'status',_row.status,
  'expires_at',extract(epoch FROM _row.expires_at),'created_by',_row.created_by,'archived_at',extract(epoch FROM _row.archived_at))::text);
$fn$;
REVOKE ALL ON FUNCTION private.authorization_qr_version(public.company_qr_codes) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.authorization_qr_context()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=actor
  AND s.action_permissions->'actions' ?| ARRAY['can_view_settings_orders.7','trasversale.11.1','trasversale.11.2','trasversale.11.3','trasversale.11.4','trasversale.11.5']) THEN
  RETURN '{"companies":{},"actions":{}}'::jsonb;
 END IF;
 RETURN private.authorization_build_snapshot(actor,NULL);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_qr_context() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_qr_context() TO authenticated;

-- A saved consultation denial covers the raw configuration table. The
-- semantic editing/export projection below returns only its required fields.
CREATE OR REPLACE FUNCTION public.authorization_qr_read_overlay(_snapshot jsonb,_company uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE rule jsonb:=_snapshot->'companies'->_company::text->'policy'->'actions'->'trasversale.11.1';
BEGIN
 IF rule IS NULL OR rule->>'decision'='inherit' THEN RETURN true;END IF;
 IF (_snapshot->>'user_id')::uuid IS DISTINCT FROM auth.uid() THEN RETURN false;END IF;
 RETURN private.authorization_qr_allowed(_snapshot,_company,'trasversale.11.1');
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_qr_read_overlay(jsonb,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_qr_read_overlay(jsonb,uuid) TO authenticated;
DROP POLICY IF EXISTS authorization_qr_read ON public.company_qr_codes;
CREATE POLICY authorization_qr_read ON public.company_qr_codes AS RESTRICTIVE FOR SELECT TO authenticated
 USING(public.authorization_qr_read_overlay((SELECT public.authorization_qr_context()),company_id));

CREATE UNLOGGED TABLE private.authorization_qr_frames(
 backend integer NOT NULL,transaction_id bigint NOT NULL,depth integer NOT NULL,actor uuid,snapshot jsonb NOT NULL,
 PRIMARY KEY(backend,transaction_id,depth));
ALTER TABLE private.authorization_qr_frames ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.authorization_qr_frames FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_qr_statement()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE snapshot jsonb;actor uuid:=private.authorization_request_actor();c record;d integer;
BEGIN
 IF TG_WHEN='AFTER' THEN
  SELECT max(depth) INTO d FROM private.authorization_qr_frames WHERE backend=pg_backend_pid() AND transaction_id=txid_current();
  DELETE FROM private.authorization_qr_frames WHERE backend=pg_backend_pid() AND transaction_id=txid_current() AND depth=d;
  RETURN NULL;
 END IF;
 snapshot:=public.authorization_qr_context();
 FOR c IN SELECT key FROM jsonb_each(snapshot->'companies') ORDER BY key LOOP
  PERFORM private.authorization_qr_lock(c.key::uuid,actor);
 END LOOP;
 -- Re-read after waiting for a revocation. Empty markers isolate callbacks.
 IF snapshot->'companies'<>'{}'::jsonb THEN snapshot:=public.authorization_qr_context();END IF;
 INSERT INTO private.authorization_qr_frames VALUES(pg_backend_pid(),txid_current(),pg_trigger_depth(),actor,snapshot);
 RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_qr_statement() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.authorization_qr_row()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE frame private.authorization_qr_frames;snapshot jsonb;company uuid;fields_changed boolean;status_changed boolean;
BEGIN
 -- Technical FK/scan updates do not depend on staff configuration authority.
 -- In particular, never lock an actor profile after a public scan has locked
 -- its QR: account deletion can hold that profile and need the same QR FK.
 IF TG_OP='UPDATE' THEN
  IF pg_trigger_depth()>1 AND NEW.created_by IS NULL AND OLD.created_by IS NOT NULL
   AND NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=OLD.created_by)
   AND (to_jsonb(NEW)-ARRAY['created_by','updated_at'])=(to_jsonb(OLD)-ARRAY['created_by','updated_at']) THEN RETURN NEW;END IF;
  IF NEW.scan_count=OLD.scan_count+1 AND NEW.last_scanned_at IS NOT NULL
   AND (OLD.last_scanned_at IS NULL OR NEW.last_scanned_at>=OLD.last_scanned_at) AND pg_trigger_depth()>1
   AND (to_jsonb(NEW)-ARRAY['scan_count','last_scanned_at','updated_at'])=(to_jsonb(OLD)-ARRAY['scan_count','last_scanned_at','updated_at']) THEN RETURN NEW;END IF;
 END IF;
 IF TG_OP='DELETE' AND pg_trigger_depth()>1 AND NOT EXISTS(SELECT 1 FROM public.companies c WHERE c.id=OLD.company_id) THEN RETURN OLD;END IF;
 IF private.authorization_request_actor() IS NULL THEN RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.company_id IS DISTINCT FROM OLD.company_id OR NEW.public_token IS DISTINCT FROM OLD.public_token
   OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
   RAISE EXCEPTION 'Identità QR non modificabile.' USING ERRCODE='42501';END IF;
  IF NEW.scan_count IS DISTINCT FROM OLD.scan_count OR NEW.last_scanned_at IS DISTINCT FROM OLD.last_scanned_at THEN
   RAISE EXCEPTION 'I contatori QR si aggiornano dalle scansioni.' USING ERRCODE='42501';END IF;
 END IF;
 SELECT * INTO frame FROM private.authorization_qr_frames WHERE backend=pg_backend_pid() AND transaction_id=txid_current() ORDER BY depth DESC LIMIT 1;
 IF NOT FOUND OR frame.actor IS DISTINCT FROM private.authorization_request_actor() THEN
  RAISE EXCEPTION 'Contesto QR non verificato.' USING ERRCODE='42501';END IF;
 snapshot:=frame.snapshot;company:=CASE WHEN TG_OP='DELETE' THEN OLD.company_id ELSE NEW.company_id END;
 IF NOT(coalesce((snapshot->'companies'->company::text->'policy'->'actions') ?| ARRAY['can_view_settings_orders.7','trasversale.11.1','trasversale.11.2','trasversale.11.3','trasversale.11.4','trasversale.11.5'],false)
  OR TG_OP='UPDATE' AND coalesce((snapshot->'companies'->OLD.company_id::text->'policy'->'actions') ?| ARRAY['can_view_settings_orders.7','trasversale.11.1','trasversale.11.2','trasversale.11.3','trasversale.11.4','trasversale.11.5'],false)) THEN
  -- The native UI's edit permission remains sufficient. Mere company
  -- membership (the historical broad table policy) is not a write grant.
  IF NOT public.has_permission_for_company(frame.actor,'can_edit_settings_orders',company)
   OR NOT public.authorization_is_administrator(company) AND coalesce((SELECT s.sola_lettura FROM public.staff_permissions s WHERE s.user_id=frame.actor AND s.company_id=company),false) THEN
   RAISE EXCEPTION 'Non puoi modificare la configurazione QR.' USING ERRCODE='42501';END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
 END IF;
 IF TG_OP='DELETE' THEN
  RAISE EXCEPTION 'Archivia il QR per conservare le scansioni.' USING ERRCODE='42501';
 ELSIF TG_OP='INSERT' THEN
  IF NEW.created_by IS DISTINCT FROM frame.actor OR NOT private.authorization_qr_allowed(snapshot,company,'trasversale.11.2') THEN
   RAISE EXCEPTION 'Creazione QR non autorizzata.' USING ERRCODE='42501';END IF;
  IF NEW.scan_count<>0 OR NEW.last_scanned_at IS NOT NULL THEN RAISE EXCEPTION 'Contatori QR non impostabili.' USING ERRCODE='42501';END IF;
  IF NEW.status='archived' AND NOT private.authorization_qr_allowed(snapshot,company,'trasversale.11.4') THEN
   RAISE EXCEPTION 'Archiviazione QR non autorizzata.' USING ERRCODE='42501';END IF;
 ELSE
  fields_changed:=(to_jsonb(NEW)-ARRAY['status','archived_at','scan_count','last_scanned_at','updated_at','created_at']) IS DISTINCT FROM
    (to_jsonb(OLD)-ARRAY['status','archived_at','scan_count','last_scanned_at','updated_at','created_at']);
  status_changed:=NEW.status IS DISTINCT FROM OLD.status OR NEW.archived_at IS DISTINCT FROM OLD.archived_at;
  IF fields_changed OR status_changed AND NEW.status<>'archived' AND OLD.status<>'archived' THEN
   IF NOT private.authorization_qr_allowed(snapshot,company,'trasversale.11.3') THEN
    RAISE EXCEPTION 'Modifica QR non autorizzata.' USING ERRCODE='42501';END IF;
  END IF;
  IF status_changed AND (NEW.status='archived' OR OLD.status='archived' OR NEW.archived_at IS DISTINCT FROM OLD.archived_at) THEN
   IF NOT private.authorization_qr_allowed(snapshot,company,'trasversale.11.4') THEN
    RAISE EXCEPTION 'Archiviazione QR non autorizzata.' USING ERRCODE='42501';END IF;
  END IF;
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_qr_row() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER authorization_qr_before BEFORE INSERT OR DELETE ON public.company_qr_codes FOR EACH STATEMENT EXECUTE FUNCTION private.authorization_qr_statement();
CREATE TRIGGER authorization_qr_after AFTER INSERT OR DELETE ON public.company_qr_codes FOR EACH STATEMENT EXECUTE FUNCTION private.authorization_qr_statement();
CREATE TRIGGER authorization_qr_update_before BEFORE UPDATE OF name,description,qr_type,destination_url,linked_entity_type,linked_entity_id,access_level,status,expires_at,archived_at ON public.company_qr_codes FOR EACH STATEMENT EXECUTE FUNCTION private.authorization_qr_statement();
CREATE TRIGGER authorization_qr_update_after AFTER UPDATE OF name,description,qr_type,destination_url,linked_entity_type,linked_entity_id,access_level,status,expires_at,archived_at ON public.company_qr_codes FOR EACH STATEMENT EXECUTE FUNCTION private.authorization_qr_statement();
CREATE TRIGGER zz_authorization_qr_row BEFORE INSERT OR UPDATE OR DELETE ON public.company_qr_codes FOR EACH ROW EXECUTE FUNCTION private.authorization_qr_row();

CREATE OR REPLACE FUNCTION public.authorization_qr_list(_company uuid,_after uuid DEFAULT NULL,_limit integer DEFAULT 500)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE snapshot jsonb;readable boolean;editable boolean;archivable boolean;exportable boolean;creatable boolean;rows jsonb;
BEGIN
 IF auth.uid() IS NULL OR _company IS NULL OR _limit IS NULL OR _limit NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Richiesta QR non valida.' USING ERRCODE='22023';END IF;
 snapshot:=private.authorization_build_snapshot(auth.uid(),_company);
 readable:=private.authorization_qr_allowed(snapshot,_company,'trasversale.11.1');
 editable:=private.authorization_qr_allowed(snapshot,_company,'trasversale.11.3');
 archivable:=private.authorization_qr_allowed(snapshot,_company,'trasversale.11.4');
 exportable:=private.authorization_qr_allowed(snapshot,_company,'trasversale.11.5');
 creatable:=private.authorization_qr_allowed(snapshot,_company,'trasversale.11.2');
 IF NOT(readable OR editable OR archivable OR exportable OR creatable) THEN RAISE EXCEPTION 'QR non disponibili.' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg(
  jsonb_build_object('id',q.id,'name',q.name,'status',q.status,'version',private.authorization_qr_version(q::public.company_qr_codes))
  ||CASE WHEN readable OR editable THEN jsonb_build_object('company_id',q.company_id,'description',q.description,'qr_type',q.qr_type,
    'destination_url',q.destination_url,'linked_entity_type',q.linked_entity_type,'linked_entity_id',q.linked_entity_id,
    'access_level',q.access_level,'expires_at',q.expires_at) ELSE '{}'::jsonb END
  ||CASE WHEN readable THEN jsonb_build_object('scan_count',q.scan_count,'last_scanned_at',q.last_scanned_at,
    'created_by',q.created_by,'created_at',q.created_at) ELSE '{}'::jsonb END
  ||CASE WHEN exportable THEN jsonb_build_object('public_token',q.public_token) ELSE '{}'::jsonb END
 ORDER BY q.id),'[]'::jsonb) INTO rows FROM (
  SELECT * FROM public.company_qr_codes WHERE company_id=_company AND (_after IS NULL OR id>_after)
  AND (readable OR editable OR archivable OR exportable) ORDER BY id LIMIT _limit
 ) q;
 RETURN jsonb_build_object('company_id',_company,'readable',readable,'editable',editable,'archivable',archivable,'exportable',exportable,'rows',rows);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_qr_list(uuid,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_qr_list(uuid,uuid,integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.authorization_qr_command(_company uuid,_id uuid,_operation text,_payload jsonb,_expected_version text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=auth.uid();snapshot jsonb;old_row public.company_qr_codes;next_row public.company_qr_codes;result public.company_qr_codes;key text;
BEGIN
 IF actor IS NULL OR _company IS NULL OR _operation NOT IN('crea','modifica','archivia')
  OR jsonb_typeof(_payload) IS DISTINCT FROM 'object' OR octet_length(_payload::text)>100000 THEN
  RAISE EXCEPTION 'Richiesta QR non valida.' USING ERRCODE='22023';END IF;
 PERFORM private.authorization_qr_lock(_company,actor);
 snapshot:=private.authorization_build_snapshot(actor,_company);
 IF NOT private.authorization_qr_allowed(snapshot,_company,CASE _operation WHEN 'crea' THEN 'trasversale.11.2' WHEN 'modifica' THEN 'trasversale.11.3' ELSE 'trasversale.11.4' END) THEN
  RAISE EXCEPTION 'Operazione QR non autorizzata.' USING ERRCODE='42501';END IF;
 FOR key IN SELECT jsonb_object_keys(_payload) LOOP
  IF key<>ALL(ARRAY['name','description','qr_type','destination_url','linked_entity_type','linked_entity_id','access_level','status','expires_at']) THEN
   RAISE EXCEPTION 'Campi QR non validi.' USING ERRCODE='22023';END IF;
 END LOOP;
 IF _operation='crea' THEN
  IF _id IS NOT NULL OR _expected_version IS NOT NULL THEN RAISE EXCEPTION 'Nuovo QR non valido.' USING ERRCODE='22023';END IF;
  next_row:=jsonb_populate_record(NULL::public.company_qr_codes,_payload);
  INSERT INTO public.company_qr_codes(company_id,name,description,qr_type,destination_url,linked_entity_type,linked_entity_id,public_token,access_level,status,expires_at,created_by)
  VALUES(_company,next_row.name,next_row.description,coalesce(next_row.qr_type,'url'),next_row.destination_url,next_row.linked_entity_type,next_row.linked_entity_id,
   replace(gen_random_uuid()::text,'-',''),coalesce(next_row.access_level,'public'),coalesce(next_row.status,'active'),next_row.expires_at,actor) RETURNING * INTO result;
 ELSE
  SELECT * INTO old_row FROM public.company_qr_codes WHERE id=_id AND company_id=_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'QR non disponibile.' USING ERRCODE='42501';END IF;
  IF _expected_version IS NULL OR private.authorization_qr_version(old_row) IS DISTINCT FROM _expected_version THEN
   RAISE EXCEPTION 'Il QR è cambiato. Ricarica prima di salvare.' USING ERRCODE='PT409';END IF;
  IF _operation='archivia' THEN
   IF _payload<>'{}'::jsonb THEN RAISE EXCEPTION 'Archiviazione QR non valida.' USING ERRCODE='22023';END IF;
   UPDATE public.company_qr_codes SET status='archived',archived_at=now() WHERE id=old_row.id RETURNING * INTO result;
  ELSE
   next_row:=jsonb_populate_record(old_row,_payload);
   IF next_row.status='archived' OR old_row.status='archived' THEN
    IF NOT private.authorization_qr_allowed(snapshot,_company,'trasversale.11.4') THEN RAISE EXCEPTION 'Ripristino QR non autorizzato.' USING ERRCODE='42501';END IF;
   END IF;
   UPDATE public.company_qr_codes SET name=next_row.name,description=next_row.description,qr_type=next_row.qr_type,destination_url=next_row.destination_url,
    linked_entity_type=next_row.linked_entity_type,linked_entity_id=next_row.linked_entity_id,access_level=next_row.access_level,status=next_row.status,
    expires_at=next_row.expires_at,archived_at=CASE WHEN next_row.status='archived' THEN old_row.archived_at ELSE NULL END WHERE id=old_row.id RETURNING * INTO result;
  END IF;
 END IF;
 RETURN jsonb_build_object('company_id',_company,'id',result.id,'operation',_operation,'version',private.authorization_qr_version(result));
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_qr_command(uuid,uuid,text,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_qr_command(uuid,uuid,text,jsonb,text) TO authenticated;

-- No readiness yet: UI consumers, direct REST and native callback proofs must
-- be completed before registering this resource. No existing row is changed.
-- The public reader previously queried the complete configuration table.
-- Resolve one published token instead: a consultation denial does not revoke
-- publication, and a public scan cannot enumerate private company metadata.
DO $compatibility$
DECLARE valid boolean;
BEGIN
 SELECT p.prosecdef AND md5(p.prosrc)='eacae587f0b31b6a3d1d52dde4222afe'
  AND has_function_privilege('anon',p.oid,'EXECUTE') AND has_function_privilege('authenticated',p.oid,'EXECUTE')
 INTO valid FROM pg_proc p WHERE p.oid=to_regprocedure('public.authorization_resolve_public_qr(text,text,text,jsonb)');
 IF NOT coalesce(valid,false) THEN RAISE EXCEPTION 'Publish the verified public QR compatibility bridge before QR enforcement';END IF;
END $compatibility$;
DROP POLICY IF EXISTS company_qr_codes_public_token_read ON public.company_qr_codes;
REVOKE SELECT ON public.company_qr_codes FROM anon;

CREATE OR REPLACE FUNCTION private.authorization_qr_write_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT jsonb_build_object('domain_allowed',private.authorization_qr_write_eligible(_company,auth.uid(),_scope),
  'legacy_allowed',private.authorization_qr_allowed(private.authorization_build_snapshot(auth.uid(),_company),_company,'can_view_settings_orders.7'));
$fn$;
REVOKE ALL ON FUNCTION private.authorization_qr_write_capacity(uuid,text) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION private.authorization_qr_read_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT jsonb_build_object('domain_allowed',private.authorization_qr_eligible(_company,auth.uid(),_scope),
  'legacy_allowed',public.has_permission_for_company(auth.uid(),'can_view_settings_orders',_company)
   OR private.authorization_qr_allowed(private.authorization_build_snapshot(auth.uid(),_company),_company,'can_view_settings_orders.7'));
$fn$;
REVOKE ALL ON FUNCTION private.authorization_qr_read_capacity(uuid,text) FROM PUBLIC,anon,authenticated;
UPDATE private.authorization_actions SET scope_options=ARRAY['legacy','company'],
 grant_check='private.authorization_qr_write_eligible(uuid,uuid,text)'::regprocedure,
 delegable=true,delegation_check='private.authorization_qr_write_capacity(uuid,text)'::regprocedure
 WHERE action_id IN('can_view_settings_orders.7','trasversale.11.2','trasversale.11.3','trasversale.11.4');
UPDATE private.authorization_actions SET scope_options=ARRAY['legacy','company'],
 grant_check='private.authorization_qr_eligible(uuid,uuid,text)'::regprocedure,
 delegable=true,delegation_check='private.authorization_qr_read_capacity(uuid,text)'::regprocedure
 WHERE action_id IN('trasversale.11.1','trasversale.11.5');
-- Native callbacks, concurrency, official UI and complete-history replay
-- verified on the candidate before this unapplied resource is registered.
UPDATE private.authorization_actions SET binding_ready=false
 WHERE action_id IN('can_view_settings_orders.7','trasversale.11.1','trasversale.11.2','trasversale.11.3','trasversale.11.4','trasversale.11.5');
COMMIT;
