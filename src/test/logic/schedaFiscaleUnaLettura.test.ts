/** La scheda fiscale del cliente si legge in un posto solo: nessuno la richiede più con `.maybeSingle()` o per nome. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { risolviSchedaFiscale, schedaPerConfronto } from "../../../supabase/functions/_shared/schedaFiscale";

const scheda = (id: string, altro = {}) => ({ id, attivo: true, partita_iva: "1", ...altro });

it("nessun punto legge anagrafiche_native per cliente aspettandosi una riga sola", () => {
  const file = execFileSync("git", ["grep", "-l", "--untracked", "anagrafiche_native", "--", "src", "supabase/functions"], { encoding: "utf8" })
    .split("\n").filter((f) => /\.tsx?$/.test(f) && !f.includes("/test/"));
  const rotti = file.filter((f) => readFileSync(f, "utf8").split(/from\(\s*["']anagrafiche_native["']/).slice(1)
    .some((resto) => {
      const lettura = resto.split(";")[0];
      return /\.eq\(\s*["']cliente_id["']/.test(lettura) && /\.(maybeSingle|single)\(/.test(lettura)
        && !/\.limit\(1\)/.test(lettura);
    }));
  expect(rotti).toEqual([]);
});

it("i dialoghi che creano documenti non cercano la scheda per nome", () => {
  for (const f of ["orders/CreaFatturaDialog", "orders/CreaProformaDialog", "orders/CreaNotaCreditoDialog", "orders/CreaDDTDialog", "tickets/CreaFatturaAssistenzaDialog"]) {
    const testo = readFileSync(`src/components/${f}.tsx`, "utf8");
    expect(testo, f).toContain("useSchedaFiscaleCliente(");
    expect(testo, f).not.toMatch(/ilike\(\s*["']ragione_sociale/);
  }
});

it("il controllo dell'intestazione usa la scheda già scritta nel documento, anche se non è più attiva", () => {
  const righe = [scheda("a", { attivo: false, partita_iva: "2" }), scheda("b")];
  expect(schedaPerConfronto(righe, "a")?.id).toBe("a");
  expect(schedaPerConfronto(righe, null)?.id).toBe("b");
  expect(risolviSchedaFiscale([]).scheda).toBeNull();
});
