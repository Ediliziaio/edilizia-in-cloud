import { describe, expect, it } from "vitest";
import { cercaArticoli } from "@/lib/magazzino/cercaArticoli";
import { ordinaGiacenze, prossimoOrdine } from "@/lib/magazzino/ordineGiacenze";
import { doveFinito, giacenzaDopo, impegnoRiga, type MovimentoScheda } from "@/lib/magazzino/schedaArticolo";
import type { StockItem } from "@/types/warehouse";

const articolo = (id: string, altro: Partial<StockItem> = {}) => ({ id, name: id, quantity: 0, ...altro }) as StockItem;
const mov = (id: string, movement_type: string, quantity: number, altro: Partial<MovimentoScheda> = {}): MovimentoScheda =>
  ({ id, movement_type, quantity, notes: null, rientro_commessa: false, orderId: null, orderCode: null, ...altro });

describe("ricerca degli articoli", () => {
  const elenco = [
    { id: "1", name: "Tubo in rame Ø 22 mm", internal_code: "TR-22" }, { id: "2", name: "Tubo PVC 22", internal_code: "PVC-22" },
    { id: "3", name: "Piastrella caffè", barcode: "8001" }, { id: "4", name: "Cartuccia TR-22 lunga" },
  ];
  const id = (t: string) => cercaArticoli(elenco, t).map((a) => a.id);
  it("trova le parole in qualsiasi ordine, senza accenti", () => {
    expect(id("22 rame")).toEqual(["1"]);
    expect(id("CAFFE")).toEqual(["3"]);
    expect(id("tubo oro")).toEqual([]);
  });
  it("il codice esatto viene per primo, e senza testo resta lo stesso elenco", () => {
    expect(cercaArticoli([...elenco].reverse(), "tr-22").map((a) => a.id)).toEqual(["1", "4"]);
    expect(cercaArticoli(elenco, "  ")).toBe(elenco);
  });
});

describe("ordine delle giacenze", () => {
  const altri = { magazzino: (): string | undefined => undefined, zona: (a: StockItem) => ({ a: "Corsia 10", b: "Corsia 2" })[a.id], fornitore: (): string | undefined => undefined, inArrivo: () => 0 };
  it("i numeri partono dal più grande, il terzo clic rimette com'era", () => {
    const uno = prossimoOrdine(null, "available"), due = prossimoOrdine(uno, "available");
    expect([uno?.verso, due?.verso, prossimoOrdine(due, "available")]).toEqual(["desc", "asc", null]);
    expect(prossimoOrdine(due, "name")).toEqual({ colonna: "name", verso: "asc" });
  });
  it("ordina per disponibile, non per giacenza, e lascia in fondo chi non ha il dato", () => {
    const a = articolo("a", { quantity: 10, quantity_available: 1 }), b = articolo("b", { quantity: 5, quantity_available: 5 }), c = articolo("c");
    expect(ordinaGiacenze([a, b], { colonna: "available", verso: "desc" }, altri).map((x) => x.id)).toEqual(["b", "a"]);
    for (const verso of ["asc", "desc"] as const) expect(ordinaGiacenze([c, a, b], { colonna: "zone", verso }, altri).at(-1)!.id).toBe("c");
    expect(ordinaGiacenze([a, b], { colonna: "zone", verso: "asc" }, altri).map((x) => x.id)).toEqual(["b", "a"]);
  });
});

describe("scheda articolo", () => {
  const X = { orderId: "x", orderCode: "C-1", cliente: "Rossi" };
  const movimenti = [
    mov("5", "carico", 2, { ...X, rientro_commessa: true }), mov("4", "scarico", 3, { ...X, notes: "Divisione tra le fasi: bagno" }),
    mov("3", "scarico", 10, X), mov("2", "scarico", 4, { notes: "Trasferimento verso Furgone" }), mov("1", "carico", 20),
  ];
  it("la giacenza dopo ogni movimento torna indietro da quella di oggi; la divisione tra fasi non la cambia", () => {
    expect([...giacenzaDopo(movimenti, 8)]).toEqual([["5", 8], ["4", 6], ["3", 6], ["2", 16], ["1", 20]]);
  });
  it("si ferma davanti a una rettifica senza segno o a un conto che va sotto zero", () => {
    expect([...giacenzaDopo([mov("b", "rettifica", 1), mov("a", "carico", 5)], 5)]).toEqual([["b", 5]]);
    expect([...giacenzaDopo([mov("b", "carico", 9), mov("a", "carico", 5)], 5)]).toEqual([["b", 5]]);
  });
  it("dove è finito: per commessa al netto dei resi, per magazzino, e il resto in fondo", () => {
    expect(doveFinito([...movimenti, mov("0", "scarico", 50)]).map((d) => [d.nome, d.cliente, d.quantita])).toEqual([["C-1", "Rossi", 8], ["Furgone", null, 4], ["", null, 50]]);
    expect(doveFinito([mov("2", "carico", 3, { ...X, rientro_commessa: true }), mov("1", "scarico", 3, X)])).toEqual([]);
  });
  it("l'impegno di una riga è quello prenotato, non la quantità prevista né la colonna di prima", () => {
    expect(impegnoRiga({ fulfillment_status: "received", quantity: 14, warehouse_reserved_quantity: 12 })).toBe(12);
    expect(impegnoRiga({ fulfillment_status: "received", quantity: 14, warehouse_reserved_quantity: null })).toBe(14);
    expect(impegnoRiga({ fulfillment_status: "delivered", quantity: 14, warehouse_reserved_quantity: 12 })).toBe(0);
    expect(impegnoRiga({ fulfillment_status: "received", quantity: 14, warehouse_reserved_quantity: 0 })).toBe(0);
  });
});
