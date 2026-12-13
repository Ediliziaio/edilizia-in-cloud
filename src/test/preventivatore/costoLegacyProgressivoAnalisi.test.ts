import { describe, expect, it } from "vitest";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";
import { analisiVuota, analizzaPreventivo, risorsaVuota, soldi } from "@/lib/preventivi/analisiCosti";
import { economiaAnalisiComputo } from "@/lib/preventivi/analisiCostiEditor";
import { progressioneIniziale, riepilogoProgressivo, type StatoCampoProgressivo } from "@/lib/preventivi/progressioneVoce";

function prepara(costo = "15") {
  const bozza = bozzaVuota();
  bozza.voci = [{ ...voceVuota(), id: "posa", descrizione: "Posa pavimento", quantita: "10", prezzo: "30", costo,
    progressione_dati: progressioneIniziale({ quantita: "10", vendita: "30", costo }) }];
  return bozza;
}
function calcola(bozza: ReturnType<typeof prepara>, analisi = analisiVuota()) {
  const economia = economiaAnalisiComputo(bozza);
  return { economia, risultato: analizzaPreventivo(analisi, economia.voci, economia.imponibile) };
}

describe("stato del costo legacy nell'analisi", () => {
  it.each(["da_definire", "attesa_fornitore", "attesa_misura", "non_applicabile"] as const)("%s conserva la cifra ma non conferma il margine", stato => {
    const bozza = prepara();
    expect(soldi(calcola(bozza).risultato.margine!)).toBe(150);
    bozza.voci[0].progressione_dati!.costo = { stato };
    const { economia, risultato } = calcola(bozza);
    expect(bozza.voci[0].costo).toBe("15");
    expect(economia.voci[0].costoUnitario).toBeNull();
    expect(risultato.costiIncompleti).toBe(true);
    expect(risultato.margine).toBeNull();
    expect(risultato.righe[0].margine).toBeNull();
    expect(riepilogoProgressivo([{ id: "posa", quantita: "10", prezzo: "30", costoUnitario: bozza.voci[0].costo,
      progressione: bozza.voci[0].progressione_dati }]).margineCompleto).toBe(false);
    bozza.voci[0].progressione_dati!.costo = { stato: "confermato" };
    expect(soldi(calcola(bozza).risultato.margine!)).toBe(150);
  });
  it("conserva uno zero confermato e non certifica un costo legacy indicativo", () => {
    const bozza = prepara("0");
    expect(calcola(bozza).economia.voci[0].costoUnitario).toBe(0);
    expect(soldi(calcola(bozza).risultato.margine!)).toBe(300);
    bozza.voci[0].costo = "15";
    bozza.voci[0].progressione_dati!.costo = { stato: "indicativo" };
    expect(soldi(calcola(bozza).risultato.costo)).toBe(150);
    expect(calcola(bozza).risultato.margine).toBeNull();
  });
  it.each(["attesa_fornitore", "indicativo"] satisfies StatoCampoProgressivo["stato"][])("risorse complete sostituiscono il legacy %s senza doppi conteggi", stato => {
    const bozza = prepara();
    bozza.voci[0].progressione_dati!.costo = { stato };
    const analisi = analisiVuota();
    analisi.voci.posa = [{ ...risorsaVuota("manodopera"), nome: "Posatore", prezzo: "120", base: "totale" }];
    const { risultato } = calcola(bozza, analisi);
    expect(soldi(risultato.costo)).toBe(120);
    expect(soldi(risultato.margine!)).toBe(180);
    expect(risultato.incompleto).toBe(false);
    analisi.voci.posa[0].quantita = "";
    expect(calcola(bozza, analisi).risultato.margine).toBeNull();
    expect(calcola(bozza, analisi).risultato.costiIncompleti).toBe(true);
  });
  it("mantiene la semantica delle risorse storiche applicate, senza ereditare l'indicativo del legacy", () => {
    const bozza = prepara();
    bozza.voci[0].progressione_dati!.costo = { stato: "indicativo" };
    const analisi = analisiVuota();
    analisi.voci.posa = [{ ...risorsaVuota("manodopera"), nome: "Posatore", prezzo: "120", base: "totale",
      fonte: "Storico · Da verificare", stima: { origine: "storico" } }];
    expect(soldi(calcola(bozza, analisi).risultato.margine!)).toBe(180);
    expect(analisi.voci.posa[0].fonte).toBe("Storico · Da verificare");
    analisi.voci.posa[0].prezzo = "";
    expect(calcola(bozza, analisi).risultato.margine).toBeNull();
  });
});
