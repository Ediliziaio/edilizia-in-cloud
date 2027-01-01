import { statoAnalisi } from "../../../supabase/functions/_shared/controlliDocumento.ts";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { Blob as NodeBlob } from "node:buffer";
import { webcrypto } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { erroreAiPerUtente, erroreDaCorpo } from "../../../supabase/functions/_shared/erroriAi";
import * as formati from "../../../shared/documenti/formati";
import { BUCKET_ANALISI_DOCUMENTI, valutaFile } from "../../../supabase/functions/_shared/storageAmmesso";
import { richiedeRevisioneSegmenti, valutaSegmentazioneDocumento } from "../../../shared/documenti/segmentazione";
import { propostaSenzaImporti, SPIEGAZIONE_SENZA_IMPORTI } from "../../../shared/documenti/proposteOrdine";
import { tipoFileDdt } from "../../../supabase/functions/_shared/tipoFileDdt";

type Row = Record<string, unknown>;
const company = "d2000000-0000-4000-a000-000000000002", user = "1dbe6ceb-6b04-4d43-a617-8a709cb22f07";
const analysisId = "a2000000-0000-4000-a000-000000000001";
const epoch = Date.parse("2026-11-30T10:00:00.000Z");
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
function bench() {
  let handler!: (r: Request) => Promise<Response>, now = epoch, sequence = 0;
  const rows: Row[] = [], writes: Row[] = [];
  let visibleToUser = true, onlyRead = false, permissionError = false, blocked = false, fieldOnly = false, portalCustomer = false;
  let failure: string | null = null;
  const routerEntered = deferred<void>(), releaseRouter = deferred<void>();
  let blockRouter = false;
  let routerData: Row = { doc_type: "ddt", confidence: .9, next_action: { kind: "manual" }, key_fields: { mittente: "Fornitore" } };
  let routerError: unknown = null, parserError: unknown = null, proposte: Row[] = [], lettore: Row = {};
  const invoke = vi.fn(async (name: string, _opzioni?: { body?: Row }) => {
    if (name === "document-ai-router") {
      routerEntered.resolve();
      if (blockRouter) await releaseRouter.promise;
      return { data: routerData, error: routerError };
    }
    if (name === "ddt-ai-extract") return { data: {}, error: parserError };
    if (name === "ai-listino-extract") return { data: lettore, error: parserError };
    return { data: { suggestions: proposte }, error: null as null };
  });
  const download = vi.fn(async () => ({ data: new NodeBlob(["%PDF-1.7 local"]), error: null as null }));
  const paymentGate = vi.fn(async () => null);
  const permissionCheck = vi.fn(async (name: string) => ({ data: name === "utente_sola_lettura" ? onlyRead : name === "utente_bloccato" ? blocked : name === "utente_e_cliente_esterno" ? portalCustomer : fieldOnly, error: permissionError ? { message: "unavailable" } : null }));
  const db = {
    rpc: permissionCheck,
    functions: { invoke },
    storage: { from: () => ({ download, upload: async () => ({ error: null as null }) }) },
    from: (table: string) => {
      const filters: [string, unknown][] = []; let mode = "read", payload: Row = {};
      const execute = async () => {
        if (table === "profiles") return { data: { company_id: company }, error: null as null };
        if (failure === "read" && mode === "read") return { data: null as null, error: { message: "db unavailable" } };
        if (failure === "write" && mode !== "read") return { data: null as null, error: { message: "db unavailable" } };
        if (mode === "insert") {
          if (rows.some(r => r.company_id === payload.company_id && r.sha256_hash === payload.sha256_hash)) return { data: null as null, error: { code: "23505", message: "duplicate key" } };
          const row = { ...payload, id: `a2000000-0000-4000-a000-${String(++sequence).padStart(12, "0")}`, updated_at: new Date(now + sequence).toISOString() }; rows.push(row); writes.push({ ...payload });
          return { data: { ...row }, error: null as null };
        }
        const row = rows.find(r => filters.every(([k, v]) => (k === "structured_fields->>_analysis_claim" ? (r.structured_fields as Row | undefined)?._analysis_claim : r[k]) === v));
        if (!row) return { data: null as null, error: null as null };
        if (mode === "update") { Object.assign(row, payload, { updated_at: new Date(now + ++sequence).toISOString() }); writes.push({ ...payload }); }
        return { data: { ...row }, error: null as null };
      };
      const query = {
        select: (_s?: string) => query,
        eq: (k: string, v: unknown) => { filters.push([k, v]); return query; },
        insert: (p: Row) => { mode = "insert"; payload = p; return query; },
        update: (p: Row) => { mode = "update"; payload = p; return query; },
        single: execute, maybeSingle: execute,
        then: (resolve: (r: unknown) => unknown, reject?: (e: unknown) => unknown) => execute().then(resolve, reject),
      }; return query;
    },
  };
  const source = ts.createSourceFile("index.ts", readFileSync("supabase/functions/ai-document-analyzer/index.ts", "utf8"), ts.ScriptTarget.ES2022, true);
  const code = ts.transpileModule(source.statements.filter(s => !ts.isImportDeclaration(s)).map(s => s.getText(source)).join("\n"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  class Clock extends Date { static now() { return now; } }
  vm.runInNewContext(code, {
    ...formati, BUCKET_ANALISI_DOCUMENTI, valutaFile, tipoFileDdt, richiedeRevisioneSegmenti, propostaSenzaImporti, crypto: webcrypto, Response, console, Date: Clock,
    Deno: { env: { get: () => "local-test-config" } },
    createClient: () => ({ rpc: permissionCheck, from: (table: string) => visibleToUser ? db.from(table) : { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null as null, error: null as null }) }) }) }) } }),
    serve: (fn: typeof handler) => { handler = fn; }, getCorsHeaders: () => ({}),
    requireAuth: async () => ({ userId: user, supabaseAdmin: db }), requireCompanyAccess: async () => {}, gateAiPayment: paymentGate,
    jsonResponse: (body: unknown, status: number, headers?: HeadersInit) => new Response(JSON.stringify(body), { status, headers }),
    errorResponse: (error: string, status: number) => new Response(JSON.stringify({ error }), { status }),
    erroreAiPerUtente, erroreDaCorpo,
    controllaDocumento: () => ({ valid: true, score: 1, warnings: [] as unknown[] }), statoAnalisi,
    bytesToBase64: (b: ArrayBuffer) => Buffer.from(b).toString("base64"),
  });
  const call = (companyId = company, cachedOnlyId?: string, extra: Row = {}) => handler(new Request("https://local.test/analyzer", { method: "POST", body: JSON.stringify({ storage_bucket: "documenti-smart", storage_path: `${companyId}/ddt.pdf`, file_name: "ddt.pdf", company_id: companyId, ...(cachedOnlyId ? { cached_only_analysis_id: cachedOnlyId } : {}), ...extra }) }));
  const readOnly = (id: string) => handler(new Request("https://local.test/analyzer", { method: "POST", body: JSON.stringify({ company_id: company, cached_only_analysis_id: id }) }));
  return { call, readOnly, permissionCheck, setReadOnly: (value: boolean) => { onlyRead = value; }, blockUser: () => { blocked = true; }, fieldOnlyUser: () => { fieldOnly = true; }, portalCustomerUser: () => { portalCustomer = true; }, failPermission: () => { permissionError = true; }, download, paymentGate, hideFromUser: () => { visibleToUser = false; }, rows, writes, invoke, routerEntered: routerEntered.promise, release: () => releaseRouter.resolve(), block: () => { blockRouter = true; }, advance: (ms: number) => { now += ms; }, fail: (f: string | null) => { failure = f; }, router: (data: Row, error: unknown = null) => { routerData = data; routerError = error; }, parserError: (e: unknown) => { parserError = e; }, linker: (righe: Row[]) => { proposte = righe; }, lettore: (data: Row) => { lettore = data; } };
}

describe("Analyzer: claim atomico e concorrenza senza chiamate reali", () => {
  it("due richieste simultanee su file nuovo hanno un solo worker, l'altra riceve202", async () => {
    const b = bench(); b.block(); const first = b.call(); await b.routerEntered;
    // La prima richiesta deve restare sospesa fino alla risposta della seconda, anche sotto carico.
    const second = await b.call().finally(b.release);
    const completed = await first;
    expect(second.status).toBe(202); expect(await second.json()).toMatchObject({ analysis_id: analysisId, status: "processing", retry_after_seconds: 3 });
    expect(second.headers.get("Retry-After")).toBe("3"); expect(completed.status).toBe(200);
    expect(b.invoke.mock.calls.filter(([name]) => name === "document-ai-router")).toHaveLength(1); expect(b.rows).toHaveLength(1);
  });
  it("retry di risultato completato legge cache senza altri provider", async () => {
    const b = bench(); expect((await b.call()).status).toBe(200); const count = b.invoke.mock.calls.length;
    const retry = await b.call(); expect(retry.status).toBe(200); expect(await retry.json()).toMatchObject({ cached: true, status: "success" }); expect(b.invoke).toHaveBeenCalledTimes(count);
  });
  it("processing scaduto richiede riconciliazione, non ruba il worker né ripeteAI", async () => {
    const b = bench(); b.block(); const first = b.call(); await b.routerEntered; b.advance(6 * 60_000);
    // La prima richiesta deve restare sospesa fino alla risposta della seconda, anche sotto carico.
    const second = await b.call().finally(b.release);
    const completed = await first;
    expect(second.status).toBe(409); expect(await second.json()).toMatchObject({ code: "analysis_reconciliation_required", analysis_id: analysisId });
    expect(completed.status).toBe(200); expect(b.invoke.mock.calls.filter(([n]) => n === "document-ai-router")).toHaveLength(1);
  });
  it("erroreDB nella lettura non avvia AI né sovrascrive righe", async () => {
    const b = bench(); b.fail("read"); const response = await b.call(); expect(response.status).toBe(503); expect(b.invoke).not.toHaveBeenCalled(); expect(b.rows).toHaveLength(0);
  });
  it("worker che perde updated_at non sovrascrive un risultato nuovo e non chiama linker", async () => {
    const b = bench(); b.block(); const first = b.call(); await b.routerEntered;
    Object.assign(b.rows[0], { updated_at: "2026-11-30T10:01:00.000Z", status: "success", structured_fields: { authoritative: true } });
    b.release(); const response = await first;
    expect(response.status).toBe(409); expect(b.rows[0].structured_fields).toEqual({ authoritative: true }); expect(b.invoke.mock.calls.map(([name]) => name)).not.toContain("document-ai-linker");
  });
  it("salvataggio fallito non viene dichiarato riuscito e non avvia linker", async () => {
    const b = bench(); b.block(); const first = b.call(); await b.routerEntered; b.fail("write"); b.release(); const response = await first;
    expect(response.status).toBe(503); expect(b.rows[0].status).toBe("processing"); expect(b.invoke.mock.calls.map(([n]) => n)).not.toContain("document-ai-linker");
  });
});

const routed = { doc_type: "ddt", confidence: .9, next_action: { kind: "autoflow", autoflow_function: "ddt-ai-extract" }, key_fields: {} };
const uncertainSegments = { version: 1, status: "human_review_required", requires_human_decision: true, original: {}, segments: [] as unknown[], issues: ["multiple_documents"] };
describe("Analyzer: retry, isolamento e PDF multipli", () => {
  it("due INSERT concorrenti convergono sulla riga unica invece di dare500", async () => {
    const b = bench(); b.block(); const pending = [b.call(), b.call()]; await b.routerEntered;
    // Lascia risolvere anche il ramo che perde l'INSERT, senza sbloccare il provider.
    const waiting = await Promise.race(pending); b.release(); const results = await Promise.all(pending);
    expect(waiting.status).toBe(202); expect(results.map(r => r.status).sort()).toEqual([200, 202]);
    expect(b.rows).toHaveLength(1); expect(b.invoke.mock.calls.filter(([n]) => n === "document-ai-router")).toHaveLength(1);
  });
  it("retry concorrenti di failed hanno un solo vincitore CAS", async () => {
    const b = bench(); await b.call(); Object.assign(b.rows[0], { status: "failed" }); b.block();
    const pending = [b.call(), b.call()]; await b.routerEntered; const waiting = await Promise.race(pending); b.release();
    expect(waiting.status).toBe(202); expect((await Promise.all(pending)).map(r => r.status).sort()).toEqual([200, 202]);
    expect(b.invoke.mock.calls.filter(([n]) => n === "document-ai-router")).toHaveLength(2);
  });
  it("stessi byte in aziende differenti non condividono cache o blocco", async () => {
    const b = bench(); expect((await b.call()).status).toBe(200);
    expect((await b.call("e7bc8fd0-fcab-4c02-bcfe-98a1488c3e7e")).status).toBe(200);
    expect(b.rows).toHaveLength(2); expect(b.invoke.mock.calls.filter(([n]) => n === "document-ai-router")).toHaveLength(2);
  });
  it("timeout trasporto richiede riconciliazione e retry non ripete la chiamata", async () => {
    const b = bench(); b.router({}, { message: "request timed out" });
    const first = await b.call(); expect(first.status).toBe(409); expect(await first.json()).toMatchObject({ code: "analysis_reconciliation_required" });
    expect(b.rows[0]).toMatchObject({ status: "processing", error_message: "analysis_outcome_uncertain" });
    expect((await b.call()).status).toBe(409); expect(b.invoke).toHaveBeenCalledTimes(1);
  });
  it("esito incerto: solo la ripetizione chiesta dalla persona riparte, una volta sola anche con due clic", async () => {
    const b = bench(); b.router(routed); b.parserError({ message: "request timed out" });
    expect((await b.call()).status).toBe(409); expect((await b.call()).status).toBe(409);
    b.parserError(null); b.block();
    const ripeti = () => b.call(company, undefined, { ripeti_esito_incerto: true });
    const pending = [ripeti(), ripeti()]; await b.routerEntered; const attesa = await Promise.race(pending); b.release();
    expect(attesa.status).toBe(202); expect((await Promise.all(pending)).map(r => r.status).sort()).toEqual([200, 202]);
    expect(b.invoke.mock.calls.filter(([n]) => n === "document-ai-router")).toHaveLength(2); expect(b.rows).toHaveLength(1);
  });
  it("la ripetizione non scavalca un lavoro vivo, la sola lettura né un risultato pronto", async () => {
    const b = bench(); const ripeti = () => b.call(company, undefined, { ripeti_esito_incerto: true });
    b.block(); const first = b.call(); await b.routerEntered;
    expect((await ripeti()).status).toBe(202); b.release(); await first;
    const chiamate = b.invoke.mock.calls.length;
    expect(await (await ripeti()).json()).toMatchObject({ cached: true });
    Object.assign(b.rows[0], { status: "processing", error_message: "analysis_outcome_uncertain" }); b.setReadOnly(true);
    expect((await ripeti()).status).toBe(403); expect(b.invoke).toHaveBeenCalledTimes(chiamate);
  });
  it("un listino letto a metà si mostra con l'avviso ma non resta salvato come riuscito", async () => {
    const b = bench(); b.router({ ...routed, doc_type: "listino", next_action: { kind: "autoflow", autoflow_function: "ai-listino-extract" } });
    b.lettore({ rows: [{ code: "A" }], confidence: 90, lettura: { pagine_mancanti: [7, 8], pagine_parziali: [3] } });
    const primo = await (await b.call()).json();
    expect(primo).toMatchObject({ status: "review_required", structured_fields: { rows: [{ code: "A" }], lettura: { pagine_mancanti: [7, 8] } } });
    expect(JSON.stringify(primo.validation.warnings)).toContain("controlla le pagine 3, 7, 8");
    expect(b.rows[0]).toMatchObject({ status: "failed", error_message: expect.stringContaining("incompleta") });
    const inviato = b.invoke.mock.calls.find(([n]) => n === "ai-listino-extract")![1]!.body!;
    expect(Number(inviato.tempo_ms)).toBeLessThanOrEqual(130_000);
    b.lettore({ rows: [{ code: "A" }, { code: "B" }], confidence: 90, lettura: { pagine_mancanti: [], pagine_parziali: [] } });
    expect(await (await b.call()).json()).toMatchObject({ status: "success" });
    expect(await (await b.call()).json()).toMatchObject({ cached: true, status: "success" });
  });
  it("timeout parser non diventa failed riciclabile con un nuovo addebito", async () => {
    const b = bench(); b.router(routed); b.parserError({ message: "request timed out" });
    expect((await b.call()).status).toBe(409); expect((await b.call()).status).toBe(409);
    expect(b.invoke.mock.calls.map(([n]) => n)).toEqual(["document-ai-router", "ddt-ai-extract"]);
  });
  it("codice upstream esito_incerto non viene reso retryabile come failed", async () => {
    const b = bench(); b.router({}, { context: new Response(JSON.stringify({ code: "esito_incerto", error: "Esito non certo" }), { status: 409 }) });
    expect((await b.call()).status).toBe(409); expect((await b.call()).status).toBe(409);
    expect(b.rows[0]).toMatchObject({ status: "processing", error_message: "analysis_outcome_uncertain" }); expect(b.invoke).toHaveBeenCalledTimes(1);
  });
  it("perdita versione durante classificazione impedisce anche il parser a costo", async () => {
    const b = bench(); b.router(routed); b.block(); const pending = b.call(); await b.routerEntered;
    Object.assign(b.rows[0], { updated_at: "2026-11-30T10:01:00.000Z", structured_fields: { corrected: true } });
    b.release(); expect((await pending).status).toBe(409); expect(b.invoke.mock.calls.map(([n]) => n)).toEqual(["document-ai-router"]);
    expect(b.rows[0].structured_fields).toEqual({ corrected: true });
  });
  it("blocco pagamento noto conserva errore402 e retry esplicito funzionante", async () => {
    const b = bench(); b.router({}, { context: new Response(JSON.stringify({ code: "insufficient_credits", error: "Saldo insufficiente" }), { status: 402 }) });
    expect((await b.call()).status).toBe(402); expect(b.rows[0].status).toBe("failed");
    b.router({ doc_type: "ddt", next_action: { kind: "manual" } }); expect((await b.call()).status).toBe(200);
  });
  it("flag PDF misto ferma parser e linker anche se router proponeautoflow", async () => {
    const b = bench(); b.router({ ...routed, key_fields: { _document_segments: uncertainSegments } });
    const response = await b.call(), payload = await response.json();
    expect(response.status).toBe(200); expect(payload).toMatchObject({ status: "review_required", parser_used: "router_only", validation: { valid: false } });
    expect(payload.validation.warnings).toContainEqual(expect.objectContaining({ code: "document_segments_review_required" }));
    expect(payload.structured_fields._document_segments).toEqual(uncertainSegments);
    expect(b.invoke.mock.calls.map(([n]) => n)).toEqual(["document-ai-router"]);
    const cached = await (await b.call()).json(); expect(cached).toMatchObject({ cached: true, status: "review_required", structured_fields: { _document_segments: uncertainSegments } });
  });
  it("cache legacy success con flag revisione non torna come successo pronto", async () => {
    const b = bench(); await b.call(); Object.assign(b.rows[0], { status: "success", structured_fields: { _document_segments: uncertainSegments } });
    const count = b.invoke.mock.calls.length; const cached = await (await b.call()).json();
    expect(cached).toMatchObject({ cached: true, status: "review_required", validation: { valid: false } }); expect(b.invoke).toHaveBeenCalledTimes(count);
  });
  it("singolo documento validato mantiene parser e linker normali", async () => {
    const b = bench(); b.router({ ...routed, key_fields: { _document_segments: valutaSegmentazioneDocumento({
      proposta: { multiple_documents: false, uncertain: false, segments: [{ start_page: 1, end_page: 1, doc_type: "ddt", confidence: .95, label: "DDT" }] },
      originale: { page_count: 1, storage_bucket: "documenti-smart", storage_path: `${company}/ddt.pdf`, file_name: "ddt.pdf", sha256: "a".repeat(64) },
      tipiConsentiti: ["ddt"], tipoClassificato: "ddt",
    }) } });
    const response = await b.call(); expect(response.status).toBe(200);
    expect((await response.json()).structured_fields._document_segments).toMatchObject({ status: "single_document", requires_human_decision: false });
    expect(b.invoke.mock.calls.map(([n]) => n)).toEqual(["document-ai-router", "ddt-ai-extract", "document-ai-linker"]);
  });
  it("nell'archivio, che legge tutto l'ufficio, le proposte entrano senza il totale degli ordini", async () => {
    const b = bench(); const resto = { entity_table: "purchase_orders", entity_id: "PO-A", scores: { combined: .91 }, rank: 1 };
    b.linker([{ ...resto, label: "OdA PO-A · Fornitore · €2005,05", summary: { oda_number: "PO-A", supplier_name: "Fornitore", total_eur: 2005.05, status: "inviato" }, reasoning: "Vale 2005,05 euro, come il documento." }]);
    expect((await b.call()).status).toBe(200);
    expect(b.rows[0].related_entities).toEqual([{ ...resto, label: "OdA PO-A · Fornitore", summary: { oda_number: "PO-A", supplier_name: "Fornitore", total_eur: null, status: "inviato" }, reasoning: SPIEGAZIONE_SENZA_IMPORTI }]);
  });
});

describe("Analyzer cached-only: nessun riavvio dopo il polling", () => {
  it("accetta lettura del solo ID senza richiedere file o dati di upload", async () => {
    const b = bench(); await b.call(); const count = b.download.mock.calls.length;
    const result = await b.readOnly(analysisId); expect(result.status).toBe(200); expect(await result.json()).toMatchObject({ cached: true });
    expect(b.download).toHaveBeenCalledTimes(count);
  });
  it("ID invalido non cade sul normale flusso a pagamento", async () => {
    const b = bench(); expect((await b.readOnly("not-an-uuid")).status).toBe(400);
    expect(b.invoke).not.toHaveBeenCalled(); expect(b.download).not.toHaveBeenCalled(); expect(b.paymentGate).not.toHaveBeenCalled();
  });
  it("risultato pronto ritorna200cached senza storage o provider", async () => {
    const b = bench(); await b.call(); const calls = b.invoke.mock.calls.length, writes = b.writes.length, downloads = b.download.mock.calls.length, gates = b.paymentGate.mock.calls.length;
    const response = await b.call(company, analysisId);
    expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ cached: true, analysis_id: analysisId });
    expect(b.invoke).toHaveBeenCalledTimes(calls); expect(b.writes).toHaveLength(writes);
    expect(b.download).toHaveBeenCalledTimes(downloads); expect(b.paymentGate).toHaveBeenCalledTimes(gates);
  });
  it("ready->failed tra polling e richiesta finale non riavvia AI", async () => {
    const b = bench(); await b.call(); b.rows[0].status = "failed"; const calls = b.invoke.mock.calls.length, writes = b.writes.length, downloads = b.download.mock.calls.length, gates = b.paymentGate.mock.calls.length;
    const response = await b.call(company, analysisId);
    expect(response.status).toBe(409); expect(await response.json()).toMatchObject({ code: "analysis_not_ready", status: "failed" });
    expect(b.invoke).toHaveBeenCalledTimes(calls); expect(b.writes).toHaveLength(writes);
    expect(b.download).toHaveBeenCalledTimes(downloads); expect(b.paymentGate).toHaveBeenCalledTimes(gates);
  });
  it("ready->deleted non crea una nuova analisi", async () => {
    const b = bench(); await b.call(); b.rows.splice(0); const calls = b.invoke.mock.calls.length;
    expect((await b.call(company, analysisId)).status).toBe(404); expect(b.rows).toHaveLength(0); expect(b.invoke).toHaveBeenCalledTimes(calls);
  });
  it("ID di un'altra azienda resta non visibile senza usare service-role", async () => {
    const b = bench(); await b.call(); b.rows[0].company_id = "e7bc8fd0-fcab-4c02-bcfe-98a1488c3e7e";
    const calls = b.invoke.mock.calls.length;
    expect((await b.call(company, analysisId)).status).toBe(404); expect(b.invoke).toHaveBeenCalledTimes(calls);
  });
  it("RLS può negare un documento della stessa azienda senza fallback privilegiato", async () => {
    const b = bench(); await b.call(); b.hideFromUser(); const calls = b.invoke.mock.calls.length;
    expect((await b.call(company, analysisId)).status).toBe(404); expect(b.invoke).toHaveBeenCalledTimes(calls);
  });
  it("processing risponde202 mentre failed/pending danno409 senza claim", async () => {
    const b = bench(); await b.call(); const calls = b.invoke.mock.calls.length, writes = b.writes.length;
    b.rows[0].status = "processing"; expect((await b.call(company, analysisId)).status).toBe(202);
    b.rows[0].status = "pending"; expect((await b.call(company, analysisId)).status).toBe(409);
    expect(b.invoke).toHaveBeenCalledTimes(calls); expect(b.writes).toHaveLength(writes);
  });
});

describe("Analyzer: barriera di concorrenza locale su100richieste", () => {
  it("100upload identici producono1worker e99risposte202, poi solo cache", async () => {
    const started = performance.now(), b = bench(); b.router(routed); b.block();
    const received: Response[] = [];
    const requests = Array.from({ length: 100 }, () => b.call().then(response => { received.push(response); return response; }));
    try {
      await b.routerEntered;
      // Il provider resta bloccato: le altre99 devono terminare autonomamente.
      await expect.poll(() => received.length, { timeout: 3000 }).toBe(99);
      expect(received.every(r => r.status === 202)).toBe(true);
      expect(b.rows).toHaveLength(1); expect(b.rows[0].status).toBe("processing");
      expect(b.invoke.mock.calls.map(([name]) => name)).toEqual(["document-ai-router"]);
    } finally { b.release(); }
    const responses = await Promise.all(requests);
    expect(responses.filter(r => r.status === 200)).toHaveLength(1);
    expect(responses.filter(r => r.status === 202)).toHaveLength(99);
    expect(b.rows).toHaveLength(1); expect(b.rows[0].status).toBe("success");
    expect(b.invoke.mock.calls.map(([name]) => name)).toEqual(["document-ai-router", "ddt-ai-extract", "document-ai-linker"]);
    const calls = b.invoke.mock.calls.length, downloads = b.download.mock.calls.length;
    const cached = await b.readOnly(analysisId);
    expect(cached.status).toBe(200); expect(await cached.json()).toMatchObject({ cached: true, analysis_id: analysisId });
    expect(b.invoke).toHaveBeenCalledTimes(calls); expect(b.download).toHaveBeenCalledTimes(downloads);
    console.info(JSON.stringify({ simulation: "analyzer-same-tenant", concurrentRequests: 100, workers: 1, accepted202: 99,
      routerCalls: 1, parserCalls: 1, cachedOnlyProviderCalls: 0, elapsedLocalMs: Math.round(performance.now() - started) }));
  });
  it("50+50upload stessi byte in2aziende attivano2worker indipendenti e98risposte202", async () => {
    const started = performance.now(), b = bench(), otherCompany = "e7bc8fd0-fcab-4c02-bcfe-98a1488c3e7e";
    b.router(routed); b.block(); const received: Response[] = [];
    const requests = Array.from({ length: 100 }, (_, i) => b.call(i < 50 ? company : otherCompany).then(response => { received.push(response); return response; }));
    try {
      await b.routerEntered;
      await expect.poll(() => received.length, { timeout: 3000 }).toBe(98);
      expect(received.every(r => r.status === 202)).toBe(true);
      expect(b.rows).toHaveLength(2); expect(b.rows.every(r => r.status === "processing")).toBe(true);
      expect(new Set(b.rows.map(r => r.company_id)).size).toBe(2);
      // Entrambe le aziende sono già entrate nel provider prima del rilascio.
      expect(b.invoke.mock.calls.map(([name]) => name)).toEqual(["document-ai-router", "document-ai-router"]);
    } finally { b.release(); }
    const responses = await Promise.all(requests);
    expect(responses.filter(r => r.status === 200)).toHaveLength(2);
    expect(responses.filter(r => r.status === 202)).toHaveLength(98);
    expect(b.rows).toHaveLength(2); expect(b.rows.every(r => r.status === "success")).toBe(true);
    for (const name of ["document-ai-router", "ddt-ai-extract", "document-ai-linker"]) expect(b.invoke.mock.calls.filter(([n]) => n === name)).toHaveLength(2);
    const calls = b.invoke.mock.calls.length, downloads = b.download.mock.calls.length;
    for (const row of b.rows) {
      const response = await b.call(String(row.company_id), String(row.id));
      expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ cached: true, analysis_id: row.id });
    }
    expect(b.invoke).toHaveBeenCalledTimes(calls); expect(b.download).toHaveBeenCalledTimes(downloads);
    console.info(JSON.stringify({ simulation: "analyzer-two-tenants", concurrentRequests: 100, perTenant: 50, workers: 2, accepted202: 98,
      routerCalls: 2, parserCalls: 2, cachedOnlyProviderCalls: 0, elapsedLocalMs: Math.round(performance.now() - started) }));
  });
});

describe("Analyzer: generazioni UUID anche a timestamp identico", () => {
  it("token precedente non scrive su nuova generazione con uguali status e updated_at", async () => {
    const b = bench(); b.router(routed); b.block(); const pending = b.call(); await b.routerEntered;
    const previousVersion = b.rows[0].updated_at, previousToken = (b.rows[0].structured_fields as Row)._analysis_claim;
    const nextToken = webcrypto.randomUUID(); expect(nextToken).not.toBe(previousToken);
    b.rows[0].structured_fields = { _analysis_claim: nextToken, authoritative: true };
    expect(b.rows[0].updated_at).toBe(previousVersion); expect(b.rows[0].status).toBe("processing");
    b.release(); expect((await pending).status).toBe(409);
    expect(b.rows[0].structured_fields).toEqual({ _analysis_claim: nextToken, authoritative: true });
    expect(b.invoke.mock.calls.map(([name]) => name)).toEqual(["document-ai-router"]);
  });
  it("token conservato nei checkpoint e risultatoDB, escluso da risposta e cache pubbliche", async () => {
    const b = bench(), response = await b.call(), payload = await response.json();
    expect(response.status).toBe(200);
    const token = (b.rows[0].structured_fields as Row)._analysis_claim;
    expect(token).toMatch(/^[a-f0-9-]{36}$/i);
    const checkpoints = b.writes.filter(w => w.structured_fields).map(w => (w.structured_fields as Row)._analysis_claim);
    expect(checkpoints.length).toBeGreaterThanOrEqual(3); expect(checkpoints.every(t => t === token)).toBe(true);
    expect(payload.structured_fields).not.toHaveProperty("_analysis_claim"); expect(payload.key_fields).not.toHaveProperty("_analysis_claim");
    const cached = await (await b.readOnly(analysisId)).json();
    expect(cached).toMatchObject({ cached: true }); expect(cached.structured_fields).not.toHaveProperty("_analysis_claim");
  });
});

describe("Analyzer: permesso di scrittura prima del worker privilegiato", () => {
  it("readonly non crea audit né avvia AI o pagamento", async () => {
    const b = bench(); b.setReadOnly(true); const response = await b.call();
    expect(response.status).toBe(403); expect(await response.json()).toMatchObject({ code: "read_only" });
    expect(b.rows).toHaveLength(0); expect(b.writes).toHaveLength(0); expect(b.invoke).not.toHaveBeenCalled(); expect(b.paymentGate).not.toHaveBeenCalled();
    expect(b.permissionCheck).toHaveBeenCalledWith("utente_sola_lettura", { p_company_id: company });
  });
  it("readonly continua a leggere cache esistente senza controlli di nuova spesa", async () => {
    const b = bench(); await b.call(); b.setReadOnly(true);
    const calls = b.invoke.mock.calls.length, gates = b.paymentGate.mock.calls.length, writes = b.writes.length;
    const response = await b.call(); expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ cached: true });
    expect(b.invoke).toHaveBeenCalledTimes(calls); expect(b.paymentGate).toHaveBeenCalledTimes(gates); expect(b.writes).toHaveLength(writes);
    expect((await b.readOnly(analysisId)).status).toBe(200);
  });
  it("readonly non ricicla una lettura failed per aggirare il divieto", async () => {
    const b = bench(); await b.call(); b.rows[0].status = "failed"; b.setReadOnly(true);
    const calls = b.invoke.mock.calls.length, writes = b.writes.length;
    expect((await b.call()).status).toBe(403); expect(b.rows[0].status).toBe("failed");
    expect(b.invoke).toHaveBeenCalledTimes(calls); expect(b.writes).toHaveLength(writes);
  });
  it("errore nella verifica del permesso non diventa autorizzazione implicita", async () => {
    const b = bench(); b.failPermission(); expect((await b.call()).status).toBe(503);
    expect(b.rows).toHaveLength(0); expect(b.invoke).not.toHaveBeenCalled(); expect(b.paymentGate).not.toHaveBeenCalled();
  });
});

describe("Analyzer: RLS della cache e ruoli prima di nuova spesa", () => {
  it("cache normale trovata per hash non scavalca il diniego RLS", async () => {
    const b = bench(); await b.call(); b.hideFromUser(); const count = b.invoke.mock.calls.length, writes = b.writes.length;
    expect((await b.call()).status).toBe(404); expect(b.invoke).toHaveBeenCalledTimes(count); expect(b.writes).toHaveLength(writes);
  });
  it.each(["blocked", "field_only"])("utente %s non usa il worker di servizio per avviare una lettura", async role => {
    const b = bench(); if (role === "blocked") b.blockUser(); else b.fieldOnlyUser();
    expect((await b.call()).status).toBe(403); expect(b.rows).toHaveLength(0); expect(b.invoke).not.toHaveBeenCalled(); expect(b.paymentGate).not.toHaveBeenCalled();
  });
});

describe("Analyzer: il cliente del portale si ferma prima dell'archivio, del file e dell'AI", () => {
  it("una lettura nuova riceve 403 e non parte niente", async () => {
    const b = bench(); b.portalCustomerUser();
    expect((await b.call()).status).toBe(403);
    expect(b.download).not.toHaveBeenCalled(); expect(b.invoke).not.toHaveBeenCalled(); expect(b.paymentGate).not.toHaveBeenCalled();
    expect(b.rows).toHaveLength(0); expect(b.writes).toHaveLength(0);
  });
  it("riceve 403 anche per un'analisi già pronta, cercata col file o col suo ID", async () => {
    const b = bench(); await b.call(); b.portalCustomerUser();
    const calls = b.invoke.mock.calls.length, downloads = b.download.mock.calls.length, writes = b.writes.length;
    for (const response of [await b.call(), await b.readOnly(analysisId)]) {
      expect(response.status).toBe(403); expect(Object.keys(await response.json())).toEqual(["error"]);
    }
    expect(b.invoke).toHaveBeenCalledTimes(calls); expect(b.download).toHaveBeenCalledTimes(downloads); expect(b.writes).toHaveLength(writes);
  });
  it("se non si riesce a sapere chi chiama non si risponde nemmeno con un'analisi pronta", async () => {
    const b = bench(); await b.call(); b.failPermission();
    expect((await b.readOnly(analysisId)).status).toBe(503);
  });
});
