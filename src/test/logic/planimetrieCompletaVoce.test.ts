import { describe, expect, it } from "vitest";
import trilocale from "../../../shared/planimetrie/esempi/trilocale.json";
import { validaPlanimetria, type Elemento, type Planimetria } from "../../../shared/planimetrie/modello";
import { aggiornaVoceStudio } from "@/lib/planimetrie/completaVoceStudio";
import { studioVariante } from "@/lib/planimetrie/studioImmobiliare";
import { csvComputoPlanimetria, preparaComputoPlanimetria } from "@/lib/planimetrie/computoPlanimetriaExport";
import { calcolaQuantita } from "../../../shared/planimetrie/quantita";

function scenario(tipi: Elemento["tipo"][]) {
  const doc = structuredClone(trilocale) as unknown as Planimetria;
  const liv = doc.livelli[0], p = liv.proposte[0];
  liv.riscontroScala = { stato: "da_verificare" };
  liv.fatto.elementi = [];
  p.elementi = tipi.map((tipo, i) => ({ id: "app" + i, tipo, posizione: { x: 100 + 20 * i, y: 120 + i * 10 }, rotazione: 0, larghezza:50, profondita:40, stato: "nuovo", etichetta: tipo, origine: "rilevata" }));
  delete p.prezziLavorazioni;
  return { doc, p, opzioni: { varianteId: p.id, versione: 3, includiPrezzi: true } };
}
describe("misure del computo e impianti alternativi", () => {
  it("lascia distinti misura grafica e rilievo: salva la proposta, calcola solo la riga confermata, invalida il riscontro su modifica", () => {
    const { doc, p, opzioni } = scenario(["inverter", "quadro_elettrico"]);
    const riga = studioVariante(doc, p.id).righe.find(r => r.descrizione.startsWith("Linea AC"))!;
    expect(riga.quantita).toBeNull();
    expect(riga.quantitaIndicativa).toBeGreaterThan(0);
    const valore = { unita: riga.unita, importo: 16.5, fonte: "Listino confermato", tariffa: "E.31" };
    const nuovo = aggiornaVoceStudio(doc, p.id, "integrazione", riga, { misura: { quantita: 8.5, motivo: "Misurazione della tratta inverter-quadro" }, prezzo: valore });
    expect(validaPlanimetria(nuovo)).toMatchObject({ ok: true });
    expect(p.misureLavorazioni).toBeUndefined();
    const computo = preparaComputoPlanimetria(nuovo, opzioni);
    expect(computo.totale).toBe(140.25);
    expect(csvComputoPlanimetria(computo)).toContain("Confermata manualmente");
    expect(studioVariante(nuovo, p.id,"rifacimento").righe.find(r => r.id === riga.id)?.quantita).toBeNull();
    const r2 = studioVariante(nuovo, p.id).righe.find(r => r.id === riga.id)!;
    expect(r2).toMatchObject({ quantita: 8.5, stimata: false, quantitaIndicativa: riga.quantitaIndicativa, prezzo: valore });
    nuovo.livelli[0].proposte[0].elementi[0].posizione.x += 25;
    const revisionata = studioVariante(nuovo, p.id).righe.find(r => r.id === riga.id)!;
    expect(revisionata).toMatchObject({ quantita: null, riscontroScaduto: true });
    expect(preparaComputoPlanimetria(nuovo,opzioni).totale).toBeNull();
  });

  it("conta apparecchi, circuiti dedicati e canali distinti, e segnala i moduli e le tratte privi di dati", () => {
    const { doc, p } = scenario(["campo_fotovoltaico","inverter","quadro_elettrico","batteria_accumulo","wallbox","unita_canalizzata","bocchetta_mandata","bocchetta_ripresa","camino_legna","camino_elettrico"]);
    const righe = studioVariante(doc, p.id).righe;
    for (const tipo of ["campo_fotovoltaico", "presa"]) expect(righe.find(r => r.id.includes(":" + tipo + ".numero"))).toBeUndefined();
    for (const desc of ["Inverter fotovoltaico","Wallbox di ricarica","Batteria di accumulo","Unità interna canalizzata","Camino a legna","Camino elettrico"]) expect(righe.find(r => r.descrizione === desc)?.quantita).toBe(1);
    for (const desc of ["Linea DC dal campo fotovoltaico all’inverter","Linea DC di accumulo","Linea AC dedicata a inverter e wallbox","Canali aria di mandata","Canali aria di ripresa"]) expect(righe.filter(r=>r.descrizione === desc)).toHaveLength(1);
    expect(righe.find(r => r.descrizione === "Moduli fotovoltaici del campo")?.quantita).toBeNull();
    expect(righe.find(r => r.descrizione === "Condotto di evacuazione fumi · tratte mancanti")?.quantita).toBeNull();
    const solaWallbox = scenario(["quadro_elettrico","wallbox"]);
    const quantita = calcolaQuantita(solaWallbox.doc);
    expect(quantita["progetto:" + solaWallbox.p.id + ":impianti:elettrico.linea_ac_ml"]?.valore).toBeGreaterThan(0);
    expect(quantita["progetto:" + solaWallbox.p.id + ":impianti:elettrico.cavo_ml"]).toBeUndefined();
  });
  it("non consente di aggirare riscontri strutturali, usare frazioni di apparecchi o prezzi incompatibili", () => {
    const { doc, p } = scenario(["wallbox"]);
    const r = studioVariante(doc,p.id).righe.find(r => r.descrizione === "Wallbox di ricarica")!;
    const aggiorna = (n:number) => aggiornaVoceStudio(doc,p.id,"integrazione",r,{ misura:{ quantita:n, motivo:"Conteggio in sito" } });
    expect(() => aggiorna(0.5)).toThrow(/quantità/);
    expect(() => aggiornaVoceStudio(doc,p.id,"integrazione",{ ...r, quantificazioneSospesa:true, criterio:"Quantità sospesa in attesa del riscontro strutturale nel fascicolo" },{ misura:{ quantita: 1, motivo:"Test" } })).toThrow(/riscontro tecnico/);
    expect(() => aggiornaVoceStudio(doc,p.id,"integrazione",r,{ prezzo:{ importo:55, unita:"m", fonte:"Listino",tariffa:"E" } })).toThrow(/unità/);
    expect(validaPlanimetria(aggiorna(2))).toMatchObject({ok:true});
  });
});
