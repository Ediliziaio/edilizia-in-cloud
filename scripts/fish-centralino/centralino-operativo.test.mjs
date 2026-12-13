import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
test("Registro, filtri, accesso e linee voce", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const company = "00000000-0000-4000-8000-000000000001";
  const other = "00000000-0000-4000-8000-000000000002";
  await db.exec(`
 create role authenticated;create role anon;
 create schema auth;
 create function auth.uid() returns uuid language sql as $$select '${company}'::uuid$$;
 create function public.get_my_company_id() returns uuid language sql as $$select auth.uid()$$;
 create function public.utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
 create function public.has_role(uuid,text) returns boolean language sql as $$select true$$;
 create function public.e_amministratore_di(uuid) returns boolean language sql as $$select $1=public.get_my_company_id() and public.has_role(auth.uid(),'company_admin')$$;
 create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $1=$3$$;
 create table companies(id uuid primary key);
 insert into companies values('${company}'),('${other}');
 create table profiles(id uuid,company_id uuid,first_name text,last_name text,business_name text);
 create table marketing_contacts(id uuid,company_id uuid,first_name text,last_name text);
 create table human_call_logs(id uuid default gen_random_uuid(),company_id uuid,started_at timestamptz,status text,duration_seconds int,contact_id uuid,customer_id uuid,contact_name text,user_name text,direction text,from_number text,to_number text);
 create table ai_conversations_v2(id uuid default gen_random_uuid(),company_id uuid,canale text,agent_id uuid,voice_provider text,direzione text,numero_chiamante text,numero_chiamato text,stato text,durata_secondi int,iniziata_il timestamptz,creato_il timestamptz,contact_id uuid,customer_id uuid,audio_url text,riassunto text,elevenlabs_conversation_id text,sentiment text,costo_crediti numeric);
 create table ai_phone_numbers_v2(id uuid,company_id uuid,numero text,agent_id uuid,attivo boolean,provider text,capacita text[],elevenlabs_phone_id text);
 create table ai_fish_numbers(phone_id uuid,company_id uuid,agent_id uuid,fish_phone_id text,supports_outbound boolean);
 create table virtual_phone_numbers(id uuid default gen_random_uuid(),company_id uuid,phone_number text,is_active boolean,assigned_to uuid,telnyx_phone_id text,capabilities jsonb);
 insert into human_call_logs(company_id,started_at,status,duration_seconds,contact_name)
 select '${company}',now(),'completed',10,'Cliente '||i from generate_series(1,149)i;
 insert into ai_conversations_v2(company_id,canale,creato_il,stato,riassunto)
 values('${company}','voce',now(),'no_risposta','Sopralluogo'),
 ('${company}','voce',now()-interval '2 days','busy','Storica'),('${other}','voce',now(),'busy','Altra azienda');
 insert into virtual_phone_numbers(company_id,phone_number,is_active,telnyx_phone_id,capabilities)
 values ('${company}','01',true,'a','{"voice":true}'),('${company}','02',true,'b','{"sms":true}'),('${other}','03',true,'c','{"voice":true}');
 grant usage on schema auth to authenticated;
 `);
  await db.exec(
    await readFile(
      "supabase/migrations/20291213210000_centralino_operativo.sql",
      "utf8",
    ),
  );
  const history = async (args) =>
    (
      await db.query(
        "select centralino_history('" + company + "'," + args + ") as result",
      )
    ).rows[0].result;
  assert.deepEqual(await history("p_stats=>true,p_today=>true"), {
    total: 150,
    completed: 149,
    seconds: 1490,
    missed: 1,
  });
  assert.equal((await history("p_offset=>100")).length, 51);
  assert.equal((await history("p_outcome=>'missed',p_today=>true")).length, 1);
  assert.equal(
    (await history("p_search=>'storica'"))[0].row.riassunto,
    "Storica",
  );
  assert.equal((await history("p_search=>'altra azienda'")).length, 0);
  await db.exec("set role authenticated");
  const lines = (await db.query(`select * from centralino_lines('${company}')`))
    .rows;
  assert.deepEqual(
    lines.map((l) => l.numero),
    ["01"],
  );
  assert.equal(
    (await db.query(`select * from centralino_lines('${other}')`)).rows.length,
    0,
  );
  const save = (company) =>
    db.query(
      "insert into centralino_line_checks(company_id,line_id,route,channel,passed) values($1,$2,$3,'browser',true)",
      [company, lines[0].line_id, lines[0].route],
    );
  await save(company);
  await assert.rejects(save(other));
  await assert.rejects(
    db.exec("update centralino_line_checks set passed=false"),
  );

  await db.exec(`reset role;create role service_role;
 alter table human_call_logs add column telnyx_session_id text, add column user_id uuid default auth.uid();
 create table user_notification_preferences(user_id uuid,task_assigned_in_app boolean);
 create table notices(id uuid);
 create function create_notification(uuid,uuid,text,text,text,text,uuid,text) returns void language sql as $$insert into public.notices values($7)$$;
 create table tasks(id uuid primary key default gen_random_uuid(),company_id uuid,title text,notes text,created_by uuid,assigned_to uuid,due_date date,priority text,status text);
 insert into ai_phone_numbers_v2(id,company_id,agent_id,attivo,numero) values ('${company}','${company}','${other}',true,'+39020000001');
 insert into ai_fish_numbers values ('${company}','${company}','${other}','provider',true);`);
  await db.exec(
    await readFile(
      "supabase/migrations/20291213220000_centralino_regole.sql",
      "utf8",
    ),
  );
  const metrics = (
    await db.query("select centralino_metrics($1,7) m", [company])
  ).rows[0].m;
  assert.equal(metrics.length, 7);
  assert.equal(metrics.at(-1).total, 150);
  const open = async (at) =>
    (await db.query("select centralino_fish_open($1,$1,$2) ok", [company, at]))
      .rows[0].ok;
  assert.equal(await open("2026-12-14T08:00Z"), true);
  const rule = {
    mode: "office",
    office: "Test",
    weekdays: [1, 2, 3, 4, 5],
    starts: 540,
    ends: 1020,
    holidays: ["2026-12-25"],
    ring_seconds: 20,
    missed_task: true,
  };
  const route = (
    await db.query("select route from centralino_lines($1) where line_id=$1", [
      company,
    ])
  ).rows[0].route;
  const write = (params, v = null) =>
    db.query(
      "select updated_at::text v from centralino_save_rule($1,$1,$2,$3,$4)",
      [company, route, params, v],
    );
  await db.exec("set role authenticated");
  const version = (await write(rule)).rows[0].v;
  await assert.rejects(write(rule));
  await assert.rejects(write({ ...rule, starts: 1020 }, version));
  await assert.rejects(open("2026-12-14T08:00Z"));
  await db.exec("reset role");
  assert.equal(await open("2026-12-14T07:59Z"), false);
  assert.equal(await open("2026-12-14T08:00Z"), true);
  assert.equal(await open("2026-12-14T16:00Z"), false);
  assert.equal(await open("2026-12-25T10:00Z"), false);
  assert.equal(await open("2026-07-06T07:00Z"), true);
  const next = (
    await write({ ...rule, starts: 1320, ends: 360, weekdays: [5] }, version)
  ).rows[0].v;
  assert.equal(await open("2026-12-19T02:00Z"), true);
  assert.equal(await open("2026-12-19T06:00Z"), false);
  const paused = (await write({ ...rule, mode: "paused" }, next)).rows[0].v;
  assert.equal(await open("2026-12-14T08:00Z"), false);
  await db.exec(`insert into human_call_logs(company_id,started_at,direction,from_number,to_number,status,telnyx_session_id)
 select '${company}',now(),'inbound','+39020000004','+39020000001','no_answer','event-1' from generate_series(1,2);
 insert into ai_conversations_v2(company_id,canale,creato_il,direzione,numero_chiamante,numero_chiamato,stato)
 values('${company}','voce',now(),'outbound','+39020000004','+39020000001','busy'),
 ('${company}','voce',now(),'inbound',null,'+39020000001','busy');`);
  await db.exec(`insert into human_call_logs(company_id,user_id,direction,from_number,to_number,status)
    values('${company}','${other}','inbound','+39020000004','+39020000001','no_answer')`);
  assert.equal((await db.query("select * from notices")).rows.length, 1);
  assert.equal((await db.query("select * from tasks")).rows.length, 1);
  await db.exec(`insert into user_notification_preferences values('${company}',false);
    insert into ai_conversations_v2(company_id,canale,creato_il,direzione,numero_chiamante,numero_chiamato,stato)
    values('${company}','voce',now(),'inbound','+39020000004','+39020000001','busy');`);
  assert.equal((await db.query("select * from tasks")).rows.length, 2);
  assert.equal((await db.query("select * from notices")).rows.length, 1);
  await write({ ...rule, mode: "closed", missed_task: false }, paused);
  assert.equal(await open("2026-12-14T08:00Z"), false);
  assert.equal(await open("2026-12-25T10:00Z"), true);
  await db.exec(`insert into human_call_logs(company_id,direction,from_number,to_number,status)
    values('${company}','inbound','+39020000004','+39020000001','no_answer');
    update ai_fish_numbers set fish_phone_id='changed';`);
  assert.equal((await db.query("select * from tasks")).rows.length, 2);
  assert.equal(await open("2026-12-25T10:00Z"), false);
});
