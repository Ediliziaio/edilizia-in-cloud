import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContestoContoGenerale } from "@/hooks/useContoGeneraleFattura";
const m = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), ok: vi.fn(), error: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc, from: m.from } }));
vi.mock("sonner", () => ({ toast: { success: m.ok, error: m.error, warning: vi.fn() } }));
import { ContoDiCosto } from "@/components/fatturazione/ContoDiCosto";
class RO { observe() {} unobserve() {} disconnect() {} }
(globalThis as unknown as { ResizeObserver: typeof RO }).ResizeObserver ??= RO;
Element.prototype.scrollIntoView ??= () => {}; Element.prototype.hasPointerCapture ??= () => false;
const a = { id: "a", codice: "30.01", descrizione: "Materie prime" }; const b = { id: "b", codice: "30.02", descrizione: "Lavori in subappalto" };
const context = (): ContestoContoGenerale => ({ contabilita_attiva: true, version: "v1", conto_generale_id: null, conto_effettivo: a, categoria_storica: "materiali", conti: [a, b], modificabile: true });
let current: ContestoContoGenerale; let denied: boolean; let noSupplier: boolean;
function setup(extra = {}) { const client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); return { client, ...render(<QueryClientProvider client={client}><ContoDiCosto companyId="company" fatturaId="invoice" costoId="cost" attuale="materiali" onCambiato={vi.fn()} {...extra} /></QueryClientProvider>) }; }
const choose = async () => { fireEvent.click(await screen.findByRole("combobox", { name: "Conto di costo" })); fireEvent.click(await screen.findByRole("option", { name: /30.02/ })); await screen.findByRole("button", { name: "Conferma conto" }); await waitFor(() => expect(screen.getByRole("button", { name: "Conferma conto" })).toBeEnabled()); };
beforeEach(() => {
 vi.clearAllMocks(); current = context(); denied = false; noSupplier = false;
 m.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
  if (name === "fattura_conto_generale_leggi") return { data: current, error: null };
  if (name === "fattura_conto_fornitore_anteprima") return { data: { token: args.p_storico ? "history-version" : "one-version", fornitore_id: noSupplier ? null : "supplier", regola_conto: "a", escluse: 2, righe: [{ id: "invoice", numero: "SYN-1", data: "2026-01-03", conto: a }, ...(args.p_storico ? [{ id: "old", numero: "SYN-2", data: "2026-01-04", conto: a }] : [])] }, error: null };
  if (name !== "fattura_conto_fornitore_salva") throw new Error("Unexpected RPC " + name);
  if (denied) return { data: null, error: { code: "PT409", message: "Modifica concorrente" } };
  current = { ...current, version: "v2", conto_generale_id: String(args.p_conto), conto_effettivo: b };
  return { data: { aggiornate: 1, regola_aggiornata: args.p_ambito !== "singola" }, error: null };
 });
});
afterEach(cleanup);
describe("Conto del piano e ambito esplicito", () => {
 it("disattivare il piano conserva il conto precedente senza proporre una modifica legacy bloccata dal server", async () => {
  current={...current,contabilita_attiva:false,conto_generale_id:"a"};setup();expect(await screen.findByText("30.01 · Materie prime")).toBeInTheDocument();expect(screen.queryByRole("combobox")).not.toBeInTheDocument();expect(m.from).not.toHaveBeenCalled();
 });

 it("apre una conferma senza scrivere e permette di annullare", async () => {
  setup(); await choose(); expect(m.rpc.mock.calls.some(([n]) => n.endsWith("_salva"))).toBe(false); fireEvent.click(screen.getByRole("button", { name: "Annulla" })); expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); expect(m.ok).not.toHaveBeenCalled();
 });
 it("singola è il default e invia il token dell’anteprima senza aggiornamenti diretti", async () => {
  setup(); await choose(); expect(screen.getByRole("radio", { name: /Solo questa fattura/ })).toBeChecked(); fireEvent.click(screen.getByRole("button", { name: "Conferma conto" }));
  await waitFor(() => expect(m.ok).toHaveBeenCalledTimes(1)); expect(m.rpc).toHaveBeenCalledWith("fattura_conto_fornitore_salva", { p_company: "company", p_fattura: "invoice", p_conto: "b", p_ambito: "singola", p_token: "one-version" }); expect(m.from).not.toHaveBeenCalled(); expect(current.categoria_storica).toBe("materiali");
 });
 it("può ricordare il conto per i documenti futuri senza scegliere lo storico", async () => {
  setup(); await choose(); fireEvent.click(screen.getByRole("radio", { name: /Questa fattura e le prossime/ })); fireEvent.click(screen.getByRole("button", { name: "Conferma conto" })); await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("fattura_conto_fornitore_salva", expect.objectContaining({ p_ambito: "future", p_token: "one-version" })));
 });
 it("lo storico ha un nuovo token e richiede elenco più seconda conferma", async () => {
  setup(); await choose(); fireEvent.click(screen.getByRole("radio", { name: /Rivedi anche/ })); await screen.findByText(/SYN-2/); expect(screen.getByRole("button", { name: "Conferma conto" })).toBeDisabled(); expect(screen.getByText(/Escluse perché/)).toHaveTextContent("2"); fireEvent.click(screen.getByRole("checkbox")); fireEvent.click(screen.getByRole("button", { name: "Conferma conto" })); await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("fattura_conto_fornitore_salva", expect.objectContaining({ p_ambito: "storico", p_token: "history-version" })));
 });
 it("cambiare ambito cancella la conferma dello storico", async () => {
  setup(); await choose(); fireEvent.click(screen.getByRole("radio", { name: /Rivedi anche/ })); await screen.findByText(/SYN-2/); fireEvent.click(screen.getByRole("checkbox")); fireEvent.click(screen.getByRole("radio", { name: /Solo questa fattura/ })); fireEvent.click(screen.getByRole("radio", { name: /Rivedi anche/ })); await waitFor(() => expect(screen.getByRole("checkbox")).not.toBeChecked()); expect(screen.getByRole("button", { name: "Conferma conto" })).toBeDisabled();
 });
 it("senza un fornitore verificato consente solo la singola", async () => {
  noSupplier = true; setup(); await choose(); expect(screen.getByRole("radio", { name: /Questa fattura e le prossime/ })).toBeDisabled(); expect(screen.getByRole("radio", { name: /Rivedi anche/ })).toBeDisabled();
 });
 it("un errore CAS non annuncia successo e conserva il conto corrente", async () => {
  denied = true; setup(); await choose(); fireEvent.click(screen.getByRole("button", { name: "Conferma conto" })); expect(await screen.findByRole("alert")).toHaveTextContent("Modifica concorrente"); expect(m.ok).not.toHaveBeenCalled(); expect(current.conto_effettivo).toEqual(a);
 });
 it("la lettura fallita non ripiega sulle categorie", async () => {
  m.rpc.mockResolvedValue({ data: null, error: { message: "Accesso negato" } }); setup(); expect(await screen.findByRole("alert")).toHaveTextContent("Piano dei conti non caricato"); expect(screen.queryByRole("combobox")).not.toBeInTheDocument(); expect(m.from).not.toHaveBeenCalled();
 });
 it("in sola lettura visualizza il conto senza comandi", async () => { setup({ readOnly: true }); expect(await screen.findByText("30.01 · Materie prime")).toBeInTheDocument(); expect(screen.queryByRole("combobox")).not.toBeInTheDocument(); });
 it("un piano vuoto resta esplicito senza creare categorie", async () => { current = { ...current, conti: [] }; setup(); expect(await screen.findByRole("combobox")).toBeDisabled(); expect(screen.getByText(/Se il conto non c'è/)).toBeInTheDocument(); });
 it("anche il conto già effettivo può essere memorizzato per il fornitore, mai con un salvataggio implicito", async () => { setup(); fireEvent.click(await screen.findByRole("combobox")); fireEvent.click(await screen.findByRole("option", { name: /30.01/ })); expect(await screen.findByRole("dialog")).toBeInTheDocument(); expect(m.rpc.mock.calls.some(([n]) => n.endsWith("_salva"))).toBe(false); });
});
