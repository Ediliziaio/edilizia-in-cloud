// @vitest-environment node
import { expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";
import { leggiArchivio } from "@/lib/finance/distinteArchivio";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
it("legge più tabelle locali, esclude il calendario, gli insoluti e le note negative", async () => {
  const csv = strToU8(
    "Numero;Fornitore;Importo Eur\n123;ALFA SRL;300,00\n124;BETA SRL;-10,00",
  );
  const bytes = zipSync({
    "uno.csv": csv,
    "altri/due.csv": csv,
    "scadenzario-pagamenti.csv": csv,
    "insoluti.csv": csv,
    "ricevuta.pdf": csv,
  });
  const r = await leggiArchivio(
    [new File([new Uint8Array(bytes)], "ricevute.zip")],
    "test",
  );
  expect(r.letti).toBe(2);
  expect(r.fonti.map((x) => x.importo)).toEqual([300, 300]);
  expect(r.fonti[1].testo).toContain("due.csv · riga 2");
  expect(r.avvisi.join()).toMatch(/PDF/);
});
