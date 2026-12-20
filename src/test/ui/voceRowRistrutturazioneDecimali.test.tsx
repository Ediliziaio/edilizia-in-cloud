import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import VoceRow from "@/components/ristrutturazione/ComputoEditor/VoceRow";
import type { BgnComputoVoce } from "@/types/bagni";
// Il tipo voce è compatibile fra moduli: stessi campi quantita/prezzo_unitario/sconto_pct/costo_*.
import { TooltipProvider } from "@/components/ui/tooltip";

/**
 * VoceRow è la riga vera del computo nel wizard (quantità, prezzo, sconto,
 * costi materiali/manodopera): un <input type="number"> cancella da solo un
 * valore a metà come "12." prima ancora che il codice lo veda, e scrivere
 * "12,5" un carattere alla volta diventava "125" — un prezzo o una quantità
 * sbagliata di 10 volte in un computo vero.
 */

function voce(): BgnComputoVoce {
  return {
    id: "v1", progetto_id: "p1", company_id: "c1", capitolo_nome: "Opere",
    descrizione: "Posa pavimento", unita_misura: "mq", quantita: 10,
    prezzo_unitario: 12, costo_materiali: 5, costo_manodopera: 3,
    sconto_pct: 0, importo: 120, margine_eur: 40, margine_pct: 33,
    listino_voce_id: null, ordine: 0,
  } as BgnComputoVoce;
}

afterEach(cleanup);

describe("VoceRow (Ristrutturazione) — campi decimali", () => {
  it("scrivere la quantità cifra per cifra non perde il punto decimale", () => {
    const onChange = vi.fn();
    render(<TooltipProvider><VoceRow voce={voce()} onChange={onChange} onDelete={vi.fn()} onDuplicate={vi.fn()} showMargine={false} conCosti={false} /></TooltipProvider>);
    const input = screen.getByLabelText("Quantità Posa pavimento") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "6" } });
    fireEvent.change(input, { target: { value: "6." } });
    expect(input.value).toBe("6.");
    fireEvent.change(input, { target: { value: "6.5" } });
    expect(input.value).toBe("6.5");
    expect(onChange).toHaveBeenLastCalledWith({ quantita: 6.5 });
  });

  it("scrivere il prezzo cifra per cifra non perde il punto decimale", () => {
    const onChange = vi.fn();
    render(<TooltipProvider><VoceRow voce={voce()} onChange={onChange} onDelete={vi.fn()} onDuplicate={vi.fn()} showMargine={false} conCosti={false} /></TooltipProvider>);
    const input = screen.getByLabelText("Prezzo Posa pavimento") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "12" } });
    fireEvent.change(input, { target: { value: "12." } });
    expect(input.value).toBe("12.");
    fireEvent.change(input, { target: { value: "12.5" } });
    expect(input.value).toBe("12.5");
    expect(onChange).toHaveBeenLastCalledWith({ prezzo_unitario: 12.5 });
  });
});
