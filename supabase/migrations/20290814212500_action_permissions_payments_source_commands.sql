-- Finite source commands reused by Costs, received invoices and their panels.
-- Native accounting/account/SAL/receipt rules remain in their exact bodies.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $source_commands$
DECLARE s record;p pg_proc%rowtype;d text;gate text;prefix text;copy text;f regprocedure;
BEGIN
 FOR s IN SELECT *FROM(VALUES
 ('private.pagamento_costo_annulla_dedicato(uuid,timestamptz)',ARRAY['cf88d9aef6f08a6cde9dbccbf3a8baa2'],true,'4','p.company_id','authorization_payments_remove_cost_native'),
 ('private.registra_pagamenti_costi_autorizzato(uuid[],date,boolean)',ARRAY['777c449d0e9eee8873b4b75144482751'],true,'batch','azienda','authorization_payments_batch_native'),
 ('public.collega_pagamento_sal_fattura(uuid,uuid)',ARRAY['74541f3a01f2167ebcf69884d51b441d'],false,'5','c.company_id','authorization_payments_link_sal_native'),
 -- Production (905c, invoker) was replaced outside the repository; a from-scratch
 -- replay ends at 6ce6 (20290316140000 patched in place by 20290317090000 ..
 -- 20290510094000; measured by run 31). Only a leading check is added and no
 -- copy is made, so either native mode is retained as it is (NULL).
 ('public.bank_conferma_ripartizione(uuid,uuid,jsonb,text)',ARRAY['905c2cdc193a69b95691f3d0f9e81495','6ce637deb5c8013a9d25b5d67ee0800f'],NULL::boolean,'5','p_company',NULL)
 )v(sig,hashes,definer,activity,company_expr,new_name)LOOP
  f:=s.sig::regprocedure;SELECT *INTO STRICT p FROM pg_proc WHERE oid=f;
  IF md5(p.prosrc)<>ALL(s.hashes) OR(s.definer IS NOT NULL AND p.prosecdef IS DISTINCT FROM s.definer)THEN RAISE EXCEPTION 'Payment source command drift:% (%)',f,md5(p.prosrc)USING ERRCODE='55000';END IF;
  -- Cost/SAL commands derive the actual company only after reading their
  -- native source. Fresh checks run at that exact existing gate, before noop.
  gate:=CASE WHEN s.activity='batch'THEN 'CASE WHEN p_storno THEN ''can_manage_payments.4''ELSE ''can_manage_payments.2''END'ELSE quote_literal('can_manage_payments.'||s.activity)END;
  d:=pg_get_functiondef(f);
  IF s.company_expr='p_company'THEN d:=regexp_replace(d,'\m(begin)\M','\1'||E'\n PERFORM public.authorization_payments_write_check(p_company,''can_manage_payments.5'');\n','i');
  ELSIF s.activity='batch'THEN d:=replace(d,'  perform public.spesa_pagamento_autorizza(azienda);','  PERFORM public.authorization_payments_write_check(azienda,'||gate||');'||E'\n  perform public.spesa_pagamento_autorizza(azienda);');
  ELSE d:=replace(d,'perform public.spesa_pagamento_autorizza('||s.company_expr||');','PERFORM public.authorization_payments_write_check('||s.company_expr||','||gate||');perform public.spesa_pagamento_autorizza('||s.company_expr||');');END IF;
  IF d=pg_get_functiondef(f)THEN RAISE EXCEPTION 'Payment source gate missing' USING ERRCODE='55000';END IF;
  EXECUTE d;
  IF(to_jsonb((SELECT x FROM pg_proc x WHERE oid=f))-'prosrc')IS DISTINCT FROM(to_jsonb(p)-'prosrc')THEN RAISE EXCEPTION 'Payment source native metadata changed' USING ERRCODE='55000';END IF;
  IF s.new_name IS NOT NULL THEN
   copy:=regexp_replace(d,'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.'||s.new_name);
   IF NOT s.definer THEN copy:=replace(copy,E' LANGUAGE plpgsql\n',E' LANGUAGE plpgsql\n SECURITY DEFINER\n');END IF;
   copy:=replace(copy,'private.puo_gestire_pagamenti_costi(p.company_id,false)','public.authorization_payments_effective(p.company_id,''can_manage_payments.4'')');
   copy:=replace(copy,'private.puo_gestire_pagamenti_costi(azienda,true)','public.authorization_payments_effective(azienda,'||gate||')');
   copy:=replace(copy,'public.storna_pagamenti_costo(cid,p_data)','private.authorization_payments_reverse_spend_native(cid,p_data)');
   copy:=replace(copy,'public.registra_pagamento_costo(cid,gen_random_uuid(),null,p_data)','private.authorization_payments_spend_account_native(cid,gen_random_uuid(),null,p_data,''bonifico'',null)');
   copy:=replace(copy,'public.annulla_saldo_fattura_ricevuta(','private.authorization_payments_reverse_supplier_native(');
   EXECUTE copy;f:=to_regprocedure('private.'||s.new_name||'('||oidvectortypes(p.proargtypes)||')');
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',f);
   EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO eic_payments_executor',f);
  END IF;
 END LOOP;
END $source_commands$;
-- Exact owner callback for received-payment reversal: native certificate,
-- rates, dates, closed periods and financial row triggers remain unchanged.
DO $supplier_reverse$
DECLARE target regprocedure;row_before pg_proc%rowtype;d text;copied boolean:=false;
BEGIN
 FOR target IN SELECT funzione FROM private.fattura_rpc_implementazioni('public.annulla_saldo_fattura_ricevuta(uuid,uuid)'::regprocedure)LOOP
  SELECT *INTO STRICT row_before FROM pg_proc WHERE oid=target;
  IF md5(row_before.prosrc)<>'ec90ed306b0bc7594be0eb7cb55f2467'THEN RAISE EXCEPTION 'Supplier payment reversal drift (%)',md5(row_before.prosrc) USING ERRCODE='55000';END IF;
  d:=regexp_replace(pg_get_functiondef(target),'\m(begin)\M','\1'||E'\n PERFORM public.authorization_payments_write_check(f.company_id,''can_manage_payments.4'');\n','i');EXECUTE d;
  IF(to_jsonb((SELECT p FROM pg_proc p WHERE oid=target))-'prosrc')IS DISTINCT FROM(to_jsonb(row_before)-'prosrc')THEN RAISE EXCEPTION 'Supplier reversal metadata changed' USING ERRCODE='55000';END IF;
  IF row_before.prosecdef THEN
   d:=regexp_replace(d,'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.authorization_payments_reverse_supplier_native');EXECUTE d;
   REVOKE ALL ON FUNCTION private.authorization_payments_reverse_supplier_native(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
   GRANT EXECUTE ON FUNCTION private.authorization_payments_reverse_supplier_native(uuid,uuid)TO eic_payments_executor;copied:=true;
  END IF;
 END LOOP;
 IF NOT copied THEN RAISE EXCEPTION 'Supplier reversal owner callback missing' USING ERRCODE='55000';END IF;
END $supplier_reverse$;
CREATE FUNCTION public.authorization_payments_remove_cost(c uuid,m uuid,version timestamptz)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE cost uuid;
BEGIN
 PERFORM public.authorization_payments_write_check(c,'can_manage_payments.4');
 SELECT cost_id INTO cost FROM public.prima_nota_entries WHERE id=m AND company_id=c;
 -- A source-only scalar getter is used below when PN consultation is absent.
 IF cost IS NULL THEN SELECT p.cost_id INTO cost FROM private.authorization_payments_cost_payment_parent(c,m)p;END IF;
 IF cost IS NULL OR public.authorization_payments_source(c,'cost',cost)IS NOT TRUE THEN RAISE EXCEPTION 'Cost payment unavailable' USING ERRCODE='42501';END IF;
 RETURN private.authorization_payments_remove_cost_native(m,version);
END $fn$;
CREATE FUNCTION private.authorization_payments_cost_payment_parent(c uuid,m uuid)
RETURNS TABLE(cost_id uuid)LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT p.cost_id FROM public.prima_nota_entries p WHERE p.id=m AND p.company_id=c AND p.direction='uscita'AND p.cost_id IS NOT NULL
  AND auth.uid()IS NOT NULL AND public.user_can_access_company(c)AND NOT public.utente_bloccato()
$fn$;
REVOKE ALL ON FUNCTION private.authorization_payments_cost_payment_parent(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_payments_cost_payment_parent(uuid,uuid)TO eic_payments_executor;
CREATE FUNCTION public.authorization_payments_batch(c uuid,ids uuid[],payment_date date DEFAULT CURRENT_DATE,reversal boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE id uuid;
BEGIN
 PERFORM public.authorization_payments_write_check(c,CASE WHEN reversal THEN 'can_manage_payments.4'ELSE 'can_manage_payments.2'END);
 IF cardinality(ids)NOT BETWEEN 1 AND 100 OR array_position(ids,NULL)IS NOT NULL THEN RAISE EXCEPTION 'Invalid cost list' USING ERRCODE='22023';END IF;
 FOREACH id IN ARRAY ids LOOP IF public.authorization_payments_source(c,'cost',id)IS NOT TRUE THEN RAISE EXCEPTION 'Cost source unavailable' USING ERRCODE='42501';END IF;END LOOP;
 PERFORM private.authorization_payments_batch_native(ids,payment_date,reversal);
END $fn$;
CREATE FUNCTION public.authorization_payments_link_sal(c uuid,cost uuid,payment uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM public.authorization_payments_write_check(c,'can_manage_payments.5');
 IF public.authorization_payments_source(c,'cost',cost)IS NOT TRUE THEN RAISE EXCEPTION 'Cost source unavailable' USING ERRCODE='42501';END IF;
 PERFORM private.authorization_payments_link_sal_native(payment,cost);
END $fn$;
DO $facades$DECLARE f record;BEGIN
 GRANT CREATE ON SCHEMA public TO eic_payments_executor;
 FOR f IN SELECT p.oid::regprocedure signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'AND p.proname=ANY(ARRAY['authorization_payments_remove_cost','authorization_payments_batch','authorization_payments_link_sal'])LOOP
  EXECUTE format('ALTER FUNCTION %s OWNER TO eic_payments_executor',f.signature);
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',f.signature);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f.signature);
 END LOOP;REVOKE CREATE ON SCHEMA public FROM eic_payments_executor;
END $facades$;
COMMIT;
