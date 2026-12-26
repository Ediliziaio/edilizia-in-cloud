/**
 * La finestra della variante (22/12/2026): importi scritti come si scrivono, errori sul campo giusto, uscita sempre
 * possibile, «in meno» che non promette fasi, bozze nate per sbaglio che si tolgono.
 */
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { VariationLifecycleDialog } from "@/components/orders/VariationLifecycleDialog";
import { emptyVariationDraft } from "@/lib/orders/variationDraft";
import type { WorkflowVariation } from "@/hooks/useVariationWorkflow";

const mock = vi.hoisted(() => ({ request: vi.fn(), open: vi.fn(), chiudi: vi.fn(), costi: true as boolean | undefined, importi: true as boolean | undefined, sessione: null as { user: { id: string } } | null }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditOrders: true, canViewCosts: mock.costi, canViewOrderAmounts: mock.importi }) }));
vi.mock("@/hooks/useCondizioniDocumento", () => ({ useCondizioniDocumento: () => ({ disponibile: false, modello: null as null, clausole: [] as unknown[], testo: "", caricamento: false }) }));
vi.mock("@/hooks/useVariationTemplates", () => ({ useVariationTemplates: () => ({ data: [] as unknown[], isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/useVariationWorkflow", () => ({ useVariationWorkflow: () => ({ request: mock.request, open: mock.open, refresh: vi.fn() }) }));
vi.mock("@/components/orders/OfferteExtra", () => ({ OfferteExtra: (): null => null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: async () => ({ data: true, error: null as null }),
  auth: { getSession: async () => ({ data: { session: mock.sessione } }) },
  functions: { invoke: vi.fn() },
  from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ order: async () => ({ data: [] as unknown[], error: null as null }) }) }) }) }),
} }));

const contesto = { currentNet: 10000, vatRate: 10, customerName: "Cliente DEMO", companyName: "Impresa DEMO", orderCode: "DEMO" };
const mostra = (existing = false, inline = false) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <VariationLifecycleDialog id="v1" existing={existing} order="o1" company="c1" context={contesto} canEdit inline={inline} onClose={mock.chiudi} />
</QueryClientProvider>);
const scrivi = (campo: string | RegExp, valore: string) => fireEvent.change(screen.getByLabelText(campo), { target: { value: valore } });
const compila = (importo = "1.250,00") => { scrivi("Titolo *", "Massetto"); scrivi("Descrizione dei lavori *", "In cucina"); scrivi(/IVA esclusa/, importo); };
const quanto = () => screen.getByLabelText("Quanto cambia").textContent!.replace(/\u00a0/g, " ");
const esistente = (status: string, altro: object = {}) => ({ id: "v1", status, numero_odv: 4, titolo: "Massetto", impatto_economico: -900, ...altro }) as unknown as WorkflowVariation;

beforeEach(() => {
  vi.clearAllMocks(); mock.costi = true; mock.importi = true; mock.sessione = null;
  mock.request.mockImplementation(async (id: string, action: string, payload?: { content?: unknown }) => ({
    success: true, variation: { id, status: "bozza", numero_odv: 4, titolo: "Massetto", impatto_economico: 1250 },
    workspace: { revision: 1, content: payload?.content ?? {} }, document: action === "document" ? { id: "d", source_revision: 1, attachments: [] } : null, eliminabile: true,
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Gli importi", () => {
  it("«1.250,00» si accetta, i conti si vedono mentre si scrive e si salva nella forma del server", async () => {
    mostra(); compila();
    // «1.250» o «1250»: il puntino delle migliaia a quattro cifre dipende dalla versione di Node.
    expect(quanto()).toMatch(/Questo lavoro extra 1\.?250,00 €/);
    expect(quanto()).toMatch(/Contratto se accetta 11\.250,00/);
    fireEvent.click(screen.getByRole("button", { name: "Salva bozza e chiudi" }));
    await waitFor(() => expect(mock.request).toHaveBeenCalled());
    expect(mock.request.mock.calls[0][1]).toBe("save");
    expect(mock.request.mock.calls[0][2].content.amount).toBe("1250,00");
  });
  it("il margine compare appena c'è il costo; chi non vede i costi non trova né il campo né il margine", () => {
    mostra(); compila("1.000"); expect(quanto()).not.toContain("Margine");
    scrivi(/Costo previsto/, "600"); expect(quanto()).toMatch(/Margine 400,00 € · 40%/);
    cleanup(); mock.costi = false; mostra(); compila("1.000");
    expect(screen.queryByLabelText(/Costo previsto/)).not.toBeInTheDocument();
    expect(quanto()).not.toContain("Margine");
  });
});

describe("Chi non ha «Venduto e importi»", () => {
  const AVVISO = "Il prezzo, il PDF e l'invio al cliente li fa chi vede gli importi di vendita.";
  /** I comandi che portano un prezzo, stato per stato: chi vede gli importi li trova tutti, chi non li vede nessuno. */
  const COMANDI = {
    nuova: ["Avanti: guarda il PDF", "Accettala tu, senza documento"],
    bozza: ["Avanti: guarda il PDF", "Accettala tu, senza documento"],
    in_attesa: ["Mandalo al cliente da firmare", "Rivedi il PDF", "Accettala tu, senza documento"],
    approvato: ["Apri il PDF del lavoro extra"],
    annullato: ["Apri il PDF del lavoro extra"],
  };
  const apri = async (stato: string) => {
    // Collegato, e col permesso di approvare.
    mock.sessione = { user: { id: "u1" } };
    if (stato !== "nuova") mock.request.mockImplementation(async () => ({ success: true, variation: esistente(stato), eliminabile: false,
      workspace: { revision: 1, content: { ...emptyVariationDraft(), title: "Massetto", description: "In cucina", pricing: "voci", lines: [{ id: "a", description: "Posa", quantity: "10", unit: "m²", price: "45" }] } },
      document: { id: "d", source_revision: 1, attachments: [] as never[] } }));
    mostra(stato !== "nuova");
    // Il permesso arriva dopo: fino ad allora «Accettala tu» non c'è per nessuno.
    await act(async () => { await new Promise(fatto => setTimeout(fatto, 40)); });
  };
  it.each(Object.entries(COMANDI))("%s: niente cifre e nessun comando che porta un prezzo", async (stato, comandi) => {
    await apri(stato);
    for (const nome of comandi) expect(screen.getByRole("button", { name: nome })).toBeInTheDocument();
    cleanup(); mock.importi = false;
    await apri(stato);
    for (const nome of new Set(Object.values(COMANDI).flat())) expect(screen.queryByRole("button", { name: nome })).not.toBeInTheDocument();
    // Neanche se il prezzo gli arrivasse: qui la risposta finta ce l'ha.
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/\d\s?€|\d,\d\d/);
  });
  it("scrive cosa si fa e salva la bozza", async () => {
    mock.importi = false; mock.costi = false;
    mostra(); scrivi("Titolo *", "Massetto"); scrivi("Descrizione dei lavori *", "In cucina");
    expect(screen.queryByLabelText(/IVA esclusa/)).not.toBeInTheDocument();
    expect(screen.getAllByText(AVVISO).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Salva bozza e chiudi" }));
    await waitFor(() => expect(mock.request).toHaveBeenCalled());
    expect(mock.request.mock.calls.map(c => c[1])).toEqual(["save"]);
    expect(mock.request.mock.calls[0][2].content).toMatchObject({ title: "Massetto", amount: "" });
  });
  it("nelle voci trova quantità e unità, non il prezzo", async () => {
    mock.importi = false; await apri("bozza");
    expect(screen.getByLabelText("Quantità")).toHaveValue("10");
    for (const campo of ["Prezzo unitario €", "Importo voce 1", "Totale delle voci"]) expect(screen.queryByLabelText(campo)).not.toBeInTheDocument();
  });
});

describe("Gli errori", () => {
  it("«Avanti» dice cosa manca, mette il cursore lì e non salva niente", async () => {
    mostra(); compila("boh");
    fireEvent.click(screen.getByRole("button", { name: "Avanti: guarda il PDF" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Scrivi l'importo, per esempio 1.250,00.");
    const importo = screen.getByLabelText(/IVA esclusa/);
    expect(importo).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(importo).toHaveFocus());
    expect(mock.request).not.toHaveBeenCalled();
    scrivi(/IVA esclusa/, "500");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(importo).not.toHaveAttribute("aria-invalid");
  });
  it("un errore nascosto in «Altri dettagli» apre il riquadro", async () => {
    mostra(); compila(); scrivi("Giorni aggiuntivi", "1.5");
    fireEvent.click(screen.getByRole("button", { name: "Avanti: guarda il PDF" }));
    const giorni = screen.getByLabelText("Giorni aggiuntivi");
    await waitFor(() => expect(giorni).toHaveFocus());
    expect(giorni.closest("details")).toHaveAttribute("open");
  });
  it("l'avviso sta fuori dalla parte che scorre", () => {
    mostra(); fireEvent.click(screen.getByRole("button", { name: "Avanti: guarda il PDF" }));
    expect(screen.getByRole("alert").closest(".overflow-y-auto")).toBeNull();
  });
});

describe("Uscire", () => {
  it("senza aver scritto niente Esc chiude e basta", () => {
    mostra(); fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(mock.chiudi).toHaveBeenCalledTimes(1); expect(mock.request).not.toHaveBeenCalled();
  });
  it("con qualcosa di scritto chiede: si può continuare o uscire senza salvare", async () => {
    mostra(); compila(); fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    let domanda = await screen.findByRole("alertdialog");
    expect(mock.chiudi).not.toHaveBeenCalled(); expect(mock.request).not.toHaveBeenCalled();
    fireEvent.click(within(domanda).getByRole("button", { name: "Continua a scrivere" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(screen.getByLabelText("Titolo *")).toHaveValue("Massetto");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    domanda = await screen.findByRole("alertdialog");
    fireEvent.click(within(domanda).getByRole("button", { name: "Esci senza salvare" }));
    expect(mock.chiudi).toHaveBeenCalledTimes(1); expect(mock.request).not.toHaveBeenCalled();
  });
  it("«Salva la bozza» salva e chiude", async () => {
    mostra(); compila(); fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Salva la bozza" }));
    await waitFor(() => expect(mock.chiudi).toHaveBeenCalledTimes(1));
    expect(mock.request.mock.calls.map(c => c[1])).toEqual(["save"]);
  });
  it("se il salvataggio non riesce il testo resta e si può uscire lo stesso", async () => {
    mock.request.mockRejectedValue(new Error("Non sono riuscito a salvare."));
    mostra(); compila(); fireEvent.click(screen.getByRole("button", { name: "Salva bozza e chiudi" }));
    const avviso = await screen.findByRole("alert");
    expect(avviso).toHaveTextContent("Non sono riuscito a salvare."); expect(mock.chiudi).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Titolo *")).toHaveValue("Massetto");
    fireEvent.click(within(avviso).getByRole("button", { name: "Esci senza salvare" }));
    expect(mock.chiudi).toHaveBeenCalledTimes(1);
  });
});

describe("Dentro la pagina (varianti della generale)", () => {
  it("la X chiede, come nel popup", async () => {
    mostra(false, true); compila(); fireEvent.click(screen.getByRole("button", { name: "Chiudi" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Esci senza salvare" }));
    expect(mock.chiudi).toHaveBeenCalledTimes(1); expect(mock.request).not.toHaveBeenCalled();
  });
});

describe("Una variante in meno", () => {
  it("non promette nessuna fase, anche se il tipo è «Modifica»", async () => {
    mock.request.mockImplementation(async () => ({ success: true, variation: esistente("bozza"), workspace: { revision: 1, content: { ...emptyVariationDraft(), kind: "modifica", title: "Massetto", description: "In meno", amount: "-900" } }, document: null as null, eliminabile: true }));
    mostra(true);
    expect(await screen.findByText("Il contratto scende dell'importo e nelle Lavorazioni non nasce nessuna fase.")).toBeInTheDocument();
    expect(screen.queryByText(/Si chiamerà/)).not.toBeInTheDocument();
    expect(quanto()).toMatch(/Contratto se accetta 9\.?100,00/);
  });
});

describe("Togliere una variante", () => {
  const carica = (status: string, eliminabile: boolean) => mock.request.mockImplementation(async () => ({ success: true, variation: esistente(status), workspace: { revision: 1, content: { ...emptyVariationDraft(), title: "Massetto", description: "x", amount: "900" } }, document: null as null, eliminabile }));
  it("una bozza mai diventata PDF si elimina, dopo la conferma", async () => {
    vi.stubGlobal("confirm", vi.fn(() => true)); carica("bozza", true); mostra(true);
    fireEvent.click(await screen.findByRole("button", { name: "Elimina bozza" }));
    await waitFor(() => expect(mock.chiudi).toHaveBeenCalled());
    expect(mock.request.mock.calls.map(c => c[1])).toEqual(["load", "delete_draft"]);
  });
  it("con un PDF già preparato si può solo annullare", async () => {
    carica("bozza", false); mostra(true);
    expect(await screen.findByRole("button", { name: "Annulla lavoro extra" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Elimina bozza" })).not.toBeInTheDocument();
  });
  it("quando si manda si vede cosa si manda; da approvata il contratto non si somma due volte", async () => {
    carica("in_attesa", false); mostra(true);
    await waitFor(() => expect(mock.request).toHaveBeenCalled());
    expect(await screen.findByText("Massetto")).toBeInTheDocument();
    expect(quanto()).toContain("Contratto se accetta");
    cleanup(); carica("approvato", false); mostra(true);
    await screen.findByText("Massetto");
    expect(quanto()).not.toContain("Contratto se accetta");
    expect(screen.queryByRole("button", { name: /Annulla variante|Elimina bozza/ })).not.toBeInTheDocument();
  });
});
