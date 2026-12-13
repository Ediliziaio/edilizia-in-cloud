import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
const state = vi.hoisted(() => ({ collisione: false, calls: [] as Array<{ nome: string; args: unknown }> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
 rpc(nome: string, args: unknown) {
  state.calls.push({ nome, args });
  if (nome === "fattura_iva_documenti_protetti") {
   return { abortSignal: () => Promise.resolve(state.collisione
    ? { data: null, error: { message: "Documenti potenzialmente sovrapposti" } }
    : { data: [{ data_emissione: "2026-03-01", numero: "F1", totale_documento: 100, cliente_snapshot: { ragione_sociale: "Cliente" } }], error: null }) };
  }
  if (nome === "liquidazioni_iva_anno") return Promise.resolve({ data: [], error: null });
  return Promise.resolve({ data: null, error: null });
 },
 from() { const q: Record<string, unknown> = {}; for (const n of ["select", "eq", "gte", "lte", "neq", "is", "or", "order", "range", "like", "maybeSingle"]) q[n] = () => q; q.then = (ok: (x: unknown) => void) => Promise.resolve({ data: [], count: 0, error: null }).then(ok); return q; },
} }));
import { useControlloIva } from "@/hooks/useControlloIva";
function apri() { return renderHook(() => useControlloIva("azienda", 2026), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider> }); }
beforeEach(() => { state.collisione = false; state.calls = []; });
afterEach(cleanup);
describe("Controllo IVA protetto", () => {
 it("usa la lettura atomica e conserva la segnalazione degli importi mancanti", async () => {
  const { result } = apri(); await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(state.calls).toContainEqual({ nome: "fattura_iva_documenti_protetti", args: { p_company: "azienda", p_dal: "2026-01-01", p_al: "2026-12-31", p_solo_senza_importi: true } });
  expect(result.current.data?.senzaImporti).toEqual([
   { data: "2026-03-01", numero: "F1", lato: "emesse", controparte: "Cliente", totale: 100 },
  ]);
 });
 it("non interpreta una collisione come elenco vuoto", async () => {
  state.collisione = true; const { result } = apri(); await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.data).toBeUndefined();
 });
});
