import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ComputoEconomia from "@/components/computo/ComputoEconomia";
import { bozzaVuota, voceVuota } from "@/lib/computo/editorNativo";
import { rataVuota } from "@/lib/computo/economiaComputo";

vi.mock("@/hooks/useAnalisiCostiPreventivo", () => ({ useAnalisiCostiPreventivo: vi.fn() }));
afterEach(cleanup);

describe("Economia: uno sconto invalido non diventa un totale definitivo", () => {
  it("mostra l’errore nel riepilogo e sospende importi e rate, poi recupera correggendolo", () => {
    const b = { ...bozzaVuota(), ivaModalita: "applicata" as const, ivaAliquota: "10",
      voci: [{ ...voceVuota(), id: "v1", descrizione: "Ristrutturazione bagno", quantita: "1", prezzo: "6890" }],
      sconto: { tipo: "importo" as const, valore: "10000", descrizione: "" } };
    b.pianoPagamenti.rate = [{ ...rataVuota("Saldo"), percentuale: "100" }];
    const view = render(<ComputoEconomia bozza={b} totale={6890} onChange={vi.fn()} />);
    const riepilogo = () => within(screen.getByRole("region", { name: "Importi del preventivo" }));
    expect(riepilogo().getAllByText("—")).toHaveLength(3);
    expect(riepilogo().getByRole("status")).toHaveTextContent("Lo sconto supera");
    expect(screen.getByRole("region", { name: "Sconto e IVA" })).toBeVisible();
    const piano = screen.getByRole("region", { name: "Piano dei pagamenti" });
    expect(piano).toHaveTextContent("Correggi lo sconto");
    expect(piano).not.toHaveTextContent("7.579,00");
    view.rerender(<ComputoEconomia bozza={{ ...b, sconto: { ...b.sconto, valore: "500" } }} totale={6890} onChange={vi.fn()} />);
    expect(riepilogo().getByText("6.390,00 €")).toBeInTheDocument();
    expect(riepilogo().getByText("639,00 €")).toBeInTheDocument();
    expect(riepilogo().getByText("7.029,00 €")).toBeInTheDocument();
    expect(riepilogo().queryByRole("status")).not.toBeInTheDocument();
    expect(piano).toHaveTextContent("7.029,00");
  });
});
