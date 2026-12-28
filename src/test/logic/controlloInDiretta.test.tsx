import { cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ on: vi.fn(), evento: () => undefined as void, stato: (_: string) => undefined as void, tolti: 0 }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  channel: () => { const c = { on: (_t: string, f: unknown, cb: () => void) => { m.on(f); m.evento = cb; return c; }, subscribe: (cb: (s: string) => void) => { m.stato = cb; return c; } }; return c; },
  removeChannel: async () => { m.tolti += 1; },
} }));
import { useControlloInDiretta } from "@/hooks/useControlloInDiretta";

const monta = (iniziale: { a: string | null; p: boolean }) => {
  const qc = new QueryClient(), invalida = vi.spyOn(qc, "invalidateQueries").mockResolvedValue();
  const h = renderHook(({ a, p }) => useControlloInDiretta(a, p), { initialProps: iniziale, wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> });
  return { ...h, invalida };
};
beforeEach(() => { vi.useFakeTimers(); m.on.mockReset(); m.tolti = 0; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("un ascolto solo per l'azienda; più eventi insieme fanno una rilettura", async () => {
  const { invalida, unmount } = monta({ a: "c1", p: false });
  expect(m.on).toHaveBeenCalledTimes(1);
  expect(m.on).toHaveBeenCalledWith(expect.objectContaining({ table: "commessa_campo_sync", filter: "company_id=eq.c1" }));
  m.stato("SUBSCRIBED");
  await vi.advanceTimersByTimeAsync(5000);
  expect(invalida, "la prima iscrizione non rilegge").not.toHaveBeenCalled();
  m.evento(); m.evento(); m.evento();
  await vi.advanceTimersByTimeAsync(5000);
  expect(invalida.mock.calls.map(([f]) => f?.queryKey)).toEqual([["commesse-rapportini", "c1"], ["rendiconti-azienda", "c1"]]);
  unmount();
  expect(m.tolti).toBe(1);
});
it("durante un lotto non rilegge; senza azienda non ascolta", async () => {
  const { invalida } = monta({ a: "c1", p: true });
  m.evento();
  await vi.advanceTimersByTimeAsync(5000);
  expect(invalida).not.toHaveBeenCalled();
  m.on.mockReset();
  monta({ a: null, p: false });
  expect(m.on).not.toHaveBeenCalled();
});
