import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { MassiveImportPanel } from "@/components/billing/MassiveImportPanel";

const importa = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: {
    invoke: async (_name: string, { body }: { body: { action: string } }) => {
      if (body.action === "list") return { data: { requests: [] }, error: null };
      if (body.action === "import_page") return importa();
      throw new Error("Azione inattesa");
    },
  } },
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

afterEach(() => {
  cleanup();
  importa.mockReset();
});

function apriPannello() {
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <MassiveImportPanel companyId="azienda-test" italaConnected />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return screen.getByRole("button", { name: "Importa fatture disponibili" });
}

it("rimuove il vecchio riepilogo al nuovo tentativo anche se non arrivano conteggi", async () => {
  importa.mockResolvedValueOnce({
    data: { imported: 7, duplicates: 2, failed: 0, errors: [], next_page: null }, error: null,
  }).mockRejectedValueOnce(new Error("Importazione interrotta"));

  const pulsante = apriPannello();
  fireEvent.click(pulsante);
  const riepilogo = await screen.findByText(/7 importate, 2 già presenti, 0 non importate/);
  await waitFor(() => expect(pulsante).toBeEnabled());

  fireEvent.click(pulsante);
  expect(riepilogo).not.toBeInTheDocument();
  expect(await screen.findByText("Importazione interrotta")).toBeInTheDocument();
  expect(screen.queryByText(/7 importate/)).not.toBeInTheDocument();
});

it("mantiene i conteggi del tentativo corrente se alcune fatture vengono scartate", async () => {
  importa.mockResolvedValueOnce({
    data: { imported: 3, duplicates: 1, failed: 2, errors: ["Due fatture incomplete"], next_page: null }, error: null,
  });

  fireEvent.click(apriPannello());
  expect(await screen.findByText("Due fatture incomplete")).toBeInTheDocument();
  expect(screen.getByText(/3 importate, 1 già presenti, 2 non importate/)).toBeInTheDocument();
});
