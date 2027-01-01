-- Automazioni: l'elenco delle tabelle commerciali si legge in un colpo solo
-- ─────────────────────────────────────────────────────────────────────────
-- commercial_automation_database_mode gira a ogni passo di un'automazione (34.000 volte in dieci giorni, 143 ms l'una,
-- 4.839 s in tutto: la quinta voce di consumo del database). Il tempo era tutto nell'elenco delle tabelle: per ognuna
-- delle 1.692 tabelle chiamava commercial_database_table, che rileggeva information_schema.columns. Ora una lettura
-- sola di pg_catalog. Misurato il 01/01/2027: 132 → 20 ms, stesse 269 tabelle.
--
-- I due elenchi (tabelle sempre commerciali, colonne che rendono tale una tabella) stanno in due funzioni, usate sia dal
-- giudizio sulla singola tabella sia dall'elenco: non possono divergere. Permessi, rifiuti 42501 e forma della risposta
-- restano quelli di 20290801124100.
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create or replace function private.commercial_database_names() returns text[]
language sql immutable set search_path to '' as $f$
 SELECT ARRAY['marketing_contacts','marketing_opportunities','marketing_pipelines','marketing_pipeline_stages','marketing_calendars','appointments','quotes','orders','invoices','surveys','marketing_documents','tasks','marketing_contact_notes','marketing_opportunity_notes','marketing_contact_activities','marketing_opportunity_stage_history','marketing_contact_field_values','marketing_opportunity_field_values','entity_custom_field_values','contact_messages','email_inbox','email_outbox','email_logs','email_delivery_log','sms_logs','sms_messages','whatsapp_messages','company_openwa_jobs','company_openwa_messages','notifications','lifecycle_notifications','automation_flows','automation_nodes','automation_connections','automation_queue','automation_enrollments','automation_execution_log','flow_execution_runs']::text[]
$f$;
create or replace function private.commercial_database_columns() returns text[]
language sql immutable set search_path to '' as $f$
 SELECT ARRAY['quote_id','order_id','invoice_id','task_id','survey_id','document_id','quote_section_id','survey_section_id']::text[]
$f$;
revoke all on function private.commercial_database_names() from public, anon, authenticated;
revoke all on function private.commercial_database_columns() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.commercial_database_table(p_table text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT p_table=ANY(private.commercial_database_names()) OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid WHERE c.relnamespace='public'::regnamespace AND c.relname=p_table AND c.relkind IN('r','p','v','f') AND a.attnum>0 AND NOT a.attisdropped AND a.attname=ANY(private.commercial_database_columns()))
$function$;

CREATE OR REPLACE FUNCTION public.commercial_automation_database_mode(p_company_id uuid, p_queue_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE g jsonb;restricted boolean;tables jsonb;actor uuid;names text[]:=private.commercial_database_names();cols text[]:=private.commercial_database_columns();
BEGIN
 g:=public.commercial_automation_queue_guard(p_company_id,p_queue_id);IF g->>'allowed'<>'true' THEN RAISE EXCEPTION 'Commercial execution denied' USING ERRCODE='42501';END IF;
 SELECT private.commercial_flow_actor(f.company_id,f.id) INTO actor FROM public.automation_flows f JOIN public.automation_queue q ON q.flow_id=f.id AND q.company_id=f.company_id WHERE q.id=p_queue_id AND q.company_id=p_company_id;IF NOT private.commercial_member(actor,p_company_id) THEN RAISE EXCEPTION 'Automation author unavailable' USING ERRCODE='42501';END IF;
 SELECT EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company_id) OR EXISTS(SELECT 1 FROM public.marketing_calendars WHERE company_id=p_company_id AND booking_settings IS NOT NULL AND booking_settings<>'null'::jsonb) INTO restricted;
 SELECT coalesce(jsonb_agg(c.relname),'[]') INTO tables FROM pg_catalog.pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN('r','p') AND (c.relname=ANY(names) OR EXISTS(SELECT 1 FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped AND a.attname=ANY(cols)));
 RETURN jsonb_build_object('restricted',restricted,'tables',tables,'flow_id',(SELECT flow_id FROM public.automation_queue WHERE id=p_queue_id AND company_id=p_company_id),'scope',g->'scope');
END $function$;
