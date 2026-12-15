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
    from: () => ({
      eq,
      select: vi.fn().mockReturnThis(),
      not: vi.fn().mockReturnThis(),
      neq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: async () => ({
        data: [
          { id: "1", opportunity_id: "a", title: "Bagno", callback_at: "2020-04-04T10:00:00Z", callback_moves: 1, status: "da_fare" },
          { id: "2", opportunity_id: "b", title: "Tetto", callback_at: "2020-04-04T11:00:00Z", callback_moves: 0, status: "completata" },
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
  fireEvent.click(screen.getByText(/I miei richiami/));
  fireEvent.click(await screen.findByText("In ritardo · 1"));
  expect(eq).toHaveBeenCalledWith("company_id", "azienda");
  expect(eq).toHaveBeenCalledWith("assigned_to", "io");
  expect(eq).toHaveBeenCalledWith("due_date", "2020-04-04");
  expect(screen.queryByText("Tetto")).toBeNull();
  fireEvent.click(screen.getByText("Spostati · 1"));
  fireEvent.click(screen.getByText("Apri trattativa"));
  expect(apri).toHaveBeenCalledWith("a");
  fireEvent.click(screen.getByText("Completati · 1"));
  expect(screen.queryByText("Bagno")).toBeNull();
  expect(screen.getByText("Tetto")).toBeTruthy();
  view.unmount();
  client.clear();
});
