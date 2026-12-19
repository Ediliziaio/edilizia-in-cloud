/**
 * «Come faccio a togliere il pagamento? Ricordo che c'era un tasto ma non lo trovo più»
 * (26/11/2026, Impresa Vulcano).
 *
 * Nel pannello «Pagamenti e residuo» della fattura ricevuta non c'era nessun comando per
 * annullare un pagamento: la tabella sapeva dire «Pagamento annullato», ma non c'era modo di
 * annullarlo. Il tasto che l'azienda ricordava è la pastiglia verde dell'elenco, che dentro il
 * pannello non si vede.
 *
 * Qui si tiene fermo: il comando c'è su ogni riga che si può togliere, chiede conferma, passa la
 * versione (il controllo di concorrenza del database) e NON appare dove il database dice che la
 * riga non si tocca — un movimento della tesoreria, uno già annullato, una contropartita.
 */
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { ExpensePaymentDialog } from "@/components/orders/ExpensePaymentDialog";

Element.prototype.scrollIntoView ??= () => {};

interface Movimento {
  id: string; data: string; importo: number; direzione: string; banca: string | null;
  riferimento: string | null; storno_di: string | null; conto: string; metodo: string | null;
  fonte: string; versione: string | null; non_annullabile: string | null;
}

const fake = vi.hoisted(() => ({
  rpc: vi.fn(),
  readonly: false,
  permesso: true,
  movimenti: [] as Movimento[],
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: fake.rpc } }));
vi.mock("@/hooks/useContiPrimaNota", () => ({ useContiPrimaNota: () => ({ data: [] as never[], isError: false, isFetching: false }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({
  canViewCosts: true, solaLettura: fake.readonly, canViewSubappaltatoriAmministrazione: false,
  canViewTesoreria: bank.read, canReconcileBankTransactions: bank.write, canManagePayments: false, isAdmin: false,
}) }));

const pagamento = (p: Partial<Movimento> = {}): Movimento => ({
  id: "pn1", data: "2026-11-04", importo: 400, direzione: "uscita", banca: null,
  riferimento: "Segnata pagata dalla fattura ricevuta", storno_di: null, conto: "Banca Beta",
  metodo: "bonifico", fonte: "prima_nota", versione: "2026-11-04T08:43:58.134149+00",
  non_annullabile: null, ...p,
});

beforeEach(() => {
  fake.readonly = false;
  fake.permesso = true;
  fake.movimenti = [pagamento()];
  fake.rpc.mockReset();
  vi.stubGlobal("BroadcastChannel", undefined);
  fake.rpc.mockImplementation(async (name: string) => {
    if (name === "dettaglio_pagamento_costo") {
      return { data: { id: "cost", company_id: "az", nome: "Fattura SILTE", totale: 1220, pagato: 400, residuo: 820, da_verificare: false, puo_registrare_pagamento: fake.permesso, puo_togliere_pagamento: fake.permesso, movimenti: fake.movimenti }, error: null };
    }
    if (name === "pagamento_costo_annulla") return { data: { via: "saldo_rapido", annullato: true }, error: null };
    throw new Error(`RPC inattesa ${name}`);
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const monta = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <ExpensePaymentDialog costId="cost" onClose={vi.fn()} />
  </QueryClientProvider>,
);

describe("togliere un pagamento dal pannello della fattura", () => {
  it("il comando c'è, chiede conferma e passa la versione del pagamento", async () => {
    monta();
    fireEvent.click(await screen.findByRole("button", { name: "Togli" }));
    expect(screen.getByText("Togliere il pagamento di 400,00 €?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Togli il pagamento" }));
    await waitFor(() => expect(fake.rpc).toHaveBeenCalledWith("pagamento_costo_annulla", {
      p_movimento: "pn1", p_versione: "2026-11-04T08:43:58.134149+00",
    }));
  });

  it("non parte niente se si annulla la conferma", async () => {
    monta();
    fireEvent.click(await screen.findByRole("button", { name: "Togli" }));
    fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(screen.queryByText("Togliere il pagamento di 400,00 €?")).toBeNull());
    expect(fake.rpc.mock.calls.filter(([n]) => n === "pagamento_costo_annulla")).toHaveLength(0);
  });

  it("dove il database dice di no il comando non appare, e il motivo resta leggibile", async () => {
    fake.movimenti = [pagamento({ banca: "tx1", fonte: "banca", versione: null,
      non_annullabile: "Viene dalla tesoreria: scollegalo dal movimento di banca." })];
    monta();
    await screen.findByText("Pagamento in banca");
    expect(screen.queryByRole("button", { name: "Togli" })).toBeNull();
    expect(screen.getByTitle("Viene dalla tesoreria: scollegalo dal movimento di banca.")).toBeTruthy();
  });

  it("distingue due importi uguali e offre la rimozione soltanto per la prima nota", async () => {
    const motivo = "Viene dalla tesoreria: scollegalo dal movimento di banca.";
    fake.movimenti = [
      pagamento({ importo: 503.25, data: "2026-09-10" }),
      pagamento({ id: "b2", importo: 503.25, data: "2026-09-30", banca: "tx1", fonte: "banca", versione: null, non_annullabile: motivo }),
    ];
    monta();
    expect(await screen.findByText(motivo)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Togli" }));
    expect(screen.getByText("Togliere il pagamento di 503,25 €?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Togli il pagamento" }));
    await waitFor(() => expect(fake.rpc).toHaveBeenCalledWith("pagamento_costo_annulla", expect.objectContaining({p_movimento:"pn1"})));
  });

  it("in sola lettura non si tocca niente", async () => {
    fake.readonly = true;
    monta();
    await screen.findByText("Fattura SILTE");
    expect(screen.queryByRole("button", { name: "Togli" })).toBeNull();
  });

  it("non offre azioni quando il server concede solo la lettura dei costi", async () => {
    fake.permesso = false;
    monta();
    await screen.findByText("Fattura SILTE");
    expect(screen.queryByRole("button", { name: "Togli" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Registra pagamento" })).toBeNull();
  });
});

const bank = vi.hoisted(() => ({ read: false, write: false, rpc: vi.fn() }));
vi.mock("@/lib/finance/bankWorkspace", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/finance/bankWorkspace")>(),
  bankRpc: bank.rpc,
}));
vi.mock("@/components/tesoreria/BankMovementDetail", () => ({
  BankMovementDetail: ({ company, id, onClose }: { company: string; id: string; onClose: () => void }) =>
    <button onClick={onClose}>Movimento {company} {id}</button>,
}));

describe("abbinamenti bancari dalla fattura", () => {
  beforeEach(() => {
    bank.read = true;
    bank.write = true;
    bank.rpc.mockReset();
    fake.movimenti = ["2026-09-30","2026-11-02"].map((data, i) => pagamento({
      id: "ric" + i, banca: "tx" + i, data, importo: 4350, versione: null, fonte: "banca",
      riferimento: "RiBa " + i, non_annullabile: "Viene dalla tesoreria",
    }));
    bank.rpc.mockImplementation(async (name: string, args: { p_tx: string }) => {
      if (name === "bank_movimento_dettaglio") return { id: args.p_tx, links: { financial: [
        { id: "altra", amount: 4350, kind: "quota_fornitore", split: true },
        { id: "ric" + args.p_tx.slice(-1), amount: 4350, kind: "quota_fornitore", split: true },
      ] } };
      return { tipo: "quota_fornitore" };
    });
  });
  afterEach(() => { bank.read = false; bank.write = false; });

  it("apre il movimento scelto e torna alla fattura senza scritture", async () => {
    monta();
    fireEvent.click((await screen.findAllByText("Apri movimento bancario"))[1]);
    fireEvent.click(await screen.findByText("Movimento az tx1"));
    expect(screen.getAllByText("Apri movimento bancario")).toHaveLength(2);
    expect(bank.rpc).not.toHaveBeenCalled();
  });

  it("distingue due RiBa uguali, verifica e rimuove una sola quota anche con doppio clic", async () => {
    monta();
    fireEvent.click((await screen.findAllByText("Annulla abbinamento"))[1]);
    await screen.findByText(/Questa quota tornerà/);
    expect(screen.getByRole("alertdialog")).toHaveTextContent("02/11/2026");
    expect(screen.getByRole("alertdialog")).toHaveTextContent("4.350,00");
    expect(bank.rpc.mock.calls).toEqual([["bank_movimento_dettaglio", { p_company: "az", p_tx: "tx1" }]]);
    const button = screen.getByText("Conferma scollegamento");
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(bank.rpc.mock.calls.slice(1)).toEqual([["scollega_riga_ripartita", { p_riconciliazione: "ric1" }]]);
    await waitFor(() => expect(fake.rpc.mock.calls.filter(([n]) => n === "dettaglio_pagamento_costo").length).toBeGreaterThan(1));
    expect(fake.rpc.mock.calls.some(([n]) => n === "pagamento_costo_annulla")).toBe(false);
  });

  it("spiega la prova bancaria e consente di rinunciare", async () => {
    fake.movimenti[0].fonte = "prova";
    bank.rpc.mockResolvedValueOnce({ id: "tx0", links: { financial: [
      { id: "ric0", amount: 4350, kind: "pagamento", split: true, existing_payment: true },
    ] } });
    monta();
    fireEvent.click((await screen.findAllByText("Annulla abbinamento"))[0]);
    await screen.findByText(/rimossa la prova bancaria/);
    fireEvent.click(screen.getByText("Annulla"));
    expect(bank.rpc).toHaveBeenCalledTimes(1);
  });

  it.each([{id:"altra"}, {amount:100}, {split:false}, {unmatched_at:"2026-12-01"}])("blocca il collegamento cambiato %o", async change => {
    bank.rpc.mockResolvedValueOnce({ id:"tx0", links:{financial:[
      {id:"ric0", amount:4350, kind:"quota_fornitore", split:true, ...change},
    ]}});
    monta();
    fireEvent.click((await screen.findAllByText("Annulla abbinamento"))[0]);
    await screen.findByText(/Abbinamento cambiato/);
    expect(screen.getByText("Conferma scollegamento")).toBeDisabled();
    expect(bank.rpc).toHaveBeenCalledTimes(1);
  });

  it("in sola lettura consente solo di aprire il movimento", async () => {
    fake.readonly = true;
    monta();
    expect(await screen.findAllByText("Apri movimento bancario")).toHaveLength(2);
    expect(screen.queryByText("Annulla abbinamento")).toBeNull();
  });
});
