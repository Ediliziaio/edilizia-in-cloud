import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const sql=readFileSync(new URL("../supabase/migrations/20291215160000_ai_memory_revisions.sql",import.meta.url),"utf8");
const db=new PGlite();
try {
 await db.exec(`
 create role authenticated; create role anon;
 create schema auth;
 create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
 grant usage on schema auth to authenticated;
 create table ai_persona_memory(id uuid primary key default gen_random_uuid(), company_id uuid default '00000000-0000-0000-0000-000000000003', user_id uuid,persona_key text default 'cfo',content text,enabled boolean default true,confidence numeric,memory_type text,source text,expires_at timestamptz,shared_with_assistants boolean,hits_count int);
 alter table ai_persona_memory enable row level security;
 grant select on ai_persona_memory to authenticated;
 create policy visible on ai_persona_memory for select to authenticated using(company_id='00000000-0000-0000-0000-000000000003'::uuid);
 insert into ai_persona_memory(content) values('old');
 ${sql}
 ${sql}
 update ai_persona_memory set hits_count=2;
 update ai_persona_memory set content='new';
 update ai_persona_memory set enabled=false;
 insert into ai_persona_memory(content,user_id) values ('own',auth.uid()),('private',gen_random_uuid());
 insert into ai_persona_memory(content,company_id) values ('other',gen_random_uuid());
 set role authenticated;
 do $$begin
 assert (select count(*) from ai_memory_revisions)=4;
 assert (select count(*) from ai_memory_revisions where event='baseline')=1;
 assert (select count(*) from ai_memory_revisions where event='changed')=2;
 assert not exists(select from ai_memory_revisions where content in ('other','private'));
 assert not has_table_privilege('authenticated','ai_memory_revisions','insert');
 assert not has_table_privilege('anon','ai_memory_revisions','select');
 end$$;
 reset role;
 delete from ai_persona_memory where content='new';
 do $$begin assert not exists(select from ai_memory_revisions where content in ('old','new')); end$$;
 `);
 console.log("7 revision checks passed");
} finally { await db.close(); }
