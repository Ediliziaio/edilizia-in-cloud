import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { useUnitaGenerale, useVociPiano } from "@/hooks/useGeneralePiano";

const m = vi.hoisted(() => ({ blocchi: [] as string[][], errore: false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: () => {
    const q = {
      select: () => q, order: () => q, eq: () => q,
      range: (da: number, a: number) => Promise.resolve({ error: null, data:
        Array.from({ length: Math.min(a + 1, 1001) - da }, (_, i) =>
          ({ id: String(da + i), tipo: "costo", categoria: "terreno", importo: 1 })) }),
      in: (_campo: string, ids: string[]) => {
        m.blocchi.push(ids);
        return Promise.resolve(m.errore && ids.includes("100")
          ? { data: null, error: new Error("Offline") }
          : { data: ids.map(order_id => ({ order_id, mq_commerciali: 80 })), error: null });
      },
    };
    return q;
  },
} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" }, profile: { company_id: "az" }, effectiveCompany: { id: "az" } }) }));
const wrapper = ({ children }: { children: ReactNode }) =>
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;

it("legge anche la voce 1001 del piano", async () => {
  const { result } = renderHook(() => useVociPiano("v"), { wrapper });
  await waitFor(() => expect(result.current.data).toHaveLength(1001));
  expect(result.current.data?.at(-1)?.id).toBe("1000");
});

it("non ripartisce su unità parziali se cade la rete e riparte con tutte le figlie", async () => {
  m.errore = true;
  const ids = Array.from({ length: 101 }, (_, i) => String(i));
  const { result } = renderHook(() => useUnitaGenerale("g", ids), { wrapper });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.data).toBeUndefined();
  expect(m.blocchi.map(b => b.length)).toEqual([100, 1]);
  m.errore = false;
  expect((await result.current.refetch()).data?.size).toBe(101);
});
