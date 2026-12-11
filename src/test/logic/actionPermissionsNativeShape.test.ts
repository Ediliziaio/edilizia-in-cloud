import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

// 20290823151000 (main, 07/12/2026) riscrive i rami ristretti (public.<aiuto>( → private.<aiuto>()
// e, per le funzioni senza dati di vendita, manda i ristretti al corpo ufficiale. Le migrazioni
// delle azioni riconoscono quelle forme con le funzioni qui provate, copiate in testa a ognuna:
// la stessa definizione ovunque, e un ramo cambiato davvero resta rifiutato.
const USERS = [
  "20290911120000_action_permissions_field_existing_phase_rpc",
  "20290912020000_action_permissions_native_quantity_command",
  "20290912165000_action_permissions_order_payment_status",
  "20290913251000_action_permissions_bom_commands",
];
const helper = (file: string, name: string) => {
  const text = readFileSync(`supabase/migrations/${file}.sql`, "utf8");
  const match = text.match(
    new RegExp(`CREATE OR REPLACE FUNCTION private\\.${name}\\([\\s\\S]*?\\n\\$function\\$;\\n`),
  );
  if (!match) throw new Error(`${name} assente in ${file}`);
  return match[0];
};

let db: PGlite;
const val = async (sql: string, args: unknown[] = []) =>
  Object.values((await db.query<Record<string, unknown>>(sql, args)).rows[0])[0];

beforeAll(async () => {
  db = new PGlite();
  await db.exec("CREATE SCHEMA private");
  await db.exec(helper(USERS[1], "authorization_native_dispatch_shape"));
  await db.exec(helper(USERS[2], "authorization_native_unqualified"));
  await db.exec(helper(USERS[2], "authorization_native_branch_reviewed"));
  await db.exec(helper(USERS[3], "authorization_native_requalify"));
  await db.exec(`
    CREATE FUNCTION public.aiuto_chiuso(uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS 'SELECT true';
    CREATE FUNCTION private.aiuto_chiuso(uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS 'SELECT public.aiuto_chiuso($1)';
    CREATE FUNCTION public.ingresso(p uuid) RETURNS boolean LANGUAGE sql AS 'SELECT true';`);
});
afterAll(async () => db?.close());

const RAW = " BEGIN IF NOT public.aiuto_chiuso(p) THEN RAISE EXCEPTION 'no'; END IF; RETURN aiuto_chiuso(p); END ";
const RESTRICTED = " BEGIN IF NOT private.aiuto_chiuso(p) THEN RAISE EXCEPTION 'no'; END IF; RETURN private.aiuto_chiuso(p); END ";
async function branches(raw: string, restricted: string) {
  const entry = (await val("SELECT 'public.ingresso(uuid)'::regprocedure::oid")) as number;
  for (const [kind, body, definer] of [["raw", raw, "SECURITY DEFINER"], ["rls", restricted, ""]] as const)
    await db.exec(
      `CREATE OR REPLACE FUNCTION private.commercial_${kind}_rpc_${entry}(p uuid) RETURNS boolean LANGUAGE plpgsql ${definer} AS $b$${body}$b$`,
    );
  return entry;
}

describe("forma verificata dei rami nativi", () => {
  it("riporta l'ingresso spostato al corpo ufficiale alla stessa forma di quello ristretto", async () => {
    const restricted =
      "IF private.commercial_rpc_restricted(x) THEN RETURN private.commercial_rls_rpc_1445085($1); ELSE RETURN public.commercial_guard_rpc_1445085($1); END IF;";
    const moved = restricted.replace("commercial_rls_rpc_1445085", "commercial_raw_rpc_1445085");
    const a = await val("SELECT private.authorization_native_dispatch_shape($1)", [restricted]);
    expect(await val("SELECT private.authorization_native_dispatch_shape($1)", [moved])).toBe(a);
    expect(a).toContain("private.commercial_rls_rpc_OID(");
    expect(a).toContain("public.commercial_guard_rpc_OID(");
    // Un altro smistamento resta diverso.
    expect(
      await val("SELECT private.authorization_native_dispatch_shape($1)", [restricted.replace("ELSE", "ELSIF true THEN NULL; ELSE")]),
    ).not.toBe(a);
  });

  it("accetta il ramo ristretto che differisce solo per i passaggi interni private.<aiuto>", async () => {
    const entry = await branches(RAW, RESTRICTED);
    const hash = (await val("SELECT md5($1)", [RAW])) as string;
    const reviewed = (kind: string, hashes: string[]) =>
      val(
        `SELECT private.authorization_native_branch_reviewed(to_regprocedure('private.commercial_${kind}_rpc_${entry}(uuid)'),$1::oid,$2::text[])`,
        [entry, hashes],
      );
    expect(await reviewed("raw", [hash])).toBe(true);
    expect(await reviewed("rls", [hash])).toBe(true);
    expect(await reviewed("rls", ["00000000000000000000000000000000"])).toBe(false);
  });

  it("rifiuta un ramo ristretto cambiato oltre il prefisso, o un corpo ufficiale non rivisto", async () => {
    const hash = (await val("SELECT md5($1)", [RAW])) as string;
    let entry = await branches(RAW, RESTRICTED.replace("RAISE EXCEPTION 'no';", "NULL;"));
    const rls = () =>
      val(
        `SELECT private.authorization_native_branch_reviewed(to_regprocedure('private.commercial_rls_rpc_${entry}(uuid)'),$1::oid,$2::text[])`,
        [entry, [hash]],
      );
    expect(await rls()).toBe(false);
    entry = await branches(RAW.replace("'no'", "'altro'"), RESTRICTED);
    expect(await rls()).toBe(false);
    // Un corpo ufficiale che non è definer non vale come riferimento.
    await db.exec(`ALTER FUNCTION private.commercial_raw_rpc_${entry}(uuid) SECURITY INVOKER`);
    entry = await branches(RAW, RESTRICTED);
    await db.exec(`ALTER FUNCTION private.commercial_raw_rpc_${entry}(uuid) SECURITY INVOKER`);
    expect(await rls()).toBe(false);
  });

  it("riscrive verso private solo gli aiuti che il ramo ristretto chiamava già così", async () => {
    const changed =
      " BEGIN PERFORM private.authorization_x(p); IF NOT (public.aiuto_chiuso(p) OR altro(p)) THEN RETURN aiuto_chiuso(p); END IF; RETURN public.mio_aiuto_chiuso(p); END ";
    const out = (await val("SELECT private.authorization_native_requalify($1,$2)", [changed, RESTRICTED])) as string;
    expect(out).toBe(
      " BEGIN PERFORM private.authorization_x(p); IF NOT (private.aiuto_chiuso(p) OR altro(p)) THEN RETURN private.aiuto_chiuso(p); END IF; RETURN public.mio_aiuto_chiuso(p); END ",
    );
  });

  it("ogni migrazione che le usa ne porta la stessa definizione, chiusa a tutti", () => {
    for (const name of ["authorization_native_unqualified", "authorization_native_branch_reviewed"]) {
      const ref = helper(USERS[2], name);
      for (const file of [
        "20290912166500_action_permissions_order_generic_read_gate",
        "20290912181000_action_permissions_email_rpc_dependencies",
        "20290912189000_action_permissions_email_cleanup_commands",
        "20290912189100_action_permissions_marketing_email_context",
        "20290913251000_action_permissions_bom_commands",
        "20290913253000_action_permissions_bom_native_fences",
      ])
        expect(helper(file, name)).toBe(ref);
    }
    const shape = helper(USERS[1], "authorization_native_dispatch_shape");
    for (const file of [
      USERS[0],
      "20290911130000_action_permissions_field_existing_quantities_rpc",
      "20290911140000_action_permissions_field_existing_role_rpc",
      "20290912030000_action_permissions_native_quantity_total",
      "20290912050000_action_permissions_native_quantity_basis",
    ])
      expect(helper(file, "authorization_native_dispatch_shape")).toBe(shape);
    for (const file of USERS) {
      const text = readFileSync(`supabase/migrations/${file}.sql`, "utf8");
      for (const m of text.matchAll(/CREATE OR REPLACE FUNCTION private\.(authorization_native_[a-z_]+)\(([^)]*)\)/g))
        expect(text).toMatch(new RegExp(`REVOKE ALL ON FUNCTION private\\.${m[1]}\\([^)]*\\) FROM PUBLIC,anon,authenticated,service_role;`));
      expect(text).not.toMatch(/GRANT [^;]*authorization_native_(dispatch_shape|unqualified|branch_reviewed|requalify)/);
    }
  });
});
