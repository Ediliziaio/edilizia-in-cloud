import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

// Una commessa con un ordine d'acquisto e la sua bolla, più una bolla caricata
// dall'ufficio sulla commessa senza ordine.
const stato = vi.hoisted(() => ({ attesa: false, rotta: "" }));
const DATI: Record<string, (filtri: Record<string, unknown>) => unknown[]> = {
  purchase_orders: () => [{ id: "po1", oda_number: "ODA-001", suppliers: { name: "Aluplast" } }],
  ddt_ricezione: (f) => f.order_id
    ? [{ id: "d2", purchase_order_id: null, numero_ddt: "B-77", data_ricezione: "2026-10-29", stato: "verificato", has_damages: false, non_conformita: null, suppliers: { name: "Edil Forniture" } }]
    : [{ id: "d1", purchase_order_id: "po1", numero_ddt: "DDT-043", data_ricezione: "2026-09-24", stato: stato.attesa ? "atteso" : "verificato", has_damages: false, non_conformita: null }],
  ddt_righe: () => stato.attesa ? [{ id: "r1", ddt_ricezione_id: "d1", descrizione: "Gres", quantita: 10, unita_misura: "mq" }] : [],
  campo_acquisti: () => [],
  documenti_fiscali: () => [],
};
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      const filtri: Record<string, unknown> = {};
      const q: Record<string, unknown> = {};
      Object.assign(q, {
        select: () => q, order: () => q, is: () => q, neq: () => q,
        eq: (k: string, v: unknown) => { filtri[k] = v; return q; },
        in: (k: string, v: unknown) => { filtri[k] = v; return q; },
        range: () => Promise.resolve(stato.rotta === tabella ? { data: null, error: { message: "rete" } } : { data: (DATI[tabella] ?? (() => []))(filtri), error: null }),
      });
      return q;
    },
    // La merce entrata prima della bolla e poi collegata alla sua riga.
    rpc: () => Promise.resolve(stato.rotta === "quote" ? { data: null, error: { message: "rete" } } : { data: [{ ddt_riga_id: "r1", quantita: 10 }], error: null }),
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "co" } }) }));
const permessi = vi.hoisted(() => ({ solaLettura: false, canEditWarehouse: true, canViewCosts: true, canViewBilling: false }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => permessi }));
vi.mock("@/components/ddt/NewDDTDialog", () => ({
  NewDDTDialog: (p: { open: boolean; prefillOrderId?: string; restaQui?: boolean }) =>
    p.open ? <div role="dialog">Nuova bolla per {p.prefillOrderId} {p.restaQui ? "resta qui" : ""}</div> : null,
}));
import { OrderBolleDdtCard } from "@/components/orders/OrderDocumentiFornitore";

describe("Bolle della commessa", () => {
  it("mostra anche la bolla caricata sulla commessa senza ordine d'acquisto, col suo fornitore", async () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><OrderBolleDdtCard orderId="o1" /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText(/N° B-77/)).toBeInTheDocument();
    expect(screen.getByText("Edil Forniture")).toBeInTheDocument();
    expect(screen.getByText(/N° DDT-043/)).toBeInTheDocument();
    expect(screen.getByText("Aluplast")).toBeInTheDocument();
    // Il numero dell'ordine sta per conto suo: in coda al nome finiva tagliato proprio lui.
    expect(screen.getByText("ODA-001")).toBeInTheDocument();
  });

  it("a parità di data mette prima l'ultima registrata", async () => {
    const prima = DATI.ddt_ricezione;
    DATI.ddt_ricezione = (f) => f.order_id ? [
      { id: "a", purchase_order_id: null, numero_ddt: "B-2", data_ricezione: "2026-12-23", created_at: "2026-12-23T09:00:00Z", stato: "verificato", suppliers: { name: "X" } },
      { id: "b", purchase_order_id: null, numero_ddt: "B-3", data_ricezione: "2026-12-23", created_at: "2026-12-23T11:00:00Z", stato: "verificato", suppliers: { name: "X" } },
      { id: "c", purchase_order_id: null, numero_ddt: "B-1", data_ricezione: "2026-12-23", created_at: "2026-12-23T07:00:00Z", stato: "verificato", suppliers: { name: "X" } },
      { id: "d", purchase_order_id: null, numero_ddt: "B-0", data_ricezione: "2026-12-20", created_at: "2026-12-23T12:00:00Z", stato: "verificato", suppliers: { name: "X" } },
    ] : [];
    try {
      render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><OrderBolleDdtCard orderId="o1" /></MemoryRouter></QueryClientProvider>);
      await screen.findByText(/N° B-3/);
      expect(screen.getAllByText(/^N° B-/).map((e) => e.textContent)).toEqual(["N° B-3", "N° B-2", "N° B-1", "N° B-0"]);
    } finally { DATI.ddt_ricezione = prima; }
  });

  describe("bolla attesa: quanta merce è già arrivata", () => {
    const apri = async () => {
      render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><OrderBolleDdtCard orderId="o1" /></MemoryRouter></QueryClientProvider>);
      return (await screen.findByText(/N° DDT-043/)).closest("tr")!;
    };
    beforeEach(() => { stato.attesa = true; stato.rotta = ""; });
    afterEach(() => { stato.attesa = false; stato.rotta = ""; cleanup(); });
    it("conta la merce entrata prima e poi collegata", async () => {
      expect(await apri()).toHaveTextContent("Arrivata");
    });
    it.each(["quote", "ddt_consegne", "ddt_righe"])("se non si legge (%s) dice «Stato non letto», non «Attesa»", async (rotta) => {
      stato.rotta = rotta;
      const riga = await apri();
      expect(riga).toHaveTextContent("Stato non letto");
      expect(riga).not.toHaveTextContent("Attesa");
    });
  });

  it("il valore della merce è un costo: senza «Costi» né «Fatturazione» la colonna non c'è", async () => {
    const apri = () => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><OrderBolleDdtCard orderId="o1" /></MemoryRouter></QueryClientProvider>);
    try {
      apri();
      await screen.findByText(/N° DDT-043/);
      expect(screen.getByRole("columnheader", { name: /^Valore/ })).toBeInTheDocument();
      cleanup();
      permessi.canViewCosts = false;
      apri();
      await screen.findByText(/N° DDT-043/);
      expect(screen.queryByRole("columnheader", { name: /^Valore/ })).not.toBeInTheDocument();
    } finally { permessi.canViewCosts = true; }
  });

  it("«Carica bolla» apre il popup già sulla commessa, e dopo si resta qui", async () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><OrderBolleDdtCard orderId="o1" /></MemoryRouter></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: /Carica bolla/ }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Nuova bolla per o1 resta qui");
  });
});
