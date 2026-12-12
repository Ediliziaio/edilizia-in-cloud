-- Compound measurement, drawing and variation tools retain all native
-- prerequisites. An individual material denial also applies at their real
-- server entrypoints, before any quantity, status or history mutation.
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
REVOKE ALL ON FUNCTION private.authorization_native_unqualified(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.authorization_native_branch_reviewed(oid,oid,text[]) FROM PUBLIC,anon,authenticated,service_role;
-- Only the reviewed native confirmation body calls this owner-only helper.
-- It records actual persisted parent/split rows, never IDs or amounts supplied
-- as an unverified client payload. Ordinary inheritance creates no frame.
CREATE FUNCTION private.authorization_bom_measure_derivation(_company uuid,_order uuid,_parent uuid,_start boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.company_id=_company AND s.user_id=actor
  AND(coalesce(s.action_permissions->'actions'->'can_validate_bom.2'->>'decision','inherit')<>'inherit'
   OR coalesce(s.action_permissions->'actions'->'can_validate_bom.3'->>'decision','inherit')<>'inherit')) THEN RETURN;END IF;
 IF _start THEN
  INSERT INTO private.authorization_bom_commands(backend,transaction_id,actor,company,kind,target,action,version,order_id)
  SELECT pg_backend_pid(),txid_current(),actor,_company,'measure_derived',i.id,'can_validate_bom.3',i.updated_at,i.order_id
  FROM public.order_items i JOIN public.orders o ON o.id=i.order_id AND o.company_id=_company
  WHERE i.order_id=_order AND(i.id=_parent OR i.diviso_da=_parent) ORDER BY i.id FOR UPDATE OF i;
 ELSE
  -- End the whole native iteration even if a callback removed or moved a row.
  DELETE FROM private.authorization_bom_commands c WHERE c.backend=pg_backend_pid()
  AND c.transaction_id=txid_current() AND c.actor=private.authorization_request_actor() AND c.company=_company
  AND c.kind='measure_derived' AND c.action='can_validate_bom.3' AND c.order_id=_order;
 END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_bom_measure_derivation(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_bom_measure_mutation_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE company uuid;
BEGIN
 IF coalesce(OLD.natura_riga,'materiale')<>'materiale' OR(NEW.misure_rilevate IS NOT DISTINCT FROM OLD.misure_rilevate
  AND NEW.misure_da_ordinare IS NOT DISTINCT FROM OLD.misure_da_ordinare AND NEW.misura_forma IS NOT DISTINCT FROM OLD.misura_forma
  AND NEW.misura_tipo IS NOT DISTINCT FROM OLD.misura_tipo AND NEW.measure_status IS NOT DISTINCT FROM OLD.measure_status) THEN RETURN NEW;END IF;
 SELECT o.company_id INTO company FROM public.orders o WHERE o.id=OLD.order_id;
 IF NEW.misure_rilevate IS NOT DISTINCT FROM OLD.misure_rilevate AND NEW.misura_tipo IS NOT DISTINCT FROM OLD.misura_tipo
  AND private.authorization_bom_measure_frame(company,OLD.order_id,OLD.id) THEN RETURN NEW;END IF;
 IF NEW.measure_status='confermato' AND NEW.measure_status IS DISTINCT FROM OLD.measure_status THEN
  PERFORM private.authorization_bom_assert(company,'can_validate_bom.3','item',OLD.id);
 END IF;
 IF NEW.misure_rilevate IS DISTINCT FROM OLD.misure_rilevate OR NEW.misure_da_ordinare IS DISTINCT FROM OLD.misure_da_ordinare
  OR NEW.misura_forma IS DISTINCT FROM OLD.misura_forma OR NEW.misura_tipo IS DISTINCT FROM OLD.misura_tipo
  OR(NEW.measure_status IS DISTINCT FROM OLD.measure_status AND NEW.measure_status IS DISTINCT FROM 'confermato') THEN
  PERFORM private.authorization_bom_assert(company,'can_validate_bom.2','item',OLD.id);
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_bom_measure_mutation_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER aa_authorization_bom_measure BEFORE UPDATE OF misure_rilevate,misure_da_ordinare,misura_forma,misura_tipo,measure_status
 ON public.order_items FOR EACH ROW EXECUTE FUNCTION private.authorization_bom_measure_mutation_guard();

DO $native_fences$
DECLARE item record;wrapper text;suffix text;raw_oid oid;routine record;anchor text;fence text;changed text;
BEGIN
 FOR item IN SELECT * FROM(VALUES
  ('public.misure_conferma(uuid,uuid[])','9f16b9ab3d5f6c8734f73d3c513f925e',E'  select coalesce(f.misure_gioco_posa_mm, 0)',E'  PERFORM private.authorization_bom_assert(v_azienda,''can_validate_bom.3'',''order'',p_order);\n\n'),
  ('public.riga_misure_salva(uuid,jsonb,text,text)','9afc3650b438acd484ac4a14903d66ac',E'  if v_nuove = ''{}''::jsonb then',E'  PERFORM private.authorization_bom_assert(v_azienda,''can_validate_bom.2'',''item'',p_item);\n'),
  ('public.materiali_variazioni_decidi(uuid,uuid[],boolean)','c3e21c13baa4f13a9bdd02f265e6b50c',E'  perform set_config(''app.materiali_sistema'', ''on'', true);',E'  PERFORM private.authorization_bom_assert(azienda,''can_validate_bom.2'',''order'',p_order);\n'),
  ('public.materiale_quantita_da_tavola(uuid,uuid,jsonb,timestamp with time zone,text)','703e3e8aadbd10c914e14f09fd0325b6',E'  select * into articolo from public.order_items',E'  PERFORM private.authorization_bom_assert(azienda,''can_validate_bom.2'',''item'',p_item);\n')
 )v(signature,hash,anchor,fence) LOOP
  SELECT p.prosrc INTO wrapper FROM pg_proc p WHERE p.oid=item.signature::regprocedure;
  suffix:=(regexp_match(wrapper,'commercial_(?:raw|rls|guard)_rpc_([0-9]+)'))[1];
  raw_oid:=CASE WHEN suffix IS NULL THEN item.signature::regprocedure::oid
   ELSE to_regprocedure('private.commercial_raw_rpc_'||suffix||substring(item.signature from '\(.*$'))::oid END;
  IF raw_oid IS NULL THEN RAISE EXCEPTION 'Core composto materiali non riconosciuto.';END IF;
  FOR routine IN SELECT p.oid,p.prosrc,pg_get_functiondef(p.oid) definition FROM pg_proc p
   WHERE p.oid=raw_oid OR(suffix IS NOT NULL AND p.pronamespace='private'::regnamespace
    AND p.proname='commercial_rls_rpc_'||suffix AND p.proargtypes=(SELECT proargtypes FROM pg_proc WHERE oid=raw_oid))
   ORDER BY p.oid=raw_oid LOOP -- prima il ramo ristretto, confrontato col corpo ufficiale intatto
   IF NOT private.authorization_native_branch_reviewed(routine.oid,coalesce(suffix::oid,raw_oid),ARRAY[item.hash]) OR(length(routine.prosrc)-length(replace(routine.prosrc,item.anchor,'')))/length(item.anchor)<>1 THEN
    RAISE EXCEPTION 'Sorgente composta materiali cambiata.';END IF;
   changed:=replace(routine.prosrc,item.anchor,item.fence||item.anchor);
   IF item.signature='public.misure_conferma(uuid,uuid[])' AND routine.oid=raw_oid THEN
    anchor:=E'    update public.order_items oi\n       set measure_status =';
    IF(length(changed)-length(replace(changed,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'Confine derivazione misure cambiato.';END IF;
    changed:=replace(changed,anchor,E'    PERFORM private.authorization_bom_measure_derivation(v_azienda,p_order,r.id,true);\n\n'||anchor);
    anchor:='    v_confermate := v_confermate + 1;';
    IF(length(changed)-length(replace(changed,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'Fine derivazione misure cambiata.';END IF;
    changed:=replace(changed,anchor,E'    PERFORM private.authorization_bom_measure_derivation(v_azienda,p_order,r.id,false);\n\n'||anchor);
   END IF;
   EXECUTE replace(routine.definition,routine.prosrc,changed);
   IF item.signature='public.misure_conferma(uuid,uuid[])' AND routine.oid=raw_oid THEN
    EXECUTE regexp_replace(replace(routine.definition,routine.prosrc,changed),'FUNCTION [^(]+\(', 'FUNCTION private.authorization_bom_confirm_native(');
   END IF;
  END LOOP;
 END LOOP;
END $native_fences$;
REVOKE ALL ON FUNCTION private.authorization_bom_confirm_native(uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
-- Source/version wrapper for the compound confirmation when an individual
-- material rule exists. Native can_validate_bom remains required by its core.
CREATE FUNCTION public.authorization_bom_confirm_measurements(_order uuid,_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();parent public.orders;entry jsonb;item public.order_items;ids uuid[]:='{}';
BEGIN
 IF actor IS NULL OR _order IS NULL OR jsonb_typeof(_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(_rows) NOT BETWEEN 1 AND 1000 THEN
  RAISE EXCEPTION 'Conferma misure non valida.' USING ERRCODE='22023';END IF;
 SELECT o.* INTO parent FROM public.orders o WHERE o.id=_order AND o.deleted_at IS NULL;
 IF parent.id IS NULL OR NOT public.materiali_utente_in_azienda(parent.company_id) OR public.utente_bloccato()
 OR NOT private.office_visible_order(_order) OR public.commercial_row_access(parent.company_id,to_jsonb(parent),'edit') IS NOT TRUE THEN
  RAISE EXCEPTION 'Fonte delle misure non autorizzata.' USING ERRCODE='42501';END IF;
 PERFORM private.authorization_orders_lock(parent.company_id,actor);
 PERFORM private.authorization_bom_assert(parent.company_id,'can_validate_bom.3','order',_order);
 FOR entry IN SELECT value FROM jsonb_array_elements(_rows) ORDER BY value->>'id' LOOP
  IF jsonb_typeof(entry) IS DISTINCT FROM 'object' OR NOT(entry?'id' AND entry?'version')
   OR EXISTS(SELECT 1 FROM jsonb_object_keys(entry)k WHERE k<>ALL(ARRAY['id','version']))
   OR(entry->>'id')::uuid=ANY(ids) THEN RAISE EXCEPTION 'Posizione misura non valida.' USING ERRCODE='22023';END IF;
  SELECT i.* INTO item FROM public.order_items i WHERE i.id=(entry->>'id')::uuid AND i.order_id=_order AND i.diviso_da IS NULL FOR UPDATE;
  IF item.id IS NULL OR public.commercial_row_access(parent.company_id,to_jsonb(item),'edit') IS NOT TRUE THEN
   RAISE EXCEPTION 'Posizione misura non autorizzata.' USING ERRCODE='42501';END IF;
  IF item.updated_at IS DISTINCT FROM(entry->>'version')::timestamptz THEN
   RAISE EXCEPTION 'Misure cambiate. Rileggi prima di confermare.' USING ERRCODE='PT409';END IF;
  ids:=array_append(ids,item.id);
 END LOOP;
 RETURN private.authorization_bom_confirm_native(_order,ids);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_bom_confirm_measurements(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_bom_confirm_measurements(uuid,jsonb) TO authenticated;
COMMIT;
