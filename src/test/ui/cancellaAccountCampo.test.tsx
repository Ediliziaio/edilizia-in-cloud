import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ invoke: vi.fn(), richieste: [] as { request_type: string; status: string }[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: m.invoke } } }));
import { CancellaAccountCampo } from "@/components/campo/CancellaAccountCampo";

const apri = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><CancellaAccountCampo /></QueryClientProvider>);
beforeEach(() => {
  m.richieste = [];
  m.invoke.mockReset().mockImplementation(async (_f: string, { body }: { body: { action: string } }) =>
    ({ data: body.action === "get_requests" ? m.richieste : { success: true }, error: null }));
});
afterEach(cleanup);
const inviata = () => m.invoke.mock.calls.some(c => c[1].body.action === "request_deletion");

it("la richiesta parte solo dopo la conferma", async () => {
  apri();
  fireEvent.click(screen.getByRole("button", { name: "Chiedi la cancellazione" }));
  expect(inviata()).toBe(false);
  fireEvent.click(await screen.findByRole("button", { name: "Sì, chiedi la cancellazione" }));
  await waitFor(() => expect(inviata()).toBe(true));
});
it("con una richiesta già aperta non ne propone un'altra", async () => {
  m.richieste = [{ request_type: "deletion", status: "pending" }];
  apri();
  expect(await screen.findByText("Hai già una richiesta di cancellazione in corso.")).toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});
