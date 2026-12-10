import { Blob as NodeBlob } from "node:buffer";
import { PDFDocument } from "pdf-lib";
import { expect, it, vi } from "vitest";
import esempio from "../../../shared/planimetrie/esempi/trilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { confrontoArrediPdf } from "@/lib/planimetrie/confrontoArrediPdf";

const pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4d0AAAAASUVORK5CYII=";
const scatti = vi.hoisted(() => vi.fn());
vi.mock("@/components/planimetrie/tred/fotogramma", () => ({ catturaVistaProgetto: async (opzioni: unknown) => {
  scatti(opzioni);
  return new NodeBlob([Buffer.from(pixel, "base64")], { type: "image/png" });
} }));

it("crea tre pagine con immagini dal modello e conserva la proposta usata come sorgente", async () => {
  const doc = structuredClone(esempio) as unknown as Planimetria;
  const piano = doc.livelli[0], proposta = piano.proposte[0];
  const bagno = proposta.locali.find(l => l.destinazione === "bagno")!;
  const prima = structuredClone(doc);
  const dati = await confrontoArrediPdf(doc, { livelloId: piano.id, propostaId: proposta.id, localeId: bagno.id, versione: 4 });
  const pdf = await PDFDocument.load(dati);
  expect(pdf.getPageCount()).toBe(3);
  expect(scatti).toHaveBeenCalledTimes(3);
  expect(scatti.mock.calls.every(([v]) => v.pianta.locali.length === 1 && v.pianta.locali[0].id === bagno.id)).toBe(true);
  expect(doc).toEqual(prima);
});
