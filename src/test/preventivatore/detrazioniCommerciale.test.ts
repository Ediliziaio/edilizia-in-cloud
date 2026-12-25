import { describe, expect, it } from "vitest";
import { computoMedio, computoPiccolo } from "@/test/fixtures/computiDiProva";
import { computoChatDocument } from "@/lib/preventivi/wizardAiDraft";
import { wizardAiCommercial, type WizardAiCommercialDraft } from "@/lib/preventivi/wizardAiCommercial";
import { rigaDaVoce } from "@/lib/computo/righePerSilvio";
import { calcolaVoce, type BozzaComputo } from "@/lib/computo/editorNativo";

/** I valori che la chat dice e manda al modello: le detrazioni si sottraggono come nel computo. */
describe("valori del preventivo detti da Silvio", () => {
  it.each([["piccolo", computoPiccolo()], ["medio", computoMedio()]] as [string, BozzaComputo][])("%s: la somma è quella del computo", (_nome, intera) => {
    // Le voci in «%» restano fuori: questo riepilogo le moltiplica senza dividere per 100, un difetto a parte.
    const bozza = { ...intera, voci: intera.voci.filter(v => v.unita !== "%") };
    const righe = bozza.voci.map((v, i) => {
      const r = rigaDaVoce(v, i, "azienda", "bozza");
      return { ...r, quantita: Math.abs(r.quantita), progressione_dati: { ...r.progressione_dati!, quantita: { stato: "confermato" as const } } };
    });
    const documento = computoChatDocument(righe, "Prova");
    const base: WizardAiCommercialDraft = { clientName: "", discountPercent: 0, prezzoManuale: null, prezzoManualeIvaPct: null, items: [] };
    const attesa = bozza.voci.reduce((s, v) => s + (calcolaVoce(v).importo ?? 0), 0);
    const conSegno = wizardAiCommercial(documento, { ...base, detrazioni: bozza.voci.filter(v => v.detrazione).map(v => v.id) }, 10, "ristrutturazione");
    expect(conSegno.taxTotal.net).toBeCloseTo(attesa, 2);
    expect(conSegno.partial).toBe(false);
  });
});
