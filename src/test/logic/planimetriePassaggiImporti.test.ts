import { describe, expect, it } from "vitest";
import { itemsPreventivo, totaleRighe, type RigaProposta } from "@/lib/planimetrie/preventivoDaPianta";
import { type RigaPreventivo, vociDaPreventivo, righeDaVociComputo } from "@/lib/orders/fasiDaComputo";
import { calcolaVoce } from "@/lib/computo/editorNativo";
import { righeVecchie } from "@/lib/quotes/preventivoEComputo";

const posa: RigaProposta = { chiave: "p", nome: "Posa", stanza: "Sala", genere: "posa", quantita: 10, unita: "mq", prezzo: 1.005, inclusa: true };
const base: RigaPreventivo = { name: "Posa", description: null, quantity: 0, unit_of_measure: "mq", unit_price: 50, line_total: null };

describe("importi tra pianta, preventivo e computo", () => {
  it("applica lo stesso prezzo unitario in anteprima e nel preventivo", () => {
    expect(totaleRighe([posa])).toBe(10.1);
    expect(itemsPreventivo([posa], 10)[0].unit_price).toBe(1.01);
  });
  it("ignora anche nel totale le quantità scartate dal salvataggio", () => {
    expect(totaleRighe([{ ...posa, quantita: -2 }])).toBe(0);
  });
  it("non genera una lavorazione da 50 euro da una quantità nulla esplicita", () => {
    const voci = vociDaPreventivo([base], "Casa");
    expect(righeDaVociComputo(voci)[0]).toMatchObject({quantita: 0, importo: 0});
    expect(calcolaVoce(voci[0]).prezzo).toBe(50);
  });
  it("ricostruisce la base percentuale quando si varia la quantità", () => {
    const [voce] = vociDaPreventivo([{ ...base, quantity: 10, unit_of_measure: "%", line_total: 500 }], "Casa");
    expect(calcolaVoce({...voce, quantita: "12"}).importo).toBe(600);
  });
  it("stima la variazione dai due importi arrotondati dopo lo sconto", () => {
    const [r] = righeVecchie([{ id: "1", name: "Posa", quantity: 1, unit_price: 1.01, discount_percent: 50, computo_voce_id: "v" }],
      [{id:"v", quantita:2, descrizione_breve:null}]);
    expect(r.differenzaImporto).toBe(0.5);
  });
});
