// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SettingsTeams from "@/pages/azienda/settings/SettingsTeams";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));

afterEach(cleanup);

function mostraTeam() {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(["teams", "demo"], [{ id: "1", name: "Nord" }, { id: "2", name: "Sud" }]);
  client.setQueryData(["team-members", "demo"], []);
  client.setQueryData(["company-profiles-for-teams", "demo"], []);
  render(<QueryClientProvider client={client}><SettingsTeams /></QueryClientProvider>);
}

it("distingue la modifica di ciascun team e apre il modulo della scheda scelta", () => {
  mostraTeam();
  expect(screen.getByRole("button", { name: "Modifica team Nord" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Modifica team Sud" }));
  expect(within(screen.getByRole("dialog")).getByDisplayValue("Sud")).toBeVisible();
});

it("distingue i cestini e chiede conferma per il team indicato", () => {
  mostraTeam();
  expect(screen.getByRole("button", { name: "Elimina team Sud" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Elimina team Nord" }));
  const dialog = screen.getByRole("alertdialog");
  expect(dialog).toHaveTextContent('Vuoi eliminare il team "Nord"?');
  fireEvent.click(within(dialog).getByRole("button", { name: "Annulla" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
});
