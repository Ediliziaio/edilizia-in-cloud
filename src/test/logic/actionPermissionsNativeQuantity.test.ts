import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import dispatcher from "../fixtures/authorization-quantity-dispatch.json";
import readerDispatcher from "../fixtures/authorization-quantity-reader-dispatch.json";

/** Real native bodies/ACL and dispatcher frame; controlled identity/source
 * predicates. This is not the full native RLS/rollup replay. */
const C = "af250000-0000-4000-a000-000000000001",
  O = "af250000-0000-4000-a000-000000000002",
  F = "af250000-0000-4000-a000-000000000003",
  D = "af250000-0000-4000-a000-000000000004",
  U = "af250000-0000-4000-a000-000000000005";
const S = "af250000-0000-4000-a000-000000000006",
  CHILD_PHASE = "af250000-0000-4000-a000-000000000007";
const source =
  "supabase/migrations/20290704200000_avanzamento_del_giorno_anche_le_fasi.sql";
const migration =
  "supabase/migrations/20300131002500_action_permissions_native_quantity_command.sql";
function native(file: string, name: string) {
  const text = readFileSync(file, "utf8"),
    start = text.search(
      new RegExp(
        `create or replace function ${name.replaceAll(".", "\\.")}\\(`,
        "i",
      ),
    );
  if (start < 0) throw Error(`Missing native quantity function ${name}`);
  const tail = text.slice(start),
    delimiter = tail.match(/\bas\s+(\$\w*\$)/i);
  if (!delimiter || delimiter.index === undefined)
    throw Error("Missing native body delimiter");
  const end = tail.indexOf(delimiter[1], delimiter.index + delimiter[0].length);
  if (end < 0) throw Error("Unterminated native quantity body");
  return tail.slice(0, end + delimiter[1].length + 1);
}
type FixtureResult = { rows: Record<string, unknown>[] };
interface FixtureDatabase {
  exec(sql: string): Promise<unknown>;
  query(sql: string, args?: unknown[]): Promise<FixtureResult>;
  close(): Promise<void>;
}
interface NativeClient {
  connect(): Promise<void>;
  query(sql: string, args?: unknown[]): Promise<FixtureResult>;
  end(): Promise<void>;
}
type CommandOutcome = {
  value: FixtureResult | undefined;
  error: { code: string } | undefined;
};
const nativeRequested = process.env.EIC_AUTH_QUANTITY_PG === "1";
let db: FixtureDatabase;
let nativeControl: NativeClient | undefined;
let nativeCreated = false;
let nativeConstructor:
  | (new (config: Record<string, unknown>) => NativeClient)
  | undefined;
const nativeConfig = {
  host: "127.0.0.1",
  port: 6546,
  user: "postgres",
  password: "local-fixture-only",
  ssl: false,
  connectionTimeoutMillis: 3000,
};
async function newNativeClient() {
  if (!nativeConstructor)
    throw Error("Native quantity fixture is not initialized");
  const c = new nativeConstructor({
    ...nativeConfig,
    database: "authorization_quantity_fixture",
  });
  await c.connect();
  await c.query("SET statement_timeout='8s'");
  return c;
}
let originalBoundary: unknown;
let originalReaderBoundary: unknown;
const query = (sql: string, args: unknown[] = []) => db.query(sql, args);
const scalar = async <T = unknown>(
  sql: string,
  args: unknown[] = [],
): Promise<T> => Object.values((await query(sql, args)).rows[0])[0] as T;
const actor = () =>
  db.exec(
    `SET LOCAL request.jwt.claim.sub='${U}';SET LOCAL ROLE authenticated`,
  );
const save = (rows: unknown = [{ fase_id: F, percentuale: 25 }], order = O) =>
  scalar(
    "SELECT public.avanzamento_del_giorno_salva($1,'2026-12-04','campo',$2,$3::jsonb)",
    [order, D, JSON.stringify(rows)],
  );
const isolated = (fn: () => Promise<void>) => async () => {
  await db.exec("BEGIN");
  try {
    await fn();
  } finally {
    await db.exec("ROLLBACK;RESET ROLE");
  }
};
const denied = async (fn: () => Promise<unknown>, code = "42501") => {
  await db.exec("SAVEPOINT denied");
  await expect(fn()).rejects.toMatchObject({ code });
  await db.exec("ROLLBACK TO SAVEPOINT denied;RELEASE SAVEPOINT denied");
};
beforeAll(async () => {
  if (nativeRequested) {
    if (process.env.EIC_AUTH_LOCAL_TEST !== "1")
      throw Error("Native quantity tests require the isolated local cluster");
    const sdk = createRequire(import.meta.url)(
      resolve("scripts/fixtures/authorization-runtime/node_modules/pg"),
    ) as { Client: new (config: Record<string, unknown>) => NativeClient };
    nativeConstructor = sdk.Client;
    nativeControl = new sdk.Client({ ...nativeConfig, database: "postgres" });
    await nativeControl.connect();
    await nativeControl.query("CREATE DATABASE authorization_quantity_fixture");
    nativeCreated = true;
    const c = await newNativeClient();
    db = {
      exec: (sql) => c.query(sql),
      query: (sql, args) => c.query(sql, args),
      close: () => c.end(),
    };
  } else {
    const memory = new PGlite();
    db = {
      exec: (sql) => memory.exec(sql),
      query: (sql, args) => memory.query<Record<string, unknown>>(sql, args),
      close: () => memory.close(),
    };
  }
  await db.exec(`
  CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role BYPASSRLS;CREATE SCHEMA auth;CREATE SCHEMA private;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  CREATE TABLE public.quantity_test_rights(actor uuid PRIMARY KEY,company uuid,active boolean DEFAULT true,blocked boolean DEFAULT false,can_edit boolean DEFAULT true,read_only boolean DEFAULT false,source_view boolean DEFAULT true,source_edit boolean DEFAULT true,source_create boolean DEFAULT true,source_delete boolean DEFAULT true);
  INSERT INTO public.quantity_test_rights(actor,company) VALUES('${U}','${C}');
  CREATE TABLE public.orders(id uuid PRIMARY KEY,company_id uuid,deleted_at timestamptz);
  CREATE TABLE public.order_work_phases(id uuid PRIMARY KEY,company_id uuid,order_id uuid,name text DEFAULT 'Work',position integer DEFAULT 0,percentuale integer DEFAULT 0,status text DEFAULT 'in_corso',completata_il timestamptz,updated_at timestamptz DEFAULT now(),created_at timestamptz DEFAULT now());
  CREATE TABLE public.order_work_subphases(id uuid PRIMARY KEY,phase_id uuid,a_movimenti boolean,modo_avanzamento text,quantita_contratto numeric,unita_contratto text);
  CREATE TABLE public.order_work_phase_voci(id uuid,subphase_id uuid,unita text);
  CREATE TABLE public.rendiconti_giornalieri(id uuid,company_id uuid,order_id uuid,stato text);
  CREATE TABLE public.campo_rapportini(id uuid,company_id uuid,order_id uuid,stato text);
  CREATE TABLE public.avanzamento_movimenti(id uuid DEFAULT gen_random_uuid(),company_id uuid,order_id uuid,livello text,fase_id uuid,sottofase_id uuid,data date,modo text,quantita numeric,unita text,percentuale numeric,rettifica boolean,origine text,documento_id uuid,nota text,created_by uuid);
  CREATE UNIQUE INDEX quantity_test_once ON public.avanzamento_movimenti(origine,documento_id,coalesce(sottofase_id,fase_id)) WHERE documento_id IS NOT NULL;
  CREATE FUNCTION private.authorization_target_in_company(uuid,uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT EXISTS(SELECT 1 FROM public.quantity_test_rights WHERE actor=$2 AND company=$1 AND active AND NOT blocked)$$;
  CREATE FUNCTION public.utente_bloccato() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT coalesce((SELECT blocked FROM public.quantity_test_rights WHERE actor=auth.uid()),true)$$;
  CREATE FUNCTION public.utente_e_cliente_esterno() RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
  CREATE FUNCTION public.utente_sola_lettura(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT coalesce((SELECT read_only FROM public.quantity_test_rights WHERE actor=auth.uid() AND company=$1),true)$$;
  CREATE FUNCTION public.puo_modificare_commessa(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT EXISTS(SELECT 1 FROM public.quantity_test_rights r JOIN public.orders o ON o.company_id=r.company WHERE r.actor=auth.uid() AND r.active AND NOT r.blocked AND r.can_edit AND o.id=$1)$$;
  CREATE FUNCTION public.commercial_ancestor_access(uuid,jsonb,text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT coalesce((SELECT CASE $3 WHEN 'view' THEN source_view WHEN 'edit' THEN source_edit WHEN 'create' THEN source_create WHEN 'delete' THEN source_delete ELSE false END FROM public.quantity_test_rights WHERE actor=auth.uid() AND company=$1 AND active AND NOT blocked),false)$$;
  CREATE FUNCTION private.commercial_rpc_restricted(uuid,uuid[]) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT true$$;
  GRANT USAGE ON SCHEMA public,private,auth TO authenticated;
  GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
  GRANT DELETE ON public.avanzamento_movimenti TO authenticated;
  INSERT INTO public.orders VALUES('${O}','${C}',NULL);
  INSERT INTO public.order_work_phases(id,company_id,order_id) VALUES('${F}','${C}','${O}');
  INSERT INTO public.order_work_phases(id,company_id,order_id) VALUES('${CHILD_PHASE}','${C}','${O}');
  ALTER TABLE public.order_work_subphases ADD COLUMN percentuale integer DEFAULT 0,ADD COLUMN quantita_fatta numeric DEFAULT 0,ADD COLUMN fatta boolean DEFAULT false,ADD COLUMN fatta_il timestamptz,ADD COLUMN updated_at timestamptz DEFAULT now(),ADD COLUMN created_at timestamptz DEFAULT now(),ADD COLUMN name text DEFAULT 'Measured work',ADD COLUMN position integer DEFAULT 0;
  ALTER TABLE public.order_work_phase_voci ADD COLUMN quantita numeric,ADD COLUMN phase_id uuid;
  INSERT INTO public.order_work_subphases(id,phase_id) VALUES('${S}','${CHILD_PHASE}');
  INSERT INTO public.order_work_phase_voci(id,subphase_id,quantita,unita) VALUES('${D}','${S}',100,'m');
  `);
  const ledger = "supabase/migrations/20290630110000_avanzamento_movimenti.sql";
  await db.exec(
    native(source, "private.avanzamento_apri_fase") +
      native(ledger, "private.avanzamento_registra") +
      native(ledger, "private.avanzamento_movimento_imposta"),
  );
  await db.exec(
    native(
      "supabase/migrations/20290630220000_avanzamento_del_giorno.sql",
      "private.avanzamento_apri_sottofase",
    ) +
      native(
        "supabase/migrations/20281213150000_rapportino_revoca_sicura.sql",
        "public.sottofase_quantita_totale",
      ),
  );
  await db.exec(
    "REVOKE ALL ON FUNCTION private.avanzamento_apri_sottofase(uuid,text),public.sottofase_quantita_totale(uuid) FROM PUBLIC,anon,authenticated,service_role",
  );
  await db.exec(`CREATE TRIGGER quantity_native_identity BEFORE INSERT OR UPDATE ON public.avanzamento_movimenti FOR EACH ROW EXECUTE FUNCTION private.avanzamento_movimento_imposta();
    REVOKE ALL ON FUNCTION private.avanzamento_apri_fase(uuid),private.avanzamento_registra(uuid,uuid,date,text,numeric,numeric,text,uuid,text,boolean,text),private.avanzamento_movimento_imposta() FROM PUBLIC,anon,authenticated,service_role;`);
  const body = native(source, "public.avanzamento_del_giorno_salva");
  await db.exec(body);
  const oid = await scalar<number>(
    "SELECT 'public.avanzamento_del_giorno_salva(uuid,date,text,uuid,jsonb)'::regprocedure::oid",
  );
  await db.exec(
    body.replace(
      "function public.avanzamento_del_giorno_salva(",
      `function private.commercial_raw_rpc_${oid}(`,
    ),
  );
  await db.exec(
    body
      .replace(
        "function public.avanzamento_del_giorno_salva(",
        `function private.commercial_rls_rpc_${oid}(`,
      )
      .replace(/security\s+definer/i, "security invoker"),
  );
  const delimiter = body.match(/\bas\s+(\$\w*\$)/i)!;
  const begin = body.indexOf(delimiter[0]) + delimiter[0].length,
    end = body.indexOf(delimiter[1], begin);
  const frame = dispatcher.normalizedBody
    .replaceAll("commercial_guard_rpc_OID", `commercial_guard_rpc_${oid}`)
    .replaceAll("commercial_rls_rpc_OID", `commercial_rls_rpc_${oid}`);
  await db.exec(
    (body.slice(0, begin) + frame + body.slice(end)).replace(
      /security\s+definer/i,
      "security invoker",
    ),
  );
  await db.exec(`
    REVOKE ALL ON FUNCTION public.avanzamento_del_giorno_salva(uuid,date,text,uuid,jsonb),private.commercial_rls_rpc_${oid}(uuid,date,text,uuid,jsonb),private.commercial_raw_rpc_${oid}(uuid,date,text,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
    GRANT EXECUTE ON FUNCTION public.avanzamento_del_giorno_salva(uuid,date,text,uuid,jsonb),private.commercial_rls_rpc_${oid}(uuid,date,text,uuid,jsonb) TO authenticated;
  `);
  await db.exec("BEGIN");
  await actor();
  await expect(save()).rejects.toMatchObject({
    code: "42501",
    message: "permission denied for function avanzamento_apri_fase",
  });
  await db.exec("ROLLBACK;RESET ROLE");
  originalBoundary = await scalar(
    "SELECT jsonb_build_object('entry_hash',md5(e.prosrc),'entry_acl',e.proacl,'entry_definer',e.prosecdef,'raw_hash',md5(r.prosrc),'raw_acl',r.proacl,'raw_definer',r.prosecdef) FROM pg_proc e JOIN pg_proc r ON r.pronamespace='private'::regnamespace AND r.proname='commercial_raw_rpc_'||e.oid WHERE e.oid='public.avanzamento_del_giorno_salva(uuid,date,text,uuid,jsonb)'::regprocedure",
  );
  await db.exec(readFileSync(migration, "utf8"));
  // Native office reader, kept invoker. Only its inaccessible scalar helper is
  // adapted; source/identity/field predicates here are controlled fixtures.
  await db.exec(`
    ALTER TABLE quantity_test_rights ADD COLUMN can_view boolean DEFAULT true,ADD COLUMN office_class boolean DEFAULT true,ADD COLUMN overlay_denied boolean DEFAULT false;
    CREATE TABLE public.employees(id uuid,user_id uuid);CREATE TABLE public.order_employees(order_id uuid,employee_id uuid);
    CREATE FUNCTION public.user_assigned_to_order(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
    CREATE FUNCTION public.has_permission_for_company(uuid,text,uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT coalesce((SELECT CASE $2 WHEN 'can_view_orders' THEN can_view WHEN 'can_edit_orders' THEN can_edit ELSE false END FROM public.quantity_test_rights WHERE actor=$1 AND company=$3 AND active AND NOT blocked),false)$$;
    CREATE FUNCTION public.puo_vedere_commessa(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT EXISTS(SELECT 1 FROM public.orders o JOIN public.quantity_test_rights r ON r.company=o.company_id WHERE o.id=$1 AND r.actor=auth.uid() AND r.active AND NOT r.blocked AND r.can_view)$$;
    CREATE FUNCTION private.authorization_field_office_reader(uuid,uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT coalesce((SELECT office_class AND can_view FROM public.quantity_test_rights WHERE actor=$2 AND company=$1 AND active AND NOT blocked),false)$$;
    CREATE FUNCTION public.authorization_field_table_context() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT coalesce((SELECT CASE WHEN overlay_denied THEN jsonb_build_object(company::text,jsonb_build_object('parent_active',true,'parent_allowed',false,'child_active',true,'child_allowed',false,'phases','{}'::jsonb)) ELSE '{}'::jsonb END FROM public.quantity_test_rights WHERE actor=auth.uid()),'{}'::jsonb)$$;
    GRANT SELECT ON public.employees,public.order_employees TO authenticated;
  `);
  await db.exec(
    native(
      "supabase/migrations/20300131001500_action_permissions_field_raw_reads.sql",
      "public.authorization_field_table_overlay",
    ),
  );
  await db.exec(
    native(
      "supabase/migrations/20290704200100_avanzamento_a_corpo_a_percentuale.sql",
      "public.avanzamento_a_corpo",
    ),
  );
  const nativeReader = native(
    "supabase/migrations/20290704200200_avanzamento_dichiarato_altrove_nello_stesso_giorno.sql",
    "public.rendiconto_lavorazioni_del_giorno",
  );
  await db.exec(nativeReader);
  const readerOid = await scalar<number>(
    "SELECT 'public.rendiconto_lavorazioni_del_giorno(uuid,text,uuid,date)'::regprocedure::oid",
  );
  await db.exec(
    nativeReader.replace(
      "function public.rendiconto_lavorazioni_del_giorno(",
      `function private.commercial_raw_rpc_${readerOid}(`,
    ),
  );
  await db.exec(
    nativeReader
      .replace(
        "function public.rendiconto_lavorazioni_del_giorno(",
        `function private.commercial_rls_rpc_${readerOid}(`,
      )
      .replace(/security\s+definer/i, "security invoker"),
  );
  const readDelimiter = nativeReader.match(/\bas\s+(\$\w*\$)/i)!;
  const readBegin =
      nativeReader.indexOf(readDelimiter[0]) + readDelimiter[0].length,
    readEnd = nativeReader.indexOf(readDelimiter[1], readBegin);
  const readFrame = readerDispatcher.normalizedBody
    .replaceAll("commercial_guard_rpc_OID", `commercial_guard_rpc_${readerOid}`)
    .replaceAll("commercial_rls_rpc_OID", `commercial_rls_rpc_${readerOid}`);
  await db.exec(
    (
      nativeReader.slice(0, readBegin) +
      readFrame +
      nativeReader.slice(readEnd)
    ).replace(/security\s+definer/i, "security invoker"),
  );
  await db.exec(`REVOKE ALL ON FUNCTION private.commercial_raw_rpc_${readerOid}(uuid,text,uuid,date) FROM PUBLIC,anon,authenticated,service_role;
    REVOKE ALL ON FUNCTION public.rendiconto_lavorazioni_del_giorno(uuid,text,uuid,date),private.commercial_rls_rpc_${readerOid}(uuid,text,uuid,date) FROM PUBLIC,anon,service_role;
    GRANT EXECUTE ON FUNCTION public.rendiconto_lavorazioni_del_giorno(uuid,text,uuid,date),private.commercial_rls_rpc_${readerOid}(uuid,text,uuid,date) TO authenticated;`);
  originalReaderBoundary = await scalar(
    "SELECT jsonb_build_object('entry_hash',md5(e.prosrc),'entry_acl',e.proacl,'entry_definer',e.prosecdef,'raw_hash',md5(r.prosrc),'raw_acl',r.proacl,'raw_definer',r.prosecdef) FROM pg_proc e JOIN pg_proc r ON r.pronamespace='private'::regnamespace AND r.proname='commercial_raw_rpc_'||e.oid WHERE e.oid='public.rendiconto_lavorazioni_del_giorno(uuid,text,uuid,date)'::regprocedure",
  );
  await db.exec("BEGIN");
  await actor();
  await expect(
    query(
      "SELECT * FROM public.rendiconto_lavorazioni_del_giorno($1,'rendiconto',NULL,'2026-12-04')",
      [O],
    ),
  ).rejects.toMatchObject({
    code: "42501",
    message: "permission denied for function sottofase_quantita_totale",
  });
  await db.exec("ROLLBACK;RESET ROLE");
  await db.exec(
    readFileSync(
      "supabase/migrations/20300131002600_action_permissions_native_quantity_total.sql",
      "utf8",
    ),
  );
  await db.exec(`ALTER TABLE public.quantity_test_rights ADD COLUMN can_view_costs boolean DEFAULT true;
    ALTER TABLE public.order_work_phase_voci ENABLE ROW LEVEL SECURITY;
    CREATE POLICY native_voci_costs ON public.order_work_phase_voci FOR SELECT TO authenticated
      USING((SELECT r.can_view_costs FROM public.quantity_test_rights r WHERE r.actor=auth.uid()));`);
  await db.exec(
    "BEGIN;UPDATE public.quantity_test_rights SET can_view_costs=false",
  );
  await actor();
  expect(
    (
      await query(
        "SELECT * FROM public.rendiconto_lavorazioni_del_giorno($1,'rendiconto',NULL,'2026-12-04')",
        [O],
      )
    ).rows.find((r) => r.sottofase_id === S),
  ).toMatchObject({
    quantita_contratto: "100",
    unita: null,
    voce_computo_id: null,
  });
  await db.exec("ROLLBACK;RESET ROLE");
  await db.exec(
    readFileSync(
      "supabase/migrations/20300131002800_action_permissions_native_quantity_basis.sql",
      "utf8",
    ),
  );
}, 30_000);
afterAll(async () => {
  try {
    await db?.close();
  } finally {
    if (nativeControl) {
      try {
        if (nativeCreated)
          await nativeControl.query(
            "DROP DATABASE authorization_quantity_fixture WITH (FORCE)",
          );
      } finally {
        await nativeControl.end();
      }
    }
  }
});

if (nativeRequested)
  describe("native concurrent quantity commands", () => {
    const concurrent = async (
      fn: (
        one: NativeClient,
        two: NativeClient,
        wait: () => Promise<void>,
      ) => Promise<void>,
    ) => {
      const one = await newNativeClient(),
        two = await newNativeClient();
      const pid = (await two.query("SELECT pg_backend_pid() AS pid")).rows[0]
        .pid;
      const wait = async () => {
        for (let n = 0; n < 100; n++) {
          if (
            (
              await query(
                "SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1",
                [pid],
              )
            ).rows[0]?.wait_event_type === "Lock"
          )
            return;
          await new Promise((r) => setTimeout(r, 20));
        }
        throw Error("Quantity command did not reach its expected lock");
      };
      try {
        await fn(one, two, wait);
      } finally {
        await one.query("ROLLBACK");
        await two.query("ROLLBACK");
        await one.end();
        await two.end();
        await query("DELETE FROM avanzamento_movimenti WHERE documento_id=$1", [
          D,
        ]);
        await query("DELETE FROM rendiconti_giornalieri WHERE id=$1", [D]);
        await query("UPDATE order_work_subphases SET phase_id=$1 WHERE id=$2", [
          CHILD_PHASE,
          S,
        ]);
        await query(
          "UPDATE quantity_test_rights SET active=true,blocked=false,can_edit=true,can_view=true,read_only=false,source_view=true,source_edit=true,source_create=true,source_delete=true,office_class=true,overlay_denied=false",
        );
      }
    };
    const begin = async (c: NativeClient) => {
      await c.query("BEGIN");
      await c.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [U]);
      await c.query("SET LOCAL ROLE authenticated");
    };
    const command = (c: NativeClient, payload: unknown, origin = "campo") =>
      c
        .query(
          "SELECT public.avanzamento_del_giorno_salva($1,'2026-12-04',$2,$3,$4::jsonb) AS result",
          [O, origin, D, JSON.stringify(payload)],
        )
        .then(
          (value): CommandOutcome => ({ value, error: undefined }),
          (error): CommandOutcome => ({
            value: undefined,
            error: error as { code: string },
          }),
        );
    it("serializes repeated declarations without duplicate movements", async () => {
      await concurrent(async (one, two, wait) => {
        await begin(one);
        expect(
          (await command(one, [{ fase_id: F, percentuale: 25 }])).error,
        ).toBeUndefined();
        await begin(two);
        const pending = command(two, [{ fase_id: F, percentuale: 50 }]);
        await wait();
        await one.query("COMMIT");
        expect((await pending).error).toBeUndefined();
        await two.query("COMMIT");
        expect(
          (
            await query(
              "SELECT percentuale,created_by FROM avanzamento_movimenti WHERE documento_id=$1",
              [D],
            )
          ).rows,
        ).toEqual([{ percentuale: "50", created_by: U }]);
      });
    });
    it("rechecks mutable native authority after a row-lock wait", async () => {
      await concurrent(async (one, two, wait) => {
        await one.query("BEGIN");
        await one.query(
          "SELECT 1 FROM order_work_phases WHERE id=$1 FOR UPDATE",
          [F],
        );
        await begin(two);
        const pending = command(two, [{ fase_id: F, percentuale: 25 }]);
        await wait();
        await query("UPDATE quantity_test_rights SET can_edit=false");
        await one.query("COMMIT");
        expect((await pending).error?.code).toBe("42501");
        await two.query("ROLLBACK");
        expect(
          await scalar(
            "SELECT count(*)::int FROM avanzamento_movimenti WHERE documento_id=$1",
            [D],
          ),
        ).toBe(0);
      });
    });
    it("rejects a child whose parent changes while waiting", async () => {
      await concurrent(async (one, two, wait) => {
        await one.query("BEGIN");
        await one.query(
          "SELECT 1 FROM order_work_subphases WHERE id=$1 FOR UPDATE",
          [S],
        );
        await begin(two);
        const pending = command(two, [{ sottofase_id: S, quantita: 10 }]);
        await wait();
        await one.query(
          "UPDATE order_work_subphases SET phase_id=$1 WHERE id=$2",
          [F, S],
        );
        await one.query("COMMIT");
        expect((await pending).error?.code).toBe("PT409");
        await two.query("ROLLBACK");
        expect(
          await scalar(
            "SELECT count(*)::int FROM avanzamento_movimenti WHERE documento_id=$1",
            [D],
          ),
        ).toBe(0);
      });
    });
    it("does not write through a document confirmed before its lock is acquired", async () => {
      await query(
        "INSERT INTO rendiconti_giornalieri(id,company_id,order_id,stato) VALUES($1,$2,$3,'bozza')",
        [D, C, O],
      );
      await concurrent(async (one, two, wait) => {
        await one.query("BEGIN");
        await one.query(
          "UPDATE rendiconti_giornalieri SET stato='confermato' WHERE id=$1",
          [D],
        );
        await begin(two);
        const pending = command(
          two,
          [{ fase_id: F, percentuale: 25 }],
          "rendiconto",
        );
        await wait();
        await one.query("COMMIT");
        expect((await pending).error?.code).toBe("42501");
        await two.query("ROLLBACK");
        expect(
          await scalar(
            "SELECT count(*)::int FROM avanzamento_movimenti WHERE documento_id=$1",
            [D],
          ),
        ).toBe(0);
      });
    });
  });
describe("bounded native quantity compatibility writer", () => {
  const grid = () =>
    query(
      "SELECT * FROM public.rendiconto_lavorazioni_del_giorno($1,'rendiconto',NULL,'2026-12-04')",
      [O],
    );
  it(
    "repairs the actual grid read before the first contract freeze",
    isolated(async () => {
      await actor();
      const rows = (await grid()).rows;
      expect(rows).toHaveLength(2);
      expect(rows.find((r) => r.sottofase_id === S)).toMatchObject({
        quantita_contratto: "100",
        unita: "m",
        modo: "quantita",
      });
      expect(Object.keys(rows[0])).not.toContain("importo");
    }),
  );
  it(
    "keeps the existing read-only office grid available",
    isolated(async () => {
      await query(
        "UPDATE quantity_test_rights SET read_only=true,can_edit=false",
      );
      await actor();
      expect((await grid()).rows).toHaveLength(2);
      await denied(() => save());
    }),
  );
  it(
    "keeps units and technical references when native cost rows are hidden",
    isolated(async () => {
      await query("UPDATE quantity_test_rights SET can_view_costs=false");
      await actor();
      expect(
        await scalar("SELECT count(*)::int FROM order_work_phase_voci"),
      ).toBe(0);
      const row = (await grid()).rows.find((r) => r.sottofase_id === S);
      expect(row).toMatchObject({
        quantita_contratto: "100",
        unita: "m",
        voce_computo_id: D,
        modo: "quantita",
      });
      expect(Object.keys(row!)).toHaveLength(18);
    }),
  );
  it(
    "retains the technical count for a flat phase without revealing its cost rows",
    isolated(async () => {
      await query(
        "INSERT INTO order_work_phase_voci(id,phase_id,quantita,unita) VALUES($1,$2,10,'m')",
        [U, F],
      );
      await query("UPDATE quantity_test_rights SET can_view_costs=false");
      await actor();
      expect((await grid()).rows.find((r) => r.fase_id === F)).toMatchObject({
        voci_disponibili: 1,
      });
      expect(
        await scalar("SELECT count(*)::int FROM order_work_phase_voci"),
      ).toBe(0);
    }),
  );
  it(
    "binds every technical child to its actual phase",
    isolated(async () => {
      await actor();
      await denied(() =>
        query(
          "SELECT * FROM private.authorization_native_quantity_basis($1,$2)",
          [F, S],
        ),
      );
      await denied(() =>
        query(
          "SELECT * FROM private.authorization_native_quantity_basis($1,NULL)",
          [D],
        ),
      );
    }),
  );
  it(
    "the new total is not an unassigned-field or membership-only grant",
    isolated(async () => {
      await query("UPDATE quantity_test_rights SET can_view=false");
      await actor();
      await denied(() =>
        scalar("SELECT private.authorization_native_quantity_total($1)", [S]),
      );
      await denied(() =>
        query(
          "SELECT * FROM private.authorization_native_quantity_basis($1,$2)",
          [CHILD_PHASE, S],
        ),
      );
    }),
  );
  it(
    "keeps private source reads closed through the scalar too",
    isolated(async () => {
      await query("UPDATE quantity_test_rights SET source_view=false");
      await actor();
      await denied(() =>
        scalar("SELECT private.authorization_native_quantity_total($1)", [S]),
      );
      await denied(() =>
        query(
          "SELECT * FROM private.authorization_native_quantity_basis($1,$2)",
          [CHILD_PHASE, S],
        ),
      );
    }),
  );
  it(
    "does not bypass a field intersection without a native office alternative",
    isolated(async () => {
      await query(
        "UPDATE quantity_test_rights SET office_class=false,overlay_denied=true",
      );
      await actor();
      await denied(() =>
        scalar("SELECT private.authorization_native_quantity_total($1)", [S]),
      );
      await denied(() =>
        query(
          "SELECT * FROM private.authorization_native_quantity_basis($1,$2)",
          [CHILD_PHASE, S],
        ),
      );
    }),
  );
  it(
    "preserves the independent native office read alternative",
    isolated(async () => {
      await query(
        "UPDATE quantity_test_rights SET office_class=true,overlay_denied=true",
      );
      await actor();
      expect(
        await scalar("SELECT private.authorization_native_quantity_total($1)", [
          S,
        ]),
      ).toBe("100");
    }),
  );
  it("keeps the original scalar closed and the reader dispatch/raw intact", async () => {
    expect(
      await scalar(
        "SELECT jsonb_build_object('entry_hash',md5(e.prosrc),'entry_acl',e.proacl,'entry_definer',e.prosecdef,'raw_hash',md5(r.prosrc),'raw_acl',r.proacl,'raw_definer',r.prosecdef) FROM pg_proc e JOIN pg_proc r ON r.pronamespace='private'::regnamespace AND r.proname='commercial_raw_rpc_'||e.oid WHERE e.oid='public.rendiconto_lavorazioni_del_giorno(uuid,text,uuid,date)'::regprocedure",
      ),
    ).toEqual(originalReaderBoundary);
    for (const role of ["anon", "authenticated", "service_role"])
      expect(
        await scalar(
          "SELECT has_function_privilege($1,'public.sottofase_quantita_totale(uuid)','EXECUTE')",
          [role],
        ),
      ).toBe(false);
    for (const role of ["anon", "service_role"])
      expect(
        await scalar(
          "SELECT has_function_privilege($1,'private.authorization_native_quantity_total(uuid)','EXECUTE')",
          [role],
        ),
      ).toBe(false);
  });
  const savedDocument = () =>
    scalar(
      "SELECT public.avanzamento_del_giorno_salva($1,'2026-12-04','rendiconto',$2,$3::jsonb)",
      [O, D, JSON.stringify([{ fase_id: F, percentuale: 25 }])],
    );
  it(
    "preserves the current UI path through a real saved draft",
    isolated(async () => {
      await query(
        "INSERT INTO rendiconti_giornalieri(id,company_id,order_id,stato) VALUES($1,$2,$3,'bozza')",
        [D, C, O],
      );
      await actor();
      expect(await savedDocument()).toMatchObject({ scritti: 1 });
    }),
  );
  it(
    "cannot change origin to bypass a confirmed document",
    isolated(async () => {
      await query(
        "INSERT INTO rendiconti_giornalieri(id,company_id,order_id,stato) VALUES($1,$2,$3,'confermato')",
        [D, C, O],
      );
      await actor();
      await denied(() => save());
      expect(
        await scalar("SELECT count(*)::int FROM avanzamento_movimenti"),
      ).toBe(0);
    }),
  );
  it(
    "binds saved documents to their actual order and company",
    isolated(async () => {
      await query(
        "INSERT INTO rendiconti_giornalieri(id,company_id,order_id,stato) VALUES($1,$2,$3,'bozza')",
        [D, U, O],
      );
      await actor();
      await denied(() => savedDocument());
    }),
  );
  it(
    "requires the saved document used by the real editor",
    isolated(async () => {
      await actor();
      await denied(() => savedDocument());
    }),
  );
  it(
    "declares progress on a sent or approved field report, as the app does today",
    isolated(async () => {
      await query(
        "INSERT INTO campo_rapportini(id,company_id,order_id,stato) VALUES($1,$2,$3,'approvato')",
        [D, C, O],
      );
      await actor();
      const declare = (documento: string) =>
        scalar(
          "SELECT public.avanzamento_del_giorno_salva($1,'2026-12-04','rapportino',$2,$3::jsonb)",
          [O, documento, JSON.stringify([{ fase_id: F, percentuale: 25 }])],
        );
      expect(await declare(D)).toMatchObject({ scritti: 1, fermi: 0 });
      // Un documento che non esiste, o dichiarato con un'altra origine, resta vietato.
      await denied(() => declare(F));
      await denied(() => save());
    }),
  );
  it(
    "keeps native child quantities, contract freezing and movement identity",
    isolated(async () => {
      await actor();
      expect(await save([{ sottofase_id: S, quantita: 12.5 }])).toMatchObject({
        scritti: 1,
        aperte: 1,
      });
      expect(
        (
          await query(
            "SELECT company_id,order_id,fase_id,sottofase_id,created_by,quantita,percentuale,modo FROM avanzamento_movimenti",
          )
        ).rows,
      ).toEqual([
        {
          company_id: C,
          order_id: O,
          fase_id: CHILD_PHASE,
          sottofase_id: S,
          created_by: U,
          quantita: "12.5",
          percentuale: null,
          modo: "quantita",
        },
      ]);
      expect(
        (
          await query(
            "SELECT a_movimenti,modo_avanzamento,quantita_contratto,unita_contratto FROM order_work_subphases WHERE id=$1",
            [S],
          )
        ).rows[0],
      ).toEqual({
        a_movimenti: true,
        modo_avanzamento: "quantita",
        quantita_contratto: "100",
        unita_contratto: "m",
      });
    }),
  );
  it(
    "retains the native frozen measurement mode on a later save",
    isolated(async () => {
      await actor();
      await save([{ sottofase_id: S, percentuale: 25 }]);
      expect(await save([{ sottofase_id: S, quantita: 12.5 }])).toMatchObject({
        scritti: 0,
        fermi: 1,
      });
      expect(
        await scalar(
          "SELECT percentuale FROM avanzamento_movimenti WHERE sottofase_id=$1",
          [S],
        ),
      ).toBe("25");
    }),
  );
  it(
    "keeps confirmed report documents closed without partial movements",
    isolated(async () => {
      await query(
        "INSERT INTO rendiconti_giornalieri(id,company_id,order_id,stato) VALUES($1,$2,$3,'confermato')",
        [D, C, O],
      );
      await actor();
      await denied(() =>
        scalar(
          "SELECT public.avanzamento_del_giorno_salva($1,'2026-12-04','rendiconto',$2,$3::jsonb)",
          [O, D, JSON.stringify([{ fase_id: F, percentuale: 25 }])],
        ),
      );
      expect(
        await scalar("SELECT count(*)::int FROM avanzamento_movimenti"),
      ).toBe(0);
    }),
  );
  it("keeps public dispatch and guarded original body/mode/ACL byte-identical", async () => {
    expect(
      await scalar(
        "SELECT jsonb_build_object('entry_hash',md5(e.prosrc),'entry_acl',e.proacl,'entry_definer',e.prosecdef,'raw_hash',md5(r.prosrc),'raw_acl',r.proacl,'raw_definer',r.prosecdef) FROM pg_proc e JOIN pg_proc r ON r.pronamespace='private'::regnamespace AND r.proname='commercial_raw_rpc_'||e.oid WHERE e.oid='public.avanzamento_del_giorno_salva(uuid,date,text,uuid,jsonb)'::regprocedure",
      ),
    ).toEqual(originalBoundary);
  });
  it(
    "repairs the same real positive declaration without opening private helpers",
    isolated(async () => {
      await actor();
      expect(await save()).toMatchObject({ scritti: 1, aperte: 1 });
      await db.exec("RESET ROLE");
      expect(
        (
          await query(
            "SELECT company_id,order_id,created_by,percentuale FROM avanzamento_movimenti",
          )
        ).rows,
      ).toEqual([
        { company_id: C, order_id: O, created_by: U, percentuale: "25" },
      ]);
    }),
  );
  it(
    "preserves replacement and zero-removal semantics",
    isolated(async () => {
      await actor();
      await save();
      expect(await save([{ fase_id: F, percentuale: 50 }])).toMatchObject({
        scritti: 1,
      });
      expect(
        await scalar("SELECT count(*)::int FROM avanzamento_movimenti"),
      ).toBe(1);
      expect(
        await scalar("SELECT percentuale FROM avanzamento_movimenti"),
      ).toBe("50");
      expect(await save([{ fase_id: F, percentuale: 0 }])).toMatchObject({
        togliti: 1,
      });
      expect(
        await scalar("SELECT count(*)::int FROM avanzamento_movimenti"),
      ).toBe(0);
    }),
  );
  for (const flag of ["blocked", "read_only"] as const)
    it(
      `keeps the existing ${flag} denial`,
      isolated(async () => {
        await query(`UPDATE quantity_test_rights SET ${flag}=true`);
        await actor();
        await denied(() => save());
      }),
    );
  it(
    "does not grant native order editing from company membership alone",
    isolated(async () => {
      await query("UPDATE quantity_test_rights SET can_edit=false");
      await actor();
      await denied(() => save());
    }),
  );
  it(
    "does not open a private commercial source",
    isolated(async () => {
      await query("UPDATE quantity_test_rights SET source_view=false");
      await actor();
      await denied(() => save());
    }),
  );
  it(
    "requires source mutation authority too",
    isolated(async () => {
      await query("UPDATE quantity_test_rights SET source_edit=false");
      await actor();
      await denied(() => save());
    }),
  );
  it(
    "requires create permission on the derived movement",
    isolated(async () => {
      await query("UPDATE quantity_test_rights SET source_create=false");
      await actor();
      await denied(() => save());
    }),
  );
  it(
    "cannot replace/delete a movement whose source deletion is denied",
    isolated(async () => {
      await actor();
      await save();
      await db.exec("RESET ROLE");
      await query("UPDATE quantity_test_rights SET source_delete=false");
      await actor();
      await denied(() => save([{ fase_id: F, percentuale: 0 }]));
      expect(
        await scalar("SELECT percentuale FROM avanzamento_movimenti"),
      ).toBe("25");
    }),
  );
  it(
    "keeps native validation and rolls back an earlier row on a later error",
    isolated(async () => {
      await actor();
      await denied(
        () =>
          save([
            { fase_id: F, percentuale: 25 },
            { fase_id: F, percentuale: 101 },
          ]),
        "23514",
      );
      expect(
        await scalar("SELECT count(*)::int FROM avanzamento_movimenti"),
      ).toBe(0);
    }),
  );
  it(
    "does not mutate an unrelated phase supplied in a valid order payload",
    isolated(async () => {
      await actor();
      expect(await save([{ fase_id: D, percentuale: 50 }])).toMatchObject({
        scritti: 0,
        fermi: 1,
      });
      expect(
        await scalar("SELECT count(*)::int FROM avanzamento_movimenti"),
      ).toBe(0);
    }),
  );
  it(
    "rechecks active membership and does not disclose an absent/foreign order",
    isolated(async () => {
      await query("UPDATE quantity_test_rights SET active=false");
      await actor();
      await denied(() => save());
      await denied(() => save([], D));
    }),
  );
  it("retains owner-only native body/helpers and excludes anonymous/service entry", async () => {
    for (const role of ["anon", "authenticated", "service_role"])
      for (const fn of [
        "private.authorization_native_quantity_body(uuid,date,text,uuid,jsonb)",
        "private.avanzamento_apri_fase(uuid)",
        "private.avanzamento_apri_sottofase(uuid,text)",
        "public.sottofase_quantita_totale(uuid)",
        "private.avanzamento_registra(uuid,uuid,date,text,numeric,numeric,text,uuid,text,boolean,text)",
      ])
        expect(
          await scalar("SELECT has_function_privilege($1,$2,'EXECUTE')", [
            role,
            fn,
          ]),
        ).toBe(false);
    for (const role of ["anon", "service_role"])
      for (const fn of [
        "private.authorization_native_quantity_write(uuid,date,text,uuid,jsonb)",
        "private.authorization_native_quantity_basis(uuid,uuid)",
      ])
        expect(
          await scalar("SELECT has_function_privilege($1,$2,'EXECUTE')", [
            role,
            fn,
          ]),
        ).toBe(false);
  });
});
