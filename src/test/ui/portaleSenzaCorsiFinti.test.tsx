import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ corsi: [] as unknown[], leggi: vi.fn(), salva: vi.fn() }));
vi.mock("@/lib/portalLearningApi", async (vero) => ({
  ...(await vero<typeof import("@/lib/portalLearningApi")>()),
  listPortalCourses: m.leggi, listPortalCourseEnrollments: async () => [] as unknown[],
  savePortalCourse: m.salva, logPortalCourseActivity: vi.fn(), savePortalCourseEnrollment: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az", name: "Rossi Costruzioni S.r.l." }, user: { id: "io" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canManagePortal: true, canCreateCourses: true }) }));

import PortalePage, { type PortalePageProps } from "@/pages/azienda/personale/PortalePage";

const corso = { id: "c1", title: "Uso del ponteggio", description: "", area: "sicurezza", audience: "tutti", status: "pubblicato", owner: "", updatedAt: "", enrolled: 0, completion: 0, sourceType: "own",
  modules: [{ id: "m1", title: "Prima di salire", description: "", lessons: 1, duration: "", completedRate: 0 }], assets: [] as unknown[] };
const apri = (props: PortalePageProps) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<PortalePage {...props} />, { wrapper: ({ children }: { children: ReactNode }) => <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter> });
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  m.corsi = [];
  m.leggi.mockReset().mockImplementation(async () => m.corsi);
  m.salva.mockReset().mockResolvedValue(undefined);
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

describe("Portale", () => {
  it.each<[string, PortalePageProps]>([["azienda", { mode: "library" }], ["Superadmin", { portalContext: "admin" }]])("senza corsi non ne inventa e non ne salva: %s", async (_, props) => {
    apri(props);
    await waitFor(() => expect(m.leggi).toHaveBeenCalled());
    await new Promise((ok) => setTimeout(ok, 900));
    expect(m.salva).not.toHaveBeenCalled();
    expect(screen.queryByText(/Sicurezza base in cantiere/)).toBeNull();
  });
  it("nell'azienda mostra i corsi, senza le schede di gestione", async () => {
    m.corsi = [corso];
    apri({ mode: "library" });
    expect((await screen.findAllByText("Uso del ponteggio")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByRole("button", { name: "Nuovo corso" })).toBeNull();
  });
  it("il Superadmin ha ancora corsi, costruzione e pagina utente", async () => {
    m.corsi = [corso];
    apri({ portalContext: "admin" });
    await screen.findAllByText("Uso del ponteggio");
    expect(screen.getAllByRole("tab").map((s) => s.textContent)).toEqual(["Corsi", "Builder", "Pagina utente"]);
    for (const nome of ["Corsi", "Builder", "Pagina utente"]) {
      fireEvent.mouseDown(screen.getByRole("tab", { name: nome }));
      expect(screen.getByRole("tab", { name: nome }).getAttribute("aria-selected")).toBe("true");
      // Nella costruzione il titolo sta in un campo da scrivere: si guarda il contenuto, non solo il testo.
      expect(screen.getByRole("tabpanel").innerHTML).toContain("Uso del ponteggio");
    }
    fireEvent.click(screen.getByRole("button", { name: "Nuovo corso" }));
    await waitFor(() => expect(m.salva).toHaveBeenCalledTimes(1), { timeout: 5000 });
  });
});
