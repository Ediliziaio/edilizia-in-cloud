import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { RateIncasso } from "@/components/tesoreria/BankMovementDetail";
const fake = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/finance/bankWorkspace", async (original) => ({ ...(await original()), bankRpc: fake.rpc }));
describe("rate di un incasso bancario", () => {
  it("mostra le rate accertate solo dopo la richiesta", async () => {
    fake.rpc.mockReset();
    fake.rpc.mockResolvedValue({ verificabile: true, rate: [
      { id: "r1", data_scadenza: "2026-01-15", importo: 50 }, { id: "r2", data_scadenza: "2026-02-15", importo: 20 },
    ] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><RateIncasso company="c1" riconciliazione="r1" /></QueryClientProvider>);
    expect(fake.rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Rate" }));
    expect(await screen.findByText(/15 gen 2026/)).toBeInTheDocument();
    expect(screen.getByText(/15 feb 2026/)).toBeInTheDocument();
    expect(fake.rpc).toHaveBeenCalledWith("banca_rate_incasso", { p_company: "c1", p_riconciliazione: "r1" });
  });
  it("mostra l’incasso verificato senza scadenza", async () => {
    fake.rpc.mockReset();
    fake.rpc.mockResolvedValue({ verificabile: true, rate: [], senza_scadenza: 30 });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><RateIncasso company="c1" riconciliazione="r3" /></QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Rate" }));
    expect(await screen.findByText(/Incasso senza scadenza/)).toBeInTheDocument();
    expect(screen.queryByText("Da verificare")).not.toBeInTheDocument();
  });
  it("indica da verificare quando manca una mappa certa", async () => {
    fake.rpc.mockReset();
    fake.rpc.mockResolvedValue({ verificabile: false, rate: [] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><RateIncasso company="c1" riconciliazione="r2" /></QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Rate" }));
    expect(await screen.findByText("Da verificare")).toBeInTheDocument();
  });
});
