import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import ExpenseReports from "@/components/tesoreria/ExpenseReports";

const server = vi.hoisted(() => ({
  nota: { id: "n", company_id: "a", title: "Anticipo", total_amount: 12.5, status: "submitted", updated_at: "1" },
  rimossa: false,
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock("@/components/orders/TestataScheda", () => ({ NuovoInTestata: (): null => null }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s, intlCampo: () => "it-IT" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: () => ({
    select() { return this; },
    eq() { return this; },
    order() { return this; },
    then(resolve: (result: unknown) => void) {
      resolve({ data: server.rimossa ? [] : [{ ...server.nota }] });
    },
    async maybeSingle() {
      return { data: server.rimossa ? null : { ...server.nota, expense_report_items: [
        { id: "v", description: "Pranzo", expense_date: "2026-10-05", amount: 12.5 },
      ] } };
    },
  }),
} }));

it("annulla una revisione superata e chiude il dettaglio rimosso da un altro dispositivo", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const app = render(<QueryClientProvider client={client}><ExpenseReports companyId="a" /></QueryClientProvider>);
  const aggiorna = () => act(async () => { await client.refetchQueries({ queryKey: ["note-spese"] }); });
  try {
    fireEvent.click(await screen.findByText("Anticipo"));
    await screen.findByText("Pranzo");
    fireEvent.click(within(screen.getByRole("dialog")).getByText("Approva"));
    await screen.findByText("Approva nota spese");
    server.nota = { ...server.nota, status: "reimbursed", updated_at: "2" };
    await aggiorna();
    await waitFor(() => expect(screen.queryByText("Approva nota spese")).toBeNull());
    expect(within(screen.getByRole("dialog")).getByText("Rimborsata")).toBeTruthy();
    server.rimossa = true;
    await aggiorna();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  } finally {
    app.unmount();
    client.clear();
  }
});
