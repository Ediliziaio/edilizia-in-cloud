import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useRendicontoCassa } from "@/hooks/controlloGestione/useRendicontoCassa";

const mock = vi.hoisted(() => ({ ledger: vi.fn(), banca: vi.fn(), azienda: "demo" }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => mock.azienda }));
vi.mock("@/hooks/useForecastLedger", () => ({ loadForecastDataset: mock.ledger }));
vi.mock("@/hooks/useSupplierPayments", () => ({ allPaymentRows: async () => [] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mock.banca } }));

afterEach(() => {
  cleanup();
  mock.azienda = "demo";
  vi.resetAllMocks();
});

function prova() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const wrapper = ({ children }: { children: ReactNode }) =>
    <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => useRendicontoCassa(new Date().getFullYear()), { wrapper });
}

it("mostra i registrati prima del previsionale e separa le aziende", async () => {
  mock.banca.mockResolvedValue({ data: { movimenti: [] } });
  let completa!: (d: unknown) => void;
  mock.ledger.mockReturnValueOnce(new Promise(resolve => { completa = resolve; }))
    .mockReturnValueOnce(new Promise(() => {}));
  const { result, rerender } = prova();
  await waitFor(() => expect(result.current.anteprima).toBeDefined());
  expect(result.current.data).toBeUndefined();
  completa({ opening: { cents: 100, source: "banca" }, loans: [], movements: [], issues: [] });
  await waitFor(() => expect(result.current.data?.saldoOggiCents).toBe(100));
  expect(result.current.anteprima).toBeUndefined();
  mock.azienda = "demo2";
  rerender();
  expect(result.current.data).toBeUndefined();
  expect(mock.ledger).toHaveBeenCalledTimes(2);
});

it("non anticipa i totali quando manca la banca", async () => {
  mock.banca.mockResolvedValue({ error: new Error("offline") });
  let completa!: (d: unknown) => void;
  mock.ledger.mockReturnValue(new Promise(resolve => { completa = resolve; }));
  const { result } = prova();
  await waitFor(() => expect(mock.banca).toHaveBeenCalledOnce());
  expect(result.current.anteprima).toBeUndefined();
  completa({ opening: { cents: null, source: "nessuna" }, movements: [], issues: [] });
  await waitFor(() => expect(result.current.data?.fontiNonLette).toContain("Movimenti di banca"));
});
