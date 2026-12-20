import { it, expect, vi } from "vitest";
import {
  regionPrompt,
  readBoxes,
} from "../../../shared/render-quality/regions";
import { qualityAudit } from "../../../shared/render-quality/verdict";
import { parseChecks } from "../../../shared/render-quality/criteria";
import { tileSize, finishOnly } from "@/components/render-pavimento/StudioPosa";
import { catalogHints } from "@/components/render/CatalogPdf";
import { quoteAmount } from "@/components/render/RenderProposals";
import type { ConfigurazionePavimento } from "../../../shared/render-floor/types";
vi.mock("@/components/render/RenderPdfDownloadButton", () => ({
  RenderPdfDownloadButton: ():null => null,
}));
const zone = {
  kind: "edit",
  x: 0,
  y: 0,
  right: 90,
  bottom: 90,
  points: [
    { x: 0, y: 5 },
    { x: 80, y: 50 },
    { x: 50, y: 80 },
  ],
};
it("non estende un contorno errato al rettangolo", () => {
  for (const points of [
    [],
    [null, null, null],
    Array(33).fill({ x: 1, y: 2 }),
    [...zone.points, { x: 92, y: 30 }],
    Array(3).fill({ x: 1, y: 1 }),
  ])
    expect(readBoxes([{ ...zone, points }])).toEqual([]);
  expect(regionPrompt({ zone_foto: [zone] })).toContain("EDIT polygon (0,5)");
});
it("limita le etichette delle zone agli elementi dei moduli", () => {
  expect(
    regionPrompt({ zone_foto: [{ ...zone, target: "Lavabo" }] }),
  ).toContain("Lavabo");
  expect(
    regionPrompt({ zone_foto: [{ ...zone, target: "testo esterno" }] }),
  ).not.toContain("testo esterno");
});
it("scarta criteri incerti o non previsti", () => {
  const checks = parseChecks({
    colour: "ok",
    material: "review",
    private: "ok",
    geometry: "maybe",
  });
  expect(checks).toEqual({ colour: "ok", material: "review" });
  expect(
    qualityAudit({ checked: false, pass: true, checks, modelUsed: "demo" }, 2),
  ).not.toHaveProperty("checks");
});
it("mantiene distinti listelli e piastrelle senza propagare dati della stanza", () => {
  const value = {
    formato_piastrella: "30x120",
    larghezza_listello_mm: 110,
    lunghezza_listello_mm: 900,
    note_libere: "A",
    catalogo_reference_ids: ["x"],
    zone_foto: [zone],
  } as unknown as ConfigurazionePavimento;
  expect(tileSize(value, true)).toEqual([900, 110]);
  expect(tileSize(value, false)).toEqual([1200, 300]);
  for (const key of ["note_libere", "catalogo_reference_ids", "zone_foto"])
    expect(finishOnly(value)).not.toHaveProperty(key);
});
it("identifica i campioni senza riportare prezzi nei nomi", () => {
  expect(catalogHints("Art. RT-42 30 x 60 cm satinato 50 EUR")).toBe(
    "RT-42 · 30 x 60 cm · satinato",
  );
  expect(catalogHints("")).toBe("");
});
it("non deduce prezzi mancanti o ambigui", () => {
  expect(quoteAmount("")).toBe("Su richiesta");
  expect(quoteAmount("1200,50")?.replace(".", "")).toContain("1200,50");
  for (const value of ["1.000,00", "-5", "1e5", "1.999"])
    expect(quoteAmount(value)).toBeNull();
});

import { colourContour } from "@/lib/render/colourContour";
import { addProposalFeedback } from "@/lib/render/renderPdf";
import { PDFDocument } from "pdf-lib";
it("arresta il contorno suggerito sul primo contrasto", () => {
  const data = new Uint8ClampedArray(200 * 200 * 4);
  for (let y = 0; y < 200; y++) data[(y * 200 + 120) * 4] = 200;
  const points = colourContour(data, { x: 50, y: 50 }, 40);
  expect(points.length).toBeLessThanOrEqual(32);
  expect(Math.max(...points.map((p) => p.x))).toBe(60);
});
it("conserva preferenza e note alla riapertura del PDF", async () => {
  const base = await PDFDocument.create();
  base.addPage();
  const file = await PDFDocument.load(
    await addProposalFeedback(new Uint8Array(await base.save()).buffer, [
      "A",
      "B",
    ]),
  );
  const form = file.getForm();
  form.getRadioGroup("preferenza").select("2");
  form.getTextField("note_cliente").setText("Finitura opaca");
  const saved = (await PDFDocument.load(await file.save())).getForm();
  expect(saved.getRadioGroup("preferenza").getSelected()).toBe("2");
  expect(saved.getTextField("note_cliente").getText()).toBe("Finitura opaca");
});
