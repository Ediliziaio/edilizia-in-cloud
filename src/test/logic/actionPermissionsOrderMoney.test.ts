import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { authorizationDatabaseFixture, AUTH_ADMIN, AUTH_STAFF as U, AUTH_COMPANY_A as A, AUTH_COMPANY_B as B } from "../fixtures/authorizationDatabase";
import { authorizationLocationsFixture } from "../fixtures/authorizationLocations";
import orderRead from "../fixtures/authorization-order-read-native.json";
import { protectedOrderMoneyUrl, setOrderMoneyProjection } from "@/lib/orders/protectedOrderMoneyRequests";
interface Db { exec(sql: string): Promise<unknown>; query<T extends Record<string, unknown>>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>; close(): Promise<void> }
interface Client { connect(): Promise<void>; end(): Promise<void>; query(sql: string, args?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> }
let db: Db, control: Client | undefined;
const O = "ff710000-0000-4000-8000-000000000001";
const ids = ["can_view_order_amounts.1", "can_view_order_amounts.2", "can_view_order_amounts.3"];
const q = (sql: string, args: unknown[] = []) => db.query<Record<string, unknown>>(sql, args);
const scalar = async (sql: string, args: unknown[] = []) => Object.values((await q(sql, args)).rows[0])[0];
const rights = () => scalar("SELECT private.office_company_rights($1)", [A]);
const policy = async (rules: Record<string, "allow" | "deny"> = {}) => {
  await q("UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3", [Object.keys(rules).length ? JSON.stringify({ version: 1, actions: Object.fromEntries(Object.entries(rules).map(([id, decision]) => [id, { decision, scope: "company" }])) }) : null, U, A]);
};
const run = (check: () => Promise<void>) => async () => { await db.exec("BEGIN");try { await check(); } finally { await db.exec("ROLLBACK"); } };
beforeAll(async () => {
  if (process.env.EIC_AUTH_ORDER_MONEY_PG === "1") {
    if (process.env.EIC_AUTH_LOCAL_TEST !== "1") throw Error("Only the isolated local cluster is accepted");
    const { Client: PgClient } = createRequire(import.meta.url)(resolve("scripts/fixtures/authorization-runtime/node_modules/pg")) as { Client: new (options: object) => Client };
    const config = { host: "127.0.0.1", port: Number(process.env.EIC_AUTH_ORDERS_PG_PORT ?? 6556), user: "postgres", connectionTimeoutMillis: 3000 };
    control = new PgClient({ ...config, database: "postgres" });await control.connect();
    expect(Object.values((await control.query("SHOW server_version")).rows[0])[0]).toMatch(/^17\./);
    await control.query("CREATE DATABASE authorization_order_money_fixture");
    const c = new PgClient({ ...config, database: "authorization_order_money_fixture" });await c.connect();
    db = { exec: sql => c.query(sql), query: async <T extends Record<string, unknown>>(sql: string, args?: unknown[]) => await c.query(sql, args) as { rows: T[] }, close: () => c.end() };
  } else db = new PGlite();
  await db.exec(authorizationDatabaseFixture());await db.exec(authorizationLocationsFixture);
  for (const [version, name] of [["20290901010000", "compatibility"], ["20290901020000", "runtime"], ["20290901030000", "delegation"], ["20290901040000", "resource_bindings"]]) await db.exec(readFileSync(`supabase/migrations/${version}_action_permissions_${name}.sql`, "utf8"));
  const orders = readFileSync("supabase/migrations/20290902120000_action_permissions_orders.sql", "utf8");
  await db.exec("CREATE FUNCTION private.authorization_order_allowed" + orders.split("CREATE FUNCTION private.authorization_order_allowed")[1].split("REVOKE ALL ON FUNCTION private.authorization_order_allowed")[0]);
  const reads = readFileSync("supabase/migrations/20290902125000_action_permissions_order_reads.sql", "utf8");
  await db.exec(reads.slice(reads.indexOf("CREATE FUNCTION public.authorization_orders_read_context()"), reads.indexOf("-- Owner readers also")));
  await db.exec(reads.slice(reads.indexOf("CREATE FUNCTION private.authorization_orders_read_grant("), reads.indexOf("DO $native$")));
  await db.exec(`CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$SELECT coalesce(nullif(current_setting('request.jwt.claim.role',true),''),'authenticated')$$;
   CREATE FUNCTION public.user_can_access_company(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT c=public.get_my_company_id() OR EXISTS(SELECT 1 FROM public.multi_company_access WHERE user_id=auth.uid() AND company_id=c AND status='active' AND(expires_at IS NULL OR expires_at>now()))$$;
   CREATE FUNCTION public.user_can_read_accountant_company(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.accountant_firm_members m JOIN public.accountant_company_access a ON a.firm_id=m.firm_id WHERE m.user_id=auth.uid() AND m.status='active' AND a.company_id=c AND a.status='active')$$;`);
  const historical = readFileSync("supabase/migrations/20290314000002_protezione_economia_collaboratori_ufficio.sql", "utf8");
  await db.exec(("create or replace function private.office_company_rights(p_company uuid)" + historical.split("create or replace function private.office_company_rights(p_company uuid)")[1].split("create or replace function private.office_order_rights")[0]).replace("private.office_company_rights(", "private.office_company_rights_calcolo("));
  await db.exec(readFileSync("supabase/migrations/20290330110000_diritti_ricalcolo_dopo_cambio_permessi.sql", "utf8"));
  await db.exec(orderRead.visible_rights);
  for (const c of orderRead.columns.filter(c => !["id", "company_id", "sede_id"].includes(c.name))) await db.exec(`ALTER TABLE public.orders ADD COLUMN "${c.name}" ${c.type}`);
  await db.exec(`CREATE FUNCTION private.office_visible_order(p_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=p_id AND o.company_id=public.get_my_company_id() AND (NOT coalesce((SELECT s.only_assigned FROM public.staff_permissions s WHERE s.user_id=auth.uid() AND s.company_id=o.company_id),false) OR o.assigned_to=auth.uid())) AND (public.has_permission_for_company(auth.uid(),'can_view_orders',public.get_my_company_id()) OR private.authorization_orders_read_grant(public.get_my_company_id()))$$`);
  await db.exec(orderRead.order_rights);
  await db.exec("CREATE VIEW private.ordine_valori_protetti AS " + orderRead.protected_view);
  await db.exec(readFileSync("supabase/migrations/20290902167000_action_permissions_order_money_projection.sql", "utf8"));
  expect(await scalar("SELECT count(*)::int FROM private.authorization_actions WHERE action_id=ANY($1) AND binding_ready", [ids])).toBe(0);
  await q("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id=ANY($1)", [[...ids, "can_view_orders.1"]]);
  await q("UPDATE staff_permissions SET must_change_password=false,can_view_order_amounts=false,can_view_costs=false,can_view_margins=false WHERE user_id=$1", [U]);
  await q("INSERT INTO public.orders(id,company_id,total_amount,vat_rate,payment_type,deposit_amount,balance_amount,financing_cost) VALUES($1,$2,1000,22,'standard',400,820,18)", [O, A]);
  await q("SELECT set_config('request.jwt.claim.sub',$1,false)", [U]);
});
afterAll(async () => { await db?.close();if (control) { await control.query("DROP DATABASE IF EXISTS authorization_order_money_fixture");await control.end(); } });
it.each([false, true])("keeps the complete inherited native JSON unchanged with legacy amounts=%s", native => run(async () => {
  await q("UPDATE staff_permissions SET can_view_order_amounts=$1 WHERE user_id=$2", [native, U]);
  expect(await rights()).toEqual(await scalar("SELECT private.authorization_order_money_rights_native($1)", [A]));
})());
it.each(ids)("separates positive %s from the other two kinds of money and from costs", action => run(async () => {
  await policy({ [action]: "allow" });
  const result = await rights() as Record<string, boolean>;
  expect(result.amounts).toBe(false);expect(result.costs).toBe(false);expect(result.margins).toBe(false);
  expect([result.sale_prices, result.contract_amounts, result.authorized_totals]).toEqual(ids.map(id => id === action));
})());
it("projects only the authorized contract fields, retaining NULL for payment amounts", run(async () => {
  await policy({ [ids[1]]: "allow" });
  const row = (await q("SELECT total_amount,vat_rate,deposit_amount,balance_amount,financing_cost FROM private.ordine_valori_protetti WHERE id=$1", [O])).rows[0];
  expect(row).toEqual({ total_amount: "1000.00", vat_rate: "22", deposit_amount: null, balance_amount: null, financing_cost: null });
}));
it("projects authorized installment totals without disclosing the base contract or VAT", run(async () => {
  await policy({ [ids[2]]: "allow" });
  const row = (await q("SELECT total_amount,vat_rate,deposit_amount,balance_amount,financing_cost FROM private.ordine_valori_protetti WHERE id=$1", [O])).rows[0];
  expect(row).toEqual({ total_amount: null, vat_rate: null, deposit_amount: "400.00", balance_amount: "820.00", financing_cost: null });
}));
it.each(ids)("a deny of %s closes full readers without denying either other class", action => run(async () => {
  await q("UPDATE staff_permissions SET can_view_order_amounts=true WHERE user_id=$1", [U]);await policy({ [action]: "deny" });
  const result = await rights() as Record<string, boolean>;
  expect(result.amounts).toBe(false);
  expect([result.sale_prices, result.contract_amounts, result.authorized_totals]).toEqual(ids.map(id => id !== action));
})());
it("enables full native money readers only after all three grants and never changes costs", run(async () => {
  await policy(Object.fromEntries(ids.map(id => [id, "allow" as const])));
  expect(await rights()).toMatchObject({ amounts: true, sale_prices: true, contract_amounts: true, authorized_totals: true, costs: false, margins: false });
}));
it("invalidates a cached result when a saved grant changes and restores exact inheritance", run(async () => {
  await policy({ [ids[1]]: "allow" });expect(await rights()).toMatchObject({ contract_amounts: true });
  await policy({ [ids[1]]: "deny" });expect(await rights()).toMatchObject({ contract_amounts: false });
  await policy();expect(await rights()).toEqual(await scalar("SELECT private.authorization_order_money_rights_native($1)", [A]));
}));
it("rejects unusable candidate grants and keeps foreign company facts closed", run(async () => {
  await q("UPDATE staff_permissions SET can_view_orders=false WHERE user_id=$1", [U]);
  await db.exec("SAVEPOINT invalid_policy");try { await expect(policy({ [ids[0]]: "allow" })).rejects.toMatchObject({ code: "22023" }); } finally { await db.exec("ROLLBACK TO invalid_policy;RELEASE invalid_policy"); }
  expect(await scalar("SELECT private.authorization_order_money_allowed($1,$2)", [B, ids[0]])).toBe(false);
}));
it("keeps real delegation capacity separate by money class, recipient and supported scope", run(async () => {
  await policy({ [ids[1]]: "allow" });
  for (const id of ids) expect(await scalar("SELECT private.authorization_delegation_capacity($1,$2,'company')", [A, id])).toBe(id === ids[1]);
  expect(await scalar("SELECT private.authorization_delegation_capacity($1,$2,'own')", [A, ids[1]])).toBe(false);
  expect(await scalar("SELECT private.authorization_delegation_capacity($1,$2,'company')", [B, ids[1]])).toBe(false);
}));
it("uses the actual administration API to save a positive class and roll back an unusable consultation change", run(async () => {
  const revision = await scalar("SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1", [U]);
  await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [AUTH_ADMIN]);await db.exec("SET LOCAL ROLE authenticated");
  expect(await scalar("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)", [A, U, revision, JSON.stringify({ [ids[1]]: { decision: "allow", scope: "company" } })])).toMatchObject({ changed: true });
  await db.exec("RESET ROLE");
  const saved = await scalar("SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1", [U]);
  const audits = await scalar("SELECT count(*)::int FROM authorization_permission_audit WHERE target_user_id=$1", [U]);
  expect(await scalar("SELECT can_view_order_amounts FROM staff_permissions WHERE user_id=$1", [U])).toBe(false);
  await db.exec("SET LOCAL ROLE authenticated;SAVEPOINT invalid_money_candidate");
  try { await expect(q("SELECT public.authorization_save_user($1,$2,$3,$4,'{}')", [A, U, saved, JSON.stringify({ can_view_orders: false })])).rejects.toMatchObject({ code: "22023" }); }
  finally { await db.exec("ROLLBACK TO invalid_money_candidate;RELEASE invalid_money_candidate;RESET ROLE"); }
  expect(await scalar("SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1", [U])).toBe(saved);
  expect(await scalar("SELECT count(*)::int FROM authorization_permission_audit WHERE target_user_id=$1", [U])).toBe(audits);
}));
it.each(ids)("confers %s through real delegated APIs and reads only that monetary class as the subordinate", action => run(async () => {
  const child = "ff740000-0000-4000-8000-000000000001", managerNode = "ff740000-0000-4000-8000-000000000002", childNode = "ff740000-0000-4000-8000-000000000003";
  await installItemProjection();
  await db.exec("CREATE VIEW public.orders_visibili WITH(security_barrier=true,security_invoker=true) AS " + orderRead.public_view);
  await db.exec("GRANT SELECT ON public.orders_visibili,private.ordine_valori_protetti TO authenticated");
  await q("INSERT INTO profiles(id,company_id) VALUES($1,$2)", [child, A]);await q("INSERT INTO user_roles(user_id,role) VALUES($1,'company_staff')", [child]);
  await q("INSERT INTO staff_permissions(user_id,company_id,must_change_password,can_view_orders,can_view_order_amounts) VALUES($1,$2,false,true,false)", [child, A]);
  await q("INSERT INTO hr_profili(id,company_id,user_id,responsabile_id) VALUES($1,$2,$3,NULL),($4,$2,$5,$1)", [managerNode, A, U, childNode, child]);
  await policy({ [action]: "allow" });
  await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [AUTH_ADMIN]);await db.exec("SET LOCAL ROLE authenticated");
  expect(await scalar("SELECT public.authorization_save_delegation($1,$2,0,$3,NULL,true,'company','branch','{}')", [A, U, ids])).toMatchObject({ changed: true });
  await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [U]);
  expect(await scalar("SELECT public.authorization_save_user($1,$2,0,'{}',$3)", [A, child, JSON.stringify({ [action]: { decision: "allow", scope: "company" } })])).toMatchObject({ changed: true });
  await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [child]);
  expect((await q("SELECT total_amount,deposit_amount FROM public.orders_visibili WHERE id=$1", [O])).rows).toEqual([{ total_amount: action === ids[1] ? "1000.00" : null, deposit_amount: action === ids[2] ? "400.00" : null }]);
  expect((await q("SELECT unit_price,purchase_price FROM public.authorization_order_items")).rows).toEqual([{ unit_price: action === ids[0] ? "125" : null, purchase_price: null }]);
  await db.exec("RESET ROLE");expect(await scalar("SELECT can_view_order_amounts FROM staff_permissions WHERE user_id=$1", [child])).toBe(false);
})());
it.each([ids[0], ids[2]])("uses the native phase/line value readers under only %s", action => run(async () => {
  await db.exec(`CREATE TABLE public.order_work_phases(id uuid PRIMARY KEY,company_id uuid,importo_venduto numeric);
   CREATE TABLE public.order_work_phase_voci(id uuid PRIMARY KEY,company_id uuid,importo numeric)`);
  const native = readFileSync("supabase/migrations/20290327110000_fasi_voci_importi_protetti.sql", "utf8");
  await db.exec("create or replace function private.diritti_economici_azienda" + native.split("create or replace function private.diritti_economici_azienda")[1].split("create or replace function private.voce_costo_manodopera")[0]);
  await q("INSERT INTO order_work_phases VALUES($1,$2,1300)", [O, A]);await q("INSERT INTO order_work_phase_voci VALUES($1,$2,50)", [O, A]);
  const migration = readFileSync("supabase/migrations/20290902168000_action_permissions_order_money_readers.sql", "utf8");
  await db.exec("DO $phase_values$" + migration.split("DO $phase_values$")[1].split("END $phase_values$;")[0] + "END $phase_values$;");
  await policy({ [action]: "allow" });
  expect(await scalar("SELECT private.voce_importo($1)", [O])).toBe(action === ids[0] ? "50" : null);
  expect(await scalar("SELECT private.fase_importo_venduto($1)", [O])).toBe(action === ids[2] ? "1300" : null);
})());
it("keeps native financial sums and limits a positive totals grant to assigned resources", run(async () => {
  await db.exec(`CREATE TABLE public.documenti_fiscali(id uuid,company_id uuid,sdi_stato text);
   CREATE TABLE public.unita_immobiliari(id uuid PRIMARY KEY,company_id uuid,order_id uuid);
   CREATE TABLE public.unita_movimenti(unita_id uuid,stornato_at timestamptz,tipo text,prima_nota_id uuid,importo_cassa numeric,importo numeric);
   CREATE FUNCTION private.fattura_crediti_per_commessa_scope(c uuid,ids uuid[],ignored uuid) RETURNS TABLE(order_id uuid,documento_id uuid,invoice_id uuid,numero text,pagato_lordo numeric,scadenza date,credito_lordo numeric) LANGUAGE plpgsql AS $$BEGIN IF cardinality(ids)>0 THEN RAISE EXCEPTION 'This fixture has no measured contracts';END IF;RETURN;END$$`);
  const history = JSON.parse(readFileSync("src/test/fixtures/authorization-order-financial-read-native.json", "utf8")) as { routines: { source: string }[] };
  const source = history.routines.find(r => r.source.includes("FUNCTION private.commercial_raw_rpc_"))!.source;
  await db.exec(source.replace(/FUNCTION private\.commercial_raw_rpc_\d+\(/, "FUNCTION public.commesse_importi_finanziari("));
  const migration = readFileSync("supabase/migrations/20290902168000_action_permissions_order_money_readers.sql", "utf8");
  await db.exec("DO $financial$" + migration.split("DO $financial$")[1].split("END $financial$;")[0] + "END $financial$;");
  await q("UPDATE orders SET order_type='cliente' WHERE id=$1", [O]);
  await q("INSERT INTO unita_immobiliari VALUES($1,$2,$1)", [O, A]);
  await q("INSERT INTO unita_movimenti VALUES($1,NULL,'acconto',$1,100,120),($1,NULL,'permuta',NULL,0,30)", [O]);
  await policy({ [ids[2]]: "allow" });
  expect((await q("SELECT id,incasso_unita_lordo,coperto_unita_netto,permuta_unita_netto FROM public.commesse_importi_finanziari($1,$2)", [A, [O]])).rows).toEqual([{ id: O, incasso_unita_lordo: "100", coperto_unita_netto: "120", permuta_unita_netto: "30" }]);
  await q("UPDATE staff_permissions SET only_assigned=true WHERE user_id=$1", [U]);
  expect((await q("SELECT id FROM public.commesse_importi_finanziari($1,$2)", [A, [O]])).rows).toEqual([]);
}));
const installItemProjection = async () => {
  await db.exec(`CREATE TABLE public.order_items(id uuid PRIMARY KEY,order_id uuid REFERENCES public.orders(id),name text,quantity numeric,unit_price numeric,discount_percent numeric,purchase_price numeric);
   CREATE FUNCTION public.get_order_company_id(_order uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT company_id FROM public.orders WHERE id=_order$$;
   ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
   CREATE POLICY native_item_row ON public.order_items FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.orders WHERE id=order_id AND company_id=public.get_my_company_id()) AND public.has_permission_for_company(auth.uid(),'can_view_orders',public.get_my_company_id()));
   CREATE POLICY native_source_privacy ON public.order_items AS RESTRICTIVE FOR SELECT TO authenticated USING(name<>'Restricted source');
   CREATE POLICY costi_solo_con_permesso ON public.order_items AS RESTRICTIVE FOR SELECT TO authenticated USING(public.has_permission_for_company(auth.uid(),'can_view_costs',public.get_my_company_id()));
   CREATE VIEW public.order_items_senza_prezzi WITH(security_barrier=true) AS SELECT order_items.id,order_items.order_id,order_items.name,order_items.quantity,order_items.unit_price,order_items.discount_percent,NULL::numeric AS purchase_price FROM public.order_items order_items WHERE name<>'Restricted source' AND EXISTS(SELECT 1 FROM public.orders WHERE id=order_id AND company_id=public.get_my_company_id());
   GRANT USAGE ON SCHEMA private TO authenticated;GRANT SELECT ON public.orders,public.order_items,public.order_items_senza_prezzi TO authenticated;`);
  await q("INSERT INTO public.order_items VALUES($1,$1,'Real stored item',2,125,10,40)", [O]);
  await q("INSERT INTO public.order_items VALUES('ff720000-0000-4000-8000-000000000001',$1,'Restricted source',1,9999,0,500)", [O]);
  const migration = readFileSync("supabase/migrations/20290902168000_action_permissions_order_money_readers.sql", "utf8");
  await db.exec(migration.split("DO $item_projection$")[0].replace(/^BEGIN;\n/m, ""));
  await db.exec("DO $item_projection$" + migration.split("DO $item_projection$")[1].split("END $item_projection$;")[0] + "END $item_projection$;");
  await db.exec("CREATE POLICY authorization_order_item_prices" + migration.split("CREATE POLICY authorization_order_item_prices")[1].split("CREATE FUNCTION private.authorization_order_items_bootstrap")[0]);
  await db.exec("SET LOCAL search_path=public");
};
it("denies raw and older-view price bypasses while keeping authorized quantity and costs", run(async () => {
  await installItemProjection();await q("UPDATE staff_permissions SET can_view_costs=true WHERE user_id=$1", [U]);
  await db.exec("SET LOCAL ROLE authenticated");expect((await q("SELECT unit_price FROM public.order_items")).rows).toEqual([{ unit_price: "125" }]);
  await db.exec("RESET ROLE");await policy({ [ids[0]]: "deny" });await db.exec("SET LOCAL ROLE authenticated");
  expect((await q("SELECT unit_price FROM public.order_items")).rows).toEqual([]);
  expect((await q("SELECT quantity,unit_price,purchase_price FROM public.authorization_order_items")).rows).toEqual([{ quantity: "2", unit_price: null, purchase_price: "40" }]);
  expect((await q("SELECT unit_price FROM public.order_items_senza_prezzi")).rows).toEqual([{ unit_price: null }]);
  await db.exec("RESET ROLE");await policy();await db.exec("SET LOCAL ROLE authenticated");expect((await q("SELECT unit_price FROM public.order_items")).rows).toEqual([{ unit_price: "125" }]);
  await db.exec("RESET ROLE");
}));
it("lets a verified positive price grant use only the native visible rows without revealing costs or promoting coarse flags", run(async () => {
  await installItemProjection();await q("UPDATE staff_permissions SET can_view_orders=false WHERE user_id=$1", [U]);
  await policy({ "can_view_orders.1": "allow", [ids[0]]: "allow" });await db.exec("SET LOCAL ROLE authenticated");
  expect((await q("SELECT name,quantity,unit_price,purchase_price FROM public.authorization_order_items")).rows).toEqual([{ name: "Real stored item", quantity: "2", unit_price: "125", purchase_price: null }]);
  await db.exec("RESET ROLE");expect(await scalar("SELECT can_view_order_amounts FROM staff_permissions WHERE user_id=$1", [U])).toBe(false);
}));
it("keeps projected rows inside explicit consultation denial and builds at most two fixed snapshots for one or two hundred rows", run(async () => {
  await installItemProjection();
  await q("UPDATE staff_permissions SET can_view_costs=true WHERE user_id=$1", [U]);
  await policy({ "can_view_orders.1": "deny", [ids[0]]: "deny" });
  await db.exec("SET LOCAL ROLE authenticated");
  expect((await q("SELECT id FROM public.authorization_order_items")).rows).toEqual([]);
  expect((await q("SELECT id FROM public.order_items_senza_prezzi")).rows).toEqual([]);
  await db.exec("RESET ROLE");await policy({ "can_view_orders.1": "allow", [ids[0]]: "allow" });
  const native = (await q("SELECT prosrc,pg_get_functiondef(oid) definition FROM pg_proc WHERE oid='private.authorization_build_snapshot(uuid,uuid)'::regprocedure")).rows[0];
  await db.exec("CREATE SEQUENCE private.order_money_snapshot_probe");
  await db.exec(String(native.definition).replace(String(native.prosrc), String(native.prosrc).replace("\nBEGIN\n", "\nBEGIN\n PERFORM nextval('private.order_money_snapshot_probe');\n")));
  const count = async () => {
    await db.exec("ALTER SEQUENCE private.order_money_snapshot_probe RESTART WITH 1");
    await db.exec("SELECT set_config('eic_diritti.giro', (coalesce(nullif(current_setting('eic_diritti.giro',true),''),'0')::int+1)::text,true)");
    await db.exec("SET LOCAL ROLE authenticated");await q("SELECT array_agg(unit_price) FROM public.authorization_order_items");await db.exec("RESET ROLE");
    return scalar("SELECT CASE WHEN is_called THEN last_value::int ELSE 0 END FROM private.order_money_snapshot_probe");
  };
  expect(await count()).toBe(2);
  await q("INSERT INTO public.order_items SELECT ('ff730000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,$1,'Batch',1,5,0,2 FROM generate_series(1,199)n", [O]);
  expect(await count()).toBe(2);
  await policy();expect(await count()).toBe(0);
}));

it.skipIf(process.env.EIC_AUTH_ORDER_MONEY_REST !== "1")("uses real PostgREST row reads and native FK embedding aliases/hints with both price projections", async () => {
  if (!control || process.env.EIC_AUTH_LOCAL_TEST !== "1") throw Error("Only the isolated native REST fixture is accepted");
  await db.exec("BEGIN");
  try {
    await installItemProjection();
    await q("UPDATE staff_permissions SET can_view_costs=true WHERE user_id=$1", [U]);
    await policy({ [ids[0]]: "deny" });
    await db.exec("COMMIT");
  } catch (error) { await db.exec("ROLLBACK");throw error; }
  const directory = mkdtempSync(join(tmpdir(), "eic-order-money-rest-"));
  const secret = "isolated-order-money-native-http-proof-20261205-6559";
  const encoded = (data: object) => Buffer.from(JSON.stringify(data)).toString("base64url");
  const jwt = encoded({ alg: "HS256", typ: "JWT" }) + "." + encoded({ sub: U, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 300 });
  const token = jwt + "." + createHmac("sha256", secret).update(jwt).digest("base64url");
  writeFileSync(join(directory, "postgrest.conf"), `db-uri = "postgresql://postgres@127.0.0.1:${process.env.EIC_AUTH_ORDERS_PG_PORT ?? 6556}/authorization_order_money_fixture"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${secret}"\nserver-host = "127.0.0.1"\nserver-port = 6559\n`);
  const server = spawn(process.env.EIC_AUTH_PGRST_BIN ?? "/Users/andriciuc/outputs/implementazione-permessi-20261203/postgrest-16.6", [join(directory, "postgrest.conf")]);
  let logs = "";
  server.stdout.on("data", chunk => { logs += String(chunk); });server.stderr.on("data", chunk => { logs += String(chunk); });
  const request = async (path: string, route = false) => {
    const url = "http://127.0.0.1:6559/" + path;
    const rewritten = route ? protectedOrderMoneyUrl(url.replace("6559/", "6559/rest/v1/")).replace("6559/rest/v1/", "6559/") : url;
    const response = await fetch(rewritten, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(3000) });
    const data: unknown = await response.json();
    expect({ status: response.status, data }, logs).toMatchObject({ status: 200 });return data;
  };
  try {
    let up = false;
    for (let attempt = 0; attempt < 60 && !up; attempt++) {
      try { up = (await fetch("http://127.0.0.1:6559/", { signal: AbortSignal.timeout(250) })).status < 500; } catch { /* Own listener is still starting. */ }
      if (!up) await new Promise(resolve => setTimeout(resolve, 50));
    }
    expect(up, logs).toBe(true);
    setOrderMoneyProjection(true);
    expect(await request("order_items?select=unit_price")).toEqual([]);
    expect(await request("order_items?select=quantity,unit_price,purchase_price", true)).toEqual([{ quantity: 2, unit_price: null, purchase_price: 40 }]);
    expect(await request("order_items_senza_prezzi?select=quantity,unit_price")).toEqual([{ quantity: 2, unit_price: null }]);
    expect(await request(`orders?id=eq.${O}&select=id,items:order_items!order_id(id,quantity,unit_price)`, true)).toEqual([{ id: O, items: [{ id: O, quantity: 2, unit_price: null }] }]);
    expect(await request(`orders?id=eq.${O}&select=id,order_items_senza_prezzi!order_id(id,quantity,unit_price)`, true)).toEqual([{ id: O, order_items_senza_prezzi: [{ id: O, quantity: 2, unit_price: null }] }]);
  } finally {
    setOrderMoneyProjection(false);
    if (server.exitCode === null) {
      server.kill("SIGTERM");
      await new Promise<void>(resolve => { server.once("exit", () => resolve());setTimeout(() => { if (server.exitCode === null) server.kill("SIGKILL");resolve(); }, 3000).unref(); });
    }
    rmSync(directory, { recursive: true, force: true });
  }
}, 15000);
