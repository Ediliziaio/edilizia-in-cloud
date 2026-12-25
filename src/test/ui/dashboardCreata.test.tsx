/** Una dashboard creata: si apre, dice perché non si apre, e salvata senza toccare i riquadri resta identica. */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  dettaglio: {} as Record<string, unknown>, elenco: {} as Record<string, unknown>, salvate: [] as Array<Record<string, unknown>>, riprova: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ role: "company_admin" }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false, isAdmin: true, visibleAreas: [] as string[] }) }));
vi.mock("@/hooks/useFeatureAccess", () => ({ useFeatureAccess: () => ({ isEnabled: true }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/components/dashboard/AreeInUso", () => ({ AreeInUso: ({ children }: { children: (a: unknown) => unknown }) => <>{children({ pronte: {}, metriche: {}, inArrivo: () => false })}</> }));
vi.mock("@/lib/dashboardBuilder/hooks", () => ({
  useDashboards: (attiva: boolean) => (attiva ? m.elenco : { data: undefined, isLoading: false }),
  useDashboard: () => ({ isLoading: false, isFetching: false, refetch: m.riprova, ...m.dettaglio }),
  useSaveDashboard: () => ({ isPending: false, mutateAsync: async (x: Record<string, unknown>) => { m.salvate.push(x); return { dashboard_id: "d1" }; } }),
}));
import DashboardCreata from "@/pages/azienda/DashboardCreata";

// Com'è uscita dal costruttore vecchio: misure strane, campi che oggi non si usano, tipi che non si conoscono.
const LAYOUT = {
  widgets: [
    { id: "a", type: "kpi_card", x: 3, y: 0, w: 3, h: 2, config: { metric: "leads_new", title: "I lead", compareTo: "prev_period", vecchio: { x: 1 } } },
    { id: "b", type: "kpi_card", x: 0, y: 0, w: 5, h: 3, config: { metric: "contracts_value" } },
    { id: "c", type: "chart_bar", x: 0, y: 7, w: 4, h: 9, config: { metric: "customers_top", breakdown: "customer" }, extra: true },
    { id: "z", type: "di_un_altro_tempo", x: 0, y: 30, w: 12, h: 1, config: {} },
  ],
  globalFilters: { period: "last_90_days", altro: ["tenuto"] }, versione: 3,
};
const COPIA = JSON.stringify(LAYOUT);
const dash = (altro: object = {}) => ({ data: { dashboard: { id: "d1", name: "Riunione", scope: "role:commerciale", icon: "tinta:oro", ...altro }, version: { version: 4, layout: LAYOUT }, can_edit: true } });

const Dove = () => <p>sono in {useLocation().pathname}{useLocation().search}</p>;
const apri = (indirizzo: string) => render(
  <MemoryRouter initialEntries={[indirizzo]}>
    <Routes>
      <Route path="/azienda/cruscotto" element={<><DashboardCreata /><Dove /></>} />
      <Route path="*" element={<Dove />} />
    </Routes>
  </MemoryRouter>,
);
beforeEach(() => { m.dettaglio = {}; m.elenco = { data: [], isLoading: false }; m.salvate = []; m.riprova.mockClear(); });
afterEach(cleanup);

describe("salvare senza toccare i riquadri", () => {
  it("il disegno torna com'era, carattere per carattere, e resta di chi era", async () => {
    m.dettaglio = dash();
    apri("/azienda/cruscotto?d=d1&modifica=1");
    // Senza cambiare niente non c'è nemmeno da salvare.
    expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: "Nome" }), { target: { value: "Riunione del lunedì" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(m.salvate).toHaveLength(1));
    expect(JSON.stringify(m.salvate[0].layout)).toBe(COPIA);
    expect(m.salvate[0]).toMatchObject({ dashboardId: "d1", name: "Riunione del lunedì", scope: "role:commerciale" });
  });

  it("anche dopo una mossa annullata; cambiando un riquadro, il resto del disegno resta", async () => {
    m.dettaglio = dash();
    apri("/azienda/cruscotto?d=d1&modifica=1");
    fireEvent.click(screen.getAllByRole("button", { name: "Togli" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Annulla l'ultima mossa" }));
    expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
    fireEvent.click(screen.getAllByRole("button", { name: "Togli" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(m.salvate).toHaveLength(1));
    expect(m.salvate[0].layout).toMatchObject({ globalFilters: LAYOUT.globalFilters, versione: 3 });
  });
});

describe("quando non si apre dice perché", () => {
  it("non condivisa, eliminata, non letta: tre cose diverse", () => {
    m.dettaglio = { error: { code: "42501" } };
    apri("/azienda/cruscotto?d=d1");
    expect(screen.getByText(/non è condivisa con te/)).toBeInTheDocument();
    cleanup();
    m.dettaglio = { error: { code: "22023" } };
    apri("/azienda/cruscotto?d=d1");
    expect(screen.getByText(/è stata eliminata/)).toBeInTheDocument();
    cleanup();
    m.dettaglio = { error: new Error("rete") };
    apri("/azienda/cruscotto?d=d1");
    expect(screen.getByText(/non è andato perso/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    expect(m.riprova).toHaveBeenCalled();
  });
});

describe("entrando nel Cruscotto", () => {
  it("si apre la propria predefinita; senza, o se l'elenco non si legge, la pronta di partenza", () => {
    m.dettaglio = dash();
    m.elenco = { data: [{ id: "x", is_default: true, is_owner: false }, { id: "d1", is_default: true, is_owner: true }], isLoading: false };
    apri("/azienda/cruscotto");
    expect(screen.getByText("sono in /azienda/cruscotto?d=d1")).toBeInTheDocument();
    cleanup();
    m.elenco = { data: undefined, isLoading: false, isError: true };
    apri("/azienda/cruscotto");
    expect(screen.getByText(/^sono in \/azienda/).textContent).not.toContain("?d=");
  });
});
