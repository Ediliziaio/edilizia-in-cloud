-- Firma elettronica (FEA): cinque azioni finite (consultare pratiche,
-- preparare la richiesta, inviarla, consultare esito e documento firmato,
-- annullare). Base del dominio: idoneità, contesto e decisione. Gli agganci
-- sono in 20290914111000 e nelle edge function (_shared/authorizationFirma.ts).
--
-- Fonti native:
--  - consultare (.1, .4): can_view_firma_elettronica, l'area FEA;
--  - preparare, inviare, annullare (.2, .3, .5): nessuna fonte di area. Oggi
--    chi manda un documento in firma lo decide il permesso del documento
--    (preventivi, commesse…), controllato dalla edge function. Qui la fonte è
--    «vero»: una regola esplicita può solo togliere, mai aggiungere.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_firma_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_firma_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_firma_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT private.authorization_firma_read_eligible(_company,_actor,_scope)
 AND NOT coalesce((SELECT s.sola_lettura FROM public.staff_permissions s WHERE s.company_id=_company AND s.user_id=_actor),false);
$fn$;
REVOKE ALL ON FUNCTION private.authorization_firma_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_firma_read_eligible(uuid,uuid,text)'::regprocedure WHERE action_id=ANY(ARRAY['can_view_firma_elettronica.1','can_view_firma_elettronica.4']);
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_firma_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id=ANY(ARRAY['can_view_firma_elettronica.2','can_view_firma_elettronica.3','can_view_firma_elettronica.5']);
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_view_firma_elettronica.%' AND grant_check IS NOT NULL)<>5 THEN
  RAISE EXCEPTION 'Firma elettronica: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

CREATE FUNCTION private.authorization_firma_context(_actor uuid,_company uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE entry record;companies jsonb:='{}';
BEGIN
 IF _actor IS NULL THEN RETURN NULL;END IF;
 FOR entry IN SELECT s.company_id,s.action_permissions->'actions' AS policy FROM public.staff_permissions s
 WHERE s.user_id=_actor AND(_company IS NULL OR s.company_id=_company)
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM unnest(ARRAY['can_view_firma_elettronica.1','can_view_firma_elettronica.2','can_view_firma_elettronica.3','can_view_firma_elettronica.4','can_view_firma_elettronica.5'])a
  WHERE coalesce(s.action_permissions->'actions'->a->>'decision','inherit')<>'inherit') LOOP
  companies:=companies||jsonb_build_object(entry.company_id::text,jsonb_build_object('policy',entry.policy,
   'read_eligible',private.authorization_firma_read_eligible(entry.company_id,_actor,'company'),
   'view_source',coalesce(public.has_permission_for_company(_actor,'can_view_firma_elettronica',entry.company_id),false),
   'edit_source',true,
   'write_eligible',private.authorization_firma_eligible(entry.company_id,_actor,'company')));
 END LOOP;
 IF companies='{}' THEN RETURN NULL;END IF;
 RETURN jsonb_build_object('actor',_actor,'snapshot',private.authorization_build_snapshot(_actor,_company),'companies',companies);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_firma_context(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_firma_read_context()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_firma_context(private.authorization_request_actor(),NULL) $fn$;
REVOKE ALL ON FUNCTION public.authorization_firma_read_context() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_firma_read_context() TO authenticated,service_role;

-- Decisione: «eredita» lascia decidere il nativo. Una regola esplicita può
-- solo restringere: senza la fonte nativa (consultare o modificare) nessuna
-- azione passa, e le scritture pretendono che la consultazione non sia negata.
CREATE FUNCTION private.authorization_firma_allowed(_context jsonb,_company uuid,_action text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE entry jsonb:=_context->'companies'->_company::text;rule jsonb;lettura boolean;domain boolean;
BEGIN
 IF _action IS NULL OR _action<>ALL(ARRAY['can_view_firma_elettronica.1','can_view_firma_elettronica.2','can_view_firma_elettronica.3','can_view_firma_elettronica.4','can_view_firma_elettronica.5']) THEN RETURN false;END IF;
 IF entry IS NULL THEN RETURN true;END IF;
 lettura:=_action IN('can_view_firma_elettronica.1','can_view_firma_elettronica.4');
 IF NOT lettura AND entry->'policy'->'can_view_firma_elettronica.1'->>'decision'='deny' THEN RETURN false;END IF;
 rule:=entry->'policy'->_action;
 IF coalesce(rule->>'decision','inherit')='inherit' THEN RETURN true;END IF;
 IF NOT coalesce((entry->>CASE WHEN lettura THEN 'view_source' ELSE 'edit_source' END)::boolean,false) THEN RETURN false;END IF;
 domain:=coalesce((entry->>CASE WHEN lettura THEN 'read_eligible' ELSE 'write_eligible' END)::boolean,false);
 RETURN public.authorization_allowed(_context->'snapshot',_action,_company,true,domain,true);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_firma_allowed(jsonb,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
-- Nessun aggancio attivo: scritture e letture si legano dopo le prove complete.
COMMIT;
