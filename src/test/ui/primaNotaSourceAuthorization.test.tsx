import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PropsWithChildren } from "react";
import { useDocumentiAperti } from "@/components/prima-nota/QuoteMovimento";
const state = vi.hoisted(() => ({ scoped: false, rpc: vi.fn() }));
vi.mock("@/hooks/useLedgerAuthorization", () => ({ useLedgerAuthorization: () => ({ scoped: state.scoped }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: state.rpc } }));
beforeEach(() => {
  state.scoped = false;
  state.rpc.mockReset().mockResolvedValue({ data: [{ id: "visible", tipo: "invoice", residuo: "80", totale: "100" }], error: null });
});
afterEach(cleanup);
const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
it("keeps the existing native selector for inherited access", async () => {
  const { result } = renderHook(() => useDocumentiAperti("company", "entrata", true), { wrapper });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(state.rpc).toHaveBeenCalledWith("prima_nota_documenti_aperti", { p_company: "company", p_direction: "entrata" });
  expect(result.current.data?.[0]).toMatchObject({ residuo: 80, totale: 100 });
});
it("uses the source RLS reader for a scoped ledger", async () => {
  state.scoped = true;
  const { result } = renderHook(() => useDocumentiAperti("company", "uscita", true), { wrapper });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(state.rpc).toHaveBeenCalledWith("authorization_ledger_open_documents", { p_company: "company", p_direction: "uscita" });
});
it("surfaces a source denial and does not retry through a privileged alias", async () => {
  state.scoped = true;
  state.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "Source denied" } });
  const { result } = renderHook(() => useDocumentiAperti("company", "uscita", true), { wrapper });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(state.rpc).toHaveBeenCalledOnce();
  expect(result.current.data).toBeUndefined();
});
