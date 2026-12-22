import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ leggi: vi.fn(), conAvviso: vi.fn(), errore: vi.fn(), pdf: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "a", name: "Azienda" } }) }));
vi.mock("@/lib/appalto/documentoSal", () => ({ datiRendicontoAppalto: async () => ({ numero: 3 }) }));
vi.mock("@/lib/modelliPdf/repository", () => ({ leggiModelloPdf: m.leggi }));
vi.mock("@/lib/modelliPdf/leggiConAvviso", () => ({ leggiModelloPdfConAvviso: m.conAvviso }));
vi.mock("@react-pdf/renderer", () => ({ pdf: () => ({ toBlob: async () => new Blob(["%PDF"]) }) }));
vi.mock("@/components/orders/RendicontoAppaltoPDF", () => ({ RendicontoAppaltoPDF: m.pdf }));
vi.mock("sonner", () => ({ toast: { error: m.errore } }));
import { useRendicontoAppaltoPDF } from "@/hooks/useRendicontoAppaltoPDF";

beforeEach(() => { vi.clearAllMocks(); m.conAvviso.mockResolvedValue({ standard: true }); });
it("in firma, senza modello, il PDF non si crea: quindi non parte", async () => {
  m.leggi.mockRejectedValue(new Error("Impossibile caricare il modello PDF dell’azienda. Riprova."));
  const { result } = renderHook(() => useRendicontoAppaltoPDF());
  let blob: Blob | null = new Blob();
  await act(async () => { blob = await result.current.stampa("sal", { soloFile: true }); });
  expect(blob).toBeNull();
  expect(m.pdf).not.toHaveBeenCalled();
  expect(m.errore).toHaveBeenCalledWith("Rendiconto non stampato", { description: expect.stringContaining("modello PDF") });
});
it("in firma, col modello letto, il PDF porta il modello dell'azienda", async () => {
  m.leggi.mockResolvedValue({ colore: "#112233" });
  const { result } = renderHook(() => useRendicontoAppaltoPDF());
  let blob: Blob | null = null;
  await act(async () => { blob = await result.current.stampa("sal", { soloFile: true }); });
  expect(blob).toBeInstanceOf(Blob);
  expect(m.pdf).toHaveBeenCalledWith({ numero: 3, modello: { colore: "#112233" } });
  expect(m.conAvviso).not.toHaveBeenCalled();
});
