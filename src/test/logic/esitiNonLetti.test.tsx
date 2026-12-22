/** Un esito che non si riesce a leggere non è «nessun esito»: banca e bollette ferme devono vedersi in «Da fare». */
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({ errore: null as null | { code?: string; message: string } }));
vi.mock("@/integrations/supabase/client", () => {
  const risposta = () => Promise.resolve({ data: null, count: 0, error: state.errore });
  const catena: Record<string, unknown> = { then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => risposta().then(ok, ko) };
  for (const m of ["select", "eq", "order", "limit", "maybeSingle"]) catena[m] = () => catena;
  return { supabase: { rpc: risposta, from: () => catena } };
});

import { useUltimoEsitoTesoreria } from "@/hooks/useUltimoEsitoTesoreria";
import { useUltimoEsitoBollette } from "@/hooks/useUltimoEsitoBollette";
import { useUltimoCollegamento } from "@/hooks/useUltimoCollegamento";
import { useUltimoCollegamentoSubappalti } from "@/hooks/useUltimoCollegamentoSubappalti";

const HOOK = { useUltimoEsitoTesoreria, useUltimoEsitoBollette, useUltimoCollegamento, useUltimoCollegamentoSubappalti };
const usa = (h: (c: string) => unknown) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => h("c1"), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
};
beforeEach(() => { state.errore = null; });

describe.each(Object.entries(HOOK))("%s", (_nome, h) => {
  it("rete o database fermi: dice che non l'ha letto", async () => {
    state.errore = { message: "fetch failed" };
    const { result } = usa(h);
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current).toMatchObject({ nonLetto: true, tono: "errore" }));
  });
  it("senza permesso o senza righe: nessun esito, non un guasto", async () => {
    state.errore = { code: "42501", message: "permesso negato" };
    const { result } = usa(h);
    await waitFor(() => expect(result.current).toBeNull());
  });
});
