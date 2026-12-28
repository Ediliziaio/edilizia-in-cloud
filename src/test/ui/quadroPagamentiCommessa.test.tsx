import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { QuadroPagamenti } from "@/lib/orders/quadroPagamenti";
import { MemoryRouter } from 'react-router-dom';
const mockRpc = vi.hoisted(() => vi.fn<(...args: unknown[]) => Promise<{ data: unknown; error: null }>>());

// Risposta di commessa_quadro_pagamenti() come arriva dal database (DEMO-2026-N008,
// ridotta) più una tassa comunale senza fattura scaduta e un ordine senza fattura.
const quadro: QuadroPagamenti = {
  oggi: "2026-10-31",
  rate: [
    { id: "r1", label: "Acconto 30%", type: "deposit", amount: 18694.07, fattura: "DEM2026-008-1/2026", is_paid: true, scaduta: false, paid_date: "2026-03-15", expected_date: "2026-03-15" },
    { id: "r2", label: "Saldo 30%", type: "balance", amount: 18694.08, fattura: null, is_paid: false, scaduta: true, paid_date: null, expected_date: "2026-05-10" },
  ],
  sal_cliente: [{ id: "s1", rata: "Acconto 30%", stato: "approvato", incassato: true, numero_sal: 1, data_emissione: "2026-02-13", importo_totale: 16994.61 }],
  uscite: [
    { stato: "scaduto", chiave: "costo:t", pagato: 0, fatture: null, importo: 350, residuo: 350, ritenute: null, scadenza: "2026-10-20", categoria: "extra", contratto: null, pagato_il: null, quota_pct: 100, ripartito: false, origine_id: "t", controparte: null, descrizione: "Tassa comunale", ha_ricevuta: true, riferimento: null, origine_tipo: "costo", senza_fattura: true, maturato_lordo: null },
    { stato: "fattura_da_arrivare", chiave: "oda:p", pagato: 0, fatture: null, importo: 900, residuo: 900, ritenute: null, scadenza: "2026-11-15", categoria: "materiali", contratto: null, pagato_il: null, quota_pct: 100, ripartito: false, origine_id: "p", controparte: "Internorm Italia S.r.l.", descrizione: "Ordine d'acquisto", ha_ricevuta: false, riferimento: "OdA 12", origine_tipo: "oda", senza_fattura: false, maturato_lordo: null },
    { stato: "pagato", chiave: "costo:m", pagato: 24189, fatture: "FOR-DEMO-2026-N008", importo: 24189, residuo: 0, ritenute: null, scadenza: "2026-03-15", categoria: "materiali", contratto: null, pagato_il: null, quota_pct: 100, ripartito: false, origine_id: "m", controparte: "Internorm Italia S.r.l.", descrizione: "Materiali", ha_ricevuta: false, riferimento: "OdA ODA-DEMO-2026-N008", origine_tipo: "costo", senza_fattura: false, maturato_lordo: null },
    { stato: "parziale", chiave: "sub:k", pagato: 5000, fatture: "2 SAL", importo: 12462.72, residuo: 7462.72, ritenute: 623.14, scadenza: "2026-11-30", categoria: "subappalti", contratto: 20000, pagato_il: null, quota_pct: 100, ripartito: false, origine_id: "k", controparte: "Impianti Rossi", descrizione: "Impianti", ha_ricevuta: false, riferimento: "Contratto SUB-1", origine_tipo: "subappalto", senza_fattura: false, maturato_lordo: 13085.86 },
  ],
  mezzi_stimati: { costo: 4.82, mezzi: 2, giorni: 8 },
};

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: mockRpc,
    // Le date delle fatture dei costi: qui nessuna, la colonna resta vuota.
    from: (table: string) => ({ select: () => ({ in: async () => ({ data: table === "company_costs" ? [
      { id: "c1", order_id: "o1", amount: 90 },
      { id: "c2", amount: 200, allocations: [{ order_id: "o1", pct: 25 }, { order_id: "o2", pct: 75 }] },
      // Il costo dei materiali ha la sua fattura ricevuta: il clic la apre in finestra.
    ] : table === "fatture_ricevute" ? [{ id: "fr-m", company_cost_id: "m", data_fattura: "2026-03-01" }] : [], error: null as unknown }) }) }),
  },
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ role: "company_admin", effectiveCompany: { id: "azienda-1" }, user: { id: "utente-1" } }),
}));
vi.mock("@/components/orders/ExpensePaymentDialog", () => ({ ExpensePaymentDialog: ({ costId }: { costId: string }) => <div>dialogo costo {costId}</div> }));
vi.mock("@/components/fatturazione/RiepilogoFatturaRicevuta", () => ({ RiepilogoFatturaRicevuta: ({ fatturaId }: { fatturaId: string }) => <div>fattura in finestra {fatturaId}</div> }));
vi.mock("@/components/orders/PurchasePaymentsDialog", () => ({ PurchasePaymentsDialog: ({ orderId }: { orderId: string }) => <div>dialogo ordine {orderId}</div> }));

import { QuadroPagamentiCommessa, UsciteCommessa } from "@/components/orders/QuadroPagamentiCommessa";

const mostra = (p: Partial<Parameters<typeof QuadroPagamentiCommessa>[0]> = {}) => render(
  <MemoryRouter>
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <QuadroPagamentiCommessa orderId="o1" mostraIncassi mostraUscite {...p} />
  </QueryClientProvider>
  </MemoryRouter>,
);
const mostraUscite = (p: Partial<Parameters<typeof UsciteCommessa>[0]> = {}) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <UsciteCommessa orderId="o1" {...p} />
  </QueryClientProvider>,
);
beforeEach(() => { mockRpc.mockResolvedValue({data:quadro,error:null}); });
afterEach(cleanup);

describe("Incassi e pagamenti della commessa", () => {
  it('legge la cassa dell’unità una volta sola e porta alla gestione centrale dei versamenti',async()=>{
    mockRpc.mockResolvedValueOnce({data:{...quadro,incassi_unita:{incassato:1210,residuo:306779,scaduto:0,generale_id:'generale',da_collegare:0}},error:null});
    mostra({incassi:<p>Vecchio piano rate</p>});
    expect(await screen.findByText('Incassi dell’unità collegati alla prima nota')).toBeInTheDocument();
    expect(screen.getByText('Incassato').closest(".dato")).toHaveTextContent('1.210,00');
    expect(screen.queryByText('Vecchio piano rate')).toBeNull();
    expect(screen.getByRole('link',{name:'Apri Unità e vendite della commessa generale'})).toHaveAttribute('href','/azienda/ordini/generale?scheda=unita');
  });
  it('mostra il residuo delle fatture a misura invece delle rate sulla stima',async()=>{
    mockRpc.mockResolvedValueOnce({data:{...quadro,crediti_misura:{fatturato:549,incassato:100,residuo:449,scaduto:449,documenti:[{id:'ft-demo',nativo:true,numero:'DEMO-1',totale:549,incassato:100,residuo:449,scadenza:null}]}},error:null});
    mostra({incassi:<p>Vecchio piano rate</p>});
    expect(await screen.findByText('Crediti da documenti emessi')).toBeInTheDocument();
    expect(screen.getByText('Da incassare').closest(".dato")).toHaveTextContent('449,00');
    expect(screen.queryByText('Vecchio piano rate')).toBeNull();
    expect(screen.getByRole('link',{name:'DEMO-1'})).toHaveAttribute('href','/azienda/documenti/ft-demo/dettaglio');
  });
  it("dice in quattro numeri quanto è entrato, quanto deve entrare, quanto è uscito e quanto resta", async () => {
    mostra();
    expect(await screen.findByText("Incassato")).toBeInTheDocument();
    expect(screen.getByText("Da incassare").closest(".dato")).toHaveTextContent("scaduti");
    // Da pagare: 350 (tassa) + 7.462,72 (residuo subappalto); l'ordinato senza fattura a parte.
    const daPagare = screen.getAllByText("Da pagare").map((e) => e.closest<HTMLElement>(".dato")).find(Boolean)!;
    expect(daPagare).toHaveTextContent(/7\.812,72/);
    expect(daPagare).toHaveTextContent(/ordinati senza fattura/);
  });

  it("cerca per fattura e fornitore, separando il costo della commessa dal pagamento", async () => {
    const voce = { ...quadro.uscite[2], controparte: "Klasse SRL", fatture: "5034", origine_id: "c1",
      importo: 109.80, pagato: 0, residuo: 109.80, stato: "da_pagare" };
    mockRpc.mockResolvedValueOnce({ data: { ...quadro, uscite: [
      voce, { ...voce, chiave: "costo:c2", origine_id: "c2", fatture: "5035", ripartito: true, quota_pct: 25, importo: 61, residuo: 61 },
    ] }, error: null });
    mostraUscite();
    const campo = await screen.findByRole("searchbox");
    // Su schermi stretti la colonna «Costo netto» parte spenta (25/12/2026), così «Da pagare» e l'azione
    // si vedono senza scorrere: il netto resta al passaggio sull'importo e si riaccende da «Colonne».
    expect(await screen.findByTitle(/^Costo netto 50,00/)).toHaveTextContent("61,00");
    expect(screen.queryByRole("columnheader", { name: /Costo netto/ })).toBeNull();
    fireEvent.change(campo, { target: { value: "klasse 5034" } });
    expect(screen.getByTitle(/^Costo netto 90,00/)).toBeInTheDocument();
    expect(screen.queryByText(/5035/)).toBeNull();
    expect(within(screen.getByRole("table")).getAllByText(/109,80/)).toHaveLength(2);
  });

  it("mantiene la ricerca passando dalle aperte a tutte le fatture", async () => {
    mostraUscite();
    fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "N008" } });
    expect(screen.getByText("Nessun risultato")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("status")).getByRole("button"));
    expect(screen.getByText(/FOR-DEMO-2026-N008/)).toBeInTheDocument();
    expect(screen.queryByText(/Tassa comunale/)).toBeNull();
  });

  it("elenca le uscite aperte con documento, scadenza e azione; il pagato si vede solo con «Tutti»", async () => {
    mostraUscite();
    const elenco = await screen.findByRole("table", { name: "Pagamenti della commessa" });
    expect(within(elenco).getByText(/Senza fattura · ricevuta allegata/)).toBeInTheDocument();
    expect(within(elenco).getByText(/scaduta da 11 giorni/)).toBeInTheDocument();
    expect(within(elenco).getByText(/ancora da maturare/)).toBeInTheDocument();
    expect(within(elenco).queryByText(/FOR-DEMO-2026-N008/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Tutti/ }));
    expect(within(screen.getByRole("table", { name: "Pagamenti della commessa" })).getByText(/FOR-DEMO-2026-N008/)).toBeInTheDocument();
  });

  it("i pulsanti aprono il registro giusto", async () => {
    const onApriSubappalti = vi.fn();
    mostraUscite({ onApriSubappalti });
    const elenco = await screen.findByRole("table", { name: "Pagamenti della commessa" });
    fireEvent.click(within(elenco).getAllByRole("button", { name: "Registra pagamento" })[0]);
    expect(screen.getByText("dialogo costo t")).toBeInTheDocument();
    fireEvent.click(within(elenco).getByRole("button", { name: "Apri SAL" }));
    expect(onApriSubappalti).toHaveBeenCalledOnce();
  });

  /**
   * 26/11/2026: il clic sulla riga apre quello che apre il pulsante in fondo. Chi guarda
   * l'elenco vuole vedere il costo o l'ordine, e doveva arrivare fino in fondo alla riga.
   */
  it("il clic sulla riga apre lo stesso registro del pulsante", async () => {
    mostraUscite({ onApriSubappalti: vi.fn() });
    const elenco = await screen.findByRole("table", { name: "Pagamenti della commessa" });
    const riga = within(elenco).getAllByRole("button", { name: "Registra pagamento" })[0].closest("tr")!;
    fireEvent.click(riga);
    expect(screen.getByText("dialogo costo t")).toBeInTheDocument();
  });

  it("il clic su un costo con fattura apre la fattura in finestra (18/12/2026)", async () => {
    mostraUscite();
    fireEvent.click(await screen.findByRole("button", { name: /Tutti/ }));
    const elenco = screen.getByRole("table", { name: "Pagamenti della commessa" });
    fireEvent.click(within(elenco).getByText(/FOR-DEMO-2026-N008/).closest("tr")!);
    expect(await screen.findByText("fattura in finestra fr-m")).toBeInTheDocument();
  });

  it("Economia non ripete l'elenco delle uscite: porta a Fatture e costi", async () => {
    const onApriUscite = vi.fn();
    mostra({ onApriUscite });
    fireEvent.click(await screen.findByRole("button", { name: "Vedi le uscite" }));
    expect(onApriUscite).toHaveBeenCalledOnce();
    expect(screen.queryByRole("table", { name: "Pagamenti della commessa" })).toBeNull();
  });

  it("senza permesso sui costi non mostra le uscite", async () => {
    mostra({ mostraUscite: false });
    expect(await screen.findByText("SAL al cliente")).toBeInTheDocument();
    expect(screen.queryByText("Pagamenti della commessa")).toBeNull();
    expect(screen.queryByText("Pagato")).toBeNull();
  });
});


it('la vista unificata mostra il solo elenco cliente, senza ripetere riepilogo, SAL e fatture',async()=>{
 mostra({vistaUnificata:true,incassi:(totali)=><p>Unico elenco cliente: {totali.incassato}</p>,documenti:<p>Elenco fatture separato</p>});
 expect(await screen.findByText(/Unico elenco cliente/)).toBeInTheDocument();
 expect(screen.queryByText('Elenco fatture separato')).toBeNull();
 expect(screen.queryByText('Incassato')).toBeNull();
 expect(screen.queryByText('SAL al cliente')).toBeNull();
});
it('le unità conservano i propri versamenti senza usare il piano rate della commessa',async()=>{
 mockRpc.mockResolvedValueOnce({data:{...quadro,incassi_unita:{incassato:1210,residuo:306779,scaduto:0,generale_id:'generale',da_collegare:0}},error:null});
 mostra({vistaUnificata:true,incassi:<p>Piano duplicato</p>,documenti:<p>Documenti fiscali unità</p>});
 expect(await screen.findByText('Versamenti dell’unità')).toBeInTheDocument();
 expect(screen.getByText('Documenti fiscali unità')).toBeInTheDocument();expect(screen.queryByText('Piano duplicato')).toBeNull();
 expect(screen.getByRole('link',{name:'Apri Unità e vendite'})).toHaveAttribute('href','/azienda/ordini/generale?scheda=unita');
});

it('un ruolo senza accesso ai ricavi non vede una scheda vuota o importi del cliente',async()=>{
 mostra({vistaUnificata:true,mostraIncassi:false,mostraUscite:false});
 expect(await screen.findByRole('note')).toHaveTextContent('Il tuo ruolo non permette');
 expect(screen.queryByText('Incassato')).toBeNull();
});
