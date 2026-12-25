import "@testing-library/jest-dom/vitest";
import type { ComponentProps } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LinkedPurchaseOrdersCard } from "@/components/orders/LinkedPurchaseOrdersCard";
import { OrderMaterialsSummary } from "@/components/orders/OrderMaterialsSummary";

const stato = vi.hoisted(() => ({
  bolle: { data: undefined as unknown, isError: false },
  ordini: [] as unknown[],
}));
vi.mock("@/hooks/useDDTRicezione", async (vero) => ({ ...(await vero<object>()), useDDTCountsByPO: () => stato.bolle }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditOrders: true, canViewCosts: true }) }));
vi.mock("@/components/orders/NuovoOdaCommessaDialog", () => ({ NuovoOdaCommessaDialog: (): null => null }));
vi.mock("@/components/orders/LinkExistingPurchaseOrderDialog", () => ({ LinkExistingPurchaseOrderDialog: (): null => null }));
vi.mock("@/components/orders/OdaDocumentiDialog", () => ({ OdaDocumentiDialog: (): null => null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq"]) q[m] = () => q;
    q.order = async () => ({ data: stato.ordini, error: null as unknown });
    return q;
  } },
}));

const ordine = (id: string, status: string, ordinata: number, arrivata: number) => ({
  id, oda_number: `ODA-${id}`, status, subtotal: 1468.75, total: 1791.88, issue_date: "2026-12-01", expected_delivery_date: null as string | null,
  delivery_warehouse_id: null as string | null, suppliers: { name: "Edilforniture Demo" }, righe: [{ quantity: ordinata, quantity_received: arrivata, unit_of_measure: "mq" }],
});

function scheda(items: ComponentProps<typeof LinkedPurchaseOrdersCard>["items"] = []) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>
    <LinkedPurchaseOrdersCard orderId="commessa" items={items} riepilogo={<OrderMaterialsSummary orderId="commessa" items={items} inRiquadro />} />
  </MemoryRouter></QueryClientProvider>);
}
const arrivato = async (numero: string) => within(await screen.findByRole("button", { name: `Bolle e fatture dell'ordine ${numero}` }));

beforeEach(() => { stato.ordini = [ordine("1", "parziale", 62.5, 12.5), ordine("2", "inviato", 10, 0)]; });
afterEach(cleanup);

it("«Arrivato» mostra la merce, non il numero di documenti, e le bolle sotto", async () => {
  stato.bolle = { data: { "1": { total: 2, non_conformi: 1 } }, isError: false };
  scheda();
  const primo = await arrivato("ODA-1");
  expect(primo.getByText("12,5 di 62,5 mq")).toBeInTheDocument();
  expect(primo.getByText(/2 bolle/)).toHaveTextContent("2 bolle · 1 non conforme");
  expect((await arrivato("ODA-2")).getByText("Nessuna bolla")).toBeInTheDocument();
});

it("se le bolle non si leggono lo dice: non è «Nessuna bolla»", async () => {
  stato.bolle = { data: undefined, isError: true };
  scheda();
  expect((await arrivato("ODA-1")).getByText("Bolle non lette")).toBeInTheDocument();
  expect(screen.queryByText("Nessuna bolla")).toBeNull();
});

it("mentre le legge non dice ancora niente sulle bolle", async () => {
  stato.bolle = { data: undefined, isError: false };
  scheda();
  expect((await arrivato("ODA-1")).getByText("Lettura…")).toBeInTheDocument();
  expect(screen.queryByText("Nessuna bolla")).toBeNull();
});

it("senza ordini né articoli c'è un messaggio solo, con da dove si comincia", async () => {
  stato.ordini = [];
  stato.bolle = { data: {}, isError: false };
  scheda();
  expect(await screen.findByText(/Nessun ordine d'acquisto collegato\./)).toHaveTextContent("Aggiungi gli articoli e scegli il fornitore");
  expect(screen.queryByText("Organizza i materiali della commessa")).toBeNull();
});

it("con gli articoli già scritti non ripete come si comincia", async () => {
  stato.ordini = [];
  stato.bolle = { data: {}, isError: false };
  scheda([{ id: "gres", name: "Gres", quantity: 10, unita_misura: "mq" } as never]);
  expect(await screen.findByText("Nessun ordine d'acquisto collegato.")).toBeInTheDocument();
  expect(screen.queryByText(/Aggiungi gli articoli e scegli il fornitore/)).toBeNull();
});
