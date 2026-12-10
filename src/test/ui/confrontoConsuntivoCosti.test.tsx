import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const mock = vi.hoisted(() => ({ from: vi.fn(), economia: vi.fn(), letture: [] as { tabella: string; filtri: unknown[][] }[], righe: {} as Record<string, unknown[]> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mock.from } }));
vi.mock("@/lib/economiaCommesse", () => ({ leggiEconomiaCommesse: mock.economia }));
import { ConfrontoConsuntivoCosti } from "@/components/quotes/ConfrontoConsuntivoCosti";
import { leggiConsuntivoCostiCollegato } from "@/lib/preventivi/consuntivoCostiCollegato";
const ambito = { companyId: "azienda-a", documentoId: "computo-a", tipo: "computo" as const };
beforeEach(() => {
  mock.letture = []; mock.righe = { quotes: [{ id: "quote-a" }], orders: [{ id: "commessa-a", company_id: "azienda-a", order_code: "C-1" }] };
  mock.economia.mockReset().mockResolvedValue([{ id: "commessa-a", consuntivo: 80 }]);
  mock.from.mockReset().mockImplementation((tabella: string) => {
    const lettura = { tabella, filtri: [] as unknown[][] }; mock.letture.push(lettura);
    const chain = { select: vi.fn(), eq: vi.fn(), is: vi.fn(), limit: vi.fn(), abortSignal: vi.fn() };
    for (const nome of ["select", "eq", "is", "limit"] as const) chain[nome].mockImplementation((...args: unknown[]) => { lettura.filtri.push([nome, ...args]); return chain; });
    chain.abortSignal.mockResolvedValue({ data: mock.righe[tabella] ?? [], error: null }); return chain;
  });
});
describe("consuntivo della sola commessa collegata", () => {
  it("filtra entrambi i collegamenti per azienda e l'economia per identificativo preciso", async () => {
    expect(await leggiConsuntivoCostiCollegato(ambito)).toMatchObject({ costo: 80, commessaId: "commessa-a", numero: "C-1" });
    expect(mock.letture[0].filtri).toContainEqual(["eq", "company_id", "azienda-a"]);
    expect(mock.letture[0].filtri).toContainEqual(["eq", "source", "modulo:computo:computo-a"]);
    expect(mock.letture[1].filtri).toContainEqual(["eq", "company_id", "azienda-a"]);
    expect(mock.letture[1].filtri).toContainEqual(["eq", "quote_id", "quote-a"]);
    expect(mock.letture[1].filtri).toContainEqual(["select", "id,company_id,order_code"]);
    expect(mock.letture[1].filtri).toContainEqual(["is", "deleted_at", null]);
    expect(mock.economia).toHaveBeenCalledWith(["commessa-a"], expect.objectContaining({ companyId: "azienda-a" }));
  });
  it("non usa un collegamento ambiguo, di altra azienda o un dato economico di altra commessa", async () => {
    mock.righe.orders.push({ id: "altra", company_id: "azienda-a" });
    expect(await leggiConsuntivoCostiCollegato(ambito)).toBeNull();
    expect(mock.economia).not.toHaveBeenCalled();
    mock.righe.orders = [{ id: "commessa-a", company_id: "azienda-b" }];
    expect(await leggiConsuntivoCostiCollegato(ambito)).toBeNull();
    mock.righe.orders = [{ id: "commessa-a", company_id: "azienda-a" }];
    mock.economia.mockResolvedValue([{ id: "altra", consuntivo: 500 }]);
    expect(await leggiConsuntivoCostiCollegato(ambito)).toMatchObject({ costo: null, completo: false });
  });
  it("non legge prima dell'apertura e mostra il confronto come provvisorio", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><ConfrontoConsuntivoCosti ambito={ambito} previsto={100} puoVedereCosti /></QueryClientProvider>);
    expect(mock.from).not.toHaveBeenCalled();
    const details = screen.getByText("Confronta con i costi della commessa").closest("details")!;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    await waitFor(() => expect(screen.getByText(/Differenza/)).toBeInTheDocument());
    expect(screen.getByText(/Confronto provvisorio/)).toBeInTheDocument();
  });
  it("non legge né espone la sezione senza il permesso costi", () => {
    render(<QueryClientProvider client={new QueryClient()}><ConfrontoConsuntivoCosti ambito={ambito} previsto={100} puoVedereCosti={false} /></QueryClientProvider>);
    expect(screen.queryByText("Confronta con i costi della commessa")).not.toBeInTheDocument();
    expect(mock.from).not.toHaveBeenCalled();
  });
});
