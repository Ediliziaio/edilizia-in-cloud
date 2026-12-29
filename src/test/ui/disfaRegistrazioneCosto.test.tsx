// @vitest-environment jsdom
// Difetto 110: dopo «Disfa» il costo non esiste più e la sua lettura non va rifatta sui dati vecchi.
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: vi.fn(async () => ({ data: { esito: "disfatta" }, error: null })) },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { useDisfaRegistrazione } from "@/hooks/useRegistrazioneAutomatica";

describe("Disfa la registrazione", () => {
  it("toglie dalla memoria la lettura dei pagamenti del costo cancellato", async () => {
    const qc = new QueryClient();
    qc.setQueryData(["pagamento-costo", "costo-1"], { id: "costo-1" });
    qc.setQueryData(["pagamento-costo-banca", "costo-1", "proposti"], { candidati: [] });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useDisfaRegistrazione("azienda-1"), { wrapper });
    await act(async () => { await result.current.mutateAsync({ fatturaId: "f1", motivo: "prova" }); });
    expect(qc.getQueryData(["pagamento-costo", "costo-1"])).toBeUndefined();
    expect(qc.getQueryData(["pagamento-costo-banca", "costo-1", "proposti"])).toBeUndefined();
  });
});
