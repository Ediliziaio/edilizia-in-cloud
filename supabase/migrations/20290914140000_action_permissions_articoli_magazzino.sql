-- Articoli di magazzino: tre azioni (consultare, creare e modificare,
-- eliminare) sulla scheda degli articoli, public.warehouse_stock.
--
-- Fonti native: quelle del Magazzino, che restano il tetto (can_view_warehouse
-- e can_edit_warehouse con il deposito consentito) e la sua azione «gestire il
-- catalogo» (can_view_warehouse.6, 20290914041000). Il flag
-- can_manage_warehouse_items non entra in nessuna regola: qui un «consenti»
-- non aggiunge niente, un «nega» toglie.
--   insert o cambio della scheda   → .2 creare e modificare
--   delete                         → .3 eliminare
--   select                         → .1 consultare (negata: nessuna scrittura)
-- Dentro un comando del Magazzino (trasferimento .4, rettifica .5) decide
-- l'azione del comando, non questa.
-- Le colonne che seguono i movimenti (quantità, impegni, costo medio, ultima
-- consegna e lotto, prezzo da definire, QR) non contano, come nel Magazzino.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_articoli_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_articoli_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_articoli_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id=ANY(ARRAY['can_manage_warehouse_items.1','can_manage_warehouse_items.2','can_manage_warehouse_items.3']);
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_manage_warehouse_items.%' AND grant_check IS NOT NULL)<>3 THEN
  RAISE EXCEPTION 'Articoli di magazzino: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole esplicite dell'utente nell'azienda, solo se non è amministratore
-- e ne ha almeno una sulle tre azioni.
CREATE FUNCTION private.authorization_articoli_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM unnest(ARRAY['can_manage_warehouse_items.1','can_manage_warehouse_items.2','can_manage_warehouse_items.3'])a
  WHERE coalesce(s.action_permissions->'actions'->a->>'decision','inherit')<>'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_articoli_policy(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se l'azione è negata (lei o la consultazione).
CREATE FUNCTION private.authorization_articoli_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$
 SELECT coalesce(_policy->'can_manage_warehouse_items.1'->>'decision','')='deny'
  OR coalesce(_policy->('can_manage_warehouse_items.'||_action)->>'decision','')='deny';
$fn$;
REVOKE ALL ON FUNCTION private.authorization_articoli_denied(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_articoli_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_articoli_denied(private.authorization_articoli_policy(private.authorization_request_actor(),_company),_action) THEN
  RAISE EXCEPTION 'Questa operazione sugli articoli di magazzino non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_articoli_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_articoli_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE seguono constant text[]:=ARRAY['quantity','quantity_available','quantity_reserved','updated_at','unit_cost',
 'last_delivery_date','last_lot_number','costo_ricalcolo_sospeso','costo_ricalcolo_sospeso_at','prezzo_da_definire','qr_generated_at'];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 -- Dentro un comando del Magazzino (trasferimento, rettifica) decide il comando.
 IF private.authorization_magazzino_comando_attivo() IS NOT NULL THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_OP='DELETE' THEN PERFORM private.authorization_articoli_assert(OLD.company_id,3);RETURN OLD;END IF;
 IF TG_OP='UPDATE' AND (to_jsonb(NEW)-seguono)=(to_jsonb(OLD)-seguono) THEN RETURN NEW;END IF;
 PERFORM private.authorization_articoli_assert(NEW.company_id,2);
 IF TG_OP='UPDATE' AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN PERFORM private.authorization_articoli_assert(OLD.company_id,2);END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_articoli_guard() FROM PUBLIC,anon,authenticated,service_role;

-- Per la regola di lettura: vero salvo «consultare» negata.
CREATE FUNCTION public.authorization_articoli_read_allowed(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT NOT private.authorization_articoli_denied(private.authorization_articoli_policy(private.authorization_request_actor(),_company),1); $fn$;
REVOKE ALL ON FUNCTION public.authorization_articoli_read_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_articoli_read_allowed(uuid) TO authenticated,service_role;

-- Chi ha almeno una regola esplicita sugli articoli, in qualche azienda: senza,
-- la regola di lettura non chiama niente riga per riga.
CREATE FUNCTION public.authorization_articoli_has_rules()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=private.authorization_request_actor()
  AND private.authorization_articoli_policy(s.user_id,s.company_id) IS NOT NULL);
$fn$;
REVOKE ALL ON FUNCTION public.authorization_articoli_has_rules() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_articoli_has_rules() TO authenticated,service_role;

DROP TRIGGER IF EXISTS zz_authorization_articoli ON public.warehouse_stock;
CREATE TRIGGER zz_authorization_articoli BEFORE INSERT OR UPDATE OR DELETE ON public.warehouse_stock
 FOR EACH ROW EXECUTE FUNCTION private.authorization_articoli_guard();
DROP POLICY IF EXISTS authorization_articoli_read ON public.warehouse_stock;
CREATE POLICY authorization_articoli_read ON public.warehouse_stock AS RESTRICTIVE FOR SELECT TO authenticated
 USING(NOT (SELECT public.authorization_articoli_has_rules()) OR public.authorization_articoli_read_allowed(company_id));
COMMIT;
