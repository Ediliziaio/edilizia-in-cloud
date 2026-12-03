import { describe, expect, it } from "vitest";
import { bozzaVuota, calcolaVoce, voceVuota } from "@/lib/computo/editorNativo";
import { analizzaEconomia } from "@/lib/computo/economiaComputo";
import { analisiVuota, analizzaPreventivo, risorsaVuota, soldi } from "@/lib/preventivi/analisiCosti";
import { economiaAnalisiComputo } from "@/lib/preventivi/analisiCostiEditor";
import { progressioneIniziale } from "@/lib/preventivi/progressioneVoce";

function prepara() {
  const bozza = bozzaVuota();
  bozza.voci = [{ ...voceVuota(), id: "percentuale", descrizione: "Lavorazione a percentuale", unita: "%", quantita: "1000", prezzo: "5", costo: "2",
    progressione_dati: progressioneIniziale({ quantita: 1000, vendita: 5, costo: 2 }) }];
  return bozza;
}
function dettaglio(bozza: ReturnType<typeof prepara>, analisi = analisiVuota()) {
  const economia = economiaAnalisiComputo(bozza);
  return analizzaPreventivo(analisi, economia.voci, economia.imponibile);
}

describe("costo legacy percentuale del computo nativo", () => {
  it("base 1000, vendita 5% e costo 2% producono vendita 50, costo 20 e margine 30", () => {
    const bozza = prepara();
    const analisi = dettaglio(bozza);
    expect(calcolaVoce(bozza.voci[0]).importo).toBe(50);
    expect(economiaAnalisiComputo(bozza).voci[0]).toMatchObject({ quantita: 1000, unita: "%", prezzo: null, costoUnitario: 0.02 });
    expect(soldi(analisi.costo)).toBe(20);
    expect(soldi(analisi.margine!)).toBe(30);
    expect(analizzaEconomia(bozza)).toMatchObject({ netto: 50, costo: 20, margine: 30 });
    expect(bozza.voci[0]).toMatchObject({ prezzo: "5", costo: "2", quantita: "1000" });
  });
  it("mantiene mancante un costo percentuale in attesa, senza trasformarlo in zero", () => {
    const bozza = prepara(); bozza.voci[0].progressione_dati!.costo = { stato: "attesa_fornitore" };
    expect(economiaAnalisiComputo(bozza).voci[0].costoUnitario).toBeNull();
    expect(dettaglio(bozza)).toMatchObject({ costo: 0, costiIncompleti: true, margine: null });
    expect(analizzaEconomia(bozza)).toMatchObject({ costo: 0, margine: null, vociSenzaCosto: 1 });
    expect(bozza.voci[0].costo).toBe("2");
  });
  it("non divide per cento una risorsa totale che sostituisce il costo percentuale", () => {
    const bozza = prepara(); const analisi = analisiVuota();
    analisi.voci.percentuale = [{ ...risorsaVuota("altro"), nome: "Risorsa totale", prezzo: "12" }];
    expect(soldi(dettaglio(bozza, analisi).costo)).toBe(12);
    expect(analizzaEconomia(bozza, analisi)).toMatchObject({ costo: 12, margine: 38 });
  });
  it("conserva l’unità fisica delle risorse unitarie senza applicare una seconda percentuale", () => {
    const bozza = prepara(); const analisi = analisiVuota();
    analisi.voci.percentuale = [{ ...risorsaVuota("altro"), nome: "Risorsa per unità di base", prezzo: "0,01", base: "unitaria" }];
    expect(soldi(dettaglio(bozza, analisi).costo)).toBe(10); // 1000 × 0,01 €, non 0,10 €
    expect(analizzaEconomia(bozza, analisi)).toMatchObject({ costo: 10, margine: 40 });
  });
});
