import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, it, expect, vi } from "vitest";
import {
  CustomerCarePanel,
  CustomerCareQueue,
} from "@/components/whatsapp/CustomerCarePanel";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
afterEach(() => {
  cleanup();
  rpc.mockReset();
});
it("simula richieste miste e STOP senza interrogare il server", () => {
  render(<CustomerCarePanel mode="safe" onChange={() => {}} />);
  expect(screen.getByText("Risposta automatica prevista")).toBeVisible();
  const field = screen.getByRole("textbox");
  fireEvent.change(field, {
    target: { value: "Urgenza, devo annullare il sopralluogo" },
  });
  expect(screen.getByText(/Solo bozza ·/)).toBeVisible();
  fireEvent.change(field, { target: { value: "STOP" } });
  expect(screen.getByText(/STOP ·/)).toBeVisible();
  expect(rpc).not.toHaveBeenCalled();
});
it("mostra l’argomento e il titolare aggiornato senza confondere il saluto con il reclamo", async () => {
  const row = {
    ticket: "t1",
    contact: "c1",
    topic: "grazie",
    subject: "reclamo",
    urgent: true,
    received: new Date().toISOString(),
    state: "review",
    last_id: "m1",
  };
  rpc
    .mockResolvedValueOnce({ data: [{ ...row, ownership: "free" }] })
    .mockResolvedValue({ data: [{ ...row, ownership: "mine" }] });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <CustomerCareQueue line="l1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText("Prendi in carico"));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith("wa_assistenza_coda_admin", {
      p_line: "l1",
      p_last: "m1",
      p_close: "t1",
      p_action: "take",
    }),
  );
  expect(await screen.findByText("In carico a te")).toBeVisible();
  expect(screen.getByText("reclamo")).toBeVisible();
  expect(screen.getByText("Rimetti in coda")).toBeVisible();
});
