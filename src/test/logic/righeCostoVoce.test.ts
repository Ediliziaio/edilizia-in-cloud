import { expect, it } from "vitest";
import { registrazioniVoce, righeAcquisti, righeSquadre, sommaRighe } from "@/lib/orders/righeCostoVoce";
import type { CostoDellaVoce } from "@/lib/orders/filtroDettaglioConto";
const c: CostoDellaVoce = {
  id: "c",
  name: "Costo",
  amount: 4200,
  order_id: "o",
  category: "materiali",
  allocations: [],
  purchase_order_id: null,
  order_external_team_id: null,
  order_work_phase_id: "f",
  documento_riferimento: null,
  documento_data: null,
  ripartizione_categorie: [],
  suppliers: null,
};
const vuoto: Parameters<typeof registrazioniVoce>[2] = { costi: [], fatture: new Map() };
const prodotto = {
  description: "Piastrelle",
  quantity: 2,
  unit_of_measure: "m²",
  unit_price: 50,
  line_total: 100,
  order_item_id: "p",
};
const oda = { id: "a", oda_number: "ODA-1", registrato: 100, prodotti: [prodotto] };
const materiali: Parameters<typeof righeAcquisti>[2] = { acquisti: [], movimenti: [] };
it("048 al netto dei resi, senza sommare di nuovo gli scarichi o le due registrazioni dell'ultimo ordine", () => {
  const importi = [29345.89, 3183, 714, 731.5, 693.4, 138];
  const ordini = importi.map((registrato, i) => ({
    ...oda,
    id: String(i),
    registrato,
    prodotti: [{ ...prodotto, order_item_id: i ? null : "p" }],
  }));
  const r = {
    order_item_id: "p",
    movement_type: "scarico",
    quantity: 20,
    unit_cost: 55.43,
    lot_number: "A",
    stock_item_id: "A",
  };
  const righe = righeAcquisti(
    ordini,
    [{ id: "p", name: "Fornitura", phase_id: "m" }],
    {
      acquisti: [{ order_item_id: "p", quantity: 1, line_total: 29345.89 }],
      movimenti: [
        r,
        { ...r, quantity: 1, unit_cost: 28237.29, lot_number: "B", stock_item_id: "B" },
        { ...r, quantity: 10, movement_type: "carico", rientro_commessa: true },
      ],
    },
    [48, 90].map((amount) => ({ ...c, amount, purchase_order_id: "5" })),
  );
  expect(righe.find((r) => r.ordine === "5")?.registrazioni).toEqual([48, 90]);
  expect(righe[0].fase).toBe("m");
  expect(righe.filter((r) => r.ordine === "5").map((r) => r.cent)).toEqual([13800]);
  expect(righe.at(-1)?.cent).toBe(-55430);
  expect(sommaRighe(righe)).toBe(3425149);
  expect(5826408 - sommaRighe(righe) - 2388619 - 170616).toBe(-157976);
});
it("un ordine non maturato resta fuori dai costi ad oggi", () => {
  expect(righeAcquisti([{ ...oda, registrato: 0 }], [], materiali, [])).toEqual([]);
});
it("ordine con più prodotti, costo parziale non attribuibile e prezzi di riferimento", () => {
  const righe = righeAcquisti(
    [{ ...oda, registrato: 90, prodotti: [prodotto, { ...prodotto, description: "Colla" }] }],
    [],
    materiali,
    [],
  );
  expect(righe.map((r) => r.cent)).toEqual([null, null, 9000]);
  expect(righe[0].prezzo).toBe(50);
});
it("CE33 fattura mista: ad ogni voce la sola quota del conto nella fase", () => {
  const nomi = ["Materiali edili", "Noleggio attrezzature", "Spese di trasporto"];
  const parti = nomi.map((categoria, i) => ({
    categoria,
    importo: [3600, 400, 200][i],
    codice_conto: "CE33." + "MNT"[i],
    conto_generale_id: "abc"[i],
  }));
  const f: import("@/hooks/useDocumentiCostoCommessa").DocumentoCosto = {
    id: "f",
    numero: "CE33-1",
    data: null,
    fornitore: "Demo",
    conti: { "1": "conto:a", "2": "conto:b", "3": "conto:c" },
    righe: parti.map((p, i) => ({
      numero_linea: i + 1,
      descrizione: ["Laterizi", "Piattaforma", "Consegna"][i],
      imponibile: p.importo,
      quantita: 2,
      prezzo_unitario: p.importo / 2,
    })),
  };
  const d = {
    costi: [{ ...c, ripartizione_categorie: parti }],
    fatture: new Map([["c", f]]),
  };
  const righe = (["materiali", "noleggi", "cantiere"] as const).flatMap((v) =>
    registrazioniVoce(v, "o", d, new Map()),
  );
  expect(righe.map((r) => r.voce)).toEqual(["Laterizi", "Piattaforma", "Consegna"]);
  expect(righe[1]).toMatchObject({ soggetto: "Demo", fase: "f", prezzo: 200, cent: 40000 });
  expect(sommaRighe(righe)).toBe(420000);
});
it("riparto monetario senza prezzi inventati o righe di altri cantieri", () => {
  const d = {
    ...vuoto,
    costi: [
      {
        ...c,
        allocations: [
          { order_id: "o", pct: 50 },
          { order_id: "altro", pct: 50 },
        ],
      },
    ],
    fatture: new Map([
      ["c", { id: "f", numero: "1", data: null, righe: [{ descrizione: "Laterizi", imponibile: 4200 }] }],
    ]),
  };
  const righe = registrazioniVoce("materiali", "o", d, new Map());
  expect(righe).toMatchObject([{ cent: 210000, voce: "Costo" }]);
  expect(registrazioniVoce("materiali", "terzo", d, new Map())).toHaveLength(0);
});
it("squadra IVA inclusa e relativa fattura contano una volta sola", () => {
  const d = {
    ...vuoto,
    costi: [{ ...c, category: "subappalti", order_external_team_id: "s", documento_riferimento: "FT1" }],
  };
  const assegnazioni = [
    {
      source: "team" as const,
      id: "s",
      external_team_id: "t",
      executor_label: "Ditta Alfa",
      phase_id: "f",
      vat_rate: 22,
      cost_consuntivo: 5124,
    },
  ];
  expect(registrazioniVoce("subappalti", "o", d, new Map())).toEqual([]);
  expect(righeSquadre(assegnazioni, d, 4200)).toMatchObject([
    { cent: 420000, soggetto: "Ditta Alfa", fase: "f", documento: "FT1" },
  ]);
  expect(righeSquadre(assegnazioni, d, 0)).toEqual([]);
  expect(righeSquadre(assegnazioni, d, 200)).toEqual([]);
});
it("noleggio senza fornitore: conserva fase, costo e assenza di prezzo", () => {
  const r = registrazioniVoce(
    "noleggi",
    "o",
    { ...vuoto, costi: [{ ...c, amount: 1706.16, category: "trasporti_noleggi" }] },
    new Map(),
  );
  expect(r).toMatchObject([{ cent: 170616, fase: "f", soggetto: "Fornitore non indicato" }]);
  expect(r[0].prezzo).toBeUndefined();
});

it("un ODA extra con due fasi mostra il prodotto una volta e ogni costo nella sua fase", () => {
  const righe = righeAcquisti([{ ...oda, prodotti: [{ ...prodotto, order_item_id: null }] }], [], materiali, [
    { ...c, purchase_order_id: "a", amount: 40 },
    { ...c, id: "d", purchase_order_id: "a", amount: 60, order_work_phase_id: "g" },
  ]);
  expect(righe.map((r) => [r.fase, r.cent])).toEqual([
    [undefined, null],
    ["f", 4000],
    ["g", 6000],
  ]);
  expect(sommaRighe(righe)).toBe(10000);
});

it("una registrazione parziale non attribuisce l'intero acquisto alla sua fase", () => {
  const righe = righeAcquisti([{ ...oda, prodotti: [{ ...prodotto, order_item_id: null }] }], [], materiali, [
    { ...c, purchase_order_id: "a", amount: 40 },
  ]);
  expect(righe[0].fase).toBeFalsy();
  expect(sommaRighe(righe)).toBe(10000);
});

it("privilegia il dettaglio della fattura riconciliata senza aggiungerlo all'ODA", () => {
  const ft = {
    id: "x",
    numero: "F-001",
    data: "2026-03-10",
    imponibile: 104,
    totale: 126.88,
    quota: 104,
    righe: [{ numero_linea: 1, descrizione: "Laterizi", quantita: 2, prezzo_unitario: 52, imponibile: 104 }],
  };
  const righe = righeAcquisti(
    [{ ...oda, registrato: 104 }],
    [],
    materiali,
    [{ ...c, amount: 104, purchase_order_id: "a" }],
    new Map([["c", ft]]),
  );
  expect(righe).toHaveLength(1);
  expect(righe[0]).toMatchObject({ fatture: [ft], ordine: "a", voce: "Laterizi", prezzo: 52, cent: 10400 });
});
it("una sola fattura per due ODA lascia ogni costo nella propria riga e il reso in magazzino", () => {
  const f = { id: "f", numero: "FT1", data: "2026-04-14", imponibile: 500, totale: 610, quota: 300 };
  const righe = righeAcquisti(
    [
      { ...oda, fatture: [f] },
      { ...oda, id: "b", registrato: 200, fatture: [f] },
    ],
    [],
    materiali,
    [],
  );
  expect(righe.map((r) => r.fatture?.[0].quota)).toEqual([300, 300]);
  expect(sommaRighe(righe)).toBe(30000);
});
it("squadra con due fatture senza raddoppiare il lavoro registrato", () => {
  const costi = [
    { ...c, order_external_team_id: "s", amount: 2200 },
    { ...c, id: "d", order_external_team_id: "s", amount: 2000 },
  ];
  const fatture = new Map(
    costi.map((k) => [k.id, { id: k.id, numero: "FT" + k.id, data: "2026-05-01", quota: k.amount }]),
  );
  const righe = righeSquadre(
    [
      {
        id: "s",
        source: "team",
        external_team_id: "t",
        executor_label: "Ditta",
        phase_id: "p",
        cost_consuntivo: 4200,
      },
    ],
    { costi, fatture },
    4200,
  );
  expect(righe[0].fatture?.map((f) => f.quota)).toEqual([2200, 2000]);
  expect(sommaRighe(righe)).toBe(420000);
});

import { prospettoDocumenti } from "@/lib/orders/prospettoDocumenti";
it("separa acconto e saldo solo se interamente attribuibili, conserva i resi e non ripete la fattura multiordine", () => {
  const f = { id: "f", numero: "Acconto", quota: 48, data: "2026-10-01" };
  const g = { id: "g", numero: "Saldo", quota: 90, data: "2026-11-01" };
  const base = { voce: "Kit", documento: "ODA", soggetto: "Demo", ordine: "o", cent: 13800, fatture: [f, g] };
  const reso: typeof base = { ...base, voce: "Reso · Kit", cent: -1200, fatture: [] };
  const v = (rows: (typeof base)[]) => prospettoDocumenti(rows, "Documento", new Map()).map((x) => x.cent);
  expect(v([base, reso])).toEqual([9000, 4800, -1200]);
  expect(v([{ ...base, cent: 12000 }])).toEqual([12000]);
  expect(
    v([
      { ...base, cent: 1000, fatture: [f] },
      { ...base, ordine: "b", cent: 3800, fatture: [f] },
    ]),
  ).toEqual([4800]);
});

it("non usa il mese dell'ordine per un reso privo di data", () => {
  const r = {
    voce: "Reso · Kit",
    documento: "ODA",
    soggetto: "Demo",
    ordine: "o",
    cent: -1200,
    dataOrigine: "2026-01-10",
  };
  expect(prospettoDocumenti([r], "Mese", new Map())[0].gruppo).toBe("Data da verificare");
});
