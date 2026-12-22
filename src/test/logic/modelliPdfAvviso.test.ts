import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ leggi: vi.fn(), warning: vi.fn() }));
vi.mock("@/lib/modelliPdf/repository", () => ({ leggiModelloPdf: m.leggi }));
vi.mock("sonner", () => ({ toast: { warning: m.warning } }));
import { AVVISO_MODELLO_STANDARD, leggiModelloPdfConAvviso } from "@/lib/modelliPdf/leggiConAvviso";
import { modelloPdfStandard } from "@/lib/modelliPdf/catalogo";

describe("Modello PDF che non si legge", () => {
  beforeEach(() => { m.leggi.mockReset(); m.warning.mockReset(); });
  it("letto: nessun avviso", async () => {
    const mio = { ...modelloPdfStandard("economia"), colore: "#112233" };
    m.leggi.mockResolvedValue(mio);
    expect(await leggiModelloPdfConAvviso("a", "economia")).toBe(mio);
    expect(m.warning).not.toHaveBeenCalled();
  });
  it("un inciampo di rete non basta per lo standard: si riprova", async () => {
    const mio = { ...modelloPdfStandard("economia"), colore: "#112233" };
    m.leggi.mockRejectedValueOnce(new Error("rete")).mockResolvedValue(mio);
    expect((await leggiModelloPdfConAvviso("a", "economia")).colore).toBe("#112233");
    expect(m.warning).not.toHaveBeenCalled();
  });
  it("non letto: esce lo standard, ma lo si dice, e una volta sola per tipo", async () => {
    m.leggi.mockRejectedValue(new Error("giù"));
    expect(await leggiModelloPdfConAvviso("a", "rendiconto_appalto")).toEqual(modelloPdfStandard("rendiconto_appalto"));
    expect(m.warning).toHaveBeenCalledWith(AVVISO_MODELLO_STANDARD, expect.objectContaining({
      id: "modello-pdf-standard-rendiconto_appalto", description: expect.stringContaining("Rendiconto d’appalto / SAL"),
    }));
  });
});
