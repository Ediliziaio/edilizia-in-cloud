import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AnteprimaLocaleOda } from "@/components/orders/AnteprimaLocaleOda";
import { leggiByte } from "@/lib/files/leggiByte";

const pdf = vi.hoisted(() => ({
  getDocument: vi.fn(), getPage: vi.fn(), render: vi.fn(), cancel: vi.fn(), cleanup: vi.fn(), destroy: vi.fn(),
}));
vi.mock("pdfjs-dist", () => ({ GlobalWorkerOptions: { workerSrc: "" }, getDocument: pdf.getDocument }));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "/assets/pdf-worker-local.mjs" }));
let canvasContext: ReturnType<typeof vi.spyOn>;
const crea = vi.fn<(blob: Blob) => string>();
const revoca = vi.fn<(url: string) => void>();
const originalCreate = URL.createObjectURL, originalRevoke = URL.revokeObjectURL;
beforeEach(() => {
  pdf.cancel.mockReset(); pdf.cleanup.mockReset(); pdf.destroy.mockReset().mockResolvedValue(undefined);
  pdf.render.mockReset().mockImplementation(() => ({ promise: Promise.resolve(), cancel: pdf.cancel }));
  pdf.getPage.mockReset().mockImplementation(async () => ({ getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }), render: pdf.render, cleanup: pdf.cleanup }));
  pdf.getDocument.mockReset().mockImplementation(() => ({ promise: Promise.resolve({ numPages: 2, getPage: pdf.getPage }), destroy: pdf.destroy }));
  canvasContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as CanvasRenderingContext2D);
  crea.mockReset().mockImplementation(() => `blob:oda-local-${crea.mock.calls.length}`);
  revoca.mockReset(); URL.createObjectURL = crea; URL.revokeObjectURL = revoca;
});
afterEach(() => { canvasContext.mockRestore(); URL.createObjectURL = originalCreate; URL.revokeObjectURL = originalRevoke; });

it("PDF locale è un canvas, usa byte e worker locale e non attiva link o codice PDF", async () => {
  const file = new File(["%PDF-1.7 synthetic preview"], "fornitore.pdf", { type: "application/pdf" });
  const view = render(<AnteprimaLocaleOda file={file} aperto />);
  await waitFor(() => expect(pdf.render).toHaveBeenCalledTimes(1));
  expect(screen.getByRole("img", { name: "Anteprima del documento originale" }).tagName).toBe("CANVAS");
  expect(document.querySelector("iframe")).toBeNull(); expect(crea).not.toHaveBeenCalled();
  const options = pdf.getDocument.mock.calls[0][0];
  expect(new TextDecoder().decode(options.data)).toBe("%PDF-1.7 synthetic preview");
  expect(options).toMatchObject({ isEvalSupported: false, enableXfa: false, useWorkerFetch: false, disableAutoFetch: true });
  expect(options).not.toHaveProperty("url");
  expect(pdf.render.mock.calls[0][0].annotationMode).toBe(0);
  expect(pdf.render.mock.calls[0][0].viewport.width).toBeLessThanOrEqual(1200);
  expect(await leggiByte(file)).toBeInstanceOf(ArrayBuffer);
  fireEvent(window, new Event("resize")); view.rerender(<AnteprimaLocaleOda file={file} aperto />);
  expect(pdf.getDocument).toHaveBeenCalledTimes(1);
  view.rerender(<AnteprimaLocaleOda file={file} aperto={false} />);
  await waitFor(() => expect(pdf.destroy).toHaveBeenCalledTimes(1));
  expect(pdf.cancel).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("img")).toBeNull();
});

it("disegna una pagina alla volta e limita la navigazione ai confini del documento", async () => {
  render(<AnteprimaLocaleOda file={new File(["%PDF-1.7"], "pagine.pdf")} aperto />);
  await waitFor(() => expect(pdf.render).toHaveBeenCalledTimes(1));
  expect(screen.getByRole("button", { name: "Pagina precedente" })).toBeDisabled();
  expect(pdf.getPage.mock.calls.map(c => c[0])).toEqual([1]);
  fireEvent.click(screen.getByRole("button", { name: "Pagina successiva" }));
  await waitFor(() => expect(pdf.getPage.mock.calls.map(c => c[0])).toEqual([1, 2]));
  expect(screen.getByRole("button", { name: "Pagina successiva" })).toBeDisabled();
  expect(pdf.cancel).toHaveBeenCalled(); expect(pdf.cleanup).toHaveBeenCalled();
});

it("chiusura durante caricamento distrugge il task e ignora la risoluzione tardiva", async () => {
  let resolve!: (value: { numPages: number; getPage: typeof pdf.getPage }) => void;
  pdf.getDocument.mockImplementation(() => ({ promise: new Promise(r => { resolve = r; }), destroy: pdf.destroy }));
  const view = render(<AnteprimaLocaleOda file={new File(["%PDF-1.7"], "lento.pdf")} aperto />);
  await waitFor(() => expect(pdf.getDocument).toHaveBeenCalledTimes(1));
  view.unmount(); expect(pdf.destroy).toHaveBeenCalledTimes(1);
  resolve({ numPages: 2, getPage: pdf.getPage });
  await new Promise(r => setTimeout(r, 10)); expect(pdf.getPage).not.toHaveBeenCalled();
});

it("foto locale: cambio file PDF revoca la foto e smontaggio distrugge il PDF", async () => {
  const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0x00])], "foto.jpg", { type: "image/jpeg" });
  const view = render(<AnteprimaLocaleOda file={file} aperto />);
  expect(await screen.findByAltText("Anteprima del documento originale")).toHaveAttribute("src", "blob:oda-local-1");
  view.rerender(<AnteprimaLocaleOda file={new File(["%PDF-1.7"], "altro.pdf")} aperto />);
  await waitFor(() => expect(pdf.render).toHaveBeenCalledTimes(1));
  expect(revoca).toHaveBeenCalledExactlyOnceWith("blob:oda-local-1");
  expect(crea).toHaveBeenCalledTimes(1);
  view.unmount(); expect(pdf.destroy).toHaveBeenCalledTimes(1);
});

it.each(["materiali.csv", "materiali.xlsx", "materiali.xlsm", "materiali.tsv"])("%s mostra nome e revisione dati, senza iframe né caricamento remoto", async nome => {
  render(<AnteprimaLocaleOda file={new File(["Descrizione,Quantità,Prezzo\nCemento,2,10"], nome)} aperto />);
  expect(await screen.findByText(/Le righe del file Excel o CSV/)).toBeVisible();
  expect(screen.getByText(nome)).toBeVisible();
  expect(screen.queryByTitle("Anteprima del documento originale")).toBeNull();
  expect(crea).not.toHaveBeenCalled();
});

it.each(["<html><script>alert(1)</script></html>", "<svg onload='alert(1)' />"])("contenuto attivo camuffato da PDF non viene incorporato: %s", async contenuto => {
  render(<AnteprimaLocaleOda file={new File([contenuto], "falso.pdf", { type: "application/pdf" })} aperto />);
  expect(await screen.findByText(/Anteprima non disponibile/)).toBeVisible();
  expect(screen.queryByTitle("Anteprima del documento originale")).toBeNull(); expect(crea).not.toHaveBeenCalled();
});

it("chiusura prima della lettura dei byte non crea un URL tardivo", async () => {
  const file = new File(["%PDF-1.7"], "annullato.pdf", { type: "application/pdf" });
  const view = render(<AnteprimaLocaleOda file={file} aperto />);
  view.rerender(<AnteprimaLocaleOda file={file} aperto={false} />);
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(crea).not.toHaveBeenCalled(); expect(revoca).not.toHaveBeenCalled();
});

it("PDF illeggibile mostra il recupero senza iframe né caricamenti esterni", async () => {
  pdf.getDocument.mockImplementation(() => ({ promise: Promise.reject(new Error("Invalid PDF")), destroy: pdf.destroy }));
  const view = render(<AnteprimaLocaleOda file={new File(["%PDF-rotto"], "rotto.pdf")} aperto />);
  expect(await screen.findByText(/Anteprima non disponibile/)).toBeVisible();
  expect(document.querySelector("iframe")).toBeNull(); expect(crea).not.toHaveBeenCalled();
  view.unmount(); expect(pdf.destroy).toHaveBeenCalledTimes(1);
});

it("chiusura durante render cancella il lavoro della pagina senza errori tardivi", async () => {
  let reject!: (error: Error) => void;
  pdf.render.mockImplementation(() => ({ promise: new Promise((_resolve, r) => { reject = r; }), cancel: pdf.cancel }));
  const view = render(<AnteprimaLocaleOda file={new File(["%PDF-1.7"], "pagina-lenta.pdf")} aperto />);
  await waitFor(() => expect(pdf.render).toHaveBeenCalledTimes(1));
  view.unmount(); expect(pdf.cancel).toHaveBeenCalledTimes(1);
  reject(new Error("Rendering cancelled")); await waitFor(() => expect(pdf.cleanup).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(/Anteprima non disponibile/)).toBeNull();
});
