import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { DaPagare } from "@/components/scadenzario/DaPagare";
import type { Scadenza, ScadenzarioFilters } from "@/hooks/useScadenzario";

const xlsx = vi.hoisted(() => vi.fn(async () => new ArrayBuffer(0)));
vi.mock("@/lib/finance/collegamentiFinanza", async (o) => ({ ...await o<object>(), oggiIso: () => "2026-12-22" }));
vi.mock("@/lib/scadenzario/esportaScadenzario", async (o) => ({ ...await o<object>(), generaXlsx: xlsx, scaricaBuffer: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const h = vi.hoisted(() => ({ paga: vi.fn(async (_: Record<string, unknown>) => ({})), rpc: vi.fn(async (_n: string, _a: unknown) => ({ data: null as unknown, error: null as unknown })) }));
vi.mock("@/lib/orders/expensePayments", () => ({ registerExpensePayment: h.paga }));
vi.mock("@/hooks/useContiPrimaNota", () => ({ useContiPrimaNota: () => ({ data: [{ valore: "b", etichetta: "Conto", bank_account_id: "b", conto_liquidita_id: null as string | null, account_label: "Conto" }] }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: h.rpc } }));
afterEach(() => { cleanup(); xlsx.mockClear(); h.paga.mockReset().mockResolvedValue({}); h.rpc.mockReset().mockResolvedValue({ data: null, error: null }); });

const riga = (id: string, due_date: string, x: Record<string, unknown> = {}) => ({
  id, direction: "uscita", status: "da_pagare", amount: 100, paid_amount: 0, due_date, payment_method: "riba",
  suppliers: { name: `Fornitore ${id}` }, auto_source: "fonte_costo", cost_id: id, ...x,
}) as unknown as Scadenza;

async function apri(carica: (f: ScadenzarioFilters) => Promise<Scadenza[]>, onApri = vi.fn(), altro: { puoPagare?: boolean; vedeBanca?: boolean } = {}) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <DaPagare companyId="c" carica={carica} onApri={onApri} {...altro} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Da pagare" }));
  return within(await screen.findByRole("dialog"));
}
const dati = async (f: ScadenzarioFilters) => f.dateFrom
  ? [riga("uno", "2026-12-31"), riga("due", "2027-01-10", { auto_source: "fonte_fattura", cost_id: null, fattura_ricevuta_id: "f" })]
  : [riga("vecchia", "2026-10-31"), riga("nel-giro", "2026-12-15")];

describe("Da pagare", () => {
  it("si apre già sul giro giusto, chiedendo solo Ri.Ba. in uscita ancora aperte", async () => {
    const carica = vi.fn(dati);
    const d = await apri(carica);
    await d.findByText("Fornitore uno");
    expect(carica).toHaveBeenCalledWith({ direction: "uscita", soloAperte: true, metodo: "riba", dateFrom: "2026-12-11", dateTo: "2027-01-10" });
    expect(d.getByText("Da registrare")).toBeTruthy();
    expect(d.getByText("200,00 €", { selector: "strong" })).toBeTruthy();
  });

  it("le arretrate si aggiungono con una spunta, senza contare due volte quelle del giro", async () => {
    const d = await apri(vi.fn(dati));
    fireEvent.click(await d.findByRole("checkbox"));
    expect(d.getByText("Fornitore vecchia")).toBeTruthy();
    expect(d.queryByText("Fornitore nel-giro")).toBeNull();
    fireEvent.click(d.getByRole("button", { name: "Scarica Excel" }));
    await waitFor(() => expect(xlsx).toHaveBeenCalledOnce());
    expect((xlsx.mock.calls[0] as unknown as [{ id: string }[]])[0].map(r => r.id).sort()).toEqual(["due", "uno", "vecchia"]);
  });

  it("cambia mese, e la riga apre la fattura", async () => {
    const carica = vi.fn(dati), onApri = vi.fn();
    const d = await apri(carica, onApri);
    fireEvent.click(await d.findByText("Fornitore uno"));
    expect(onApri).toHaveBeenCalledWith(expect.objectContaining({ id: "uno" }));
    fireEvent.click(d.getByRole("button", { name: "Mese dopo" }));
    await waitFor(() => expect(carica).toHaveBeenCalledWith(expect.objectContaining({ dateFrom: "2027-01-11", dateTo: "2027-02-10" })));
  });

  it("se la lettura fallisce lo dice: mai un elenco vuoto o un file a metà", async () => {
    const d = await apri(vi.fn(async () => { throw new Error("rete"); }));
    expect(await d.findByText(/Non riesco a caricare le scadenze/)).toBeTruthy();
    expect(d.queryByRole("button", { name: "Scarica Excel" })).toBeNull();
  });

  it("cambia modalità: bonifici, SDD o tutto, con la stessa finestra", async () => {
    const carica = vi.fn(dati);
    const d = await apri(carica);
    fireEvent.click(d.getByRole("button", { name: "Bonifici" }));
    await waitFor(() => expect(carica).toHaveBeenCalledWith(expect.objectContaining({ metodo: "bonifico", dateFrom: "2026-12-11" })));
    fireEvent.click(d.getByRole("button", { name: "Tutto" }));
    await waitFor(() => expect(carica).toHaveBeenCalledWith({ direction: "uscita", soloAperte: true, dateFrom: "2026-12-11", dateTo: "2027-01-10" }));
  });

  it("chi non può pagare non vede i comandi che scrivono", async () => {
    const d = await apri(vi.fn(dati));
    await d.findByText("Fornitore uno");
    expect(d.queryByRole("button", { name: "Segna pagate" })).toBeNull();
    expect(d.queryByRole("button", { name: /Registra le fatture/ })).toBeNull();
  });

  it("segna pagate: propone solo le scadute, chiede conferma, manda una richiesta per riga", async () => {
    const d = await apri(vi.fn(dati), vi.fn(), { puoPagare: true });
    fireEvent.click(await d.findByRole("checkbox"));
    fireEvent.click(d.getByRole("button", { name: "Segna pagate" }));
    const di = (n: string) => d.getByRole("checkbox", { name: `Segna pagata: Fornitore ${n}` });
    expect(di("vecchia").getAttribute("aria-checked")).toBe("true");
    expect(di("uno").getAttribute("aria-checked")).toBe("false");
    expect((di("due") as HTMLButtonElement).disabled).toBe(true); // da registrare: non è ancora un costo
    fireEvent.click(di("uno"));
    fireEvent.click(d.getByRole("button", { name: "Segna pagate" }));
    expect(h.paga).not.toHaveBeenCalled();
    expect(d.getByText(/Segno pagate 2 scadenze per 200,00 €, il 22\/12\/2026/)).toBeTruthy();
    fireEvent.click(d.getByRole("button", { name: "Sì, segna pagate" }));
    await waitFor(() => expect(h.paga).toHaveBeenCalledTimes(2));
    expect(h.paga.mock.calls.map(([x]) => x.costId)).toEqual(["vecchia", "uno"]);
    expect(h.paga.mock.calls[0][0]).toMatchObject({ amount: 100, date: "2026-12-22", method: "ri.ba", account: { bankAccountId: "b" } });
  });

  it("una riga rifiutata non ferma le altre, si dice quale, e riprovare usa la stessa richiesta", async () => {
    h.paga.mockRejectedValueOnce(new Error("Importo superiore al residuo"));
    const d = await apri(vi.fn(dati), vi.fn(), { puoPagare: true });
    fireEvent.click(await d.findByRole("checkbox"));
    fireEvent.click(d.getByRole("button", { name: "Segna pagate" }));
    fireEvent.click(d.getByRole("checkbox", { name: "Segna pagata: Fornitore uno" }));
    const paga = async () => { fireEvent.click(await d.findByRole("button", { name: "Segna pagate" })); fireEvent.click(await d.findByRole("button", { name: "Sì, segna pagate" })); };
    await paga();
    expect(await d.findByText(/Importo superiore al residuo/)).toBeTruthy();
    expect(h.paga).toHaveBeenCalledTimes(2);
    await waitFor(() => expect((d.getByRole("button", { name: "Segna pagate" }) as HTMLButtonElement).disabled).toBe(false));
    await paga();
    await waitFor(() => expect(h.paga).toHaveBeenCalledTimes(4));
    expect(h.paga.mock.calls[2][0].requestId).toBe(h.paga.mock.calls[0][0].requestId);
  });

  it("registra insieme le fatture da registrare, una volta sola per fattura", async () => {
    h.rpc.mockResolvedValue({ data: { company_cost_id: "c1" }, error: null });
    const d = await apri(vi.fn(async (f: ScadenzarioFilters) => f.dateFrom
      ? ["a", "b"].map(i => riga(i, "2026-12-31", { auto_source: "fonte_fattura", cost_id: null, fattura_ricevuta_id: "f" })) : []), vi.fn(), { puoPagare: true });
    fireEvent.click(await d.findByRole("button", { name: "Registra le fatture (1)" }));
    expect(h.rpc).not.toHaveBeenCalled();
    fireEvent.click(d.getByRole("button", { name: "Sì, registra" }));
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith("contabilizza_fattura_ricevuta", { p_fattura_id: "f" }));
    expect(h.rpc).toHaveBeenCalledTimes(1);
  });

  it("per le arretrate mostra la distinta aperta che le copre", async () => {
    h.rpc.mockImplementation(async (n) => n === "distinte_registro"
      ? { data: { righe: [{ movimento_id: "m", data: "2026-11-02", strumento: "riba", importo_banca: 900, stato: "da_abbinare" }] }, error: null }
      : { data: { candidati: [], puo_collegare: true }, error: null });
    const d = await apri(vi.fn(dati), vi.fn(), { vedeBanca: true });
    fireEvent.click(await d.findByRole("checkbox"));
    expect(await d.findByText("Distinta Ri.Ba. del 02/11/2026 ancora da chiudere")).toBeTruthy();
    expect(d.getByRole("button", { name: "Apri la distinta" })).toBeTruthy();
  });
});
