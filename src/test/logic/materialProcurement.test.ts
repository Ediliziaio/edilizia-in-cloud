import { describe, expect, it } from "vitest";
import { arrivatoOrdine, fornitoreDellaRiga, planMaterial, avanzamentoOrdine, pendingMaterials, procurementLines, type ProcurementCoverage, type ProcurementItem } from "@/lib/orders/materialProcurement";

const item: ProcurementItem = { id: "a", name: "Materiale", supplier_id: "s", quantity: 10, purchase_price: 12, vat_rate: 0, status: "da_ordinare" };
const row = (status: string, quantity = 4, received = 0): ProcurementCoverage => ({ id: status, order_item_id: "a", quantity, quantity_received: received, purchase_orders: { id: status, oda_number: status, status } });

describe("Materiali: quantità preventivate, bozze, ordini e ricezioni", () => {
  it("non riordina una riga da ordinare già interamente ricevuta", () => {
    const copertura = [row("ricevuto", 10, 10)];
    expect(planMaterial(item, copertura)).toMatchObject({ ricevuto: true, remaining: 0, canOrder: false });
    expect(pendingMaterials([item], copertura)).toEqual([]);
  });
  it("propone il fabbisogno non ancora coperto", () => expect(pendingMaterials([item], [])[0].quantity).toBe(10));
  it("riserva le bozze senza contarle come emesse o ricevute", () => {
    expect(planMaterial(item, [row("bozza", 4, 4)])).toMatchObject({ drafted: 4, issued: 0, received: 0, remaining: 6 });
  });
  it.each(["inviato", "confermato", "parziale", "ricevuto"])("considera quantità reali e non assume ricezione completa dallo stato %s", status => {
    expect(planMaterial(item, [row(status, 4, 2)])).toMatchObject({ drafted: 0, issued: 4, received: 2, remaining: 6 });
  });
  it("somma bozze e ordini senza sommare nuovamente il ricevuto", () => {
    expect(pendingMaterials([item], [row("bozza", 2), row("parziale", 4, 3)])[0].quantity).toBe(4);
  });
  it("riapre quantità di OdA annullati", () => expect(planMaterial(item, [row("annullato", 10, 5)])).toMatchObject({ covered: 0, received: 0, remaining: 10 }));
  it("non ricrea articoli completamente coperti", () => expect(pendingMaterials([item], [row("bozza", 10)])).toEqual([]));
  it("segnala sovraordine senza produrre residui negativi", () => expect(planMaterial(item, [row("inviato", 12)])).toMatchObject({ overOrdered: true, remaining: 0, canOrder: false }));
  it("non acquista articoli da giacenza", () => expect(pendingMaterials([{ ...item, stock_item_id: "stock" }], [])).toEqual([]));
  it.each(["installato", "in_magazzino", "ordinato"])("non ripropone uno stato %s senza copertura: richiede controllo", status => {
    expect(planMaterial({ ...item, status }, [])).toMatchObject({ canOrder: false, review: expect.any(String) });
  });
  it.each([0, -1, NaN, Infinity])("blocca quantità non valida %s", quantity => expect(planMaterial({ ...item, quantity }, [])).toMatchObject({ canOrder: false }));
  it("non classifica materiali o servizi usando parole nel nome", () => {
    expect(pendingMaterials([{ ...item, name: "Kit montaggio" }, { ...item, id: "b", name: "Posa acquistata" }], [])).toHaveLength(2);
  });
  it("gestisce decimali senza residui floating point", () => expect(planMaterial({ ...item, quantity: 0.3 }, [row("bozza", 0.1), row("inviato", 0.2)])).toMatchObject({ remaining: 0 }));
  it("non muta le quantità originali", () => { pendingMaterials([item], [row("bozza")]); expect(item.quantity).toBe(10); });
  it("non sottrae scatole, metri o kg da quantità prive di unità canonica", () => {
    expect(planMaterial(item, [{ ...row("inviato"), unit_of_measure: "scatole" }])).toMatchObject({ canOrder: false, review: expect.stringContaining("Unità di misura") });
  });
  it("ignora collegamenti di altri articoli", () => expect(planMaterial(item, [{ ...row("bozza"), order_item_id: "other" }]).remaining).toBe(10));
  it("segnala una distinta incoerente", () => expect(planMaterial({ ...item, posizioni: [{ descrizione: "finestra", quantita: 9 }] }, [])).toMatchObject({ canOrder: false, review: expect.stringContaining("distinta") }));
  it("blocca ricreazione della distinta parzialmente ordinata", () => expect(planMaterial({ ...item, posizioni: [{ descrizione: "finestra", quantita: 10 }] }, [row("bozza", 4)])).toMatchObject({ canOrder: false, review: expect.stringContaining("posizioni") }));
  it("mantiene una riga per posizione e l’IVA zero", () => {
    const lines = procurementLines([{ ...item, posizioni: [{ descrizione: "Finestra A", misure: "100x200", quantita: 2 }, { descrizione: "Finestra B", quantita: 8 }] }]);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ quantity: 2, vat_rate: 0, order_item_id: "a", description: "Materiale — Finestra A 100x200" });
  });
  it.each([-1, NaN, Infinity])("non crea costi non validi %s", purchase_price => expect(() => procurementLines([{ ...item, purchase_price }])).toThrow());
});

// 23/12/2026: assegnata la richiesta d'offerta a un altro fornitore, la riga continuava a mostrare quello di prima.
describe("chi fornisce la riga", () => {
  const da = (supplier: string | null, status = "inviato") => { const r = row(status, 10); return { ...r, purchase_orders: { ...r.purchase_orders, supplier_id: supplier } }; };
  it("tutta ordinata: è il fornitore dell'ordine", () => expect(fornitoreDellaRiga("s", [da("vincitore")], 0)).toBe("vincitore"));
  it("con un residuo da ordinare resta quello scelto sulla riga", () => expect(fornitoreDellaRiga("s", [da("vincitore")], 2)).toBe("s"));
  it("con più fornitori, o solo ordini annullati, resta quello della riga", () => {
    expect(fornitoreDellaRiga("s", [da("a"), da("b")], 0)).toBe("s");
    expect(fornitoreDellaRiga("s", [da("a", "annullato")], 0)).toBe("s");
    expect(fornitoreDellaRiga(undefined, [], 0)).toBeNull();
  });
});

// «0/1 DDT» non diceva niente sulla merce: si dice quanto è arrivato, nell'unità dell'ordine.
describe("quanto è arrivato di un ordine", () => {
  const r = (quantity: number, quantity_received: number | null, unit_of_measure: string | null) => ({ quantity, quantity_received, unit_of_measure });
  it("con una sola unità conta la merce", () => {
    expect(arrivatoOrdine([r(62.5, 40, "mq")])).toEqual({ modo: "quantita", arrivato: 40, ordinato: 62.5, unita: "mq" });
    expect(arrivatoOrdine([r(0.1, 0.1, "MQ"), r(0.2, 0.2, "mq")])).toMatchObject({ modo: "quantita", arrivato: 0.3, ordinato: 0.3 });
  });
  it("quello che arriva in più di un articolo non copre quello che manca di un altro", () => {
    expect(arrivatoOrdine([r(10, 15, "pz"), r(5, 0, "pz")])).toEqual({ modo: "quantita", arrivato: 10, ordinato: 15, unita: "pz" });
  });
  it("con unità diverse o mancanti conta le righe complete, senza sommare mele e pere", () => {
    expect(arrivatoOrdine([r(62.5, 62.5, "mq"), r(12, 4, "sacchi")])).toEqual({ modo: "righe", arrivato: 1, ordinato: 2, unita: "" });
    expect(arrivatoOrdine([r(3, null, null)])).toMatchObject({ modo: "righe", arrivato: 0, ordinato: 1 });
  });
  it("senza righe non inventa", () => { expect(arrivatoOrdine([])).toBeNull(); expect(arrivatoOrdine(null)).toBeNull(); });
});

describe("unità di misura: niente falsi allarmi", () => {
  const corpo = { ...row("ricevuto", 1, 1), unit_of_measure: "corpo" };
  const voce = { ...item, quantity: 1 };
  it("articolo senza unità già tutto coperto: nessun avviso", () => {
    expect(planMaterial(voce, [corpo])).toMatchObject({ review: null, ricevuto: true, remaining: 0 });
  });
  it("articolo senza unità con un residuo: l'avviso resta, perché il residuo non si può calcolare", () => {
    expect(planMaterial(item, [{ ...row("inviato", 2), unit_of_measure: "scatole" }]).review).toBe("Unità di misura diversa: ordine in «scatole», articolo in «pz»");
  });
  it("unità scritte e diverse: dice quali, anche se la quantità torna", () => {
    expect(planMaterial({ ...voce, unita_misura: "m" }, [corpo]).review).toBe("Unità di misura diversa: ordine in «corpo», articolo in «m»");
  });
  it("il piano elenca gli ordini senza doppioni", () => {
    expect(planMaterial(item, [row("inviato", 1), row("inviato", 2)]).ordini).toHaveLength(1);
  });
});

describe("avanzamento di un ordine", () => {
  const righe = [{ quantity: 2, quantity_received: 2 }, { quantity: 3, quantity_received: 1 }];
  it("conta le righe arrivate e il ritardo solo se è ancora aperto", () => {
    expect(avanzamentoOrdine({ status: "inviato", expected_delivery_date: "2026-11-01", righe }, "2026-11-02")).toEqual({ righeTotali: 2, righeArrivate: 1, aperto: true, inRitardo: true });
    expect(avanzamentoOrdine({ status: "ricevuto", expected_delivery_date: "2026-11-01", righe }, "2026-11-02")).toMatchObject({ aperto: false, inRitardo: false });
    expect(avanzamentoOrdine({ status: "inviato", expected_delivery_date: "2026-11-02", righe }, "2026-11-02").inRitardo).toBe(false);
    expect(avanzamentoOrdine({ status: "bozza", righe: null }, "2026-11-02")).toMatchObject({ righeTotali: 0, aperto: false });
  });
});

// 23/12/2026: 10 silicone arrivati in cantiere con una bolla senza ordine restavano «Da ordinare», e la pagina li riproponeva.
describe("Merce arrivata senza un ordine", () => {
  it("arrivata tutta: non si ordina più", () => {
    expect(planMaterial({ ...item, quantity_received: 10 }, [])).toMatchObject({ senzaOrdine: 10, arrivata: 10, remaining: 0, ricevuto: true, canOrder: false });
    expect(pendingMaterials([{ ...item, quantity_received: 10 }], [])).toEqual([]);
  });
  it("arrivata in parte: si ordina solo il resto", () => {
    expect(pendingMaterials([{ ...item, quantity_received: 4 }], [])[0].quantity).toBe(6);
  });
  it("con l'ordine la stessa consegna sta sulla riga e sull'ordine: si conta una volta", () => {
    expect(planMaterial({ ...item, quantity_received: 4 }, [row("parziale", 6, 4)])).toMatchObject({ received: 4, senzaOrdine: 0, arrivata: 4, remaining: 4 });
  });
  it("in parte con l'ordine e in parte senza", () => {
    expect(planMaterial({ ...item, quantity_received: 7 }, [row("ricevuto", 4, 4)])).toMatchObject({ received: 4, senzaOrdine: 3, arrivata: 7, remaining: 3 });
  });
  it("l'ordine annullato dopo l'arrivo non toglie la merce che c'è", () => {
    expect(planMaterial({ ...item, quantity_received: 10 }, [row("annullato", 10, 10)])).toMatchObject({ senzaOrdine: 10, remaining: 0 });
  });
  it("con un'altra unità non si inventa una differenza", () => {
    expect(planMaterial({ ...item, quantity_received: 10 }, [{ ...row("inviato", 2), unit_of_measure: "scatole" }])).toMatchObject({ senzaOrdine: 0, canOrder: false });
  });
  it("la distinta arrivata in parte va guardata: non si sa quali posizioni restano", () => {
    expect(planMaterial({ ...item, quantity_received: 4, posizioni: [{ descrizione: "finestra", quantita: 10 }] }, [])).toMatchObject({ canOrder: false, review: expect.stringContaining("posizioni") });
  });
});

describe("Copertura mista da scorta e acquisti", () => {
  const misto = { ...item, stock_item_id: "s", warehouse_supply_quantity: 4 };
  const distinta = [{ descrizione: "A", quantita: 10 }];
  it("richiede di individuare le posizioni già coperte dalla scorta", () => {
    expect(planMaterial({ ...misto, posizioni: distinta }, [])).toMatchObject({
      remaining: 6, canOrder: false, review: expect.stringContaining("posizioni"),
    });
  });
  it("non genera una distinta di 10 pezzi su un residuo di 6", () => {
    expect(() => procurementLines([{ ...misto, quantity: 6, posizioni: distinta }])).toThrow(/distinta/i);
  });
  it("evita false eccedenze decimali", () => {
    expect(planMaterial({ ...misto, quantity: 0.3, warehouse_supply_quantity: 0.1 }, [row("confermato", 0.2)]).overOrdered).toBe(false);
  });
});
