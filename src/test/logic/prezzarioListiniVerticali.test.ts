import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ImportazioneParziale,
  useAdottaPrezzarioListino,
  type AdottaPrezzarioInput,
  type ListinoRegionale,
} from "@/lib/prezzario/adozioneLavorazioni";
import { useListinoVoci as rst, useUpsertVoce as salva_rst } from "@/hooks/useListinoLavorazioni";
import { useListinoVoci as bgn, useUpsertVoce as salva_bgn } from "@/hooks/useBagniListino";
import { useListinoVoci as tet, useUpsertVoce as salva_tet } from "@/hooks/useTettiListino";
import { useListinoVoci as clm, useUpsertVoce as salva_clm } from "@/hooks/useClimatizzazioneListino";
import { useListinoVoci as ele, useUpsertVoce as salva_ele } from "@/hooks/useElettricoListino";
import { useListinoVoci as idr, useUpsertVoce as salva_idr } from "@/hooks/useTermoidraulicoListino";
import { useListinoVoci as pav, useUpsertVoce as salva_pav } from "@/hooks/usePavimentiListino";
import { useListinoVoci as pis, useUpsertVoce as salva_pis } from "@/hooks/usePiscineListino";
const stato = vi.hoisted(() => ({
  tabelle: {} as Record<string, Record<string, unknown>[]>,
  scritture: [] as {
    table: string;
    rows: Record<string, unknown>[];
    options: unknown;
  }[],
  invalidazioni: vi.fn(),
  fallisciLotto: 0,
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({
  useEffectiveCompanyId: () => "azienda",
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (o: unknown) => o,
  useMutation: (o: unknown) => o,
  useQueryClient: () => ({ invalidateQueries: stato.invalidazioni }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      let rows = stato.tabelle[table] ?? [];
      let from = 0;
      let to = 999;
      let write: Record<string, unknown>[] | null = null;
      let options: unknown;
      let updating=false;
      const risposta = () => {
        if (!write)
          return {
            data: rows.slice(from, to + 1),
            error: null as Error | null,
          };
        stato.scritture.push({ table, rows: write, options });
        if (
          table.endsWith("_listino_voci") &&
          stato.fallisciLotto ===
            stato.scritture.filter((s) => s.table.endsWith("_listino_voci"))
              .length
        )
          return { data: null, error: new Error("Connessione persa") };
        if(updating){
          const ids=new Set(rows.map(r=>r.id));
          const aggiornate=rows.map(r=>({...r,...write![0]}));
          stato.tabelle[table]=(stato.tabelle[table]??[]).map(r=>ids.has(r.id)?{...r,...write![0]}:r);
          return {data:aggiornate,error:null as Error|null};
        }
        const salvate = write.filter((r) => !rows.some((e) => e.id === r.id));
        stato.tabelle[table] = [...rows, ...salvate];
        return { data: salvate, error: null as Error | null };
      };
      const q = {
        select: () => q,
        order: () => q,
        eq: (key: string, value: unknown) => {
          rows = rows.filter((r) => r[key] === value);
          return q;
        },
        range: (a: number, b: number) => {
          from = a;
          to = b;
          return q;
        },
        upsert: (
          value: Record<string, unknown>[] | Record<string, unknown>,
          o: unknown,
        ) => {
          write = Array.isArray(value) ? value : [value];
          options = o;
          return q;
        },
        update: (value:Record<string,unknown>)=>{write=[value];updating=true;return q;},
        single: async ()=>{const result=risposta();return {...result,data:result.data?.[0]??null};},
        maybeSingle: async () => ({
          data: rows[0] ?? null,
          error: null as Error | null,
        }),
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve(risposta()).then(resolve),
      };
      return q;
    },
  },
}));
function input(n = 1): AdottaPrezzarioInput {
  return {
    fonteId: "fonte",
    ricaricoPct: 20,
    capitoli: [
      {
        id: "cap",
        fonte_id: "fonte",
        codice: "A",
        titolo: "Demolizioni",
        parent_id: null,
        livello: 0,
        ordine: 0,
      },
    ],
    voci: Array.from({ length: n }, (_, i) => ({
      id: `v${i}`,
      fonte_id: "fonte",
      capitolo_id: "cap",
      codice: `A.${i}`,
      descrizione: "Demolizione",
      unita_misura: "m²",
      prezzo: 100,
      incidenza_manodopera_pct: 0.25,
      incidenza_sicurezza_pct: null as number | null,
      note: null as string | null,
      ordine: i,
    })),
  };
}
function mutazione(prefix: ListinoRegionale) {
  // useMutation è sostituito sopra con la configurazione pura, senza runtime React.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useAdottaPrezzarioListino(prefix) as unknown as {
    mutationFn: (
      input: AdottaPrezzarioInput,
    ) => Promise<{ inserite: number; giaPresenti: number }>;
    onSettled: () => void;
  };
}
beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  stato.tabelle = {
    prezzario_fonte: [
      { id: "fonte", nome: "Regione 2026", regione: "Molise", anno: 2026 },
    ],
  };
  stato.scritture = [];
  stato.fallisciLotto = 0;
  stato.invalidazioni.mockClear();
});
afterEach(() => vi.unstubAllGlobals());
describe("Prezziari: adozione negli otto listini", () => {
  it.each<ListinoRegionale>([
    "rst",
    "bgn",
    "tet",
    "clm",
    "ele",
    "idr",
    "pav",
    "pis",
  ])(
    "%s: conserva categoria e unità, senza scrivere nel listino di un altro modulo",
    async (prefix) => {
      const m = mutazione(prefix);
      const r = await m.mutationFn(input());
      expect(r).toMatchObject({ inserite: 1, giaPresenti: 0 });
      const categoria = stato.tabelle[`${prefix}_listino_capitoli`][0];
      expect(categoria.nome).toBe("Molise 2026 · A · Demolizioni");
      expect(stato.tabelle[`${prefix}_listino_voci`][0]).toMatchObject({
        capitolo_id: categoria.id,
        unita_misura: "m²",
        codice: "A.0",
        costo_materiali: 0,
        costo_manodopera: 0,
        prezzo_unitario: 120,
      });
      expect(stato.scritture.map((s) => s.table)).toEqual([
        `${prefix}_listino_capitoli`,
        `${prefix}_listino_voci`,
      ]);
      m.onSettled();
      expect(stato.invalidazioni).toHaveBeenCalledWith({
        queryKey: [`${prefix}-listino-voci`, "azienda"],
      });
    },
  );
  it.each([
    ['rst',salva_rst],['bgn',salva_bgn],['tet',salva_tet],['clm',salva_clm],
    ['ele',salva_ele],['idr',salva_idr],['pav',salva_pav],['pis',salva_pis],
  ] as const)("%s: salvare la descrizione preserva il prezzo con costi mancanti; completare i costi ricalcola",async(prefix,useSalva)=>{
    await mutazione(prefix).mutationFn(input());
    const voce=stato.tabelle[`${prefix}_listino_voci`][0];
    const salva=useSalva() as unknown as {mutationFn:(payload:Record<string,unknown>)=>Promise<Record<string,unknown>>};
    const modificata=await salva.mutationFn({...voce,descrizione:'Descrizione aggiornata'});
    expect(modificata).toMatchObject({prezzo_unitario:120,costo_materiali:0,costo_manodopera:0,descrizione:'Descrizione aggiornata'});
    const completa=await salva.mutationFn({...modificata,costo_materiali:50,costo_manodopera:25});
    expect(completa.prezzo_unitario).toBe(90);
    expect(stato.tabelle[`${prefix}_listino_voci`]).toHaveLength(1);
  });
  it("un capitolo aziendale esplicito prevale sulla categoria della fonte", async () => {
    await mutazione("rst").mutationFn({
      ...input(),
      capitoloId: "capitolo-azienda",
    });
    expect(stato.tabelle.rst_listino_voci[0].capitolo_id).toBe(
      "capitolo-azienda",
    );
    expect(stato.scritture).toHaveLength(1);
  });
  it("non importa voci senza unità, neanche chiamando direttamente la mutazione", async () => {
    const i = input();
    i.voci[0].unita_misura = null;
    await expect(mutazione("rst").mutationFn(i)).rejects.toThrow(
      "Unità di misura da indicare",
    );
    expect(stato.scritture).toHaveLength(0);
  });
  it("non equipara un vecchio codice senza identità di fonte e lascia invariato il prezzo aziendale", async () => {
    stato.tabelle.rst_listino_voci = [
      {
        id: "casuale",
        company_id: "azienda",
        fonte: "Regione 2026",
        codice: "A.0",
        prezzo_unitario: 180,
      },
    ];
    const r = await mutazione("rst").mutationFn(input());
    expect(r).toMatchObject({ inserite: 1, giaPresenti: 0 });
    expect(stato.tabelle.rst_listino_voci).toHaveLength(2);
    expect(stato.tabelle.rst_listino_voci[0].prezzo_unitario).toBe(180);
  });
  it("distingue edizioni con lo stesso nome e codice senza duplicare la stessa voce", async () => {
    const prima=input();
    const mut=mutazione("rst");
    await mut.mutationFn(prima);
    stato.tabelle.prezzario_fonte.push({id:'fonte-2027',nome:'Regione 2026',regione:'Molise',anno:2027});
    const seconda: AdottaPrezzarioInput={...input(),fonteId:'fonte-2027',voci:[{...input().voci[0],id:'v2027',fonte_id:'fonte-2027',prezzo:120,incidenza_manodopera_pct:null}]};
    expect(await mut.mutationFn(seconda)).toMatchObject({inserite:1,giaPresenti:0});
    expect(await mut.mutationFn(seconda)).toMatchObject({inserite:0,giaPresenti:1});
    const rows=stato.tabelle.rst_listino_voci;
    expect(rows).toHaveLength(2);
    expect(rows[0].prezzo_unitario).toBe(120);expect(rows[1].prezzo_unitario).toBe(144);
    expect(rows[1]).toMatchObject({costo_materiali:0,costo_manodopera:0});
    expect(rows[1].note).toContain('Fonte ID: fonte-2027');
    expect(rows[1].note).toContain('Edizione: 2027');
    expect(rows[1].note).toContain('Costo aziendale da completare');
  });
  it("se un lotto fallisce sa quali voci sono entrate e il nuovo tentativo non le duplica", async () => {
    const m = mutazione("rst");
    stato.fallisciLotto = 2;
    let errore: unknown;
    try {
      await m.mutationFn(input(101));
    } catch (e) {
      errore = e;
    }
    expect(errore).toBeInstanceOf(ImportazioneParziale);
    expect(errore).toMatchObject({
      inserite: 100,
      completate: Array.from({ length: 100 }, (_, i) => `v${i}`),
    });
    stato.fallisciLotto = 0;
    expect(await m.mutationFn(input(101))).toMatchObject({
      inserite: 1,
      giaPresenti: 100,
    });
    expect(stato.tabelle.rst_listino_voci).toHaveLength(101);
  });
});
describe("Listino aziendale: tutte le voci importate restano consultabili", () => {
  const hooks = { rst, bgn, tet, clm, ele, idr, pav, pis };
  it.each(Object.entries(hooks))(
    "%s legge più di mille voci senza troncamento",
    async (prefix, hook) => {
      stato.tabelle[`${prefix}_listino_voci`] = Array.from(
        { length: 1050 },
        (_, i) => ({ id: `v${i}`, company_id: "azienda", capitolo_id: "cap" }),
      );
      const q = hook("cap") as unknown as { queryFn: () => Promise<unknown[]> };
      expect(await q.queryFn()).toHaveLength(1050);
    },
  );
});
