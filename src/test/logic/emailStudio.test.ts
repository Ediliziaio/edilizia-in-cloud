// @vitest-environment node
import { expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { screenAddresses } from "../../../supabase/functions/send-email-campaign/audience";
import { stillEligible } from "../../../supabase/functions/send-email-campaign/policy";

it("versioni private, calendario, link senza parametri e statistiche per nodo",async()=>{
  const db=new PGlite();
  const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
  const [a,b,user,other,campaign,node]=[1,2,3,4,5,6].map(id);
  try{
    await db.exec(`
      create role anon; create role authenticated; create schema auth; grant usage on schema auth to authenticated;
      create table auth.users(id uuid primary key);
      create table companies(id uuid primary key);
      insert into auth.users values ('${user}'),('${other}');
      insert into companies values ('${a}'),('${b}');
      create function auth.uid() returns uuid language sql stable as $$ select current_setting('app.uid')::uuid $$;
      create function public.get_user_company_id(uuid) returns uuid language sql stable as $$ select '${a}'::uuid $$;
      create table email_campaigns(id uuid primary key,company_id uuid,name text,subject text,status text,scheduled_at timestamptz,sent_at timestamptz,sent_count int,json_content jsonb,html_content text);
      create table email_logs(campaign_id uuid,company_id uuid,contact_id uuid,opened_at timestamptz,clicked_at timestamptz);
      create table automation_execution_log(company_id uuid,flow_id uuid,node_id uuid,status text,created_at timestamptz);
      create table automation_trigger_events(company_id uuid,trigger_event text,entity_id uuid,payload jsonb);
      grant select,update on email_campaigns to authenticated;
      grant select on email_logs,automation_execution_log,automation_trigger_events to authenticated;
      insert into email_campaigns values ('${campaign}','${a}','Promo','Oggetto','draft',null,null,200,null,'Prima');
      insert into email_logs select '${campaign}','${a}','${user}',now(),now() from generate_series(1,2);
      insert into automation_execution_log values ('${a}','${campaign}','${node}','success',now()),('${b}','${campaign}','${node}','error',now());
      insert into automation_trigger_events select '${a}','email_clicked','${user}',jsonb_build_object('campaign_id','${campaign}','link_url','https://example.test/posa?private='||i) from generate_series(1,2) i;
    `);
    await db.exec(readFileSync("supabase/migrations/20291214110000_email_studio.sql","utf8"));
    await db.exec(`set role authenticated; set app.uid='${user}';
      update email_campaigns set html_content='Seconda';
      update email_campaigns set html_content='Terza';
      update email_campaigns set status='sent',sent_at='2026-12-10';
    `);
    expect((await db.query("select content from email_studio_items")).rows).toEqual([{content:"Prima"}]);
    await db.exec(`set app.uid='${other}'`);
    expect((await db.query("select content from email_studio_items")).rows).toHaveLength(0);
    expect((await db.query("select clicked::int, opened::int from email_month_results($1,'2026-12-01','2027-01-01')",[a])).rows).toEqual([{clicked:1,opened:1}]);
    expect((await db.query("select destination,clicks::int,contacts::int from email_click_paths($1,$2)",[a,campaign])).rows).toEqual([{destination:"https://example.test/posa",clicks:2,contacts:1}]);
    expect((await db.query("select ok::int,errors::int from flow_step_results($1,$2)",[a,campaign])).rows).toEqual([{ok:1,errors:0}]);
  }finally{await db.close();}
},90000);

it.each([100,1000,10000])("simula %i contatti con duplicati e revoche prima dell'invio",n=>{
  const rows=Array.from({length:n},(_,i)=>({id:String(i),email:i%10===9?"x"+(i-1)+"@example.test":"x"+i+"@example.test"}));
  const {unique,duplicates}=screenAddresses(rows);
  expect(duplicates).toBe(n/10);
  const opted=rows.filter(row=>Number(row.id)%10!==1);
  const remaining=stillEligible(unique,opted,new Map());
  expect(new Set(remaining.map(r=>r.email)).size).toBe(n*0.8);
});

it("una sola presa in carico per due tentativi concorrenti e nessun invio su un’altra azienda",async()=>{
  const db=new PGlite();
  try{
    await db.exec("create table queue(id int,company_id int,status text,updated_at int); insert into queue values (1,1,'scheduled',1),(2,2,'scheduled',1);");
    const claim=async(id:number,version:number)=>db.query("update queue set status='sending' where id=$1 and company_id=1 and status='scheduled' and updated_at=$2 returning id",[id,version]);
    const results=await Promise.all([claim(1,1),claim(1,1),claim(2,1),claim(1,0)]);
    expect(results.flatMap(result=>result.rows)).toEqual([{id:1}]);
    expect((await db.query("select status from queue where company_id=2")).rows).toEqual([{status:"scheduled"}]);
  }finally{await db.close();}
},90000);
