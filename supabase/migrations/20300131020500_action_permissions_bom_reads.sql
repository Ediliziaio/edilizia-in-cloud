-- The technical workspace is separate from native source reads in purchasing
-- and financial commands. Only generic material gateways are fenced here.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION public.authorization_bom_item_read_allowed(_context jsonb,_order uuid,_phase uuid,_nature text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE company uuid;entry jsonb;
BEGIN
 IF _context IS NULL OR coalesce(_nature,'materiale')<>'materiale' THEN RETURN true;END IF;
 IF NOT EXISTS(SELECT 1 FROM jsonb_each(_context->'companies') c
  WHERE coalesce(c.value->'policy'->'can_validate_bom.1'->>'decision','inherit')<>'inherit') THEN RETURN true;END IF;
 SELECT o.company_id INTO company FROM public.orders o WHERE o.id=_order;
 entry:=_context->'companies'->company::text;
 IF coalesce(entry->'policy'->'can_validate_bom.1'->>'decision','inherit')='inherit' THEN RETURN true;END IF;
 IF private.authorization_bom_allowed(_context,company,'can_validate_bom.1') THEN RETURN true;END IF;
 -- A deny of the technical workspace cannot revoke an already authorized
 -- purchasing source. It never grants the unvalidated technical workspace.
 RETURN coalesce((entry->>'purchasing_source')::boolean,false)
  AND NOT EXISTS(SELECT 1 FROM public.materiali_fasi_validazione v WHERE v.phase_id=_phase AND v.stato<>'validata');
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_bom_item_read_allowed(jsonb,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_bom_item_read_allowed(jsonb,uuid,uuid,text) TO authenticated,service_role;
CREATE FUNCTION public.authorization_bom_state_read_allowed(_context jsonb,_company uuid,_state text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE entry jsonb:=_context->'companies'->_company::text;
BEGIN
 IF coalesce(entry->'policy'->'can_validate_bom.1'->>'decision','inherit')='inherit' THEN RETURN true;END IF;
 RETURN private.authorization_bom_allowed(_context,_company,'can_validate_bom.1')
  OR(coalesce((entry->>'purchasing_source')::boolean,false) AND _state='validata');
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_bom_state_read_allowed(jsonb,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_bom_state_read_allowed(jsonb,uuid,text) TO authenticated,service_role;
CREATE POLICY authorization_bom_workspace_read ON public.order_items AS RESTRICTIVE FOR SELECT TO authenticated
 USING(public.authorization_bom_item_read_allowed((SELECT public.authorization_bom_read_context()),order_id,phase_id,natura_riga));
CREATE POLICY authorization_bom_workspace_read ON public.materiali_fasi_validazione AS RESTRICTIVE FOR SELECT TO authenticated
 USING(public.authorization_bom_state_read_allowed((SELECT public.authorization_bom_read_context()),company_id,stato));

-- A positive, source-bound material read may use the native masked item
-- projection even when the broad legacy header flag was replaced by Orders1.
CREATE FUNCTION private.authorization_bom_item_read_grant(_context jsonb,_item uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE item public.order_items;parent public.orders;entry jsonb;
BEGIN
 IF _context IS NULL THEN RETURN false;END IF;
 SELECT i.* INTO item FROM public.order_items i WHERE i.id=_item AND coalesce(i.natura_riga,'materiale')='materiale';
 IF NOT FOUND THEN RETURN false;END IF;
 SELECT o.* INTO parent FROM public.orders o WHERE o.id=item.order_id AND o.deleted_at IS NULL;
 entry:=_context->'companies'->parent.company_id::text;
 RETURN coalesce(entry->'policy'->'can_validate_bom.1'->>'decision','inherit')<>'deny'
 AND coalesce((entry->>'read_eligible')::boolean,false)
 AND private.authorization_bom_allowed(_context,parent.company_id,'can_validate_bom.1')
 AND coalesce((entry->>'order_read_allowed')::boolean,false)
 AND private.office_visible_order(parent.id)
 AND public.commercial_row_access(parent.company_id,to_jsonb(parent),'view')
 AND public.commercial_row_access(parent.company_id,to_jsonb(item),'view');
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_bom_item_read_grant(jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.authorization_bom_item_read_grant(jsonb,uuid) TO authenticated,service_role;

DO $generic_gateways$
DECLARE name text;source text;acl aclitem[];owner oid;changed text;projection text;
 anchor text:='private.authorization_order_item_native_read(order_items.id)';
BEGIN
 -- Keep native columns, types, cost cases and row-source checks. The source
 -- money projection assumes its caller has a money override; a material-only
 -- caller also needs the native price fallback when that context is empty.
 source:=pg_get_viewdef('public.authorization_order_items'::regclass,true);
 IF strpos(source,anchor)=0 THEN anchor:='private.authorization_order_item_native_read(id)';END IF;
 IF(length(source)-length(replace(source,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'Proiezione nativa degli articoli cambiata.';END IF;
 changed:=replace(source,anchor,'('||anchor||' OR private.authorization_bom_item_read_grant((SELECT public.authorization_bom_read_context()),order_items.id))');
 SELECT string_agg(CASE WHEN a.attname=ANY(ARRAY['unit_price','discount_percent']) THEN format(
  'CASE WHEN coalesce(((SELECT public.authorization_order_money_read_context())->public.get_order_company_id(source.order_id)::text->>''prices'')::boolean,(private.office_order_rights(source.order_id)->>''amounts'')::boolean,false) THEN source.%1$I ELSE NULL::%2$s END AS %1$I',a.attname,format_type(a.atttypid,a.atttypmod))
  ELSE format('source.%I',a.attname) END,',' ORDER BY a.attnum) INTO projection
  FROM pg_attribute a WHERE a.attrelid='public.authorization_order_items'::regclass AND a.attnum>0 AND NOT a.attisdropped;
 EXECUTE 'CREATE VIEW public.authorization_bom_order_items WITH(security_barrier=true,security_invoker=false) AS SELECT '||projection||' FROM ('||rtrim(changed,E'; \n\t')||') source';
 REVOKE ALL ON public.authorization_bom_order_items FROM PUBLIC,anon,authenticated,service_role;
 GRANT SELECT ON public.authorization_bom_order_items TO authenticated,service_role;
 FOREACH name IN ARRAY ARRAY['authorization_order_items','order_items_senza_prezzi','authorization_bom_order_items'] LOOP
  SELECT pg_get_viewdef(c.oid,true),c.relacl,c.relowner INTO source,acl,owner FROM pg_class c WHERE c.oid=to_regclass('public.'||name) AND c.relkind='v';
  IF source IS NULL THEN RAISE EXCEPTION 'Lettore generico dei materiali mancante.';END IF;
  IF name='order_items_senza_prezzi' AND strpos(source,'authorization_orders_read_context(')>0 THEN
   -- La vista nativa viene estesa da main con nuove colonne e il controllo
   -- degli antenati. Conservare il FROM e l'intero predicato preesistente.
   IF cardinality(string_to_array(source,E'\n  WHERE '))<>2 THEN
    RAISE EXCEPTION 'Filtro dei materiali senza prezzi non riconosciuto.';END IF;
   source:=replace(rtrim(source,E'; \n\t'),E'\n  WHERE ',E'\n  WHERE (')||
     ') AND public.authorization_bom_item_read_allowed((SELECT public.authorization_bom_read_context()),order_items.order_id,order_items.phase_id,order_items.natura_riga)';
   EXECUTE 'CREATE OR REPLACE VIEW public.order_items_senza_prezzi WITH(security_barrier=true,security_invoker=false) AS '||source;
  ELSE
   EXECUTE format('CREATE OR REPLACE VIEW public.%I WITH(security_barrier=true,security_invoker=false) AS SELECT source.* FROM (%s) source WHERE public.authorization_bom_item_read_allowed((SELECT public.authorization_bom_read_context()),source.order_id,source.phase_id,source.natura_riga)',name,rtrim(source,E'; \n\t'));
  END IF;
  IF EXISTS(SELECT 1 FROM pg_class c WHERE c.oid=to_regclass('public.'||name) AND(c.relacl IS DISTINCT FROM acl OR c.relowner<>owner)) THEN RAISE EXCEPTION 'ACL o proprietario lettori materiali cambiati.';END IF;
 END LOOP;
END $generic_gateways$;

CREATE FUNCTION private.authorization_bom_validate_policy()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE action text;positive boolean:=false;changed boolean:=TG_OP='INSERT';snapshot jsonb;
BEGIN
 FOREACH action IN ARRAY ARRAY['can_validate_bom.1','can_validate_bom.2','can_validate_bom.3','can_validate_bom.4'] LOOP
  IF NEW.action_permissions->'actions'->action->>'decision'='allow' THEN
   positive:=true;
   IF TG_OP='UPDATE' AND NEW.action_permissions->'actions'->action IS DISTINCT FROM OLD.action_permissions->'actions'->action THEN changed:=true;END IF;
   IF action<>'can_validate_bom.1' AND NEW.action_permissions->'actions'->'can_validate_bom.1'->>'decision'='deny'
   AND(TG_OP='INSERT' OR NEW.action_permissions->'actions'->action IS DISTINCT FROM OLD.action_permissions->'actions'->action
    OR NEW.action_permissions->'actions'->'can_validate_bom.1' IS DISTINCT FROM OLD.action_permissions->'actions'->'can_validate_bom.1') THEN
    RAISE EXCEPTION 'Consenti la consultazione dei materiali prima di verificarli.' USING ERRCODE='22023';END IF;
  END IF;
 END LOOP;
 IF NOT positive THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' THEN changed:=changed
  OR NEW.can_view_orders IS DISTINCT FROM OLD.can_view_orders
  OR NEW.action_permissions->'actions'->'can_view_orders.1' IS DISTINCT FROM OLD.action_permissions->'actions'->'can_view_orders.1'
  OR NEW.company_id IS DISTINCT FROM OLD.company_id OR NEW.user_id IS DISTINCT FROM OLD.user_id;END IF;
 IF NOT changed THEN RETURN NEW;END IF;
 snapshot:=private.authorization_build_snapshot(NEW.user_id,NEW.company_id);
 IF NOT private.authorization_order_allowed(snapshot,NEW.company_id,'can_view_orders.1') THEN
  RAISE EXCEPTION 'Per consultare o verificare i materiali devi poter consultare la stessa commessa.' USING ERRCODE='22023';END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_bom_validate_policy() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_bom_validate_policy AFTER INSERT OR UPDATE ON public.staff_permissions FOR EACH ROW EXECUTE FUNCTION private.authorization_bom_validate_policy();
COMMIT;
