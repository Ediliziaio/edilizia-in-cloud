import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PreventivoDaAggiornare } from "@/components/marketing/preventivi/PreventivoDaAggiornare";

const m = vi.hoisted(() => ({
  duplica: vi.fn(), rpc: vi.fn(), error: vi.fn(), success: vi.fn(), lettura: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: m.success, error: m.error } }));
vi.mock("@/lib/quotes/duplicaPreventivo", () => ({ duplicaPreventivo: m.duplica }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: m.rpc,
    from: () => {
      const q = { select: () => q, eq: () => q, not: () => q, order: () => q, range: m.lettura,
        in: async () => ({data: [{id: "v", quantita: 3}]}) };
      return q;
    },
  },
}));
beforeEach(() => {
  vi.clearAllMocks();
  m.duplica.mockResolvedValue({ id: "copia" });
  m.lettura.mockResolvedValue({data: [{
    id: "r", name: "Posa", computo_voce_id: "v", quantity: 1, unit_price: 10, discount_percent: 5,
  }]});
});
afterEach(cleanup);

function apri(bozza: boolean) {
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  render(<MemoryRouter><QueryClientProvider client={client}>
    <PreventivoDaAggiornare quoteId="originale" companyId="azienda" bozza={bozza} />
  </QueryClientProvider></MemoryRouter>);
}

it("aggiorna la bozza con una sola chiamata e i valori mostrati", async () => {
  m.rpc.mockResolvedValue({data: 1});
  apri(true);
  fireEvent.click(await screen.findByText("Aggiorna le quantità"));
  await waitFor(() => expect(m.success).toHaveBeenCalledOnce());
  expect(m.duplica).not.toHaveBeenCalled();
  expect(m.rpc).toHaveBeenCalledExactlyOnceWith("aggiorna_quantita_da_computo", {
    p_company_id: "azienda", p_quote_id: "originale",
    p_variazioni: [{voce: "v", prima: 1, dopo: 3, prezzo: 10, sconto: 5}],
  });
});

it("se mancano righe nella copia non dichiara successo e non tocca l'originale", async () => {
  m.rpc.mockResolvedValue({data: 0});
  apri(false);
  fireEvent.click(await screen.findByText("Crea una revisione aggiornata"));
  await waitFor(() => expect(m.error).toHaveBeenCalledOnce());
  expect(m.rpc).toHaveBeenCalledExactlyOnceWith("aggiorna_quantita_da_computo", expect.objectContaining({p_quote_id: "copia"}));
  expect(m.success).not.toHaveBeenCalled();
});

it("consente di riprovare la lettura dopo un errore", async () => {
  m.lettura.mockResolvedValueOnce({error: new Error("offline")});
  apri(true);
  fireEvent.click(await screen.findByText("Riprova"));
  expect(await screen.findByText("Aggiorna le quantità")).toBeTruthy();
  expect(m.rpc).not.toHaveBeenCalled();
});
