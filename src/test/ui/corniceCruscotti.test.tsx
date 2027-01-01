import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeAll, beforeEach, describe, expect, it, vi, onTestFinished } from "vitest";
import { usePeriodoCruscotti } from "@/lib/cruscotto/periodoCruscotti";

const permessi = vi.hoisted(() => ({ valore: {} as Record<string, boolean> }));
const schermo = vi.hoisted(() => ({ telefono: false }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ visibleAreas: [] as string[], ...permessi.valore }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ role: "company_admin" }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => schermo.telefono }));
const create = vi.hoisted(() => ({ elenco: [] as Array<{ id: string; name: string; icon: string | null; scope?: string; is_owner?: boolean; is_default?: boolean }>, attiva: true, puoCambiarla: true, salvate: [] as unknown[] }));
vi.mock("@/hooks/useFeatureAccess", () => ({ useFeatureAccess: () => ({ isEnabled: create.attiva }) }));
vi.mock("@/hooks/useBlocchiSalvati", async () => {
  const { blocchiStandard } = await import("@/lib/cruscotto/blocchi");
  const schede = { economico: blocchiStandard("economico"), operativo: blocchiStandard("operativo"), marketing: blocchiStandard("marketing"), "call-center": blocchiStandard("call-center") };
  return { useBlocchiSalvati: (id: keyof typeof schede) => schede[id] };
});
vi.mock("@/lib/dashboardBuilder/hooks", () => ({
  useDashboards: (attiva: boolean) => ({ data: attiva ? create.elenco : undefined }),
  useDashboard: (id: string | null) => {
    const d = create.elenco.find((x) => x.id === id);
    return { data: d && { dashboard: { scope: "personal", ...d }, version: { layout: { widgets: [] as unknown[] } }, can_edit: create.puoCambiarla } };
  },
  useSaveDashboard: () => ({ isPending: false, mutateAsync: async (x: unknown) => { create.salvate.push(x); return { dashboard_id: "nata" }; } }),
}));

import CorniceCruscotti from "@/components/dashboard/CorniceCruscotti";
import { FiltriCruscotto } from "@/components/dashboard/PostoFiltri";

const TITOLARE = { isLoading: false, isAdmin: true };
const clienteQuery = new QueryClient();

function Periodo() {
  const { nome, da, a } = usePeriodoCruscotti();
  return <p>periodo: {nome} {da.getDate()}/{da.getMonth() + 1} {a.getDate()}/{a.getMonth() + 1}</p>;
}

const Dove = () => <p>aperta {useLocation().search}</p>;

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
          <Route path="/azienda/cruscotto" element={<Dove />} />
        </Route>
      </Routes>
    </MemoryRouter>
    </QueryClientProvider>,
  );
}
const nomiSchede = () => screen.queryAllByRole("tab").map((s) => s.textContent);

// Il pop-up si carica al clic: a computer carico il primo caricamento supera il secondo di attesa delle prove.
beforeAll(async () => { await import("@/components/dashboard/NuovaDashboard"); }, 60_000);

describe("la cornice comune delle quattro dashboard", () => {
  beforeEach(() => {
    permessi.valore = TITOLARE;
    schermo.telefono = false;
    Object.assign(create, { elenco: [], attiva: true, puoCambiarla: true, salvate: [] });
    window.sessionStorage.clear();
  });

  it("il titolare vede le quattro schede, con accesa quella della pagina", () => {
    apri("/azienda/marketing");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Cruscotto");
    expect(nomiSchede()).toEqual(["Economico", "Operativo", "Marketing", "Call center"]);
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Marketing");
    expect(screen.getByText("pagina marketing")).toBeTruthy();
  });

  it("nella barra ci sono solo i nomi, senza icone (grafica del 24/12/2026)", () => {
    apri("/azienda/marketing");
    expect(screen.getAllByRole("tab").every((s) => !s.querySelector("svg"))).toBe(true);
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
    // Nei primi giorni del mese il 5 e il 9 sono nel futuro e non si scelgono: la prova deve valere tutto l'anno.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-20T10:00:00") });
    onTestFinished(() => { vi.useRealTimers(); });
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

  it("quelle create stanno nella stessa barra; oltre cinque si aprono dall'elenco sotto il titolo", async () => {
    create.elenco = ["Soldi", "Uno", "Due", "Tre", "Quattro", "Cinque"].map((name, i) => ({ id: `c${i}`, name, icon: i === 0 ? "tinta:oro" : null as string | null }));
    apri("/azienda/cruscotto?d=c0");
    expect(nomiSchede().slice(4)).toEqual(["Soldi", "Uno", "Due", "Tre", "Quattro"]);
    const accesa = screen.getByRole("tab", { selected: true });
    expect(accesa.textContent).toBe("Soldi");
    fireEvent.click(screen.getByRole("button", { name: "Tutte le dashboard" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Cinque/ }));
    expect(screen.getByText("aperta ?d=c5")).toBeTruthy();
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Cinque");
  });

  it("sotto il titolo si legge chi la vede, e nell'elenco quale si apre per prima; una di un collega non si può scegliere", async () => {
    create.elenco = [
      { id: "c0", name: "Mia", icon: null, scope: "personal", is_owner: true, is_default: true },
      { id: "c1", name: "Di tutti", icon: null, scope: "company", is_owner: false, is_default: true },
      { id: "c2", name: "Altra mia", icon: null, scope: "company", is_owner: true, is_default: false },
    ];
    apri("/azienda/cruscotto?d=c0");
    const comando = screen.getByRole("button", { name: "Tutte le dashboard" });
    expect(comando.textContent).toBe("La vedi solo tu · si apre per prima");
    fireEvent.click(comando);
    const riga = (nome: RegExp) => within((screen.getAllByRole("button", { name: nome }).find((b) => b.closest("li")) as HTMLElement).closest("li")!);
    await screen.findByText("Create da voi");
    expect(riga(/^Mia/).getByRole("button", { name: "Si apre per prima" }).getAttribute("aria-pressed")).toBe("true");
    expect(riga(/^Di tutti/).getAllByRole("button")).toHaveLength(1);
    expect(riga(/^Di tutti/).getByText("La vede tutta l'azienda · di un collega")).toBeTruthy();
    expect(riga(/^Altra mia/).getByRole("button", { name: "Apri per prima «Altra mia»" })).toBeTruthy();
    // Una sola si apre per prima: finché è la «Mia», quella di partenza si può rimettere.
    expect(screen.getAllByRole("button", { name: /^Apri per prima/ })).toHaveLength(2);
  });

  it("«Nuova» parte da una già pronta, col nome che si vuole, e la apre", async () => {
    apri("/azienda/cruscotto/aziendale");
    fireEvent.click(screen.getByRole("button", { name: "Nuova" }));
    const popup = within(await screen.findByRole("dialog", { name: "Nuova dashboard" }));
    fireEvent.click(popup.getByRole("radio", { name: /^Cantieri/ }));
    expect(popup.getByLabelText("Nome")).toHaveProperty("value", "Cantieri");
    fireEvent.change(popup.getByLabelText("Nome"), { target: { value: "Lunedì mattina" } });
    fireEvent.click(popup.getByRole("button", { name: "Per tutta l'azienda" }));
    fireEvent.click(popup.getByRole("button", { name: "Crea" }));
    expect(await screen.findByText("aperta ?d=nata")).toBeTruthy();
    const [salvata] = create.salvate as Array<{ name: string; scope: string; icon: string; layout: { widgets: Array<{ config: { area?: string } }> } }>;
    expect(salvata).toMatchObject({ name: "Lunedì mattina", scope: "company", icon: "tinta:arancio" });
    expect(new Set(salvata.layout.widgets.map((w) => w.config.area).filter(Boolean))).toEqual(new Set(["operativo", "economico"]));
  });

  it("da vuota si va subito a scegliere cosa metterci", async () => {
    apri("/azienda/marketing");
    fireEvent.click(screen.getByRole("button", { name: "Nuova" }));
    const popup = within(await screen.findByRole("dialog", { name: "Nuova dashboard" }));
    fireEvent.click(popup.getByRole("radio", { name: /^Vuota/ }));
    expect(popup.getByRole("button", { name: "Crea" })).toHaveProperty("disabled", true);
    fireEvent.change(popup.getByLabelText("Nome"), { target: { value: "Mia" } });
    fireEvent.click(popup.getByRole("button", { name: "Crea" }));
    expect(await screen.findByText("aperta ?d=nata&modifica=1")).toBeTruthy();
  });

  it("chi vede solo il marketing crea la sua, senza poterla dare a tutti", async () => {
    permessi.valore = { isLoading: false, isAdmin: false, canViewMarketingDashboard: true };
    apri("/azienda/marketing");
    fireEvent.click(screen.getByRole("button", { name: "Nuova" }));
    const popup = within(await screen.findByRole("dialog", { name: "Nuova dashboard" }));
    expect(popup.getAllByRole("radio").map((r) => r.textContent!.split(/(?=[A-Z])/)[0])).toEqual(["Commerciale", "Vuota"]);
    expect(popup.queryByRole("button", { name: "Per tutta l'azienda" })).toBeNull();
  });

  it("mentre si modifica restano solo i comandi della modifica", () => {
    apri("/azienda/marketing");
    fireEvent.click(screen.getByRole("button", { name: "Modifica" }));
    expect(nomiSchede()).toEqual([]);
    expect(screen.queryByRole("button", { name: "Nuova" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Periodo/ })).toBeNull();
  });

  it("non si crea e non si modifica: dal telefono, in sola lettura, su quella di un altro", () => {
    create.elenco = [{ id: "sua", name: "Sua", icon: null }];
    create.puoCambiarla = false;
    const comandi = () => ["Modifica", "Nuova"].filter((n) => screen.queryByRole("button", { name: n }));
    const prova = (indirizzo: string) => { const { unmount } = apri(indirizzo); const visti = comandi(); unmount(); return visti; };
    expect(prova("/azienda/cruscotto?d=sua")).toEqual(["Nuova"]);
    create.attiva = false;
    expect(prova("/azienda/marketing")).toEqual(["Modifica"]);
    create.attiva = true;
    permessi.valore = { ...TITOLARE, solaLettura: true };
    expect(prova("/azienda/marketing")).toEqual([]);
    permessi.valore = TITOLARE;
    schermo.telefono = true;
    expect(prova("/azienda/marketing")).toEqual([]);
  });
});
