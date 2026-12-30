import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrderCustomerChange } from "@/components/orders/OrderCustomerChange";
import { OrdineCliente } from "@/components/orders/OrdineCliente";
import { MemoryRouter } from "react-router-dom";
const m = vi.hoisted(() => ({
  save: vi.fn(),
  customers: [
    { id: "cliente1", first_name: "Primo", last_name: "Cliente" },
    { id: "cliente2", first_name: "Secondo", last_name: "Cliente" },
  ],
  error: false,
}));
vi.mock("@/lib/authorization/orders", () => ({ saveAuthorizedOrder: m.save }));
vi.mock("@/hooks/useCompanyCustomers", () => ({
  useCompanyCustomers: () => ({
    data: m.customers,
    isLoading: false,
    isError: m.error,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/components/orders/ClienteCombobox", () => ({
  ClienteCombobox: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (v: string) => void;
  }) => (
    <select
      aria-label="Cliente"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="cliente1">Primo</option>
      <option value="cliente2">Secondo</option>
    </select>
  ),
}));
const base = {
  companyId: "azienda",
  orderId: "ordine",
  version: 3,
  customerId: "cliente1",
  canEdit: true,
  onSaved: vi.fn(),
};
const client = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
beforeEach(() => {
  vi.clearAllMocks();
  m.error = false;
  m.save.mockResolvedValue({ version: 4 });
});
describe("isolated customer-link action", () => {
  it("sends only the selected customer, without financial or general edit fields", async () => {
    const qc = client();
    // La scheda del cliente nuovo era già stata letta: dopo il cambio va riletta.
    qc.setQueryData(["scheda-cliente", "cliente2", "azienda"], []);
    render(
      <QueryClientProvider client={qc}>
        <OrderCustomerChange {...base} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cliente: Modifica" }));
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "cliente2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(base.onSaved).toHaveBeenCalledOnce());
    expect(m.save).toHaveBeenCalledWith({
      companyId: "azienda",
      orderId: "ordine",
      version: 3,
      patch: { customer_id: "cliente2" },
    });
    expect(qc.getQueryState(["scheda-cliente", "cliente2", "azienda"])?.isInvalidated).toBe(true);
  });
  it("keeps the original expected version and draft after a concurrent change is rejected", async () => {
    const qc = client();
    m.save.mockRejectedValue(new Error("Versione cambiata"));
    const ui = (version: number) => (
      <QueryClientProvider client={qc}>
        <OrderCustomerChange {...base} version={version} />
      </QueryClientProvider>
    );
    const view = render(ui(3));
    fireEvent.click(screen.getByRole("button", { name: "Cliente: Modifica" }));
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "cliente2" },
    });
    view.rerender(ui(4));
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Versione cambiata");
    expect(m.save.mock.calls[0][0].version).toBe(3);
    expect(screen.getByRole("combobox")).toHaveValue("cliente2");
    expect(base.onSaved).not.toHaveBeenCalled();
  });
  it("cannot submit after its specific permission is revoked", async () => {
    const qc = client(),
      ui = (canEdit: boolean) => (
        <QueryClientProvider client={qc}>
          <OrderCustomerChange {...base} canEdit={canEdit} />
        </QueryClientProvider>
      );
    const view = render(ui(true));
    fireEvent.click(screen.getByRole("button", { name: "Cliente: Modifica" }));
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "cliente2" },
    });
    view.rerender(ui(false));
    expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Salva" })),
    );
    expect(m.save).not.toHaveBeenCalled();
  });
  it("does not convert a failed picker into an empty or arbitrary customer change", () => {
    m.error = true;
    render(
      <QueryClientProvider client={client()}>
        <OrderCustomerChange {...base} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cliente: Modifica" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Clienti non caricati.",
    );
    expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
    expect(m.save).not.toHaveBeenCalled();
  });
  it("keeps the minimum customer context without offering unauthorized CRM navigation", () => {
    render(
      <MemoryRouter>
        <OrdineCliente
          puoAprireAnagrafica={false}
          customer={{
            id: "cliente",
            first_name: "Cliente",
            last_name: "Demo",
            email: "cliente@example.test",
            phone: null,
            address: null,
          }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("Cliente Demo")).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "Cliente Demo" }),
    ).not.toBeInTheDocument();
  });
});
