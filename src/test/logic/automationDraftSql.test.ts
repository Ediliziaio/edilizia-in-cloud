// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, expect, it } from "vitest";

const db = new PGlite();
const sql = (name: string) => readFileSync("supabase/migrations/" + name + ".sql", "utf8");
const id = "10000000-0000-0000-0000-000000000001";
const tenant = "10000000-0000-0000-0000-000000000002";
const publish = "select public.publish_automation_draft(id,company_id,updated_at) from automation_flows";
const state = async () => (await db.query(`select version,status,draft_graph is not null as draft,
  (select label from automation_nodes where node_type='action') as label from automation_flows`)).rows[0];

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql as $$select '${tenant}'::uuid$$;
    create table automation_flows(id uuid primary key, company_id uuid, updated_at timestamptz default now(),
      config_json jsonb, version int default 1, status text default 'draft', deleted_at timestamptz, bulk_trigger_config jsonb);
    create table automation_enrollments(flow_id uuid,status text);
    create table automation_nodes(id uuid primary key,flow_id uuid,company_id uuid,node_type text,
      position_x float, position_y float, config_json jsonb default '{}',label text);
    create table automation_connections(id uuid primary key,flow_id uuid,company_id uuid,
      from_node_id uuid,to_node_id uuid,label text);
    create table automation_flow_versions(flow_id uuid,company_id uuid,version int,status text,
      nodes_snapshot jsonb,connections_snapshot jsonb,created_by uuid,unique(flow_id,version));
    insert into automation_flows(id,company_id) values ('${id}','${tenant}');
    insert into automation_nodes(id,flow_id,company_id,node_type,label) values
      (gen_random_uuid(),'${id}','${tenant}','trigger','T'),(gen_random_uuid(),'${id}','${tenant}','action','A');
  `);
  const runtime = sql("20260930173612_automation_runtime_guards");
  await db.exec(runtime.slice(runtime.indexOf("create or replace function public.save_automation_graph"),
    runtime.indexOf("for each row execute function public.snapshot_automation_publication();") +
      "for each row execute function public.snapshot_automation_publication();".length));
  await db.exec(sql("20300208100000_automazioni_bozza"));
}, process.env.EIC_SLOW_BUILD === "1" ? 180000 : 30000);
afterAll(() => db.close());

it("isola le bozze, verifica la revisione e annulla una pubblicazione non valida", async () => {
  await expect(db.exec("update automation_flows set status='published'")).rejects.toThrow(/isolati/);
  await db.exec(`
    insert into automation_connections select gen_random_uuid(),a.flow_id,a.company_id,a.id,b.id,null
      from automation_nodes a, automation_nodes b where a.node_type='trigger' and b.node_type='action';
    update automation_flows set status='published';
    update automation_flows set draft_graph=jsonb_build_object(
      'nodes',(select jsonb_agg(case when node_type='action' then to_jsonb(n)||'{"label":"B"}' else to_jsonb(n) end) from automation_nodes n),
      'connections','[]'::jsonb);
  `);
  const unchanged = { status:"published", version:1, draft:true, label:"A" };
  expect(await state()).toEqual(unchanged);
  await expect(db.exec(publish.replace("updated_at", "'2000-01-01'"))).rejects.toMatchObject({code:"PT409"});
  await expect(db.exec(publish)).rejects.toThrow(/isolati/);
  expect(await state()).toEqual(unchanged);
  await db.exec(`update automation_flows set draft_graph=jsonb_set(draft_graph,'{connections}',
    (select jsonb_agg(to_jsonb(c)) from automation_connections c));
    insert into automation_enrollments values ('${id}','waiting');`);
  await expect(db.exec(publish)).rejects.toThrow(/esecuzioni in corso/);
  expect(await state()).toEqual(unchanged);
  await db.exec("delete from automation_enrollments");
  await db.exec(publish);
  expect(await state()).toEqual({status:"published",version:2,draft:false,label:"B"});
  await expect(db.exec("update automation_flows set version=3")).rejects.toThrow(/bozza/);
  await db.exec(`update automation_flows set config_json='{"operations_policy":{"mode":"off"}}', version=3`);
  expect(await state()).toMatchObject({status:"published",version:3});
  await db.exec(`insert into automation_enrollments values ('${id}','waiting')`);
  await expect(db.exec("update automation_flows set config_json='{}', version=4")).rejects.toThrow(/approvazione/);
  await db.exec("delete from automation_enrollments");
  await db.exec(`update automation_flows set status='draft', draft_graph=jsonb_build_object(
    'nodes',(select jsonb_agg(to_jsonb(n)) from automation_nodes n),
    'connections',(select jsonb_agg(to_jsonb(c)) from automation_connections c));`);
  await expect(db.exec("update automation_flows set status='published'")).rejects.toThrow(/bozza/);
  await db.exec(publish);
  expect(await state()).toMatchObject({status:"published",draft:false,label:"B"});
  await db.exec("update automation_flows set status='draft'; delete from automation_connections; delete from automation_nodes where node_type='trigger'; update automation_flows set status='published'");
  await db.exec("update automation_flows set status='draft',bulk_trigger_config='{}'; delete from automation_nodes; update automation_flows set status='published'");

});

it("diagnosi limitata all’azienda e ai tempi di pertinenza",async()=>{
  await db.exec(`
    alter table automation_flows add column name text default 'Prova';
    alter table automation_enrollments add column company_id uuid;
    create table automation_execution_log(company_id uuid, flow_id uuid, status text, created_at timestamptz, output_json jsonb);
    create table automation_dead_letter(company_id uuid, flow_id uuid, resolved_at timestamptz);
    create table automation_queue(company_id uuid, flow_id uuid, status text, execute_at timestamptz);
  `);
  await db.exec(sql("20300208120000_automazioni_diagnosi"));
  await db.exec(`
    insert into automation_flows(id,company_id,status,draft_graph) values ('${tenant}','${tenant}','published','{}');
    insert into automation_enrollments(company_id,flow_id,status) values ('${tenant}','${tenant}','waiting');
    insert into automation_execution_log values
      ('${tenant}','${tenant}','error',now(),null),
      ('${tenant}','${tenant}','success',now(),'{"action":"send_notification","recipients":0}'),
      ('${tenant}','${tenant}','error',now()-interval '25 hours',null),
      ('${id}','${tenant}','error',now(),null);
    insert into automation_dead_letter values ('${tenant}','${tenant}',null),('${tenant}','${tenant}',now());
    insert into automation_queue values ('${tenant}','${tenant}','pending',now()-interval '16 minutes'),
      ('${tenant}','${tenant}','pending',now());
  `);
  const query = "select * from automation_diagnostics('"+tenant+"') where flow_id='"+tenant+"'";
  expect((await db.query(query)).rows).toMatchObject([{errors:1,empty_notifications:1,unresolved:1,overdue:1,blocked_draft:true}]);
  expect((await db.query("select * from automation_diagnostics('"+id+"')")).rows).toEqual([]);
});
