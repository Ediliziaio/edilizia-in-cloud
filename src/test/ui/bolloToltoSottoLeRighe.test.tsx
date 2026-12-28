import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useReducer } from "react";

vi.mock("@/hooks/useArticoliNative", () => ({ useArticoliNative: () => ({ data: [] as unknown[] }) }));
vi.mock("@/hooks/useAnagraficaAzienda", () => ({ useAnagraficaAzienda: () => ({ data: { bollo_virtuale_auto: true } }) }));

import { EditorRigheSection } from "@/pages/azienda/fatturazione/editor/EditorRigheSection";
import { EditorOpzioniAvanzateSection } from "@/pages/azienda/fatturazione/editor/EditorOpzioniAvanzateSection";
import { createEmptyRiga, editorReducer } from "@/pages/azienda/fatturazione/editor/useEditorState";

const riga = { ...createEmptyRiga(1), descrizione: "Lavoro", quantita: 1, prezzo_unitario: 500, aliquota_iva: "0", natura_iva: "N2_2", imponibile: 500, totale_riga: 500 };

function Harness() {
  const [state, dispatch] = useReducer(editorReducer as never, { tipo: "fattura", righe: [riga], totale_documento: 500 } as never) as [never, never];
  return (<><EditorRigheSection state={state} dispatch={dispatch} /><EditorOpzioniAvanzateSection state={state} dispatch={dispatch} /></>);
}

describe("bollo automatico", () => {
  it("si mette da solo, si toglie dal pulsante sotto le righe e resta tolto", async () => {
    render(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: "✓ Bollo a carico del cliente" }));
    await new Promise(r => setTimeout(r, 20));
    expect(screen.getByRole("button", { name: "+ Bollo a carico del cliente" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "+ Bollo a carico del cliente" }));
    expect(screen.getByRole("button", { name: "✓ Bollo a carico del cliente" })).toBeTruthy();
  });
});
