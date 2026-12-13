import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";
import { rataVuota } from "@/lib/computo/economiaComputo";
import ComputoEconomia from "@/components/computo/ComputoEconomia";

vi.mock("@/hooks/useAnalisiCostiPreventivo", () => ({ useAnalisiCostiPreventivo: vi.fn() }));
afterEach(cleanup);
const bozza = (prezzi: string[]) => ({ ...bozzaVuota(), ivaModalita: "applicata" as const, ivaAliquota: "22", voci: prezzi.map((prezzo, i) => ({ ...voceVuota(), id: `v${i}`, descrizione: `Lavoro ${i}`, quantita: "1", prezzo })) });
const riepilogo = () => within(screen.getByRole("region", { name: "Importi del preventivo" }));
describe("Economia essenziale", () => {
  it("con prezzi tutti mancanti mostra trattini e porta al computo senza confondere lo zero con un totale", () => {
    const completa = vi.fn();
    const b = bozza(["", ""]); b.pianoPagamenti.rate = [{ ...rataVuota("Saldo"), percentuale: "100" }];
    render(<ComputoEconomia bozza={b} totale={0} onChange={vi.fn()} onCompletaPrezzi={completa} />);
    expect(riepilogo().getAllByText("—")).toHaveLength(3);
    expect(riepilogo().queryByText("0,00 €")).not.toBeInTheDocument();
    expect(screen.queryByText(/Subtotale valorizzato/)).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("2 lavorazioni con prezzo o quantità da completare");
    expect(screen.getByRole("region", { name: "Piano dei pagamenti" })).not.toHaveTextContent("0,00 €");
    fireEvent.click(screen.getByRole("button", { name: "Completa i prezzi" })); expect(completa).toHaveBeenCalledOnce();
  });
  it("conserva gli importi parziali e distingue un prezzo zero esplicito", () => {
    const view = render(<ComputoEconomia bozza={bozza(["100", ""])} totale={100} onChange={vi.fn()} />);
    expect(riepilogo().getByText("Imponibile parziale")).toBeInTheDocument();
    expect(riepilogo().getByText("100,00 €")).toBeInTheDocument();
    expect(riepilogo().getByText("122,00 €")).toBeInTheDocument();
    view.rerender(<ComputoEconomia bozza={bozza(["0"])} totale={0} onChange={vi.fn()} />);
    expect(riepilogo().getAllByText("0,00 €")).toHaveLength(3);
    expect(riepilogo().getByText("Totale cliente")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
  it("tiene i dettagli secondari chiusi, sconto e IVA visibili e l’azione privata solo quando autorizzata", () => {
    const analisi = vi.fn();
    const view = render(<ComputoEconomia bozza={bozza(["100"])} totale={100} onChange={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Apri analisi costi" })).not.toBeInTheDocument();
    for (const nome of ["Riepilogo per capitolo", "Ritenuta e altre condizioni"]) {
      expect(screen.getByText(nome, { selector: "summary" }).closest("details")).not.toHaveAttribute("open");
    }
    expect(screen.getByRole("region", { name: "Sconto e IVA" })).toBeVisible();
    expect(screen.getByRole("combobox", { name: "Tipo di sconto" })).toBeVisible();
    expect(screen.getByRole("combobox", { name: "Trattamento IVA" })).toBeVisible();
    view.rerender(<ComputoEconomia bozza={bozza(["100"])} totale={100} onChange={vi.fn()} onApriAnalisi={analisi} />);
    fireEvent.click(screen.getByRole("button", { name: "Apri analisi costi" })); expect(analisi).toHaveBeenCalledOnce();
  });
  it("mostra anche l’errore IVA nel riepilogo quando mancano dei prezzi", () => {
    const b = bozza([""]); b.ivaAliquota = "non valida";
    render(<ComputoEconomia bozza={b} totale={0} onChange={vi.fn()} />);
    expect(riepilogo().getByRole("status")).toHaveTextContent(/aliquota/i);
    expect(riepilogo().getByRole("status")).toHaveTextContent(/Importo da completare/);
    expect(screen.getByRole("region", { name: "Sconto e IVA" })).toBeVisible();
  });
  it("mantiene la conferma prima di sostituire rate personalizzate", () => {
    const b = bozza(["100"]); b.pianoPagamenti.rate = [{ ...rataVuota("Pagamento concordato"), percentuale: "60" }];
    const cambia = vi.fn();
    render(<ComputoEconomia bozza={b} totale={100} onChange={cambia} />);
    expect(screen.getByText("Da distribuire: 40%")).toBeInTheDocument();
    const piano = screen.getByRole("region", { name: "Piano dei pagamenti" });
    fireEvent.click(within(piano).getAllByRole("button")[0]);
    expect(cambia).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sostituisci" }));
    expect(cambia).toHaveBeenCalledOnce();
  });
});
