import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ corsi: [] as unknown[], iscrizioni: [] as unknown[], scheda: { data: null as unknown, error: null as unknown }, gestisce: false }));
vi.mock("@/lib/portalLearningApi", async (vero) => ({
  ...(await vero<typeof import("@/lib/portalLearningApi")>()),
  listPortalCourses: async () => m.corsi, listPortalCourseEnrollments: async () => m.iscrizioni,
  logPortalCourseActivity: vi.fn(), savePortalCourseEnrollment: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "az" }, user: { id: "io" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canManagePortal: m.gestisce, canCreateCourses: m.gestisce }) }));
vi.mock("@/integrations/supabase/client", () => {
  const q = { select: () => q, eq: () => q, limit: () => q, maybeSingle: async () => m.scheda };
  return { supabase: { from: () => q } };
});

import FormazioneDipendente from "@/pages/azienda/formazione/FormazioneDipendente";

const corso = (id: string, title: string, audience: string, extra = {}) => ({
  id, title, description: "", area: "tecnica", audience, status: "pubblicato", owner: "", updatedAt: "", enrolled: 0, completion: 0,
  modules: [{ id: "m1", title: "Primo modulo", description: "", lessons: 1, duration: "", completedRate: 0 }], assets: [] as unknown[], ...extra,
});
const apri = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<FormazioneDipendente />, { wrapper: ({ children }: { children: ReactNode }) => <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter> });
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Object.assign(m, { corsi: [corso("a", "Per operai", "operai"), corso("b", "Per ufficio", "ufficio"), corso("c", "Per tutti", "tutti")], iscrizioni: [], scheda: { data: { mansione: "Muratore", reparto: null }, error: null }, gestisce: false });
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

describe("La mia formazione · per chi è il corso", () => {
  it("un operaio non vede i corsi dell'ufficio, a meno che non gli siano stati dati", async () => {
    apri();
    expect(await screen.findByRole("heading", { name: "Per operai" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Per tutti" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Per ufficio" })).toBeNull();
    cleanup();
    m.iscrizioni = [{ courseId: "b", userId: "io", status: "assegnato", progressPercent: 0, assignedBy: "capo" }];
    apri();
    expect(await screen.findByRole("heading", { name: "Per ufficio" })).toBeTruthy();
  });
  it("se la mansione manca o non si riesce a leggere, li vede tutti come prima", async () => {
    const schede: Array<{ data: unknown; error: unknown }> = [{ data: null, error: null }, { data: { mansione: "Jolly", reparto: null }, error: null }, { data: null, error: new Error("rete") }];
    for (const scheda of schede) {
      m.scheda = scheda;
      apri();
      expect(await screen.findByRole("heading", { name: "Per ufficio" })).toBeTruthy();
      expect(screen.getByRole("heading", { name: "Per operai" })).toBeTruthy();
      cleanup();
    }
  });
  it("chi gestisce i corsi li vede tutti", async () => {
    m.gestisce = true;
    apri();
    expect(await screen.findByRole("heading", { name: "Per ufficio" })).toBeTruthy();
  });
});

describe("La mia formazione · aprire i contenuti", () => {
  it("una procedura scritta nel corso si legge, anche fuori dai moduli", async () => {
    m.corsi = [corso("a", "Per tutti", "tutti", { assets: [
      { id: "x", title: "Prima di salire", type: "procedura", duration: "", moduleId: "m1", content: "Controlla i parapetti" },
      { id: "y", title: "Numeri utili", type: "pdf", duration: "3 pagine", content: "Emergenze: 112" },
    ] })];
    apri();
    fireEvent.click(await screen.findByRole("heading", { name: "Per tutti" }));
    fireEvent.click(await screen.findByText("Numeri utili"));
    expect(await screen.findByText("Emergenze: 112")).toBeTruthy();
    expect(screen.queryByText(/3 pagine/)).toBeNull();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    if (!screen.queryByText("Prima di salire")) fireEvent.click(screen.getByText("Primo modulo"));
    fireEvent.click(await screen.findByText("Prima di salire"));
    expect(await screen.findByText("Controlla i parapetti")).toBeTruthy();
  });
});
