BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
-- The native broadcast population RPC is SECDEF. Fence its persisted parent
-- through a child trigger; do not edit the factory or enable a missing worker.
CREATE FUNCTION private.authorization_whatsapp_broadcast_write()RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE company uuid;parent uuid;actor uuid:=private.authorization_request_actor();
BEGIN
 IF actor IS NULL THEN IF TG_OP='DELETE'THEN RETURN OLD;ELSE RETURN NEW;END IF;END IF;
 parent:=CASE WHEN TG_OP='DELETE'THEN OLD.broadcast_id ELSE NEW.broadcast_id END;
 SELECT company_id INTO company FROM public.whatsapp_broadcasts WHERE id=parent;
 IF company IS NULL OR NOT public.authorization_whatsapp_overlay(private.authorization_whatsapp_context(actor,company),company,'can_view_marketing_whatsapp.3')THEN RAISE EXCEPTION'WhatsApp queue action denied'USING ERRCODE='42501';END IF;
 IF TG_OP='UPDATE'AND OLD.broadcast_id IS DISTINCT FROM NEW.broadcast_id THEN
 SELECT company_id INTO company FROM public.whatsapp_broadcasts WHERE id=OLD.broadcast_id;
 IF company IS NULL OR NOT public.authorization_whatsapp_overlay(private.authorization_whatsapp_context(actor,company),company,'can_view_marketing_whatsapp.3')THEN RAISE EXCEPTION'WhatsApp queue action denied'USING ERRCODE='42501';END IF;
 END IF;
 IF TG_OP='DELETE'THEN RETURN OLD;ELSE RETURN NEW;END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_whatsapp_broadcast_write()FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_whatsapp_broadcast_write BEFORE INSERT OR UPDATE OR DELETE ON public.whatsapp_broadcast_recipients FOR EACH ROW EXECUTE FUNCTION private.authorization_whatsapp_broadcast_write();
COMMIT;
