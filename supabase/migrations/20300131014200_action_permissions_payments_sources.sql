BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE ROLE eic_payments_executor NOLOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- In produzione le migrazioni girano come postgres (non superutente): senza questa riga
-- non potrebbe assegnare né sostituire le funzioni di questo ruolo tecnico.
GRANT eic_payments_executor TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
GRANT authenticated TO eic_payments_executor;
GRANT USAGE ON SCHEMA public,private TO eic_payments_executor;
-- Scalar lookup only: a native receipt may already have been reversed. The
-- immutable native ledger certifies its parent for an idempotent retry.
CREATE FUNCTION private.authorization_payments_receipt_parent(c uuid,m uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE doc uuid;
BEGIN
 IF auth.uid()IS NULL OR public.user_can_access_company(c)IS NOT TRUE OR public.utente_bloccato()OR public.utente_e_cliente_esterno()THEN RETURN NULL;END IF;
 SELECT documento_id INTO doc FROM public.movimenti_cassa_native WHERE id=m AND company_id=c AND tipo='incasso';
 IF doc IS NULL THEN
  SELECT e.fattura_id INTO doc FROM private.fattura_ledger_eventi e WHERE e.company_id=c AND e.sorgente='movimento:'||m::text AND e.tipo='incasso'
   AND EXISTS(SELECT 1 FROM private.fattura_ledger_eventi r WHERE r.company_id=c AND r.fattura_id=e.fattura_id AND r.tipo='storno_incasso'AND r.storna_evento_id=e.id);
 END IF;RETURN doc;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_payments_receipt_parent(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_payments_receipt_parent(uuid,uuid) TO eic_payments_executor;
-- Boolean only, with the original authenticated source policies. This facade
-- is also safe when a native owner writer calls it: its owner cannot bypass RLS.
CREATE FUNCTION public.authorization_payments_source(c uuid,kind text,source uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE row_data jsonb;doc uuid;
BEGIN
 IF auth.uid() IS NULL OR c IS NULL OR source IS NULL OR public.user_can_access_company(c) IS NOT TRUE OR public.utente_bloccato() IS NOT FALSE OR public.utente_e_cliente_esterno() IS NOT FALSE THEN RETURN false;END IF;
 IF kind='native_receipt' THEN
  doc:=private.authorization_payments_receipt_parent(c,source);
  RETURN doc IS NOT NULL AND public.authorization_billing_fiscal_source(c,doc);
 END IF;
 CASE kind
 WHEN 'fiscal' THEN SELECT to_jsonb(d) INTO row_data FROM public.documenti_fiscali d WHERE d.id=source AND d.company_id=c AND d.deleted_at IS NULL;
 WHEN 'invoice' THEN SELECT to_jsonb(i) INTO row_data FROM public.invoices i WHERE i.id=source AND i.company_id=c AND i.deleted_at IS NULL;
 WHEN 'cost' THEN SELECT to_jsonb(v) INTO row_data FROM public.company_costs v WHERE v.id=source AND v.company_id=c;
 WHEN 'native_receipt' THEN SELECT to_jsonb(v) INTO row_data FROM public.movimenti_cassa_native v WHERE v.id=source AND v.company_id=c;
 WHEN 'imported_receipt' THEN SELECT to_jsonb(v) INTO row_data FROM public.invoice_payments v WHERE v.id=source AND v.company_id=c;
 WHEN 'scadenza' THEN SELECT to_jsonb(v) INTO row_data FROM public.scadenze v WHERE v.id=source AND v.company_id=c;
 WHEN 'bank' THEN SELECT to_jsonb(v) INTO row_data FROM public.bank_transactions v WHERE v.id=source AND v.company_id=c;
 WHEN 'bank_reconciliation' THEN SELECT to_jsonb(v) INTO row_data FROM public.bank_reconciliations v WHERE v.id=source AND v.company_id=c;
 WHEN 'supplier_invoice' THEN SELECT to_jsonb(v) INTO row_data FROM public.fatture_ricevute v WHERE v.id=source AND v.company_id=c;
 WHEN 'supplier_due' THEN SELECT to_jsonb(v) INTO row_data FROM public.rate_fornitori v WHERE v.id=source AND v.company_id=c;
 WHEN 'sal_sub' THEN SELECT to_jsonb(v) INTO row_data FROM public.sal_subappaltatori v WHERE v.id=source AND v.company_id=c;
 ELSE RETURN false;
 END CASE;
 IF row_data IS NULL THEN RETURN false;END IF;
 IF kind='fiscal' THEN RETURN public.authorization_billing_fiscal_source(c,source);END IF;
 IF kind='invoice' THEN RETURN public.authorization_billing_invoice_source(c,source);END IF;
 IF kind='native_receipt' THEN
  IF NOT EXISTS(SELECT 1 FROM public.documenti_fiscali d WHERE d.id=(row_data->>'documento_id')::uuid AND d.company_id=c AND d.deleted_at IS NULL) THEN RETURN false;END IF;
  RETURN public.authorization_billing_fiscal_source(c,(row_data->>'documento_id')::uuid);
 END IF;
 IF kind='imported_receipt' THEN
  IF NOT EXISTS(SELECT 1 FROM public.invoices i WHERE i.id=(row_data->>'invoice_id')::uuid AND i.company_id=c AND i.deleted_at IS NULL) THEN RETURN false;END IF;
  RETURN public.authorization_billing_invoice_source(c,(row_data->>'invoice_id')::uuid);
 END IF;
 RETURN public.commercial_ancestor_access(c,row_data,'view');
END $fn$;
GRANT CREATE ON SCHEMA public TO eic_payments_executor;
ALTER FUNCTION public.authorization_payments_source(uuid,text,uuid) OWNER TO eic_payments_executor;
REVOKE CREATE ON SCHEMA public FROM eic_payments_executor;
REVOKE ALL ON FUNCTION public.authorization_payments_source(uuid,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_payments_source(uuid,text,uuid) TO authenticated,service_role;
-- Replaces only the coarse gate in the finite natives copied below. It does
-- not replace row/source checks, bank capabilities or account validation.
CREATE FUNCTION public.authorization_payments_effective(c uuid,a text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE s jsonb;native boolean;
BEGIN
 native:=private.authorization_payments_native(c,a);
 IF NOT EXISTS(SELECT 1 FROM public.staff_permissions p WHERE p.user_id=auth.uid() AND p.company_id=c AND coalesce(p.action_permissions->'actions'->a->>'decision','inherit')<>'inherit') THEN RETURN native;END IF;
 s:=private.authorization_build_snapshot(auth.uid(),c);
 RETURN private.authorization_payments_allowed(s,c,a,native);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_payments_effective(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_payments_effective(uuid,text) TO authenticated,service_role;
CREATE FUNCTION public.authorization_payments_capabilities(c uuid,items jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $fn$
DECLARE item jsonb;result jsonb:='[]';n integer;rights jsonb;available boolean;source uuid;kind text;context jsonb:=public.authorization_payments_context();base_rights jsonb:='{}';
BEGIN
 IF jsonb_typeof(items) IS DISTINCT FROM 'array' OR jsonb_array_length(items)>100 THEN RAISE EXCEPTION 'Choose at most100payment sources' USING ERRCODE='22023';END IF;
 FOR n IN 1..5 LOOP base_rights:=base_rights||jsonb_build_object('can_manage_payments.'||n,coalesce((context->c::text->('can_manage_payments.'||n)->>'allowed')::boolean,public.authorization_payments_effective(c,'can_manage_payments.'||n)));END LOOP;
 FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
  kind:=item->>'kind';source:=(item->>'id')::uuid;available:=public.authorization_payments_source(c,kind,source);rights:='{}';
  FOR n IN 1..5 LOOP rights:=rights||jsonb_build_object('can_manage_payments.'||n,available AND(base_rights->>('can_manage_payments.'||n))::boolean);END LOOP;
  result:=result||jsonb_build_array(jsonb_build_object('id',source,'kind',kind,'rights',rights));
 END LOOP;RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_payments_capabilities(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_payments_capabilities(uuid,jsonb) TO authenticated;
COMMIT;
