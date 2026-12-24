/// <reference types="node" />
import { Blob as NodeBlob } from "node:buffer";
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const azienda = "d2000000-0000-4000-a000-000000000002";
const altra = "d2000000-0000-4000-a000-000000000003";
const utente = "1dbe6ceb-6b04-4d43-a617-8a709cb22f07";
const max = 18 * 1024 * 1024;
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

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const jpg = new Uint8Array([255, 216, 255, 224, 1]);
const blob = (bytes: string | Uint8Array) => new NodeBlob([typeof bytes === "string" ? bytes : new Uint8Array(bytes)]);
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks();
  stato.authRpc.mockResolvedValue({ data: false, error: null });
  stato.createUserClient.mockReturnValue({ rpc: stato.authRpc });
  stato.handler = null; stato.file = blob("%PDF-1.7 fixture");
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

describe("Classificatore reale: file e isolamento prima dell'AI", () => {
  it("rifiuta 19MiB reali anche se il chiamante dichiara un byte, prima di allocare base64", async () => {
    const bytes = new Uint8Array(max + 1); bytes.set(new TextEncoder().encode("%PDF-1.7"));
    stato.file = blob(bytes); const lettura = vi.spyOn(stato.file, "arrayBuffer");
    expect((await chiama({ file_size: 1 })).status).toBe(413);
    expect(lettura).not.toHaveBeenCalled(); expect(stato.router).not.toHaveBeenCalled();
  }, 30_000);
  it("ricontrolla i byte anche quando la dimensione dello storage non è affidabile", async () => {
    const bytes = new Uint8Array(max + 1); bytes.set(new TextEncoder().encode("%PDF-1.7"));
    stato.file = { size: 8, arrayBuffer: async () => bytes.buffer };
    expect((await chiama({ file_size: 1 })).status).toBe(413);
    expect(stato.router).not.toHaveBeenCalled();
  });
  it.each(["", "<html>non è un PDF</html>"])("rifiuta contenuto vuoto o contraffatto %j prima di chiamare l'AI", async contents => {
    stato.file = blob(contents);
    expect((await chiama({ mime_type: "application/pdf" })).status).toBe(400);
    expect(stato.router).not.toHaveBeenCalled();
  });
  it("riconosce una foto JPEG dai byte anche se nome e MIME dichiarano PDF", async () => {
    stato.file = blob(jpg);
    const result = await chiama({ mime_type: "application/pdf", file_size: 1 });
    expect(result.status).toBe(200); expect(result.body.file).toMatchObject({ mime_type: "image/jpeg", size: jpg.length });
    expect(stato.testo).not.toHaveBeenCalled();
    expect(stato.router.mock.calls[0][0].messages[1].content).toContainEqual({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${Buffer.from(jpg).toString("base64")}` } });
  });
  it("riconosce un PDF dai byte senza inoltrarlo come foto JPEG", async () => {
    const result = await chiama({ mime_type: "image/jpeg", file_size: 1 });
    expect(result.status).toBe(200); expect(result.body.file).toMatchObject({ mime_type: "application/pdf", size: 16 });
    expect(stato.testo).toHaveBeenCalledOnce();
    expect(stato.router.mock.calls[0][0].messages[1].content[1].type).toBe("file");
  });
  it("legge il testo nativo PDF senza chiedere visione del file", async () => {
    stato.testo.mockResolvedValue("TESTO DIGITALE DEL DOCUMENTO");
    const result = await chiama(); expect(result.status).toBe(200);
    expect(stato.router.mock.calls[0][0].messages[1].content[1]).toEqual({ type: "text", text: "TESTO DIGITALE DEL DOCUMENTO" });
  });
  it("non riusa l'identità AI per file diversi della stessa dimensione sullo stesso percorso", async () => {
    stato.file = blob("%PDF-1.7 contenuto A");
    expect((await chiama()).status).toBe(200);
    const prima = stato.router.mock.calls[0][0].idempotencyKey;
    stato.file = blob("%PDF-1.7 contenuto B");
    expect((await chiama()).status).toBe(200);
    expect(stato.router.mock.calls[1][0].idempotencyKey).not.toBe(prima);
  });
  it("riusa l'identità del retry identico mantenendo lo scope di azienda e utente", async () => {
    stato.file = blob("%PDF-1.7 stesso contenuto");
    expect((await chiama()).status).toBe(200);
    expect((await chiama()).status).toBe(200);
    expect(stato.router.mock.calls[1][0].idempotencyKey).toBe(stato.router.mock.calls[0][0].idempotencyKey);
    expect(stato.chiave.mock.calls[0][1]).toEqual(expect.arrayContaining([azienda, utente]));
  });
  it("converte HEIF dai byte anche senza MIME e conserva i metadati dell'originale", async () => {
    const heif = new Uint8Array(24); heif.set(new TextEncoder().encode("ftypmif1heic"), 4); stato.file = blob(heif);
    const result = await chiama({ file_name: "foto.heif", mime_type: "" });
    expect(result.status).toBe(200); expect(stato.heic).toHaveBeenCalledOnce();
    expect(result.body.file).toMatchObject({ mime_type: "image/heic", size: heif.length });
    expect(stato.router.mock.calls[0][0].messages[1].content[1].image_url.url).toContain("data:image/jpeg;base64,");
  });
  it("converte BMP in PNG prima dell'invio e lascia l'originale invariato", async () => {
    const bmp = new Uint8Array([66, 77, 0, 0]); stato.file = blob(bmp);
    const result = await chiama({ file_name: "foto.bmp", mime_type: "image/bmp" });
    expect(result.status).toBe(200); expect(stato.bmp).toHaveBeenCalledOnce();
    expect(result.body.file.mime_type).toBe("image/bmp");
    expect(stato.router.mock.calls[0][0].messages[1].content[1].image_url.url).toContain("data:image/png;base64,");
    expect(bmp).toEqual(new Uint8Array([66, 77, 0, 0]));
  });
  it("se la conversione fallisce non consuma una lettura AI", async () => {
    stato.file = blob(new Uint8Array([66, 77, 0, 0])); stato.bmp.mockRejectedValue(new Error("BMP non leggibile"));
    expect((await chiama({ file_name: "foto.bmp" })).status).toBe(400); expect(stato.router).not.toHaveBeenCalled();
  });
  it("rifiuta una conversione che supera il limite prima dell'AI", async () => {
    stato.file = blob(new Uint8Array([66, 77, 0, 0])); stato.bmp.mockResolvedValue(new Uint8Array(max + 1));
    expect((await chiama({ file_name: "foto.bmp" })).status).toBe(413); expect(stato.router).not.toHaveBeenCalled();
  });
  it("percorso di altra azienda non viene scaricato né letto", async () => {
    expect((await chiama({ storage_path: `${altra}/documento.pdf` })).status).toBe(403);
    expect(stato.download).not.toHaveBeenCalled(); expect(stato.router).not.toHaveBeenCalled();
  });
  it("azienda non autorizzata viene rifiutata prima del download", async () => {
    expect((await chiama({ company_id: altra, storage_path: `${altra}/documento.pdf` })).status).toBe(403);
    expect(stato.download).not.toHaveBeenCalled(); expect(stato.router).not.toHaveBeenCalled();
  });
});


describe("Permessi degli endpoint documentali diretti", () => {
  it.each(["utente_sola_lettura", "utente_bloccato", "e_solo_campo", "utente_e_cliente_esterno"])("nega %s prima del provider e delle scritture", async permesso => {
    stato.authRpc.mockImplementation(async (name: string) => ({data: name === permesso, error: null}));
    const result = await chiama();
    expect(result.status).toBe(403);
    expect(stato.download).not.toHaveBeenCalled(); expect(stato.router).not.toHaveBeenCalled();
    expect(stato.createUserClient.mock.calls[0][2].global.headers.Authorization).toBe("Bearer user-test-token");
  });
  it.each([{data: null, error: {message: "offline"}}, {data: null, error: null}, {data: "false", error: null}])("non autorizza con risposta permessi non verificabile %j", async risposta => {
    stato.authRpc.mockResolvedValue(risposta);
    expect((await chiama()).status).toBe(503);
    expect(stato.download).not.toHaveBeenCalled(); expect(stato.router).not.toHaveBeenCalled();
  });
  it("richiede un JWT utente anche quando il controllo di autenticazione superiore è simulato", async () => {
    expect((await chiama({}, null)).status).toBe(401);
    expect(stato.authRpc).not.toHaveBeenCalled();
  });
});
