import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const read = (path) => readFileSync(path, "utf8");
await db.exec(
  read("scripts/attivita/collaborazione.mjs")
    .split("await db.exec(`")[1]
    .split("`);")[0],
);
await db.exec(`
alter table tasks alter column id set default gen_random_uuid(),add notes text,add completed_at timestamptz;
create table user_roles(user_id uuid,role text);
insert into user_roles values(auth.uid(),'company_admin');
create table orders(id uuid,company_id uuid,deleted_at timestamptz,deposit_paid boolean,current_status_id uuid);
create table order_items(order_id uuid,status text);
create table order_statuses(company_id uuid,id uuid,name text);
insert into order_statuses values(get_effective_company_id(),md5('done')::uuid,'Conclusa');
insert into orders values(md5('order')::uuid,get_effective_company_id(),null,false,null);
`);
await db.exec(
  read("supabase/migrations/20291225170000_commessa_task_rules.sql"),
);
await db.exec(
  read("supabase/migrations/20291225170000_commessa_task_rules.sql"),
);
const count = async (table) =>
  (await db.query("select count(*)::int as n from " + table)).rows[0].n;
await db.exec("set role authenticated;set app.who='staff'");
await assert.rejects(
  db.exec(
    "select order_task_config(get_effective_company_id(),'deposit',true)",
  ),
);
await db.exec("set app.who='admin'");
await assert.rejects(
  db.exec("select order_task_config(md5('B')::uuid,'deposit',true)"),
);
await assert.rejects(db.exec("select order_task_reminders()"));
for (const event of ["material", "deposit", "closed"])
  await db.query(
    "select order_task_config(get_effective_company_id(),$1,true)",
    [event],
  );
await db.exec(`reset role;
update orders set deposit_paid=true,current_status_id=md5('done')::uuid;
insert into order_items select id,'in_magazzino' from orders;
insert into order_items select id,'disponibile' from orders;
insert into orders values(gen_random_uuid(),md5('B')::uuid,null,true,null);
`);
assert.equal(await count("tasks"), 4);
await db.exec(`insert into order_task_rules select get_effective_company_id(),event,auth.uid(),now()-interval '6 days' from unnest(array['late2','late5']) event;
update tasks set due_date=(now() at time zone 'Europe/Rome')::date-5 where order_id is null;
select order_task_reminders();select order_task_reminders();`);
assert.equal(await count("notifications"), 2);
assert.equal(await count("task_refresh_signal"),1);
await db.exec("insert into task_refresh_signal values(md5('B')::uuid,now()); grant select on user_roles to authenticated; set role authenticated;");
assert.equal(await count("task_refresh_signal"),1);
await assert.rejects(db.exec("delete from task_refresh_signal"));
await db.exec("reset role");
await db.exec(read("scripts/attivita/ripristino_regole_commessa.sql"));
assert.equal(await count("tasks"), 4);
await db.close();
console.log(
  "OK regole commessa, due aziende, ruoli, deduplica, solleciti e ripristino",
);
