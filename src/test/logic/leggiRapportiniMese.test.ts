import { beforeEach, describe, expect, it, vi } from "vitest";

type Anagrafica = { id: string; [campo: string]: unknown };
const stato = vi.hoisted(() => ({
  pagine: [] as unknown[][], select: [] as string[], limiti: [] as number[], ordini: [] as unknown[][],
  filtri: [] as unknown[][], cursori: [] as string[], rpc: [] as string[], costi: [] as unknown[],
  anagrafiche: {} as Record<string, Anagrafica[]>,
}));

vi.mock("@/integrations/supabase/client", () => {
  const from = (tabella: string) => {
    let chiavi: string[] = [];
    const query = {
      select: (c: string) => { if (tabella === "campo_rapportini") stato.select.push(c); return query; },
      eq: (...a: unknown[]) => { stato.filtri.push(["eq", ...a]); return query; },
      gte: (...a: unknown[]) => { stato.filtri.push(["gte", ...a]); return query; },
      lte: (...a: unknown[]) => { stato.filtri.push(["lte", ...a]); return query; },
      is: (...a: unknown[]) => { stato.filtri.push(["is", ...a]); return query; },
      or: (cursore: string) => { stato.cursori.push(cursore); return query; },
      order: (...a: unknown[]) => { stato.ordini.push(a); return query; },
      limit: async (n: number) => { stato.limiti.push(n); return { data: stato.pagine.shift() ?? [], error: null as null }; },
      in: (_colonna: string, ids: string[]) => { chiavi = ids; return query; },
      then: (ok: (r: { data: Anagrafica[]; error: null }) => unknown) => Promise.resolve({
        data: (stato.anagrafiche[tabella] ?? []).filter(r => chiavi.includes(r.id)), error: null,
      }).then(ok),
    };
    return query;
  };
  const costi = { order: () => costi, range: async () => ({ data: stato.costi, error: null as null }) };
  return { supabase: { from, rpc: (nome: string) => { stato.rpc.push(nome); return costi; } } };
});

import { leggiRapportiniMese } from "@/hooks/useRapportiniMese";

const riga = (id: string, order: Record<string, unknown> | null = { client_name: "Rossi" }, data = "2026-02-28") => {
  const order_id = `commessa-${id}`;
  if (order) (stato.anagrafiche.orders ??= []).push({ id: order_id, ...order });
  return { id, order_id, data_lavoro: data };
};

beforeEach(() => {
  stato.pagine = []; stato.limiti = []; stato.ordini = []; stato.filtri = []; stato.select = [];
  stato.cursori = []; stato.rpc = []; stato.costi = []; stato.anagrafiche = {};
});

describe("la lettura dei rapportini del mese", () => {
  it("può leggere tutti i periodi senza perdere il vincolo aziendale", async () => {
    stato.pagine = [[riga("a")]];
    await leggiRapportiniMese("azienda-2", {}, false);
    expect(stato.filtri).toContainEqual(["eq", "company_id", "azienda-2"]);
    expect(stato.filtri).toContainEqual(["is", "annullato_at", null]);
    expect(stato.filtri.some((f) => f[0] === "gte" || f[0] === "lte")).toBe(false);
  });
  it("legge un intervallo libero che attraversa più mesi", async () => {
    await leggiRapportiniMese("c1", { da: "2026-08-10", a: "2026-11-11" }, false);
    expect(stato.filtri).toContainEqual(["gte", "data_lavoro", "2026-08-10"]);
    expect(stato.filtri).toContainEqual(["lte", "data_lavoro", "2026-11-11"]);
  });
  it("legge oltre mille righe per cursore data discendente/id crescente, mantenendo mese e azienda su ogni pagina", async () => {
    const pagina = Array.from({ length: 1000 }, (_, i) => riga(`a${String(i).padStart(4, "0")}`));
    stato.pagine = [pagina, [riga("b", undefined, "2026-02-27")]];
    const righe = await leggiRapportiniMese("c1", "2026-02", true);
    expect(righe).toHaveLength(1001);
    expect(righe[999].id).toBe("a0999"); expect(righe[1000].id).toBe("b");
    expect(stato.limiti).toEqual([1000, 1000]);
    expect(stato.ordini).toEqual([
      ["data_lavoro", { ascending: false }], ["id"],
      ["data_lavoro", { ascending: false }], ["id"],
    ]);
    expect(stato.cursori).toEqual(["data_lavoro.lt.2026-02-28,and(data_lavoro.eq.2026-02-28,id.gt.a0999)"]);
    for (const filtro of [
      ["eq", "company_id", "c1"], ["is", "annullato_at", null],
      ["gte", "data_lavoro", "2026-02-01"], ["lte", "data_lavoro", "2026-02-28"],
    ]) expect(stato.filtri.filter(f => JSON.stringify(f) === JSON.stringify(filtro))).toHaveLength(2);
  });
  it("interrompe la lettura se una pagina piena restituisce lo stesso cursore", async () => {
    const pagina = Array.from({ length: 1000 }, (_, i) => riga(`r${i}`));
    stato.pagine = [pagina, pagina.map(r => ({ ...r })), [riga("non-deve-essere-letta")]];
    await leggiRapportiniMese("c1", "2026-02", false);
    expect(stato.limiti).toEqual([1000, 1000]);
    expect(stato.cursori).toEqual(["data_lavoro.lt.2026-02-28,and(data_lavoro.eq.2026-02-28,id.gt.r999)"]);
    expect(stato.pagine).toHaveLength(1);
  });
  it("il costo non passa dalla lettura diretta: lo dà la funzione protetta, solo a chi può vederlo", async () => {
    stato.pagine = [[riga("a")]];
    await leggiRapportiniMese("c1", "2026-09", false);
    expect(stato.select.every(c => !c.includes("costo_manodopera"))).toBe(true);
    expect(stato.rpc).toEqual([]);
    stato.pagine = [[riga("a")]];
    stato.costi = [{ id: "a", costo_manodopera: 120 }];
    const [r] = await leggiRapportiniMese("c1", "2026-09", true);
    expect(stato.select.every(c => !c.includes("costo_manodopera"))).toBe(true);
    expect(stato.rpc).toEqual(["rapportini_costi"]);
    expect(r.costo_manodopera).toBe(120);
  });
  it("unisce le anagrafiche e lascia fuori le commesse nel cestino e quelle che l'utente non vede", async () => {
    stato.pagine = [[riga("ok"), riga("cestino", { deleted_at: "2026-09-01" }), riga("invisibile", null)]];
    const righe = await leggiRapportiniMese("c1", "2026-09", false);
    expect(righe.map(r => r.id)).toEqual(["ok"]);
    expect(righe[0].order).toMatchObject({ id: "commessa-ok", client_name: "Rossi" });
  });
});
