import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Le migrazioni del 30/12/2026: provate sul database in transazione annullata, qui restano ferme le garanzie. */
const leggi = (nome: string) => readFileSync(join(process.cwd(), "supabase/migrations", nome), "utf8");

describe("date di carico in ora italiana", () => {
  it("imposta Europe/Rome sulle quattro funzioni di carico e sulle loro copie private", () => {
    const sql = leggi("20300205090100_magazzino_data_italiana_carichi.sql");
    for (const funzione of ["conferma_carico_ddt", "oda_registra_arrivo", "materiali_regolarizza", "authorization_email_confirm_load"]) {
      expect(sql).toContain(funzione);
    }
    expect(sql).toContain("commercial_raw_rpc_");
    expect(sql).toContain("commercial_rls_rpc_");
    expect(sql).toContain("'Europe/Rome'");
  });
});

describe("garanzie di giacenza", () => {
  it("il reso da bolla e il pezzo fuori uso non toccano la giacenza prenotata", () => {
    expect(leggi("20300205090400_ddt_consegna_matricole_e_reso.sql")).toContain("ws.quantity-coalesce(ws.quantity_reserved,0)<q");
    const fuori = leggi("20300205090200_magazzino_matricola_fuori_uso.sql");
    expect(fuori).toContain("IF u.status = p_stato THEN RETURN");
    expect(fuori).toContain("FOR UPDATE");
    expect(fuori).toContain("REVOKE ALL ON FUNCTION public.magazzino_matricola_fuori_uso(uuid, text) FROM PUBLIC, anon");
  });
});
