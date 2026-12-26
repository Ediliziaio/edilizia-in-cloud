-- Dettaglio costi (can_view_costs.2) sulle regole di riga che passano da puo_vedere_costi(utente, azienda).
-- Un «no» esplicito spegne la parte «costi» (ma NON la parte «acquisti»: chi gestisce gli acquisti resta com'era).
-- Senza regole il risultato è identico a prima: una sola lettura dell'indice (user_id, company_id).
-- Non si toccano aziende_con_permesso / aziende_con_uno_dei_permessi / aziende_area (usate ovunque):
-- le tabelle che le usano direttamente restano con il solo permesso vecchio, e non sono ancora nel contratto.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

DO $guard$
BEGIN
 IF md5((SELECT prosrc FROM pg_proc WHERE oid='public.puo_vedere_costi(uuid,uuid)'::regprocedure))
   <>ALL(ARRAY['068a3863ce4e036e545ec69799881748']) THEN
  RAISE EXCEPTION 'puo_vedere_costi(uuid,uuid) cambiata: rivedere la migrazione';
 END IF;
END $guard$;

CREATE OR REPLACE FUNCTION private.authorization_costs_detail_denied(_user uuid,_company uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();snapshot jsonb;
BEGIN
 IF actor IS NULL OR _user IS DISTINCT FROM actor OR coalesce(auth.role(),'')='service_role' THEN RETURN false;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.staff_permissions s
  WHERE s.user_id=actor AND s.company_id=_company
   AND s.action_permissions->'actions'->'can_view_costs.2'->>'decision' IS NOT NULL
   AND s.action_permissions->'actions'->'can_view_costs.2'->>'decision'<>'inherit') THEN RETURN false;END IF;
 snapshot:=private.authorization_build_snapshot(actor,_company);
 RETURN NOT public.authorization_allowed(snapshot,'can_view_costs.2',_company,true,true,true);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_costs_detail_denied(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_costs_detail_denied(uuid,uuid) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.puo_vedere_costi(p_user uuid,p_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public
AS $fn$
 select (public.has_permission_for_company(p_user, 'can_view_costs', p_company) is true
         and not private.authorization_costs_detail_denied(p_user, p_company))
     or public.has_permission_for_company(p_user, 'can_manage_purchasing', p_company) is true;
$fn$;
COMMIT;
