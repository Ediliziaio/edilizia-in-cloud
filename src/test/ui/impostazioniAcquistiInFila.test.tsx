// Due modifiche di fila sulle impostazioni degli acquisti: la seconda non annulla la prima, e se la prima fallisce
// la seconda non la riscrive di nascosto.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
const letti = { validazione_obbligatoria: false, giorni_consegna_predefiniti: 7, promemoria_attivo: true, conferma_giorni_promemoria: 3, conferma_tolleranza_mm: 5 };
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "a1" } }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: letti, error: null as null }) }) }) }) },
}));

import { useImpostazioniAcquisti } from "@/hooks/useImpostazioniAcquisti";

const apri = async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => useImpostazioniAcquisti(), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  return result;
};
const dueDiFila = async () => {
  const r = await apri();
  act(() => { r.current.salva.mutate({ giorni_consegna_predefiniti: 10 }); r.current.salva.mutate({ promemoria_attivo: false }); });
  await waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(r.current.impostazioni.promemoria_attivo).toBe(false));
  return r;
};
beforeEach(() => rpc.mockReset());

it("la seconda modifica tiene la prima", async () => {
  rpc.mockResolvedValue({ error: null });
  const r = await dueDiFila();
  expect(rpc.mock.calls[1][1]).toMatchObject({ p_giorni_consegna: 10, p_promemoria: false });
  expect(r.current.impostazioni.giorni_consegna_predefiniti).toBe(10);
});

it("se la prima fallisce, la seconda non la scrive lo stesso", async () => {
  rpc.mockResolvedValueOnce({ error: { message: "no" } }).mockResolvedValue({ error: null });
  const r = await dueDiFila();
  expect(rpc.mock.calls[1][1]).toMatchObject({ p_giorni_consegna: 7, p_promemoria: false });
  expect(r.current.impostazioni.giorni_consegna_predefiniti).toBe(7);
});
