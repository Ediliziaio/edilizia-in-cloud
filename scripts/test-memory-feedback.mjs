import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const sql=readFileSync(new URL("../supabase/migrations/20291215170000_persona_memory_feedback.sql",import.meta.url),"utf8");
const db=new PGlite();
try {
 await db.exec(`
 create role authenticated; create role anon;
 create schema auth;
 create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
 create function silvio_context_actor_roles(uuid,uuid) returns text[] language sql as $$select array['company_admin']$$;
 create table ai_persona_sessions(id uuid primary key,company_id uuid,user_id uuid);
 create table ai_persona_messages(id uuid primary key,session_id uuid,role text,metadata jsonb);
 ${sql}
 do $$declare c uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); m uuid:=gen_random_uuid();
 begin
 insert into ai_persona_sessions values(s,c,auth.uid());
 insert into ai_persona_messages values(m,s,'assistant','{"persona_memory_count":2}');
 assert not has_function_privilege('anon','rate_persona_memory(uuid,uuid,boolean)','execute');
 set local role authenticated;
 assert not rate_persona_memory(gen_random_uuid(),m,true);
 assert rate_persona_memory(c,m,true);
 assert rate_persona_memory(c,m,false);
 reset role;
 assert (select metadata='{"persona_memory_count":2,"memory_helpful":false}'::jsonb from ai_persona_messages);
 update ai_persona_sessions set user_id=gen_random_uuid();
 assert not rate_persona_memory(c,m,true);
 update ai_persona_sessions set user_id=auth.uid();
 update ai_persona_messages set role='user';
 assert not rate_persona_memory(c,m,true);
 update ai_persona_messages set role='assistant',metadata='{}';
 assert not rate_persona_memory(c,m,true);
 end$$;`);
 console.log("8 feedback checks passed");
} finally { await db.close(); }
