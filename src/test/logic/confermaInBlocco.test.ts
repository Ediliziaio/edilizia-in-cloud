import { describe, expect, it, vi } from "vitest";
import { confermaPiani, pianoBolla, preparaPiani, type BollaDaConfermare, type RigaBolla, type RigaInvio } from "@/lib/ddt/confermaInBlocco";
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

  it("una riga senza quantità non sparisce: resta da guardare", () => {
    const p = pianoBolla({
      bolla: bolla(),
      righe: [riga("a", "POROTON P800", { quantita: null }), riga("b", "POROTON P800", { quantita: 0 })],
      gia: new Map(),
      articoliCommessa: commessa, articoliStock: [],
    });
    expect(p.invio).toEqual([]);
    expect(p.saltate.map((s) => [s.riga_id, s.motivo])).toEqual([["a", "manca la quantità"], ["b", "manca la quantità"]]);
    expect(p.ferma).toBe("nessuna riga confermabile senza scegliere");
  });

  it("una nota senza quantità, unità né codice non è merce: non la segnala", () => {
    const p = pianoBolla({
      bolla: bolla(),
      righe: [
        riga("n1", "MATERIALE CARICATO DA SAURO", { quantita: 0, unita_misura: null, codice_articolo: null }),
        riga("n2", ".", { quantita: null, unita_misura: null, codice_articolo: null }),
        riga("m", "POROTON P800", { quantita: null, unita_misura: null, codice_articolo: "P800" }),
      ],
      gia: new Map(),
      articoliCommessa: commessa, articoliStock: [],
    });
    expect(p.saltate.map((s) => [s.riga_id, s.motivo])).toEqual([["m", "manca la quantità"]]);
  });

  it("commessa nel cestino: la bolla si ferma prima, col motivo", () => {
    const p = pianoBolla({
      bolla: bolla(), righe: [riga("a", "POROTON P800")], gia: new Map(),
      articoliCommessa: commessa, articoliStock: [], commesseNelCestino: new Set(["C1"]),
    });
    expect(p.invio).toEqual([]);
    expect(p.ferma).toMatch(/nel cestino/);
  });

  it("bolla per il magazzino senza magazzino: se l'azienda ne ha uno solo, è quello", () => {
    const senza = bolla({ destinazione: "magazzino", order_id: null, warehouse_id: null });
    const righe = [riga("a", "Malta bastarda 25 kg", { unita_misura: "sc" })];
    const uno = pianoBolla({ bolla: senza, righe, gia: new Map(), articoliCommessa: [], articoliStock: [], magazzini: ["W1"] });
    expect(uno.invio.map((r) => [r.riga_id, r.warehouse_id, r.crea_articolo])).toEqual([["a", "W1", true]]);
    const due = pianoBolla({ bolla: senza, righe, gia: new Map(), articoliCommessa: [], articoliStock: [], magazzini: ["W1", "W2"] });
    expect(due.ferma).toBe("manca il magazzino: sceglilo sulla bolla");
    const nessuno = pianoBolla({ bolla: senza, righe, gia: new Map(), articoliCommessa: [], articoliStock: [], magazzini: [] });
    expect(nessuno.ferma).toMatch(/non ha un magazzino/);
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
    [{ destinazione: "magazzino", order_id: null }, "manca il magazzino: sceglilo sulla bolla"],
    [{ destinazione: null }, "manca la destinazione"],
  ] as const)("bolla esclusa %#", (extra, motivo) => {
    const p = pianoBolla({ bolla: bolla(extra as Partial<BollaDaConfermare>), righe: [riga("a", "POROTON P800")], gia: new Map(), articoliCommessa: commessa, articoliStock: [] });
    expect(p.ferma).toBe(motivo);
    expect(p.invio).toEqual([]);
  });
});

/** Un database finto che fa quello che fa ddt_conferma_consegna: crea l'articolo e chiude la riga. */
function dbFinto(stato: { righe: RigaBolla[]; stock: ArticoloProponibile[]; consegne: { id: string; riga_id: string; ddt_id: string; quantita: number }[]; ordini?: { id: string; deleted_at: string | null }[]; magazzini?: { id: string }[] }, fallisce = new Set<string>(), messaggio = "Quantità cambiata") {
  const tab = () => ({
    ddt_righe: stato.righe,
    ddt_consegne: stato.consegne,
    order_items: [],
    orders: stato.ordini ?? [],
    warehouses: stato.magazzini ?? [],
    warehouse_stock: stato.stock.map((a) => ({ ...a, internal_code: a.codice ?? null })),
  }) as unknown as Record<string, Record<string, unknown>[]>;
  const from = (t: string) => {
    let rows = tab()[t] ?? [];
    const q = {
      select: () => q,
      in: (c: string, v: string[]) => { if (!c.includes(".")) rows = rows.filter((r) => v.includes(r[c] as string)); return q; },
      eq: (c: string, v: string) => { if (!c.includes(".") && c !== "company_id") rows = rows.filter((r) => r[c] === v); return q; },
      not: (c: string) => { rows = rows.filter((r) => r[c] != null); return q; },
      order: () => q,
      range: (a: number, b: number) => Promise.resolve({ data: rows.slice(a, b + 1), error: null }),
      then: (ok: (v: { data: unknown[]; error: null }) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok),
    };
    return q;
  };
  const chiamate: { ddt: string; righe: RigaInvio[] }[] = [];
  const rpc = vi.fn(async (nome: string, a: { p_ddt: string; p_righe: RigaInvio[] }) => {
    if (nome === "ddt_quote_ricezioni_azienda") return { data: [], error: null };
    chiamate.push({ ddt: a.p_ddt, righe: a.p_righe });
    if (fallisce.has(a.p_ddt)) return { error: { message: messaggio } };
    for (const r of a.p_righe) {
      const riga = stato.righe.find((x) => x.id === r.riga_id)!;
      if (r.crea_articolo) stato.stock.push({ id: `ws-${stato.stock.length}`, name: riga.descrizione, unita_misura: riga.unita_misura, warehouse_id: r.warehouse_id });
      stato.consegne.push({ id: `c-${stato.consegne.length}`, riga_id: r.riga_id, ddt_id: riga.ddt_ricezione_id, quantita: r.quantita });
    }
    return { error: null };
  });
  return { db: { from, rpc } as never, chiamate, rpc };
}

describe("confermaPiani", () => {
  const mag = (id: string) => bolla({ id, numero_ddt: id, destinazione: "magazzino", order_id: null, warehouse_id: "W1" });
  const rigaDi = (ddt: string, id: string, descrizione: string) => ({ ...riga(id, descrizione), ddt_ricezione_id: ddt });

  it("lo stesso materiale nuovo su due bolle e due righe crea un articolo solo", async () => {
    const stato = { righe: [rigaDi("D1", "a", "Mattone pieno"), rigaDi("D1", "b", "Mattone pieno"), rigaDi("D2", "c", "MATTONE PIENO")], stock: [] as ArticoloProponibile[], consegne: [] as { id: string; riga_id: string; ddt_id: string; quantita: number }[] };
    const { db, chiamate } = dbFinto(stato);
    const piani = [mag("D1"), mag("D2")].map((b) => pianoBolla({ bolla: b, righe: stato.righe.filter((r) => r.ddt_ricezione_id === b.id), gia: new Map(), articoliCommessa: [], articoliStock: [] }));
    const esiti = await confermaPiani(piani, db);
    expect(stato.stock).toHaveLength(1);
    expect(chiamate.map((c) => [c.ddt, c.righe.map((r) => r.crea_articolo ? "nuovo" : r.stock_item_id)])).toEqual([
      ["D1", ["nuovo"]], ["D1", ["ws-0"]], ["D2", ["ws-0"]],
    ]);
    expect(esiti).toEqual([{ ddt_id: "D1", numero: "D1", righe: 2 }, { ddt_id: "D2", numero: "D2", righe: 1 }]);
  });

  it("preparaPiani: commessa nel cestino ferma la bolla; magazzino unico usato quando manca", async () => {
    const stato = {
      righe: [rigaDi("D1", "a", "Sabbia"), rigaDi("D2", "c", "Ghiaia")],
      stock: [] as ArticoloProponibile[], consegne: [] as { id: string; riga_id: string; ddt_id: string; quantita: number }[],
      ordini: [{ id: "C1", deleted_at: "2026-12-01" }], magazzini: [{ id: "W1" }],
    };
    const { db } = dbFinto(stato);
    const [cantiere, magazzino] = await preparaPiani([
      bolla({ id: "D1" }),
      bolla({ id: "D2", destinazione: "magazzino", order_id: null, warehouse_id: null }),
    ], db);
    expect(cantiere.ferma).toMatch(/nel cestino/);
    expect(magazzino.invio.map((r) => [r.riga_id, r.warehouse_id])).toEqual([["c", "W1"]]);
  });

  it("l'errore di una bolla non ferma le altre; le bolle senza righe non si chiamano", async () => {
    const stato = { righe: [rigaDi("D1", "a", "Sabbia"), rigaDi("D2", "c", "Ghiaia")], stock: [] as ArticoloProponibile[], consegne: [] as { id: string; riga_id: string; ddt_id: string; quantita: number }[] };
    const { db, chiamate } = dbFinto(stato, new Set(["D1"]));
    const piani = [mag("D1"), mag("D0"), mag("D2")].map((b) => pianoBolla({ bolla: b, righe: stato.righe.filter((r) => r.ddt_ricezione_id === b.id), gia: new Map(), articoliCommessa: [], articoliStock: [] }));
    const esiti = await confermaPiani(piani, db);
    expect(chiamate.map((c) => c.ddt)).toEqual(["D1", "D2"]);
    expect(esiti).toEqual([
      { ddt_id: "D1", numero: "D1", righe: 0, errore: "Quantità cambiata" },
      { ddt_id: "D2", numero: "D2", righe: 1 },
    ]);
  });

  it("la merce già caricata ferma solo la sua bolla, col motivo del database; si manda sempre la dichiarazione", async () => {
    const stato = { righe: [rigaDi("D1", "a", "Sabbia"), rigaDi("D2", "b", "Colla"), rigaDi("D3", "c", "Ghiaia")], stock: [] as ArticoloProponibile[], consegne: [] as { id: string; riga_id: string; ddt_id: string; quantita: number }[] };
    const { db, chiamate } = dbFinto(stato, new Set(["D2"]), "Merce già caricata: «Colla» è entrata il 30/12/2026 con un carico senza bolla.");
    const piani = [mag("D1"), mag("D2"), mag("D3")].map((b) => pianoBolla({ bolla: b, righe: stato.righe.filter((r) => r.ddt_ricezione_id === b.id), gia: new Map(), articoliCommessa: [], articoliStock: [] }));
    const esiti = await confermaPiani(piani, db);
    expect(esiti.map((e) => [e.numero, e.righe, e.errore])).toEqual([
      ["D1", 1, undefined], ["D2", 0, expect.stringContaining("«Colla» è entrata il 30/12/2026")], ["D3", 1, undefined],
    ]);
    expect(chiamate.flatMap((c) => c.righe.map((r) => r.arrivo_distinto))).toEqual([false, false, false]);
  });
});
