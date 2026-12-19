// @vitest-environment node
import {it,expect} from "vitest";
import {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";
import {oraRoma,regolaCampo,visibili} from "@/components/opportunities/regolePopup";

it("conserva la sequenza e richiede la potenza solo quando applicabile",()=>{
 const padre={id:"p",field_type:"select",name:"Impianto esistente"};
 const figlio={id:"f",field_type:"number",name:"Potenza",anagrafica:{pipeline:"fotovoltaico",dipendeDa:padre.name,obbligatorioIn:"visita"}};
 expect(regolaCampo(figlio).pipeline).toBe("fotovoltaico");
 expect(visibili([padre,figlio],{p:"No"},"visita")).toHaveLength(1);
 expect(visibili([padre,figlio],{p:"Sì"},"visita")[1].is_required).toBe(true);
 expect(visibili([padre,figlio],{p:"Sì"},"nuovo")[1].is_required).toBe(false);
});
it("i richiami seguono la mezzanotte italiana anche in ora legale",()=>{
 expect(oraRoma(Date.parse("2026-06-30T22:15:00Z"))).toEqual(["2026-07-01","00:15"]);
 expect(oraRoma(Date.parse("2026-12-13T23:15:00Z"))).toEqual(["2026-12-14","00:15"]);
});
it("transazione del popup, conflitto, azienda errata, spostamento e chiusura",async()=>{
 const migration=readFileSync("supabase/migrations/20291215104500_richiami_attivita_appunti.sql","utf8");
 const followup=readFileSync("supabase/migrations/20291215105500_agenda_followup.sql","utf8");
 const db=new PGlite();
 try{
 await db.exec(`create role anon;
create role authenticated;
create schema auth;
create schema cron;
create function cron.schedule(text,text,text) returns int language sql as $$select 1$$;
create table marketing_contacts(id uuid);
create table tasks(id uuid primary key,company_id uuid,opportunity_id uuid,contact_id uuid,title text,assigned_to uuid,due_date date,created_by uuid,status text default 'da_fare',completed_at timestamptz);
create table marketing_contact_notes(id uuid primary key,company_id uuid,contact_id uuid,opportunity_id uuid,content text,created_by uuid,automatica boolean);
create table user_notification_preferences(user_id uuid,task_due_soon_in_app boolean,task_overdue_in_app boolean);
create table notifications(id uuid default gen_random_uuid(),is_read boolean default false,is_dismissed boolean default false,created_at timestamptz default now(),company_id uuid,user_id uuid,type text,title text,body text,entity_type text,entity_id uuid,action_url text);
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create table public.profiles(id uuid,company_id uuid,first_name text,last_name text);
create table public.marketing_opportunities(id uuid,company_id uuid,contact_id uuid,deleted_at timestamptz,next_action text,next_action_date date,name text,status text default 'open',created_by uuid default auth.uid(),assigned_to uuid default auth.uid(),created_at timestamptz default now());
create table companies(id uuid primary key);
create function get_user_company_id(uuid) returns uuid language sql as $$select null::uuid$$;
create function e_amministratore_di(uuid) returns boolean language sql as $$select false$$;
create table public.call_logs(id uuid primary key,company_id uuid,contact_id uuid,user_id uuid,outcome text,notes text,started_at timestamptz,duration_sec int,commercial_opportunity_id uuid);
${migration}
insert into profiles values(auth.uid(),auth.uid(),'Test','Unico');
insert into marketing_opportunities values(gen_random_uuid(),auth.uid(),gen_random_uuid(),null,'Richiamare (tel) · 11:20 · Test Unico',current_date+3,'Storico');
${followup}
${readFileSync("supabase/migrations/20291215151000_regole_richiami_amministratore.sql","utf8")}
do $$begin
assert recupera_richiami_crm(gen_random_uuid())=0;
assert recupera_richiami_crm(auth.uid())=1;
assert recupera_richiami_crm(auth.uid())=0;
assert (select count(*)=1 from tasks where callback_label like '%Test Unico');
end $$;
delete from tasks;
delete from marketing_opportunities;
delete from profiles;
do $$
declare c uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); id1 uuid:=gen_random_uuid(); a text;
begin
insert into profiles values(auth.uid(),c,'Elisa','Villa');
insert into marketing_opportunities values(o,c,r,null,'Preventivo',null,'Lavori');
a:=esito_opportunita(c,o,r,id1,'Preventivo',null,'callback','Appunto',current_date+1,'10:00',auth.uid());
assert a='Richiamare (tel) · 10:00 · Elisa Villa',a;
begin
perform esito_opportunita(c,o,r,id1,a,current_date+1,'callback','Appunto',current_date+2,'12:00',auth.uid());
assert false;
exception when unique_violation then null;end;
assert (select next_action_date from marketing_opportunities)=current_date+1;
begin
perform esito_opportunita(c,o,r,gen_random_uuid(),'old',null,'answered','',null,null,null);
assert false;
exception when raise_exception then null;end;
begin
perform esito_opportunita(gen_random_uuid(),o,r,gen_random_uuid(),a,current_date+1,'complete','',null,null,null);
assert false;
exception when raise_exception then null;end;
a:=esito_opportunita(c,o,r,gen_random_uuid(),a,current_date+1,'schedule','',current_date+2,'10:30',auth.uid());
assert (select next_action_date from marketing_opportunities)=current_date+2;
assert (select count(*) from tasks)=1;
assert (select title='Richiamare alle 10:30 · Lavori' and due_date=current_date+2 and assigned_to=auth.uid() and callback_label=a from tasks);
assert (select content like '%Appunto' and opportunity_id=o and contact_id=r and created_by=auth.uid() and not automatica from marketing_contact_notes);
assert (select count(*) from marketing_contact_notes)=1;
perform esito_opportunita(c,o,r,gen_random_uuid(),a,current_date+2,'complete','',null,null,null);
assert (select next_action from marketing_opportunities) is null;
assert (select count(*) from call_logs)=1;
assert (select status='completata' from tasks);
a:=esito_opportunita(c,o,r,gen_random_uuid(),null,null,'schedule','Richiamo nuovo',current_date+1,'12:00',auth.uid());
update tasks set due_date=current_date+3 where status='da_fare';
assert (select next_action_date=current_date+3 from marketing_opportunities);
update tasks set callback_at=now()+interval '8 minutes',due_date=((now()+interval '8 minutes') at time zone 'Europe/Rome')::date where status='da_fare';
perform avvisa_richiami_crm();
perform avvisa_richiami_crm();
assert (select count(*) from notifications)=1;
perform rinvia_richiamo(c,(select id from notifications));
assert (select is_read from notifications);
assert (select callback_at=now()+interval '38 minutes' from tasks where status='da_fare');
begin
 perform rinvia_richiamo(c,(select id from notifications));
 raise exception 'doppio rinvio';
exception when others then assert sqlerrm='Avviso superato',sqlerrm; end;
update tasks set callback_at=now()-interval '12 minutes',due_date=((now()-interval '12 minutes') at time zone 'Europe/Rome')::date where status='da_fare';
perform avvisa_richiami_crm();
perform avvisa_richiami_crm();
assert (select count(*) from notifications where type='task_overdue')=1;
update tasks set status='completata' where status='da_fare';
assert (select next_action is null and next_action_date is null from marketing_opportunities);
assert (select count(*) from marketing_contact_notes)=2;
perform esito_opportunita(c,o,r,gen_random_uuid(),null,null,'answered','Confermato sopralluogo',null,null,null);
assert (select count(*) from marketing_contact_notes where opportunity_id=o and content like '%Confermato sopralluogo')=1;
assert (select count(*) from tasks)=2;
assert (select count(*) from call_logs)=2;
perform esito_opportunita(c,o,r,gen_random_uuid(),null,null,'no_answer','Riprovo',current_date+3,'15:00',auth.uid(),30);
assert (select count(*) from call_logs where outcome='no_answer')=1;
assert (select count(*) from marketing_contact_notes where callback_source='chiamata' and content like '%Riprovo')=1;
assert (select callback_minutes=30 from tasks where status='da_fare');
assert (select max(callback_moves)>=1 from tasks);
assert (select bool_and(commercial_opportunity_id=o) from call_logs);
update marketing_opportunities set created_at=now()-interval '2 hours';
update call_logs set started_at=now()-interval '105 minutes' where outcome='no_answer';
insert into marketing_opportunities(id,company_id,contact_id) values(gen_random_uuid(),c,r);
insert into call_logs(id,company_id,contact_id,outcome,started_at) values(gen_random_uuid(),c,r,'answered',now()-interval '1 hour');
assert (select totale=2 and tentati=1 and risposte=1 and primo=15 and media=120 and mediana=120 and entro_ora=0 from tempi_risposta_crm(c));
assert (select totale=0 and media is null from tempi_risposta_crm(gen_random_uuid()));

end $$;`);
 const {rows}=await db.query("select notes from call_logs where commercial_opportunity_id is not null");
 expect(rows).toHaveLength(3);
 }finally{await db.close()}
},30000);
