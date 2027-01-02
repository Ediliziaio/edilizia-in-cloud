import { statoLetturaConto } from "@/lib/orders/statoLetturaConto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useFattureByOrdine } from "@/hooks/billing/useFatturaOrdineLink";

const stato = vi.hoisted(() => ({
  importate: [] as Record<string,unknown>[],
  saldi: null as Record<string,unknown>[] | null,
  diretti: [] as Record<string, unknown>[],
  legami: [] as Record<string, unknown>[],
  collegati: [] as Record<string, unknown>[],
  erroreCollegati: null as Error | null,
  quote: null as Array<{ fattura_id: string; stato: string; importo: number | null }> | null,
  erroreQuote: null as Error | null,
  proiezioni: null as Array<{ fattura_id: string; credito_quota: number; incassato_quota: number }> | null,
  erroreProiezioni: null as Error | null,
  erroreCollisione: null as Error | null,
  ambito: undefined as "native" | "completo" | undefined,
  chiamate: [] as Array<{ nome: string; args: unknown }>,
  filtri: [] as Array<{ tabella: string; campo: string; valore: unknown }>,
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda-demo" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: (nome: string, args: unknown) => ({setHeader(header:string,azienda:string) {
    expect(header).toBe("x-azienda-scheda");
    expect(azienda).toBe("azienda-demo");
    stato.chiamate.push({ nome, args });
    if (nome !== "fattura_documenti_commessa_protetti") return Promise.resolve({ data: null, error: new Error("RPC inattesa") });
    const errore = stato.erroreCollisione ?? stato.erroreQuote ?? stato.erroreCollegati ?? stato.erroreProiezioni;
    if (errore) return Promise.resolve({ data: null, error: errore });
    const native = [...new Map([...stato.diretti, ...stato.collegati].map(d => [d.id, d])).values()].map((d): Record<string, unknown> => ({
      ...d, stornato: (stato.saldi?.find(x => x.id === d.id)?.stornato ?? 0),
    }));
    if (stato.saldi && native.some(d => d.stato === "emessa" && !stato.saldi!.some(x => x.id === d.id))) {
      return Promise.resolve({ data: null, error: new Error("Saldi delle fatture non disponibili") });
    }
    const attribuzioni = stato.quote ?? native.map(d => {
      const legame = stato.legami.find(l => l.fattura_id === d.id);
      const importo = legame?.importo_associato;
      return { fattura_id: d.id, stato: importo == null ? "intera" : "quota", importo: importo ?? null };
    });
    const incassi = stato.proiezioni ?? native.map(d => ({ fattura_id:d.id, credito_quota:Number(d.totale_da_pagare ?? 0), incassato_quota:Number(d.importo_pagato ?? 0) }));
    return Promise.resolve({ data: { ambito: stato.ambito, attribuzioni, native, importate: stato.importate, incassi }, error: null });
  }}),
  from(tabella: string) {
    let perId = false;
    let origine: unknown;
    const query = {
      select: () => query,
      eq: (campo: string, valore: unknown) => { stato.filtri.push({ tabella, campo, valore }); if (campo === "origine") origine = valore; return query; },
      is: () => query,
      in: () => { perId = true; return query; },
      then(resolve: (result: { data: Record<string, unknown>[]; error: Error | null }) => unknown) {
        return Promise.resolve({ data: tabella==="documenti_fiscali_elenco_operativo"?(origine === "nativa" ? stato.saldi ?? [...new Map([...stato.diretti, ...stato.collegati].map(d => [d.id, {id:d.id,stornato:0}])).values()] : stato.importate):tabella === "fattura_ordine" ? stato.legami : perId ? stato.collegati : stato.diretti,
          error: perId ? stato.erroreCollegati : null }).then(resolve);
      },
    };
    return query;
  },
} }));
beforeEach(() => { stato.importate=[]; stato.saldi=null; stato.diretti = []; stato.legami = []; stato.collegati = []; stato.erroreCollegati = null; stato.quote = null; stato.erroreQuote = null; stato.proiezioni = null; stato.erroreProiezioni = null; stato.erroreCollisione = null; stato.ambito = undefined; stato.chiamate = []; stato.filtri = []; });
afterEach(cleanup);
const apri = (client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => {
  return renderHook(() => useFattureByOrdine("commessa-demo"), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
};
describe("Documenti della commessa indipendenti dal piano rate", () => {
  it("trova una bozza collegata direttamente anche senza alcuna rata associata", async () => {
    stato.diretti = [{ id: "bozza", stato: "bozza", tipo: "fattura", totale_documento: 122 }];
    const { result } = apri();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([expect.objectContaining({ id: "bozza", stato: "bozza" })]);
  });
  it("trova i collegamenti multipli senza duplicare il documento e mantiene la quota", async () => {
    const fattura = { id: "bozza", stato: "bozza", tipo: "fattura", totale_documento: 122 };
    stato.diretti = [fattura]; stato.collegati = [fattura]; stato.legami = [{ fattura_id: "bozza", importo_associato: 61 }];
    const { result } = apri();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([expect.objectContaining({ id: "bozza", importo_associato: 61 })]);
    expect(stato.chiamate).toContainEqual({ nome: "fattura_documenti_commessa_protetti", args: { p_company: "azienda-demo", p_order: "commessa-demo" } });
  });
  it("non trasforma un errore di lettura dei documenti collegati in un elenco vuoto", async () => {
    stato.legami = [{ fattura_id: "bozza" }]; stato.erroreCollegati = new Error("lettura non disponibile");
    const { result } = apri();
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toBe("lettura non disponibile");
    expect(result.current.data).toBeUndefined();
  });
});

it('segnala la fattura storica ambigua senza attribuirle l’intero importo', async () => {
 const f={id:'ambigua',tipo:'fattura',stato:'emessa',totale_documento:100};
 stato.diretti=[f]; stato.collegati=[f]; stato.legami=[{fattura_id:'ambigua',importo_associato:null}];
 stato.quote=[{fattura_id:'ambigua',stato:'da_verificare',importo:null}];
 const {result}=apri(); await waitFor(()=>expect(result.current.isSuccess).toBe(true));
 expect(result.current.data).toEqual([expect.objectContaining({id:'ambigua',quota_da_verificare:true})]);
});

it('non tratta un riferimento PA esplicito come fatturato della commessa', async () => {
 stato.collegati=[{id:'pa',tipo:'fattura_pa',stato:'emessa',totale_documento:100}];
 stato.legami=[{fattura_id:'pa',importo_associato:null}];
 stato.quote=[{fattura_id:'pa',stato:'riferimento',importo:null}];
 const {result}=apri(); await waitFor(()=>expect(result.current.isSuccess).toBe(true));
 expect(result.current.data).toEqual([]);
});

it('non espone fatture quando una possibile collisione non è risolta', async () => {
 stato.erroreCollisione=new Error('Documenti potenzialmente sovrapposti nella commessa: riepilogo da verificare');
 const {result}=apri(); await waitFor(()=>expect(result.current.isError).toBe(true));
 expect(result.current.data).toBeUndefined();
});

it('non mostra valori se non è disponibile il controllo server delle quote', async () => {
 stato.erroreQuote=new Error('Servizio quote non disponibile');
 const {result}=apri(); await waitFor(()=>expect(result.current.isError).toBe(true));
 expect(result.current.data).toBeUndefined();
});

it('non tratta come zero una fattura omessa dalla RLS e non rivela il suo identificativo', async () => {
 stato.quote=[{fattura_id:'fattura-riservata',stato:'intera',importo:null}];
 stato.diretti=[]; stato.collegati=[];
 const {result}=apri(); await waitFor(()=>expect(result.current.isError).toBe(true));
 expect(result.current.data).toBeUndefined();
 expect(result.current.error?.message).toBe('Documenti o ripartizioni non disponibili');
 expect(result.current.error?.message).not.toContain('fattura-riservata');
});

it('usa la proiezione canonica e non ricalcola i centesimi indipendentemente', async () => {
 const f={id:'f',numero:'FT',tipo:'fattura',stato:'emessa',totale_documento:3,totale_da_pagare:3,importo_pagato:1};
 stato.diretti=[f]; stato.collegati=[f]; stato.legami=[{fattura_id:'f',importo_associato:1}];
 stato.quote=[{fattura_id:'f',stato:'quota',importo:1}];
 stato.proiezioni=[{fattura_id:'f',credito_quota:1,incassato_quota:0.34}];
 const {result}=apri(); await waitFor(()=>expect(result.current.isSuccess).toBe(true));
 expect(result.current.data?.[0]).toMatchObject({credito_quota:1,incassato_quota:0.34});
});

it('non espone totali se manca la proiezione di una fattura emessa', async () => {
 stato.diretti=[{id:'f',tipo:'fattura',stato:'emessa',totale_documento:3,totale_da_pagare:3}];
 stato.proiezioni=[];
 const {result}=apri(); await waitFor(()=>expect(result.current.isError).toBe(true));
 expect(result.current.error?.message).toBe('Incassi delle fatture non disponibili');
});

it('non considera zero uno storno non visibile nella proiezione dei saldi', async () => {
 stato.diretti=[{id:'f',tipo:'fattura',stato:'emessa',totale_documento:100}];
 stato.saldi=[];
 const {result}=apri(); await waitFor(()=>expect(result.current.isError).toBe(true));
 expect(result.current.error?.message).toBe('Saldi delle fatture non disponibili');
});

it.each([
 { commessa: 'A', creditoAtteso: 0 },
 { commessa: 'B', creditoAtteso: 50 },
])('sospende la commessa $commessa finché non è certa la ripartizione dello storno', async ({ creditoAtteso }) => {
 // Fattura 100, quote A/B 50 ciascuna; nota di credito 50 soltanto su A.
 // La proiezione esatta sarebbe A=0 e B=50, mai 25 per entrambe.
 const f={id:'f',tipo:'fattura',stato:'emessa',totale_documento:100,totale_da_pagare:100};
 stato.diretti=[f]; stato.quote=[{fattura_id:'f',stato:'quota',importo:50}];
 stato.saldi=[{id:'f',stornato:50}];
 stato.proiezioni=[{fattura_id:'f',credito_quota:creditoAtteso,incassato_quota:0}];
 const {result}=apri(); await waitFor(()=>expect(result.current.isSuccess).toBe(true));
 expect(result.current.data?.[0]).toMatchObject({quota_da_verificare:true,stornato:50});
 expect(result.current.data?.[0].credito_quota).toBeUndefined();
});

it("include le importate collegate e i loro incassi senza confonderle coi PDF nativi",async()=>{
 stato.importate=[{id:"imp",origine:"importata",numero:"EST-1",importo_pagato:400,totale_da_pagare:1220}];const {result}=apri();await waitFor(()=>expect(result.current.isSuccess).toBe(true));expect(result.current.data).toEqual([expect.objectContaining({id:"imp",origine:"importata",importo_pagato:400})]);expect(stato.chiamate).toContainEqual({nome:"fattura_documenti_commessa_protetti",args:{p_company:"azienda-demo",p_order:"commessa-demo"}});
});

it('mantiene entrambe le fonti quando la RPC ha confermato documenti distinti', async()=>{
 const f={id:'nativo',numero:'FT-1',data_emissione:'2026-11-17',tipo:'fattura',stato:'pagata',cliente_snapshot:{},imponibile_totale:100,iva_totale:22,totale_documento:122,totale_da_pagare:122,importo_pagato:122};
 stato.diretti=[f];stato.importate=[{...f,id:'importato',origine:'importata'}];
 const {result}=apri();await waitFor(()=>expect(result.current.isSuccess).toBe(true));
 expect(result.current.data).toHaveLength(2);
 expect(result.current.data?.map(x=>x.id)).toEqual(['nativo','importato']);
});


it("mantiene l’incasso canonico dello scarto SDI sulla sola fattura nativa con UUID condiviso", async () => {
 const f = { id: 'f', numero: 'FT-1', tipo: 'fattura', totale_documento: 100, totale_da_pagare: 100 };
 stato.diretti = [{ ...f, stato: 'pagata', sdi_stato: 'NS', importo_pagato: 100 }];
 stato.importate = [{ ...f, stato: 'emessa', importo_pagato: 7 }];
 stato.quote = [{ fattura_id: 'f', stato: 'quota', importo: 60 }];
 stato.proiezioni = [{ fattura_id: 'f', credito_quota: 60, incassato_quota: 20 }];
 const { result } = apri();
 await waitFor(() => expect(result.current.isSuccess).toBe(true));
 expect(result.current.data).toEqual([
  expect.objectContaining({ origine: 'nativa', sdi_stato: 'NS', incassato_quota: 20 }),
  expect.objectContaining({ origine: 'importata', importo_pagato: 7 }),
 ]);
 expect(result.current.data?.[1].incassato_quota).toBeUndefined();
});

it("preserva la lista nativa quando l’utente può vedere la commessa ma non ha gli incassi del registro", async () => {
 stato.ambito = "native";
 stato.diretti = [{ id: 'f', numero: 'FT-1', tipo: 'fattura', stato: 'emessa', totale_documento: 100, totale_da_pagare: 100 }];
 stato.proiezioni = [];
 const { result } = apri();
 await waitFor(() => expect(result.current.isSuccess).toBe(true));
 expect(result.current.ambito).toBe("native");
 expect(result.current.data).toEqual([expect.objectContaining({ id: "f", origine: "nativa" })]);
 expect(result.current.data?.[0].incassato_quota).toBeUndefined();
});

it('il riepilogo incompleto in cache non fa risultare non incassate le fatture pagate', async()=>{
 const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:120000}}});
 client.setQueryData(['ordine-fatture','commessa-demo','azienda-demo'],[{id:'f',stato:'pagata',totale_documento:122}]);
 stato.diretti=[{id:'f',stato:'pagata',tipo:'fattura',totale_documento:122,totale_da_pagare:122,importo_pagato:122}];
 const {result}=apri(client);await waitFor(()=>expect(result.current.isSuccess).toBe(true));
 expect(result.current.data?.[0].importo_pagato).toBe(122);
 expect(stato.chiamate).toContainEqual({nome:'fattura_documenti_commessa_protetti',args:{p_company:'azienda-demo',p_order:'commessa-demo'}});
});

it('riesamina una commessa già aperta quando i documenti cambiano e nasconde i totali affidabili in caso di collisione', async () => {
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 stato.diretti = [{ id: 'iniziale', tipo: 'fattura', stato: 'emessa', totale_documento: 100, totale_da_pagare: 100, importo_pagato: 0 }];
 const { result } = apri(client);
 await waitFor(() => expect(result.current.isSuccess).toBe(true));
 stato.erroreCollisione = new Error('Documenti potenzialmente sovrapposti nella commessa: riepilogo da verificare');
 await client.invalidateQueries({ queryKey: ['ordine-fatture'] });
 await waitFor(() => expect(result.current.isError).toBe(true));
 expect(result.current.isSuccess).toBe(false);
 expect(result.current.error?.message).toContain('sovrapposti');
});

it("il controllo periodico delle fatture non sospende il conto già letto", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.useFakeTimers();
  const { unmount } = apri(client);
  const leggi = () => statoLetturaConto(client, "commessa-demo", "azienda-demo");
  const stati = new Set<string>();
  const stop = client.getQueryCache().subscribe(() => stati.add(leggi()));
  try {
    expect(leggi()).toBe("attesa");
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(leggi()).toBe("pronto");
    stati.clear();
    const prima = stato.chiamate.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(45_000); });
    expect(stato.chiamate.length - prima).toBe(3);
    expect([...stati]).toEqual(["pronto"]);
    await client.invalidateQueries({ queryKey: ["ordine-fatture"] });
    expect(stati.has("attesa")).toBe(true);
    expect(leggi()).toBe("pronto");
  } finally {
    stop();
    unmount();
    client.clear();
    vi.useRealTimers();
  }
});
