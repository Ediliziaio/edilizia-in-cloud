-- Copia delle funzioni di produzione del 29/12/2026 (solo per aree_riservate_amministratore_veloce.test.ts).
set check_function_bodies=off;
CREATE OR REPLACE FUNCTION private.commercial_actor_row_allowed(p_actor uuid, p_company uuid, p_row jsonb, p_action text DEFAULT 'view'::text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE pip uuid;cal uuid;opp uuid;app uuid;parent jsonb;cid uuid;s jsonb;
BEGIN
 IF NOT private.commercial_member(p_actor,p_company) THEN RETURN false;END IF;
 IF p_row->>'commercial_unresolved'='true' THEN RETURN private.commercial_admin(p_actor,p_company);END IF;
 s:=coalesce(p_row->'metadata'->'_commercial_scope',p_row->'payload'->'_commercial_scope',p_row->'context_json'->'_commercial_scope','{}');
 pip:=coalesce(private.commercial_uuid(p_row->>'commercial_pipeline_id'),private.commercial_uuid(s->>'pipeline_id'));
 cal:=coalesce(private.commercial_uuid(p_row->>'commercial_calendar_id'),private.commercial_uuid(p_row->>'calendar_id'),private.commercial_uuid(s->>'calendar_id'));
 opp:=coalesce(private.commercial_uuid(p_row->>'commercial_opportunity_id'),private.commercial_uuid(p_row->>'opportunity_id'),private.commercial_uuid(s->>'opportunity_id'));
 app:=coalesce(private.commercial_uuid(p_row->>'appointment_id'),private.commercial_uuid(p_row->'metadata'->>'appointment_id'));
 IF p_row->>'entity_type' IN('opportunity','marketing_opportunity') THEN opp:=coalesce(opp,private.commercial_uuid(p_row->>'entity_id'));END IF;
 IF p_row?'pipeline_id' AND EXISTS(SELECT 1 FROM public.marketing_opportunities o WHERE o.id=private.commercial_uuid(p_row->>'id') AND o.company_id=p_company) THEN opp:=private.commercial_uuid(p_row->>'id');pip:=private.commercial_uuid(p_row->>'pipeline_id');END IF;
 IF p_row->>'entity_type'='appointment' THEN app:=coalesce(app,private.commercial_uuid(p_row->>'entity_id'));END IF;
 IF app IS NOT NULL THEN parent:=private.commercial_record_scope(p_company,'appointment',app);IF parent->>'valid'<>'true' THEN RETURN false;END IF;pip:=coalesce(pip,private.commercial_uuid(parent->'scope'->>'pipeline_id'));cal:=coalesce(cal,private.commercial_uuid(parent->'scope'->>'calendar_id'));opp:=coalesce(opp,private.commercial_uuid(parent->'scope'->>'opportunity_id'));END IF;
 IF opp IS NOT NULL THEN parent:=private.commercial_record_scope(p_company,'opportunity',opp);IF parent->>'valid'<>'true' THEN RETURN false;END IF;pip:=coalesce(pip,private.commercial_uuid(parent->'scope'->>'pipeline_id'));END IF;
 cid:=coalesce(private.commercial_uuid(p_row->>'contact_id'),private.commercial_uuid(p_row->>'matched_contact_id'));
 IF cid IS NOT NULL THEN parent:=private.commercial_record_scope(p_company,'contact',cid);IF parent->>'valid'<>'true' THEN RETURN false;END IF;pip:=coalesce(pip,private.commercial_uuid(parent->'scope'->>'pipeline_id'));cal:=coalesce(cal,private.commercial_uuid(parent->'scope'->>'calendar_id'));END IF;
 RETURN private.commercial_actor_scope_allowed(p_actor,p_company,pip,cal,opp,p_action);
END $function$
;

CREATE OR REPLACE FUNCTION private.commercial_actor_scope_allowed(p_actor_id uuid, p_company_id uuid, p_pipeline_id uuid, p_calendar_id uuid, p_opportunity_id uuid, p_action text DEFAULT 'view'::text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF p_company_id IS NOT NULL AND NOT private.commercial_member(p_actor_id,p_company_id) THEN RETURN false;END IF;
 -- Una riga appena inserita nello stesso comando non è ancora nello snapshot di questa
 -- funzione STABLE: non la si tratta come «inesistente, quindi vietata», altrimenti ogni
 -- INSERT ... RETURNING viene rifiutato. Si vieta solo l'id che esiste ed è di un'altra azienda.
 IF p_opportunity_id IS NOT NULL
    AND EXISTS(SELECT 1 FROM public.marketing_opportunities WHERE id=p_opportunity_id)
    AND NOT EXISTS(SELECT 1 FROM public.marketing_opportunities WHERE id=p_opportunity_id AND company_id=p_company_id)
 THEN RETURN false;END IF;
 IF p_pipeline_id IS NOT NULL AND NOT private.commercial_resource_exists(p_company_id,'pipeline',p_pipeline_id) THEN RETURN false;END IF;
 IF p_calendar_id IS NOT NULL AND NOT private.commercial_resource_exists(p_company_id,'calendar',p_calendar_id) THEN RETURN false;END IF;
 IF p_opportunity_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.commercial_resource_policies p JOIN public.marketing_opportunities o ON o.pipeline_id=p.resource_id AND o.company_id=p.company_id WHERE o.id=p_opportunity_id AND p.resource_type='pipeline') AND NOT private.commercial_opportunity_visible(p_actor_id,p_company_id,p_opportunity_id) THEN RETURN false;END IF;
 IF p_pipeline_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company_id AND resource_type='pipeline' AND resource_id=p_pipeline_id) AND NOT coalesce((private.commercial_decision(p_actor_id,p_company_id,'pipeline',p_pipeline_id,CASE WHEN p_action='view' THEN 'view_opportunities' ELSE p_action END)->>'allowed')::boolean,false) THEN RETURN false;END IF;
 IF p_calendar_id IS NOT NULL AND(EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company_id AND resource_type='calendar' AND resource_id=p_calendar_id) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.id=p_calendar_id AND to_jsonb(c)->'booking_settings' IS NOT NULL AND to_jsonb(c)->'booking_settings'<>'null'::jsonb)) AND NOT coalesce((private.commercial_decision(p_actor_id,p_company_id,'calendar',p_calendar_id,p_action)->>'allowed')::boolean,false) THEN RETURN false;END IF;
 RETURN true;
END $function$
;

CREATE OR REPLACE FUNCTION public.commercial_ancestor_access(p_company_id uuid, p_row jsonb, p_action text DEFAULT 'view'::text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE comp uuid; governo boolean;
BEGIN
 -- Ramo originario integrale: conserva anche la semantica sentinel globale false.
 governo:=private.commercial_governo_attivo(p_company_id);
 IF NOT governo THEN
  comp:=coalesce(p_company_id,private.commercial_azienda_della_riga(p_row));
  IF comp IS NOT NULL THEN RETURN private.commercial_member(auth.uid(),comp) OR private.commercial_studio_esterno(comp,p_action); END IF;
 END IF;
 -- Il solo ramo nuovo: NULL + sentinel globale true, prima del full guard.
 IF p_company_id IS NULL AND governo IS TRUE THEN
  comp:=private.commercial_company_plain_chain(p_row);
  IF comp IS NOT NULL AND NOT private.commercial_governo_attivo(comp) THEN
   RETURN private.commercial_member(auth.uid(),comp) OR private.commercial_studio_esterno(comp,p_action);
  END IF;
 END IF;
 RETURN private.commercial_ancestor_allowed(auth.uid(),p_company_id,p_row,p_action)
  -- Lo studio esterno non è un membro: qui non gli si mette il veto, decidono le regole di ogni tabella.
  OR private.commercial_studio_esterno(coalesce(p_company_id,private.commercial_azienda_della_riga(p_row)),p_action);
END $function$
;

CREATE OR REPLACE FUNCTION private.commercial_ancestor_allowed(p_actor uuid, p_company uuid, p_row jsonb, p_action text, p_depth integer DEFAULT 0, p_seen text[] DEFAULT '{}'::text[])
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$DECLARE result boolean;BEGIN SELECT a.allowed INTO STRICT result FROM private.commercial_ancestor_coppia(p_actor,p_company,p_row,p_action,p_depth,p_seen) a;RETURN result;END$function$
;

CREATE OR REPLACE FUNCTION private.commercial_ancestor_coppia(p_actor uuid, p_company uuid, p_row jsonb, p_action text, p_depth integer, p_seen text[])
 RETURNS TABLE(allowed boolean, values_allowed boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare comp uuid:=coalesce(p_company,private.commercial_uuid(p_row->>'company_id'));field text;tab text;rid uuid;r jsonb;parent_comp uuid;token text;seen text[]:=p_seen;child record;check_allowed boolean:=true;check_values boolean:=true;
begin
 if p_depth>12 then allowed:=false;values_allowed:=false;return next;return;end if;
 foreach field in array array['opportunity_id','commercial_opportunity_id','appointment_id','quote_id','order_id','invoice_id','task_id','survey_id','document_id','section_id','quote_section_id','survey_section_id'] loop
  if coalesce(p_row->>field,'') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then continue;end if;rid:=(p_row->>field)::uuid;
  tab:=case field when 'opportunity_id' then 'marketing_opportunities' when 'commercial_opportunity_id' then 'marketing_opportunities' when 'appointment_id' then 'appointments' when 'quote_id' then 'quotes' when 'order_id' then 'orders' when 'invoice_id' then 'invoices' when 'task_id' then 'tasks' when 'survey_id' then 'surveys' when 'document_id' then 'marketing_documents' when 'quote_section_id' then 'quote_sections' when 'survey_section_id' then 'survey_sections' when 'section_id' then case when p_row?'quote_id' then 'quote_sections' when p_row?'survey_id' then 'survey_sections' end end;
  if tab is null or to_regclass('public.'||tab) is null then continue;end if;
  token:=tab||':'||rid::text;if token=any(seen) then continue;end if;seen:=array_append(seen,token);
  r:=private.commercial_record_by_id(tab,rid);
  if r is null then allowed:=false;values_allowed:=false;return next;return;end if;
  parent_comp:=private.commercial_uuid(r->>'company_id');
  if parent_comp is not null and comp is not null and parent_comp<>comp then allowed:=false;values_allowed:=false;return next;return;end if;comp:=coalesce(comp,parent_comp);
  select * into strict child from private.commercial_ancestor_coppia(p_actor,comp,r,p_action,p_depth+1,seen);
  if child.allowed is false then check_allowed:=false;end if;
  if field in ('quote_id','order_id','invoice_id','quote_section_id','survey_id','survey_section_id') and child.values_allowed is false then check_allowed:=false;end if;
  if child.values_allowed is false then check_values:=false;end if;
  if not check_allowed and not check_values then allowed:=false;values_allowed:=false;return next;return;end if;
 end loop;
 if comp is null then allowed:=false;values_allowed:=false;return next;return;end if;
 values_allowed:=case when check_values then private.commercial_actor_row_allowed(p_actor,comp,p_row,'view_values') else false end;
 allowed:=case when p_action is not distinct from 'view_values' then values_allowed when check_allowed then private.commercial_actor_row_allowed(p_actor,comp,p_row,p_action) else false end;
 return next;
exception when invalid_text_representation then allowed:=false;values_allowed:=false;return next;
end$function$
;

CREATE OR REPLACE FUNCTION private.commercial_azienda_della_riga(p_row jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE campo text; rid uuid; comp uuid; k text; v text;
BEGIN
  IF p_row->>'company_id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
    RETURN (p_row->>'company_id')::uuid;
  END IF;
  FOREACH campo IN ARRAY ARRAY['order_id','quote_id','invoice_id','opportunity_id','commercial_opportunity_id','appointment_id','task_id','survey_id','document_id'] LOOP
    IF coalesce(p_row->>campo,'') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN CONTINUE; END IF;
    rid:=(p_row->>campo)::uuid;
    k:='commercial.p'||left(campo,3)||replace(rid::text,'-','');
    v:=current_setting(k,true);
    IF v IS NOT NULL AND v<>'' THEN
      IF v='-' THEN CONTINUE; END IF;
      RETURN v::uuid;
    END IF;
    CASE campo
      WHEN 'order_id' THEN SELECT x.company_id INTO comp FROM public.orders x WHERE x.id=rid;
      WHEN 'quote_id' THEN SELECT x.company_id INTO comp FROM public.quotes x WHERE x.id=rid;
      WHEN 'invoice_id' THEN SELECT x.company_id INTO comp FROM public.invoices x WHERE x.id=rid;
      WHEN 'opportunity_id' THEN SELECT x.company_id INTO comp FROM public.marketing_opportunities x WHERE x.id=rid;
      WHEN 'commercial_opportunity_id' THEN SELECT x.company_id INTO comp FROM public.marketing_opportunities x WHERE x.id=rid;
      WHEN 'appointment_id' THEN SELECT x.company_id INTO comp FROM public.appointments x WHERE x.id=rid;
      WHEN 'task_id' THEN SELECT x.company_id INTO comp FROM public.tasks x WHERE x.id=rid;
      WHEN 'survey_id' THEN SELECT x.company_id INTO comp FROM public.surveys x WHERE x.id=rid;
      WHEN 'document_id' THEN SELECT x.company_id INTO comp FROM public.marketing_documents x WHERE x.id=rid;
    END CASE;
    PERFORM set_config(k, coalesce(comp::text,'-'), true);
    IF comp IS NOT NULL THEN RETURN comp; END IF;
  END LOOP;
  RETURN NULL;
END $function$
;

CREATE OR REPLACE FUNCTION private.commercial_company_plain_chain(p_row jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 current_row jsonb:=p_row; comp uuid; own_company uuid; parent_company uuid;
 field text; parent_field text; parent_table text; rid uuid; parent_row jsonb;
 token text; seen text[]:='{}'; resolved integer:=0; parent_count integer;
BEGIN
 LOOP
  IF jsonb_typeof(current_row) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
  -- Questi due test sono sulla presenza del dato, non sulla sua veridicità.
  IF current_row?'pipeline_id' OR current_row->>'deleted_at' IS NOT NULL THEN RETURN NULL; END IF;
  -- I riferimenti a sezioni non sono eleggibili, neppure se futuri/irrisolti.
  FOREACH field IN ARRAY ARRAY['section_id','quote_section_id','survey_section_id'] LOOP
   IF current_row->>field IS NOT NULL THEN RETURN NULL; END IF;
  END LOOP;
  FOREACH field IN ARRAY ARRAY[
   'commercial_unresolved','commercial_pipeline_id','commercial_calendar_id',
   'calendar_id','contact_id','matched_contact_id','entity_type','entity_id'
  ] LOOP
   IF nullif(current_row->>field,'') IS NOT NULL THEN RETURN NULL; END IF;
  END LOOP;
  IF nullif(current_row->'metadata'->>'appointment_id','') IS NOT NULL
   OR coalesce(current_row->'metadata'->'_commercial_scope','null'::jsonb) NOT IN ('null'::jsonb,'{}'::jsonb)
   OR coalesce(current_row->'payload'->'_commercial_scope','null'::jsonb) NOT IN ('null'::jsonb,'{}'::jsonb)
   OR coalesce(current_row->'context_json'->'_commercial_scope','null'::jsonb) NOT IN ('null'::jsonb,'{}'::jsonb)
   OR coalesce(current_row->'context_json'->'payload'->'_commercial_scope','null'::jsonb) NOT IN ('null'::jsonb,'{}'::jsonb)
  THEN RETURN NULL; END IF;
  IF current_row->>'company_id' IS NOT NULL THEN
   IF current_row->>'company_id' !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
   own_company:=(current_row->>'company_id')::uuid;
   IF comp IS NOT NULL AND comp<>own_company THEN RETURN NULL; END IF;
   -- Il company_id del JSON iniziale serve solo come vincolo di coerenza.
   comp:=own_company;
  END IF;
  parent_count:=0; parent_field:=NULL;
  FOREACH field IN ARRAY ARRAY[
   'opportunity_id','commercial_opportunity_id','appointment_id','quote_id',
   'order_id','invoice_id','task_id','survey_id','document_id'
  ] LOOP
   IF current_row->>field IS NOT NULL THEN
    parent_count:=parent_count+1; parent_field:=field;
    IF parent_count>1 THEN RETURN NULL; END IF;
   END IF;
  END LOOP;
  IF parent_count=0 THEN
   -- Mai autorizzare il ramo nuovo sulla sola azienda del JSON iniziale.
   RETURN CASE WHEN resolved>0 THEN comp ELSE NULL END;
  END IF;
  IF resolved>=12 THEN RETURN NULL; END IF;
  IF current_row->>parent_field !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
  rid:=(current_row->>parent_field)::uuid;
  parent_table:=CASE parent_field
   WHEN 'opportunity_id' THEN 'marketing_opportunities'
   WHEN 'commercial_opportunity_id' THEN 'marketing_opportunities'
   WHEN 'appointment_id' THEN 'appointments' WHEN 'quote_id' THEN 'quotes'
   WHEN 'order_id' THEN 'orders' WHEN 'invoice_id' THEN 'invoices'
   WHEN 'task_id' THEN 'tasks' WHEN 'survey_id' THEN 'surveys'
   WHEN 'document_id' THEN 'marketing_documents'
  END;
  IF to_regclass('public.'||parent_table) IS NULL THEN RETURN NULL; END IF;
  token:=parent_table||':'||rid::text;
  IF token=ANY(seen) THEN RETURN NULL; END IF;
  seen:=array_append(seen,token);
  parent_row:=private.commercial_record_by_id(parent_table,rid);
  -- Ogni parent letto deve avere un'azienda propria, non ereditata.
  IF parent_row IS NULL OR coalesce(parent_row->>'company_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
  parent_company:=(parent_row->>'company_id')::uuid;
  IF comp IS NOT NULL AND comp<>parent_company THEN RETURN NULL; END IF;
  comp:=parent_company; current_row:=parent_row; resolved:=resolved+1;
 END LOOP;
EXCEPTION WHEN invalid_text_representation THEN RETURN NULL;
END $function$
;

CREATE OR REPLACE FUNCTION private.commercial_decision(p_actor uuid, p_company uuid, p_type text, p_id uuid, p_action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.commercial_resource_policies;matched boolean;reason text;allowed boolean;valid_actions text[]:=ARRAY['view','view_opportunities','create','edit','delete','assign','move','export','view_values','view_stats','manage_automations','configure'];
BEGIN
 IF p_action IS NULL OR p_type IS NULL OR NOT(p_action=ANY(valid_actions)) OR p_type NOT IN('pipeline','calendar','campaign','report','automation') THEN RETURN jsonb_build_object('allowed',false,'reason','invalid_action');END IF;
 IF NOT private.commercial_member(p_actor,p_company) THEN RETURN jsonb_build_object('allowed',false,'reason','tenant_denied');END IF;
 IF NOT private.commercial_resource_exists(p_company,p_type,p_id) THEN RETURN jsonb_build_object('allowed',false,'reason','resource_missing');END IF;
 IF private.commercial_admin(p_actor,p_company) THEN RETURN jsonb_build_object('allowed',true,'reason','admin');END IF;
 IF NOT private.commercial_module_allowed(p_actor,p_company,p_type,p_action) THEN RETURN jsonb_build_object('allowed',false,'reason','module_denied');END IF;
 IF p_type='pipeline' AND EXISTS(SELECT 1 FROM public.staff_permissions sp WHERE sp.user_id=p_actor AND sp.company_id=p_company AND cardinality(sp.pipeline_visibili)>0 AND NOT(p_id=ANY(sp.pipeline_visibili)) AND EXISTS(SELECT 1 FROM public.marketing_pipelines x WHERE x.company_id=p_company AND x.id=ANY(sp.pipeline_visibili))) THEN RETURN jsonb_build_object('allowed',false,'reason','legacy_pipeline_denied');END IF;
 SELECT * INTO p FROM public.commercial_resource_policies WHERE company_id=p_company AND resource_type=p_type AND resource_id=p_id;
 IF NOT FOUND THEN
 IF p_type='calendar' AND EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.id=p_id AND to_jsonb(c)->'booking_settings' IS NOT NULL AND to_jsonb(c)->'booking_settings'<>'null'::jsonb) THEN RETURN jsonb_build_object('allowed',false,'reason','unconfigured_private_calendar');END IF;
 RETURN jsonb_build_object('allowed',true,'reason','allowed');END IF;
 IF NOT private.commercial_feature_enabled(p_company,'crm_advanced_access') THEN RETURN jsonb_build_object('allowed',false,'reason','feature_disabled');END IF;
 SELECT EXISTS(SELECT 1 FROM public.commercial_resource_grants g WHERE g.company_id=p_company AND g.resource_type=p_type AND g.resource_id=p_id AND g.effect='deny' AND('view'=ANY(g.actions) OR p_action=ANY(g.actions) OR(p_type='pipeline' AND p_action<>'view' AND 'view_opportunities'=ANY(g.actions))) AND private.commercial_principal_matches(p_actor,p_company,g.subject_type,g.subject_id)) INTO matched;
 IF matched THEN RETURN jsonb_build_object('allowed',false,'reason','explicit_deny');END IF;
 IF p.mode='admin' THEN RETURN jsonb_build_object('allowed',false,'reason','not_included');END IF;
 IF p_action<>'view' THEN
  IF NOT coalesce((private.commercial_decision(p_actor,p_company,p_type,p_id,'view')->>'allowed')::boolean,false) THEN RETURN private.commercial_decision(p_actor,p_company,p_type,p_id,'view');END IF;
  IF p_type='pipeline' AND p_action<>'view_opportunities' AND NOT coalesce((private.commercial_decision(p_actor,p_company,p_type,p_id,'view_opportunities')->>'allowed')::boolean,false) THEN RETURN private.commercial_decision(p_actor,p_company,p_type,p_id,'view_opportunities');END IF;
 END IF;
 IF p.mode='company' THEN RETURN jsonb_build_object('allowed',true,'reason','allowed');END IF;
 SELECT EXISTS(SELECT 1 FROM public.commercial_resource_grants g WHERE g.company_id=p_company AND g.resource_type=p_type AND g.resource_id=p_id AND g.effect='allow' AND p_action=ANY(g.actions) AND (p.mode='custom' OR(p.mode='users' AND g.subject_type='user') OR(p.mode='teams' AND g.subject_type='team')) AND private.commercial_principal_matches(p_actor,p_company,g.subject_type,g.subject_id)) INTO matched;
 RETURN jsonb_build_object('allowed',matched,'reason',CASE WHEN matched THEN 'allowed' ELSE 'not_included' END);
END $function$
;

CREATE OR REPLACE FUNCTION private.commercial_governo_attivo(p_company uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE attivo boolean; k text; v text;
BEGIN
  k:='commercial.g'||replace(coalesce(p_company::text,'nulla'),'-','');
  v:=current_setting(k,true);
  IF v='t' THEN RETURN true; ELSIF v='f' THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.commercial_resource_policies)
     AND NOT EXISTS (SELECT 1 FROM public.marketing_calendars
                      WHERE booking_settings IS NOT NULL AND jsonb_typeof(booking_settings) <> 'null') THEN
    attivo:=false;
  ELSIF p_company IS NULL THEN
    attivo:=true;
  ELSE
    SELECT EXISTS (SELECT 1 FROM public.commercial_resource_policies WHERE company_id = p_company)
        OR EXISTS (SELECT 1 FROM public.marketing_calendars
                    WHERE company_id = p_company AND booking_settings IS NOT NULL
                      AND jsonb_typeof(booking_settings) <> 'null')
      INTO attivo;
  END IF;
  PERFORM set_config(k, CASE WHEN attivo THEN 't' ELSE 'f' END, true);
  RETURN attivo;
END $function$
;

CREATE OR REPLACE FUNCTION private.commercial_member(p_actor uuid, p_company uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE ok boolean; k text; v text;
BEGIN
  IF p_actor IS NULL OR p_company IS NULL THEN RETURN false; END IF;
  k:='commercial.m'||replace(p_actor::text,'-','')||replace(p_company::text,'-','');
  v:=current_setting(k,true);
  IF v='t' THEN RETURN true; ELSIF v='f' THEN RETURN false; END IF;
  ok:=EXISTS(
    SELECT 1 FROM public.profiles p WHERE p.id=p_actor AND NOT coalesce(p.is_blocked,false) AND (
      p.company_id=p_company
      OR EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=p_actor AND m.company_id=p_company AND m.status='active' AND (m.expires_at IS NULL OR m.expires_at>now()))
      OR EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p_actor AND r.role::text='super_admin')))
   AND EXISTS(SELECT 1 FROM public.companies c WHERE c.id=p_company);
  PERFORM set_config(k, CASE WHEN ok THEN 't' ELSE 'f' END, true);
  RETURN ok;
END $function$
;

CREATE OR REPLACE FUNCTION private.commercial_module_allowed(p_actor uuid, p_company uuid, p_type text, p_action text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE read_perm text;write_perm text;detailed boolean;answer boolean;
BEGIN
 IF NOT private.commercial_member(p_actor,p_company) THEN RETURN false;END IF;
 IF private.commercial_admin(p_actor,p_company) THEN RETURN true;END IF;
 IF p_action='configure' THEN RETURN false;END IF;
 read_perm:=CASE p_type WHEN 'pipeline' THEN 'can_view_marketing_opportunities' WHEN 'calendar' THEN 'can_view_marketing_appointments' WHEN 'automation' THEN 'can_view_marketing_automations' WHEN 'report' THEN 'can_view_marketing_reports' ELSE 'can_view_marketing' END;
 write_perm:=CASE p_type WHEN 'pipeline' THEN 'can_edit_marketing_opportunities' WHEN 'calendar' THEN 'can_edit_marketing' WHEN 'automation' THEN 'can_view_marketing_automations' ELSE 'can_edit_marketing' END;
 SELECT coalesce(sp.permessi_dettagliati,false) INTO detailed FROM public.staff_permissions sp WHERE sp.user_id=p_actor AND sp.company_id=p_company;
 answer:=public.has_permission_for_company(p_actor,read_perm,p_company);
 IF p_type='automation' THEN answer:=answer OR public.has_permission_for_company(p_actor,'can_view_automazioni',p_company);END IF;
 IF p_type IN('pipeline','calendar') AND NOT coalesce(detailed,false) THEN answer:=answer OR public.has_permission_for_company(p_actor,'can_view_orders',p_company);END IF;
 IF p_action IN('create','edit','delete','assign','move','manage_automations') THEN
  answer:=answer AND public.has_permission_for_company(p_actor,write_perm,p_company) AND NOT EXISTS(SELECT 1 FROM public.staff_permissions sp WHERE sp.user_id=p_actor AND sp.company_id=p_company AND sp.sola_lettura);
 END IF;
 IF p_action='export' THEN answer:=answer AND public.has_permission_for_company(p_actor,'can_export_clients',p_company);END IF;
 RETURN coalesce(answer,false);
END $function$
;

CREATE OR REPLACE FUNCTION private.commercial_opportunity_visible(p_actor uuid, p_company uuid, p_opportunity uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE o public.marketing_opportunities;assigned_only boolean;
BEGIN
 SELECT * INTO o FROM public.marketing_opportunities WHERE id=p_opportunity AND company_id=p_company;
 IF NOT FOUND OR NOT private.commercial_member(p_actor,p_company) THEN RETURN false;END IF;
 IF private.commercial_admin(p_actor,p_company) THEN RETURN true;END IF;
 IF NOT private.commercial_module_allowed(p_actor,p_company,'pipeline','view_opportunities') THEN RETURN false;END IF;
 IF o.pipeline_id IS NOT NULL AND NOT coalesce((private.commercial_decision(p_actor,p_company,'pipeline',o.pipeline_id,'view_opportunities')->>'allowed')::boolean,false) THEN RETURN false;END IF;
 SELECT coalesce(sp.only_assigned,false) INTO assigned_only FROM public.staff_permissions sp WHERE sp.user_id=p_actor AND sp.company_id=p_company;
 RETURN NOT coalesce(assigned_only,false) OR coalesce(p_actor IN(o.assigned_to,o.call_center_id,o.follower_id),false) OR EXISTS(SELECT 1 FROM public.teams t JOIN public.team_members m ON m.team_id=t.id AND m.company_id=t.company_id WHERE t.company_id=p_company AND t.leader_id=p_actor AND m.user_id=o.assigned_to);
END $function$
;

CREATE OR REPLACE FUNCTION private.commercial_record_by_id(p_table text, p_id uuid, p_company_key boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;
begin
 if p_company_key then execute format('select to_jsonb(x) from public.%I x where company_id=$1',p_table) into result using p_id;return result;end if;
 case p_table
 when 'orders' then select to_jsonb(x) into result from public.orders x where id=p_id;
 when 'quotes' then select to_jsonb(x) into result from public.quotes x where id=p_id;
 when 'marketing_opportunities' then select to_jsonb(x) into result from public.marketing_opportunities x where id=p_id;
 when 'marketing_contacts' then select to_jsonb(x) into result from public.marketing_contacts x where id=p_id;
 when 'appointments' then select to_jsonb(x) into result from public.appointments x where id=p_id;
 when 'surveys' then select to_jsonb(x) into result from public.surveys x where id=p_id;
 when 'tasks' then select to_jsonb(x) into result from public.tasks x where id=p_id;
 when 'invoices' then select to_jsonb(x) into result from public.invoices x where id=p_id;
 when 'order_attachments' then select to_jsonb(x) into result from public.order_attachments x where id=p_id;
 when 'order_items' then select to_jsonb(x) into result from public.order_items x where id=p_id;
 when 'purchase_orders' then select to_jsonb(x) into result from public.purchase_orders x where id=p_id;
 when 'signature_requests' then select to_jsonb(x) into result from public.signature_requests x where id=p_id;
 else execute format('select to_jsonb(x) from public.%I x where id=$1',p_table) into result using p_id;
 end case;
 return result;
end$function$
;

CREATE OR REPLACE FUNCTION private.commercial_record_scope(p_company uuid, p_type text, p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE tab text;r jsonb;parent jsonb;pip uuid;cal uuid;opp uuid;
BEGIN
 tab:=CASE p_type WHEN 'contact' THEN 'marketing_contacts' WHEN 'opportunity' THEN 'marketing_opportunities' WHEN 'appointment' THEN 'appointments' WHEN 'quote' THEN 'quotes' WHEN 'order' THEN 'orders' WHEN 'task' THEN 'tasks' WHEN 'invoice' THEN 'invoices' END;
 IF tab IS NULL THEN RETURN jsonb_build_object('valid',true,'scope',NULL);END IF;
 IF p_id IS NULL THEN RETURN jsonb_build_object('valid',false,'scope',NULL);END IF;
 r:=private.commercial_record_by_id(tab,p_id);IF p_company IS NULL OR r->>'company_id' IS DISTINCT FROM p_company::text THEN r:=NULL;END IF;
 IF r IS NULL OR r->>'deleted_at' IS NOT NULL THEN RETURN jsonb_build_object('valid',false,'scope',NULL);END IF;
 pip:=private.commercial_uuid(r->>'commercial_pipeline_id');cal:=private.commercial_uuid(r->>'commercial_calendar_id');opp:=coalesce(private.commercial_uuid(r->>'commercial_opportunity_id'),private.commercial_uuid(r->>'opportunity_id'));
 IF p_type='opportunity' AND EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company AND resource_type='pipeline' AND resource_id=private.commercial_uuid(r->>'pipeline_id')) THEN pip:=private.commercial_uuid(r->>'pipeline_id');opp:=p_id;END IF;
 IF opp IS NOT NULL AND p_type<>'opportunity' THEN
  parent:=private.commercial_record_scope(p_company,'opportunity',opp);
  IF parent->>'valid'<>'true' THEN RETURN jsonb_build_object('valid',false,'scope',NULL);END IF;
  pip:=coalesce(pip,private.commercial_uuid(parent->'scope'->>'pipeline_id'));
 END IF;
 IF cal IS NULL AND private.commercial_uuid(r->>'calendar_id') IS NOT NULL AND EXISTS(
 SELECT 1 FROM public.marketing_calendars c WHERE c.company_id=p_company AND c.id=private.commercial_uuid(r->>'calendar_id') AND(
 to_jsonb(c)->'booking_settings' IS NOT NULL AND to_jsonb(c)->'booking_settings'<>'null'::jsonb OR EXISTS(SELECT 1 FROM public.commercial_resource_policies p WHERE p.company_id=p_company AND p.resource_type='calendar' AND p.resource_id=c.id))) THEN cal:=private.commercial_uuid(r->>'calendar_id');END IF;
 IF pip IS NULL AND cal IS NULL THEN RETURN jsonb_build_object('valid',true,'scope',NULL);END IF;
 RETURN jsonb_build_object('valid',true,'scope',jsonb_build_object('pipeline_id',pip,'calendar_id',cal,'opportunity_id',opp));
END $function$
;

CREATE OR REPLACE FUNCTION private.commercial_resource_exists(p_company uuid, p_type text, p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF p_company IS NULL OR p_id IS NULL THEN RETURN false; END IF;
  IF p_type='report' THEN
    RETURN p_id=p_company AND EXISTS(SELECT 1 FROM public.companies WHERE id=p_company);
  END IF;
  IF p_type='pipeline' THEN
    IF EXISTS(SELECT 1 FROM public.marketing_pipelines WHERE id=p_id AND company_id=p_company) THEN RETURN true; END IF;
    RETURN NOT EXISTS(SELECT 1 FROM public.marketing_pipelines WHERE id=p_id);
  END IF;
  IF p_type='calendar' THEN
    IF EXISTS(SELECT 1 FROM public.marketing_calendars WHERE id=p_id AND company_id=p_company) THEN RETURN true; END IF;
    RETURN NOT EXISTS(SELECT 1 FROM public.marketing_calendars WHERE id=p_id);
  END IF;
  IF p_type='automation' THEN
    IF EXISTS(SELECT 1 FROM public.automation_flows WHERE id=p_id AND company_id=p_company) THEN RETURN true; END IF;
    RETURN NOT EXISTS(SELECT 1 FROM public.automation_flows WHERE id=p_id);
  END IF;
  IF p_type='campaign' THEN
    IF EXISTS(SELECT 1 FROM public.meta_campaigns WHERE id=p_id AND company_id=p_company)
    OR EXISTS(SELECT 1 FROM public.email_campaigns WHERE id=p_id AND company_id=p_company)
    OR EXISTS(SELECT 1 FROM public.sms_campaigns WHERE id=p_id AND company_id=p_company)
    OR EXISTS(SELECT 1 FROM public.google_ads_campaigns WHERE id=p_id AND company_id=p_company)
    OR EXISTS(SELECT 1 FROM public.ai_campaigns_v2 WHERE id=p_id AND company_id=p_company)
    OR EXISTS(SELECT 1 FROM public.internal_outbound_campaigns WHERE id=p_id AND company_id=p_company)
    THEN RETURN true; END IF;
    RETURN NOT (EXISTS(SELECT 1 FROM public.meta_campaigns WHERE id=p_id)
             OR EXISTS(SELECT 1 FROM public.email_campaigns WHERE id=p_id)
             OR EXISTS(SELECT 1 FROM public.sms_campaigns WHERE id=p_id)
             OR EXISTS(SELECT 1 FROM public.google_ads_campaigns WHERE id=p_id)
             OR EXISTS(SELECT 1 FROM public.ai_campaigns_v2 WHERE id=p_id)
             OR EXISTS(SELECT 1 FROM public.internal_outbound_campaigns WHERE id=p_id));
  END IF;
  RETURN false;
END
$function$
;

CREATE OR REPLACE FUNCTION private.commercial_studio_esterno(p_company uuid, p_action text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_chiave text; v_nota text; v_ok boolean;
BEGIN
  IF p_company IS NULL OR auth.uid() IS NULL THEN RETURN false; END IF;
  -- La stessa risposta per ogni riga della stessa azienda: si calcola una volta per richiesta, come commercial_member.
  v_chiave := 'commercial.s' || CASE WHEN p_action = 'view' THEN 'l' ELSE 's' END || replace(auth.uid()::text, '-', '') || replace(p_company::text, '-', '');
  v_nota := current_setting(v_chiave, true);
  IF v_nota = 't' THEN RETURN true; ELSIF v_nota = 'f' THEN RETURN false; END IF;
  v_ok := coalesce(CASE WHEN p_action = 'view' THEN public.can_accountant_access_company(p_company, NULL)
                        ELSE public.user_can_write_accountant_company(p_company) END, false);
  PERFORM set_config(v_chiave, CASE WHEN v_ok THEN 't' ELSE 'f' END, true);
  RETURN v_ok;
END
$function$
;

CREATE OR REPLACE FUNCTION private.commercial_uuid(p_value text)
 RETURNS uuid
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$ BEGIN IF p_value IS NULL OR p_value='' THEN RETURN NULL;END IF;IF p_value !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'Invalid commercial scope identifier';END IF;RETURN p_value::uuid;END $function$
;

CREATE OR REPLACE FUNCTION private.commercial_admin(p_actor uuid, p_company uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT private.commercial_member(p_actor,p_company) AND (
 EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p_actor AND r.role::text='super_admin') OR
 EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE p.id=p_actor AND p.company_id=p_company AND r.role::text='company_admin') OR
 EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=p_actor AND m.company_id=p_company AND m.access_role::text='company_admin' AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now())))
$function$
;

CREATE OR REPLACE FUNCTION private.commercial_feature_enabled(p_company uuid, p_key text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT coalesce(
 (SELECT o.is_enabled FROM public.company_feature_overrides o WHERE o.company_id=p_company AND o.feature_key=p_key AND(o.expires_at IS NULL OR o.expires_at>now()) LIMIT 1),
 (SELECT d.is_enabled FROM public.plan_feature_defaults d JOIN public.companies c ON c.subscription_plan_id=d.plan_id WHERE c.id=p_company AND d.feature_key=p_key LIMIT 1),
 (SELECT CASE WHEN s.slug=ANY(coalesce(f.plans_included,ARRAY[]::text[])) THEN true ELSE coalesce(f.default_value,false) END FROM public.platform_feature_flags f LEFT JOIN public.companies c ON c.id=p_company LEFT JOIN public.subscription_plans s ON s.id=c.subscription_plan_id WHERE f.key=p_key),false)
$function$
;

CREATE OR REPLACE FUNCTION private.commercial_principal_matches(p_actor uuid, p_company uuid, p_type text, p_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ SELECT (p_type='user' AND p_id=p_actor) OR(p_type='team' AND EXISTS(SELECT 1 FROM public.teams t LEFT JOIN public.team_members m ON m.team_id=t.id AND m.company_id=t.company_id WHERE t.id=p_id AND t.company_id=p_company AND(t.leader_id=p_actor OR m.user_id=p_actor))) $function$
;