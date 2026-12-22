// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("Posta deduplica incarichi, commenti e richieste, con paginazione e ripristino", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema auth;
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create function get_effective_company_id() returns uuid language sql as $$select auth.uid()$$;
create function utente_bloccato() returns bool language sql as $$select false$$;
create function utente_e_cliente_esterno() returns bool language sql as $$select false$$;
create table tasks(id uuid,title text,status text,priority text,due_date date,assigned_to uuid,order_id uuid,created_by uuid,company_id uuid);
create table task_actions(id uuid,task_id uuid,actor uuid,kind text,recipient uuid,reference_id uuid,created_at timestamptz);
create table notifications(company_id uuid,user_id uuid,entity_type text,entity_id uuid,type text,is_read boolean,is_dismissed boolean,created_at timestamptz);
create table company_task_statuses(company_id uuid,value text,stage text);
create table task_attachments(task_id uuid,company_id uuid);
create table task_checklist_items(task_id uuid,is_completed boolean);
create table task_comments(id uuid,task_id uuid,user_id uuid,created_at timestamptz,mention_user_id uuid,notify_ids uuid[]);
create table task_office_mentions(comment_id uuid,user_id uuid);
`);
    await db.exec(readFileSync("supabase/migrations/20291226130000_attivita_posta.sql", "utf8"));
    await db.exec(`
insert into tasks select gen_random_uuid(),i::text,'da_fare',null,null,auth.uid(),null,null,auth.uid() from generate_series(1,55)i;
insert into notifications select company_id,assigned_to,'task',id,'task_assigned',false,false,now() from tasks;
do $$
begin
assert (attivita_posta(auth.uid(),'unread')->0->>'total')::int=55;
assert jsonb_array_length(attivita_posta(auth.uid(),'unread',50))=5;
assert jsonb_array_length(attivita_posta(gen_random_uuid(),'unread'))=0;
update notifications set is_read=true where entity_id in (select id from tasks where title<>'1');
insert into task_comments select gen_random_uuid(),id,gen_random_uuid(),now(),null,null from tasks where title='1';
assert (attivita_posta(auth.uid(),'unread')->0->>'total')::int=1;
assert (attivita_posta(auth.uid(),'unread')->0->>'new_assignment')::boolean;
insert into task_actions select gen_random_uuid(),id,auth.uid(),'read',auth.uid(),null,now() from tasks where title='1';
assert jsonb_array_length(attivita_posta(auth.uid(),'unread'))=0;
insert into task_actions select gen_random_uuid(),id,gen_random_uuid(),'review',auth.uid(),null,now() from tasks where title='2';
assert (attivita_posta(auth.uid(),'unread')->0->>'new_request')::boolean;
update notifications set created_at=now()+interval '1 minute';
assert jsonb_array_length(attivita_posta(auth.uid(),'unread'))=2;
update tasks set assigned_to=gen_random_uuid();
assert jsonb_array_length(attivita_posta(auth.uid(),'unread'))=1;
end $$;
`);
    await db.exec(readFileSync("supabase/rollback/20291226130000_attivita_posta.sql", "utf8"));
    const result = await db.query("select attivita_posta(auth.uid(),'unread') as posta");
    expect(result.rows).toEqual([{ posta: [] }]);
  } finally {
    await db.close();
  }
}, 30000);
