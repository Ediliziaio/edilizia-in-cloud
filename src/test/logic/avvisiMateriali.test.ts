import { describe, expect, it } from "vitest";
import { articoliPerAvvisi } from "@/lib/orders/avvisiMateriali";
import type { ProcurementCoverage } from "@/lib/orders/materialProcurement";

const riga = (id: string, status = "da_ordinare", offerta: string | null = null) =>
  ({ id, name: id, quantity: 10, status, unita_misura: "pz", supplier_rfq_item_id: offerta });
const ordine = (order_item_id: string, status: string, quantity_received = 0) => ({
  id: `poi-${order_item_id}`, order_item_id, quantity: 10, quantity_received, unit_of_measure: "pz",
  purchase_orders: { id: `po-${order_item_id}`, oda_number: `ODA-${order_item_id}`, status, supplier_id: "f" },
}) as unknown as ProcurementCoverage;

describe("Avvisi della commessa: cosa manca davvero", () => {
  it("la merce arrivata non è più da ordinare, anche se la riga dice ancora così", () => {
    expect(articoliPerAvvisi([riga("arrivata"), riga("in-viaggio"), riga("libera")], [ordine("arrivata", "ricevuto", 10), ordine("in-viaggio", "inviato")])).toEqual([
      { name: "arrivata", status: "consegnato" },
      { name: "in-viaggio", status: "ordinato" },
      { name: "libera", status: "da_ordinare" },
    ]);
  });
  it("un'offerta chiesta o un ordine in bozza restano da ordinare", () => {
    expect(articoliPerAvvisi([riga("offerta", "da_ordinare", "rdo"), riga("bozza")], [ordine("bozza", "bozza")]).map((a) => a.status)).toEqual(["da_ordinare", "da_ordinare"]);
  });
  it("un arrivo a metà non è consegnato e un ordine annullato non conta", () => {
    expect(articoliPerAvvisi([riga("meta"), riga("annullata")], [ordine("meta", "parziale", 4), ordine("annullata", "annullato")]).map((a) => a.status)).toEqual(["ordinato", "da_ordinare"]);
  });
  it("la merce nata da una bolla in cantiere, o arrivata senza ordine, non è da ordinare", () => {
    expect(articoliPerAvvisi([riga("da-bolla", "in_cantiere"), { ...riga("senza-ordine"), quantity_received: 10 }, { ...riga("dalla-scorta"), stock_item_id: "s", warehouse_supply_quantity: 10 },
      { ...riga("in-parte"), quantity_received: 4 }], []).map((a) => a.status)).toEqual(["consegnato", "consegnato", "consegnato", "da_ordinare"]);
  });
  it("ciò che è già posato, o preso dal magazzino, resta tale", () => {
    expect(articoliPerAvvisi([riga("posato", "installato"), riga("scorta", "in_magazzino")], []).map((a) => a.status)).toEqual(["installato", "consegnato"]);
  });
});
