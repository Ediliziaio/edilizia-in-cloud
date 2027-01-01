import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { existsSync, readFileSync } from "node:fs";
import { authorizationCrmContactsDatabase } from "../fixtures/authorizationCrmContacts";

/** La migrazione sta in migrations-pending finché non è in produzione, poi in migrations. */
const migrazione = (nome: string) =>
  readFileSync([`supabase/migrations/${nome}.sql`, `supabase/migrations-pending/${nome}.sql`].find(existsSync)!, "utf8");
const ritorno = (nome: string) => readFileSync(`supabase/rollback/${nome}.sql`, "utf8");

const id = (n: number) => `af270000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const C = id(1), ALTRA = id(2), ADMIN = id(3), USER = id(4), COLLEGA = id(5);
let db: PGlite;
const q = (sql: string, args: unknown[] = []) => db.query<Record<string, unknown>>(sql, args);

/** Quali contatti vede davvero una persona, passando dalle regole di riga. */
async function visti(persona: string) {
  await db.exec("RESET ROLE;BEGIN");
  try {
    await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [persona]);
    await db.exec("SET LOCAL ROLE authenticated");
    return (await q("SELECT first_name FROM marketing_contacts ORDER BY first_name")).rows.map((r) => r.first_name);
  } finally {
    await db.exec("ROLLBACK;RESET ROLE");
  }
}
async function regola(valore: Record<string, string>) {
  await db.exec("RESET ROLE;BEGIN");
  await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [ADMIN]);
  await db.exec("SET LOCAL ROLE authenticated");
  const rev = (await q("SELECT action_permissions_revision r FROM staff_permissions WHERE user_id=$1 AND company_id=$2", [USER, C])).rows[0].r;
  await q("SELECT authorization_save_user($1,$2,$3,'{}',$4::jsonb)", [C, USER, rev, JSON.stringify({ "can_view_marketing_contacts.1": valore })]);
  await db.exec("COMMIT;RESET ROLE");
}

beforeAll(async () => {
  db = await authorizationCrmContactsDatabase();
  await q("INSERT INTO companies(id)VALUES($1),($2)", [C, ALTRA]);
  await q("INSERT INTO profiles(id,company_id)VALUES($1,$4),($2,$4),($3,$4)", [ADMIN, USER, COLLEGA, C]);
  await q("INSERT INTO user_roles(user_id,role)VALUES($1,'company_admin'),($2,'company_staff'),($3,'company_staff')", [ADMIN, USER, COLLEGA]);
  await q("INSERT INTO staff_permissions(user_id,company_id,can_view_marketing_contacts)VALUES($1,$2,true)", [USER, C]);
  await q(
    "INSERT INTO marketing_contacts(company_id,assigned_to,first_name)VALUES($1,$3,'mio'),($1,$4,'del collega'),($1,NULL,'di nessuno'),($2,NULL,'altra azienda')",
    [C, ALTRA, USER, COLLEGA],
  );
}, 180_000);
afterAll(async () => { await db?.close(); });

it("contatti: la regola veloce fa vedere esattamente gli stessi contatti, e il ritorno la rimette", async () => {
  const casi: Array<[string, Record<string, string> | null]> = [
    ["nessuna regola", null],
    ["vietato", { decision: "deny", scope: "company" }],
    ["solo i propri", { decision: "allow", scope: "own" }],
    ["tutta l'azienda", { decision: "allow", scope: "company" }],
  ];
  const fotografia = async () => {
    const esito: Record<string, unknown> = {};
    for (const [nome, valore] of casi) {
      if (valore) await regola(valore);
      esito[nome] = { dipendente: await visti(USER), titolare: await visti(ADMIN) };
    }
    await regola({ decision: "inherit", scope: "legacy" });
    return esito;
  };
  const prima = await fotografia();
  // La prova vale solo se le regole cambiano davvero ciò che si vede.
  expect((prima["nessuna regola"] as { dipendente: string[] }).dipendente).toContain("mio");
  expect((prima["nessuna regola"] as { dipendente: string[] }).dipendente).not.toContain("altra azienda");
  expect((prima["vietato"] as { dipendente: string[] }).dipendente).toEqual([]);

  const nome = "20300214080000_contatti_regola_una_volta";
  await db.exec(`BEGIN;${migrazione(nome)};COMMIT`);
  expect(await fotografia()).toEqual(prima);
  await db.exec(`BEGIN;${ritorno(nome)};COMMIT`);
  expect(await fotografia()).toEqual(prima);
}, 120_000);
