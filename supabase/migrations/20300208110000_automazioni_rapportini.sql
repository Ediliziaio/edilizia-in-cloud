-- Una commessa può avere più rapportini contemporanei. Le vecchie iscrizioni
-- senza identificativo conservano prudenzialmente il blocco per commessa.
alter table public.automation_enrollments add column if not exists report_id uuid;
create index if not exists automation_report_enrollment on public.automation_enrollments
(company_id,flow_id,entity_id,report_id) where report_id is not null;
create or replace function public.guard_automation_enrollment() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare allowed boolean; current_version integer;
begin
  select coalesce((to_jsonb(f)->>'allow_reentry')::boolean,false) or coalesce((f.config_json #>> '{settings,enable_reenrollment}')::boolean, false)
    , f.version into allowed, current_version from public.automation_flows f where f.id = new.flow_id and f.company_id = new.company_id for update;
  if not found then raise exception 'Automazione non trovata per questa azienda'; end if;
  if new.flow_version <> current_version then raise exception 'Versione cambiata: ripetere l’iscrizione' using errcode = 'PT409'; end if;
  allowed := allowed or exists (select 1 from public.automation_nodes where flow_id=new.flow_id and node_type='trigger' and config_json->>'allow_re_enrollment'='true');
  if exists (select 1 from public.automation_enrollments e where e.flow_id = new.flow_id
      and e.company_id = new.company_id
      and (new.report_id is null or e.report_id is null or e.report_id = new.report_id)
      and e.entity_id = new.entity_id and e.entity_type = new.entity_type
      and (e.status in ('active','waiting','paused') or (not allowed and e.status = 'completed'))) then
    raise exception 'Entità già iscritta' using errcode = '23505';
  end if;
  return new;
end $$;
revoke all on function public.guard_automation_enrollment() from public, anon, authenticated;
drop trigger if exists guard_automation_enrollment on public.automation_enrollments;
create trigger guard_automation_enrollment before insert on public.automation_enrollments
  for each row execute function public.guard_automation_enrollment();

CREATE OR REPLACE FUNCTION public.commercial_automation_trigger_enroll(p_company uuid,p_event uuid,p_token uuid,p_flow uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE event public.automation_trigger_events;flow public.automation_flows;node public.automation_nodes;
 report_key uuid; receipt jsonb;authz jsonb;scope jsonb;payload jsonb;enrollment uuid;edge record;has_edges boolean:=false;reentry boolean;result jsonb;
BEGIN
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=p_company FOR SHARE;
 SELECT * INTO event FROM public.automation_trigger_events WHERE id=p_event AND company_id=p_company FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM private.commercial_trigger_leases WHERE event_id=p_event AND company_id=p_company AND token=p_token AND lease_until>clock_timestamp()) THEN RAISE EXCEPTION 'Stale trigger lease' USING ERRCODE='42501';END IF;
 SELECT outcome INTO receipt FROM private.commercial_trigger_flow_receipts WHERE event_id=p_event AND flow_id=p_flow AND company_id=p_company;
 IF FOUND THEN RETURN receipt||jsonb_build_object('enrolled',false,'duplicate',true);END IF;
 SELECT * INTO flow FROM public.automation_flows WHERE id=p_flow AND company_id=p_company FOR UPDATE;
 IF NOT FOUND OR flow.status<>'published' OR flow.deleted_at IS NOT NULL OR flow.version IS DISTINCT FROM (p_input->>'flow_version')::integer OR coalesce(nullif(flow.config_json,'null'),'{}') IS DISTINCT FROM coalesce(nullif(p_input->'flow_config','null'),'{}') THEN RAISE EXCEPTION 'Trigger flow changed' USING ERRCODE='42501';END IF;
 SELECT * INTO node FROM public.automation_nodes WHERE id=(p_input->>'trigger_node')::uuid AND company_id=p_company AND flow_id=p_flow AND node_type='trigger' FOR SHARE;
 IF NOT FOUND OR coalesce(nullif(node.config_json,'null'),'{}') IS DISTINCT FROM coalesce(nullif(p_input->'trigger_config','null'),'{}') THEN RAISE EXCEPTION 'Trigger node changed' USING ERRCODE='42501';END IF;
 authz:=public.commercial_event_scope(p_company,coalesce(event.entity_type,'contact'),event.entity_id,event.payload,p_event);scope:=coalesce(authz->'scope','null');
 IF authz->>'valid' IS DISTINCT FROM 'true' OR scope IS DISTINCT FROM coalesce(p_input->'scope','null') OR NOT coalesce(public.commercial_automation_candidates(p_company,ARRAY[p_flow],scope) @> jsonb_build_array(p_flow),false) THEN RAISE EXCEPTION 'Trigger source revoked' USING ERRCODE='42501';END IF;
 payload:=public.commercial_automation_payload(p_company,p_flow,scope,p_input->'payload');
 IF payload IS DISTINCT FROM p_input->'payload' THEN RAISE EXCEPTION 'Trigger payload authorization changed' USING ERRCODE='42501';END IF;
 reentry:=coalesce(to_jsonb(flow)->'allow_reentry'='true'::jsonb,false) OR coalesce(flow.config_json->'settings'->'enable_reenrollment'='true'::jsonb,false) OR coalesce(node.config_json->'allow_re_enrollment'='true'::jsonb,false);
 -- La commessa resta il contesto autorizzato. La chiave viene solo dall'evento persistito.
 IF event.entity_type='order' AND event.trigger_event IN ('report_submitted','report_approved','report_rejected','report_corrected') THEN
   SELECT r.id INTO report_key FROM public.campo_rapportini r
   WHERE r.company_id=p_company AND r.order_id::text=event.entity_id::text
     AND r.id=(event.payload->>'rapportino_id')::uuid;
   IF report_key IS NULL OR payload->>'rapportino_id' IS DISTINCT FROM event.payload->>'rapportino_id' THEN
     RAISE EXCEPTION 'Rapportino non riconducibile alla commessa';
   END IF;
   IF node.config_json->>'per_commessa'='true' THEN report_key:=NULL; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.automation_enrollments e WHERE
   (report_key IS NULL OR e.report_id IS NULL OR e.report_id=report_key) AND e.entity_type=coalesce(event.entity_type,'contact') AND e.company_id=p_company AND e.flow_id=p_flow AND e.entity_id=event.entity_id AND (e.status IN('active','waiting','paused') OR NOT reentry AND e.status='completed')) THEN
  result:=jsonb_build_object('enrolled',false,'blocked',true);
 ELSE
  INSERT INTO public.automation_enrollments(report_id,company_id,flow_id,entity_id,entity_type,flow_version,status,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id)
  VALUES(report_key,p_company,p_flow,event.entity_id,coalesce(event.entity_type,'contact'),flow.version,'active',(scope->>'pipeline_id')::uuid,(scope->>'calendar_id')::uuid,(scope->>'opportunity_id')::uuid) RETURNING id INTO enrollment;
  FOR edge IN SELECT c.to_node_id,c.label FROM public.automation_connections c JOIN public.automation_nodes target ON target.id=c.to_node_id AND target.flow_id=p_flow AND target.company_id=p_company
   WHERE c.company_id=p_company AND c.flow_id=p_flow AND c.from_node_id=node.id LOOP
   has_edges:=true;
   INSERT INTO public.automation_queue(company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,execute_at,context_json,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id)
   VALUES(p_company,p_flow,enrollment,edge.to_node_id,event.entity_id,coalesce(event.entity_type,'contact'),'pending',clock_timestamp(),jsonb_build_object('source_event_id',p_event,'_commercial_scope',scope,'payload',payload||jsonb_build_object('_commercial_scope',scope,'id',coalesce(payload->'id',to_jsonb(event.entity_id))),'branch',edge.label),(scope->>'pipeline_id')::uuid,(scope->>'calendar_id')::uuid,(scope->>'opportunity_id')::uuid);
  END LOOP;
  -- A dangling edge is corruption, not a leaf: never commit an enrollment
  -- after silently dropping its first executable node.
  IF (SELECT count(*) FROM public.automation_connections WHERE company_id=p_company AND flow_id=p_flow AND from_node_id=node.id)<>(SELECT count(*) FROM public.automation_connections c JOIN public.automation_nodes target ON target.id=c.to_node_id AND target.flow_id=p_flow AND target.company_id=p_company WHERE c.company_id=p_company AND c.flow_id=p_flow AND c.from_node_id=node.id) THEN RAISE EXCEPTION 'Trigger entry node unavailable';END IF;
  INSERT INTO public.flow_execution_runs(company_id,flow_id,enrollment_id,trigger_type,trigger_data,status,ended_at,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id)
  VALUES(p_company,p_flow,enrollment,event.trigger_event,jsonb_build_object('entity_id',event.entity_id,'entity_type',event.entity_type,'payload',payload),CASE WHEN has_edges THEN 'running' ELSE 'completed' END,CASE WHEN has_edges THEN NULL ELSE clock_timestamp() END,(scope->>'pipeline_id')::uuid,(scope->>'calendar_id')::uuid,(scope->>'opportunity_id')::uuid);
  IF to_regclass('public.automation_execution_log') IS NOT NULL THEN
   EXECUTE 'INSERT INTO public.automation_execution_log(company_id,flow_id,enrollment_id,node_id,node_type,status,input_json,output_json,commercial_pipeline_id,commercial_calendar_id,commercial_opportunity_id) VALUES($1,$2,$3,$4,''trigger'',''success'',$5,''{"enrolled":true}'',$6,$7,$8)'
   USING p_company,p_flow,enrollment,node.id,jsonb_build_object('trigger_event',event.trigger_event,'entity_id',event.entity_id,'payload',payload),(scope->>'pipeline_id')::uuid,(scope->>'calendar_id')::uuid,(scope->>'opportunity_id')::uuid;
  END IF;
  IF NOT has_edges THEN UPDATE public.automation_enrollments SET status='completed',updated_at=clock_timestamp() WHERE id=enrollment AND company_id=p_company;END IF;
  result:=jsonb_build_object('enrolled',true,'enrollment_id',enrollment);
 END IF;
 INSERT INTO private.commercial_trigger_flow_receipts(event_id,flow_id,company_id,outcome) VALUES(p_event,p_flow,p_company,result);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.commercial_automation_trigger_enroll(uuid,uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commercial_automation_trigger_enroll(uuid,uuid,uuid,uuid,jsonb) TO service_role;
