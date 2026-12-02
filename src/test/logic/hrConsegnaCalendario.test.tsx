import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useImportHrFestivita } from "@/hooks/useHrFestivita";
import { leggiControlloHrMese, type ControlloHrMese } from "@/lib/personale/hrConsegnaMensile";

const api = vi.hoisted(() => ({ rpc: vi.fn(), company: "azienda-a" }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => api.company }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: api.rpc } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

it.each([
  { caso: "resta in azienda", cambiaAzienda: false },
  { caso: "cambia azienda durante l’import", cambiaAzienda: true },
])("invalida il controllo della sola azienda del calendario anche con zero festività aggiunte ($caso)", async ({ cambiaAzienda }) => {
  api.company = "azienda-a";
  api.rpc.mockReset();
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  const settembre = "2026-09";
  const preflightA = ["hr-month-closure", "azienda-a", settembre, "preflight", 1, 2, 3, 4, 5];
  const preflightB = ["hr-month-closure", "azienda-b", settembre, "preflight", 1, 2, 3, 4, 5];
  const rispostaPronta: Omit<ControlloHrMese, "companyId" | "mese"> = { ostacoli: [], totale: 0, pronto: true, mese_concluso: true, giornate: 42 };
  client.setQueryData(preflightA, leggiControlloHrMese(rispostaPronta, "azienda-a", settembre));
  client.setQueryData(preflightB, leggiControlloHrMese(rispostaPronta, "azienda-b", settembre));
  expect(client.getQueryState(preflightA)?.isInvalidated).toBe(false);
  expect(client.getQueryState(preflightB)?.isInvalidated).toBe(false);

  let rispondi!: (value: { data: number; error: null }) => void;
  api.rpc.mockReturnValueOnce(new Promise(resolve => { rispondi = resolve; }));
  const { result, unmount, rerender } = renderHook(() => useImportHrFestivita(), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  try {
    let operazione!: Promise<number>;
    act(() => { operazione = result.current.mutateAsync(2026); });
    await waitFor(() => {
      expect(api.rpc).toHaveBeenCalledExactlyOnceWith("hr_importa_festivita", expect.objectContaining({ p_company: "azienda-a", p_anno: 2026 }));
    });
    if (cambiaAzienda) {
      api.company = "azienda-b";
      rerender();
    }
    await act(async () => {
      rispondi({ data: 0, error: null });
      expect(await operazione).toBe(0);
    });

    expect(client.getQueryState(preflightA)?.isInvalidated).toBe(true);
    expect(client.getQueryData(preflightA)).toMatchObject({ companyId: "azienda-a", pronto: true });
    expect(client.getQueryState(preflightB)?.isInvalidated).toBe(false);
    expect(client.getQueryData(preflightB)).toMatchObject({ companyId: "azienda-b", pronto: true });
  } finally {
    unmount();
    client.clear();
  }
});
