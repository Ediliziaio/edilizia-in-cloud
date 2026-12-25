import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import NewEntryDialog from "@/components/prima-nota/NewEntryDialog";
import type { PrimaNotaEntry } from "@/hooks/usePrimaNota";
import { inviaRegistrazioneManuale, ErroreRegistrazioneManuale, type EsitoRegistrazioneManuale } from "@/lib/primaNota/possibiliDuplicati";
import type { Quota } from "@/lib/primaNota/quoteMovimento";

const state = vi.hoisted(() => ({
  company: "demo", user: "utente", rows: [] as Record<string, unknown>[], reversed: [] as string[],
  error: false, reversalError: false, delay: null as null | Promise<void>, lookups: 0,
  filters: [] as [string, unknown][], upload: vi.fn(), split: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: state.company }, user: { id: state.user } }) }));
vi.mock("@/hooks/useContiPrimaNota", () => ({ useContiPrimaNota: () => ({ data: [] as unknown[], isPending: false, isError: false }) }));
vi.mock("@/hooks/useRegistraDivisa", () => ({ useRegistraDivisa: () => ({ isPending: false, mutate: state.split }) }));
vi.mock("@/components/prima-nota/QuoteMovimento", () => ({ QuoteMovimento: ({ quote, onQuote }: { quote: Quota[]; onQuote: (v: Quota[]) => void }) =>
  <button onClick={() => onQuote([{ chiave: "q1", tipo: "libera", categoria: "altro", orderId: null,
    descrizione: quote.length ? "Quota aggiornata" : "Quota originale", importo: "40" }])}>
    {quote.length ? "Cambia quota" : "Aggiungi quota"}
  </button>,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: async (name: string, args: Record<string, unknown>) => {
    if (name !== "prima_nota_registra_manuale") return { data: [] as unknown[], error: null as null };
    state.lookups++; state.filters.push(["rpc", name], ...Object.entries(args));
    if (state.delay) await state.delay;
    if (state.error || state.reversalError) return { data: null as null, error: { code: "P0001", message: "Verifica non disponibile" } };
    const d = args.p_dati as Record<string, unknown>;
    const rows = state.rows.filter(r => r.company_id === args.p_company && r.amount === d.amount && r.entry_date === d.entry_date &&
      r.direction === d.direction && r.reversal_of === null && !state.reversed.includes(String(r.id)) &&
      (d.bank_account_id ? r.bank_account_id === d.bank_account_id : r.account_label === d.account_label));
    return { data: { esito: "anteprima", candidati: rows, impronta: JSON.stringify(rows), replayed: false }, error: null as null };
  },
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
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.restoreAllMocks(); vi.unstubAllGlobals(); sessionStorage.clear(); });
beforeEach(() => {
  sessionStorage.clear(); state.user = "utente"; state.company = "demo"; state.rows = []; state.reversed = []; state.error = false;
  state.reversalError = false;
  state.delay = null; state.lookups = 0; state.filters = [];
  state.upload.mockReset().mockResolvedValue({ error: null });
});

const candidate = (is_auto = true) => ({ id: "pn-originale", amount: 40, entry_date: "2026-12-01",
  company_id: "demo", direction: "uscita", account_label: "banca",
  description: "Pagamento esistente", is_auto, auto_source: is_auto ? "banca_senza_documento" : null,
  updated_at: "2026-12-01T10:00:00Z", versione_hash: "v1", reversal_of: null as string | null, bank_transaction_id: is_auto ? "tx-1" : null });
function setup(extra: Partial<React.ComponentProps<typeof NewEntryDialog>> = {}) {
  const confirm = vi.fn<(...args: unknown[]) => Promise<EsitoRegistrazioneManuale>>(async () => ({ esito: "creata", id: "nuova", invoice_id: null, replayed: false }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props = { open: true, onOpenChange: vi.fn(), onConfirm: confirm, isPending: false, ...extra };
  const view = render(<QueryClientProvider client={client}><NewEntryDialog {...props} /></QueryClientProvider>);
  return { ...view, confirm, props, again: (patch: Partial<typeof props>) => view.rerender(
    <QueryClientProvider client={client}><NewEntryDialog {...props} {...patch} /></QueryClientProvider>) };
}
function fill() {
  fireEvent.change(screen.getByLabelText("Descrizione"), { target: { value: "Pagamento di prova" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Importo" }), { target: { value: "40" } });
  fireEvent.change(screen.getByLabelText("Data"), { target: { value: "2026-12-01" } });
}
async function save() {
  await waitFor(() => expect(screen.getByRole("button", { name: "Registra" }).hasAttribute("disabled")).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Registra" }));
}

it.each([true, false])("avvisa prima di ricreare una registrazione esistente automatica=%s", async automatic => {
  state.rows = [candidate(automatic)]; const { confirm } = setup(); fill(); await save();
  expect(await screen.findByText("Possibile registrazione già presente")).toBeTruthy();
  expect(confirm).not.toHaveBeenCalled();
  expect(screen.getByText("Pagamento esistente")).toBeTruthy();
  expect(screen.getByText("Pagamento esistente").closest("li")?.textContent).toContain(automatic ? "Automatica" : "Manuale");
});

it("consente un secondo pagamento legittimo solo dopo scelta esplicita e nuovo controllo", async () => {
  state.rows = [candidate()]; const { confirm } = setup(); fill(); await save();
  fireEvent.click(await screen.findByRole("button", { name: "È un’operazione diversa" }));
  expect(confirm).not.toHaveBeenCalled(); await save();
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  expect(state.lookups).toBe(2);
});

it("un errore di lettura non carica allegati e non salva, poi permette retry", async () => {
  state.error = true; const { confirm } = setup(); fill();
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["sintetico"], "prova.pdf")] } });
  await save();
  expect(await screen.findByText("Controllo delle registrazioni non riuscito. Riprova prima di salvare.")).toBeTruthy();
  expect(state.upload).not.toHaveBeenCalled(); expect(confirm).not.toHaveBeenCalled();
  state.error = false; await save(); await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
});

it("invalida la scelta anche cambiando descrizione e tornando al valore precedente", async () => {
  state.rows = [candidate()]; const { confirm } = setup(); fill(); await save();
  fireEvent.click(await screen.findByRole("button", { name: "È un’operazione diversa" }));
  fireEvent.change(screen.getByLabelText("Descrizione"), { target: { value: "Altro" } });
  fireEvent.change(screen.getByLabelText("Descrizione"), { target: { value: "Pagamento di prova" } });
  await save(); await screen.findByRole("button", { name: "È un’operazione diversa" });
  expect(confirm).not.toHaveBeenCalled();
});

it("cambiando azienda non riusa consenso né candidati precedenti", async () => {
  state.rows = [candidate()]; const view = setup(); fill(); await save();
  fireEvent.click(await screen.findByRole("button", { name: "È un’operazione diversa" }));
  state.company = "seconda";
  state.rows = [{ ...candidate(false), id: "seconda-pn", company_id: "seconda", description: "Riga della seconda azienda" }];
  view.again({}); fill();
  expect(screen.queryByText("Pagamento esistente")).toBeNull();
  await save(); await screen.findByText("Riga della seconda azienda");
  expect(view.confirm).not.toHaveBeenCalled();
  expect(state.filters).toContainEqual(["p_company", "seconda"]);
});

it.each(["nuovo", "modificato"])("richiede nuova decisione se il candidato è %s dopo il consenso", async tipo => {
  state.rows = [candidate()]; const { confirm } = setup(); fill(); await save();
  fireEvent.click(await screen.findByRole("button", { name: "È un’operazione diversa" }));
  if (tipo === "nuovo") state.rows.push({ ...candidate(false), id: "nuovo", description: "Altra riga" });
  else state.rows = [{ ...candidate(false), description: "Descrizione aggiornata" }];
  await save(); await screen.findByRole("button", { name: "È un’operazione diversa" });
  expect(confirm).not.toHaveBeenCalled();
  expect(screen.getByText(tipo === "nuovo" ? "Altra riga" : "Descrizione aggiornata")).toBeTruthy();
});

it("un errore nel controllo storni impedisce upload e salvataggio", async () => {
  state.rows = [candidate()]; state.reversalError = true;
  const { confirm } = setup(); fill(); await save();
  await screen.findByText("Controllo delle registrazioni non riuscito. Riprova prima di salvare.");
  expect(confirm).not.toHaveBeenCalled(); expect(state.upload).not.toHaveBeenCalled();
});

it("esclude storni e origini stornate cercando i reversal_of anche fuori data e verso", async () => {
  state.rows = [candidate(), { ...candidate(false), id: "storno", reversal_of: "pn-originale" }];
  state.reversed = ["pn-originale"];
  const { confirm } = setup(); fill(); await save();
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  expect(screen.queryByText("Possibile registrazione già presente")).toBeNull();
  expect(state.filters).toContainEqual(["rpc", "prima_nota_registra_manuale"]);
});

it("richiede l’anteprima server con azienda, payload completo e nessuna conferma implicita", async () => {
  const dati = { amount: 40, entry_date: "2026-12-01", direction: "uscita" as const, category: "altro", description: "Test",
    bank_account_id: "banca-precisa", conto_liquidita_id: "conto", account_label: "Etichetta condivisa" };
  await inviaRegistrazioneManuale({ companyId: "demo", id: "15f67634-6ebd-4c05-adfa-e124ef6feef9", dati, impronta: null, conferma: false }, true);
  expect(state.filters).toEqual(expect.arrayContaining([
    ["rpc", "prima_nota_registra_manuale"], ["p_company", "demo"], ["p_dati", dati],
    ["p_anteprima", true], ["p_conferma", false], ["p_impronta", null],
  ]));
});

it("troppi candidati non diventano una verifica parziale ignorabile", async () => {
  state.rows = Array.from({ length: 51 }, (_, n) => ({ ...candidate(), id: `pn-${n}` }));
  const { confirm } = setup(); fill(); await save();
  await screen.findByText("Controllo delle registrazioni non riuscito. Riprova prima di salvare.");
  expect(confirm).not.toHaveBeenCalled();
});

it("due click durante la SELECT e dopo la consegna al parent producono un solo salvataggio", async () => {
  let release!: () => void;
  state.delay = new Promise<void>(resolve => { release = resolve; });
  const { confirm } = setup(); fill();
  await waitFor(() => expect(screen.getByRole("button", { name: "Registra" }).hasAttribute("disabled")).toBe(false));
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
  const view = setup(); fill(); await save();
  await waitFor(() => expect(state.lookups).toBe(1));
  view.again({ open: false }); view.again({ open: true }); fill();
  state.delay = null; await save();
  await waitFor(() => expect(view.confirm).toHaveBeenCalledTimes(1));
  await act(async () => { release(); });
  expect(view.confirm).toHaveBeenCalledTimes(1);
});

it("cambiare il modulo durante upload scarta la consegna vecchia e sblocca il modulo", async () => {
  let release!: (v: { error: null }) => void;
  state.upload.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const { confirm } = setup(); fill();
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["sintetico"], "prova.pdf")] } });
  await save(); await waitFor(() => expect(state.upload).toHaveBeenCalledTimes(1));
  fireEvent.change(screen.getByLabelText("Descrizione"), { target: { value: "Descrizione nuova" } });
  await act(async () => { release({ error: null }); });
  expect(confirm).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByRole("button", { name: "Registra" }).hasAttribute("disabled")).toBe(false));
  await save(); await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ description: "Descrizione nuova" }), expect.objectContaining({ companyId: "demo" }));
});

it("un file diverso con gli stessi metadata invalida la decisione precedente", async () => {
  state.rows = [candidate()]; const { confirm } = setup(); fill();
  const file = () => new File(["sintetico"], "prova.pdf", { lastModified: 1 });
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file()] } });
  await save(); fireEvent.click(await screen.findByRole("button", { name: "È un’operazione diversa" }));
  fireEvent.click(screen.getByText("Riferimento, allegato e note"));
  fireEvent.click(screen.getByRole("button", { name: "Togli il file scelto" }));
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file()] } });
  await save(); await screen.findByRole("button", { name: "È un’operazione diversa" });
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
  await save(); await waitFor(() => expect(state.upload).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole("button", { name: "Cambia quota" }));
  await act(async () => { release({ error: null }); });
  expect(state.split).not.toHaveBeenCalled(); expect(confirm).not.toHaveBeenCalled();
  await save(); await waitFor(() => expect(state.split).toHaveBeenCalledTimes(1));
  expect(state.split).toHaveBeenCalledWith(expect.objectContaining({ quote: [expect.objectContaining({ descrizione: "Quota aggiornata" })] }), expect.anything());
  expect(state.lookups).toBe(0);
});


it("dopo timeout riprova la stessa UUID con lo stesso allegato senza nuovi upload", async () => {
  const view = setup(); view.confirm.mockRejectedValueOnce(new Error("Risposta persa")); fill();
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["sintetico"], "prova.pdf")] } });
  await save(); const retry = await screen.findByRole("button", { name: "Riprova la stessa richiesta" });
  await waitFor(() => expect(retry.hasAttribute("disabled")).toBe(false));
  expect(screen.getByLabelText("Descrizione").closest("fieldset")?.disabled).toBe(true);
  expect(view.confirm).toHaveBeenCalledTimes(1); expect(state.upload).toHaveBeenCalledTimes(1);
  const request = view.confirm.mock.calls[0][1];
  fireEvent.click(retry); await waitFor(() => expect(view.confirm).toHaveBeenCalledTimes(2));
  expect(view.confirm.mock.calls[1][1]).toEqual(request);
  expect(state.upload).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(Object.keys(sessionStorage).filter(k => k.startsWith("prima-nota:manuale:")).length).toBe(0));
});

it("recupera dopo remount la richiesta finale immutabile senza rispedirla automaticamente", async () => {
  const first = setup(); first.confirm.mockRejectedValueOnce(new Error("Timeout")); fill(); await save();
  await screen.findByText("La risposta non conferma l’esito. Riprova la stessa richiesta: non verrà creato un secondo pagamento.");
  const request = first.confirm.mock.calls[0][1]; first.unmount();
  const second = setup(); const retry = await screen.findByRole("button", { name: "Riprova la stessa richiesta" });
  expect(second.confirm).not.toHaveBeenCalled(); fireEvent.click(retry);
  await waitFor(() => expect(second.confirm).toHaveBeenCalledTimes(1));
  expect(second.confirm.mock.calls[0][1]).toEqual(request);
});

it("un rifiuto 42501 sul replay non cancella la precedente richiesta incerta", async () => {
  const view = setup(); view.confirm.mockRejectedValueOnce(new Error("Timeout"))
    .mockRejectedValueOnce(new ErroreRegistrazioneManuale("Permessi revocati", true, "42501"));
  fill(); await save(); const retry = await screen.findByRole("button", { name: "Riprova la stessa richiesta" });
  await waitFor(() => expect(retry.hasAttribute("disabled")).toBe(false)); fireEvent.click(retry);
  await waitFor(() => expect(view.confirm).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(retry.hasAttribute("disabled")).toBe(false));
  expect(Object.keys(sessionStorage).filter(k => k.startsWith("prima-nota:manuale:")).length).toBe(1);
  expect(screen.getByLabelText("Descrizione").closest("fieldset")?.disabled).toBe(true);
  expect(view.confirm.mock.calls[1][1]).toEqual(view.confirm.mock.calls[0][1]);
});

it("un errore SQL definitivo al primo invio rimuove il deposito e consente correzione", async () => {
  const view = setup(); view.confirm.mockRejectedValueOnce(new ErroreRegistrazioneManuale("Dati non validi", true, "22023"));
  fill(); await save(); await waitFor(() => expect(view.confirm).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(Object.keys(sessionStorage).filter(k => k.startsWith("prima-nota:manuale:")).length).toBe(0));
  expect(screen.getByLabelText("Descrizione").closest("fieldset")?.disabled).toBe(false);
});

it("la risposta server da_verificare non chiude il modulo e richiede nuovo consenso con stessa UUID", async () => {
  const view = setup(); view.confirm.mockResolvedValueOnce({ esito: "da_verificare", candidati: [candidate()], impronta: "nuova-impronta", replayed: false });
  fill(); await save();
  await screen.findByText(/Pagamento esistente/); expect(view.props.onOpenChange).not.toHaveBeenCalledWith(false);
  const retry = screen.getByRole("button", { name: "Riprova la stessa richiesta" }); expect(retry.hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "È un’operazione diversa" })); fireEvent.click(retry);
  await waitFor(() => expect(view.confirm).toHaveBeenCalledTimes(2));
  expect(view.confirm.mock.calls[1][1]).toEqual(expect.objectContaining({
    id: (view.confirm.mock.calls[0][1] as { id: string }).id, impronta: "nuova-impronta", conferma: true,
    dati: (view.confirm.mock.calls[0][1] as { dati: unknown }).dati,
  }));
});

it("spazio di sessione bloccato impedisce la RPC finale prima di qualsiasi registrazione", async () => {
  const view = setup(); fill();
  const storage = sessionStorage;
  vi.stubGlobal("sessionStorage", { getItem: storage.getItem.bind(storage), removeItem: storage.removeItem.bind(storage),
    setItem: () => { throw new DOMException("QuotaExceededError"); }, key: storage.key.bind(storage), length: storage.length });
  await save(); await screen.findByText("Non posso conservare la richiesta in questa scheda. Riabilita lo spazio di sessione prima di registrare.");
  expect(view.confirm).not.toHaveBeenCalled();
});

it("il deposito non passa ad altra azienda e viene eliminato cambiando attore", async () => {
  const view = setup(); view.confirm.mockRejectedValueOnce(new Error("Timeout")); fill(); await save();
  await screen.findByRole("button", { name: "Riprova la stessa richiesta" });
  state.company = "seconda"; view.again({});
  await waitFor(() => expect(screen.queryByRole("button", { name: "Riprova la stessa richiesta" })).toBeNull());
  expect(screen.getByLabelText("Descrizione")).toHaveValue("");
  expect(Object.keys(sessionStorage).filter(k => k.startsWith("prima-nota:manuale:")).length).toBe(1);
  state.user = "altro-utente"; view.again({});
  await waitFor(() => expect(Object.keys(sessionStorage).filter(k => k.startsWith("prima-nota:manuale:")).length).toBe(0));
});

it("il TTL scaduto non sblocca un nuovo pagamento alla cieca", async () => {
  const view = setup(); view.confirm.mockRejectedValueOnce(new Error("Timeout")); fill(); await save();
  await screen.findByRole("button", { name: "Riprova la stessa richiesta" });
  const key = Object.keys(sessionStorage).find(k => k.startsWith("prima-nota:manuale:"))!;
  const data = JSON.parse(sessionStorage.getItem(key)!); data.scadeIl = Date.now() - 1; sessionStorage.setItem(key, JSON.stringify(data));
  view.unmount(); const second = setup();
  await screen.findByText("La richiesta è in sospeso da oltre 24 ore: verifica lo stesso invio prima di proseguire.");
  expect(second.confirm).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Descrizione").closest("fieldset")?.disabled).toBe(true);
});
