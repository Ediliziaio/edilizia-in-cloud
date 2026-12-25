import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

/** DDT fatto dalla commessa: peso e colli sono quelli scritti, o non ci sono (23/12/2026). */
const m = vi.hoisted(() => ({ crea: vi.fn(), errore: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: m.errore, success: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az" } }) }));
vi.mock("@/hooks/useDocumentiFiscali", () => ({ useCreateDocumento: () => ({ mutate: m.crea, isPending: false }) }));
vi.mock("@/hooks/billing/useFatturaOrdineLink", () => ({ useLinkFatturaOrdine: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      const righe = tabella === "order_items" ? [
        { id: "a", name: "Gres", description: null as null, quantity: 62.5, unita_misura: "mq", unit_price: 0, vat_rate: 22, discount_percent: 0, position: 0 },
        { id: "b", name: "Colla", description: null as null, quantity: 1250, unita_misura: "kg", unit_price: 0, vat_rate: 22, discount_percent: 0, position: 1 },
      ] : [];
      const q: Record<string, unknown> = {};
      for (const k of ["select", "eq", "in", "is", "or", "limit"]) q[k] = () => q;
      q.order = () => Promise.resolve({ data: righe, error: null as null });
      q.maybeSingle = () => Promise.resolve({ data: null as null, error: null as null });
      return q;
    },
  },
}));
import { CreaDDTDialog } from "@/components/orders/CreaDDTDialog";

const apri = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <CreaDDTDialog open onOpenChange={vi.fn()} orderId="o" orderCode="O-1" orderDescription="Bagno" totalAmount={0} vatRate={22} customerId={null} customerName="Famiglia Demo" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findAllByText("Gres");
  const [colli, peso] = screen.getAllByPlaceholderText("0") as HTMLInputElement[];
  return { colli, peso, crea: () => fireEvent.click(screen.getByRole("button", { name: "Crea bolla" })) };
};
beforeEach(() => { m.crea.mockReset(); m.errore.mockReset(); });
afterEach(cleanup);

it("«1.250,5» sono 1.250,5 chili, e i colli sono quelli scritti", async () => {
  const f = await apri();
  fireEvent.change(f.peso, { target: { value: "1.250,5" } });
  fireEvent.change(f.colli, { target: { value: "4" } });
  f.crea();
  expect(m.crea.mock.calls[0][0]).toMatchObject({ ddt_peso: 1250.5, ddt_numero_colli: 4 });
});

it("un peso che non si legge ferma il documento invece di sparire", async () => {
  const f = await apri();
  fireEvent.change(f.peso, { target: { value: "12 circa" } });
  f.crea();
  expect(m.crea).not.toHaveBeenCalled();
  expect(m.errore).toHaveBeenCalledWith("Peso non leggibile", expect.anything());
});

it("senza colli né peso non li inventa sommando metri e chili", async () => {
  const f = await apri();
  f.crea();
  expect(m.crea).toHaveBeenCalledOnce();
  expect(m.crea.mock.calls[0][0]).not.toHaveProperty("ddt_numero_colli");
  expect(m.crea.mock.calls[0][0]).not.toHaveProperty("ddt_peso");
  expect(document.body.innerHTML).not.toContain("1312.5");
});
