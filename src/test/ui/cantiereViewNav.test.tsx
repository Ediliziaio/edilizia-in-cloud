import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { CantiereViewNav } from "@/components/orders/CantiereViewNav";
import { useOrderDetailNavigation } from "@/hooks/useOrderDetailNavigation";
import { CANTIERE_VIEWS } from "@/lib/orders/detailNavigation";
import { apriMenu, scegliNelMenu, setupRadixMenus } from "@/test/helpers/radixMenus";

setupRadixMenus();

const device = vi.hoisted(() => ({mobile:false}));
vi.mock("@/hooks/use-mobile", () => ({useIsMobile: () => device.mobile}));

const scrollIntoView = vi.fn();
function Harness() {
  const { activeCantiereView, navigateTo } = useOrderDetailNavigation(true);
  const location = useLocation();
  const navigate = useNavigate();
  return <div id="cantiere-workspace">
    <output aria-label="URL corrente">{location.search}{location.hash}</output>
    <button onClick={() => navigate(-1)}>Indietro</button>
    <CantiereViewNav value={activeCantiereView} onChange={cantiereView => navigateTo({ tab: "cantiere", cantiereView })} />
    <h2>Contenuto {activeCantiereView}</h2>
    {activeCantiereView === "diario" && <details id="section-diario"><summary>Storico</summary><p>Eventi economici</p></details>}
  </div>;
}
function mount(search = "?tab=cantiere") {
  return render(<MemoryRouter initialEntries={[`/azienda/ordini/test${search}`]}><Harness /></MemoryRouter>);
}
beforeEach(() => {
  device.mobile = false;
  scrollIntoView.mockClear();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
});
afterEach(cleanup);
describe("viste del cantiere", () => {
  it("la vista Giornale lavori si apre dall'indirizzo e sparisce a chi non può vederla", () => {
    mount("?tab=cantiere&vista_cantiere=giornale");
    expect(screen.getByRole("heading")).toHaveTextContent("Contenuto giornale");
    expect(screen.getByRole("button", { name: /Giornale lavori/ })).toBeInTheDocument();
    cleanup();
    render(<MemoryRouter><CantiereViewNav value="diario" onChange={() => undefined} nascoste={new Set(["giornale"])} /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: /Giornale lavori/ })).not.toBeInTheDocument();
  });
  it.each([false, true])("apre Rilievi e sopralluoghi nella posizione corretta, anche con link vecchi, mobile=%s", async mobile => {
    device.mobile = mobile;
    mount("?tab=cantiere&vista_cantiere=ufficio#section-sopralluoghi");
    expect(screen.getByRole("heading")).toHaveTextContent("Contenuto sopralluoghi");
    if (mobile) await apriMenu("Viste del cantiere");
    const controls = mobile ? screen.getAllByRole("option") : screen.getByRole("navigation",{name:"Viste del cantiere"}).querySelectorAll("button");
    const cron = CANTIERE_VIEWS.findIndex(view => view.value === "cronoprogramma");
    expect(controls[cron+1]).toHaveTextContent("Rilievi e sopralluoghi");
    // L'etichetta si legge dall'elenco vero: la vista «ufficio» si è chiamata
    // «Ufficio» e poi «Attività», e il test non deve cadere per un nome.
    const ufficio = CANTIERE_VIEWS.find(view => view.value === "ufficio")!.label;
    if (mobile) fireEvent.click(screen.getByRole("option", { name: ufficio }));
    else fireEvent.click(screen.getByRole("button",{name:ufficio}));
    expect(screen.getByLabelText("URL corrente").textContent).not.toContain("#");
    if (mobile) await scegliNelMenu("Viste del cantiere", "Rilievi e sopralluoghi");
    else fireEvent.click(screen.getByRole("button",{name:"Rilievi e sopralluoghi"}));
    expect(screen.getByRole("heading")).toHaveTextContent("Contenuto sopralluoghi");
    fireEvent.click(screen.getByRole("button", {name:"Indietro"}));
    expect(screen.getByRole("heading")).toHaveTextContent("Contenuto ufficio");
  });
  it("gli stessi pulsanti su desktop e mobile controllano vista e cronologia", () => {
    mount("?tab=cantiere&from=agenda");
    fireEvent.click(screen.getByRole("button", { name: "Ore e persone" }));
    expect(screen.getByRole("heading")).toHaveTextContent("Contenuto squadra");
    expect(screen.getByRole("button", { name: "Ore e persone" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "Consegna e assistenza" }));
    expect(screen.getByRole("heading")).toHaveTextContent("Contenuto collaudo");
    expect(screen.getByLabelText("URL corrente")).toHaveTextContent("from=agenda&vista_cantiere=collaudo");
    fireEvent.click(screen.getByRole("button", { name: "Indietro" }));
    expect(screen.getByRole("button", { name: "Ore e persone" })).toHaveAttribute("aria-current", "page");
  });
  it("un collegamento diretto prevale sulla vista memorizzata e apre i dettagli", async () => {
    mount("?tab=cantiere&vista_cantiere=squadra#section-diario");
    expect(screen.getByRole("button", { name: "Rapportini" })).toHaveAttribute("aria-current", "page");
    await waitFor(() => expect(screen.getByText("Eventi economici")).toBeVisible());
    fireEvent.click(screen.getByRole("button", { name: "Lavorazioni" }));
    expect(screen.getByLabelText("URL corrente").textContent).not.toContain("#");
    expect(screen.getByRole("button", { name: "Lavorazioni" })).toHaveAttribute("aria-current", "page");
  });
  it("una vista esplicita scorre al workspace e una sconosciuta usa Lavorazioni", async () => {
    mount("?tab=cantiere&vista_cantiere=inesistente");
    expect(screen.getByRole("button", { name: "Lavorazioni" })).toHaveAttribute("aria-current", "page");
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
    expect(scrollIntoView.mock.instances.at(-1)).toBe(document.getElementById("cantiere-workspace"));
  });
  it("passando da una sotto-scheda all'altra la pagina resta dov'è (23/12/2026)", async () => {
    mount("?tab=cantiere");
    for (const nome of ["Ore e persone", "Rapportini", "Lavorazioni"]) {
      fireEvent.click(screen.getByRole("button", { name: nome }));
      await act(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
    }
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});
