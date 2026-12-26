import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OrderAuthorizedMoney } from "@/components/orders/OrderAuthorizedMoney";

const m = vi.hoisted(() => ({ from: vi.fn(), economics: vi.fn(), ranges: vi.fn(), emptyPrice: false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: m.from } }));
vi.mock("@/lib/economiaCommesse", () => ({ leggiEconomiaCommesse: m.economics }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (text: string) => text }));
vi.mock("@/components/marketing/preventivi/ui/builderUI", () => ({ QuoteCard: ({ children, title }: { children: React.ReactNode; title: string }) => <section><h2>{title}</h2>{children}</section> }));
let client: QueryClient;
beforeEach(() => {
  vi.clearAllMocks();m.emptyPrice = false;
  m.economics.mockResolvedValue([{ id: "order", preventivo_totale: 1200 }]);
  m.from.mockImplementation((table: string) => {
    let start = 0;
    const result = (): { data: unknown; error: null } => ({ data: table === "orders" ? { total_amount: 1000, vat_rate: 22, payment_type: "standard" }
      : Array.from({ length: start === 0 ? 25 : 1 }, (_, n) => ({ id: `${start + n}`, name: `Article ${start + n}`, quantity: 2, unit_price: m.emptyPrice ? null : 125, discount_percent: 10 })), error: null });
    const query = { select: () => query, eq: () => query, order: () => query, abortSignal: () => query,
      range: (first: number, last: number) => { start = first;m.ranges(first, last);return query; },
      single: () => Promise.resolve(result()),
      then: (resolve: (value: unknown) => void, reject: (error: unknown) => void) => Promise.resolve(result()).then(resolve, reject) };
    return query;
  });
});
afterEach(() => { cleanup();client?.clear(); });
const draw = (kind: "prices" | "contract" | "totals") => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><OrderAuthorizedMoney orderId="order" companyId="company" access={{ prices: kind === "prices", contract: kind === "contract", totals: kind === "totals", full: false, scoped: true }} /></QueryClientProvider>);
};
it("reads and renders only the authorized contract class", async () => {
  draw("contract");await screen.findByText("22%");
  expect(m.from.mock.calls.map(([table]) => table)).toEqual(["orders"]);expect(m.economics).not.toHaveBeenCalled();
  expect(screen.queryByText("Totali autorizzati")).not.toBeInTheDocument();expect(screen.queryByText("Prezzi di vendita")).not.toBeInTheDocument();
});
it("reads only the native authorized total without fetching contract fields or prices", async () => {
  draw("totals");await waitFor(() => expect(m.economics).toHaveBeenCalledOnce());
  expect(m.from).not.toHaveBeenCalled();expect(screen.queryByText("Importi contrattuali")).not.toBeInTheDocument();expect(screen.queryByText("Prezzi di vendita")).not.toBeInTheDocument();
  expect(m.economics).toHaveBeenCalledWith(["order"], expect.objectContaining({ companyId: "company", colonne: "id,preventivo_totale" }));
});
it("paginates only authorized sales-price rows and never turns a masked price into zero", async () => {
  m.emptyPrice = true;draw("prices");await screen.findByText("Article 24");
  expect(m.economics).not.toHaveBeenCalled();expect(m.from.mock.calls.map(([table]) => table)).toEqual(["order_items"]);
  expect(screen.getAllByText("—")).toHaveLength(25);
  fireEvent.click(screen.getByRole("button", { name: "Successivo" }));await screen.findByText("Article 25");
  expect(m.ranges.mock.calls).toEqual([[0, 24], [25, 49]]);expect(screen.getByRole("button", { name: "Successivo" })).toBeDisabled();
});
