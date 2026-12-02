-- Faithful additional columns used by existing workflow primitives; integration fixture was intentionally minimal.
alter table automation_enrollments alter column entity_id type uuid using entity_id::uuid,add flow_version int default 1,add updated_at timestamptz default now();
alter table automation_nodes add node_type text default 'action';
alter table automation_connections add from_node_id uuid,add to_node_id uuid,add label text;
alter table automation_queue add enrollment_id uuid,add execute_at timestamptz default now(),add updated_at timestamptz default now();
alter table flow_execution_runs add enrollment_id uuid,add trigger_type text,add trigger_data jsonb,add status text default 'running',add ended_at timestamptz;
alter table company_openwa_messages add context_type text,add context_id uuid;
alter table company_openwa_jobs add actor_id uuid,add payload jsonb;
alter table whatsapp_messages add column if not exists status text;

alter table company_openwa_jobs add column if not exists flow_id uuid,add column if not exists body text,add column if not exists recipient_phone text,add column if not exists media_id uuid,add column if not exists purpose text;
