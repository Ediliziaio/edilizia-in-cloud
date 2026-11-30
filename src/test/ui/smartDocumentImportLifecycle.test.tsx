import "@testing-library/jest-dom/vitest";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {act, cleanup, fireEvent, render, screen} from "@testing-library/react";
const mocks = vi.hoisted(() => ({copy: vi.fn(), upload: vi.fn(), invoke: vi.fn(), navigate: vi.fn()}));
vi.mock("@/lib/files/qualitaDocumento", () => ({copiaLeggibileDocumento: mocks.copy}));
vi.mock("@/components/documenti/QualitaDocumento", () => ({QualitaDocumento: (): null => null}));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => { const t = (s: string) => s; return {useT: () => t, intlCampo: () => "it-IT"}; });
vi.mock("@/contexts/AuthContext", () => ({useAuth: () => ({effectiveCompany: {id: "company-test"}, user: {id: "user-test"}})}));
vi.mock("react-router-dom", () => ({useNavigate: () => mocks.navigate}));
vi.mock("@/integrations/supabase/client", () => ({supabase: {storage: {from: () => ({upload: mocks.upload})}, functions: {invoke: mocks.invoke}}}));
vi.mock("@/components/computo/AIProcessingStage", () => ({AIProcessingStage: ({onCancel}: {onCancel: () => void}) => <button onClick={onCancel}>Annulla analisi</button>}));
import {SmartDocumentImportModal, SmartFilePreview} from "@/components/documenti/SmartDocumentImportModal";

beforeEach(() => {
  let sequence = 0;
  URL.createObjectURL = vi.fn(() => `blob:document-${++sequence}`); URL.revokeObjectURL = vi.fn();
  mocks.copy.mockImplementation(async (f: File) => f); mocks.upload.mockResolvedValue({error: null});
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
  rerender(<SmartDocumentImportModal open={false} initialFile={file} onOpenChange={vi.fn()} onAnalysisReady={onAnalysisReady} />);
  await act(async () => resolve(new File(["jpeg"], "foto.jpg", {type: "image/jpeg"})));
  expect(mocks.upload).not.toHaveBeenCalled(); expect(mocks.invoke).not.toHaveBeenCalled(); expect(onAnalysisReady).not.toHaveBeenCalled();
});

it("mostra il risultato e l'originale; la riapertura riparte dalla scelta senza URL residui", async () => {
  const file = new File(["jpg"], "originale.jpg", {type: "image/jpeg"}), onAnalysisReady = vi.fn();
  mocks.invoke.mockResolvedValue({error: null, data: {analysis_id: "analysis-test", doc_type: "ddt", classification_confidence: .9, status: "success"}});
  const {rerender} = render(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} onAnalysisReady={onAnalysisReady} />);
  fireEvent.click(screen.getByRole("button", {name: "Analizza e prepara importazione"}));
  expect(await screen.findByRole("heading", {name: "Documento riconosciuto"})).toBeInTheDocument();
  expect(onAnalysisReady).toHaveBeenCalledWith(file);
  expect(screen.getByAltText("originale.jpg")).toHaveAttribute("src", "blob:document-1");
  expect(mocks.invoke.mock.calls[0][1].body).toMatchObject({original_file_name: "originale.jpg", original_file_size: 3, original_mime_type: "image/jpeg"});
  rerender(<SmartDocumentImportModal open={false} initialFile={file} onOpenChange={vi.fn()} />);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:document-1");
  rerender(<SmartDocumentImportModal open initialFile={file} onOpenChange={vi.fn()} />);
  expect(screen.getByRole("button", {name: "Analizza e prepara importazione"})).toBeEnabled();
  expect(screen.queryByRole("heading", {name: "Documento riconosciuto"})).not.toBeInTheDocument();
});
