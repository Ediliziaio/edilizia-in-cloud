import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AgendaRichiami } from "@/components/opportunities/AgendaRichiami";

const eq = vi.hoisted(() => vi.fn().mockReturnThis());
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: "azienda" }, user: { id: "io" } }),
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: () => ({ single: async () => ({ data: {totale: 5, tentati: 4, risposte: 2, primo: 5, media: 87, mediana: 87, entro_ora: 1} }) }),
    from: () => ({
      eq,
      maybeSingle: async () => ({ data: { segnala_senza_azione: false } }),
      select: vi.fn().mockReturnThis(),
      not: vi.fn().mockReturnThis(),
      neq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: async () => ({
        data: [
          { id: "1", opportunity_id: "a", title: "Bagno", callback_at: "2020-04-04T10:00:00Z", callback_moves: 1, status: "da_fare" },
          { id: "2", opportunity_id: "b", title: "Tetto", callback_at: "2020-04-04T11:00:00Z", callback_moves: 0, status: "completata", completed_at: "2020-04-04T11:12:00Z" },
        ],
      }),
    }),
  },
}));

it("limita i richiami per azienda, operatore e giorno e apre la trattativa filtrata", async () => {
  const apri = vi.fn();
  const client = new QueryClient();
  const view = render(
    <QueryClientProvider client={client}>
      <AgendaRichiami giorno="2020-04-04" apri={apri} />
    </QueryClientProvider>,
  );
  // Chiuso è un pulsante col numero dei richiami da fare; l'elenco sta nel pop-up.
  expect(await screen.findByRole("button", { name: "I miei richiami del 04/04/2020 · 1 da fare · 1 in ritardo" })).toBeTruthy();
  expect(screen.queryByText("In ritardo · 1")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /I miei richiami/ }));
  fireEvent.click(await screen.findByText("In ritardo · 1"));
  expect(await screen.findByText("1 su 2")).toBeTruthy();
  expect(screen.getAllByText("1 h 27 min")).toHaveLength(2);
  expect(screen.getByText(/Ritardo medio alla chiusura 12 min/)).toBeTruthy();
  const draft = vi.fn();
  window.addEventListener("silvio:open-chat", draft, { once: true });
  fireEvent.click(screen.getByText(/Chiedi a Silvio/));
  expect(draft.mock.calls[0][0].detail.draft).toContain("Richiami in ritardo 1");
  expect(eq).toHaveBeenCalledWith("company_id", "azienda");
  expect(eq).toHaveBeenCalledWith("assigned_to", "io");
  expect(eq).toHaveBeenCalledWith("due_date", "2020-04-04");
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /I miei richiami/ }));
  expect(screen.queryByText("Tetto")).toBeNull();
  fireEvent.click(screen.getByText("Spostati · 1"));
  fireEvent.click(screen.getByText("Apri trattativa"));
  expect(apri).toHaveBeenCalledWith("a");
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /I miei richiami/ }));
  fireEvent.click(screen.getByText("Completati · 1"));
  expect(screen.queryByText("Bagno")).toBeNull();
  expect(screen.getByText("Tetto")).toBeTruthy();
  view.unmount();
  client.clear();
});
