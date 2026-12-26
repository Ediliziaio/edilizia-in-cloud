import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CercaSezione, FiltriSezione, NumeriSezione, TestataSezione } from "@/components/orders/SezioneCommessa";

describe("Lo schema unico delle schede della commessa", () => {
  it("titolo, conteggio, avvisi e pulsanti stanno nella stessa testata", () => {
    render(<TestataSezione icona={<i />} titolo="Bolle / DDT" conteggio={3} avvisi={<button>2 da verificare</button>} sotto="Dal 1 dicembre"
      etichettaAzioni="Azioni bolle" azioni={<button>Carica bolla</button>} />);
    expect(screen.getByRole("heading", { level: 2, name: "Bolle / DDT" })).toHaveClass("text-[15px]", "font-bold");
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "2 da verificare" })).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Azioni bolle" })).getByRole("button", { name: "Carica bolla" })).toBeInTheDocument();
  });

  it("da telefono il titolo già detto dal menu si nasconde alla vista, mai a chi ascolta", () => {
    render(<TestataSezione dettoSopra icona={<i />} titolo="Lavorazioni" />);
    expect(screen.getByRole("heading", { name: "Lavorazioni" })).toHaveClass("max-sm:sr-only");
  });

  it("un numero è blu; arancione solo se c'è da fare, rosso solo se è urgente", () => {
    render(<NumeriSezione etichetta="Numeri" voci={[{ nome: "Pagato", valore: "10 €" }, { nome: "Da pagare", valore: "5 €", daFare: true }, { nome: "Scaduto", valore: "2 €", daFare: true, urgente: true }]} />);
    expect(screen.getByText("10 €").closest(".dato")).not.toHaveAttribute("data-tono");
    expect(screen.getByText("5 €").closest(".dato")).toHaveAttribute("data-tono", "fare");
    expect(screen.getByText("2 €").closest(".dato")).toHaveAttribute("data-tono", "urgente");
  });

  it("i filtri dicono quale è scelto e avvisano al clic", () => {
    const scegli = vi.fn();
    render(<FiltriSezione<"tutti" | "aperti"> etichetta="Filtra" scelto="tutti" onScegli={scegli} voci={[{ valore: "tutti", nome: "Tutti", n: 4 }, { valore: "aperti", nome: "Aperti", n: 1, daFare: true }]} />);
    expect(screen.getByRole("button", { name: "Tutti 4" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Aperti 1" }));
    expect(scegli).toHaveBeenCalledExactlyOnceWith("aperti");
  });

  it("la ricerca si svuota con il suo pulsante, che c'è solo quando serve", () => {
    const cambia = vi.fn();
    const { rerender } = render(<CercaSezione valore="" onCambia={cambia} etichetta="Cerca bolla" svuota="Cancella ricerca" />);
    expect(screen.queryByRole("button", { name: "Cancella ricerca" })).not.toBeInTheDocument();
    rerender(<CercaSezione valore="DDT" onCambia={cambia} etichetta="Cerca bolla" svuota="Cancella ricerca" />);
    fireEvent.click(screen.getByRole("button", { name: "Cancella ricerca" }));
    expect(cambia).toHaveBeenCalledExactlyOnceWith("");
  });
});
