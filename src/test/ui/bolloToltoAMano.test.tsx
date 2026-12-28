import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EditorOpzioniAvanzateSection } from "@/pages/azienda/fatturazione/editor/EditorOpzioniAvanzateSection";

vi.mock("@/hooks/useAnagraficaAzienda", () => ({ useAnagraficaAzienda: () => ({ data: { bollo_virtuale_auto: true } }) }));
vi.mock("@/lib/fatturazione/calcoli", async (originale) => ({ ...(await originale<object>()), shouldSuggestBollo: () => true }));

describe("bollo tolto col pulsante sotto le righe (difetto 96)", () => {
  it("non si riaccende da solo", () => {
    const dispatch = vi.fn();
    const stato = (bollo_virtuale: boolean) => ({ tipo: "fattura", righe: [], totale_documento: 100, bollo_virtuale }) as never;
    const vista = render(<EditorOpzioniAvanzateSection state={stato(false)} dispatch={dispatch} />);
    expect(dispatch).toHaveBeenCalledTimes(1);
    vista.rerender(<EditorOpzioniAvanzateSection state={stato(true)} dispatch={dispatch} />);
    // La persona lo spegne dall'altro pulsante: lo stato ricorda che la scelta è sua.
    vista.rerender(<EditorOpzioniAvanzateSection state={{ ...(stato(false) as object), _bolloToltoAMano: true } as never} dispatch={dispatch} />);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
});
