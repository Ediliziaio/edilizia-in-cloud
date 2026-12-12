-- Independent header commands cannot link customer/person/site/warehouse IDs
-- from a different tenant. Unchanged historical references remain untouched.
-- Default users retain their original native checks and execute no lookups.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_order_references()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();ref uuid;field text;before_row jsonb:=to_jsonb(OLD);after_row jsonb:=to_jsonb(NEW);
BEGIN
 IF actor IS NULL OR NOT private.authorization_orders_has_rules(NEW.company_id,actor) THEN RETURN NEW;END IF;
 IF NEW.customer_id IS DISTINCT FROM OLD.customer_id AND NEW.customer_id IS NOT NULL THEN
  PERFORM 1 FROM public.profiles WHERE id=NEW.customer_id FOR SHARE;
  IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=NEW.customer_id AND company_id=NEW.company_id) THEN
   RAISE EXCEPTION 'Cliente non disponibile per questa azienda.' USING ERRCODE='42501';END IF;
 END IF;
 FOREACH field IN ARRAY ARRAY['assigned_to','capomastro_user_id'] LOOP
  IF after_row->field IS NOT DISTINCT FROM before_row->field THEN CONTINUE;END IF;
  ref:=nullif(after_row->>field,'')::uuid;
  IF ref IS NULL THEN CONTINUE;END IF;
  PERFORM 1 FROM public.profiles WHERE id=ref FOR SHARE;
  PERFORM 1 FROM public.multi_company_access WHERE user_id=ref AND company_id=NEW.company_id FOR SHARE;
  IF NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=ref AND NOT coalesce(p.is_blocked,false)
   AND(p.company_id=NEW.company_id OR EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=ref AND m.company_id=NEW.company_id
    AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now())))) THEN
   RAISE EXCEPTION 'Responsabile non disponibile per questa azienda.' USING ERRCODE='42501';END IF;
 END LOOP;
 IF NEW.sede_id IS DISTINCT FROM OLD.sede_id AND NEW.sede_id IS NOT NULL THEN
  PERFORM 1 FROM public.sedi WHERE id=NEW.sede_id FOR SHARE;
  IF NOT EXISTS(SELECT 1 FROM public.sedi WHERE id=NEW.sede_id AND company_id=NEW.company_id) THEN
   RAISE EXCEPTION 'Sede non disponibile per questa azienda.' USING ERRCODE='42501';END IF;
 END IF;
 IF NEW.destination_warehouse_id IS DISTINCT FROM OLD.destination_warehouse_id AND NEW.destination_warehouse_id IS NOT NULL THEN
  PERFORM 1 FROM public.warehouses WHERE id=NEW.destination_warehouse_id FOR SHARE;
  IF NOT EXISTS(SELECT 1 FROM public.warehouses WHERE id=NEW.destination_warehouse_id AND company_id=NEW.company_id) THEN
   RAISE EXCEPTION 'Magazzino non disponibile per questa azienda.' USING ERRCODE='42501';END IF;
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_order_references() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_order_references BEFORE UPDATE OF customer_id,assigned_to,capomastro_user_id,sede_id,destination_warehouse_id
 ON public.orders FOR EACH ROW
 WHEN(NEW.customer_id IS DISTINCT FROM OLD.customer_id OR NEW.assigned_to IS DISTINCT FROM OLD.assigned_to
  OR NEW.capomastro_user_id IS DISTINCT FROM OLD.capomastro_user_id OR NEW.sede_id IS DISTINCT FROM OLD.sede_id
  OR NEW.destination_warehouse_id IS DISTINCT FROM OLD.destination_warehouse_id)
 EXECUTE FUNCTION private.authorization_order_references();
COMMIT;
