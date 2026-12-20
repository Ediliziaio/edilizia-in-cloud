import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ComputoPreviewEditor } from "@/components/computo/ComputoPreviewEditor";
import type { ComputoVoceLocal } from "@/types/computo";

/**
 * Quantità, prezzo impresa e ricarico sono numeri che l'utente può scrivere
 * con la virgola/punto decimale. Un <input type="number"> cancella da solo un
 * valore a metà come "12." prima ancora che il codice lo veda: la cifra dopo
 * si attaccava a quella prima e "12,5" diventava "125" — un prezzo sbagliato
 * di 10 volte dentro un preventivo vero.
 */

function voce(patch: Partial<ComputoVoceLocal> = {}): ComputoVoceLocal {
  return {
    id: "v1", capitolo_numero: 1, capitolo_nome: "Opere", codice_voce: "1",
    descrizione_breve: "Posa pavimento", unita_misura: "mq",
    quantita: 10, prezzo_unitario_computo: 12, importo_computo: 120,
    confidence: 0.9, is_included: true, warnings: [],
    _prezzoImpresa: 12, _ricarico: 15, _importoImpresa: 138,
    _isIncluded: true,
  } as unknown as ComputoVoceLocal;
}

afterEach(cleanup);

describe("ComputoPreviewEditor — campi decimali", () => {
  it("scrivere un prezzo cifra per cifra non perde il punto decimale", () => {
    const onChange = vi.fn();
    render(<ComputoPreviewEditor voci={[voce()]} onChange={onChange} />);
    const input = screen.getByLabelText("Prezzo impresa") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "1" } });
    fireEvent.change(input, { target: { value: "12" } });
    fireEvent.change(input, { target: { value: "12." } });
    // Il punto appena scritto resta a schermo, non sparisce prima della cifra dopo.
    expect(input.value).toBe("12.");
    fireEvent.change(input, { target: { value: "12.5" } });
    expect(input.value).toBe("12.5");

    const ultimaChiamata = onChange.mock.calls.at(-1)![0] as ComputoVoceLocal[];
    expect(ultimaChiamata[0]._prezzoImpresa).toBe(12.5);
  });

  it("scrivere una quantità decimale non la corrompe", () => {
    const onChange = vi.fn();
    render(<ComputoPreviewEditor voci={[voce()]} onChange={onChange} />);
    const input = screen.getByLabelText("Quantità") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "6" } });
    fireEvent.change(input, { target: { value: "6." } });
    expect(input.value).toBe("6.");
    fireEvent.change(input, { target: { value: "6.5" } });
    expect(input.value).toBe("6.5");

    const ultimaChiamata = onChange.mock.calls.at(-1)![0] as ComputoVoceLocal[];
    expect(ultimaChiamata[0].quantita).toBe(6.5);
  });
});
