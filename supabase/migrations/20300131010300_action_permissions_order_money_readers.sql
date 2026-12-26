-- Finite native order readers. Keep their calculations, resource predicates,
-- factory security mode and ACL; replace only reviewed monetary CASE gates.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path='';
CREATE FUNCTION public.authorization_order_money_read_context()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();company record;rights jsonb;result jsonb:='{}';
BEGIN
 IF actor IS NULL OR coalesce(auth.role(),'')='service_role' THEN RETURN result;END IF;
 FOR company IN SELECT s.company_id FROM public.staff_permissions s WHERE s.user_id=actor
  AND EXISTS(SELECT 1 FROM jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r
   WHERE r.key=ANY(ARRAY['can_view_order_amounts.1','can_view_order_amounts.2','can_view_order_amounts.3'])
    AND r.value->>'decision' IS DISTINCT FROM 'inherit') LOOP
  rights:=private.office_company_rights(company.company_id);
  result:=result||jsonb_build_object(company.company_id::text,jsonb_build_object(
   'prices',coalesce((rights->>'sale_prices')::boolean,(rights->>'amounts')::boolean,false),
   'contract',coalesce((rights->>'contract_amounts')::boolean,(rights->>'amounts')::boolean,false),
   'totals',coalesce((rights->>'authorized_totals')::boolean,(rights->>'amounts')::boolean,false)));
 END LOOP;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_order_money_read_context() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_order_money_read_context() TO authenticated,service_role;

DO $item_projection$
DECLARE predicate text;columns text;source text;changed text;field text;anchor text;kind text;
BEGIN
 -- Copy the complete current native row policy, including commercial source
 -- restrictions. The one excluded restriction hides costs by removing raw
 -- rows; here those same cost fields are projected instead.
 SELECT '(('||coalesce(string_agg('('||coalesce(pg_get_expr(polqual,polrelid),'true')||')',' OR ') FILTER(WHERE polpermissive),'false')||
  ') OR (private.authorization_order_money_has_rules(public.get_order_company_id(order_items.order_id)) AND private.authorization_order_money_allowed(public.get_order_company_id(order_items.order_id),''can_view_order_amounts.1'') AND private.office_visible_order(order_items.order_id))) AND ('||
  coalesce(string_agg('('||coalesce(pg_get_expr(polqual,polrelid),'true')||')',' AND ') FILTER(WHERE NOT polpermissive),'true')||')'
 INTO predicate FROM pg_policy WHERE polrelid='public.order_items'::regclass AND polcmd IN('r','*')
  AND polname<>'costi_solo_con_permesso' AND(0=ANY(polroles) OR 'authenticated'::regrole::oid=ANY(polroles));
 IF predicate IS NULL OR NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='public.order_items'::regclass AND polpermissive AND polcmd IN('r','*')) THEN
  RAISE EXCEPTION 'Visibilità nativa righe commessa assente.';END IF;
 EXECUTE format($definition$CREATE FUNCTION private.authorization_order_item_native_read(_id uuid)
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $body$
  SELECT EXISTS(SELECT 1 FROM public.order_items order_items WHERE order_items.id=_id AND(%s)) $body$$definition$,predicate);
 REVOKE ALL ON FUNCTION private.authorization_order_item_native_read(uuid) FROM PUBLIC,anon,authenticated,service_role;
 GRANT EXECUTE ON FUNCTION private.authorization_order_item_native_read(uuid) TO authenticated,service_role;
 SELECT string_agg(CASE
  WHEN a.attname=ANY(ARRAY['unit_price','discount_percent']) THEN format(
   'CASE WHEN coalesce(((SELECT public.authorization_order_money_read_context())->public.get_order_company_id(order_items.order_id)::text->>''prices'')::boolean,true) THEN order_items.%1$I ELSE NULL::%2$s END AS %1$I',a.attname,format_type(a.atttypid,a.atttypmod))
  WHEN a.attname=ANY(ARRAY['purchase_price','standard_cost','costo_stimato_iniziale','deposit_amount','balance_amount','prezzo_prima_ordine','preparazione_prezzo']) THEN format(
   'CASE WHEN coalesce((private.office_order_rights(order_items.order_id)->>''costs'')::boolean,false) THEN order_items.%1$I ELSE NULL::%2$s END AS %1$I',a.attname,format_type(a.atttypid,a.atttypmod))
  ELSE format('order_items.%I',a.attname) END,',' ORDER BY a.attnum) INTO columns
  FROM pg_attribute a WHERE a.attrelid='public.order_items'::regclass AND a.attnum>0 AND NOT a.attisdropped;
 EXECUTE 'CREATE VIEW public.authorization_order_items WITH(security_barrier=true) AS SELECT '||columns||
  ' FROM public.order_items order_items WHERE private.authorization_order_item_native_read(order_items.id)'||
  ' AND coalesce((((SELECT public.authorization_orders_read_context())->public.get_order_company_id(order_items.order_id)::text)->>''allowed'')::boolean,true)';
 REVOKE ALL ON public.authorization_order_items FROM PUBLIC,anon,authenticated,service_role;
 GRANT SELECT ON public.authorization_order_items TO authenticated,service_role;
 source:=pg_get_viewdef('public.order_items_senza_prezzi'::regclass,true);changed:=source;
 FOREACH field IN ARRAY ARRAY['unit_price','discount_percent'] LOOP
  anchor:='    order_items.'||field||',';
  IF position(anchor in source)=0 THEN anchor:='    '||field||',';END IF;
  IF(length(source)-length(replace(source,anchor,'')))/length(anchor)<>1 THEN
   RAISE EXCEPTION 'Proiezione prezzi righe commessa cambiata (%).',field;END IF;
  SELECT format_type(a.atttypid,a.atttypmod) INTO kind FROM pg_attribute a
   WHERE a.attrelid='public.order_items'::regclass AND a.attname=field AND a.attnum>0 AND NOT a.attisdropped;
  changed:=replace(changed,anchor,format('    CASE WHEN coalesce(((SELECT public.authorization_order_money_read_context())->public.get_order_company_id(order_items.order_id)::text->>''prices'')::boolean,true) THEN order_items.%I ELSE NULL::%s END AS %I,',field,kind,field));
 END LOOP;
 -- Conserva la forma FROM order_items WHERE richiesta da 20291231180000.
 -- Tutti gli OR del filtro preesistente rimangono in una sola parentesi.
 anchor:=E'\n  WHERE ';
 IF cardinality(string_to_array(changed,anchor))<>2 THEN
  RAISE EXCEPTION 'Filtro delle righe senza prezzi non riconosciuto.';END IF;
 changed:=replace(rtrim(changed,E'; \n\t'),anchor,anchor||'(')||') AND coalesce((((SELECT public.authorization_orders_read_context())->public.get_order_company_id(order_items.order_id)::text)->>''allowed'')::boolean,true)';
 EXECUTE 'CREATE OR REPLACE VIEW public.order_items_senza_prezzi WITH(security_barrier=true,security_invoker=false) AS '||changed;
END $item_projection$;

-- Empty metadata preserves the exact native decision without a per-row
-- permission lookup. Raw SELECT/embedding cannot bypass a hidden price.
CREATE POLICY authorization_order_item_prices ON public.order_items AS RESTRICTIVE FOR SELECT TO authenticated
 USING(CASE WHEN(SELECT public.authorization_order_money_read_context())='{}'::jsonb THEN true ELSE
  coalesce((((SELECT public.authorization_order_money_read_context())->public.get_order_company_id(order_id)::text)->>'prices')::boolean,true) END);

CREATE FUNCTION private.authorization_order_items_bootstrap(_order uuid)
RETURNS SETOF public.order_items LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_order_money_has_rules(public.get_order_company_id(_order)) THEN
  RETURN QUERY SELECT * FROM public.authorization_order_items WHERE order_id=_order;
 ELSE RETURN QUERY SELECT * FROM public.order_items WHERE order_id=_order;END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_items_bootstrap(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_order_items_bootstrap(uuid) TO authenticated,service_role;
DO $detail_items$
DECLARE item record;changed text;anchor text:='from public.order_items it where it.order_id = p_order_id';
BEGIN
 SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO item FROM pg_proc p
 WHERE p.oid='public.scheda_commessa(uuid,uuid,boolean,boolean)'::regprocedure AND NOT p.prosecdef;
 IF item.prosrc IS NULL OR(length(item.prosrc)-length(replace(item.prosrc,anchor,'')))/length(anchor)<>1 THEN
  RAISE EXCEPTION 'Lettura materiali della scheda commessa cambiata.';END IF;
 changed:=replace(item.prosrc,anchor,'from private.authorization_order_items_bootstrap(p_order_id) it where it.order_id = p_order_id');
 EXECUTE replace(item.definition,item.prosrc,changed);
END $detail_items$;

DO $phase_values$
DECLARE item record;changed text;signature text;action text;anchor text;
BEGIN
 FOREACH signature IN ARRAY ARRAY['private.fase_importo_venduto(uuid)','private.voce_importo(uuid)'] LOOP
  SELECT p.prosrc,pg_get_functiondef(p.oid) AS definition INTO item FROM pg_proc p
   WHERE p.oid=signature::regprocedure AND p.prosecdef;
  anchor:=CASE WHEN signature LIKE '%fase_importo%' THEN
   'coalesce((private.diritti_economici_azienda(f.company_id) ->> ''amounts'')::boolean, false)' ELSE
   'coalesce((private.diritti_economici_azienda(v.company_id) ->> ''amounts'')::boolean, false)' END;
  action:=CASE WHEN signature LIKE '%fase_importo%' THEN 'can_view_order_amounts.3' ELSE 'can_view_order_amounts.1' END;
  IF item.prosrc IS NULL OR(length(item.prosrc)-length(replace(item.prosrc,anchor,'')))/length(anchor)<>1 THEN
   RAISE EXCEPTION 'Proiezione economica fasi/voci cambiata (%).',signature;END IF;
  changed:=replace(item.prosrc,anchor,format('private.authorization_order_money_allowed(%s.company_id,%L)',
   CASE WHEN signature LIKE '%fase_importo%' THEN 'f' ELSE 'v' END,action));
  EXECUTE replace(item.definition,item.prosrc,changed);
 END LOOP;
END $phase_values$;

DO $economics$
DECLARE entry_oid oid:='public.economia_commesse(uuid[])'::regprocedure;item record;changed text;field text;anchor text;right_name text;counted integer:=0;clones integer;
BEGIN
 SELECT count(*) INTO clones FROM pg_proc p WHERE p.pronamespace='private'::regnamespace
  AND p.proname=ANY(ARRAY['commercial_raw_rpc_'||entry_oid::text,'commercial_rls_rpc_'||entry_oid::text]);
 IF clones NOT IN(0,2) THEN RAISE EXCEPTION 'Rami economici commesse incompleti.';END IF;
 FOR item IN SELECT p.oid,p.prosrc,pg_get_functiondef(p.oid) AS definition FROM pg_proc p
  WHERE p.oid='private.office_order_economics_projection()'::regprocedure
   OR(p.oid=entry_oid AND NOT EXISTS(SELECT 1 FROM pg_proc raw WHERE raw.pronamespace='private'::regnamespace AND raw.proname='commercial_raw_rpc_'||entry_oid::text))
   OR(p.pronamespace='private'::regnamespace AND p.proname=ANY(ARRAY['commercial_raw_rpc_'||entry_oid::text,'commercial_rls_rpc_'||entry_oid::text])) LOOP
  changed:=item.prosrc;
  FOREACH field IN ARRAY ARRAY['preventivo_contratto','variazioni_approvate','preventivo_totale'] LOOP
   anchor:='coalesce((r.rights->>''amounts'')::boolean, false) then b.'||field;
   IF position(anchor in changed)=0 THEN anchor:='coalesce((r.rights->>''amounts'')::boolean,false) then b.'||field;END IF;
   IF(length(changed)-length(replace(changed,anchor,'')))/length(anchor)<>1 THEN
    RAISE EXCEPTION 'Proiezione economica commesse cambiata (%).',field;END IF;
   right_name:=CASE WHEN field='preventivo_totale' THEN 'authorized_totals' ELSE 'contract_amounts' END;
   changed:=replace(changed,anchor,format('coalesce((r.rights->>%L)::boolean,(r.rights->>''amounts'')::boolean,false) then b.%I',right_name,field));
  END LOOP;
  EXECUTE replace(item.definition,item.prosrc,changed);counted:=counted+1;
 END LOOP;
 IF counted<>(CASE WHEN clones=0 THEN 2 ELSE 3 END) THEN RAISE EXCEPTION 'Rami del conto economico commesse non verificati.';END IF;
END $economics$;

DO $financial$
DECLARE entry_oid oid:='public.commesse_importi_finanziari(uuid,uuid[])'::regprocedure;item record;changed text;counted integer:=0;clones integer;
 anchor text:='importi:=public.has_permission_for_company(auth.uid(),''can_view_order_amounts'',p_company_id);';
 rows_anchor text:='where o.company_id=p_company_id and o.deleted_at is null and o.id=any(p_ids)';
BEGIN
 SELECT count(*) INTO clones FROM pg_proc p WHERE p.pronamespace='private'::regnamespace
  AND p.proname=ANY(ARRAY['commercial_raw_rpc_'||entry_oid::text,'commercial_rls_rpc_'||entry_oid::text]);
 IF clones NOT IN(0,2) THEN RAISE EXCEPTION 'Rami importi finanziari commesse incompleti.';END IF;
 FOR item IN SELECT p.oid,p.prosrc,pg_get_functiondef(p.oid) AS definition FROM pg_proc p
  WHERE(p.oid=entry_oid AND NOT EXISTS(SELECT 1 FROM pg_proc raw WHERE raw.pronamespace='private'::regnamespace AND raw.proname='commercial_raw_rpc_'||entry_oid::text)) OR(p.pronamespace='private'::regnamespace
   AND p.proname=ANY(ARRAY['commercial_raw_rpc_'||entry_oid::text,'commercial_rls_rpc_'||entry_oid::text])) LOOP
  IF(length(item.prosrc)-length(replace(item.prosrc,anchor,'')))/length(anchor)<>1
   OR(length(item.prosrc)-length(replace(item.prosrc,rows_anchor,'')))/length(rows_anchor)<>1 THEN
   RAISE EXCEPTION 'Lettore importi finanziari commesse cambiato.';END IF;
  changed:=replace(item.prosrc,anchor,'importi:=private.authorization_order_money_allowed(p_company_id,''can_view_order_amounts.3'');');
  changed:=replace(changed,rows_anchor,rows_anchor||' and (not private.authorization_order_money_has_rules(p_company_id) or private.office_visible_order(o.id))');
  EXECUTE replace(item.definition,item.prosrc,changed);counted:=counted+1;
 END LOOP;
 IF counted<>(CASE WHEN clones=0 THEN 1 ELSE 2 END) THEN RAISE EXCEPTION 'Rami degli importi finanziari commesse non verificati.';END IF;
END $financial$;

DO $payment_overview$
DECLARE entry_oid oid:='public.commessa_quadro_pagamenti(uuid)'::regprocedure;item record;changed text;counted integer:=0;clones integer;
 anchor text:='coalesce((rights->>''amounts'')::boolean,false)';
BEGIN
 SELECT count(*) INTO clones FROM pg_proc p WHERE p.pronamespace='private'::regnamespace
  AND p.proname=ANY(ARRAY['commercial_raw_rpc_'||entry_oid::text,'commercial_rls_rpc_'||entry_oid::text]);
 IF clones NOT IN(0,2) THEN RAISE EXCEPTION 'Rami quadro pagamenti commesse incompleti.';END IF;
 FOR item IN SELECT p.oid,p.prosrc,pg_get_functiondef(p.oid) AS definition FROM pg_proc p
  WHERE(p.oid=entry_oid AND NOT EXISTS(SELECT 1 FROM pg_proc raw WHERE raw.pronamespace='private'::regnamespace AND raw.proname='commercial_raw_rpc_'||entry_oid::text)) OR(p.pronamespace='private'::regnamespace
   AND p.proname=ANY(ARRAY['commercial_raw_rpc_'||entry_oid::text,'commercial_rls_rpc_'||entry_oid::text])) LOOP
  IF(length(item.prosrc)-length(replace(item.prosrc,anchor,'')))/length(anchor)<>4 THEN
   RAISE EXCEPTION 'Proiezione del quadro pagamenti commesse cambiata.';END IF;
  changed:=replace(item.prosrc,anchor,'coalesce((rights->>''authorized_totals'')::boolean,(rights->>''amounts'')::boolean,false)');
  EXECUTE replace(item.definition,item.prosrc,changed);counted:=counted+1;
 END LOOP;
 IF counted<>(CASE WHEN clones=0 THEN 1 ELSE 2 END) THEN RAISE EXCEPTION 'Rami del quadro pagamenti commesse non verificati.';END IF;
END $payment_overview$;
COMMIT;
