import "@testing-library/jest-dom/vitest";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {cleanup, render, screen, within} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {DocumentoQuantitaDDT} from "@/lib/ddt/riepilogoConsegne";
const state = vi.hoisted(() => ({rows: [] as Record<string, unknown>[], selections: [] as string[], filters: [] as unknown[][], conferma: [] as {ddt_id: string; righe: number; righe_aperte: number}[]}));
vi.mock("@/integrations/supabase/client", () => ({supabase: {from: () => {
  const q = {
    select: (fields: string) => {state.selections.push(fields); return q;},
    eq: (...args: unknown[]) => {state.filters.push(args); return q;}, order: () => q,
    then: (resolve: (r: {data: Record<string, unknown>[]; error: null}) => void) => resolve({data: state.rows, error: null}),
  }; return q;
}, rpc: () => Promise.resolve({data: state.conferma, error: null})}}));
vi.mock("@/contexts/AuthContext", () => ({useAuth: () => ({effectiveCompany: {id: "azienda"}})}));
vi.mock("@/hooks/usePermissions", () => ({usePermissions: () => ({canEditWarehouse: false, canEditPurchases: false})}));
vi.mock("@/hooks/use-mobile", () => ({useIsMobile: () => false}));
vi.mock("@/contexts/BillingModeContext", () => ({useBillingMode: () => ({isNative: false})}));
vi.mock("@/hooks/useShipmentDDTPDF", () => ({useShipmentDDTPDF: () => ({generate: vi.fn(), isGenerating: false})}));
vi.mock("@/hooks/useDocumentiFiscali", () => ({useDocumentiFiscali: () => ({data: {documenti: [] as unknown[]}, isLoading: false, error: null as null, refetch: vi.fn(), isRefetching: false})}));
vi.mock("@/components/ddt/BolleInBloccoDialog", () => ({BolleInBloccoDialog: (): null => null}));
vi.mock("react-router-dom", async original => ({...(await original<typeof import("react-router-dom")>()), useNavigate: () => vi.fn()}));
import {WarehouseDDTTab} from "@/components/warehouse/WarehouseDDTTab";
import {QuantitaDDTCollegato} from "@/pages/azienda/PurchaseOrderDetail";
beforeEach(() => {state.rows = []; state.selections = []; state.filters = []; state.conferma = [];});
afterEach(cleanup);
const righe = [{quantita: 5, unita_misura: "kg"}, {quantita: 2, unita_misura: "pz"}];
function mostraMagazzino(row: Record<string, unknown>) {
  state.rows = [{id: "misto", numero_ddt: "DDT-MISTO", stato: "ricevuto", data_ricezione: "2026-11-30", quantita_ricevuta: 0, warehouse_id: "w", purchase_order_id: "", note: null, warehouse: {name: "Deposito"}, purchase_order: null, ...row}];
  return render(<QueryClientProvider client={new QueryClient({defaultOptions: {queries: {retry: false}}})}><WarehouseDDTTab warehouseFilter="w" /></QueryClientProvider>);
}
it("nel magazzino mostra quantità separate per UM anche con scalare legacy zero", async () => {
  mostraMagazzino({righe_quantita: righe, consegne: []});
  const row = (await screen.findByText("DDT-MISTO")).closest("tr")!;
  expect(within(row).getByText("5 kg · 2 pz")).toBeInTheDocument();
  expect(within(row).queryByText("7")).not.toBeInTheDocument(); expect(within(row).queryByText("0")).not.toBeInTheDocument();
  expect(state.selections[0]).toContain("righe_quantita:ddt_righe(quantita,unita_misura)"); expect(state.selections[0]).toContain("consegne:ddt_consegne");
  expect(state.filters).toContainEqual(["company_id", "azienda"]); expect(state.filters).toContainEqual(["warehouse_id", "w"]);
});
it("nel magazzino usa le consegne confermate per i documenti a ricezione esplicita", async () => {
  mostraMagazzino({ricezione_esplicita: true, righe_quantita: righe, consegne: [{tipo: "ingresso", destinazione: "magazzino", quantita: 3.5, unita_misura: "mq"}]});
  const row = (await screen.findByText("DDT-MISTO")).closest("tr")!;
  expect(within(row).getByText("Magazzino: 3,5 mq")).toBeInTheDocument(); expect(within(row).queryByText("5 kg · 2 pz")).not.toBeInTheDocument();
});
it("nel magazzino la bolla con la merce confermata non è più «attesa»", async () => {
  state.conferma = [{ddt_id: "misto", righe: 2, righe_aperte: 0}];
  mostraMagazzino({stato: "atteso", righe_quantita: righe, consegne: [{tipo: "ingresso", destinazione: "magazzino", quantita: 5, unita_misura: "kg"}]});
  const row = (await screen.findByText("DDT-MISTO")).closest("tr")!;
  expect(await within(row).findByText("Arrivato")).toBeInTheDocument(); expect(within(row).queryByText(/atteso/i)).not.toBeInTheDocument();
});
it.each([0,308])("nel DDT collegato all'ordine non presenta %i come totale di unità diverse", scalar => {
  const ddt: DocumentoQuantitaDDT = {quantita_ricevuta: scalar, righe_quantita: righe};
  const {container} = render(<QuantitaDDTCollegato ddt={ddt} />);
  expect(container).toHaveTextContent(/^5 kg · 2 pz$/);
});
it("nel DDT collegato non aggiunge unità fittizie a un documento senza quantità", () => {
  const {container} = render(<QuantitaDDTCollegato ddt={{quantita_ricevuta: 0}} />); expect(container).toHaveTextContent(/^—$/);
});
