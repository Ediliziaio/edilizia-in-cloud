import { describe, expect, it } from "vitest";
import { arrivoInRitardo, ordiniInArrivo } from "@/lib/distinta/ordiniInArrivo";
import type { ProcurementCoverage } from "@/lib/orders/materialProcurement";

const riga = (id: string, oda: string, status: string, extra: Partial<ProcurementCoverage> = {}, consegna: string | null = null): ProcurementCoverage => ({
  id, order_item_id: `m-${id}`, quantity: 10, quantity_received: 0, ...extra,
  purchase_orders: { id: oda, oda_number: oda.toUpperCase(), status, supplier_id: "f1", expected_delivery_date: consegna },
});

describe("ordini in arrivo di una commessa", () => {
  it("solo ordini mandati, con merce che manca, dal più atteso", () => {
    const r = ordiniInArrivo([
      riga("1", "o1", "confermato", {}, "2026-12-30"),
      riga("2", "o1", "confermato", {}, "2026-12-30"),
      riga("3", "o2", "parziale", { quantity_received: 4 }, "2026-12-20"),
      riga("4", "o3", "bozza"), riga("5", "o4", "ricevuto"), riga("6", "o5", "annullato"),
      riga("7", "o6", "inviato", { quantity_received: 10 }),
      riga("8", "o7", "inviato", { order_item_id: null }),
      riga("9", "o8", "inviato"),
    ]);
    expect(r.map((o) => o.id)).toEqual(["o2", "o1", "o8"]);
    expect(r[1].articoli).toEqual(["m-1", "m-2"]);
  });
  it("senza copertura letta non c'è niente da segnare", () => {
    expect(ordiniInArrivo(undefined)).toEqual([]);
    expect(ordiniInArrivo([{}] as unknown as ProcurementCoverage[])).toEqual([]);
  });
  it("in ritardo: ordinato, non arrivato, data passata", () => {
    const ordine = (arrivo: string | null, arrivato = false) => ({ numero: "ODA-1", stato: "inviato", data: null as string | null, arrivo, arrivato });
    expect(arrivoInRitardo({ stato: "ordinato", ordini: [ordine("2026-12-24")] }, null, "2026-12-25")).toBe(true);
    expect(arrivoInRitardo({ stato: "ordinato", ordini: [ordine("2026-12-25")] }, null, "2026-12-25")).toBe(false);
    expect(arrivoInRitardo({ stato: "ordinato", ordini: [ordine("2026-12-01", true), ordine("2027-01-10")] }, null, "2026-12-25")).toBe(false);
    expect(arrivoInRitardo({ stato: "consegnato", ordini: [ordine("2026-12-01")] }, null, "2026-12-25")).toBe(false);
    expect(arrivoInRitardo({ stato: "ordinato", ordini: [] }, "2026-12-10", "2026-12-25")).toBe(true);
  });
});
