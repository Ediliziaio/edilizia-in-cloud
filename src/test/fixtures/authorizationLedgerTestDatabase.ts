import { PGlite } from "@electric-sql/pglite";
import { createRequire } from "node:module";
import { resolve } from "node:path";
export interface LedgerTestDatabase {
  exec(sql: string): Promise<unknown>;
  query<T extends Record<string, unknown>>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>;
  close(): Promise<void>;
}
interface NativeClient {
  connect(): Promise<void>;
  end(): Promise<void>;
  query(sql: string, args?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
/** Local PostgreSQL17 only; the fallback remains a disposable PGlite schema. */
export async function ledgerTestDatabase(sql: string, name: "groups" | "callbacks"): Promise<LedgerTestDatabase> {
  if (process.env.EIC_AUTH_LEDGER_GROUPS_PG !== "1") {
    const db = new PGlite();await db.exec(sql);return db;
  }
  if (process.env.EIC_AUTH_LOCAL_TEST !== "1") throw Error("Only a synthetic local cluster is accepted");
  const sdk = createRequire(import.meta.url)(resolve("scripts/fixtures/authorization-runtime/node_modules/pg")) as { Client: new (config: Record<string, unknown>) => NativeClient };
  const config = { host: "127.0.0.1", port: Number(process.env.EIC_AUTH_LEDGER_PG_PORT ?? 6557), user: "postgres", connectionTimeoutMillis: 3000 };
  const control = new sdk.Client({ ...config, database: "postgres" });
  await control.connect();
  if (!/^17\./.test(String(Object.values((await control.query("SHOW server_version")).rows[0])[0]))) throw Error("PostgreSQL17 is required");
  const database = `authorization_ledger_${name}_fixture`;
  await control.query(`CREATE DATABASE ${database}`);
  const client = new sdk.Client({ ...config, database });await client.connect();
  const close = async () => { await client.end();await control.query(`DROP DATABASE ${database} WITH (FORCE)`);await control.end(); };
  try { await client.query("SET statement_timeout='8s'");await client.query(sql); }
  catch (error) { await close();throw error; }
  return {
    exec: text => client.query(text),
    query: async <T extends Record<string, unknown>>(text: string, args?: unknown[]) => await client.query(text, args) as { rows: T[] },
    close,
  };
}
