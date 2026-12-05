-- A known invoice's receipt history is source consultation, not permission to
-- register money. Both original public RPCs respect an explicit read1 denial;
-- the writer predicate puo_incassare_fatture remains unchanged.
BEGIN;
SET LOCAL lock_timeout='3s';
CREATE ROLE eic_billing_history_executor NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT authenticated TO eic_billing_history_executor;
GRANT USAGE ON SCHEMA public,private TO eic_billing_history_executor;
CREATE FUNCTION private.authorization_billing_history_allowed(c uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE context jsonb;
BEGIN
 IF auth.uid() IS NULL OR public.utente_bloccato() OR public.utente_e_cliente_esterno() THEN RETURN false;END IF;
 IF public.puo_incassare_fatture(c) THEN RETURN true;END IF;
 context:=public.authorization_billing_context();
 IF coalesce((context->c::text->'can_view_billing.1'->>'granted')::boolean,false) THEN RETURN true;END IF;
 RETURN false;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_history_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_history_allowed(uuid) TO eic_billing_history_executor;
CREATE FUNCTION private.authorization_billing_invoice_history_source(c uuid,i public.invoices)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid:=auth.uid();line record;
BEGIN
 IF actor IS NULL OR i.company_id IS DISTINCT FROM c OR private.commercial_member(actor,c) IS NOT TRUE
  OR private.commercial_ancestor_allowed(actor,c,to_jsonb(i),'view') IS NOT TRUE
  OR private.commercial_ancestor_allowed(actor,c,to_jsonb(i),'view_values') IS NOT TRUE THEN RETURN false;END IF;
 FOR line IN SELECT to_jsonb(l) data FROM public.invoice_lines l WHERE l.invoice_id=i.id LOOP
  IF(nullif(line.data->>'company_id','') IS NOT NULL AND(line.data->>'company_id')::uuid IS DISTINCT FROM c)
   OR private.commercial_ancestor_allowed(actor,c,line.data,'view') IS NOT TRUE
   OR private.commercial_ancestor_allowed(actor,c,line.data,'view_values') IS NOT TRUE THEN RETURN false;END IF;
 END LOOP;RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_invoice_history_source(uuid,public.invoices) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_invoice_history_source(uuid,public.invoices) TO eic_billing_history_executor;
-- Only a boolean leaves this owner helper. It checks the actual persisted
-- source and all of its native commercial ancestors, never a caller DTO.
CREATE FUNCTION public.authorization_billing_history_source(c uuid,kind text,source uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE fiscal public.documenti_fiscali;invoice public.invoices;decision jsonb;native_independent boolean:=false;
BEGIN
 IF auth.uid() IS NULL OR public.utente_bloccato() OR public.utente_e_cliente_esterno() OR public.user_can_access_company(c) IS NOT TRUE THEN RETURN false;END IF;
 decision:=public.authorization_billing_context()->c::text->'can_view_billing.1';
 IF kind='fiscal' THEN
  SELECT * INTO fiscal FROM public.documenti_fiscali WHERE id=source AND company_id=c;
  IF NOT FOUND OR private.authorization_billing_fiscal_row_source(c,fiscal) IS NOT TRUE THEN RETURN false;END IF;
  native_independent:=public.authorization_billing_other_read(c,fiscal.tipo,fiscal.ordine_id,fiscal.id);
 ELSIF kind='invoice' THEN
  SELECT * INTO invoice FROM public.invoices WHERE id=source AND company_id=c;
  IF NOT FOUND OR private.authorization_billing_invoice_history_source(c,invoice) IS NOT TRUE THEN RETURN false;END IF;
  native_independent:=public.authorization_billing_other_read(c,'fattura',invoice.order_id,invoice.id);
 ELSE RETURN false;END IF;
 native_independent:=coalesce(native_independent,false) OR public.has_role(auth.uid(),'super_admin')
  OR public.user_can_write_accountant_company(c) OR public.has_permission_for_company(auth.uid(),'can_manage_payments',c);
 RETURN coalesce((decision->>'granted')::boolean,false)
  OR(public.puo_incassare_fatture(c) AND(coalesce((decision->>'allowed')::boolean,true) OR native_independent));
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_billing_history_source(uuid,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_history_source(uuid,text,uuid) TO authenticated;
-- The invoker reader needs only the validated company's UUID from its header.
-- It receives no table/Storage bypass or generic document visibility.
CREATE FUNCTION private.authorization_billing_history_company(kind text,source uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c uuid;
BEGIN
 IF kind='fiscal' THEN SELECT company_id INTO c FROM public.documenti_fiscali WHERE id=source;
 ELSIF kind='invoice' THEN SELECT company_id INTO c FROM public.invoices WHERE id=source;
 ELSE RETURN NULL;END IF;
 IF c IS NOT NULL AND coalesce((public.authorization_billing_context()->c::text->'can_view_billing.1'->>'overridden')::boolean,false)
  AND public.authorization_billing_history_source(c,kind,source) THEN RETURN c;END IF;RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_history_company(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_history_company(text,uuid) TO authenticated,eic_billing_history_executor;
DO $readers$
DECLARE spec record;target regprocedure;body text;definition text;acl aclitem[];owner oid;mode boolean;copied boolean;native_definition text;
 anchor text:='  IF auth.uid() IS NOT NULL AND (';prefix text;header text;
BEGIN
 FOR spec IN SELECT * FROM(VALUES
 ('public.incassi_fattura(uuid)','023ef9e9bd742c2a9b4a842728ac5c6f','1ee31750e91e3e000b0d32088ce4594d','fiscal','p_documento_id','authorization_billing_fiscal_history_native'),
 ('public.pagamenti_fattura_importata(uuid)','97c3c3ab5a635d36e5a6bf3c5a567f3d','111cee96dca9c3f4735e3b0ced5bd148','invoice','p_invoice_id','authorization_billing_imported_history_native')
 )s(signature,fingerprint,canonical_fingerprint,kind,parameter,new_name) LOOP
  copied:=false;
  FOR target IN SELECT funzione FROM private.fattura_rpc_implementazioni(spec.signature::regprocedure) LOOP
   SELECT prosrc,proacl,proowner,prosecdef INTO body,acl,owner,mode FROM pg_proc WHERE oid=target;
   IF (md5(body) IS DISTINCT FROM spec.fingerprint AND md5(body) IS DISTINCT FROM spec.canonical_fingerprint) OR strpos(body,anchor)=0 OR strpos(body,'public.puo_incassare_fatture(v_company)')=0 THEN RAISE EXCEPTION 'Invoice receipt reader drift:% (%)',target,md5(body) USING ERRCODE='55000';END IF;
   prefix:=format(E'  IF coalesce((public.authorization_billing_context()->v_company::text->''can_view_billing.1''->>''overridden'')::boolean,false) AND public.authorization_billing_history_source(v_company,%L,%s) IS NOT TRUE THEN RAISE EXCEPTION ''Invoice receipt source unavailable'' USING ERRCODE=''42501'';END IF;\n',spec.kind,spec.parameter);
   native_definition:=pg_get_functiondef(target);
   definition:=replace(native_definition,anchor,prefix||anchor);
   IF NOT mode THEN
    definition:=replace(definition,'  IF NOT FOUND THEN',format('  IF NOT FOUND THEN SELECT private.authorization_billing_history_company(%L,%s) INTO v_company;END IF; IF v_company IS NULL THEN',spec.kind,spec.parameter));
    definition:=replace(definition,E'  RETURN QUERY\n',format(E'  IF coalesce((public.authorization_billing_context()->v_company::text->''can_view_billing.1''->>''overridden'')::boolean,false) THEN RETURN QUERY SELECT * FROM public.authorization_billing_receipt_history(v_company,%L,%s);RETURN;END IF;\n  RETURN QUERY\n',spec.kind,spec.parameter));
   END IF;
   EXECUTE definition;
   IF(SELECT proacl FROM pg_proc WHERE oid=target) IS DISTINCT FROM acl OR(SELECT proowner FROM pg_proc WHERE oid=target)<>owner OR(SELECT prosecdef FROM pg_proc WHERE oid=target)<>mode THEN RAISE EXCEPTION 'Original receipt reader privileges changed' USING ERRCODE='55000';END IF;
   IF NOT mode OR target=spec.signature::regprocedure THEN
    definition:=regexp_replace(replace(native_definition,anchor,prefix||anchor),'^CREATE OR REPLACE FUNCTION [^(]+','CREATE FUNCTION private.'||spec.new_name);
    definition:=regexp_replace(definition,'\mSECURITY[[:space:]]+DEFINER\M','SECURITY INVOKER','i');
    header:=CASE WHEN spec.kind='fiscal' THEN '  SELECT d.company_id INTO v_company FROM public.documenti_fiscali d WHERE d.id = p_documento_id;' ELSE '  SELECT i.company_id INTO v_company FROM public.invoices i WHERE i.id = p_invoice_id;' END;
    IF cardinality(string_to_array(definition,header))<>2 THEN RAISE EXCEPTION 'Native receipt header lookup drift' USING ERRCODE='55000';END IF;
    definition:=replace(definition,header,format('  SELECT private.authorization_billing_history_company(%L,%s) INTO v_company;',spec.kind,spec.parameter));
    definition:=replace(definition,'  IF NOT FOUND THEN','  IF v_company IS NULL THEN');
    definition:=replace(definition,'public.puo_incassare_fatture(v_company)','private.authorization_billing_history_allowed(v_company)');EXECUTE definition;
    EXECUTE format('REVOKE ALL ON FUNCTION private.%I(uuid) FROM PUBLIC,anon,authenticated,service_role',spec.new_name);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.%I(uuid) TO eic_billing_history_executor',spec.new_name);copied:=true;
   END IF;
  END LOOP;
  IF NOT copied THEN RAISE EXCEPTION 'Native receipt reader unavailable' USING ERRCODE='55000';END IF;
 END LOOP;
END $readers$;
CREATE POLICY authorization_billing_invoice_receipt_read ON public.invoice_payments AS RESTRICTIVE FOR SELECT TO authenticated
 USING(CASE WHEN coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.1'->>'overridden')::boolean,false)
 THEN public.authorization_billing_history_source(company_id,'invoice',invoice_id) ELSE true END);
CREATE POLICY authorization_billing_native_receipt_read ON public.movimenti_cassa_native AS RESTRICTIVE FOR SELECT TO authenticated
 USING(documento_id IS NULL OR CASE WHEN coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.1'->>'overridden')::boolean,false)
 THEN public.authorization_billing_history_source(company_id,'fiscal',documento_id) ELSE true END);
CREATE POLICY authorization_billing_history_invoice ON public.invoice_payments FOR SELECT TO eic_billing_history_executor
 USING(private.authorization_billing_history_allowed(company_id) AND public.authorization_billing_history_source(company_id,'invoice',invoice_id));
CREATE POLICY authorization_billing_history_native ON public.movimenti_cassa_native FOR SELECT TO eic_billing_history_executor
 USING(private.authorization_billing_history_allowed(company_id) AND public.authorization_billing_history_source(company_id,'fiscal',documento_id));
-- Keep the exact native finance gate for client roles and its WITH CHECK.
-- Only this dedicated NOLOGIN role's finite read APIs reach the alternative.
DO $finance_read$
DECLARE p record;expected text:=$clause$(( SELECT utente_super_admin() AS utente_super_admin) OR (company_id = ANY (( SELECT aziende_area('{can_view_controllo_gestione,can_view_cruscotto,can_view_billing,can_view_costs,can_view_financial_reports,can_view_prima_nota,can_view_tesoreria,can_view_scadenzario,can_manage_payments,can_view_forecast}'::text[]) AS aziende_area)::uuid[])))$clause$;
BEGIN
 SELECT oid,polcmd,polpermissive,pg_get_expr(polqual,polrelid)qual INTO p FROM pg_policy WHERE polrelid='public.movimenti_cassa_native'::regclass AND polname='permessi_finanza';
 IF p.oid IS NULL OR p.polcmd<>'*' OR p.polpermissive OR p.qual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Native cash finance policy drift' USING ERRCODE='55000';END IF;
 EXECUTE format('ALTER POLICY permessi_finanza ON public.movimenti_cassa_native USING((%s)OR(current_user=''eic_billing_history_executor'' AND public.authorization_billing_history_source(company_id,''fiscal'',documento_id)))',p.qual);
END $finance_read$;
CREATE FUNCTION public.authorization_billing_receipt_history(c uuid,kind text,source uuid)
RETURNS TABLE(id uuid,data_movimento date,importo numeric,metodo text,riferimento text,note text,created_at timestamptz,parlante boolean,riconciliazione_id uuid,abbinamento text,bonifico_id uuid,bonifico_data date,bonifico_importo numeric,bonifico_descrizione text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF public.authorization_billing_history_source(c,kind,source) IS NOT TRUE OR private.authorization_billing_history_allowed(c) IS NOT TRUE THEN RAISE EXCEPTION 'Invoice receipt source unavailable' USING ERRCODE='42501';END IF;
 IF kind='fiscal' THEN RETURN QUERY SELECT * FROM private.authorization_billing_fiscal_history_native(source);
 ELSIF kind='invoice' THEN RETURN QUERY SELECT * FROM private.authorization_billing_imported_history_native(source);
 ELSE RAISE EXCEPTION 'Unknown invoice source' USING ERRCODE='22023';END IF;
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_billing_history_executor;
ALTER FUNCTION public.authorization_billing_receipt_history(uuid,text,uuid) OWNER TO eic_billing_history_executor;
REVOKE CREATE ON SCHEMA public FROM eic_billing_history_executor;
REVOKE ALL ON FUNCTION public.authorization_billing_receipt_history(uuid,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_receipt_history(uuid,text,uuid) TO authenticated;
COMMIT;
