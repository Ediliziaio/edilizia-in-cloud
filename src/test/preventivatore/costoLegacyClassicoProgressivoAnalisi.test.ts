import { describe, expect, it } from "vitest";
import { analisiVuota, analizzaPreventivo, risorsaVuota, soldi } from "@/lib/preventivi/analisiCosti";
import { economiaAnalisiClassica } from "@/lib/preventivi/analisiCostiEditor";
import { progressioneIniziale, type StatoCampoProgressivo } from "@/lib/preventivi/progressioneVoce";
import type { QuoteItemPro } from "@/types/quoteItem";

function riga(prezzoAcquisto: number | null, stato?: StatoCampoProgressivo["stato"]): QuoteItemPro {
  const progressione = progressioneIniziale({ quantita: 10, vendita: 30, costo: prezzoAcquisto });
  if (stato) progressione.costo = { stato };
  return {
    id: "posa", analisi_riga_id: "posa", item_type: "service", item_category: "posa",
    name: "Posa pavimento", description: "Posa pavimento", quantity: 10, unit_price: 30,
    discount_percent: 0, vat_rate: 22, unit_of_measure: "mq", sort_order: 0,
    prezzo_acquisto: prezzoAcquisto, mostra_nel_pdf: true, is_optional: false,
    progressione_dati: stato ? progressione : undefined,
  };
}
function calcola(voce: QuoteItemPro, analisi = analisiVuota()) {
  const voci = economiaAnalisiClassica([voce], 300);
  return { voci, risultato: analizzaPreventivo(analisi, voci, 300) };
}

describe("costo legacy progressivo del preventivo classico", () => {
  it.each(["da_definire", "attesa_fornitore", "attesa_misura", "non_applicabile"] as const)("%s non usa la cifra memorizzata per un margine definitivo", stato => {
    const voce = riga(15, stato);
    expect(calcola(voce).voci[0].costoUnitario).toBeNull();
    expect(calcola(voce).risultato.margine).toBeNull();
    expect(voce.prezzo_acquisto).toBe(15);
    voce.progressione_dati!.costo = { stato: "confermato" };
    expect(soldi(calcola(voce).risultato.margine!)).toBe(150);
  });
  it("preserva lo zero confermato senza rivalutare lo zero storico privo di stato", () => {
    expect(calcola(riga(0, "confermato")).voci[0].costoUnitario).toBe(0);
    expect(soldi(calcola(riga(0, "confermato")).risultato.margine!)).toBe(300);
    expect(calcola(riga(0)).voci[0].costoUnitario).toBeNull();
    expect(calcola(riga(0)).risultato.margine).toBeNull();
    expect(calcola(riga(null, "confermato")).voci[0].costoUnitario).toBeNull();
    expect(soldi(calcola(riga(15)).risultato.margine!)).toBe(150);
  });
  it("un indicativo legacy resta indicativo, ma una composizione completa lo sostituisce", () => {
    const voce = riga(15, "indicativo");
    expect(calcola(voce).voci[0].costoUnitario).toBe(15);
    expect(calcola(voce).risultato.margine).toBeNull();
    const analisi = analisiVuota();
    analisi.voci.posa = [{ ...risorsaVuota("manodopera"), nome: "Posatore", prezzo: "120", base: "totale" }];
    expect(soldi(calcola(voce, analisi).risultato.margine!)).toBe(180);
    voce.progressione_dati!.costo = { stato: "attesa_fornitore" };
    expect(soldi(calcola(voce, analisi).risultato.margine!)).toBe(180);
    analisi.voci.posa[0].prezzo = "";
    expect(calcola(voce, analisi).risultato.margine).toBeNull();
  });
  it.each(["esclusa", "alternativa_non_scelta", "opzionale", "alternativa_scelta"] as const)("%s non sottrae ricavo alle voci incluse", caso => {
    const prima = { ...riga(50), id: "prima", analisi_riga_id: "prima", quantity: 1, unit_price: 100,
      progressione_dati: progressioneIniziale({ quantita: 1, vendita: 100, costo: 50 }) };
    const seconda = { ...prima, id: "seconda", analisi_riga_id: "seconda",
      progressione_dati: progressioneIniziale({ quantita: 1, vendita: 100, costo: 50 }), is_optional: caso === "opzionale" };
    if (caso === "esclusa") seconda.progressione_dati.partecipazione = "esclusa";
    if (caso.startsWith("alternativa")) {
      seconda.progressione_dati.partecipazione = "alternativa";
      seconda.progressione_dati.gruppoAlternativa = "finitura";
      seconda.progressione_dati.alternativaSelezionata = caso === "alternativa_scelta";
    }
    const imponibile = caso === "alternativa_scelta" ? 200 : 100;
    const voci = economiaAnalisiClassica([prima, seconda], imponibile);
    expect(voci[0].vendita).toBe(100);
    expect(voci.filter(v => v.inclusa).reduce((s, v) => s + (v.vendita ?? 0), 0)).toBe(imponibile);
    const risultato = analizzaPreventivo(analisiVuota(), voci, imponibile);
    expect(soldi(risultato.margine!)).toBe(caso === "alternativa_scelta" ? 100 : 50);
  });
});
