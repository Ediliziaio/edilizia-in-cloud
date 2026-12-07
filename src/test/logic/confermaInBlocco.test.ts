import { describe, expect, it, vi } from "vitest";
import { confermaPiani, pianoBolla, type BollaDaConfermare, type RigaBolla, type RigaInvio } from "@/lib/ddt/confermaInBlocco";
import type { ArticoloProponibile } from "@/lib/ddt/propostaConferma";

const bolla = (extra: Partial<BollaDaConfermare> = {}): BollaDaConfermare => ({
  id: "D1", company_id: "A", numero_ddt: "12", destinazione: "cantiere", order_id: "C1", warehouse_id: null, purchase_order_id: null, ...extra,
});
const riga = (id: string, descrizione: string, extra: Partial<RigaBolla> = {}): RigaBolla => ({
  id, ddt_ricezione_id: "D1", descrizione, codice_articolo: null, unita_misura: "pz", quantita: 10, ...extra,
});
const commessa: ArticoloProponibile[] = [
  { id: "oi-poroton", name: "POROTON P800", unita_misura: "pz", codice: null, order_id: "C1" },
  { id: "oi-colla", name: "COLLA", unita_misura: "kg", codice: null, order_id: "C1" },
];

describe("pianoBolla", () => {
  it("articolo esistente, nuovo e servizio entrano; unità diversa e senza unità restano", () => {
    const p = pianoBolla({
      bolla: bolla(),
      righe: [
        riga("a", "POROTON P800"),
        riga("b", "Mattone nuovo"),
        riga("c", "Spese di Trasporto"),
        riga("d", "COLLA", { unita_misura: "sacchi" }),
        riga("e", "Sabbia", { unita_misura: null }),
      ],
      gia: new Map([["a", 4]]),
      articoliCommessa: commessa,
      articoliStock: [],
    });
    expect(p.ferma).toBeUndefined();
    expect(p.conteggi).toEqual({ esistenti: 1, nuovi: 1, servizi: 1 });
    expect(p.invio.find((r) => r.riga_id === "a")).toMatchObject({ quantita: 6, residuo_atteso: 6, order_item_id: "oi-poroton", order_id: "C1", tipo: "ingresso", crea_articolo: false });
    expect(p.invio.find((r) => r.riga_id === "b")).toMatchObject({ crea_articolo: true, order_item_id: null });
    expect(p.invio.find((r) => r.riga_id === "c")).toMatchObject({ tipo: "servizio", order_item_id: null });
    expect(p.saltate.map((s) => s.riga_id).sort()).toEqual(["d", "e"]);
  });

  it("righe chiuse non si ripropongono", () => {
    const p = pianoBolla({
      bolla: bolla(),
      righe: [riga("a", "POROTON P800", { movimento_id: "m" }), riga("b", "POROTON P800", { arrivo_registrato_il: "2026-12-01" }), riga("c", "POROTON P800")],
      gia: new Map([["c", 10]]),
      articoliCommessa: commessa, articoliStock: [],
    });
    expect(p.invio).toEqual([]);
    expect(p.ferma).toBe("niente da confermare");
  });

  it("magazzino: va sull'articolo di magazzino, non della commessa", () => {
    const p = pianoBolla({
      bolla: bolla({ destinazione: "magazzino", order_id: null, warehouse_id: "W1" }),
      righe: [riga("a", "CEMENTO")],
      gia: new Map(),
      articoliCommessa: [], articoliStock: [{ id: "ws", name: "CEMENTO", unita_misura: "pz", warehouse_id: "W1" }],
    });
    expect(p.invio[0]).toMatchObject({ destinazione: "magazzino", warehouse_id: "W1", stock_item_id: "ws", order_id: null });
  });

  it.each([
    [{ purchase_order_id: "po" }, "legata a un ordine d'acquisto: si conferma dalla bolla"],
    [{ order_id: null }, "manca la commessa"],
    [{ destinazione: "magazzino", order_id: null }, "manca il magazzino"],
    [{ destinazione: null }, "manca la destinazione"],
  ] as const)("bolla esclusa %#", (extra, motivo) => {
    const p = pianoBolla({ bolla: bolla(extra as Partial<BollaDaConfermare>), righe: [riga("a", "POROTON P800")], gia: new Map(), articoliCommessa: commessa, articoliStock: [] });
    expect(p.ferma).toBe(motivo);
    expect(p.invio).toEqual([]);
  });
});

describe("confermaPiani", () => {
  it("una bolla per chiamata; l'errore di una non ferma le altre", async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce({ error: { message: "Quantità cambiata" } })
      .mockResolvedValueOnce({ error: null });
    const base = pianoBolla({ bolla: bolla(), righe: [riga("a", "POROTON P800")], gia: new Map(), articoliCommessa: commessa, articoliStock: [] });
    const vuoto = { ...base, bolla: bolla({ id: "D0" }), invio: [] as RigaInvio[] };
    const esiti = await confermaPiani([base, vuoto, { ...base, bolla: bolla({ id: "D2", numero_ddt: "13" }) }], { rpc, from: vi.fn() } as never);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[0][0]).toBe("ddt_conferma_consegna");
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_ddt: "D1", p_righe: base.invio });
    expect(esiti).toEqual([
      { ddt_id: "D1", numero: "12", righe: 0, errore: "Quantità cambiata" },
      { ddt_id: "D2", numero: "13", righe: 1 },
    ]);
  });
});
