import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { avanzamentoMedioFasi } from "@/lib/controlloGestione/avanzamentoFasi";

const state = vi.hoisted(() => ({
  company: "demo" as string | null,
  rpc: null as unknown,
  tables: {} as Record<string, Record<string, unknown>[]>,
  peso: "uguale",
  ore: {} as Record<string, number>,
  ranges: [] as { table: string; from: number }[],
  lettureOre: [] as unknown[],
  lettureCosti: [] as { nome: string; ids: string[]; colonne: string; azienda: string }[],
}));
vi.mock("@tanstack/react-query", () => ({ useQuery: (o: unknown) => o }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => state.company }));
vi.mock("@/hooks/controlloGestione/cgRpc", () => ({ cgRpc: async () => ({ data: state.rpc, error: null as unknown }) }));
vi.mock("@/integrations/supabase/client", () => {
  const builder = (table: string) => {
    let ids: string[] = [];
    let col = "";
    const b = {
      select: () => b, order: () => b, eq: () => b, abortSignal: () => b,
      in: (c: string, v: string[]) => { col = c; ids = v; return b; },
      maybeSingle: async () => ({ data: { peso_media: state.peso }, error: null as unknown }),
      range: async (from: number, to: number) => {
        state.ranges.push({ table, from });
        const rows = (state.tables[table] ?? []).filter((r) => ids.includes(r[col] as string));
        return { data: rows.slice(from, to + 1), error: null as unknown };
      },
    };
    return b;
  };
  return { supabase: { from: builder, rpc: (nome: string, args: { p_ids: string[] }) => {
    if (nome === "ore_commesse") {
      state.lettureOre.push(args);
      const risposta = Promise.resolve({ data: state.ore, error: null as unknown });
      return Object.assign(risposta, { abortSignal: () => risposta });
    }
    const { p_ids } = args;
    const lettura = { nome, ids: p_ids, colonne: "", azienda: "" };
    state.lettureCosti.push(lettura);
    const q = {
      filter: (_colonna: string, _operatore: string, azienda: string) => { lettura.azienda = azienda; return q; },
      select: (colonne: string) => { lettura.colonne = colonne; return q; },
      abortSignal: () => q,
      then: (resolve: (result: unknown) => unknown) => Promise.resolve({
        data: (state.tables.economia_commesse ?? []).filter(r => p_ids.includes(r.id as string)), error: null,
      }).then(resolve),
    };
    return q;
  } } };
});
import { useMarginalitaCommesse } from "@/hooks/controlloGestione/useMarginalitaCommesse";

type Opts = { queryFn: (ctx: { signal: AbortSignal }) => Promise<{ righe: { id: string; pct_avanzamento: number; costo_manodopera: number; ore_manodopera: number; margine_atteso: number | null }[]; kpi: { n_in_perdita: number } }> };
const leggi = () => {
  const { result, unmount } = renderHook(() => useMarginalitaCommesse(2026));
  const options = result.current as unknown as Opts;
  unmount();
  return options.queryFn({ signal: new AbortController().signal });
};
const riga = (over: Record<string, unknown> = {}) => ({
  id: "job", order_code: "C1", description: "Bagno", cliente: null as unknown, status: null as unknown, work_state: "open", creation_year: 2026,
  pct_avanzamento: 40, work_start: null as unknown, work_end: null as unknown, preventivo: 1000, consuntivo: 450, costo_acquisti: 0, costo_errori: 0,
  variazioni: 0, costo_manodopera: 0, ore_manodopera: 0, margine: 550, margine_perc: 55, costo_atteso: null as unknown, margine_atteso: null as unknown,
  margine_atteso_perc: null as unknown, semaforo: "grigio", dati_economici_completi: true, ...over,
});

beforeEach(() => {
  state.company = "demo";
  state.peso = "uguale";
  state.ranges = [];
  state.lettureCosti = [];
  state.lettureOre = [];
  state.ore = { job: 1200 };
  state.rpc = { meta: { company_id: "demo", anno: 2026, status_filter: null, generato_il: "" }, kpi: { n_commesse: 1 }, righe: [riga()] };
  state.tables = {
    economia_commesse: [{ id: "job", costo_manodopera: 300 }],
    order_work_phases: [
      { id: "f1", order_id: "job", status: "completata", percentuale: 0 },
      { id: "f2", order_id: "job", status: "in_corso", percentuale: 50 },
    ],
  };
});

describe("marginalità commesse del Controllo di gestione", () => {
  it("usa l'avanzamento delle fasi come la scheda commessa (alla pari)", async () => {
    const r = await leggi();
    // fasi 100% e 50% → 75%; costi 450 ÷ 0,75 = 600 → margine a fine lavori 400
    expect(r.righe[0].pct_avanzamento).toBe(0.75);
    expect(r.righe[0].margine_atteso).toBe(400);
  });

  it("con un peso diverso da «alla pari» tiene il numero del database", async () => {
    state.peso = "durata";
    const r = await leggi();
    expect(r.righe[0].pct_avanzamento).toBe(0.4);
  });

  it.each([250, 0, null])("riusa il costo restituito dalla vista senza altre letture (%s)", async costo => {
    state.rpc = { ...(state.rpc as object), righe: [riga({ costo_manodopera: costo })] };
    const r = await leggi();
    expect(state.lettureCosti).toHaveLength(0);
    expect(r.righe[0].costo_manodopera).toBe(costo ?? 0);
    expect(r.righe[0].ore_manodopera).toBe(1200);
  });

  it("legge il costo di manodopera per gli ID richiesti e prende le ore già sommate", async () => {
    // La versione precedente della RPC non restituiva il campo manodopera.
    state.rpc = { ...(state.rpc as object), righe: [riga({ costo_manodopera: undefined })] };
    const r = await leggi();
    expect(state.lettureCosti).toEqual([{ nome: "economia_commesse", ids: ["job"], colonne: "id,costo_manodopera", azienda: "demo" }]);
    expect(r.righe[0].costo_manodopera).toBe(300);
    expect(r.righe[0].ore_manodopera).toBe(1200);
  });

  it("chiede le ore una volta per tutte le commesse, non a gruppi di 50", async () => {
    const ids = Array.from({ length: 120 }, (_, i) => `c${i}`);
    state.rpc = { ...(state.rpc as object), righe: ids.map((id) => riga({ id })) };
    state.ore = { c0: 8, c119: 2.5 };
    const r = await leggi();
    expect(state.lettureOre).toEqual([{ p_company_id: "demo", p_commesse: ids }]);
    expect(state.ranges.some((x) => x.table === "order_employees")).toBe(false);
    expect([r.righe[0].ore_manodopera, r.righe[1].ore_manodopera, r.righe[119].ore_manodopera]).toEqual([8, 0, 2.5]);
  });

  it("rifiuta i dati arrivati per un'altra azienda invece di salvarli sotto quella scelta", async () => {
    state.rpc = { ...(state.rpc as object), meta: { company_id: "altra" } };
    await expect(leggi()).rejects.toThrow(/altra azienda/);
    expect(state.lettureCosti).toHaveLength(0);
  });
});

describe("avanzamentoMedioFasi", () => {
  it("una fase completata vale 100 anche senza percentuale; valori fuori scala tagliati", () => {
    const m = avanzamentoMedioFasi([
      { order_id: "a", status: "completata", percentuale: null },
      { order_id: "a", status: "in_corso", percentuale: "-20" },
      { order_id: "b", status: "da_iniziare", percentuale: 150 },
    ]);
    expect(m.get("a")).toBe(50);
    expect(m.get("b")).toBe(100);
  });
});
