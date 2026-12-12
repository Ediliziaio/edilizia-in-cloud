-- Magazzino: sei azioni finite (consultare, carico, scarico, trasferimento,
-- rettifica, catalogo). Base del dominio, come 20290913250000 per i materiali:
-- idoneità, contesto e decisione. Nessun aggancio è attivo qui: i comandi
-- nativi e le letture si legano in migrazioni successive, dopo le prove.
--
-- I controlli nativi restano identici e restano il tetto: can_view_warehouse
-- e can_edit_warehouse (warehouse_access_v2, warehouse_can_write_v4) e il
-- deposito consentito (warehouse_location_allowed_v3). Un'azione consentita
-- qui non apre mai un magazzino che il nativo non apre.
--
-- Diversamente dai materiali, il magazzino vale anche per l'amministratore
-- d'azienda con accesso multi-azienda (warehouse_location_allowed_v3 lo
-- ammette): l'idoneità non pretende l'azienda principale del profilo.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_magazzino_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_magazzino_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_magazzino_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT private.authorization_magazzino_read_eligible(_company,_actor,_scope)
 AND NOT coalesce((SELECT s.sola_lettura FROM public.staff_permissions s WHERE s.company_id=_company AND s.user_id=_actor),false);
$fn$;
REVOKE ALL ON FUNCTION private.authorization_magazzino_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_magazzino_read_eligible(uuid,uuid,text)'::regprocedure WHERE action_id='can_view_warehouse.1';
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_magazzino_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id=ANY(ARRAY['can_view_warehouse.2','can_view_warehouse.3','can_view_warehouse.4','can_view_warehouse.5','can_view_warehouse.6']);
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_view_warehouse.%' AND grant_check IS NOT NULL)<>6 THEN
  RAISE EXCEPTION 'Magazzino: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

CREATE FUNCTION private.authorization_magazzino_context(_actor uuid,_company uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE entry record;companies jsonb:='{}';
BEGIN
 IF _actor IS NULL THEN RETURN NULL;END IF;
 FOR entry IN SELECT s.company_id,s.action_permissions->'actions' AS policy FROM public.staff_permissions s
 WHERE s.user_id=_actor AND(_company IS NULL OR s.company_id=_company)
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM unnest(ARRAY['can_view_warehouse.1','can_view_warehouse.2','can_view_warehouse.3','can_view_warehouse.4','can_view_warehouse.5','can_view_warehouse.6'])a
  WHERE coalesce(s.action_permissions->'actions'->a->>'decision','inherit')<>'inherit') LOOP
  companies:=companies||jsonb_build_object(entry.company_id::text,jsonb_build_object('policy',entry.policy,
   'read_eligible',private.authorization_magazzino_read_eligible(entry.company_id,_actor,'company'),
   'view_source',coalesce(public.has_permission_for_company(_actor,'can_view_warehouse',entry.company_id),false),
   'edit_source',coalesce(public.has_permission_for_company(_actor,'can_edit_warehouse',entry.company_id),false),
   'write_eligible',private.authorization_magazzino_eligible(entry.company_id,_actor,'company')));
 END LOOP;
 IF companies='{}' THEN RETURN NULL;END IF;
 RETURN jsonb_build_object('actor',_actor,'snapshot',private.authorization_build_snapshot(_actor,_company),'companies',companies);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_magazzino_context(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_magazzino_read_context()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_magazzino_context(private.authorization_request_actor(),NULL) $fn$;
REVOKE ALL ON FUNCTION public.authorization_magazzino_read_context() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_magazzino_read_context() TO authenticated,service_role;

-- Decisione: «eredita» lascia decidere il nativo. Una regola esplicita può
-- solo restringere: senza la fonte nativa (consultare o modificare) nessuna
-- azione passa, e le scritture pretendono che la consultazione non sia negata.
CREATE FUNCTION private.authorization_magazzino_allowed(_context jsonb,_company uuid,_action text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE entry jsonb:=_context->'companies'->_company::text;rule jsonb;lettura boolean;domain boolean;
BEGIN
 IF _action IS NULL OR _action<>ALL(ARRAY['can_view_warehouse.1','can_view_warehouse.2','can_view_warehouse.3','can_view_warehouse.4','can_view_warehouse.5','can_view_warehouse.6']) THEN RETURN false;END IF;
 IF entry IS NULL THEN RETURN true;END IF;
 lettura:=_action='can_view_warehouse.1';
 IF NOT lettura AND entry->'policy'->'can_view_warehouse.1'->>'decision'='deny' THEN RETURN false;END IF;
 rule:=entry->'policy'->_action;
 IF coalesce(rule->>'decision','inherit')='inherit' THEN RETURN true;END IF;
 IF NOT coalesce((entry->>CASE WHEN lettura THEN 'view_source' ELSE 'edit_source' END)::boolean,false) THEN RETURN false;END IF;
 domain:=coalesce((entry->>CASE WHEN lettura THEN 'read_eligible' ELSE 'write_eligible' END)::boolean,false);
 RETURN public.authorization_allowed(_context->'snapshot',_action,_company,true,domain,true);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_magazzino_allowed(jsonb,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
-- Nessun aggancio attivo: i comandi nativi (carico, scarico, trasferimento,
-- rettifica, catalogo) e le letture si legano dopo le prove complete.
COMMIT;
