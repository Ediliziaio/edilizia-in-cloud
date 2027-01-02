import { consumoAcquisto, consumiInProva } from "@/lib/orders/consumoAcquisto";
import { DEMO_COMPANY_2_ID } from "@/lib/constants/demoCompany";
import { describe, expect, it } from "vitest";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { confrontoSal } from "@/lib/orders/consuntivoCommessa";
import { controlloFase, costiRegistrati, maturatoMenoCosti } from "@/lib/orders/baseMargine";
import { isFinancialQuery, isPurchasingQuery } from "@/lib/orders/financialRefresh";
import { isCommessaCampoQueryKey, refreshCommessaCampoQueries } from "@/lib/orders/refreshCommessaCampoQueries";
import { statoLetturaConto } from "@/lib/orders/statoLetturaConto";
import { refreshFinancialQueriesSerially } from "@/lib/finance/financialRefreshLane";

const keys = [["order-economics-canonical","o"], ["commessa-impegni-acquisti","c","o"],
  ["order-supplier-payments","quadro","o","c"], ["merce-da-fatturare","o"], ["affidabilita-conto","c","o"],
  ["oes-employees","o"], ["oes-errors","o"], ["company-costs","commessa-diretti","o","c"]];

describe("Lettura economica di una commessa", () => {
  it.each(keys.map(key => ({ key })))("aggiorna $key dalle tre origini", ({ key }) => {
    expect(isCommessaCampoQueryKey(key,"o","c")).toBe(true);
    expect(isCommessaCampoQueryKey(key,"altra","c")).toBe(false);
    if (key.includes("c")) expect(isCommessaCampoQueryKey(key,"o","altra")).toBe(false);
    expect(isPurchasingQuery(key)).toBe(true);
    expect(isFinancialQuery(key)).toBe(true);
  });

  it.each(["campo","finanza"])("non mostra mai 2.000 durante la rilettura da %s", async origine => {
    const client = new QueryClient();
    const prima = [50000,0,60000,8000,1,10000,0,5000];
    const dopo = [58000,8000,60000,0,0,10000,0,5000];
    const letti = new Set<number>();
    const stop = keys.map((queryKey,i) => new QueryObserver(client, {
      queryKey, initialData: prima[i], queryFn: async () => dopo[i], staleTime: Infinity,
    }).subscribe(() => {}));
    const leggi = () => {
      if (statoLetturaConto(client,"o","c") !== "pronto") return;
      const [costi, impegno, sal] = keys.map(k => client.getQueryData<number>(k)!);
      letti.add(confrontoSal(sal,costi,impegno)!.margine);
    };
    leggi();
    const off = client.getQueryCache().subscribe(leggi);
    if (origine === "campo") await refreshCommessaCampoQueries(client,"o","c");
    else await refreshFinancialQueriesSerially(client, q => isFinancialQuery(q.queryKey), () => true);
    expect(statoLetturaConto(client,"o","c")).toBe("pronto");
    expect(keys.map(k => client.getQueryData(k))).toEqual(dopo);
    expect([...letti]).toEqual([10000]);
    off();
    stop.forEach(f => f());
    client.clear();
  });

  it("riconcilia al centesimo e separa l'ordine aperto", () => {
    expect(costiRegistrati(9224,8000,{registrato:0,impegno:8000})).toBe(1224);
    expect(costiRegistrati(9224,8000,{registrato:0,impegno:7999.99})).toBeNull();
    expect(costiRegistrati(9224,8000)).toBeNull();
    expect(maturatoMenoCosti({contratto:12600,costi:1224,avanzamentoPct:30})).toBe(2556);
    expect(confrontoSal(null,1224,0)).toBeNull();
  });
  it("rispetta la soglia e il budget mancante", () => {
    expect(controlloFase(1000,600,40,false,20)).toMatchObject({avviso:true,residuo:400});
    expect(controlloFase(1000,600,40,false,30)?.avviso).toBe(false);
    expect(controlloFase(1000,1020,100,false,30)).toMatchObject({avviso:true,residuo:0});
    expect(controlloFase(1000,800,40,true,20)).toBeNull();
    expect(controlloFase(0,800,40,false,20)).toBeNull();
  });
});

describe("Consumi distinti dalle giacenze e dai costi registrati", () => {
  const base = { quantita: 100, ordinato: 8000, consegnati: 60, usati: 60, rientrati: 0, registrato: 0, fatturati: 0 };
  it.each([
    [0,0,0,0,0,8000],
    [60,0,0,4800,4800,3200],
    [60,40,3200,4800,1600,3200],
    [60,60,4900,4900,0,3200],
  ])("usati %i, fatturati %i per %i", (usati,fatturati,registrato,consumato,provvisorio,residuo) => {
    expect(consumoAcquisto({...base,usati,fatturati,registrato})).toEqual({consumato,provvisorio,residuo});
  });
  it.each([{rientrati:1},{usati:70},{fatturati:10},{registrato:10},{quantita:0},{ordinato:NaN}])("richiede verifica per %j", patch => {
    expect(consumoAcquisto({...base,...patch})).toBeNull();
  });
});

it("limita la simulazione alle demo e al pilota e ne consente il ripristino", () => {
  expect(consumiInProva(DEMO_COMPANY_2_ID)).toBe(true);
  expect(consumiInProva(DEMO_COMPANY_2_ID,"off")).toBe(false);
  expect(consumiInProva("c")).toBe(false);
  expect(consumiInProva("c","c")).toBe(true);
  expect(consumiInProva("altra","c")).toBe(false);
});

it("lo stato di invio allo SDI non blocca il conto neanche se il servizio è in errore", async () => {
  const client = new QueryClient();
  const leggi = () => statoLetturaConto(client, "o", "c");
  const observer = new QueryObserver(client, {
    queryKey: ["ordine-fatture", "o", "c", "trasmissione", ["f"], false],
    retry: false, queryFn: async () => { throw new Error("SDI"); },
  });
  const stop = observer.subscribe(() => {});
  try {
    expect(leggi()).toBe("pronto");
    const esito = await observer.refetch();
    expect(esito.isError).toBe(true);
    expect(leggi()).toBe("pronto");
  } finally {
    stop();
    client.clear();
  }
});

it("con 10.000 letture in cache segue anche le nuove fonti senza ripercorrere l'intera cache", async () => {
  const { osservaConto } = await import("@/lib/orders/statoLetturaConto");
  const { vi } = await import("vitest");
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  for (let i = 0; i < 10_000; i++) client.setQueryData(["order-items", String(i)], i);
  const conto = osservaConto(client, "o", "c");
  const stop = conto.subscribe(() => {});
  const tutte = vi.spyOn(client.getQueryCache(), "getAll");
  const queryKey = ["order-items", "o"];
  const observer = new QueryObserver(client, { queryKey, initialData: 1, staleTime: Infinity });
  const off = observer.subscribe(() => {});
  const fonte = client.getQueryCache().get(observer.getCurrentQuery().queryHash)!;
  fonte.invalidate();
  for (let i = 0; i < 100; i++) expect(conto.stato()).toBe("attesa");
  client.setQueryData(queryKey, 2);
  expect(conto.stato()).toBe("pronto");
  fonte.invalidate();
  off();
  expect(conto.stato()).toBe("pronto");
  client.getQueryCache().remove(fonte);
  expect(tutte).not.toHaveBeenCalled();
  tutte.mockRestore();
  stop();
  client.clear();
});
