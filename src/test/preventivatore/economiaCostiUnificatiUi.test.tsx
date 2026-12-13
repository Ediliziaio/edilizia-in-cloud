import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";
import { analisiVuota, risorsaVuota } from "@/lib/preventivi/analisiCosti";
import ComputoEconomia from "@/components/computo/ComputoEconomia";

const mock = vi.hoisted(() => ({ hook: vi.fn(), stato: null as unknown }));
vi.mock("@/hooks/useAnalisiCostiPreventivo", () => ({ useAnalisiCostiPreventivo: (ambito: unknown) => { mock.hook(ambito); return mock.stato; } }));
const props = () => ({ bozza: { ...bozzaVuota(), voci: [{ ...voceVuota(), id: "voce", descrizione: "Impianto", quantita: "1", prezzo: "100", costo: "50" }] }, totale: 100, onChange: vi.fn(), vediMargini: true,
  ambitoAnalisi: { companyId: "azienda-a", draftId: "computo-a" } });
beforeEach(() => {
  const analisi = analisiVuota(); analisi.voci.voce = [{ ...risorsaVuota(), nome: "Risorsa", prezzo: "20" }];
  mock.stato = { analisi, attesa: false, errore: undefined };
  mock.hook.mockClear();
});
afterEach(cleanup);
describe("lettura privata dei costi nel passo Economia", () => {
  it("legge solo l'ambito richiesto e mostra costi dettagliati senza l'avviso legacy", () => {
    render(<ComputoEconomia {...props()} />);
    expect(mock.hook).toHaveBeenCalledWith({ companyId: "azienda-a", tipo: "computo", id: "computo-a" });
    const regione = screen.getByRole("region", { name: "Margini e cassa" });
    expect(within(regione).getByText("20,00 €")).toBeInTheDocument();
    expect(within(regione).getByText("80,00 €")).toBeInTheDocument();
    expect(screen.queryByText(/costi da completare/)).not.toBeInTheDocument();
  });
  it("non monta il caricatore e non espone i costi senza permesso", () => {
    render(<ComputoEconomia {...props()} vediMargini={false} />);
    expect(mock.hook).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "Margini e cassa" })).not.toBeInTheDocument();
  });
  it("mostra uno zero esplicito senza invogliare a reinserire un costo inesistente", () => {
    mock.stato = { analisi: analisiVuota(), attesa: false, errore: undefined };
    const p = props(); p.bozza.voci[0].costo = "0";
    render(<ComputoEconomia {...p} />);
    const regione = screen.getByRole("region", { name: "Margini e cassa" });
    expect(within(regione).getByText("0,00 €")).toBeInTheDocument();
    expect(within(regione).getByText("100,00 €")).toBeInTheDocument();
    expect(screen.queryByText(/Completa i costi nell’analisi/)).not.toBeInTheDocument();
  });
  it("durante caricamento o errore non presenta il margine precedente come definitivo", () => {
    mock.stato = { analisi: analisiVuota(), attesa: true, errore: undefined };
    const view = render(<ComputoEconomia {...props()} />);
    expect(screen.getByText("Carico i costi dell’analisi…")).toBeInTheDocument();
    expect(screen.queryByText("50,00 €")).not.toBeInTheDocument();
    mock.stato = { analisi: analisiVuota(), attesa: false, errore: "Analisi non disponibile" };
    view.rerender(<ComputoEconomia {...props()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Analisi non disponibile");
    expect(screen.queryByText("50,00 €")).not.toBeInTheDocument();
  });
});
