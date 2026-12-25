import { createElement, type ReactNode } from "react";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ rpc: vi.fn(), calls: [] as Array<{ table: string; op: string; values?: unknown; filters: Array<[string, unknown]>; range?: number[] }>, headers: [] as unknown[], orphanRows: [] as unknown[], coverage: [] as unknown[], current: [] as unknown[], coverageError: null as Error | null, lineError: null as Error | null, headerError: null as Error | null, diaryError: null as Error | null, pages: null as unknown[][] | null }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "company" } }) }));
vi.mock("@/utils/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: state.rpc, from: (table: string) => {
  const call: typeof state.calls[number] = { table, op: "select", filters: [] }; state.calls.push(call);
  const result = () => {
    if (table === "order_work_phases" || table === "materiali_fasi_validazione") return { data: [], error: null };
    if (table === "order_items") return { data: state.current, error: null };
    if (table === "purchase_orders") return call.op === "insert" ? { data: { id: "po" }, error: state.headerError } : { data: state.headers, error: null };
    if (table === "purchase_order_items" && call.filters.some(f => f[0] === "purchase_order_id")) return { data: state.orphanRows, error: null };
    if (table === "order_events") return { data: null, error: state.diaryError };
    return call.op === "insert" ? { data: null, error: state.lineError } : { data: state.pages ? state.pages[(call.range?.[0] ?? 0) / 500] ?? [] : state.coverage, error: state.coverageError };
  };
  const q = {
    select: () => q, insert: (values: unknown) => { call.op = "insert"; call.values = values; return q; },
    eq: (key: string, value: unknown) => { call.filters.push([key, value]); return q; },
    neq: (key: string, value: unknown) => { call.filters.push([`neq:${key}`, value]); return q; },
    in: (key: string, value: unknown) => { call.filters.push([key, value]); return q; },
    is: () => q, not: () => q,
    order: () => q, range: (a: number, b: number) => { call.range = [a, b]; return q; },
    single: () => Promise.resolve(result()), then: (resolve: (v: unknown) => unknown) => Promise.resolve(result()).then(resolve),
  };
  return q;
} } }));
import { createMaterialPurchaseOrder } from "@/lib/orders/createMaterialPurchaseOrder";
import { useAzioniMateriali, useMaterialiPerFase } from "@/hooks/useMaterialiPerFase";
import { waitFor } from "@testing-library/react";
import { loadMaterialCoverage, loadOrderMaterialCoverage } from "@/hooks/useMaterialProcurement";
const item = { id: "a", name: "Pavimento", quantity: 10, purchase_price: 20, vat_rate: 0, supplier_id: "s", status: "da_ordinare" };
const row = { id: "r", order_item_id: "a", quantity: 4, quantity_received: 2, purchase_orders: { id: "old", oda_number: "ODA-1", status: "confermato" } };
const input = () => ({ companyId: "company", orderId: "order", supplierId: "s", items: [item] });
beforeEach(() => { state.rpc.mockReset().mockImplementation(async () => ({ data: { poId: "po" }, error: state.lineError ?? state.headerError })); Object.assign(state, { calls: [], headers: [], orphanRows: [], coverage: [], current: [item], coverageError: null, lineError: null, headerError: null, diaryError: null, pages: null }); });
const inserts = () => state.calls.filter(c => c.op === "insert");

describe("OdA commessa: preflight reale e mutazioni simulate", () => {
  it("blocca anche una vecchia proposta da ricetta priva del flag tecnico esplicito", async () => {
    state.current = [{ ...item, origini: [{ tipo: "computo", fonte: "libreria_standard" }] }];
    await expect(createMaterialPurchaseOrder(input())).rejects.toThrow(/dati tecnici/);
    expect(state.rpc).not.toHaveBeenCalled(); expect(inserts()).toHaveLength(0);
  });
  it("rilegge il controllo tecnico dal database e blocca una selezione vecchia prima di qualsiasi scrittura", async () => {
    state.current = [{ ...item, origini: [{ tipo: "computo", verifica_acquisto: { stato: "da_verificare", motivi: ["Resa da verificare"], campi_mancanti: ["resa"] } }] }];
    await expect(createMaterialPurchaseOrder(input())).rejects.toThrow(/dati tecnici/);
    expect(state.rpc).not.toHaveBeenCalled(); expect(inserts()).toHaveLength(0);
  });
  it("accetta la verifica tecnica esplicitamente confermata", async () => {
    state.current = [{ ...item, origini: [{ tipo: "computo", dati_documentali: { dati_mancanti: ["Resa da confermare prima della revisione"] }, verifica_acquisto: { stato: "confermata", motivi: ["Resa verificata"], campi_mancanti: [] } }] }];
    await expect(createMaterialPurchaseOrder(input())).resolves.toMatchObject({ poId: "po" });
  });
  it("blocca i dati documentali incompleti anche se il vecchio salvataggio non ha il flag di verifica", async () => {
    state.current = [{ ...item, origini: [{ tipo: "computo", dati_documentali: { dati_mancanti: ["Scheda del rasante e resa non disponibili"] } }] }];
    await expect(createMaterialPurchaseOrder(input())).rejects.toThrow(/dati tecnici/);
    expect(state.rpc).not.toHaveBeenCalled(); expect(inserts()).toHaveLength(0);
  });
  it("la conferma di una provenienza non conferma automaticamente un'altra provenienza incompleta", async () => {
    state.current = [{ ...item, origini: [{ tipo: "computo", verifica_acquisto: { stato: "confermata", motivi: [], campi_mancanti: [] } },
      { tipo: "computo", dati_documentali: { dati_mancanti: ["Abaco mancante per la seconda fornitura"] } }] }];
    await expect(createMaterialPurchaseOrder(input())).rejects.toThrow(/dati tecnici/);
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("crea una bozza collegata con IVA zero e non cambia lo stato dell’articolo", async () => {
    await expect(createMaterialPurchaseOrder(input())).resolves.toEqual({ poId: "po", n: 1 });
    expect(state.rpc).toHaveBeenCalledWith("crea_oda_materiali_atomica", expect.objectContaining({ p_company_id: "company", p_order_id: "order", p_righe: [expect.objectContaining({ quantity: 10, vat_rate: 0, order_item_id: "a" })] }));
    expect(inserts().some(c => c.table === "purchase_orders" || c.table === "purchase_order_items")).toBe(false);
    expect(state.calls.some(c => c.op !== "select" && c.table === "order_items")).toBe(false);
  });
  it("se il controllo copertura fallisce non crea nemmeno la testata", async () => {
    state.coverageError = new Error("rete"); await expect(createMaterialPurchaseOrder(input())).rejects.toThrow("rete"); expect(inserts()).toHaveLength(0);
  });
  it("non crea testate vuote se tutto è già in bozza", async () => {
    state.coverage = [{ ...row, quantity: 10 }]; await expect(createMaterialPurchaseOrder(input())).rejects.toThrow("cambiati"); expect(inserts()).toHaveLength(0);
  });
  it("prepara solo il residuo già mostrato all’utente", async () => {
    state.coverage = [row]; await createMaterialPurchaseOrder({ ...input(), items: [{ ...item, quantity: 6 }] });
    expect(state.rpc).toHaveBeenCalledWith("crea_oda_materiali_atomica", expect.objectContaining({ p_righe: [expect.objectContaining({ quantity: 6 })] }));
  });
  it.each(["supplier", "price", "stock", "missing"])("blocca dati modificati da un altro terminale: %s", async what => {
    state.current = what === "missing" ? [] : [{ ...item, ...(what === "supplier" ? { supplier_id: "other" } : what === "price" ? { purchase_price: 999 } : { stock_item_id: "stock" }) }];
    await expect(createMaterialPurchaseOrder(input())).rejects.toThrow("cambiati"); expect(inserts()).toHaveLength(0);
  });
  it("senza selezione non fa scritture", async () => { await expect(createMaterialPurchaseOrder({ ...input(), items: [] })).rejects.toThrow("Nessun articolo"); expect(inserts()).toHaveLength(0); });
  it("un errore della transazione non ripiega su insert separati e non cancella ordini", async () => {
    state.lineError = new Error("rete");
    await expect(createMaterialPurchaseOrder(input())).rejects.toThrow("verifica gli ordini");
    expect(inserts()).toHaveLength(0);
    expect(state.calls.every(c => c.op !== "delete")).toBe(true);
  });
  it("riconosce ordini preesistenti senza righe collegate e non duplica acquisti", async () => {
    state.headers = [{ id: "legacy", oda_number: "ODA-LEGACY", supplier_id: "s" }];
    state.orphanRows = [{ id: "line", purchase_order_id: "legacy", order_item_id: null }];
    await expect(createMaterialPurchaseOrder(input())).rejects.toThrow("ODA-LEGACY");
    expect(inserts()).toHaveLength(0);
  });
  it("riconosce anche una bozza rimasta vuota", async () => {
    state.headers = [{ id: "legacy", oda_number: "ODA-LEGACY", supplier_id: "s" }];
    await expect(createMaterialPurchaseOrder(input())).rejects.toThrow("senza righe");
    expect(inserts()).toHaveLength(0);
  });
  it("ordini interamente collegati non bloccano il residuo", async () => {
    state.headers = [{ id: "legacy", oda_number: "ODA-LEGACY", supplier_id: "s" }];
    state.orphanRows = [{ id: "line", purchase_order_id: "legacy", order_item_id: "a" }];
    await expect(createMaterialPurchaseOrder(input())).resolves.toMatchObject({ poId: "po" });
  });
  it("errore testata non avvia insert righe", async () => {
    state.headerError = new Error("RLS"); await expect(createMaterialPurchaseOrder(input())).rejects.toThrow("RLS"); expect(inserts()).toHaveLength(0);
  });
  it("errore diario non fa credere che l’OdA sia fallito", async () => {
    state.diaryError = new Error("diario"); await expect(createMaterialPurchaseOrder(input())).resolves.toMatchObject({ poId: "po" });
  });
  it("due click simultanei nella stessa app non creano due ordini", async () => {
    const results = await Promise.allSettled([createMaterialPurchaseOrder(input()), createMaterialPurchaseOrder(input())]);
    expect(results.map(r => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(state.rpc).toHaveBeenCalledTimes(1);
  });
  it("tutte le letture sono circoscritte ad azienda e commessa", async () => {
    await createMaterialPurchaseOrder(input());
    expect(state.calls.find(c => c.table === "order_items")?.filters).toEqual(expect.arrayContaining([["order_id", "order"], ["orders.company_id", "company"]]));
    expect(state.calls.find(c => c.table === "purchase_order_items" && c.op === "select")?.filters).toEqual(expect.arrayContaining([["company_id", "company"], ["purchase_orders.company_id", "company"], ["neq:purchase_orders.status", "annullato"]]));
  });
  it("legge anche coperture oltre una pagina", async () => {
    state.pages = [Array.from({ length: 500 }, (_, i) => ({ ...row, id: String(i) })), [row]];
    expect(await loadMaterialCoverage("company", ["a"])).toHaveLength(501);
    expect(state.calls.map(c => c.range)).toEqual([[0, 499], [500, 999]]);
  });
  it("la copertura per commessa resta dentro azienda e commessa, a pagine, e non nasconde gli errori", async () => {
    state.pages = [Array.from({ length: 500 }, (_, i) => ({ ...row, id: String(i) })), [row]];
    expect(await loadOrderMaterialCoverage("company", "order")).toHaveLength(501);
    expect(state.calls.map(c => c.range)).toEqual([[0, 499], [500, 999]]);
    expect(state.calls[0].filters).toEqual(expect.arrayContaining([["company_id", "company"], ["purchase_orders.company_id", "company"], ["order_items.order_id", "order"], ["neq:purchase_orders.status", "annullato"]]));
    state.coverageError = new Error("lettura"); await expect(loadOrderMaterialCoverage("company", "order")).rejects.toThrow("lettura");
    await expect(loadOrderMaterialCoverage("company", "")).rejects.toThrow("mancante");
  });
  it("non nasconde un errore di lettura", async () => {
    state.coverageError = new Error("lettura"); await expect(loadMaterialCoverage("company", ["a"])).rejects.toThrow("lettura");
  });
});


it("se la RPC non è distribuita interrompe senza tornare al salvataggio non atomico", async () => {
  state.rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202", message: "Function missing" } });
  await expect(createMaterialPurchaseOrder(input())).rejects.toThrow("non è ancora attivo sul server");
  expect(inserts()).toHaveLength(0);
});


it("dai Materiali della commessa l'ordine salva il residuo e rifiuta una copertura cambiata", async () => {
  state.coverage = [row];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
  const { result, unmount } = renderHook(() => ({
    piano: useMaterialiPerFase("order"),
    ordini: useAzioniMateriali("order").creaOrdini,
  }), { wrapper });
  try {
    await waitFor(() => expect(result.current.piano.fasi[0]?.materiali[0]?.ordinabile).toBe(true));
    const materiale = result.current.piano.fasi[0].materiali[0];

    state.coverage = [{ ...row, quantity: 5 }];
    await act(async () => {
      await expect(result.current.ordini.mutateAsync({ materiali: [materiale] })).rejects.toThrow(/cambiati/);
    });
    expect(state.rpc).not.toHaveBeenCalled();

    state.coverage = [row];
    await act(async () => {
      await expect(result.current.ordini.mutateAsync({ materiali: [materiale] })).resolves.toEqual(["po"]);
    });
    expect(state.rpc).toHaveBeenCalledTimes(1);
    expect(state.rpc).toHaveBeenCalledWith("crea_oda_materiali_atomica", expect.objectContaining({
      p_righe: [expect.objectContaining({ quantity: 6, order_item_id: "a" })],
    }));
  } finally {
    unmount();
    client.clear();
  }
});
