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
    await db.exec("set role authenticated");
    await assert.rejects(register(third, "agenda"), /permission denied/);
    await assert.rejects(
      db.query("select * from wa_assistenza_turni"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});
