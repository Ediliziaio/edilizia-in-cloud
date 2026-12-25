import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { leggiRiepilogo } from "@/lib/orders/commesseGenerali";

const m = vi.hoisted(() => ({
  rpc: vi.fn(), dati: {} as Record<string, unknown>, collegabili: [] as unknown[], crea: vi.fn(), naviga: vi.fn(),
  permessi: { canEditOrders: true, solaLettura: false } as Record<string, boolean>, tabelle: {} as Record<string, unknown[]>,
}));
vi.mock("@/integrations/supabase/client", () => {
  const catena = (tabella: string) => {
    const p: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: m.tabelle[tabella] ?? [], error: null }).then(ok) };
    for (const k of ["select", "eq", "is", "in", "limit"]) p[k] = () => p;
    return p;
  };
  return { supabase: { from: catena, rpc: m.rpc } };
});
vi.mock("react-router-dom", async (vero) => ({ ...(await vero<typeof import("react-router-dom")>()), useNavigate: () => m.naviga }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda", name: "Edil" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => m.permessi }));
vi.mock("@/hooks/useGeneraleRendiconto", () => ({ caricaAziendaDocumento: vi.fn() }));
vi.mock("@/hooks/useCompanyCustomers", () => ({ useCompanyCustomers: () => ({ data: [
  { id: "c1", business_name: "Condominio Verdi", first_name: null as null, last_name: null as null }, { id: "c2", business_name: "Condominio Blu", first_name: null as null, last_name: null as null },
  { id: "c3", business_name: null as null, first_name: "Mario", last_name: "Rossi" },
] }) }));
vi.mock("@/hooks/useCommesseGenerali", async (vero) => ({
  ...(await vero<typeof import("@/hooks/useCommesseGenerali")>()),
  useCommesseCollegabili: () => ({ data: m.collegabili }), useCreaGenerale: () => ({ mutateAsync: m.crea }),
}));
vi.mock("@/components/orders/generali/CollegaCommesseDialog", () => ({ CollegaCommesseDialog: () => <div>collega</div> }));
vi.mock("@/components/orders/generali/ModificaGeneraleDialog", () => ({ ModificaGeneraleDialog: () => <div>modifica</div> }));
import { CondominioDettaglio } from "@/components/orders/generali/condominio/CondominioDettaglio";
import { NuovoCondominioDialog } from "@/components/orders/generali/condominio/NuovoCondominioDialog";

const riepilogo = leggiRiepilogo({
  generale: { id: "g", codice: "O-7", nome: "Condominio Verdi", cliente: "Condominio Verdi", cliente_id: "c1", modello: "condominio" },
  figlie: [{ id: "tetto", codice: "O-8", nome: "Tetto", stato_nome: "In corso" }, { id: "bagno", codice: "O-9", nome: "Bagno Rossi" }],
  permessi: { importi: true, costi: false, margini: false },
})!;
const PIENO = {
  importi_visibili: true, versione: 2, quote_attive: false, amministratore: { id: "a", nome: "Studio Neri", telefono: "333 1", email: null as null },
  proprieta: [{ id: "p1", nome: "Anna Bianchi", unita: "Int. 1" }, { id: "p2", nome: "Verdi srl", unita: null }],
  tabelle: [{ id: "gen", nome: "Generale", valori: { p1: 400, p2: 600 } }],
  lavori: [{ id: "tetto", cliente: "c1", cliente_nome: "Condominio Verdi", pattuito: 1000, contratto: 1000, aliquota: 10, quote_iva: null as null, tabella: null as null },
    { id: "bagno", cliente: "c3", cliente_nome: "Mario Rossi", pattuito: 500, contratto: 500, aliquota: 10, quote_iva: null as null, tabella: null as null }],
  versamenti: [{ id: "v1", proprieta: "p1", importo: 100, data: "2026-12-01", nota: "acconto" }],
};
const vedi = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
const chiamata = (nome: string) => m.rpc.mock.calls.find((c) => c[0] === nome)?.[1];

// Le finestre del palazzo si caricano al clic: su una macchina carica il primo caricamento supera il secondo di serie.
configure({ asyncUtilTimeout: 20_000 });

beforeEach(() => {
  m.dati = structuredClone(PIENO); m.collegabili = []; m.tabelle = {}; m.naviga.mockReset(); m.crea.mockReset().mockResolvedValue("nuovo");
  m.permessi = { canEditOrders: true, solaLettura: false };
  m.rpc.mockReset().mockImplementation((nome: string) => Promise.resolve({ data: nome === "condominio_leggi" ? m.dati : nome === "condominio_amministratori_elenco" ? [] : null, error: null }));
});

it("divide il lavoro comune e tiene a parte quello nell'appartamento", async () => {
  vedi(<CondominioDettaglio riepilogo={riepilogo} />);
  expect(await screen.findByText("Anna Bianchi")).toBeInTheDocument();
  expect(within(screen.getByRole("region", { name: "Parti comuni" })).getByText("Tetto")).toBeInTheDocument();
  expect(within(screen.getByRole("region", { name: /Negli appartamenti/ })).getByText("Mario Rossi · O-9")).toBeInTheDocument();
  expect(screen.getByText("440,00 €")).toBeInTheDocument();
  expect(screen.getByText("660,00 €")).toBeInTheDocument();
  expect(screen.queryByText(/a posto|Manca/)).toBeNull();
});

it("chi non vede gli importi vede i lavori, non i proprietari", async () => {
  m.dati = { importi_visibili: false, versione: 2, quote_attive: false, amministratore: null, proprieta: [], tabelle: [], versamenti: [], lavori: [{ id: "tetto", cliente: "c1", cliente_nome: "Condominio Verdi" }, { id: "bagno", cliente: "c3", cliente_nome: "Mario Rossi" }] };
  vedi(<CondominioDettaglio riepilogo={riepilogo} />);
  expect(await screen.findByRole("region", { name: /Negli appartamenti/ })).toBeInTheDocument();
  expect(screen.queryByText(/€/)).toBeNull();
  expect(screen.queryByText("Proprietari")).toBeNull();
});

it("avvisa se i millesimi non fanno 1.000", async () => {
  (m.dati.tabelle as { valori: Record<string, number> }[])[0].valori.p2 = 590;
  vedi(<CondominioDettaglio riepilogo={riepilogo} />);
  expect(await screen.findByText(/«Generale» fa 990 millesimi e non 1.000/)).toBeInTheDocument();
});

it("con le quote accese si vede chi manca e si segna un versamento", async () => {
  m.dati.quote_attive = true;
  vedi(<CondominioDettaglio riepilogo={riepilogo} />);
  fireEvent.click(await screen.findByRole("button", { name: "Anna Bianchi" }));
  const finestra = await screen.findByRole("dialog");
  expect(within(finestra).getByText(/mancano 340,00 €/)).toBeInTheDocument();
  expect(within(finestra).getByText(/acconto/)).toBeInTheDocument();
  expect(within(finestra).getByLabelText("Ha versato")).toHaveValue("340");
  fireEvent.change(within(finestra).getByLabelText("Ha versato"), { target: { value: "150,50" } });
  fireEvent.click(within(finestra).getByRole("button", { name: "Segna versamento" }));
  await waitFor(() => expect(chiamata("condominio_versamento_salva")).toMatchObject({ p_generale: "g", p_proprieta: "p1", p_importo: 150.5, p_nota: null }));
});

it("in sola lettura non si aggiunge né si modifica niente", async () => {
  m.permessi = { canEditOrders: true, solaLettura: true };
  m.dati.quote_attive = true;
  vedi(<CondominioDettaglio riepilogo={riepilogo} />);
  fireEvent.click(await screen.findByRole("button", { name: "Anna Bianchi" }));
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
  for (const nome of ["Segna versamento", "Aggiungi", "Modifica proprietari e millesimi", /Togli il versamento/]) expect(screen.queryByRole("button", { name: nome, hidden: true })).toBeNull();
  expect(screen.queryByRole("switch", { hidden: true })).toBeNull();
});

it("si incolla l'elenco, il totale si controlla subito e si salva", async () => {
  m.dati = { ...PIENO, proprieta: [], tabelle: [], versamenti: [] };
  vedi(<CondominioDettaglio riepilogo={riepilogo} />);
  fireEvent.click(await screen.findByRole("button", { name: "Aggiungi i proprietari" }));
  fireEvent.change(await screen.findByLabelText("Incolla qui le celle"), { target: { value: "Nome\tInterno\tMillesimi\nRossi\t1\t400\nBianchi\t2\t590" } });
  expect(await screen.findByText(/990 millesimi, ne mancano 10/)).toBeInTheDocument();
  fireEvent.change(screen.getAllByRole("textbox", { name: /Millesimi di Bianchi/ })[0], { target: { value: "600" } });
  expect(await screen.findByText(/1.000 millesimi, torna/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(chiamata("condominio_proprietari_salva")).toMatchObject({ p_generale: "g", p_versione: 2, p_proprieta: [{ nome: "Rossi" }, { nome: "Bianchi" }] }));
});

it("crea il condominio da un cliente proposto, senza riproporre quelli già fatti", async () => {
  m.tabelle = { commesse_generali: [{ order_id: "x" }], orders: [{ customer_id: "c2" }] };
  const chiudi = vi.fn();
  vedi(<NuovoCondominioDialog onClose={chiudi} />);
  fireEvent.click(await screen.findByRole("button", { name: "Condominio Verdi" }));
  expect(screen.queryByRole("button", { name: "Condominio Blu" })).toBeNull();
  expect(screen.getByLabelText(/^Nome \*/)).toHaveValue("Condominio Verdi");
  fireEvent.change(screen.getByLabelText("Nome o studio"), { target: { value: "Studio Neri" } });
  fireEvent.click(screen.getByRole("button", { name: "Crea condominio" }));
  await waitFor(() => expect(m.naviga).toHaveBeenCalledWith("/azienda/ordini/nuovo"));
  expect(m.crea).toHaveBeenCalledWith({ modello: "condominio", nome: "Condominio Verdi", clienteId: "c1", valore: null });
  expect(chiamata("condominio_amministratore_salva")).toMatchObject({ p_generale: "nuovo", p_nome: "Studio Neri" });
  expect(chiudi).toHaveBeenCalled();
});
