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
ROLLBACK;
