import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 22/12/2026: una ricerca di due parole superava gli 8 secondi del ruolo authenticated, perché la ricerca
// scorreva tutto l'indice partendo dalla parola più comune. Una riscrittura successiva di queste
// funzioni che torna a strpos() rimette il difetto in silenzio.
const cartella = "supabase/migrations";
const file = readdirSync(cartella).filter((f) => f.endsWith(".sql")).sort();
const correzione = "20291228200000_ricerca_fatture_parola_piu_rara.sql";

describe("ricerca fatture: si parte dalla parola più rara", () => {
  const sql = readFileSync(`${cartella}/${correzione}`, "utf8");

  it("ordina i termini dal meno frequente e legge le righe con l'indice", () => {
    expect(sql).toContain("order by coalesce(sum(d.n), 0)");
    expect(sql).toContain("'p.token = any(parole)'");
  });

  it("la funzione definer controlla l'azienda e resta chiusa ad anon", () => {
    expect(sql).toContain("public.user_can_access_company(p_company_id)");
    expect(sql).toMatch(/revoke all on function search_private\.parole_candidate\(.*\) from public, anon/);
  });

  it("nessuna migrazione successiva riporta la scansione completa", () => {
    const dopo = file.filter((f) => f > correzione).filter((f) => {
      const testo = readFileSync(`${cartella}/${f}`, "utf8");
      return /function\s+(public\.search_invoice_documents|search_private\.search_broad_documents)/i.test(testo)
        && testo.includes("strpos(p.token, candidate)");
    });
    expect(dopo).toEqual([]);
  });
});
