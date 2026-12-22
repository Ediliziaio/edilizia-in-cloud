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
  imposta_differita: "0.00", non_imponibile_esente: "0.00",
  imposta_split_payment: "0.00", ...resto,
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

  // L14: l'imposta in scissione dei pagamenti è dentro «Imposta» — la fattura si
  // annota per intero (DM 23/1/2015 art. 2 c. 2) — ma sul foglio dello studio si
  // legge a parte, perché non è imposta dovuta: la versa il committente.
  it("isola l'imposta in split payment, e solo sulle vendite", async () => {
    const conSplit = structuredClone(dati);
    conSplit.registri[1].righe[0].imposta_split_payment = "2200.00";
    conSplit.registri[1].totale.imposta_split_payment = "2200.00";
    conSplit.totali_lato.vendite.imposta_split_payment = "2200.00";
    rpc.mockResolvedValue({ data: conSplit, error: null });
    monta();
    await waitFor(() => expect(screen.getByText("Riepilogo per registri IVA")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /Riepilogo per registri IVA/ }));
    // Tre registri di vendita più il riepilogo del lato: la colonna non compare
    // sugli acquisti, dove sarebbe sempre a zero.
    expect(screen.getAllByText("Split payment")).toHaveLength(3);
    expect(screen.getAllByText(/2\.200,00/).length).toBeGreaterThan(0);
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

  // P0-1 dell'audit del 30/11/2026: il registro che non si può certificare
  // non deve sparire, perché è il foglio che si confronta con lo studio. I
  // numeri restano, e sopra c'è scritto perché non valgono come certificati.
  it("un periodo con numeri ma non certificabile li mostra e dice perché", async () => {
    rpc.mockResolvedValue({
      data: {
        ...dati,
        calcolabile: false,
        motivo: "Nel registro ci sono fatture reverse charge senza aliquota di integrazione: indicala sul documento o col codice IVA della riga.",
        documenti: {
          reverse_charge: 2, reverse_charge_aliquota_ignota: 2,
          reverse_charge_da_chiedere: [
            { id: "a1", numero: "40", data: "2026-10-02", imponibile: 14000 },
            { id: "a2", numero: "41", data: "2026-10-12", imponibile: 20000 },
          ],
        },
      },
      error: null,
    });
    monta();
    await waitFor(() => expect(screen.getByText("Riepilogo per registri IVA")).toBeInTheDocument());
    expect(screen.getByText("da verificare")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Riepilogo per registri IVA/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("senza aliquota di integrazione");
    // Quali fatture aspettano l'aliquota, per nome e per importo.
    expect(screen.getByText(/n\. 40 del 2026-10-02/)).toBeInTheDocument();
    expect(screen.getByText(/n\. 41 del 2026-10-12/)).toBeInTheDocument();
    // I registri ci sono ancora.
    expect(screen.getByText("Acquisti 1 — ACQUISTI")).toBeInTheDocument();
  });

  it("un periodo non calcolabile e senza registri non occupa spazio", async () => {
    rpc.mockResolvedValue({ data: { calcolabile: false, motivo: "Compila le Impostazioni IVA." }, error: null });
    const { container } = monta();
    await waitFor(() => expect(container.textContent).not.toContain("Riepilogo per registri…"));
    expect(container.textContent).toBe("");
  });

  it("se la lettura fallisce lo dice e si può riprovare", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "timeout" } });
    monta();
    expect(await screen.findByRole("alert")).toHaveTextContent("Dati fiscali non disponibili");
    rpc.mockResolvedValue({ data: dati, error: null });
    fireEvent.click(screen.getByRole("button", { name: "Riprova caricamento" }));
    expect(await screen.findByText("Riepilogo per registri IVA")).toBeInTheDocument();
  });
});
