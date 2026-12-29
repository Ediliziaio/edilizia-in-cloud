import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { authorizationLedgerCommandsFixture } from "../fixtures/authorizationLedgerCommands";
import { AUTH_COMPANY_A as A, AUTH_COMPANY_B as B, AUTH_STAFF as U, AUTH_ADMIN } from "../fixtures/authorizationDatabase";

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
const nativeRequested = process.env.EIC_AUTH_LEDGER_PG === "1";
const nativeConfig = { host: "127.0.0.1", port: Number(process.env.EIC_AUTH_LEDGER_PG_PORT ?? 6557), user: "postgres", connectionTimeoutMillis: 3000 };
let nativeControl: NativeClient | undefined;
let Native: (new (config: Record<string, unknown>) => NativeClient) | undefined;
let db: Database;
const q = (sql: string, args: unknown[] = []) => db.query<Record<string, unknown>>(sql, args.map(arg => Array.isArray(arg) ? JSON.stringify(arg) : arg));
const value = async (sql: string, args: unknown[] = []) => Object.values((await q(sql, args)).rows[0])[0];
const actor = async (user = U) => {
  await db.exec("RESET ROLE");
  await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [user]);
  await db.exec("SET LOCAL ROLE authenticated");
};
const policy = async (actions: Record<string, string>, legacy = false) => {
  await db.exec("RESET ROLE");
  await q("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id LIKE 'can_view_prima_nota.%'");
  await q("UPDATE public.staff_permissions SET can_view_prima_nota=$3,action_permissions=$4::jsonb WHERE user_id=$1 AND company_id=$2", [U, A, legacy, JSON.stringify({ version: 1, actions: Object.fromEntries(Object.entries(actions).map(([key, decision]) => [key, { decision, scope: "company" }])) })]);
  await actor();
};
const run = (fn: () => Promise<void>) => async () => {
  await db.exec("RESET ROLE;BEGIN");
  try { await fn(); } finally { await db.exec("ROLLBACK;RESET ROLE"); }
};
const rejected = async (sql: string, args: unknown[] = [], code = "42501") => {
  await db.exec("SAVEPOINT rejected");
  try { await expect(q(sql, args)).rejects.toMatchObject({ code }); }
  finally { await db.exec("ROLLBACK TO rejected;RELEASE rejected"); }
};
const header = { direction: "entrata", data: "2026-01-03", importo: 25, descrizione: "Split verificato", account_label: "cassa" };
const quotas = [{ tipo: "libera", importo: 10, categoria: "altro" }, { tipo: "libera", importo: 15, categoria: "altro" }];
const request = "ff450000-0000-4000-8000-000000000001";
const split = async (key = request, company = A, parts = quotas) => await value("SELECT public.authorization_ledger_split($1,$2,$3,$4)", [company, header, parts, key]) as { gruppo_id: string; righe: { prima_nota_id: string }[]; gia_registrato?: boolean };

beforeAll(async () => {
  if (nativeRequested) {
    if (process.env.EIC_AUTH_LOCAL_TEST !== "1") throw Error("Only a synthetic local cluster is accepted");
    Native = (createRequire(import.meta.url)(resolve("scripts/fixtures/authorization-runtime/node_modules/pg")) as { Client: typeof Native }).Client;
    nativeControl = new Native!({ ...nativeConfig, database: "postgres" });
    await nativeControl.connect();
    expect(Object.values((await nativeControl.query("SHOW server_version")).rows[0])[0]).toMatch(/^17\./);
    await nativeControl.query("CREATE DATABASE authorization_ledger_commands_fixture");
    const client = new Native!({ ...nativeConfig, database: "authorization_ledger_commands_fixture" });
    await client.connect();
    await client.query("SET statement_timeout='8s'");
    db = { exec: sql => client.query(sql), query: async <T extends Record<string, unknown>>(sql: string, args?: unknown[]) => await client.query(sql, args) as { rows: T[] }, close: () => client.end() };
  } else db = new PGlite();
  await db.exec(authorizationLedgerCommandsFixture());
}, 30_000);
afterAll(async () => {
  await db?.close();
  if (nativeControl) {
    await nativeControl.query("DROP DATABASE authorization_ledger_commands_fixture WITH (FORCE)");
    await nativeControl.end();
  }
});

describe("finite native ledger split and reversal", () => {
  it("preserves inherited native split and its receipt", run(async () => {
    await actor();
    const args = [A, header, quotas, request];
    const first = await value("SELECT public.prima_nota_registra_divisa($1,$2,$3,$4)", args) as { gruppo_id: string };
    expect(first.gruppo_id).toBeTruthy();
    expect(await value("SELECT public.prima_nota_registra_divisa($1,$2,$3,$4)", args)).toMatchObject({ gruppo_id: first.gruppo_id, gia_registrato: true });
    expect(await value("SELECT count(*)::int FROM public.prima_nota_entries")).toBe(2);
  }));
  it("creates a split with an independent read/create grant and no editing or deletion", run(async () => {
    await policy({ "can_view_prima_nota.1": "allow", "can_view_prima_nota.2": "allow", "can_view_prima_nota.3": "deny", "can_view_prima_nota.5": "deny" });
    const first = await split();
    expect(first.righe).toHaveLength(2);
    expect(await split()).toMatchObject({ gruppo_id: first.gruppo_id, gia_registrato: true });
    expect(await value("SELECT public.authorization_ledger_recover_split($1,$2)", [A, request])).toBe("registrato");
    expect(Number(await value("SELECT sum(amount) FROM public.prima_nota_entries"))).toBe(25);
    expect((await q("UPDATE public.prima_nota_entries SET notes='Forbidden' RETURNING id")).rows).toEqual([]);
    expect((await q("DELETE FROM public.prima_nota_entries RETURNING id")).rows).toEqual([]);
    await rejected("INSERT INTO public.prima_nota_gruppi(company_id,direction,entry_date,importo) VALUES($1,'entrata',current_date,1)", [A]);
    await rejected("INSERT INTO public.prima_nota_entries(company_id,direction,entry_date,amount) VALUES($1,'entrata',current_date,1)", [A]);
  }));
  it("checks creation denial before native split or receipt recovery", run(async () => {
    await policy({ "can_view_prima_nota.2": "deny" }, true);
    await rejected("SELECT public.prima_nota_registra_divisa($1,$2,$3,$4)", [A, header, quotas, request]);
    await rejected("SELECT public.authorization_ledger_recover_split($1,$2)", [A, request]);
    expect(await value("SELECT count(*)::int FROM public.prima_nota_gruppi")).toBe(0);
  }));
  it("rolls back every split row and receipt if a later quota fails", run(async () => {
    await policy({ "can_view_prima_nota.1": "allow", "can_view_prima_nota.2": "allow" });
    await rejected("SELECT public.authorization_ledger_split($1,$2,$3,$4)", [A, header, [quotas[0], { tipo: "costo", importo: 15, id: request }], request], "22023");
    expect(await value("SELECT count(*)::int FROM public.prima_nota_entries")).toBe(0);
    expect(await value("SELECT count(*)::int FROM public.prima_nota_gruppi")).toBe(0);
  }));
  it("reverses an independently granted group while edit/delete stay denied", run(async () => {
    await policy({ "can_view_prima_nota.1": "allow", "can_view_prima_nota.2": "allow", "can_view_prima_nota.3": "deny", "can_view_prima_nota.4": "allow", "can_view_prima_nota.5": "deny" });
    const first = await split();
    expect(await value("SELECT public.authorization_ledger_reverse_group($1,'Duplicato verificato')", [first.gruppo_id])).toBe(2);
    expect(await value("SELECT count(*)::int FROM public.prima_nota_entries")).toBe(0);
    expect(await value("SELECT annullato_motivo FROM public.prima_nota_gruppi WHERE id=$1", [first.gruppo_id])).toBe("Duplicato verificato");
    await db.exec("RESET ROLE");
    expect(await value("SELECT count(*)::int FROM public.prima_nota_cancellazioni")).toBe(2);
    expect(await value("SELECT can_view_prima_nota FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2", [U, A])).toBe(false);
  }));
  it("requires reversal itself even when deletion is allowed", run(async () => {
    await policy({ "can_view_prima_nota.1": "allow", "can_view_prima_nota.2": "allow", "can_view_prima_nota.4": "deny", "can_view_prima_nota.5": "allow" });
    const first = await split();
    await rejected("SELECT public.authorization_ledger_reverse_group($1,'Sbagliato')", [first.gruppo_id]);
    expect(await value("SELECT count(*)::int FROM public.prima_nota_entries")).toBe(2);
  }));
  it("blocks denied legacy accountant group aliases", run(async () => {
    await actor();
    const first = await split();
    await db.exec("RESET ROLE");
    await db.exec(`CREATE OR REPLACE FUNCTION public.user_can_write_accountant_company(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT auth.uid()='${U}'::uuid$$;`);
    await policy({ "can_view_prima_nota.4": "deny" }, true);
    await rejected("SELECT public.prima_nota_annulla_gruppo($1,'Rifiutato')", [first.gruppo_id]);
  }));
  it("preserves native administrator group cancellation", run(async () => {
    await actor();
    const first = await split();
    await actor(AUTH_ADMIN);
    expect(await value("SELECT public.prima_nota_annulla_gruppo($1,'Correzione amministratore')", [first.gruppo_id])).toBe(2);
  }));
  it("does not grant foreign, blocked or read-only split access", run(async () => {
    await policy({ "can_view_prima_nota.1": "allow", "can_view_prima_nota.2": "allow" });
    await rejected("SELECT public.authorization_ledger_split($1,$2,$3,$4)", [B, header, quotas, request]);
    await db.exec("RESET ROLE");
    await q("UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2", [U, A]);
    await actor();
    await rejected("SELECT public.authorization_ledger_split($1,$2,$3,$4)", [A, header, quotas, request]);
    await db.exec("RESET ROLE");
    await q("UPDATE public.staff_permissions SET sola_lettura=false WHERE user_id=$1 AND company_id=$2", [U, A]);
    await q("UPDATE public.profiles SET is_blocked=true WHERE id=$1", [U]);
    await actor();
    await rejected("SELECT public.authorization_ledger_split($1,$2,$3,$4)", [A, header, quotas, request]);
  }));
  it("preserves source payment reversal despite denied manual creation", run(async () => {
    await db.exec(`INSERT INTO public.company_costs(id,company_id,name,amount,is_paid) VALUES('${request}','${A}','Costo',25,true);
INSERT INTO public.prima_nota_entries(company_id,cost_id,direction,amount,entry_date,is_auto,auto_source) VALUES('${A}','${request}','uscita',25,'2026-01-03',true,'company_cost_payment')`);
    await policy({ "can_view_prima_nota.2": "deny", "can_view_prima_nota.4": "deny" }, true);
    await q("SELECT public.storna_pagamenti_costo($1)", [request]);
    expect(await value("SELECT count(*)::int FROM public.prima_nota_entries WHERE reversal_of IS NOT NULL")).toBe(1);
  }));
  it("checks both PN reversal and independent source payment authority", run(async () => {
    // The captured payment function checks CURRENT_DATE while the ledger
    // command defaults to the Rome date. Keep both on the same business day.
    await db.exec("SET LOCAL TIME ZONE 'Europe/Rome'");
    await db.exec(`INSERT INTO public.company_costs(id,company_id,name,amount,is_paid) VALUES('${request}','${A}','Costo',25,true);
INSERT INTO public.prima_nota_entries(company_id,cost_id,direction,amount,entry_date,is_auto,auto_source) VALUES('${A}','${request}','uscita',25,'2026-01-03',true,'company_cost_payment')`);
    await policy({ "can_view_prima_nota.1": "allow", "can_view_prima_nota.4": "deny" });
    await rejected("SELECT public.authorization_ledger_reverse_cost($1)", [request]);
    await policy({ "can_view_prima_nota.1": "allow", "can_view_prima_nota.4": "allow" });
    await db.exec("RESET ROLE");
    await q("UPDATE public.staff_permissions SET can_manage_payments=false WHERE user_id=$1 AND company_id=$2", [U, A]);
    await actor();
    await rejected("SELECT public.authorization_ledger_reverse_cost($1)", [request]);
    await db.exec("RESET ROLE");
    await q("UPDATE public.staff_permissions SET can_manage_payments=true WHERE user_id=$1 AND company_id=$2", [U, A]);
    await actor();
    await q("SELECT public.authorization_ledger_reverse_cost($1)", [request]);
    expect(await value("SELECT count(*)::int FROM public.prima_nota_entries WHERE reversal_of IS NOT NULL")).toBe(1);
  }));
  it("exposes no executor role, invoker native or anonymous command", run(async () => {
    expect(await value("SELECT count(*)::int FROM pg_roles WHERE rolname IN('eic_ledger_split_executor','eic_ledger_reversal_executor') AND(rolcanlogin OR rolbypassrls OR rolsuper OR rolcreaterole)")).toBe(0);
    expect(await value("SELECT pg_has_role('authenticated','eic_ledger_split_executor','MEMBER') OR pg_has_role('authenticated','eic_ledger_reversal_executor','MEMBER')")).toBe(false);
    expect(await value("SELECT has_function_privilege('authenticated','private.authorization_ledger_reverse_group_native(uuid,text)','EXECUTE')")).toBe(false);
    expect(await value("SELECT has_function_privilege('anon','public.authorization_ledger_split(uuid,jsonb,jsonb,uuid)','EXECUTE') OR has_function_privilege('anon','public.authorization_ledger_reverse_group(uuid,text)','EXECUTE')")).toBe(false);
  }));
  it.skipIf(!nativeRequested)("rechecks a revoked creation grant after waiting in a second real session", async () => {
    const blocker = new Native!({ ...nativeConfig, database: "authorization_ledger_commands_fixture" });
    await blocker.connect();
    const allowed = { version: 1, actions: { "can_view_prima_nota.1": { decision: "allow", scope: "company" }, "can_view_prima_nota.2": { decision: "allow", scope: "company" } } };
    try {
      await q("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id LIKE 'can_view_prima_nota.%'");
      await q("UPDATE public.staff_permissions SET can_view_prima_nota=false,action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3", [allowed, U, A]);
      await blocker.query("BEGIN");
      await blocker.query("SELECT pg_advisory_xact_lock(hashtextextended('authorization-company:'||$1,0))", [A]);
      await db.exec("BEGIN");
      await actor();
      const pid = await value("SELECT pg_backend_pid()");
      const pending = q("SELECT public.authorization_ledger_split($1,$2,$3,$4)", [A, header, quotas, request]).then(() => ({ ok: true, code: null as string | null }), (e: { code?: string }) => ({ ok: false, code: e.code }));
      let blocked = false;
      for (let i = 0; i < 100; i++) {
        const status = (await nativeControl!.query("SELECT wait_event FROM pg_stat_activity WHERE pid=$1", [pid])).rows[0];
        if (status?.wait_event === "advisory") { blocked = true; break; }
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      expect(blocked).toBe(true);
      await blocker.query("UPDATE public.staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3", [{ ...allowed, actions: { ...allowed.actions, "can_view_prima_nota.2": { decision: "deny", scope: "company" } } }, U, A]);
      await blocker.query("COMMIT");
      expect(await pending).toEqual({ ok: false, code: "42501" });
      await db.exec("ROLLBACK;RESET ROLE");
      expect(await value("SELECT count(*)::int FROM public.prima_nota_entries")).toBe(0);
      expect(await value("SELECT count(*)::int FROM private.prima_nota_divisa_comandi")).toBe(0);
    } finally {
      await blocker.query("ROLLBACK");
      await blocker.end();
      await db.exec("ROLLBACK;RESET ROLE");
      await q("UPDATE public.staff_permissions SET can_view_prima_nota=true,action_permissions=NULL WHERE user_id=$1 AND company_id=$2", [U, A]);
    }
  });
});
