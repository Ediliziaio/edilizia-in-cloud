-- ONLY the isolated full-replay local DB. No provider/cron/edge invocation.
-- Idempotent synthetic preview; never resets a decided receipt.
BEGIN;
SET LOCAL statement_timeout='30s';
DO $$DECLARE actor uuid:='d2000000-0000-4000-a000-000000000010';company uuid:='d2000000-0000-4000-a000-000000000002';sid uuid;BEGIN
 SELECT id INTO sid FROM auth.sessions WHERE user_id=actor AND(not_after IS NULL OR not_after>now()) ORDER BY created_at DESC LIMIT 1;
 IF sid IS NULL THEN RAISE EXCEPTION 'Login locale Demo Azienda 2 richiesto prima del seed';END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated','session_id',sid)::text,true);
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);PERFORM set_config('request.jwt.claim.role','authenticated',true);
 PERFORM set_config('request.headers',jsonb_build_object('x-azienda-scheda',company)::text,true);
END$$;
SET LOCAL ROLE authenticated;
INSERT INTO public.marketing_contacts(id,company_id,first_name,last_name,phone,assigned_to)VALUES('d2000000-0000-4000-b000-000000007108','d2000000-0000-4000-a000-000000000002','Collaudo','Conferme','393330000000','d2000000-0000-4000-a000-000000000010')ON CONFLICT(id)DO NOTHING;
INSERT INTO public.automation_flows(id,company_id,name,description,created_by,status,version,allow_reentry,config_json)VALUES('d2000000-0000-4000-b000-000000007101','d2000000-0000-4000-a000-000000000002','OS 360 · Conferma attività','Prova locale sintetica. Nessun messaggio WhatsApp viene inviato.','d2000000-0000-4000-a000-000000000010','published',1,false,'{"operations_policy":{"schema_version":1,"channel":"whatsapp_meta","mode":"approval","allowed_actions":["crea_task"],"approval_ttl_minutes":1440},"commercial_scope":{"include_public":true,"pipeline_ids":[],"calendar_ids":[]}}')ON CONFLICT(id)DO NOTHING;
INSERT INTO public.automation_nodes(id,company_id,flow_id,node_type,position_x,position_y,label,config_json)VALUES
('d2000000-0000-4000-b000-000000007102','d2000000-0000-4000-a000-000000000002','d2000000-0000-4000-b000-000000007101','trigger',0,100,'Avvio esplicito','{"item_id":"manuale","trigger_event":"manual_run"}'),
('d2000000-0000-4000-b000-000000007103','d2000000-0000-4000-a000-000000000002','d2000000-0000-4000-b000-000000007101','action',400,100,'Crea attività dopo approvazione','{"item_id":"crea_task","titolo":"Verificare richiesta cliente · prova conferme OS","descrizione":"Azione sintetica locale: controllare i dettagli prima di assegnare il lavoro.","priorita":"media","assegnato_a":"d2000000-0000-4000-a000-000000000010","scadenza_giorni":1}')ON CONFLICT(id)DO NOTHING;
INSERT INTO public.automation_connections(company_id,flow_id,from_node_id,to_node_id)SELECT 'd2000000-0000-4000-a000-000000000002','d2000000-0000-4000-b000-000000007101','d2000000-0000-4000-b000-000000007102','d2000000-0000-4000-b000-000000007103'WHERE NOT EXISTS(SELECT 1 FROM public.automation_connections WHERE flow_id='d2000000-0000-4000-b000-000000007101');
RESET ROLE;
SELECT set_config('request.jwt.claim.role','service_role',true);
SET LOCAL ROLE service_role;
INSERT INTO public.automation_enrollments(id,company_id,flow_id,entity_id,entity_type,flow_version,status)VALUES('d2000000-0000-4000-b000-000000007111','d2000000-0000-4000-a000-000000000002','d2000000-0000-4000-b000-000000007101','d2000000-0000-4000-b000-000000007108','contact',1,'active')ON CONFLICT(id)DO NOTHING;
INSERT INTO public.automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)VALUES('d2000000-0000-4000-b000-000000007112','d2000000-0000-4000-a000-000000000002','d2000000-0000-4000-b000-000000007101','d2000000-0000-4000-b000-000000007111','d2000000-0000-4000-b000-000000007103','d2000000-0000-4000-b000-000000007108','contact','pending','{"payload":{}}')ON CONFLICT(id)DO NOTHING;
SELECT public.operations_approval_prepare('d2000000-0000-4000-a000-000000000002','d2000000-0000-4000-b000-000000007112');
COMMIT;
