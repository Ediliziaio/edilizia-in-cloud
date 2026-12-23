import { describe, expect, it } from "vitest";
import { contiDelDettaglio, costiDellaVoce, quotaDellaCommessa, type CostoDellaVoce } from "@/lib/orders/filtroDettaglioConto";
import { filtroDelDettaglio } from "@/lib/orders/filtroDettaglioConto";

const O = "11111111-1111-4111-8111-111111111111";
const F = "22222222-2222-4222-8222-222222222222";
const costo = (p: Partial<CostoDellaVoce>): CostoDellaVoce => ({
  id: "c", name: "Costo", amount: 1000, category: "materiali", order_id: O, allocations: null, purchase_order_id: null, order_external_team_id: null,
  order_work_phase_id: null, documento_riferimento: null, documento_data: null, ripartizione_categorie: [], suppliers: { name: "Fornitore", tipo: "materiali" }, ...p,
});

describe("cosa c'è dentro una voce del conto", () => {
  it("la quota della commessa: tutto se il costo è suo, la percentuale se è ripartito", () => {
    expect(quotaDellaCommessa(costo({}), O)).toBe(1000);
    expect(quotaDellaCommessa(costo({ order_id: null, allocations: [{ order_id: O, pct: 25 }, { order_id: "altra", pct: 75 }] }), O)).toBe(250);
    expect(quotaDellaCommessa(costo({ order_id: "altra" }), O)).toBe(0);
  });

  it("una voce prende le parti dei costi il cui conto è suo; senza conto vale il tipo, senza nessuno dei due «da classificare»", () => {
    const costi = [
      costo({ id: "a" }), costo({ id: "b", amount: 300, category: null, suppliers: { name: "Noli", tipo: "noli_servizi" } }),
      costo({ id: "c", amount: 50, category: null, suppliers: null }), costo({ id: "d", amount: 0 }),
      costo({ id: "e", amount: 1200, ripartizione_categorie: [{ categoria: "materiali", importo: 1000 }, { categoria: "trasporti_noleggi", importo: 200 }] }),
    ];
    expect(costiDellaVoce(costi, { per: "voce", voce: "materiali" }, O).map((r) => [r.costo.id, r.quota])).toEqual([["a", 1000], ["e", 1000]]);
    expect(costiDellaVoce(costi, { per: "voce", voce: "noleggi" }, O).map((r) => [r.costo.id, r.quota])).toEqual([["b", 300], ["e", 200]]);
    expect(costiDellaVoce(costi, { per: "voce", voce: "da_classificare" }, O).map((r) => r.costo.id)).toEqual(["c"]);
    expect(costiDellaVoce(costi, { per: "voce", voce: "cantiere" }, O)).toEqual([]);
    expect(costiDellaVoce(costi, { per: "tipo", tipo: "noli_servizi" }, O)).toHaveLength(1);
    // La scelta dell'azienda sposta il conto.
    const mappa = new Map([["materiali", "struttura" as const]]);
    expect(costiDellaVoce(costi, { per: "voce", voce: "struttura" }, O, mappa).map((r) => r.costo.id)).toEqual(["a", "e"]);
  });

  it("gli ordini documentano i materiali e le squadre documentano i subappalti solo nel dettaglio generale", () => {
    const costi = [costo({ id: "oda", purchase_order_id: "p", amount: 900 }), costo({ id: "ditta", order_external_team_id: "t" }), costo({ id: "libero" })];
    expect(costiDellaVoce(costi, { per: "voce", voce: "materiali" }, O).map((r) => r.costo.id)).toEqual(["libero", "oda"]);
    expect(costiDellaVoce(costi, { per: "voce", voce: "subappalti" }, O).map((r) => r.costo.id)).toEqual(["ditta"]);
    expect(costiDellaVoce(costi, { per: "conto", voce: "subappalti" }, O)).toEqual([]);
    expect(costiDellaVoce(costi, { per: "tipo", tipo: "materiali" }, O).map((r) => r.costo.id)).toEqual(["libero"]);
    // Le «fatture e costi di materiali» del dettaglio: i soli costi diretti, senza gli ordini.
    expect(costiDellaVoce(costi, { per: "conto", voce: "materiali" }, O).map((r) => r.costo.id)).toEqual(["libero"]);
  });

  it("una fase prende tutto quello che le è assegnato, anche se viene da un ordine", () => {
    const costi = [costo({ id: "a", order_work_phase_id: F, purchase_order_id: "p", amount: 400 }), costo({ id: "b", order_work_phase_id: F }), costo({ id: "c" })];
    expect(costiDellaVoce(costi, { per: "fase", faseId: F }, O).map((r) => [r.costo.id, r.quota])).toEqual([["b", 1000], ["a", 400]]);
  });

  it("le righe di dettaglio aprono la fase o i costi diretti della voce giusta", () => {
    expect(filtroDelDettaglio(`fase-${F}-0`)).toEqual({ per: "fase", faseId: F });
    expect(filtroDelDettaglio("fase-senza-fase-3")).toBeNull();
    expect(filtroDelDettaglio("fatture-subappalti")).toEqual({ per: "conto", voce: "subappalti" });
    expect(filtroDelDettaglio("fatture-materiali")).toEqual({ per: "conto", voce: "materiali" });
    expect(filtroDelDettaglio("costi-personale")).toEqual({ per: "conto", voce: "manodopera" });
    expect(filtroDelDettaglio("acquisti")).toEqual({ per: "ordini" });
    expect(filtroDelDettaglio("magazzino")).toBeNull();
    expect(costiDellaVoce([costo({ id: "oda", purchase_order_id: "p" }), costo({ id: "libero" })], { per: "ordini" }, O).map((r) => r.costo.id)).toEqual(["oda"]);
  });
});

it("fattura mista, tre conti omonimi e un unico fornitore: il dettaglio non ripartisce di nuovo", () => {
  const parti = [
    { categoria: "Servizi", codice_conto: "30.01", conto_generale_id: "M", importo: 700 },
    { categoria: "Servizi", codice_conto: "30.02", conto_generale_id: "N", importo: 200 },
    { categoria: "Servizi", codice_conto: "30.03", conto_generale_id: "T", importo: 100 },
  ];
  const mappa = new Map([["conto:m","materiali"],["conto:n","noleggi"],["conto:t","cantiere"]] as const);
  for (const segno of [1,-1]) {
    const c = costo({ amount:1000*segno, ripartizione_categorie:parti });
    let totale=0;
    for (const [i,voce] of (["materiali","noleggi","cantiere"] as const).entries()) {
      const filtro = {per:"voce",voce} as const;
      const righe = costiDellaVoce([c],filtro,O,mappa);
      expect(righe).toHaveLength(1);
      expect(righe[0].quota).toBe(parti[i].importo*segno);
      expect(contiDelDettaglio(c,filtro,O,mappa)).toEqual([{categoria:parti[i].codice_conto+" · Servizi",importo:righe[0].quota}]);
      totale+=righe[0].quota;
    }
    expect(totale).toBe(c.amount);
  }
});
it("noleggio e trasporto al singolare e riga ignota conservano la propria destinazione", () => {
  const c=costo({ripartizione_categorie:[{categoria:"Noleggio",importo:200},{categoria:"Trasporto",importo:100},{categoria:"Conto non mappato",importo:700}]});
  expect(costiDellaVoce([c],{per:"voce",voce:"materiali"},O)).toEqual([]);
  expect(costiDellaVoce([c],{per:"voce",voce:"da_classificare"},O)[0].quota).toEqual(700);
  expect(costiDellaVoce([c],{per:"voce",voce:"noleggi"},O)[0].quota).toEqual(200);
  expect(costiDellaVoce([c],{per:"voce",voce:"cantiere"},O)[0].quota).toEqual(100);
});

describe("gli ordini d'acquisto stanno nella voce del loro fornitore (lotto 4, A12)", () => {
  const conOrdine = (id: string, tipo: string | null): CostoDellaVoce => ({
    id, name: id, amount: 100, category: null, order_id: "o1", allocations: null, purchase_order_id: "po-" + id,
    order_external_team_id: null, order_work_phase_id: null, documento_riferimento: null, documento_data: null,
    ripartizione_categorie: null, suppliers: tipo ? { name: id, tipo } : null,
  });
  const costi = [conOrdine("gru", "mezzi"), conOrdine("ditta", "subappalto"), conOrdine("ferro", "materiali"), conOrdine("ignoto", null)];
  const ids = (filtro: Parameters<typeof costiDellaVoce>[1]) => costiDellaVoce(costi, filtro, "o1").map((r) => r.costo.id).sort();
  it("riga e dettaglio dicono la stessa cosa", () => {
    expect(ids({ per: "voce", voce: "noleggi" })).toEqual(["gru"]);
    expect(ids({ per: "voce", voce: "materiali" })).toEqual(["ferro", "ignoto"]);
    expect(ids({ per: "ordini", voce: "subappalti" })).toEqual(["ditta"]);
    expect(ids({ per: "ordini" })).toHaveLength(4);
  });
});
