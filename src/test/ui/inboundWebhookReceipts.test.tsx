// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { InboundAutomationWebhooks } from "@/components/settings/InboundAutomationWebhooks";

const api = vi.hoisted(() => ({
  receipts: vi.fn(),
  invoke: vi.fn(),
  confirm: vi.fn(async () => true),
}));
vi.mock("@/hooks/useSettingsDraftGuard", () => ({ useSettingsDraftGuard: () => () => true }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => api.confirm }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: api.invoke },
    from: (table: string) => {
      const result = () => {
        if (table === "automation_webhook_receipts") return api.receipts();
        if (table === "automation_flows") return { data: [], error: null };
        return {
          data: ["Alfa", "Beta"].map((name) => ({ id: name, name, is_active: true })),
          error: null,
        };
      };
      const query = {
        select: () => query,
        eq: () => query,
        is: () => query,
        order: () => table === "automation_webhook_receipts" ? query : result(),
        limit: result,
      };
      return query;
    },
  },
}));

const receipt = {
  endpoint_id: "Alfa", id: "1", event_id: "evento-demo", is_test: true,
  received_at: "2026-01-01T10:00:00Z",
};

function mount(canManage = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <InboundAutomationWebhooks companyId="demo" canManage={canManage} />
  </QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  api.receipts.mockReset();
  api.invoke.mockReset();
  api.confirm.mockClear();
});

it("non dichiara vuoto un registro ancora in caricamento", async () => {
  let complete!: (result: { data: never[]; error: null }) => void;
  api.receipts.mockReturnValueOnce(new Promise((resolve) => { complete = resolve; }));
  mount();
  await screen.findByText("Beta");
  expect(screen.getByText("Caricamento…")).toBeInTheDocument();
  expect(screen.queryByText("Nessuna ricevuta.")).toBeNull();
  expect(screen.getByRole("button", { name: "Aggiorna" })).toBeDisabled();
  complete({ data: [], error: null });
  await screen.findByText("Nessuna ricevuta.");
});

it("consente anche in lettura di aggiornare un registro inizialmente vuoto", async () => {
  api.receipts.mockResolvedValueOnce({ data: [], error: null })
    .mockResolvedValueOnce({ data: [receipt], error: null });
  mount(false);
  await screen.findByText("Nessuna ricevuta.");
  fireEvent.click(screen.getByRole("button", { name: "Aggiorna" }));
  expect(await screen.findByText("evento-demo")).toBeInTheDocument();
  expect(screen.queryByText("Nessuna ricevuta.")).toBeNull();
  expect(api.invoke).not.toHaveBeenCalled();
});

it("nasconde arrivi non aggiornati in errore e permette di riprovare", async () => {
  api.receipts.mockResolvedValueOnce({ data: [receipt], error: null })
    .mockResolvedValueOnce({ data: null, error: new Error("offline") })
    .mockResolvedValueOnce({ data: [{ ...receipt, event_id: "evento-nuovo" }], error: null });
  mount();
  await screen.findByText("evento-demo");
  await screen.findByText(/Ultimo arrivo:/);
  fireEvent.click(screen.getByRole("button", { name: "Aggiorna" }));
  await screen.findByText("Registro non disponibile.");
  expect(screen.queryByText(/Ultimo arrivo:/)).toBeNull();
  expect(screen.queryByText("evento-demo")).toBeNull();
  expect(screen.queryByText("Nessuna ricevuta.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  await screen.findByText("evento-nuovo");
  expect(screen.getByText(/Ultimo arrivo:/)).toBeInTheDocument();
  expect(api.invoke).not.toHaveBeenCalled();
});

it("protegge la chiave appena emessa fino alla conferma di averla conservata", async () => {
  api.receipts.mockResolvedValue({ data: [], error: null });
  api.invoke.mockResolvedValueOnce({ data: { id: "Alfa", secret: "demo-a" }, error: null })
    .mockResolvedValueOnce({ data: { id: "Beta", secret: "demo-b" }, error: null });
  mount();
  const rotate = () => screen.getAllByRole("button", { name: "Chiave nuova" });
  await screen.findByText("Beta");
  fireEvent.click(rotate()[0]);
  const input = await screen.findByLabelText("Chiave dell'ingresso");
  expect(input).toHaveAttribute("type", "password");
  expect(input).toHaveValue("demo-a");
  expect(input.parentElement).toHaveTextContent("Alfa");
  await waitFor(() => expect(screen.getAllByRole("button", { name: "Modifica" })[1]).toBeEnabled());
  expect(screen.getByRole("button", { name: "Crea un ingresso" })).toBeDisabled();
  expect(rotate()[1]).toBeDisabled();
  fireEvent.click(rotate()[1]);
  expect(api.confirm).toHaveBeenCalledTimes(1);
  expect(api.invoke).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "L'ho salvata" }));
  expect(screen.getByRole("button", { name: "Crea un ingresso" })).toBeEnabled();
  fireEvent.click(rotate()[1]);
  await waitFor(() => expect(screen.getByLabelText("Chiave dell'ingresso")).toHaveValue("demo-b"));
});
