/**
 * Le regole di accesso possono lasciar toccare zero righe senza dare errore (22/12/2026).
 *
 * Finanziamenti, TFR, note, voci di cassa, classificazioni e costi rispondevano «eliminato» o «salvato»
 * anche quando nel database non era cambiato niente. Qui ogni scrittura con zero righe deve fallire,
 * e con una riga deve riuscire.
 */
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ righe: [] as Array<{ id: string }>, avvisi: [] as Array<{ title?: string; description?: string }> }));
vi.mock("@/integrations/supabase/client", () => {
  // Come PostgREST: senza `.select()` le righe toccate non si sanno.
  const catena = () => {
    let chieste = false;
    const c: Record<string, unknown> = {};
    for (const k of ["update", "delete", "eq", "in", "is"]) c[k] = () => c;
    c.select = () => { chieste = true; return c; };
    c.single = async () => ({ data: { stato: "annullata", tipo: "preventivo" } as unknown, error: null as unknown });
    c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) =>
      Promise.resolve({ data: (chieste ? m.righe : null) as unknown, error: null as unknown }).then(ok, ko);
    return c;
  };
  return { supabase: { from: catena, rpc: async () => ({ data: null as unknown, error: null as unknown }) } };
});
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "c1" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" } }) }));
vi.mock("@/hooks/use-toast", () => ({ toast: (x: { title?: string }) => { m.avvisi.push(x); }, useToast: () => ({ toast: vi.fn() }) }));

import { useDeleteLoan } from "@/hooks/controlloGestione/usePFN";
import { useAnnullaMovimentoTfr } from "@/hooks/controlloGestione/useTfr";
import { useDeleteNotaVoce } from "@/hooks/controlloGestione/useNoteVoci";
import { useDeleteCashFlowManuale } from "@/hooks/controlloGestione/useCashFlow";
import { useUpdateClassificazione } from "@/hooks/controlloGestione/useClassificazioneVoci";
import { useDeleteDocumento } from "@/hooks/useDocumentiFiscali";
import { useUnlinkFatturaOrdine } from "@/hooks/billing/useFatturaOrdineLink";
import { useCompanyCostsMutations } from "@/hooks/useCompanyCostsMutations";

const avvolgi = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>{children}</QueryClientProvider>
);
type Scrittura = { mutateAsync: (x: never) => Promise<unknown> };
const useCosti = () => useCompanyCostsMutations({ companyId: "c1" } as Parameters<typeof useCompanyCostsMutations>[0]) as unknown as { deleteMutation: Scrittura; bulkDeleteMutation: Scrittura };

const casi: Array<[string, () => Scrittura, unknown]> = [
  ["elimina finanziamento", () => useDeleteLoan() as unknown as Scrittura, "x"],
  ["annulla movimento TFR", () => useAnnullaMovimentoTfr() as unknown as Scrittura, "x"],
  ["elimina nota", () => useDeleteNotaVoce() as unknown as Scrittura, "x"],
  ["elimina voce di cassa", () => useDeleteCashFlowManuale() as unknown as Scrittura, "x"],
  ["cambia classificazione", () => useUpdateClassificazione() as unknown as Scrittura, { id: "x", patch: { is_active: false } }],
  ["elimina costo", () => useCosti().deleteMutation, "x"],
  ["annulla un preventivo", () => useDeleteDocumento() as unknown as Scrittura, "x"],
  ["scollega fattura e commessa", () => useUnlinkFatturaOrdine() as unknown as Scrittura, { fatturaId: "f", ordineId: "o" }],
  ["elimina più costi", () => useCosti().bulkDeleteMutation, ["x", "y"]],
];

beforeEach(() => { m.righe = []; m.avvisi.length = 0; });

describe("scritture che non toccano nessuna riga", () => {
  it.each(casi)("%s: errore con zero righe, esito positivo con una", async (_nome, usa, dato) => {
    const { result } = renderHook(usa, { wrapper: avvolgi });
    await expect(result.current.mutateAsync(dato as never)).rejects.toThrow(/controlla i permessi/);
    m.righe = [{ id: "x" }];
    await expect(result.current.mutateAsync(dato as never)).resolves.not.toThrow();
  });

  it("più costi insieme: dice quanti ne ha eliminati davvero", async () => {
    m.righe = [{ id: "x" }];
    const { result } = renderHook(useCosti, { wrapper: avvolgi });
    await result.current.bulkDeleteMutation.mutateAsync(["x", "y"] as never);
    expect(m.avvisi.at(-1)?.title).toBe("Eliminati 1 costi");
  });
});
