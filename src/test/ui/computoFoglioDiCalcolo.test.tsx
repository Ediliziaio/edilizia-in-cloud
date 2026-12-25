// Il computo usato come un foglio di calcolo (25/12/2026): tastiera, ricerca, modifiche in blocco, annulla e ripeti.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ComputoNativoEditor from "@/components/computo/ComputoNativoEditor";
import { bozzaVuota, voceVuota, type BozzaComputo } from "@/lib/computo/editorNativo";

vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda-test" }));
beforeEach(() => { localStorage.clear(); HTMLElement.prototype.scrollIntoView = vi.fn(); });

const voce = (n: number, altro = {}) => ({ ...voceVuota(), descrizione: `Voce ${n}`, capitolo: n < 3 ? "Murature" : "Finiture", quantita: "2", prezzo: "10", ...altro });
const apri = (bozza: Partial<BozzaComputo>, fase = 2, props = {}) => {
  localStorage.setItem("foglio", JSON.stringify({ ...bozzaVuota(), ivaModalita: "applicata", ivaAliquota: "10", ...bozza }));
  render(<QueryClientProvider client={new QueryClient()}><ComputoNativoEditor initialFase={fase as 2} storageKey="foglio" {...props} /></QueryClientProvider>);
};
const totali = () => screen.getByLabelText("Importi del documento").textContent!.replace(/\s/g, " ");
const invio = (el: Element) => fireEvent.keyDown(el, { key: "Enter" });

describe("computo da tastiera", () => {
  it("Invio passa da descrizione a quantità, prezzo e voce nuova; Esc toglie quella vuota", () => {
    apri({});
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi lavorazione" }));
    const descrizione = screen.getByLabelText("Descrizione voce 1");
    expect(descrizione).toHaveFocus();
    fireEvent.change(descrizione, { target: { value: "Massetto" } }); invio(descrizione);
    const quantita = screen.getByLabelText("Quantità voce 1");
    expect(quantita).toHaveFocus();
    fireEvent.change(quantita, { target: { value: "3,5" } }); invio(quantita);
    const prezzo = screen.getByLabelText("Prezzo voce 1");
    expect(prezzo).toHaveFocus();
    fireEvent.change(prezzo, { target: { value: "20" } }); invio(prezzo);
    expect(screen.getByLabelText("Descrizione voce 2")).toHaveFocus();
    fireEvent.keyDown(screen.getByLabelText("Descrizione voce 2"), { key: "Escape" });
    expect(screen.queryByLabelText("Descrizione voce 2")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Descrizione voce 1")).toHaveFocus();
    expect(totali()).toContain("70,00 €");
  });

  it("dalla ricerca Invio porta alla voce e torna il computo intero", () => {
    apri({ voci: [voce(1), voce(2), voce(3)] });
    const cerca = screen.getByRole("searchbox", { name: "Cerca lavorazioni" });
    fireEvent.change(cerca, { target: { value: "Voce 3" } });
    expect(screen.queryByLabelText("Descrizione voce 1")).not.toBeInTheDocument();
    invio(cerca);
    expect(screen.getByLabelText("Descrizione voce 3")).toHaveFocus();
    expect(screen.getByLabelText("Descrizione voce 1")).toBeInTheDocument();
  });

  it("il sottocapitolo scelto nella colonna mostra solo le sue voci", () => {
    apri({ voci: [voce(1, { categoria: "Piano terra" }), voce(2, { categoria: "Piano primo" }), voce(3)] });
    const colonna = within(screen.getByRole("navigation", { name: "Indice dei capitoli" }));
    fireEvent.click(colonna.getByRole("button", { name: /Murature/ }));
    fireEvent.click(colonna.getByRole("button", { name: /Piano primo/ }));
    expect(screen.queryByLabelText("Descrizione voce 1")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Descrizione voce 2")).toBeInTheDocument();
  });
});

describe("modifiche in blocco, annulla e ripeti", () => {
  it("sconta le voci scelte, non la sicurezza, e torna indietro in un passo solo", () => {
    apri({ voci: [voce(1), voce(2), voce(3, { sicurezza: true })] });
    expect(totali()).toContain("60,00 €");
    fireEvent.click(screen.getByRole("button", { name: "Scegli voci" }));
    fireEvent.click(screen.getByRole("button", { name: "Scegli tutte" }));
    fireEvent.click(screen.getByRole("button", { name: "Cambia i prezzi" }));
    fireEvent.change(screen.getByLabelText("Percentuale"), { target: { value: "10" } });
    expect(screen.getByText(/Da 60,00 € a 56,00 €/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Applica" }));
    expect(totali()).toContain("56,00 €");
    fireEvent.click(screen.getByRole("button", { name: "Annulla ultima modifica" }));
    expect(totali()).toContain("60,00 €");
    fireEvent.click(screen.getByRole("button", { name: "Ripeti la modifica annullata" }));
    expect(totali()).toContain("56,00 €");
  });

  it("il ricarico sul costo c'è solo per chi vede i costi", () => {
    apri({ voci: [voce(1)] });
    fireEvent.click(screen.getByRole("button", { name: "Scegli voci" }));
    fireEvent.click(screen.getByRole("button", { name: "Scegli tutte" }));
    fireEvent.click(screen.getByRole("button", { name: "Cambia i prezzi" }));
    expect(screen.getByRole("radio", { name: "Sconto" })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Ricarico sul costo" })).not.toBeInTheDocument();
  });

  it("le lettere scritte di seguito sono un passo solo e Ctrl+Z le toglie tutte", () => {
    apri({ voci: [voce(1)] });
    const campo = screen.getByLabelText("Descrizione voce 1");
    for (const testo of ["M", "Ma", "Mas"]) fireEvent.change(campo, { target: { value: testo } });
    fireEvent.keyDown(campo, { key: "z", ctrlKey: true });
    expect(screen.getByLabelText("Descrizione voce 1")).toHaveValue("Voce 1");
    fireEvent.keyDown(screen.getByLabelText("Descrizione voce 1"), { key: "z", ctrlKey: true, shiftKey: true });
    expect(screen.getByLabelText("Descrizione voce 1")).toHaveValue("Mas");
  });
});

it("con più aliquote la testata divide l'IVA", () => {
  apri({ voci: [voce(1), voce(2, { iva: "22" })] });
  expect(totali()).toMatch(/6,40 €.*10% 2,00 · 22% 4,40/);
});

it("la detrazione di un vuoto non cambia la quantità finché non si misura", () => {
  const misura = { descrizione: "Parete", formula: "", parti: "1", lunghezza: "5", larghezza: "", altezza: "2" };
  apri({ voci: [voce(1, { quantita: "", misure: [{ id: "m1", ...misura }] })] });
  fireEvent.click(screen.getByRole("button", { name: "Mostra misure voce 1" }));
  fireEvent.click(screen.getByRole("button", { name: "Togli un vuoto" }));
  expect(screen.getByText(/^Sommano/)).toHaveTextContent("10,00");
});
