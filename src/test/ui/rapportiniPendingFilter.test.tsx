import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  reads: [] as { table: string; filters: [string, unknown][] }[],
  rendiconto: vi.fn(),
  writes: vi.fn(),
  rapportini: [] as Array<Record<string, unknown>>,
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    role: "company_staff",
    effectiveCompany: { id: "company" },
    user: { id: "user" },
  }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ canEditOrders: false, canViewCosts: false }),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/components/orders/TotaliCampiCommessa", () => ({ TotaliCampiCommessa: (): null => null }));
vi.mock("@/components/orders/EsportaRapportiniExcel", () => ({ EsportaRapportiniExcel: (): null => null }));
vi.mock("@/hooks/useModuliCantiere", async () => {
  const { SCHEMA_COME_OGGI } = await import("../../../supabase/functions/_shared/moduliCantiere");
  // `ModuloRapportinoCommessa` sulla scheda della commessa legge anche questi tre: senza, il finto manda in errore
  // tutta la pagina. Nessun modulo e niente di scelto = il selettore non compare, come in un'azienda che non li usa.
  return {
    useModuloRapportino: () => ({ schema: SCHEMA_COME_OGGI, isLoading: false, isError: false }),
    useModuliAzienda: () => ({ data: [] as unknown[], isLoading: false }),
    useModuloScelto: () => ({ data: null as string | null, isLoading: false }),
    useScegliModulo: () => ({ mutate: vi.fn(), isPending: false }),
  };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    // Anche le letture passano da `rpc`: `modulo_cantiere_proposta` è la proposta della libreria dei moduli, e non
    // scrive niente. Se finisse in `writes`, il controllo «aprire un rapportino non scrive» non proverebbe più nulla.
    rpc: (nome: string, args?: unknown) => {
      if (nome === "modulo_cantiere_proposta") return Promise.resolve({ data: null, error: null });
      // RPC STABLE di sola lettura per gli avanzamenti già dichiarati altrove.
      if(nome==="rendiconto_lavorazioni_del_giorno"){
        state.rendiconto(args);
        return Promise.resolve({data:[],error:null});
      }
      return state.writes(nome, args);
    },
    from: (table: string) => {
      const read = { table, filters: [] as [string, unknown][] };
      const q: Record<string, unknown> = {};
      for (const method of ["select", "order", "in"]) q[method] = () => q;
      q.eq = (key: string, value: unknown) => {
        read.filters.push([key, value]);
        return q;
      };
      q.then = (yes: (r: unknown) => unknown) => {
        state.reads.push(read);
        return Promise.resolve({ data: table === "campo_rapportini" ? state.rapportini : [], error: null }).then(yes);
      };
      q.insert = state.writes;
      q.update = state.writes;
      return q;
    },
  },
}));
import { OrdineRapportiniCampo } from "@/components/orders/OrdineRapportiniCampo";
beforeEach(() => {
  state.reads = [];
  state.rapportini = [];
  vi.clearAllMocks();
});
afterEach(cleanup);
describe("report approval filter integration", () => {
  it("apre il rapportino richiesto oltre la prima pagina senza eseguire scritture", async () => {
    const report = { stato: "inviato", data_lavoro: "2026-11-10", ore_lavorate: 8 };
    state.rapportini = [
      ...Array.from({ length: 11 }, (_, i) => ({ ...report, id: `recente-${i}` })),
      { ...report, id: "r1", autore: { first_name: "Mario", last_name: "Rossi" } },
    ];
    const chiudi = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}>
      <OrdineRapportiniCampo orderId="order" rapportinoIniziale="r1" onChiudiRapportinoIniziale={chiudi} />
    </QueryClientProvider>);
    const dialogo = await screen.findByRole("dialog", { name: /Rapportino · Mario Rossi/ });
    expect(dialogo).toBeVisible();
    fireEvent.click(within(dialogo).getByRole("button", { name: /Close|Chiudi/ }));
    expect(chiudi).toHaveBeenCalledOnce();
    expect(state.rendiconto).toHaveBeenCalledWith({p_data:"2026-11-10",p_documento:"r1",p_order:"order",p_origine:"rapportino"});
    expect(state.writes).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    "keeps the pending-only cache separate while preserving the standard list (pending: %s)",
    async (pending) => {
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      render(
        <QueryClientProvider client={client}>
          <OrdineRapportiniCampo
            orderId="order"
            azioniInRiga
            soloDaApprovare={pending}
          />
        </QueryClientProvider>,
      );
      await waitFor(() =>
        expect(state.reads.some((r) => r.table === "campo_rapportini")).toBe(
          true,
        ),
      );
      const report = state.reads.find((r) => r.table === "campo_rapportini")!;
      expect(report.filters).toContainEqual(["company_id", "company"]);
      expect(report.filters).toContainEqual(["order_id", "order"]);
      if (pending) expect(report.filters).toContainEqual(["stato", "inviato"]);
      else expect(report.filters.some(([key]) => key === "stato")).toBe(false);
      expect(
        await screen.findByText(
          pending
            ? "Nessun rapportino da approvare"
            : "Nessun rapportino caricato dagli operai",
        ),
      ).toBeVisible();
      expect(
        client.getQueryData([
          "order-campo-rapportini",
          "order",
          "company",
          ...(pending ? ["da-approvare"] : []),
        ]),
      ).toEqual([]);
      expect(state.writes).not.toHaveBeenCalled();
    },
  );
});
