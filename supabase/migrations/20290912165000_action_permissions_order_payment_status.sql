-- Status is the existing four-valued installment aggregate. No amounts,
-- dates, documents or new accounting calculations are exposed by this grant.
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
CREATE FUNCTION private.authorization_order_payment_status_allowed(_order uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();company uuid;native boolean;policy jsonb;snapshot jsonb;domain boolean;
BEGIN
 SELECT o.company_id,coalesce((private.office_order_rights(o.id)->>'payments')::boolean,false)
 INTO company,native FROM public.orders o WHERE o.id=_order;
 IF company IS NULL THEN RETURN false;END IF;
 IF actor IS NULL THEN RETURN coalesce(native,false);END IF;
 SELECT s.action_permissions INTO policy FROM public.staff_permissions s WHERE s.user_id=actor AND s.company_id=company;
 -- Preserve the native path and its resource scope without a new snapshot.
 IF policy IS NULL OR (coalesce(policy->'actions'->'can_view_order_payment_status.1'->>'decision','inherit')='inherit'
  AND policy->'actions'->'can_view_orders.1'->>'decision' IS DISTINCT FROM 'deny') THEN RETURN coalesce(native,false);END IF;
 snapshot:=private.authorization_build_snapshot(actor,company);
 domain:=private.office_visible_order(_order)
  AND private.authorization_order_allowed(snapshot,company,'can_view_orders.1')
  AND (native OR private.authorization_sedi_grant_eligible(company,actor,'company'));
 RETURN public.authorization_allowed(snapshot,'can_view_order_payment_status.1',company,native,domain,true);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_payment_status_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role;
-- Invoker factory branches need this boolean predicate; it returns no data,
-- accepts no actor/native facts and independently applies the resource scope.
GRANT EXECUTE ON FUNCTION private.authorization_order_payment_status_allowed(uuid) TO authenticated,service_role;

DO $native$
DECLARE entry_oid oid:='public.commessa_stato_incassi(uuid)'::regprocedure;item record;counted integer:=0;clones integer;changed text;
 anchor text:='coalesce((rights->>''payments'')::boolean,false)';
BEGIN
 SELECT count(*) INTO clones FROM pg_proc p WHERE p.pronamespace='private'::regnamespace
  AND p.proname=ANY(ARRAY['commercial_raw_rpc_'||entry_oid::text,'commercial_rls_rpc_'||entry_oid::text]);
 IF clones NOT IN(0,2) THEN RAISE EXCEPTION 'Rami dello stato incassi commessa incompleti.';END IF;
 FOR item IN SELECT p.oid,p.proname,p.prosecdef,p.prosrc,pg_get_functiondef(p.oid) AS definition FROM pg_proc p
  WHERE(p.oid=entry_oid AND clones=0) OR(p.pronamespace='private'::regnamespace
   AND p.proname=ANY(ARRAY['commercial_raw_rpc_'||entry_oid::text,'commercial_rls_rpc_'||entry_oid::text]))
  -- Prima il ramo ristretto: si confronta col corpo ufficiale ancora intatto.
  ORDER BY p.proname DESC LOOP
  IF item.prosecdef IS DISTINCT FROM(item.proname<>'commercial_rls_rpc_'||entry_oid::text)
   OR NOT private.authorization_native_branch_reviewed(item.oid,entry_oid,ARRAY['fe5ac280449f8bc0b1e7b13f33fb5e77'])
   OR(length(item.prosrc)-length(replace(item.prosrc,anchor,'')))/length(anchor)<>1 THEN
   RAISE EXCEPTION 'Sorgente dello stato incassi commessa cambiata.';END IF;
  changed:=replace(item.prosrc,anchor,'private.authorization_order_payment_status_allowed(p_order_id)');
  EXECUTE replace(item.definition,item.prosrc,changed);counted:=counted+1;
 END LOOP;
 IF counted<>(CASE WHEN clones=0 THEN 1 ELSE 2 END) THEN RAISE EXCEPTION 'Rami dello stato incassi commessa non verificati.';END IF;
END $native$;

CREATE FUNCTION private.authorization_order_payment_status_delegate(_company uuid,_scope text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();snapshot jsonb;native boolean;
BEGIN
 IF actor IS NULL OR _scope<>ALL(ARRAY['legacy','company']) THEN RETURN false;END IF;
 snapshot:=private.authorization_build_snapshot(actor,_company);
 native:=public.has_permission_for_company(actor,'can_view_order_payment_status',_company)
  OR public.has_permission_for_company(actor,'can_view_order_amounts',_company);
 RETURN private.authorization_order_allowed(snapshot,_company,'can_view_orders.1')
  AND public.authorization_allowed(snapshot,'can_view_order_payment_status.1',_company,native,
   native OR private.authorization_sedi_grant_eligible(_company,actor,_scope),true);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_payment_status_delegate(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['legacy','company'],delegable=true,
 grant_check='private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure,
 delegation_check='private.authorization_order_payment_status_delegate(uuid,text)'::regprocedure
 WHERE action_id='can_view_order_payment_status.1';

CREATE FUNCTION private.authorization_order_related_validate_policy()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE action text;positive boolean:=false;changed boolean:=TG_OP='INSERT';snapshot jsonb;
BEGIN
 FOREACH action IN ARRAY ARRAY['can_view_order_payment_status.1'] LOOP
  IF NEW.action_permissions->'actions'->action->>'decision'='allow' THEN
   positive:=true;
   IF TG_OP='UPDATE' AND NEW.action_permissions->'actions'->action IS DISTINCT FROM OLD.action_permissions->'actions'->action THEN changed:=true;END IF;
  END IF;
 END LOOP;
 IF NOT positive THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' THEN
  changed:=changed OR NEW.action_permissions->'actions'->'can_view_orders.1' IS DISTINCT FROM OLD.action_permissions->'actions'->'can_view_orders.1'
   OR NEW.can_view_orders IS DISTINCT FROM OLD.can_view_orders OR NEW.can_edit_orders IS DISTINCT FROM OLD.can_edit_orders
   OR NEW.company_id IS DISTINCT FROM OLD.company_id OR NEW.user_id IS DISTINCT FROM OLD.user_id;
 END IF;
 IF NOT changed THEN RETURN NEW;END IF;
 snapshot:=private.authorization_build_snapshot(NEW.user_id,NEW.company_id);
 IF NOT private.authorization_order_allowed(snapshot,NEW.company_id,'can_view_orders.1') THEN
  RAISE EXCEPTION 'Per consultare lo stato incassi o gestire approvazioni devi consentire la consultazione della commessa.' USING ERRCODE='22023';END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_related_validate_policy() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_order_related_validate_policy AFTER INSERT OR UPDATE ON public.staff_permissions
 FOR EACH ROW EXECUTE FUNCTION private.authorization_order_related_validate_policy();
COMMIT;
