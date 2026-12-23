import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const s = vi.hoisted(() => ({ admin: false, isLoading: false, studio: false as boolean, tabelle: [] as string[], rpc: [] as string[] }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: s.admin, isLoading: s.isLoading, solaLettura: false }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: (fn: string) => { s.rpc.push(fn); return Promise.resolve({ data: s.studio, error: null }); },
  from: (t: string) => {
    s.tabelle.push(t);
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gte", "lte", "order", "range", "abortSignal"]) q[m] = () => q;
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok);
    return q;
  },
} }));
import { useRitenuteBonifici } from "@/hooks/useRitenuteBonifici";

const apri = () => renderHook(() => useRitenuteBonifici(2026), { wrapper: ({ children }: { children: ReactNode }) =>
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider> });

// 22/12/2026: a chi ha la sola prima nota il database risponde zero righe, e la pagina scriveva «0,00 €».
describe("ritenute sui bonifici: chi le può leggere", () => {
  beforeEach(() => { s.admin = false; s.isLoading = false; s.studio = false; s.tabelle = []; s.rpc = []; });

  it("chi non amministra e non è lo studio riceve un divieto, non un registro vuoto", async () => {
    const { result } = apri();
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toMatchObject({ code: "42501" });
    expect(s.tabelle).toEqual([]);
  });

  it("lo studio con la delega attiva e il titolare leggono il registro", async () => {
    s.studio = true;
    const studio = apri();
    await waitFor(() => expect(studio.result.current.isSuccess).toBe(true));
    expect(s.tabelle).toEqual(["ritenute_bonifici"]);
    s.admin = true; s.rpc = [];
    const titolare = apri();
    await waitFor(() => expect(titolare.result.current.isSuccess).toBe(true));
    expect(s.rpc).toEqual([]);
  });

  it("aspetta i permessi prima di dire che manca qualcosa", async () => {
    s.isLoading = true;
    const { result } = apri();
    await new Promise((r) => setTimeout(r, 30));
    expect(result.current.isPending).toBe(true);
    expect(s.rpc).toEqual([]);
  });
});
