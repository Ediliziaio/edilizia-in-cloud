import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { RibaDaPagare } from "@/components/scadenzario/RibaDaPagare";
import type { Scadenza, ScadenzarioFilters } from "@/hooks/useScadenzario";

const xlsx = vi.hoisted(() => vi.fn(async () => new ArrayBuffer(0)));
vi.mock("@/lib/finance/collegamentiFinanza", async (o) => ({ ...await o<object>(), oggiIso: () => "2026-12-22" }));
vi.mock("@/lib/scadenzario/esportaScadenzario", async (o) => ({ ...await o<object>(), generaXlsx: xlsx, scaricaBuffer: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(() => { cleanup(); xlsx.mockClear(); });

const riga = (id: string, due_date: string, x: Record<string, unknown> = {}) => ({
  id, direction: "uscita", status: "da_pagare", amount: 100, paid_amount: 0, due_date, payment_method: "riba",
  suppliers: { name: `Fornitore ${id}` }, auto_source: "fonte_costo", cost_id: id, ...x,
}) as unknown as Scadenza;

async function apri(carica: (f: ScadenzarioFilters) => Promise<Scadenza[]>, onApri = vi.fn()) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <RibaDaPagare companyId="c" carica={carica} onApri={onApri} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Ri.Ba. da pagare" }));
  return within(await screen.findByRole("dialog"));
}
const dati = async (f: ScadenzarioFilters) => f.dateFrom
  ? [riga("uno", "2026-12-31"), riga("due", "2027-01-10", { auto_source: "fonte_fattura", cost_id: null, fattura_ricevuta_id: "f" })]
  : [riga("vecchia", "2026-10-31"), riga("nel-giro", "2026-12-15")];

describe("Ri.Ba. da pagare", () => {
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
});
