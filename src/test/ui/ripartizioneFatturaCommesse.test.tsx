import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RipartizioneFatturaCommesse } from "@/pages/azienda/fatturazione/editor/RipartizioneFatturaCommesse";
const m = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), riferimentiError: false, riferimentiLoading: false, riferimenti: [] as Array<{ ordine_id: string; ordine: { id: string; order_code: string; description: string } }>, orders: [
  { id: "uno", order_code: "COM-1", description: "Primo", total_amount: 100 },
  { id: "due", order_code: "COM-2", description: "Secondo", total_amount: 200 },
] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc, from: m.from } }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/hooks/billing/useFatturaOrdineLink", () => ({ useOrdiniByFattura: () => ({ data: m.riferimenti, isError: m.riferimentiError, isLoading: m.riferimentiLoading, refetch: vi.fn() }), useSearchOrders: () => ({ data: m.orders }) }));
beforeEach(() => { m.riferimenti = []; m.riferimentiError = false; m.riferimentiLoading = false; m.rpc.mockReset(); m.rpc.mockImplementation(async (name: string) => name === "fattura_quote_leggi" ? { data: { versione: "v1", totale: 122, configurata: false, quote: [] }, error: null } : { data: { versione: "v2", totale: 122, configurata: true, quote: [{ ordine_id: "uno", importo: 50 }, { ordine_id: "due", importo: 72 }] }, error: null }); });
function mount(props: { sospesa?: boolean } = {}) { const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); return { client, ...render(<QueryClientProvider client={client}><RipartizioneFatturaCommesse fatturaId="fattura" ordineId="uno" {...props} /></QueryClientProvider>) }; }
async function open() { const b = await screen.findByRole("button", { name: "Gestisci ripartizione" }); await waitFor(() => expect(b).toBeEnabled()); fireEvent.click(b); await screen.findByRole("dialog"); }
describe("ripartizione economica fattura", () => {
  it("salva insieme quote esplicite e versione, senza scrivere i riferimenti fiscali", async () => {
    mount(); await open(); fireEvent.change(screen.getByLabelText("Quota commessa 1"), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("button", { name: /COM-2/ })); fireEvent.change(screen.getByLabelText("Quota commessa 2"), { target: { value: "72,00" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva ripartizione" }));
    await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("fattura_quote_salva", { p_company: "azienda", p_fattura: "fattura", p_versione: "v1", p_quote: [{ ordine_id: "uno", importo: 50 }, { ordine_id: "due", importo: 72 }] }));
  });
  it("la commessa trovata con la ricerca tiene codice e descrizione anche quando la ricerca si svuota", async () => {
    const prima = m.orders.splice(0, m.orders.length, { id: "vecchia", order_code: "COM-9", description: "Di un anno fa", total_amount: 10 });
    try {
      mount(); await open();
      fireEvent.click(screen.getByRole("button", { name: /COM-9/ }));
      m.orders.splice(0, m.orders.length);
      fireEvent.change(screen.getByLabelText("Quota commessa 2"), { target: { value: "5" } });
      expect(screen.getByText("COM-9 · Di un anno fa")).toBeInTheDocument();
      expect(screen.queryByText(/Commessa collegata ·/)).toBeNull();
    } finally { m.orders.splice(0, m.orders.length, ...prima); }
  });
  it("riaprendo, il nome di una quota salvata si rilegge per id", async () => {
    m.rpc.mockResolvedValue({ data: { versione: "v1", totale: 122, configurata: true, quote: [{ ordine_id: "lontana", importo: 50 }] }, error: null });
    m.from.mockReturnValue({ select: () => ({ in: () => ({ eq: async () => ({ data: [{ id: "lontana", order_code: "COM-7", description: "Tetto" }], error: null as unknown }) }) }) });
    mount(); await open();
    expect(await screen.findByText("COM-7 · Tetto")).toBeInTheDocument();
  });
  it("rifiuta importi ambigui e somme superiori al totale", async () => {
    mount(); await open(); const input = screen.getByLabelText("Quota commessa 1");
    fireEvent.change(input, { target: { value: "1.234" } }); expect(screen.getByRole("button", { name: "Salva ripartizione" })).toBeDisabled();
    fireEvent.change(input, { target: { value: "123" } }); expect(screen.getByRole("button", { name: "Salva ripartizione" })).toBeDisabled();
    expect(m.rpc).not.toHaveBeenCalledWith("fattura_quote_salva", expect.anything());
  });
  it("mostra il conflitto senza chiudere né scartare gli importi", async () => {
    m.rpc.mockImplementation(async (name: string) => name === "fattura_quote_leggi" ? { data: { versione: "v1", totale: 122, configurata: false, quote: [] }, error: null } : { data: null, error: { message: "stale" } });
    mount(); await open(); fireEvent.change(screen.getByLabelText("Quota commessa 1"), { target: { value: "50" } }); fireEvent.click(screen.getByRole("button", { name: "Salva ripartizione" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ripartizione non salvata"); expect(screen.getByLabelText("Quota commessa 1")).toHaveValue("50");
  });
  it("non consente la ripartizione mentre ci sono modifiche non salvate", async () => { mount({ sospesa: true }); expect(await screen.findByRole("button", { name: "Gestisci ripartizione" })).toBeDisabled(); });
  it("conserva la versione iniziale quando un refetch avviene durante la modifica", async () => {
    const { client } = mount(); await open(); fireEvent.change(screen.getByLabelText("Quota commessa 1"), { target: { value: "50" } });
    client.setQueryData(["fattura-quote-economiche", "azienda", "fattura"], { versione: "v2", totale: 122, configurata: true, quote: [{ ordine_id: "due", importo: 20 }] });
    fireEvent.click(screen.getByRole("button", { name: "Salva ripartizione" }));
    await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("fattura_quote_salva", expect.objectContaining({ p_versione: "v1", p_quote: [{ ordine_id: "uno", importo: 50 }] })));
  });
  it("non invia due salvataggi al doppio clic", async () => {
    m.rpc.mockImplementation((name: string) => name === "fattura_quote_leggi" ? Promise.resolve({ data: { versione: "v1", totale: 122, configurata: false, quote: [] }, error: null }) : new Promise(() => {}));
    mount(); await open(); fireEvent.change(screen.getByLabelText("Quota commessa 1"), { target: { value: "50" } });
    const b = screen.getByRole("button", { name: "Salva ripartizione" }); fireEvent.click(b); fireEvent.click(b);
    await waitFor(() => expect(m.rpc.mock.calls.filter(([name]) => name === "fattura_quote_salva")).toHaveLength(1));
  });
  it("blocca il salvataggio se il documento viene modificato mentre il dialogo è aperto", async () => {
    const view = mount(); await open(); fireEvent.change(screen.getByLabelText("Quota commessa 1"), { target: { value: "50" } });
    view.rerender(<QueryClientProvider client={view.client}><RipartizioneFatturaCommesse fatturaId="fattura" ordineId="uno" sospesa /></QueryClientProvider>);
    expect(screen.getByRole("button", { name: "Salva ripartizione" })).toBeDisabled();
  });
  it("avverte sui riferimenti storici senza assegnare quote automaticamente", async () => {
    m.riferimenti = [{ ordine_id: "due", ordine: { id: "due", order_code: "COM-2", description: "Secondo" } }];
    mount(); expect(await screen.findByText(/nessuna ripartizione economica confermata/)).toBeInTheDocument();
    await open(); expect(screen.getByLabelText("Quota commessa 1")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Salva ripartizione" })).toBeDisabled();
  });
  it("non ripartisce quando la lettura dei riferimenti è fallita", async () => {
    m.riferimentiError = true; mount();
    expect(await screen.findByRole("button", { name: "Gestisci ripartizione" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Impossibile leggere i riferimenti");
  });
  it("permette di azzerare le quote solo con conferma esplicita, senza ripristinare i riferimenti", async () => {
    m.rpc.mockImplementation(async (name: string) => name === "fattura_quote_leggi" ? { data: { versione: "v1", totale: 122, configurata: true, quote: [{ ordine_id: "uno", importo: 50 }] }, error: null } : { data: { versione: "v2", totale: 122, configurata: true, quote: [] }, error: null });
    mount(); await open(); fireEvent.click(screen.getByRole("button", { name: "Rimuovi commessa 1" }));
    const salva = screen.getByRole("button", { name: "Salva ripartizione" }); expect(salva).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /nessun importo della fattura sarà attribuito/ })); expect(salva).toBeEnabled(); fireEvent.click(salva);
    await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("fattura_quote_salva", { p_company: "azienda", p_fattura: "fattura", p_versione: "v1", p_quote: [] }));
  });
  it("distingue ripartizione volutamente vuota da un caso storico non configurato", async () => {
    m.riferimenti = [{ ordine_id: "due", ordine: { id: "due", order_code: "COM-2", description: "Secondo" } }];
    m.rpc.mockResolvedValue({ data: { versione: "v1", totale: 122, configurata: true, quote: [] }, error: null });
    mount(); expect(await screen.findByText("Nessun importo è attribuito alle commesse.")).toBeInTheDocument();
    expect(screen.queryByText(/nessuna ripartizione economica confermata/)).not.toBeInTheDocument();
    await open(); expect(screen.queryByLabelText("Quota commessa 1")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salva ripartizione" })).toBeDisabled();
  });
  it("non tratta una risposta server senza stato come ripartizione vuota", async () => {
    m.rpc.mockResolvedValue({ data: { versione: "v1", totale: 122, quote: [] }, error: null });
    mount(); expect(await screen.findByRole("alert")).toHaveTextContent("Ripartizione non disponibile");
    expect(screen.getByRole("button", { name: "Gestisci ripartizione" })).toBeDisabled();
  });
});
