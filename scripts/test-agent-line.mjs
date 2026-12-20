import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
const sql = await readFile(new URL("../supabase/migrations/20291215154500_agenti_whatsapp_atomico.sql",import.meta.url),"utf8");
const db=new PGlite();
try {
 await db.exec(`
create role anon;
create role authenticated;
create role service_role;
create table ai_agents_v2(id uuid,company_id uuid,tipo text,tools_config jsonb);
create table ai_whatsapp_numbers(id uuid,company_id uuid,agent_id uuid,purpose text,deleted_at timestamp);
create table marketing_calendars(id uuid,company_id uuid,is_active boolean);
create table marketing_pipelines(id uuid,company_id uuid);
create table marketing_pipeline_stages(id uuid,company_id uuid,pipeline_id uuid);
create table profiles(id uuid,company_id uuid);
create table ai_chat_sessions(id uuid,company_id uuid,agent_id uuid,canale text,stato text,iniziata_il timestamp,terminata_il timestamp,messaggi_totali int,durata_secondi int);
${sql}
do $$
declare c uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); n uuid:=gen_random_uuid(); m uuid:=gen_random_uuid(); cfg jsonb:=jsonb_build_object('calendario_id',c,'showroom','[]'::jsonb);
begin
insert into ai_agents_v2 values(a,c,'whatsapp','{"keep":1}');
insert into ai_whatsapp_numbers values(n,c,a,'lead',null),(m,c,b,'lead',null);
insert into marketing_calendars values(c,c,true);
begin
perform save_agent_lead_line(c,a,n,m,cfg,null);
raise exception 'unexpected success';
exception when others then if sqlerrm not like 'Numero occupato%' then raise;end if;end;
assert (select agent_id=a from ai_whatsapp_numbers where id=n);
assert (select tools_config='{"keep":1}'::jsonb from ai_agents_v2);
update ai_whatsapp_numbers set agent_id=null where id=m;
perform save_agent_lead_line(c,a,n,m,cfg,null);
assert (select agent_id=a from ai_whatsapp_numbers where id=m);
assert (select agent_id is null from ai_whatsapp_numbers where id=n);
assert (select tools_config->>'keep'='1' from ai_agents_v2);
begin
perform save_agent_lead_line(c,a,m,n,cfg,null);
raise exception 'unexpected stale write';
exception when others then if sqlerrm not like 'Configurazione cambiata%' then raise;end if;end;
update ai_whatsapp_numbers set purpose='operativo' where id=n;
begin
perform save_agent_lead_line(c,a,m,n,cfg,cfg);
raise exception 'unexpected non-lead write';
exception when others then if sqlerrm not like 'Numero occupato%' then raise;end if;end;
assert (select agent_id=a from ai_whatsapp_numbers where id=m);
begin
perform save_agent_lead_line(c,a,m,m,cfg||jsonb_build_object('showroom',jsonb_build_array(jsonb_build_object('nome','Sede','calendari',jsonb_build_array(b)))),cfg);
raise exception 'unexpected showroom';
exception when others then if sqlerrm not like 'Controlla nome%' then raise;end if;end;
begin
perform save_agent_lead_line(c,a,m,m,cfg||jsonb_build_object('utenti_da_avvisare',jsonb_build_array(b)),cfg);
raise exception 'unexpected recipient';
exception when others then if sqlerrm not like 'Controlla gli utenti%' then raise;end if;end;
begin
perform save_agent_lead_line(c,a,m,m,cfg||jsonb_build_object('fase_prenotato_id',b),cfg);
raise exception 'unexpected stage';
exception when others then if sqlerrm not like 'Fase non valida%' then raise;end if;end;
update marketing_calendars set is_active=false;
begin
perform save_agent_lead_line(c,a,m,n,cfg,cfg);
raise exception 'inactive calendar';
exception when others then if sqlerrm not like 'Seleziona un calendario%' then raise;end if;end;
insert into ai_chat_sessions select gen_random_uuid(),c,a,'chat','attiva',now(),null,1,1 from generate_series(1,101);
insert into ai_chat_sessions values(gen_random_uuid(),c,b,'chat','attiva',now(),null,1,1),(gen_random_uuid(),b,a,'chat','attiva',now(),null,1,1);
assert (select count(*)=1 from agent_session_search(c,a,'attiva','chat',2));
assert (select count(*)=0 from agent_session_search(c,a,'chiusa','',0));
assert (select count(*)=51 from agent_session_search(c,a,'tutti','',0));
raise notice 'OK rollback, cambio numero, conflitto, calendario, paginazione e isolamento';
perform save_agent_lead_line(c,a,m,null,null,cfg);
assert (select agent_id is null from ai_whatsapp_numbers where id=m);
assert (select tools_config->'lead_whatsapp'=cfg from ai_agents_v2);
end $$;
grant select on all tables in schema public to authenticated;
set role authenticated;
do $$
begin
  perform save_agent_lead_line((select company_id from ai_agents_v2),(select id from ai_agents_v2),null,null,null,null);
  raise exception 'missing permission check';
exception when insufficient_privilege then null;
end $$;
`);
 console.log("OK rollback, cambio numero, conflitto, calendario, paginazione e isolamento");
} finally {
 await db.close();
}
