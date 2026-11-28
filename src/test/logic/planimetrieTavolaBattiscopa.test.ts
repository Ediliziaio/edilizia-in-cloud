import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import esempio from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello.ts";
import { tavolaBattiscopa } from "@/lib/planimetrie/tavolaBattiscopa";

describe("tavola delle finiture", () => {
  it("esporta gli stessi locali del modello senza modificarli e omette il foglio quando il battiscopa è disattivato", async () => {
    const doc = structuredClone(esempio) as unknown as Planimetria;
    const stato = doc.livelli[0].fatto;
    const prima = structuredClone(stato);
    const file = await tavolaBattiscopa(stato, "Appartamento di prova");
    expect(file).not.toBeNull();
    const pdf = await PDFDocument.load(file!);
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getPages()[0].getWidth()).toBeCloseTo(841.89);
    expect(stato).toEqual(prima);
    for (const l of stato.locali) l.finiture = { ...l.finiture, battiscopa: null };
    expect(await tavolaBattiscopa(stato, "Battiscopa escluso")).toBeNull();
  });
  it("riporta anche gli ambienti oltre la prima pagina della legenda", async () => {
    const doc = structuredClone(esempio) as unknown as Planimetria;
    const stato = doc.livelli[0].fatto;
    const locale = stato.locali.find(l => l.destinazione === "camera") ?? stato.locali[0];
    stato.locali = Array.from({ length: 10 }, (_, i) => ({ ...locale, id: "stanza-" + i, nome: "Stanza " + i }));
    const file = await tavolaBattiscopa(stato, "Legenda su due fogli");
    expect((await PDFDocument.load(file!)).getPageCount()).toBe(2);
  });
});
