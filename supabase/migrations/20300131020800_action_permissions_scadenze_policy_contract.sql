-- Append-only compatibility: original1122 is already applied and remains
-- byte-identical. Its eight native policy/view checks are preserved; only
-- the two fingerprinted Billing read overlays extend the accepted set.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='30s';
-- Evita una finestra in cui il conteggio delle regole bloccherebbe lo scadenzario.
-- Al secondo passaggio il controllo sotto richiede le definizioni esatte di entrambe.
DO $imported$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.invoices'::regclass
                AND polname IN ('authorization_billing_imported_read','authorization_billing_imported_positive_read')) THEN
CREATE POLICY authorization_billing_imported_read ON public.invoices AS RESTRICTIVE FOR SELECT TO authenticated
 USING(CASE WHEN coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.1'->>'allowed')::boolean,true)
  THEN true ELSE client_id=(SELECT auth.uid())
   OR EXISTS(SELECT 1 FROM public.orders_visibili o WHERE o.id=invoices.order_id AND o.customer_id=(SELECT auth.uid()))
   OR public.authorization_billing_other_read(company_id,'fattura',order_id,id) END);
CREATE POLICY authorization_billing_imported_positive_read ON public.invoices FOR SELECT TO authenticated USING(
 CASE WHEN coalesce(((SELECT public.authorization_billing_context())->company_id::text->'can_view_billing.1'->>'granted')::boolean,false)
 THEN company_id=(SELECT public.get_my_company_id()) AND public.authorization_billing_invoice_source(company_id,id) ELSE false END);
 END IF;
END $imported$;

DO $compatibility$
DECLARE signature regprocedure:='private.scadenze_saldi_policy_contract()'::regprocedure;
 before_row pg_proc%rowtype;after_row pg_proc%rowtype;definition text;body text;args text;
 -- Native bodies: before and after main 20290901420000 (invoice reader helper),
 -- each in its production and full-reconstruction form.
 natives text[]:=ARRAY['0ab8719f2d63a47efd094984ac34ea83','06e20b028605d91fbe0923c1bb394acf',
  '336b25fc0751386e47126d7a046166b5','cdc31c35252a0dbdcf583a8a17d9bcfa',
  -- 20300116150100 ha aggiornato esclusivamente la regola scadenze_lettura.
  'ae541216dd3166a37a1621a9eef50ce0',
  -- In produzione, letto il 26/12/2026: le stesse otto regole e le stesse due viste, con le impronte di quel database.
  '15145f64033d9e7adc17cf745f1e7b49'];
 count_anchor text:='if(select count(*)from pg_policy where polrelid in(''public.scadenze''::regclass,''public.invoices''::regclass)and polcmd in(''r'',''*''))<>8 then';
 extra text:=$billing$ -- Finite Billing consultation overlays, in addition to the eight native
 -- invoice/deadline policies above. No other SELECT/ALL policy is accepted.
 for e in select *from(values
('authorization_billing_imported_positive_read',true,$expected$
CASE
    WHEN COALESCE(((((( SELECT authorization_billing_context() AS authorization_billing_context) -> (company_id)::text) -> 'can_view_billing.1'::text) ->> 'granted'::text))::boolean, false) THEN ((company_id = ( SELECT get_my_company_id() AS get_my_company_id)) AND authorization_billing_invoice_source(company_id, id))
    ELSE false
END$expected$),('authorization_billing_imported_read',false,$expected$
CASE
    WHEN COALESCE(((((( SELECT authorization_billing_context() AS authorization_billing_context) -> (company_id)::text) -> 'can_view_billing.1'::text) ->> 'allowed'::text))::boolean, true) THEN true
    ELSE ((client_id = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
       FROM orders_visibili o
      WHERE ((o.id = invoices.order_id) AND (o.customer_id = ( SELECT auth.uid() AS uid))))) OR authorization_billing_other_read(company_id, 'fattura'::text, order_id, id))
END$expected$))b(policy,perm_flag,qual)loop
 select *into p from pg_policy where polrelid='public.invoices'::regclass and polname=e.policy;
 if not found then raise exception 'EIC_SCADENZE_FINITE_POLICY billing_missing';end if;
 select array_agg(coalesce(r.rolname,'PUBLIC')order by coalesce(r.rolname,'PUBLIC')collate "C")into roles from unnest(p.polroles)x(id)left join pg_roles r on r.oid=x.id;
 if p.polcmd<>'r'or p.polpermissive is distinct from e.perm_flag
 or roles is distinct from array['authenticated']::text[]or p.polwithcheck is not null
 or pg_get_expr(p.polqual,p.polrelid)is distinct from e.qual then raise exception 'EIC_SCADENZE_FINITE_POLICY billing_definition';end if;
 end loop;
$billing$;
BEGIN
 SELECT * INTO STRICT before_row FROM pg_proc WHERE oid=signature;
 IF before_row.prosecdef IS NOT TRUE OR before_row.provolatile<>'s' OR before_row.proretset
  OR before_row.prokind<>'f' OR before_row.pronargs<>0 OR before_row.prorettype<>'void'::regtype
  OR (SELECT lanname FROM pg_language WHERE oid=before_row.prolang)<>'plpgsql'
  OR before_row.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog, public']::text[]
  OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE oid=before_row.proowner AND(rolsuper OR rolbypassrls))
  OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN('anon','authenticated','service_role')
   AND(oid=before_row.proowner OR pg_has_role(oid,before_row.proowner,'MEMBER')))
  OR (SELECT count(*)FROM aclexplode(coalesce(before_row.proacl,acldefault('f',before_row.proowner))))<>1
  OR NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(before_row.proacl,acldefault('f',before_row.proowner)))a
   WHERE a.grantee=before_row.proowner AND a.grantor=before_row.proowner AND a.privilege_type='EXECUTE'AND NOT a.is_grantable)
 THEN RAISE EXCEPTION 'EIC_SCADENZE_BILLING_COMPAT boundary' USING ERRCODE='55000';END IF;
 -- A repeat is accepted only if removing the exact extension gives back one
 -- of the known native bodies: any other change to an extended body stops here.
 IF right(before_row.prosrc,length(extra)+4)=extra||E'end\n' THEN
  body:=left(before_row.prosrc,length(before_row.prosrc)-length(extra)-4)||E'end\n';
  IF cardinality(string_to_array(body,replace(count_anchor,'<>8','<>10')))=2
   AND md5(replace(body,replace(count_anchor,'<>8','<>10'),count_anchor))=ANY(natives) THEN
   PERFORM private.scadenze_saldi_policy_contract();RETURN;
  END IF;
  RAISE EXCEPTION 'EIC_SCADENZE_BILLING_COMPAT body' USING ERRCODE='55000';
 END IF;
 IF md5(before_row.prosrc)<>ALL(natives)
  OR cardinality(string_to_array(before_row.prosrc,count_anchor))<>2 OR right(before_row.prosrc,4)<>E'end\n'
 THEN RAISE EXCEPTION 'EIC_SCADENZE_BILLING_COMPAT body' USING ERRCODE='55000';END IF;
 body:=replace(before_row.prosrc,count_anchor,replace(count_anchor,'<>8','<>10'));
 body:=left(body,length(body)-4)||extra||E'end\n';
 definition:=pg_get_functiondef(signature);args:=pg_get_function_arguments(signature);
 IF cardinality(string_to_array(definition,before_row.prosrc))<>2 THEN RAISE EXCEPTION 'EIC_SCADENZE_BILLING_COMPAT definition' USING ERRCODE='55000';END IF;
 EXECUTE replace(definition,before_row.prosrc,body);
 SELECT * INTO STRICT after_row FROM pg_proc WHERE oid=signature;
 IF after_row.prosrc IS DISTINCT FROM body
  OR (to_jsonb(before_row)-'prosrc')IS DISTINCT FROM(to_jsonb(after_row)-'prosrc')
  OR pg_get_function_arguments(signature)IS DISTINCT FROM args
 THEN RAISE EXCEPTION 'EIC_SCADENZE_BILLING_COMPAT metadata' USING ERRCODE='55000';END IF;
 -- Validate both native and added policy sets immediately, then on every
 -- existing finite Scadenze call through the unchanged private helper name.
 PERFORM private.scadenze_saldi_policy_contract();
END $compatibility$;
COMMIT;
