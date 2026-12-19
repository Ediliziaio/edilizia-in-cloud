import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(process.cwd(), "supabase/migrations");
const leggi = (prefisso: string) => {
  const nome = readdirSync(DIR).find((f) => f.startsWith(prefisso));
  expect(nome, `migrazione ${prefisso}`).toBeTruthy();
  return readFileSync(join(DIR, nome!), "utf8");
};

/**
 * Le funzioni che generano le scritture (copie raw/rls) vivono solo nel database: le correzioni arrivano da
 * migrazioni che riscrivono pezzi del loro testo. Una migrazione successiva che le ridefinisse per intero
 * da una versione vecchia le cancellerebbe in silenzio: questo test la fa fallire.
 */
describe("Funzioni di generazione delle scritture: correzioni da non perdere", () => {
  const PATCH_FINE = "20290901320000";
  const files = readdirSync(DIR).filter((f) => f.endsWith(".sql"));

  it("nessuna migrazione dopo le correzioni ridefinisce le copie raw/rls", () => {
    const dopo = files.filter((f) => f.slice(0, 14) > PATCH_FINE);
    const colpevoli = dopo.filter((f) =>
      /CREATE\s+(OR\s+REPLACE\s+)?FUNCTION\s+(private\.)?commercial_(raw|rls)_rpc_(1159044|1159841)\b/i.test(readFileSync(join(DIR, f), "utf8")));
    expect(colpevoli).toEqual([]);
  });

  it("le migrazioni di correzione saltano le copie che non esistono (database nuovo)", () => {
    for (const p of ["20290901190000", "20290901210000", "20290901220000", "20290901270000", "20290901320000"]) {
      expect(leggi(p)).toMatch(/to_regprocedure\(v_firma\) IS NULL/);
    }
  });
});
