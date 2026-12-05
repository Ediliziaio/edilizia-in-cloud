import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import nativeHistory from "../fixtures/authorization-order-native-history.json";
import nativeRead from "../fixtures/authorization-order-read-native.json";
import nativeFinancialRead from "../fixtures/authorization-order-financial-read-native.json";
import nativeCustomerRead from "../fixtures/authorization-order-customer-read-native.json";
import { pianificaFasi } from "@/lib/orders/pianoFasiNuovaCommessa";
import { calendarioCantiere } from "@/lib/orders/sottofasi";
import {
  authorizationDatabaseFixture,
  AUTH_ADMIN,
  AUTH_STAFF,
  AUTH_OTHER_ADMIN,
  AUTH_COMPANY_A as A,
  AUTH_COMPANY_B as B,
} from "../fixtures/authorizationDatabase";
import { authorizationLocationsFixture } from "../fixtures/authorizationLocations";
import { authorizationOrderCommissionNative } from "../fixtures/authorizationOrderCommission";
import {
  orderNativeEntrypoints,
  orderNativeDefinition,
} from "../fixtures/authorizationOrderNative";

const O = "ff210000-0000-4000-8000-000000000001",
  OTHER = "ff210000-0000-4000-8000-000000000002";
interface Database {
  exec(sql: string): Promise<unknown>;
  query<T extends Record<string, unknown>>(
    sql: string,
    args?: unknown[],
  ): Promise<{ rows: T[] }>;
  close(): Promise<void>;
}
interface NativeClient {
  connect(): Promise<void>;
  end(): Promise<void>;
  query(
    sql: string,
    args?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[] }>;
}
const nativeRequested = process.env.EIC_AUTH_ORDERS_PG === "1";
const nativeConfig = {
  host: "127.0.0.1",
  port: Number(process.env.EIC_AUTH_ORDERS_PG_PORT ?? 6546),
  user: "postgres",
  connectionTimeoutMillis: 3000,
};
let nativeControl: NativeClient | undefined;
let nativeConstructor:
  | (new (config: Record<string, unknown>) => NativeClient)
  | undefined;
let db: Database;
const q = (sql: string, args: unknown[] = []) =>
  db.query<Record<string, unknown>>(sql, args);
const value = async (sql: string, args: unknown[] = []): Promise<unknown> =>
  Object.values((await q(sql, args)).rows[0])[0];
const actor = async (id = AUTH_STAFF) => {
  await db.exec("RESET ROLE");
  await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [id]);
  await db.exec("SET LOCAL ROLE authenticated");
};
const rule = async (actions: Record<string, string>, corruptStoredPolicy = false) => {
  await db.exec("RESET ROLE");
  if (corruptStoredPolicy) await db.exec("SET LOCAL session_replication_role=replica");
  await q(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
    [
      JSON.stringify({
        version: 1,
        actions: Object.fromEntries(
          Object.entries(actions).map(([id, decision]) => [
            id,
            { decision, scope: "company" },
          ]),
        ),
      }),
      AUTH_STAFF,
      A,
    ],
  );
  if (corruptStoredPolicy) await db.exec("SET LOCAL session_replication_role=origin");
  await actor();
};
const run = (fn: () => Promise<void>) => async () => {
  await db.exec("RESET ROLE;BEGIN");
  try {
    await fn();
  } finally {
    await db.exec("ROLLBACK;RESET ROLE");
  }
};
const rejected = async (sql: string, args: unknown[] = []) => {
  await db.exec("SAVEPOINT rejected");
  try {
    await expect(q(sql, args)).rejects.toMatchObject({ code: "42501" });
  } finally {
    await db.exec("ROLLBACK TO rejected;RELEASE rejected");
  }
};
beforeAll(async () => {
  if (nativeRequested) {
    if (process.env.EIC_AUTH_LOCAL_TEST !== "1")
      throw Error("Only the isolated local cluster is accepted");
    const sdk = createRequire(import.meta.url)(
      resolve("scripts/fixtures/authorization-runtime/node_modules/pg"),
    ) as { Client: new (config: Record<string, unknown>) => NativeClient };
    nativeConstructor = sdk.Client;
    nativeControl = new sdk.Client({ ...nativeConfig, database: "postgres" });
    await nativeControl.connect();
    expect(
      Object.values(
        (await nativeControl.query("SHOW server_version")).rows[0],
      )[0],
    ).toMatch(/^17\./);
    await nativeControl.query("CREATE DATABASE authorization_orders_fixture");
    const client = new sdk.Client({
      ...nativeConfig,
      database: "authorization_orders_fixture",
    });
    await client.connect();
    await client.query("SET statement_timeout='8s'");
    db = {
      exec: (sql) => client.query(sql),
      query: async <T extends Record<string, unknown>>(
        sql: string,
        args?: unknown[],
      ) => (await client.query(sql, args)) as { rows: T[] },
      close: () => client.end(),
    };
  } else {
    db = new PGlite();
  }
  await db.exec(authorizationDatabaseFixture());
  await db.exec(authorizationLocationsFixture);
  await db.exec(`ALTER TABLE orders ADD COLUMN description text,ADD COLUMN internal_notes text,ADD COLUMN created_by uuid,
 ADD COLUMN created_at timestamptz DEFAULT now(),ADD COLUMN updated_at timestamptz DEFAULT now(),ADD COLUMN version int DEFAULT 0,
 ADD COLUMN assigned_to uuid,ADD COLUMN capomastro_user_id uuid,ADD COLUMN customer_id uuid,ADD COLUMN client_name text,
 ADD COLUMN current_status_id uuid,ADD COLUMN status text DEFAULT 'open',ADD COLUMN total_amount numeric DEFAULT 0,ADD COLUMN balance_paid boolean DEFAULT false,
 ADD COLUMN balance_amount numeric DEFAULT 0,ADD COLUMN percentuale_avanzamento numeric DEFAULT 0,
 ADD COLUMN deleted_at timestamptz,ADD COLUMN deleted_by uuid;
 ALTER TABLE orders ADD CONSTRAINT order_company_fk FOREIGN KEY(company_id) REFERENCES companies(id) ON DELETE CASCADE;
 ALTER TABLE orders ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON orders TO authenticated;
 CREATE POLICY native_order_read ON orders FOR SELECT TO authenticated USING(public.has_permission_for_company(auth.uid(),'can_view_orders',company_id));
 CREATE POLICY native_order_insert ON orders FOR INSERT TO authenticated WITH CHECK(public.has_permission_for_company(auth.uid(),'can_edit_orders',company_id));
 CREATE POLICY native_order_update ON orders FOR UPDATE TO authenticated USING(public.has_permission_for_company(auth.uid(),'can_edit_orders',company_id)) WITH CHECK(public.has_permission_for_company(auth.uid(),'can_edit_orders',company_id));
 CREATE POLICY native_order_delete ON orders FOR DELETE TO authenticated USING(public.has_permission_for_company(auth.uid(),'can_delete_orders',company_id));
 INSERT INTO orders(id,company_id,description,internal_notes,created_by,total_amount) VALUES('${O}','${A}','Originale','Da conservare','${AUTH_STAFF}',427000),('${OTHER}','${B}','Altra azienda','Privato','${AUTH_ADMIN}',999);
 INSERT INTO orders(id,company_id,description,created_by) SELECT ('ff220000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'${A}','Batch','${AUTH_STAFF}' FROM generate_series(1,200)n;
 CREATE FUNCTION public.native_payment_callback(_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
 BEGIN IF NOT public.has_permission_for_company(auth.uid(),'can_manage_payments',(SELECT company_id FROM public.orders WHERE id=_id)) THEN RAISE EXCEPTION 'Payment denied' USING ERRCODE='42501';END IF;
 UPDATE public.orders SET balance_paid=true WHERE id=_id;END $$;
 CREATE TABLE tasks(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,order_id uuid,status text);
 ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE ON tasks TO authenticated;
 CREATE POLICY native_tasks ON tasks FOR ALL TO authenticated USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id());
 INSERT INTO tasks(company_id,order_id,status) VALUES('${A}','${O}','open');
 CREATE FUNCTION public.native_status_callback() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN
 IF NEW.status='completed' THEN
  PERFORM public.authorization_orders_legacy_fence(NEW.company_id,NEW.order_id,'status',jsonb_build_object('status','completed'));
  UPDATE public.orders SET status='completed' WHERE id=NEW.order_id AND company_id=NEW.company_id;
 END IF;RETURN NEW;END $$;
 CREATE TRIGGER native_status AFTER UPDATE ON tasks FOR EACH ROW EXECUTE FUNCTION public.native_status_callback();
 CREATE TEMP TABLE nested_attack(n int);GRANT ALL ON nested_attack TO authenticated;
 CREATE FUNCTION public.nested_order_attack() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER AS $$BEGIN
 UPDATE public.orders SET status='forged' WHERE id='${O}';RETURN NEW;END $$;
 CREATE TRIGGER attack AFTER INSERT ON nested_attack FOR EACH ROW EXECUTE FUNCTION public.nested_order_attack();`);
  for (const [version, name] of [
    ["20290809010000", "compatibility"],
    ["20290809020000", "runtime"],
    ["20290809030000", "delegation"],
    ["20290809040000", "resource_bindings"],
    ["20290810120000", "orders"],
  ])
    await db.exec(
      readFileSync(
        `supabase/migrations/${version}_action_permissions_${name}.sql`,
        "utf8",
      ),
    );
  await db.exec(`
 ALTER TABLE profiles ADD COLUMN first_name text,ADD COLUMN last_name text;
 CREATE TYPE public.app_role AS ENUM('super_admin','company_admin','company_staff','customer');
 CREATE TABLE private.order_creation_requests(request_id uuid PRIMARY KEY,company_id uuid,actor_id uuid,payload jsonb,order_id uuid);
 CREATE TABLE private.order_native_calls(entry_name text);
 CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$SELECT current_setting('role',true)$$;
 CREATE FUNCTION public.has_role(u uuid,r public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=u AND role=r::text)$$;
 CREATE FUNCTION public.user_can_access_company(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND company_id=c AND NOT is_blocked)$$;
 CREATE FUNCTION public.assert_permesso(p text,a text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN IF NOT public.has_permission_for_company(auth.uid(),p,public.get_my_company_id()) THEN RAISE EXCEPTION 'Native permission denied' USING ERRCODE='42501';END IF;END $$;
 CREATE TABLE private.order_commercial_boundary(company_id uuid,order_id uuid,restricted boolean,readable boolean,writable boolean);
 CREATE FUNCTION private.commercial_rpc_restricted(c uuid,ids uuid[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM private.order_commercial_boundary WHERE order_id=ANY(ids) AND restricted)$$;
 CREATE FUNCTION public.commercial_document_access(c uuid,t text,id uuid,a text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce((SELECT CASE WHEN a='view' THEN readable ELSE writable END FROM private.order_commercial_boundary WHERE company_id=c AND order_id=id),false)$$;
 GRANT USAGE ON SCHEMA private TO authenticated;
 GRANT EXECUTE ON FUNCTION private.commercial_rpc_restricted(uuid,uuid[]) TO authenticated;
 CREATE TABLE public.order_statuses(id uuid PRIMARY KEY,company_id uuid,name text,position integer DEFAULT 0,is_support_phase boolean DEFAULT false,is_default boolean DEFAULT false);
 CREATE TABLE public.order_status_history(order_id uuid,status_id uuid,changed_by uuid);
 CREATE TABLE public.order_events(order_id uuid,company_id uuid,event_type text,payload jsonb,actor_id uuid,actor_name text);
 INSERT INTO order_statuses(id,company_id,name,position) VALUES('ff230000-0000-4000-8000-000000000001','${A}','Da avviare',0),('ff230000-0000-4000-8000-000000000002','${A}','In corso',1),('ff230000-0000-4000-8000-000000000003','${B}','Stato esterno',0);
 `);
  for (const spec of orderNativeEntrypoints()) {
    const [name, types] = spec.signature.slice(0, -1).split("("),
      args = types
        .split(",")
        .map((type, i) => `${spec.proargnames[i]} ${type}`)
        .join(",");
    const result = ["change_order_status", "set_order_trashed"].includes(name)
      ? "void"
      : "jsonb";
    await db.exec(
      `CREATE FUNCTION public.${name}(${args}) RETURNS ${result} LANGUAGE plpgsql AS $$BEGIN ${result === "void" ? "RETURN;" : "RETURN NULL;"} END $$;`,
    );
    const oid = (await value("SELECT $1::regprocedure::oid", [
      spec.signature,
    ])) as number;
    await db.exec(orderNativeDefinition(spec, oid));
  }
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810121000_action_permissions_order_native_entries.sql",
      "utf8",
    ),
  );

  await db.exec(`ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS order_code text, ADD COLUMN IF NOT EXISTS payment_type text,ADD COLUMN IF NOT EXISTS expected_date date,ADD COLUMN IF NOT EXISTS vat_rate numeric,ADD COLUMN IF NOT EXISTS payment_terms jsonb,ADD COLUMN IF NOT EXISTS vat_breakdown jsonb,ADD COLUMN IF NOT EXISTS warehouse_arrival_date date,ADD COLUMN IF NOT EXISTS work_start_date date,ADD COLUMN IF NOT EXISTS work_end_date date,ADD COLUMN IF NOT EXISTS financing_cost numeric,ADD COLUMN IF NOT EXISTS financing_cost_mode text,ADD COLUMN IF NOT EXISTS has_building_bonus boolean,ADD COLUMN IF NOT EXISTS destination_warehouse_id uuid,ADD COLUMN IF NOT EXISTS work_address text,ADD COLUMN IF NOT EXISTS work_description text,ADD COLUMN IF NOT EXISTS materials_location text,ADD COLUMN IF NOT EXISTS work_lat numeric,ADD COLUMN IF NOT EXISTS work_lng numeric,ADD COLUMN IF NOT EXISTS tetto_importo numeric,ADD COLUMN IF NOT EXISTS riferimento_committente text,ADD COLUMN IF NOT EXISTS deposit_amount numeric,ADD COLUMN IF NOT EXISTS deposit_paid boolean,ADD COLUMN IF NOT EXISTS deposit_paid_date date,ADD COLUMN IF NOT EXISTS deposit_expected_date date,ADD COLUMN IF NOT EXISTS deposit_2_amount numeric,ADD COLUMN IF NOT EXISTS deposit_2_paid boolean,ADD COLUMN IF NOT EXISTS deposit_2_paid_date date,ADD COLUMN IF NOT EXISTS deposit_2_expected_date date,ADD COLUMN IF NOT EXISTS balance_paid_date date,ADD COLUMN IF NOT EXISTS balance_expected_date date,ADD COLUMN IF NOT EXISTS financing_amount numeric,ADD COLUMN IF NOT EXISTS financing_paid boolean,ADD COLUMN IF NOT EXISTS financing_paid_date date,ADD COLUMN IF NOT EXISTS financing_expected_date date;
 CREATE TABLE private.office_projection_fields(table_name text,column_name text,right_name text);
 INSERT INTO private.office_projection_fields VALUES ('orders','total_amount','amounts'),('orders','deposit_amount','amounts'),('orders','deposit_2_amount','amounts'),('orders','balance_amount','amounts'),('orders','financing_amount','amounts'),('orders','vat_rate','amounts'),('orders','payment_type','amounts'),('orders','tetto_importo','amounts'),('orders','financing_cost','costs'),('orders','financing_cost_mode','costs'),('orders','deposit_paid','payments'),('orders','deposit_paid_date','payments'),('orders','deposit_2_paid','payments'),('orders','deposit_2_paid_date','payments'),('orders','balance_paid','payments'),('orders','balance_paid_date','payments'),('orders','financing_paid','payments'),('orders','financing_paid_date','payments'),('orders','vat_breakdown','amounts'),('orders','payment_terms','amounts');
 CREATE FUNCTION private.office_company_rights(c uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT jsonb_build_object('amounts',public.has_permission_for_company(auth.uid(),'can_view_order_amounts',c),'costs',public.has_permission_for_company(auth.uid(),'can_view_costs',c),'payments',public.has_permission_for_company(auth.uid(),'can_manage_payments',c)) $$;
 CREATE FUNCTION public.can_see_order(_order_id uuid,_assigned_to uuid,_warehouse_id uuid DEFAULT NULL) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT EXISTS(SELECT 1 FROM public.orders WHERE id=_order_id AND company_id=public.get_my_company_id())$$;
 `);
  await db.exec(
    readFileSync(
      "src/test/fixtures/authorization-order-money-guard.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810122000_action_permissions_order_save.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810122500_action_permissions_order_status.sql",
      "utf8",
    ),
  );
  await db.exec(`
 ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS order_type text DEFAULT 'cliente',ADD COLUMN IF NOT EXISTS valorizzazione text,
 ADD COLUMN IF NOT EXISTS appalto_contratto_id uuid,ADD COLUMN IF NOT EXISTS indirizzo_lavori text,ADD COLUMN IF NOT EXISTS workflow_kind text DEFAULT 'commessa';
 CREATE TABLE public.warehouses(id uuid PRIMARY KEY,company_id uuid);
 CREATE FUNCTION public.commercial_row_access(c uuid,d jsonb,a text DEFAULT 'view') RETURNS boolean LANGUAGE sql AS $$SELECT coalesce((d->>'commercial_denied')::boolean,false)=false$$;
 CREATE FUNCTION public.commercial_ancestor_access(c uuid,d jsonb,a text DEFAULT 'view') RETURNS boolean LANGUAGE sql AS $$SELECT coalesce((d->>'ancestor_denied')::boolean,false)=false$$;
 INSERT INTO sedi(id,company_id,nome,tipo) VALUES('ff240000-0000-4000-8000-000000000001','${A}','Sede locale','sede'),('ff240000-0000-4000-8000-000000000002','${B}','Sede esterna','sede');
 INSERT INTO warehouses VALUES('ff250000-0000-4000-8000-000000000001','${A}'),('ff250000-0000-4000-8000-000000000002','${B}');
 `);
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810123000_action_permissions_order_create.sql",
      "utf8",
    ),
  );
  // Real native trash body; dependencies are empty synthetic business tables.
  // Actual detachment and all native table callbacks are covered by replay.
  await db.exec(`
 ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS parent_contract_id uuid;
 ALTER TABLE public.invoices ADD COLUMN order_id uuid;
 ALTER TABLE public.company_costs ADD COLUMN order_id uuid,ADD COLUMN allocations jsonb;
 CREATE TABLE public.order_installments(order_id uuid,is_paid boolean,invoice_id uuid,documento_fiscale_id uuid);
 CREATE TABLE public.documenti_fiscali(ordine_id uuid,deleted_at timestamptz);
 CREATE TABLE public.fattura_ordine(ordine_id uuid);
 CREATE TABLE public.sal_records(order_id uuid,stato text);
 CREATE TABLE public.sal_subappaltatori(order_id uuid);
 CREATE TABLE public.contratti_subappalto(order_id uuid);
 CREATE TABLE public.purchase_orders(order_id uuid);
 CREATE TABLE public.stock_units(reserved_order_id uuid,delivered_to_order_id uuid);
 CREATE TABLE public.order_items(order_id uuid,is_paid boolean,deposit_paid boolean,balance_paid boolean);
 CREATE TABLE public.order_employees(order_id uuid,hours_worked numeric,total_cost numeric);
 CREATE TABLE public.order_external_teams(order_id uuid,total_cost numeric,is_paid boolean);
 CREATE TABLE public.order_salespeople(order_id uuid,is_paid boolean);
 CREATE TABLE public.campo_rapportini(order_id uuid,stato text);
 `);
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810124000_action_permissions_order_trash.sql",
      "utf8",
    ),
  );
  const present = new Set(
    (
      await q(
        "SELECT attname FROM pg_attribute WHERE attrelid='public.orders'::regclass AND attnum>0 AND NOT attisdropped",
      )
    ).rows.map((r) => r.attname),
  );
  for (const column of nativeRead.columns) {
    if (
      !/^[a-z_][a-z_0-9]*$/.test(column.name) ||
      !/^(uuid|text|numeric(?:\(\d+,\d+\))?|date|timestamp with time zone|boolean|integer|double precision|jsonb|time without time zone|text\[\])$/.test(
        column.type,
      )
    )
      throw Error("Unexpected native order column");
    if (!present.has(column.name))
      await db.exec(
        `ALTER TABLE public.orders ADD COLUMN "${column.name}" ${column.type}`,
      );
  }
  // Native visibility and projection bodies; synthetic identity/assignment
  // adapters supply the surrounding schema. Full replay uses real adapters.
  await db.exec(`
 CREATE OR REPLACE FUNCTION public.get_my_company_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT CASE WHEN EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=auth.uid() AND m.company_id=nullif(current_setting('test.selected_company',true),'')::uuid AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now())) THEN nullif(current_setting('test.selected_company',true),'')::uuid ELSE p.company_id END FROM public.profiles p WHERE p.id=auth.uid()$$;
 CREATE FUNCTION public.get_effective_company_id() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT public.get_my_company_id()$$;
 CREATE FUNCTION public.get_user_company_id(u uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT company_id FROM public.profiles WHERE id=u$$;
 CREATE FUNCTION public.has_permission(u uuid,p text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT public.has_permission_for_company(u,p,public.get_my_company_id())$$;
 CREATE FUNCTION public.e_solo_campo() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role IN('employee','worker')) AND NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role IN('company_admin','company_staff','super_admin'))$$;
 CREATE FUNCTION public.user_can_read_accountant_company(c uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
 CREATE FUNCTION public.is_warehouse_user() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce(bool_or(only_my_warehouse),false) FROM public.staff_permissions WHERE user_id=auth.uid() AND company_id=public.get_my_company_id()$$;
 CREATE FUNCTION public.get_my_warehouse_ids() RETURNS uuid[] LANGUAGE sql STABLE AS $$SELECT '{}'::uuid[]$$;
 CREATE FUNCTION public.order_has_item_in_my_warehouse(o uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
 CREATE TABLE public.order_campo_assignments(order_id uuid,user_id uuid);
 ALTER TABLE public.order_employees ADD COLUMN user_id uuid;
 ALTER TABLE public.order_salespeople ADD COLUMN user_id uuid;
 CREATE FUNCTION public.order_has_employee_for_user(o uuid,u uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.order_employees WHERE order_id=o AND user_id=u)$$;
 CREATE FUNCTION public.order_has_salesperson_for_user(o uuid,u uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.order_salespeople WHERE order_id=o AND user_id=u)$$;
 CREATE POLICY native_assignment_read ON public.orders FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.order_campo_assignments WHERE order_id=orders.id AND user_id=auth.uid()) OR public.order_has_employee_for_user(id,auth.uid()) OR public.order_has_salesperson_for_user(id,auth.uid()));
 GRANT SELECT ON public.order_campo_assignments TO authenticated;
 `);
  for (const sql of [
    nativeRead.can_see,
    nativeRead.legacy_visible,
    nativeRead.order_rights,
    nativeRead.visible_rights,
    nativeRead.write_allowed,
    nativeRead.write,
  ])
    await db.exec(sql);
  // The actual minimum picker query; only its enum cast is adapted to the
  // fixture's text role column. Production/full replay retain native types.
  await db.exec(`ALTER TABLE public.profiles ADD COLUMN email text;
  INSERT INTO public.profiles(id,company_id,first_name,last_name,email) VALUES
  ('ff270000-0000-4000-8000-000000000001','${A}','Cliente','Sintetico','cliente@example.test'),
  ('ff270000-0000-4000-8000-000000000002','${B}','Cliente','Esterno','esterno@example.test');
  INSERT INTO public.user_roles VALUES('ff270000-0000-4000-8000-000000000001','customer'),('ff270000-0000-4000-8000-000000000002','customer');
  CREATE FUNCTION public.can_access_company_people(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT public.user_can_access_company(c)$$;
  CREATE FUNCTION public.get_company_customers(p_company_id uuid) RETURNS TABLE(id uuid,first_name text,last_name text,email text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $picker$${nativeCustomerRead.source.replace("'customer'::public.app_role", "'customer'::text")}$picker$;
  REVOKE ALL ON FUNCTION public.get_company_customers(uuid) FROM PUBLIC,anon;GRANT EXECUTE ON FUNCTION public.get_company_customers(uuid) TO authenticated;`);
  await db.exec(`CREATE VIEW private.ordine_valori_protetti WITH(security_barrier=true) AS ${nativeRead.protected_view}
  GRANT SELECT ON private.ordine_valori_protetti TO authenticated;
  CREATE VIEW public.orders_visibili WITH(security_invoker=true,security_barrier=true) AS ${nativeRead.public_view}
  GRANT SELECT,INSERT,UPDATE,DELETE ON public.orders_visibili TO authenticated;
  CREATE TRIGGER office_projection_write INSTEAD OF INSERT OR UPDATE OR DELETE ON public.orders_visibili FOR EACH ROW EXECUTE FUNCTION private.office_projection_write();`);
  await db.exec(`
  ALTER TABLE public.documenti_fiscali ADD COLUMN id uuid,ADD COLUMN company_id uuid,ADD COLUMN sdi_stato text;
  CREATE TABLE public.unita_immobiliari(id uuid,company_id uuid,order_id uuid);
  CREATE TABLE public.unita_movimenti(unita_id uuid,stornato_at timestamptz,tipo text,prima_nota_id uuid,importo_cassa numeric,importo numeric);
  CREATE FUNCTION private.fattura_crediti_per_commessa_scope(uuid,uuid[],uuid) RETURNS TABLE(order_id uuid,documento_id uuid,invoice_id uuid,numero text,pagato_lordo numeric,scadenza date,credito_lordo numeric) LANGUAGE sql AS $$SELECT NULL::uuid,NULL::uuid,NULL::uuid,NULL::text,NULL::numeric,NULL::date,NULL::numeric WHERE false$$;
  CREATE FUNCTION private.commercial_rpc_assert_legacy(uuid,uuid[]) RETURNS void LANGUAGE sql AS $$SELECT$$;
  CREATE FUNCTION public.commesse_importi_finanziari(p_company_id uuid,p_ids uuid[]) RETURNS TABLE(id uuid,order_type text,valorizzazione text,crediti_misura jsonb,incasso_unita_lordo numeric,coperto_unita_netto numeric,permuta_unita_netto numeric) LANGUAGE sql AS $$SELECT NULL::uuid,NULL::text,NULL::text,NULL::jsonb,NULL::numeric,NULL::numeric,NULL::numeric WHERE false$$;
  GRANT SELECT ON public.unita_immobiliari,public.unita_movimenti,public.documenti_fiscali TO authenticated;
  `);
  const financialOid = String(
    await value(
      "SELECT 'public.commesse_importi_finanziari(uuid,uuid[])'::regprocedure::oid",
    ),
  );
  for (const entry of nativeFinancialRead.routines)
    await db.exec(entry.source.replaceAll("1171168", financialOid));
  await db.exec(
    nativeFinancialRead.wrapper.source.replaceAll("1171168", financialOid),
  );
  await db.exec(
    `REVOKE ALL ON FUNCTION private.commercial_raw_rpc_${financialOid}(uuid,uuid[]) FROM PUBLIC,anon,authenticated;`,
  );
  const projectionBefore = (
    await q(
      "SELECT pg_get_viewdef(c.oid,true) AS definition,c.relacl::text AS acl,c.reloptions FROM pg_class c WHERE c.oid='public.orders_visibili'::regclass",
    )
  ).rows;
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810125000_action_permissions_order_reads.sql",
      "utf8",
    ),
  );
  expect(
    (
      await q(
        "SELECT pg_get_viewdef(c.oid,true) AS definition,c.relacl::text AS acl,c.reloptions FROM pg_class c WHERE c.oid='public.orders_visibili'::regclass",
      )
    ).rows,
  ).toEqual(projectionBefore);
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810126000_action_permissions_order_creation_receipt.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810127000_action_permissions_order_references.sql",
      "utf8",
    ),
  );
  await db.exec(`
  ALTER TABLE public.quotes ADD COLUMN deleted_at timestamptz,ADD COLUMN status text DEFAULT 'accettata',ADD COLUMN source text,
   ADD COLUMN version integer DEFAULT 0,ADD COLUMN parent_quote_id uuid,ADD COLUMN quote_number text,ADD COLUMN subtotal numeric DEFAULT 100,
   ADD COLUMN discount_amount numeric DEFAULT 0,ADD COLUMN total numeric DEFAULT 100,ADD COLUMN vat_amount numeric DEFAULT 22,
   ADD COLUMN prezzo_manuale numeric DEFAULT 0,ADD COLUMN client_name text,ADD COLUMN client_email text,ADD COLUMN client_phone text,
   ADD COLUMN client_company text,ADD COLUMN client_address text,ADD COLUMN indirizzo_lavori text,ADD COLUMN tipo_lavoro text,
   ADD COLUMN opportunity_id uuid,ADD COLUMN updated_at timestamptz;
  CREATE TABLE public.quote_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),quote_id uuid,name text,description text,item_type text,item_category text,
   is_optional boolean DEFAULT false,quantity numeric DEFAULT 1,unit_price numeric DEFAULT 0,discount_percent numeric DEFAULT 0,
   line_total numeric GENERATED ALWAYS AS (round(quantity*unit_price*(1-coalesce(discount_percent,0)/100),2)) STORED,sort_order integer DEFAULT 0,unit_of_measure text,
   prezzo_acquisto numeric DEFAULT 0,tariffa_id uuid,custom_field_values jsonb,codice_prezzario text);
  CREATE TABLE public.order_work_phases(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,order_id uuid,name text,position integer,notes text,importo_venduto numeric);
  CREATE TABLE public.order_work_subphases(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),phase_id uuid,name text,position integer,peso numeric);
  CREATE TABLE public.order_work_phase_voci(company_id uuid,order_id uuid,phase_id uuid,position integer,descrizione text,unita text,quantita numeric,
   costo_manodopera numeric,costo_materiali numeric,importo numeric,tariffa_id uuid,origine text,origine_id uuid,origine_codice text,subphase_id uuid);
  CREATE TABLE public.tariffe_aziendali(id uuid,company_id uuid,codice text,attiva boolean,created_at timestamptz,prezzo_costo numeric,costo_interno numeric,incidenza_manodopera_pct numeric);
  CREATE FUNCTION private.budget_analisi_preventivo(uuid,uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$;
  CREATE FUNCTION public.assert_company_access(c uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN IF public.user_can_access_company(c) IS NOT TRUE THEN RAISE EXCEPTION 'Azienda non autorizzata' USING ERRCODE='42501';END IF;END$$;
  INSERT INTO public.quotes(id,company_id,quote_number,client_name,client_email,indirizzo_lavori) VALUES
  ('ff280000-0000-4000-8000-000000000001','${A}','LAB-QUOTE','Cliente iniziale','quote@example.test','Sito dal preventivo'),
  ('ff280000-0000-4000-8000-000000000002','${B}','FOREIGN-QUOTE','Privato','foreign@example.test','Altro sito');
  INSERT INTO public.quote_items(quote_id,name,item_type,item_category,quantity,unit_price,unit_of_measure,prezzo_acquisto) VALUES
  ('ff280000-0000-4000-8000-000000000001','Posa sintetica','service','posa',1,100,'ore',20);
  UPDATE public.staff_permissions SET can_view_preventivi=true WHERE user_id='${AUTH_STAFF}' AND company_id='${A}';
  `);
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810128000_action_permissions_order_quote_conversion.sql",
      "utf8",
    ),
  );
  await db.exec(`
   CREATE TABLE public.order_bonus_lines(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,order_id uuid,
    position integer,preset_id text,label text NOT NULL,imponibile numeric CHECK(imponibile>=0),aliquota_detrazione numeric,
    causale text,note text,UNIQUE(order_id,position));
   CREATE TABLE public.blocca_prezzo(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,order_id uuid,quote_id uuid,
    customer_id uuid,importo numeric,stato text,ancestor_denied boolean DEFAULT false);
  `);
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810129000_action_permissions_order_initial_links.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810129500_action_permissions_order_inherited_fastpath.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810130000_action_permissions_order_closure.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810131000_action_permissions_order_quote_source.sql",
      "utf8",
    ),
  );
  await db.exec(`
   ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS riferimenti_pa_attivi boolean NOT NULL DEFAULT false;
   ALTER TABLE public.order_work_phases ADD COLUMN start_date date,ADD COLUMN end_date date;
   ALTER TABLE public.order_work_subphases ADD COLUMN giorni integer,ADD COLUMN in_parallelo boolean;
   CREATE FUNCTION public.check_staff_visibility(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
  `);
  await db.exec(`
   CREATE TABLE public.anagrafiche_native(company_id uuid,cliente_id uuid,tipo_cliente text,tipo_soggetto text);
   CREATE TABLE public.anagrafica_uffici_pa(id uuid PRIMARY KEY,company_id uuid);
   CREATE TABLE public.generale_contratti(generale_id uuid PRIMARY KEY,company_id uuid);
   CREATE TABLE public.computo_uploads(id uuid PRIMARY KEY,company_id uuid);
  `);
  // The actual PA table, CHECKs, normalization, tenant guard and header
  // callbacks. The reduced fixture does not install its unrelated RLS.
  await db.exec(readFileSync("supabase/migrations/20290410300000_order_riferimenti_pa.sql", "utf8").split("-- Accessi: come le fasi della commessa.")[0]);
  await db.exec(readFileSync("supabase/migrations/20290410300300_order_riferimenti_pa_ufficio_stessa_azienda.sql", "utf8"));
  await db.exec(readFileSync("src/test/fixtures/authorization-order-initial-phases-native.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20290810160000_action_permissions_order_initial_setup.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20290810161000_action_permissions_order_quote_schedule.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20290810162000_action_permissions_order_consultation_dependency.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20290810163000_action_permissions_order_delegation_capacity.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20290810164000_action_permissions_order_explicit_consultation_denial.sql", "utf8"));
  const protectedColumns = new Set(
    (
      await q(
        "SELECT column_name FROM private.office_projection_fields WHERE table_name='orders'",
      )
    ).rows.map((r) => r.column_name),
  );
  const publicColumns = nativeRead.columns
    .filter((c) => !protectedColumns.has(c.name))
    .map((c) => '"' + c.name + '"')
    .join(",");
  await db.exec(
    `REVOKE SELECT ON public.orders FROM authenticated;GRANT SELECT(${publicColumns}) ON public.orders TO authenticated;`,
  );
  expect(
    await value(
      "SELECT count(*)::int FROM private.authorization_actions WHERE action_id LIKE 'can_view_orders.%' AND binding_ready",
    ),
  ).toBe(0);
}, 60000);
afterAll(async () => {
  await db?.close();
  if (nativeControl) {
    await nativeControl.query(
      "DROP DATABASE IF EXISTS authorization_orders_fixture",
    );
    await nativeControl.end();
  }
});

describe("order writes: native inheritance and per-operation fences", () => {
  it("preserves admin-only commission terms while a header edit runs only the native derived recalculation", run(async () => {
    await db.exec("RESET ROLE");
    const sources = authorizationOrderCommissionNative();
    await db.exec(`
      CREATE FUNCTION public.calculate_order_salesperson_commission(uuid,uuid,text,numeric) RETURNS numeric LANGUAGE sql AS $$SELECT NULL::numeric$$;
      CREATE TABLE public.salespeople(id uuid PRIMARY KEY,company_id uuid,compensation_mode text,commission_type text,commission_value numeric);
      INSERT INTO public.salespeople VALUES('ff390000-0000-4000-8000-000000000001','${A}','only_commission','percentage_sold',2);
      ALTER TABLE public.order_salespeople ADD COLUMN salesperson_id uuid,ADD COLUMN commission_type text,ADD COLUMN commission_value numeric,
       ADD COLUMN commission_amount numeric,ADD COLUMN deduction_amount numeric;
      ALTER TABLE public.order_salespeople ADD CONSTRAINT native_commission_order_seller UNIQUE(order_id,salesperson_id);
      CREATE FUNCTION public.get_order_company_id(o uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT company_id FROM public.orders WHERE id=o$$;
      GRANT INSERT,SELECT,UPDATE ON public.order_salespeople TO authenticated;
    `);
    const oid = await value("SELECT 'public.calculate_order_salesperson_commission(uuid,uuid,text,numeric)'::regprocedure::oid");
    await db.exec(`CREATE FUNCTION private.commercial_raw_rpc_${oid}(p_order_id uuid,p_salesperson_id uuid,p_commission_type text,p_commission_value numeric)
      RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path='public' AS $native$${sources.calculator}$native$;
      REVOKE ALL ON FUNCTION private.commercial_raw_rpc_${oid}(uuid,uuid,text,numeric) FROM PUBLIC,anon,authenticated,service_role;
      CREATE FUNCTION public.set_order_salesperson_commission_amount() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='public'
       AS $native$${sources.callback.replace("public.calculate_order_salesperson_commission(", `private.commercial_raw_rpc_${oid}(`)}$native$;
      REVOKE ALL ON FUNCTION public.set_order_salesperson_commission_amount() FROM PUBLIC,anon,authenticated;
      CREATE TRIGGER trg_set_order_salesperson_commission_amount BEFORE INSERT OR UPDATE OF order_id,salesperson_id,commission_type,commission_value
       ON public.order_salespeople FOR EACH ROW EXECUTE FUNCTION public.set_order_salesperson_commission_amount();
      CREATE FUNCTION private.order_fixture_native_refresh(p_order_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='public'
       AS $native$${sources.refresh.replace("public.calculate_order_salesperson_commission(", `private.commercial_raw_rpc_${oid}(`)}$native$;
      REVOKE ALL ON FUNCTION private.order_fixture_native_refresh(uuid) FROM PUBLIC,anon,authenticated;
      CREATE FUNCTION public.refresh_order_salespeople_commissions_from_order() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='public'
       AS $native$${sources.refreshOrder.replace("public.refresh_order_salespeople_commissions(", "private.order_fixture_native_refresh(")}$native$;
      CREATE TRIGGER trg_refresh_order_salespeople_commissions_from_order AFTER UPDATE OF total_amount ON public.orders
       FOR EACH ROW EXECUTE FUNCTION public.refresh_order_salespeople_commissions_from_order();
      INSERT INTO public.order_salespeople(order_id,salesperson_id,commission_type,commission_value,is_paid)
       VALUES('${O}','ff390000-0000-4000-8000-000000000001','percentage_sold',2,false);
      UPDATE public.staff_permissions SET can_view_order_amounts=true WHERE user_id='${AUTH_STAFF}';`);
    expect(await value(`SELECT md5(prosrc) FROM pg_proc WHERE oid='private.commercial_raw_rpc_${oid}(uuid,uuid,text,numeric)'::regprocedure`)).toBe("64972587c87a287d646dd86b2d0165cd");
    const nativeCallback = await value("SELECT to_jsonb(p) FROM pg_proc p WHERE oid='public.set_order_salesperson_commission_amount()'::regprocedure");
    await activateHeader({ "can_view_orders.3": "allow" });
    await rejected("SELECT public.authorization_order_save($1,$2,0,'{}',NULL,NULL,NULL,$3::jsonb)", [A, O, '{"salesperson_id":"ff390000-0000-4000-8000-000000000001","commission_type":"fixed","commission_value":17.45}']);
    await db.exec("RESET ROLE");
    await db.exec(readFileSync("supabase/migrations/20290810166700_action_permissions_order_commission_callback.sql", "utf8").replace(/^BEGIN;$/m, "").replace(/^COMMIT;$/m, ""));
    await actor();
    await saveHeader({ total_amount: 430000 });
    expect(await value("SELECT commission_amount FROM public.order_salespeople WHERE order_id=$1", [O])).toBe("8600.00");
    for (const children of ["'[]',NULL,NULL,NULL", "NULL,'[]',NULL,NULL", "NULL,NULL,'[]',NULL", "NULL,NULL,NULL,'{}'", `NULL,NULL,NULL,'{"salesperson_id":"ff390000-0000-4000-8000-000000000001","commission_value":17.45}'`])
      await rejected(`SELECT public.authorization_order_save($1,$2,0,'{}',${children})`, [A, O]);
    await rejected("INSERT INTO public.order_salespeople(order_id,salesperson_id,commission_type,commission_value) VALUES($1,$2,'fixed',100)", [O, "ff390000-0000-4000-8000-000000000001"]);
    await db.exec("RESET ROLE");
    expect(await value("SELECT to_jsonb(p) FROM pg_proc p WHERE oid='public.set_order_salesperson_commission_amount()'::regprocedure")).toEqual(nativeCallback);
    expect((await q("SELECT salesperson_id,commission_type,commission_value,is_paid FROM public.order_salespeople WHERE order_id=$1", [O])).rows).toEqual([{ salesperson_id: "ff390000-0000-4000-8000-000000000001", commission_type: "percentage_sold", commission_value: "2", is_paid: false }]);
    expect(await value("SELECT can_edit_orders FROM public.staff_permissions WHERE user_id=$1", [AUTH_STAFF])).toBe(false);
    // Native editing alone still cannot select administrative commission terms.
    await q("UPDATE staff_permissions SET can_edit_orders=true WHERE user_id=$1", [AUTH_STAFF]);await actor();
    await rejected("SELECT public.authorization_order_save($1,$2,0,'{}',NULL,NULL,NULL,$3::jsonb)", [A, O, '{"salesperson_id":"ff390000-0000-4000-8000-000000000001","commission_type":"fixed","commission_value":17.45}']);
  }));
  it(
    "creates no statement bookkeeping for inherited saves and retains it for explicit decisions",
    run(async () => {
      await db.exec(`CREATE TABLE private.order_frame_probe(n integer);
     CREATE FUNCTION private.order_frame_probe() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN INSERT INTO private.order_frame_probe VALUES(1);RETURN NEW;END$$;
     CREATE TRIGGER order_frame_probe AFTER INSERT ON private.authorization_orders_frames FOR EACH ROW EXECUTE FUNCTION private.order_frame_probe();
     CREATE TRIGGER order_cause_probe AFTER INSERT ON private.authorization_order_causes FOR EACH ROW EXECUTE FUNCTION private.order_frame_probe();`);
      await actor();
      await q(
        "UPDATE orders SET internal_notes='Inherited fast path' WHERE id=$1",
        [O],
      );
      await q("UPDATE tasks SET status='completed' WHERE order_id=$1", [O]);
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT count(*)::int FROM private.order_frame_probe"),
      ).toBe(0);
      await activateHeader({ "can_view_orders.3": "allow" });
      await saveHeader({ internal_notes: "Explicit protected path" });
      await db.exec("RESET ROLE");
      expect(
        Number(
          await value("SELECT count(*)::int FROM private.order_frame_probe"),
        ),
      ).toBeGreaterThan(0);
      expect(
        await value(
          "SELECT count(*)::int FROM private.authorization_orders_frames",
        ),
      ).toBe(0);
    }),
  );
  it(
    "keeps inherited edits and all economic values unchanged",
    run(async () => {
      const before = await value(
        "SELECT to_jsonb(s) FROM staff_permissions s WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor();
      await q("UPDATE orders SET internal_notes=$1 WHERE id=$2", [
        "Aggiornato",
        O,
      ]);
      await db.exec("RESET ROLE");
      expect(
        (
          await q(
            "SELECT internal_notes,total_amount FROM orders WHERE id=$1",
            [O],
          )
        ).rows,
      ).toEqual([{ internal_notes: "Aggiornato", total_amount: "427000" }]);
      expect(
        await value(
          "SELECT to_jsonb(s) FROM staff_permissions s WHERE user_id=$1",
          [AUTH_STAFF],
        ),
      ).toEqual(before);
      expect(
        await value(
          "SELECT count(*)::int FROM private.authorization_orders_frames",
        ),
      ).toBe(0);
    }),
  );
  it(
    "blocks direct REST-equivalent metadata edits under the saved edit denial",
    run(async () => {
      await rule({ "can_view_orders.3": "deny" });
      await rejected("UPDATE orders SET internal_notes=$1 WHERE id=$2", [
        "Non autorizzato",
        O,
      ]);
      expect(
        await value("SELECT internal_notes FROM orders WHERE id=$1", [O]),
      ).toBe("Da conservare");
    }),
  );
  it(
    "fences the native save and status paths before business effects",
    run(async () => {
      await rule({ "can_view_orders.3": "deny" });
      await rejected(
        "SELECT public.authorization_orders_legacy_fence($1,$2,'status')",
        [A, O],
      );
      await rejected(
        "SELECT public.authorization_orders_legacy_fence($1,$2,'save',$3::jsonb,true)",
        [A, O, JSON.stringify({ internal_notes: "Changed" })],
      );
    }),
  );
  it(
    "does not turn a different customer association or assignment into general editing",
    run(async () => {
      await rule({ "can_view_orders.5": "deny", "can_view_orders.6": "deny" });
      await rejected("UPDATE orders SET assigned_to=$1 WHERE id=$2", [
        AUTH_ADMIN,
        O,
      ]);
      await rejected("UPDATE orders SET client_name=$1 WHERE id=$2", [
        "Altro cliente",
        O,
      ]);
      await q("UPDATE orders SET internal_notes=$1 WHERE id=$2", [
        "Nota operativa",
        O,
      ]);
    }),
  );
  it(
    "lets an explicit specific assignment override a general edit denial after binding activation",
    run(async () => {
      await db.exec(
        "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='can_view_orders.6'",
      );
      await rule({ "can_view_orders.3": "deny", "can_view_orders.6": "allow" });
      await q("UPDATE orders SET assigned_to=$1 WHERE id=$2", [AUTH_ADMIN, O]);
      await rejected("UPDATE orders SET internal_notes=$1 WHERE id=$2", [
        "Not an assignment",
        O,
      ]);
    }),
  );
  it(
    "does not activate an unverified positive grant",
    run(async () => {
      await rule({ "can_view_orders.3": "allow" });
      await rejected("UPDATE orders SET internal_notes=$1 WHERE id=$2", [
        "Unready",
        O,
      ]);
    }),
  );
  it(
    "preserves independent native payment callbacks under an edit denial",
    run(async () => {
      await db.exec("RESET ROLE");
      await q(
        "UPDATE staff_permissions SET can_manage_payments=true WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await rule({ "can_view_orders.3": "deny" });
      await q("SELECT public.native_payment_callback($1)", [O]);
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT balance_paid FROM orders WHERE id=$1", [O]),
      ).toBe(true);
      expect(
        await value("SELECT total_amount FROM orders WHERE id=$1", [O]),
      ).toBe("427000");
    }),
  );
  it(
    "lets a genuine native task callback advance status without granting manual header editing",
    run(async () => {
      await rule({ "can_view_orders.3": "deny" });
      await q("UPDATE tasks SET status='completed' WHERE order_id=$1", [O]);
      expect(await value("SELECT status FROM orders WHERE id=$1", [O])).toBe(
        "completed",
      );
      await rejected("UPDATE orders SET status='manual' WHERE id=$1", [O]);
      await db.exec("RESET ROLE");
      expect(
        await value(
          "SELECT count(*)::int FROM private.authorization_order_causes",
        ),
      ).toBe(0);
    }),
  );
  it(
    "does not trust an attacker-controlled nested trigger or a spoofed context GUC",
    run(async () => {
      await rule({ "can_view_orders.3": "deny" });
      await q("SELECT set_config('app.order_callback','true',true)");
      await rejected("INSERT INTO nested_attack VALUES(1)");
      expect(await value("SELECT status FROM orders WHERE id=$1", [O])).toBe(
        "open",
      );
    }),
  );
  it(
    "keeps readonly decisions effective for independent payment updates",
    run(async () => {
      await rule({ "can_view_orders.3": "deny" });
      await db.exec("RESET ROLE");
      await q(
        "UPDATE staff_permissions SET sola_lettura=true,can_manage_payments=true WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor();
      await rejected("SELECT public.native_payment_callback($1)", [O]);
    }),
  );
  it(
    "blocks creation independently while keeping the existing order editable",
    run(async () => {
      await rule({ "can_view_orders.2": "deny" });
      await rejected(
        "INSERT INTO orders(company_id,description,created_by) VALUES($1,$2,$3)",
        [A, "New", AUTH_STAFF],
      );
      await q("UPDATE orders SET internal_notes=$1 WHERE id=$2", [
        "Existing allowed",
        O,
      ]);
    }),
  );
  it(
    "keeps actual company administrators authoritative over stale staff denials",
    run(async () => {
      await rule({ "can_view_orders.3": "deny" });
      await db.exec("RESET ROLE");
      await q("UPDATE user_roles SET role='company_admin' WHERE user_id=$1", [
        AUTH_STAFF,
      ]);
      await actor();
      await q("UPDATE orders SET internal_notes=$1 WHERE id=$2", [
        "Administrator",
        O,
      ]);
    }),
  );
  it(
    "keeps actual platform administrators authoritative in a different company",
    run(async () => {
      await q(
        "INSERT INTO staff_permissions(user_id,company_id,action_permissions) VALUES($1,$2,$3::jsonb)",
        [
          AUTH_STAFF,
          B,
          JSON.stringify({
            version: 1,
            actions: {
              "can_view_orders.3": { decision: "deny", scope: "company" },
            },
          }),
        ],
      );
      await q("UPDATE user_roles SET role='super_admin' WHERE user_id=$1", [
        AUTH_STAFF,
      ]);
      await actor();
      await q("UPDATE orders SET internal_notes=$1 WHERE id=$2", [
        "Platform administrator",
        OTHER,
      ]);
      expect(
        await value("SELECT internal_notes FROM orders WHERE id=$1", [OTHER]),
      ).toBe("Platform administrator");
    }),
  );
  it(
    "keeps existing foreign-company row security effective",
    run(async () => {
      await rule({ "can_view_orders.3": "deny" });
      expect(
        (
          await q(
            "UPDATE orders SET internal_notes=$1 WHERE id=$2 RETURNING id",
            ["Foreign", OTHER],
          )
        ).rows,
      ).toEqual([]);
    }),
  );
  it("keeps payment facts and internal rollups separate from header operations", async () => {
    expect(
      await value(
        "SELECT private.authorization_order_operations('UPDATE',$1::jsonb,$2::jsonb)",
        [
          JSON.stringify({
            balance_paid: false,
            percentuale_avanzamento: 0,
            version: 1,
          }),
          JSON.stringify({
            balance_paid: true,
            percentuale_avanzamento: 60,
            version: 2,
          }),
        ],
      ),
    ).toEqual([]);
  });
  it(
    "rejects identity changes even through an owner call with an authenticated actor",
    run(async () => {
      await rule({ "can_view_orders.6": "deny" });
      await db.exec("RESET ROLE");
      await rejected("UPDATE orders SET created_by=$1 WHERE id=$2", [
        AUTH_ADMIN,
        O,
      ]);
    }),
  );
  it(
    "does not expose the private snapshot cache to API callers",
    run(async () => {
      await actor();
      await rejected("SELECT * FROM private.authorization_orders_frames");
      await rejected(
        "SELECT private.authorization_orders_statement_snapshot($1)",
        [A],
      );
    }),
  );
  it(
    "builds one policy snapshot for a whole batch, not one for each order",
    run(async () => {
      await db.exec("CREATE TABLE private.order_snapshot_probe(n int)");
      const definition = (await value(
        "SELECT pg_get_functiondef('private.authorization_build_snapshot(uuid,uuid)'::regprocedure)",
      )) as string;
      await db.exec(
        definition.replace(
          "private.authorization_build_snapshot(",
          "private.authorization_build_snapshot_before_probe(",
        ),
      );
      await db.exec(
        `CREATE OR REPLACE FUNCTION private.authorization_build_snapshot(actor uuid,_company_filter uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$BEGIN INSERT INTO private.order_snapshot_probe VALUES(1);RETURN private.authorization_build_snapshot_before_probe(actor,_company_filter);END $$;`,
      );
      await rule({ "can_view_orders.6": "deny" });
      await q(
        "UPDATE orders SET internal_notes='One batch' WHERE company_id=$1",
        [A],
      );
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT count(*)::int FROM private.order_snapshot_probe"),
      ).toBe(1);
      expect(
        await value(
          "SELECT count(*)::int FROM orders WHERE internal_notes=$1",
          ["One batch"],
        ),
      ).toBe(201);
      expect(
        await value(
          "SELECT count(*)::int FROM private.authorization_orders_frames",
        ),
      ).toBe(0);
    }),
  );
});

describe("five native order dispatchers", () => {
  it(
    "preserves both reviewed history bodies and their native status constraints",
    run(async () => {
      await db.exec("RESET ROLE");
      for (const [prefix, source] of [
        ["change_order_status(", nativeHistory.status],
        ["crea_commessa_preventivo_atomic(", nativeHistory.quote],
      ] as const) {
        const spec = orderNativeEntrypoints().find((s) =>
          s.signature.startsWith(prefix),
        );
        if (!spec) throw Error("Missing pinned order source");
        const entry = (
          await q(
            "SELECT p.oid,p.prosrc,pg_get_functiondef(p.oid) definition FROM pg_proc p WHERE oid=$1::regprocedure",
            [spec.signature],
          )
        ).rows[0];
        const raw = (
          await q(
            "SELECT p.prosrc,pg_get_functiondef(p.oid) definition FROM pg_proc p WHERE pronamespace='private'::regnamespace AND proname=$1",
            ["commercial_raw_rpc_" + entry.oid],
          )
        ).rows[0];
        await db.exec(
          String(raw.definition).replace(String(raw.prosrc), source.body),
        );
        await db.exec(
          String(entry.definition).replace(
            String(entry.prosrc),
            spec.prosrc.replaceAll(
              spec.raw_name.replace("commercial_raw_rpc_", ""),
              String(entry.oid),
            ),
          ),
        );
      }
      await db.exec(
        "DROP FUNCTION public.authorization_order_status_context(uuid,uuid),public.authorization_order_status(uuid,uuid,uuid,integer)",
      );
      for (const migration of [
        "20290810121000_action_permissions_order_native_entries.sql",
        "20290810122500_action_permissions_order_status.sql",
      ]) {
        await db.exec(
          readFileSync("supabase/migrations/" + migration, "utf8")
            .replace(/^BEGIN;$/m, "")
            .replace(/^COMMIT;$/m, ""),
        );
      }
      for (const [prefix, source] of [
        ["change_order_status(", nativeHistory.status],
        ["crea_commessa_preventivo_atomic(", nativeHistory.quote],
      ] as const) {
        const spec = orderNativeEntrypoints().find((s) =>
          s.signature.startsWith(prefix),
        );
        expect(
          await value(
            "SELECT md5(prosrc) FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_raw_rpc_'||$1::regprocedure::oid::text",
            [spec?.signature],
          ),
        ).toBe(source.md5);
      }
      await activateHeader({ "can_view_orders.3": "allow" });
      await changeHeaderStatus();
      await db.exec("RESET ROLE");
      expect(
        await value(
          "SELECT changed_by FROM order_status_history WHERE order_id=$1",
          [O],
        ),
      ).toBe(AUTH_STAFF);
      await actor();
      await db.exec("SAVEPOINT invalid_history_status");
      await expect(
        changeHeaderStatus("ff230000-0000-4000-8000-000000000003"),
      ).rejects.toMatchObject({ code: "23503" });
      await db.exec(
        "ROLLBACK TO invalid_history_status;RELEASE invalid_history_status",
      );
    }),
  );

  it(
    "keeps prefix insertion independent of historical string escape settings",
    run(async () => {
      await db.exec("RESET ROLE");
      const spec = orderNativeEntrypoints()[0];
      const entry = (
        await q(
          "SELECT p.oid,p.prosrc,pg_get_functiondef(p.oid) definition FROM pg_proc p WHERE oid=$1::regprocedure",
          [spec.signature],
        )
      ).rows[0];
      const original = spec.prosrc.replaceAll(
        spec.raw_name.replace("commercial_raw_rpc_", ""),
        String(entry.oid),
      );
      await db.exec(
        String(entry.definition).replace(String(entry.prosrc), original),
      );
      await db.exec("SET LOCAL standard_conforming_strings=off");
      const migration = readFileSync(
        "supabase/migrations/20290810121000_action_permissions_order_native_entries.sql",
        "utf8",
      )
        .replace(/^BEGIN;$/m, "")
        .replace(/^COMMIT;$/m, "");
      await db.exec(migration);
      expect(
        await value("SELECT prosrc FROM pg_proc WHERE oid=$1::regprocedure", [
          spec.signature,
        ]),
      ).toContain("public.authorization_orders_legacy_fence(");
    }),
  );

  it(
    "refuses an unexpected dispatcher or native security mode even when the body hash matches",
    run(async () => {
      await db.exec("RESET ROLE");
      const migration = readFileSync(
        "supabase/migrations/20290810121000_action_permissions_order_native_entries.sql",
        "utf8",
      )
        .replace(/^BEGIN;$/m, "")
        .replace(/^COMMIT;$/m, "");
      await db.exec(
        "SAVEPOINT changed_dispatch_security;ALTER FUNCTION public.change_order_status(uuid,uuid,uuid) SECURITY DEFINER",
      );
      await expect(db.exec(migration)).rejects.toThrow(
        /Privilegi del dispatcher commessa cambiati/,
      );
      await db.exec(
        "ROLLBACK TO changed_dispatch_security;RELEASE changed_dispatch_security",
      );
      const oid = await value(
        "SELECT 'public.change_order_status(uuid,uuid,uuid)'::regprocedure::oid",
      );
      await db.exec(
        `SAVEPOINT changed_native_security;ALTER FUNCTION private.commercial_raw_rpc_${oid}(uuid,uuid,uuid) SECURITY INVOKER`,
      );
      await expect(db.exec(migration)).rejects.toThrow(
        /Sorgente nativa commessa cambiata/,
      );
      await db.exec(
        "ROLLBACK TO changed_native_security;RELEASE changed_native_security",
      );
    }),
  );

  it(
    "keeps every native body and public dispatcher privilege intact",
    run(async () => {
      await db.exec("RESET ROLE");
      for (const spec of orderNativeEntrypoints()) {
        const entry = (
          await q(
            "SELECT p.oid,p.prosecdef,p.proconfig,has_function_privilege('anon',p.oid,'execute') anon,has_function_privilege('authenticated',p.oid,'execute') authenticated,p.prosrc FROM pg_proc p WHERE oid=$1::regprocedure",
            [spec.signature],
          )
        ).rows[0];
        expect(entry.prosecdef).toBe(false);
        expect(entry.anon).toBe(false);
        expect(entry.authenticated).toBe(true);
        expect(entry.prosrc).toContain(
          "public.authorization_orders_legacy_fence(",
        );
        expect(
          await value(
            "SELECT md5(prosrc) FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname=$1",
            ["commercial_raw_rpc_" + entry.oid],
          ),
        ).toBe(spec.raw_md5);
      }
      await db.exec(
        readFileSync(
          "supabase/migrations/20290810121000_action_permissions_order_native_entries.sql",
          "utf8",
        )
          .replace(/^BEGIN;$/m, "")
          .replace(/^COMMIT;$/m, ""),
      );
    }),
  );
  it(
    "rejects all five operations before the native dispatcher has business effects",
    run(async () => {
      await rule({
        "can_view_orders.2": "deny",
        "can_view_orders.3": "deny",
        "can_delete_orders.1": "deny",
      });
      await rejected("SELECT change_order_status($1,$2,$3)", [
        O,
        "ff230000-0000-4000-8000-000000000002",
        AUTH_ADMIN,
      ]);
      await rejected(
        'SELECT commessa_salva($1,\'{"internal_notes":"Forbidden"}\'::jsonb,NULL,NULL,NULL,NULL,NULL)',
        [O],
      );
      await rejected(
        "SELECT create_order_atomic($1::jsonb,NULL,NULL,$2,NULL)",
        [JSON.stringify({ company_id: A }), AUTH_ADMIN],
      );
      await rejected(
        "SELECT crea_commessa_preventivo_atomic($1,$2::jsonb,NULL,NULL,NULL,NULL)",
        [O, JSON.stringify({ company_id: A })],
      );
      await rejected("SELECT set_order_trashed($1,$2,true,false)", [O, A]);
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT count(*)::int FROM private.order_native_calls"),
      ).toBe(0);
    }),
  );
  it(
    "keeps the original status transition, audit identity and invalid-status validation",
    run(async () => {
      await actor();
      await q("SELECT change_order_status($1,$2,$3)", [
        O,
        "ff230000-0000-4000-8000-000000000002",
        AUTH_ADMIN,
      ]);
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT current_status_id FROM orders WHERE id=$1", [O]),
      ).toBe("ff230000-0000-4000-8000-000000000002");
      expect(
        await value(
          "SELECT changed_by FROM order_status_history WHERE order_id=$1",
          [O],
        ),
      ).toBe(AUTH_STAFF);
      expect(
        await value("SELECT actor_id FROM order_events WHERE order_id=$1", [O]),
      ).toBe(AUTH_STAFF);
      await actor();
      await db.exec("SAVEPOINT foreign_status");
      await expect(
        q("SELECT change_order_status($1,$2,$3)", [
          O,
          "ff230000-0000-4000-8000-000000000003",
          AUTH_STAFF,
        ]),
      ).rejects.toMatchObject({ code: "23503" });
      await db.exec(
        "ROLLBACK TO foreign_status;RELEASE foreign_status;RESET ROLE",
      );
      expect(
        await value(
          "SELECT count(*)::int FROM order_status_history WHERE order_id=$1",
          [O],
        ),
      ).toBe(1);
    }),
  );
  it(
    "fails closed and rolls back all prefix changes when a pinned native body changes",
    run(async () => {
      await db.exec("RESET ROLE;SAVEPOINT changed_native");
      const spec = orderNativeEntrypoints()[0],
        oid = await value("SELECT $1::regprocedure::oid", [spec.signature]);
      await db.exec(
        `CREATE OR REPLACE FUNCTION private.commercial_raw_rpc_${oid}(p_order_id uuid,p_new_status_id uuid,p_changed_by uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN RETURN;END $$;`,
      );
      // The migration owns its transaction, so test its guarded DO body inside the test savepoint.
      const migration = readFileSync(
        "supabase/migrations/20290810121000_action_permissions_order_native_entries.sql",
        "utf8",
      )
        .replace(/^BEGIN;$/m, "")
        .replace(/^COMMIT;$/m, "");
      await expect(db.exec(migration)).rejects.toThrow(
        /Sorgente nativa commessa cambiata/,
      );
      await db.exec("ROLLBACK TO changed_native;RELEASE changed_native");
    }),
  );
});

describe.runIf(nativeRequested)("native order policy concurrency", () => {
  const connect = async () => {
    if (!nativeConstructor) throw Error("Missing native fixture");
    const c = new nativeConstructor({
      ...nativeConfig,
      database: "authorization_orders_fixture",
    });
    await c.connect();
    await c.query("SET statement_timeout='5s'");
    return c;
  };
  const begin = async (c: NativeClient) => {
    await c.query("BEGIN");
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [
      AUTH_STAFF,
    ]);
    await c.query("SET LOCAL ROLE authenticated");
  };
  const blocked = async (pid: unknown) => {
    for (let i = 0; i < 100; i++) {
      if (
        (
          await nativeControl!.query(
            "SELECT wait_event_type='Lock' blocked FROM pg_stat_activity WHERE pid=$1",
            [pid],
          )
        ).rows[0]?.blocked === true
      )
        return;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw Error("Expected native authority lock wait");
  };
  const cleanup = async (...clients: NativeClient[]) => {
    for (const c of clients) {
      await c.query("ROLLBACK").catch(() => {});
      await c.end();
    }
    await db.exec(
      "RESET ROLE;SELECT set_config('request.jwt.claim.sub','',false)",
    );
    await q(
      "UPDATE staff_permissions SET action_permissions=NULL WHERE user_id=$1 AND company_id=$2",
      [AUTH_STAFF, A],
    );
    await q("UPDATE orders SET internal_notes=$1 WHERE id=$2", [
      "Da conservare",
      O,
    ]);
  };
  it("rejects a first denial added while an inherited writer waits for the order row", async () => {
    await db.exec("RESET ROLE");
    const a = await connect(),
      b = await connect();
    try {
      await a.query("BEGIN");
      await a.query("SELECT 1 FROM orders WHERE id=$1 FOR UPDATE", [O]);
      await begin(b);
      const pid = (await b.query("SELECT pg_backend_pid() pid")).rows[0].pid;
      const pending = b
        .query(
          "UPDATE orders SET internal_notes='Must not save after first denial' WHERE id=$1",
          [O],
        )
        .then(
          () => ({ code: "success" }),
          (e: unknown) => ({ code: (e as { code: string }).code }),
        );
      await blocked(pid);
      await a.query(
        "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
        [
          JSON.stringify({
            version: 1,
            actions: {
              "can_view_orders.3": { decision: "deny", scope: "company" },
            },
          }),
          AUTH_STAFF,
          A,
        ],
      );
      await a.query("COMMIT");
      expect((await pending).code).toBe("42501");
      expect(
        await value("SELECT internal_notes FROM orders WHERE id=$1", [O]),
      ).toBe("Da conservare");
    } finally {
      await cleanup(a, b);
    }
  });
  it("rechecks a denial committed while the order writer waits for the authority row", async () => {
    await db.exec("RESET ROLE");
    await q(
      "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [
        JSON.stringify({
          version: 1,
          actions: {
            "can_view_orders.6": { decision: "deny", scope: "company" },
          },
        }),
        AUTH_STAFF,
        A,
      ],
    );
    const a = await connect(),
      b = await connect();
    try {
      await a.query("BEGIN");
      await a.query(
        "SELECT 1 FROM staff_permissions WHERE user_id=$1 AND company_id=$2 FOR UPDATE",
        [AUTH_STAFF, A],
      );
      await begin(b);
      const pid = (await b.query("SELECT pg_backend_pid() pid")).rows[0].pid;
      const pending = b
        .query("UPDATE orders SET internal_notes=$1 WHERE id=$2", [
          "Must not save",
          O,
        ])
        .then(
          () => ({ code: "success" }),
          (e: unknown) => ({ code: (e as { code: string }).code }),
        );
      await blocked(pid);
      await a.query(
        "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
        [
          JSON.stringify({
            version: 1,
            actions: {
              "can_view_orders.3": { decision: "deny", scope: "company" },
            },
          }),
          AUTH_STAFF,
          A,
        ],
      );
      await a.query("COMMIT");
      expect((await pending).code).toBe("42501");
      expect(
        await value("SELECT internal_notes FROM orders WHERE id=$1", [O]),
      ).toBe("Da conservare");
    } finally {
      await cleanup(a, b);
    }
  });
  it("keeps an authorized batch consistent until its transaction ends", async () => {
    await db.exec("RESET ROLE");
    await q(
      "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [
        JSON.stringify({
          version: 1,
          actions: {
            "can_view_orders.6": { decision: "deny", scope: "company" },
          },
        }),
        AUTH_STAFF,
        A,
      ],
    );
    const a = await connect(),
      b = await connect();
    try {
      await begin(a);
      await a.query("UPDATE orders SET internal_notes=$1 WHERE id=$2", [
        "Authorized before revocation",
        O,
      ]);
      await b.query("BEGIN");
      const pid = (await b.query("SELECT pg_backend_pid() pid")).rows[0].pid;
      const pending = b.query(
        "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
        [
          JSON.stringify({
            version: 1,
            actions: {
              "can_view_orders.3": { decision: "deny", scope: "company" },
            },
          }),
          AUTH_STAFF,
          A,
        ],
      );
      await blocked(pid);
      await a.query("COMMIT");
      await pending;
      await b.query("COMMIT");
      expect(
        await value("SELECT internal_notes FROM orders WHERE id=$1", [O]),
      ).toBe("Authorized before revocation");
      await db.exec("BEGIN");
      await actor();
      try {
        await rejected("UPDATE orders SET internal_notes=$1 WHERE id=$2", [
          "Denied after revocation",
          O,
        ]);
      } finally {
        await db.exec("ROLLBACK;RESET ROLE");
      }
    } finally {
      await cleanup(a, b);
    }
  });
});

describe.runIf(nativeRequested && process.env.EIC_AUTH_ORDERS_BROWSER === "1")(
  "official order header browser",
  () => {
    it("keeps drafts and inherited commands while enforcing actual REST writes", () => {
      const output = execFileSync(
        process.execPath,
        [resolve("scripts/authorization/verify-order-header-browser.mjs")],
        {
          cwd: resolve("."),
          env: process.env,
          timeout: 60000,
          encoding: "utf8",
        },
      );
      console.log(output.trim());
      const line = output
        .trim()
        .split("\n")
        .reverse()
        .find((line) => line.startsWith('{"order_header_browser":'));
      expect(line).toBeDefined();
      expect(
        JSON.parse(line!).order_header_browser.checks,
      ).toBeGreaterThanOrEqual(10);
    }, 60000);
  },
);

const saveHeader = (patch: Record<string, unknown>, version = 0, company = A) =>
  value("SELECT public.authorization_order_save($1,$2,$3,$4::jsonb)", [
    company,
    O,
    version,
    JSON.stringify(patch),
  ]);
const activateHeader = async (actions: Record<string, string>, corruptStoredPolicy = false) => {
  await db.exec("RESET ROLE");
  await q(
    "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id=ANY($1)",
    [Object.keys(actions)],
  );
  await q(
    "UPDATE staff_permissions SET can_edit_orders=false WHERE user_id=$1 AND company_id=$2",
    [AUTH_STAFF, A],
  );
  await rule(actions, corruptStoredPolicy);
};
const visibleOrders = () =>
  value("SELECT count(*)::int FROM public.orders_visibili");
const activateRead = async () => {
  await activateHeader({ "can_view_orders.1": "allow" });
  await db.exec("RESET ROLE");
  await q(
    "UPDATE staff_permissions SET can_view_orders=false WHERE user_id=$1 AND company_id=$2",
    [AUTH_STAFF, A],
  );
  await actor();
};
const QUOTE = "ff280000-0000-4000-8000-000000000001";
const convertQuote = (version = 0, quote = QUOTE, company = A) =>
  value("SELECT public.authorization_order_from_quote($1,$2,$3,$4::jsonb)", [
    company,
    quote,
    version,
    JSON.stringify({
      company_id: company,
      description: "Converted quote",
      current_status_id: "ff230000-0000-4000-8000-000000000001",
      customer_id: "ff270000-0000-4000-8000-000000000001",
    }),
  ]);
describe("independent native quote conversion", () => {
  it.each([false, true])("sets native quote dates in the creation transaction with Saturday=%s and company closures", (saturday) => run(async () => {
    await q("INSERT INTO quote_items(quote_id,name,item_type,item_category,quantity,unit_price,sort_order) VALUES($1,'Second work','service','posa',1,10,1),($1,'Third work','service','posa',1,10,2)", [QUOTE]);
    await activateHeader({ "can_view_orders.1": "deny", "can_view_orders.2": "allow", "can_view_orders.3": "deny" });
    const closures = ["2026-12-08"];
    const receipt = await value("SELECT public.authorization_order_from_quote($1,$2,0,$3::jsonb)", [A, QUOTE, JSON.stringify({
      company_id: A, current_status_id: "ff230000-0000-4000-8000-000000000001", description: "Quote dates without later editing", work_start_date: "2026-12-04", work_end_date: "2026-12-08",
      initial_quote_calendar: { saturday, closures },
    })]) as { order_id: string };
    await rejected("SELECT private.authorization_order_initial_quote_schedule($1,$2,'{}')", [A, receipt.order_id]);
    await db.exec("RESET ROLE");
    const dates = (await q("SELECT start_date::text,end_date::text FROM order_work_phases WHERE order_id=$1 ORDER BY position,id", [receipt.order_id])).rows;
    const expected = pianificaFasi(Array.from({ length: 3 }, () => ({ sottofasi: [] as Array<{ nome: string; peso: number }> })), {
      inizio: "2026-12-04", fine: "2026-12-08", lavorativo: calendarioCantiere({ sabato: saturday, chiusure: new Set(closures) }),
    });
    expect(dates).toEqual(expected.righe.map(r => ({ start_date: r.dal, end_date: r.al })));
    expect(await value("SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1 AND company_id=$2", [AUTH_STAFF, A])).toBe(false);
  })());
  it("keeps quote phases undated when the initial end date is not known", run(async () => {
    await activateHeader({ "can_view_orders.2": "allow" });
    const receipt = await value("SELECT public.authorization_order_from_quote($1,$2,0,$3::jsonb)", [A, QUOTE, JSON.stringify({
      company_id: A, current_status_id: "ff230000-0000-4000-8000-000000000001", description: "Quote without end date", work_start_date: "2026-12-04",
      initial_quote_calendar: { saturday: false, closures: [] },
    })]) as { order_id: string };
    await db.exec("RESET ROLE");
    expect((await q("SELECT start_date,end_date FROM order_work_phases WHERE order_id=$1", [receipt.order_id])).rows).toEqual([{ start_date: null, end_date: null }]);
  }));
  it.each([{ saturday: false, closures: ["2026-02-31"] }, { saturday: false, closures: [], order_id: OTHER }])(
    "rolls back quote conversion and provenance if its initial calendar is invalid: %j", (calendar) => run(async () => {
      await activateHeader({ "can_view_orders.2": "allow" });
      await db.exec("SAVEPOINT invalid_quote_calendar");
      await expect(value("SELECT public.authorization_order_from_quote($1,$2,0,$3::jsonb)", [A, QUOTE, JSON.stringify({
        company_id: A, current_status_id: "ff230000-0000-4000-8000-000000000001", description: "Invalid quote calendar", work_start_date: "2026-12-04", work_end_date: "2026-12-08",
        initial_quote_calendar: calendar,
      })])).rejects.toMatchObject({ code: "order_id" in calendar ? "22023" : "22008" });
      await db.exec("ROLLBACK TO invalid_quote_calendar;RELEASE invalid_quote_calendar;RESET ROLE");
      expect(await value("SELECT count(*)::int FROM orders WHERE quote_id=$1", [QUOTE])).toBe(0);
      expect(await value("SELECT status FROM quotes WHERE id=$1", [QUOTE])).toBe("accettata");
    })(),
  );
  it(
    "rejects guessing a quote id with creation authority alone",
    run(async () => {
      await q(
        "UPDATE staff_permissions SET can_view_preventivi=false WHERE user_id=$1 AND company_id=$2",
        [AUTH_STAFF, A],
      );
      await activateHeader({ "can_view_orders.2": "allow" });
      await rejected(
        "SELECT public.authorization_order_from_quote($1,$2,0,$3::jsonb)",
        [A, QUOTE, JSON.stringify({ company_id: A })],
      );
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT count(*)::int FROM orders WHERE quote_id=$1", [
          QUOTE,
        ]),
      ).toBe(0);
    }),
  );
  it(
    "preserves the original native source authority when an unrelated override is present",
    run(async () => {
      await q(
        "UPDATE staff_permissions SET can_view_preventivi=false WHERE user_id=$1 AND company_id=$2",
        [AUTH_STAFF, A],
      );
      await rule({ "can_delete_orders.1": "deny" });
      expect(await convertQuote()).toMatchObject({
        success: true,
        quote_id: QUOTE,
      });
    }),
  );
  it(
    "links only unlinked same-company price locks without changing money or status",
    run(async () => {
      await q(
        `INSERT INTO blocca_prezzo(id,company_id,quote_id,order_id,importo,stato) VALUES
     ('ff290000-0000-4000-8000-000000000001',$1,$3,NULL,55,'incassato'),
     ('ff290000-0000-4000-8000-000000000002',$2,$3,NULL,66,'incassato'),
     ('ff290000-0000-4000-8000-000000000003',$1,$3,$4,77,'restituito')`,
        [A, B, QUOTE, O],
      );
      await activateHeader({
        "can_view_orders.2": "allow",
        "can_view_orders.3": "deny",
      });
      const result = (await convertQuote()) as { order_id: string };
      await db.exec("RESET ROLE");
      expect(
        (
          await q(
            "SELECT order_id,customer_id,importo,stato FROM blocca_prezzo WHERE id='ff290000-0000-4000-8000-000000000001'",
          )
        ).rows,
      ).toEqual([
        {
          order_id: result.order_id,
          customer_id: "ff270000-0000-4000-8000-000000000001",
          importo: "55",
          stato: "incassato",
        },
      ]);
      expect(
        (
          await q(
            "SELECT order_id FROM blocca_prezzo WHERE id IN('ff290000-0000-4000-8000-000000000002','ff290000-0000-4000-8000-000000000003') ORDER BY id",
          )
        ).rows,
      ).toEqual([{ order_id: null }, { order_id: O }]);
    }),
  );
  it(
    "rolls back conversion and quote status if a price lock's source denies access",
    run(async () => {
      await q(
        "INSERT INTO blocca_prezzo(company_id,quote_id,importo,stato,ancestor_denied) VALUES($1,$2,55,'incassato',true)",
        [A, QUOTE],
      );
      await activateHeader({ "can_view_orders.2": "allow" });
      await rejected(
        "SELECT public.authorization_order_from_quote($1,$2,0,$3::jsonb)",
        [
          A,
          QUOTE,
          JSON.stringify({
            company_id: A,
            description: "Rejected conversion",
            current_status_id: "ff230000-0000-4000-8000-000000000001",
          }),
        ],
      );
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT count(*)::int FROM orders WHERE quote_id=$1", [
          QUOTE,
        ]),
      ).toBe(0);
      expect(
        await value("SELECT status FROM quotes WHERE id=$1", [QUOTE]),
      ).toBe("accettata");
      expect(
        await value(
          "SELECT order_id IS NULL FROM blocca_prezzo WHERE quote_id=$1",
          [QUOTE],
        ),
      ).toBe(true);
    }),
  );
  it(
    "does not accept quote provenance through ordinary public creation",
    run(async () => {
      await activateHeader({ "can_view_orders.2": "allow" });
      const result = (await createHeader({
        quote_id: QUOTE,
        quote_number: "Spoofed",
        client_name: "Spoofed",
      })) as { order_id: string };
      await db.exec("RESET ROLE");
      expect(
        (
          await q("SELECT quote_id,quote_number FROM orders WHERE id=$1", [
            result.order_id,
          ])
        ).rows,
      ).toEqual([{ quote_id: null, quote_number: null }]);
    }),
  );
  it(
    "does not create another order for a converted quote",
    run(async () => {
      await activateHeader({ "can_view_orders.2": "allow" });
      await convertQuote();
      await db.exec("SAVEPOINT repeated_quote");
      await expect(convertQuote()).rejects.toThrow(/accettato|già|associata/);
      await db.exec("ROLLBACK TO repeated_quote;RELEASE repeated_quote");
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT count(*)::int FROM orders WHERE quote_id=$1", [
          QUOTE,
        ]),
      ).toBe(1);
    }),
  );
  it(
    "creates initial provenance and native phases without general header editing",
    run(async () => {
      await activateHeader({
        "can_view_orders.2": "allow",
        "can_view_orders.3": "deny",
      });
      const result = (await convertQuote()) as {
        order_id: string;
        phases_created: number;
      };
      expect(result.phases_created).toBe(1);
      await db.exec("RESET ROLE");
      expect(
        (
          await q(
            "SELECT quote_id,quote_number,client_name,client_email,indirizzo_lavori,created_by,total_amount FROM orders WHERE id=$1",
            [result.order_id],
          )
        ).rows,
      ).toEqual([
        {
          quote_id: QUOTE,
          quote_number: "LAB-QUOTE",
          client_name: "Cliente iniziale",
          client_email: "quote@example.test",
          indirizzo_lavori: "Sito dal preventivo",
          created_by: AUTH_STAFF,
          total_amount: "100.00",
        },
      ]);
      expect(
        await value("SELECT status FROM quotes WHERE id=$1", [QUOTE]),
      ).toBe("convertita");
      expect(
        await value(
          "SELECT count(*)::int FROM order_work_phases WHERE order_id=$1",
          [result.order_id],
        ),
      ).toBe(1);
      expect(
        await value(
          "SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1",
          [AUTH_STAFF],
        ),
      ).toBe(false);
      await actor();
      await rejected(
        "SELECT public.authorization_order_save($1,$2,0,$3::jsonb)",
        [
          A,
          result.order_id,
          JSON.stringify({ internal_notes: "Not creation" }),
        ],
      );
    }),
  );
  it(
    "keeps acceptance, CAS and duplicate protection atomic",
    run(async () => {
      await activateHeader({ "can_view_orders.2": "allow" });
      await db.exec("SAVEPOINT stale_quote");
      await expect(convertQuote(1)).rejects.toThrow(/cambiato/);
      await db.exec("ROLLBACK TO stale_quote;RELEASE stale_quote");
      await db.exec("RESET ROLE");
      await q("UPDATE quotes SET status='bozza' WHERE id=$1", [QUOTE]);
      await actor();
      await db.exec("SAVEPOINT draft_quote");
      await expect(convertQuote()).rejects.toThrow(/accettato/);
      await db.exec("ROLLBACK TO draft_quote;RELEASE draft_quote");
      await db.exec("RESET ROLE");
      expect(
        await value(
          "SELECT count(*)::int FROM orders WHERE description='Converted quote'",
        ),
      ).toBe(0);
    }),
  );
  it(
    "rejects a foreign quote and a saved creation denial",
    run(async () => {
      await activateHeader({ "can_view_orders.2": "allow" });
      await rejected(
        "SELECT public.authorization_order_from_quote($1,$2,0,$3::jsonb)",
        [
          A,
          "ff280000-0000-4000-8000-000000000002",
          JSON.stringify({ company_id: A }),
        ],
      );
      await rule({ "can_view_orders.2": "deny" });
      await rejected(
        "SELECT public.authorization_order_from_quote($1,$2,0,$3::jsonb)",
        [A, QUOTE, JSON.stringify({ company_id: A })],
      );
    }),
  );
  it(
    "preserves restricted-source edit authority and never opens its private initializer",
    run(async () => {
      await activateHeader({ "can_view_orders.2": "allow" });
      await db.exec("RESET ROLE");
      await q(
        "INSERT INTO private.order_commercial_boundary VALUES($1,$2,true,true,false)",
        [A, QUOTE],
      );
      await actor();
      await rejected(
        "SELECT public.authorization_order_from_quote($1,$2,0,$3::jsonb)",
        [A, QUOTE, JSON.stringify({ company_id: A })],
      );
      await rejected(
        "SELECT private.authorization_order_quote_create_native('{}','[]',NULL,NULL,'[]')",
      );
    }),
  );
});
describe("independent order reference boundaries", () => {
  it(
    "keeps the native minimum picker limited to customer-role profiles of the authorized company",
    run(async () => {
      await activateHeader({ "can_view_orders.5": "allow" });
      expect(
        (await q("SELECT id FROM public.get_company_customers($1)", [A])).rows,
      ).toEqual([{ id: "ff270000-0000-4000-8000-000000000001" }]);
      expect(
        (await q("SELECT id FROM public.get_company_customers($1)", [B])).rows,
      ).toEqual([]);
    }),
  );
  it(
    "changes only the customer with general editing denied, including an identical retry",
    run(async () => {
      await activateHeader({
        "can_view_orders.5": "allow",
        "can_view_orders.3": "deny",
      });
      const first = (await saveHeader({ customer_id: AUTH_ADMIN })) as {
        version: number;
      };
      await saveHeader({ customer_id: AUTH_ADMIN }, first.version);
      await db.exec("RESET ROLE");
      expect(
        (
          await q(
            "SELECT customer_id,internal_notes,total_amount FROM orders WHERE id=$1",
            [O],
          )
        ).rows,
      ).toEqual([
        {
          customer_id: AUTH_ADMIN,
          internal_notes: "Da conservare",
          total_amount: "427000",
        },
      ]);
    }),
  );
  it.each([
    ["can_view_orders.5", { customer_id: AUTH_OTHER_ADMIN }],
    ["can_view_orders.6", { assigned_to: AUTH_OTHER_ADMIN }],
    [
      "can_view_orders.3",
      { destination_warehouse_id: "ff250000-0000-4000-8000-000000000002" },
    ],
  ] as const)("rejects foreign reference changes through %s", (action, patch) =>
    run(async () => {
      await activateHeader({ [action]: "allow" });
      await rejected(
        "SELECT public.authorization_order_save($1,$2,0,$3::jsonb)",
        [A, O, JSON.stringify(patch)],
      );
      await db.exec("RESET ROLE");
      expect(
        await value(
          "SELECT customer_id IS NULL AND assigned_to IS NULL AND destination_warehouse_id IS NULL FROM orders WHERE id=$1",
          [O],
        ),
      ).toBe(true);
    })(),
  );
  it(
    "applies the same reference boundary to a direct native write with an explicit rule",
    run(async () => {
      await activateHeader({ "can_view_orders.5": "allow" });
      await db.exec("RESET ROLE");
      await q(
        "UPDATE staff_permissions SET can_edit_orders=true WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor();
      await rejected("UPDATE orders SET customer_id=$1 WHERE id=$2", [
        AUTH_OTHER_ADMIN,
        O,
      ]);
    }),
  );
  it(
    "keeps unchanged historical links while editing unrelated header fields",
    run(async () => {
      await q("UPDATE orders SET customer_id=$1 WHERE id=$2", [
        AUTH_OTHER_ADMIN,
        O,
      ]);
      await activateHeader({ "can_view_orders.3": "allow" });
      await saveHeader({ internal_notes: "Unrelated valid edit" });
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT customer_id FROM orders WHERE id=$1", [O]),
      ).toBe(AUTH_OTHER_ADMIN);
    }),
  );
  it(
    "accepts a currently authorized secondary-company responsible person",
    run(async () => {
      await q(
        "INSERT INTO multi_company_access(user_id,company_id,access_role,status) VALUES($1,$2,'company_staff','active')",
        [AUTH_OTHER_ADMIN, A],
      );
      await activateHeader({ "can_view_orders.6": "allow" });
      await saveHeader({ assigned_to: AUTH_OTHER_ADMIN });
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT assigned_to FROM orders WHERE id=$1", [O]),
      ).toBe(AUTH_OTHER_ADMIN);
    }),
  );
  it(
    "rejects an expired secondary-company responsible person",
    run(async () => {
      await q(
        "INSERT INTO multi_company_access(user_id,company_id,access_role,status,expires_at) VALUES($1,$2,'company_staff','active',now()-interval '1 minute')",
        [AUTH_OTHER_ADMIN, A],
      );
      await activateHeader({ "can_view_orders.6": "allow" });
      await rejected(
        "SELECT public.authorization_order_save($1,$2,0,$3::jsonb)",
        [A, O, JSON.stringify({ assigned_to: AUTH_OTHER_ADMIN })],
      );
    }),
  );
});
describe("native order consultation and protected values", () => {
  it(
    "keeps the real list financial supplement available and masked for a positive read grant",
    run(async () => {
      await activateRead();
      await db.exec("RESET ROLE");
      await q(
        "UPDATE staff_permissions SET can_view_order_amounts=false,can_view_costs=false WHERE user_id=$1 AND company_id=$2",
        [AUTH_STAFF, A],
      );
      await actor();
      expect(
        (
          await q("SELECT * FROM public.commesse_importi_finanziari($1,$2)", [
            A,
            [O, OTHER],
          ])
        ).rows,
      ).toEqual([
        {
          id: O,
          order_type: "cliente",
          valorizzazione: null,
          crediti_misura: null,
          incasso_unita_lordo: null,
          coperto_unita_netto: null,
          permuta_unita_netto: null,
        },
      ]);
    }),
  );
  it(
    "filters the owner financial supplement by the native assignment restriction",
    run(async () => {
      await db.exec("RESET ROLE");
      await q("UPDATE orders SET assigned_to=$1 WHERE id=$2", [AUTH_STAFF, O]);
      await q(
        "UPDATE staff_permissions SET only_my_warehouse=true WHERE user_id=$1 AND company_id=$2",
        [AUTH_STAFF, A],
      );
      await activateRead();
      expect(
        (
          await q("SELECT id FROM public.commesse_importi_finanziari($1,$2)", [
            A,
            [O, "ff220000-0000-4000-8000-000000000001"],
          ])
        ).rows,
      ).toEqual([{ id: O }]);
    }),
  );
  it(
    "honors consultation denial and the native batch limit in the financial supplement",
    run(async () => {
      await rule({ "can_view_orders.1": "deny" });
      await rejected(
        "SELECT * FROM public.commesse_importi_finanziari($1,$2)",
        [A, [O]],
      );
      await activateRead();
      await db.exec("SAVEPOINT too_many_financial_rows");
      await expect(
        q("SELECT * FROM public.commesse_importi_finanziari($1,$2)", [
          A,
          Array(201).fill(O),
        ]),
      ).rejects.toMatchObject({ code: "22023" });
      await db.exec(
        "ROLLBACK TO too_many_financial_rows;RELEASE too_many_financial_rows",
      );
    }),
  );
  it(
    "extends the native owner-reader scope without granting costs or amounts",
    run(async () => {
      await activateRead();
      expect(await value("SELECT private.office_visible_order($1)", [O])).toBe(
        true,
      );
      expect(
        await value("SELECT private.office_visible_order($1)", [OTHER]),
      ).toBe(false);
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT private.authorization_orders_read_grant($1)", [A]),
      ).toBe(true);
      expect(
        await value(
          "SELECT private.authorization_order_allowed(private.authorization_build_snapshot($1,NULL),$2,'can_view_orders.1')",
          [AUTH_STAFF, A],
        ),
      ).toBe(true);
      await q(
        "UPDATE private.authorization_actions SET binding_ready=false WHERE action_id='can_view_orders.1'",
      );
      expect(
        await value("SELECT private.authorization_orders_read_grant($1)", [A]),
      ).toBe(false);
    }),
  );
  it.each(["legacy", "company", "assigned", "own", "branch"])(
    "keeps the small owner-reader decision equivalent for scope %s",
    (scope) =>
      run(async () => {
        await activateRead();
        await db.exec("RESET ROLE");
        await q(
          "UPDATE staff_permissions SET action_permissions=jsonb_set(action_permissions,'{actions,can_view_orders.1,scope}',to_jsonb($1::text)) WHERE user_id=$2 AND company_id=$3",
          [scope, AUTH_STAFF, A],
        );
        const expected = await value(
          "SELECT private.authorization_order_allowed(private.authorization_build_snapshot($1,NULL),$2,'can_view_orders.1')",
          [AUTH_STAFF, A],
        );
        expect(
          await value("SELECT private.authorization_orders_read_grant($1)", [
            A,
          ]),
        ).toBe(expected);
      })(),
  );
  it(
    "rejects owner-reader grants after blocking, role removal or membership expiry",
    run(async () => {
      await activateRead();
      await db.exec("RESET ROLE");
      await q("UPDATE profiles SET is_blocked=true WHERE id=$1", [AUTH_STAFF]);
      expect(
        await value("SELECT private.authorization_orders_read_grant($1)", [A]),
      ).toBe(false);
      await q("UPDATE profiles SET is_blocked=false WHERE id=$1", [AUTH_STAFF]);
      await q("UPDATE user_roles SET role='worker' WHERE user_id=$1", [
        AUTH_STAFF,
      ]);
      expect(
        await value("SELECT private.authorization_orders_read_grant($1)", [A]),
      ).toBe(false);
      await q("UPDATE user_roles SET role='company_staff' WHERE user_id=$1", [
        AUTH_STAFF,
      ]);
      await q("UPDATE profiles SET company_id=$1 WHERE id=$2", [B, AUTH_STAFF]);
      await q(
        "INSERT INTO multi_company_access(user_id,company_id,access_role,status,expires_at) VALUES($1,$2,'company_staff','active',now()-interval '1 minute')",
        [AUTH_STAFF, A],
      );
      expect(
        await value("SELECT private.authorization_orders_read_grant($1)", [A]),
      ).toBe(false);
    }),
  );
  it(
    "preserves commercial value and ancestor boundaries for the new owner-reader path",
    run(async () => {
      await activateRead();
      await db.exec("RESET ROLE");
      await db.exec(
        "CREATE OR REPLACE FUNCTION public.commercial_row_access(c uuid,d jsonb,a text DEFAULT 'view') RETURNS boolean LANGUAGE sql AS $$SELECT a<>'view_values'$$",
      );
      await actor();
      expect(await value("SELECT private.office_visible_order($1)", [O])).toBe(
        false,
      );
      await db.exec(
        "RESET ROLE;CREATE OR REPLACE FUNCTION public.commercial_row_access(c uuid,d jsonb,a text DEFAULT 'view') RETURNS boolean LANGUAGE sql AS $$SELECT true$$;CREATE OR REPLACE FUNCTION public.commercial_ancestor_access(c uuid,d jsonb,a text DEFAULT 'view') RETURNS boolean LANGUAGE sql AS $$SELECT false$$",
      );
      await actor();
      expect(await value("SELECT private.office_visible_order($1)", [O])).toBe(
        false,
      );
    }),
  );
  it(
    "preserves inherited reads and native column masking",
    run(async () => {
      await actor();
      expect(await visibleOrders()).toBe(201);
      expect(
        (
          await q(
            "SELECT id,total_amount,financing_cost FROM orders_visibili WHERE id=$1",
            [O],
          )
        ).rows,
      ).toEqual([{ id: O, total_amount: "427000.00", financing_cost: null }]);
      await rejected("SELECT total_amount FROM public.orders WHERE id=$1", [O]);
    }),
  );
  it(
    "honors a saved consultation denial for both the base columns and projected reads",
    run(async () => {
      await rule({ "can_view_orders.1": "deny" });
      expect(await visibleOrders()).toBe(0);
      expect(await value("SELECT count(*)::int FROM orders")).toBe(0);
      await q(
        "SELECT set_config('app.authorization_orders_read_context',$1,true)",
        [JSON.stringify({ [A]: { allowed: true, granted: true } })],
      );
      expect(await visibleOrders()).toBe(0);
    }),
  );
  it(
    "allows explicit consultation without promoting the coarse flag or financial visibility",
    run(async () => {
      await activateRead();
      await db.exec("RESET ROLE");
      await q(
        "UPDATE staff_permissions SET can_view_order_amounts=false,can_view_costs=false WHERE user_id=$1 AND company_id=$2",
        [AUTH_STAFF, A],
      );
      await actor();
      expect(await visibleOrders()).toBe(201);
      expect(
        (
          await q(
            "SELECT id,description,total_amount FROM orders_visibili WHERE id=$1",
            [O],
          )
        ).rows,
      ).toEqual([{ id: O, description: "Originale", total_amount: null }]);
      await rejected("SELECT total_amount FROM public.orders WHERE id=$1", [O]);
      await db.exec("RESET ROLE");
      expect(
        await value(
          "SELECT can_view_orders FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
          [AUTH_STAFF, A],
        ),
      ).toBe(false);
    }),
  );
  it(
    "keeps independent existing economic rights inside the native mask",
    run(async () => {
      await q("UPDATE orders SET financing_cost=42 WHERE id=$1", [O]);
      await activateRead();
      await db.exec("RESET ROLE");
      await q(
        "UPDATE staff_permissions SET can_view_order_amounts=true,can_view_costs=true WHERE user_id=$1 AND company_id=$2",
        [AUTH_STAFF, A],
      );
      await actor();
      expect(
        (
          await q(
            "SELECT total_amount,financing_cost FROM orders_visibili WHERE id=$1",
            [O],
          )
        ).rows[0],
      ).toEqual({ total_amount: "427000.00", financing_cost: "42" });
    }),
  );
  it(
    "retains warehouse assignment isolation for a positive consultation grant",
    run(async () => {
      await db.exec("RESET ROLE");
      await q("UPDATE orders SET assigned_to=$1 WHERE id=$2", [AUTH_STAFF, O]);
      await q(
        "UPDATE staff_permissions SET only_my_warehouse=true WHERE user_id=$1 AND company_id=$2",
        [AUTH_STAFF, A],
      );
      await activateRead();
      expect(await visibleOrders()).toBe(1);
      expect(await value("SELECT id FROM orders_visibili")).toBe(O);
    }),
  );
  it(
    "does not reveal a different company's orders through a company-wide grant",
    run(async () => {
      await activateRead();
      expect(
        await value(
          "SELECT count(*)::int FROM orders_visibili WHERE company_id=$1",
          [B],
        ),
      ).toBe(0);
    }),
  );
  it(
    "does not bypass a primary-company denial by selecting another authorized company",
    run(async () => {
      await db.exec("RESET ROLE");
      await q(
        "INSERT INTO multi_company_access(user_id,company_id,access_role,status) VALUES($1,$2,'company_staff','active')",
        [AUTH_STAFF, B],
      );
      await q(
        "INSERT INTO staff_permissions(user_id,company_id,can_view_orders) VALUES($1,$2,true)",
        [AUTH_STAFF, B],
      );
      await rule({ "can_view_orders.1": "deny" });
      await q("SELECT set_config('test.selected_company',$1,true)", [B]);
      expect(
        await value(
          "SELECT count(*)::int FROM orders_visibili WHERE company_id=$1",
          [A],
        ),
      ).toBe(0);
      expect(
        await value(
          "SELECT count(*)::int FROM orders_visibili WHERE company_id=$1",
          [B],
        ),
      ).toBe(1);
    }),
  );
  it(
    "keeps a genuine company administrator's inherited access",
    run(async () => {
      await q(
        "INSERT INTO staff_permissions(user_id,company_id,action_permissions) VALUES($1,$2,$3::jsonb)",
        [
          AUTH_ADMIN,
          A,
          JSON.stringify({
            version: 1,
            actions: {
              "can_view_orders.1": { decision: "deny", scope: "company" },
            },
          }),
        ],
      );
      await actor(AUTH_ADMIN);
      expect(await visibleOrders()).toBe(201);
    }),
  );
  it(
    "keeps read-only consultation and rejects blocked-account grants",
    run(async () => {
      await activateRead();
      await db.exec("RESET ROLE");
      await q(
        "UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2",
        [AUTH_STAFF, A],
      );
      await actor();
      expect(await visibleOrders()).toBe(201);
      await db.exec("RESET ROLE");
      await q("UPDATE profiles SET is_blocked=true WHERE id=$1", [AUTH_STAFF]);
      await actor();
      expect(await visibleOrders()).toBe(0);
    }),
  );
  it(
    "keeps native assigned-field consultation without an office grant",
    run(async () => {
      await db.exec("RESET ROLE");
      await q("UPDATE user_roles SET role='worker' WHERE user_id=$1", [
        AUTH_STAFF,
      ]);
      await q(
        "INSERT INTO order_campo_assignments(order_id,user_id) VALUES($1,$2)",
        [O, AUTH_STAFF],
      );
      await actor();
      expect(await visibleOrders()).toBe(1);
      expect(await value("SELECT id FROM orders_visibili")).toBe(O);
    }),
  );
  it(
    "does not build permission snapshots for inherited readers and bounds override evaluation per statement",
    run(async () => {
      await db.exec(
        "RESET ROLE;CREATE TABLE private.order_read_snapshot_probe(n int)",
      );
      const definition = (await value(
        "SELECT pg_get_functiondef('private.authorization_build_snapshot(uuid,uuid)'::regprocedure)",
      )) as string;
      await db.exec(
        definition.replace(
          "private.authorization_build_snapshot(",
          "private.authorization_build_snapshot_before_read_probe(",
        ),
      );
      await db.exec(
        "CREATE OR REPLACE FUNCTION private.authorization_build_snapshot(actor uuid,_company_filter uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$BEGIN INSERT INTO private.order_read_snapshot_probe VALUES(1);RETURN private.authorization_build_snapshot_before_read_probe(actor,_company_filter);END $$;",
      );
      await actor();
      expect(await visibleOrders()).toBe(201);
      await db.exec("RESET ROLE");
      expect(
        await value(
          "SELECT count(*)::int FROM private.order_read_snapshot_probe",
        ),
      ).toBe(0);
      await activateRead();
      expect(await visibleOrders()).toBe(201);
      await db.exec("RESET ROLE");
      const count = (await value(
        "SELECT count(*)::int FROM private.order_read_snapshot_probe",
      )) as number;
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThanOrEqual(4);
    }),
  );
});
const trashHeader = (trashed = true, order = O, company = A) =>
  value("SELECT public.authorization_order_trash($1,$2,$3)", [
    company,
    order,
    trashed,
  ]);
describe("independent native order trash and restore", () => {
  it("requires consultation for a new trash grant and restores the native command when it is granted", run(async () => {
    await activateHeader({ "can_view_orders.1": "deny", "can_delete_orders.1": "allow" }, true);
    await db.exec("RESET ROLE");
    await q("UPDATE staff_permissions SET can_delete_orders=false WHERE user_id=$1 AND company_id=$2", [AUTH_STAFF, A]);
    await actor();
    await rejected("SELECT public.authorization_order_trash($1,$2,true)", [A, O]);
    await rule({ "can_view_orders.1": "allow", "can_delete_orders.1": "allow" });
    await db.exec("RESET ROLE");
    await q("UPDATE staff_permissions SET can_view_orders=false WHERE user_id=$1 AND company_id=$2", [AUTH_STAFF, A]);
    await actor();
    expect(await value("SELECT public.authorization_order_trash($1,$2,true)", [A, O])).toMatchObject({ trashed: true });
    expect(await value("SELECT public.authorization_order_trash($1,$2,false)", [A, O])).toMatchObject({ trashed: false });
    await db.exec("RESET ROLE");
    expect(await value("SELECT can_delete_orders FROM staff_permissions WHERE user_id=$1 AND company_id=$2", [AUTH_STAFF, A])).toBe(false);
  }));
  it(
    "retains inherited deletion without physically removing the order",
    run(async () => {
      await q(
        "UPDATE staff_permissions SET can_delete_orders=true WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor();
      expect(await trashHeader()).toEqual({
        company_id: A,
        order_id: O,
        trashed: true,
        version: 0,
      });
      expect(await trashHeader(false)).toEqual({
        company_id: A,
        order_id: O,
        trashed: false,
        version: 0,
      });
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT count(*)::int FROM orders WHERE id=$1", [O]),
      ).toBe(1);
    }),
  );
  it(
    "supports an independent trash grant and idempotent restore without changing any coarse flag",
    run(async () => {
      await activateHeader({
        "can_delete_orders.1": "allow",
        "can_view_orders.3": "deny",
      });
      expect(await trashHeader()).toMatchObject({ trashed: true });
      expect(await trashHeader()).toMatchObject({ trashed: true });
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT deleted_by FROM orders WHERE id=$1", [O]),
      ).toBe(AUTH_STAFF);
      expect(
        (
          await q(
            "SELECT can_delete_orders,can_edit_orders FROM staff_permissions WHERE user_id=$1",
            [AUTH_STAFF],
          )
        ).rows[0],
      ).toEqual({ can_delete_orders: false, can_edit_orders: false });
      await actor();
      expect(await trashHeader(false)).toMatchObject({ trashed: false });
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT deleted_by FROM orders WHERE id=$1", [O]),
      ).toBe(null);
    }),
  );
  it(
    "keeps the native refusal for paid jobs and preserves their stored amounts",
    run(async () => {
      await activateHeader({ "can_delete_orders.1": "allow" });
      await db.exec("RESET ROLE");
      await q("UPDATE orders SET balance_paid=true WHERE id=$1", [O]);
      await actor();
      await db.exec("SAVEPOINT paid_order_trash");
      await expect(trashHeader()).rejects.toThrow(
        /rate già incassate o fatturate/,
      );
      await db.exec(
        "ROLLBACK TO paid_order_trash;RELEASE paid_order_trash;RESET ROLE",
      );
      expect(
        (
          await q(
            "SELECT balance_paid,total_amount,deleted_at FROM orders WHERE id=$1",
            [O],
          )
        ).rows[0],
      ).toEqual({
        balance_paid: true,
        total_amount: "427000",
        deleted_at: null,
      });
    }),
  );
  it(
    "keeps the native order-child restoration constraints",
    run(async () => {
      const parent = "ff220000-0000-4000-8000-000000000001";
      await db.exec("RESET ROLE");
      await q("UPDATE orders SET parent_contract_id=$1 WHERE id=$2", [
        parent,
        O,
      ]);
      await q("UPDATE orders SET deleted_at=now() WHERE id=$1", [parent]);
      await activateHeader({ "can_delete_orders.1": "allow" });
      await trashHeader();
      await db.exec("SAVEPOINT parent_restore");
      await expect(trashHeader(false)).rejects.toThrow(
        /Ripristina prima il contratto principale/,
      );
      await db.exec("ROLLBACK TO parent_restore;RELEASE parent_restore");
    }),
  );
  it(
    "rejects foreign tenants, explicit denials and restricted sources",
    run(async () => {
      await activateHeader({ "can_delete_orders.1": "allow" });
      await rejected("SELECT public.authorization_order_trash($1,$2,true)", [
        B,
        OTHER,
      ]);
      await db.exec("RESET ROLE");
      await q(
        "INSERT INTO private.order_commercial_boundary VALUES($1,$2,true,true,false)",
        [A, O],
      );
      await actor();
      await rejected("SELECT public.authorization_order_trash($1,$2,true)", [
        A,
        O,
      ]);
      await rule({ "can_delete_orders.1": "deny" });
      await rejected("SELECT public.authorization_order_trash($1,$2,true)", [
        A,
        O,
      ]);
    }),
  );
});
const createHeader = (patch: Record<string, unknown> = {}, company = A) =>
  value("SELECT public.authorization_order_create($1,$2::jsonb)", [
    company,
    JSON.stringify({
      company_id: company,
      description: "Created independently",
      current_status_id: "ff230000-0000-4000-8000-000000000001",
      ...patch,
    }),
  ]);
describe("independent native order creation", () => {
  it("refuses an omitted pipeline in the company whose ordinary pipeline is disabled", run(async () => {
    const company = "f2a16dd8-36c3-4d92-8d78-267d6374dcb5";
    await q("INSERT INTO companies(id) VALUES($1)", [company]);
    await q("INSERT INTO multi_company_access(user_id,company_id,access_role,status) VALUES($1,$2,'company_staff','active')", [AUTH_STAFF, company]);
    await q("INSERT INTO staff_permissions(user_id,company_id,can_view_orders,can_edit_orders,must_change_password,action_permissions) VALUES($1,$2,false,false,false,$3::jsonb)", [
      AUTH_STAFF, company, JSON.stringify({ version: 1, actions: { "can_view_orders.2": { decision: "allow", scope: "company" } } }),
    ]);
    await q("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='can_view_orders.2'");
    await actor();
    await db.exec("SAVEPOINT unsupported_company_pipeline");
    await expect(createHeader({ description: "Omitted pipeline must not create" }, company)).rejects.toMatchObject({ code: "42501", message: expect.stringMatching(/pipeline personalizzate/) });
    await db.exec("ROLLBACK TO unsupported_company_pipeline;RELEASE unsupported_company_pipeline;RESET ROLE");
    expect(await value("SELECT count(*)::int FROM orders WHERE company_id=$1", [company])).toBe(0);
  }));
  it("refuses an unsupported custom pipeline before creating a creation-only job", run(async () => {
    await activateHeader({ "can_view_orders.2": "allow" });
    await rejected("SELECT public.authorization_order_create($1,$2::jsonb)", [A, JSON.stringify({ company_id: A, description: "Unsupported pipeline must not create", initial_pipeline_id: OTHER })]);
    await db.exec("RESET ROLE");
    expect(await value("SELECT count(*)::int FROM orders WHERE description='Unsupported pipeline must not create'")).toBe(0);
  }));
  it("keeps ordinary initial pipeline creation independent from consultation", run(async () => {
    await activateHeader({ "can_view_orders.1": "deny", "can_view_orders.2": "allow" });
    expect(await createHeader({ initial_pipeline_id: "principale" })).toMatchObject({ success: true });
  }));
  it(
    "creates native phases, subphases, dates and PA references atomically without consultation or editing",
    run(async () => {
      await activateHeader({
        "can_view_orders.1": "deny",
        "can_view_orders.2": "allow",
        "can_view_orders.3": "deny",
      });
      const setup = {
        creation_request_id: "ff310000-0000-4000-8000-000000000001",
        initial_phases: [{ nome: "Installation", data_inizio: "2026-12-07", data_fine: "2026-12-09",
          sottofasi: [{ nome: "Preparation", peso: 20, giorni: 1 }, { nome: "Installation", peso: 80, giorni: 2, in_parallelo: true }] }],
        initial_pa: [{ tipo: "contratto", numero: " AFF-1 ", cig: "z1a2b3c4d5", cup: "a12345678901234", codice_univoco_ufficio: "abc123" }],
      };
      const receipt = await createHeader(setup) as { order_id: string };
      expect(await createHeader(setup)).toMatchObject({ order_id: receipt.order_id, already_created: true });
      await rejected("SELECT public.aggiungi_fasi_commessa($1,$2::jsonb)", [receipt.order_id, JSON.stringify(setup.initial_phases)]);
      await rejected("SELECT private.authorization_order_initial_phases_native($1,$2::jsonb)", [receipt.order_id, JSON.stringify(setup.initial_phases)]);
      await rejected("SELECT private.authorization_order_initial_setup($1,$2,$3::jsonb)", [A, receipt.order_id, JSON.stringify(setup)]);
      await db.exec("RESET ROLE");
      expect((await q("SELECT name,start_date::text,end_date::text FROM order_work_phases WHERE order_id=$1", [receipt.order_id])).rows)
        .toEqual([{ name: "Installation", start_date: "2026-12-07", end_date: "2026-12-09" }]);
      expect((await q("SELECT s.name,s.giorni,s.in_parallelo FROM order_work_subphases s JOIN order_work_phases f ON f.id=s.phase_id WHERE f.order_id=$1 ORDER BY s.position", [receipt.order_id])).rows)
        .toEqual([{ name: "Preparation", giorni: 1, in_parallelo: false }, { name: "Installation", giorni: 2, in_parallelo: true }]);
      expect((await q("SELECT numero,cig,cup,codice_univoco_ufficio,created_by FROM order_riferimenti_pa WHERE order_id=$1", [receipt.order_id])).rows)
        .toEqual([{ numero: "AFF-1", cig: "Z1A2B3C4D5", cup: "A12345678901234", codice_univoco_ufficio: "ABC123", created_by: AUTH_STAFF }]);
      expect(await value("SELECT riferimenti_pa_attivi FROM orders WHERE id=$1", [receipt.order_id])).toBe(true);
      expect(await value("SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1 AND company_id=$2", [AUTH_STAFF, A])).toBe(false);
    }),
  );
  it.each<[Record<string, unknown>, string]>([
    [{ initial_phases: [{ nome: "Valid phase", sottofasi: [] }], initial_pa: [{ cig: "bad" }] }, "23514"],
    [{ initial_phases: [{ nome: "Valid phase", sottofasi: [] }], initial_pa: [{ ufficio_id: "ff310000-0000-4000-8000-000000000002" }] }, "23503"],
    [{ initial_phases: [{ nome: "Valid phase", sottofasi: [] }], initial_pa: [{ fonte: "computo", fonte_id: OTHER }] }, "42501"],
    [{ initial_phases: {} }, "22023"],
    [{ initial_pa: [{ company_id: B }] }, "22023"],
  ])("rolls back the new order and all initial phases when a later setup is refused: %j", (setup, code) => run(async () => {
    await activateHeader({ "can_view_orders.2": "allow" });
    await db.exec("SAVEPOINT invalid_setup");
    await expect(createHeader({ ...setup, description: "Setup must rollback" })).rejects.toMatchObject({ code });
    await db.exec("ROLLBACK TO invalid_setup;RELEASE invalid_setup;RESET ROLE");
    expect(await value("SELECT count(*)::int FROM orders WHERE description='Setup must rollback'")).toBe(0);
    expect(await value("SELECT count(*)::int FROM order_work_phases WHERE name='Valid phase'")).toBe(0);
  })());
  it(
    "initializes bonus allocations once with creation authority and preserves native retry",
    run(async () => {
      await activateHeader({
        "can_view_orders.2": "allow",
        "can_view_orders.3": "deny",
      });
      const data = {
        creation_request_id: "ff290000-0000-4000-8000-000000000010",
        has_building_bonus: true,
        bonus_lines: [
          {
            position: 100,
            label: "Synthetic bonus",
            imponibile: 100,
            aliquota_detrazione: 50,
            causale: "Initial allocation",
          },
        ],
      };
      const first = (await createHeader(data)) as { order_id: string };
      expect(await createHeader(data)).toEqual({
        ...first,
        already_created: true,
      });
      await db.exec("RESET ROLE");
      expect(
        (
          await q(
            "SELECT company_id,position,label,imponibile,aliquota_detrazione,causale FROM order_bonus_lines WHERE order_id=$1",
            [first.order_id],
          )
        ).rows,
      ).toEqual([
        {
          company_id: A,
          position: 0,
          label: "Synthetic bonus",
          imponibile: "100",
          aliquota_detrazione: "50",
          causale: "Initial allocation",
        },
      ]);
      expect(
        await value(
          "SELECT has_function_privilege('authenticated','private.authorization_order_initial_links(uuid,uuid,jsonb,uuid)','execute')",
        ),
      ).toBe(false);
    }),
  );
  it.each([
    {
      has_building_bonus: false,
      bonus_lines: [{ label: "Invalid", imponibile: 1 }],
    },
    {
      has_building_bonus: true,
      bonus_lines: [{ label: "Invalid", imponibile: -1 }],
    },
    {
      has_building_bonus: true,
      bonus_lines: [
        { label: "Invalid", imponibile: 1, aliquota_detrazione: 101 },
      ],
    },
    {
      has_building_bonus: true,
      bonus_lines: [{ label: "Invalid", imponibile: 1, order_id: O }],
    },
  ])(
    "rolls back the entire new order for invalid initial bonus data: %j",
    (data) =>
      run(async () => {
        await activateHeader({ "can_view_orders.2": "allow" });
        await db.exec("SAVEPOINT invalid_initial_bonus");
        await expect(
          createHeader({ ...data, description: "Invalid initial bonus" }),
        ).rejects.toMatchObject({ code: "22023" });
        await db.exec(
          "ROLLBACK TO invalid_initial_bonus;RELEASE invalid_initial_bonus;RESET ROLE",
        );
        expect(
          await value(
            "SELECT count(*)::int FROM orders WHERE description='Invalid initial bonus'",
          ),
        ).toBe(0);
      })(),
  );
  it(
    "keeps inherited creation and its original native body intact",
    run(async () => {
      await actor();
      const result = await createHeader();
      expect(result).toMatchObject({
        company_id: A,
        success: true,
        version: 0,
      });
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT created_by FROM orders WHERE id=$1", [
          (result as { order_id: string }).order_id,
        ]),
      ).toBe(AUTH_STAFF);
      const spec = orderNativeEntrypoints().find((s) =>
        s.signature.startsWith("create_order_atomic("),
      );
      expect(
        await value(
          "SELECT md5(prosrc) FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='commercial_raw_rpc_'||$1::regprocedure::oid::text",
          [spec?.signature],
        ),
      ).toBe(spec?.raw_md5);
    }),
  );
  it(
    "creates initial site, warehouse and address without acquiring general editing",
    run(async () => {
      await activateHeader({
        "can_view_orders.2": "allow",
        "can_view_orders.3": "deny",
      });
      const result = (await createHeader({
        sede_id: "ff240000-0000-4000-8000-000000000001",
        destination_warehouse_id: "ff250000-0000-4000-8000-000000000001",
        indirizzo_lavori: "Cantiere iniziale",
        work_address: "Cantiere iniziale",
        workflow_kind: "contratto",
      })) as { order_id: string };
      await db.exec("RESET ROLE");
      expect(
        (
          await q(
            "SELECT sede_id,destination_warehouse_id,indirizzo_lavori,work_address,workflow_kind FROM orders WHERE id=$1",
            [result.order_id],
          )
        ).rows[0],
      ).toEqual({
        sede_id: "ff240000-0000-4000-8000-000000000001",
        destination_warehouse_id: "ff250000-0000-4000-8000-000000000001",
        indirizzo_lavori: "Cantiere iniziale",
        work_address: "Cantiere iniziale",
        workflow_kind: "contratto",
      });
      expect(
        await value(
          "SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1",
          [AUTH_STAFF],
        ),
      ).toBe(false);
      await actor();
      await rejected(
        'SELECT public.authorization_order_save($1,$2,0,\'{"internal_notes":"Forbidden later edit"}\')',
        [A, result.order_id],
      );
    }),
  );
  it(
    "retains native idempotency and rejects different data on the same creation attempt",
    run(async () => {
      await activateHeader({ "can_view_orders.2": "allow" });
      const request = {
        creation_request_id: "ff260000-0000-4000-8000-000000000001",
      };
      const first = (await createHeader(request)) as Record<string, unknown>;
      expect(first.already_created).toBe(false);
      expect(await createHeader(request)).toEqual({
        ...first,
        already_created: true,
      });
      await db.exec("SAVEPOINT reused_creation");
      await expect(
        createHeader({ ...request, description: "Different attempt" }),
      ).rejects.toMatchObject({ code: "22023" });
      await db.exec("ROLLBACK TO reused_creation;RELEASE reused_creation");
    }),
  );
  it.each([
    { sede_id: "ff240000-0000-4000-8000-000000000002" },
    { destination_warehouse_id: "ff250000-0000-4000-8000-000000000002" },
    { customer_id: AUTH_OTHER_ADMIN },
    { assigned_to: AUTH_OTHER_ADMIN },
    { commercial_denied: true },
    { ancestor_denied: true },
  ])("rejects foreign or restricted creation references: %j", async (patch) => {
    await run(async () => {
      await activateHeader({ "can_view_orders.2": "allow" });
      await rejected("SELECT public.authorization_order_create($1,$2::jsonb)", [
        A,
        JSON.stringify({ company_id: A, ...patch }),
      ]);
      await db.exec("RESET ROLE");
      expect(
        await value(
          "SELECT count(*)::int FROM orders WHERE description='Created independently'",
        ),
      ).toBe(0);
    })();
  });
  it(
    "enforces denials, read-only and unprivileged private entrypoints",
    run(async () => {
      await rule({ "can_view_orders.2": "deny" });
      await rejected("SELECT public.authorization_order_create($1,$2::jsonb)", [
        A,
        JSON.stringify({ company_id: A }),
      ]);
      await db.exec("RESET ROLE");
      expect(
        await value(
          "SELECT has_function_privilege('authenticated','private.authorization_order_create_native(jsonb,jsonb,jsonb,uuid,jsonb)','execute')",
        ),
      ).toBe(false);
      expect(
        await value(
          "SELECT has_function_privilege('anon','public.authorization_order_create(uuid,jsonb,jsonb,jsonb,jsonb)','execute')",
        ),
      ).toBe(false);
      await q(
        "UPDATE staff_permissions SET sola_lettura=true,action_permissions=NULL WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor();
      await rejected("SELECT public.authorization_order_create($1,$2::jsonb)", [
        A,
        JSON.stringify({ company_id: A }),
      ]);
    }),
  );
});
describe("finite independent native header command", () => {
  it("fences inherited native editing after an explicit consultation denial and restores it on inheritance", run(async () => {
    await rule({ "can_view_orders.1": "deny" });
    await rejected("SELECT public.authorization_order_save($1,$2,0,$3::jsonb)", [A, O, JSON.stringify({ internal_notes: "Hidden API write" })]);
    await rejected("SELECT public.commessa_salva($1,$2::jsonb,NULL,NULL,NULL,NULL,NULL)", [O, JSON.stringify({ internal_notes: "Hidden native write" })]);
    await rule({ "can_view_orders.1": "inherit" });
    expect(await saveHeader({ internal_notes: "Visible inherited write" })).toMatchObject({ order_id: O });
  }));
  it.each([
    ["can_view_orders.3", { internal_notes: "Must remain private" }],
    ["can_view_orders.5", { customer_id: "ff270000-0000-4000-8000-000000000001" }],
    ["can_view_orders.6", { assigned_to: AUTH_STAFF }],
  ] as const)("refuses positive %s through the native command while consultation is denied", (action, patch) => run(async () => {
    await activateHeader({ "can_view_orders.1": "deny", [action]: "allow" }, true);
    await rejected("SELECT public.authorization_order_save($1,$2,0,$3::jsonb)", [A, O, JSON.stringify(patch)]);
    await db.exec("RESET ROLE");
    await q("UPDATE staff_permissions SET can_edit_orders=true WHERE user_id=$1 AND company_id=$2", [AUTH_STAFF, A]);
    await actor();
    await rejected("SELECT public.commessa_salva($1,$2::jsonb,NULL,NULL,NULL,NULL,NULL)", [O, JSON.stringify(patch)]);
    expect((await q("UPDATE orders SET internal_notes='REST bypass' WHERE id=$1 RETURNING id", [O])).rows).toEqual([]);
    await db.exec("RESET ROLE");
    expect(await value("SELECT internal_notes FROM orders WHERE id=$1", [O])).toBe("Da conservare");
  })());
  it("refuses independent closure without consultation and keeps creation autonomous", run(async () => {
    await activateHeader({ "can_view_orders.1": "deny", "can_view_orders.2": "allow", "can_view_orders.3": "deny", "can_view_orders.4": "allow" }, true);
    await rejected("SELECT public.authorization_order_status($1,$2,$3,0)", [A, O, "ff230000-0000-4000-8000-000000000002"]);
    expect(await createHeader()).toMatchObject({ success: true });
  }));
  it("does not widen an unsupported owned-only consultation into a company assignment grant", run(async () => {
    await activateHeader({ "can_view_orders.1": "allow", "can_view_orders.6": "allow" });
    await db.exec("RESET ROLE;SET LOCAL session_replication_role=replica");
    await q("UPDATE staff_permissions SET can_view_orders=false,action_permissions=jsonb_set(action_permissions,'{actions,can_view_orders.1,scope}','\"own\"') WHERE user_id=$1 AND company_id=$2", [AUTH_STAFF, A]);
    await db.exec("SET LOCAL session_replication_role=origin");
    await actor();
    await rejected("SELECT public.authorization_order_save($1,$2,0,$3::jsonb)", [A, O, JSON.stringify({ assigned_to: AUTH_STAFF })]);
  }));
  it("keeps resource-specific commercial visibility mandatory after a company consultation grant", run(async () => {
    await activateHeader({ "can_view_orders.1": "allow", "can_view_orders.3": "allow" });
    await db.exec("RESET ROLE");
    await q("UPDATE staff_permissions SET can_view_orders=false WHERE user_id=$1 AND company_id=$2", [AUTH_STAFF, A]);
    await q("INSERT INTO private.order_commercial_boundary VALUES($1,$2,true,false,false)", [A, O]);
    await actor();
    await rejected("SELECT public.authorization_order_save($1,$2,0,$3::jsonb)", [A, O, JSON.stringify({ internal_notes: "Not visible in this resource" })]);
  }));
  it("keeps the native warehouse resource scope under company consultation and assignment grants", run(async () => {
    await activateHeader({ "can_view_orders.1": "allow", "can_view_orders.6": "allow" });
    await db.exec("RESET ROLE");
    await q("UPDATE staff_permissions SET can_view_orders=false,only_my_warehouse=true WHERE user_id=$1 AND company_id=$2", [AUTH_STAFF, A]);
    await actor();
    expect(await value("SELECT count(*)::int FROM orders_visibili WHERE id=$1", [O])).toBe(0);
    await rejected("SELECT public.authorization_order_save($1,$2,0,$3::jsonb)", [A, O, JSON.stringify({ assigned_to: AUTH_STAFF })]);
  }));
  it(
    "retains the original save receipt, values and legacy permission row",
    run(async () => {
      const before = await value(
        "SELECT to_jsonb(s) FROM staff_permissions s WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor();
      expect(
        await saveHeader({ internal_notes: "Native header save" }),
      ).toMatchObject({
        company_id: A,
        order_id: O,
        version: 0,
        result: { commessa: O },
      });
      expect(
        await value("SELECT internal_notes FROM orders WHERE id=$1", [O]),
      ).toBe("Native header save");
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT total_amount FROM orders WHERE id=$1", [O]),
      ).toBe("427000");
      expect(
        await value(
          "SELECT to_jsonb(s) FROM staff_permissions s WHERE user_id=$1",
          [AUTH_STAFF],
        ),
      ).toEqual(before);
    }),
  );
  it(
    "permits a verified edit without granting broad raw-table editing",
    run(async () => {
      await activateHeader({ "can_view_orders.3": "allow" });
      await saveHeader({ internal_notes: "Independent edit" });
      expect(
        (
          await q(
            "UPDATE orders SET internal_notes=$1 WHERE id=$2 RETURNING id",
            ["Broad bypass", O],
          )
        ).rows,
      ).toEqual([]);
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT internal_notes FROM orders WHERE id=$1", [O]),
      ).toBe("Independent edit");
      expect(
        await value(
          "SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1",
          [AUTH_STAFF],
        ),
      ).toBe(false);
    }),
  );
  it(
    "permits assignment alone while refusing unrelated edits and child-array replacements",
    run(async () => {
      await activateHeader({
        "can_view_orders.3": "deny",
        "can_view_orders.6": "allow",
      });
      await saveHeader({ assigned_to: AUTH_ADMIN });
      await saveHeader({ assigned_to: AUTH_ADMIN }); // identical retry keeps assignment authority
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT assigned_to FROM orders WHERE id=$1", [O]),
      ).toBe(AUTH_ADMIN);
      await actor();
      await db.exec("SAVEPOINT denied_header");
      await expect(
        saveHeader({ internal_notes: "Not assignment" }),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO denied_header;RELEASE denied_header");
      await rejected(
        "SELECT public.authorization_order_save($1,$2,0,$3::jsonb,'[]'::jsonb)",
        [A, O, JSON.stringify({ assigned_to: AUTH_STAFF })],
      );
    }),
  );
  it(
    "preserves the original financial guard for a newly granted header editor",
    run(async () => {
      await activateHeader({ "can_view_orders.3": "allow" });
      await db.exec("RESET ROLE");
      await q(
        "UPDATE staff_permissions SET can_view_order_amounts=false,can_view_costs=false WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor();
      await db.exec("SAVEPOINT denied_financial");
      await expect(saveHeader({ total_amount: 1 })).rejects.toMatchObject({
        code: "42501",
      });
      await db.exec("ROLLBACK TO denied_financial;RELEASE denied_financial");
      await saveHeader({ internal_notes: "Operational only" });
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT total_amount FROM orders WHERE id=$1", [O]),
      ).toBe("427000");
    }),
  );
  it(
    "retains native optimistic locking rather than overwriting a stale form",
    run(async () => {
      await activateHeader({ "can_view_orders.3": "allow" });
      await db.exec("SAVEPOINT stale_header");
      await expect(
        saveHeader({ internal_notes: "Stale" }, 999),
      ).rejects.toMatchObject({ code: "PT409" });
      await db.exec("ROLLBACK TO stale_header;RELEASE stale_header;RESET ROLE");
      expect(
        await value("SELECT internal_notes FROM orders WHERE id=$1", [O]),
      ).toBe("Da conservare");
    }),
  );
  it(
    "does not trust caller company or hidden identity fields",
    run(async () => {
      await activateHeader({ "can_view_orders.3": "allow" });
      await db.exec("SAVEPOINT wrong_company");
      await expect(
        saveHeader({ internal_notes: "Foreign" }, 0, B),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec(
        "ROLLBACK TO wrong_company;RELEASE wrong_company;SAVEPOINT forged_creator",
      );
      await expect(
        saveHeader({ created_by: AUTH_ADMIN }),
      ).rejects.toMatchObject({ code: "22023" });
      await db.exec("ROLLBACK TO forged_creator;RELEASE forged_creator");
    }),
  );
  it(
    "requires a current version and keeps the private native clone unreachable",
    run(async () => {
      await actor();
      await db.exec("SAVEPOINT missing_version");
      await expect(
        saveHeader({}, null as unknown as number),
      ).rejects.toMatchObject({ code: "22023" });
      await db.exec("ROLLBACK TO missing_version;RELEASE missing_version");
      await rejected(
        "SELECT private.authorization_order_save_native($1,NULL,NULL,NULL,NULL,NULL,0)",
        [O],
      );
    }),
  );
  it(
    "keeps new write grants closed for readonly and blocked users",
    run(async () => {
      await activateHeader({ "can_view_orders.3": "allow" });
      await db.exec("RESET ROLE");
      await q(
        "UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor();
      await db.exec("SAVEPOINT readonly_header");
      await expect(
        saveHeader({ internal_notes: "Readonly" }),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec(
        "ROLLBACK TO readonly_header;RELEASE readonly_header;RESET ROLE",
      );
      await q(
        "UPDATE staff_permissions SET sola_lettura=false WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await q("UPDATE profiles SET is_blocked=true WHERE id=$1", [AUTH_STAFF]);
      await actor();
      await db.exec("SAVEPOINT blocked_header");
      await expect(
        saveHeader({ internal_notes: "Blocked" }),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO blocked_header;RELEASE blocked_header");
    }),
  );
});

describe("order header commercial source boundary", () => {
  it(
    "does not bypass restricted source visibility through the private native clone",
    run(async () => {
      await activateHeader({ "can_view_orders.3": "allow" });
      await db.exec("RESET ROLE");
      await q(
        "INSERT INTO private.order_commercial_boundary VALUES($1,$2,true,false,false)",
        [A, O],
      );
      await actor();
      await db.exec("SAVEPOINT source_denied");
      await expect(
        saveHeader({ internal_notes: "Hidden source" }),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec(
        "ROLLBACK TO source_denied;RELEASE source_denied;RESET ROLE",
      );
      expect(
        await value("SELECT internal_notes FROM orders WHERE id=$1", [O]),
      ).toBe("Da conservare");
    }),
  );
  it(
    "requires source editing as well as viewing",
    run(async () => {
      await activateHeader({ "can_view_orders.3": "allow" });
      await db.exec("RESET ROLE");
      await q(
        "INSERT INTO private.order_commercial_boundary VALUES($1,$2,true,true,false)",
        [A, O],
      );
      await actor();
      await db.exec("SAVEPOINT source_write_denied");
      await expect(
        saveHeader({ internal_notes: "Read-only source" }),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec(
        "ROLLBACK TO source_write_denied;RELEASE source_write_denied",
      );
    }),
  );
  it(
    "retains an explicitly permitted resource-aware source without changing the resolver",
    run(async () => {
      await activateHeader({ "can_view_orders.3": "allow" });
      await db.exec("RESET ROLE");
      await q(
        "INSERT INTO private.order_commercial_boundary VALUES($1,$2,true,true,true)",
        [A, O],
      );
      await actor();
      await saveHeader({ internal_notes: "Permitted source" });
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT internal_notes FROM orders WHERE id=$1", [O]),
      ).toBe("Permitted source");
    }),
  );
});

const changeHeaderStatus = (
  status = "ff230000-0000-4000-8000-000000000002",
  version = 0,
) =>
  value("SELECT public.authorization_order_status($1,$2,$3,$4)", [
    A,
    O,
    status,
    version,
  ]);
describe("independent native order status command", () => {
  it(
    "keeps independent native activity progression under a manual reopening denial",
    run(async () => {
      await q(
        "UPDATE orders SET current_status_id='ff230000-0000-4000-8000-000000000002' WHERE id=$1",
        [O],
      );
      await rule({ "can_view_orders.4": "deny" });
      await rejected("SELECT public.authorization_order_status($1,$2,$3,0)", [
        A,
        O,
        "ff230000-0000-4000-8000-000000000001",
      ]);
      await q("UPDATE tasks SET status='completed' WHERE order_id=$1", [O]);
      expect(await value("SELECT status FROM orders WHERE id=$1", [O])).toBe(
        "completed",
      );
    }),
  );
  it(
    "closes and reopens with its own authority while notes, assignments and trash stay denied",
    run(async () => {
      await activateHeader({
        "can_view_orders.3": "deny",
        "can_view_orders.4": "allow",
      });
      expect(
        await value("SELECT public.authorization_order_status_context($1,$2)", [
          A,
          O,
        ]),
      ).toMatchObject({ order_id: O });
      await changeHeaderStatus();
      await changeHeaderStatus("ff230000-0000-4000-8000-000000000001");
      await rejected(
        "SELECT public.authorization_order_save($1,$2,0,$3::jsonb)",
        [A, O, JSON.stringify({ internal_notes: "Not closure" })],
      );
      await rejected(
        "SELECT public.authorization_order_save($1,$2,0,$3::jsonb)",
        [A, O, JSON.stringify({ assigned_to: AUTH_STAFF })],
      );
      await rejected("SELECT public.authorization_order_trash($1,$2,true)", [
        A,
        O,
      ]);
      await db.exec("RESET ROLE");
      expect(
        await value(
          "SELECT count(*)::int FROM order_status_history WHERE order_id=$1",
          [O],
        ),
      ).toBe(2);
    }),
  );
  it(
    "keeps ordinary changes available under a closure denial and fences every final transition",
    run(async () => {
      await db.exec(
        "INSERT INTO order_statuses(id,company_id,name,position) VALUES('ff300000-0000-4000-8000-000000000001','" +
          A +
          "','Final',2)",
      );
      await activateHeader({
        "can_view_orders.3": "allow",
        "can_view_orders.4": "deny",
      });
      await changeHeaderStatus();
      const final = "ff300000-0000-4000-8000-000000000001";
      await rejected("SELECT public.authorization_order_status($1,$2,$3,0)", [
        A,
        O,
        final,
      ]);
      await rejected(
        "SELECT public.authorization_order_save($1,$2,0,$3::jsonb)",
        [A, O, JSON.stringify({ current_status_id: final })],
      );
      await db.exec("RESET ROLE");
      await q(
        "UPDATE staff_permissions SET can_edit_orders=true WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor();
      await rejected("SELECT public.change_order_status($1,$2,NULL)", [
        O,
        final,
      ]);
      await rejected("UPDATE orders SET current_status_id=$1 WHERE id=$2", [
        final,
        O,
      ]);
      expect(
        await value("SELECT current_status_id FROM orders WHERE id=$1", [O]),
      ).toBe("ff230000-0000-4000-8000-000000000002");
    }),
  );
  it(
    "does not turn a closure grant into ordinary workflow authority",
    run(async () => {
      await db.exec(
        "INSERT INTO order_statuses(id,company_id,name,position) VALUES('ff300000-0000-4000-8000-000000000001','" +
          A +
          "','Final',2)",
      );
      await activateHeader({
        "can_view_orders.3": "deny",
        "can_view_orders.4": "allow",
      });
      await rejected("SELECT public.authorization_order_status($1,$2,$3,0)", [
        A,
        O,
        "ff230000-0000-4000-8000-000000000002",
      ]);
      expect(
        await changeHeaderStatus("ff300000-0000-4000-8000-000000000001"),
      ).toMatchObject({ order_id: O });
    }),
  );
  it(
    "returns only the current status context for a verified editor",
    run(async () => {
      await activateHeader({ "can_view_orders.3": "allow" });
      expect(
        await value("SELECT public.authorization_order_status_context($1,$2)", [
          A,
          O,
        ]),
      ).toEqual({ company_id: A, order_id: O, version: 0, status_id: null });
    }),
  );
  it(
    "keeps history and actor attribution for a new edit grant without coarse editing",
    run(async () => {
      await activateHeader({ "can_view_orders.3": "allow" });
      expect(await changeHeaderStatus()).toMatchObject({
        company_id: A,
        order_id: O,
        status_id: "ff230000-0000-4000-8000-000000000002",
        version: 0,
      });
      await db.exec("RESET ROLE");
      expect(
        await value(
          "SELECT changed_by FROM order_status_history WHERE order_id=$1",
          [O],
        ),
      ).toBe(AUTH_STAFF);
      expect(
        await value("SELECT actor_id FROM order_events WHERE order_id=$1", [O]),
      ).toBe(AUTH_STAFF);
      expect(
        await value(
          "SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1",
          [AUTH_STAFF],
        ),
      ).toBe(false);
    }),
  );
  it(
    "preserves invalid cross-company status rejection and atomic rollback",
    run(async () => {
      await activateHeader({ "can_view_orders.3": "allow" });
      await db.exec("SAVEPOINT wrong_status");
      await expect(
        changeHeaderStatus("ff230000-0000-4000-8000-000000000003"),
      ).rejects.toMatchObject({ code: "23503" });
      await db.exec("ROLLBACK TO wrong_status;RELEASE wrong_status;RESET ROLE");
      expect(
        await value(
          "SELECT count(*)::int FROM order_status_history WHERE order_id=$1",
          [O],
        ),
      ).toBe(0);
    }),
  );
  it(
    "refuses stale transitions and an assignment-only grant",
    run(async () => {
      await activateHeader({ "can_view_orders.3": "allow" });
      await db.exec("SAVEPOINT stale_status");
      await expect(changeHeaderStatus(undefined, 999)).rejects.toMatchObject({
        code: "PT409",
      });
      await db.exec("ROLLBACK TO stale_status;RELEASE stale_status");
      await activateHeader({
        "can_view_orders.3": "deny",
        "can_view_orders.6": "allow",
      });
      await db.exec("SAVEPOINT assignment_status");
      await expect(changeHeaderStatus()).rejects.toMatchObject({
        code: "42501",
      });
      await db.exec("ROLLBACK TO assignment_status;RELEASE assignment_status");
    }),
  );
});
