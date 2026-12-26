-- Validate changed grants against the complete candidate row, never against
-- the permissions of the administrator saving it. Unchanged rows are skipped.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_ledger_validate_saved_policy()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE action text;positive boolean:=false;changed boolean:=TG_OP='INSERT';
 snapshot jsonb;native_read boolean;eligible boolean;
BEGIN
 FOREACH action IN ARRAY ARRAY['can_view_prima_nota.2','can_view_prima_nota.3','can_view_prima_nota.4','can_view_prima_nota.5'] LOOP
  IF NEW.action_permissions->'actions'->action->>'decision'='allow' THEN
   positive:=true;
   IF TG_OP='UPDATE' AND NEW.action_permissions->'actions'->action IS DISTINCT FROM OLD.action_permissions->'actions'->action THEN changed:=true;END IF;
  END IF;
 END LOOP;
 IF NOT positive THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' THEN
  changed:=changed OR NEW.action_permissions->'actions'->'can_view_prima_nota.1' IS DISTINCT FROM OLD.action_permissions->'actions'->'can_view_prima_nota.1'
   OR NEW.can_view_prima_nota IS DISTINCT FROM OLD.can_view_prima_nota
   OR NEW.company_id IS DISTINCT FROM OLD.company_id OR NEW.user_id IS DISTINCT FROM OLD.user_id;
 END IF;
 IF NOT changed THEN RETURN NEW;END IF;
 snapshot:=private.authorization_build_snapshot(NEW.user_id,NEW.company_id);
 native_read:=coalesce(public.has_permission_for_company(NEW.user_id,'can_view_prima_nota',NEW.company_id),false)
  OR EXISTS(SELECT 1 FROM public.accountant_company_access a JOIN public.accountant_firm_members m ON m.firm_id=a.firm_id
   WHERE a.company_id=NEW.company_id AND a.status='active' AND m.user_id=NEW.user_id AND m.status='active');
 eligible:=native_read OR private.authorization_sedi_grant_eligible(NEW.company_id,NEW.user_id,'company');
 IF public.authorization_allowed(snapshot,'can_view_prima_nota.1',NEW.company_id,native_read,eligible,true) IS NOT TRUE THEN
  RAISE EXCEPTION 'Completa la consultazione della prima nota prima di salvare queste autorizzazioni.' USING ERRCODE='22023';
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_ledger_validate_saved_policy() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_ledger_validate_saved_policy AFTER INSERT OR UPDATE ON public.staff_permissions
 FOR EACH ROW EXECUTE FUNCTION private.authorization_ledger_validate_saved_policy();
COMMIT;
