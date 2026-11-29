import { describe, expect, it } from "vitest";
import { piantaCollaudoConVariante } from "../fixtures/piantaCollaudo";
import { creaInterventoEdilizio } from "../../../shared/planimetrie/interventiEdilizi";
import { studioVariante } from "@/lib/planimetrie/studioImmobiliare";
import { FONTI_VUOTE } from "@/lib/planimetrie/prezziProposti";
import { confrontaComputoConPianta, misureDalProgetto, vociDallaPianta, type OrigineComputoPianta } from "@/lib/computo/computoDallaPianta";
import { calcolaVoce } from "@/lib/computo/editorNativo";
const origine: OrigineComputoPianta = { id: "00000000-0000-4000-8000-000000000001", livelloId: "pt", propostaId: "A", titolo: "Collaudo", versione: 1 };
function scenario() {
  const d = piantaCollaudoConVariante(), p = d.livelli[0].proposte[0], l = p.locali[0];
  p.interventiEdilizi = [creaInterventoEdilizio("risanamento", "umidita-test")];
  p.interventiEdilizi[0].oggetti = [{ tipo: "locale", id: l.id }];
  p.superficiFiniture = [{ id: "ciclo-test", nome: "Finitura di dettaglio", tipo: "pavimento", quotaCm: 0, localeId: l.id, poligono: l.contorno, origine: "rilevata", materiale: "Materiale da progetto test", sfridoPercento: 7, strati: [{ id: "strato-test", nome: "Strato da rilievo", funzione: "finitura", spessoreCm: 1, origine: "rilevata" }], ciclo: [{ id: "primer-kg", nome: "Primer da scheda test", consumoPerMq: .2, mani: 2, unita: "kg" }, { id: "finitura-l", nome: "Finitura da scheda test", consumoPerMq: .1, mani: 2, unita: "l" }] }];
  p.prezziLavorazioni = { ...p.prezziLavorazioni };
  for (const r of studioVariante(d, "A").righe.filter(r => r.id.startsWith("opera-") || r.id.startsWith("superficie-"))) p.prezziLavorazioni[r.id] = { unita: r.unita, importo: 7, fonte: "Offerta tecnica test", tariffa: "TEST.01", data: "2026-11-29" };
  return d;
}
describe("importazione delle nuove schede nel computo del gestionale", () => {
  it("importa tutte le righe dettagliate una sola volta, comprese masse e litri, con la fonte del prezzo", () => {
    const d = scenario(), righe = studioVariante(d, "A").righe.filter(r => r.id.startsWith("opera-") || r.id.startsWith("superficie-"));
    const misure = misureDalProgetto(d, origine, FONTI_VUOTE).filter(m => m.chiave.startsWith("opera:scheda:"));
    expect(misure).toHaveLength(righe.length); expect(new Set(misure.map(m => m.chiave)).size).toBe(misure.length);
    expect(misure.map(m => m.unita)).toEqual(expect.arrayContaining(["kg", "l"]));
    for (const r of righe) {
      const m = misure.find(m => m.chiave === `opera:scheda:${r.id}`)!;
      expect(m.quantita).toBe(r.quantificazioneSospesa ? null : r.quantita);
      expect(m.prezzo?.fonte).toBe("Offerta tecnica test"); expect(m.calcolo).toContain(r.criterio);
    }
    const voci = vociDallaPianta(misure, 1);
    expect(voci.find(v => v.unita === "kg")?.prezzo).toBe("7");
    expect(voci.find(v => v.unita === "l")?.noteMisure).toBeTruthy();
  });
  it("mantiene le opere senza riscontro fuori da quantità e importi anche dopo l'importazione", () => {
    const d = scenario(), misure = misureDalProgetto(d, origine, FONTI_VUOTE).filter(m => m.chiave.includes("opera-pt-umidita-test"));
    expect(misure.length).toBeGreaterThan(0); expect(misure.every(m => m.quantita === null && m.quantificazioneSospesa)).toBe(true);
    for (const v of vociDallaPianta(misure, 1)) {
      expect(v.daQuantificare).toBe(true); expect(v.misure[0].formula).toBe("");
      expect(v.misure[0].descrizione).toContain("Riscontro del tecnico");
      expect(calcolaVoce(v)).toMatchObject({ quantita: null, importo: null });
    }
  });
  it("una nuova sospensione revoca una quantità precedentemente importata senza riusare numeri obsoleti", () => {
    const d = scenario(), attuali = misureDalProgetto(d, origine, FONTI_VUOTE).filter(m => m.chiave.includes("opera-pt-umidita-test"));
    const precedenti = attuali.map(m => ({ ...m, quantita: 20, quantificazioneSospesa: false }));
    const voci = vociDallaPianta(precedenti, 1);
    expect(calcolaVoce(voci[0]).importo).toBe(140);
    const sync = confrontaComputoConPianta(voci, attuali, 2, precedenti);
    expect(sync.voci.every(v => v.daQuantificare && v.misure.every(m => m.formula === ""))).toBe(true);
    expect(sync.voci.every(v => calcolaVoce(v).importo === null)).toBe(true);
    expect(sync.disponibili).toEqual([]);
  });
  it("senza autorizzazione agli importi non trasferisce prezzi delle schede", () => {
    expect(misureDalProgetto(scenario(), origine).every(m => !m.prezzo)).toBe(true);
  });
});
