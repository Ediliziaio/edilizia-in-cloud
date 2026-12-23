import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "a" }));
import { useCentralinoCalls } from "@/hooks/useCentralinoCalls";

/** Una chiamata ogni `ogniMinuti`, dalla più recente, a pagine di cento come nel database. */
const pagine = (ogniMinuti: number) => rpc.mockImplementation((_nome: string, { p_offset }: { p_offset: number }) =>
  Promise.resolve({ error: null, data: Array.from({ length: 100 }, (_, i) => ({ kind: "human", name: "", row: {
    id: `c${p_offset + i}`, direction: "inbound", status: "missed", from_number: "+393331234567",
    started_at: new Date(Date.now() - (p_offset + i) * ogniMinuti * 60_000).toISOString(),
  } })) }));
const leggi = (limite: number) => renderHook(() => useCentralinoCalls({ outcome: "all", days: 3 }, limite), {
  wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>,
}).result;
beforeEach(() => { rpc.mockReset(); });

it("legge tutte le pagine dei tre giorni e poi si ferma", async () => {
  pagine(10); // 432 chiamate in tre giorni
  const result = leggi(1000);
  await waitFor(() => expect(result.current.data).toHaveLength(500));
  expect(rpc).toHaveBeenCalledTimes(5);
});
it("con poche chiamate basta una pagina, con troppe si ferma al tetto", async () => {
  pagine(60);
  let result = leggi(1000);
  await waitFor(() => expect(result.current.data).toHaveLength(100));
  rpc.mockClear(); pagine(1);
  result = leggi(300);
  await waitFor(() => expect(result.current.data).toHaveLength(300));
});
