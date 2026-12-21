import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const uuid = (n) =>
  "'00000000-0000-0000-0000-" + String(n).padStart(12, "0") + "'";
await db.exec(`create role authenticated;create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select current_setting('app.uid')::uuid $$;
create table profiles(id uuid,company_id uuid);
create table company_uffici(id uuid,company_id uuid,attivo boolean);
create table ufficio_membri(ufficio_id uuid,company_id uuid,profile_id uuid);
create table task_saved_views(company_id uuid,user_id uuid,is_shared boolean default false);
alter table task_saved_views enable row level security;
grant usage on schema auth to authenticated;
grant select on all tables in schema public to authenticated;
insert into profiles values (${uuid(1)},${uuid(9)}),(${uuid(2)},${uuid(9)}),(${uuid(3)},${uuid(8)});
insert into company_uffici values(${uuid(6)},${uuid(9)},true);
insert into ufficio_membri values(${uuid(6)},${uuid(9)},${uuid(1)});`);
await db.exec(
  readFileSync(
    "supabase/migrations/20291225140000_task_viste_destinatari.sql",
    "utf8",
  ),
);
await db.exec(`insert into task_saved_views(company_id,user_id,shared_profile,shared_office) values
(${uuid(9)},${uuid(5)},${uuid(1)},null),(${uuid(9)},${uuid(5)},${uuid(3)},null),(${uuid(9)},${uuid(5)},null,${uuid(6)});
set role authenticated;`);
for (const [id, n] of [
  [1, 2],
  [2, 0],
  [3, 0],
  [1, 1],
]) {
  if (n === 1)
    await db.exec(
      "reset role;update company_uffici set attivo=false;set role authenticated",
    );
  await db.exec("set app.uid=" + uuid(id));
  assert.equal(
    (await db.query("select * from task_saved_views")).rows.length,
    n,
  );
}
await db.exec(
  "reset role;" + readFileSync("scripts/attivita/ripristino_viste.sql", "utf8"),
);
await db.close();
console.log("Viste OK");
