import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DividiFatturaDialog } from "@/components/mezzi/DividiFatturaDialog";
import type { FatturaMezzi } from "@/lib/mezzi/fatturaMovimenti";

const m = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc } }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));

const fattura = (x: Partial<FatturaMezzi> = {}): FatturaMezzi => ({ id: "f1", numero: "T-1", data: "2026-10-31", fornitore: "TELEPASS S.P.A.", imponibile: 100, totale: 122, suOrdine: false, costo: null, ...x });
const conti = { commesse: [{ order_id: "a", importo: 61 }, { order_id: "b", importo: 30.5 }], generale: 30.5, daDecidere: 0, totale: 122 };
const chiudi = vi.fn();
const mostra = (fatture: FatturaMezzi[], c = conti) => render(<QueryClientProvider client={new QueryClient()}>
  <DividiFatturaDialog tipo="pedaggio" conti={c} commesse={{ a: "COM-A", b: "COM-B" }} fatture={fatture} onClose={chiudi} /></QueryClientProvider>);

describe("divisione della fattura dai pedaggi", () => {
  beforeEach(() => { chiudi.mockReset(); m.rpc.mockReset(); m.rpc.mockResolvedValue({ data: {}, error: null }); });

  it("propone la fattura che torna e manda le quote senza IVA", async () => {
    mostra([fattura(), fattura({ id: "f2", numero: "C-1", imponibile: 27, totale: 33 })]);
    expect(screen.getByText(/I conti tornano/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dividi" }));
    await waitFor(() => expect(chiudi).toHaveBeenCalled());
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc).toHaveBeenCalledWith("fattura_collega_commesse", { p_fattura_id: "f1", p_quote: [{ order_id: "a", importo: 50 }, { order_id: "b", importo: 25 }], p_magazzino: 0, p_magazzino_righe: null });
  });
  it("se i totali non tornano non sceglie da solo e lo dice", () => {
    mostra([fattura({ imponibile: 150, totale: 183 })]);
    expect(screen.getByRole("button", { name: "Dividi" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("status")).toHaveTextContent("La fattura è più alta del file");
    expect(screen.getByRole("button", { name: "Dividi lo stesso" })).toBeEnabled();
  });
  it("non divide finché restano movimenti da decidere", () => {
    mostra([fattura()], { ...conti, generale: 0, daDecidere: 30.5 });
    expect(screen.getByRole("button", { name: "Dividi" })).toBeDisabled();
  });
  it("non rifà una divisione già uguale e avvisa se ne sostituisce un'altra", () => {
    const giusta: FatturaMezzi["costo"] = { order_id: null, quota_magazzino: null, allocations: [{ order_id: "a", pct: 50, importo: 50 }, { order_id: "b", pct: 25, importo: 25 }] };
    const { unmount } = mostra([fattura({ costo: giusta })]);
    expect(screen.getByRole("button", { name: "Già divisa" })).toBeDisabled();
    unmount();
    mostra([fattura({ costo: { order_id: "z", quota_magazzino: null, allocations: [] } })]);
    expect(screen.getByText(/la nuova divisione la sostituisce/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Dividi" })).toBeEnabled();
  });
  it("una fattura su un ordine non si può scegliere, e un errore resta aperto", async () => {
    const { unmount } = mostra([fattura({ suOrdine: true })]);
    expect(screen.getByRole("checkbox")).toBeDisabled();
    unmount();
    m.rpc.mockResolvedValue({ data: null, error: { message: "no" } });
    mostra([fattura()]);
    fireEvent.click(screen.getByRole("button", { name: "Dividi" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Dividi" })).toBeEnabled());
    expect(chiudi).not.toHaveBeenCalled();
  });
});
