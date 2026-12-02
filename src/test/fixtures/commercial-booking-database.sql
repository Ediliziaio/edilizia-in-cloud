alter table marketing_calendars add description text,add booking_slug text,add default_meeting_provider text,add default_meeting_enabled boolean,add created_by uuid,add updated_at timestamptz default now();
alter table marketing_contacts alter id set default gen_random_uuid(),add first_name text,add last_name text,add email text,add phone text,add contact_type text,add source text,add tags text[],add created_at timestamptz default now(),add deleted_at timestamptz,add last_activity_at timestamptz,add commercial_pipeline_id uuid,add commercial_calendar_id uuid;
alter table marketing_opportunities alter id set default gen_random_uuid(),add contact_id uuid,add pipeline_id uuid,add stage_id uuid,add name text,add status text,add source text,add notes text,add assigned_to uuid,add deleted_at timestamptz;
alter table appointments add cancelled_at timestamptz,add cancelled_by text,add cancelled_reason text,add riprogrammato_at timestamptz;
create table marketing_pipelines(id uuid primary key,company_id uuid);
create table marketing_pipeline_stages(id uuid primary key,company_id uuid,pipeline_id uuid);
create table sedi(id uuid primary key,company_id uuid,attiva boolean default true,tipo text default 'showroom');
create table google_calendar_connections(id uuid primary key,company_id uuid);
create function private.commercial_feature_enabled(uuid,text) returns boolean language sql stable as $$select true$$;
create function private.commercial_actor_scope_allowed(uuid,uuid,uuid,uuid,uuid,text) returns boolean language sql stable as $$select true$$;
create function public.commercial_service_decision(uuid,uuid,text,uuid,text) returns jsonb language sql stable as $$select '{"allowed":true}'::jsonb$$;
grant all on all tables in schema public to service_role;

create schema if not exists auth;create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
