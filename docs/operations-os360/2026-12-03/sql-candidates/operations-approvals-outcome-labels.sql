-- LOCAL CANDIDATE. Keep historical outcomes identifiable only while the same
-- current action definition and current source ACL are still available.
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='60s';
DO $patch$
DECLARE definition text;marker text:=E' RETURN jsonb_build_object(''proposal_id'',p_receipt.proposal_id,''hash'',p_receipt.snapshot_hash,''state'',state,''expires_at'',p_receipt.expires_at,\n  ''summary'',''Azione Operations OS'',''effective_action'',NULL';replacement text;
BEGIN
 definition:=pg_get_functiondef('private.operations_approval_current_preview(private.operations_approval_receipts)'::regprocedure);
 IF strpos(definition,'Current definition outcome label')>0 THEN RETURN;END IF;
 IF strpos(definition,marker)=0 THEN RAISE EXCEPTION 'Outcome preview changed: review minimized label placement' USING ERRCODE='55000';END IF;
 replacement:=$body$ -- Current definition outcome label; never return archived body, phone, or assignee.
 effective:=NULL;
 BEGIN
  SELECT private.operations_approval_effective_action(n.config_json) INTO effective FROM public.automation_nodes n
  WHERE n.id=private.commercial_uuid(p_receipt.snapshot->>'node_id') AND n.company_id=q.company_id AND n.flow_id=q.flow_id
  AND n.config_json=p_receipt.snapshot->'node_config';
 EXCEPTION WHEN OTHERS THEN effective:=NULL;END;
 RETURN jsonb_build_object('proposal_id',p_receipt.proposal_id,'hash',p_receipt.snapshot_hash,'state',state,'expires_at',p_receipt.expires_at,
  'summary',CASE effective->>'type' WHEN 'create_task' THEN 'Attività · '||(effective->>'title') WHEN 'send_whatsapp' THEN 'Messaggio WhatsApp Meta' ELSE 'Azione modificata o non più disponibile' END,'action_kind',effective->>'type','effective_action',NULL$body$;
 EXECUTE replace(definition,marker,replacement);
END $patch$;
