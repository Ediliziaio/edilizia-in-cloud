import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useCEriclassificato, useCEMultiAnno } from "@/hooks/controlloGestione/useCEriclassificato";
import { useStatoPatrimoniale, useSPMultiAnno } from "@/hooks/controlloGestione/useStatoPatrimoniale";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/controlloGestione/cgRpc", () => ({ cgRpc: rpc }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "demo" }));

afterEach(() => {
  cleanup();
  rpc.mockReset();
});

const anni = [2024, 2025, 2026];
function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return function Provider({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

it("condivide il consuntivo in corso e separa il periodo parziale", async () => {
  rpc.mockImplementation((_, { p_anno }) => ({ data: { meta: { anno: p_anno }, voci: [] } }));
  const { result } = renderHook(() => {
    useCEriclassificato(2026);
    useCEriclassificato(2026, 1, 5);
    return useCEMultiAnno(anni);
  }, { wrapper: wrapper() });
  await waitFor(() => expect(result.current.data.map(r => r.stato)).toEqual(["letto", "letto", "letto"]));
  expect(rpc).toHaveBeenCalledTimes(4);
});

it("rifiuta il conto di un'altra azienda e recupera solo l'anno errato", async () => {
  let wrong = true;
  rpc.mockImplementation((_, { p_anno }) => ({
    data: { meta: { company_id: wrong && p_anno === 2025 ? "altra" : "demo" }, voci: [] },
  }));
  const { result } = renderHook(() => useCEMultiAnno(anni), { wrapper: wrapper() });
  await waitFor(() => expect(result.current.data.map(r => r.stato)).toEqual(["letto", "errore", "letto"]));
  wrong = false;
  await act(async () => { await result.current.refetch(); });
  await waitFor(() => expect(result.current.data[1].stato).toBe("letto"));
  expect(rpc).toHaveBeenCalledTimes(4);
});

it("riusa lo stato patrimoniale e non mostra come zero un esercizio mancante", async () => {
  let missing = true;
  rpc.mockImplementation((_, { p_anno }) => ({
    data: missing && p_anno === 2024 ? null : { meta: { anno: p_anno }, attivo: {}, passivo: {}, quadratura: {} },
  }));
  const { result } = renderHook(() => {
    useStatoPatrimoniale(2026);
    return useSPMultiAnno(anni);
  }, { wrapper: wrapper() });
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.data.map(r => !!r.data)).toEqual([false, true, true]);
  expect(rpc).toHaveBeenCalledTimes(3);
  missing = false;
  await act(async () => { await result.current.refetch(); });
  await waitFor(() => expect(result.current.data[0].data).toBeTruthy());
  expect(rpc).toHaveBeenCalledTimes(4);
});
