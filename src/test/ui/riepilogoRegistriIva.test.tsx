/**
 * Il riepilogo a video: i totali restano in testa anche chiuso, e aperto
 * mostra i quattro registri col doppio passaggio dichiarato.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RiepilogoRegistriIva } from "@/components/contabilita/RiepilogoRegistriIva";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));

const valori = (imponibile: string, imposta: string, resto: Record<string, string> = {}) => ({
  imponibile, imposta, imposta_detraibile: imposta, imposta_indetraibile: "0.00",
  imposta_differita: "0.00", non_imponibile_esente: "0.00", ...resto,
});
type Valori = ReturnType<typeof valori>;
type Riga = Valori & { codice: string; descrizione: string };
const registro = (chiave: string, nome: string, lato: string, ordine: number, righe: Riga[], totale: Valori) =>
  ({ chiave, nome, lato, ordine, righe, totale });

const dati = {
  calcolabile: true, etichetta: "Ottobre 2026", anno: 2026, periodo: 10,
  registri: [
    registro("acquisti_1", "Acquisti 1 — ACQUISTI", "acquisti", 1, [
      { codice: "22", descrizione: "IVA 22%", ...valori("184726.45", "40639.88") },
      { codice: "4RE", descrizione: "Reverse charge 4%", ...valori("34000.00", "1360.00") },
      { codice: "22RE", descrizione: "Reverse charge 22%", ...valori("0.00", "0.00") },
    ], valori("218726.45", "41999.88")),
    registro("vendite_1", "Vendite 1 — VENDITE", "vendite", 2, [
      { codice: "10", descrizione: "IVA 10%", ...valori("150000.00", "15000.00") },
    ], valori("150000.00", "15000.00")),
    registro("vendite_2", "Vendite 2 — AUTOFATTURE", "vendite", 3, [], valori("0.00", "0.00")),
    registro("vendite_3", "Vendite 3 — REVERSE CHARGE", "vendite", 4, [
      { codice: "4RE", descrizione: "", ...valori("34000.00", "1360.00") },
    ], valori("34000.00", "1360.00")),
  ],
  totali_lato: { acquisti: valori("218726.45", "41999.88"), vendite: valori("184000.00", "16360.00") },
};

const monta = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RiepilogoRegistriIva company="c1" anno={2026} periodo={10} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  cleanup();
  rpc.mockReset();
  rpc.mockResolvedValue({ data: dati, error: null });
});

describe("RiepilogoRegistriIva", () => {
  it("chiuso mostra già i due totali che contano", async () => {
    monta();
    await waitFor(() => expect(screen.getByText("Riepilogo per registri IVA")).toBeInTheDocument());
    expect(screen.getByText(/41\.999,88/)).toBeInTheDocument();
    expect(screen.getByText(/16\.360,00/)).toBeInTheDocument();
    expect(screen.queryByText("Acquisti 1 — ACQUISTI")).not.toBeInTheDocument();
  });

  it("aperto elenca i quattro registri e dice che il doppio passaggio non è un doppione", async () => {
    monta();
    await waitFor(() => expect(screen.getByText("Riepilogo per registri IVA")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /Riepilogo per registri IVA/ }));
    for (const nome of ["Acquisti 1 — ACQUISTI", "Vendite 1 — VENDITE", "Vendite 2 — AUTOFATTURE", "Vendite 3 — REVERSE CHARGE"]) {
      expect(screen.getByText(nome)).toBeInTheDocument();
    }
    expect(screen.getByText(/non un doppione/)).toBeInTheDocument();
    expect(screen.getByText("Nessun movimento nel periodo.")).toBeInTheDocument();
    // La detraibilità solo sugli acquisti, la differita solo sulle vendite.
    expect(screen.getAllByText("Detraibile")).toHaveLength(1);
    expect(screen.getAllByText("Differita")).toHaveLength(3);
    // «Imponibile» torna in ogni registro e nel riepilogo per lato.
    expect(screen.getAllByText("Imponibile")).toHaveLength(5);
  });

  it("segnala a voce alta un doppio passaggio che non torna", async () => {
    const storto = structuredClone(dati);
    storto.registri[3].righe[0].imposta = "7480.00";
    rpc.mockResolvedValue({ data: storto, error: null });
    monta();
    await waitFor(() => expect(screen.getByText("Riepilogo per registri IVA")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /Riepilogo per registri IVA/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("4RE");
  });

  it("un periodo non calcolabile non occupa spazio", async () => {
    rpc.mockResolvedValue({ data: { calcolabile: false, motivo: "Compila le Impostazioni IVA." }, error: null });
    const { container } = monta();
    await waitFor(() => expect(container.textContent).not.toContain("Riepilogo per registri…"));
    expect(container.textContent).toBe("");
  });
});
