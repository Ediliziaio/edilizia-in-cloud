/**
 * Il margine delle commesse, quando la lettura non riesce, si dichiara: non si inventa e non diventa «—».
 *
 * Costi aziendali calcola il pareggio col margine vero degli ultimi 12 mesi. Fino al 24/12/2026, se quella lettura si
 * fermava (oltre gli 8 secondi concessi dal database), la scheda mostrava un pareggio al 30% dicendo «nessuna commessa
 * consuntivata»: un numero falso con una spiegazione falsa. Le ipotesi valgono solo quando la lettura è riuscita.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";

const margini = vi.hoisted(() => ({ risposta: (() => {}) as () => unknown, chieste: [] as unknown[] }));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" }, user: { id: "utente" }, role: "company_admin" }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: true, canViewCosts: true, canViewMargins: true, canViewEmployees: true, solaLettura: false }) }));
vi.mock("@/components/costi/ResiduoTesoreria", () => ({ ResiduoTesoreria: (): null => null }));
vi.mock("@/components/forecast/CostBudgetManager", () => ({ CostBudgetManager: (): null => null }));
vi.mock("@/integrations/supabase/client", () => {
  /** Ogni altra tabella è vuota; i margini rispondono quello che decide la prova. */
  const domanda = (risposta: () => unknown) => {
    const q: Record<string, unknown> = new Proxy({}, { get: (_, nome) => nome === "then" ? (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(risposta()).then(ok, ko) : () => q });
    return q;
  };
  return { supabase: {
    from: () => domanda(() => ({ data: [], error: null, count: 0 })),
    rpc: (nome: string, argomenti: unknown) => {
      if (nome !== "economia_commesse_azienda") return domanda(() => ({ data: [], error: null, count: 0 }));
      margini.chieste.push(argomenti);
      return domanda(margini.risposta);
    },
  } };
});

import CompanyCostsManager from "@/components/forecast/CompanyCostsManager";
import { MarginiUscita } from "@/components/fatturazione/RevisioneUscita";

const SCADUTA = { data: null as unknown, error: { code: "57014", message: "canceling statement due to statement timeout" } };
const lette = (righe: unknown[]) => ({ data: righe, error: null as unknown });
const apri = (pagina: ReactElement) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{pagina}</MemoryRouter></QueryClientProvider>,
);

class RO { observe() {} unobserve() {} disconnect() {} }
(globalThis as unknown as { ResizeObserver: typeof RO }).ResizeObserver ??= RO;

beforeEach(() => { margini.chieste = []; });
afterEach(cleanup);

describe("Costi aziendali: il pareggio", () => {
  const NON_LETTO = /Margine dei cantieri non disponibile in questo momento/;

  it("se il margine non si legge lo dice al posto del pareggio, e riprovando arriva quello vero", async () => {
    margini.risposta = () => SCADUTA;
    apri(<CompanyCostsManager view="pianificazione" />);
    expect(await screen.findByText(NON_LETTO)).toBeVisible();
    expect(screen.queryByText(/Fatturato necessario/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ipotesi/)).not.toBeInTheDocument();

    margini.risposta = () => lette([
      { preventivo_totale: 10000, consuntivo: 6000 }, { preventivo_totale: 30000, consuntivo: 24000 },
      // Non fanno media: una senza costi, una senza importo, e quelle di chi non può vedere le cifre.
      { preventivo_totale: 50000, consuntivo: 0 }, { preventivo_totale: 0, consuntivo: 900 }, { preventivo_totale: null, consuntivo: null },
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    // (10.000 + 30.000 − 30.000) / 40.000 = 25%, e 40.000 / 2 commesse.
    expect(await screen.findByText(/Margine 25% · commessa media 20\.000,00.*\(ultimi 12 mesi\)/)).toBeVisible();
    expect(screen.queryByText(NON_LETTO)).not.toBeInTheDocument();
  });

  it("finché il margine non arriva non mostra ancora nessun pareggio", async () => {
    margini.risposta = () => new Promise(() => {});
    apri(<CompanyCostsManager view="pianificazione" />);
    expect(await screen.findByText("I costi, in ordine")).toBeVisible();
    expect(screen.queryByText(/Fatturato necessario/)).not.toBeInTheDocument();
    expect(screen.queryByText(NON_LETTO)).not.toBeInTheDocument();
  });

  it("le ipotesi restano, dichiarate, quando la lettura riesce e nessuna commessa ha costi", async () => {
    margini.risposta = () => lette([{ preventivo_totale: 10000, consuntivo: 0 }]);
    apri(<CompanyCostsManager view="pianificazione" />);
    expect(await screen.findByText(/Margine 30% · commessa media 15\.000,00.*ipotesi: nessuna commessa consuntivata/)).toBeVisible();
  });

  it("chiede solo le commesse degli ultimi 12 mesi, di questa azienda", async () => {
    margini.risposta = () => lette([]);
    apri(<CompanyCostsManager view="pianificazione" />);
    await screen.findByText(/ipotesi/);
    const unAnnoFa = new Date();
    unAnnoFa.setFullYear(unAnnoFa.getFullYear() - 1);
    expect(margini.chieste).toEqual([{ p_company_id: "azienda", p_dal: expect.any(String) }]);
    expect(Math.abs(Date.parse((margini.chieste[0] as { p_dal: string }).p_dal) - unAnnoFa.getTime())).toBeLessThan(60_000);
  });
});

describe("Uscite senza fattura: il margine delle commesse collegate", () => {
  it("se non si legge si può riprovare; poi mostra quello della commessa giusta", async () => {
    margini.risposta = () => SCADUTA;
    apri(<MarginiUscita companyId="azienda" costo={{ amount: 300, order_id: null, allocations: [{ order_id: "o1", pct: 60 }, { order_id: "o2", pct: 40 }] }} />);
    const riprova = await screen.findAllByRole("button", { name: "Riprova" });
    expect(riprova).toHaveLength(2);
    expect(margini.chieste).toEqual([{ p_company_id: "azienda", p_ids: ["o1", "o2"] }]);

    margini.risposta = () => lette([{ id: "o2", order_code: "C-2", margine: 1500 }]);
    fireEvent.click(riprova[0]);
    expect(await screen.findByText(/C-2.*Margine 1\.500,00/)).toBeVisible();
    // Quella che chi legge non può vedere resta senza margine, e non è un errore.
    expect(screen.getByText(/Commessa.*Margine —/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Riprova" })).not.toBeInTheDocument();
  });
});
