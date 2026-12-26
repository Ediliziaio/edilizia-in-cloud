import { describe, expect, it } from "vitest";
import { computoMedio, computoPiccolo } from "@/test/fixtures/computiDiProva";
import { computoChatDocument } from "@/lib/preventivi/wizardAiDraft";
import { wizardAiCommercial, type WizardAiCommercialDraft } from "@/lib/preventivi/wizardAiCommercial";
import { rigaDaVoce } from "@/lib/computo/righePerSilvio";
import { riepilogoElencoComputo } from "@/lib/computo/totaleComputo";
import { calcolaVoce, type BozzaComputo } from "@/lib/computo/editorNativo";

/** I valori che la chat dice e manda al modello: le detrazioni si sottraggono e le voci in «%» si dividono per 100, come nel computo. */
describe("valori del preventivo detti da Silvio", () => {
  it.each([["piccolo", computoPiccolo()], ["medio", computoMedio()]] as [string, BozzaComputo][])("%s: la somma è quella del computo", (_nome, bozza) => {
    const righe = bozza.voci.map((v, i) => {
      const r = rigaDaVoce(v, i, "azienda", "bozza");
      return { ...r, quantita: Math.abs(r.quantita), progressione_dati: { ...r.progressione_dati!, quantita: { stato: "confermato" as const } } };
    });
    const documento = computoChatDocument(righe, "Prova");
    const base: WizardAiCommercialDraft = { clientName: "", discountPercent: 0, prezzoManuale: null, prezzoManualeIvaPct: null, items: [] };
    const attesa = bozza.voci.reduce((s, v) => s + (calcolaVoce(v).importo ?? 0), 0);
    const conSegno = wizardAiCommercial(documento, { ...base, percentualiSuCento: true, detrazioni: bozza.voci.filter(v => v.detrazione).map(v => v.id) }, 10, "ristrutturazione");
    expect(conSegno.taxTotal.net).toBeCloseTo(attesa, 2);
    expect(conSegno.partial).toBe(false);
  });
  it("una voce in «%» senza quantità resta da completare, non vale zero", () => {
    const voce = computoMedio().voci.find(v => v.unita === "%")!;
    const riga = rigaDaVoce({ ...voce, quantita: "", misure: [] }, 0, "azienda", "bozza");
    const documento = computoChatDocument([riga], "Prova");
    documento.lines[0].draftIncluded = true;
    expect(wizardAiCommercial(documento, { clientName: "", discountPercent: 0, prezzoManuale: null, prezzoManualeIvaPct: null, items: [], percentualiSuCento: true }, 10, "ristrutturazione").partial).toBe(true);
  });
  it.each([["piccolo", computoPiccolo(), ["4.133,01", "137,21", "599,13", "4.732,14"]], ["medio", computoMedio(), ["58.986,26", "5.898,63", "64.884,89"]]] as [string, BozzaComputo, string[]][])(
    "%s: dice i totali del computo, con sconto e senza le voci facoltative", (_nome, bozza, cifre) => {
      const documento = computoChatDocument(bozza.voci.map((v, i) => { const r = rigaDaVoce(v, i, "azienda", "bozza"); return { ...r, quantita: Math.abs(r.quantita) }; }), "Prova");
      const base: WizardAiCommercialDraft = { clientName: "", discountPercent: 0, prezzoManuale: null, prezzoManualeIvaPct: null, items: [] };
      const { summary, evidence, taxTotal } = wizardAiCommercial(documento, base, 10, "ristrutturazione", riepilogoElencoComputo(bozza));
      for (const cifra of cifre) { expect(summary).toContain(cifra); expect(evidence).toContain(cifra); }
      expect(taxTotal.net).toBe(riepilogoElencoComputo(bozza)!.imponibile);
      const senza = wizardAiCommercial(documento, base, 10, "ristrutturazione", null);
      expect(senza.partial).toBe(true);
      expect(senza.summary).toContain("Sconto e voci escluse non ancora applicati");
    });
});
