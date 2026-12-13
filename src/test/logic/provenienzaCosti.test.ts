import { describe, expect, it } from "vitest";
import type { VoceAnalisi } from "@/lib/preventivi/analisiCosti";
import { confrontoConsuntivoPreventivo, provenienzaRisorsaCosto } from "@/lib/preventivi/provenienzaCosti";
import { confrontaStorico, metadatiStorico, type RiferimentoStorico } from "@/lib/preventivi/stimaCostiStorici";
const campione = (n: number, costo = 100, data = "2026-10-01"): RiferimentoStorico => ({
  id: `id-${n}`, commessaId: `commessa-${n}`, numero: `${n}`, codice: "x", descrizione: "Posa pavimenti",
  tipoLavoro: null, unita: "mq", quantita: 10, completataIl: data, stessoCodice: true, ore: 0,
  kmAndata: null, kmRimborsati: null, tariffaKm: null, vendutoUnitario: null,
  costi: { acquisti: costo, operai: 0, ditte: 0, mezzi: 0, altri: 0, trasporti: 0 },
});
describe("provenienza e confronto costi", () => {
  it("distingue campione recente coerente, singolo, datato e molto variabile", () => {
    const al = new Date("2026-12-02");
    expect(metadatiStorico([campione(1), campione(2), campione(3)], al).attendibilita).toBe("Indicativa");
    expect(metadatiStorico([campione(1)], al).attendibilita).toBe("Da verificare");
    expect(metadatiStorico([campione(1, 100, "2024-01-01")], al).datati).toBe(1);
    expect(metadatiStorico([campione(1), campione(2), campione(3, 500)], al).dispersi).toBe(true);
  });
  it("non presenta la data di calcolo come data del prezzo né una fonte come verificata", () => {
    expect(provenienzaRisorsaCosto({ fonte: "Storico · COMM-1", stima: { origine: "storico", calcolataIl: "2026-12-02T00:00:00Z" } })).toMatchObject({ data: null, attendibilita: "Da verificare" });
    expect(provenienzaRisorsaCosto({ fonte: "Offerta fornitore" }).attendibilita).toBe("Non dichiarata");
    expect(provenienzaRisorsaCosto({ fonte: "Proposta Silvio · da verificare" }).attendibilita).toBe("Da verificare");
    expect(provenienzaRisorsaCosto({ fonte: "Storico · Dati al 2024-01-01 · Indicativa · 3 consuntivi" }, new Date("2026-12-02")).attendibilita).toBe("Da verificare");
    expect(provenienzaRisorsaCosto({ fonte: "Storico · Dati al 2026-10-01 · Indicativa · 3 consuntivi" }, new Date("2026-12-02"))).toMatchObject({ data: "2026-10-01", attendibilita: "Indicativa" });
  });
  it("rifiuta date invalide e quantità incompatibili anche con lo stesso codice", () => {
    const voce: VoceAnalisi = { id: "v", codice: "x", descrizione: "Posa pavimenti", fase: "", quantita: 10, unita: "mq", prezzo: null, vendita: null, costoUnitario: null, inclusa: true };
    expect(confrontaStorico(voce, [campione(1, 100, "non-data"), { ...campione(2), quantita: 100 }])).toEqual([]);
    expect(confrontaStorico(voce, [campione(1)], { al: "non-data" })).toEqual([]);
    expect(confrontaStorico({ ...voce, descrizione: "Fornitura e posa infissi PVC" }, [{ ...campione(1), descrizione: "Fornitura e posa infissi legno" }])).toEqual([]);
  });
  it("confronta solo dati completi della stessa azienda e commessa e conserva lo zero", () => {
    const contesto = { companyId: "a", commessaId: "c" };
    const reale = { ...contesto, costo: 0, completo: true };
    expect(confrontoConsuntivoPreventivo(100, reale, contesto)).toMatchObject({ differenza: -100, percentuale: -100 });
    expect(confrontoConsuntivoPreventivo(0, reale, contesto)).toMatchObject({ differenza: 0, percentuale: null });
    expect(confrontoConsuntivoPreventivo(100, { ...reale, companyId: "b" }, contesto)).toBeNull();
    expect(confrontoConsuntivoPreventivo(100, { ...reale, commessaId: "altro" }, contesto)).toBeNull();
    expect(confrontoConsuntivoPreventivo(100, { ...reale, completo: false }, contesto)).toBeNull();
    expect(confrontoConsuntivoPreventivo(null, reale, contesto)).toBeNull();
  });
});
