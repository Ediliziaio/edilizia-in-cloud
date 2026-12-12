-- Margini (can_view_margins.1/.2/.3, «tutte e tre o niente» come nei diritti economici delle commesse).
-- Un «no» su una delle tre spegne la parte margini dove il margine è deciso da una regola di riga o da una funzione.
-- has_permission_for_company e i dispatcher non si toccano: si aggiunge «E non negato» accanto alla chiamata.
-- Senza regole il risultato è identico a prima (una lettura sull'indice per chi ha una riga staff_permissions).
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

CREATE OR REPLACE FUNCTION private.authorization_margins_denied(_user uuid,_company uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE snapshot jsonb;
BEGIN
 IF _user IS NULL OR _company IS NULL THEN RETURN false;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.staff_permissions s
  WHERE s.user_id=_user AND s.company_id=_company
   AND EXISTS(SELECT 1 FROM unnest(ARRAY['can_view_margins.1','can_view_margins.2','can_view_margins.3']) k
    WHERE coalesce(s.action_permissions->'actions'->k->>'decision','inherit')<>'inherit')) THEN RETURN false;END IF;
 snapshot:=private.authorization_build_snapshot(_user,_company);
 RETURN NOT(public.authorization_allowed(snapshot,'can_view_margins.1',_company,true,true,true)
        AND public.authorization_allowed(snapshot,'can_view_margins.2',_company,true,true,true)
        AND public.authorization_allowed(snapshot,'can_view_margins.3',_company,true,true,true));
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_margins_denied(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_margins_denied(uuid,uuid) TO authenticated,service_role;

-- 1) Regole di riga: ... has_permission_for_company((SELECT auth.uid()), 'can_view_margins', X) -> ... AND NOT negato.
DO $policies$
DECLARE pol record;q text;w text;n int:=0;stmt text;left_over int;
 pat text:='has_permission_for_company\(\( SELECT auth\.uid\(\) AS uid\), ''can_view_margins''::text, ((?:c\.)?company_id|c\.id)\)';
BEGIN
 FOR pol IN SELECT p.polname,c.relname,n.nspname,pg_get_expr(p.polqual,p.polrelid) qual,pg_get_expr(p.polwithcheck,p.polrelid) chk
  FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public'
   AND (coalesce(pg_get_expr(p.polqual,p.polrelid),'')||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')) ~ 'can_view_margins'
 LOOP
  q:=pol.qual;w:=pol.chk;
  IF q IS NOT NULL THEN q:=regexp_replace(q,pat,'(has_permission_for_company(( SELECT auth.uid() AS uid), ''can_view_margins''::text, \1) AND NOT private.authorization_margins_denied(( SELECT auth.uid() AS uid), \1))','g');END IF;
  IF w IS NOT NULL THEN w:=regexp_replace(w,pat,'(has_permission_for_company(( SELECT auth.uid() AS uid), ''can_view_margins''::text, \1) AND NOT private.authorization_margins_denied(( SELECT auth.uid() AS uid), \1))','g');END IF;
  IF q IS NOT DISTINCT FROM pol.qual AND w IS NOT DISTINCT FROM pol.chk THEN CONTINUE;END IF;
  stmt:=format('ALTER POLICY %I ON public.%I',pol.polname,pol.relname);
  IF q IS NOT NULL THEN stmt:=stmt||' USING ('||q||')';END IF;
  IF w IS NOT NULL THEN stmt:=stmt||' WITH CHECK ('||w||')';END IF;
  EXECUTE stmt;n:=n+1;
 END LOOP;
 SELECT count(*) INTO left_over FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace='public'::regnamespace
  AND (coalesce(pg_get_expr(p.polqual,p.polrelid),'')||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')) ~ 'can_view_margins::text, (c\.)?(company_id|id)\)'
  AND NOT (coalesce(pg_get_expr(p.polqual,p.polrelid),'')||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')) ~ 'authorization_margins_denied';
 RAISE NOTICE 'Regole margini riscritte: %, rimaste senza controllo: %',n,left_over;
END $policies$;

-- 2) Funzioni: si aggiunge il controllo accanto alla chiamata, con il corpo atteso (altrimenti si ferma).
DO $fns$
DECLARE f record;patched text;cnt int;
BEGIN
 FOR f IN SELECT p.oid,p.proname,p.prosrc FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
  AND p.proname IN ('contract_cost_snapshot','generale_budget_completo_guardia','puo_leggere_analisi_preventivo','ordine_margine_valuta')
 LOOP
  patched:=f.prosrc;
  IF f.proname='contract_cost_snapshot' THEN
   patched:=replace(patched,'public.has_permission_for_company(auth.uid(), ''can_view_margins'', p_company_id) is true','public.has_permission_for_company(auth.uid(), ''can_view_margins'', p_company_id) is true and not private.authorization_margins_denied(auth.uid(), p_company_id)');
  ELSIF f.proname='generale_budget_completo_guardia' THEN
   patched:=replace(patched,'public.has_permission_for_company(auth.uid(),''can_view_margins'',new.company_id) is not true','(public.has_permission_for_company(auth.uid(),''can_view_margins'',new.company_id) is not true or private.authorization_margins_denied(auth.uid(),new.company_id))');
  ELSIF f.proname='puo_leggere_analisi_preventivo' THEN
   patched:=replace(patched,'not coalesce(public.has_permission_for_company(auth.uid(),''can_view_margins'',p_azienda),false)','(not coalesce(public.has_permission_for_company(auth.uid(),''can_view_margins'',p_azienda),false) or private.authorization_margins_denied(auth.uid(),p_azienda))');
  ELSE
   patched:=replace(patched,'public.has_permission_for_company(f.user_id,''can_view_margins'',m.company_id)','(public.has_permission_for_company(f.user_id,''can_view_margins'',m.company_id) AND NOT private.authorization_margins_denied(f.user_id,m.company_id))');
  END IF;
  IF patched=f.prosrc THEN RAISE EXCEPTION 'Corpo di % cambiato: rivedere la migrazione',f.proname;END IF;
  EXECUTE replace(pg_get_functiondef(f.oid),f.prosrc,patched);
 END LOOP;
END $fns$;
COMMIT;
