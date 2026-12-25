import { describe, expect, it, vi } from "vitest";
import { confermaConsegneFattura, eServizio, righeDaConfermare } from "@/lib/ddt/consegneFattura";

const riga = (id: string, descrizione: string, quantita: number | null, unita_misura: string | null = "mc", extra = {}) =>
  ({ id, descrizione, quantita, unita_misura, order_item_id: null as string | null, ...extra });

describe("consegne della fattura in un clic (23/11/2026)", () => {
  it("materiali come nuovi articoli della commessa, servizi come servizi, solo la quantità aperta", () => {
    const invio = righeDaConfermare({ destinazione: "cantiere", order_id: "o", purchase_order_id: null }, [
      riga("a", "CLS RCK 37 S4 XC1 XC2", 8),
      riga("b", "POMPAGGIO AL MC AUTOPOMPA", 13),
      riga("c", "DIR. CHIAMATA AUTOPOMPA", 1, "nr"),
      riga("d", "CUBIERE PVC", 2, "nr"),
      riga("e", "Riga senza quantità", null),
      riga("f", "Già consegnata", 4),
    ], new Map([["f", 4], ["a", 3]]));
    expect(invio.map((r) => [r.riga_id, r.tipo, r.quantita, r.crea_articolo])).toEqual([
      ["a", "ingresso", 5, true],
      ["b", "servizio", 13, false],
      ["c", "servizio", 1, false],
      ["d", "ingresso", 2, true],
    ]);
  });
  it("magazzino, senza commessa o con ordine d'acquisto: niente in automatico", () => {
    const righe = [riga("a", "Cls", 4)];
    expect(righeDaConfermare({ destinazione: "magazzino", order_id: null, purchase_order_id: null }, righe, new Map())).toEqual([]);
    expect(righeDaConfermare({ destinazione: "cantiere", order_id: "o", purchase_order_id: "po" }, righe, new Map())).toEqual([]);
  });
  it("«214 INTEGRAZIONE VIAGGIO» è un servizio; il calcestruzzo no", () => {
    expect(eServizio("214 INTEGRAZIONE VIAGGIO")).toBe(true);
    expect(eServizio("Cls C 28-35 S4 XC1XC2")).toBe(false);
  });
  it("non registra ricezioni dalla fattura e chiede di verificare le singole bolle", async () => {
    const db = { from: vi.fn(), rpc: vi.fn() };
    const esito = await confermaConsegneFattura(["b1", "b2", "b1"], db);
    expect(esito).toEqual({ confermate: 0, righe: 0, saltate: [
      { numero: "b1", motivo: "apri la bolla e verifica le righe prima di confermare la ricezione" },
      { numero: "b2", motivo: "apri la bolla e verifica le righe prima di confermare la ricezione" },
    ] });
    expect(db.rpc).not.toHaveBeenCalled();
    expect(db.from).not.toHaveBeenCalled();
  });
});
