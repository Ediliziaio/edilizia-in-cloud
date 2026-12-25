/**
 * Scheda Costi della commessa (18/12/2026): in ogni vista il clic sulla riga apre il costo
 * in una finestra, senza lasciare la commessa. Qui «Altri costi» e «Subappaltatori»; «Tutti»,
 * «Fornitori» e «Manodopera» hanno il loro test accanto agli altri della stessa vista.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { toast } from "sonner";

const dati = vi.hoisted(() => ({ tabelle: {} as Record<string, unknown[]>, quadro: null as unknown, eliminate: null as unknown[] | null, rimossi: [] as string[] }));

// Ogni catena di PostgREST risponde con le righe della sua tabella.
const catena = (tabella: string): unknown => {
  const risposta: { data: unknown[]; error: unknown } = { data: dati.tabelle[tabella] ?? [], error: null };
  const proxy: unknown = new Proxy((): undefined => undefined, {
    get: (_t, p): unknown => (p === "delete" ? () => { risposta.data = dati.eliminate ?? []; return proxy; } : p === "then" ? (ok: (v: unknown) => unknown) => Promise.resolve(risposta).then(ok) : (): unknown => proxy),
  });
  return proxy;
};
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => catena(t),
    rpc: async (): Promise<{ data: unknown; error: unknown }> => ({ data: dati.quadro, error: null }),
    storage: { from: () => ({ createSignedUrl: async (): Promise<{ data: unknown; error: unknown }> => ({ data: null, error: null }),
      remove: async (percorsi: string[]) => { dati.rimossi.push(...percorsi); return { data: null as unknown, error: null as unknown }; } }) },
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-1" }, user: { id: "utente-1" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewSubappaltatori: true, canEditOrders: true }) }));
vi.mock("@/components/sicurezza/SchedaCommessaDialog", () => ({
  SchedaCommessaDialog: ({ destinazione }: { destinazione: { to: string } }) => <div role="dialog">scheda {destinazione.to}</div>,
}));
vi.mock("@/components/orders/ExpensePaymentDialog", () => ({ ExpensePaymentDialog: ({ costId }: { costId: string }) => <div>pagamenti del costo {costId}</div> }));
vi.mock("@/components/orders/SupplierSelect", () => ({ SupplierSelect: (): null => null }));
vi.mock("@/components/orders/OfficeSelect", () => ({ OfficeSelect: (): null => null }));

vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => async () => true }));

import { OrderCostiCommessaCard } from "@/components/orders/OrderCostiCommessa";
import { SubappaltatoriCommessa } from "@/components/orders/SubappaltatoriCommessa";

const mostra = (nodo: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{nodo}</QueryClientProvider>,
);
const costo: Record<string, unknown> = { id: "k1", name: "Tassa occupazione suolo", category: "extra", supplier_id: null, amount: 120, vat_rate: 0,
  due_date: "2026-12-01", is_paid: false, paid_date: null, senza_fattura: true, allegato_path: null, allegato_nome: null,
  order_work_phase_id: null, notes: null };

// Il modulo usa componenti che misurano lo spazio: jsdom non ha ResizeObserver.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

beforeEach(() => {
  Object.defineProperty(window, "innerWidth", { value: 1600, configurable: true, writable: true });
  dati.tabelle = {};
  dati.quadro = null;
});
afterEach(cleanup);

describe("Altri costi: il clic sulla riga", () => {
  it("apre il modulo del costo, se si può modificare", async () => {
    dati.tabelle = { company_costs: [costo] };
    mostra(<OrderCostiCommessaCard orderId="o1" puoModificare />);
    fireEvent.click((await screen.findByText("Tassa occupazione suolo")).closest("tr")!);
    expect(await screen.findByText("Modifica costo")).toBeInTheDocument();
  });

  it("senza permesso di modifica apre i pagamenti del costo", async () => {
    dati.tabelle = { company_costs: [costo] };
    mostra(<OrderCostiCommessaCard orderId="o1" puoModificare={false} />);
    fireEvent.click((await screen.findByText("Tassa occupazione suolo")).closest("tr")!);
    expect(screen.getByText("pagamenti del costo k1")).toBeInTheDocument();
    expect(screen.queryByText("Modifica costo")).toBeNull();
  });
});

describe("Altri costi: eliminare", () => {
  const conRicevuta = { ...costo, allegato_path: "o1/ricevuta.pdf", allegato_nome: "ricevuta.pdf" };
  const elimina = async () => {
    dati.tabelle = { company_costs: [conRicevuta] };
    dati.rimossi = [];
    mostra(<OrderCostiCommessaCard orderId="o1" puoModificare />);
    fireEvent.click(await screen.findByRole("button", { name: "Elimina Tassa occupazione suolo" }));
  };

  it("se il costo resta (zero righe eliminate), la sua ricevuta resta", async () => {
    dati.eliminate = [];
    const errore = vi.spyOn(toast, "error");
    await elimina();
    await waitFor(() => expect(errore).toHaveBeenCalled());
    expect(dati.rimossi).toEqual([]);
  });

  it("se il costo è eliminato, se ne va anche la ricevuta", async () => {
    dati.eliminate = [{ id: "k1" }];
    await elimina();
    await waitFor(() => expect(dati.rimossi).toEqual(["o1/ricevuta.pdf"]));
  });
});

describe("Subappaltatori: il clic sulla riga", () => {
  it("apre SAL e pagamenti della ditta in finestra, sul suo contratto", async () => {
    dati.quadro = { oggi: "2026-12-18", rate: [], sal_cliente: [], mezzi_stimati: null, uscite: [
      { stato: "da_pagare", chiave: "sub:ct1", pagato: 0, fatture: null, importo: 5000, residuo: 5000, ritenute: null, scadenza: null,
        categoria: "subappalti", contratto: 28000, pagato_il: null, quota_pct: 100, ripartito: false, origine_id: "ct1",
        controparte: "Impianti Rossi", descrizione: "Impianti", ha_ricevuta: false, riferimento: "Contratto SUB-1",
        origine_tipo: "subappalto", senza_fattura: false, maturato_lordo: 5000 },
    ] };
    dati.tabelle = { contratti_subappalto: [{ id: "ct1", subappaltatore_id: "ditta-1" }] };
    const onApriCantiere = vi.fn();
    mostra(<SubappaltatoriCommessa orderId="o1" onApriCantiere={onApriCantiere} />);
    const tabella = await screen.findByRole("table");
    fireEvent.click(within(tabella).getByText("Impianti Rossi").closest("tr")!);
    expect(await screen.findByText("scheda /azienda/subappaltatori/ditta-1?tab=contabilita&contratto=ct1")).toBeInTheDocument();
    expect(onApriCantiere).not.toHaveBeenCalled();
  });
});
