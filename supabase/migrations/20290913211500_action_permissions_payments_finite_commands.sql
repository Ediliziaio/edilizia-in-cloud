BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';
DO $locks$
DECLARE original regprocedure:='private.incasso_importato_blocca_fattura(uuid,uuid)'::regprocedure;body text;definition text;owner oid;n integer;name text;
BEGIN
 SELECT prosrc,proowner INTO body,owner FROM pg_proc WHERE oid=original AND prosecdef;
 IF md5(body) IS DISTINCT FROM 'efd7222b9a671d82a0a34a73ff9a427b' THEN RAISE EXCEPTION 'Imported payment source-lock drift' USING ERRCODE='55000';END IF;
 FOREACH n IN ARRAY ARRAY[1,3] LOOP
  name:='authorization_payments_imported_lock_'||n;
  definition:=regexp_replace(pg_get_functiondef(original),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.'||name);
  definition:=replace(definition,'public.puo_incassare_fatture(p_company)','public.authorization_payments_effective(p_company,''can_manage_payments.'||n||''')');
  definition:=regexp_replace(definition,'\m(begin)\M','\1'||format(E'\n PERFORM public.authorization_payments_write_check(p_company,%L);\n IF public.authorization_payments_source(p_company,''invoice'',p_invoice) IS NOT TRUE THEN RAISE EXCEPTION ''Payment source unavailable'' USING ERRCODE=''42501'';END IF;\n','can_manage_payments.'||n),'i');
  EXECUTE definition;
  EXECUTE format('ALTER FUNCTION private.%I(uuid,uuid)OWNER TO %I',name,pg_get_userbyid(owner));
  EXECUTE format('REVOKE ALL ON FUNCTION private.%I(uuid,uuid)FROM PUBLIC,anon,authenticated,service_role',name);
  EXECUTE format('GRANT EXECUTE ON FUNCTION private.%I(uuid,uuid)TO eic_payments_executor',name);
 END LOOP;
END $locks$;
-- Keep the native payment-row lock without granting UPDATE merely to lock
-- a row selected for DELETE. The parent invoice lock is already held above.
CREATE FUNCTION private.authorization_payments_imported_payment_lock(c uuid,i uuid,p uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM public.authorization_payments_write_check(c,'can_manage_payments.3');
 IF public.authorization_payments_source(c,'invoice',i) IS NOT TRUE THEN RAISE EXCEPTION 'Payment source unavailable' USING ERRCODE='42501';END IF;
 PERFORM 1 FROM public.invoice_payments WHERE id=p AND invoice_id=i AND company_id=c FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payment unavailable' USING ERRCODE='P0002';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_payments_imported_payment_lock(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_payments_imported_payment_lock(uuid,uuid,uuid) TO eic_payments_executor;
-- Positive grants are confined to the command role and actual visible parent.
-- Original commercial restrictions still apply to every financial row.
CREATE POLICY authorization_payments_receipt_read ON public.invoice_payments FOR SELECT TO eic_payments_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND EXISTS(SELECT 1 FROM public.invoices i WHERE i.id=invoice_id AND i.company_id=invoice_payments.company_id AND i.deleted_at IS NULL)
  AND(coalesce(((SELECT public.authorization_payments_context())->company_id::text->'can_manage_payments.1'->>'granted')::boolean,false)
   OR coalesce(((SELECT public.authorization_payments_context())->company_id::text->'can_manage_payments.3'->>'granted')::boolean,false)
   OR coalesce(((SELECT public.authorization_payments_context())->company_id::text->'can_manage_payments.5'->>'granted')::boolean,false)));
CREATE POLICY authorization_payments_receive_imported ON public.invoice_payments FOR INSERT TO eic_payments_executor
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_payments_context())->company_id::text->'can_manage_payments.1'->>'granted')::boolean,false)
  AND EXISTS(SELECT 1 FROM public.invoices i WHERE i.id=invoice_id AND i.company_id=invoice_payments.company_id AND i.deleted_at IS NULL));
CREATE POLICY authorization_payments_reverse_imported ON public.invoice_payments FOR DELETE TO eic_payments_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_payments_context())->company_id::text->'can_manage_payments.3'->>'granted')::boolean,false)
  AND EXISTS(SELECT 1 FROM public.invoices i WHERE i.id=invoice_id AND i.company_id=invoice_payments.company_id AND i.deleted_at IS NULL));
CREATE POLICY authorization_payments_read_native_receipt ON public.movimenti_cassa_native FOR SELECT TO eic_payments_executor
 USING(company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_payments_context())->company_id::text->'can_manage_payments.3'->>'granted')::boolean,false)
  AND EXISTS(SELECT 1 FROM public.documenti_fiscali d WHERE d.id=documento_id AND d.company_id=movimenti_cassa_native.company_id AND d.deleted_at IS NULL));
CREATE FUNCTION public.authorization_payments_receive(c uuid,kind text,source uuid,request uuid,amount numeric,method text,payment_date date,reference text DEFAULT NULL,note text DEFAULT NULL,options jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM public.authorization_payments_write_check(c,'can_manage_payments.1');
 IF public.authorization_payments_source(c,CASE WHEN kind='invoice' THEN 'invoice' ELSE 'fiscal' END,source) IS NOT TRUE THEN RAISE EXCEPTION 'Payment source unavailable' USING ERRCODE='42501';END IF;
 IF kind='fiscal' THEN RETURN to_jsonb(private.authorization_payments_receive_native(c,source,request,amount,method,payment_date,reference,note));
 ELSIF kind='fiscal_allocations' THEN RETURN to_jsonb(private.authorization_payments_receive_allocations_native(c,source,request,amount,method,payment_date,reference,note,options->'quote'));
 ELSIF kind='invoice' THEN RETURN private.authorization_payments_receive_imported_native(c,source,request,amount,payment_date,method);
 ELSIF kind='withholding' THEN RETURN to_jsonb(private.authorization_payments_receive_withholding_native(c,source,amount,(options->>'ritenuta')::numeric,(options->>'commissioni')::numeric,(options->>'netto')::numeric,payment_date,options->>'banca',reference,request,(options->>'confermato')::boolean));END IF;
 RAISE EXCEPTION 'Unknown receipt source' USING ERRCODE='22023';
END $fn$;
CREATE FUNCTION public.authorization_payments_recover(c uuid,kind text,source uuid,request uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM public.authorization_payments_write_check(c,'can_manage_payments.1');
 IF public.authorization_payments_source(c,CASE WHEN kind='invoice'THEN 'invoice'ELSE 'fiscal'END,source)IS NOT TRUE THEN RAISE EXCEPTION 'Payment source unavailable' USING ERRCODE='42501';END IF;
 IF kind='invoice'THEN RETURN to_jsonb(private.authorization_payments_recover_imported_native(c,source,request));
 ELSIF kind='fiscal'THEN RETURN to_jsonb(private.authorization_payments_recover_native(c,source,request));END IF;
 RAISE EXCEPTION 'Unknown payment source' USING ERRCODE='22023';
END $fn$;
CREATE FUNCTION public.authorization_payments_reverse_receipt(c uuid,kind text,source uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM public.authorization_payments_write_check(c,'can_manage_payments.3');
 IF public.authorization_payments_source(c,CASE WHEN kind='invoice' THEN 'imported_receipt' ELSE 'native_receipt' END,source) IS NOT TRUE THEN RAISE EXCEPTION 'Payment source unavailable' USING ERRCODE='42501';END IF;
 IF kind='fiscal' THEN PERFORM private.authorization_payments_reverse_native(c,source);RETURN jsonb_build_object('reversed',true);
 ELSIF kind='invoice' THEN RETURN private.authorization_payments_reverse_imported_native(source);END IF;
 RAISE EXCEPTION 'Unknown reversal source' USING ERRCODE='22023';
END $fn$;
CREATE FUNCTION public.authorization_payments_spend(c uuid,cost uuid,request uuid,amount numeric,payment_date date,method text,reference text DEFAULT NULL,bank uuid DEFAULT NULL,existing uuid DEFAULT NULL,bank_account uuid DEFAULT NULL,liquidity_account uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF bank IS NULL AND existing IS NULL THEN PERFORM public.authorization_payments_write_check(c,'can_manage_payments.2');END IF;
 IF public.authorization_payments_source(c,'cost',cost) IS NOT TRUE THEN RAISE EXCEPTION 'Payment source unavailable' USING ERRCODE='42501';END IF;
 IF bank IS NOT NULL OR existing IS NOT NULL THEN
  PERFORM public.authorization_payments_write_check(c,'can_manage_payments.5');
  IF bank IS NULL OR public.authorization_payments_source(c,'bank',bank) IS NOT TRUE THEN RAISE EXCEPTION 'Bank evidence unavailable' USING ERRCODE='42501';END IF;
  RETURN private.authorization_payments_spend_native(cost,request,amount,payment_date,method,reference,bank,existing);
 END IF;
 RETURN private.authorization_payments_spend_account_native(cost,request,amount,payment_date,method,reference,bank_account,liquidity_account);
END $fn$;
CREATE FUNCTION public.authorization_payments_reverse_spend(c uuid,cost uuid,payment_date date DEFAULT (now() at time zone 'Europe/Rome')::date)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM public.authorization_payments_write_check(c,'can_manage_payments.4');
 IF public.authorization_payments_source(c,'cost',cost) IS NOT TRUE THEN RAISE EXCEPTION 'Payment source unavailable' USING ERRCODE='42501';END IF;
 PERFORM private.authorization_payments_reverse_spend_native(cost,payment_date);
END $fn$;
DO $facades$
DECLARE f record;
BEGIN
 GRANT CREATE ON SCHEMA public TO eic_payments_executor;
 FOR f IN SELECT p.oid::regprocedure signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname=ANY(ARRAY['authorization_payments_receive','authorization_payments_recover','authorization_payments_reverse_receipt','authorization_payments_spend','authorization_payments_reverse_spend']) LOOP
  EXECUTE format('ALTER FUNCTION %s OWNER TO eic_payments_executor',f.signature);
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',f.signature);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f.signature);
 END LOOP;
 REVOKE CREATE ON SCHEMA public FROM eic_payments_executor;
END $facades$;
COMMIT;
