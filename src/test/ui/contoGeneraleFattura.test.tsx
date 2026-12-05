import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContestoContoGenerale } from "@/hooks/useContoGeneraleFattura";
const m = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), ok: vi.fn(), error: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc, from: m.from } }));
vi.mock("sonner", () => ({ toast: { success: m.ok, error: m.error, warning: vi.fn() } }));
import { ContoDiCosto } from "@/components/fatturazione/ContoDiCosto";
class RO { observe() {} unobserve() {} disconnect() {} }
(globalThis as unknown as { ResizeObserver: typeof RO }).ResizeObserver ??= RO;
Element.prototype.scrollIntoView ??= () => {};
Element.prototype.hasPointerCapture ??= () => false;
const conto = (id: string, codice: string, descrizione: string) => ({ id, codice, descrizione });
const a = conto("a", "30.01", "Materie prime"); const b = conto("b", "30.02", "Lavori in subappalto");
const context = (): ContestoContoGenerale => ({ contabilita_attiva: true, version: "2026-12-05T08:00:00Z", conto_generale_id: null, conto_effettivo: a, categoria_storica: "materiali", conti: [a, b], modificabile: true });
let current: ContestoContoGenerale; let denied: boolean;
function ui(extra = {}) { return <ContoDiCosto companyId="company" fatturaId="invoice" costoId="cost" attuale="materiali" onCambiato={vi.fn()} {...extra} />; }
function setup(extra = {}) { const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });return { ...render(<QueryClientProvider client={client}>{ui(extra)}</QueryClientProvider>), client }; }
beforeEach(() => {
 vi.clearAllMocks();current = context();denied = false;
 m.rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
  if (name === "fattura_conto_generale_leggi") return { data: current, error: null };
  if (denied) return { data: null, error: { code: "PT409", message: "Modifica concorrente" } };
  current = { ...current, version: "2026-12-05T08:01:00Z", conto_generale_id: String(args.p_conto), conto_effettivo: current.conti.find(c => c.id === args.p_conto) ?? null };
  return { data: { conto_generale_id: args.p_conto }, error: null };
 });
});
afterEach(cleanup);
describe("Conto generale dal piano", () => {
 it("un retry già completato rilegge senza falso successo o broadcast", async () => {
  m.rpc.mockImplementation(async (name: string) => {
   if (name === "fattura_conto_generale_leggi") return { data: current, error: null };
   current = { ...current, conto_generale_id: "b", conto_effettivo: b };
   return { data: { invariata: true }, error: null };
  });
  const { client } = setup();const refresh = vi.spyOn(client, "invalidateQueries");
  fireEvent.click(await screen.findByRole("combobox", { name: "Conto di costo" }));fireEvent.click(await screen.findByRole("option", { name: /30.02/ }));
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Conto di costo" })).toHaveTextContent("30.02"));
  expect(m.ok).not.toHaveBeenCalled();expect(refresh).toHaveBeenCalledWith({ queryKey: ["fattura-conto-generale", "company", "invoice"] });
  expect(refresh.mock.calls.some(([args]) => !!args && "predicate" in args)).toBe(false);
 });

 it("scegliere il conto storico già effettivo non crea una modifica né un successo fittizio", async () => {
  setup();fireEvent.click(await screen.findByRole("combobox", { name: "Conto di costo" }));fireEvent.click(await screen.findByRole("option", { name: /30.01/ }));
  expect(screen.queryByRole("option")).not.toBeInTheDocument();expect(m.rpc).not.toHaveBeenCalledWith("fattura_conto_generale_salva", expect.anything());expect(m.ok).not.toHaveBeenCalled();expect(current.conto_generale_id).toBeNull();
 });

 it("dopo il salvataggio usa la versione aggiornata per la scelta successiva", async () => {
  setup();fireEvent.click(await screen.findByRole("combobox", { name: "Conto di costo" }));fireEvent.click(await screen.findByRole("option", { name: /30.02/ }));
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Conto di costo" })).toHaveTextContent("30.02"));
  fireEvent.click(screen.getByRole("combobox", { name: "Conto di costo" }));fireEvent.click(await screen.findByRole("option", { name: /30.01/ }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("fattura_conto_generale_salva", expect.objectContaining({ p_conto: "a", p_atteso: "b", p_version: "2026-12-05T08:01:00Z" })));
 });

 it("cerca codice e descrizione e usa l'ID esplicito corrente come revisione", async () => {
  current = { ...current, conto_generale_id: "a" };setup();fireEvent.click(await screen.findByRole("combobox", { name: "Conto di costo" }));
  fireEvent.change(screen.getByPlaceholderText("Cerca codice o descrizione…"), { target: { value: "30.02" } });
  await waitFor(() => expect(screen.queryByRole("option", { name: /30.01/ })).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole("option", { name: /Lavori in subappalto/ }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("fattura_conto_generale_salva", expect.objectContaining({ p_atteso: "a", p_conto: "b" })));
 });
 it("rispetta il diniego di modifica restituito dal server", async () => {
  current = { ...current, modificabile: false };setup();expect(await screen.findByRole("combobox", { name: "Conto di costo" })).toBeDisabled();expect(m.rpc).toHaveBeenCalledTimes(1);
 });

 it("una risposta tardiva non cambia la nuova fattura e non mostra successo", async () => {
  let complete!: (v: { data: unknown; error: null }) => void;
  m.rpc.mockImplementation(async (name: string) => name === "fattura_conto_generale_leggi" ? { data: current, error: null } : new Promise(resolve => { complete = resolve; }));
  const { rerender, client } = setup();fireEvent.click(await screen.findByRole("combobox", { name: "Conto di costo" }));fireEvent.click(await screen.findByRole("option", { name: /30.02/ }));
  await waitFor(() => expect(complete).toBeTypeOf("function"));current = { ...context(), conto_effettivo: conto("c", "30.03", "Noleggi") };
  rerender(<QueryClientProvider client={client}>{ui({ companyId: "company-two", fatturaId: "invoice-two" })}</QueryClientProvider>);
  expect(await screen.findByRole("combobox", { name: "Conto di costo" })).toHaveTextContent("30.03");
  await act(async () => { complete({ data: { conto_generale_id: "b" }, error: null }); });
  expect(screen.getByRole("combobox", { name: "Conto di costo" })).toHaveTextContent("30.03");expect(m.ok).not.toHaveBeenCalled();
 });

 it("presenta solo il piano e salva il conto con CAS senza riscrivere categorie", async () => {
  setup();fireEvent.click(await screen.findByRole("combobox", { name: "Conto di costo" }));
  expect(screen.queryByText("+ Nuovo conto di costo…")).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole("option", { name: /30.02.*Lavori in subappalto/ }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("fattura_conto_generale_salva", { p_company: "company", p_fattura: "invoice", p_conto: "b", p_atteso: null, p_version: "2026-12-05T08:00:00Z" }));
  await waitFor(() => expect(screen.getByRole("combobox")).toHaveTextContent("30.02 · Lavori in subappalto"));
  expect(m.from).not.toHaveBeenCalled();expect(current.categoria_storica).toBe("materiali");expect(m.ok).toHaveBeenCalledTimes(1);
 });
 it("su conflitto conserva il conto autorevole e non segnala successo", async () => {
  denied = true;setup();fireEvent.click(await screen.findByRole("combobox"));fireEvent.click(await screen.findByRole("option", { name: /30.02/ }));
  await waitFor(() => expect(m.error).toHaveBeenCalled());expect(m.ok).not.toHaveBeenCalled();expect(screen.getByRole("combobox")).toHaveTextContent("30.01 · Materie prime");
 });
 it("non ripiega sulle categorie se la lettura del piano fallisce", async () => {
  m.rpc.mockResolvedValue({ data: null, error: { message: "Accesso negato" } });setup();
  expect(await screen.findByRole("alert")).toHaveTextContent("Piano dei conti non caricato");expect(screen.queryByRole("combobox")).not.toBeInTheDocument();expect(m.from).not.toHaveBeenCalled();
  current = context();m.rpc.mockResolvedValue({ data: current, error: null });fireEvent.click(screen.getByRole("button", { name: "Riprova" }));expect(await screen.findByRole("combobox")).toHaveTextContent("30.01");
 });
 it("mostra il conto storico inattivo ma non lo propone fra i nuovi conti", async () => {
  current = { ...current, conto_generale_id: "old", conto_effettivo: conto("old", "30.99", "Conto storico") };setup();
  fireEvent.click(await screen.findByRole("combobox"));expect(screen.getByRole("combobox", { name: "Conto di costo" })).toHaveTextContent("30.99 · Conto storico");expect(screen.queryByRole("option", { name: /Conto storico/ })).not.toBeInTheDocument();
 });
 it("in sola lettura visualizza il conto senza comandi", async () => {
  setup({ readOnly: true });expect(await screen.findByText("30.01 · Materie prime")).toBeInTheDocument();expect(screen.queryByRole("combobox")).not.toBeInTheDocument();expect(m.from).not.toHaveBeenCalled();
 });
 it("un piano vuoto resta esplicito senza creare una categoria di ripiego", async () => {
  current = { ...current, conti: [] };setup();expect(await screen.findByRole("combobox")).toBeDisabled();expect(screen.getByText(/Se il conto non c'è/)).toBeInTheDocument();expect(m.from).not.toHaveBeenCalled();
 });
 it("la navigazione su una nuova fattura non mantiene il conto della precedente", async () => {
  const { rerender, client } = setup();expect(await screen.findByRole("combobox")).toHaveTextContent("30.01");
  fireEvent.click(screen.getByRole("combobox"));fireEvent.click(await screen.findByRole("option", { name: /30.02/ }));await waitFor(() => expect(m.ok).toHaveBeenCalled());
  current = { ...context(), conto_effettivo: conto("c", "30.03", "Noleggi") };
  rerender(<QueryClientProvider client={client}>{ui({ fatturaId: "invoice-two" })}</QueryClientProvider>);
  expect(await screen.findByRole("combobox")).toHaveTextContent("30.03 · Noleggi");
 });
});
