import "@testing-library/jest-dom/vitest";
import { File as NodeFile } from "node:buffer";
import { webcrypto } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PdfSeparatiDocumento } from "@/components/documenti/PdfSeparatiDocumento";
import * as separa from "@/lib/documenti/separaPagineDocumento";
import { valutaSegmentazioneDocumento, type SegmentazioneDocumento } from "../../../shared/documenti/segmentazione";
const m = vi.hoisted(() => ({ confirm: vi.fn() }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => m.confirm }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => {
  const t = (s: string, p: Record<string, unknown> = {}) => s.replace(/\{([^}]+)\}/g, (m, k) => k in p ? String(p[k]) : m);
  return { useT: () => t };
});
let file: File, segmentazione: SegmentazioneDocumento;
beforeEach(async () => {
  vi.stubGlobal("File", NodeFile); vi.stubGlobal("crypto", webcrypto);
  m.confirm.mockReset().mockResolvedValue(true);
  URL.createObjectURL = vi.fn(() => "blob:pdf-locale"); URL.revokeObjectURL = vi.fn();
  const pdf = await PDFDocument.create();
  for (let i = 1; i <= 3; i++) pdf.addPage([100 + i, 200 + i]);
  const bytes = await pdf.save(), buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  file = new NodeFile([buffer], "originale.pdf", { type: "application/pdf" }) as unknown as File;
  const hash = Buffer.from(await webcrypto.subtle.digest("SHA-256", await file.arrayBuffer())).toString("hex");
  segmentazione = valutaSegmentazioneDocumento({
    proposta: { multiple_documents: true, uncertain: false, segments: [
      { start_page: 1, end_page: 2, doc_type: "ddt", confidence: .95, label: "Bolla" },
      { start_page: 3, end_page: 3, doc_type: "fattura", confidence: .95, label: "Fattura" },
    ] }, originale: { storage_bucket: "documenti-smart", storage_path: "company/originale.pdf", file_name: file.name, sha256: hash, page_count: 3 },
    tipiConsentiti: ["ddt", "fattura"], tipoClassificato: "ddt",
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it("conferma i gruppi prima di preparare PDF veri, senza scaricare automaticamente né modificare l'originale", async () => {
  const originale = Buffer.from(await file.arrayBuffer());
  const prepara = vi.spyOn(separa, "preparaDocumentiSeparati");
  render(<PdfSeparatiDocumento file={file} segmentazione={segmentazione} analysisId="analysis-origin" />);
  expect(prepara).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Prepara PDF separati" }));
  await screen.findByText("Copie pronte sul dispositivo: non sono ancora importate né analizzate.");
  expect(prepara).toHaveBeenCalledWith({ file, segmentazione, confermaUtente: true, originalAnalysisId: "analysis-origin" });
  expect(screen.getAllByRole("button", { name: /^Scarica / })).toHaveLength(2);
  const copie = await prepara.mock.results[0].value;
  expect((await PDFDocument.load(new Uint8Array(await copie[0].file.arrayBuffer()))).getPageCount()).toBe(2);
  expect((await PDFDocument.load(new Uint8Array(await copie[1].file.arrayBuffer()))).getPageCount()).toBe(1);
  expect(copie[0].provenienza.original_analysis_id).toBe("analysis-origin");
  expect(Buffer.from(await file.arrayBuffer())).toEqual(originale);
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  vi.useFakeTimers();
  fireEvent.click(screen.getAllByRole("button", { name: /^Scarica / })[0]);
  expect(click).toHaveBeenCalledOnce(); expect(URL.createObjectURL).toHaveBeenCalledWith(copie[0].file);
  await vi.advanceTimersByTimeAsync(1000);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:pdf-locale");
});

it("annullare o chiudere durante la conferma non prepara e non scarica file", async () => {
  const prepara = vi.spyOn(separa, "preparaDocumentiSeparati");
  m.confirm.mockResolvedValueOnce(false);
  const {unmount} = render(<PdfSeparatiDocumento file={file} segmentazione={segmentazione} />);
  fireEvent.click(screen.getByRole("button", { name: "Prepara PDF separati" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Prepara PDF separati" })).toBeEnabled());
  expect(prepara).not.toHaveBeenCalled();
  let risolvi!: (v: boolean) => void;
  m.confirm.mockImplementation(() => new Promise(r => { risolvi = r; }));
  fireEvent.click(screen.getByRole("button", { name: "Prepara PDF separati" }));
  unmount(); await act(async () => risolvi(true));
  expect(prepara).not.toHaveBeenCalled(); expect(URL.createObjectURL).not.toHaveBeenCalled();
});

it("un file diverso dall'originale fallisce senza creare copie scaricabili", async () => {
  segmentazione.original.sha256 = "diverso";
  render(<PdfSeparatiDocumento file={file} segmentazione={segmentazione} />);
  fireEvent.click(screen.getByRole("button", { name: "Prepara PDF separati" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Verifica che sia l'originale corretto");
  expect(screen.queryByRole("button", { name: /^Scarica / })).not.toBeInTheDocument();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});

it("cambiare file anche con lo stesso nome rimuove subito le copie del documento precedente", async () => {
  const {rerender} = render(<PdfSeparatiDocumento file={file} segmentazione={segmentazione} analysisId="prima" />);
  fireEvent.click(screen.getByRole("button", { name: "Prepara PDF separati" }));
  await screen.findByText("Copie pronte sul dispositivo: non sono ancora importate né analizzate.");
  expect(screen.getAllByRole("button", { name: /^Scarica / })).toHaveLength(2);
  const nuova = new NodeFile([await file.arrayBuffer()], file.name, {type: file.type}) as unknown as File;
  rerender(<PdfSeparatiDocumento file={nuova} segmentazione={segmentazione} analysisId="prima" />);
  expect(screen.queryByRole("button", { name: /^Scarica / })).not.toBeInTheDocument();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
});

it("una conferma tardiva non prepara i gruppi di un'analisi sostituita", async () => {
  const prepara = vi.spyOn(separa, "preparaDocumentiSeparati");
  let risolvi!: (v: boolean) => void;
  m.confirm.mockImplementation(() => new Promise(r => { risolvi = r; }));
  const {rerender} = render(<PdfSeparatiDocumento file={file} segmentazione={segmentazione} analysisId="prima" />);
  fireEvent.click(screen.getByRole("button", {name: "Prepara PDF separati"}));
  const nuova = {...segmentazione, segments: [...segmentazione.segments].reverse()};
  rerender(<PdfSeparatiDocumento file={file} segmentazione={nuova} analysisId="seconda" />);
  await act(async () => risolvi(true));
  expect(prepara).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: /^Scarica / })).not.toBeInTheDocument();
});

it("un nuovo oggetto con gli stessi gruppi conserva le copie già preparate", async () => {
  const {rerender} = render(<PdfSeparatiDocumento file={file} segmentazione={segmentazione} analysisId="prima" />);
  fireEvent.click(screen.getByRole("button", { name: "Prepara PDF separati" }));
  await screen.findByText("Copie pronte sul dispositivo: non sono ancora importate né analizzate.");
  rerender(<PdfSeparatiDocumento file={file} segmentazione={JSON.parse(JSON.stringify(segmentazione))} analysisId="prima" />);
  expect(screen.getAllByRole("button", { name: /^Scarica / })).toHaveLength(2);
});
