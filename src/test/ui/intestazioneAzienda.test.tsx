/** La testata delle stampe contabili quando l'anagrafica fiscale manca o non si può leggere (22/12/2026). */
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const m = vi.hoisted(() => ({ righe: {} as Record<string, unknown>, lette: [] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      m.lette.push(tabella);
      const b = { select: () => b, eq: () => b, maybeSingle: async () => ({ data: m.righe[tabella] ?? null, error: null as null }) };
      return b;
    },
  },
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "az" }));
import { useIntestazioneAzienda } from "@/hooks/useIntestazioneAzienda";
import { leggiIntestazioneAzienda } from "@/lib/contabilita/documentoContabile";

const scheda = { name: "Prova", business_name: "Prova S.r.l.", vat_number: "01234567890", fiscal_code: null as null,
  legal_address: "Via Uno 1", legal_postal_code: "40100", legal_city: "Bologna", legal_province: "BO", logo_url: null as null };
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
beforeEach(() => { m.righe = {}; m.lette = []; });

it("con l'anagrafica fiscale usa quella e non legge altro", async () => {
  m.righe = { anagrafica_azienda: { ragione_sociale: "Fiscale S.r.l.", partita_iva: "1" }, companies: scheda };
  const { result } = renderHook(useIntestazioneAzienda, { wrapper });
  await waitFor(() => expect(result.current.ragione_sociale).toBe("Fiscale S.r.l."));
  expect(m.lette).toEqual(["anagrafica_azienda"]);
  expect((await leggiIntestazioneAzienda("az")).ragione_sociale).toBe("Fiscale S.r.l.");
});

it("senza, la testata esce dalla scheda dell'azienda e non resta vuota", async () => {
  m.righe = { companies: scheda };
  const attesa = { ragione_sociale: "Prova S.r.l.", partita_iva: "01234567890", indirizzo_via: "Via Uno 1", indirizzo_comune: "Bologna" };
  const { result } = renderHook(useIntestazioneAzienda, { wrapper });
  await waitFor(() => expect(result.current).toMatchObject(attesa));
  expect(await leggiIntestazioneAzienda("az")).toMatchObject(attesa);
});
