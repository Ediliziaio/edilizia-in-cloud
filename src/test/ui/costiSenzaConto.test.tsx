import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/components/fatturazione/SelettoreContoPiano", () => ({
  SelettoreContoPiano: ({ conti, scegli }: { conti: Array<{ id: string; codice: string }>; scegli: (c: unknown) => void }) =>
    <>{conti.map(c => <button key={c.id} onClick={() => scegli(c)}>{c.codice}</button>)}</>,
}));
vi.mock("@/components/fatturazione/ConfermaContoFattura", () => ({
  ConfermaContoFattura: ({ fatturaId, conto }: { fatturaId: string; conto: { codice: string } }) => <p>conferma {fatturaId} {conto.codice}</p>,
}));
import { CostiSenzaConto } from "@/components/contabilita/CostiSenzaConto";
import type { ContoContabile } from "@/lib/contabilita/libroGiornale";

const conto = (id: string, codice: string, natura: ContoContabile["natura"], attivo = true): ContoContabile =>
  ({ id, codice, descrizione: codice, natura, sezione_cee: "CE", voce_cee: null, mastro_id: null, movimentabile: true, attivo });
const conti = [conto("a", "30.06", "costo"), conto("b", "06.01", "attivo"), conto("c", "30.99", "costo", false)];
const fornitore = (n: number) => ({ nome: `Fornitore ${n}`, fattura_id: `f${n}`, collegato: true, fatture: 2, importo: 1000 - n, categorie: n === 1 ? ["mezzi"] : [] });
const apri = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><CostiSenzaConto companyId="az" anno={2026} conti={conti} /></QueryClientProvider>);
afterEach(() => { cleanup(); rpc.mockReset(); });

describe("CostiSenzaConto", () => {
  it("mostra i primi dieci fornitori e apre la conferma sulla fattura giusta, senza salvare da solo", async () => {
    rpc.mockResolvedValue({ data: { fatture: 24, importo: 11922, fornitori: Array.from({ length: 12 }, (_, i) => fornitore(i + 1)) }, error: null });
    apri();
    fireEvent.click(await screen.findByRole("button", { name: /Conto da scegliere · 24 fatture/ }));
    expect(screen.getByText(/Mezzi/)).toBeTruthy();
    expect(screen.getAllByText("30.06")).toHaveLength(10);
    expect(screen.queryByText("06.01")).toBeNull();
    expect(screen.queryByText("30.99")).toBeNull();
    fireEvent.click(screen.getAllByText("30.06")[1]);
    expect(screen.getByText("conferma f2 30.06")).toBeTruthy();
    expect(rpc).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText(/Mostra tutti/));
    expect(screen.getAllByText("30.06")).toHaveLength(12);
  });
  it("sparisce quando non c'è niente da scegliere", async () => {
    rpc.mockResolvedValue({ data: { fatture: 0, importo: 0, fornitori: [] }, error: null });
    const { container } = apri();
    await vi.waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
  it("se la lettura fallisce lo dice", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    apri();
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});
