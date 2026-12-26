-- Previsionale (can_view_forecast.1/.2) e report finanziari (can_view_financial_reports.1/.2) nelle tre funzioni
-- «chi può vedere la finanza / le metriche / le scadenze», che sommano molti permessi. Un «no» toglie solo la propria
-- gamba dell'elenco: chi ha anche un altro permesso (tesoreria, fatturazione, controllo di gestione…) resta com'era.
-- Le regole restrittive «permessi_finanza» e quelle fissate da contratti (scadenze, ricevute) non si toccano.
-- Senza regole: stesso risultato di prima (una lettura sull'indice per chi ha una riga staff_permissions).
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

DO $guard$
BEGIN
 IF md5((SELECT prosrc FROM pg_proc WHERE oid='public.puo_vedere_finanza(uuid)'::regprocedure))<>ALL(ARRAY['fc025b8dbf516e3562ac04bec2f620f7'])
  OR md5((SELECT prosrc FROM pg_proc WHERE oid='public.puo_vedere_metrica(uuid,text)'::regprocedure))<>ALL(ARRAY['ba30317bd326a700898a03bad19ae1ed'])
  OR md5((SELECT prosrc FROM pg_proc WHERE oid='public.puo_vedere_scadenze(uuid)'::regprocedure))<>ALL(ARRAY['7d540a509698e7f47682331481f93978']) THEN
  RAISE EXCEPTION 'puo_vedere_finanza/metrica/scadenze cambiate: rivedere la migrazione';END IF;
END $guard$;

CREATE OR REPLACE FUNCTION private.authorization_leg_denied(_user uuid,_company uuid,_permission text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE keys text[];snapshot jsonb;k text;
BEGIN
 keys:=CASE _permission WHEN 'can_view_forecast' THEN ARRAY['can_view_forecast.1','can_view_forecast.2']
  WHEN 'can_view_financial_reports' THEN ARRAY['can_view_financial_reports.1','can_view_financial_reports.2'] END;
 IF keys IS NULL OR _user IS NULL OR _company IS NULL THEN RETURN false;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=_user AND s.company_id=_company
  AND EXISTS(SELECT 1 FROM unnest(keys) x WHERE coalesce(s.action_permissions->'actions'->x->>'decision','inherit')<>'inherit')) THEN RETURN false;END IF;
 snapshot:=private.authorization_build_snapshot(_user,_company);
 FOREACH k IN ARRAY keys LOOP
  IF NOT public.authorization_allowed(snapshot,k,_company,true,true,true) THEN RETURN true;END IF;
 END LOOP;
 RETURN false;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_leg_denied(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_leg_denied(uuid,uuid,text) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.aziende_con_uno_dei_permessi_az(_permessi text[])
RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public
AS $fn$
DECLARE _out uuid[]:='{}';_p text;_uid uuid:=auth.uid();
BEGIN
 IF _uid IS NULL THEN RETURN '{}';END IF;
 FOREACH _p IN ARRAY coalesce(_permessi,'{}') LOOP
  IF _p IN('can_view_forecast','can_view_financial_reports') THEN
   _out:=_out||coalesce(array(SELECT c FROM unnest(public.aziende_con_permesso(_p)) c WHERE NOT private.authorization_leg_denied(_uid,c,_p)),'{}'::uuid[]);
  ELSE _out:=_out||public.aziende_con_permesso(_p);END IF;
 END LOOP;
 RETURN array(SELECT DISTINCT x FROM unnest(_out) x WHERE x IS NOT NULL);
END $fn$;
REVOKE ALL ON FUNCTION public.aziende_con_uno_dei_permessi_az(text[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.aziende_con_uno_dei_permessi_az(text[]) TO authenticated,service_role;

DO $fns$
DECLARE f record;patched text;
BEGIN
 FOR f IN SELECT p.oid,p.proname,p.prosrc FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
  AND p.proname IN('puo_vedere_finanza','puo_vedere_metrica','puo_vedere_scadenze')
 LOOP
  IF f.proname='puo_vedere_finanza' THEN
   patched:=replace(f.prosrc,'if public.has_permission_for_company(v_uid, v_permesso, p_company_id) then','if public.has_permission_for_company(v_uid, v_permesso, p_company_id) and not private.authorization_leg_denied(v_uid, p_company_id, v_permesso) then');
  ELSE
   patched:=replace(f.prosrc,'public.aziende_con_uno_dei_permessi(','public.aziende_con_uno_dei_permessi_az(');
  END IF;
  IF patched=f.prosrc THEN RAISE EXCEPTION 'Corpo di % cambiato: rivedere la migrazione',f.proname;END IF;
  EXECUTE replace(pg_get_functiondef(f.oid),f.prosrc,patched);
 END LOOP;
END $fns$;
COMMIT;
