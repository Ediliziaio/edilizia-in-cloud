-- Dettaglio costi sulle tabelle: le regole di riga che elencavano «costi OR acquisti» direttamente
-- (aziende_con_permesso('can_view_costs') || aziende_con_permesso('can_manage_purchasing'), aziende_con_uno_dei_permessi
-- e aziende_area con le stesse due voci) ora chiedono l'elenco delle aziende dove il «no» sul dettaglio costi non c'è.
-- Chi non ha regole: stesso elenco di prima (le funzioni di base non cambiano). Chi ha «no» su can_view_costs.2 perde la parte
-- costi ma tiene quella acquisti. Le funzioni generiche aziende_con_permesso/aziende_area NON vengono toccate.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

CREATE OR REPLACE FUNCTION public.aziende_costi_dettaglio()
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public
AS $fn$
 select coalesce(array(select c from unnest(public.aziende_con_permesso('can_view_costs')) c
                        where not private.authorization_costs_detail_denied(auth.uid(), c)),'{}'::uuid[])
        || public.aziende_con_permesso('can_manage_purchasing');
$fn$;
REVOKE ALL ON FUNCTION public.aziende_costi_dettaglio() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.aziende_costi_dettaglio() TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.aziende_costi_dettaglio_area()
RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public
AS $fn$
DECLARE v_uid uuid:=auth.uid();
BEGIN
 IF v_uid IS NULL THEN RETURN '{}';END IF;
 IF public.e_solo_campo() THEN RETURN '{}';END IF;
 RETURN public.aziende_costi_dettaglio() || array(
  SELECT aca.company_id FROM public.accountant_company_access aca
  JOIN public.accountant_firm_members afm ON afm.firm_id=aca.firm_id
  WHERE aca.status='active' AND afm.user_id=v_uid AND afm.status='active');
END $fn$;
REVOKE ALL ON FUNCTION public.aziende_costi_dettaglio_area() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.aziende_costi_dettaglio_area() TO authenticated,service_role;

DO $rewrite$
DECLARE pol record;q text;w text;n int:=0;left_over int;
 pa text:='aziende_con_permesso(''can_view_costs''::text) || aziende_con_permesso(''can_manage_purchasing''::text)';
 pb text:='aziende_con_uno_dei_permessi(ARRAY[''can_view_costs''::text, ''can_manage_purchasing''::text])';
 pd text:='aziende_area(ARRAY[''can_view_costs''::text, ''can_manage_purchasing''::text])';
 stmt text;
BEGIN
 FOR pol IN SELECT p.polname,c.relname,pg_get_expr(p.polqual,p.polrelid) qual,pg_get_expr(p.polwithcheck,p.polrelid) chk
  FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace='public'::regnamespace
   AND (coalesce(pg_get_expr(p.polqual,p.polrelid),'')||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')) ~ 'can_view_costs'
   -- Fissata byte per byte dal contratto dei lettori delle ricevute (20290811190000): resta com'è.
   AND NOT (c.relname='company_costs' AND p.polname='Permesso costi: legge')
 LOOP
  q:=pol.qual;w:=pol.chk;
  IF q IS NOT NULL THEN q:=replace(replace(replace(q,pa,'public.aziende_costi_dettaglio()'),pb,'public.aziende_costi_dettaglio()'),pd,'public.aziende_costi_dettaglio_area()');END IF;
  IF w IS NOT NULL THEN w:=replace(replace(replace(w,pa,'public.aziende_costi_dettaglio()'),pb,'public.aziende_costi_dettaglio()'),pd,'public.aziende_costi_dettaglio_area()');END IF;
  IF q IS NOT DISTINCT FROM pol.qual AND w IS NOT DISTINCT FROM pol.chk THEN CONTINUE;END IF;
  stmt:=format('ALTER POLICY %I ON public.%I',pol.polname,pol.relname);
  IF q IS NOT NULL THEN stmt:=stmt||' USING ('||q||')';END IF;
  IF w IS NOT NULL THEN stmt:=stmt||' WITH CHECK ('||w||')';END IF;
  EXECUTE stmt;n:=n+1;
 END LOOP;
 SELECT count(*) INTO left_over FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid WHERE c.relnamespace='public'::regnamespace
  AND NOT (c.relname='company_costs' AND p.polname='Permesso costi: legge')
  AND (coalesce(pg_get_expr(p.polqual,p.polrelid),'')||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')) LIKE ANY (ARRAY['%'||pa||'%', '%'||pb||'%', '%'||pd||'%']);
 IF left_over>0 THEN RAISE EXCEPTION 'Regole costi non riscritte: %',left_over;END IF;
 RAISE NOTICE 'Regole riscritte: %',n;
END $rewrite$;

-- Le due funzioni che ripetono lo stesso elenco nel corpo (modifica e registrazione dei costi).
DO $fns$
DECLARE f record;def text;patched text;
BEGIN
 FOR f IN SELECT p.oid,p.prosrc,md5(p.prosrc) h,p.proname FROM pg_proc p
  WHERE p.pronamespace='public'::regnamespace AND p.proname IN ('puo_modificare_costo','puo_registrare_costi')
 LOOP
  IF f.prosrc !~ 'can_view_costs' THEN CONTINUE;END IF;
  patched:=replace(f.prosrc,'public.aziende_con_uno_dei_permessi(array[''can_view_costs'', ''can_manage_purchasing''])','public.aziende_costi_dettaglio()');
  IF patched=f.prosrc THEN RAISE EXCEPTION 'Corpo di % cambiato: rivedere (%)',f.proname,f.h;END IF;
  EXECUTE replace(pg_get_functiondef(f.oid),f.prosrc,patched);
 END LOOP;
END $fns$;
COMMIT;
