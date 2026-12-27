import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PrintPreviewModal } from "@/components/shared/PrintPreviewModal";
import { salvaDocumento } from "@/lib/mobile/salvaDocumento";

vi.mock("@/lib/mobile/salvaDocumento", () => ({ salvaDocumento: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const props = { open: true, htmlContent: "<p>Giornata</p>", fileName: "giornale-lavori", onOpenChange: vi.fn() };

it("distingue il file HTML dal comando per salvare il PDF del giornale", async () => {
  render(<PrintPreviewModal {...props} mostraFormati />);
  const download = screen.getByRole("button", { name: "Scarica HTML" });
  expect(screen.getByRole("button", { name: "Stampa o salva PDF" })).toBeTruthy();
  await waitFor(() => expect(download.hasAttribute("disabled")).toBe(false));
  fireEvent.click(download);
  expect(salvaDocumento).toHaveBeenCalledWith(expect.objectContaining({ type: "text/html;charset=utf-8" }), "giornale-lavori.html");
});

it("mantiene il download PDF delle anteprime con generatore dedicato", async () => {
  const pdf = new Blob(["prova"], { type: "application/pdf" });
  render(<PrintPreviewModal {...props} mostraFormati onDownloadPdf={async () => pdf} />);
  expect(screen.queryByText("Scarica HTML")).toBeNull();
  const download = screen.getByRole("button", { name: "Scarica documento" });
  await waitFor(() => expect(download.hasAttribute("disabled")).toBe(false));
  fireEvent.click(download);
  await waitFor(() => expect(salvaDocumento).toHaveBeenCalledWith(pdf, "giornale-lavori.pdf"));
});

it("non offre il salvataggio HTML in modalità solo PDF", () => {
  render(<PrintPreviewModal {...props} soloPdf />);
  expect(screen.queryByRole("button", { name: /Scarica/ })).toBeNull();
  expect(screen.getByRole("button", { name: "Stampa o salva PDF" })).toBeTruthy();
});
