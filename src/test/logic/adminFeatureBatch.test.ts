import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { it } from "vitest";
it("applica le modifiche solo insieme allo storico e rifiuta selezioni obsolete", async () => {
  const db = new PGlite(),
    id = "00000000-0000-0000-0000-000000000001";
  await db.exec(`create role anon;create role authenticated;create schema auth;
create function auth.uid() returns uuid language sql as $$select '${id}'::uuid$$;
create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;
create type app_role as enum('super_admin');
create type feature_access_level as enum('enabled','preview','disabled');
create function has_role(uuid,app_role) returns boolean language sql as $$select true$$;
create table platform_feature_flags(key text primary key);
insert into platform_feature_flags values ('a'),('b'),('c'),('white_label');
create table company_feature_overrides(id uuid default gen_random_uuid(),company_id uuid,feature_key text,is_enabled boolean,access_level feature_access_level,expires_at timestamptz,override_reason text,override_by uuid,set_by uuid,set_by_email text,updated_at timestamptz,limit_value numeric,price_override numeric,unique(company_id,feature_key));
create table company_flag_audit_log(company_id uuid,changed_by uuid,field_name text,old_value jsonb,new_value jsonb,reason text);`);
  await db.exec(
    readFileSync(
      "supabase/migrations/20291215180000_admin_feature_batch.sql",
      "utf8",
    ),
  );
  const run = (action: string, items: unknown[]) =>
    db.query("select admin_feature_batch_v1($1,$2,'test',$3)", [
      id,
      action,
      JSON.stringify(items),
    ]);
  const get = async () =>
    (
      await db.query(
        "select feature_key as key,id,updated_at::text as updated,is_enabled,expires_at>now() as trial from company_feature_overrides order by key",
      )
    ).rows;
  const items = [{ key: "a" }, { key: "b" }];
  await assert.rejects(run("enable", [...items, { key: "white_label" }]));
  assert.equal((await get()).length, 0);
  await run("trial", items);
  assert.ok((await get()).every((r) => r.trial));
  await assert.rejects(run("trial", await get()));
  await assert.rejects(run("disable", items));
  await run("disable", await get());
  assert.ok((await get()).every((r) => !r.is_enabled));
  await run("reset", await get());
  assert.equal((await get()).length, 0);
  assert.equal(
    (await db.query("select * from company_flag_audit_log")).rows.length,
    6,
  );

  await db.close();
}, 20000);
