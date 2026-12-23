/**
 * Obiettivi del mese per più commerciali insieme (23/12/2026).
 *
 * In `sales_targets` è rimasto l'indice del vecchio obiettivo «di tutta l'azienda»: una riga sola al
 * mese quando `assigned_to` è vuoto. Il salvataggio non lo riempiva, quindi il secondo commerciale
 * dello stesso mese veniva rifiutato («duplicate key») e la finestra non salvava niente.
 */
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ scritte: [] as Array<Record<string, unknown>> }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      upsert: (righe: Array<Record<string, unknown>>) => {
        m.scritte = righe;
        // la stessa regola del database: senza `assigned_to` una riga sola per mese
        const senza = righe.filter((r) => !r.assigned_to).length;
        return Promise.resolve({ error: senza > 1 ? { code: "23505", message: "duplicate key value" } : null });
      },
    }),
  },
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { useSalvaObiettivi } from "@/hooks/useObiettiviVenditori";

describe("obiettivi dei commerciali", () => {
  it("si salvano per più persone nello stesso mese", async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const { result } = renderHook(() => useSalvaObiettivi(), {
      wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    const riga = (user_id: string, fatturato: number) => ({ user_id, anno: 2026, mese: 12, fatturato, contratti: 3 });
    await act(async () => {
      await result.current.mutateAsync({ anno: 2026, mese: 12, righe: [riga("luca", 50_000), riga("sara", 30_000)] });
    });
    expect(m.scritte.map((r) => [r.user_id, r.assigned_to, r.target_revenue])).toEqual([["luca", "luca", 50_000], ["sara", "sara", 30_000]]);
  });
});
