import { expect, it, vi } from "vitest";
import bilocale from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { bozzaComputoSchema, type BozzaComputo } from "@/lib/computo/editorNativo";
import { apriComputoDaVariante } from "@/lib/planimetrie/computoDaVariante";
import { vociPerCommessaDallaVariante } from "@/lib/planimetrie/computoConPlanimetria";

const archivio = vi.hoisted(() => ({
  caricaPlanimetria: vi.fn(),
  salvaComputoCloud: vi.fn(),
  leggiComputoCloud: vi.fn(),
}));
vi.mock("@/lib/planimetrie/archivio", () => ({
  caricaPlanimetria: archivio.caricaPlanimetria,
  elencaVersioni: async (): Promise<never[]> => [],
}));
vi.mock("@/lib/planimetrie/fontiPrezzi", () => ({
  caricaFontiPrezzi: async () => ({ listino: [] as never[], prezzario: {} }),
}));
vi.mock("@/lib/computo/cloudComputo", () => ({
  ConflittoComputoCloud: class extends Error {},
  leggiComputoCloud: archivio.leggiComputoCloud,
  primoComputoCloudEsistente: async (): Promise<undefined> => undefined,
  salvaComputoCloud: archivio.salvaComputoCloud,
}));

it("riapre la bozza pavimenti dello stato di fatto e ne conserva le misure importabili", async () => {
  const documento = structuredClone(bilocale) as Planimetria;
  documento.livelli.forEach(p => { p.proposte = []; });
  archivio.caricaPlanimetria.mockResolvedValue({ riga: { company_id: "azienda", titolo: "Bilocale" }, versione: { numero: 3, documento } });
  const archiviate = new Map<string, BozzaComputo>();
  archivio.leggiComputoCloud.mockImplementation(async (_azienda, id: string) => {
    const bozza = archiviate.get(id);
    return bozza ? { bozza } : null;
  });
  archivio.salvaComputoCloud.mockImplementation(async (_azienda, id: string, _scope, bozza: BozzaComputo) => {
    archiviate.set(id, bozzaComputoSchema.parse(bozza));
  });
  const fonte = { planimetriaId: "00000000-0000-4000-8000-000000000001", versione: 3, varianteId: "fatto", lavoroFatto: "pavimenti" as const };
  const creata = await apriComputoDaVariante("azienda", "utente", fonte);
  expect(await apriComputoDaVariante("azienda", "utente", fonte)).toEqual(creata);
  expect(archivio.salvaComputoCloud).toHaveBeenCalledOnce();
  const bozza = archiviate.get(creata.id)!;
  expect(bozza.fontePlanimetria).toMatchObject(fonte);
  const importate = vociPerCommessaDallaVariante(bozza, documento).filter(v => v.descrizione.startsWith("Posa pavimento"));
  expect(importate.length).toBeGreaterThan(0);
  expect(importate.every(v => v.misuraPlanimetria?.chiave.startsWith("fatto:locale:"))).toBe(true);
});
