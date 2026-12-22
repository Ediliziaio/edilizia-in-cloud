// Un errore di rete non deve far sparire le commesse generali dall'app: restano le ultime scelte lette.
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const leggi = vi.hoisted(() => vi.fn());
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "a1" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: leggi }) }) }) } }));
import { useImpostazioniCommesseGenerali } from "@/hooks/useCommesseGenerali";

const apri = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useImpostazioniCommesseGenerali(), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
  }).result;
};
beforeEach(() => leggi.mockReset());
afterEach(() => { cleanup(); onlineManager.setOnline(true); });

it("una rilettura fallita tiene le scelte di prima", async () => {
  leggi.mockResolvedValueOnce({ data: { modelli_attivi: ["appalto"], commessa_cliente_attiva: false }, error: null }).mockResolvedValue({ data: null, error: { message: "rete" } });
  const r = apri();
  await waitFor(() => expect(r.current.modelli).toEqual(["appalto"]));
  await act(async () => { await r.current.refetch(); });
  expect(leggi).toHaveBeenCalledTimes(2);
  expect(r.current).toMatchObject({ modelli: ["appalto"], commessaCliente: false, disponibile: true });
});

it("se non si è mai letto niente, lo dice; al nuovo tentativo tornano le scelte", async () => {
  leggi.mockResolvedValueOnce({ data: null, error: { message: "rete" } }).mockResolvedValue({ data: { modelli_attivi: ["sviluppo"] }, error: null });
  const r = apri();
  await waitFor(() => expect(r.current.disponibile).toBe(false));
  expect(r.current.commessaCliente).toBe(true);
  await act(async () => { await r.current.refetch(); });
  await waitFor(() => expect(r.current).toMatchObject({ modelli: ["sviluppo"], disponibile: true }));
});

it("senza rete e senza niente di letto non finge che sia tutto spento", async () => {
  onlineManager.setOnline(false);
  const r = apri();
  await waitFor(() => expect(r.current.isLoading).toBe(false));
  expect(leggi).not.toHaveBeenCalled();
  expect(r.current.disponibile).toBe(false);
});
