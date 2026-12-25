/** Le fatture del contatto: si cercano per client_id, e una lettura fallita non si presenta come «nessuna fattura». */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DbFinto } from "../helpers/dbFinto";
import { clienteSevero } from "../helpers/clienteSevero";

const c = vi.hoisted(() => ({ client: null as unknown as { from: (t: string) => unknown } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => c.client.from(t) } }));
import { ContactInvoicesPanel } from "@/components/marketing/ContactInvoicesPanel";

let db: DbFinto;
const fattura = (id: string, total: number, altro = {}) => ({
  id, company_id: "a", client_id: "contatto", invoice_number: id, issue_date: "2026-11-01", total, paid_amount: 0, status: "sent",
  document_type: "invoice", deleted_at: null as string | null, credited_invoice_id: null as string | null, ...altro,
});
const apri = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><ContactInvoicesPanel contactId="contatto" companyId="a" /></MemoryRouter>
  </QueryClientProvider>,
);
beforeEach(() => {
  db = new DbFinto({ invoices: [
    fattura("F1", 1000, { paid_amount: 400 }), fattura("NC1", 100, { document_type: "credit_note", credited_invoice_id: "F1" }),
    fattura("BOZZA", 5000, { status: "draft" }), fattura("ALTRUI", 9000, { client_id: "altro" }), fattura("CESTINO", 7000, { deleted_at: "2026-11-02" }),
  ] });
  c.client = clienteSevero(db) as never;
});
afterEach(cleanup);

it("mostra le fatture di quel contatto e i totali senza bozze, con la nota di credito che toglie", async () => {
  apri();
  expect(await screen.findByText("F1")).toBeInTheDocument();
  expect(screen.queryByText("ALTRUI")).not.toBeInTheDocument();
  expect(screen.queryByText("CESTINO")).not.toBeInTheDocument();
  expect(screen.getByText("Fatturato").nextSibling).toHaveTextContent("€900");
  expect(screen.getByText("Da incassare").nextSibling).toHaveTextContent("€500");
});

it("se la lettura fallisce lo dice", async () => {
  db.erroriProssimi["invoices:select"] = "guasto";
  apri();
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(screen.queryByText("Nessuna fattura collegata")).not.toBeInTheDocument();
});
