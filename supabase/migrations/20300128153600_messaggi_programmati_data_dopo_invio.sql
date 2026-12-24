-- Messaggi programmati: dopo il primo invio la data deve poter avanzare (24/12/2026)
--
-- A fine giro il runner (service role, nessun utente dietro) scrive su automation_flows la data del
-- prossimo invio e quella dell'ultimo. Nelle aziende con regole commerciali, o con un calendario che
-- ha le impostazioni di prenotazione, private.commercial_flow_editor_guard la prendeva per una
-- modifica dell'automazione e la rifiutava: 42501 «Verified automation editor required». Il primo
-- messaggio partiva, la data restava ferma e i successivi non partivano più, senza un avviso.
--
-- Qui il guardiano lascia passare una cosa sola: un UPDATE del server, senza un utente delegato, che
-- cambia soltanto next_run_at e last_run_at. Orario, testo, destinatari, canali, stato e tutto il
-- resto chiedono ancora un utente verificato, e chi ha un nome passa dai suoi permessi come prima.
-- Chi risulta autore dell'automazione (commercial_actor_id) non cambia.
--
-- Va applicata prima di 20300128153700, che scrive le stesse date anche quando salta un'occorrenza
-- arretrata. Da sola è innocua. Per tornare indietro: supabase/rollback/, stesso nome.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION private.messaggio_cambia_solo_date(p_prima jsonb, p_dopo jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT coalesce(
    jsonb_typeof(p_prima->'bulk_trigger_config') = 'object'
    AND jsonb_typeof(p_dopo->'bulk_trigger_config') = 'object'
    AND (p_prima - 'updated_at') #- '{bulk_trigger_config,next_run_at}' #- '{bulk_trigger_config,last_run_at}'
      = (p_dopo - 'updated_at') #- '{bulk_trigger_config,next_run_at}' #- '{bulk_trigger_config,last_run_at}',
    false)
$$;
REVOKE ALL ON FUNCTION private.messaggio_cambia_solo_date(jsonb, jsonb) FROM PUBLIC, anon, authenticated;

-- Uguale a 20290801124100 più la prima riga dopo «IF actor IS NULL THEN».
CREATE OR REPLACE FUNCTION private.commercial_flow_editor_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;old_doc jsonb;company uuid;actor uuid;fid uuid;targets jsonb;rid uuid;kind text;semantic boolean;
BEGIN
 company:=private.commercial_uuid(d->>'company_id');fid:=CASE WHEN TG_TABLE_NAME='automation_flows' THEN private.commercial_uuid(d->>'id') ELSE private.commercial_uuid(d->>'flow_id') END;
 IF TG_OP='UPDATE' THEN old_doc:=to_jsonb(OLD);END IF;
 IF TG_OP='UPDATE' AND(d->'id' IS DISTINCT FROM old_doc->'id' OR d->'company_id' IS DISTINCT FROM old_doc->'company_id' OR(TG_TABLE_NAME IN('automation_nodes','automation_connections') AND d->'flow_id' IS DISTINCT FROM old_doc->'flow_id')) THEN RAISE EXCEPTION 'Immutable workflow identity and parent' USING ERRCODE='42501';END IF;
 IF TG_OP='DELETE' AND TG_TABLE_NAME IN('automation_nodes','automation_connections') AND pg_trigger_depth()>1 AND NOT EXISTS(SELECT 1 FROM public.automation_flows f WHERE f.id=fid AND f.company_id=company) THEN RETURN OLD;END IF;
 IF TG_TABLE_NAME='automation_connections' AND TG_OP<>'DELETE' AND (NOT EXISTS(SELECT 1 FROM public.automation_nodes n WHERE n.id=private.commercial_uuid(d->>'from_node_id') AND n.flow_id=fid AND n.company_id=company) OR NOT EXISTS(SELECT 1 FROM public.automation_nodes n WHERE n.id=private.commercial_uuid(d->>'to_node_id') AND n.flow_id=fid AND n.company_id=company)) THEN RAISE EXCEPTION 'Connection nodes must belong to their actual flow';END IF;
 semantic:=TG_OP IN('INSERT','DELETE') OR CASE WHEN TG_TABLE_NAME='automation_flows' THEN (d-ARRAY['updated_at','updated_by','created_at','created_by','name','description','note','note_color','folder_id']) IS DISTINCT FROM (old_doc-ARRAY['updated_at','updated_by','created_at','created_by','name','description','note','note_color','folder_id']) ELSE d->'config_json' IS DISTINCT FROM old_doc->'config_json' OR d->'from_node_id' IS DISTINCT FROM old_doc->'from_node_id' OR d->'to_node_id' IS DISTINCT FROM old_doc->'to_node_id' OR d->'node_type' IS DISTINCT FROM old_doc->'node_type' OR d->'label' IS DISTINCT FROM old_doc->'label' END;
 IF TG_OP='UPDATE' AND TG_TABLE_NAME='automation_flows' AND d->'created_by' IS DISTINCT FROM old_doc->'created_by' AND NOT private.commercial_system_writer() THEN RAISE EXCEPTION 'Immutable flow creator';END IF;
 IF NOT semantic THEN RETURN NEW;END IF;
 actor:=private.commercial_verified_config_actor();
 IF actor IS NULL THEN
  IF TG_OP='UPDATE' AND TG_TABLE_NAME='automation_flows' AND private.commercial_system_writer() AND private.messaggio_cambia_solo_date(old_doc,d) THEN RETURN NEW;END IF;
  IF current_setting('role',true)='service_role' AND(EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=company) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=company AND c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb)) THEN RAISE EXCEPTION 'Verified automation editor required' USING ERRCODE='42501';END IF;
  IF EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=company) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=company AND c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb) THEN
   IF TG_TABLE_NAME='automation_flows' AND TG_OP<>'DELETE' THEN NEW:=jsonb_populate_record(NEW,jsonb_build_object('commercial_actor_id',NULL));
   ELSIF TG_TABLE_NAME<>'automation_flows' THEN UPDATE public.automation_flows SET commercial_actor_id=NULL WHERE id=fid AND company_id=company;END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD;ELSE RETURN NEW;END IF;
 END IF;
 IF NOT private.commercial_member(actor,company) THEN RAISE EXCEPTION 'Automation editor unavailable' USING ERRCODE='42501';END IF;
 -- Unconfigured companies retain their existing operational rules. Configured
 -- companies additionally need the explicit resource automation action.
 IF EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=company) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=company AND c.booking_settings IS NOT NULL AND c.booking_settings<>'null'::jsonb) THEN
  IF TG_TABLE_NAME='automation_flows' AND TG_OP='INSERT' THEN
   IF NOT private.commercial_admin(actor,company) AND NOT private.commercial_module_allowed(actor,company,'automation','manage_automations') THEN RAISE EXCEPTION 'Automation editor denied' USING ERRCODE='42501';END IF;
  ELSIF NOT coalesce((private.commercial_decision(actor,company,'automation',fid,'manage_automations')->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Automation editor denied' USING ERRCODE='42501';END IF;
  targets:=private.commercial_flow_targets(company,fid);
  IF targets->>'overflow'='true' THEN RAISE EXCEPTION 'Automation graph requires administrative review';END IF;
  FOREACH kind IN ARRAY ARRAY['pipeline','calendar'] LOOP
   FOR rid IN SELECT private.commercial_optional_uuid(value#>>'{}') FROM jsonb_array_elements(targets->(kind||'_ids')) LOOP
    IF NOT coalesce((private.commercial_decision(actor,company,kind,rid,'manage_automations')->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Automation target denied' USING ERRCODE='42501';END IF;
   END LOOP;
  END LOOP;
  IF NOT private.commercial_config_targets_allowed(actor,company,d) OR(TG_OP IN('UPDATE','DELETE') AND NOT private.commercial_config_targets_allowed(actor,company,coalesce(old_doc,to_jsonb(OLD)))) THEN RAISE EXCEPTION 'Automation target denied' USING ERRCODE='42501';END IF;
 END IF;
 IF TG_TABLE_NAME='automation_flows' THEN
  IF TG_OP='DELETE' THEN RETURN OLD;END IF;
  NEW:=jsonb_populate_record(NEW,jsonb_build_object('commercial_actor_id',actor,'updated_by',actor));RETURN NEW;
 END IF;
 -- The parent update is itself guarded; all changes remain one transaction.
 UPDATE public.automation_flows SET commercial_actor_id=actor,updated_by=actor WHERE id=fid AND company_id=company;
 IF TG_OP='DELETE' THEN RETURN OLD;ELSE RETURN NEW;END IF;
END $$;
REVOKE ALL ON FUNCTION private.commercial_flow_editor_guard() FROM PUBLIC, anon, authenticated;
