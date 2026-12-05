-- Source constructors retain their original invoker business bodies and RLS.
-- Only the nested invoice constructor is bound to the existing finite create2.
BEGIN;
SET LOCAL lock_timeout='3s';
DO $sources$
DECLARE spec record;target regprocedure;targets regprocedure[];body text;definition text;acl aclitem[];owner oid;mode boolean;copy_sql text;created boolean;
BEGIN
 FOR spec IN SELECT * FROM(VALUES
  ('public.documento_fattura_da_ddt(uuid,uuid,jsonb)','463305357a514c6a96cbe5bbd0703ef1','authorization_billing_ddt_native','p_company_id',''),
  ('public.documento_fattura_da_ddt_multipli(uuid,uuid[],jsonb)','33ef947d34189b002b34227bcdbef265','authorization_billing_ddts_native','p_company_id',''),
  ('public.assistenza_crea_fattura(uuid,jsonb)','13ff56c01e8d4afefbb4928f468e4d98','authorization_billing_ticket_native','v_ticket.company_id',
   '  select * into v_ticket from public.tickets where id = p_ticket for update;'),
  ('public.manutenzione_crea_fattura_canone(uuid,date,date,jsonb)','cf438bc1c71ca3fdc0ccd57952719d2d','authorization_billing_contract_native','v_contratto.company_id',
   ' select * into v_contratto from public.contratti_manutenzione where id=p_contratto for update;')
 )x(signature,fingerprint,new_name,company_expr,source_anchor) LOOP
  created:=false;
  IF spec.new_name='authorization_billing_ddt_native' THEN
   SELECT array_agg(funzione) INTO targets FROM private.fattura_rpc_implementazioni(spec.signature::regprocedure);
  ELSE targets:=ARRAY[spec.signature::regprocedure];END IF;
  FOREACH target IN ARRAY targets LOOP
   SELECT prosrc,proacl,proowner,prosecdef INTO body,acl,owner,mode FROM pg_proc WHERE oid=target;
   IF md5(body) IS DISTINCT FROM spec.fingerprint OR strpos(body,'public.documento_crea(')=0 THEN
    RAISE EXCEPTION 'Fiscal source constructor drift: % (%)',target,md5(body) USING ERRCODE='55000';END IF;
   definition:=pg_get_functiondef(target);
   IF spec.source_anchor<>'' THEN
    IF strpos(body,spec.source_anchor)=0 THEN RAISE EXCEPTION 'Fiscal source anchor drift' USING ERRCODE='55000';END IF;
    definition:=replace(definition,spec.source_anchor,spec.source_anchor||E'\n PERFORM public.authorization_billing_write_check('||spec.company_expr||',''can_view_billing.2'');');
   ELSE
    IF cardinality(string_to_array(body,'begin'))<>2 THEN RAISE EXCEPTION 'Fiscal source entry changed' USING ERRCODE='55000';END IF;
    definition:=replace(definition,'begin','begin'||E'\n PERFORM public.authorization_billing_write_check('||spec.company_expr||',''can_view_billing.2'');');
   END IF;
   EXECUTE definition;
   IF(SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl OR(SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR(SELECT prosecdef FROM pg_proc WHERE oid=target)<>mode THEN
    RAISE EXCEPTION 'Fiscal source privileges changed' USING ERRCODE='55000';END IF;
   IF NOT mode OR target=spec.signature::regprocedure THEN
    copy_sql:=regexp_replace(pg_get_functiondef(target),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.'||spec.new_name);
    IF mode THEN copy_sql:=regexp_replace(copy_sql,'\mSECURITY[[:space:]]+DEFINER\M','SECURITY INVOKER','i');END IF;
    copy_sql:=replace(copy_sql,'public.documento_crea(','public.authorization_billing_create(');
    copy_sql:=replace(copy_sql,'public.puo_gestire_documento_fiscale(','private.authorization_billing_create_manage(');
    IF spec.new_name='authorization_billing_contract_native' THEN
     IF strpos(body,'public.has_permission(auth.uid(),''can_view_billing'') is not true')=0 THEN RAISE EXCEPTION 'Fiscal contract permission drift' USING ERRCODE='55000';END IF;
     copy_sql:=replace(copy_sql,'public.has_permission(auth.uid(),''can_view_billing'') is not true',
      'private.authorization_billing_create_manage(v_contratto.company_id,''fattura'') is not true');
    END IF;
    EXECUTE copy_sql;
    EXECUTE format('REVOKE ALL ON FUNCTION private.%I(%s) FROM PUBLIC,anon,authenticated,service_role',spec.new_name,pg_get_function_identity_arguments(target));
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.%I(%s) TO eic_billing_create_executor',spec.new_name,pg_get_function_identity_arguments(target));
    created:=true;
   END IF;
  END LOOP;
  IF NOT created THEN RAISE EXCEPTION 'Fiscal source invoker missing' USING ERRCODE='55000';END IF;
 END LOOP;
END $sources$;
CREATE POLICY authorization_billing_source_order_link ON public.fattura_ordine FOR INSERT TO eic_billing_create_executor
 WITH CHECK(company_id=(SELECT public.get_my_company_id()) AND coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.2'->>'granted')::boolean,false)
  AND EXISTS(SELECT 1 FROM public.documenti_fiscali d WHERE d.id=fattura_id AND d.company_id=fattura_ordine.company_id AND d.stato='bozza' AND d.deleted_at IS NULL)
  AND EXISTS(SELECT 1 FROM public.orders_visibili o WHERE o.id=ordine_id AND o.company_id=fattura_ordine.company_id));
CREATE FUNCTION public.authorization_billing_create_source(c uuid,kind text,source uuid,ids uuid[] DEFAULT NULL,data jsonb DEFAULT '{}'::jsonb,options jsonb DEFAULT '{}'::jsonb,period_start date DEFAULT NULL,period_end date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE selected_source uuid;source_company uuid;
BEGIN
 PERFORM public.authorization_billing_write_check(c,'can_view_billing.2');
 IF auth.uid() IS NULL OR c IS NULL THEN RAISE EXCEPTION 'Fiscal source unavailable' USING ERRCODE='42501';END IF;
 IF kind IN('ddt','ddts') THEN
  IF NOT public.puo_gestire_documento_fiscale(c,'ddt') THEN RAISE EXCEPTION 'Native DDT management required' USING ERRCODE='42501';END IF;
  IF kind='ddt' THEN ids:=ARRAY[source];END IF;
  IF cardinality(ids) NOT BETWEEN 1 AND 100 OR ids IS NULL THEN RAISE EXCEPTION 'Select valid DDT sources' USING ERRCODE='22023';END IF;
  FOREACH selected_source IN ARRAY ids LOOP
   PERFORM 1 FROM public.documenti_fiscali d WHERE d.id=selected_source AND d.company_id=c AND d.tipo='ddt' AND d.deleted_at IS NULL FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'DDT source unavailable' USING ERRCODE='42501';END IF;
  END LOOP;
  IF kind='ddt' THEN RETURN private.authorization_billing_ddt_native(c,source,data);END IF;
  RETURN private.authorization_billing_ddts_native(c,ids,options);
 ELSIF kind='ticket' THEN
  SELECT company_id INTO source_company FROM public.tickets WHERE tickets.id=source FOR UPDATE;
  IF source_company IS DISTINCT FROM c THEN RAISE EXCEPTION 'Ticket source unavailable' USING ERRCODE='42501';END IF;
  RETURN private.authorization_billing_ticket_native(source,data);
 ELSIF kind='contract' THEN
  SELECT company_id INTO source_company FROM public.contratti_manutenzione WHERE contratti_manutenzione.id=source FOR UPDATE;
  IF source_company IS DISTINCT FROM c THEN RAISE EXCEPTION 'Contract source unavailable' USING ERRCODE='42501';END IF;
  RETURN private.authorization_billing_contract_native(source,period_start,period_end,data);
 END IF;
 RAISE EXCEPTION 'Unknown fiscal source' USING ERRCODE='22023';
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_billing_create_executor;
ALTER FUNCTION public.authorization_billing_create_source(uuid,text,uuid,uuid[],jsonb,jsonb,date,date) OWNER TO eic_billing_create_executor;
REVOKE CREATE ON SCHEMA public FROM eic_billing_create_executor;
REVOKE ALL ON FUNCTION public.authorization_billing_create_source(uuid,text,uuid,uuid[],jsonb,jsonb,date,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_create_source(uuid,text,uuid,uuid[],jsonb,jsonb,date,date) TO authenticated;
COMMIT;
