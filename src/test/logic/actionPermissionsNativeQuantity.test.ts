import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import dispatcher from "../fixtures/authorization-quantity-dispatch.json";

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
  "supabase/migrations/20290810020000_action_permissions_native_quantity_command.sql";
function native(file: string, name: string) {
  const text = readFileSync(file, "utf8"),
    start = text.indexOf(`create or replace function ${name}(`);
  if (start < 0) throw Error(`Missing native quantity function ${name}`);
  const tail = text.slice(start),
    delimiter = tail.match(/\bas\s+(\$\w*\$)/i);
  if (!delimiter || delimiter.index === undefined)
    throw Error("Missing native body delimiter");
  const end = tail.indexOf(delimiter[1], delimiter.index + delimiter[0].length);
  if (end < 0) throw Error("Unterminated native quantity body");
  return tail.slice(0, end + delimiter[1].length + 1);
}
let db: PGlite;
let originalBoundary: unknown;
const query = (sql: string, args: unknown[] = []) =>
  db.query<Record<string, unknown>>(sql, args);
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
  db = new PGlite();
  await db.exec(`
  CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role BYPASSRLS;CREATE SCHEMA auth;CREATE SCHEMA private;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  CREATE TABLE public.quantity_test_rights(actor uuid PRIMARY KEY,company uuid,active boolean DEFAULT true,blocked boolean DEFAULT false,can_edit boolean DEFAULT true,read_only boolean DEFAULT false,source_view boolean DEFAULT true,source_edit boolean DEFAULT true,source_create boolean DEFAULT true,source_delete boolean DEFAULT true);
  INSERT INTO public.quantity_test_rights(actor,company) VALUES('${U}','${C}');
  CREATE TABLE public.orders(id uuid PRIMARY KEY,company_id uuid,deleted_at timestamptz);
  CREATE TABLE public.order_work_phases(id uuid PRIMARY KEY,company_id uuid,order_id uuid,percentuale numeric DEFAULT 0,status text DEFAULT 'in_corso',completata_il timestamptz,updated_at timestamptz DEFAULT now(),created_at timestamptz DEFAULT now());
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
  ALTER TABLE public.order_work_subphases ADD COLUMN percentuale numeric DEFAULT 0,ADD COLUMN quantita_fatta numeric DEFAULT 0,ADD COLUMN fatta boolean DEFAULT false,ADD COLUMN fatta_il timestamptz,ADD COLUMN updated_at timestamptz DEFAULT now(),ADD COLUMN created_at timestamptz DEFAULT now();
  ALTER TABLE public.order_work_phase_voci ADD COLUMN quantita numeric;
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
}, 30_000);
afterAll(async () => {
  await db?.close();
});
describe("bounded native quantity compatibility writer", () => {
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
    "keeps field report confirmation outside the quantity editor",
    isolated(async () => {
      await query(
        "INSERT INTO campo_rapportini(id,company_id,order_id,stato) VALUES($1,$2,$3,'approvato')",
        [D, C, O],
      );
      await actor();
      await denied(() =>
        scalar(
          "SELECT public.avanzamento_del_giorno_salva($1,'2026-12-04','rapportino',$2,$3::jsonb)",
          [O, D, JSON.stringify([{ fase_id: F, percentuale: 25 }])],
        ),
      );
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
      expect(
        await scalar(
          "SELECT has_function_privilege($1,'private.authorization_native_quantity_write(uuid,date,text,uuid,jsonb)','EXECUTE')",
          [role],
        ),
      ).toBe(false);
  });
});
