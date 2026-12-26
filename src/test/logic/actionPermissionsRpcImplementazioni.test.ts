import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";

// private.fattura_rpc_implementazioni (main) rifiuta le RPC che 20290823151000 ha spostato
// sul corpo ufficiale («Confine RPC inatteso»). Le migrazioni delle azioni usano
// private.authorization_rpc_implementazioni: chiede a main e, solo se main rifiuta (55000),
// riconosce la forma nuova con gli stessi controlli. Qui la stessa definizione di ogni copia.
const DIR = "supabase/migrations";
const USERS = readdirSync(DIR).filter(
  (f) => /^20300131/.test(f) && readFileSync(`${DIR}/${f}`, "utf8").includes("FUNCTION private.authorization_rpc_implementazioni("),
);
const helperOf = (file: string) => {
  const text = readFileSync(`${DIR}/${file}`, "utf8");
  const m = text.match(/CREATE OR REPLACE FUNCTION private\.authorization_rpc_implementazioni\([\s\S]*?\n\$function\$;\n/);
  if (!m) throw new Error(`definizione assente in ${file}`);
  return m[0];
};

let db: PGlite;
let entry = 0;
const val = async (sql: string) => Object.values((await db.query<Record<string, unknown>>(sql)).rows[0] ?? {})[0];
const code = async (sql: string) => {
  try { await db.query(sql); return "ok"; } catch (e) { return (e as { code?: string }).code ?? "?"; }
};
const rows = async () =>
  (await db.query<{ f: string; r: boolean }>(
    "SELECT funzione::text f, ristretta r FROM private.authorization_rpc_implementazioni('public.documento(uuid)'::regprocedure) ORDER BY 2",
  )).rows;

async function shape(routed: "raw" | "rls" | "both") {
  const call = routed === "both"
    ? `PERFORM private.commercial_rls_rpc_${entry}(p); RETURN private.commercial_raw_rpc_${entry}(p);`
    : `RETURN private.commercial_${routed}_rpc_${entry}(p);`;
  await db.exec(`CREATE OR REPLACE FUNCTION public.documento(p uuid) RETURNS integer LANGUAGE plpgsql AS $b$
BEGIN
 IF current_user<>'authenticated' OR NOT private.commercial_rpc_restricted(1) THEN RETURN public.commercial_guard_rpc_${entry}(p); END IF;
 ${call}
END $b$`);
}
async function main(rejects: boolean) {
  await db.exec(`CREATE OR REPLACE FUNCTION private.fattura_rpc_implementazioni(rpc regprocedure)
RETURNS TABLE(funzione regprocedure, ristretta boolean) LANGUAGE plpgsql AS $m$
BEGIN
 IF ${rejects} THEN RAISE EXCEPTION 'Confine RPC inatteso: %', rpc USING ERRCODE='55000'; END IF;
 RETURN QUERY SELECT rpc, false;
END $m$`);
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE SCHEMA private;
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE private.commercial_rpc_versions(signature text, implementation text, original_definition text);
    CREATE FUNCTION public.documento(p uuid) RETURNS integer LANGUAGE sql AS 'SELECT 1';`);
  entry = Number(await val("SELECT 'public.documento(uuid)'::regprocedure::oid"));
  await db.exec(`
    INSERT INTO private.commercial_rpc_versions VALUES
     ('public.documento(uuid)','conditional_invoker','CREATE FUNCTION public.documento(p uuid) RETURNS integer');
    CREATE FUNCTION private.commercial_raw_rpc_${entry}(p uuid) RETURNS integer LANGUAGE sql SECURITY DEFINER AS 'SELECT 1';
    CREATE FUNCTION private.commercial_rls_rpc_${entry}(p uuid) RETURNS integer LANGUAGE sql AS 'SELECT 1';
    CREATE FUNCTION public.commercial_guard_rpc_${entry}(p uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER AS $g$
    BEGIN PERFORM private.commercial_rpc_assert_legacy(1); RETURN private.commercial_raw_rpc_${entry}(p); END $g$;
    REVOKE ALL ON FUNCTION private.commercial_raw_rpc_${entry}(uuid) FROM PUBLIC;`);
  await db.exec(helperOf(USERS[0]));
});
afterAll(async () => db?.close());

describe("rami nativi dopo 20290823151000", () => {
  it("ogni migrazione porta la stessa definizione", () => {
    expect(USERS.length).toBeGreaterThanOrEqual(14);
    for (const f of USERS) expect(helperOf(f)).toBe(helperOf(USERS[0]));
  });

  it("se main risponde, la risposta è quella di main", async () => {
    await main(false);
    await shape("raw");
    expect(await rows()).toEqual([{ f: "documento(uuid)", r: false }]);
  });

  it("ingresso spostato sul corpo ufficiale, aperto ad authenticated: due rami, come main", async () => {
    await main(true);
    await shape("raw");
    await db.exec(`GRANT EXECUTE ON FUNCTION private.commercial_raw_rpc_${entry}(uuid) TO authenticated`);
    expect(await rows()).toEqual([
      { f: `private.commercial_raw_rpc_${entry}(uuid)`, r: false },
      { f: `private.commercial_rls_rpc_${entry}(uuid)`, r: true },
    ]);
  });

  it("forma storica (ramo ristretto) con il corpo aperto: rifiutata", async () => {
    await main(true);
    await shape("rls");
    expect(await code("SELECT * FROM private.authorization_rpc_implementazioni('public.documento(uuid)'::regprocedure)")).toBe("55000");
    await db.exec(`REVOKE EXECUTE ON FUNCTION private.commercial_raw_rpc_${entry}(uuid) FROM authenticated`);
    expect((await rows()).length).toBe(2);
  });

  it("il corpo ufficiale non è mai di anon", async () => {
    await main(true);
    await shape("raw");
    await db.exec(`GRANT EXECUTE ON FUNCTION private.commercial_raw_rpc_${entry}(uuid) TO anon`);
    expect(await code("SELECT * FROM private.authorization_rpc_implementazioni('public.documento(uuid)'::regprocedure)")).toBe("55000");
    await db.exec(`REVOKE EXECUTE ON FUNCTION private.commercial_raw_rpc_${entry}(uuid) FROM anon`);
  });

  it("uno smistamento verso entrambi i rami è ambiguo: rifiutato", async () => {
    await main(true);
    await shape("both");
    expect(await code("SELECT * FROM private.authorization_rpc_implementazioni('public.documento(uuid)'::regprocedure)")).toBe("55000");
  });

  it("un errore di main diverso dal rifiuto non viene coperto", async () => {
    await db.exec(`CREATE OR REPLACE FUNCTION private.fattura_rpc_implementazioni(rpc regprocedure)
RETURNS TABLE(funzione regprocedure, ristretta boolean) LANGUAGE plpgsql AS $m$
BEGIN RAISE EXCEPTION 'altro' USING ERRCODE='42501'; END $m$`);
    await shape("raw");
    expect(await code("SELECT * FROM private.authorization_rpc_implementazioni('public.documento(uuid)'::regprocedure)")).toBe("42501");
  });
});
