-- Disposable full-history proof: diritti centrali di costi e margini, reali, senza dipendenze simulate.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
SET LOCAL session_replication_role=replica;
INSERT INTO public.companies(id,name,email,status,payment_method,billing_mode)
 VALUES('afc20000-0000-4000-a000-000000000001','Costs margins laboratory','cm-lab@example.test','active','comped','native');
INSERT INTO auth.users(id,email) VALUES('afc20000-0000-4000-a000-000000000010','cm-plain@example.test'),
 ('afc20000-0000-4000-a000-000000000011','cm-margins@example.test'),('afc20000-0000-4000-a000-000000000012','cm-personal@example.test'),
 ('afc20000-0000-4000-a000-000000000013','cm-costs@example.test'),('afc20000-0000-4000-a000-000000000014','cm-purch@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked)
 SELECT u.id,'afc20000-0000-4000-a000-000000000001','Synthetic','User',u.email,false FROM auth.users u WHERE u.email LIKE 'cm-%@example.test';
INSERT INTO public.user_roles(user_id,role) SELECT u.id,'company_staff' FROM auth.users u WHERE u.email LIKE 'cm-%@example.test';
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_orders,can_view_order_amounts,can_view_costs,can_view_margins,can_view_employees,action_permissions)
 VALUES('afc20000-0000-4000-a000-000000000010','afc20000-0000-4000-a000-000000000001',false,true,true,true,true,true,true,NULL),
 ('afc20000-0000-4000-a000-000000000011','afc20000-0000-4000-a000-000000000001',false,true,true,true,true,true,true,
  '{"version":1,"actions":{"can_view_margins.2":{"decision":"deny","scope":"company"}}}'),
 ('afc20000-0000-4000-a000-000000000012','afc20000-0000-4000-a000-000000000001',false,true,true,true,true,true,true,
  '{"version":1,"actions":{"can_view_costs.3":{"decision":"deny","scope":"company"}}}'),
 ('afc20000-0000-4000-a000-000000000013','afc20000-0000-4000-a000-000000000001',false,true,true,true,true,true,true,
  '{"version":1,"actions":{"can_view_costs.2":{"decision":"deny","scope":"company"}}}'),
 ('afc20000-0000-4000-a000-000000000014','afc20000-0000-4000-a000-000000000001',false,true,true,true,true,true,true,NULL);
UPDATE public.staff_permissions SET can_manage_purchasing=true WHERE user_id='afc20000-0000-4000-a000-000000000014';
UPDATE public.staff_permissions SET action_permissions='{"version":1,"actions":{"can_view_costs.2":{"decision":"deny","scope":"company"}}}'
 WHERE user_id='afc20000-0000-4000-a000-000000000014';
INSERT INTO private.commercial_access_serialization(company_id) VALUES('afc20000-0000-4000-a000-000000000001');
SET LOCAL session_replication_role=origin;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company']
 WHERE action_id LIKE 'can_view_costs.%' OR action_id LIKE 'can_view_margins.%' OR action_id IN('can_view_orders.1','can_view_order_amounts.1','can_view_order_amounts.2','can_view_order_amounts.3');
SET LOCAL request.headers='{"x-azienda-scheda":"afc20000-0000-4000-a000-000000000001"}';
SET LOCAL request.jwt.claim.role='authenticated';


SET LOCAL request.jwt.claim.sub='afc20000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"afc20000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $plain$
DECLARE r jsonb;
BEGIN
 r:=private.office_company_rights('afc20000-0000-4000-a000-000000000001');
 IF NOT((r->>'costs')::boolean AND (r->>'margins')::boolean AND (r->>'personal')::boolean AND (r->>'amounts')::boolean) THEN RAISE EXCEPTION 'No-rule user lost native rights: %',r;END IF;
END $plain$;
RESET ROLE;

SET LOCAL request.jwt.claim.sub='afc20000-0000-4000-a000-000000000011';
SET LOCAL request.jwt.claims='{"sub":"afc20000-0000-4000-a000-000000000011","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $margins$
DECLARE r jsonb;
BEGIN
 r:=private.office_company_rights('afc20000-0000-4000-a000-000000000001');
 IF (r->>'margins')::boolean IS NOT FALSE THEN RAISE EXCEPTION 'Margin deny kept margins: %',r;END IF;
 IF NOT((r->>'costs')::boolean AND (r->>'personal')::boolean AND (r->>'amounts')::boolean) THEN RAISE EXCEPTION 'Margin deny leaked into costs or amounts: %',r;END IF;
END $margins$;
RESET ROLE;

SET LOCAL request.jwt.claim.sub='afc20000-0000-4000-a000-000000000012';
SET LOCAL request.jwt.claims='{"sub":"afc20000-0000-4000-a000-000000000012","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $personal$
DECLARE r jsonb;
BEGIN
 r:=private.office_company_rights('afc20000-0000-4000-a000-000000000001');
 IF (r->>'personal')::boolean IS NOT FALSE THEN RAISE EXCEPTION 'Personnel cost deny kept personal: %',r;END IF;
 IF NOT((r->>'costs')::boolean AND (r->>'margins')::boolean) THEN RAISE EXCEPTION 'Personnel deny leaked into costs or margins: %',r;END IF;
END $personal$;
RESET ROLE;

SET LOCAL request.jwt.claim.sub='afc20000-0000-4000-a000-000000000013';
SET LOCAL request.jwt.claims='{"sub":"afc20000-0000-4000-a000-000000000013","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $costs$
DECLARE r jsonb;
BEGIN
 r:=private.office_company_rights('afc20000-0000-4000-a000-000000000001');
 IF (r->>'costs')::boolean IS NOT FALSE OR (r->>'personal')::boolean IS NOT FALSE THEN RAISE EXCEPTION 'Cost detail deny kept costs: %',r;END IF;
 IF NOT((r->>'margins')::boolean AND (r->>'amounts')::boolean) THEN RAISE EXCEPTION 'Cost deny leaked into margins or amounts: %',r;END IF;
 -- Il «no» non tocca il permesso vecchio ufficio acquisti.
 IF public.puo_vedere_costi('afc20000-0000-4000-a000-000000000001') THEN RAISE EXCEPTION 'Cost detail deny kept puo_vedere_costi';END IF;
END $costs$;
RESET ROLE;

SET LOCAL request.jwt.claim.sub='afc20000-0000-4000-a000-000000000014';
SET LOCAL request.jwt.claims='{"sub":"afc20000-0000-4000-a000-000000000014","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $purch$
BEGIN
 -- Il «no» vale solo dentro l'azione: l'ufficio acquisti resta com'era.
 IF NOT public.puo_vedere_costi('afc20000-0000-4000-a000-000000000001') THEN RAISE EXCEPTION 'Cost deny removed purchasing access';END IF;
END $purch$;
RESET ROLE;

SET LOCAL request.jwt.claim.sub='afc20000-0000-4000-a000-000000000010';
SET LOCAL request.jwt.claims='{"sub":"afc20000-0000-4000-a000-000000000010","role":"authenticated"}';
SET LOCAL ROLE authenticated;
DO $plain2$
BEGIN
 IF NOT public.puo_vedere_costi('afc20000-0000-4000-a000-000000000001') THEN RAISE EXCEPTION 'No-rule user lost puo_vedere_costi';END IF;
END $plain2$;
RESET ROLE;
-- Tabelle dei costi: riga visibile a chi non ha regole, nascosta con il «no», visibile a chi ha anche gli acquisti.
SET LOCAL session_replication_role=replica;
INSERT INTO public.cost_categories(company_id,name) VALUES('afc20000-0000-4000-a000-000000000001','cm-prova');
INSERT INTO public.conti_costo_voce_cantiere(company_id,conto,voce)
VALUES('afc20000-0000-4000-a000-000000000001','cm-prova','materiali');
SET LOCAL session_replication_role=origin;
DO $tabs$
DECLARE u text;expected int;got int;
BEGIN
 IF EXISTS(SELECT 1 FROM pg_policy p WHERE p.polname<>'Permesso costi: legge' AND pg_get_expr(p.polqual,p.polrelid) LIKE '%aziende_con_permesso(''can_view_costs''::text) || aziende_con_permesso(''can_manage_purchasing''::text)%') THEN
  RAISE EXCEPTION 'Una regola costi usa ancora il vecchio elenco';END IF;
 FOREACH u IN ARRAY ARRAY['010','013','014'] LOOP
  expected:=CASE u WHEN '013' THEN 0 ELSE 1 END;
  PERFORM set_config('request.jwt.claims',format('{"sub":"afc20000-0000-4000-a000-000000000%s","role":"authenticated"}',u),true);
  PERFORM set_config('request.jwt.claim.sub',format('afc20000-0000-4000-a000-000000000%s',u),true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO got FROM public.cost_categories WHERE name='cm-prova';
  IF got<>expected THEN RAISE EXCEPTION 'cost_categories: accesso inatteso per %',u;END IF;
  SELECT count(*) INTO got FROM public.conti_costo_voce_cantiere WHERE conto='cm-prova';
  RESET ROLE;
  IF got<>expected THEN RAISE EXCEPTION 'conti_costo_voce_cantiere utente %: attese % righe, viste %',u,expected,got;END IF;
 END LOOP;
END $tabs$;
-- Margini nelle regole di riga e nelle funzioni.
DO $mg$
DECLARE u text;expected boolean;got boolean;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policy p WHERE pg_get_expr(p.polqual,p.polrelid) LIKE '%authorization_margins_denied%') THEN
  RAISE EXCEPTION 'Nessuna regola di riga usa il controllo dei margini';END IF;
 IF EXISTS(SELECT 1 FROM pg_policy p WHERE (coalesce(pg_get_expr(p.polqual,p.polrelid),'')||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')) ~ 'can_view_margins::text, (c\.)?(company_id|id)\)'
   AND (coalesce(pg_get_expr(p.polqual,p.polrelid),'')||coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')) !~ 'authorization_margins_denied') THEN
  RAISE EXCEPTION 'Regola margini senza controllo';END IF;
 IF pg_get_functiondef('public.contract_cost_snapshot(uuid,uuid)'::regprocedure) NOT LIKE '%authorization_margins_denied%' THEN RAISE EXCEPTION 'contract_cost_snapshot senza controllo';END IF;
 FOREACH u IN ARRAY ARRAY['010','011','012'] LOOP
  expected:=(u='011');
  got:=private.authorization_margins_denied(('afc20000-0000-4000-a000-000000000'||u)::uuid,'afc20000-0000-4000-a000-000000000001');
  IF got IS DISTINCT FROM expected THEN RAISE EXCEPTION 'margins_denied utente %: atteso %, visto %',u,expected,got;END IF;
 END LOOP;
END $mg$;
-- Previsionale e report: il «no» toglie solo la propria gamba dell'elenco.
SET LOCAL session_replication_role=replica;
INSERT INTO auth.users(id,email) VALUES('afc20000-0000-4000-a000-000000000015','cm-forecast@example.test'),('afc20000-0000-4000-a000-000000000016','cm-forecast2@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked) SELECT u.id,'afc20000-0000-4000-a000-000000000001','S','U',u.email,false FROM auth.users u WHERE u.email IN('cm-forecast@example.test','cm-forecast2@example.test');
INSERT INTO public.user_roles(user_id,role) SELECT u.id,'company_staff' FROM auth.users u WHERE u.email IN('cm-forecast@example.test','cm-forecast2@example.test');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_forecast,can_view_tesoreria,action_permissions) VALUES
 ('afc20000-0000-4000-a000-000000000015','afc20000-0000-4000-a000-000000000001',false,true,true,false,'{"version":1,"actions":{"can_view_forecast.2":{"decision":"deny","scope":"company"}}}'),
 ('afc20000-0000-4000-a000-000000000016','afc20000-0000-4000-a000-000000000001',false,true,true,true,'{"version":1,"actions":{"can_view_forecast.2":{"decision":"deny","scope":"company"}}}');
SET LOCAL session_replication_role=origin;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id LIKE 'can_view_forecast.%' OR action_id LIKE 'can_view_financial_reports.%';
DO $fc$
DECLARE u text;expected boolean;got boolean;
BEGIN
 FOREACH u IN ARRAY ARRAY['015','016'] LOOP
  expected:=(u='016');
  PERFORM set_config('request.jwt.claims',format('{"sub":"afc20000-0000-4000-a000-000000000%s","role":"authenticated"}',u),true);
  PERFORM set_config('request.jwt.claim.sub',format('afc20000-0000-4000-a000-000000000%s',u),true);
  SET LOCAL ROLE authenticated;
  got:=public.puo_vedere_finanza('afc20000-0000-4000-a000-000000000001');
  RESET ROLE;
  IF got IS DISTINCT FROM expected THEN RAISE EXCEPTION 'puo_vedere_finanza utente %: atteso %, visto %',u,expected,got;END IF;
 END LOOP;
END $fc$;
-- Cruscotto: il «no» sulla consultazione toglie la gamba cruscotto, chi ha anche altro resta.
SET LOCAL session_replication_role=replica;
INSERT INTO auth.users(id,email) VALUES('afc20000-0000-4000-a000-000000000017','cm-crus@example.test'),('afc20000-0000-4000-a000-000000000018','cm-crus2@example.test');
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_blocked) SELECT u.id,'afc20000-0000-4000-a000-000000000001','S','U',u.email,false FROM auth.users u WHERE u.email IN('cm-crus@example.test','cm-crus2@example.test');
INSERT INTO public.user_roles(user_id,role) SELECT u.id,'company_staff' FROM auth.users u WHERE u.email IN('cm-crus@example.test','cm-crus2@example.test');
INSERT INTO public.staff_permissions(user_id,company_id,must_change_password,permessi_dettagliati,can_view_cruscotto,can_view_tesoreria,action_permissions) VALUES
 ('afc20000-0000-4000-a000-000000000017','afc20000-0000-4000-a000-000000000001',false,true,true,false,'{"version":1,"actions":{"can_view_cruscotto.1":{"decision":"deny","scope":"company"}}}'),
 ('afc20000-0000-4000-a000-000000000018','afc20000-0000-4000-a000-000000000001',false,true,true,true,'{"version":1,"actions":{"can_view_cruscotto.1":{"decision":"deny","scope":"company"}}}');
SET LOCAL session_replication_role=origin;
UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id LIKE 'can_view_cruscotto.%';
DO $cr$
DECLARE u text;expected boolean;got boolean;
BEGIN
 FOREACH u IN ARRAY ARRAY['017','018'] LOOP
  expected:=(u='018');
  PERFORM set_config('request.jwt.claims',format('{"sub":"afc20000-0000-4000-a000-000000000%s","role":"authenticated"}',u),true);
  PERFORM set_config('request.jwt.claim.sub',format('afc20000-0000-4000-a000-000000000%s',u),true);
  SET LOCAL ROLE authenticated;
  got:=public.puo_vedere_finanza('afc20000-0000-4000-a000-000000000001');
  RESET ROLE;
  IF got IS DISTINCT FROM expected THEN RAISE EXCEPTION 'cruscotto utente %: atteso %, visto %',u,expected,got;END IF;
 END LOOP;
END $cr$;
ROLLBACK;
