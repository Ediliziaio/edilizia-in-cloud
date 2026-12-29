import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import { useCentroArretrati } from "./useCentroArretrati";

const voce = (id: string) => ({ id, order_id: "o1", data: "2026-02-03", inserito_il: "2026-02-03T10:00:00Z", motivo: "mai", persone: [] as string[], ore: 8 });

it("i controllati escono subito dall'elenco, senza una nuova lettura", async () => {
  rpc.mockReturnValue({ abortSignal: async () => ({ data: { primo_del_mese: "2026-12-01", voci: ["a", "b", "c"].map(voce), commesse: { o1: {} }, persone: {}, dipendenti: {}, squadre: {} }, error: null as Error | null }) });
  const qc = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useCentroArretrati("rapportini", "az"), { wrapper });
  await waitFor(() => expect(result.current.voci).toHaveLength(3));
  act(() => result.current.togli(["a", "b"]));
  await waitFor(() => expect(result.current.voci?.map((v) => v.id)).toEqual(["c"]));
  expect(rpc).toHaveBeenCalledTimes(1);
});
