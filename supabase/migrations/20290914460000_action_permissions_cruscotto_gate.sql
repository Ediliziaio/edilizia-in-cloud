-- Cruscotto economico (can_view_cruscotto.1): la gamba «cruscotto» di puo_vedere_finanza / puo_vedere_metrica /
-- puo_vedere_scadenze segue il «no» sulla consultazione. Filtri (.2) e approfondimenti (.3) sono schermata:
-- non tolgono dati dal database. Stesso principio di 20290914450000.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

CREATE OR REPLACE FUNCTION private.authorization_leg_denied(_user uuid,_company uuid,_permission text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE keys text[];snapshot jsonb;k text;
BEGIN
 keys:=CASE _permission WHEN 'can_view_forecast' THEN ARRAY['can_view_forecast.1','can_view_forecast.2']
  WHEN 'can_view_financial_reports' THEN ARRAY['can_view_financial_reports.1','can_view_financial_reports.2']
  WHEN 'can_view_cruscotto' THEN ARRAY['can_view_cruscotto.1'] END;
 IF keys IS NULL OR _user IS NULL OR _company IS NULL THEN RETURN false;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=_user AND s.company_id=_company
  AND EXISTS(SELECT 1 FROM unnest(keys) x WHERE coalesce(s.action_permissions->'actions'->x->>'decision','inherit')<>'inherit')) THEN RETURN false;END IF;
 snapshot:=private.authorization_build_snapshot(_user,_company);
 FOREACH k IN ARRAY keys LOOP
  IF NOT public.authorization_allowed(snapshot,k,_company,true,true,true) THEN RETURN true;END IF;
 END LOOP;
 RETURN false;
END $fn$;

CREATE OR REPLACE FUNCTION public.aziende_con_uno_dei_permessi_az(_permessi text[])
RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public
AS $fn$
DECLARE _out uuid[]:='{}';_p text;_uid uuid:=auth.uid();
BEGIN
 IF _uid IS NULL THEN RETURN '{}';END IF;
 FOREACH _p IN ARRAY coalesce(_permessi,'{}') LOOP
  IF _p IN('can_view_forecast','can_view_financial_reports','can_view_cruscotto') THEN
   _out:=_out||coalesce(array(SELECT c FROM unnest(public.aziende_con_permesso(_p)) c WHERE NOT private.authorization_leg_denied(_uid,c,_p)),'{}'::uuid[]);
  ELSE _out:=_out||public.aziende_con_permesso(_p);END IF;
 END LOOP;
 RETURN array(SELECT DISTINCT x FROM unnest(_out) x WHERE x IS NOT NULL);
END $fn$;
COMMIT;
