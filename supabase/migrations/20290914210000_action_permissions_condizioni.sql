-- Condizioni contrattuali (Impostazioni → Condizioni): quattro azioni.
--
-- Fonte nativa: can_view_condizioni / can_manage_condizioni, che restano il tetto.
--   condizioni_clausole, condizioni_modelli:
--     inserimento                              → .2 creare
--     attiva/attivo cambiato, cancellazione     → .4 archiviare
--     ogni altra modifica                       → .3 modificare
--     il solo «predefinito» spento sugli altri modelli, quando se ne salva uno
--     predefinito, è parte del salvataggio: basta .2 o .3.
--   lettura delle tre tabelle (le versioni attraverso il modello) → .1 consultare.
-- La versione e la fotografia le scrive il trigger del modello: restano esenti.
-- «Riscrivere le condizioni del singolo documento» (can_riscrivere_condizioni.1)
-- vive nel documento commerciale: qui solo l'idoneità del catalogo, il «nega» lo
-- applica l'interfaccia (puoRiscrivereLeCondizioni).
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_condizioni_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_condizioni_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_condizioni_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'can_view_condizioni.%' OR action_id='can_riscrivere_condizioni.1';
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE (action_id LIKE 'can_view_condizioni.%' OR action_id='can_riscrivere_condizioni.1') AND grant_check IS NOT NULL)<>5 THEN
  RAISE EXCEPTION 'Condizioni: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole esplicite dell'utente nell'azienda, solo se non è amministratore
-- e ne ha almeno una sulle sue 4 azioni.
CREATE FUNCTION private.authorization_condizioni_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM generate_series(1,4)g
  WHERE coalesce(s.action_permissions->'actions'->('can_view_condizioni.'||g)->>'decision','inherit')<>'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_condizioni_policy(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se l'azione è negata (lei o la consultazione).
CREATE FUNCTION private.authorization_condizioni_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$
 SELECT coalesce(_policy->'can_view_condizioni.1'->>'decision','')='deny'
  OR coalesce(_policy->('can_view_condizioni.'||_action)->>'decision','')='deny';
$fn$;
REVOKE ALL ON FUNCTION private.authorization_condizioni_denied(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_condizioni_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_condizioni_denied(private.authorization_condizioni_policy(private.authorization_request_actor(),_company),_action) THEN
  RAISE EXCEPTION 'Questa operazione sulle condizioni contrattuali non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_condizioni_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_condizioni_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE
 stato constant text:=CASE WHEN TG_TABLE_NAME='condizioni_modelli' THEN 'attivo' ELSE 'attiva' END;
 cambiate text[];
 policy jsonb;
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_OP='INSERT' THEN PERFORM private.authorization_condizioni_assert(NEW.company_id,2);RETURN NEW;END IF;
 IF TG_OP='DELETE' THEN PERFORM private.authorization_condizioni_assert(OLD.company_id,4);RETURN OLD;END IF;
 IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN
  PERFORM private.authorization_condizioni_assert(OLD.company_id,3);PERFORM private.authorization_condizioni_assert(NEW.company_id,3);END IF;
 cambiate:=ARRAY(SELECT k FROM jsonb_object_keys(to_jsonb(NEW))k
  WHERE to_jsonb(NEW)->k IS DISTINCT FROM to_jsonb(OLD)->k AND k NOT IN('updated_at','updated_by','versione'));
 IF stato=ANY(cambiate) THEN
  PERFORM private.authorization_condizioni_assert(NEW.company_id,4);
  cambiate:=array_remove(cambiate,stato);
  -- Archiviare un modello spegne anche «predefinito».
  IF cambiate='{predefinito}' AND to_jsonb(NEW)->>'predefinito'='false' THEN RETURN NEW;END IF;
 END IF;
 IF cardinality(cambiate)=0 THEN RETURN NEW;END IF;
 IF cambiate='{predefinito}' AND to_jsonb(NEW)->>'predefinito'='false' THEN
  policy:=private.authorization_condizioni_policy(private.authorization_request_actor(),NEW.company_id);
  IF private.authorization_condizioni_denied(policy,2) AND private.authorization_condizioni_denied(policy,3) THEN
   RAISE EXCEPTION 'Questa operazione sulle condizioni contrattuali non ti è consentita.' USING ERRCODE='42501';END IF;
  RETURN NEW;
 END IF;
 PERFORM private.authorization_condizioni_assert(NEW.company_id,3);
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_condizioni_guard() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_condizioni_read_allowed(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT NOT private.authorization_condizioni_denied(private.authorization_condizioni_policy(private.authorization_request_actor(),_company),1); $fn$;
REVOKE ALL ON FUNCTION public.authorization_condizioni_read_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_condizioni_read_allowed(uuid) TO authenticated,service_role;

CREATE FUNCTION public.authorization_condizioni_has_rules()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=private.authorization_request_actor()
  AND private.authorization_condizioni_policy(s.user_id,s.company_id) IS NOT NULL);
$fn$;
REVOKE ALL ON FUNCTION public.authorization_condizioni_has_rules() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_condizioni_has_rules() TO authenticated,service_role;

DROP POLICY IF EXISTS authorization_condizioni_read ON public.condizioni_clausole;
CREATE POLICY authorization_condizioni_read ON public.condizioni_clausole AS RESTRICTIVE FOR SELECT TO authenticated
 USING(NOT (SELECT public.authorization_condizioni_has_rules()) OR public.authorization_condizioni_read_allowed(company_id));
DROP TRIGGER IF EXISTS zz_authorization_condizioni ON public.condizioni_clausole;
CREATE TRIGGER zz_authorization_condizioni BEFORE INSERT OR UPDATE OR DELETE ON public.condizioni_clausole
 FOR EACH ROW EXECUTE FUNCTION private.authorization_condizioni_guard();
DROP POLICY IF EXISTS authorization_condizioni_read ON public.condizioni_modelli;
CREATE POLICY authorization_condizioni_read ON public.condizioni_modelli AS RESTRICTIVE FOR SELECT TO authenticated
 USING(NOT (SELECT public.authorization_condizioni_has_rules()) OR public.authorization_condizioni_read_allowed(company_id));
DROP TRIGGER IF EXISTS zz_authorization_condizioni ON public.condizioni_modelli;
CREATE TRIGGER zz_authorization_condizioni BEFORE INSERT OR UPDATE OR DELETE ON public.condizioni_modelli
 FOR EACH ROW EXECUTE FUNCTION private.authorization_condizioni_guard();
-- Le versioni non hanno l'azienda: la si prende dal modello, da proprietario, perché
-- chi ha la consultazione negata non vede il modello e una sottoquery darebbe NULL.
CREATE FUNCTION public.authorization_condizioni_versione_read_allowed(_modello uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT public.authorization_condizioni_read_allowed(m.company_id) FROM public.condizioni_modelli m WHERE m.id=_modello; $fn$;
REVOKE ALL ON FUNCTION public.authorization_condizioni_versione_read_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_condizioni_versione_read_allowed(uuid) TO authenticated,service_role;
DROP POLICY IF EXISTS authorization_condizioni_read ON public.condizioni_modelli_versioni;
CREATE POLICY authorization_condizioni_read ON public.condizioni_modelli_versioni AS RESTRICTIVE FOR SELECT TO authenticated
 USING(NOT (SELECT public.authorization_condizioni_has_rules()) OR coalesce(public.authorization_condizioni_versione_read_allowed(modello_id),false));
COMMIT;
