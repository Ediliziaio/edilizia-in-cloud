import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import {Blob as NodeBlob} from "node:buffer";
import {webcrypto} from "node:crypto";
import {describe, expect, it, vi} from "vitest";
import * as formati from "../../../shared/documenti/formati";
import {BUCKET_ANALISI_DOCUMENTI, valutaFile} from "../../../supabase/functions/_shared/storageAmmesso";
import {tipoFileDdt} from "../../../supabase/functions/_shared/tipoFileDdt";

const azienda = "d2000000-0000-4000-a000-000000000002", utente = "1dbe6ceb-6b04-4d43-a617-8a709cb22f07";
const source = ts.createSourceFile("index.ts", readFileSync("supabase/functions/ai-document-analyzer/index.ts", "utf8"), ts.ScriptTarget.ES2022, true);
// Esegue il vero handler con confini storage/DB/provider finti. Nessuna chiamata HTTP o AI.
const code = ts.transpileModule(source.statements.filter(s => !ts.isImportDeclaration(s)).map(s => s.getText(source)).join("\n"), {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None}}).outputText;
function banco(files: Record<string, {size: number; arrayBuffer: () => Promise<ArrayBuffer>}>, cached?: Record<string, unknown>) {
  let handler!: (r: Request) => Promise<Response>;
  const inserti: Record<string, unknown>[] = [], aggiornamenti: Record<string, unknown>[] = [];
  const invoke = vi.fn(async (nome: string, _options?: {body?: Record<string, unknown>}) => ({data: nome === "document-ai-router" ? {doc_type: "ddt", confidence: .9, next_action: {kind: "manual"}} : {}, error: null as null}));
  const download = vi.fn(async (path: string) => ({data: files[path], error: files[path] ? null : {message: "missing"}}));
  const db = {
    storage: {from: () => ({download, upload: vi.fn(async () => ({error: null as null}))})},
    functions: {invoke},
    from: (table: string) => {
      const q = {
        select: () => q, eq: () => q,
        insert: (p: Record<string, unknown>) => { inserti.push(p); return q; },
        update: (p: Record<string, unknown>) => { aggiornamenti.push(p); return q; },
        single: async () => ({data: table === "profiles" ? {company_id: azienda} : {id: "analysis-test"}, error: null as null}),
        maybeSingle: async () => ({data: cached ?? null, error: null as null}),
      }; return q;
    },
  };
  vm.runInNewContext(code, {
    ...formati, BUCKET_ANALISI_DOCUMENTI, valutaFile, tipoFileDdt, crypto: webcrypto, Response, console,
    serve: (fn: typeof handler) => { handler = fn; },
    getCorsHeaders: () => ({}),
    requireAuth: async () => ({userId: utente, supabaseAdmin: db}), requireCompanyAccess: async (): Promise<void> => {}, gateAiPayment: async (): Promise<null> => null,
    jsonResponse: (body: unknown, status: number) => new Response(JSON.stringify(body), {status}),
    errorResponse: (error: string, status: number) => new Response(JSON.stringify({error}), {status}),
    erroreAiPerUtente: (): null => null, erroreDaCorpo: (): null => null,
    controllaDocumento: () => ({valid: true, score: 1, warnings: [] as unknown[]}), statoAnalisi: () => ({mostrato: "success", salvato: "success"}),
    bytesToBase64: (b: ArrayBuffer) => Buffer.from(b).toString("base64"),
  });
  return {inserti, aggiornamenti, download, invoke, call: (params: Record<string, unknown> = {}) => handler(new Request("https://local.test/analyzer", {method: "POST", body: JSON.stringify({storage_bucket: "documenti-smart", storage_path: `${azienda}/ddt.pdf`, file_name: "ddt.pdf", company_id: azienda, ...params})}))};
}
const blob = (s: string) => new NodeBlob([s]);

describe("Smart analyzer: limiti reali e originale", () => {
  it("non aggira il limite PDF rinominando il file e falsificando il MIME", async () => {
    const bytes = new Uint8Array(19 * 1024 * 1024); bytes.set(new TextEncoder().encode("%PDF-1.7"));
    const b = banco({[`${azienda}/ddt.pdf`]: new NodeBlob([bytes])});
    const res = await b.call({file_name: "rinominato.xlsx", mime_type: "application/octet-stream"});
    expect(res.status).toBe(413); expect(b.invoke).not.toHaveBeenCalled(); expect(b.inserti).toHaveLength(0);
  });
  it("un PDF grande resta un PDF rifiutato, anche senza dimensione dichiarata", async () => {
    const bytes = vi.fn();
    const b = banco({[`${azienda}/ddt.pdf`]: {size: 19 * 1024 * 1024, arrayBuffer: bytes}});
    const res = await b.call({file_size: 1});
    expect(res.status).toBe(413); expect((await res.json()).error).toMatch(/18 MB/);
    expect(bytes).not.toHaveBeenCalled(); expect(b.invoke).not.toHaveBeenCalled(); expect(b.inserti).toHaveLength(0);
  });
  it("accetta PDF entro limite e lo classifica senza presumere sia un computo", async () => {
    const b = banco({[`${azienda}/ddt.pdf`]: blob("%PDF-1.7 prova")});
    expect((await b.call()).status).toBe(200);
    expect(b.invoke.mock.calls.map(([name]) => name)).toContain("document-ai-router");
    expect(b.invoke.mock.calls.map(([name]) => name)).not.toContain("computo-ai-extract");
    expect(b.inserti[0].file_size_bytes).toBe(14);
  });
  it("un MIME PDF non guadagna il limite computi cambiando solo nome", async () => {
    const b = banco({[`${azienda}/ddt.pdf`]: {size: 19 * 1024 * 1024, arrayBuffer: vi.fn()}});
    expect((await b.call({file_name: "rinominato.xlsx", mime_type: "application/pdf"})).status).toBe(413);
    expect(b.invoke).not.toHaveBeenCalled();
  });
  it("rifiuta computi nativi oltre 50MiB prima di allocare e invocare parser", async () => {
    const bytes = vi.fn();
    const b = banco({[`${azienda}/ddt.pdf`]: {size: 50 * 1024 * 1024 + 1, arrayBuffer: bytes}});
    expect((await b.call({file_name: "computo.xlsx"})).status).toBe(413);
    expect(bytes).not.toHaveBeenCalled(); expect(b.invoke).not.toHaveBeenCalled();
  });
  it("riserva il percorso da 50MiB ai formati nativi, con revisione del contenuto", async () => {
    const b = banco({[`${azienda}/ddt.pdf`]: new NodeBlob([new Uint8Array(19 * 1024 * 1024)])});
    const res = await b.call({file_name: "computo.xlsx", mime_type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
    expect(res.status).toBe(200);
    expect(b.invoke.mock.calls.map(([name]) => name)).not.toContain("document-ai-router");
    expect(b.invoke.mock.calls.map(([name]) => name)).toContain("computo-ai-extract");
    expect((await res.json()).reasoning).toMatch(/verifica il contenuto/);
  });
  it("conserva originale HEIC e copia JPEG distinti anche nel record persistente", async () => {
    const originale = `${azienda}/originale.heic`, lettura = `${azienda}/lettura.jpg`;
    const b = banco({[originale]: blob("originale"), [lettura]: blob("jpeg")});
    const res = await b.call({storage_path: lettura, file_name: "lettura.jpg", mime_type: "image/jpeg", file_size: 1,
      original_storage_bucket: "documenti-smart", original_storage_path: originale, original_file_name: "originale.heic", original_mime_type: "image/heic", original_file_size: 1});
    const result = await res.json(); expect(res.status).toBe(200);
    expect(b.inserti[0]).toMatchObject({storage_path: originale, file_name: "originale.heic", mime_type: "image/heic", file_size_bytes: 9});
    expect(result.file).toMatchObject({storage_path: originale, size: 9});
    expect(result.structured_fields._document_files.lettura).toMatchObject({storage_path: lettura, mime_type: "image/jpeg", size: 4});
    expect(b.aggiornamenti.find(x => x.structured_fields)).toMatchObject({structured_fields: {_document_files: {originale: {storage_path: originale}, lettura: {storage_path: lettura}}}});
    const digest = await webcrypto.subtle.digest("SHA-256", await blob("originale").arrayBuffer());
    expect(b.inserti[0].sha256_hash).toBe(Buffer.from(digest).toString("hex"));
    expect(b.invoke.mock.calls.find(([name]) => name === "document-ai-router")?.[1]?.body).toMatchObject({storage_path: lettura, file_size: 4, mime_type: "image/jpeg"});
  });
  it("controlla l'azienda anche per l'originale prima di qualsiasi download", async () => {
    const b = banco({});
    const res = await b.call({original_storage_bucket: "documenti-smart", original_storage_path: "e7bc8fd0-fcab-4c02-bcfe-98a1488c3e7e/file.heic"});
    expect(res.status).toBe(403); expect(b.download).not.toHaveBeenCalled(); expect(b.invoke).not.toHaveBeenCalled();
  });
  it("non tenta la lettura AI quando manca il file e non salva record di successo", async () => {
    const b = banco({}); expect((await b.call()).status).toBe(404);
    expect(b.inserti).toHaveLength(0); expect(b.invoke).not.toHaveBeenCalled();
  });
});
