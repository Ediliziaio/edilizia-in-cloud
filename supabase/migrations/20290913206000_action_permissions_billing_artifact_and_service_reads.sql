-- Service readers receive a server-verified actor. They never impersonate a
-- session, accept a client permission boolean, or expose a general owner proxy.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_billing_actor_source(_actor uuid,_company uuid,_kind text,_document uuid,_depth integer DEFAULT 0)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE row jsonb;link record;
BEGIN
 IF _actor IS NULL OR _company IS NULL OR _document IS NULL OR _depth>12 OR NOT private.commercial_member(_actor,_company) THEN RETURN false;END IF;
 IF _kind='fiscal' THEN SELECT to_jsonb(d) INTO row FROM public.documenti_fiscali d WHERE d.id=_document AND d.company_id=_company;
 ELSIF _kind='invoice' THEN SELECT to_jsonb(i) INTO row FROM public.invoices i WHERE i.id=_document AND i.company_id=_company;
 ELSE RETURN false;END IF;
 IF row IS NULL OR row->>'deleted_at' IS NOT NULL
  OR private.commercial_ancestor_allowed(_actor,_company,row,'view') IS NOT TRUE
  OR private.commercial_ancestor_allowed(_actor,_company,row,'view_values') IS NOT TRUE THEN RETURN false;END IF;
 IF _kind='fiscal' THEN
  IF nullif(row->>'documento_correlato_id','') IS NOT NULL AND private.authorization_billing_actor_source(_actor,_company,'fiscal',(row->>'documento_correlato_id')::uuid,_depth+1) IS NOT TRUE THEN RETURN false;END IF;
  -- The native fiscal graph uses ordine_id as well as both allocation tables.
  -- All allocations must match the invoice tenant; partial visibility never
  -- becomes a complete fiscal document or an original shared XML artifact.
  FOR link IN
   SELECT _company company_id,nullif(row->>'ordine_id','')::uuid order_id
   UNION SELECT company_id,ordine_id FROM public.fattura_ordine WHERE fattura_id=_document
   UNION SELECT company_id,ordine_id FROM private.fattura_commessa_quote WHERE fattura_id=_document
  LOOP
   IF link.company_id IS DISTINCT FROM _company THEN RETURN false;END IF;
   IF link.order_id IS NULL THEN CONTINUE;END IF;
   SELECT to_jsonb(o) INTO row FROM public.orders o WHERE o.id=link.order_id AND o.company_id=_company AND o.deleted_at IS NULL;
   IF row IS NULL OR private.commercial_ancestor_allowed(_actor,_company,row,'view') IS NOT TRUE
    OR private.commercial_ancestor_allowed(_actor,_company,row,'view_values') IS NOT TRUE THEN RETURN false;END IF;
  END LOOP;
 ELSE
  FOR link IN SELECT to_jsonb(l) data FROM public.invoice_lines l WHERE l.invoice_id=_document LOOP
   IF(nullif(link.data->>'company_id','') IS NOT NULL AND(link.data->>'company_id')::uuid IS DISTINCT FROM _company)
    OR private.commercial_ancestor_allowed(_actor,_company,link.data,'view') IS NOT TRUE
    OR private.commercial_ancestor_allowed(_actor,_company,link.data,'view_values') IS NOT TRUE THEN RETURN false;END IF;
  END LOOP;
 END IF;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_actor_source(uuid,uuid,text,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_billing_fiscal_source(_company uuid,_document uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT private.authorization_billing_actor_source(auth.uid(),_company,'fiscal',_document);
$fn$;
REVOKE ALL ON FUNCTION public.authorization_billing_fiscal_source(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_fiscal_source(uuid,uuid) TO authenticated;
CREATE FUNCTION public.authorization_billing_invoice_source(_company uuid,_document uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT private.authorization_billing_actor_source(auth.uid(),_company,'invoice',_document);
$fn$;
REVOKE ALL ON FUNCTION public.authorization_billing_invoice_source(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_invoice_source(uuid,uuid) TO authenticated;
-- SELECT policies must check the actual tuple, including NEW in an INSERT
-- RETURNING. Looking it up by ID again uses an older statement snapshot.
-- This private boolean is not a public reader; the policy supplies the real
-- composite row. Native trash consultation remains available, while artifact
-- readers above still reject deleted documents.
CREATE FUNCTION private.authorization_billing_fiscal_row_source(c uuid,d public.documenti_fiscali,depth integer DEFAULT 0)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE actor uuid:=auth.uid();link record;parent public.documenti_fiscali;order_row jsonb;
BEGIN
 IF actor IS NULL OR c IS NULL OR d.id IS NULL OR d.company_id IS DISTINCT FROM c OR depth>12 OR private.commercial_member(actor,c) IS NOT TRUE THEN RETURN false;END IF;
 IF private.commercial_ancestor_allowed(actor,c,to_jsonb(d),'view') IS NOT TRUE OR private.commercial_ancestor_allowed(actor,c,to_jsonb(d),'view_values') IS NOT TRUE THEN RETURN false;END IF;
 IF d.documento_correlato_id IS NOT NULL THEN
  SELECT * INTO parent FROM public.documenti_fiscali WHERE id=d.documento_correlato_id AND company_id=c;
  IF NOT FOUND OR private.authorization_billing_fiscal_row_source(c,parent,depth+1) IS NOT TRUE THEN RETURN false;END IF;
 END IF;
 FOR link IN
  SELECT c company_id,d.ordine_id order_id
  UNION SELECT company_id,ordine_id FROM public.fattura_ordine WHERE fattura_id=d.id
  UNION SELECT company_id,ordine_id FROM private.fattura_commessa_quote WHERE fattura_id=d.id
 LOOP
  IF link.company_id IS DISTINCT FROM c THEN RETURN false;END IF;
  IF link.order_id IS NULL THEN CONTINUE;END IF;
  SELECT to_jsonb(o) INTO order_row FROM public.orders o WHERE o.id=link.order_id AND o.company_id=c AND o.deleted_at IS NULL;
  IF order_row IS NULL OR private.commercial_ancestor_allowed(actor,c,order_row,'view') IS NOT TRUE OR private.commercial_ancestor_allowed(actor,c,order_row,'view_values') IS NOT TRUE THEN RETURN false;END IF;
 END LOOP;RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_fiscal_row_source(uuid,public.documenti_fiscali,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_billing_fiscal_row_source(uuid,public.documenti_fiscali,integer) TO authenticated;
-- Strengthen the positive permission only. Native inherited document policies
-- and the independent source readers remain unchanged.
ALTER POLICY authorization_billing_positive_read ON public.documenti_fiscali USING(
 CASE WHEN coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.1'->>'granted')::boolean,false)
 THEN company_id=(SELECT public.get_my_company_id()) AND private.authorization_billing_fiscal_row_source(company_id,documenti_fiscali) ELSE false END);
ALTER POLICY authorization_billing_imported_positive_read ON public.invoices USING(
 CASE WHEN coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.1'->>'granted')::boolean,false)
 THEN company_id=(SELECT public.get_my_company_id()) AND public.authorization_billing_invoice_source(company_id,id) ELSE false END);
CREATE POLICY authorization_billing_imported_line_read ON public.invoice_lines FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM public.invoices i WHERE i.id=invoice_lines.invoice_id AND i.company_id=(SELECT public.get_my_company_id())
  AND coalesce(((SELECT public.authorization_billing_context())->i.company_id::text->'can_view_billing.1'->>'granted')::boolean,false)));
CREATE FUNCTION public.authorization_billing_export_check(_company uuid,_actor uuid,_kind text,_document uuid,_native boolean,_upload boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE snapshot jsonb;policy jsonb;rule jsonb;decision boolean;
BEGIN
 IF NOT private.commercial_member(_actor,_company) THEN RETURN false;END IF;
 IF _kind='fiscal' AND EXISTS(SELECT 1 FROM public.documenti_fiscali WHERE id=_document AND company_id=_company AND tipo='ddt') THEN RETURN NULL;END IF;
 SELECT action_permissions INTO policy FROM public.staff_permissions WHERE user_id=_actor AND company_id=_company;
 -- NULL keeps each endpoint's own legacy PDF/export authority, including
 -- collection and delegated imported-invoice paths without generic Billing.
 IF NOT EXISTS(SELECT 1 FROM jsonb_each(coalesce(policy->'actions','{}')) r
  WHERE r.key IN('can_view_billing.1','can_view_billing.9') AND r.value->>'decision' IS DISTINCT FROM 'inherit') THEN RETURN NULL;END IF;
 IF private.authorization_billing_actor_source(_actor,_company,_kind,_document) IS NOT TRUE THEN RETURN false;END IF;
 snapshot:=private.authorization_build_snapshot(_actor,_company);
 rule:=policy->'actions'->'can_view_billing.9';
 decision:=private.authorization_billing_allowed(snapshot,_company,'can_view_billing.9',coalesce(_native,false));
 IF NOT decision THEN RETURN false;END IF;
 IF _upload THEN
  -- Persisting/replacing the saved artifact is a document edit. Download9
  -- alone does not grant writes to the document or its storage object.
  RETURN _kind='fiscal' AND private.authorization_billing_allowed(snapshot,_company,'can_view_billing.3',
   coalesce(public.has_permission_for_company(_actor,'can_view_billing',_company),false));
 END IF;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_billing_export_check(uuid,uuid,text,uuid,boolean,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_export_check(uuid,uuid,text,uuid,boolean,boolean) TO service_role;
CREATE FUNCTION private.authorization_billing_whatsapp_read(_company uuid,_actor uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE snapshot jsonb;legacy boolean;
BEGIN
 IF _actor IS NULL OR NOT private.commercial_member(_actor,_company) THEN RETURN false;END IF;
 legacy:=private.authorization_target_is_administrator(_company,_actor)
  OR coalesce(public.has_permission_for_company(_actor,'can_view_billing',_company),false);
 IF NOT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=_actor AND s.company_id=_company
  AND s.action_permissions->'actions'->'can_view_billing.1'->>'decision' IS NOT NULL
  AND s.action_permissions->'actions'->'can_view_billing.1'->>'decision'<>'inherit') THEN RETURN legacy;END IF;
 snapshot:=private.authorization_build_snapshot(_actor,_company);
 RETURN private.authorization_billing_allowed(snapshot,_company,'can_view_billing.1',legacy);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_billing_whatsapp_read(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_billing_whatsapp_allowed(_company uuid,_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT private.authorization_billing_whatsapp_read(_company,_actor);
$fn$;
REVOKE ALL ON FUNCTION public.authorization_billing_whatsapp_allowed(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_whatsapp_allowed(uuid,uuid) TO service_role;
CREATE FUNCTION public.authorization_billing_whatsapp_invoices(_company uuid,_actor uuid,_search text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE rows jsonb;search text:=btrim(_search);
BEGIN
 IF _actor IS NULL OR NOT private.commercial_member(_actor,_company) OR length(search) NOT BETWEEN 2 AND 100 THEN
  RAISE EXCEPTION 'Verified fiscal reader required' USING ERRCODE='42501';END IF;
 IF private.authorization_billing_whatsapp_read(_company,_actor) IS NOT TRUE THEN
  RAISE EXCEPTION 'Non hai il permesso di consultare questa sezione.' USING ERRCODE='42501';END IF;
 -- The existing operational projection retains native/imported numbering and
 -- client labels. Source checks use the persisted actual document, never the
 -- projection or model arguments as evidence of its commercial ancestry.
 SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY f.data_emissione DESC,f.id),'[]') INTO rows FROM(
  SELECT d.id,d.origine,d.numero,d.elenco_cliente,d.data_emissione,d.stato
  FROM public.documenti_fiscali_elenco_con_importate d
  WHERE d.company_id=_company AND d.tipo='fattura' AND d.deleted_at IS NULL AND d.stato NOT IN('bozza','annullata')
   AND(d.numero ILIKE '%'||search||'%' OR d.elenco_cliente ILIKE '%'||search||'%')
   AND private.authorization_billing_actor_source(_actor,_company,CASE WHEN d.origine='importata' THEN 'invoice' ELSE 'fiscal' END,d.id)
  ORDER BY d.data_emissione DESC,d.id LIMIT 6
 )f;
 RETURN jsonb_build_object('actor',_actor,'company',_company,'invoices',rows);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_billing_whatsapp_invoices(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_billing_whatsapp_invoices(uuid,uuid,text) TO service_role;
COMMIT;
