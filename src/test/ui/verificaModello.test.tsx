import { describe, expect, it } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { verificaModello } from "@/components/preventivi/verificaImpostazioniPdf";
import { VerificaModello } from "@/components/preventivi/VerificaModello";

describe("Controlli sui modelli di preventivo", () => {
  it("considera entrambi gli ordini e ignora i testi delle pagine spente", () => {
    expect(verificaModello({
      pdf_ordine_capitoli: [{ chiave: "diario", visibile: true }, { chiave: "documenti", visibile: false }],
      condizioni_legali_attivo: true, condizioni_legali_testo: "<p>&nbsp;</p>",
    })).toEqual({ diario: true, documenti: false, condizioni: true });
    expect(verificaModello({
      pdf_pages_order: [{ id: "documenti", visible: true }, { id: "condizioni", visible: false }],
      condizioni_legali_attivo: true,
    })).toEqual({ diario: false, documenti: true, condizioni: false });
  });
  it("segue le modifiche della bozza senza scrivere nel modello", () => {
    const modello = Object.freeze({ pdf_pages_order: [{ id: "diario", visible: true }] });
    const view = render(<VerificaModello modello={modello} />);
    fireEvent.click(screen.getByRole("button", { name: /Verifica modello/ }));
    expect(screen.getByText(/Diario fotografico attivo/)).toBeTruthy();
    view.rerender(<VerificaModello modello={{}} />);
    expect(screen.queryByText(/Diario fotografico attivo/)).toBeNull();
    expect(screen.getByText("Prezzo e alternative")).toBeTruthy();
  });
});
