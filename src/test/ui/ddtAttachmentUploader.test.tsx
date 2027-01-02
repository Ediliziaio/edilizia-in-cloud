import "@testing-library/jest-dom/vitest";
import {afterEach, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import {DDTAttachmentUploader} from "@/components/ddt/DDTAttachmentUploader";
import {MAX_DOCUMENTO_OCR_BYTE} from "../../../shared/documenti/formati";
vi.mock("@/lib/campo/lingua/LinguaCampo", () => {
  const t = (s: string, values?: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => values?.[k] ?? k);
  return {useT: () => t};
});
afterEach(cleanup);
const select = (files: File[]) => fireEvent.change(screen.getByLabelText("Scegli documenti da caricare"), {target: {files}});
const dimensionato = (nome: string, size: number, type = "application/pdf") => { const f = new File(["x"], nome, {type}); Object.defineProperty(f, "size", {value: size}); return f; };

it("mostra 18 MB e accetta il limite esatto; blocca già nel selettore un byte in più", () => {
  const submit = vi.fn(); render(<DDTAttachmentUploader onFilesSelected={submit} />);
  expect(screen.getByText(/max 18 MB per file/)).toBeInTheDocument();
  const valido = dimensionato("documento.pdf", MAX_DOCUMENTO_OCR_BYTE);
  select([valido]); expect(submit).toHaveBeenCalledWith([{file: valido, kind: "ddt"}]);
  submit.mockClear(); select([dimensionato("troppo.pdf", MAX_DOCUMENTO_OCR_BYTE + 1)]);
  expect(submit).not.toHaveBeenCalled(); expect(screen.getByRole("alert")).toHaveTextContent("troppo.pdf: troppo grande (max 18 MB)");
});

it("accetta fotografie HEIF e BMP senza MIME e conserva tutte le pagine nell'ordine scelto", () => {
  const submit = vi.fn(); render(<DDTAttachmentUploader defaultKind="bolla" onFilesSelected={submit} />);
  const files = [new File(["pdf"], "pagina1.pdf"), new File(["heif"], "pagina2.HEIF"), new File(["bmp"], "pagina3.bmp")];
  expect(screen.getByLabelText("Scegli documenti da caricare")).toHaveAttribute("accept", expect.stringContaining(".bmp"));
  select(files);
  expect(submit).toHaveBeenCalledWith(files.map(file => ({file, kind: "bolla"})));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("rifiuta l'intera selezione se una pagina è vuota o ha formato errato, senza perderla silenziosamente", () => {
  const submit = vi.fn(); render(<DDTAttachmentUploader onFilesSelected={submit} />);
  select([new File(["pdf"], "buona.pdf"), new File([], "vuota.pdf"), new File(["bad"], "allegato.exe", {type: "application/octet-stream"})]);
  expect(submit).not.toHaveBeenCalled();
  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent("Nessun file aggiunto"); expect(alert).toHaveTextContent("vuota.pdf: il file è vuoto"); expect(alert).toHaveTextContent("allegato.exe: formato non supportato");
  select([new File(["pdf"], "buona.pdf")]); expect(submit).toHaveBeenCalledOnce(); expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("applica gli stessi controlli al trascinamento e non tronca un drop multiplo su un campo singolo", () => {
  const submit = vi.fn(); const {container} = render(<DDTAttachmentUploader multiple={false} onFilesSelected={submit} />);
  const zona = container.querySelector(".border-dashed")!;
  fireEvent.drop(zona, {dataTransfer: {files: [new File(["a"], "a.pdf"), new File(["b"], "b.pdf")]}});
  expect(submit).not.toHaveBeenCalled(); expect(screen.getByRole("alert")).toHaveTextContent("Scegli un solo file");
  fireEvent.drop(zona, {dataTransfer: {files: [new File(["bad"], "animazione.gif", {type: "image/gif"})]}});
  expect(submit).not.toHaveBeenCalled(); expect(screen.getByRole("alert")).toHaveTextContent("animazione.gif");
});

it("mantiene override espliciti di formati e dimensione per allegati non OCR", () => {
  const submit = vi.fn(); render(<DDTAttachmentUploader defaultKind="altro" accept=".zip,application/zip" maxSizeMB={25} onFilesSelected={submit} />);
  expect(screen.getByText(/max 25 MB per file/)).toBeInTheDocument();
  const zip = dimensionato("archivio.zip", 22 * 1024 * 1024, "application/zip");
  select([zip]); expect(submit).toHaveBeenCalledWith([{file: zip, kind: "altro"}]);
  submit.mockClear(); select([new File(["pdf"], "ddt.pdf", {type: "application/pdf"})]); expect(submit).not.toHaveBeenCalled();
});

it("il drag/drop non avvia nuovi caricamenti quando l'upload è già in corso", () => {
  const submit = vi.fn(); const {container} = render(<DDTAttachmentUploader isUploading onFilesSelected={submit} />);
  fireEvent.drop(container.querySelector(".border-dashed")!, {dataTransfer: {files: [new File(["pdf"], "altra.pdf")]}});
  expect(submit).not.toHaveBeenCalled(); expect(screen.getByRole("alert")).toHaveTextContent("Attendi la fine del caricamento");
  expect(within(container).getByRole("button", {name: /Scegli file/})).toBeDisabled();
});

it("fotocamera singola posteriore e galleria multipla distinte, annullamento senza invio", () => {
  const submit = vi.fn();
  render(<DDTAttachmentUploader multiple onFilesSelected={submit} />);
  const camera = screen.getByLabelText("Fotografa documento");
  const galleria = screen.getByLabelText("Scegli foto dalla galleria");
  expect(camera).toHaveAttribute("capture", "environment");
  expect(camera).not.toHaveAttribute("multiple");
  expect(galleria).toHaveAttribute("multiple");
  expect(galleria).not.toHaveAttribute("capture");
  fireEvent.change(camera, {target:{files:[]}});
  expect(submit).not.toHaveBeenCalled();
  const file = new File(["immagine"],"foto.jpg",{type:"image/jpeg"});
  fireEvent.change(camera,{target:{files:[file]}});
  expect(submit).toHaveBeenCalledExactlyOnceWith([{file,kind:"ddt"}]);
});
