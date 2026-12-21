import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import expandedProjection from "../fixtures/authorization-order-economic-projection-native.json";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { authorizationDatabaseFixture, AUTH_STAFF as U, AUTH_COMPANY_A as A } from "../fixtures/authorizationDatabase";
import { authorizationLocationsFixture } from "../fixtures/authorizationLocations";
import orderRead from "../fixtures/authorization-order-read-native.json";
interface Db { exec(sql: string): Promise<unknown>; query<T extends Record<string, unknown>>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>; close(): Promise<void> }
interface Client { connect(): Promise<void>; end(): Promise<void>; query(sql: string, args?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> }
let db: Db, control: Client | undefined;
const O = "ff710000-0000-4000-8000-000000000001";
const q = (sql: string, args: unknown[] = []) => db.query<Record<string, unknown>>(sql, args);
const scalar = async (sql: string, args: unknown[] = []) => Object.values((await q(sql, args)).rows[0])[0];
const policy = async (rules: Record<string, "allow" | "deny"> = {}) => {
  await q("UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3", [Object.keys(rules).length ? JSON.stringify({ version: 1, actions: Object.fromEntries(Object.entries(rules).map(([id, decision]) => [id, { decision, scope: "company" }])) }) : null, U, A]);
};
const applyGate = () => db.exec(readFileSync("supabase/migrations/20290912166500_action_permissions_order_generic_read_gate.sql", "utf8").replace(/^BEGIN;\n/m, "").replace(/\nCOMMIT;\s*$/, ""));
const run = (check: () => Promise<void>) => async () => { await db.exec("BEGIN");try { await check(); } finally { await db.exec("ROLLBACK"); } };
beforeAll(async () => {
  if (process.env.EIC_AUTH_ORDER_GENERIC_PG === "1") {
    if (process.env.EIC_AUTH_LOCAL_TEST !== "1") throw Error("Only the isolated local cluster is accepted");
    const { Client: PgClient } = createRequire(import.meta.url)(resolve("scripts/fixtures/authorization-runtime/node_modules/pg")) as { Client: new (options: object) => Client };
    const config = { host: "127.0.0.1", port: Number(process.env.EIC_AUTH_ORDERS_PG_PORT ?? 6556), user: "postgres", connectionTimeoutMillis: 3000 };
    control = new PgClient({ ...config, database: "postgres" });await control.connect();
    expect(Object.values((await control.query("SHOW server_version")).rows[0])[0]).toMatch(/^17\./);
    await control.query("CREATE DATABASE authorization_order_generic_fixture");
    const c = new PgClient({ ...config, database: "authorization_order_generic_fixture" });await c.connect();
    db = { exec: sql => c.query(sql), query: async <T extends Record<string, unknown>>(sql: string, args?: unknown[]) => await c.query(sql, args) as { rows: T[] }, close: () => c.end() };
  } else db = new PGlite();
  await db.exec(authorizationDatabaseFixture());await db.exec(authorizationLocationsFixture);
  for (const [version, name] of [["20290911010000", "compatibility"], ["20290911020000", "runtime"], ["20290911030000", "delegation"], ["20290911040000", "resource_bindings"]]) await db.exec(readFileSync(`supabase/migrations/${version}_action_permissions_${name}.sql`, "utf8"));
  const orders = readFileSync("supabase/migrations/20290912120000_action_permissions_orders.sql", "utf8");
  await db.exec("CREATE FUNCTION private.authorization_order_allowed" + orders.split("CREATE FUNCTION private.authorization_order_allowed")[1].split("REVOKE ALL ON FUNCTION private.authorization_order_allowed")[0]);
  await db.exec(`CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$SELECT coalesce(nullif(current_setting('request.jwt.claim.role',true),''),'authenticated')$$;
   CREATE FUNCTION public.user_can_access_company(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT c=public.get_my_company_id() OR EXISTS(SELECT 1 FROM public.multi_company_access WHERE user_id=auth.uid() AND company_id=c AND status='active' AND(expires_at IS NULL OR expires_at>now()))$$;
   CREATE FUNCTION public.user_can_read_accountant_company(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.accountant_firm_members m JOIN public.accountant_company_access a ON a.firm_id=m.firm_id WHERE m.user_id=auth.uid() AND m.status='active' AND a.company_id=c AND a.status='active')$$;`);
  const historical = readFileSync("supabase/migrations/20290314000002_protezione_economia_collaboratori_ufficio.sql", "utf8");
  await db.exec(("create or replace function private.office_company_rights(p_company uuid)" + historical.split("create or replace function private.office_company_rights(p_company uuid)")[1].split("create or replace function private.office_order_rights")[0]).replace("private.office_company_rights(", "private.office_company_rights_calcolo("));
  await db.exec(readFileSync("supabase/migrations/20290330110000_diritti_ricalcolo_dopo_cambio_permessi.sql", "utf8"));
  await db.exec(orderRead.visible_rights);
  for (const c of orderRead.columns.filter(c => !["id", "company_id", "sede_id"].includes(c.name))) await db.exec(`ALTER TABLE public.orders ADD COLUMN "${c.name}" ${c.type}`);
  await db.exec("CREATE VIEW private.ordine_valori_protetti AS " + orderRead.protected_view);
  await q("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id=ANY($1)", [["can_view_orders.1"]]);
  await q("UPDATE staff_permissions SET must_change_password=false,can_view_order_amounts=true,can_view_costs=false,can_view_margins=false WHERE user_id=$1", [U]);
  await q("INSERT INTO public.orders(id,company_id,total_amount,vat_rate,payment_type,deposit_amount,balance_amount,financing_cost) VALUES($1,$2,1000,22,'standard',400,820,18)", [O, A]);
  await q("SELECT set_config('request.jwt.claim.sub',$1,false)", [U]);
});
afterAll(async () => { await db?.close();if (control) { await control.query("DROP DATABASE IF EXISTS authorization_order_generic_fixture");await control.end(); } });
const installGateways = async () => {
  await q("UPDATE staff_permissions SET can_view_order_amounts=true WHERE user_id=$1", [U]);
  await db.exec(`CREATE FUNCTION private.office_visible_order(p_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.orders WHERE id=p_id AND company_id=public.get_my_company_id()) AND public.has_permission_for_company(auth.uid(),'can_view_orders',public.get_my_company_id())$$`);
  await db.exec(orderRead.order_rights);
  await db.exec(`CREATE VIEW private.office_order_economics_base AS SELECT id,company_id,order_code,description,
   total_amount::numeric(10,2) AS preventivo_contratto,0::numeric AS variazioni_approvate,total_amount::numeric AS preventivo_totale,
   work_start_date,work_end_date,created_at,''::text AS cliente_nome,
   0::numeric AS costo_acquisti,0::numeric AS costo_errori,0::numeric AS consuntivo,0::numeric AS margine,0::numeric AS margine_perc,
   0::numeric AS costo_manodopera,0::numeric AS costo_provvigioni,0::numeric AS costo_diretto,0::numeric AS costo_materiali_magazzino,
   0::bigint AS movimenti_magazzino_senza_costo,percentuale_avanzamento,0::numeric AS costo_rimborsi_km,
   0::numeric AS rimborsi_km_da_approvare,0::bigint AS numero_rimborsi_km_da_approvare FROM public.orders`);
  const native = readFileSync("supabase/migrations/20290322090000_economia_commesse_per_id.sql", "utf8");
  const definition = "create or replace function public.economia_commesse(p_ids uuid[])" + native.split("create or replace function public.economia_commesse(p_ids uuid[])")[1].split("$$;")[0] + "$$;";
  await db.exec(definition);
  await db.exec(definition.replace("public.economia_commesse(p_ids uuid[])", "private.office_order_economics_projection()").replace("b.id = any (p_ids)\n    and ", ""));
  const readContext = readFileSync("supabase/migrations/20290912125000_action_permissions_order_reads.sql", "utf8");
  await db.exec("CREATE FUNCTION public.authorization_orders_read_context()" + readContext.split("CREATE FUNCTION public.authorization_orders_read_context()")[1].split("REVOKE ALL ON FUNCTION public.authorization_orders_read_context()")[0]);
};
it("reproduces the native owner-reader bypass and fences only the generic gateways", run(async () => {
  // The actual native gateway bodies run against a seeded economic relation.
  // This proves authorization, not the accounting engine; the canonical
  // orders-chain fixture also runs original calculations and a ledger reversal.
  await installGateways();
  await policy({ "can_view_orders.1": "deny" });
  expect(await scalar("SELECT count(*)::int FROM public.economia_commesse($1)", [[O]])).toBe(1);
  expect(await scalar("SELECT count(*)::int FROM private.office_order_economics_projection() WHERE id=$1", [O])).toBe(1);
  await applyGate();
  expect(await scalar("SELECT count(*)::int FROM public.economia_commesse($1)", [[O]])).toBe(0);
  expect(await scalar("SELECT count(*)::int FROM private.office_order_economics_projection() WHERE id=$1", [O])).toBe(0);
  expect(await scalar("SELECT private.office_visible_order($1)", [O])).toBe(true);
  await policy();expect(await scalar("SELECT count(*)::int FROM public.economia_commesse($1)", [[O]])).toBe(1);
}));
async function installExpandedProjection(normalized: string) {
  await installGateways();
  expect(createHash("md5").update(expandedProjection.source).digest("hex")).toBe(expandedProjection.expectedNormalizedMd5);
  await db.exec(`CREATE FUNCTION public.marginalita_costo_oda(uuid) RETURNS TABLE(order_id uuid,importo numeric) LANGUAGE sql AS $$SELECT NULL::uuid,0::numeric$$;
   CREATE FUNCTION public.oda_copertura_righe(uuid) RETURNS TABLE(order_item_id uuid,order_id uuid,coperta numeric,valore_oda numeric) LANGUAGE sql AS $$SELECT NULL::uuid,NULL::uuid,0::numeric,0::numeric$$`);
  const cost = await scalar("SELECT 'public.marginalita_costo_oda(uuid)'::regprocedure::oid"), cover = await scalar("SELECT 'public.oda_copertura_righe(uuid)'::regprocedure::oid");
  const source = normalized.replaceAll("private.commercial_raw_rpc_COST_BIND", `private.commercial_raw_rpc_${cost}`).replaceAll("private.commercial_raw_rpc_COVER_BIND", `private.commercial_raw_rpc_${cover}`);
  // Only install/check the source contract. Its full original business
  // dependencies and actual execution are verified by the canonical replay.
  await db.exec("SET LOCAL check_function_bodies=off");
  await db.exec(`CREATE OR REPLACE FUNCTION private.office_order_economics_projection() RETURNS SETOF private.office_order_economics_base LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $projection_native$${source}$projection_native$`);
  return source;
}

it("rejects an unreviewed allocation source even when it mentions active shares", run(async () => {
  await installExpandedProjection(expandedProjection.source + "\n/* private.ce_quote_attive( */");
  await expect(applyGate()).rejects.toThrow("Vista o proiezione delle quote attive cambiata");
}));

it("accepts only the exact expanded projector reviewed by the canonical adapter and preserves its other source fences", run(async () => {
  const source = await installExpandedProjection(expandedProjection.source);
  await applyGate();
  await db.exec("SET LOCAL check_function_bodies=on");
  const patched = await scalar("SELECT prosrc FROM pg_proc WHERE oid='private.office_order_economics_projection()'::regprocedure") as string;
  const gate = " AND coalesce((((SELECT public.authorization_orders_read_context())->b.company_id::text)->>'allowed')::boolean,true)";
  expect(patched.replace(gate, "")).toBe(source);
  expect(patched).toContain("public.commercial_document_access(b.company_id,'orders',b.id,'view') IS TRUE");
  expect(await scalar("SELECT private.office_visible_order($1)", [O])).toBe(true);
}));
