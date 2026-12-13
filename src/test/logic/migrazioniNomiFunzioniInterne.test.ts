import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 07/12/2026 — The protected bodies of the RPCs are named
 * private.commercial_{raw,rls}_rpc_<OID> (and public.commercial_guard_rpc_<OID>), where <OID> is
 * the OID of the public function they wrap. The OID is assigned by the database: the one in
 * production (e.g. 1162442 for ddt_conferma_consegna) does not exist on a database rebuilt from
 * the migrations (preview, test-migration-history, a new environment). Nine migrations from 7/12
 * wrote it by hand: seven stopped the replay, two silently created orphan functions.
 *
 * Rule: a migration does not write that number as literal text. It computes it, as
 * 20290811190000 already does:
 *   format('private.commercial_raw_rpc_%s(uuid)', 'public.f(uuid)'::regprocedure::oid)
 * A literal number is tolerated only as a placeholder in a file that computes the OID itself
 * (::oid), as the 11/08 migrations do.
 */
const CARTELLA = "supabase/migrations";
// From here on the rule is enforced. Older files have already been checked: the 11/08 ones
// compute the OID; 20290818100000/110000 are superseded by 20290818120000.
const DA_VERSIONE = "20290820000000";
const NOME_CON_NUMERO = /\bcommercial_(?:raw|rls|guard)_rpc_\d+\b/g;

const senzaCommenti = (sql: string) => sql.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[^\n]*/g, "");

describe("migrations: internal function names are not tied to the production database", () => {
  const file = readdirSync(CARTELLA).filter((f) => /^\d{14}_.+\.sql$/.test(f) && f.slice(0, 14) >= DA_VERSIONE).sort();

  it("there are migrations to check", () => {
    expect(file.length).toBeGreaterThan(0);
  });

  it("no migration writes commercial_*_rpc_<number> without computing the OID", () => {
    const sbagliate = file.flatMap((f) => {
      const sql = senzaCommenti(readFileSync(join(CARTELLA, f), "utf8"));
      const nomi = [...new Set(sql.match(NOME_CON_NUMERO) ?? [])];
      return nomi.length && !/::\s*oid\b/i.test(sql) ? [`${f}: ${nomi.join(", ")}`] : [];
    });
    expect(sbagliate, "compute the name with format('…_rpc_%s(…)', 'public.f(…)'::regprocedure::oid)").toEqual([]);
  });
});
