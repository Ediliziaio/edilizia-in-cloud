import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
const migration = (name) =>
  readFile(
    new URL("../../supabase/migrations/" + name + ".sql", import.meta.url),
    "utf8",
  );
const A = "11111111-1111-4111-8111-111111111111",
  B = "22222222-2222-4222-8222-222222222222",
  C = "33333333-3333-4333-8333-333333333333";
test("Telefonia, coda e riepiloghi con permessi reali PostgreSQL", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;
 create schema auth;create function auth.uid() returns uuid language sql as $$select current_setting('app.uid')::uuid$$;
 create function utente_bloccato() returns boolean language sql as $$select false$$;
 create function utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
 create function has_role(uuid,text) returns boolean language sql as $$select $1='${A}'$$;
 create function callcenter_operatori_ammessi(uuid,uuid) returns uuid[] language sql as $$select array['${A}'::uuid]$$;
 create table companies(id uuid primary key,name text);
 create table marketing_contacts(country text,id uuid primary key,company_id uuid,first_name text,last_name text,company_name text,phone text,source text,created_at timestamptz,deleted_at timestamptz,call_center_id uuid,assigned_to uuid,opt_out bool,optout_call bool,ricontatta_dopo timestamptz);
 create table marketing_opportunities(company_id uuid,id uuid,contact_id uuid,status text,stage_id uuid,deleted_at timestamptz,next_action_date date,next_action text,updated_at timestamptz);
 create table marketing_pipeline_stages(id uuid,name text);
 create table appointments(company_id uuid,contact_id uuid,opportunity_id uuid,is_blocked_slot bool,status text,cancelled_at timestamptz,appointment_date date);
 create table ai_agent_conversations(id uuid default gen_random_uuid(),company_id uuid,agent_id uuid,agent_v2_id uuid,contact_id uuid,status text,call_direction text,metadata jsonb,duration_seconds int,started_at timestamptz default now(),elevenlabs_conversation_id text,appointment_created bool);
 create table internal_call_logs(like ai_agent_conversations including defaults,caller_phone text);
 create table human_call_logs(like ai_agent_conversations including defaults,ended_at timestamptz);
 create table call_logs(company_id uuid,id uuid default gen_random_uuid(),contact_id uuid,outcome text,started_at timestamptz,duration_sec int,richiamo_il date);
 create table ai_conversations_v2(id uuid,company_id uuid,contact_id uuid,voice_provider text,canale text,stato text,durata_secondi int,iniziata_il timestamptz,risposta_il timestamptz,creato_il timestamptz,elevenlabs_conversation_id text);
 create table passaggi_chiamata(id uuid,company_id uuid,contact_id uuid,creato_il timestamptz,stato text);
 create table virtual_phone_numbers(id uuid,company_id uuid,is_active bool,capabilities jsonb,phone_number text,telnyx_phone_id text);
 create table ai_phone_numbers_v2(id uuid,numero text,provider text,capacita text[],company_id uuid,agent_id uuid,attivo bool,elevenlabs_phone_id text);
 create table ai_fish_numbers(agent_id uuid,fish_phone_id text,supports_outbound bool,company_id uuid,phone_id uuid);
 create table centralino_line_checks(channel text,route text,company_id uuid,line_id uuid,passed bool,checked_at timestamptz);
 create table ai_agents_v2(company_id uuid,tipo text,stato text);
 create table ai_credit_usage(company_id uuid,duration_sec int,cost_real_total numeric,cost_billed_total numeric,margin_total numeric,created_at timestamptz);
 create table ai_credits(company_id uuid,total_available_eur numeric,calls_blocked bool);
 create table centralino_missed(company_id uuid,created_at timestamptz);
 insert into companies values('${A}','Demo');
 insert into marketing_contacts(id,company_id,phone,created_at,assigned_to) values('${C}','${A}','123456',now(),'${A}');
 grant usage on schema auth to authenticated; grant select on marketing_contacts to authenticated;
 set app.uid='${A}';`);
    const base = await migration("20281118201000_dashboard_call_center_fasi");
    await db.exec(
      base.slice(
        0,
        base.indexOf("create or replace function public.get_callcenter_numeri"),
      ),
    );
    const previous=await migration("20261110165759_fish_crm_live_trial");
    await db.exec(previous.match(/CREATE FUNCTION public\.fish_customer_phone[\s\S]*?\$\$;/)[0]);
    const sql = await migration("20300208153000_centralino_affidabilita");
    await db.exec(sql);
    await db.exec(sql);
    const one = async (s, params = []) =>
      Object.values((await db.query("select " + s, params)).rows[0])[0];
    const event = (id, event, data = {}) =>
      one("centralino_evento($1,$2,$3)", [id, event, JSON.stringify(data)]);
    const init = {
      company: A,
      agent: B,
      sip: "demo",
      metadata: { agent_type: "v2" },
    };
    assert.equal((await event("a", "call.initiated", init)).command, "answer");
    await event("a", "sent", { command: "answer" });
    assert.equal((await event("a", "call.initiated", init)).command, null);
    assert.equal((await event("a", "call.answered")).command, "transfer");
    await event("a", "error", {
      command: "transfer",
      fault: "transfer_http_503",
    });
    assert.equal(await one("status from ai_agent_conversations"), "failed");
    await event("a", "sent", { command: "transfer" });
    assert.equal(await one("status from ai_agent_conversations"), "ringing");
    await event("a", "call.bridged");
    assert.equal(await one("status from ai_agent_conversations"), "active");
    await event("a", "call.hangup", { status: "completed", seconds: 23 });
    await event("a", "call.answered");
    assert.equal(
      await one(
        "count(*)::int from ai_agent_conversations where status='completed' and duration_seconds=23",
      ),
      1,
    );
    await event("b", "call.hangup", { status: "completed", seconds: 3 });
    assert.equal((await event("b", "call.initiated", init)).command, null);
    assert.equal(
      await one(
        "count(*)::int from ai_agent_conversations where status='no_answer'",
      ),
      1,
    );
    assert.equal(
      await one("count(*)::int from centralino_registro($1)", [A]),
      2,
    );
    assert.equal(await one("count(*)::int from centralino_supervisione()"), 1);
    const take = () => one("centralino_prendi($1,$2,null,'123456')", [A, C]);
    await db.exec("set role authenticated");
    assert.equal(await take(), true);
    await db.exec(`set app.uid='${B}'`);
    assert.equal(await take(), false);
    await assert.rejects(one("count(*) from centralino_supervisione()"));
    await assert.rejects(event("a", "call.answered"));
    await db.exec(`reset role; delete from centralino_prese; insert into marketing_opportunities(company_id,contact_id,status,next_action,next_action_date) values('${A}','${C}','open','richiamare',current_date-2);
 insert into call_logs(company_id,contact_id,outcome,started_at) values('${A}','${C}','wrong_number',now());`);
    assert.equal(await take(), false);
    await db.exec(
      "update call_logs set outcome='callback',richiamo_il=current_date-1;insert into appointments select company_id,id,null::uuid,false,null,null::timestamptz,current_date-4 from marketing_contacts",
    );
    assert.equal(await take(), true);
    await db.exec(
      "delete from centralino_prese;update appointments set appointment_date=current_date+1",
    );
    assert.equal(await take(), false);
    await db.exec(
      "delete from appointments;update marketing_contacts set optout_call=true",
    );
    assert.equal(await take(), false);
    await db.exec("update marketing_contacts set phone='+390000000001'");
    const excluded=()=>one("centralino_escluso($1,'+390000000001',false)",[A]);
    assert.equal(await excluded(),true);
    await db.exec("update marketing_contacts set optout_call=false");
    assert.equal(await excluded(),false);
    await db.exec("update call_logs set outcome='wrong_number'");
    assert.equal(await excluded(),true);
  } finally {
    await db.close();
  }
});
