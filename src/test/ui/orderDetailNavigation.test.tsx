import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { OrderDetailNavigation } from "@/components/orders/OrderDetailNavigation";
import { useOrderDetailNavigation } from "@/hooks/useOrderDetailNavigation";
import { isOrderDetailTab } from "@/lib/orders/detailNavigation";

const scrollIntoView = vi.fn();

function Harness({ initiallyReady = true }: { initiallyReady?: boolean }) {
  const [ready, setReady] = useState(initiallyReady);
  const { activeTab, navigateTo } = useOrderDetailNavigation(ready);
  const location = useLocation();
  const navigate = useNavigate();
  return <>
    <output aria-label="URL corrente">{location.pathname}{location.search}{location.hash}</output>
    <button onClick={() => navigate(-1)}>Indietro</button>
    <button onClick={() => navigate(1)}>Avanti</button>
    <button onClick={() => setReady(true)}>Carica commessa</button>
    <button onClick={() => navigateTo({ tab: "finanza", section: "section-pagamenti" })}>Registra incasso</button>
    <button onClick={() => navigateTo({ tab: "panoramica", section: "section-pianificazione" })}>Pianifica</button>
    {ready && <div id="order-detail-overview">
      <h2>Testata comune</h2>
      <details><summary>Stato</summary><div id="section-stato">Storico</div></details>
      <Tabs value={activeTab} onValueChange={value => isOrderDetailTab(value) && navigateTo({ tab: value })}>
      <OrderDetailNavigation selected={activeTab} />
      <TabsContent value="panoramica">
        <h2>Riepilogo</h2>
        <details><summary>Note</summary><div id="section-note">Strumenti</div></details>
        <details><summary>Calendario</summary><div id="section-pianificazione">Date e appuntamenti</div></details>
      </TabsContent>
      <TabsContent value="cantiere">
        <div id="cantiere-workspace">Viste del cantiere</div>
        <h2>Lavorazioni</h2><div id="section-rapportini">Rapportini</div>
      </TabsContent>
      <TabsContent value="articoli"><h2>Materiali</h2></TabsContent>
      <TabsContent value="finanza"><h2>Economia</h2><div id="section-pagamenti">Rate e incassi</div><details><summary id="section-sal">Verbali SAL</summary><p>Dettaglio SAL</p></details></TabsContent>
    </Tabs></div>}
  </>;
}

function mount(search = "", ready = true) {
  return render(<MemoryRouter initialEntries={[`/azienda/ordini/test${search}`]}>
    <Harness initiallyReady={ready} />
  </MemoryRouter>);
}

function selectTab(name: string) {
  fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0, ctrlKey: false });
}

beforeEach(() => {
  scrollIntoView.mockClear();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("navigazione commessa reale (Radix + React Router)", () => {
  it("presenta le cinque aree, compresa Costi e Fatture Fornitori", () => {
    mount();
    expect(screen.getAllByRole("tab")).toHaveLength(5);
    expect(screen.getByRole("tab", { name: "Costi e Fatture Fornitori" })).toBeVisible();
    expect(screen.getByRole("tablist", { name: "Aree della commessa" })).toBeVisible();
    expect(screen.getByRole("tab", { name: "Panoramica" })).toHaveAttribute("aria-selected", "true");
  });

  it("cambia pannello, conserva gli altri parametri e supporta Indietro/Avanti", async () => {
    mount("?from=agenda");
    selectTab("Cantiere");
    expect(screen.getByRole("heading", { name: "Lavorazioni" })).toBeVisible();
    expect(screen.getByLabelText("URL corrente")).toHaveTextContent("?from=agenda&tab=cantiere");
    selectTab("Articoli e Materiali");
    expect(screen.getByRole("heading", { name: "Materiali" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Indietro" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Cantiere" })).toHaveAttribute("aria-selected", "true"));
    fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Articoli e Materiali" })).toHaveAttribute("aria-selected", "true"));
  });

  it.each([
    ["campo", "Cantiere", "Rapportini"],
    ["sal", "Economia, Pagamenti e SAL", "Verbali SAL"],
    ["stato", "Panoramica", "Storico"],
    ["altro", "Panoramica", "Strumenti"],
  ])("recupera il vecchio link %s e apre la sezione corretta", async (legacy, tab, content) => {
    mount(`?tab=${legacy}`);
    expect(screen.getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect(screen.getByText(content, { exact: true })).toBeVisible());
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
  });

  it("attende il caricamento della commessa prima di aprire e scorrere un link", async () => {
    mount("?tab=stato", false);
    expect(scrollIntoView).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Carica commessa" }));
    await waitFor(() => expect(screen.getByText("Storico")).toBeVisible());
    expect(scrollIntoView).toHaveBeenCalled();
  });

  it("apre i dettagli del calendario da un'azione e azzera l'ancora al cambio area", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Pianifica" }));
    await waitFor(() => expect(screen.getByText("Date e appuntamenti")).toBeVisible());
    selectTab("Economia, Pagamenti e SAL");
    expect(screen.getByLabelText("URL corrente")).toHaveTextContent("/azienda/ordini/test?tab=finanza");
    expect(screen.getByLabelText("URL corrente").textContent).not.toContain("#");
  });

  it("Registra incasso raggiunge i pagamenti senza mutazioni", async () => {
    mount("?from=agenda");
    fireEvent.click(screen.getByRole("button", { name: "Registra incasso" }));
    expect(screen.getByText("Rate e incassi")).toBeVisible();
    expect(screen.getByLabelText("URL corrente")).toHaveTextContent("?from=agenda&tab=finanza#section-pagamenti");
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
  });

  it("se la pagina si allunga dopo l'arrivo riporta alla sezione, finché chi guarda non tocca niente", async () => {
    let cambia = () => {};
    vi.stubGlobal("ResizeObserver", class { constructor(f: () => void) { cambia = f; } observe() {} unobserve() {} disconnect() {} });
    try {
      mount("?from=agenda");
      fireEvent.click(screen.getByRole("button", { name: "Registra incasso" }));
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
      const area = document.getElementById("order-detail-sections")!.parentElement!;
      const altezza = vi.spyOn(area, "getBoundingClientRect");
      altezza.mockReturnValue({ height: 900 } as DOMRect); cambia();
      expect(scrollIntoView).toHaveBeenCalledTimes(2);
      cambia(); // stessa altezza: non si muove niente
      expect(scrollIntoView).toHaveBeenCalledTimes(2);
    } finally { vi.unstubAllGlobals(); }
  });

  it("non forza lo scroll all'apertura senza destinazione esplicita", async () => {
    mount();
    await act(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  /** `top` è dove comincia il contenuto delle schede rispetto allo schermo: negativo = la pagina è scesa oltre l'inizio. */
  function contenutoA(top: number) {
    vi.spyOn(document.getElementById("order-detail-sections")!, "getBoundingClientRect").mockReturnValue({ bottom: 64 } as DOMRect);
    for (const pannello of document.querySelectorAll('[role="tabpanel"]')) {
      vi.spyOn(pannello, "getBoundingClientRect").mockReturnValue({ top } as DOMRect);
    }
  }

  it("al cambio scheda non riporta la pagina in cima se la barra è al suo posto", async () => {
    mount();
    contenutoA(240);
    for (const name of ["Cantiere", "Articoli e Materiali", "Economia, Pagamenti e SAL", "Panoramica"]) {
      selectTab(name);
      expect(screen.getByRole("tab", { name })).toHaveAttribute("aria-selected", "true");
      await act(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
    }
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("sceso nel contenuto, la scheda nuova riparte dal suo inizio: non dalla testata né dai numeri", async () => {
    mount();
    contenutoA(-900);
    selectTab("Cantiere");
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "instant", block: "start" }));
    expect(scrollIntoView.mock.instances.at(-1)).toBe(screen.getByRole("tabpanel", { name: "Cantiere" }));
    expect(scrollIntoView.mock.instances).not.toContain(document.getElementById("order-detail-overview"));
  });

  it("il contenuto coperto per pochi punti riparte da sotto la barra; appena visibile, resta fermo", async () => {
    mount();
    contenutoA(64);
    selectTab("Cantiere");
    await act(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
    expect(scrollIntoView).not.toHaveBeenCalled();
    contenutoA(40);
    selectTab("Panoramica");
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "instant", block: "start" });
  });

  it("passando a una scheda più corta la pagina non si accorcia sotto chi legge; risalendo torna com'era", async () => {
    mount();
    const pagina = document.getElementById("order-detail-overview")!;
    const schermo = document.scrollingElement ?? document.documentElement;
    let sceso = 700;
    const misure: [Element, string, () => number][] = [
      [pagina, "offsetHeight", () => 3000], [schermo, "scrollHeight", () => 3200],
      [schermo, "clientHeight", () => 800], [schermo, "scrollTop", () => sceso],
    ];
    for (const [elemento, nome, get] of misure) Object.defineProperty(elemento, nome, { configurable: true, get });
    fireEvent.scroll(document);
    // Sotto lo schermo restano 1700: la pagina può accorciarsi solo di quelli.
    await waitFor(() => expect(pagina.style.minHeight).toBe("1300px"));
    sceso = 0;
    fireEvent.scroll(document);
    await waitFor(() => expect(pagina.style.minHeight).toBe(""));
    for (const [elemento, nome] of misure) delete (elemento as unknown as Record<string, unknown>)[nome];
  });

  it("la vista interna ricordata si apre all'arrivo, ma cambiare scheda non risale", async () => {
    mount("?tab=cantiere&vista_cantiere=ufficio");
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
    expect(scrollIntoView.mock.instances.at(-1)).toBe(document.getElementById("cantiere-workspace"));
    contenutoA(120);
    scrollIntoView.mockClear();
    selectTab("Articoli e Materiali");
    selectTab("Cantiere");
    await act(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(screen.getByLabelText("URL corrente")).toHaveTextContent("vista_cantiere=ufficio");
  });

  it("non usa scorrimenti animati con movimento ridotto", async () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    mount("?tab=panoramica#section-stato");
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "instant", block: "start" }));
  });

  it("i vecchi link alle attività del cantiere arrivano in Panoramica, senza pagina vuota", () => {
    mount("?tab=cantiere#section-attivita");
    expect(screen.getByRole("tab", { name: "Panoramica" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "Riepilogo" })).toBeVisible();
  });

  it("il ridimensionamento non cambia area né rimonta il contenuto", () => {
    mount("?tab=cantiere");
    const panel = screen.getByRole("tabpanel");
    fireEvent(window, new Event("resize"));
    expect(screen.getByRole("tabpanel")).toBe(panel);
    expect(screen.getByRole("tab", { name: "Cantiere" })).toHaveAttribute("aria-selected", "true");
  });
});
