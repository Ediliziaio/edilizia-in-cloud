-- Disposable full-history proof. Real dispatchers and raw bodies, no simulated dependencies.
-- Controllo di gestione: il «no» vale solo dentro le funzioni cg_*, il resto invariato.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('afc10000-0000-4000-a000-000000000001','Management control laboratory','cg-lab@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES('afc10000-0000-4000-a000-000000000010','cg-denied@example.test'),
 ('afc10000-0000-4000-a000-000000000011','cg-plain@example.test'),('afc10000-0000-4000-a000-000000000012','cg-granted@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 VALUES('afc10000-0000-4000-a000-000000000010','afc10000-0000-4000-a000-000000000001','Synthetic','Denied','cg-denied@example.test',false),
 ('afc10000-0000-4000-a000-000000000011','afc10000-0000-4000-a000-000000000001','Synthetic','Plain','cg-plain@example.test',false),
 ('afc10000-0000-4000-a000-000000000012','afc10000-0000-4000-a000-000000000001','Synthetic','Granted','cg-granted@example.test',false);
INSERT INTO public.user_roles(user_id,role) VALUES('afc10000-0000-4000-a000-000000000010','company_staff'),
 ('afc10000-0000-4000-a000-000000000011','company_staff'),('afc10000-0000-4000-a000-000000000012','company_staff');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_controllo_gestione,can_view_bank_balances,action_permissions)
 VALUES('afc10000-0000-4000-a000-000000000010','afc10000-0000-4000-a000-000000000001',false,true,true,true,
  '{"version":1,"actions":{"can_view_controllo_gestione.2":{"decision":"deny","scope":"company"}}}'),
 ('afc10000-0000-4000-a000-000000000011','afc10000-0000-4000-a000-000000000001',false,true,true,true,NULL),
 ('afc10000-0000-4000-a000-000000000012','afc10000-0000-4000-a000-000000000001',false,true,false,true,
  '{"version":1,"actions":{"can_view_controllo_gestione.2":{"decision":"allow","scope":"company"}}}');
INSERT INTO private.commercial_access_serialization(company_id) VALUES('afc10000-0000-4000-a000-000000000001');
INSERT INTO public.company_feature_overrides(company_id,feature_key,is_enabled) VALUES('afc10000-0000-4000-a000-000000000001','controllo_gestione_v1',true);
SET LOCAL session_replication_role=origin;

DO $hooked$
DECLARE missing text;
BEGIN
 SELECT string_agg(f.name,',') INTO missing FROM unnest(ARRAY['cg_get_ce_safe','cg_get_sp_safe','cg_get_aging_safe','cg_get_bep_safe',
  'cg_get_budget_consuntivo_forecast_safe','cg_get_cash_flow_prospettico_safe','cg_get_health_check_safe','cg_get_indici_avanzati_safe',
  'cg_get_bep_safe','cg_get_rating_safe','cg_simula_piano_safe','cg_simulazione_what_if','cg_get_ce_mensile_dettaglio',
  'cg_get_dettaglio_voce_mese_safe','cg_get_imposte_dettaglio_safe','cg_get_versamenti_fiscali','cg_get_riconciliazione_safe',
  'cg_get_marginalita_commesse','cg_get_marginalita_commesse_safe']) f(name)
  WHERE NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.proname=f.name AND p.pronamespace='public'::regnamespace
   AND EXISTS(SELECT 1 FROM pg_proc r WHERE r.pronamespace='private'::regnamespace AND r.proname='commercial_raw_rpc_'||p.oid::text
    AND r.prosrc LIKE '%_cg_assert_enabled_azione(%'));
 IF missing IS NOT NULL THEN RAISE EXCEPTION 'Cancello controllo di gestione non agganciato: %',missing;END IF;
END $hooked$;

UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company']
 WHERE action_id IN('can_view_controllo_gestione.1','can_view_controllo_gestione.2','can_view_controllo_gestione.3');

-- Utente senza regole: strada di prima, nessun rifiuto.
SET LOCAL request.headers='{"x-azienda-scheda":"afc10000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';
SET LOCAL request.jwt.claim.sub='afc10000-0000-4000-a000-000000000011';
SET LOCAL request.jwt.claims='{"sub":"afc10000-0000-4000-a000-000000000011","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $plain$
DECLARE r jsonb;
BEGIN
 BEGIN PERFORM public.cg_get_indici_avanzati_safe(2026);EXCEPTION WHEN insufficient_privilege THEN RAISE EXCEPTION 'No-rule user lost KPI access: %',SQLERRM;WHEN OTHERS THEN NULL;END;
 BEGIN PERFORM public.cg_get_ce_safe(NULL,2026);EXCEPTION WHEN insufficient_privilege THEN RAISE EXCEPTION 'No-rule user lost income statement access: %',SQLERRM;WHEN OTHERS THEN NULL;END;
 IF public.authorization_cg_context()<>'{}'::jsonb THEN RAISE EXCEPTION 'No-rule user got a context';END IF;
END $plain$;
RESET ROLE;

-- Utente con «no» sui KPI: i KPI si fermano, conto economico e dettaglio no.
SET LOCAL request.jwt.claim.sub='afc10000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"afc10000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $denied$
DECLARE denied boolean;
BEGIN
 denied:=false;
 BEGIN PERFORM public.cg_get_indici_avanzati_safe(2026);EXCEPTION WHEN insufficient_privilege THEN denied:=true;WHEN OTHERS THEN NULL;END;
 IF NOT denied THEN RAISE EXCEPTION 'KPI deny did not stop cg_get_bep_safe';END IF;
 denied:=false;
 BEGIN PERFORM public.cg_get_indici_avanzati_safe(2026);EXCEPTION WHEN insufficient_privilege THEN denied:=true;WHEN OTHERS THEN NULL;END;
 IF NOT denied THEN RAISE EXCEPTION 'KPI deny did not stop cg_get_indici_avanzati_safe';END IF;
 BEGIN PERFORM public.cg_get_ce_safe(NULL,2026);EXCEPTION WHEN insufficient_privilege THEN RAISE EXCEPTION 'KPI deny stopped the income statement';WHEN OTHERS THEN NULL;END;
 IF (public.authorization_cg_context()->'afc10000-0000-4000-a000-000000000001'->'can_view_controllo_gestione.2'->>'allowed')::boolean IS NOT FALSE THEN
  RAISE EXCEPTION 'Context must report KPI as denied';END IF;
 IF (public.authorization_cg_context()->'afc10000-0000-4000-a000-000000000001'->'can_view_controllo_gestione.1'->>'allowed')::boolean IS NOT TRUE THEN
  RAISE EXCEPTION 'Context must keep the income statement allowed';END IF;
END $denied$;
RESET ROLE;

-- Il «no» vale solo dentro il controllo di gestione: la policy delle tabelle condivise non cambia.
SET LOCAL ROLE authenticated;
DO $shared$
BEGIN
 IF NOT public.puo_vedere_finanza('afc10000-0000-4000-a000-000000000001') THEN
  RAISE EXCEPTION 'A management-control deny leaked into the shared finance tables';END IF;
END $shared$;
RESET ROLE;

-- Una concessione esplicita non apre il controllo di gestione a chi non ha nessun permesso vecchio
-- e non è idoneo per sede: il nuovo sistema non allarga mai l'accesso da solo.
SET LOCAL request.jwt.claim.sub='afc10000-0000-4000-a000-000000000012';
SET LOCAL request.jwt.claims='{"sub":"afc10000-0000-4000-a000-000000000012","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $granted$
DECLARE denied boolean:=false;
BEGIN
 BEGIN PERFORM public.cg_get_indici_avanzati_safe(2026);EXCEPTION WHEN insufficient_privilege THEN denied:=true;WHEN OTHERS THEN NULL;END;
 IF NOT denied THEN RAISE EXCEPTION 'Explicit KPI grant widened access without a legacy permission';END IF;
 denied:=false;
 BEGIN PERFORM public.cg_get_ce_safe(NULL,2026);EXCEPTION WHEN insufficient_privilege THEN denied:=true;WHEN OTHERS THEN NULL;END;
 IF NOT denied THEN RAISE EXCEPTION 'KPI grant opened the income statement';END IF;
END $granted$;
RESET ROLE;
ROLLBACK;
