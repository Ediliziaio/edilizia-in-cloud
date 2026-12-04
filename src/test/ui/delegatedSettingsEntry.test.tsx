import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { SettingsLayout } from "@/components/layouts/SettingsLayout";
import { fetchAuthorizationTeamEntry } from "@/lib/authorization/api";

const state = vi.hoisted(() => ({
  company: "first",
  admin: false,
  loading: false,
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "person" },
    effectiveCompany: { id: state.company },
  }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ isAdmin: state.admin, isLoading: state.loading }),
}));
vi.mock("@/hooks/useStatoPiano", () => ({
  useStatoPiano: () => ({ stato: { tuttoVisibile: true } }),
}));
vi.mock("@/lib/authorization/api", () => ({
  fetchAuthorizationTeamEntry: vi.fn(),
}));
const draw = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const app = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/azienda/impostazioni/notifiche"]}>
        <Routes>
          <Route path="/azienda/impostazioni" element={<SettingsLayout />}>
            <Route path="notifiche" element={<p>Contenuto impostazioni</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(app());
  return { ...view, again: () => view.rerender(app()) };
};
beforeEach(() => {
  vi.clearAllMocks();
  state.company = "first";
  state.admin = false;
  state.loading = false;
  vi.mocked(fetchAuthorizationTeamEntry).mockResolvedValue(false);
});
afterEach(cleanup);
it("shows the contextual entry only after a positive server answer", async () => {
  vi.mocked(fetchAuthorizationTeamEntry).mockResolvedValue(true);
  draw();
  expect(
    (
      await screen.findByRole("link", { name: "Permessi del mio team" })
    ).getAttribute("href"),
  ).toBe("/azienda/impostazioni/permessi-team");
  expect(fetchAuthorizationTeamEntry).toHaveBeenCalledWith(
    "first",
    expect.any(AbortSignal),
  );
});
it("does not infer a delegation from being ordinary company staff", async () => {
  draw();
  await waitFor(() => expect(fetchAuthorizationTeamEntry).toHaveBeenCalled());
  expect(
    screen.queryByRole("link", { name: "Permessi del mio team" }),
  ).toBeNull();
  expect(screen.getByText("Contenuto impostazioni")).toBeInTheDocument();
});
it("keeps settings usable after the entry check fails", async () => {
  vi.mocked(fetchAuthorizationTeamEntry).mockRejectedValue(
    new Error("offline"),
  );
  draw();
  await waitFor(() => expect(fetchAuthorizationTeamEntry).toHaveBeenCalled());
  expect(
    screen.queryByRole("link", { name: "Permessi del mio team" }),
  ).toBeNull();
  expect(screen.getByText("Contenuto impostazioni")).toBeInTheDocument();
});
it("does not request a delegated entry for administrators", () => {
  state.admin = true;
  draw();
  expect(fetchAuthorizationTeamEntry).not.toHaveBeenCalled();
});
it("waits for the existing permission bootstrap before querying a delegated entry", () => {
  state.loading = true;
  draw();
  expect(fetchAuthorizationTeamEntry).not.toHaveBeenCalled();
});
it("does not retain another company's contextual entry during a company change", async () => {
  vi.mocked(fetchAuthorizationTeamEntry).mockImplementation(
    async (company) => company === "first",
  );
  const view = draw();
  await screen.findByRole("link", { name: "Permessi del mio team" });
  state.company = "second";
  view.again();
  expect(
    screen.queryByRole("link", { name: "Permessi del mio team" }),
  ).toBeNull();
  await waitFor(() =>
    expect(fetchAuthorizationTeamEntry).toHaveBeenCalledWith(
      "second",
      expect.any(AbortSignal),
    ),
  );
});
