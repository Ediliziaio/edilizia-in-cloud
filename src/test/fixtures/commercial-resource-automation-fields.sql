-- Catalog shape: these two field tables genuinely have no company_id column.
CREATE TABLE marketing_contact_field_values(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),contact_id uuid NOT NULL REFERENCES marketing_contacts(id),field_id uuid NOT NULL,value text,created_at timestamptz DEFAULT now(),UNIQUE(contact_id,field_id));
CREATE TABLE marketing_opportunity_field_values(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),opportunity_id uuid NOT NULL REFERENCES marketing_opportunities(id),field_id uuid NOT NULL,value text,created_at timestamptz DEFAULT now(),UNIQUE(opportunity_id,field_id));
CREATE TABLE entity_custom_field_values(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,entity_type text,entity_id uuid,field_id uuid,value text,created_at timestamptz DEFAULT now(),UNIQUE(company_id,entity_type,entity_id,field_id));
GRANT ALL ON marketing_contact_field_values,marketing_opportunity_field_values,entity_custom_field_values TO service_role,authenticated;
ALTER TABLE marketing_contact_field_values ENABLE ROW LEVEL SECURITY;CREATE POLICY legacy_parent ON marketing_contact_field_values TO authenticated USING(EXISTS(SELECT 1 FROM marketing_contacts c WHERE c.id=contact_id AND c.company_id=get_user_company_id(auth.uid()))) WITH CHECK(EXISTS(SELECT 1 FROM marketing_contacts c WHERE c.id=contact_id AND c.company_id=get_user_company_id(auth.uid())));
ALTER TABLE marketing_opportunity_field_values ENABLE ROW LEVEL SECURITY;CREATE POLICY legacy_parent ON marketing_opportunity_field_values TO authenticated USING(EXISTS(SELECT 1 FROM marketing_opportunities o WHERE o.id=opportunity_id AND o.company_id=get_user_company_id(auth.uid()))) WITH CHECK(EXISTS(SELECT 1 FROM marketing_opportunities o WHERE o.id=opportunity_id AND o.company_id=get_user_company_id(auth.uid())));
ALTER TABLE entity_custom_field_values ENABLE ROW LEVEL SECURITY;CREATE POLICY legacy_parent ON entity_custom_field_values TO authenticated USING(company_id=get_user_company_id(auth.uid())) WITH CHECK(company_id=get_user_company_id(auth.uid()));
ALTER TABLE automation_queue ADD COLUMN current_node_id uuid;
CREATE TABLE marketing_custom_fields(id uuid PRIMARY KEY,company_id uuid,field_type text,object_type text,name text,deleted_at timestamptz);
GRANT SELECT ON marketing_custom_fields TO service_role,authenticated;

-- Exact existing function used by the bounded wrapper.
create or replace function public.automation_write_custom_field(
 p_company uuid,p_entity_type text,p_entity_id uuid,p_field_id uuid,p_value text,
 p_enrollment_id uuid default null,p_flow_path jsonb default '[]'
) returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare target jsonb; co uuid; kind text; path jsonb:=coalesce(p_flow_path,'[]'); fid uuid; previous_path text;
begin
 if jsonb_typeof(path)<>'array' or jsonb_array_length(path)>31 or exists(select 1 from jsonb_array_elements(path) e where jsonb_typeof(e)<>'string' or (e#>>'{}') !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$') then raise exception 'Catena automazioni non valida'; end if;
 if p_entity_type in ('contact','opportunity') then
  kind:=p_entity_type;
  execute format('select company_id from public.%I where id=$1',case when kind='contact' then 'marketing_contacts' else 'marketing_opportunities' end) into co using p_entity_id;
 else
  target:=public.cf_target(p_entity_type);
  if target is null then raise exception 'Oggetto non supportato'; end if;
  kind:=target->>3;
  execute format('select company_id from public.%I where id=$1',target->>0) into co using p_entity_id;
 end if;
 if co is distinct from p_company or not exists(select 1 from public.marketing_custom_fields where id=p_field_id and company_id=p_company and object_type=kind and deleted_at is null) then raise exception 'Record o campo non disponibile per questa azienda'; end if;
 if p_enrollment_id is not null then
  select flow_id into fid from public.automation_enrollments where id=p_enrollment_id and company_id=p_company;
  if not found then raise exception 'Iscrizione non valida'; end if;
  if not path @> jsonb_build_array(fid::text) then path:=path||jsonb_build_array(fid::text); end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_company::text||p_entity_type||p_entity_id::text||p_field_id::text,0));
 previous_path:=current_setting('app.automation_custom_field_path',true);
 perform set_config('app.automation_custom_field_path',path::text,true);
 if kind='contact' then
  insert into public.marketing_contact_field_values(contact_id,field_id,value) values(p_entity_id,p_field_id,p_value)
   on conflict(contact_id,field_id) do update set value=excluded.value where marketing_contact_field_values.value is distinct from excluded.value;
 elsif kind='opportunity' then
  insert into public.marketing_opportunity_field_values(opportunity_id,field_id,value) values(p_entity_id,p_field_id,p_value)
   on conflict(opportunity_id,field_id) do update set value=excluded.value where marketing_opportunity_field_values.value is distinct from excluded.value;
 else
  insert into public.entity_custom_field_values(company_id,entity_type,entity_id,field_id,value) values(p_company,p_entity_type,p_entity_id,p_field_id,p_value)
   on conflict(entity_type,entity_id,field_id) do update set value=excluded.value where entity_custom_field_values.value is distinct from excluded.value;
 end if;
 perform set_config('app.automation_custom_field_path',coalesce(previous_path,''),true);
 return p_field_id;
end $$;
revoke all on function public.automation_write_custom_field(uuid,text,uuid,uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.automation_write_custom_field(uuid,text,uuid,uuid,text,uuid,jsonb) to service_role;

