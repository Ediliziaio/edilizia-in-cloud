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
 from(tabella: string) { const q: Record<string, unknown> = {}; for (const n of ["select", "eq", "gte", "lte", "neq", "is", "or", "order", "range", "like", "maybeSingle"]) q[n] = () => q; q.in = (colonna: string, valori: unknown) => { state.tributi.push([colonna, valori]); return q; }; q.then = (ok: (x: unknown) => void) => Promise.resolve({ data: tabella === "f24_entries" ? [{ tributo_code: "6002", stato: "da_pagare" }, { tributo_code: "6003", stato: "pagato" }] : [], count: 0, error: null }).then(ok); return q; },
} }));
import { useControlloIva } from "@/hooks/useControlloIva";
function apri(vedeFatture: boolean | null = true) { return renderHook(() => useControlloIva("azienda", 2026, vedeFatture), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider> }); }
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
  const filtri = Object.fromEntries(state.tributi as Array<[string, string[]]>);
  expect(filtri.tributo_code).toContain("6001");
  expect(filtri.tributo_code).not.toContain("6035");
  expect(filtri.stato).toEqual(["da_pagare", "pagato"]); // un annullato non è un versamento
  expect(result.current.data?.f24Iva).toEqual([{ codice: "6002", pagato: false }, { codice: "6003", pagato: true }]);
 });
 it("chi vede solo la prima nota legge liquidazioni e F24 senza chiedere le fatture", async () => {
  state.lipe = [{ dal: "2026-01-01", al: "2026-01-31", stato: "reviewed_commercialista", dati: { righi: { vp4: 10, vp5: 0 } } }];
  const { result } = apri(false); await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(state.calls.map((c) => c.nome)).not.toContain("fattura_iva_documenti_protetti");
  expect(result.current.data).toMatchObject({ senzaImporti: [], lipe: [{ dal: "2026-01-01" }], lipeRegistrate: 1 });
 });
 it("finché i permessi non sono arrivati non legge niente", async () => {
  const { result } = apri(null); await new Promise((r) => setTimeout(r, 30));
  expect(result.current.isPending).toBe(true); expect(state.calls).toEqual([]);
 });
 it("non interpreta una collisione come elenco vuoto", async () => {
  state.collisione = true; const { result } = apri(); await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.data).toBeUndefined();
 });
});
