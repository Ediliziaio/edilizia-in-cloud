import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
const state = vi.hoisted(() => ({ collisione: false, calls: [] as Array<{ nome: string; args: unknown }>, lipe: [] as unknown[], tributi: [] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
 rpc(nome: string, args: unknown) {
  state.calls.push({ nome, args });
  if (nome === "fattura_iva_documenti_protetti") {
   return { abortSignal: () => Promise.resolve(state.collisione
    ? { data: null, error: { message: "Documenti potenzialmente sovrapposti" } }
    : { data: [{ data_emissione: "2026-03-01", numero: "F1", totale_documento: 100, cliente_snapshot: { ragione_sociale: "Cliente" } }], error: null }) };
  }
  if (nome === "liquidazioni_iva_anno") return Promise.resolve({ data: state.lipe, error: null });
  if (nome === "contabilita_liquida_iva") return Promise.resolve({ data: { gia_liquidato: true }, error: null });
  return Promise.resolve({ data: null, error: null });
 },
 from() { const q: Record<string, unknown> = {}; for (const n of ["select", "eq", "gte", "lte", "neq", "is", "or", "order", "range", "like", "maybeSingle"]) q[n] = () => q; q.in = (colonna: string, valori: unknown) => { state.tributi.push([colonna, valori]); return q; }; q.then = (ok: (x: unknown) => void) => Promise.resolve({ data: [], count: 0, error: null }).then(ok); return q; },
} }));
import { useControlloIva } from "@/hooks/useControlloIva";
function apri() { return renderHook(() => useControlloIva("azienda", 2026), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider> }); }
beforeEach(() => { state.collisione = false; state.calls = []; state.lipe = []; state.tributi = []; });
afterEach(cleanup);
describe("Controllo IVA protetto", () => {
 it("usa la lettura atomica e conserva la segnalazione degli importi mancanti", async () => {
  const { result } = apri(); await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(state.calls).toContainEqual({ nome: "fattura_iva_documenti_protetti", args: { p_company: "azienda", p_dal: "2026-01-01", p_al: "2026-12-31", p_solo_senza_importi: true } });
  expect(result.current.data?.senzaImporti).toEqual([
   { data: "2026-03-01", numero: "F1", lato: "emesse", controparte: "Cliente", totale: 100 },
  ]);
 });
 it("la LIPE a zero non chiede la sua registrazione, e fra gli F24 contano solo i periodi", async () => {
  const lipe = (dal: string, vp4: number, vp5: number) => ({ dal, al: dal, stato: "reviewed_commercialista", dati: { righi: { vp4, vp5 }, versamento: { stato: "da_versare" } } });
  state.lipe = [lipe("2026-01-01", 0, 0), lipe("2026-02-01", 0, 50), lipe("2026-03-01", 220, 0)];
  const { result } = apri(); await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(state.calls.filter((c) => c.nome === "contabilita_liquida_iva").map((c) => (c.args as { p_dal: string }).p_dal)).toEqual(["2026-02-01", "2026-03-01"]);
  expect(result.current.data).toMatchObject({ lipeRegistrate: 2, lipe: [{ senzaIva: true }, { senzaIva: false }, { senzaIva: false }] });
  expect(state.tributi).toHaveLength(2);
  for (const [colonna, valori] of state.tributi as Array<[string, string[]]>) {
   expect(colonna).toBe("tributo_code");
   expect(valori).toContain("6001");
   expect(valori).not.toContain("6035");
  }
 });
 it("non interpreta una collisione come elenco vuoto", async () => {
  state.collisione = true; const { result } = apri(); await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.data).toBeUndefined();
 });
});
