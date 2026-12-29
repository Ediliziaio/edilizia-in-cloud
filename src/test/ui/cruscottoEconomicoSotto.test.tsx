/**
 * Economico, la parte bassa (23/12/2026): «i numeri che comandano» in un elenco, i peggiori
 * in cima, e le commesse generali con i totali una volta sola.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactElement } from "react";

const stato = vi.hoisted(() => ({ indicatori: {} as Record<string, unknown>, generali: {} as Record<string, unknown>, margine: {} as Record<string, unknown>, storico: [] as unknown[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useIndicatoriGuida", () => ({ useIndicatoriGuida: () => stato.indicatori }));
vi.mock("@/hooks/useMarginData", () => ({ useMarginData: () => stato.margine }));
vi.mock("@/hooks/useBreakEvenHistorical", () => ({ useBreakEvenHistorical: () => ({ historicalData: stato.storico, isLoading: false, isError: false }) }));
vi.mock("@/hooks/useCruscottoGenerali", () => ({ useCruscottoGenerali: () => stato.generali }));

import { IndicatoriGuida } from "@/components/cruscotto/IndicatoriGuida";
import { PuntoDiPareggio } from "@/components/cruscotto/PuntoDiPareggio";
import { leggiCruscottoGenerali } from "@/lib/orders/generali/cruscottoGenerali";
import { CommesseGeneraliCruscotto } from "@/components/cruscotto/generali/CommesseGeneraliCruscotto";

afterEach(cleanup);
const monta = (cosa: ReactElement) => render(<MemoryRouter>{cosa}</MemoryRouter>);

const nd = (azione: string, link: string) => ({ valore: null as number | null, stato: "nd", mancanti: [{ cosa: "x", azione, link }] });
const letti = {
  isLoading: false, errore: false,
  copertura: nd("Registra gli incassi e i pagamenti", "/azienda/prima-nota"),
  portafoglio: { valore: 12, stato: "ok", dettaglio: "10.000 € di lavoro ancora da fare." },
  accontiSuSaldi: { valore: null as number | null, stato: "allarme", dettaglio: "Solo acconti." },
  quotaPrimoCliente: { valore: 22, stato: "attenzione", dettaglio: "Il primo cliente vale 22%." },
  margineSicurezza: { valore: null as number | null, stato: "allarme", valoreAssente: true, dettaglio: "Margine non positivo." },
};

describe("I numeri che comandano", () => {
  it("mette in cima quelli in allarme e porta dove si spiega il numero", () => {
    stato.indicatori = letti;
    monta(<IndicatoriGuida />);
    const righe = within(screen.getByRole("list", { name: "I numeri che comandano" })).getAllByRole("listitem");
    expect(righe.map((r) => r.getAttribute("data-stato"))).toEqual(["allarme", "allarme", "attenzione", "ok"]);
    expect(righe[0]).toHaveTextContent("Acconti ÷ saldi (90 gg)");
    expect(righe[0]).toHaveTextContent("∞");
    expect(righe[1]).toHaveTextContent("Margine di sicurezza");
    expect(righe[1]).toHaveTextContent("—");
    expect(within(righe[3]).getByRole("link")).toHaveAttribute("href", "/azienda/ordini");
  });

  it("lo stato è scritto, non solo colorato; quando va bene non dice niente", () => {
    stato.indicatori = letti;
    monta(<IndicatoriGuida />);
    expect(screen.getAllByText("Allarme")).toHaveLength(2);
    expect(screen.getByText("Attenzione")).toBeInTheDocument();
    expect(screen.queryByText("OK")).not.toBeInTheDocument();
  });

  it("quelli senza dati non occupano una riga: dicono solo cosa manca e dove si mette", () => {
    stato.indicatori = letti;
    monta(<IndicatoriGuida />);
    const daAttivare = within(screen.getByText(/Si accendono inserendo i dati/)).getAllByRole("link");
    expect(daAttivare).toHaveLength(1);
    expect(daAttivare[0]).toHaveTextContent("Giorni di copertura");
    expect(daAttivare[0]).toHaveAttribute("href", "/azienda/prima-nota");
  });

  it("una lettura fallita non è un'azienda senza dati", () => {
    stato.indicatori = { ...letti, errore: true };
    monta(<IndicatoriGuida />);
    expect(screen.getByRole("alert")).toHaveTextContent("non sono disponibili");
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });
});

const appalto = (id: string, valore: number) => ({
  id, codice: id.toUpperCase(), nome: `Appalto ${id}`, cliente: "Comune", valore, eseguito: valore / 2, daEseguire: valore / 2,
  fatturato: 0, daIncassare: 0, avanzamento: 50, margineAFinire: null as number | null, piano: false,
});
const generali = (appalti: ReturnType<typeof appalto>[]) => ({
  attiva: true, isLoading: false, error: null as unknown,
  data: {
    attiva: true, permessi: { importi: true, costi: true, margini: true }, appalti, operazioni: [] as unknown[], nonLette: 0,
    totaleAppalti: { appalti: appalti.length, valore: appalti.reduce((s, a) => s + a.valore, 0), eseguito: 0, daEseguire: 0, fatturato: 0, daIncassare: 0, margineAFinire: null as number | null, conPiano: 0 },
    totaleOperazioni: { operazioni: 0, unita: 0, vendute: 0, libere: 0, venduto: 0, incassato: 0, capitaleImpegnato: 0, margineAFinire: null as number | null, conPiano: 0 },
  },
});

describe("Portafoglio contratti", () => {
  it("se nessuna commessa viene letta mostra l’avviso e permette di riprovare", () => {
    const refetch = vi.fn();
    const data = leggiCruscottoGenerali({ attiva: true, generali: [{ modello: "sviluppo", errore: "errore di prova" }] });
    expect(data?.nonLette).toBe(1);
    stato.generali = { attiva: true, data, refetch };
    monta(<CommesseGeneraliCruscotto />);
    const avviso = screen.getByRole("alert");
    expect(avviso).toHaveTextContent("Le commesse generali non sono state lette.");
    fireEvent.click(within(avviso).getByRole("button", { name: "Riprova" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("se la rilettura fallisce non presenta i vecchi valori come attuali", () => {
    const refetch = vi.fn();
    stato.generali = { ...generali([appalto("a", 100_000)]), error: new Error("errore di prova"), refetch };
    monta(<CommesseGeneraliCruscotto />);
    expect(screen.queryByRole("table")).toBeNull();
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Riprova" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("resta nascosto quando davvero non ci sono commesse in corso", () => {
    stato.generali = generali([]);
    expect(monta(<CommesseGeneraliCruscotto />).container).toBeEmptyDOMElement();
  });

  it("se manca solo una commessa mantiene le righe lette e avvisa dei totali parziali", () => {
    const risultato = generali([appalto("a", 100_000)]);
    risultato.data.nonLette = 1;
    stato.generali = risultato;
    monta(<CommesseGeneraliCruscotto />);
    expect(screen.getByRole("table")).toBeVisible();
    expect(screen.getByText(/i suoi numeri mancano dai totali/)).toBeVisible();
  });

  it("con un appalto solo non ripete la sua riga come totale", () => {
    stato.generali = generali([appalto("a", 100_000)]);
    monta(<CommesseGeneraliCruscotto />);
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.queryByText("Totale")).not.toBeInTheDocument();
  });

  it("con più appalti il totale è l'ultima riga della tabella", () => {
    stato.generali = generali([appalto("a", 100_000), appalto("b", 50_000)]);
    monta(<CommesseGeneraliCruscotto />);
    const righe = screen.getAllByRole("row");
    expect(righe).toHaveLength(4);
    expect(righe[3]).toHaveTextContent("Totale");
    expect(righe[3]).toHaveTextContent("150");
  });
});

describe("Punto di pareggio, gli anni passati", () => {
  const anno = (year: number, totalRevenue: number, breakEven: number | null, mese: number) => ({
    year, totalRevenue, breakEven, breakEvenAnnual: breakEven ?? 0, breakEvenMonthOfYear: mese, reachedBreakEven: breakEven !== null && totalRevenue >= breakEven,
  });

  it("ogni anno si confronta col suo pareggio, e dove non si può calcolare lo dice", () => {
    stato.margine = {
      isLoading: false, avgMarginPercent: 40, statoPareggio: "calcolabile", fixedCosts: [{ category: "Affitto", amount: 20_000 }], personale: { lordo: 0, vociEscluse: 0, quotaNelleCommesse: 0, residuo: 0 },
      totalFixedCostsMonthly: 20_000, breakEvenRevenue: 50_000, breakEvenAnnual: 600_000, breakEvenMonthOfYear: 9, currentMonthlyRevenue: 70_000, breakEvenDelta: 20_000,
    };
    stato.storico = [anno(2024, 300_000, null, 13), anno(2025, 500_000, 700_000, 13), anno(2026, 840_000, 600_000, 9)];
    monta(<PuntoDiPareggio />);
    expect(screen.queryByText("2025")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Come si calcola e gli anni passati/ }));
    const riga = (y: string) => screen.getByText(y).closest("li")!;
    expect(riga("2026")).toHaveTextContent("pareggio 600.000 €, a settembre");
    expect(riga("2025")).toHaveTextContent("sotto il pareggio di 700.000 €");
    expect(riga("2024")).toHaveTextContent("pareggio non calcolabile");
  });
});
