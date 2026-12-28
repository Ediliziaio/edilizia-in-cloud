import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { riagganciaRighe, type QuotePrefill } from "@/lib/preventivi/prefillPreventivo";

/** La pagina vera di «Nuova commessa»: la bozza che salva dice che cosa ha in mano. */
const finti = vi.hoisted(() => ({ preventivi: {} as Record<string, unknown>, errore: null as null | { code: string }, assegna: vi.fn(), assegnate: {} as Record<string, string> }));
vi.mock("@/hooks/useQuotePrefill", async (vero) => ({ ...(await vero<object>()), useQuotePrefill: (id: string | null) => ({ data: id ? finti.preventivi[id] : undefined, error: id ? finti.errore : null }) }));
vi.mock("@/integrations/supabase/client", () => {
  const catena = () => {
    const q: Record<string, unknown> = {};
    const p = new Proxy(q, { get: (_, k) => {
      if (k === "then") return (f: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(f);
      if (k === "maybeSingle" || k === "single") return () => Promise.resolve({ data: null, error: null });
      return () => p;
    } });
    return p;
  };
  return { supabase: { from: catena, rpc: async () => ({ data: null as null, error: null as null }), channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: (): void => {},
    auth: { getSession: async () => ({ data: { session: null as null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    functions: { invoke: async () => ({ data: null as null, error: null as null }) }, storage: { from: () => ({}) } } };
});
vi.mock("@/contexts/AuthContext", async (vero) => ({ ...(await vero<object>()), useAuth: () => ({ role: "company_admin", user: { id: "u" }, profile: { id: "u" }, effectiveCompany: { id: "az", name: "Demo" } }) }));
vi.mock("@/hooks/useCompanyCustomers", () => ({ useCompanyCustomers: () => ({ data: CLIENTI, isFetched: true }) }));
vi.mock("@/lib/orders/pipelineLocali", async (vero) => ({ ...(await vero<object>()), usePipelineLocali: () => ({ pipeline: [] as unknown[], fasiPerCommessa: finti.assegnate, assegnaFase: finti.assegna, caricamento: false }) }));
vi.mock("@/components/orders/ImportFromQuotePicker", () => ({ ImportFromQuotePicker: ({ onSelect }: { onSelect: (id: string) => void }) => <>
  <button type="button" onClick={() => onSelect("A")}>scegli A</button><button type="button" onClick={() => onSelect("B")}>scegli B</button></> }));
const CLIENTI = vi.hoisted(() => ["c1", "c2"].map((id) => ({ id, first_name: "Mario", last_name: id, full_name: id, email: null as string | null })));

vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
import CreateOrder from "@/pages/azienda/CreateOrder";

const preventivo = (x: Partial<QuotePrefill> = {}): QuotePrefill => ({
  description: "Bagno del preventivo", totalAmount: 2400, vatRate: 10, version: 1, diventaVinto: false, stato: "accettata", workLines: [], fasiDalServer: true,
  computoDraftId: null, quoteNumber: "OFF-1", orderItems: [{ name: "Riga del preventivo", quantity: 1, status: "da_ordinare", position: 0, unit_price: 2400 } as QuotePrefill["orderItems"][number]],
  paymentMethod: null, installments: [], hasFinancing: false, bonusLines: [],
  client: { name: "", email: "", phone: "", company: "", address: "", fiscalCode: "", vatNumber: "", contactId: null, customerId: null, tipo: null }, ...x,
});
const DA_A = "order-draft-az-preventivo", LIBERA = "order-draft-az";
type Bozza = Record<string, unknown> & { orderItems: { name: string }[] };
const bozza = (k: string): Bozza | null => JSON.parse(localStorage.getItem(k) ?? "null") as Bozza | null;
const scrivi = (k: string, x: object) => localStorage.setItem(k, JSON.stringify({ ...bozza(k), ...x, savedAt: new Date().toISOString() }));
const apri = (indirizzo = "/azienda/ordini/nuovo") => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[indirizzo]}><CreateOrder /></MemoryRouter></QueryClientProvider>);
/** L'autosalvataggio parte dopo 800 ms: si butta la bozza e si guarda quella che la pagina riscrive. */
const salvata = async (k: string, controlla: (b: Bozza) => void) => waitFor(() => { const b = bozza(k); expect(b).not.toBeNull(); controlla(b!); }, { timeout: 5000 });

vi.setConfig({ testTimeout: 30_000 });
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); finti.preventivi = { A: preventivo(), B: preventivo({ description: "Tetto" }) }; finti.errore = null; finti.assegnate = {}; finti.assegna.mockReset(); vi.spyOn(window, "confirm").mockReturnValue(true); });
afterEach(cleanup);

describe("nuova commessa da un preventivo: la bozza ripresa", () => {
  const apriEModifica = async () => {
    apri("/azienda/ordini/nuovo?quote_id=A");
    await salvata(DA_A, (b) => { expect(b.description).toBe("Bagno del preventivo"); expect(b.preventivoApplicato).toBeTruthy(); });
    cleanup();
    scrivi(DA_A, { description: "Corretta a mano", totalAmount: "3000", customerId: "c2", orderItems: [{ name: "Riga corretta", quantity: 2, status: "da_ordinare", position: 0 }] });
  };
  /** Una nota nuova costringe la pagina a salvare: si legge quello che ha davvero in mano. */
  const pagina = async (k: string, controlla: (b: Bozza) => void) => { await act(async () => { await new Promise((r) => setTimeout(r, 1000)); }); await salvata(k, controlla); };

  it("tiene righe, importo, descrizione e cliente cambiati a mano", async () => {
    await apriEModifica();
    apri("/azienda/ordini/nuovo?quote_id=A");
    await pagina(DA_A, (b) => expect(b).toMatchObject({ quoteId: "A", description: "Corretta a mano", totalAmount: "3000", customerId: "c2", orderItems: [{ name: "Riga corretta" }] }));
  });
  it("se il preventivo è cambiato lo riporta di nuovo", async () => {
    await apriEModifica();
    finti.preventivi.A = preventivo({ totalAmount: 5000 });
    apri("/azienda/ordini/nuovo?quote_id=A");
    await pagina(DA_A, (b) => expect(b).toMatchObject({ totalAmount: "5000", description: "Bagno del preventivo", customerId: "c2", orderItems: [{ name: "Riga del preventivo" }] }));
  });
  it("«Cancella bozza» fa ripartire dal preventivo, non da un modulo vuoto", async () => {
    await apriEModifica();
    apri("/azienda/ordini/nuovo?quote_id=A");
    fireEvent.click(await screen.findByRole("button", { name: /Cancella bozza/ }));
    await pagina(DA_A, (b) => expect(b).toMatchObject({ quoteId: "A", totalAmount: "2400", description: "Bagno del preventivo", customerId: "", orderItems: [{ name: "Riga del preventivo" }] }));
  });
  it("un preventivo scelto nella pagina resta collegato alla ripresa, e se ne va con «Cancella bozza»", async () => {
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "scegli A" }));
    await salvata(LIBERA, (b) => expect(b).toMatchObject({ quoteId: "A", description: "Bagno del preventivo" }));
    cleanup();
    scrivi(LIBERA, { description: "Corretta a mano" });
    apri();
    await pagina(LIBERA, (b) => expect(b).toMatchObject({ quoteId: "A", description: "Corretta a mano" }));
    // Lo stesso preventivo scelto di nuovo: chi conferma la sostituzione la ottiene.
    fireEvent.click(screen.getByRole("button", { name: "scegli A" }));
    await pagina(LIBERA, (b) => expect(b).toMatchObject({ quoteId: "A", description: "Bagno del preventivo" }));
    fireEvent.click(screen.getByRole("button", { name: /Cancella bozza/ }));
    await pagina(LIBERA, (b) => { expect(b.quoteId ?? null).toBeNull(); expect(b.description).toBe(""); expect(b.orderItems).toEqual([]); });
  });
  it("una bozza salvata prima che il preventivo arrivasse lo riporta alla ripresa", async () => {
    localStorage.setItem(DA_A, JSON.stringify({ version: 2, savedAt: new Date().toISOString(), quoteId: "A", preventivoApplicato: null, internalNotes: "nota", customerId: "", description: "" }));
    apri("/azienda/ordini/nuovo?quote_id=A");
    await pagina(DA_A, (b) => expect(b).toMatchObject({ internalNotes: "nota", description: "Bagno del preventivo", totalAmount: "2400" }));
  });
  it("risalvato identico, con le righe ricreate: niente si perde e le righe puntano a quelle nuove", async () => {
    const conId = (id: string) => preventivo({ orderItems: [{ ...preventivo().orderItems[0], origine_preventivo_id: id }] });
    finti.preventivi.A = conId("vecchia");
    apri("/azienda/ordini/nuovo?quote_id=A");
    await salvata(DA_A, (b) => expect(b.preventivoApplicato).toBeTruthy());
    cleanup();
    scrivi(DA_A, { description: "Corretta a mano" });
    finti.preventivi.A = conId("nuova");
    apri("/azienda/ordini/nuovo?quote_id=A");
    await pagina(DA_A, (b) => expect(b).toMatchObject({ description: "Corretta a mano", orderItems: [{ origine_preventivo_id: "nuova" }] }));
  });
  it("preventivo finito nel cestino: si scollega, il lavoro resta", async () => {
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "scegli A" }));
    await salvata(LIBERA, (b) => expect(b.quoteId).toBe("A"));
    cleanup();
    scrivi(LIBERA, { description: "Corretta a mano", customerId: "c2" });
    sessionStorage.clear();
    finti.preventivi.A = preventivo({ eliminato: true, client: { ...preventivo().client, name: "Mario c1", customerId: "c1" } });
    apri();
    await pagina(LIBERA, (b) => { expect(b.quoteId ?? null).toBeNull(); expect(b.customerId).toBe("c2"); expect(b.description).toBe("Corretta a mano"); });
  });
  it("preventivo sparito: i dati restano, il collegamento no", async () => {
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "scegli A" }));
    await salvata(LIBERA, (b) => expect(b.quoteId).toBe("A"));
    cleanup();
    finti.preventivi = {}; finti.errore = { code: "PGRST116" };
    apri();
    await pagina(LIBERA, (b) => { expect(b.quoteId ?? null).toBeNull(); expect(b.description).toBe("Bagno del preventivo"); });
  });
});

describe("righe del preventivo ricreate", () => {
  const riga = (id: string | undefined, quantity: number) => ({ ...preventivo().orderItems[0], name: "Finestra", quantity, origine_preventivo_id: id });
  it("con lo stesso nome conta anche la quantità, e nel dubbio non si aggancia", () => {
    const ids = (r: ReturnType<typeof riagganciaRighe>) => r.map((x) => x.origine_preventivo_id);
    expect(ids(riagganciaRighe([riga("v2", 2)], [riga("n1", 1), riga("n2", 2)]))).toEqual(["n2"]);
    expect(ids(riagganciaRighe([riga("v2", 2)], [riga("n1", 2), riga("n2", 2)]))).toEqual([undefined]);
    expect(ids(riagganciaRighe([riga("v1", 9)], [riga("n1", 1)]))).toEqual(["n1"]);
  });
});

describe("pipeline rimasta da assegnare", () => {
  const riga = { commessa: "o1", nome: "C-1 · Bagno", pipelineId: "p", faseId: "f" };
  const chiave = "commesse-pipeline-da-assegnare-az";
  it("si ritrova anche senza riaprire quel preventivo, e riprovando sparisce", async () => {
    localStorage.setItem(chiave, JSON.stringify([riga]));
    finti.assegna.mockRejectedValueOnce(new Error("rete")).mockResolvedValue(undefined);
    apri();
    expect(await screen.findByText(/C-1 · Bagno/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Riprova assegnazione pipeline" }));
    await waitFor(() => expect(finti.assegna).toHaveBeenCalledWith("o1", "f", null));
    await waitFor(() => expect(screen.getByRole("button", { name: "Riprova assegnazione pipeline" })).toBeEnabled());
    expect(localStorage.getItem(chiave)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Riprova assegnazione pipeline" }));
    await waitFor(() => expect(screen.queryByText(/C-1 · Bagno/)).toBeNull());
    expect(localStorage.getItem(chiave)).toBeNull();
  });
  it("già assegnata dalla bacheca: nessun avviso", async () => {
    localStorage.setItem(chiave, JSON.stringify([riga]));
    finti.assegnate = { o1: "f" };
    apri();
    await screen.findByRole("button", { name: "scegli A" });
    expect(screen.queryByText(/C-1 · Bagno/)).toBeNull();
    expect(localStorage.getItem(chiave)).toBeNull();
  });
});
