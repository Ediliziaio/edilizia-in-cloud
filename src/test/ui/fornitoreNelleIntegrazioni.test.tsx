import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useReducer } from "react";

const fornitore = { id: "f1", name: "Discarica Prova", vat_number: "DE123456789", fiscal_code: null as string | null, address: "Hauptstr. 1", city: "Berlin", postal_code: "10115", province: null as string | null, country: "DE", pec: null as string | null, codice_sdi: null as string | null };
vi.mock("@/hooks/useFornitoriPerDocumento", async (originale) => ({
  ...(await originale<typeof import("@/hooks/useFornitoriPerDocumento")>()),
  useFornitoriPerDocumento: () => ({ data: [fornitore], isError: false }),
}));
vi.mock("@/hooks/useAnagraficheNative", () => ({ useAnagraficheNative: () => ({ data: [] as unknown[] }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));

import { EditorClienteSection } from "@/pages/azienda/fatturazione/editor/EditorClienteSection";
import { editorReducer, type EditorState } from "@/pages/azienda/fatturazione/editor/useEditorState";

const ultimo = {} as { stato: EditorState };
const annota = (s: EditorState) => { ultimo.stato = s; };
function Prova({ tipo }: { tipo: string }) {
  const [state, dispatch] = useReducer(editorReducer as never, { tipo, righe: [] } as never) as unknown as [EditorState, never];
  annota(state);
  return <EditorClienteSection state={state} dispatch={dispatch} />;
}
const apri = (tipo: string) => render(<QueryClientProvider client={new QueryClient()}><Prova tipo={tipo} /></QueryClientProvider>);

describe("documenti TD16-TD19: si sceglie il fornitore, non il cliente", () => {
  beforeEach(() => { ultimo.stato = undefined as never; });

  it.each(["integrazione_beni_ue", "integrazione_servizi_estero", "integrazione_beni_extra_ue", "reverse_charge_interno"])("%s: cerca fra i fornitori", (tipo) => {
    apri(tipo);
    expect(screen.queryByRole("button", { name: "Nuovo cliente" })).toBeNull();
    fireEvent.focus(screen.getByPlaceholderText("Cerca fornitore per nome o P.IVA..."));
    fireEvent.click(screen.getByRole("button", { name: /Discarica Prova/ }));
    expect(ultimo.stato.cliente_snapshot).toMatchObject({ ragione_sociale: "Discarica Prova", tipo_cliente: "B2B", indirizzo_nazione: "DE" });
    expect(ultimo.stato.anagrafica_id).toBeFalsy();
  });

  it("a mano parte da azienda, senza nazione, e la chiede", () => {
    apri("integrazione_beni_ue");
    fireEvent.click(screen.getByRole("button", { name: "Inserisci a mano" }));
    expect(ultimo.stato.cliente_snapshot).toMatchObject({ tipo_cliente: "B2B", indirizzo_nazione: "" });
    expect(screen.getByText("Scrivi la nazione del fornitore (due lettere, per esempio DE).")).toBeTruthy();
  });

  it("nella fattura normale resta la ricerca dei clienti", () => {
    apri("fattura");
    expect(screen.getByPlaceholderText("Cerca cliente per nome, P.IVA o CF...")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Nuovo cliente" })).toBeTruthy();
  });
});
