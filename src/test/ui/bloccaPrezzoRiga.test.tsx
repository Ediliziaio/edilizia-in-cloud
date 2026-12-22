import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ righe: [] as Record<string, unknown>[] }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" } }) }));
vi.mock("@/hooks/useBonusFiscaliFlags", () => ({ useBonusFiscaliFlags: () => ({ bloccaPrezzo: true, bonusMultipli: false }) }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const catena = { select: () => catena, eq: () => catena, order: async () => ({ data: m.righe, error: null as null }) };
  return { supabase: { from: () => catena } };
});
import { BloccaPrezzoCard } from "@/components/orders/BloccaPrezzoCard";

afterEach(() => { cleanup(); m.righe = []; });
const mostra = () => render(<QueryClientProvider client={new QueryClient()}><BloccaPrezzoCard compatta orderId="o1" /></QueryClientProvider>);

it("senza versamenti è una riga col suo comando, che apre il modulo", async () => {
  const { container } = mostra();
  fireEvent.click(await screen.findByRole("button", { name: "Registra blocca prezzo" }));
  expect(container.querySelector("details")).toHaveProperty("open", true);
  expect(screen.getByText("Data incasso")).toBeInTheDocument();
});

it("con un versamento da restituire la sezione è aperta e dice quanto", async () => {
  m.righe = [{ id: "b1", company_id: "c1", order_id: "o1", importo: 500, data_incasso: "2026-12-01", metodo: "bonifico_ordinario", stato: "incassato" }];
  const { container } = mostra();
  await screen.findByLabelText("Elimina versamento");
  expect(container.querySelector("summary")).toHaveTextContent(/500,00.*da restituire/);
  expect(container.querySelector("details")).toHaveProperty("open", true);
});
