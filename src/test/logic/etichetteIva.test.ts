import { describe, expect, it } from "vitest";
import { etichettaNaturaIva } from "@/lib/fatturazione/etichetteIva";
import { fraseValoreBeniSignificativi } from "@/lib/fatturazione/beniSignificativi";
import { clausola, testoClausolaAllaData } from "@/lib/fatturazione/clausoleFattura";
import { causaleSplitPayment } from "@/lib/orders/generali/fatture";
import { editorReducer, type EditorState } from "@/pages/azienda/fatturazione/editor/useEditorState";
import { NATURE_IVA } from "@/types/fatturazione";

const prima = "2026-12-31";
const dopo = "2027-01-01";

describe("Passaggio al Testo unico IVA", () => {
  it.each([
    ["N6_3", "17 c.6 lett. a ", "64 c.6 lett. a "],
    ["N6.7", "17 c.6 lett. a-ter ", "64 c.6 lett. c "],
    ["N1", "15 ", "29 "],
    ["N4", "10 ", "37 "],
  ])("la natura %s segue la data della fattura", (codice, vecchio, nuovo) => {
    expect(etichettaNaturaIva(codice, prima)).toContain("art. " + vecchio + "DPR 633/72");
    expect(etichettaNaturaIva(codice, dopo)).toContain("art. " + nuovo + "D.Lgs. 10/2026");
  });

  it("non suggerisce articoli scaduti o senza una data verificabile", () => {
    for (const n of Object.keys(NATURE_IVA)) {
      expect(etichettaNaturaIva(n, dopo)).not.toMatch(/633|331\/93|41\/95/);
      expect(etichettaNaturaIva(n, "")).not.toContain("art.");
    }
    expect(etichettaNaturaIva("N6_5", "2031-01-01")).toContain("verificare");
  });

  it("aggiorna le sole causali standard della bozza anche tornando a dicembre", () => {
    const manutenzione = clausola("iva_10_recupero")!;
    const standard = testoClausolaAllaData(manutenzione, prima);
    const personalizzata = standard + " Riferimento al precedente SAL";
    const causale = [standard, fraseValoreBeniSignificativi(13608.52, prima), personalizzata, causaleSplitPayment(prima)];
    const bozza: EditorState = { stato: "bozza", data_emissione: prima, causale, righe: [] };
    const cambio = { type: "SET_FIELD" as const, field: "data_emissione", value: dopo };
    const nuova = editorReducer(bozza, cambio);
    expect(nuova.causale).toEqual([
      expect.stringContaining("parte IV, n. 121, D.Lgs. 10/2026"),
      expect.stringContaining("art. 35, comma 4, D.Lgs. 10/2026 e DM 29/12/1999 il valore complessivo dei beni significativi è pari a € 13.608,52"),
      personalizzata, causaleSplitPayment(dopo),
    ]);
    expect(editorReducer(nuova, { ...cambio, value: prima }).causale).toEqual(causale);
    expect(editorReducer({ ...bozza, stato: "emessa" }, cambio).causale).toEqual(causale);
  });
});
