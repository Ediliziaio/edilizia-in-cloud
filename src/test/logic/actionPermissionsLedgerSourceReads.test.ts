import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import {readFileSync} from "node:fs";
import { authorizationLedgerSourceReadsFixture } from "../fixtures/authorizationLedgerSourceReads";
import { AUTH_COMPANY_A as A, AUTH_COMPANY_B as B, AUTH_STAFF as U } from "../fixtures/authorizationDatabase";
interface Database {
  exec(sql: string): Promise<unknown>;
  query<T extends Record<string, unknown>>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>;
  close(): Promise<void>;
}
interface NativeClient {
  connect(): Promise<void>;
  end(): Promise<void>;
  query(sql: string, args?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
let db: Database;
let nativeControl: NativeClient | undefined;
const nativeRequested = process.env.EIC_AUTH_LEDGER_SOURCE_PG === "1";
const q = (sql: string, args: unknown[] = []) => db.query<Record<string, unknown>>(sql, args);
const actor = async () => {
  await db.exec("RESET ROLE");
  await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [U]);
  await db.exec("SET LOCAL ROLE authenticated");
};
const policy = async (decision: string, source = true) => {
  await db.exec("RESET ROLE");
  await q("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='can_view_prima_nota.1'");
  await q("UPDATE public.staff_permissions SET can_view_prima_nota=false,can_view_billing=$3,can_view_employees=$3,can_view_costs=$3,action_permissions=$4::jsonb WHERE user_id=$1 AND company_id=$2", [U, A, source, JSON.stringify({ version: 1, actions: { "can_view_prima_nota.1": { decision, scope: "company" } } })]);
  await actor();
};
const run = (fn: () => Promise<void>) => async () => {
  await db.exec("RESET ROLE;BEGIN");
  try { await fn(); } finally { await db.exec("ROLLBACK;RESET ROLE"); }
};
const rejected = async (sql: string, args: unknown[] = []) => {
  await db.exec("SAVEPOINT denied");
  try { await expect(q(sql, args)).rejects.toMatchObject({ code: "42501" }); }
  finally { await db.exec("ROLLBACK TO denied;RELEASE denied"); }
};
beforeAll(async () => {
  if (nativeRequested) {
    if (process.env.EIC_AUTH_LOCAL_TEST !== "1") throw Error("Only a synthetic local cluster is accepted");
    const sdk = createRequire(import.meta.url)(resolve("scripts/fixtures/authorization-runtime/node_modules/pg")) as { Client: new (config: Record<string, unknown>) => NativeClient };
    const config = { host: "127.0.0.1", port: Number(process.env.EIC_AUTH_LEDGER_PG_PORT ?? 6557), user: "postgres", connectionTimeoutMillis: 3000 };
    nativeControl = new sdk.Client({ ...config, database: "postgres" });
    await nativeControl.connect();
    expect(Object.values((await nativeControl.query("SHOW server_version")).rows[0])[0]).toMatch(/^17\./);
    await nativeControl.query("CREATE DATABASE authorization_ledger_source_reads_fixture");
    const client = new sdk.Client({ ...config, database: "authorization_ledger_source_reads_fixture" });
    await client.connect();
    await client.query("SET statement_timeout='8s'");
    db = { exec: sql => client.query(sql), query: async <T extends Record<string, unknown>>(sql: string, args?: unknown[]) => await client.query(sql, args) as { rows: T[] }, close: () => client.end() };
  } else db = new PGlite();
  await db.exec(authorizationLedgerSourceReadsFixture());
}, 30_000);
afterAll(async () => {
  await db?.close();
  if (nativeControl) {
    await nativeControl.query("DROP DATABASE authorization_ledger_source_reads_fixture WITH (FORCE)");
    await nativeControl.end();
  }
});
describe("PN consultation preserves independent source authority", () => {
  it("loads both canonical fiscal seeds with the actual required progressive column",run(async()=>{
    const chain=readFileSync("scripts/fixtures/action-permissions-ledger-sources-chain.sql","utf8");
    const seeds=chain.match(/INSERT INTO public\.documenti_fiscali\([\s\S]*?;/g)??[];
    expect(seeds).toHaveLength(2);for(const seed of seeds)await db.exec(seed);
    expect((await q("SELECT numero_progressivo FROM public.documenti_fiscali WHERE id::text LIKE 'af230000-%' ORDER BY id")).rows).toEqual([{numero_progressivo:1},{numero_progressivo:1}]);
  }));
  const document = "ff460000-0000-4000-8000-000000000010";
  const note = "ff460000-0000-4000-8000-000000000011";
  const nativeDocument = async () => {
    await db.exec("RESET ROLE");
    await q(`INSERT INTO public.documenti_fiscali(id,company_id,numero,numero_progressivo,data_emissione,totale_da_pagare,importo_pagato,tipo,stato)
      VALUES($1,$2,'Native source',1,'2026-01-03',100,20,'fattura','emessa')`, [document, A]);
    await q(`INSERT INTO public.documenti_fiscali(id,company_id,numero,numero_progressivo,totale_da_pagare,tipo,stato,documento_correlato_id)
      VALUES($1,$2,'Native credit',1,-30,'nota_credito','emessa',$3)`, [note, A, document]);
  };
  it("preserves the original source RLS cache and tests revocation as a new request", run(async () => {
    await nativeDocument();
    const historicalPolicy = readFileSync("supabase/migrations/20280926041500_documenti_fiscali_col_permesso.sql", "utf8");
    const companies = readFileSync("supabase/migrations/20290801130400_aziende_con_permesso_una_volta_per_richiesta.sql", "utf8");
    const permissions = historicalPolicy.match(/create or replace function public\.aziende_con_uno_dei_permessi[\s\S]*?\$function\$;/i)?.[0];
    const fiscalPolicy = historicalPolicy.match(/create policy documenti_fiscali_lettura[\s\S]*?;/i)?.[0];
    if (!permissions || !fiscalPolicy) throw Error("Independent historical source policy missing");
    await db.exec(companies + permissions + `
      DROP POLICY source_billing ON public.documenti_fiscali;` + fiscalPolicy);
    await policy("allow");
    expect((await q("SELECT id FROM public.documenti_fiscali ORDER BY id")).rows).toEqual([{id:document},{id:note}]);
    expect((await q("SELECT residuo FROM public.authorization_ledger_open_documents($1,'entrata') WHERE id=$2", [A, document])).rows).toEqual([{residuo:"50.00"}]);
    await db.exec("RESET ROLE");
    await q("UPDATE public.staff_permissions SET can_view_billing=false,can_view_costs=false,can_manage_payments=false WHERE user_id=$1 AND company_id=$2",[U,A]);
    await actor();
    // Both the unmodified native table policy and the new selector see the
    // same request-local cached billing grant; PN1 adds no source authority.
    expect((await q("SELECT id FROM public.documenti_fiscali ORDER BY id")).rows).toEqual([{id:document},{id:note}]);
    expect((await q("SELECT residuo FROM public.authorization_ledger_open_documents($1,'entrata') WHERE id=$2", [A, document])).rows).toEqual([{residuo:"50.00"}]);
    const chain = readFileSync("scripts/fixtures/action-permissions-ledger-sources-chain.sql", "utf8");
    const nextRequest = chain.match(/DO \$next_source_request\$[\s\S]*?\$next_source_request\$;/)?.[0];
    if (!nextRequest) throw Error("Finite next-request cache reset missing");
    await db.exec(nextRequest);
    expect((await q("SELECT id FROM public.documenti_fiscali")).rows).toEqual([]);
    expect((await q("SELECT * FROM public.authorization_ledger_open_documents($1,'entrata')",[A])).rows).toEqual([]);
  }));
  it("returns only caller-visible invoices and their unchanged residuals", run(async () => {
    await policy("allow");
    expect((await q("SELECT numero,residuo FROM public.authorization_ledger_open_documents($1,'entrata')", [A])).rows).toEqual([{ numero: "Visible", residuo: "80.00" }]);
    await rejected("SELECT numero FROM public.authorization_ledger_open_documents($1,'entrata')", [B]);
  }));
  it("does not turn consultation into invoice, supplier or payroll access", run(async () => {
    await policy("allow", false);
    expect((await q("SELECT * FROM public.authorization_ledger_open_documents($1,'entrata')", [A])).rows).toEqual([]);
    await rejected("SELECT * FROM public.authorization_ledger_open_documents($1,'uscita')", [A]);
    expect((await q("SELECT * FROM public.authorization_ledger_employees($1,2026,1)", [A])).rows).toEqual([]);
  }));
  it("shows visible employee names with the original salary redaction", run(async () => {
    await policy("allow");
    expect((await q("SELECT nome,netto_proposto FROM public.authorization_ledger_employees($1,2026,1)", [A])).rows).toEqual([{ nome: "Employee Visible", netto_proposto: null }]);
  }));
  it("keeps the existing supplier-document permission at the native gate", run(async () => {
    await policy("allow");
    expect((await q("SELECT numero,residuo FROM public.authorization_ledger_open_documents($1,'uscita')", [A])).rows).toEqual([{ numero: "Supplier invoice", residuo: "60.00" }]);
  }));
  it("calculates genuine native credit through the finite reader without opening owner-only helpers", run(async () => {
    await nativeDocument();
    await policy("allow");
    expect((await q("SELECT residuo FROM public.authorization_ledger_open_documents($1,'entrata') WHERE id=$2", [A, document])).rows).toEqual([{ residuo: "50.00" }]);
    expect((await q("SELECT public.authorization_ledger_document_credit($1,$2) amount", [A, document])).rows).toEqual([{ amount: "30" }]);
    expect((await q(`SELECT has_function_privilege('authenticated','public.documento_stornato_totale(uuid)','EXECUTE') aggregate,
      has_function_privilege('authenticated','private.authorization_ledger_credit_native(uuid)','EXECUTE') clone,
      has_function_privilege('authenticated','private.authorization_ledger_credit_sources_native(uuid,uuid)','EXECUTE') source,
      pg_has_role('authenticated','eic_ledger_source_executor','MEMBER') member`)).rows).toEqual([{ aggregate: false, clone: false, source: false, member: false }]);
    expect((await q("SELECT rolcanlogin,rolbypassrls FROM pg_roles WHERE rolname='eic_ledger_source_executor'")).rows).toEqual([{ rolcanlogin: false, rolbypassrls: false }]);
  }));
  it("refuses an incomplete balance when a native credit note is commercially hidden or foreign", run(async () => {
    await nativeDocument();
    await db.exec("RESET ROLE");
    await q("UPDATE public.documenti_fiscali SET source_denied=true WHERE id=$1", [note]);
    await policy("allow");
    await rejected("SELECT * FROM public.authorization_ledger_open_documents($1,'entrata')", [A]);
    await rejected("SELECT public.authorization_ledger_document_credit($1,$2)", [A, document]);
    await db.exec("RESET ROLE");
    await q("UPDATE public.documenti_fiscali SET source_denied=false,company_id=$2 WHERE id=$1", [note, B]);
    await actor();
    await rejected("SELECT public.authorization_ledger_document_credit($1,$2)", [A, document]);
  }));
  it("rejects forged document IDs, absent source rights and a revoked PN read on the finite credit endpoint", run(async () => {
    await nativeDocument();
    await policy("allow");
    await rejected("SELECT public.authorization_ledger_document_credit($1,$2)", [B, document]);
    await rejected("SELECT public.authorization_ledger_document_credit($1,$2)", [A, note.replace(/11$/, "99")]);
    await db.exec("RESET ROLE");
    await q("UPDATE public.documenti_fiscali SET source_denied=true WHERE id=$1", [document]);
    await actor();
    await rejected("SELECT public.authorization_ledger_document_credit($1,$2)", [A, document]);
    await policy("allow", false);
    await rejected("SELECT public.authorization_ledger_document_credit($1,$2)", [A, document]);
    await policy("deny");
    await rejected("SELECT public.authorization_ledger_document_credit($1,$2)", [A, document]);
  }));
  it("denies both original aliases and new readers after a PN consultation denial", run(async () => {
    await policy("deny");
    for (const fn of ["prima_nota_documenti_aperti", "authorization_ledger_open_documents"]) await rejected(`SELECT * FROM public.${fn}($1,'entrata')`, [A]);
    for (const fn of ["prima_nota_dipendenti", "authorization_ledger_employees"]) await rejected(`SELECT * FROM public.${fn}($1,2026,1)`, [A]);
  }));
  it("retains inherited reads and keeps the new APIs invoker-only and closed to anon", run(async () => {
    await actor();
    expect((await q("SELECT numero FROM public.authorization_ledger_open_documents($1,'entrata')", [A])).rows).toEqual([{ numero: "Visible" }]);
    await db.exec("RESET ROLE");
    expect((await q("SELECT prosecdef FROM pg_proc WHERE oid='public.authorization_ledger_open_documents(uuid,text)'::regprocedure")).rows).toEqual([{ prosecdef: false }]);
    expect((await q("SELECT has_function_privilege('anon','public.authorization_ledger_employees(uuid,integer,integer)','EXECUTE') allowed")).rows).toEqual([{ allowed: false }]);
  }));
});
