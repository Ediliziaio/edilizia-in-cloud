/**
 * `variante-commessa` non legge il codice della variante: usa un pacchetto precompilato, che non si aggiorna da solo.
 * Il 23/12/2026 era fermo al 10/11: a ogni salvataggio il server buttava via il costo scritto sulle voci, aggiunto il
 * 26/11, e nessun controllo lo diceva.
 */
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { emptyVariationDraft, variationDocumentParts } from "@/lib/orders/variationDraft";
import { validateVariationWorkspace } from "@/lib/orders/variationWorkspace";

describe("il pacchetto della variante", () => {
  it("è costruito dal codice di adesso", () => {
    expect(() => execFileSync(process.execPath, ["scripts/variation-render/build.mjs", "--controlla"], { stdio: "pipe" })).not.toThrow();
  });
});

describe("il costo di una voce", () => {
  const bozza = { ...emptyVariationDraft(), title: "Tramezzo in più", description: "Un tramezzo", pricing: "voci" as const,
    lines: [{ id: "11111111-1111-4111-8111-111111111111", description: "Tramezzo", quantity: "10", price: "45", unit: "m²", cost: "28,50" }] };

  it("resta nella bozza salvata e non entra nel documento per il cliente", () => {
    const { content } = validateVariationWorkspace(bozza, { orderCode: "C-1" });
    expect(content.lines[0].cost).toBe("28,50");
    const documento = variationDocumentParts(content);
    expect(documento.righe).toEqual([{ descrizione: "Tramezzo", quantita: 10, unita: "m²", prezzo: 45, importo: 450 }]);
    expect(JSON.stringify(documento)).not.toMatch(/28,50|28\.5|cost/);
  });
});
