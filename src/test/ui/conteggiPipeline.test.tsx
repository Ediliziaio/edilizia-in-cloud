import type { PropsWithChildren } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { useConteggiPipeline } from "@/hooks/useConteggiPipeline";
import type { OrderWithDetails } from "@/lib/orderUtils";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { refreshWorkQueries } from "@/lib/orders/refreshWorkQueries";
import { refreshPurchasingQueries } from "@/lib/orders/financialRefresh";

const db = vi.hoisted(() => ({ filtra: vi.fn(), ordini: vi.fn(), leggi: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => {
  const leggi = (tabella: string) => {
    const query = {
      select: () => query,
      eq: (...args: unknown[]) => { db.filtra(tabella, ...args); return query; },
      in: (...args: unknown[]) => { db.ordini(tabella, ...args); return query; },
      order: () => query,
      range: () => ({ abortSignal: () => db.leggi(tabella) }),
    };
    return query;
  };
  return { supabase: { from: leggi, rpc: (funzione: string, dati: { p_company: string }) => { db.filtra(funzione, dati.p_company); return leggi(funzione); } } };
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("conta fasi e task d’ufficio per commessa e aggiorna entrambi dopo le modifiche", async () => {
  const ordini = [{ id: "bagno" }, { id: "appartamento" }] as OrderWithDetails[];
  const fasi = [
    { order_id: "appartamento", status: "completata", percentuale: 0 },
    { order_id: "appartamento", status: "in_corso", percentuale: 100 },
    { order_id: "appartamento", status: "in_corso", percentuale: 50 },
  ];
  const task = [
    { order_id: "appartamento", status: "completata" },
    { order_id: "appartamento", status: "in_attesa" },
  ];
  db.leggi.mockImplementation(async tabella => ({ data: tabella === "tasks" ? task : fasi, error: null }));
  const client = new QueryClient();
  const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useConteggiPipeline("azienda", ordini, true), { wrapper });
  expect(result.current).toBe(ordini);
  await waitFor(() => expect(result.current[1]).toMatchObject({
    fasiPipeline: { total: 3, done: 2 },
    taskUfficioPipeline: { total: 2, done: 1 },
  }));
  expect(result.current[0]).toMatchObject({
    fasiPipeline: { total: 0, done: 0 },
    taskUfficioPipeline: { total: 0, done: 0 },
  });
  expect(db.filtra).toHaveBeenCalledWith("order_work_phases", "company_id", "azienda");
  expect(db.filtra).toHaveBeenCalledWith("tasks", "company_id", "azienda");
  expect(db.filtra).toHaveBeenCalledWith("tasks", "activity_scope", "ufficio");
  expect(db.ordini).toHaveBeenCalledWith("tasks", "order_id", ["appartamento", "bagno"]);

  fasi[2].status = "completata";
  task[1].status = "completata";
  act(() => {
    refreshWorkQueries(client, "appartamento", "azienda", { leggero: true });
    invalidateOfficeWorkspace(client, "appartamento");
  });
  await waitFor(() => expect(result.current[1]).toMatchObject({
    fasiPipeline: { total: 3, done: 3 },
    taskUfficioPipeline: { total: 2, done: 2 },
  }));
  client.clear();
});

it("i materiali hanno lo stato che dicono gli ordini, e si rileggono dopo un ordine o una bolla", async () => {
  const ordini = [{ id: "bagno" }, { id: "tetto" }] as OrderWithDetails[];
  let merce: { id: string; order_id: string; status: string; quantity: number }[] | null = [{ id: "m1", order_id: "tetto", status: "da_ordinare", quantity: 2 }];
  db.leggi.mockImplementation(async tabella => tabella !== "magazzino_righe" ? { data: [], error: null } : { data: merce, error: merce ? null : new Error("rotta") });
  const client = new QueryClient();
  const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useConteggiPipeline("azienda", ordini, true), { wrapper });
  await waitFor(() => expect(result.current[1].order_items).toEqual([{ id: "m1", status: "da_ordinare", quantity: 2 }]));
  expect(result.current[0].order_items).toEqual([]);
  expect(db.filtra).toHaveBeenCalledWith("magazzino_righe", "azienda");
  merce = [{ id: "m1", order_id: "tetto", status: "in_cantiere", quantity: 2 }];
  act(() => refreshPurchasingQueries(client, false));
  await waitFor(() => expect(result.current[1].order_items?.[0].status).toBe("in_cantiere"));
  client.clear();

  // Una lettura fallita non è «nessun articolo».
  merce = null;
  const rotta = renderHook(() => useConteggiPipeline("azienda", ordini, true), { wrapper: ({ children }: PropsWithChildren) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider> });
  await waitFor(() => expect(rotta.result.current[1].order_items).toBeNull());
});

it("sincronizza Ufficio, viste personali, progetti e registro anche se lo spostamento non invia order_id", async () => {
  const client = new QueryClient();
  const keys = [["commessa-fasi-ufficio","a","riepilogo"],["commessa-fasi-ufficio","b"],["tasks","dashboard","personal"],["tasks","dashboard","projects"],["registro-giornata","oggi"]];
  for (const key of keys) client.setQueryData(key, []);
  await invalidateOfficeWorkspace(client, "a");
  expect(keys.map(key => client.getQueryState(key)?.isInvalidated)).toEqual([true,false,true,true,true]);
  await invalidateOfficeWorkspace(client);
  expect(keys.every(key => client.getQueryState(key)?.isInvalidated)).toBe(true);
  client.clear();
});
