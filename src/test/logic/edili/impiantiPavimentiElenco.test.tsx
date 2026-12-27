import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUpsertProgetto as useElettrico } from "@/hooks/useElettricoProgetto";
import { useUpsertProgetto as useTermoidraulico } from "@/hooks/useTermoidraulicoProgetto";
import { useUpsertProgetto as usePavimenti } from "@/hooks/usePavimentiProgetto";

const { salva } = vi.hoisted(() => ({ salva: vi.fn() }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/lib/moduli/modificaDopoInvio", () => ({ ritiraSeCambiaProgetto: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      if (!/^(ele|idr|pav)_(progetti|template_pdf)$/.test(tabella)) throw new Error(tabella);
      const query = {
        eq: () => query, select: () => query, insert: () => query, update: () => query,
        maybeSingle: async () => ({ data: null as null, error: null as null }),
        single: salva,
      };
      return query;
    },
  },
}));

describe.each([
  ["unified-prev-elettrico", useElettrico],
  ["unified-prev-termoidraulico", useTermoidraulico],
  ["unified-prev-pavimenti", usePavimenti],
] as const)("%s", (chiave, useUpsertProgetto) => {
  const elenco = [chiave, "azienda"];
  const altraAzienda = [chiave, "altra"];
  const altroModulo = ["unified-prev-climatizzazione", "azienda"];
  const bozza = { id: "prova", code: "TEST-DEMO", company_id: "azienda" };
  beforeEach(() => { salva.mockReset().mockResolvedValue({ data: bozza, error: null }); });

  function prepara() {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 300_000, retry: false } } });
    for (const key of [elenco, altraAzienda, altroModulo]) client.setQueryData(key, []);
    const wrapper = ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const leggi = vi.fn(async () => [bozza]);
    const apriElenco = () => renderHook(() => useQuery({ queryKey: elenco, queryFn: leggi }), { wrapper });
    const { result } = renderHook(() => useUpsertProgetto(), { wrapper });
    return { client, apriElenco, leggi, salvaProgetto: result.current.mutateAsync };
  }

  it("ritrova la bozza al rientro anche se la lista vuota era ancora fresca", async () => {
    const { client, apriElenco, leggi, salvaProgetto } = prepara();
    await act(async () => { await salvaProgetto({ code: bozza.code }); });
    expect(client.getQueryState(elenco)?.isInvalidated).toBe(true);
    expect(client.getQueryState(altraAzienda)?.isInvalidated).toBe(false);
    expect(client.getQueryState(altroModulo)?.isInvalidated).toBe(false);
    const { result } = apriElenco();
    await waitFor(() => expect(result.current.data).toEqual([bozza]));
    expect(leggi).toHaveBeenCalledTimes(1);
  });

  it("rilegge una lista già aperta dopo la modifica del progetto", async () => {
    const { apriElenco, leggi, salvaProgetto } = prepara();
    const { result } = apriElenco();
    expect(leggi).not.toHaveBeenCalled();
    await act(async () => { await salvaProgetto({ id: bozza.id, cliente_nome: "Demo" }); });
    expect(leggi).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(result.current.data).toEqual([bozza]));
  });

  it("non rilegge l’elenco se il salvataggio fallisce", async () => {
    const { client, apriElenco, leggi, salvaProgetto } = prepara();
    salva.mockResolvedValueOnce({ data: null, error: { message: "Errore di prova" } });
    apriElenco();
    await act(async () => { await expect(salvaProgetto({ code: bozza.code })).rejects.toThrow("Errore di prova"); });
    expect(client.getQueryState(elenco)?.isInvalidated).toBe(false);
    expect(leggi).not.toHaveBeenCalled();
  });
});
