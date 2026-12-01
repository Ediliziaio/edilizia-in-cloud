import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import NewEntryDialog from "@/components/prima-nota/NewEntryDialog";
import type { PrimaNotaEntry } from "@/hooks/usePrimaNota";
import { cercaPossibiliDuplicati } from "@/lib/primaNota/possibiliDuplicati";
import type { Quota } from "@/lib/primaNota/quoteMovimento";

const state = vi.hoisted(() => ({
  company: "demo", rows: [] as Record<string, unknown>[], reversed: [] as string[],
  error: false, reversalError: false, delay: null as null | Promise<void>, lookups: 0,
  filters: [] as [string, unknown][], upload: vi.fn(), split: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: state.company } }) }));
vi.mock("@/hooks/useContiPrimaNota", () => ({ useContiPrimaNota: () => ({ data: [] as unknown[], isPending: false, isError: false }) }));
vi.mock("@/hooks/useRegistraDivisa", () => ({ useRegistraDivisa: () => ({ isPending: false, mutate: state.split }) }));
vi.mock("@/components/prima-nota/QuoteMovimento", () => ({ QuoteMovimento: ({ quote, onQuote }: { quote: Quota[]; onQuote: (v: Quota[]) => void }) =>
  <button onClick={() => onQuote([{ chiave: "q1", tipo: "libera", categoria: "altro", orderId: null,
    descrizione: quote.length ? "Quota aggiornata" : "Quota originale", importo: "40" }])}>
    {quote.length ? "Cambia quota" : "Aggiungi quota"}
  </button>,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: async () => ({ data: [] as unknown[], error: null as null }),
  storage: { from: () => ({ upload: state.upload }) },
  from: (table: string) => {
    let columns = "";
    const filters: [string, unknown][] = [];
    const q = {
      select: (v: string) => { columns = v; return q; },
      eq: (k: string, v: unknown) => { filters.push([k, v]); return q; },
      is: (k: string, v: unknown) => { filters.push([k, v]); return q; }, not: () => q,
      order: () => q, limit: (v: number) => { filters.push(["limit", v]); return q; },
      in: (k: string, v: unknown) => { filters.push([k, v]); return q; },
      then: async (resolve: (v: unknown) => unknown) => {
        if (table !== "prima_nota_entries") return resolve({ data: [], error: null });
        state.filters.push(...filters);
        const reversal = columns === "reversal_of";
        if (!reversal) { state.lookups++; if (state.delay) await state.delay; }
        const rows = state.rows.filter(r => filters.every(([k, v]) => k === "limit" || r[k] === v));
        return resolve({ data: reversal ? state.reversed.map(reversal_of => ({ reversal_of })) : rows,
          error: state.error || (reversal && state.reversalError) ? new Error("Lettura indisponibile") : null });
      },
    };
    return q;
  },
} }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
beforeEach(() => {
  state.company = "demo"; state.rows = []; state.reversed = []; state.error = false;
  state.reversalError = false;
  state.delay = null; state.lookups = 0; state.filters = [];
  state.upload.mockResolvedValue({ error: null });
});

const candidate = (is_auto = true) => ({ id: "pn-originale", amount: 40, entry_date: "2026-12-01",
  company_id: "demo", direction: "uscita", account_label: "banca",
  description: "Pagamento esistente", is_auto, auto_source: is_auto ? "banca_senza_documento" : null,
  reversal_of: null as string | null, bank_transaction_id: is_auto ? "tx-1" : null });
function setup(extra: Partial<React.ComponentProps<typeof NewEntryDialog>> = {}) {
  const confirm = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props = { open: true, onOpenChange: vi.fn(), onConfirm: confirm, isPending: false, ...extra };
  const view = render(<QueryClientProvider client={client}><NewEntryDialog {...props} /></QueryClientProvider>);
  return { ...view, confirm, props, again: (patch: Partial<typeof props>) => view.rerender(
    <QueryClientProvider client={client}><NewEntryDialog {...props} {...patch} /></QueryClientProvider>) };
}
function fill() {
  fireEvent.change(screen.getByLabelText("Descrizione"), { target: { value: "Pagamento di prova" } });
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "40" } });
  fireEvent.change(screen.getByLabelText("Data"), { target: { value: "2026-12-01" } });
}
function save() { fireEvent.click(screen.getByRole("button", { name: "Registra" })); }

it.each([true, false])("avvisa prima di ricreare una registrazione esistente automatica=%s", async automatic => {
  state.rows = [candidate(automatic)]; const { confirm } = setup(); fill(); save();
  expect(await screen.findByText("Possibile registrazione già presente")).toBeTruthy();
  expect(confirm).not.toHaveBeenCalled();
  expect(screen.getByText("Pagamento esistente")).toBeTruthy();
  expect(screen.getByText("Pagamento esistente").closest("li")?.textContent).toContain(automatic ? "Automatica" : "Manuale");
});

it("consente un secondo pagamento legittimo solo dopo scelta esplicita e nuovo controllo", async () => {
  state.rows = [candidate()]; const { confirm } = setup(); fill(); save();
  fireEvent.click(await screen.findByRole("button", { name: "È un’operazione diversa" }));
  expect(confirm).not.toHaveBeenCalled(); save();
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  expect(state.lookups).toBe(2);
});

it("un errore di lettura non carica allegati e non salva, poi permette retry", async () => {
  state.error = true; const { confirm } = setup(); fill();
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["sintetico"], "prova.pdf")] } });
  save();
  expect(await screen.findByText("Controllo delle registrazioni non riuscito. Riprova prima di salvare.")).toBeTruthy();
  expect(state.upload).not.toHaveBeenCalled(); expect(confirm).not.toHaveBeenCalled();
  state.error = false; save(); await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
});

it("invalida la scelta anche cambiando descrizione e tornando al valore precedente", async () => {
  state.rows = [candidate()]; const { confirm } = setup(); fill(); save();
  fireEvent.click(await screen.findByRole("button", { name: "È un’operazione diversa" }));
  fireEvent.change(screen.getByLabelText("Descrizione"), { target: { value: "Altro" } });
  fireEvent.change(screen.getByLabelText("Descrizione"), { target: { value: "Pagamento di prova" } });
  save(); await screen.findByRole("button", { name: "È un’operazione diversa" });
  expect(confirm).not.toHaveBeenCalled();
});

it("cambiando azienda non riusa consenso né candidati precedenti", async () => {
  state.rows = [candidate()]; const view = setup(); fill(); save();
  fireEvent.click(await screen.findByRole("button", { name: "È un’operazione diversa" }));
  state.company = "seconda";
  state.rows = [{ ...candidate(false), id: "seconda-pn", company_id: "seconda", description: "Riga della seconda azienda" }];
  view.again({});
  expect(screen.queryByText("Pagamento esistente")).toBeNull();
  save(); await screen.findByText("Riga della seconda azienda");
  expect(view.confirm).not.toHaveBeenCalled();
  expect(state.filters).toContainEqual(["company_id", "seconda"]);
});

it.each(["nuovo", "modificato"])("richiede nuova decisione se il candidato è %s dopo il consenso", async tipo => {
  state.rows = [candidate()]; const { confirm } = setup(); fill(); save();
  fireEvent.click(await screen.findByRole("button", { name: "È un’operazione diversa" }));
  if (tipo === "nuovo") state.rows.push({ ...candidate(false), id: "nuovo", description: "Altra riga" });
  else state.rows = [{ ...candidate(false), description: "Descrizione aggiornata" }];
  save(); await screen.findByRole("button", { name: "È un’operazione diversa" });
  expect(confirm).not.toHaveBeenCalled();
  expect(screen.getByText(tipo === "nuovo" ? "Altra riga" : "Descrizione aggiornata")).toBeTruthy();
});

it("un errore nel controllo storni impedisce upload e salvataggio", async () => {
  state.rows = [candidate()]; state.reversalError = true;
  const { confirm } = setup(); fill(); save();
  await screen.findByText("Controllo delle registrazioni non riuscito. Riprova prima di salvare.");
  expect(confirm).not.toHaveBeenCalled(); expect(state.upload).not.toHaveBeenCalled();
});

it("esclude storni e origini stornate cercando i reversal_of anche fuori data e verso", async () => {
  state.rows = [candidate(), { ...candidate(false), id: "storno", reversal_of: "pn-originale" }];
  state.reversed = ["pn-originale"];
  const { confirm } = setup(); fill(); save();
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  expect(screen.queryByText("Possibile registrazione già presente")).toBeNull();
  expect(state.filters).toContainEqual(["reversal_of", ["pn-originale"]]);
  expect(state.filters).toContainEqual(["reversal_of", null]);
});

it("la ricerca è limitata e usa azienda, importo, data, verso e conto bancario preciso", async () => {
  await cercaPossibiliDuplicati({ companyId: "demo", amount: 40, date: "2026-12-01", direction: "uscita",
    bankAccountId: "banca-precisa", contoLiquiditaId: "conto", accountLabel: "Etichetta condivisa" });
  expect(state.filters).toEqual(expect.arrayContaining([
    ["company_id", "demo"], ["amount", 40], ["entry_date", "2026-12-01"],
    ["direction", "uscita"], ["bank_account_id", "banca-precisa"], ["limit", 51],
  ]));
  expect(state.filters.some(([k]) => k === "account_label" || k === "conto_liquidita_id")).toBe(false);
});

it("troppi candidati non diventano una verifica parziale ignorabile", async () => {
  state.rows = Array.from({ length: 51 }, (_, n) => ({ ...candidate(), id: `pn-${n}` }));
  const { confirm } = setup(); fill(); save();
  await screen.findByText("Controllo delle registrazioni non riuscito. Riprova prima di salvare.");
  expect(confirm).not.toHaveBeenCalled();
});

it("due click durante la SELECT e dopo la consegna al parent producono un solo salvataggio", async () => {
  let release!: () => void;
  state.delay = new Promise<void>(resolve => { release = resolve; });
  const { confirm } = setup(); fill();
  const button = screen.getByRole("button", { name: "Registra" });
  act(() => { fireEvent.click(button); fireEvent.click(button); });
  await waitFor(() => expect(state.lookups).toBe(1));
  await act(async () => { release(); });
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole("button", { name: "Salvataggio..." }));
  expect(confirm).toHaveBeenCalledTimes(1);
});

it("chiudere e riaprire durante una SELECT non salva la vecchia richiesta né blocca la nuova", async () => {
  let release!: () => void;
  state.delay = new Promise<void>(resolve => { release = resolve; });
  const view = setup(); fill(); save();
  await waitFor(() => expect(state.lookups).toBe(1));
  view.again({ open: false }); view.again({ open: true }); fill();
  state.delay = null; save();
  await waitFor(() => expect(view.confirm).toHaveBeenCalledTimes(1));
  await act(async () => { release(); });
  expect(view.confirm).toHaveBeenCalledTimes(1);
});

it("cambiare il modulo durante upload scarta la consegna vecchia e sblocca il modulo", async () => {
  let release!: (v: { error: null }) => void;
  state.upload.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const { confirm } = setup(); fill();
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["sintetico"], "prova.pdf")] } });
  save(); await waitFor(() => expect(state.upload).toHaveBeenCalledTimes(1));
  fireEvent.change(screen.getByLabelText("Descrizione"), { target: { value: "Descrizione nuova" } });
  await act(async () => { release({ error: null }); });
  expect(confirm).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByRole("button", { name: "Registra" }).hasAttribute("disabled")).toBe(false));
  save(); await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ description: "Descrizione nuova" }));
});

it("un file diverso con gli stessi metadata invalida la decisione precedente", async () => {
  state.rows = [candidate()]; const { confirm } = setup(); fill();
  const file = () => new File(["sintetico"], "prova.pdf", { lastModified: 1 });
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file()] } });
  save(); fireEvent.click(await screen.findByRole("button", { name: "È un’operazione diversa" }));
  fireEvent.click(screen.getByText("Riferimento, allegato e note"));
  fireEvent.click(screen.getByRole("button", { name: "Togli il file scelto" }));
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file()] } });
  save(); await screen.findByRole("button", { name: "È un’operazione diversa" });
  expect(confirm).not.toHaveBeenCalled(); expect(state.upload).not.toHaveBeenCalled();
});

it("in modifica mantiene il flusso esistente senza controllo duplicati", async () => {
  const entry = { ...candidate(false), category: "altro", account_label: "banca" } as unknown as PrimaNotaEntry;
  const { confirm } = setup({ entry });
  fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  expect(state.lookups).toBe(0);
});

it("cambiare quote durante upload annulla lo snapshot precedente senza alterare le quote nuove", async () => {
  let release!: (v: { error: null }) => void;
  state.upload.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const { confirm } = setup(); fill(); fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi quota" }));
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["sintetico"], "prova.pdf")] } });
  save(); await waitFor(() => expect(state.upload).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole("button", { name: "Cambia quota" }));
  await act(async () => { release({ error: null }); });
  expect(state.split).not.toHaveBeenCalled(); expect(confirm).not.toHaveBeenCalled();
  save(); await waitFor(() => expect(state.split).toHaveBeenCalledTimes(1));
  expect(state.split).toHaveBeenCalledWith(expect.objectContaining({ quote: [expect.objectContaining({ descrizione: "Quota aggiornata" })] }), expect.anything());
  expect(state.lookups).toBe(0);
});
