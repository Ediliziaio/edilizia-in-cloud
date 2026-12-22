// @vitest-environment node
/**
 * Le foto di repertorio sono di tutte le aziende: nessuna se le prende (22/12/2026).
 * Esegue la correzione vera su un Postgres in memoria, due volte (deve essere ripetibile).
 * Il file sta in docs/migrazioni-da-applicare finché non è in produzione, poi passa in supabase/migrations.
 */
import { PGlite } from "@electric-sql/pglite";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const NOME = "copertine_di_repertorio_condivise.sql";
const ATTESA = `docs/migrazioni-da-applicare/${NOME}`;
const AZIENDA = "11111111-1111-4111-8111-111111111111";

it("cover-stock è condivisa come le altre foto di repertorio, i file di un'azienda no", async () => {
  const applicata = readdirSync("supabase/migrations").find((f) => f.endsWith(`_${NOME}`));
  const file = existsSync(ATTESA) ? ATTESA : `supabase/migrations/${applicata}`;
  const db = new PGlite();
  try {
    const origine = readFileSync("supabase/migrations/20290801123800_commercial_storage_access.sql", "utf8");
    const funzione = (nome: string) => {
      const da = origine.indexOf(`CREATE FUNCTION private.${nome}(`);
      return origine.slice(da, origine.indexOf("$$;", da) + 3);
    };
    await db.exec(`create role anon; create role authenticated; create role service_role; create schema private;
      create table public.companies(id uuid primary key); insert into public.companies values('${AZIENDA}');
      ${funzione("commercial_storage_uuid")}
      ${funzione("commercial_storage_path_company")}`);
    for (let i = 0; i < 2; i++) await db.exec(`begin; ${readFileSync(file, "utf8")} commit;`);
    const condivisa = async (percorso: string) => (await db.query<{ r: boolean }>(
      "select private.commercial_storage_grafica_condivisa('sr-progetti', $1) r", [percorso])).rows[0].r;
    for (const p of ["cover-stock/serramenti/5.jpg", "pdf-stock/comune/a.jpg", "module-art/bagni.jpg"]) expect(await condivisa(p), p).toBe(true);
    for (const p of [`${AZIENDA}/cover-stock/x.jpg`, "orders/x.pdf", "cover-stockaltro/x.jpg"]) expect(await condivisa(p), p).toBe(false);
    const { rows } = await db.query<{ r: boolean }>(
      "select has_function_privilege('anon','private.commercial_storage_grafica_condivisa(text,text)','execute') r");
    expect(rows[0].r).toBe(false);
  } finally {
    await db.close();
  }
}, 60_000);
