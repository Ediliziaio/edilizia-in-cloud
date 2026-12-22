import { beforeEach, expect, it, vi } from "vitest";
import { generaPdfDalPopup, versioniPdf } from "@/lib/preventivi/pdfDalPopup";

const finti = vi.hoisted(() => ({ righe: {} as Record<string, unknown>, stampa: vi.fn(), edile: vi.fn(), serramento: vi.fn(), firmato: vi.fn(), origine: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (tabella: string) => {
    const riga = finti.righe[tabella] ?? null;
    const q: Record<string, unknown> = {
      maybeSingle: () => Promise.resolve({ data: riga, error: null }),
      then: (f: (v: unknown) => unknown) => Promise.resolve({ data: riga ? [riga] : [], error: null }).then(f),
    };
    for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
    return q;
  },
  storage: { from: () => ({ download: () => Promise.resolve({ data: { text: () => Promise.resolve("<html>") }, error: null }) }) },
} }));
vi.mock("@/hooks/useBagniPDF", () => ({ renderBgnPreviewBlobUrl: finti.edile }));
vi.mock("@/hooks/useSerramentoPDF", () => ({ renderSerramentoBlob: finti.serramento }));
vi.mock("@/lib/serramenti/api", () => ({ getProgetto: (id: string) => Promise.resolve({ progetto: { id } }) }));
vi.mock("@/lib/pdfPreviewSource", () => ({ readPdfPreviewBlob: () => Promise.resolve(new Blob(["%PDF-"])), revokePdfPreviewUrl: vi.fn() }));
vi.mock("@/lib/fotovoltaico/htmlToPdf", () => ({ stampaPreventivoNativo: finti.stampa }));
vi.mock("@/lib/preventivi/estrattiSettore", () => ({ estrattoFotovoltaico: (_: string, f: string) => `estratto ${f}` }));
vi.mock("@/lib/fotovoltaico/schedeTecnichePreventivo", () => ({ costruisciPagineSchedeTecniche: () => Promise.resolve("schede"), inserisciPagineSchede: (h: string, s: string) => h + s }));
vi.mock("@/lib/preventivi/pdfFirmatoPreventivo", () => ({ pdfFirmatoPreventivo: finti.firmato }));
vi.mock("@/lib/orders/preventivoOrigineDocumento", () => ({ documentoPreventivoOrigine: finti.origine }));

const chiedi = (tipo: Parameters<typeof versioniPdf>[0], versione: string) => generaPdfDalPopup({ tipo, versione, id: "p", numero: "A/1", azienda: { id: "a" }, utenteId: "u" });
beforeEach(() => { vi.clearAllMocks(); finti.righe = {}; finti.edile.mockResolvedValue("blob:x"); finti.origine.mockResolvedValue({ blob: new Blob() }); });

it("ogni tipo di preventivo ha almeno una versione, senza doppioni", () => {
  for (const tipo of ["classico", "serramenti", "fotovoltaico", "ristrutturazione", "bagni", "tetti", "climatizzazione", "elettrico", "termoidraulico", "pavimenti", "piscine", "computo"] as const) {
    const chiavi = versioniPdf(tipo).map((v) => v.chiave);
    expect(chiavi.length).toBeGreaterThan(0);
    expect(new Set(chiavi).size).toBe(chiavi.length);
  }
});

it("un preventivatore edile stampa il livello scelto, e senza voci lo dice", async () => {
  finti.righe = { bgn_progetti: { id: "p" } };
  await expect(chiedi("bagni", "corpo")).rejects.toThrow("non ha ancora voci");
  finti.righe.bgn_computo_voci = { id: "v" };
  expect((await chiedi("bagni", "corpo"))?.nomeFile).toBe("preventivo-A-1-corpo.pdf");
  expect(finti.edile).toHaveBeenCalledWith(expect.objectContaining({ pdfOptions: expect.objectContaining({ livello: "corpo" }) }));
});

it("i serramenti escono con o senza prezzi", async () => {
  await chiedi("serramenti", "senza-prezzi");
  await chiedi("serramenti", "completo");
  expect(finti.serramento.mock.calls.map(([o]) => o.senzaPrezzi)).toEqual([true, false]);
});

it("il fotovoltaico: estratto, documento con le schede, copia firmata; mai rigenerato se è firmato", async () => {
  finti.righe.fv_progetti = { numero: "FV-1", stato: "emesso", firma_modo: null, pdf_vendita_url: "x.html" };
  expect(await chiedi("fotovoltaico", "tecnica")).toBeNull();
  expect(finti.stampa).toHaveBeenLastCalledWith("estratto tecnica", "Estratto-tecnica-FV-1");
  await chiedi("fotovoltaico", "completo");
  expect(finti.stampa).toHaveBeenLastCalledWith("<html>schede", "Preventivo-FV-1");
  finti.righe.fv_progetti = { numero: "FV-1", stato: "firmato", firma_modo: "digitale", pdf_vendita_url: "x.html" };
  finti.firmato.mockResolvedValueOnce(null);
  await expect(chiedi("fotovoltaico", "completo")).rejects.toThrow("copia firmata");
  expect(finti.stampa).toHaveBeenCalledTimes(2);
  finti.righe.fv_progetti = { numero: "FV-1", stato: "bozza", pdf_vendita_url: null };
  await expect(chiedi("fotovoltaico", "rapida")).rejects.toThrow("non è ancora stato generato");
});

it("lo storico si rifà finché non è firmato, poi vale la copia salvata", async () => {
  finti.righe.quotes = { id: "p", company_id: "a", quote_number: "1", pdf_storage_path: "vecchio.pdf", signed_at: null, firma_modo: null };
  await chiedi("classico", "completo");
  expect(finti.origine).toHaveBeenLastCalledWith(expect.objectContaining({ pdf_storage_path: null }));
  finti.righe.quotes = { ...(finti.righe.quotes as object), signed_at: "x" };
  await chiedi("classico", "completo");
  expect(finti.origine).toHaveBeenLastCalledWith(expect.objectContaining({ pdf_storage_path: "vecchio.pdf" }));
});
