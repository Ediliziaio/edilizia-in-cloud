import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider, keepPreviousData } from "@tanstack/react-query";
import SubOrdiniServizio from "@/pages/campo/subappaltatore/SubOrdiniServizio";

const session = vi.hoisted(() => ({ user: "uno", company: "", rpc: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: session.user },
    effectiveCompany: session.company ? { id: session.company } : null,
  }),
}));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("@/components/campo/FotoOs", () => ({ FotoOs: (): null => null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: session.rpc,
    from(table: string) {
      expect(table).toBe("ordini_servizio_ditte");
      return {
        select() { return this; },
        order() { return this; },
        async limit() {
          const data = (session.user === "uno" ? ["A", "B"] : ["C"]).map(id => ({
            id, company_id: id, stato: "inviato", tipo: "ordine", titolo: "Ordine " + id,
          }));
          return { data, error: null as Error | null };
        },
      };
    },
  },
}));
afterEach(cleanup);

it.each(["", "A"])("mostra gli ordini personali con azienda '%s' e separa le sessioni", async company => {
  session.company = company;
  session.user = "uno";
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, placeholderData: keepPreviousData } } });
  const app = () => <QueryClientProvider client={client}><SubOrdiniServizio /></QueryClientProvider>;
  const view = render(app());
  await screen.findByText("Ordine A");
  expect(screen.getByText("Ordine B")).toBeTruthy();
  session.user = "due";
  view.rerender(app());
  expect(screen.queryByText("Ordine A")).toBeNull();
  expect(screen.queryByText("Ordine B")).toBeNull();
  await screen.findByText("Ordine C");
  expect(session.rpc).not.toHaveBeenCalled();
  view.unmount();
  client.clear();
});
