import { describe, expect, it } from "vitest";
import { bozzaPulita, calaIlContratto, campoDaCorreggere, deltaBozza, importoDigitato, leggiImporto } from "@/lib/orders/variationCampi";
import { emptyVariationDraft, prepareVariation, variationDocumentParts, type VariationDraft } from "@/lib/orders/variationDraft";

const bozza = (altro: Partial<VariationDraft> = {}): VariationDraft => ({ ...emptyVariationDraft(), title: "Punti luce", description: "Due in cucina", amount: "100", ...altro });
const voce = (altro: Record<string, string> = {}) => ({ id: "a", description: "Punto luce", quantity: "2", price: "85,50", ...altro });

describe("Gli importi come si scrivono", () => {
  it.each([
    ["1.250,00", 1250], ["1.250", 1250], ["12.345.678,9", 12345678.9], ["€ 1.250,50", 1250.5], ["1250 €", 1250], ["1 250,00", 1250],
    ["-1.250,00", -1250], ["− 900", -900], ["1,250.00", 1250], ["85,50", 85.5], ["85.5", 85.5], ["0", 0], ["1250", 1250],
  ])("«%s» vale %s", (scritto, atteso) => {
    expect(leggiImporto(scritto)).toBe(atteso);
    // Quello che si salva lo deve capire anche il server, che è severo.
    expect(importoDigitato(scritto)).toMatch(/^-?\d+([.,]\d{1,2})?$/);
  });
  it.each(["", "abc", "12abc", "1,2,3", "12,345", "1.25.00", "1.2500", "0.125", "1e3"])("«%s» non si indovina", scritto => {
    expect(leggiImporto(scritto)).toBeNull();
  });
  it("quello che non si capisce resta com'è stato scritto", () => expect(importoDigitato(" 12,345 ")).toBe("12,345"));
});

describe("La bozza prima di salvarla", () => {
  it("mette gli importi nella forma del server e toglie le righe lasciate vuote", () => {
    const pulita = bozzaPulita(bozza({ pricing: "voci", amount: "1.250,00", estimatedCost: "€ 1.000", days: "",
      lines: [voce({ price: "1.085,50" }), voce({ id: "b", description: "", price: "", quantity: "1" })] }));
    expect(pulita).toMatchObject({ amount: "1250,00", estimatedCost: "1000", days: "0" });
    expect(pulita.lines).toHaveLength(1);
    expect(prepareVariation(pulita).impatto_economico).toBe(2171);
  });
  it("se le righe sono tutte vuote ne resta una da compilare", () => {
    expect(bozzaPulita(bozza({ pricing: "voci", lines: [voce({ description: "", price: "" })] })).lines).toHaveLength(1);
  });
  it("l'unità scelta arriva nel documento", () => {
    expect(variationDocumentParts(bozzaPulita(bozza({ pricing: "voci", lines: [voce({ unit: "cad" })] }))).righe[0].unita).toBe("cad");
  });
});

describe("Il campo da correggere", () => {
  it.each<[string, Partial<VariationDraft>]>([
    ["variation-title", { title: " " }], ["variation-description", { description: "" }], ["variation-amount", { amount: "" }],
    ["variation-amount", { amount: "-5" }], ["variation-amount", { kind: "riduzione", amount: "-5" }], ["variation-days", { days: "1.5" }],
    ["variation-estimated-cost", { estimatedCost: "boh" }], ["variation-add-line", { pricing: "voci", lines: [] }],
    ["variation-line-0", { pricing: "voci", lines: [voce({ description: "" })] }], ["variation-quantity-0", { pricing: "voci", lines: [voce({ quantity: "0" })] }],
    ["variation-price-1", { pricing: "voci", lines: [voce(), voce({ id: "b", price: "x" })] }], ["variation-price-0", { pricing: "voci", lines: [voce({ price: "-5" })] }],
  ])("%s", (campo, altro) => {
    const pulita = bozzaPulita(bozza(altro));
    expect(campoDaCorreggere(pulita)?.campo).toBe(campo);
    expect(() => prepareVariation(pulita)).toThrow();
  });
  it.each<Partial<VariationDraft>>([{}, { amount: "1.250,00" }, { kind: "modifica", amount: "-40" }, { kind: "riduzione" }, { days: "" }, { pricing: "voci", lines: [voce()] }])("nessuno: la variante passa %j", altro => {
    const pulita = bozzaPulita(bozza(altro));
    expect(campoDaCorreggere(pulita)).toBeNull();
    expect(() => prepareVariation(pulita)).not.toThrow();
  });
});

describe("Sale o scende il contratto", () => {
  it("una modifica in meno scende, anche se non è una «riduzione»", () => {
    expect(calaIlContratto(bozza({ kind: "modifica", amount: "-900" }))).toBe(true);
    expect(calaIlContratto(bozza({ kind: "modifica", amount: "900" }))).toBe(false);
    expect(calaIlContratto(bozza({ kind: "riduzione", amount: "" }))).toBe(true);
    expect(deltaBozza(bozza({ kind: "riduzione", amount: "1.000" }))).toBe(-1000);
    expect(deltaBozza(bozza({ amount: "" }))).toBeNull();
  });
});
