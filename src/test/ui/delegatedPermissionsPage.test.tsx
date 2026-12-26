import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import SettingsDelegatedPermissions from "@/pages/azienda/settings/SettingsDelegatedPermissions";
import {
  fetchAuthorizationOrganization,
  type AuthorizationOrgPerson,
} from "@/lib/authorization/api";
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: "company" } }),
}));
vi.mock("@/lib/authorization/api", () => ({
  fetchAuthorizationOrganization: vi.fn(),
}));
vi.mock("@/components/users/AuthorizationWorkspace", () => ({
  AuthorizationWorkspace: ({
    userId,
    onDirtyChange,
    onOpenPerson,
  }: {
    userId: string;
    onDirtyChange: (dirty: boolean) => void;
    onOpenPerson: (id: string) => void;
  }) => (
    <div>
      <p>Attività di {userId}</p>
      <button onClick={() => onDirtyChange(true)}>Prepara modifica</button>
      <button onClick={() => onOpenPerson("outside")}>
        Richiesta fuori ramo
      </button>
    </div>
  ),
}));
const person = (id: string, name: string): AuthorizationOrgPerson => ({
  id: "hr-" + id,
  user_id: id,
  nome: name,
  cognome: "Test",
  responsabile_id: "hr-manager",
  mansione: null,
  reparto: null,
  sede_id: null,
});
const fixture = (path = "/azienda/impostazioni/permessi-team") =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { queries: { retry: false, gcTime: 0 } },
        })
      }
    >
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path="/azienda/impostazioni/permessi-team/:userId?"
            element={<SettingsDelegatedPermissions />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchAuthorizationOrganization).mockResolvedValue({
    companyId: "company",
    people: [
      person("one", "Anna"),
      person("two", "Bruno"),
      person("outside", "Carlo"),
    ],
    manageableUserIds: ["one", "two"],
    delegations: [],
    canManageDelegations: false,
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
describe("bounded delegated administration route", () => {
  it("opens only server-confirmed collaborators and does not expose a full user profile", async () => {
    fixture();
    await screen.findByText("Attività di one");
    expect(screen.getByRole("button", { name: "Anna Test" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Bruno Test" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Carlo Test" })).toBeNull();
    expect(
      screen.queryByText(/Password|Sessioni|Blocca accesso|Sicurezza account/),
    ).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Richiesta fuori ramo" }),
    );
    expect(screen.getByText("Attività di one")).toBeVisible();
  });
  it("refuses a manually entered target outside the delegated set", async () => {
    fixture("/azienda/impostazioni/permessi-team/outside");
    await screen.findByText(/Questa persona non rientra/);
    expect(screen.queryByText("Attività di outside")).toBeNull();
  });
  it("keeps unsaved permission changes when navigation is cancelled", async () => {
    const confirmation = vi.spyOn(window, "confirm").mockReturnValue(false);
    fixture();
    await screen.findByText("Attività di one");
    fireEvent.click(screen.getByRole("button", { name: "Prepara modifica" }));
    fireEvent.click(screen.getByRole("button", { name: "Bruno Test" }));
    expect(confirmation).toHaveBeenCalledOnce();
    expect(screen.getByText("Attività di one")).toBeVisible();
    confirmation.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Bruno Test" }));
    await screen.findByText("Attività di two");
  });
  it("offers retry on a failed or revoked delegation without refreshing Auth or reloading", async () => {
    vi.mocked(fetchAuthorizationOrganization).mockRejectedValue(
      new Error("Revoked"),
    );
    fixture();
    await screen.findByRole("alert", {}, { timeout: 3000 });
    expect(screen.getByRole("button", { name: "Riprova" })).toBeVisible();
    expect(screen.queryByText(/Attività di/)).toBeNull();
    const calls = vi.mocked(fetchAuthorizationOrganization).mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    await waitFor(() =>
      expect(fetchAuthorizationOrganization).toHaveBeenCalledTimes(calls + 1),
    );
  });
});
