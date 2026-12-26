-- Finite source-bound document actions and receipt projections. No permission
-- is granted on the super-admin log or native source tables.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_email_document_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT _scope IN('legacy','company') AND EXISTS(SELECT 1 FROM public.profiles WHERE id=_actor AND NOT is_blocked)
 AND(private.authorization_email_settings_eligible(_company,_actor,_scope)
 OR EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id
   WHERE p.id=_actor AND p.company_id=_company AND r.role::text='accountant')
 OR EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=_actor AND m.company_id=_company
   AND m.access_role::text='accountant' AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now()))
 OR EXISTS(SELECT 1 FROM public.accountant_firm_members m JOIN public.accountant_company_access a ON a.firm_id=m.firm_id
   WHERE m.user_id=_actor AND m.status='active' AND a.company_id=_company AND a.status='active'));
$fn$;
REVOKE ALL ON FUNCTION private.authorization_email_document_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_email_document_allowed(_company uuid,_actor uuid,_action text,_legacy boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE snapshot jsonb;rule jsonb;domain boolean;
BEGIN
 IF _actor IS NULL OR _company IS NULL OR _action NOT IN('email_documenti.1','email_documenti.2','email_documenti.3') THEN RETURN false;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=_actor AND s.company_id=_company
  AND s.action_permissions->'actions' ? _action AND s.action_permissions->'actions'->_action->>'decision' IS DISTINCT FROM 'inherit') THEN RETURN _legacy;END IF;
 snapshot:=private.authorization_build_snapshot(_actor,_company);
 rule:=snapshot->'companies'->_company::text->'policy'->'actions'->_action;
 domain:=rule->>'decision' IS DISTINCT FROM 'allow' OR private.authorization_email_document_eligible(_company,_actor,rule->>'scope');
 RETURN public.authorization_allowed(snapshot,_action,_company,_legacy,domain,true,NULL);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_document_allowed(uuid,uuid,text,boolean) FROM PUBLIC,anon,authenticated,service_role;

-- Run as the caller even when selected through the finite definer view below.
-- PL/pgSQL prevents SQL inlining into the log-owner query. Actual source RLS,
-- including accounting delegations and commercial source, remains authoritative.
CREATE FUNCTION public.authorization_email_document_visible(_company uuid,_kind text,_document uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE visible_company uuid;
BEGIN
 IF auth.uid() IS NULL OR public.utente_bloccato() THEN RETURN false;END IF;
 IF _kind='invoice' THEN
  SELECT company_id INTO visible_company FROM public.invoices WHERE id=_document;
  -- The imported-invoice popup in collections can be opened from an authorized
  -- installment without a generic invoice-list permission. Both predicates
  -- remain native: the collection action and actual caller RLS on the link.
  IF visible_company IS NULL AND public.puo_incassare_fatture(_company) THEN
   SELECT company_id INTO visible_company FROM public.scadenze
    WHERE invoice_id=_document AND company_id=_company LIMIT 1;
  END IF;
 ELSIF _kind='fiscal' THEN SELECT company_id INTO visible_company FROM public.documenti_fiscali WHERE id=_document;
 ELSIF _kind='quote' THEN SELECT company_id INTO visible_company FROM public.quotes WHERE id=_document;
 ELSIF _kind='order' THEN SELECT company_id INTO visible_company FROM public.orders WHERE id=_document;
 ELSIF _kind='purchase_order' THEN SELECT company_id INTO visible_company FROM public.purchase_orders WHERE id=_document;
 ELSIF _kind='supplier_rfq' THEN SELECT company_id INTO visible_company FROM public.supplier_rfqs WHERE id=_document;
 ELSE RETURN false;END IF;
 RETURN coalesce(visible_company=_company,false);
 EXCEPTION WHEN insufficient_privilege THEN RETURN false;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_document_visible(uuid,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_document_visible(uuid,text,uuid) TO authenticated;

-- Called only after each endpoint's native action authorization. The current
-- row, not request JSON or a cached company value, binds every provider recheck.
CREATE FUNCTION public.authorization_email_document_needs_source(_company uuid,_actor uuid,_action text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT _action IN('email_documenti.1','email_documenti.2') AND NOT private.authorization_target_is_administrator(_company,_actor)
 AND EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=_actor AND s.company_id=_company
  AND s.action_permissions->'actions'->_action->>'decision'='allow');
$fn$;
REVOKE ALL ON FUNCTION public.authorization_email_document_needs_source(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_document_needs_source(uuid,uuid,text) TO service_role;

CREATE FUNCTION public.authorization_email_document_check(_company uuid,_actor uuid,_kind text,_document uuid,_action text,_native_source boolean DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE persisted_company uuid;
BEGIN
 IF _kind='invoice' THEN SELECT company_id INTO persisted_company FROM public.invoices WHERE id=_document;
 ELSIF _kind='fiscal' THEN SELECT company_id INTO persisted_company FROM public.documenti_fiscali WHERE id=_document;
 ELSIF _kind='quote' THEN SELECT company_id INTO persisted_company FROM public.quotes WHERE id=_document;
 ELSIF _kind='order' THEN SELECT company_id INTO persisted_company FROM public.orders WHERE id=_document;
 ELSIF _kind='purchase_order' THEN SELECT company_id INTO persisted_company FROM public.purchase_orders WHERE id=_document;
 ELSIF _kind='supplier_rfq' THEN SELECT company_id INTO persisted_company FROM public.supplier_rfqs WHERE id=_document;
 ELSE RETURN false;END IF;
 IF persisted_company IS DISTINCT FROM _company OR _company IS NULL OR _actor IS NULL THEN RETURN false;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_actor AND NOT p.is_blocked)
  OR NOT(EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_actor AND p.company_id=_company)
   OR EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=_actor AND m.company_id=_company
    AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now()))
   OR EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=_actor AND r.role::text='super_admin')) THEN RETURN false;END IF;
 IF public.authorization_email_document_needs_source(_company,_actor,_action) AND _native_source IS DISTINCT FROM true THEN RETURN false;END IF;
 RETURN private.authorization_email_document_allowed(_company,_actor,_action,true);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_document_check(uuid,uuid,text,uuid,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_document_check(uuid,uuid,text,uuid,text,boolean) TO service_role;

CREATE FUNCTION public.authorization_email_document_receipt_allowed(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_email_document_allowed(_company,auth.uid(),'email_documenti.3',public.puo_vedere_invii_documenti(_company)); $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_document_receipt_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_document_receipt_allowed(uuid) TO authenticated;

CREATE VIEW private.authorization_document_receipts WITH(security_barrier=true) AS
 SELECT l.id,l.company_id,s.kind AS document_kind,s.document_id,l.sent_at,l.recipient,l.subject,l.status,
 l.delivered_at,l.opened_at,l.error_message,
 coalesce(ARRAY(SELECT value FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(l.metadata->'allegati')='array'
  THEN l.metadata->'allegati' ELSE '[]'::jsonb END)),ARRAY[]::text[]) AS attachments
 FROM public.email_delivery_log l CROSS JOIN LATERAL(
  SELECT v.kind,d.id AS document_id
  FROM(VALUES('invoice','invoice_id',ARRAY['invoice_send']),('fiscal','documento_id',ARRAY['documento_send']),
   ('quote','quote_id',ARRAY['quote_signature','quote_pdf_semplice']),('order','order_id',ARRAY['order_message']))v(kind,key,templates)
  JOIN LATERAL(
   SELECT id,company_id FROM public.invoices WHERE v.kind='invoice'
   UNION ALL SELECT id,company_id FROM public.documenti_fiscali WHERE v.kind='fiscal'
   UNION ALL SELECT id,company_id FROM public.quotes WHERE v.kind='quote'
   UNION ALL SELECT id,company_id FROM public.orders WHERE v.kind='order'
  )d ON d.company_id=l.company_id AND d.id=CASE WHEN l.metadata->>v.key ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN(l.metadata->>v.key)::uuid END
  WHERE l.template_type=ANY(v.templates)
 )s WHERE s.document_id IS NOT NULL
 AND public.authorization_email_document_visible(l.company_id,s.kind,s.document_id)
 AND public.authorization_email_document_receipt_allowed(l.company_id);
REVOKE ALL ON private.authorization_document_receipts FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.authorization_document_receipts TO authenticated;

CREATE FUNCTION public.authorization_document_email_history(_kind text,_document uuid)
RETURNS TABLE(inviata_il timestamptz,destinatario text,oggetto text,stato text,consegnata_il timestamptz,aperta_il timestamptz,errore text,allegati text[])
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
 SELECT sent_at,recipient,subject,status,delivered_at,opened_at,error_message,attachments
 FROM private.authorization_document_receipts WHERE document_kind=_kind AND document_id=_document ORDER BY sent_at DESC;
$fn$;
REVOKE ALL ON FUNCTION public.authorization_document_email_history(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_document_email_history(text,uuid) TO authenticated;

CREATE FUNCTION public.authorization_document_email_latest(_kinds text[],_documents uuid[])
RETURNS TABLE(documento_id uuid,fattura_id uuid,inviata_il timestamptz,aperta_il timestamptz,destinatario text,stato text,invii integer)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
BEGIN
 IF cardinality(_documents)>2000 OR cardinality(_kinds)>4 THEN
  RAISE EXCEPTION 'Document email request too large' USING ERRCODE='22023';END IF;
 RETURN QUERY SELECT DISTINCT ON(r.document_id)r.document_id,r.document_id,r.sent_at,r.opened_at,r.recipient,r.status,
  (count(*)OVER(PARTITION BY r.document_id))::integer
  FROM private.authorization_document_receipts r WHERE r.document_kind=ANY(_kinds) AND r.document_id=ANY(_documents)
  ORDER BY r.document_id,r.sent_at DESC,r.id;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_document_email_latest(text[],uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_document_email_latest(text[],uuid[]) TO authenticated;

CREATE FUNCTION private.authorization_email_document_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT jsonb_build_object('domain_allowed',private.authorization_email_document_eligible(_company,auth.uid(),_scope),
  'legacy_allowed',true);
$fn$;
REVOKE ALL ON FUNCTION private.authorization_email_document_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
-- One exact adapter per registered action; the global registry is not changed.
CREATE FUNCTION private.authorization_email_document_prepare_capacity(uuid,text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$ SELECT private.authorization_email_document_capacity($1,$2); $fn$;
CREATE FUNCTION private.authorization_email_document_send_capacity(uuid,text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$ SELECT private.authorization_email_document_capacity($1,$2); $fn$;
CREATE FUNCTION private.authorization_email_document_read_capacity(uuid,text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$ SELECT private.authorization_email_document_capacity($1,$2); $fn$;
REVOKE ALL ON FUNCTION private.authorization_email_document_prepare_capacity(uuid,text),private.authorization_email_document_send_capacity(uuid,text),private.authorization_email_document_read_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
DO $context$
DECLARE native record;body text;
BEGIN
 SELECT oid,prosrc,proacl,prosecdef,pg_get_functiondef(oid)definition INTO native FROM pg_proc
 WHERE oid='private.authorization_email_context(uuid,uuid)'::regprocedure;
 IF md5(native.prosrc) IS DISTINCT FROM '37b80ef79deee779cd59310613b15106' THEN
  RAISE EXCEPTION 'Document email context contract drift' USING ERRCODE='55000';END IF;
 body:=replace(native.prosrc,$anchor$THEN private.authorization_email_personal_eligible(company.key::uuid,_actor,company.value->'policy'->'actions'->action.action_id->>'scope') ELSE true END;$anchor$,$replacement$THEN private.authorization_email_personal_eligible(company.key::uuid,_actor,company.value->'policy'->'actions'->action.action_id->>'scope')
    WHEN company.value->'policy'->'actions'->action.action_id->>'decision'='allow' AND action.action_id LIKE 'email_documenti.%'
    THEN private.authorization_email_document_eligible(company.key::uuid,_actor,company.value->'policy'->'actions'->action.action_id->>'scope') ELSE true END;$replacement$);
 IF body=native.prosrc THEN RAISE EXCEPTION 'Document email context patch absent' USING ERRCODE='55000';END IF;
 EXECUTE replace(native.definition,native.prosrc,body);
 IF(SELECT proacl FROM pg_proc WHERE oid=native.oid)IS DISTINCT FROM native.proacl
  OR(SELECT prosecdef FROM pg_proc WHERE oid=native.oid)IS DISTINCT FROM native.prosecdef THEN
  RAISE EXCEPTION 'Document email context privileges changed' USING ERRCODE='55000';END IF;
END $context$;
COMMIT;
