import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCostoPersona, useSalvaCostoPersona } from "@/hooks/useOperai";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), company: "c", p: { canViewPersone: true, canViewCosts: true, canEditPersone: true, solaLettura: false, isLoading: false } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc, from: mocks.from } }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => mocks.company }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => mocks.p }));
const stored = { ha_scheda_costo: true, costo_orario: 25.74, costo_orario_scritto: 25.74, stipendio_lordo: 2000, ore_mese: 160, contributi_percento: 0 };
const clients: QueryClient[] = [];
const mount = (read = false) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }); clients.push(qc);
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return { qc, ...renderHook(() => read ? useCostoPersona("h") : useSalvaCostoPersona("h"), { wrapper }) };
};
const saveMount = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }); clients.push(qc);
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return { qc, ...renderHook(() => useSalvaCostoPersona("h"), { wrapper }) };
};
beforeEach(() => {
  vi.clearAllMocks(); mocks.company = "c"; Object.assign(mocks.p, { actionPolicy: undefined, actionPermissionsRevision: undefined, canViewPersone: true, canViewCosts: true, canEditPersone: true, solaLettura: false, isLoading: false });
  mocks.from.mockImplementation(() => {
    const q = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn().mockResolvedValue({ data: { id: "h" }, error: null }) };
    q.select.mockReturnValue(q); q.eq.mockReturnValue(q); return q;
  });
  mocks.rpc.mockImplementation((name: string) => Promise.resolve({ data: name === "personale_costo" ? stored : null, error: null }));
});
afterEach(() => { cleanup(); clients.splice(0).forEach(q => q.clear()); });
describe("Tariffa HR: permessi, conferma e cache delle commesse", () => {
  it.each(["can_view_employees.1", "can_view_employees.2", "can_view_employees.3", "can_view_costs.3"])(
    "chiude lettura, rilettura manuale e salvataggio dopo la revoca %s", async (azione) => {
      Object.assign(mocks.p, { actionPermissionsRevision: 4 });
      const { result, rerender } = mount(true);
      await waitFor(() => expect(result.current.data).toEqual(stored));
      Object.assign(mocks.p, {
        actionPermissionsRevision: 5,
        actionPolicy: { version: 1, actions: { [azione]: { decision: "deny", scope: "company" } } },
      });
      mocks.from.mockClear();
      mocks.rpc.mockClear();
      rerender();
      expect(result.current.data).toBeUndefined();
      const query = result.current;
      if (!("refetch" in query)) throw new Error("Lettura non disponibile");
      await act(async () => { expect((await query.refetch()).isError).toBe(true); });
      const save = saveMount();
      await act(async () => {
        await expect(save.result.current.mutateAsync({ costo_orario: "26" })).rejects.toThrow("Non puoi modificare");
      });
      expect(mocks.from).not.toHaveBeenCalled();
      expect(mocks.rpc).not.toHaveBeenCalled();
    },
  );

  it("salvataggio parziale seguito da verifica: non tocca lordo/ore", async () => {
    const { result, qc } = saveMount();
    await act(() => result.current.mutateAsync({ costo_orario: "25,74" }));
    expect(mocks.rpc).toHaveBeenNthCalledWith(1, "personale_salva_costo", { p_profilo_id: "h", p_dati: { costo_orario: "25,74" } });
    expect(mocks.rpc).toHaveBeenNthCalledWith(2, "personale_costo", { p_profilo_id: "h" });
    expect(qc.getQueryData(["personale", "costo", "h", "c"])).toEqual(stored);
  });
  it("INPS vuoto: si salva vuoto e vale quello del tipo, senza errore di conferma", async () => {
    const vuoto = { ...stored, contributi_percento: null as number | null, tipo: "apprendista", inps_del_tipo: 11.61 };
    mocks.rpc.mockImplementation((name: string) => Promise.resolve({ data: name === "personale_costo" ? vuoto : null, error: null }));
    const { result } = saveMount();
    await act(() => result.current.mutateAsync({ contributi_percento: "" }));
    expect(mocks.rpc).toHaveBeenNthCalledWith(1, "personale_salva_costo", { p_profilo_id: "h", p_dati: { contributi_percento: "" } });
  });
  it("invalidazione delle tariffe e revisione rapportini solo dell'azienda interessata", async () => {
    const { result, qc } = saveMount();
    const own = [["employees_active", "c"], ["order-labor-economics", "o", "c", true], ["campo-labor-review", "c", "o", "r", true]];
    const other = [["employees_active", "other"], ["order-labor-economics", "o", "other", true]];
    [...own, ...other].forEach(k => qc.setQueryData(k, []));
    await act(() => result.current.mutateAsync({ costo_orario: "25,74" }));
    own.forEach(k => expect(qc.getQueryState(k)?.isInvalidated).toBe(true)); other.forEach(k => expect(qc.getQueryState(k)?.isInvalidated).toBe(false));
  });
  it("cambio azienda durante la risposta mantiene la destinazione originaria", async () => {
    let release!: (v: unknown) => void;
    mocks.rpc.mockImplementation((name: string) => name === "personale_salva_costo" ? new Promise(r => { release = r; }) : Promise.resolve({ data: stored, error: null }));
    const { result, qc, rerender } = saveMount(); let pending!: Promise<unknown>;
    act(() => { pending = result.current.mutateAsync({ costo_orario: "25,74" }); });
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledOnce()); mocks.company = "other"; rerender();
    await act(async () => { release({ data: null, error: null }); await pending; });
    expect(qc.getQueryData(["personale", "costo", "h", "c"])).toEqual(stored);
    expect(qc.getQueryData(["personale", "costo", "h", "other"])).toBeUndefined();
  });
  it.each(["solaLettura", "isLoading"] as const)("non salva con %s", async key => {
    mocks.p[key] = true; const { result } = saveMount();
    await act(async () => { await expect(result.current.mutateAsync({ costo_orario: "25,74" })).rejects.toThrow(); }); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("input invalidi non arrivano al database", async () => {
    const { result } = saveMount(); await act(async () => { await expect(result.current.mutateAsync({ ore_mese: "7,5" })).rejects.toThrow(); }); expect(mocks.from).not.toHaveBeenCalled();
  });
  it.each([null, { ...stored, ha_scheda_costo: false }, { ...stored, costo_orario_scritto: 50 }])("conferma non valida %j non aggiorna cache come successo", async response => {
    mocks.rpc.mockImplementation((name: string) => Promise.resolve({ data: name === "personale_costo" ? response : null, error: null }));
    const { result, qc } = saveMount(); await act(async () => { await expect(result.current.mutateAsync({ costo_orario: "25,74" })).rejects.toThrow(); });
    expect(qc.getQueryData(["personale", "costo", "h", "c"])).toBeUndefined();
  });
  it("non legge costo HR senza permesso neppure con un ID conosciuto", () => {
    mocks.p.canViewPersone = false; mocks.p.canEditPersone = false; mount(true); expect(mocks.from).not.toHaveBeenCalled(); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("revocando Costi, il dato già in cache non viene restituito", async () => {
    const { result, rerender, qc } = mount(true);
    await waitFor(() => expect(result.current.data).toEqual(stored));
    mocks.p.canViewCosts = false;
    rerender();
    expect(qc.getQueryData(["personale", "costo", "h", "c"])).toEqual(stored);
    expect(result.current.data).toBeUndefined();
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
  it.each(["canViewPersone", "canViewCosts", "canEditPersone"] as const)("rifiuta il salvataggio senza %s prima della RPC", async permission => {
    mocks.p[permission] = false;
    const { result } = saveMount();
    await act(async () => { await expect(result.current.mutateAsync({ costo_orario: "25,74" })).rejects.toThrow(); });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("Tariffa HR: netto mensile", () => {
  const risposta = () => mocks.rpc.mockImplementation((name: string) => Promise.resolve({ data: name === "personale_costo" ? { ...stored, stipendio_netto: 1600 } : null, error: null }));
  it("salva il netto e lo conferma rileggendolo", async () => {
    risposta();
    const { result } = saveMount();
    await act(() => result.current.mutateAsync({ netto_mese: "1.600" }));
    expect(mocks.rpc).toHaveBeenNthCalledWith(1, "personale_salva_costo", { p_profilo_id: "h", p_dati: { netto_mese: "1600" } });
  });
  it("se il netto riletto è diverso non conferma", async () => {
    risposta();
    const { result } = saveMount();
    await expect(result.current.mutateAsync({ netto_mese: "1700" })).rejects.toThrow("non corrisponde");
  });
});
