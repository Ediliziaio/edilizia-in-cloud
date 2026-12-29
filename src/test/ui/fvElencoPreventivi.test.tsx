// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { useAggiornaProgetto, useCreaProgetto } from "@/lib/fotovoltaico/queries";

const salva = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "c1" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async () => ({ data: "FV-PROVA" }),
    from: () => ({
      insert() { return this; },
      update() { return this; },
      eq() { return this; },
      select() { return this; },
      single: salva,
      maybeSingle: salva,
    }),
  },
}));

const elenco = ["unified-prev-fv", "c1"];
const altri = [["unified-prev-fv", "c2"], ["unified-prev-serramenti", "c1"]];

function prepara() {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300_000 } } });
  for (const key of [elenco, ...altri]) client.setQueryData(key, []);
  const { result } = renderHook(() => ({ crea: useCreaProgetto(), modifica: useAggiornaProgetto() }), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  return { client, result };
}

it.each(["crea", "modifica"])("invalida solo l’elenco FV dell’azienda dopo %s", async azione => {
  const { client, result } = prepara();
  salva.mockResolvedValueOnce({ data: { id: "prova", updated_at: "2026-01-01" } });
  await act(async () => {
    if (azione === "crea") {
      await result.current.crea.mutateAsync({ titolo: "Prova", archetipo: "privato_prima", indirizzo: "" });
    } else {
      await result.current.modifica.mutateAsync({ id: "prova", patch: { titolo: "Modificato" } });
    }
  });
  expect(client.getQueryState(elenco)?.isInvalidated).toBe(true);
  for (const key of altri) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
});

it("non invalida la lista quando la modifica fallisce", async () => {
  const { client, result } = prepara();
  salva.mockResolvedValueOnce({ error: new Error("Scrittura rifiutata") });
  await act(async () => {
    await expect(result.current.modifica.mutateAsync({ id: "prova", patch: {} })).rejects.toThrow("Scrittura rifiutata");
  });
  expect(client.getQueryState(elenco)?.isInvalidated).toBe(false);
});
