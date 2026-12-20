// @vitest-environment node
import { expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { unisciDocumenti } from "@/lib/orders/pdfMultiplo";

async function crea(id: string) {
  const doc = await PDFDocument.create();
  doc.addPage([Number(id), 400]);
  doc.addPage([Number(id), 500]);
  return new Blob([new Uint8Array(await doc.save())]);
}

it("mantiene tutte le pagine e l'ordine senza duplicare documenti", async () => {
  const file = await unisciDocumenti(["300","200","300"], crea, vi.fn());
  const doc = await PDFDocument.load(await file.arrayBuffer());
  expect(doc.getPages().map(p => p.getWidth())).toEqual([300,300,200,200]);
});
it("non consegna file parziali se una lettura fallisce", async () => {
  await expect(unisciDocumenti(["300","x"], id => id === "x" ? Promise.reject(new Error("rete")) : crea(id), vi.fn())).rejects.toThrow("rete");
  await expect(unisciDocumenti([], crea, vi.fn())).rejects.toThrow("Selezione");
});
