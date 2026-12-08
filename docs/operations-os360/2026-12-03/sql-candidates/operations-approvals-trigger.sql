-- LOCAL CANDIDATE. Companion to operations-approvals.sql; preserve native Silvio guard for every legacy row.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
CREATE OR REPLACE FUNCTION private.operations_proposal_transition_allowed(p_old public.ai_action_proposals,p_new public.ai_action_proposals) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE receipt private.operations_approval_receipts;
BEGIN
 IF p_old.action_type<>'operations_automation_step' OR p_new.action_type<>p_old.action_type OR private.operations_approval_session() IS NULL THEN RETURN false;END IF;
 IF (to_jsonb(p_old)-ARRAY['status','resolved_by','resolved_at']) IS DISTINCT FROM (to_jsonb(p_new)-ARRAY['status','resolved_by','resolved_at']) THEN RETURN false;END IF;
 SELECT * INTO receipt FROM private.operations_approval_receipts WHERE proposal_id=p_old.id AND company_id=p_old.company_id;
 IF NOT FOUND OR receipt.snapshot IS DISTINCT FROM p_new.payload OR NOT private.operations_approver_allowed(auth.uid(),p_old.company_id,receipt.snapshot) THEN RETURN false;END IF;
 IF p_old.status<>'pending' THEN RETURN false;END IF;
 IF receipt.state='invalid' AND p_new.status='expired' AND p_new.resolved_by IS NOT DISTINCT FROM p_old.resolved_by AND p_new.resolved_at IS NOT DISTINCT FROM p_old.resolved_at THEN RETURN true;END IF;
 RETURN receipt.state IN('approved','rejected') AND receipt.approver_id=auth.uid() AND receipt.approval_session_id=private.operations_approval_session()
 AND p_new.resolved_by=auth.uid() AND p_new.resolved_at IS NOT NULL AND p_new.status=CASE receipt.state WHEN 'approved' THEN 'confirmed' ELSE 'rejected' END;
END $$;
REVOKE ALL ON FUNCTION private.operations_proposal_transition_allowed(public.ai_action_proposals,public.ai_action_proposals) FROM PUBLIC,anon,authenticated;
DO $patch$
DECLARE definition text;marker text:=E'BEGIN\n  IF public.ai_is_service_role()';replacement text;
BEGIN
 definition:=pg_get_functiondef('public.guard_ai_action_proposal_user_update()'::regprocedure);
 IF strpos(definition,'private.operations_proposal_transition_allowed(OLD,NEW)')>0 THEN RETURN;END IF;
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Native Silvio proposal guard changed: review adapter placement' USING ERRCODE='55000';END IF;
 replacement:=E'BEGIN\n  IF NEW.action_type=''operations_automation_step'' AND private.operations_proposal_transition_allowed(OLD,NEW) THEN RETURN NEW;END IF;\n  IF public.ai_is_service_role()';
 EXECUTE replace(definition,marker,replacement);
END $patch$;
