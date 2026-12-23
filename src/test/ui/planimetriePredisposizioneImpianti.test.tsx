import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import EditorPlanimetria from "@/components/planimetrie/editor/EditorPlanimetria";
import { aPlanimetria, piantaVuota } from "@/components/planimetrie/editor/adattatore";
import { aggiungiStanza } from "@/components/planimetrie/editor/comandi";
import { type Planimetria, validaPlanimetria } from "../../../shared/planimetrie/modello";
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: null as { id: string } | null }) }));

it("dall’editor mostra l’anteprima, salva solo la proposta e annulla l’intera predisposizione con un clic", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  try {
    let pianta = piantaVuota();
    const angoli = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: -400 }, { x: 0, y: -400 }];
    pianta = aggiungiStanza(pianta, angoli, { nome: "Cucina", destinazione: "cucina" }).pianta;
    const doc = aPlanimetria(pianta);
    doc.livelli[0].proposte = [{ ...structuredClone(doc.livelli[0].fatto), id: "A", nome: "Progetto" }];
    const onChange = vi.fn<(doc: Planimetria) => void>();
    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <EditorPlanimetria
            piantaIniziale={doc}
            ambitoComputo={{ livelloId: doc.livelli[0].id, propostaId: "A" }}
            onChange={onChange}
          />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Strumenti del disegno" }));
    fireEvent.click(screen.getByRole("button", { name: "Impianti" }));
    fireEvent.click(screen.getByRole("button", { name: "Percorsi impianti" }));
    const panel = within(screen.getByRole("complementary", { name: "Percorsi impianti" }));
    fireEvent.click(panel.getByRole("button", { name: "Predisponi impianti" }));
    const scelta = panel.getByText("Generatore di riscaldamento").closest("label")!.querySelector("select")!;
    expect(scelta.value).toBe("pompa_calore");
    fireEvent.click(panel.getByRole("button", {name:"Confronta soluzioni impiantistiche"}));
    fireEvent.click(panel.getByRole("button", {name:/PDC con canalizzazione/}));
    expect(panel.getByRole("checkbox",{name:"Predisponi clima canalizzato e unità esterna"})).toBeChecked();
    fireEvent.click(panel.getByRole("button", {name:/Caldaia con split/}));
    expect(scelta.value).toBe("caldaia");
    fireEvent.click(panel.getByText("Scenari impianti ed energia"));
    fireEvent.change(panel.getByLabelText("Potenza termica dichiarata del generatore (kW)"),{target:{value:"7.5"}});
    fireEvent.change(scelta, {target:{value:"caldaia"}});
    fireEvent.click(panel.getByRole("checkbox", {name:"Predisponi split e unità esterna clima"}));
    expect(onChange.mock.lastCall?.[0].livelli[0].proposte[0].elementi ?? []).toHaveLength(0);
    fireEvent.click(panel.getByRole("button", { name: "Applica al progetto" }));
    const salvato = onChange.mock.lastCall![0];
    expect(validaPlanimetria(salvato).ok).toBe(true);
    expect(salvato.livelli[0].proposte[0].elementi.map(e=>e.tipo)).toContain("caldaia");
    expect(salvato.livelli[0].proposte[0].elementi.map(e=>e.tipo)).not.toContain("split");
    expect(salvato.livelli[0].proposte[0].elementi.find(e=>e.tipo==="caldaia")?.potenzaKw).toBe(7.5);
    expect(salvato.livelli[0].fatto.elementi).toHaveLength(0);
    expect(salvato.livelli[0].proposte[0].elementi.length).toBeGreaterThan(2);
    expect(salvato.livelli[0].proposte[0].pavimentoRadiante?.[0].escludiArrediFissi).toBe(true);
    fireEvent.click(panel.getByRole("button", { name: "Predisponi impianti" }));
    expect(panel.getByText("Nessuna dotazione da aggiungere.")).toBeVisible();
    fireEvent.click(panel.getByRole("button", { name: "Chiudi anteprima" }));
    fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(onChange.mock.lastCall![0].livelli[0].proposte[0].elementi).toHaveLength(0);
  } finally {
    vi.unstubAllGlobals();
  }
});
