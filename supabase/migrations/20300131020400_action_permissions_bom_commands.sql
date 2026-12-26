-- Finite BOM commands reuse the reviewed native bodies. No role, global
-- permission predicate, commercial factory or purchasing workflow is changed.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
-- Forma verificata dei rami nativi dopo 20290823151000_ristretti_ufficio_passaggi_interni (main,
-- in produzione dal 07/12/2026): nei rami ristretti le chiamate agli aiuti chiusi sono diventate
-- private.<aiuto>( e, per le funzioni senza dati di vendita, l'ingresso manda i ristretti al corpo
-- ufficiale. Queste funzioni riportano un sorgente alla forma già verificata: le impronte restano
-- quelle riviste e un cambiamento vero ferma ancora la migrazione. Solo proprietario, nessun GRANT;
-- identiche in ogni migrazione che le usa (CREATE OR REPLACE).
-- Corpo: le chiamate senza prefisso di schema (public.x( / private.x( / x( sono la stessa forma).
CREATE OR REPLACE FUNCTION private.authorization_native_unqualified(_source text)
RETURNS text LANGUAGE sql IMMUTABLE STRICT SET search_path=''
AS $function$
 SELECT regexp_replace(_source,'(public|private)\.([a-z_][a-z0-9_]*)\(','\2(','g')
$function$;
-- Un ramo della funzione _entry vale come verificato se ha una delle impronte riviste, oppure
-- se è il ramo ristretto e coincide, a meno del prefisso delle chiamate, con il corpo ufficiale
-- della stessa funzione che ha una delle impronte riviste. Nient'altro passa.
CREATE OR REPLACE FUNCTION private.authorization_native_branch_reviewed(_routine oid,_entry oid,_hashes text[])
RETURNS boolean LANGUAGE sql STABLE STRICT SET search_path=''
AS $function$
 SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_proc r WHERE r.oid=_routine AND md5(r.prosrc)=ANY(_hashes))
  OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc i
   JOIN pg_catalog.pg_proc w ON w.pronamespace='private'::regnamespace AND w.proname='commercial_raw_rpc_'||_entry::text
    AND w.proargtypes=i.proargtypes AND w.prosecdef AND md5(w.prosrc)=ANY(_hashes)
   WHERE i.oid=_routine AND i.pronamespace='private'::regnamespace AND i.proname='commercial_rls_rpc_'||_entry::text AND NOT i.prosecdef
    AND private.authorization_native_unqualified(i.prosrc)=private.authorization_native_unqualified(w.prosrc))
$function$;
-- Quando un testo costruito dal corpo ufficiale va scritto nel ramo ristretto: le chiamate che
-- nel ramo ristretto erano già passaggi interni private.<aiuto>( restano tali, con la stessa
-- regola di 20290823151000 (qualificate public. o senza schema). Il resto del testo non cambia.
CREATE OR REPLACE FUNCTION private.authorization_native_requalify(_source text,_restricted text)
RETURNS text LANGUAGE plpgsql IMMUTABLE STRICT SET search_path=''
AS $function$
DECLARE helper text;result text:=_source;
BEGIN
 FOR helper IN SELECT DISTINCT m[1] FROM regexp_matches(_restricted,'private\.([a-z_][a-z0-9_]*)\(','g') m
  WHERE m[1] !~ '^(commercial_|authorization_)' LOOP
  result:=regexp_replace(result,'(^|[^[:alnum:]_.])(public\.)?'||helper||'\(','\1private.'||helper||'(','g');
 END LOOP;
 RETURN result;
END;
$function$;
REVOKE ALL ON FUNCTION private.authorization_native_unqualified(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.authorization_native_branch_reviewed(oid,oid,text[]) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.authorization_native_requalify(text,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE UNLOGGED TABLE private.authorization_bom_commands(
 backend integer NOT NULL,transaction_id bigint NOT NULL,actor uuid NOT NULL,company uuid NOT NULL,
 kind text NOT NULL,target uuid NOT NULL,action text NOT NULL,version timestamptz,order_id uuid,
 PRIMARY KEY(backend,transaction_id,actor,kind,target,action));
ALTER TABLE private.authorization_bom_commands ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.authorization_bom_commands FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_bom_frame(_company uuid,_kind text,_target uuid,_action text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT EXISTS(SELECT 1 FROM private.authorization_bom_commands c WHERE c.backend=pg_backend_pid() AND c.transaction_id=txid_current()
 AND c.actor=private.authorization_request_actor() AND c.company=_company AND c.kind=_kind AND c.target=_target AND c.action=_action);
$fn$;
REVOKE ALL ON FUNCTION private.authorization_bom_frame(uuid,text,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_bom_frame(uuid,text,uuid,text) TO authenticated,service_role;
CREATE FUNCTION private.authorization_bom_measure_frame(_company uuid,_order uuid,_item uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT EXISTS(SELECT 1 FROM private.authorization_bom_commands c WHERE c.backend=pg_backend_pid() AND c.transaction_id=txid_current()
 AND c.actor=private.authorization_request_actor() AND c.company=_company AND c.order_id=_order
 AND c.kind='measure_derived' AND c.target=_item AND c.action='can_validate_bom.3');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_bom_measure_frame(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_bom_assert(_company uuid,_action text,_kind text,_target uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();policy jsonb;context jsonb;parent public.orders;resource jsonb;target_order uuid;
BEGIN
 IF actor IS NULL OR private.authorization_target_is_administrator(_company,actor) THEN RETURN;END IF;
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s WHERE s.company_id=_company AND s.user_id=actor;
 IF _action IN('can_validate_bom.2','can_validate_bom.3','can_validate_bom.4') AND(
  policy->'can_validate_bom.1'->>'decision'='deny' OR policy->'can_view_orders.1'->>'decision'='deny') THEN
  RAISE EXCEPTION 'Consenti la consultazione dei materiali e della commessa prima di verificarli.' USING ERRCODE='42501';END IF;
 IF coalesce(policy->_action->>'decision','inherit')='inherit' THEN RETURN;END IF;
 IF private.authorization_bom_frame(_company,_kind,_target,_action) THEN RETURN;END IF;
 PERFORM private.authorization_orders_lock(_company,actor);
 context:=private.authorization_bom_context(actor,_company);
 IF NOT private.authorization_bom_allowed(context,_company,_action) THEN
  RAISE EXCEPTION 'Azione sui materiali non autorizzata.' USING ERRCODE='42501';END IF;
 IF policy->_action->>'decision'='allow' AND _kind IN('item','phase','order') THEN
  IF _kind='item' THEN SELECT i.order_id,to_jsonb(i) INTO target_order,resource FROM public.order_items i WHERE i.id=_target;
  ELSIF _kind='phase' THEN SELECT f.order_id,to_jsonb(f) INTO target_order,resource FROM public.order_work_phases f WHERE f.id=_target;
  ELSE target_order:=_target;END IF;
  SELECT o.* INTO parent FROM public.orders o WHERE o.id=target_order AND o.company_id=_company AND o.deleted_at IS NULL;
  IF parent.id IS NULL OR NOT coalesce((context->'companies'->_company::text->>'order_read_allowed')::boolean,false)
   OR NOT private.office_visible_order(parent.id) OR public.commercial_row_access(_company,to_jsonb(parent),'edit') IS NOT TRUE
   OR(resource IS NOT NULL AND public.commercial_row_access(_company,resource,'edit') IS NOT TRUE) THEN
   RAISE EXCEPTION 'Fonte dei materiali non autorizzata.' USING ERRCODE='42501';END IF;
 END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_bom_assert(uuid,text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_bom_assert(uuid,text,text,uuid) TO authenticated,service_role;

-- Guard the same physical mutations, including writes reached through an old
-- native entrypoint. Inherited/no-op updates do not build a snapshot.
CREATE FUNCTION private.authorization_bom_mutation_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE company uuid;action text;target_kind text;target_id uuid;
BEGIN
 IF TG_RELID='public.order_items'::regclass THEN
  IF coalesce(OLD.natura_riga,'materiale')<>'materiale' THEN RETURN NEW;END IF;
  IF NEW.quantity IS NOT DISTINCT FROM OLD.quantity AND NEW.specifiche IS NOT DISTINCT FROM OLD.specifiche THEN RETURN NEW;END IF;
  SELECT o.company_id INTO company FROM public.orders o WHERE o.id=OLD.order_id;
  IF NEW.specifiche IS NOT DISTINCT FROM OLD.specifiche AND private.authorization_bom_measure_frame(company,OLD.order_id,OLD.id) THEN RETURN NEW;END IF;
  action:='can_validate_bom.2';target_kind:='item';target_id:=OLD.id;
 ELSIF TG_RELID='public.materiali_fasi_validazione'::regclass THEN
  IF NEW.stato IS NOT DISTINCT FROM OLD.stato THEN RETURN NEW;END IF;
  company:=OLD.company_id;target_kind:='phase';target_id:=OLD.phase_id;
  action:=CASE WHEN NEW.stato='validata' THEN 'can_validate_bom.3'
   WHEN NEW.stato='bozza' AND OLD.stato IN('da_validare','validata') THEN 'can_validate_bom.4' END;
 ELSE
  company:=CASE WHEN TG_OP='UPDATE' THEN OLD.company_id ELSE NEW.company_id END;target_kind:='decomposition';target_id:=NEW.id;
  IF TG_OP='UPDATE' AND OLD.origine IN('ai','standard') AND NEW.origine IS DISTINCT FROM OLD.origine THEN action:='can_validate_bom.5';
  ELSIF NEW.attiva AND NEW.origine IN('ai','standard') AND(TG_OP='INSERT' OR NOT coalesce(OLD.attiva,false)) THEN action:='can_validate_bom.5';
  ELSE RETURN NEW;END IF;
 END IF;
 IF action IS NOT NULL THEN PERFORM private.authorization_bom_assert(company,action,target_kind,target_id);END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_bom_mutation_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER aa_authorization_bom_item BEFORE UPDATE OF quantity,specifiche ON public.order_items FOR EACH ROW EXECUTE FUNCTION private.authorization_bom_mutation_guard();
CREATE TRIGGER aa_authorization_bom_state BEFORE UPDATE ON public.materiali_fasi_validazione FOR EACH ROW EXECUTE FUNCTION private.authorization_bom_mutation_guard();
CREATE TRIGGER aa_authorization_bom_decomposition BEFORE INSERT OR UPDATE ON public.scomposizioni_voce FOR EACH ROW EXECUTE FUNCTION private.authorization_bom_mutation_guard();

-- Reviewed technical core, unchanged except the coarse capability predicate.
-- Both existing factory branches get the denial fence; the owner-only clone
-- is reachable solely through the finite target/version/source command below.
DO $technical_cores$
DECLARE item record;wrapper text;suffix text;raw_oid oid;routine record;body text;changed text;definition text;clone_definition text;anchor text;predicate text;fence text;
BEGIN
 FOR item IN SELECT * FROM(VALUES
 ('public.materiali_tecnico_aggiorna(uuid,numeric,text)','f791616a98cfbc89a8f26bbf7b21becc','private.authorization_bom_item_native'),
 ('public.materiali_fase_cambia_stato(uuid,text,text)','6fb2943dc8eccb48c3fc4a670ff58645','private.authorization_bom_phase_native'))v(signature,hash,clone) LOOP
  SELECT p.prosrc INTO wrapper FROM pg_proc p WHERE p.oid=item.signature::regprocedure;
  suffix:=(regexp_match(wrapper,'commercial_(?:raw|rls|guard)_rpc_([0-9]+)'))[1];
  raw_oid:=CASE WHEN suffix IS NULL THEN item.signature::regprocedure::oid
   ELSE to_regprocedure('private.commercial_raw_rpc_'||suffix||substring(item.signature from '\(.*$'))::oid END;
  IF raw_oid IS NULL THEN RAISE EXCEPTION 'Core materiali nativo non riconosciuto.';END IF;
  SELECT p.prosrc,pg_get_functiondef(p.oid) INTO body,definition FROM pg_proc p WHERE p.oid=raw_oid AND p.prosecdef;
  IF body IS NULL OR md5(body)<>item.hash THEN RAISE EXCEPTION 'Sorgente nativa materiali cambiata.';END IF;
  IF item.clone='private.authorization_bom_item_native' THEN
   anchor:='public.materiali_puo(''can_validate_bom'', r.company_id)';
   predicate:='('||anchor||' OR private.authorization_bom_frame(r.company_id,''item'',p_item,''can_validate_bom.2''))';
   fence:=E'  PERFORM private.authorization_bom_assert(r.company_id,''can_validate_bom.2'',''item'',p_item);\n';
   IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'Predicato tecnico materiali cambiato.';END IF;
   changed:=replace(body,anchor,predicate);
   anchor:='  if not '||predicate||' then';
   IF strpos(changed,anchor)=0 THEN RAISE EXCEPTION 'Confine tecnico materiali cambiato.';END IF;
   changed:=replace(changed,anchor,fence||anchor);
  ELSE
   anchor:='public.materiali_puo(''can_validate_bom'', fase.company_id)';
   IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>3 THEN RAISE EXCEPTION 'Predicati stato materiali cambiati.';END IF;
   predicate:='('||anchor||' OR private.authorization_bom_frame(fase.company_id,''phase'',p_phase,''can_validate_bom.''||CASE p_azione WHEN ''valida'' THEN ''3'' WHEN ''rimanda'' THEN ''4'' ELSE ''2'' END))';
   changed:=replace(body,anchor,predicate);
   anchor:='  perform set_config(''app.materiali_transizione'', ''on'', true);';
   fence:=E'  PERFORM private.authorization_bom_assert(fase.company_id,''can_validate_bom.''||CASE p_azione WHEN ''valida'' THEN ''3'' WHEN ''rimanda'' THEN ''4'' ELSE ''2'' END,''phase'',p_phase);\n';
   IF(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'Confine stato materiali cambiato.';END IF;
   changed:=replace(changed,anchor,fence||anchor);
  END IF;
  clone_definition:=replace(definition,body,changed);
  clone_definition:=regexp_replace(clone_definition,'FUNCTION [^(]+\(', 'FUNCTION '||item.clone||'(');
  EXECUTE clone_definition;
  FOR routine IN SELECT p.oid,p.prosrc,pg_get_functiondef(p.oid) definition FROM pg_proc p
   WHERE p.oid=raw_oid OR(suffix IS NOT NULL AND p.pronamespace='private'::regnamespace
    AND p.proname='commercial_rls_rpc_'||suffix AND p.proargtypes=(SELECT proargtypes FROM pg_proc WHERE oid=raw_oid))
   ORDER BY p.oid=raw_oid LOOP -- prima il ramo ristretto, confrontato col corpo ufficiale intatto
   IF NOT private.authorization_native_branch_reviewed(routine.oid,coalesce(suffix::oid,raw_oid),ARRAY[item.hash]) THEN RAISE EXCEPTION 'Ramo nativo materiali cambiato.';END IF;
   -- Nel ramo ristretto restano i passaggi interni private.<aiuto> di 20290823151000.
   EXECUTE replace(routine.definition,routine.prosrc,CASE WHEN routine.oid=raw_oid THEN changed ELSE private.authorization_native_requalify(changed,routine.prosrc) END);
  END LOOP;
 END LOOP;
END $technical_cores$;
REVOKE ALL ON FUNCTION private.authorization_bom_item_native(uuid,numeric,text),private.authorization_bom_phase_native(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;

DO $native_guards$
DECLARE body text;definition text;anchor text;changed text;
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) INTO body,definition FROM pg_proc p WHERE p.oid='public.materiali_riga_proteggi()'::regprocedure;
 anchor:='public.materiali_puo(''can_validate_bom'', azienda)';
 IF md5(body)<>'94e0cfd614f116e77b8670c728aa1295' OR(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'Guardia nativa materiali cambiata.';END IF;
 changed:=replace(body,anchor,'('||anchor||' OR private.authorization_bom_frame(azienda,''item'',NEW.id,''can_validate_bom.2''))');
 EXECUTE replace(definition,body,changed);
 SELECT p.prosrc,pg_get_functiondef(p.oid) INTO body,definition FROM pg_proc p WHERE p.oid='public.scomposizione_approvazione()'::regprocedure;
 anchor:='public.materiali_puo(''can_validate_bom'', new.company_id)';
 IF md5(body)<>'43969c73b6452785d32069750fd09693' OR(length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'Guardia nativa scomposizione cambiata.';END IF;
 changed:=replace(body,anchor,'('||anchor||' OR private.authorization_bom_frame(NEW.company_id,''decomposition'',NEW.id,''can_validate_bom.5''))');
 EXECUTE replace(definition,body,changed);
END $native_guards$;

CREATE FUNCTION public.authorization_bom_command(_kind text,_target uuid,_action text,_version timestamptz,_payload jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();company uuid;target_order uuid;version timestamptz;row_data jsonb;order_data jsonb;context jsonb;action text;rule jsonb;framed boolean:=false;result public.materiali_fasi_validazione;
BEGIN
 IF actor IS NULL OR _target IS NULL OR _kind IS NULL OR _action IS NULL OR jsonb_typeof(_payload) IS DISTINCT FROM 'object' OR NOT(
  _kind='phase' AND _action IN('invia_validazione','valida','rimanda') OR _kind='item' AND _action='aggiorna' OR _kind='decomposition' AND _action='approva') THEN
  RAISE EXCEPTION 'Comando materiali non valido.' USING ERRCODE='22023';END IF;
 IF _kind='phase' THEN
  SELECT f.company_id,f.order_id,to_jsonb(f) INTO company,target_order,row_data FROM public.order_work_phases f WHERE f.id=_target FOR UPDATE;
  IF FOUND THEN SELECT v.updated_at INTO version FROM public.materiali_fasi_validazione v WHERE v.phase_id=_target FOR UPDATE;END IF;
 ELSIF _kind='item' THEN
  SELECT o.company_id,i.order_id,i.updated_at,to_jsonb(i) INTO company,target_order,version,row_data FROM public.order_items i JOIN public.orders o ON o.id=i.order_id WHERE i.id=_target AND i.natura_riga='materiale' FOR UPDATE OF i;
 ELSE
  SELECT s.company_id,s.updated_at,to_jsonb(s) INTO company,version,row_data FROM public.scomposizioni_voce s WHERE s.id=_target AND s.origine IN('ai','standard') AND NOT s.attiva FOR UPDATE;
 END IF;
 IF company IS NULL OR NOT public.materiali_utente_in_azienda(company) OR public.utente_bloccato() THEN
  RAISE EXCEPTION 'Materiale o proposta non disponibile.' USING ERRCODE='42501';END IF;
 IF target_order IS NOT NULL THEN
  SELECT to_jsonb(o) INTO order_data FROM public.orders o WHERE o.id=target_order AND o.company_id=company AND o.deleted_at IS NULL;
  IF order_data IS NULL OR NOT private.office_visible_order(target_order)
  OR public.commercial_row_access(company,order_data,'edit') IS NOT TRUE OR public.commercial_row_access(company,row_data,'edit') IS NOT TRUE THEN
   RAISE EXCEPTION 'Fonte dei materiali non autorizzata.' USING ERRCODE='42501';END IF;
 END IF;
 PERFORM private.authorization_orders_lock(company,actor);
 IF version IS DISTINCT FROM _version THEN RAISE EXCEPTION 'Materiali cambiati. Rileggi prima di procedere.' USING ERRCODE='PT409';END IF;
 action:='can_validate_bom.'||CASE WHEN _kind='decomposition' THEN '5' WHEN _action='valida' THEN '3' WHEN _action='rimanda' THEN '4' ELSE '2' END;
 context:=private.authorization_bom_context(actor,company);
 IF target_order IS NOT NULL AND coalesce((context->'companies'->company::text->>'order_read_allowed')::boolean,true) IS NOT TRUE THEN
  RAISE EXCEPTION 'Consultazione della commessa non autorizzata.' USING ERRCODE='42501';END IF;
 IF NOT private.authorization_bom_allowed(context,company,action) THEN RAISE EXCEPTION 'Azione sui materiali non autorizzata.' USING ERRCODE='42501';END IF;
 rule:=context->'companies'->company::text->'policy'->action;
 IF rule->>'decision'='allow' THEN
  INSERT INTO private.authorization_bom_commands VALUES(pg_backend_pid(),txid_current(),actor,company,_kind,_target,action,_version,target_order);framed:=true;
 END IF;
 IF _kind='phase' THEN
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(_payload)key WHERE key<>'nota') THEN RAISE EXCEPTION 'Campi comando materiali non validi.' USING ERRCODE='22023';END IF;
  result:=private.authorization_bom_phase_native(_target,_action,_payload->>'nota');
 ELSIF _kind='item' THEN
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(_payload)key WHERE key<>ALL(ARRAY['quantita','specifiche'])) THEN RAISE EXCEPTION 'Campi tecnici non supportati.' USING ERRCODE='22023';END IF;
  PERFORM private.authorization_bom_item_native(_target,CASE WHEN _payload?'quantita' THEN (_payload->>'quantita')::numeric ELSE(row_data->>'quantity')::numeric END,_payload->>'specifiche');
 ELSE
  IF _payload<>'{}'::jsonb THEN RAISE EXCEPTION 'L’approvazione non modifica la proposta.' USING ERRCODE='22023';END IF;
  UPDATE public.scomposizioni_voce SET attiva=true WHERE id=_target;
 END IF;
 IF framed THEN DELETE FROM private.authorization_bom_commands c WHERE c.backend=pg_backend_pid() AND c.transaction_id=txid_current() AND c.actor=private.authorization_request_actor() AND c.kind=_kind AND c.target=_target;END IF;
 RETURN jsonb_build_object('id',_target,'stato',result.stato);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_bom_command(text,uuid,text,timestamptz,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_bom_command(text,uuid,text,timestamptz,jsonb) TO authenticated;
COMMIT;
