import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/** 30/12/2026 — Riga ricevuta con sconto: la rettifica ricalcola lo sconto e mostra il totale prima di salvare. */
const rpc = vi.hoisted(() => vi.fn().mockResolvedValue({ error: null }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import { RettificaQuantitaOda, anteprimaRettifica } from "@/components/orders/RettificaQuantitaOda";
import type { PurchaseOrderItem } from "@/hooks/usePurchaseOrders";

const r = (id: string, sort_order: number, quantity: number, discount_fixed: number, ricevuta: number) => ({
  id, sort_order, description: id, quantity, unit_price: 20, discount_percent: 0, discount_fixed, vat_rate: 22, quantity_received: ricevuta, global_discount_amount: 0,
}) as unknown as PurchaseOrderItem;
const righe = [r("P1", 1, 10, 10, 8), r("P2", 2, 5, 0, 5)];
const sconto = { tipo: "amount" as const, valore: 30 };
afterEach(cleanup);

describe("Rettifica quantità di una riga ricevuta con sconto", () => {
  it("fa gli stessi conti del server (provati sul database: 8 pezzi → sconto 8,00, quota 18,10, totale 270,84)", () => {
    const a = anteprimaRettifica({ item: righe[0], righe, sconto }, 8);
    expect(a.scontoFisso).toBe(8);
    expect(a.riga.global_discount_amount).toBe(18.1);
    expect(a.riga.line_total).toBe(133.9);
    expect(a.dopo.totale).toBe(270.84);
  });

  it("mostra il nuovo totale e salva solo a richiesta; mai meno del ricevuto", async () => {
    render(<QueryClientProvider client={new QueryClient()}><RettificaQuantitaOda item={righe[0]} righe={righe} sconto={sconto} updatedAt="2026-12-30T10:00:00Z" /></QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Rettifica quantità" }));
    const campo = screen.getByRole("textbox");
    fireEvent.change(campo, { target: { value: "7" } });
    expect(screen.getByRole("button", { name: "Salva rettifica" })).toBeDisabled();
    fireEvent.change(campo, { target: { value: "8" } });
    expect(within(screen.getByLabelText("Nuovo totale")).getByText(/270,84/)).toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Salva rettifica" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("oda_rettifica_quantita", { p_riga: "P1", p_quantita: 8, p_updated_at: "2026-12-30T10:00:00Z" }));
  });
});
