import { describe, expect, it } from "vitest";
import { computoMedio, computoPiccolo } from "@/test/fixtures/computiDiProva";
import { computoChatDocument } from "@/lib/preventivi/wizardAiDraft";
import { wizardAiCommercial, type WizardAiCommercialDraft } from "@/lib/preventivi/wizardAiCommercial";
import { rigaDaVoce } from "@/lib/computo/righePerSilvio";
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
});
