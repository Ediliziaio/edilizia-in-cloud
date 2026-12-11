import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("preserva l'elenco dei backup mancanti per formati vecchi, nuovi e copie incomplete", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema storage;
      create table companies(id uuid primary key,name text,created_at timestamptz,deleted_at timestamptz);
      create table storage.objects(bucket_id text,name text,created_at timestamptz);
      insert into companies select ('ac990000-0000-4000-a000-'||lpad(i::text,12,'0'))::uuid,
        'Test '||i,now()-interval '30 days',case when i=7 then now() end from generate_series(1,8)i;
      update companies set created_at=now() where name='Test 8';
      insert into storage.objects select 'company-exports',id::text||suffix,now()-age from companies
        join (values
          ('Test 1','/2026-12-10-backup.json',interval '1 day'),
          ('Test 2','/2026-12-10/indice.json',interval '1 day'),
          ('Test 3','/2026-12-10-123456789-00000000-0000-4000-a000-000000000001/indice.json',interval '1 day'),
          ('Test 4','/2026-12-10/orders/1.json',interval '1 day'),
          ('Test 5','/2026-12-10-backup.json',interval '20 days')
        ) v(company,suffix,age) on company=name;
      insert into storage.objects values('another-bucket','ac990000-0000-4000-a000-000000000006/2026-12-10-backup.json',now());`);
    const old = readFileSync("supabase/migrations/20290423122200_backup_blocchi_generazioni_immutabili.sql", "utf8");
    await db.exec(old.slice(old.indexOf("create or replace function public.ops_backup_mancanti"),old.indexOf("-- La compressione")));
    const query = "select jsonb_agg(x order by x->>'azienda') result from jsonb_array_elements(public.ops_backup_mancanti($1)) x";
    const before = [];
    for (const days of [0,1,8,31]) before.push((await db.query(query,[days])).rows);
    const candidate = readFileSync(process.env.BACKUP_MONITOR_MIGRATION ?? "supabase/migrations/20290901580000_backup_mancanti_scansione_unica.sql", "utf8");
    await db.exec(candidate); await db.exec(candidate);
    for (const [i,days] of [0,1,8,31].entries()) expect((await db.query(query,[days])).rows).toEqual(before[i]);
    const result = await db.query<{ result: Array<{azienda:string}> }>(query,[8]);
    expect(result.rows[0].result.map(x=>x.azienda)).toEqual(["Test 4","Test 5","Test 6"]);
    const acl = await db.query<{ allowed:boolean }>("select has_function_privilege('authenticated','public.ops_backup_mancanti(integer)','EXECUTE') allowed");
    expect(acl.rows[0].allowed).toBe(false);
  } finally { await db.close(); }
}, 30_000);
