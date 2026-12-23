import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePeriodoCruscotti } from "@/lib/cruscotto/periodoCruscotti";

const permessi = vi.hoisted(() => ({ valore: {} as Record<string, boolean> }));
const schermo = vi.hoisted(() => ({ telefono: false }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => permessi.valore }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => schermo.telefono }));
vi.mock("@/lib/dashboardBuilder/hooks", () => ({ useDashboards: () => ({ data: [] as unknown[], isLoading: false, error: null as unknown }) }));

import CorniceCruscotti from "@/components/dashboard/CorniceCruscotti";
import { FiltriCruscotto } from "@/components/dashboard/PostoFiltri";

const TITOLARE = { isLoading: false, isAdmin: true };
const clienteQuery = new QueryClient();

function Periodo() {
  const { nome, da, a } = usePeriodoCruscotti();
  return <p>periodo: {nome} {da.getDate()}/{da.getMonth() + 1} {a.getDate()}/{a.getMonth() + 1}</p>;
}

function apri(indirizzo: string) {
  return render(
    <QueryClientProvider client={clienteQuery}>
    <MemoryRouter initialEntries={[indirizzo]}>
      <Routes>
        <Route element={<CorniceCruscotti />}>
          <Route path="/azienda" element={<p>pagina operativa</p>} />
          <Route path="/azienda/cruscotto/aziendale" element={<><p>pagina economica</p><Periodo /></>} />
          <Route path="/azienda/marketing" element={<><p>pagina marketing</p><Periodo /><FiltriCruscotto><button type="button">Tutti i commerciali</button></FiltriCruscotto></>} />
          <Route path="/azienda/call-center" element={<p>pagina call center</p>} />
        </Route>
      </Routes>
    </MemoryRouter>
    </QueryClientProvider>,
  );
}
const nomiSchede = () => screen.queryAllByRole("tab").map((s) => s.textContent);

describe("la cornice comune delle quattro dashboard", () => {
  beforeEach(() => {
    permessi.valore = TITOLARE;
    schermo.telefono = false;
    window.sessionStorage.clear();
  });

  it("il titolare vede le quattro schede, con accesa quella della pagina", () => {
    apri("/azienda/marketing");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Cruscotto");
    expect(nomiSchede()).toEqual(["Economico", "Operativo", "Marketing", "Call center"]);
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Marketing");
    expect(screen.getByText("pagina marketing")).toBeTruthy();
  });

  it("chi ha solo alcuni permessi vede solo le sue schede", () => {
    permessi.valore = { isLoading: false, isAdmin: false, canViewDashboard: true, canViewCallcenterDashboard: true };
    apri("/azienda");
    expect(nomiSchede()).toEqual(["Operativo", "Call center"]);
  });

  it("con una scheda sola la barra non serve", () => {
    permessi.valore = { isLoading: false, isAdmin: false, canViewCallcenterDashboard: true };
    apri("/azienda/call-center");
    expect(nomiSchede()).toEqual([]);
    expect(screen.getByText("pagina call center")).toBeTruthy();
  });

  it("dal telefono la scheda Operativo non c'è: lì /azienda porta alle Attività", () => {
    schermo.telefono = true;
    apri("/azienda/marketing");
    expect(nomiSchede()).toEqual(["Economico", "Marketing", "Call center"]);
  });

  it("cambiando scheda cambia la pagina, titolo e barra restano gli stessi", () => {
    apri("/azienda/marketing");
    const titolo = screen.getByRole("heading", { level: 1 });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Economico" }), { button: 0 });
    expect(screen.getByText("pagina economica")).toBeTruthy();
    expect(screen.queryByText("pagina marketing")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toBe(titolo);
  });

  it("il periodo scelto in una scheda vale nell'altra", () => {
    apri("/azienda/marketing");
    fireEvent.click(screen.getByRole("button", { name: /Periodo/ }));
    fireEvent.click(screen.getByRole("button", { name: "Questo mese" }));
    expect(screen.getByText(/^periodo: Questo mese 1\//)).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Economico" }), { button: 0 });
    expect(screen.getByText(/^periodo: Questo mese 1\//)).toBeTruthy();
  });

  it("dal calendario il periodo parte solo quando ci sono tutti e due i giorni", () => {
    apri("/azienda/marketing");
    fireEvent.click(screen.getByRole("button", { name: /Periodo/ }));
    const mese = within(screen.getAllByRole("grid")[0]);
    const giorno = (n: string) => mese.getAllByRole("button").find((b) => b.textContent?.trim() === n && !b.closest("[data-outside]"))!;
    fireEvent.click(giorno("5"));
    expect(screen.queryByText(/^periodo: Personalizzato/)).toBeNull();
    fireEvent.click(giorno("9"));
    expect(screen.getByText(/^periodo: Personalizzato 5\/\d+ 9\/\d+$/)).toBeTruthy();
  });

  it("i filtri di una pagina stanno nella testata, accanto al periodo, e se ne vanno con lei", () => {
    apri("/azienda/marketing");
    const testata = within(screen.getByRole("banner"));
    expect(testata.getByRole("button", { name: "Tutti i commerciali" })).toBeTruthy();
    expect(testata.getByRole("button", { name: /Periodo/ })).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Economico" }), { button: 0 });
    expect(screen.queryByRole("button", { name: "Tutti i commerciali" })).toBeNull();
  });

  it("«Aggiorna i dati» rilegge quello che la pagina sta mostrando, su tutte le schede", async () => {
    const rileggi = vi.spyOn(clienteQuery, "refetchQueries");
    apri("/azienda/marketing");
    fireEvent.keyDown(screen.getByRole("button", { name: "Altro" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Aggiorna i dati" }));
    expect(rileggi).toHaveBeenCalledWith({ type: "active" });
  });

  it("dove il periodo non c'entra il comando non c'è", () => {
    apri("/azienda");
    expect(screen.queryByRole("button", { name: /Periodo/ })).toBeNull();
  });

  it("finché non si sanno i permessi non mostra né titolo né schede", () => {
    permessi.valore = { isLoading: true };
    apri("/azienda");
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(nomiSchede()).toEqual([]);
  });
});
