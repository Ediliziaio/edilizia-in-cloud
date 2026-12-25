import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { OrderWorkspaceNav } from "@/components/orders/OrderWorkspaceNav";
import { OrderDisclosure } from "@/components/orders/OrderDisclosure";
import { useOrderDetailNavigation } from "@/hooks/useOrderDetailNavigation";
import { ECONOMIA_VIEWS, MATERIALI_VIEWS } from "@/lib/orders/detailNavigation";
// Etichetta e descrizione si leggono dall'elenco vero: rinominare una vista non
// deve far cadere il test. Il 25/11 cercava «Incassi» mentre la voce si chiamava
// già «Fatture e Incassi», e il rosso è rimasto lì senza avvisare di niente.
const vista = (value: typeof ECONOMIA_VIEWS[number]["value"]) =>
  ECONOMIA_VIEWS.find((v) => v.value === value)!;
const device = vi.hoisted(() => ({ mobile: false }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => device.mobile }));

function Harness() {
  const { activeTab, activeEconomiaView, activeMaterialiView, navigateTo } = useOrderDetailNavigation(true);
  const location = useLocation();
  const navigate = useNavigate();
  return <>
    <output>{location.search}{location.hash}</output>
    <button onClick={() => navigate(-1)}>Indietro</button>
    {activeTab === "finanza" && <div id="economia-workspace">
      <OrderWorkspaceNav label="Viste economiche" views={ECONOMIA_VIEWS} value={activeEconomiaView} onChange={economiaView => navigateTo({ tab: "finanza", economiaView })} />
      {/* Dal 28/10 «Varianti, SAL e documenti» sono tre viste: i SAL hanno la loro, come in OrderDetail. */}
      {activeEconomiaView === "sal" && <OrderDisclosure id="section-sal" title="SAL" description="Avanzamento"><p>Verbali SAL</p></OrderDisclosure>}
    </div>}
    {activeTab === "articoli" && <div id="materiali-workspace">
      <OrderWorkspaceNav label="Viste dei materiali" views={MATERIALI_VIEWS} value={activeMaterialiView} onChange={materialiView => navigateTo({ tab: "articoli", materialiView })} />
    </div>}
  </>;
}
const mount = (query: string) => render(<MemoryRouter initialEntries={[`/azienda/ordini/test${query}`]}><Harness /></MemoryRouter>);
beforeEach(() => Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() }));
afterEach(() => { cleanup(); device.mobile = false; });

describe("Viste materiali ed economia", () => {
  it("su mobile le sezioni si toccano direttamente e mantengono URL e cronologia", () => {
    device.mobile = true;
    mount("?tab=finanza&vista_economia=margini");
    fireEvent.click(screen.getByRole("button", { name: vista("pagamenti").label }));
    expect(screen.getByRole("button", { name: vista("pagamenti").label })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("status")).toHaveTextContent("vista_economia=pagamenti");
    fireEvent.click(screen.getByRole("button", { name: "Indietro" }));
    expect(screen.getByRole("button", { name: vista("margini").label })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByText(ECONOMIA_VIEWS[0].description)).not.toBeInTheDocument();
  });
  it("su mobile la griglia mostra tutte le sezioni col numero e porta a quella scelta", async () => {
    device.mobile = true;
    const cambia = vi.fn();
    render(<OrderWorkspaceNav label="Viste dei materiali" views={MATERIALI_VIEWS} value="articoli" onChange={cambia} counts={{ articoli: 7, acquisti: null }} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Tutte le sezioni" }), { key: "Enter" });
    expect(await screen.findAllByRole("menuitem")).toHaveLength(MATERIALI_VIEWS.length);
    expect(screen.getByRole("menuitem", { name: /Articoli e misure.*7/ })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("menuitem", { name: "Magazzino e seriali" }));
    expect(cambia).toHaveBeenCalledWith("magazzino");
  });
  it("su mobile con tre sezioni o meno la griglia non serve", () => {
    device.mobile = true;
    render(<OrderWorkspaceNav label="Viste dei materiali" views={MATERIALI_VIEWS.slice(0, 3)} value="articoli" onChange={() => {}} />);
    expect(screen.queryByRole("button", { name: "Tutte le sezioni" })).not.toBeInTheDocument();
  });
  it("mantiene selezione, descrizione e cronologia economica", () => {
    mount("?tab=finanza");
    fireEvent.click(screen.getByRole("button", { name: vista("pagamenti").label }));
    expect(screen.getByRole("button", { name: vista("pagamenti").label })).toHaveAttribute("aria-current", "page");
    expect(screen.getByText(vista("pagamenti").description)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Indietro" }));
    expect(screen.getByRole("button", { name: vista("margini").label })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: vista("varianti").label }));
    expect(screen.getByText(vista("varianti").description)).toBeVisible();
  });
  it("mostra il numero accanto alla vista solo se maggiore di zero", () => {
    render(<OrderWorkspaceNav label="Viste dei materiali" views={MATERIALI_VIEWS} value="articoli" onChange={() => {}} counts={{ articoli: 7, acquisti: 0 }} />);
    expect(screen.getByRole("button", { name: /Articoli e misure.*7/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ordini d’acquisto" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Magazzino e seriali" })).toBeInTheDocument();
  });
  it("il collegamento SAL apre la vista documenti e il dettaglio senza click aggiuntivi", async () => {
    mount("?tab=articoli&vista_economia=margini#section-sal");
    expect(screen.getByRole("button", { name: "SAL al cliente" })).toHaveAttribute("aria-current", "page");
    await waitFor(() => expect(screen.getByText("Verbali SAL")).toBeVisible());
    fireEvent.click(screen.getByRole("button", { name: "Margini e costi" }));
    expect(screen.queryByText("Verbali SAL")).not.toBeInTheDocument();
  });
  it("anche una sezione query legacy apre gli acquisti e si può abbandonare", () => {
    mount("?tab=finanza&section=section-acquisti");
    expect(screen.getByRole("button", { name: "Ordini d’acquisto" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "Magazzino e seriali" }));
    expect(screen.getByRole("button", { name: "Magazzino e seriali" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("status")).not.toHaveTextContent("section=");
  });
});
