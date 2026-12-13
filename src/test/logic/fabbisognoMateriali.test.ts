/**
 * Il cruscotto del fabbisogno: entro quando ordinare e quanto è urgente.
 * Le date vengono da materiali_riconciliazione_azienda (20281222200000),
 * provata nel database il 07/11/2026: fase che inizia fra 3 giorni, fornitore
 * con 10 giorni di consegna → «ordina entro» 7 giorni fa, in ritardo.
 */
import { describe, expect, it } from "vitest";
import { simulaDepositi, residuoConScorta, ripartiScorta } from "@/lib/acquisti/scortaCondivisa";
import { quantitaDaOrdinare } from "@/lib/orders/createMaterialPurchaseOrder";
import { avanzamentoFasi, selezionabile, giorniAlLimite, linkMateriali, raggruppaPerUrgenza, testoLimite, urgenza, type RigaFabbisogno } from "@/lib/acquisti/fabbisogno";

const riga = (p: Partial<RigaFabbisogno>): RigaFabbisogno => ({
  order_item_id: "i", order_id: "o", commessa: "C-001", phase_id: "f", fase: "Isolamento", name: "EPS", unita_misura: "mq",
  supplier_id: "s", fornitore: "Fornitore", previsto: 100, ordinato: 0, in_bozza: 0, ricevuto: 0, residuo: 100, eccedenza: 0,
  unita_diversa: false, stato: "da_ordinare", data_serve: "2026-11-10", giorni_consegna: 10, ordina_entro: "2026-10-31", ...p,
});
const oggi = "2026-11-07";

describe("fabbisogno: urgenza", () => {
  it("in ritardo, entro 7, entro 30, più avanti, senza data", () => {
    expect(urgenza(riga({ ordina_entro: "2026-10-31" }), oggi)).toBe("ritardo");
    expect(urgenza(riga({ ordina_entro: "2026-11-07" }), oggi)).toBe("settimana");
    expect(urgenza(riga({ ordina_entro: "2026-11-14" }), oggi)).toBe("settimana");
    expect(urgenza(riga({ ordina_entro: "2026-11-15" }), oggi)).toBe("mese");
    expect(urgenza(riga({ ordina_entro: "2026-12-30" }), oggi)).toBe("dopo");
    expect(urgenza(riga({ ordina_entro: null }), oggi)).toBe("senza_data");
  });

  it("niente da ordinare ma ordinato in più o in un'altra unità: da verificare, non urgente", () => {
    expect(urgenza(riga({ residuo: 0, eccedenza: 2, stato: "ordinato" }), oggi)).toBe("da_verificare");
    expect(urgenza(riga({ residuo: 3, stato: "consegnato", unita_diversa: true }), oggi)).toBe("da_verificare");
  });

  it("i gruppi escono nell'ordine dell'urgenza, e dentro per data", () => {
    const g = raggruppaPerUrgenza([
      riga({ order_item_id: "b", ordina_entro: "2026-12-30" }),
      riga({ order_item_id: "a", ordina_entro: "2026-11-02" }),
      riga({ order_item_id: "c", ordina_entro: "2026-10-20" }),
    ], oggi);
    expect(g.map((x) => x.urgenza)).toEqual(["ritardo", "dopo"]);
    expect(g[0].righe.map((r) => r.order_item_id)).toEqual(["c", "a"]);
  });

  it("le parole del limite", () => {
    expect(giorniAlLimite("2026-11-10", oggi)).toBe(3);
    expect(testoLimite("2026-11-10", oggi)).toBe("fra 3 giorni");
    expect(testoLimite("2026-11-07", oggi)).toBe("oggi");
    expect(testoLimite("2026-11-03", oggi)).toBe("da 4 giorni");
    expect(testoLimite(null, oggi)).toMatch(/senza data/);
  });

  it("«Ordina» porta ai materiali della commessa, sulla fase", () => {
    expect(linkMateriali({ order_id: "o1", phase_id: "f1" })).toBe("/azienda/ordini/o1?tab=articoli&vista_materiali=articoli&fase=f1");
  });
});


describe("ordine parziale", () => {
  const voce = { id: "r", name: "Rete", quantity: 253.59, supplier_id: "s" };
  it("senza scelta si ordina tutto il residuo; con una scelta solo quella", () => {
    expect(quantitaDaOrdinare(voce, undefined).quantity).toBe(253.59);
    expect(quantitaDaOrdinare(voce, 200).quantity).toBe(200);
  });
  it("mai oltre il residuo, mai zero", () => {
    expect(() => quantitaDaOrdinare(voce, 300)).toThrow(/al massimo 253,59/);
    expect(() => quantitaDaOrdinare(voce, 0)).toThrow(/maggiore di zero/);
  });
  it("con la distinta delle posizioni si ordina intero", () => {
    expect(quantitaDaOrdinare({ ...voce, posizioni: [{ descrizione: "P1", quantita: 253.59 }] }, 100).quantity).toBe(253.59);
  });
});

describe("Ripartizione tra cantieri", () => {
  const scorta = { quantity_available: 100, min_stock_level: 10, unita_misura: "pz" };
  const a = riga({ name: "Connettore MC4", unita_misura: "pz", previsto: 60, residuo: 60 });
  const b: RigaFabbisogno = { ...a, order_id: "B", order_item_id: "B1", residuo: 50, data_serve: null };
  it("fotovoltaico, 100 liberi, 10 di sicurezza e 110 richiesti", () => {
    const piano = ripartiScorta([b, a], scorta)!;
    expect(piano.quote.map(x => [x.r.order_id, x.assegnabile, x.manca])).toEqual([["o",60,0],["B",30,20]]);
    expect(piano.totale).toBe(20);
    const dopo = ripartiScorta([{ ...b, data_serve:"2026-10-01" }, a], scorta)!;
    expect(dopo.quote.map(x => x.assegnabile)).toEqual([50,40]);
    expect(dopo.totale).toBe(20);
  });
  it("serramenti, reintegra la scorta già sotto soglia solo una volta", () => {
    const piano = ripartiScorta([a,b].map(r => ({ ...r, name:"Sigillante", residuo: 2.5, unita_misura:"kg" })),
      { ...scorta, quantity_available: 3, unita_misura:"kg" });
    expect(piano).toMatchObject({ scoperto:5, reintegro:7, totale:12 });
  });
  it("esclude quantità incerte, duplicati e materiali incompatibili", () => {
    for (const altra of [a, {...b, unita_misura:"kg"}, {...b, unita_misura:null}, {...b, name:"Altro"}, {...b, residuo:NaN}]) {
      expect(ripartiScorta([a, altra], scorta)).toBeNull();
    }
    expect(ripartiScorta([a], {...scorta, quantity_available:null})).toBeNull();
  });
  it("nessun doppio conteggio di bozze, ordini e quota già prelevata", () => {
    const r = { ...a, ordinato:20, in_bozza:10, residuo:30 };
    const aggiornata = residuoConScorta(r, 25);
    expect(aggiornata.residuo).toBe(5);
    expect(residuoConScorta(aggiornata,25)).toEqual(aggiornata);
    expect(residuoConScorta(r,35)).toMatchObject({residuo:0,eccedenza:5});
  });
  it("60 giorni e 6 cantieri, conservazione delle quantità a ogni distribuzione", () => {
    let libera = 100;
    for (let giorno=1; giorno<=60; giorno++) {
      const righe = Array.from({length:6}, (_,i) => ({...a, order_id:String(i), order_item_id:String(i), residuo:(giorno*7+i)%9}));
      const piano = ripartiScorta(righe, {...scorta, quantity_available:libera})!;
      const richiesta = righe.reduce((n,r) => n+r.residuo,0);
      expect(piano.totale).toBe(Math.max(0, richiesta+10-libera));
      expect(piano.quote.reduce((n,r) => n+r.assegnabile,0)+piano.scoperto).toBe(richiesta);
      libera += piano.totale - richiesta;
      expect(libera).toBeGreaterThanOrEqual(10);
    }
  });
});

it("separa la manodopera e le unità in conflitto dalle proposte di acquisto", () => {
  const lavoro = riga({ name:"Manodopera posa e finiture", unita_misura:"a corpo" });
  expect(urgenza(lavoro, oggi)).toBe("da_verificare");
  expect(selezionabile(lavoro)).toBe(false);
  expect(selezionabile(riga({ unita_diversa:true }))).toBe(false);
  expect(selezionabile(riga({ name:"Viti per serramenti" }))).toBe(true);
});

it("non distribuisce infissi solo perché hanno lo stesso nome e la stessa misura", () => {
  const a = riga({name:"Finestra PVC 2 ante 120x140",unita_misura:"pz",residuo:3});
  const b = {...a,order_id:"b",order_item_id:"b",residuo:5};
  expect(ripartiScorta([a,b],{quantity_available:15,min_stock_level:0,unita_misura:"pz"})).toBeNull();
});

describe("depositi e fabbisogno condiviso", () => {
  const scorta = {id:"A",quantity_available:50,min_stock_level:10,unita_misura:"mq"};
  const altra = {...scorta,id:"B",quantity_available:40};
  it("esclude articoli omonimi con codici diversi e prestazioni a corpo", () => {
    expect(simulaDepositi([riga({})],[{...scorta,internal_code:"EPS80"},{...altra,internal_code:"EPS100"}])).toBeNull();
    expect(simulaDepositi([riga({})],[{...scorta,internal_code:"EPS80"},{...altra,internal_code:"EPS80 "}])?.totale).toBe(30);
    expect(simulaDepositi([riga({unita_misura:"a corpo"})],[{...scorta,unita_misura:"a corpo"}])).toBeNull();
  });
  it("100 richiesti, 20 già ordinati, 40 e 30 trasferibili, mancano 10", () => {
    const piano = simulaDepositi([riga({ordinato:20,residuo:80})],[scorta,altra]);
    expect(piano).toMatchObject({scoperto:10,totale:10,quote:[{prelievi:[{id:"A",quantita:40},{id:"B",quantita:30}]}]});
  });
  it("non usa due volte lo stesso deposito e non somma unità diverse", () => {
    for(const s of [scorta,{...altra,unita_misura:"kg"},{...altra,quantity_available:null}]) {
      expect(simulaDepositi([riga({})],[scorta,s])).toBeNull();
    }
  });
  it("tiene il reintegro distinto, senza doppio utilizzo della disponibilità", () => {
    const piano = simulaDepositi([riga({residuo:25}),riga({order_item_id:"j",residuo:20})],[scorta,{...altra,quantity_available:8}]);
    expect(piano).toMatchObject({scoperto:5,reintegro:2,totale:7,quote:[{assegnabile:25},{assegnabile:15}]});
  });
  it("non considera coperti o acquistabili i residui in bozza o già ordinati", () => {
    const rr = [riga({stato:"in_bozza_oda"}),riga({stato:"ordinato"})];
    expect(avanzamentoFasi(rr).get("Isolamento")).toEqual({coperti:0,totale:2});
    for (const r of rr) expect(simulaDepositi([r],[scorta])).toBeNull();
  });
});
