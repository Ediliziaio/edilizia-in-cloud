import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PdfMultiplo } from "@/components/orders/PdfMultiplo";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => {
  const q = { select: () => q, eq: () => q, in: () => q, not: () => q, order: () => q, range: () => q,
    abortSignal: async () => ({ data: [{ employee_id: "p", rendiconto_giornaliero_id: "a", employees: { first_name: "Mario", last_name: "Test" } }] }) };
  return q;
} } }));

it("cambiando persona toglie la selezione prima di scaricare il PDF", async () => {
  render(<QueryClientProvider client={new QueryClient()}>
    <PdfMultiplo tipo="rendiconti" righe={[{ id: "a", label: "Cantiere A" }, { id: "b", label: "Cantiere B" }]}/>
  </QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: /Rendiconti/ }));
  const d = within(await screen.findByRole("dialog"));
  const button = d.getByRole("button", { name: "Scarica PDF" });
  expect(button).toBeDisabled();
  fireEvent.click(d.getByLabelText("Seleziona tutti"));
  expect(d.getByLabelText("Cantiere B")).toBeChecked();
  expect(button).toBeEnabled();
  fireEvent.change(await d.findByLabelText("Persona"), { target: { value: "p" } });
  expect(button).toBeDisabled();
  expect(d.queryByText("Cantiere B")).toBeNull();
  expect(d.getByLabelText("Cantiere A")).not.toBeChecked();
});
