-- Aggiorna solo il contratto della policy fatture, conservando tutti gli altri controlli.
-- Le due impronte iniziali identificano produzione e ricostruzione integrale nota.
BEGIN;
SET LOCAL lock_timeout='1s';
SET LOCAL statement_timeout='5s';
DO $fix$
DECLARE src text; h text;
BEGIN
 SELECT prosrc,md5(prosrc) INTO src,h FROM pg_catalog.pg_proc
 WHERE oid='private.scadenze_saldi_policy_contract()'::regprocedure
 AND prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=pg_catalog, public'];
 IF h IN('336b25fc0751386e47126d7a046166b5','cdc31c35252a0dbdcf583a8a17d9bcfa') THEN
   PERFORM private.scadenze_saldi_policy_contract(); RETURN;
 END IF;
 IF h IS NULL OR h NOT IN('735e2713f05c08b153e668569fd9dc7d','7261b0f27e86c95fc2a30593408eb104') THEN
   RAISE EXCEPTION 'Scadenzario policy contract changed; abort';
 END IF;
 src:=replace(src,$old$('invoices','invoices_lettura_authenticated','r',true,'{authenticated}'::text[],'((client_id = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM orders_visibili o
  WHERE ((o.id = invoices.order_id) AND (o.customer_id = ( SELECT auth.uid() AS uid))))) OR ((company_id = ( SELECT get_my_company_id() AS get_my_company_id)) AND (( SELECT e_amministratore_di(get_my_company_id()) AS e_amministratore_di) OR ( SELECT has_role(( SELECT auth.uid() AS uid), ''super_admin''::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), ''accountant''::app_role) AS has_role) OR ( SELECT has_permission(( SELECT auth.uid() AS uid), ''can_view_billing''::text) AS has_permission))))'),$old$,$new$('invoices','invoices_lettura_authenticated','r',true,'{authenticated}'::text[],'(((company_id = ( SELECT get_my_company_id() AS get_my_company_id)) AND (( SELECT e_amministratore_di(get_my_company_id()) AS e_amministratore_di) OR ( SELECT has_role(( SELECT auth.uid() AS uid), ''super_admin''::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), ''accountant''::app_role) AS has_role) OR ( SELECT has_permission(( SELECT auth.uid() AS uid), ''can_view_billing''::text) AS has_permission))) OR ((client_id = ( SELECT auth.uid() AS uid)) OR private.fattura_importata_commessa_cliente_visibile(order_id)))'),$new$);
 src:=replace(src,E'begin\n',E'begin\n'||$helper$ if not exists(select 1 from pg_proc where oid=to_regprocedure('private.fattura_importata_commessa_cliente_visibile(uuid)')
 and md5(prosrc)='0bce1112fdac53effacacad94261e046' and not prosecdef and provolatile='s'
 and proconfig=array['search_path=""'] and prolang=(select oid from pg_language where lanname='plpgsql')
 and prorettype='boolean'::regtype and not proretset and not proisstrict and not proleakproof
 and has_function_privilege('authenticated',oid,'EXECUTE') and not has_function_privilege('anon',oid,'EXECUTE'))
 then raise exception 'EIC_SCADENZE_FINITE_POLICY invoice_helper';end if;
$helper$);
 IF md5(src) NOT IN('336b25fc0751386e47126d7a046166b5','cdc31c35252a0dbdcf583a8a17d9bcfa') THEN RAISE EXCEPTION 'Unexpected updated scadenzario contract';END IF;
 EXECUTE 'CREATE OR REPLACE FUNCTION private.scadenze_saldi_policy_contract() RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS '||quote_literal(src);
 PERFORM private.scadenze_saldi_policy_contract();
END $fix$;
COMMIT;
