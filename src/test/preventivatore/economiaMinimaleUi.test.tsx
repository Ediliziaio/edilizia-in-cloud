import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";
import { pianiPredefiniti, rataVuota } from "@/lib/computo/economiaComputo";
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
    expect(screen.getByText("Riepilogo per capitolo", { selector: "summary" }).closest("details")).not.toHaveAttribute("open");
    expect(screen.getByRole("textbox", { name: "Ritenuta a garanzia" })).toHaveValue("");
    expect(screen.queryByRole("combobox", { name: "Si svincola" })).not.toBeInTheDocument();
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
  it("mantiene la conferma prima di sostituire rate personalizzate", async () => {
    const b = bozza(["100"]); b.pianoPagamenti.rate = [{ ...rataVuota("Pagamento concordato"), percentuale: "60" }];
    const cambia = vi.fn();
    render(<ComputoEconomia bozza={b} totale={100} onChange={cambia} />);
    expect(screen.getByText("Da distribuire: 40%")).toBeInTheDocument();
    const menu = screen.getByRole("button", { name: "Cambia piano" }); fireEvent.keyDown(menu, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "30 · 40 · 30" }));
    expect(cambia).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sostituisci" }));
    expect(cambia).toHaveBeenCalledOnce();
  });
  it("senza rate si parte da un piano pronto o a mano, e le rate scritte si tolgono solo dopo conferma", async () => {
    const cambia = vi.fn();
    const view = render(<ComputoEconomia bozza={bozza(["100"])} totale={100} onChange={cambia} />);
    expect(screen.queryByRole("button", { name: "Cambia piano" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tutto a fine lavori" }));
    expect(cambia.mock.lastCall![0].pianoPagamenti.rate).toMatchObject([{ descrizione: "Saldo", percentuale: "100" }]);
    fireEvent.click(screen.getByRole("button", { name: /Scrivi le rate a mano/ }));
    expect(cambia.mock.lastCall![0].pianoPagamenti.rate).toHaveLength(1);
    const b = bozza(["100"]); b.pianoPagamenti.rate = [{ ...rataVuota("Pagamento concordato"), percentuale: "60" }];
    cambia.mockClear(); view.rerender(<ComputoEconomia bozza={b} totale={100} onChange={cambia} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Cambia piano" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Togli tutte le rate" }));
    expect(cambia).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Togli" }));
    expect(cambia.mock.lastCall![0].pianoPagamenti.rate).toEqual([]);
    // Un piano pronto ritoccato anche solo nel termine di pagamento è già scritto dall'utente: si chiede.
    const pronto = pianiPredefiniti(0)[0].rate(); pronto[2] = { ...pronto[2], termineGiorni: 30 }; b.pianoPagamenti.rate = pronto;
    cambia.mockClear(); view.rerender(<ComputoEconomia bozza={{ ...b }} totale={100} onChange={cambia} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Cambia piano" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Togli tutte le rate" }));
    expect(cambia).not.toHaveBeenCalled(); expect(screen.getByRole("button", { name: "Togli" })).toBeVisible();
  });
  it("la nota IVA si apre a richiesta, ma resta visibile se è scritta o se l'IVA non si applica", () => {
    const b = bozza(["100"]);
    const view = render(<ComputoEconomia bozza={b} totale={100} onChange={vi.fn()} />);
    expect(screen.queryByRole("textbox", { name: "Nota IVA" })).not.toBeInTheDocument();
    view.rerender(<ComputoEconomia bozza={{ ...b, ivaModalita: "non-applicabile" }} totale={100} onChange={vi.fn()} />);
    expect(screen.getByRole("textbox", { name: "Nota IVA" })).toBeVisible();
    view.rerender(<ComputoEconomia bozza={b} totale={100} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Nota IVA" }));
    expect(screen.getByRole("textbox", { name: "Nota IVA" })).toBeVisible();
  });
});
