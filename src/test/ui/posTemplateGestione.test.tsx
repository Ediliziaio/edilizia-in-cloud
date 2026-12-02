import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import type { PropsWithChildren } from "react";
import { usePosTemplateDocumento } from "@/hooks/usePosTemplateDocumento";
import type { DocumentoTemplateField } from "@/types/fea";

const stato = vi.hoisted(() => ({
  fields: [] as DocumentoTemplateField[], operazioni: [] as Array<{ tabella: string; tipo: string; valori?: unknown; filtri: Array<[string, unknown]> }>,
  upload: vi.fn(), remove: vi.fn(), leggibile: true, scrivibile: true,
}));
vi.mock("@/hooks/useDocumentoTemplates", () => ({ useTemplateFields: () => ({ fields: stato.fields, isLoading: false, error: null as unknown, refetch: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  storage: { from: () => ({ upload: stato.upload, remove: stato.remove }) },
  from: (tabella: string) => {
    const op = { tabella, tipo: "select", valori: undefined as unknown, filtri: [] as Array<[string, unknown]> };
    const esito = (single: boolean) => { stato.operazioni.push(op); return Promise.resolve({ data: op.tipo === "select" ? null : single ? { id: "salvato" } : [{ id: "salvato" }], error: null as unknown }); };
    const q = { select: () => q, insert: (valori: unknown) => { op.tipo = "insert"; op.valori = valori; return q; }, update: (valori: unknown) => { op.tipo = "update"; op.valori = valori; return q; },
      eq: (k: string, v: unknown) => { op.filtri.push([k, v]); return q; }, single: () => esito(true), maybeSingle: () => esito(true), then: (ok: (r: unknown) => unknown) => esito(false).then(ok) };
    return q;
  },
} }));
const companyId = "a1000000-0000-4000-a000-000000000001", templateId = "b1000000-0000-4000-a000-000000000001";
const autorizza = (scrittura = false) => { if (!stato.leggibile || scrittura && !stato.scrivibile) throw new Error("Contesto o permessi cambiati"); };
function mostra() { const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } }); return renderHook(() => usePosTemplateDocumento(companyId, templateId, autorizza), { wrapper: ({ children }: PropsWithChildren) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> }); }
beforeEach(() => { vi.clearAllMocks(); stato.fields = []; stato.operazioni = []; stato.leggibile = true; stato.scrivibile = true; stato.upload.mockResolvedValue({ error: null as unknown }); stato.remove.mockResolvedValue({ error: null as unknown }); });
afterEach(() => cleanup());
async function fileDocx() {
  const zip = new JSZip(); zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>{{ragione}}</w:t></w:r></w:p></w:body></w:document>');
  const bytes = await zip.generateAsync({ type: "uint8array" });
  const arrayBuffer = vi.fn(async () => bytes.buffer);
  return { file: { name: "modello.docx", size: bytes.length, arrayBuffer } as unknown as File, arrayBuffer };
}
describe("gestione modelli POS nel registro esistente", () => {
  it("ferma un file oltre10MB prima di leggerne i byte", async () => {
    const { result } = mostra(); const arrayBuffer = vi.fn();
    const file = { name: "grande.docx", size: 10 * 1024 * 1024 + 1, arrayBuffer } as unknown as File;
    await act(async () => { await expect(result.current.carica(file, "Modello")).rejects.toThrow("10 MB"); });
    expect(arrayBuffer).not.toHaveBeenCalled(); expect(stato.upload).not.toHaveBeenCalled(); expect(stato.operazioni).toEqual([]);
  });
  it("carica nello storageprivato esistente e registra soltanto un modelloPOS aziendale", async () => {
    const { result } = mostra(); const { file } = await fileDocx();
    await act(async () => { await result.current.carica(file, "Consulente"); });
    expect(stato.upload).toHaveBeenCalledOnce(); expect(stato.upload.mock.calls[0][0]).toMatch(new RegExp(`^${companyId}/.*\\.docx$`));
    expect(stato.operazioni).toEqual([expect.objectContaining({ tabella: "documento_templates", tipo: "insert", valori: expect.objectContaining({ company_id: companyId, tipo_doc: "pos", nome: "Consulente" }) })]);
    expect(stato.operazioni.some(o => o.tabella === "pos_documents")).toBe(false);
  });
  it("blocca subito una mutazione in sola lettura", async () => {
    const { result } = mostra(); stato.scrivibile = false;
    await expect(result.current.salvaCampi([{ nome: "ragione", etichetta: "Impresa", fonte_pos: "azienda_ragione_sociale" }])).rejects.toThrow("permessi cambiati");
    expect(stato.operazioni).toEqual([]);
  });
  it("una revoca durante upload non prosegue con inserimenti nel registro né elimina file senza permesso", async () => {
    let termina!: (v: unknown) => void; stato.upload.mockReturnValueOnce(new Promise(ok => { termina = ok; }));
    const { result } = mostra(); const { file } = await fileDocx();
    let lavoro!: Promise<string>;
    await act(async () => { lavoro = result.current.carica(file, "Consulente"); await vi.waitFor(() => expect(stato.upload).toHaveBeenCalledOnce()); });
    stato.scrivibile = false;
    await act(async () => { termina({ error: null as unknown }); await expect(lavoro).rejects.toThrow(/conservato/); });
    expect(stato.operazioni.some(o => o.tipo === "insert")).toBe(false);
    expect(stato.remove).not.toHaveBeenCalled();
  });
  it("salva la fonte solo sul campo del template e tenant attuali, preservando posizioni e default", async () => {
    stato.fields = [{ id: "campo1", company_id: companyId, template_id: templateId, nome: "ragione", etichetta: "Impresa", fonte_pos: null, tipo: "testo", segnaposto: "{{ragione}}", opzioni_scelta: null, obbligatorio: false, valore_default: null, ordinamento: 0, created_at: "", posizioni_pdf: [{ pagina: 1, x: .1, y: .1, larghezza: .5, altezza: .1, font_size: 10 }] }];
    const { result } = mostra();
    await act(async () => { await result.current.salvaCampi([{ nome: "ragione", etichetta: "Impresa", fonte_pos: "azienda_ragione_sociale" }]); });
    expect(stato.operazioni).toEqual([expect.objectContaining({ tabella: "documento_template_fields", tipo: "update", valori: { fonte_pos: "azienda_ragione_sociale" }, filtri: [["id", "campo1"], ["company_id", companyId], ["template_id", templateId]] })]);
  });
  it("rifiuta fonti arbitrarie e posizioni su campi esterni senza inviare scritture", async () => {
    const { result } = mostra();
    await act(async () => { await expect(result.current.salvaCampi([{ nome: "ragione", etichetta: "Impresa", fonte_pos: "diagnosi" }])).rejects.toThrow(/non validi/); });
    await act(async () => { await expect(result.current.salvaPosizioni("campo-esterno", [])).rejects.toThrow(/non validi/); });
    expect(stato.operazioni).toEqual([]);
  });
});
