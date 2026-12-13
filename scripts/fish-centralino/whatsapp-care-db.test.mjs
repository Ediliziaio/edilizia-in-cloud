import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
test("Assistenza WhatsApp · isolamento, duplicati, presa in carico e chiusura", async () => {
  const db = new PGlite();
  const [company, line, contact, first, next, third, other] = Array.from(
    { length: 7 },
    () => crypto.randomUUID(),
  );
  try {
    await db.exec(`create role authenticated;create role anon;create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql as $$select '${contact}'::uuid$$;
create function public.get_my_company_id() returns uuid language sql as $$select '${company}'::uuid$$;
create function public.has_role(uuid,text) returns boolean language sql as $$select true$$;
 create function public.e_amministratore_di(uuid) returns boolean language sql as $$select $1=public.get_my_company_id() and public.has_role(auth.uid(),'company_admin')$$;
create function public.utente_bloccato() returns boolean language sql as $$select false$$;
create function public.utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
create table companies(id uuid primary key);insert into companies values('${company}');
create table ai_whatsapp_numbers(id uuid primary key,company_id uuid,purpose text,deleted_at timestamptz);
insert into ai_whatsapp_numbers values('${line}','${company}','assistenza',null),('${other}','${other}','assistenza',null);
create table marketing_contacts(id uuid primary key);insert into marketing_contacts values('${contact}');
create table whatsapp_messages(id uuid primary key,company_id uuid default '${company}',wa_number_id uuid default '${line}',contact_id uuid default '${contact}',direction text default 'inbound',created_at timestamptz default now(),wa_message_id text);
insert into whatsapp_messages(id) values ('${first}'),('${next}'),('${third}');
create table support_tickets(assigned_to uuid,id uuid primary key default gen_random_uuid(),company_id uuid,contact_id uuid,titolo text,descrizione text,urgenza text,categoria text,source text,channel_msg_id text,stato text default 'aperto',created_at timestamptz default now(),updated_at timestamptz,resolved_at timestamptz);
create table profiles(id uuid,company_id uuid,deleted_at timestamptz,is_blocked boolean);
create table user_roles(user_id uuid,role text);
create table user_notification_preferences(user_id uuid,task_assigned_in_app boolean);
`);
    await db.exec(
      await readFile(
        "supabase/migrations/20291213233000_whatsapp_assistenza_prudente.sql",
        "utf8",
      ),
    );
    const register = async (id, topic, auto = true) =>
      (
        await db.query("select wa_assistenza_registra($1,$2,$3) ok", [
          id,
          topic,
          auto,
        ])
      ).rows[0].ok;
    const pending = async (id = line) =>
      (await db.query("select * from wa_assistenza_coda_admin($1)", [id])).rows;
    await db.query(
      "update whatsapp_messages set created_at=now()-interval '2 minutes' where id=$1",
      [first],
    );
    assert.equal(await register(first, "agenda"), true);
    assert.equal(await register(first, "agenda"), false);
    const [row] = await pending();
    assert.equal(row.state, "pending");
    assert.equal(row.ownership, "free");
    const act = (action, id = first) =>
      db.query("select * from wa_assistenza_coda_admin($1,$2,$3,$4)", [
        line,
        row.ticket,
        id,
        action,
      ]);
    await assert.rejects(act("delete"), /Azione non valida/);
    await act("take");
    assert.equal((await pending())[0].ownership, "mine");
    await db.exec(
      `create or replace function auth.uid() returns uuid language sql as $$select '${other}'::uuid$$;`,
    );
    assert.equal((await pending())[0].ownership, "other");
    for (const action of ["take", "release", "close"])
      await assert.rejects(act(action), /Aggiornare/);
    await db.exec(
      `create or replace function auth.uid() returns uuid language sql as $$select '${contact}'::uuid$$;`,
    );
    await act("release");
    assert.equal((await pending())[0].ownership, "free");
    await assert.rejects(pending(other), /Accesso negato/);
    assert.equal(await register(next, "reclamo"), false);
    assert.equal((await pending()).length, 1);
    assert.equal((await pending())[0].urgent, true);
    const close = (id) =>
      db.query("select * from wa_assistenza_coda_admin($1,$2,$3)", [
        line,
        row.ticket,
        id,
      ]);
    await assert.rejects(close(first), /Aggiornare/);
    const thanks = crypto.randomUUID();
    await db.query(
      "insert into whatsapp_messages(id,created_at) values ($1,now()+interval '1 second')",
      [thanks],
    );
    assert.equal(await register(thanks, "grazie"), false);
    assert.equal((await pending())[0].subject, "reclamo");
    assert.equal((await pending())[0].topic, "grazie");
    await close(thanks);
    assert.deepEqual(await pending(), []);
    assert.equal(await register(third, "preventivo", false), false);
    assert.equal((await pending())[0].state, "review");
    const urgent = crypto.randomUUID();
    await db.query(
      "insert into whatsapp_messages(id,direction) values ($1,'inbound'),(gen_random_uuid(),'outbound')",
      [urgent],
    );
    assert.equal(await register(urgent, "urgenza"), false);
    assert.equal((await pending())[0].urgent, true);
    await db.exec(`
      create function auth.role() returns text language sql as $$select 'service_role'$$;
      create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select true$$;
      alter table ai_whatsapp_numbers add column stato text default 'active', add column operational_settings jsonb default '{"bot_enabled":true}';
      alter table whatsapp_messages add column to_phone text,add column from_phone text default '393401234567',add column metadata jsonb,add column message_type text default 'text',add column read_at timestamptz,add column delivered_at timestamptz,add column delivery_status text;
      alter table marketing_contacts add column company_id uuid default '${company}',add column phone text default '3401234567',add column deleted_at timestamptz,add column opt_out boolean,add column optout_whatsapp boolean,add column opt_out_at timestamptz,add column unsubscribed boolean,add column first_name text default 'Luca',add column last_name text,add column customer_profile_id uuid default '${contact}';
      alter table profiles add column first_name text,add column last_name text;
      insert into profiles(id,company_id,first_name) values ('${contact}','${company}','Anna'), ('${other}','${company}','Marco');
      insert into user_roles values ('${contact}','company_admin'),('${other}','company_staff');
      create table orders(id uuid,company_id uuid,customer_id uuid,description text,order_code text,deleted_at timestamptz);
      insert into orders values ('${first}','${company}','${contact}','Via Roma','A1',null);
      create table tickets(id uuid,company_id uuid,customer_id uuid,subject text,order_id uuid);
      insert into tickets values ('${next}','${company}','${contact}','Guasto','${first}');
      create table ai_fish_assistance(ticket_id uuid,company_id uuid,customer_id uuid,identity_verified_at timestamptz);
      insert into ai_fish_assistance values ('${next}','${company}','${contact}',now());
      create table marketing_calendars(id uuid,company_id uuid,name text,is_active boolean);
      insert into marketing_calendars values ('${line}','${company}','Agenda',true);
      create table appointments(company_id uuid,contact_id uuid,appointment_date date,appointment_time time,status text,is_completed boolean);
      create function calendar_booking_slots(uuid,date,uuid) returns text[] language sql as $$select array['09:30']$$;
    `);
    for (const file of [
      "20291213234000_whatsapp_presidio",
      "20291213235000_whatsapp_postazione",
    ])
      await db.exec(
        await readFile("supabase/migrations/" + file + ".sql", "utf8"),
      );
    const desk = async (action, args = {}, l = line) =>
      (
        await db.query("select wa_care_desk($1,$2,$3) result", [
          l,
          action,
          JSON.stringify(args),
        ])
      ).rows[0].result;
    const listing = await desk("list");
    assert.equal(listing.total, 1);
    assert.equal(
      (await desk("list", { search: "luca", filter: "urgent" })).total,
      1,
    );
    assert.equal((await desk("list", { page: 1 })).rows.length, 0);
    await assert.rejects(desk("list", {}, other), /Accesso negato/);
    const current = listing.rows[0];
    const ref = { ticket: current.ticket, last: current.last_id };
    assert.equal((await desk("history", ref)).turns.length, 2);
    assert.equal((await desk("context", ref)).calls[0].id, next);
    await assert.rejects(
      desk("link", { ...ref, order: other, verified: true }),
      /Verificare/,
    );
    await desk("link", { ...ref, order: first, call: next, verified: true });
    const day = new Date(Date.now() + 172800000).toISOString().slice(0, 10);
    const pref = { ...ref, day, calendar: line };
    assert.deepEqual(await desk("slots", pref), ["09:30"]);
    await desk("preference", { ...pref, slot: "09:30" });
    await db.exec(
      "create or replace function calendar_booking_slots(uuid,date,uuid) returns text[] language sql as $$select '{}'::text[]$$;",
    );
    await assert.rejects(
      desk("preference", { ...pref, slot: "09:30" }),
      /disponibile/,
    );
    assert.equal(
      (await db.query("select count(*) n from appointments")).rows[0].n,
      0,
    );
    await desk("correct", { ...ref, topic: "lavori" });
    assert.equal((await desk("list")).rows[0].subject, "lavori");
    const [answer] = await desk("draft", {
      topic: "lavori",
      lang: "it",
      site: "Roma",
      expires: day,
      body: "Verifica in ufficio",
    });
    await assert.rejects(desk("approve", { id: answer.id }), /secondo/);
    await desk("assign", { ...ref, owner: other });
    await assert.rejects(
      desk("assign", { ...ref, owner: contact }),
      /responsabile/,
    );
    await db.exec(
      `create or replace function auth.uid() returns uuid language sql as $$select '${other}'::uuid$$;`,
    );
    await desk("approve", { id: answer.id });
    await db.exec(
      "create or replace function public.has_role(uuid,text) returns boolean language sql as $$select false$$;",
    );
    assert.equal((await desk("answers")).length, 1);
    assert.equal((await desk("list")).rows[0].ownership, "mine");
    await assert.rejects(desk("context", ref), /Accesso negato/);
    await desk("release", ref);
    assert.equal((await desk("list")).total, 0);
    await assert.rejects(desk("history", ref), /non disponibile/);
    const recover = async () => {
      await db.exec("update wa_care_inbox set due=now()-interval '10 minutes'");
      return (await db.query("select wa_care_recover() n")).rows[0].n;
    };
    await db.exec(
      'insert into whatsapp_messages(id,metadata) values (gen_random_uuid(),\'{"care_intake":"message"}\')',
    );
    assert.equal(await recover(), 1);
    const lost = crypto.randomUUID();
    await db.query(
      'insert into whatsapp_messages(id,contact_id,metadata) values ($1,null,\'{"care_intake":"message"}\')',
      [lost],
    );
    assert.equal(await recover(), 1);
    assert.equal(
      (
        await db.query(
          "select state from wa_assistenza_turni where message_id=$1",
          [lost],
        )
      ).rows[0].state,
      "review",
    );
    const outgoing = crypto.randomUUID();
    await db.query(
      "insert into whatsapp_messages(id,created_at) values ($1,now()+interval '3 seconds')",
      [outgoing],
    );
    await register(outgoing, "agenda", true);
    await db.query(
      "update wa_assistenza_turni set state='pending',response_text='bozza' where message_id=$1",
      [outgoing],
    );
    const ready = async (text = "bozza") =>
      (
        await db.query("select wa_care_ready($1,$2,$3,$4,$5,$6) ok", [
          company,
          line,
          contact,
          outgoing,
          "393401234567",
          text,
        ])
      ).rows[0].ok;
    assert.equal(await ready(), true);
    assert.equal(await ready("altra promessa"), false);
    await db.exec(
      "insert into whatsapp_messages(id,contact_id,direction,to_phone,created_at) values(gen_random_uuid(),null,'outbound','393401234567',now()+interval '4 seconds')",
    );
    assert.equal(await ready(), false);
    assert.equal(await recover(), 0);
    await db.exec(
      'insert into whatsapp_messages(id,metadata) values (gen_random_uuid(),\'{"care_intake":"stop"}\')',
    );
    const allowed = async (number) =>
      (await db.query("select wa_care_consent($1,$2) ok", [company, number]))
        .rows[0].ok;
    assert.equal(await allowed("3401234567"), false);
    assert.equal(await allowed("+393401234567"), false);
    assert.equal(await allowed("+393401234569"), true);
    // Simulate a CRM failure after the independent consent block committed.
    await db.exec(
      "alter table marketing_contacts add constraint simulate_unavailable check (optout_whatsapp is not true)",
    );
    assert.equal(await recover(), 0);
    assert.equal(await allowed("3401234567"), false);
    assert.equal(
      (await db.query("select issue from wa_care_inbox where stop")).rows[0]
        .issue,
      "database",
    );
    await db.exec(
      "alter table marketing_contacts drop constraint simulate_unavailable",
    );
    assert.equal(
      (await db.query("select wa_care_consent($1,'3401234567') ok", [other]))
        .rows[0].ok,
      true,
    );
    assert.equal(await recover(), 1);
    assert.equal(
      (await db.query("select optout_whatsapp from marketing_contacts")).rows[0]
        .optout_whatsapp,
      true,
    );
    await db.exec("set role authenticated");
    await assert.rejects(register(third, "agenda"), /permission denied/);
    await assert.rejects(allowed("3401234567"), /permission denied/);
    await assert.rejects(
      db.query("select * from wa_care_block"),
      /permission denied/,
    );
    await assert.rejects(
      db.query("select wa_care_recover()"),
      /permission denied/,
    );
    await assert.rejects(
      db.query("select * from wa_assistenza_turni"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});
