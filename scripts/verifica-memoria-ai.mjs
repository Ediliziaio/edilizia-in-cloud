// Database usa e getta con ruoli simulati. Non usa connessioni esterne.
import {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";
const migration = readFileSync(new URL("../supabase/migrations/20291215110000_memoria_assistenti.sql",import.meta.url),"utf8");
const db=new PGlite();
try {
  await db.exec(`
create role anon;
create role authenticated;
create role service_role;
create table ai_persona_memory(id uuid default gen_random_uuid(),company_id uuid,user_id uuid,persona_key text,memory_type text,content text,hits_count int,source text,enabled bool,expires_at timestamptz,confidence numeric,created_at timestamptz);
create function silvio_context_actor_roles(uuid,uuid) returns text[] language sql as $$select array[case when right($2::text,1)='1' then 'company_admin' else 'staff' end]$$;
create schema auth;
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create table ai_persona_sessions(user_id uuid,company_id uuid,persona_key text,message_count int,total_cost_billed_eur numeric,last_message_at timestamptz,archived boolean);
${migration}
${readFileSync(new URL("../supabase/migrations/20291215170100_persona_memory_no_demo.sql",import.meta.url),"utf8")}
do $$
declare c uuid:=gen_random_uuid(); u uuid:='00000000-0000-0000-0000-000000000001'; v uuid:='00000000-0000-0000-0000-000000000002';
begin
insert into ai_persona_memory(company_id,user_id,persona_key,memory_type,content,hits_count,source,enabled,expires_at,confidence,created_at)
select case when i=1 then gen_random_uuid() else c end,case when i=2 then v else u end,'cfo','fact',i::text,1000-i,'manual',i<>3,case when i=4 then now() end,1,now()+i*interval '1 minute' from generate_series(1,12) i;
insert into ai_persona_memory(company_id,user_id,persona_key,memory_type,content,hits_count,source,enabled,confidence,created_at)
select c,u,'cfo','fact','demo',0,'demo_seed',true,1,now()+interval '1 day' from generate_series(1,21);
assert (select count(*) from silvio_recall_persona_memory(c,'cfo',u,20))=8;
assert (select count(*) from silvio_recall_persona_memory(c,'cfo',v,20))=0;
assert (select count(*) from silvio_recall_persona_memory(c,'altro',u,20))=0;
assert (select content from silvio_recall_persona_memory(c,'cfo',u,1))='12';
assert not has_function_privilege('authenticated','silvio_recall_persona_memory(uuid,text,uuid,int)','execute');
update ai_persona_memory set memory_type='preference',source='user_explicit',shared_with_assistants=true where content in ('1','2','3','4','5');
assert (select count(*) from silvio_recall_persona_memory(c,'altro',u,20))=1;
update ai_persona_memory set shared_with_assistants=false where content='5';
assert (select count(*) from silvio_recall_persona_memory(c,'altro',u,20))=0;
insert into ai_persona_sessions values(u,c,'cfo',4,2,now(),false),(u,gen_random_uuid(),'cfo',10,1,now(),false),(v,c,'cfo',5,1,now(),false),(u,c,'cfo',3,1,now(),true);
assert (select messages_count from ai_persona_sessions_stats(c))=4;
assert (select messages_count from ai_persona_sessions_stats(c,null,null,true))=7;
end$$;
`);
  // Riproduce il criterio aziendale preesistente con due utenti e due aziende.
  await db.exec(`
    alter table ai_persona_memory enable row level security;
    grant usage on schema auth to authenticated;
    grant select on ai_persona_memory to authenticated;
    create policy test_azienda on ai_persona_memory for select to authenticated
      using (company_id = '10000000-0000-0000-0000-000000000001');
    create or replace function auth.uid() returns uuid language sql as
      $$select current_setting('test.utente')::uuid$$;
    insert into ai_persona_memory(company_id,user_id,content) values
      ('10000000-0000-0000-0000-000000000001',null,'azienda'),
      ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','uno'),
      ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','due'),
      ('10000000-0000-0000-0000-000000000002',null,'altra');
    set role authenticated;
    set test.utente = '00000000-0000-0000-0000-000000000001';
    do $$begin assert (select array_agg(content order by content) from ai_persona_memory)=array['azienda','uno']; end$$;
    set test.utente = '00000000-0000-0000-0000-000000000002';
    do $$begin assert (select array_agg(content order by content) from ai_persona_memory)=array['azienda','due']; end$$;
    reset role;
  `);
  console.log("11 controlli superati");
} finally {
  await db.close();
}
