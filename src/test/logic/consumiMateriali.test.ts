import { describe, expect, it } from "vitest";
import { bilancioPosa, consumiPerArticolo, prelieviPerArticolo, STATI_DICHIARATI } from "@/lib/distinta/consumiMateriali";

const unita = new Map<string, string | null>([["cem", "sacco"], ["corpo", "a corpo"], ["pz", null]]);
const r = (stato: string, ...mat: Record<string, unknown>[]) => ({ stato, materiali_usati: mat });

describe("consumi dai rapportini", () => {
  it("somma i posati per articolo e per fase, solo dai rapportini approvati", () => {
    const c = consumiPerArticolo([
      r("approvato", { order_item_id: "cem", quantita: 3, unita: "sacchi", fase_id: "murarie" }),
      r("approvato", { order_item_id: "cem", quantita: "5", unita: "sacco", fase_id: "finiture" }),
      r("inviato", { order_item_id: "cem", quantita: 40, unita: "sacco", fase_id: "finiture" }),
      r("rifiutato", { order_item_id: "cem", quantita: 40 }),
    ], unita).get("cem")!;
    expect(c.posati).toBe(8);
    expect(c.perFase.get("murarie")).toBe(3);
    expect(c.perFase.get("finiture")).toBe(5);
    expect(c.rapportini).toBe(2);
  });

  it("un'unità diversa si tiene a parte e non si confronta", () => {
    const c = consumiPerArticolo([r("approvato", { order_item_id: "corpo", quantita: 120, unita: "sacco" })], unita).get("corpo")!;
    expect(c.posati).toBe(0);
    expect(c.altreUnita.get("sacco")).toBe(120);
  });

  it("senza unità nel rapportino vale quella dell'articolo; righe di altre commesse o illeggibili si saltano", () => {
    const m = consumiPerArticolo([r("approvato",
      { order_item_id: "pz", quantita: 2 }, { order_item_id: "altro", quantita: 9 }, { order_item_id: "pz", quantita: "tanti" }, { quantita: 4 },
    )], unita);
    expect(m.get("pz")!.posati).toBe(2);
    expect(m.has("altro")).toBe(false);
  });
});

describe("bilancio della posa", () => {
  it("10 comprati, 8 posati: ne avanzano 2 da far rientrare", () => {
    expect(bilancioPosa(10, "sacco", 8, 0)).toMatchObject({ confrontabile: true, avanzano: 2, tuttoPosato: false });
  });
  it("con i 2 rientrati in magazzino è chiuso", () => {
    expect(bilancioPosa(10, "sacco", 8, 2)).toMatchObject({ avanzano: 0, tuttoPosato: true });
  });
  it("posati più dei previsti: segnalato", () => {
    expect(bilancioPosa(10, "sacco", 12, 0)).toMatchObject({ avanzano: 0, tuttoPosato: true, oltre: true });
  });
  it("«a corpo» non si confronta", () => {
    expect(bilancioPosa(1, "a corpo", 0, 0).confrontabile).toBe(false);
  });
});

import { economiaFasi } from "@/lib/orders/economiaFasi";

describe("costo per fase dal posato", () => {
  const fasi = [{ id: "murarie" }, { id: "finiture" }];
  const riga = { id: "cem", phase_id: "murarie", quantity: 10, unit_price: 0, discount_percent: 0, purchase_price: 10, standard_cost: 0 };
  const acquisti = [{ order_item_id: "cem", quantity: 10, line_total: 100 }];
  const posa = new Map([["cem", new Map<string | null, number>([["murarie", 3], ["finiture", 5]])]]);

  it("10 sacchi da 100 €, 3 posati sulle murarie e 5 sulle finiture: i 2 avanzati restano alla fase della riga", () => {
    const e = economiaFasi({ fasi, righe: [riga], assegnazioni: [], acquisti, movimenti: [], posaPerFase: posa });
    expect(e.perFase.get("murarie")!.consuntivo.materiali).toBe(50);
    expect(e.perFase.get("finiture")!.consuntivo.materiali).toBe(50);
  });

  it("rientrati i 2 in magazzino, la commessa paga 80 €, divisi 30 e 50", () => {
    const movimenti = [{ order_item_id: "cem", movement_type: "carico", quantity: 2, unit_cost: 10, rientro_commessa: true }];
    const e = economiaFasi({ fasi, righe: [riga], assegnazioni: [], acquisti, movimenti, posaPerFase: posa });
    expect(e.perFase.get("murarie")!.consuntivo.materiali).toBe(30);
    expect(e.perFase.get("finiture")!.consuntivo.materiali).toBe(50);
    expect(e.totaleFasi.consuntivo.materiali).toBe(80);
  });

  it("senza posato il costo resta alla fase della riga, come prima", () => {
    const e = economiaFasi({ fasi, righe: [riga], assegnazioni: [], acquisti, movimenti: [] });
    expect(e.perFase.get("murarie")!.consuntivo.materiali).toBe(100);
    expect(e.perFase.get("finiture")!.consuntivo.materiali).toBe(0);
  });
});

import { statoInCantiere } from "@/lib/distinta/statoMateriale";

describe("stato per chi va in cantiere", () => {
  it("posato, arrivato, in parte, non arrivato", () => {
    expect(statoInCantiere({ status: "installato" }, [])).toBe("posato");
    expect(statoInCantiere({ status: "in_magazzino" }, [])).toBe("arrivato");
    expect(statoInCantiere({ status: "da_ordinare" }, [{ quantity: 10, quantity_received: 10 }])).toBe("arrivato");
    expect(statoInCantiere({ status: "ordinato" }, [{ quantity: 10, quantity_received: 4 }])).toBe("arrivato_in_parte");
    expect(statoInCantiere({ status: "ordinato" }, [{ quantity: 10, quantity_received: 0 }])).toBe("non_arrivato");
    expect(statoInCantiere({ status: null }, [])).toBe("non_arrivato");
    // Arrivato con una bolla senza ordine, nato in cantiere o già a magazzino.
    expect(statoInCantiere({ status: "da_ordinare", quantity: 10, quantity_received: 10 }, [])).toBe("arrivato");
    expect(statoInCantiere({ status: "da_ordinare", quantity: 10, quantity_received: 4 }, [])).toBe("arrivato_in_parte");
    expect(statoInCantiere({ status: "in_cantiere", quantity: 10 }, [])).toBe("arrivato");
    expect(statoInCantiere({ status: "da_ordinare", quantity: 10, stock_item_id: "s", warehouse_supply_quantity: 10 }, [])).toBe("arrivato");
    expect(statoInCantiere({ status: "da_ordinare", quantity: 10, warehouse_supply_quantity: 10 }, [])).toBe("non_arrivato");
  });
});

describe("articolo a corpo con più prodotti di magazzino", () => {
  it("cemento, malta e rasante non si sommano: sono componenti, uno per uno", () => {
    const c = consumiPerArticolo([r("approvato",
      { order_item_id: "corpo", stock_item_id: "s-cem", nome: "DEMO · Cemento 32.5", quantita: 105, unita: "sacchi" },
      { order_item_id: "corpo", stock_item_id: "s-mal", nome: "Malta premiscelata", quantita: 78, unita: "sacchi" },
      { order_item_id: "corpo", stock_item_id: "s-cem", nome: "DEMO · Cemento 32.5", quantita: 5, unita: "sacco" },
    )], new Map([["corpo", { unita: "a corpo" }]])).get("corpo")!;
    expect(c.posati).toBe(0);
    expect(c.altreUnita.size).toBe(0);
    expect(c.componenti.get("s-cem|sacco")).toEqual({ nome: "Cemento 32.5", quantita: 110, unita: "sacco" });
    expect(c.componenti.get("s-mal|sacco")).toEqual({ nome: "Malta premiscelata", quantita: 78, unita: "sacco" });
  });

  it("lo stesso prodotto dell'articolo conta come posato", () => {
    const c = consumiPerArticolo([r("approvato", { order_item_id: "cem", stock_item_id: "s-cem", quantita: 8, unita: "sacchi" })],
      new Map([["cem", { unita: "sacco", stock: "s-cem" }]])).get("cem")!;
    expect(c.posati).toBe(8);
  });
});

describe("costo per fase: i casi della revisione del 30/10", () => {
  const fasi = [{ id: "A" }, { id: "B" }];
  const riga = { id: "r", phase_id: "A", quantity: 10, unit_price: 0, discount_percent: 0, purchase_price: 10, standard_cost: 0 };

  it("posato senza fase: il costo resta alla fase della riga, non finisce fuori dalle fasi", () => {
    const e = economiaFasi({ fasi, righe: [riga], assegnazioni: [], acquisti: [{ order_item_id: "r", quantity: 10, line_total: 100 }], movimenti: [],
      posaPerFase: new Map([["r", new Map<string | null, number>([[null, 8]])]]) });
    expect(e.perFase.get("A")!.consuntivo.materiali).toBe(100);
    expect(e.senzaFase.consuntivo.materiali).toBe(0);
  });

  it("la base è il comprato: ordinati 5 su 10, tutti e 5 posati sulla B → 50 € alla B", () => {
    const e = economiaFasi({ fasi, righe: [riga], assegnazioni: [], acquisti: [{ order_item_id: "r", quantity: 5, line_total: 50 }], movimenti: [],
      posaPerFase: new Map([["r", new Map<string | null, number>([["B", 5]])]]) });
    expect(e.perFase.get("B")!.consuntivo.materiali).toBe(50);
    expect(e.perFase.get("A")!.consuntivo.materiali).toBe(0);
  });
});

describe("quali rapportini contano (09/12/2026)", () => {
  const articoli = new Map([["r", { unita: "sacchi", stock: null }]]);
  const righe = [
    { stato: "approvato", materiali_usati: [{ order_item_id: "r", quantita: 10, unita: "sacchi" }] },
    { stato: "inviato", materiali_usati: [{ order_item_id: "r", quantita: 4, unita: "sacchi" }] },
    { stato: "rifiutato", materiali_usati: [{ order_item_id: "r", quantita: 99, unita: "sacchi" }] },
  ];

  // L'ufficio conta solo gli approvati: su quel numero si calcola un costo. Era così e resta così.
  it("senza dire niente contano solo gli approvati", () => {
    expect(consumiPerArticolo(righe, articoli).get("r")!.posati).toBe(10);
  });

  // Il cantiere che sta dichiarando adesso vedrebbe zero fino all'approvazione, che in molte
  // imprese arriva una volta a settimana.
  it("il cantiere conta anche gli inviati, mai i rifiutati", () => {
    expect(consumiPerArticolo(righe, articoli, STATI_DICHIARATI).get("r")!.posati).toBe(14);
  });
});

it("esclude il rapporto annullato anche se lo stato è rimasto approvato", () => {
  const annullato = { ...r("approvato", { order_item_id: "cem", quantita: 20 }), annullato_at: "2026-12-13" };
  expect(consumiPerArticolo([annullato], unita).size).toBe(0);
  expect(consumiPerArticolo([annullato], unita, STATI_DICHIARATI).size).toBe(0);
});

it("non sottrae chilogrammi dai sacchi se la riga storica usa unita_misura", () => {
  const rapporto = r("approvato", { order_item_id: "cem", quantita: "2,5", unita_misura: "kg" });
  const uso = consumiPerArticolo([rapporto], unita).get("cem");
  expect(uso?.posati).toBe(0);
  expect(uso?.altreUnita.get("kg")).toBe(2.5);
});

it("32/94 · confezioni e conf. coincidono, un nome uguale non fonde articoli e un cambio nome non raddoppia i componenti", () => {
  const base = { order_item_id: "corpo", stock_item_id: "A", nome: "Tasselli", quantita: 2, unita: "conf." };
  const c = consumiPerArticolo([r("approvato", base, { ...base, stock_item_id: "B" },
    { ...base, nome: "Tasselli lunghi", unita: "confezioni" }, { ...base, unita: "pz" })], unita).get("corpo")!;
  expect(c.componenti.size).toBe(3);
  expect(c.componenti.get("A|confezione")?.quantita).toBe(4);
  expect(c.componenti.get("B|confezione")?.quantita).toBe(2);
  expect(c.componenti.get("A|pz")?.quantita).toBe(2);
  expect(c.posati).toBe(0);
});

describe("prelievi registrati senza dire l'articolo", () => {
  const gres = { id: "gres", unita_misura: "mq", stock_item_id: null as string | null, scorte_ordini: ["s1"] };
  const presi = new Map([["s1", { quantita: 10, unita: "m²" }], ["altro", { quantita: 4, unita: "pz" }]]);

  it("vanno alla riga il cui ordine ha riempito quella scorta", () => {
    expect([...prelieviPerArticolo(presi, [gres])]).toEqual([["gres", 10]]);
  });
  it("con due righe sulla stessa scorta, o un'unità diversa, non si indovina", () => {
    expect(prelieviPerArticolo(presi, [gres, { ...gres, id: "altra" }]).size).toBe(0);
    expect(prelieviPerArticolo(presi, [{ ...gres, unita_misura: "scatola" }]).size).toBe(0);
    expect(prelieviPerArticolo(undefined, [gres]).size).toBe(0);
  });
});
