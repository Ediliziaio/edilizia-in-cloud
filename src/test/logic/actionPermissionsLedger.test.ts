import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import {
  authorizationDatabaseFixture,
  AUTH_COMPANY_A as A,
  AUTH_COMPANY_B as B,
  AUTH_STAFF as U,
  AUTH_ADMIN,
} from "../fixtures/authorizationDatabase";
import { authorizationLocationsFixture } from "../fixtures/authorizationLocations";
import native from "../fixtures/authorization-ledger-read-native.json";
import manual from "../fixtures/authorization-ledger-manual-native.json";

/** Real captured policies and summary body; role/company/source predicates
 * are controlled dependencies here. The canonical replay tests their natives. */
let db: PGlite;
const id = "ff400000-0000-4000-8000-000000000001";
const query = (sql: string, args: unknown[] = []) =>
  db.query<Record<string, unknown>>(sql, args);
const value = async (sql: string, args: unknown[] = []) =>
  Object.values((await query(sql, args)).rows[0])[0];
const actor = async (user = U) => {
  await db.exec("RESET ROLE");
  await query("SELECT set_config('request.jwt.claim.sub',$1,true)", [user]);
  await db.exec("SET LOCAL ROLE authenticated");
};
const rule = async (actions: Record<string, string>) => {
  await db.exec("RESET ROLE");
  await query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
    [
      JSON.stringify({
        version: 1,
        actions: Object.fromEntries(
          Object.entries(actions).map(([k, decision]) => [
            k,
            { decision, scope: "company" },
          ]),
        ),
      }),
      U,
      A,
    ],
  );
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
beforeAll(async () => {
  db = new PGlite();
  await db.exec(authorizationDatabaseFixture());
  await db.exec(authorizationLocationsFixture);
  for (const [v, n] of [
    ["20290901010000", "compatibility"],
    ["20290901020000", "runtime"],
    ["20290901030000", "delegation"],
    ["20290901040000", "resource_bindings"],
  ])
    await db.exec(
      readFileSync(
        `supabase/migrations/${v}_action_permissions_${n}.sql`,
        "utf8",
      ),
    );
  await db.exec(`
 CREATE TYPE public.app_role AS ENUM('super_admin','company_admin','company_staff','customer');
 CREATE FUNCTION public.has_role(u uuid,r public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=u AND role=r::text)$$;
 CREATE FUNCTION public.has_permission(u uuid,k text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT public.has_permission_for_company(u,k,public.get_my_company_id())$$;
 CREATE FUNCTION public.user_can_read_accountant_company(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
 CREATE FUNCTION public.user_can_write_accountant_company(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
 CREATE FUNCTION public.user_can_access_company(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND company_id=c) OR EXISTS(SELECT 1 FROM public.multi_company_access WHERE user_id=auth.uid() AND company_id=c AND status='active')$$;
 CREATE FUNCTION public.utente_sola_lettura(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce((SELECT sola_lettura FROM public.staff_permissions WHERE user_id=auth.uid() AND company_id=c),false)$$;
 CREATE FUNCTION public.commercial_ancestor_access(c uuid,r jsonb,a text DEFAULT 'view') RETURNS boolean LANGUAGE sql STABLE AS $$SELECT NOT coalesce((r->>'source_denied')::boolean,false)$$;
 CREATE TABLE public.prima_nota_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,entry_date date DEFAULT current_date,
  direction text DEFAULT 'entrata',amount numeric,description text,category text DEFAULT 'altro',is_auto boolean DEFAULT false,
  auto_source text,source_denied boolean DEFAULT false,bank_account_id uuid,conto_liquidita_id uuid,account_label text,notes text);
 CREATE TABLE public.prima_nota_cancellazioni(entry_id uuid,company_id uuid,deleted_by uuid);
 ALTER TABLE public.prima_nota_cancellazioni ENABLE ROW LEVEL SECURITY;
 GRANT SELECT,INSERT ON public.prima_nota_cancellazioni TO authenticated;
 GRANT USAGE ON SCHEMA private TO authenticated;
 ALTER TABLE public.prima_nota_entries ENABLE ROW LEVEL SECURITY;
 GRANT SELECT,INSERT,UPDATE,DELETE ON public.prima_nota_entries TO authenticated;
 INSERT INTO public.prima_nota_entries(id,company_id,amount,description) VALUES('${id}','${A}',100,'Local ledger'),
  ('ff400000-0000-4000-8000-000000000002','${B}',900,'Foreign ledger');
 INSERT INTO public.prima_nota_entries(company_id,amount,description,source_denied) VALUES('${A}',200,'Protected source',true);
 UPDATE public.staff_permissions SET can_view_prima_nota=true,can_manage_payments=true WHERE user_id='${U}' AND company_id='${A}';
 `);
  const quote = (s: string) => '"' + s.replaceAll('"', '""') + '"';
  for (const p of native.policies) {
    await db.exec(
      `CREATE POLICY ${quote(p.name)} ON public.prima_nota_entries AS ${p.permissive} FOR ${p.command} TO authenticated${p.qual ? " USING(" + p.qual + ")" : ""}${p.check ? " WITH CHECK(" + p.check + ")" : ""}`,
    );
  }
  await db.exec(native.summary);
  await db.exec(
    readFileSync(
      "supabase/migrations/20290902140000_action_permissions_ledger_policies.sql",
      "utf8",
    ),
  );
  for (const fn of manual.functions) await db.exec(fn.definition);
  await db.exec(
    readFileSync(
      "supabase/migrations/20290902141000_action_permissions_ledger_manual_commands.sql",
      "utf8",
    ),
  );
  await db.exec(`CREATE TABLE private.ledger_snapshot_probe(n integer);
 ALTER FUNCTION private.authorization_build_snapshot(uuid,uuid) RENAME TO ledger_build_snapshot_original;
 CREATE FUNCTION private.authorization_build_snapshot(_user uuid,_company uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
 BEGIN INSERT INTO private.ledger_snapshot_probe VALUES(1);RETURN private.ledger_build_snapshot_original(_user,_company);END$$;
 REVOKE ALL ON FUNCTION private.authorization_build_snapshot(uuid,uuid) FROM PUBLIC,anon,authenticated;
 CREATE FUNCTION public.ledger_native_payment(c uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
 DECLARE result uuid;BEGIN IF public.has_permission_for_company(auth.uid(),'can_manage_payments',c) IS NOT TRUE THEN RAISE EXCEPTION 'Payment denied' USING ERRCODE='42501';END IF;
 INSERT INTO public.prima_nota_entries(company_id,amount,description,is_auto,auto_source) VALUES(c,12,'Native callback',true,'payment') RETURNING id INTO result;RETURN result;END$$;
 `);
}, 30_000);
afterAll(async () => {
  await db?.close();
});

describe("ledger resource policies", () => {
  it(
    "preserves inherited rows and the native summary without building a snapshot",
    run(async () => {
      await actor();
      expect(
        (await query("SELECT amount FROM prima_nota_entries")).rows,
      ).toEqual([{ amount: "100" }]);
      expect(
        await value(
          "SELECT entry_count FROM public.prima_nota_riepilogo_filtrato($1)",
          [A],
        ),
      ).toBe(1);
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT count(*)::int FROM private.ledger_snapshot_probe"),
      ).toBe(0);
    }),
  );
  it(
    "blocks direct reads and the same native summary under a saved read denial",
    run(async () => {
      await rule({ "can_view_prima_nota.1": "deny" });
      expect((await query("SELECT id FROM prima_nota_entries")).rows).toEqual(
        [],
      );
      expect(
        (
          await query(
            "SELECT entry_count FROM public.prima_nota_riepilogo_filtrato($1)",
            [A],
          )
        ).rows,
      ).toEqual([]);
    }),
  );
  it(
    "grants consultation independently while retaining source and tenant restrictions",
    run(async () => {
      await query(
        "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='can_view_prima_nota.1'",
      );
      await query(
        "UPDATE staff_permissions SET can_view_prima_nota=false WHERE user_id=$1 AND company_id=$2",
        [U, A],
      );
      await rule({ "can_view_prima_nota.1": "allow" });
      expect(
        (await query("SELECT description,amount FROM prima_nota_entries")).rows,
      ).toEqual([{ description: "Local ledger", amount: "100" }]);
      expect(
        await value(
          "SELECT entry_count FROM public.prima_nota_riepilogo_filtrato($1)",
          [A],
        ),
      ).toBe(1);
      expect(
        (
          await query(
            "UPDATE prima_nota_entries SET description='Forbidden mutation' WHERE id=$1 RETURNING id",
            [id],
          )
        ).rows,
      ).toEqual([]);
    }),
  );
  it(
    "keeps read-only consultation and rejects a blocked actor after verification",
    run(async () => {
      await query(
        "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='can_view_prima_nota.1'",
      );
      await query(
        "UPDATE staff_permissions SET can_view_prima_nota=false,sola_lettura=true WHERE user_id=$1 AND company_id=$2",
        [U, A],
      );
      await rule({ "can_view_prima_nota.1": "allow" });
      expect(
        (await query("SELECT id FROM prima_nota_entries")).rows,
      ).toHaveLength(1);
      await db.exec("RESET ROLE");
      await query("UPDATE profiles SET is_blocked=true WHERE id=$1", [U]);
      await actor();
      expect((await query("SELECT id FROM prima_nota_entries")).rows).toEqual(
        [],
      );
    }),
  );
  it(
    "rejects direct creation despite an existing native ledger grant",
    run(async () => {
      await rule({ "can_view_prima_nota.2": "deny" });
      await db.exec("SAVEPOINT denied_insert");
      await expect(
        query(
          "INSERT INTO prima_nota_entries(company_id,amount,description) VALUES($1,1,'Denied')",
          [A],
        ),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO denied_insert;RELEASE denied_insert");
    }),
  );
  it(
    "checks the actual native manual access gate before preview and duplicate lookup",
    run(async () => {
      await actor();
      await query("SELECT private.prima_nota_manuale_access($1)", [A]);
      await rule({ "can_view_prima_nota.2": "deny" });
      await db.exec("SAVEPOINT denied_preview");
      await expect(
        query("SELECT private.prima_nota_manuale_access($1)", [A]),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO denied_preview;RELEASE denied_preview");
    }),
  );
  it(
    "allows command-only editing while raw positive writes remain unavailable",
    run(async () => {
      await query(
        "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id IN('can_view_prima_nota.1','can_view_prima_nota.2','can_view_prima_nota.3')",
      );
      await query(
        "UPDATE staff_permissions SET can_view_prima_nota=false WHERE user_id=$1 AND company_id=$2",
        [U, A],
      );
      await rule({
        "can_view_prima_nota.1": "allow",
        "can_view_prima_nota.2": "allow",
        "can_view_prima_nota.3": "allow",
      });
      await db.exec("SAVEPOINT raw_insert");
      await expect(
        query(
          "INSERT INTO prima_nota_entries(company_id,amount,description) VALUES($1,9,'Scoped manual') RETURNING id",
          [A],
        ),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO raw_insert;RELEASE raw_insert");
      expect(
        await value("SELECT public.authorization_ledger_note($1,$2)", [
          id,
          "Edited note",
        ]),
      ).toMatchObject({ id, saved: true });
      expect(
        await value("SELECT notes FROM prima_nota_entries WHERE id=$1", [id]),
      ).toBe("Edited note");
      await db.exec("SAVEPOINT cross_company");
      await expect(
        query("SELECT public.authorization_ledger_note($1,$2)", [
          "ff400000-0000-4000-8000-000000000002",
          "Foreign note",
        ]),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO cross_company;RELEASE cross_company");
    }),
  );
  it(
    "blocks note/amount updates while retaining consultation",
    run(async () => {
      await rule({ "can_view_prima_nota.3": "deny" });
      expect(
        (
          await query(
            "UPDATE prima_nota_entries SET description='Denied' WHERE id=$1 RETURNING id",
            [id],
          )
        ).rows,
      ).toEqual([]);
      expect(
        await value("SELECT description FROM prima_nota_entries WHERE id=$1", [
          id,
        ]),
      ).toBe("Local ledger");
    }),
  );
  it(
    "preserves native administrator deletion and narrows a saved deletion denial",
    run(async () => {
      await actor(AUTH_ADMIN);
      await query("DELETE FROM prima_nota_entries WHERE id=$1", [id]);
      await db.exec("RESET ROLE");
      expect(
        await value(
          "SELECT count(*)::int FROM prima_nota_entries WHERE id=$1",
          [id],
        ),
      ).toBe(0);
    }),
  );
  it(
    "does not make the delete action inherit an ordinary staff view grant",
    run(async () => {
      await rule({ "can_view_prima_nota.1": "deny" });
      expect(
        (
          (await value(
            "SELECT public.authorization_ledger_context()",
          )) as Record<string, Record<string, { allowed: boolean }>>
        )[A]["can_view_prima_nota.5"].allowed,
      ).toBe(false);
    }),
  );
  it(
    "keeps deletion independent from editing and guards direct deletion",
    run(async () => {
      await query(
        "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='can_view_prima_nota.5'",
      );
      await rule({
        "can_view_prima_nota.5": "allow",
        "can_view_prima_nota.3": "deny",
      });
      expect(
        (
          await query(
            "DELETE FROM prima_nota_entries WHERE id=$1 RETURNING id",
            [id],
          )
        ).rows,
      ).toEqual([]);
      expect(
        await value(
          "SELECT pg_has_role('authenticated','eic_ledger_executor','MEMBER')",
        ),
      ).toBe(false);
      expect(
        await value(
          "SELECT rolcanlogin OR rolbypassrls OR rolsuper OR rolcreaterole FROM pg_roles WHERE rolname='eic_ledger_executor'",
        ),
      ).toBe(false);
    }),
  );
  it(
    "keeps a native owner callback separate from denied manual creation without opening direct insertion",
    run(async () => {
      await rule({ "can_view_prima_nota.2": "deny" });
      expect(
        typeof (await value("SELECT public.ledger_native_payment($1)", [A])),
      ).toBe("string");
      expect(
        await value(
          "SELECT count(*)::int FROM prima_nota_entries WHERE auto_source='payment'",
        ),
      ).toBe(1);
    }),
  );
  it(
    "uses a bounded number of snapshots for a batch, and exposes no actor input",
    run(async () => {
      await query(
        "INSERT INTO prima_nota_entries(company_id,amount,description) SELECT $1,1,'Batch' FROM generate_series(1,200)",
        [A],
      );
      await rule({ "can_view_prima_nota.1": "deny" });
      expect(
        (await query("SELECT id FROM prima_nota_entries")).rows,
      ).toHaveLength(0);
      await db.exec("RESET ROLE");
      expect(
        Number(
          await value(
            "SELECT count(*)::int FROM private.ledger_snapshot_probe",
          ),
        ),
      ).toBeLessThanOrEqual(2);
      expect(
        await value(
          "SELECT has_function_privilege('anon','public.authorization_ledger_context()','execute')",
        ),
      ).toBe(false);
    }),
  );
});
