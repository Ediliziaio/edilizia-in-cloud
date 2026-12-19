-- Local synthetic fixture only. No writes or grants; caller runs inside rollback.
DO $$
DECLARE company uuid:='d2000000-0000-4000-a000-000000000002';flow uuid:='d2000000-0000-4000-b000-000000007101';actor uuid:='d2000000-0000-4000-a000-000000000010';snapshot jsonb;changed jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.automation_flows WHERE id=flow AND company_id=company) THEN RAISE EXCEPTION 'Synthetic approval flow not available';END IF;
 snapshot:=jsonb_build_object('flow_id',flow,'actor_id',actor,'policy',jsonb_build_object('mode','approval','approver_ids',jsonb_build_array(actor)), 'fence',jsonb_build_object('scope','{}'::jsonb));
 IF NOT private.operations_approver_allowed(actor,company,snapshot) THEN RAISE EXCEPTION 'Baseline whitelist approval denied';END IF;
 changed:=jsonb_set(snapshot,'{policy,approver_ids}',jsonb_build_array(upper(actor::text)));
 IF NOT private.operations_approver_allowed(actor,company,changed) THEN RAISE EXCEPTION 'Canonical UUID uppercase denied';END IF;
 changed:=jsonb_set(snapshot,'{policy,approver_ids}',jsonb_build_array(actor,upper(actor::text)));
 IF private.operations_approver_allowed(actor,company,changed) THEN RAISE EXCEPTION 'Duplicate UUID whitelist allowed';END IF;
 changed:=jsonb_set(snapshot,'{policy,approver_ids}','[]');
 IF NOT private.operations_approver_allowed(actor,company,changed) THEN RAISE EXCEPTION 'Empty whitelist must preserve authorized-admin behavior';END IF;
 changed:=jsonb_set(snapshot,'{policy,separate_approver}','true');
 IF private.operations_approver_allowed(actor,company,changed) THEN RAISE EXCEPTION 'Separate approver restriction bypassed';END IF;
 changed:=jsonb_set(snapshot,'{policy,approver_ids}',jsonb_build_array('not-a-uuid'));
 IF private.operations_approver_allowed(actor,company,changed) THEN RAISE EXCEPTION 'Malformed UUID whitelist allowed';END IF;
 changed:=jsonb_set(snapshot,'{policy,approver_ids}','null');
 IF private.operations_approver_allowed(actor,company,changed) THEN RAISE EXCEPTION 'Null whitelist allowed';END IF;
 RAISE NOTICE 'PASS seven whitelist checks';
END $$;
