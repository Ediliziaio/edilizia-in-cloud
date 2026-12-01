import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

// PostgreSQL locale: schema e trigger reali della migrazione esistente, senza migrare servizi.
let db: PGlite;
const company = "d2000000-0000-4000-a000-000000000002";
beforeAll(async () => {
  db = new PGlite(); await db.waitReady;
  await db.exec(`create schema auth; create table auth.users(id uuid primary key);
    create table companies(id uuid primary key); create table ai_brain_documents(id uuid primary key);
    insert into companies values ('${company}');`);
  const migration = readFileSync("supabase/migrations/20270201000600_mp07_document_analyzer_audit.sql", "utf8");
  await db.exec(migration.slice(migration.indexOf("CREATE TABLE IF NOT EXISTS public.document_analysis_results"), migration.indexOf("CREATE INDEX IF NOT EXISTS")));
  await db.exec(migration.slice(migration.indexOf("CREATE OR REPLACE FUNCTION public.touch_doc_analysis_updated_at"), migration.indexOf("-- View KPI")));
});
afterAll(async () => { await db.close(); });
beforeEach(async () => { await db.exec("truncate document_analysis_results"); });
// PGlite usa il clock JS in millisecondi: una versione esplicitamente precedente
// evita che il test dipenda da due transazioni avviate entro lo stesso tick.
const insert = () => db.query<{ id: string; version: string }>(`insert into document_analysis_results(company_id,storage_bucket,storage_path,sha256_hash,doc_type,parser_used,status,updated_at)
  values ($1,'documenti-smart','file.pdf','hash','ddt','pending','failed','2026-01-01T00:00:00Z') returning id,updated_at::text as version`, [company]);
const claim = (id: string, version: string) => db.query(`update document_analysis_results set status='processing'
  where id=$1 and company_id=$2 and status='failed' and updated_at=$3::timestamptz returning id,updated_at::text as version`, [id, company, version]);
it("CAS PostgreSQL reale: un solo retry modifica la versione precedente", async () => {
  const { rows: [row] } = await insert();
  const claims = await Promise.all([claim(row.id, row.version), claim(row.id, row.version)]);
  expect(claims.map(r => r.rows.length).sort()).toEqual([0, 1]);
  const { rows: [current] } = await db.query<{ version: string }>("select updated_at::text as version from document_analysis_results");
  expect(current.version).not.toBe(row.version);
});
it("worker vecchio non salva dopo correzione e trigger updated_at", async () => {
  const { rows: [row] } = await insert(); await claim(row.id, row.version);
  const result = await db.query("update document_analysis_results set status='success' where id=$1 and status='processing' and updated_at=$2::timestamptz returning id", [row.id, row.version]);
  expect(result.rows).toHaveLength(0);
});
it("univocità originale impedisce due record per azienda e impronta", async () => {
  await insert(); await expect(insert()).rejects.toMatchObject({ code: "23505" });
});

it("due generazioni con IDENTICO updated_at: solo il nuovo token può scrivere", async () => {
  await db.exec("begin");
  try {
    const oldToken = "b2000000-0000-4000-a000-000000000001", newToken = "b2000000-0000-4000-a000-000000000002";
    const { rows: [first] } = await db.query<{ id: string; version: string }>(`insert into document_analysis_results(company_id,storage_bucket,storage_path,sha256_hash,doc_type,parser_used,status,structured_fields)
      values ($1,'documenti-smart','file.pdf','token-hash','ddt','pending','processing',jsonb_build_object('_analysis_claim',$2::text)) returning id,updated_at::text as version`, [company, oldToken]);
    await db.query("update document_analysis_results set status='failed' where id=$1", [first.id]);
    await db.query("update document_analysis_results set status='processing',structured_fields=jsonb_build_object('_analysis_claim',$2::text) where id=$1", [first.id, newToken]);
    const { rows: [current] } = await db.query<{ version: string }>("select updated_at::text as version from document_analysis_results where id=$1", [first.id]);
    // now() è stabile nella transazione: la collisione è riprodotta, non simulata cambiando il trigger.
    expect(current.version).toBe(first.version);
    const write = (token: string) => db.query(`update document_analysis_results set status='success'
      where id=$1 and company_id=$2 and status='processing' and updated_at=$3::timestamptz
      and structured_fields->>'_analysis_claim'=$4 returning id`, [first.id, company, first.version, token]);
    expect((await write(oldToken)).rows).toHaveLength(0);
    expect((await write(newToken)).rows).toHaveLength(1);
  } finally { await db.exec("rollback"); }
});
