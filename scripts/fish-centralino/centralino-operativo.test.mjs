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
});
