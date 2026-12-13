-- Kit e pacchetti (Impostazioni → Kit): quattro azioni.
--
-- Fonte nativa: can_view/can_edit_settings_bundle, che resta il tetto.
--   bundle_prodotti insert                                 → .2 creare kit
--   bundle_prodotti: attivo, cancellazione                 → .4 archiviare kit
--   bundle_prodotti: ogni altra colonna                    → .3 modificare kit
--   bundle_voci di un kit che non ha ancora voci salvate   → .2 (la composizione iniziale)
--   bundle_voci di un kit che ne ha già                    → .3
--   lettura di kit e voci                                  → .1 consultare (negata: nessuna scrittura)
-- «Già salvate» = scritte da una transazione precedente: il salvataggio
-- inserisce le voci nuove e poi toglie le vecchie nella stessa richiesta.
-- Un «consenti» non aggiunge niente.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_kit_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_kit_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_kit_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'can_view_settings_bundle.%';
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_view_settings_bundle.%' AND grant_check IS NOT NULL)<>4 THEN
  RAISE EXCEPTION 'Kit: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole esplicite dell'utente nell'azienda, solo se non è amministratore
-- e ne ha almeno una sulle sue 4 azioni.
CREATE FUNCTION private.authorization_kit_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM generate_series(1,4)g
  WHERE coalesce(s.action_permissions->'actions'->('can_view_settings_bundle.'||g)->>'decision','inherit')<>'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_kit_policy(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se l'azione è negata (lei o la consultazione).
CREATE FUNCTION private.authorization_kit_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$
 SELECT coalesce(_policy->'can_view_settings_bundle.1'->>'decision','')='deny'
  OR coalesce(_policy->('can_view_settings_bundle.'||_action)->>'decision','')='deny';
$fn$;
REVOKE ALL ON FUNCTION private.authorization_kit_denied(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_kit_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_kit_denied(private.authorization_kit_policy(private.authorization_request_actor(),_company),_action) THEN
  RAISE EXCEPTION 'Questa operazione sui kit non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_kit_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_kit_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_OP='INSERT' THEN PERFORM private.authorization_kit_assert(NEW.company_id,2);RETURN NEW;END IF;
 IF TG_OP='DELETE' THEN PERFORM private.authorization_kit_assert(OLD.company_id,4);RETURN OLD;END IF;
 IF NEW.attivo IS DISTINCT FROM OLD.attivo THEN PERFORM private.authorization_kit_assert(OLD.company_id,4);END IF;
 IF (to_jsonb(NEW)-'attivo')<>(to_jsonb(OLD)-'attivo') THEN PERFORM private.authorization_kit_assert(OLD.company_id,3);END IF;
 IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN PERFORM private.authorization_kit_assert(NEW.company_id,3);END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_kit_guard() FROM PUBLIC,anon,authenticated,service_role;

-- Vero se la riga l'ha scritta questa transazione (o una sua sottotransazione):
-- le righe di altre transazioni ancora aperte non si vedono, quindi «in corso»
-- vuol dire «mia». L'xid a 32 bit si completa con l'epoca corrente.
CREATE FUNCTION private.authorization_kit_scritta_ora(_x xid)
RETURNS boolean LANGUAGE sql VOLATILE SET search_path=''
AS $fn$
 -- «ora» è il prossimo xid da assegnare: le sottotransazioni hanno xid più alti
 -- di quello della transazione principale.
 WITH c AS (SELECT pg_snapshot_xmax(pg_current_snapshot())::text::numeric AS ora),
 p AS (SELECT CASE WHEN floor(ora/4294967296)*4294967296+_x::text::numeric>ora
   THEN floor(ora/4294967296)*4294967296+_x::text::numeric-4294967296
   ELSE floor(ora/4294967296)*4294967296+_x::text::numeric END AS x FROM c)
 SELECT x>=0 AND coalesce(pg_xact_status(x::text::xid8)='in progress',false) FROM p;
$fn$;
REVOKE ALL ON FUNCTION private.authorization_kit_scritta_ora(xid) FROM PUBLIC,anon,authenticated,service_role;

-- L'azienda di una voce è quella del suo kit.
CREATE FUNCTION private.authorization_kit_azienda(_bundle uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT b.company_id FROM public.bundle_prodotti b WHERE b.id=_bundle; $fn$;
REVOKE ALL ON FUNCTION private.authorization_kit_azienda(uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_kit_voci_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE kit uuid;gia_salvate boolean;
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 FOREACH kit IN ARRAY ARRAY[CASE WHEN TG_OP<>'DELETE' THEN NEW.bundle_id END,CASE WHEN TG_OP<>'INSERT' THEN OLD.bundle_id END] LOOP
  CONTINUE WHEN kit IS NULL;
  SELECT EXISTS(SELECT 1 FROM public.bundle_voci v WHERE v.bundle_id=kit AND NOT private.authorization_kit_scritta_ora(v.xmin)) INTO gia_salvate;
  PERFORM private.authorization_kit_assert(private.authorization_kit_azienda(kit),CASE WHEN gia_salvate THEN 3 ELSE 2 END);
 END LOOP;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_kit_voci_guard() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_kit_read_allowed(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT NOT private.authorization_kit_denied(private.authorization_kit_policy(private.authorization_request_actor(),_company),1); $fn$;
REVOKE ALL ON FUNCTION public.authorization_kit_read_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_kit_read_allowed(uuid) TO authenticated,service_role;

CREATE FUNCTION public.authorization_kit_has_rules()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=private.authorization_request_actor()
  AND private.authorization_kit_policy(s.user_id,s.company_id) IS NOT NULL);
$fn$;
REVOKE ALL ON FUNCTION public.authorization_kit_has_rules() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_kit_has_rules() TO authenticated,service_role;

-- La voce si legge come il suo kit.
CREATE FUNCTION public.authorization_kit_voce_read_allowed(_bundle uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT public.authorization_kit_read_allowed(private.authorization_kit_azienda(_bundle)); $fn$;
REVOKE ALL ON FUNCTION public.authorization_kit_voce_read_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_kit_voce_read_allowed(uuid) TO authenticated,service_role;

DROP POLICY IF EXISTS authorization_kit_read ON public.bundle_prodotti;
CREATE POLICY authorization_kit_read ON public.bundle_prodotti AS RESTRICTIVE FOR SELECT TO authenticated
 USING(NOT (SELECT public.authorization_kit_has_rules()) OR public.authorization_kit_read_allowed(company_id));
DROP POLICY IF EXISTS authorization_kit_read ON public.bundle_voci;
CREATE POLICY authorization_kit_read ON public.bundle_voci AS RESTRICTIVE FOR SELECT TO authenticated
 USING(NOT (SELECT public.authorization_kit_has_rules()) OR public.authorization_kit_voce_read_allowed(bundle_id));
DROP TRIGGER IF EXISTS zz_authorization_kit ON public.bundle_prodotti;
CREATE TRIGGER zz_authorization_kit BEFORE INSERT OR UPDATE OR DELETE ON public.bundle_prodotti
 FOR EACH ROW EXECUTE FUNCTION private.authorization_kit_guard();
DROP TRIGGER IF EXISTS zz_authorization_kit ON public.bundle_voci;
CREATE TRIGGER zz_authorization_kit BEFORE INSERT OR UPDATE OR DELETE ON public.bundle_voci
 FOR EACH ROW EXECUTE FUNCTION private.authorization_kit_voci_guard();
COMMIT;
