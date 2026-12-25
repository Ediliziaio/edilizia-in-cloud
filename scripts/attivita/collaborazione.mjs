import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
await db.exec(`
create role authenticated; create role anon; create schema auth;
create function auth.uid() returns uuid language sql as $$select md5(current_setting('app.who'))::uuid$$;
create function get_effective_company_id() returns uuid language sql as $$select md5('A')::uuid$$;
create function utente_bloccato() returns boolean language sql as $$select false$$;
create function utente_sola_lettura(uuid) returns boolean language sql as $$select current_setting('app.who')='reader'$$;
create function utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
create function e_amministratore_di(uuid) returns boolean language sql as $$select current_setting('app.who')='admin'$$;
create function get_internal_chat_profiles(uuid) returns table(id uuid,roles text[]) language sql as $$select md5(n)::uuid,array['company_staff'] from unnest(array['admin','staff','reader']) n$$;
create table profiles(id uuid,company_id uuid,is_blocked boolean,deleted_at timestamptz);
insert into profiles select id,get_effective_company_id(),false,null from get_internal_chat_profiles(null);
create table tasks(id uuid primary key, company_id uuid,assigned_to uuid,created_by uuid,title text,order_id uuid,due_date date,status text,priority text,category text);
create table company_task_statuses(company_id uuid,value text,stage text);
create table task_comments(id uuid primary key,task_id uuid,user_id uuid,created_at timestamptz default now(),content text,notify_ids uuid[] default '{}',mention_user_id uuid,reply_to uuid);
create table task_checklist_items(id uuid primary key,task_id uuid,is_completed boolean);
create table task_attachments(task_id uuid,company_id uuid,mime_type text);
create table task_dependencies(task_id uuid,depends_on_id uuid);
create table notifications(company_id uuid,user_id uuid,type text,title text,body text,action_url text);
insert into tasks values(md5('parent')::uuid,get_effective_company_id(),md5('staff')::uuid,md5('admin')::uuid,'Sopralluogo',null,null,'da_fare');
insert into task_comments(id,task_id,user_id,content) select md5('msg')::uuid,id,assigned_to,'Misura' from tasks;
grant usage on schema auth to authenticated;
grant select,insert,update on all tables in schema public to authenticated;
alter table tasks enable row level security;
create policy team on tasks for all to authenticated using (company_id=get_effective_company_id() and (e_amministratore_di(company_id) or assigned_to=auth.uid()));
set app.who='admin';`);
const migration = readFileSync(
  "supabase/migrations/20291224120000_attivita_collaborazione.sql",
  "utf8",
);
const rollback = readFileSync(
  "scripts/attivita/ripristino_collaborazione.sql",
  "utf8",
);
await db.exec(
  "alter table task_comments enable row level security;create policy parent on task_comments using(exists(select from tasks where tasks.id=task_id));create publication supabase_realtime;",
);
await db.exec(migration);
const published = async () =>
  (
    await db.query(
      "select * from pg_publication_tables where pubname='supabase_realtime' and tablename='task_comments'",
    )
  ).rows.length;
assert.equal(await published(), 1);
await db.exec(
  "create trigger task_replies_guard before insert or update on task_comments for each row execute function task_replies_guard()",
);
await db.exec("set role authenticated");
const run = (sql) => db.exec(sql);
const add = (id, kind, person = "staff", ref = null) =>
  run(`insert into task_actions(id,task_id,kind,recipient,reference_id,subject,deadline,blocking)
values(md5('${id}')::uuid,md5('parent')::uuid,'${kind}',md5('${person}')::uuid,${ref ? "md5('" + ref + "')::uuid" : "null"},'Misura','2026-12-20',${kind === "delegate"})`);
const close = () =>
  run("update tasks set status='completata' where id=md5('parent')::uuid");
// Simulazione sequenziale. Il rollback isola la prova dal collaudo successivo.
await run("begin; reset role; create or replace function public.get_effective_company_id() returns uuid language sql as $$select md5(case when current_setting('app.who')='other' then 'B' else 'A' end)::uuid$$; set role authenticated;");
await add("member", "invite");
await add("change", "watch");
await add("read-job", "request");
await run("set app.who='staff'");
await add("reply-job", "answer", "admin", "read-job");
await add("read-message", "ack", "staff", "msg");
await add("read-thread", "read", "staff");
const countActions = async () => (await db.query("select count(*)::int as n from task_actions")).rows[0].n;
assert.equal(await countActions(), 6);
await run("set app.who='other'");
assert.equal(await countActions(), 0);
await run("set app.who='reader'");
assert.equal(await countActions(), 0);
await run("set app.who='admin'");
assert.equal(await countActions(), 5);
await add("end-role", "remove");
assert.equal((await db.query("select assigned_to=md5('staff')::uuid as unchanged from tasks where id=md5('parent')::uuid")).rows[0].unchanged,true);
await run("rollback");
assert.equal(await countActions(), 0);
console.log("OK quattro identità simulate, due aziende, cambio ruolo, risposta, lettura privata e responsabile invariato");
await assert.rejects(add("bad", "delegate", "outside"));
await assert.rejects(add("bad", "delegate", "staff", "fake"));
await add("first", "delegate", "staff", "msg");
assert.equal(
  (
    await db.query(
      "select attivita_posta(get_effective_company_id(),'delegated') data",
    )
  ).rows[0].data.length,
  1,
);
assert.equal(
  (
    await db.query(
      "select * from task_dependencies where task_id=md5('parent')::uuid and depends_on_id=md5('first')::uuid",
    )
  ).rows.length,
  1,
);
await assert.rejects(add("first", "delegate", "staff", "msg"));
assert.equal((await db.query("select * from tasks")).rows.length, 2);
await assert.rejects(close());
await run("update tasks set status='completata' where id=md5('first')::uuid");
await add("review", "review");
await run("reset role");
await assert.rejects(run(rollback), /Vincoli ancora attivi/);
await run("rollback;set role authenticated;");
await assert.rejects(close());
await assert.rejects(add("fake", "approve", "admin", "review"));
await run("set app.who='staff'");
await assert.rejects(add("forbidden", "delegate", "admin"));
await add("ok", "approve", "admin", "review");
await assert.rejects(add("repeat", "approve", "admin", "review"));
await run("set app.who='admin'");
await add("second", "review");
await run("set app.who='staff'");
await add("no", "reject", "admin", "second");
await run("set app.who='admin'");
await assert.rejects(close());
const resend = (key,recipient) => run(`insert into task_actions(id,task_id,kind,recipient,reference_id,subject) values
(md5('${key}')::uuid,md5('parent')::uuid,'review',md5('${recipient}')::uuid,null,'Misura'),
(md5('withdraw')::uuid,md5('parent')::uuid,'cancel',md5('admin')::uuid,md5('second')::uuid,null)`);
await assert.rejects(resend("bad-review","admin"));
await assert.rejects(close());
await resend("resubmitted","staff");
await assert.rejects(resend("duplicate","staff"));
await assert.rejects(close());
await run("set app.who='staff'");
await add("confirmed","approve","admin","resubmitted");
await run("set app.who='admin'");
await add("evidence", "photo", "admin");
await assert.rejects(close());
await run(
  "insert into task_attachments select md5('parent')::uuid,get_effective_company_id(),'image/jpeg'",
);
await close();
await run("set app.who='reader'");
await assert.rejects(add("readonly", "follow", "reader"));
assert.equal((await db.query("select * from task_actions")).rows.length, 0);
await run("set app.who='admin'");
await add("observer", "watch", "reader");
const mention = (id) =>
  run(
    "insert into task_comments(id,task_id,user_id,content,notify_ids) values(md5('" +
      id +
      "')::uuid,md5('parent')::uuid,auth.uid(),'Messaggio',array[md5('reader')::uuid])",
  );
await mention("a1");
await add("remove", "remove", "reader");
await assert.rejects(mention("a2"));
await run("reset role");
await run(rollback);
assert.equal(await published(), 0);
assert.equal(
  (await db.query("select count(*)::int as n from public.tasks")).rows[0].n,
  2,
);
assert.ok(
  (
    await db.query(
      "select count(*)::int as n from archivio_attivita.task_actions",
    )
  ).rows[0].n > 0,
);
await db.close();
console.log(
  "OK delega, origine, duplicati, isolamento, blocchi e approvazione",
);
