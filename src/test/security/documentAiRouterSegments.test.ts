/// <reference types="node" />
import { PDFDocument } from "pdf-lib";
import { Blob as NodeBlob } from "node:buffer";
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const azienda = "d2000000-0000-4000-a000-000000000002";
const utente = "1dbe6ceb-6b04-4d43-a617-8a709cb22f07";

const stato = vi.hoisted(() => ({
  authRpc: vi.fn(), createUserClient: vi.fn(),
  handler: null as null | ((req: Request) => Promise<Response>),
  file: null as unknown as { size: number; arrayBuffer(): Promise<ArrayBuffer> },
  download: vi.fn(), router: vi.fn(), accesso: vi.fn(), testo: vi.fn(), chiave: vi.fn(), heic: vi.fn(), bmp: vi.fn(),
}));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: (...args: unknown[]) => stato.createUserClient(...args) }));
vi.mock("../../../supabase/functions/_shared/auth.ts", () => ({
  requireAuth: async () => ({ userId: utente, supabaseAdmin: { storage: { from: () => ({ download: stato.download }) } } }),
  requireCompanyAccess: (...args: unknown[]) => stato.accesso(...args),
}));
vi.mock("../../../supabase/functions/_shared/headers.ts", () => ({
  getCorsHeaders: () => ({}),
  jsonResponse: (body: unknown, status = 200) => new Response(JSON.stringify(body), { status }),
  errorResponse: (message: string, status = 500) => new Response(JSON.stringify({ error: message }), { status }),
}));
vi.mock("../../../supabase/functions/_shared/aiRouter.ts", () => ({ aiRouterComplete: (...args: unknown[]) => stato.router(...args) }));
vi.mock("../../../supabase/functions/_shared/directAiLedger.ts", () => ({ buildStableAiIdempotencyKey: (...args: unknown[]) => stato.chiave(...args) }));
vi.mock("../../../supabase/functions/_shared/documentoTestoPrima.ts", () => ({ testoDentroIlPdf: (...args: unknown[]) => stato.testo(...args) }));
vi.mock("../../../supabase/functions/_shared/conversioneHeic.ts", () => ({ heicInJpeg: (...args: unknown[]) => stato.heic(...args) }));
vi.mock("../../../supabase/functions/_shared/conversioneBmp.ts", () => ({ bmpInPng: (...args: unknown[]) => stato.bmp(...args) }));
vi.mock("../../../supabase/functions/_shared/erroriAi.ts", () => ({ erroreAiPerUtente: (): null => null, letturaNonRiuscita: () => ({ body: { error: "Lettura non riuscita" }, status: 502 }) }));

vi.mock("https://esm.sh/pdf-lib@1.17.1", async () => await import("pdf-lib"));

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const jpg = new Uint8Array([255, 216, 255, 224, 1]);
const blob = (bytes: string | Uint8Array) => new NodeBlob([typeof bytes === "string" ? bytes : new Uint8Array(bytes)]);
beforeEach(async () => {
  vi.resetModules(); vi.clearAllMocks();
  stato.authRpc.mockResolvedValue({ data: false, error: null });
  stato.createUserClient.mockReturnValue({ rpc: stato.authRpc });
  stato.handler = null;
  const pdf = await PDFDocument.create(); for (let i=0; i<4; i++) pdf.addPage().drawText(`Physical page ${i+1}`);
  stato.file = blob(await pdf.save());
  stato.accesso.mockImplementation(async (_db: unknown, _user: string, company: string) => {
    if (company !== azienda) throw new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 });
  });
  stato.download.mockImplementation(async () => ({ data: stato.file, error: null }));
  stato.router.mockResolvedValue({ content: '{"doc_type":"ddt","confidence":0.9,"key_fields":{}}', modelUsed: "test", totalTokens: 5, costRealEur: 0.01, costBilledEur: 0.02 });
  stato.testo.mockResolvedValue(null); stato.chiave.mockImplementation(async (_prefix: string, parts: unknown[]) => JSON.stringify(parts));
  stato.heic.mockResolvedValue(jpg); stato.bmp.mockResolvedValue(png);
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("Deno", { env: { get: (name: string) => name === "SUPABASE_URL" ? "https://local.test" : "public-anon-test" }, serve: (handler: typeof stato.handler) => { stato.handler = handler; } });
});
afterEach(() => vi.unstubAllGlobals());
async function chiama(extra: Record<string, unknown> = {}, authorization: string | null = "Bearer user-test-token") {
  await import("../../../supabase/functions/document-ai-router/index.ts");
  const response = await stato.handler!(new Request("https://local.test/classifier", { method: "POST", headers: authorization ? { Authorization: authorization } : {}, body: JSON.stringify({
    storage_bucket: "documenti-smart", storage_path: `${azienda}/documento.pdf`, file_name: "documento.pdf", company_id: azienda, ...extra,
  }) }));
  return { status: response.status, body: await response.json() };
}

describe("Router PDF misti: contratto di revisione prima dei parser", () => {
  const segment = (start_page: number, end_page: number, doc_type = "ddt") => ({ start_page, end_page, doc_type, confidence: 0.95, label: "Documento" });
  function risposta(document_segments?: unknown) {
    stato.router.mockResolvedValue({ content: JSON.stringify({doc_type: "ddt", confidence: .95, key_fields: {numero_ddt: "NON AGGREGARE"}, ...(document_segments === undefined ? {} : {document_segments})}), modelUsed: "test" });
  }
  it("ferma due DDT distinti senza confondere stesso tipo e stesso documento", async () => {
    risposta({multiple_documents: true, uncertain: false, segments: [segment(1,2), segment(3,4)]});
    const {body} = await chiama();
    expect(body.next_action.kind).toBe("manual"); expect(body.doc_type).toBe("altro");
    expect(body.key_fields.numero_ddt).toBeUndefined();
    expect(body.key_fields._document_segments).toMatchObject({requires_human_decision: true, original_preserved: true, automatic_merge_allowed: false, original: {page_count: 4, storage_path: `${azienda}/documento.pdf`}});
    expect(body.document_segments).toEqual(body.key_fields._document_segments);
    expect(stato.router).toHaveBeenCalledOnce();
  }, 30_000);
  it("conserva l'autoflow di un solo documento multipagina verificato", async () => {
    risposta({multiple_documents: false, uncertain: false, segments: [segment(1,4)]});
    const {body} = await chiama();
    expect(body.next_action.kind).toBe("autoflow"); expect(body.doc_type).toBe("ddt");
    expect(body.document_segments).toMatchObject({requires_human_decision: false, status: "single_document"});
    expect(stato.router).toHaveBeenCalledOnce();
  });
  it("non interpreta l'assenza del contratto come unione autorizzata di quattro pagine", async () => {
    risposta(); const {body} = await chiama();
    expect(body.next_action.kind).toBe("manual");
    expect(body.document_segments.issues).toContain("segmentation_missing");
  });
  it("mantiene la compatibilità del singolo PDF e non accetta flag riservati dal modello", async () => {
    const pdf = await PDFDocument.create(); pdf.addPage(); stato.file = blob(await pdf.save());
    stato.router.mockResolvedValue({content: JSON.stringify({doc_type: "ddt", confidence: .9, key_fields: {_document_segments: {requires_human_decision:false}, _analysis_claim: "injected", _analysis_metrics: {classifier_cost_eur: 0}}})});
    const {body} = await chiama(); expect(body.next_action.kind).toBe("autoflow");
    expect(body.key_fields._document_segments).toBeUndefined();
    expect(body.key_fields._analysis_claim).toBeUndefined(); expect(body.key_fields._analysis_metrics).toBeUndefined();
    expect(body.file.pages_count).toBe(1);
  });
  it("mantiene i byte originali e non chiama salvataggi o funzioni di estrazione", async () => {
    risposta({multiple_documents: true, uncertain: false, segments: [segment(1,2), segment(3,4,"fattura")]});
    const originalBytes = Buffer.from(await stato.file.arrayBuffer());
    const {body} = await chiama();
    expect(body.file.size).toBe(originalBytes.length);
    expect(body.document_segments.original.sha256).toBe(Buffer.from(await webcrypto.subtle.digest("SHA-256", originalBytes)).toString("hex"));
    expect(Buffer.from(await stato.file.arrayBuffer())).toEqual(originalBytes);
    expect(stato.download).toHaveBeenCalledOnce(); expect(stato.router).toHaveBeenCalledOnce();
  });
  it("ferma range sovrapposti o fuori pagina e non espone payload del modello", async () => {
    risposta({multiple_documents: false, uncertain: false, segments: [{...segment(1,5), storage_path: "other/attack", next_action: {kind: "autoflow"}}]});
    const {body} = await chiama();
    expect(body.next_action.kind).toBe("manual");
    expect(body.document_segments.segments).toEqual([]);
    expect(JSON.stringify(body.document_segments)).not.toContain("other/attack");
  });
});
