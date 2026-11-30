import { describe, expect, it, vi } from "vitest";
import { confermaConsegneFattura, eServizio, righeDaConfermare, type RigaDaConfermare } from "@/lib/ddt/consegneFattura";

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
    expect(invio.pronte.map((r) => [r.riga_id, r.tipo, r.quantita, r.crea_articolo])).toEqual([
      ["a", "ingresso", 5, true],
      ["b", "servizio", 13, false],
      ["c", "servizio", 1, false],
      ["d", "ingresso", 2, true],
    ]);
    expect(invio.senzaCommessa).toEqual([]);
  });
  it("magazzino o ordine d'acquisto: niente in automatico", () => {
    const righe = [riga("a", "Cls", 4)];
    expect(righeDaConfermare({ destinazione: "magazzino", order_id: null, purchase_order_id: null }, righe, new Map())).toEqual({ pronte: [], senzaCommessa: [] });
    expect(righeDaConfermare({ destinazione: "cantiere", order_id: "o", purchase_order_id: "po" }, righe, new Map())).toEqual({ pronte: [], senzaCommessa: [] });
  });
  // 30/11/2026 — Una bolla la cui merce va su più commesse non ha una commessa in testata:
  // prima bastava quel vuoto per scartarla tutta, anche con ogni riga già su un suo articolo.
  it("bolla senza commessa in testata: vale la commessa dell'articolo di ogni riga", () => {
    const invio = righeDaConfermare({ destinazione: "cantiere", order_id: null, purchase_order_id: null }, [
      riga("a", "Cls per la villa", 8, "mc", { order_item_id: "art-1", order_id: "commessa-1" }),
      riga("b", "Ferro per il capannone", 4, "kg", { order_item_id: "art-2", order_id: "commessa-2" }),
      riga("c", "Cubiere senza articolo", 2, "nr"),
    ], new Map());
    expect(invio.pronte.map((r) => [r.riga_id, r.order_id, r.order_item_id, r.crea_articolo])).toEqual([
      ["a", "commessa-1", "art-1", false],
      ["b", "commessa-2", "art-2", false],
    ]);
    expect(invio.senzaCommessa).toEqual(["Cubiere senza articolo"]);
  });
  it("la commessa dell'articolo vince su quella della bolla", () => {
    const invio = righeDaConfermare({ destinazione: "cantiere", order_id: "testata", purchase_order_id: null }, [
      riga("a", "Cls", 8, "mc", { order_item_id: "art-1", order_id: "commessa-vera" }),
      riga("b", "Cls senza articolo", 8, "mc"),
    ], new Map());
    expect(invio.pronte.map((r) => r.order_id)).toEqual(["commessa-vera", "testata"]);
  });
  it("«214 INTEGRAZIONE VIAGGIO» è un servizio; il calcestruzzo no", () => {
    expect(eServizio("214 INTEGRAZIONE VIAGGIO")).toBe(true);
    expect(eServizio("Cls C 28-35 S4 XC1XC2")).toBe(false);
  });
  it("una bolla che non va non ferma le altre", async () => {
    const bolle: Record<string, unknown> = {
      b1: { id: "b1", numero_ddt: "1", destinazione: "cantiere", order_id: "o", purchase_order_id: null },
      b2: { id: "b2", numero_ddt: "2", destinazione: "cantiere", order_id: "o", purchase_order_id: "po" },
      b3: { id: "b3", numero_ddt: "3", destinazione: "cantiere", order_id: "o", purchase_order_id: null },
    };
    const rpc = vi.fn(async (_n: string, a: { p_ddt: string }) => ({ data: null, error: a.p_ddt === "b3" ? { message: "unità da confermare" } : null }));
    const db = {
      rpc,
      from: (t: string) => {
        let id = "";
        const q: Record<string, unknown> = {};
        Object.assign(q, {
          select: () => q, order: () => Promise.resolve({ data: [riga(`r-${id}`, "Cls", 4)], error: null }),
          in: () => Promise.resolve({ data: [], error: null }),
          eq: (_k: string, v: string) => { id = v; return t === "ddt_consegne" ? Promise.resolve({ data: [], error: null }) : q; },
          single: () => Promise.resolve({ data: bolle[id], error: null }),
        });
        return q;
      },
    };
    const esito = await confermaConsegneFattura(["b1", "b2", "b3"], db as never);
    expect(esito.confermate).toBe(1);
    expect(esito.saltate.map((s) => s.numero)).toEqual(["2", "3"]);
  });
  // La bolla di più commesse: niente commessa in testata, ogni riga sul suo articolo.
  it("conferma le righe con la commessa e nomina quelle che non ce l'hanno", async () => {
    const righe = [
      riga("r1", "Cls per la villa", 8, "mc", { order_item_id: "art-1" }),
      riga("r2", "Ferro per il capannone", 4, "kg", { order_item_id: "art-2" }),
      riga("r3", "Cubiere", 2, "nr"),
    ];
    const rpc = vi.fn(async (_n: string, _a: { p_righe: RigaDaConfermare[] }) => ({ data: null, error: null as null }));
    const db = {
      rpc,
      from: (t: string) => {
        const q: Record<string, unknown> = {};
        Object.assign(q, {
          select: () => q,
          order: () => Promise.resolve({ data: righe, error: null }),
          in: () => Promise.resolve({ data: [{ id: "art-1", order_id: "commessa-1" }, { id: "art-2", order_id: "commessa-2" }], error: null }),
          eq: () => (t === "ddt_consegne" ? Promise.resolve({ data: [], error: null }) : q),
          single: () => Promise.resolve({ data: { id: "b", numero_ddt: "7", destinazione: "cantiere", order_id: null, purchase_order_id: null }, error: null }),
        });
        return q;
      },
    };
    const esito = await confermaConsegneFattura(["b"], db as never);
    expect(esito.confermate).toBe(1);
    expect(esito.righe).toBe(2);
    expect(rpc.mock.calls[0]?.[1].p_righe.map((r) => r.order_id)).toEqual(["commessa-1", "commessa-2"]);
    expect(esito.saltate).toEqual([{ numero: "7", motivo: "una riga senza commessa (Cubiere): assegnale dalla bolla" }]);
  });
});
