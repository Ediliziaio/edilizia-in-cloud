// Il numero non si chiede a chi non può vedere i costi, e si legge come lo dà il database.
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rpc: vi.fn(), costi: true, acquisti: false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc } }));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ canViewCosts: m.costi, canManagePurchasing: m.acquisti }),
}));

import { useMerceDaFatturare } from "@/hooks/useMerceDaFatturare";

const apri = (orderId?: string) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useMerceDaFatturare(orderId), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
};

afterEach(() => { cleanup(); m.rpc.mockReset(); m.costi = true; m.acquisti = false; });

it("legge importo, bolle e righe senza valore", async () => {
  m.rpc.mockResolvedValue({ data: [{ importo: "356.00", bolle: 1, righe_senza_valore: 2 }], error: null });
  const { result } = apri("o");
  await waitFor(() => expect(result.current.data).toEqual({ importo: 356, bolle: 1, righeSenzaValore: 2, importoFuori: 0, bolleFuori: 0 }));
  expect(m.rpc).toHaveBeenCalledWith("commessa_merce_da_fatturare", { p_order_id: "o" });
});

it("senza il permesso dei costi la richiesta resta ferma", () => {
  m.costi = false;
  const { result } = apri("o");
  expect(result.current.fetchStatus).toBe("idle");
});

// Chi gestisce gli acquisti i costi li vede: è la stessa regola del database.
it("il permesso degli acquisti basta", async () => {
  m.costi = false;
  m.acquisti = true;
  m.rpc.mockResolvedValue({ data: [{ importo: 0, bolle: 0, righe_senza_valore: 0 }], error: null });
  apri("o");
  await waitFor(() => expect(m.rpc).toHaveBeenCalled());
});

// Si guarda lo stato della richiesta, non il finto: una richiesta di un'altra prova può
// ancora arrivare dopo il reset, e farebbe fallire un «non è stato chiamato».
it("senza commessa la richiesta resta ferma", () => {
  const { result } = apri();
  expect(result.current.fetchStatus).toBe("idle");
  expect(result.current.data).toBeUndefined();
});

// I due numeri sono distinti: ciò che aspetta la fattura, e ciò che la fattura ce l'ha
// ma il costo è finito su un'altra commessa (o su nessuna).
it("tiene separato il costo finito altrove", async () => {
  m.rpc.mockResolvedValue({ data: [{ importo: 89, bolle: 1, righe_senza_valore: 0, importo_fuori: 21300, bolle_fuori: 3 }], error: null });
  const { result } = apri("o1");
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect(result.current.data).toEqual({ importo: 89, bolle: 1, righeSenzaValore: 0, importoFuori: 21300, bolleFuori: 3 });
});

// Una funzione vecchia che non li manda non deve far comparire «NaN».
it("senza i campi nuovi resta a zero", async () => {
  m.rpc.mockResolvedValue({ data: [{ importo: 50, bolle: 1, righe_senza_valore: 0 }], error: null });
  const { result } = apri("o2");
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect(result.current.data?.importoFuori).toBe(0);
  expect(result.current.data?.bolleFuori).toBe(0);
});
