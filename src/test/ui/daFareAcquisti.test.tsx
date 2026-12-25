/**
 * Impostazioni → Automazioni, riquadro «Da fare»: un numero per cosa, con dove si fa; gli zeri non si
 * mostrano; se la lettura fallisce lo dice e non inventa numeri.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({
  risposta: { data: null as unknown, error: null as null | { message: string } },
  chiamate: [] as Array<[string, unknown]>,
  permessi: { canViewBilling: true, canViewTesoreria: true, canViewCosts: true, canViewSettingsSuppliers: true } as Record<string, boolean>,
  attese: { banca: 0, bollette: 0, cedenti: 0 },
  nonLetti: [] as string[],
  filtri: [] as unknown[],
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => state.permessi }));
vi.mock("@/hooks/useUltimoEsitoTesoreria", () => ({ useUltimoEsitoTesoreria: () => ({ attesa: state.attese.banca, nonLetto: state.nonLetti.includes("banca") }) }));
vi.mock("@/hooks/useUltimoEsitoBollette", () => ({ useUltimoEsitoBollette: () => ({ attesa: state.attese.bollette, nonLetto: state.nonLetti.includes("bollette") }) }));
vi.mock("@/hooks/useUltimoEsitoFornitoriDalleFatture", () => ({ useUltimoEsitoFornitoriDalleFatture: () => ({ attesa: state.attese.cedenti, nonLetto: state.nonLetti.includes("cedenti") }) }));
vi.mock("@/hooks/useVerificaCollegamenti", () => ({
  useVerificaCollegamenti: (companyId: string | undefined, _f: unknown, filtro: unknown) => {
    if (companyId) state.filtri.push(filtro);
    return { data: { righe: [] as unknown[], nomi: {}, troncato: false }, isLoading: false, error: null as Error | null };
  },
  useCambiaStatoCollegamenti: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (fn: string, args: unknown) => {
      state.chiamate.push([fn, args]);
      return Promise.resolve(state.risposta);
    },
  },
}));

import { DaFareAcquisti, vociDaFare, type DaFare } from "@/components/settings/automazioni/DaFareAcquisti";

const zero: DaFare = { proposte: 0, da_ricontrollare: 0, fornitori_senza_tipo: 0, fatture_senza_fornitore: 0, fatture_senza_identificativo: 0 };
function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <DaFareAcquisti companyId="company-1" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}
afterEach(() => {
  cleanup();
  state.risposta = { data: null, error: null };
  state.chiamate = [];
  state.permessi = { canViewBilling: true, canViewTesoreria: true, canViewCosts: true, canViewSettingsSuppliers: true };
  state.attese = { banca: 0, bollette: 0, cedenti: 0 };
  state.nonLetti = [];
  state.filtri = [];
});

describe("riquadro «Da fare»", () => {
  it("solo le voci con un numero, nell'ordine in cui conviene farle; le fatture senza fornitore divise per motivo", () => {
    const v = vociDaFare({ proposte: 2, da_ricontrollare: 0, fornitori_senza_tipo: 1, fatture_senza_fornitore: 30, fatture_senza_identificativo: 25 });
    expect(v.map((x) => [x.chiave, x.numero])).toEqual([
      ["proposte", 2],
      ["fornitori_senza_tipo", 1],
      ["fatture_con_identificativo", 5],
      ["fatture_senza_identificativo", 25],
    ]);
    expect(v[1].testo).toBe("fornitore senza tipo");
  });

  it("se restano solo le proposte non dice «niente da fare»", async () => {
    state.risposta = { data: { ...zero, proposte: 2 }, error: null };
    open();
    expect(screen.getByText("Carico…")).toBeInTheDocument();
    await vi.waitFor(() => expect(screen.queryByText("Carico…")).toBeNull());
    expect(screen.queryByText(/Niente da fare/)).toBeNull();
  });

  it("mostra i numeri col link alla pagina giusta, letti per l'azienda della pagina", async () => {
    state.risposta = { data: { ...zero, proposte: 3, fornitori_senza_tipo: 12045 }, error: null };
    open();
    expect(await screen.findByText("12.045")).toBeInTheDocument();
    expect(screen.getByText("collegamenti proposti da confermare")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Tipi dei fornitori" }).getAttribute("href")).toBe("/azienda/documenti/tipi-fornitori");
    expect(state.chiamate).toEqual([["acquisti_da_fare", { p_company: "company-1" }]]);
  });

  it("ogni riga si apre: proposte e ricontrolli mostrano solo le loro", async () => {
    state.risposta = { data: { ...zero, proposte: 3, da_ricontrollare: 144 }, error: null };
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Ricontrolla" }));
    expect(state.filtri.at(-1)).toBe("da_ricontrollare");
    cleanup();
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Conferma i collegamenti" }));
    expect(state.filtri.at(-1)).toBe("proposte");
  });

  it("banca e bollette stanno nello stesso elenco, anche se gli acquisti non si leggono", async () => {
    state.risposta = { data: null, error: { message: "permesso" } };
    state.attese = { banca: 2, bollette: 1, cedenti: 0 };
    open();
    expect(await screen.findByText(/Non riesco a leggere/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Tesoreria" })).toHaveAttribute("href", "/azienda/tesoreria");
    expect(screen.getByRole("link", { name: "Utenze" })).toHaveAttribute("href", "/azienda/costi?tab=utenze");
  });

  it("i fornitori da aggiungere sono una nota delle fatture senza fornitore, non un'altra voce", () => {
    const v = vociDaFare({ ...zero, fatture_senza_fornitore: 4 }, { cedenti: 2 });
    expect(v).toHaveLength(1);
    expect(v[0].nota).toEqual({ testo: "{n} fornitori non sono in rubrica", n: 2 });
  });

  it("chi non può aprire la pagina vede il numero ma non un link che lo respinge", async () => {
    state.permessi = {};
    state.risposta = { data: { ...zero, fornitori_senza_tipo: 7, fatture_senza_fornitore: 9, fatture_senza_identificativo: 5 }, error: null };
    open();
    expect(await screen.findByText("7")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("button", { name: "Abbina per fornitore" })).toBeNull();
  });

  it("tutto a zero: lo dice", async () => {
    state.risposta = { data: zero, error: null };
    open();
    expect(await screen.findByText(/Niente da fare/)).toBeInTheDocument();
  });

  it("banca o bollette non lette: lo dice per nome e non dice «niente da fare»", async () => {
    state.risposta = { data: zero, error: null };
    state.nonLetti = ["banca", "bollette"];
    open();
    await vi.waitFor(() => expect(screen.queryByText("Carico…")).toBeNull());
    expect(screen.getByRole("alert")).toHaveTextContent("Non riesco a leggere: movimenti di banca, bollette. Riprova");
    expect(screen.queryByText(/Niente da fare/)).toBeNull();
  });

  it("quando l'ultima riga arriva a zero, la finestra aperta su quella riga resta aperta", async () => {
    state.risposta = { data: { ...zero, proposte: 1 }, error: null };
    const client = open();
    fireEvent.click(await screen.findByRole("button", { name: "Conferma i collegamenti" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    state.risposta = { data: zero, error: null };
    await act(() => client.refetchQueries({ queryKey: ["acquisti-da-fare"] }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText(/Niente da fare/)).toBeInTheDocument();
  });

  // 24/12/2026: con la stessa chiave dell'elenco dei materiali, chi passava da qui a «Ordini e Acquisti» trovava la
  // pagina piantata («materiali is not iterable»).
  it("non scrive i suoi numeri dove «Ordini e Acquisti» cerca l'elenco dei materiali", async () => {
    state.risposta = { data: { ...zero, proposte: 2 }, error: null };
    const client = open();
    await screen.findByText(/Conferma i collegamenti/);
    expect(client.getQueryData(["acquisti-da-fare", "company-1"])).toBeUndefined();
    expect(client.getQueriesData({ queryKey: ["acquisti-da-fare", "company-1"] })).toHaveLength(1);
  });

  it("lettura rifiutata: nessun numero inventato", async () => {
    state.risposta = { data: null, error: { message: "permesso" } };
    open();
    expect(await screen.findByText(/Non riesco a leggere/)).toBeInTheDocument();
    expect(screen.queryByRole("listitem")).toBeNull();
  });
});
