-- Controllo di gestione: tre attività (.1 conto economico, .2 KPI, .3 dettaglio economico).
-- Il «no» vale SOLO dentro il controllo di gestione (funzioni cg_* e schermata): le tabelle finanziarie
-- condivise con costi, tesoreria e pagamenti restano governate dai loro moduli (puo_vedere_finanza invariata).
-- Senza regole esplicite per l'utente la strada è quella di prima (_cg_assert_lettura) più una sola
-- lettura indicizzata di staff_permissions. Con binding_ready falso nessuna regola cambia l'esito.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

CREATE FUNCTION private.authorization_cg_allowed(_snapshot jsonb,_company uuid,_action text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=(_snapshot->>'user_id')::uuid;native boolean;eligible boolean;
BEGIN
 IF _action<>ALL(ARRAY['can_view_controllo_gestione.1','can_view_controllo_gestione.2','can_view_controllo_gestione.3']) THEN RETURN false;END IF;
 -- Stessa regola vecchia di public._cg_assert_lettura: basta uno di questi permessi o il commercialista.
 native:=public.has_permission_for_company(actor,'can_view_controllo_gestione',_company)
  OR public.has_permission_for_company(actor,'can_view_cruscotto',_company)
  OR public.has_permission_for_company(actor,'can_view_billing',_company)
  OR public.has_permission_for_company(actor,'can_view_costs',_company)
  OR public.has_permission_for_company(actor,'can_view_financial_reports',_company)
  OR public.can_accountant_access_company(_company,NULL);
 eligible:=native OR private.authorization_sedi_grant_eligible(_company,actor,'company');
 RETURN public.authorization_allowed(_snapshot,_action,_company,native,eligible,true);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_cg_allowed(jsonb,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

-- Cancello delle funzioni cg_*: stesse due guardie di _cg_assert_enabled (modulo attivo, poi lettura),
-- con l'azione di quella funzione.
CREATE FUNCTION public._cg_assert_enabled_azione(p_company_id uuid,p_azione text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();azienda uuid:=coalesce(p_company_id,public.get_my_company_id());
BEGIN
 IF NOT public.is_cg_enabled(p_company_id) THEN
  RAISE EXCEPTION 'Modulo Controllo di Gestione non attivo per questa company. Contatta l''account manager per attivare l''add-on.' USING ERRCODE='P0001';END IF;
 IF actor IS NULL OR azienda IS NULL OR coalesce(auth.role(),'')<>'authenticated'
  OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s CROSS JOIN LATERAL jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r
   WHERE s.user_id=actor AND s.company_id=azienda
    AND r.key=ANY(ARRAY['can_view_controllo_gestione.1','can_view_controllo_gestione.2','can_view_controllo_gestione.3'])
    AND r.value->>'decision' IS DISTINCT FROM 'inherit') THEN
  PERFORM public._cg_assert_lettura(p_company_id);RETURN;END IF;
 IF NOT private.authorization_cg_allowed(private.authorization_build_snapshot(actor,azienda),azienda,p_azione) THEN
  RAISE EXCEPTION 'Accesso negato: serve il permesso Controllo di gestione' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION public._cg_assert_enabled_azione(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
-- Come _cg_assert_enabled: chiamata dalle funzioni SECURITY DEFINER, non dal browser.

-- Decisioni per la schermata: una voce per azienda e azione.
CREATE FUNCTION public.authorization_cg_context()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();snapshot jsonb;company record;action text;result jsonb:='{}';decisions jsonb;allowed boolean;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s
  CROSS JOIN LATERAL jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r
  WHERE s.user_id=actor AND r.key=ANY(ARRAY['can_view_controllo_gestione.1','can_view_controllo_gestione.2','can_view_controllo_gestione.3'])
  AND r.value->>'decision' IS DISTINCT FROM 'inherit') THEN RETURN result;END IF;
 snapshot:=private.authorization_build_snapshot(actor,NULL);
 FOR company IN SELECT key,value FROM jsonb_each(snapshot->'companies') LOOP
  decisions:='{}';
  FOREACH action IN ARRAY ARRAY['can_view_controllo_gestione.1','can_view_controllo_gestione.2','can_view_controllo_gestione.3'] LOOP
   allowed:=private.authorization_cg_allowed(snapshot,company.key::uuid,action);
   decisions:=decisions||jsonb_build_object(action,jsonb_build_object('allowed',allowed,
    'granted',allowed AND company.value->'policy'->'actions'->action->>'decision'='allow'));
  END LOOP;
  result:=result||jsonb_build_object(company.key,decisions);
 END LOOP;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_cg_context() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_cg_context() TO authenticated,service_role;

-- Aggancio alle 19 funzioni che oggi chiamano _cg_assert_enabled. Il corpo vero sta dietro il dispatcher
-- commerciale (private.commercial_raw_rpc_<oid>, suffisso non stabile fra ambienti): si cerca per nome
-- pubblico e si controlla la STRUTTURA (una sola chiamata al cancello), mai un nome o un hash fisso.
-- Nessun dispatcher, factory o ACL viene toccato.
DO $hook$
DECLARE spec record;pub oid;target oid;src text;def text;patched text;calls integer;
BEGIN
 FOR spec IN SELECT * FROM(VALUES
  ('cg_get_ce_safe','can_view_controllo_gestione.1'),('cg_get_sp_safe','can_view_controllo_gestione.1'),
  ('cg_get_aging_safe','can_view_controllo_gestione.2'),('cg_get_bep_safe','can_view_controllo_gestione.2'),
  ('cg_get_budget_consuntivo_forecast_safe','can_view_controllo_gestione.2'),('cg_get_cash_flow_prospettico_safe','can_view_controllo_gestione.2'),
  ('cg_get_health_check_safe','can_view_controllo_gestione.2'),('cg_get_indici_avanzati_safe','can_view_controllo_gestione.2'),
  ('cg_get_pfn_safe','can_view_controllo_gestione.2'),('cg_get_rating_safe','can_view_controllo_gestione.2'),
  ('cg_simula_piano_safe','can_view_controllo_gestione.2'),('cg_simulazione_what_if','can_view_controllo_gestione.2'),
  ('cg_get_ce_mensile_dettaglio','can_view_controllo_gestione.3'),('cg_get_dettaglio_voce_mese_safe','can_view_controllo_gestione.3'),
  ('cg_get_imposte_dettaglio_safe','can_view_controllo_gestione.3'),('cg_get_versamenti_fiscali','can_view_controllo_gestione.3'),
  ('cg_get_riconciliazione_safe','can_view_controllo_gestione.3'),('cg_get_marginalita_commesse','can_view_controllo_gestione.3'),
  ('cg_get_marginalita_commesse_safe','can_view_controllo_gestione.3')) x(name,azione) LOOP
  SELECT p.oid INTO pub FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname=spec.name;
  IF pub IS NULL THEN RAISE EXCEPTION 'Funzione controllo di gestione non trovata: %',spec.name;END IF;
  SELECT r.oid INTO target FROM pg_proc r WHERE r.pronamespace='private'::regnamespace AND r.proname='commercial_raw_rpc_'||pub::text;
  IF target IS NULL THEN target:=pub;END IF;
  SELECT prosrc,pg_get_functiondef(oid) INTO src,def FROM pg_proc WHERE oid=target;
  IF position('_cg_assert_enabled_azione(' IN src)>0 THEN CONTINUE;END IF;
  calls:=(SELECT count(*) FROM regexp_matches(src,'public\._cg_assert_enabled\([^()]*\)','gi'));
  IF calls<>1 THEN RAISE EXCEPTION 'Cancello controllo di gestione non unico in %: % chiamate',spec.name,calls;END IF;
  patched:=regexp_replace(src,'public\._cg_assert_enabled\(([^()]*)\)','public._cg_assert_enabled_azione(\1,'''||spec.azione||''')','i');
  IF patched=src THEN RAISE EXCEPTION 'Cancello controllo di gestione non agganciato in %',spec.name;END IF;
  EXECUTE replace(def,src,patched);
 END LOOP;
END $hook$;
COMMIT;
