import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { TeamCalendars } from "@/components/integrations/TeamCalendars";
const invoke = vi.hoisted(() => vi.fn());
vi.mock(
  "@/contexts/AuthContext",
  () => ({
    useAuth: () => ({
      user: { id: "admin" },
      role: "super_admin",
      effectiveCompany: { id: "company" },
    }),
  }),
);
vi.mock(
  "@/integrations/supabase/client",
  () => ({ supabase: { functions: { invoke } } }),
);
vi.mock("@/hooks/useCalendariEsterni", () => ({
  PROVIDER_LABEL: { google: "Google" },
  useCalendariDiCasella: () => ({
    isSuccess: true,
    data: [
      {
        id: "A",
        nome: "Principale",
        principale: true,
        scrivibile: true,
        leggibile: true,
      },
      { id: "B", nome: "Showroom", scrivibile: true, leggibile: true },
      { id: "C", nome: "Ferie", leggibile: true, scrivibile: false },
    ],
  }),
}));
afterEach(() => {
  cleanup();
  invoke.mockReset();
});
it("separa responsabile e titolare, gestisce i conflitti e non scrive prima di Salva", async () => {
  invoke.mockImplementation((_: string, { body }) =>
    Promise.resolve({
      data: body.action === "team-save" ? { saved: true } : {
        accounts: [{
          id: "conn",
          user_id: "u",
          status: "connected",
          provider: "google",
        }],
        people: [{ id: "u", first_name: "Titolare" }, {
          id: "r",
          first_name: "Responsabile",
        }],
        flags: { inbound: true, importAll: true },
        settings: [{
          user_id: "u",
          primary_calendar_id: "primary",
          sync_mode: "two_way",
          import_google_events_to_crm: true,
        }],
        teams: [],
        prefs: [],
        calendars: [{
          id: "c",
          name: "Sede",
          owner_id: "r",
          external_connection_id: "conn",
          external_calendar_id: "B",
          external_calendar_name: "Showroom",
          is_active: true,
        }],
      },
    })
  );
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient()}>
        <TeamCalendars userId="u" />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  expect(await screen.findByText("Bidirezionale")).toBeVisible();
  expect(screen.getByText("Responsabile · Responsabile")).toBeVisible();
  fireEvent.click(screen.getByText("Gestisci"));
  expect(screen.getByRole("checkbox", { name: /Showroom/ })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: "Ferie" }));
  fireEvent.change(screen.getByLabelText(/Cosa vedono/), {
    target: { value: "busy_only" },
  });
  fireEvent.change(screen.getByLabelText(/Direzione/), {
    target: { value: "to_google" },
  });
  expect(invoke).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Salva preferenze"));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("google-calendar-auth", {
      body: expect.objectContaining({
        companyId: "company",
        owner: "u",
        connectionId: "conn",
        action: "team-save",
        importAll: false,
        privacy: "busy_only",
        direction: "to_google",
        conflicts: ["C"],
      }),
    })
  );
});
