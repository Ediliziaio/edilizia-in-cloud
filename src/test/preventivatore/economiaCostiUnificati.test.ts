import { describe, expect, it } from "vitest";
import { analizzaEconomia, pianiPredefiniti } from "@/lib/computo/economiaComputo";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";
import { analisiVuota, risorsaVuota } from "@/lib/preventivi/analisiCosti";
import { progressioneIniziale } from "@/lib/preventivi/progressioneVoce";

function scenario() {
  const bozza = bozzaVuota();
  bozza.ivaModalita = "applicata"; bozza.ivaAliquota = "22";
  bozza.voci = [
    { ...voceVuota(), id: "idrico", descrizione: "Impianto idrico", capitolo: "Impianti", quantita: "85", unita: "corpo", prezzo: "1600", costo: "999", corpo: true,
      progressione_dati: progressioneIniziale({ quantita: 85, vendita: 1600, costo: 999, basePrezzo: "corpo" }) },
    { ...voceVuota(), id: "demolizione", descrizione: "Demolizione", capitolo: "Opere", quantita: "22", unita: "mq", prezzo: "25", costo: "15",
      progressione_dati: progressioneIniziale({ quantita: 22, vendita: 25, costo: 15 }) },
  ];
  const analisi = analisiVuota();
  analisi.voci.idrico = [
    { ...risorsaVuota("materiale"), nome: "Materiali", prezzo: "650" },
    { ...risorsaVuota("manodopera"), nome: "Idraulico", quantita: "10", prezzo: "40" },
  ];
  return { bozza, analisi };
}

describe("Economia usa gli stessi costi dell'analisi dettagliata", () => {
  it("sostituisce il costo precedente senza moltiplicare il corpo né modificare la bozza", () => {
    const { bozza, analisi } = scenario();
    const esito = analizzaEconomia(bozza, analisi);
    expect(esito).toMatchObject({ netto: 2150, costo: 1380, margine: 770, vociSenzaCosto: 0 });
    expect(esito.perCapitolo.get("Impianti")).toMatchObject({ costo: 1050, ricavo: 1600, completo: true });
    expect(esito.progressivo).toMatchObject({ costiConosciuti: 1380, margineCompleto: true, vociCostoAperto: 0 });
    expect(bozza.voci[0].costo).toBe("999");
  });
  it("ripartisce fase e percentuali comuni una sola volta e usa quei costi anche nella cassa", () => {
    const { bozza, analisi } = scenario();
    analisi.fasi.Impianti = [{ ...risorsaVuota("nolo"), nome: "Mezzo dedicato", prezzo: "200" }];
    analisi.generali = [{ ...risorsaVuota("spese"), nome: "Spese comuni", base: "percentuale", prezzo: "10" }];
    bozza.cronoprogramma.fasi = [{ id: "fase", nome: "Impianti", inizio: 1, durata: 20, nota: "" }];
    bozza.pianoPagamenti.rate = pianiPredefiniti(20)[3].rate();
    const esito = analizzaEconomia(bozza, analisi);
    expect(esito).toMatchObject({ costo: 1738, margine: 412 }); // 1050+330+200+(1580*10%)
    expect([...esito.perCapitolo.values()].reduce((s, r) => s + r.costo, 0)).toBeCloseTo(1738, 8);
    expect(esito.cassa?.at(-1)?.saldo).toBe(412);
  });
  it("non completa margine e cassa usando il costo precedente quando una risorsa è incompleta", () => {
    const { bozza, analisi } = scenario();
    analisi.voci.idrico[1].prezzo = "";
    bozza.cronoprogramma.fasi = [{ id: "fase", nome: "Impianti", inizio: 1, durata: 20, nota: "" }];
    bozza.pianoPagamenti.rate = pianiPredefiniti(20)[3].rate();
    expect(analizzaEconomia(bozza, analisi)).toMatchObject({ costo: 980, margine: null, cassa: null, vociSenzaCosto: 1 });
  });
  it("esclude un valore legacy in attesa ma conserva uno zero confermato", () => {
    const { bozza, analisi } = scenario();
    bozza.voci[1].progressione_dati!.costo = { stato: "attesa_fornitore" };
    expect(analizzaEconomia(bozza, analisi)).toMatchObject({ costo: 1050, margine: null, vociSenzaCosto: 1 });
    expect(bozza.voci[1].costo).toBe("15");
    bozza.voci[1].costo = "0"; bozza.voci[1].progressione_dati!.costo = { stato: "confermato" };
    expect(analizzaEconomia(bozza, analisi)).toMatchObject({ costo: 1050, margine: 1100, vociSenzaCosto: 0 });
  });
  it("una composizione completa sostituisce anche il vecchio flag indicativo", () => {
    const { bozza, analisi } = scenario();
    bozza.voci[0].progressione_dati!.costo = { stato: "indicativo" };
    expect(analizzaEconomia(bozza, analisi)).toMatchObject({ costo: 1380, margine: 770 });
  });
  it("conserva il perimetro del computo intero anche se un capitolo è escluso dal solo PDF", () => {
    const { bozza, analisi } = scenario();
    bozza.capitoliEsclusiPdf = ["Opere"];
    const esito = analizzaEconomia(bozza, analisi);
    expect(esito).toMatchObject({ netto: 2150, costo: 1380, margine: 770 });
    expect(esito.perCapitolo.has("Opere")).toBe(true);
  });
});
