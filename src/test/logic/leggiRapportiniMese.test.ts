import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * La lettura dei rapportini dell'elenco d'ufficio. Dal 30/11/2026 scorre a cursore (non più a
 * offset) e non chiede più commessa, autore e dipendente agganciati a ogni riga: le chiavi si
 * leggono una volta sola. Qui si fissa quello che non deve cambiare: il vincolo aziendale, le date,
 * il costo che NON passa dalla lettura diretta, e le commesse nel cestino o non visibili che restano
 * fuori.
 */
const stato = vi.hoisted(() => ({
  pagine: [] as unknown[][],
  select: "",
  limiti: [] as number[],
  cursori: [] as string[],
  filtri: [] as unknown[][],
  chiavi: [] as unknown[][],
  perTabella: {} as Record<string, unknown[]>,
  rpc: [] as string[],
  costi: [] as unknown[],
}));

vi.mock("@/integrations/supabase/client", () => {
  const tabella = (nome: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const self: any = {
      select: (c: string) => { if (nome === "campo_rapportini") stato.select = c; return self; },
      eq: (...a: unknown[]) => { stato.filtri.push(["eq", ...a]); return self; },
      gte: (...a: unknown[]) => { stato.filtri.push(["gte", ...a]); return self; },
      lte: (...a: unknown[]) => { stato.filtri.push(["lte", ...a]); return self; },
      is: () => self,
      order: () => self,
      abortSignal: () => self,
      or: (cond: string) => { stato.cursori.push(cond); return self; },
      limit: async (n: number) => { stato.limiti.push(n); return { data: stato.pagine.shift() ?? [], error: null as unknown }; },
      in: (_col: string, valori: string[]) => {
        stato.chiavi.push([nome, valori]);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const p: any = {
          abortSignal: () => p,
          then: (ok: unknown, ko: unknown) =>
            Promise.resolve({ data: stato.perTabella[nome] ?? [], error: null as unknown })
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              .then(ok as any, ko as any),
        };
        return p;
      },
    };
    return self;
  };
  const costi = { order: () => costi, range: async () => ({ data: stato.costi, error: null as unknown }) };
  return { supabase: { from: (nome: string) => tabella(nome), rpc: (nome: string) => { stato.rpc.push(nome); return costi; } } };
});

import { leggiRapportiniMese } from "@/hooks/useRapportiniMese";

const riga = (id: string, order_id = "o1", data_lavoro = "2026-02-10") => ({ id, order_id, data_lavoro });
const commessa = (id: string, extra: Record<string, unknown> = {}) => ({ id, order_code: "C1", client_name: "Rossi", ...extra });

beforeEach(() => {
  stato.pagine = []; stato.limiti = []; stato.cursori = []; stato.filtri = [];
  stato.chiavi = []; stato.perTabella = { orders: [commessa("o1")] }; stato.select = ""; stato.rpc = []; stato.costi = [];
});

describe("la lettura dei rapportini del mese", () => {
  it("può leggere tutti i periodi senza perdere il vincolo aziendale", async () => {
    stato.pagine = [[riga("a")]];
    await leggiRapportiniMese("azienda-2", {}, false);
    expect(stato.filtri).toContainEqual(["eq", "company_id", "azienda-2"]);
    expect(stato.filtri.some((f) => f[0] === "gte" || f[0] === "lte")).toBe(false);
  });

  it("legge un intervallo libero che attraversa più mesi", async () => {
    await leggiRapportiniMese("c1", { da: "2026-08-10", a: "2026-11-11" }, false);
    expect(stato.filtri).toContainEqual(["gte", "data_lavoro", "2026-08-10"]);
    expect(stato.filtri).toContainEqual(["lte", "data_lavoro", "2026-11-11"]);
  });

  it("legge oltre le mille righe col cursore, e resta nel mese e nell'azienda", async () => {
    stato.pagine = [Array.from({ length: 1000 }, (_, i) => riga(`a${i}`)), [riga("b")]];
    const righe = await leggiRapportiniMese("c1", "2026-02", true);
    expect(righe).toHaveLength(1001);
    expect(stato.limiti).toEqual([1000, 1000]);
    // Il secondo blocco riparte dall'ultima riga letta, non da un salto a offset.
    expect(stato.cursori).toEqual(["data_lavoro.lt.2026-02-10,and(data_lavoro.eq.2026-02-10,id.gt.a999)"]);
    expect(stato.filtri).toContainEqual(["eq", "company_id", "c1"]);
    expect(stato.filtri).toContainEqual(["gte", "data_lavoro", "2026-02-01"]);
    expect(stato.filtri).toContainEqual(["lte", "data_lavoro", "2026-02-28"]);
  });

  it("chiede la commessa una volta sola, non agganciata a ogni riga", async () => {
    stato.pagine = [[riga("a"), riga("b"), riga("c")]];
    await leggiRapportiniMese("c1", "2026-02", false);
    expect(stato.select).not.toContain("order:orders");
    const commesse = stato.chiavi.find((c) => c[0] === "orders");
    expect(commesse?.[1]).toEqual(["o1"]);
  });

  it("il costo non passa dalla lettura diretta: lo dà la funzione protetta, solo a chi può vederlo", async () => {
    stato.pagine = [[riga("a")]];
    await leggiRapportiniMese("c1", "2026-09", false);
    expect(stato.select).not.toContain("costo_manodopera");
    expect(stato.rpc).toEqual([]);
    stato.pagine = [[riga("a")]];
    stato.costi = [{ id: "a", costo_manodopera: 120 }];
    const [r] = await leggiRapportiniMese("c1", "2026-09", true);
    expect(stato.select).not.toContain("costo_manodopera");
    expect(stato.rpc).toEqual(["rapportini_costi"]);
    expect(r.costo_manodopera).toBe(120);
  });

  it("lascia fuori le commesse nel cestino e quelle che l'utente non vede", async () => {
    stato.perTabella = { orders: [commessa("ok"), commessa("cestino", { deleted_at: "2026-09-01" })] };
    stato.pagine = [[riga("buono", "ok"), riga("nel-cestino", "cestino"), riga("invisibile", "mai-letta")]];
    expect((await leggiRapportiniMese("c1", "2026-09", false)).map((r) => r.id)).toEqual(["buono"]);
  });
});

it("un periodo vuoto non richiede costi o anagrafiche", async () => {
  expect(await leggiRapportiniMese("c1", "2026-09", true)).toEqual([]);
  expect(stato.rpc).toEqual([]);
  expect(stato.chiavi).toEqual([]);
});
