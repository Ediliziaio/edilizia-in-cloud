import { beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FatturaRicevutaOperativa } from "@/components/fatturazione/FatturaRicevutaOperativa";
import type { AzioniRiepilogo } from "@/components/fatturazione/RiepilogoFatturaRicevuta";

const m = vi.hoisted(() => ({ readonly: false, costs: true, rpc: vi.fn(), tipo: "TD01", error: vi.fn(), richieste: vi.fn() }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewCosts: m.costs, solaLettura: m.readonly }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...args: unknown[]) => m.rpc(...args) } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: m.error } }));
vi.mock("@/components/fatturazione/RiepilogoFatturaRicevuta", () => ({
  riepilogoQueryKey: (id: string, company: string) => ["fattura-ricevuta-riepilogo", company, id],
  leggiDettaglio: async (id: string, company: string) => {
    m.richieste(id, company);
    return { fattura: { id, numero_fattura: "FR/123", cedente_ragione_sociale: "Fornitore", totale_documento: 122, imponibile_totale: 100, tipo_documento: m.tipo }, ordini: [] as unknown[] };
  },
  RiepilogoFatturaRicevuta: ({ fatturaId, azioni, onClose, onApriFattura }: { fatturaId: string; azioni?: AzioniRiepilogo; onClose: () => void; onApriFattura: (id: string) => void }) => <div>
    <p>Fattura completa {fatturaId}</p><button onClick={onClose}>Chiudi fattura</button>
    <button onClick={() => onApriFattura("altra")}>Altra fattura</button>
    {azioni?.onCollegaOrdine && <button onClick={azioni.onCollegaOrdine}>Collega ordine</button>}
    {azioni?.onCollegaCommesse && <button onClick={azioni.onCollegaCommesse}>Ripartisci</button>}
    {azioni?.onContabilizza && <button onClick={azioni.onContabilizza}>Registra costo</button>}
    {azioni?.onCollegaNota && <button onClick={azioni.onCollegaNota}>Collega alla fattura</button>}
  </div>,
}));
vi.mock("@/components/fatturazione/CollegaOrdineFatturaDialog", () => ({ CollegaOrdineFatturaDialog: ({ onScelto }: { onScelto: (q: { purchase_order_id: string; importo: number }[]) => void }) => <button onClick={() => onScelto([{ purchase_order_id: "oda", importo: 100 }])}>Conferma ordini</button> }));
vi.mock("@/components/fatturazione/CollegaFatturaCommesseDialog", () => ({ CollegaFatturaCommesseDialog: ({ onChiudi }: { onChiudi: () => void }) => <button onClick={onChiudi}>Chiudi ripartizione</button> }));
vi.mock("@/components/fatturazione/CollegaNotaCreditoDialog", () => ({ CollegaNotaCreditoDialog: () => <div>Scegli fattura da stornare</div> }));
beforeEach(() => { vi.clearAllMocks(); m.readonly = false; m.costs = true; m.tipo = "TD01"; m.rpc.mockResolvedValue({ data: { company_cost_id: "costo" }, error: null }); });
function apri(company = "azienda") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const close = vi.fn();
  render(<QueryClientProvider client={client}><FatturaRicevutaOperativa fatturaId="fr" companyId={company} onClose={close} /></QueryClientProvider>);
  return { close, client };
}
it("apre i collegamenti agli ordini e salva sulla fattura visualizzata", async () => {
  apri(); fireEvent.click(await screen.findByText("Collega ordine")); fireEvent.click(screen.getByText("Conferma ordini"));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("collega_fattura_a_ordini", { p_fattura_id: "fr", p_quote: [{ purchase_order_id: "oda", importo: 100 }] }));
  await screen.findByText("Fattura completa fr");
});
it("un errore non chiude la scelta degli ordini", async () => {
  m.rpc.mockResolvedValue({ data: null, error: new Error("Nessun permesso") });
  apri(); fireEvent.click(await screen.findByText("Collega ordine")); fireEvent.click(screen.getByText("Conferma ordini"));
  await waitFor(() => expect(m.error).toHaveBeenCalled()); expect(screen.getByText("Conferma ordini")).toBeVisible();
});
it("contabilizza solo dopo conferma e non registra pagamenti", async () => {
  apri(); fireEvent.click(await screen.findByText("Registra costo")); expect(m.rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Contabilizza" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("contabilizza_fattura_ricevuta", { p_fattura_id: "fr" }));
  expect(m.rpc).toHaveBeenCalledTimes(1); await screen.findByText("Fattura completa fr");
});
it("per una nota di credito chiede quale fattura stornare", async () => {
  m.tipo = "TD04"; apri(); fireEvent.click(await screen.findByText("Registra costo"));
  expect(screen.getByText("Scegli fattura da stornare")).toBeVisible(); expect(m.rpc).not.toHaveBeenCalled();
});
it("la nota si collega dalla scheda; una fattura normale non lo propone", async () => {
  m.tipo = "TD04"; apri(); fireEvent.click(await screen.findByText("Collega alla fattura"));
  expect(screen.getByText("Scegli fattura da stornare")).toBeVisible(); expect(m.rpc).not.toHaveBeenCalled();
  cleanup(); m.tipo = "TD01"; apri(); await screen.findByText("Registra costo");
  expect(screen.queryByText("Collega alla fattura")).toBeNull();
});
it.each(["sola lettura", "senza costi"])("%s conserva la consultazione senza azioni di scrittura", async caso => {
  m.readonly = caso === "sola lettura"; m.costs = caso !== "senza costi";
  const { close } = apri(); await waitFor(() => expect(m.richieste).toHaveBeenCalledWith("fr", "azienda"));
  expect(screen.queryByText("Collega ordine")).toBeNull(); expect(screen.queryByText("Registra costo")).toBeNull();
  fireEvent.click(screen.getByText("Chiudi fattura")); expect(close).toHaveBeenCalledOnce(); expect(m.rpc).not.toHaveBeenCalled();
});
it("navigando a un'altra fattura conserva le azioni e scrive sul nuovo ID", async () => {
  apri(); fireEvent.click(await screen.findByText("Altra fattura"));
  fireEvent.click(await screen.findByText("Collega ordine")); fireEvent.click(screen.getByText("Conferma ordini"));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("collega_fattura_a_ordini", expect.objectContaining({ p_fattura_id: "altra" })));
});
it("annullare la contabilizzazione torna alla fattura senza scritture", async () => {
  apri(); fireEvent.click(await screen.findByText("Registra costo"));
  fireEvent.click(screen.getByRole("button", {name: "Annulla"}));
  expect(await screen.findByText("Fattura completa fr")).toBeVisible(); expect(m.rpc).not.toHaveBeenCalled();
});
