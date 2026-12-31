import "@testing-library/jest-dom/vitest";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
const mocks = vi.hoisted(() => ({copy: vi.fn(), upload: vi.fn(), invoke: vi.fn(), navigate: vi.fn(), qualita: vi.fn(), stato: vi.fn(), query: vi.fn()}));
vi.mock("@/lib/files/qualitaDocumento", () => ({copiaLeggibileDocumento: mocks.copy, controllaFotoPrimaInvio: mocks.qualita}));
vi.mock("@/components/documenti/QualitaDocumento", () => ({QualitaDocumento: (): null => null}));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => { const t = (s: string, p: Record<string, unknown> = {}) => s.replace(/\{([^}]+)\}/g, (m, k) => k in p ? String(p[k]) : m); return {useT: () => t, intlCampo: () => "it-IT"}; });
vi.mock("@/contexts/AuthContext", () => ({useAuth: () => ({effectiveCompany: {id: "company-test"}, user: {id: "user-test"}})}));
vi.mock("react-router-dom", () => ({useNavigate: () => mocks.navigate}));
vi.mock("@/hooks/usePermissions", () => ({usePermissions: () => ({isAdmin: false, isLoading: false, actionPolicy: null as null})}));
vi.mock("@/integrations/supabase/client", () => {
  const query = {select: vi.fn(), eq: mocks.query, maybeSingle: mocks.stato};
  query.select.mockReturnValue(query); mocks.query.mockReturnValue(query);
  return {supabase: {from: () => query, storage: {from: () => ({upload: mocks.upload})}, functions: {invoke: mocks.invoke}}};
});
vi.mock("@/components/computo/AIProcessingStage", () => ({AIProcessingStage: ({onCancel, onRetryRead, status, error}: {onCancel: () => void; onRetryRead?: () => void; status?: string; error?: string}) => <div><button onClick={onCancel}>Annulla analisi</button>{status === "failed" && <><p>{error}</p>{onRetryRead && <button onClick={onRetryRead}>Riprova la lettura</button>}</>}</div>}));
import {SmartDocumentImportModal, SmartFilePreview} from "@/components/documenti/SmartDocumentImportModal";

beforeEach(() => {
  let sequence = 0;
  URL.createObjectURL = vi.fn(() => `blob:document-${++sequence}`); URL.revokeObjectURL = vi.fn();
  mocks.copy.mockImplementation(async (f: File) => f); mocks.upload.mockResolvedValue({error: null});
  mocks.qualita.mockReset().mockResolvedValue([]);
  mocks.stato.mockReset().mockResolvedValue({data: {status: "success"}, error: null});
});

it("un'analisi già in corso attende lo stato senza ricaricare il file o mostrare un falso errore", async () => {
  const file = new File(["pdf"], "in-corso.pdf", {type: "application/pdf"});
  mocks.invoke.mockResolvedValueOnce({error: null, data: {analysis_id: "a-pending", status: "processing", retry_after_seconds: 1}})
    .mockResolvedValueOnce({error: null, data: {analysis_id: "a-pending", cached: true, doc_type: "ddt", classification_confidence: .9, status: "success"}});
  render(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", {name: "Analizza e prepara importazione"}));
  await screen.findByText("Documento riconosciuto", undefined, {timeout: 3000});
  expect(mocks.invoke).toHaveBeenCalledTimes(2);
  expect(mocks.upload).toHaveBeenCalledTimes(1);
  expect(mocks.query).toHaveBeenCalledWith("id", "a-pending");
  expect(mocks.query).toHaveBeenCalledWith("company_id", "company-test");
  expect(mocks.invoke.mock.calls[0][1].body).not.toHaveProperty("cached_only_analysis_id");
  expect(mocks.invoke.mock.calls[1][1].body.cached_only_analysis_id).toBe("a-pending");
});

it("ritenta la lettura nella stessa sessione senza ricaricare originale o copia HEIC", async () => {
  const file = new File(["heic originale"], "originale.heic", {type: "image/heic"});
  const copia = new File(["jpeg"], "lettura.jpg", {type: "image/jpeg"});
  mocks.copy.mockResolvedValue(copia);
  mocks.invoke.mockRejectedValueOnce(new Error("Rete interrotta"))
    .mockResolvedValueOnce({error: null, data: {analysis_id: "retry", doc_type: "ddt", classification_confidence: .9, status: "success"}});
  render(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", {name: "Analizza e prepara importazione"}));
  fireEvent.click(await screen.findByRole("button", {name: "Riprova la lettura"}));
  await screen.findByText("Documento riconosciuto");
  expect(mocks.upload).toHaveBeenCalledTimes(2);
  expect(mocks.upload.mock.calls[0][1]).toBe(file);
  expect(mocks.upload.mock.calls[1][1]).toBe(copia);
  expect(mocks.invoke).toHaveBeenCalledTimes(2);
  expect(mocks.invoke.mock.calls[1][1].body.storage_path).toBe(mocks.invoke.mock.calls[0][1].body.storage_path);
});

it("un esito provider incerto mostra la riconciliazione richiesta e non suggerisce di ritentare l'AI", async () => {
  const file = new File(["pdf"], "incerto.pdf", {type: "application/pdf"});
  mocks.invoke.mockResolvedValue({error: null, data: {analysis_id: "uncertain", status: "processing", retry_after_seconds: 1}});
  mocks.stato.mockResolvedValue({data: {status: "processing", error_message: "analysis_outcome_uncertain"}, error: null});
  render(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", {name: "Analizza e prepara importazione"}));
  expect(await screen.findByText(/L'invio è già stato avviato/, undefined, {timeout: 2500})).toBeInTheDocument();
  expect(screen.queryByRole("button", {name: "Riprova la lettura"})).not.toBeInTheDocument();
  expect(mocks.invoke).toHaveBeenCalledTimes(1);
});

it("il 409 del server richiede riconciliazione e non propone Riprova la lettura", async () => {
  const file = new File(["pdf"], "incerto.pdf", {type: "application/pdf"});
  const corpo = { code: "analysis_reconciliation_required", error: "L'esito precedente non è ancora certo" };
  const text = async () => JSON.stringify(corpo);
  const context = { text, clone: () => ({ text }) };
  mocks.invoke.mockResolvedValue({ data: null, error: { message: "non-2xx", context } });
  render(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", {name: "Analizza e prepara importazione"}));
  expect(await screen.findByText(/L'invio è già stato avviato/)).toBeInTheDocument();
  expect(screen.queryByRole("button", {name: "Riprova la lettura"})).not.toBeInTheDocument();
  expect(mocks.invoke).toHaveBeenCalledTimes(1);
  expect(mocks.invoke.mock.calls[0][1].body).not.toHaveProperty("ripeti_esito_incerto");
  // Ripetere si può, ma lo decide la persona sapendo che può costare di nuovo.
  expect(screen.getByText(/potresti consumare credito AI due volte/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name: "Ripeti comunque la lettura"}));
  await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
  expect(mocks.invoke.mock.calls[1][1].body.ripeti_esito_incerto).toBe(true);
});

const segmenti = {
  version: 1, status: "human_review_required", requires_human_decision: true, classified_doc_type: "ddt",
  original_preserved: true, automatic_merge_allowed: false,
  original: {page_count: 3, storage_bucket: "documenti-smart", storage_path: "company-test/originale.pdf", file_name: "misto.pdf", sha256: "abc"},
  segments: [
    {start_page: 1, end_page: 2, doc_type: "ddt", confidence: .94, label: "Bolla 12"},
    {start_page: 3, end_page: 3, doc_type: "fattura", confidence: .95, label: "Fattura 18"},
  ], issues: ["multiple_documents"],
};

it("un PDF misto mostra intervalli e mantiene bloccato l'override sull'intero originale", async () => {
  const file = new File(["pdf originale"], "misto.pdf", {type: "application/pdf"});
  mocks.invoke.mockResolvedValue({error: null, data: {analysis_id: "mixed", doc_type: "altro", classification_confidence: .9,
    key_fields: {_document_segments: segmenti}, structured_fields: {}, next_action: {kind: "manual"}, status: "review_required"}});
  render(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", {name: "Analizza e prepara importazione"}));
  const regione = await screen.findByRole("region", {name: "Verifica i gruppi di pagine"});
  expect(regione).toHaveTextContent("1"); expect(regione).toHaveTextContent("2");
  expect(regione).toHaveTextContent("Bolla 12"); expect(regione).toHaveTextContent("Fattura 18");
  expect(screen.getByRole("combobox")).toBeDisabled();
  const continua = screen.getByRole("button", {name: "Separa i documenti prima di continuare"});
  expect(continua).toBeDisabled(); fireEvent.click(continua);
  expect(mocks.navigate).not.toHaveBeenCalled(); expect(mocks.invoke).toHaveBeenCalledTimes(1);
  expect(mocks.upload).toHaveBeenCalledTimes(1);
  expect(mocks.upload.mock.calls[0][1]).toBe(file);
  expect(screen.queryByText("_document_segments")).not.toBeInTheDocument();
});

it("metadati di segmentazione malformati non rompono la UI e non sbloccano l'importazione", async () => {
  const file = new File(["pdf"], "misto.pdf", {type: "application/pdf"});
  mocks.invoke.mockResolvedValue({error: null, data: {analysis_id: "mixed-bad", doc_type: "ddt", classification_confidence: .9,
    structured_fields: {_document_segments: {...segmenti, segments: [null, {label: {invalido: true}}]}}, status: "review_required"}});
  render(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", {name: "Analizza e prepara importazione"}));
  expect(await screen.findByRole("region", {name: "Verifica i gruppi di pagine"})).toBeInTheDocument();
  expect(screen.getByRole("button", {name: "Separa i documenti prima di continuare"})).toBeDisabled();
  expect(mocks.invoke).toHaveBeenCalledTimes(1);
});

it("la revisione gestisce righe nulle e non mostra metadati tecnici come dati estratti", async () => {
  const file = new File(["pdf"], "scheda.pdf", {type: "application/pdf"});
  mocks.invoke.mockResolvedValue({error: null, data: {analysis_id: "scheda", doc_type: "scheda_tecnica", classification_confidence: .9,
    parser_used: "generic-doc-ai-extract", next_action: {kind: "autoflow"}, status: "review_required",
    structured_fields: {prodotto: "Materiale prova", _analysis_claim: "token-interno-da-non-mostrare", righe: [null, {codice: "A-1", _indice_ocr: 0}]}}});
  render(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", {name: "Analizza e prepara importazione"}));
  fireEvent.click(await screen.findByRole("button", {name: "Vedi dati estratti"}));
  expect(screen.getByText("Materiale prova")).toBeInTheDocument();
  expect(screen.getByText("A-1")).toBeInTheDocument();
  expect(screen.queryByText("token-interno-da-non-mostrare")).not.toBeInTheDocument();
  expect(screen.queryByText("_indice_ocr:")).not.toBeInTheDocument();
  expect(mocks.invoke).toHaveBeenCalledTimes(1); expect(mocks.navigate).not.toHaveBeenCalled();
});

it("un costo mancante non diventa zero e il nome del parser non viene mostrato come modello", async () => {
  const file = new File(["pdf"], "senza-metriche.pdf", {type: "application/pdf"});
  mocks.invoke.mockResolvedValue({error: null, data: {analysis_id: "senza-metriche", doc_type: "scheda_tecnica", classification_confidence: .9,
    parser_used: "generic-doc-ai-extract", next_action: {kind: "autoflow"}, status: "review_required", structured_fields: {prodotto: "Materiale prova"}}});
  render(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", {name: "Analizza e prepara importazione"}));
  await screen.findByText("Documento riconosciuto");
  expect(screen.queryByText("generic-doc-ai-extract")).not.toBeInTheDocument();
  expect(screen.queryByText(/€0\.0000/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name: "Vedi dati estratti"}));
  expect(screen.queryByText(/€0\.0000/)).not.toBeInTheDocument();
  expect(screen.queryByText("generic-doc-ai-extract")).not.toBeInTheDocument();
});

it("mostra il modello Haiku del classificatore attestato senza presentare il suo costo come costo dell'intero documento", async () => {
  const file = new File(["pdf"], "con-metriche.pdf", {type: "application/pdf"});
  mocks.invoke.mockResolvedValue({error: null, data: {analysis_id: "con-metriche", doc_type: "scheda_tecnica", classification_confidence: .9,
    parser_used: "generic-doc-ai-extract", cost_eur: .17, next_action: {kind: "autoflow"}, status: "review_required",
    structured_fields: {prodotto: "Materiale prova", _analysis_metrics: {classifier_model: "anthropic/claude-haiku-4.5", classifier_cost_eur: .17, cost_scope: "classification_only"}}}});
  render(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", {name: "Analizza e prepara importazione"}));
  expect(await screen.findByText(/anthropic\/claude-haiku-4\.5/)).toBeInTheDocument();
  expect(screen.queryByText(/€0\.1700/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name: "Vedi dati estratti"}));
  expect(screen.queryByText("classifier model")).not.toBeInTheDocument();
  expect(screen.queryByText("classification_only")).not.toBeInTheDocument();
  expect(screen.queryByText(/€0\.1700/)).not.toBeInTheDocument();
});
afterEach(() => { cleanup(); vi.clearAllMocks(); mocks.copy.mockReset(); mocks.invoke.mockReset(); });

it("preseleziona subito il file, permette di rimuoverlo e lo ripristina nella nuova apertura", () => {
  const file = new File(["pdf"], "iniziale.pdf", {type: "application/pdf"});
  const {rerender} = render(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} />);
  expect(screen.getByText("iniziale.pdf")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name: "Rimuovi documento"}));
  expect(screen.queryByText("iniziale.pdf")).not.toBeInTheDocument();
  expect(screen.getByRole("button", {name: "Analizza e prepara importazione"})).toBeDisabled();
  rerender(<SmartDocumentImportModal open={false} initialFile={file} onOpenChange={vi.fn()} />);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  rerender(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} />);
  expect(screen.getByText("iniziale.pdf")).toBeInTheDocument();
  expect(screen.getByRole("button", {name: "Analizza e prepara importazione"})).toBeEnabled();
});

it("un nuovo file esterno avvia una nuova sessione anche con nome e metadati uguali", () => {
  const a = new File(["a"], "ddt.pdf", {type: "application/pdf", lastModified: 1});
  const b = new File(["b"], "ddt.pdf", {type: "application/pdf", lastModified: 1});
  const {rerender} = render(<SmartDocumentImportModal open initialFile={a} onOpenChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", {name: "Rimuovi documento"}));
  rerender(<SmartDocumentImportModal open initialFile={b} onOpenChange={vi.fn()} />);
  expect(screen.getByText("ddt.pdf")).toBeInTheDocument();
  expect(screen.getByRole("button", {name: "Analizza e prepara importazione"})).toBeEnabled();
});

it("libera l'URL precedente al cambio file, al passaggio Excel e allo smontaggio", () => {
  const a = new File(["a"], "foto.jpg", {type: "image/jpeg"}), b = new File(["pdf"], "secondo.pdf", {type: "application/pdf"});
  const {rerender, unmount} = render(<SmartFilePreview file={a} />);
  expect(screen.getByAltText("foto.jpg")).toHaveAttribute("src", "blob:document-1");
  rerender(<SmartFilePreview file={b} />);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:document-1");
  expect(screen.queryByAltText("foto.jpg")).not.toBeInTheDocument();
  expect(screen.getAllByTitle("secondo.pdf").find(el => el.tagName === "IFRAME")).toHaveAttribute("src", "blob:document-2");
  rerender(<SmartFilePreview file={new File(["xls"], "computo.xlsx")} />);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:document-2");
  expect(screen.queryByTitle("secondo.pdf")).not.toBeInTheDocument();
  rerender(<SmartFilePreview file={a} />); unmount();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:document-3");
});

it("una conversione HEIC in ritardo non sostituisce la nuova anteprima PDF", async () => {
  let resolve!: (f: File) => void;
  mocks.copy.mockImplementationOnce(() => new Promise(r => {resolve = r;}));
  const {rerender} = render(<SmartFilePreview file={new File(["heic"], "foto.heic", {type: "image/heic"})} />);
  rerender(<SmartFilePreview file={new File(["pdf"], "nuovo.pdf", {type: "application/pdf"})} />);
  await act(async () => resolve(new File(["jpg"], "foto.jpg", {type: "image/jpeg"})));
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  expect(screen.getAllByTitle("nuovo.pdf").find(el => el.tagName === "IFRAME")).toHaveAttribute("src", "blob:document-1");
});

it("mostra la copia JPEG del file HEIC e libera il relativo URL alla chiusura", async () => {
  const jpeg = new File(["jpg"], "foto.jpg", {type: "image/jpeg"});
  mocks.copy.mockResolvedValueOnce(jpeg);
  const {unmount} = render(<SmartFilePreview file={new File(["heic"], "foto.heic", {type: "image/heic"})} />);
  await act(async () => {});
  expect(URL.createObjectURL).toHaveBeenCalledWith(jpeg);
  expect(screen.getByAltText("foto.heic")).toHaveAttribute("src", "blob:document-1");
  unmount(); expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:document-1");
});

it("chiudere durante la preparazione evita upload e callback della sessione precedente", async () => {
  let resolve!: (f: File) => void;
  mocks.copy.mockImplementationOnce(() => new Promise(r => {resolve = r;}));
  const file = new File(["heic"], "foto.heic", {type: "image/heic"}), onAnalysisReady = vi.fn();
  const {rerender} = render(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} onAnalysisReady={onAnalysisReady} />);
  fireEvent.click(screen.getByRole("button", {name: "Analizza e prepara importazione"}));
  await waitFor(() => expect(mocks.copy).toHaveBeenCalled());
  rerender(<SmartDocumentImportModal open={false} initialFile={file} onOpenChange={vi.fn()} onAnalysisReady={onAnalysisReady} />);
  await act(async () => resolve(new File(["jpeg"], "foto.jpg", {type: "image/jpeg"})));
  expect(mocks.upload).not.toHaveBeenCalled(); expect(mocks.invoke).not.toHaveBeenCalled(); expect(onAnalysisReady).not.toHaveBeenCalled();
});

it("una foto dubbia non è caricata prima della conferma, e tornare alle foto non avvia l'AI", async () => {
  const file = new File(["foto"], "scura.jpg", {type: "image/jpeg"});
  mocks.qualita.mockResolvedValue([{file, messaggio: "Contrasto molto basso"}]);
  const conferma = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", {name: "Analizza e prepara importazione"}));
  await waitFor(() => expect(conferma).toHaveBeenCalledWith(expect.stringContaining("scura.jpg: Contrasto molto basso")));
  expect(mocks.upload).not.toHaveBeenCalled(); expect(mocks.invoke).not.toHaveBeenCalled();
  expect(screen.getByRole("button", {name: "Analizza e prepara importazione"})).toBeEnabled();
  conferma.mockRestore();
});

it("molti avvisi foto non occupano tutta la conferma: il riepilogo è limitato e rimanda alle foto", async () => {
  const file = new File(["foto"], "scura.jpg", {type: "image/jpeg"});
  mocks.qualita.mockResolvedValue(Array.from({length: 12}, (_, i) => ({file, messaggio: `Avviso locale ${i}`})));
  const conferma = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", {name: "Analizza e prepara importazione"}));
  await waitFor(() => expect(conferma).toHaveBeenCalledOnce());
  const testo = conferma.mock.calls[0][0];
  expect(testo).toContain("Avviso locale 4"); expect(testo).not.toContain("Avviso locale 5");
  expect(testo).toContain("Altri avvisi nelle foto: 7.");
  expect(mocks.upload).not.toHaveBeenCalled(); expect(mocks.invoke).not.toHaveBeenCalled();
  conferma.mockRestore();
});

it("il controllo locale è atteso prima di inviare; doppio clic non duplica l'operazione e l'originale resta invariato", async () => {
  const file = new File(["foto originale"], "piccola.jpg", {type: "image/jpeg"});
  let risolvi!: (v: { file: File; messaggio: string }[]) => void;
  mocks.qualita.mockImplementation(() => new Promise(r => { risolvi = r; }));
  const conferma = vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} />);
  const avvia = screen.getByRole("button", {name: "Analizza e prepara importazione"});
  fireEvent.click(avvia); fireEvent.click(avvia);
  expect(mocks.qualita).toHaveBeenCalledTimes(1);
  expect(mocks.upload).not.toHaveBeenCalled();
  expect(screen.getByRole("button", {name: "Controllo le foto…"})).toBeDisabled();
  await act(async () => risolvi([{file, messaggio: "Foto piccola"}]));
  await waitFor(() => expect(mocks.upload).toHaveBeenCalledWith(expect.any(String), file));
  expect(conferma).toHaveBeenCalledOnce(); expect(file.size).toBe(14);
  conferma.mockRestore();
});

it("chiudere durante il preflight non presenta conferme né invia la vecchia foto", async () => {
  const file = new File(["foto"], "vecchia.jpg", {type: "image/jpeg"});
  let risolvi!: (v: { file: File; messaggio: string }[]) => void;
  mocks.qualita.mockImplementation(() => new Promise(r => { risolvi = r; }));
  const conferma = vi.spyOn(window, "confirm").mockReturnValue(true);
  const {rerender} = render(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", {name: "Analizza e prepara importazione"}));
  rerender(<SmartDocumentImportModal open={false} initialFile={file} onOpenChange={vi.fn()} />);
  await act(async () => risolvi([{file, messaggio: "Foto piccola"}]));
  expect(conferma).not.toHaveBeenCalled(); expect(mocks.upload).not.toHaveBeenCalled(); expect(mocks.invoke).not.toHaveBeenCalled();
  conferma.mockRestore();
});

it("mostra il risultato e l'originale; la riapertura riparte dalla scelta senza URL residui", async () => {
  const file = new File(["jpg"], "originale.jpg", {type: "image/jpeg"}), onAnalysisReady = vi.fn();
  mocks.invoke.mockResolvedValue({error: null, data: {analysis_id: "analysis-test", doc_type: "ddt", classification_confidence: .9, status: "success"}});
  const {rerender} = render(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} onAnalysisReady={onAnalysisReady} />);
  fireEvent.click(screen.getByRole("button", {name: "Analizza e prepara importazione"}));
  expect(await screen.findByRole("heading", {name: "Documento riconosciuto"})).toBeInTheDocument();
  expect(onAnalysisReady).toHaveBeenCalledWith(file);
  expect(screen.getByAltText("originale.jpg")).toHaveAttribute("src", expect.stringMatching(/^blob:document-\d+$/));
  expect(mocks.invoke.mock.calls[0][1].body).toMatchObject({original_file_name: "originale.jpg", original_file_size: 3, original_mime_type: "image/jpeg"});
  rerender(<SmartDocumentImportModal open={false} initialFile={file} onOpenChange={vi.fn()} />);
  // Anche quello della tesserina nell'elenco: chiudendo non ne resta nessuno.
  for (const { value } of vi.mocked(URL.createObjectURL).mock.results) expect(URL.revokeObjectURL).toHaveBeenCalledWith(value);
  rerender(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} />);
  expect(screen.getByRole("button", {name: "Analizza e prepara importazione"})).toBeEnabled();
  expect(screen.queryByRole("heading", {name: "Documento riconosciuto"})).not.toBeInTheDocument();
});
