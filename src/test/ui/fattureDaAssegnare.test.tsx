import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const righe: Record<string, unknown>[] = [
  { id: "f1", numero_fattura: "88", data_fattura: "2026-10-12", cedente_ragione_sociale: "Edilcemento", totale_documento: 2440, order_match_confidenza: 0.9,
    costo: { id: "c1", updated_at: "2026-12-01T10:00:00Z", order_id: null, supplier: { tipo: "materiali" } }, suggerito: { id: "o1", order_code: "O-0012", client_name: "Rossi", deleted_at: null } },
  { id: "f2", numero_fattura: "9", data_fattura: "2026-10-10", cedente_ragione_sociale: "TIM", totale_documento: 61, order_match_confidenza: null,
    costo: { id: "c2", order_id: null, supplier: { tipo: "generali" } }, suggerito: null },
  { id: "f6", cedente_ragione_sociale: "Magazzino", costo: { id: "c6", amount: 125, quota_magazzino: 125 } },
  { id: "f4", cedente_ragione_sociale: "Ripartita", costo: { id: "c4", allocations: [{ order_id:"a", pct:50 }, { order_id:"b", pct:50 }] } },
  { id: "f5", cedente_ragione_sociale: "Generale", protocollo_spese_generali: true, costo: { id:"c5" } },
  { id: "f3", numero_fattura: "10", data_fattura: "2026-10-09", cedente_ragione_sociale: "Ferramenta", totale_documento: 100, order_match_confidenza: null,
    costo: { id: "c3", order_id: null, supplier: null }, suggerito: null },
];
let versioneServer = "2026-12-01T10:00:00Z";
const aggiornati: unknown[] = [];
const lettura: Record<string, unknown> = {};
for (const m of ["select", "eq", "is", "order"]) lettura[m] = () => lettura;
lettura.range = () => Promise.resolve({ data: righe, error: null });
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      ...lettura,
      update: (v: unknown) => {
        const condizioni: Record<string, unknown> = {};
        const filtra = (campo: string, valore: unknown) => { condizioni[campo] = valore; return fine; };
        const fine = { eq: filtra, is: filtra, select: async () => {
          if (condizioni.updated_at !== versioneServer) return { data: [], error: null as unknown };
          aggiornati.push({ v, condizioni });
          return { data: [{ id: condizioni.id }], error: null as unknown };
        } };
        return fine;
      },
    }),
  },
}));
import { toast } from "sonner";
import { FattureDaAssegnare } from "@/components/fatturazione/FattureDaAssegnare";

describe("fatture registrate senza commessa", () => {
  it("mostra e apre anche la fattura senza suggerimenti in sola lettura", async () => {
    const apri = vi.fn();
    render(<QueryClientProvider client={new QueryClient()}><FattureDaAssegnare companyId="a" variante="pillola" puoModificare={false} onApri={apri} /></QueryClientProvider>);
    fireEvent.click(await screen.findByText("Senza commessa"));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ferramenta" } });
    expect(screen.queryByText("Edilcemento")).toBeNull();
    expect(screen.getByText("Ferramenta")).toBeVisible();
    fireEvent.click(screen.getByText("Apri fattura"));
    expect(apri).toHaveBeenCalledWith("f3");
  });
  it("può assegnare una fattura senza proposta anche fuori dall’anno selezionato", async () => {
    const collega = vi.fn();
    render(<QueryClientProvider client={new QueryClient()}><FattureDaAssegnare companyId="a" variante="pillola" puoModificare onCollega={collega} /></QueryClientProvider>);
    fireEvent.click(await screen.findByText("Senza commessa"));
    expect(screen.queryByText("Ripartita")).toBeNull();
    expect(screen.queryByText("Generale")).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "10" } });
    fireEvent.click(screen.getByText("Scegli commessa"));
    expect(collega).toHaveBeenCalledWith(expect.objectContaining({ id: "f3", companyCostId: "c3" }));
  });
  it("se un collega modifica il costo, non conferma la proposta superata", async () => {
    render(<QueryClientProvider client={new QueryClient()}><FattureDaAssegnare companyId="a" puoModificare /></QueryClientProvider>);
    fireEvent.click(await screen.findByText(/2 fatture registrate senza commessa/));
    versioneServer = "2026-12-01T11:00:00Z";
    try {
      fireEvent.click(screen.getByText(/Assegna a O-0012/));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Il costo è cambiato")));
      expect(aggiornati).toHaveLength(0);
    } finally {
      versioneServer = "2026-12-01T10:00:00Z";
    }
  });

  it("conferma la commessa proposta in un clic; le spese generali non si chiedono", async () => {
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><FattureDaAssegnare companyId="a" puoModificare /></QueryClientProvider>);
    // Di norma chiuso: è un promemoria, non deve spingere via la tabella.
    fireEvent.click(await screen.findByText(/2 fatture registrate senza commessa/));
    expect(screen.queryByText("TIM")).toBeNull();
    expect(screen.getByText(/1 senza proposta/)).toBeTruthy();
    fireEvent.click(screen.getByText(/Assegna a O-0012/));
    await waitFor(() => expect(aggiornati).toEqual([{ v: { order_id: "o1" }, condizioni: { id: "c1", company_id: "a", order_id: null, purchase_order_id: null, updated_at: "2026-12-01T10:00:00Z" } }]));
  });
});
