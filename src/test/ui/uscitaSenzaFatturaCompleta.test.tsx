/**
 * Nuova uscita senza fattura: tutto già alla creazione (12/11/2026).
 *
 * Prima la finestra prendeva solo importo, data, fornitore, una commessa e un mezzo: le note non
 * c'erano, i documenti si allegavano solo dopo, riaprendo l'uscita, e un costo diviso tra due
 * cantieri non si poteva registrare. Il mese di competenza restava «---------- ----».
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({
  piano: false,
  rispostaCompleta: false,
  gruppi: [] as string[][],
  inseriti: [] as Array<{ tabella: string; riga: Record<string, unknown> }>,
  caricati: [] as string[],
  erroreUpload: null as null | { message: string },
  uscite: [] as unknown[],
  aggiornati: [] as Array<Record<string, unknown>>,
  eliminati: [] as string[],
  protette: [] as string[],
}));

vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewCosts: false, solaLettura: false }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" } }) }));
vi.mock("@/lib/listino/loadCatalogPages", () => ({ loadCatalogPages: async (): Promise<unknown[]> => [] }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => {
  const risposta = (tabella: string) => {
    const dati: unknown[] = tabella === "orders"
      ? [{ id: "o1", order_code: "C-1", description: "Villa", workflow_kind: "generale" }, { id: "o2", order_code: "C-2", description: "Scuola" }]
      : [];
    const catena: Record<string, unknown> = {};
    for (const m of ["select", "eq", "is", "order", "in", "not"]) catena[m] = () => catena;
    if (tabella === "orders") catena.then = (ok: (v: unknown) => unknown) => ok({ data: dati, error: null });
    catena.single = async () => ({ data: { contabilita_generale_attiva: stato.piano }, error: null as unknown });
    if (tabella === "contabilita_conti") dati.push(
      {id:"b",codice:"40.02",descrizione:"Interessi passivi e oneri bancari"},
      {id:"s",codice:"30.02",descrizione:"Subappalti"},
    );
    catena.limit = async () => ({ data: dati, error: null as unknown });
    catena.range = async () => ({ data: tabella === "company_costs" ? stato.uscite : dati, error: null as unknown });
    catena.update = (riga: Record<string, unknown>) => {
      stato.aggiornati.push(riga);
      const fine: Record<string, unknown> = {};
      let risultati = [{ id: "u1" }];
      fine.eq = () => fine;
      fine.is = () => fine;
      fine.or = () => fine;
      fine.in = (_: string, ids: string[]) => {
        stato.gruppi.push(ids);
        if (stato.rispostaCompleta) risultati = ids.map(id => ({ id, updated_at: "2026-12-15T10:00:00Z" }));
        return fine;
      };
      fine.select = () => fine;
      fine.then = (r: (v: unknown) => void) => r({ data: risultati, error: null });
      fine.single = async () => ({ data: { id: "u1" }, error: null as unknown });
      return fine;
    };
    catena.delete = () => {
      const fine: Record<string, unknown> = {};
      let ids: string[] = [];
      fine.eq = () => fine;
      fine.in = (_c: string, v: string[]) => { ids = v; return fine; };
      // Come sul server: basta un'uscita già registrata per rifiutare tutto il comando.
      fine.select = async () => {
        if (ids.some((id) => stato.protette.includes(id))) return { data: null as unknown, error: { message: "Uscita già registrata. Verifica prima i movimenti e le scritture collegate." } };
        stato.eliminati.push(...ids);
        return { data: ids.map((id) => ({ id })), error: null as unknown };
      };
      return fine;
    };
    catena.insert = (riga: Record<string, unknown>) => {
      stato.inseriti.push({ tabella, riga });
      const fine = { select: () => fine, single: async () => ({ data: { id: "costo-1" }, error: null as unknown }), then: (r: (v: unknown) => void) => r({ error: null as unknown }) };
      return fine;
    };
    return catena;
  };
  return {
    supabase: {
      rpc: async (_fn: string, { p_ids }: { p_ids: string[] }) => ({
        data: p_ids.map((costo,i) => ({ costo, cantiere: "SG-USF-"+(i+1), saldo: {pagato:i?10:0,residuo:i?0:10,verifica:!i}, allegati: 0, letta: true, protocollo: "USF-2026-0000"+(i+1), netto: i ? 10 : 0,
          movimenti: i ? 1 : 0, contabile: true, mancanti: 0, anomalie: 0, scritture: i ? "2026/"+i : null })),
        error: null as unknown,
      }),
      from: (t: string) => risposta(t),
      storage: {
        from: () => ({
          upload: async (percorso: string) => { stato.caricati.push(percorso); return { error: stato.erroreUpload }; },
          remove: async () => ({ error: null as unknown }),
        }),
      },
    },
  };
});

import { UsciteSenzaFattura } from "@/components/fatturazione/UsciteSenzaFattura";
import { toast } from "sonner";

class RO { observe() {} unobserve() {} disconnect() {} }
(globalThis as unknown as { ResizeObserver: typeof RO }).ResizeObserver ??= RO;
Element.prototype.scrollIntoView ??= () => {};

beforeEach(() => { localStorage.clear(); stato.rispostaCompleta = false; stato.gruppi = []; stato.piano = false; stato.inseriti = []; stato.caricati = []; stato.erroreUpload = null; stato.uscite = []; stato.aggiornati = []; stato.eliminati = []; stato.protette = []; vi.clearAllMocks(); });
afterEach(cleanup);

function apri() {
  render(
    <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <UsciteSenzaFattura companyId="c1" puoModificare />
    </QueryClientProvider></MemoryRouter>,
  );
  fireEvent.click(screen.getByRole("button", { name: /Nuova uscita/ }));
  return screen.getByRole("dialog");
}

async function scegliCommessa(finestra: HTMLElement, n: number, nome: string) {
  fireEvent.click(within(finestra).getByRole("combobox", { name: `Commessa ${n}` }));
  fireEvent.click(await screen.findByRole("option", { name: new RegExp(nome) }));
  // La lista si chiude dopo la scelta: la prossima tendina si apre solo quando questa è sparita.
  await waitFor(() => expect(screen.queryAllByRole("option")).toHaveLength(0));
}

describe("Nuova uscita senza fattura", () => {
  it("il mese di competenza è già compilato con quello della data", () => {
    const finestra = apri();
    const data = (within(finestra).getByLabelText("Data") as HTMLInputElement).value;
    expect(within(finestra).getByLabelText("Mese di competenza")).toHaveValue(data.slice(0, 7));
  });

  it("si divide su due commesse, con note e documenti, e tutto parte con il salvataggio", async () => {
    const finestra = apri();
    fireEvent.change(within(finestra).getByLabelText("Cos'è"), { target: { value: "Tassa occupazione suolo" } });
    fireEvent.change(within(finestra).getByLabelText("Importo €"), { target: { value: "300" } });
    fireEvent.change(within(finestra).getByLabelText("Scadenza pagamento"), { target: { value: "2026-12-15" } });
    expect(within(finestra).getByLabelText("Pagata il")).toBeDisabled();
    fireEvent.click(within(finestra).getByRole("checkbox", { name: "Già pagata" }));
    fireEvent.change(within(finestra).getByLabelText("Pagata il"), { target: { value: "2026-12-10" } });
    await scegliCommessa(finestra, 1, "Villa");
    fireEvent.click(within(finestra).getByRole("button", { name: /Dividi su un'altra commessa/ }));
    await scegliCommessa(finestra, 2, "Scuola");
    expect(within(finestra).getByLabelText("Quota commessa 1 %")).toHaveValue("50");
    fireEvent.change(within(finestra).getByLabelText("Quota commessa 1 %"), { target: { value: "70" } });
    fireEvent.change(within(finestra).getByLabelText("Quota commessa 2 %"), { target: { value: "30" } });
    fireEvent.change(within(finestra).getByLabelText("Note"), { target: { value: "Pagata allo sportello" } });
    const pdf = new File(["x"], "ricevuta.pdf", { type: "application/pdf" });
    fireEvent.change(within(finestra).getByLabelText("Scegli i documenti"), { target: { files: [pdf] } });
    expect(within(finestra).getByText("ricevuta.pdf")).toBeInTheDocument();

    fireEvent.click(within(finestra).getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(stato.inseriti.some((i) => i.tabella === "fattura_allegati")).toBe(true));

    const costo = stato.inseriti.find((i) => i.tabella === "company_costs")!.riga;
    expect(costo).toMatchObject({
      due_date: "2026-12-15", paid_date: "2026-12-10",
      name: "Tassa occupazione suolo", amount: 300, senza_fattura: true, notes: "Pagata allo sportello",
      order_id: null, allocations: [{ order_id: "o1", pct: 70 }, { order_id: "o2", pct: 30 }],
    });
    expect(stato.caricati[0]).toMatch(/^c1\/company_cost\/costo-1\/.+-ricevuta\.pdf$/);
    expect(stato.inseriti.find((i) => i.tabella === "fattura_allegati")!.riga).toMatchObject({ company_cost_id: "costo-1", file_name: "ricevuta.pdf" });
    expect(toast.success).toHaveBeenCalledWith("Uscita registrata con il documento");
  });

  it("ripartisce l’imponibile in euro e verifica il totale prima del salvataggio", async () => {
    const finestra = apri();
    const q = within(finestra);
    fireEvent.change(q.getByLabelText("Cos'è"), { target: { value: "Permesso" } });
    fireEvent.change(q.getByLabelText("Importo €"), { target: { value: "100,01" } });
    await scegliCommessa(finestra, 1, "Villa");
    fireEvent.click(q.getByRole("button", { name: /Dividi su/ }));
    await scegliCommessa(finestra, 2, "Scuola");
    fireEvent.click(q.getByRole("button", { name: "Importo €" }));
    expect(q.getByRole("combobox", { name: "Commessa 1" })).toHaveTextContent("Macrocommessa");
    fireEvent.click(q.getByRole("combobox", { name: "Conto di costo" }));
    fireEvent.click(await screen.findByRole("option", { name: "tasse_imposte" }));
    const prima = q.getByLabelText("Quota commessa 1 €");
    const seconda = q.getByLabelText("Quota commessa 2 €");
    expect(prima).toHaveValue("50,01");
    expect(seconda).toHaveValue("50,00");
    fireEvent.change(prima, { target: { value: "75,25" } });
    expect(q.getByRole("button", { name: "Salva" })).toBeDisabled();
    fireEvent.change(seconda, { target: { value: "24,76" } });
    fireEvent.click(q.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(stato.inseriti.length).toBeGreaterThan(0));
    expect(stato.inseriti[0].riga.category).toBe("tasse_imposte");
    const quote = stato.inseriti[0].riga.allocations as Array<{ pct: number }>;
    expect(quote.map(r => Math.round(r.pct * 10001 / 100))).toEqual([7525, 2476]);
  });

  it("se un documento non passa, l'uscita resta salvata e lo dice", async () => {
    stato.erroreUpload = { message: "Rete assente." };
    const finestra = apri();
    fireEvent.change(within(finestra).getByLabelText("Cos'è"), { target: { value: "Bollo" } });
    fireEvent.change(within(finestra).getByLabelText("Importo €"), { target: { value: "16" } });
    fireEvent.change(within(finestra).getByLabelText("Scegli i documenti"), { target: { files: [new File(["x"], "f24.pdf", { type: "application/pdf" })] } });
    await waitFor(() => expect(within(finestra).getByRole("button", { name: "Salva" })).toBeEnabled());
    fireEvent.click(within(finestra).getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(toast.warning).toHaveBeenCalled());
    expect(stato.inseriti.filter((i) => i.tabella === "company_costs")).toHaveLength(1);
    expect(stato.inseriti.find(i => i.tabella === "company_costs")!.riga).toMatchObject({ is_paid: false, paid_date: null });
    expect(vi.mocked(toast.warning).mock.calls[0][0]).toMatch(/Uscita registrata/);
  });

  it("percentuali oltre il 100% bloccano il salvataggio", async () => {
    const finestra = apri();
    fireEvent.change(within(finestra).getByLabelText("Cos'è"), { target: { value: "Bollo" } });
    fireEvent.change(within(finestra).getByLabelText("Importo €"), { target: { value: "16" } });
    await scegliCommessa(finestra, 1, "Villa");
    fireEvent.click(within(finestra).getByRole("button", { name: /Dividi su un'altra commessa/ }));
    await scegliCommessa(finestra, 2, "Scuola");
    fireEvent.change(within(finestra).getByLabelText("Quota commessa 1 %"), { target: { value: "80" } });
    expect(within(finestra).getByText(/superano il 100%/)).toBeInTheDocument();
    expect(within(finestra).getByRole("button", { name: "Salva" })).toBeDisabled();
  });

  it("il clic sulla riga mostra conto, quote delle commesse e parte generale", async () => {
    stato.uscite = [{ id: "u1", name: "Permesso lavori", category: "tasse_imposte", amount: 100.01, due_date: "2026-11-20",
      is_paid: false, allocations: [{ order_id: "o1", pct: 50 }, { order_id: "o2", pct: 25 }] }];
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><UsciteSenzaFattura companyId="c1" puoModificare={false} /></QueryClientProvider></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Uscite senza fattura · 1/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Permesso lavori/ }));
    const popup = within(await screen.findByRole("dialog", { name: "Permesso lavori" }));
    expect(popup.getAllByText("tasse_imposte")[0]).toBeVisible();
    expect(await popup.findByRole("row", { name: /Macrocommessa · C-1 · Villa.*50%.*50,01/ })).toBeVisible();
    expect(popup.getByRole("row", { name: /Commessa · C-2 · Scuola.*25%.*25,00/ })).toBeVisible();
    expect(popup.getByRole("row", { name: /Costo generale.*25%.*25,00/ })).toBeVisible();
  });

  it("salva il conto del piano in creazione", async () => {
    stato.piano = true;
    const finestra = apri();
    fireEvent.change(within(finestra).getByLabelText("Cos'è"), { target: { value: "Opere" } });
    fireEvent.change(within(finestra).getByLabelText("Importo €"), { target: { value: "500" } });
    fireEvent.click(await within(finestra).findByRole("combobox", { name: "Conto di costo" }));
    fireEvent.click(await screen.findByRole("option", { name: /Subappalti/ }));
    fireEvent.click(within(finestra).getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(stato.inseriti.find(i => i.tabella === "company_costs")?.riga)
      .toMatchObject({ category: "Subappalti", conto_generale_id: "s" }));
  });

  it("un conto di costo che non c'è si scrive qui, come nella scheda della fattura", async () => {
    const finestra = apri();
    fireEvent.change(within(finestra).getByLabelText("Cos'è"), { target: { value: "Canone leasing gru" } });
    fireEvent.change(within(finestra).getByLabelText("Importo €"), { target: { value: "500" } });
    fireEvent.click(await within(finestra).findByRole("combobox", { name: "Conto di costo" }));
    fireEvent.click(await screen.findByRole("option", { name: "+ Nuovo conto di costo…" }));
    fireEvent.change(within(finestra).getByRole("textbox", { name: "Nome del conto di costo nuovo" }), { target: { value: "Leasing gru" } });
    fireEvent.click(within(finestra).getByRole("button", { name: "Aggiungi" }));
    await waitFor(() => expect(stato.inseriti.some((i) => i.tabella === "cost_categories")).toBe(true));
    const righeConto = stato.inseriti.find((i) => i.tabella === "cost_categories")!.riga as unknown as Array<{ company_id: string; name: string }>;
    expect(righeConto.every((r) => r.company_id === "c1")).toBe(true);
    expect(righeConto[righeConto.length - 1].name).toBe("Leasing gru");
    // Appena creato, si mette sull'uscita senza un secondo passaggio.
    expect(within(finestra).getByRole("combobox", { name: "Conto di costo" })).toHaveTextContent("Leasing gru");
    fireEvent.click(within(finestra).getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(stato.inseriti.some((i) => i.tabella === "company_costs")).toBe(true));
    expect(stato.inseriti.find((i) => i.tabella === "company_costs")!.riga).toMatchObject({ category: "Leasing gru" });
  });

  it("un'uscita registrata si riapre compilata, si corregge e si elimina", async () => {
    stato.uscite = [{ id: "u1", name: "Bollo furgone", amount: 16, vat_rate: 0, documento_data: "2026-11-10", due_date: "2026-11-10", paid_date: "2026-11-12",
      documento_riferimento: null, mese_competenza: "2026-11-01", is_paid: true, notes: "contanti", allocations: null,
      supplier_id: null, order_id: "o1", mezzo_id: null, suppliers: null, orders: { order_code: "C-1" }, mezzi: null }];
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <UsciteSenzaFattura companyId="c1" puoModificare />
      </QueryClientProvider></MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Uscite senza fattura · 1/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Bollo furgone/ }));
    fireEvent.click(screen.getByRole("button", { name: "Modifica" }));
    const finestra = screen.getByRole("dialog");
    expect(within(finestra).getByText("Modifica uscita senza fattura")).toBeInTheDocument();
    expect(within(finestra).getByLabelText("Cos'è")).toHaveValue("Bollo furgone");
    expect(within(finestra).getByLabelText("Note")).toHaveValue("contanti");
    fireEvent.change(within(finestra).getByLabelText("Importo €"), { target: { value: "32" } });
    fireEvent.click(within(finestra).getByRole("button", { name: "Salva modifiche" }));
    await waitFor(() => expect(stato.aggiornati).toHaveLength(1));
    expect(stato.aggiornati[0]).toMatchObject({ amount: 32, name: "Bollo furgone", order_id: "o1", notes: "contanti" });
    expect(stato.inseriti.filter((i) => i.tabella === "company_costs")).toHaveLength(0);
    expect(toast.success).toHaveBeenCalledWith("Uscita aggiornata");

    fireEvent.click(await screen.findByRole("button", { name: "Elimina" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Elimina" }));
    await waitFor(() => expect(stato.eliminati).toEqual(["u1"]));
  });
});

describe("Dettaglio di un'uscita senza fattura", () => {
  const ID = "e4369482-b849-4099-b156-fdd0a95778a6";
  const apriDettaglio = async (categoria = "altro") => {
    stato.uscite = [{ id: "u1", name: "Comm. richiesta incasso", category: categoria, amount: 1.5, vat_rate: 0, documento_data: "2026-12-10", due_date: "2026-12-10",
      is_paid: true, paid_date: "2026-12-10", notes: `[BANCA:${ID}]`, allocations: null, supplier_id: null, order_id: null, mezzo_id: null, suppliers: null, orders: null, mezzi: null }];
    render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><UsciteSenzaFattura companyId="c1" puoModificare /></QueryClientProvider></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Uscite senza fattura · 1/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Comm\. richiesta incasso/ }));
    return within(await screen.findByRole("dialog", { name: "Comm. richiesta incasso" }));
  };

  it("mostra l'origine banca e «da classificare», senza l'uuid nelle note", async () => {
    const popup = await apriDettaglio();
    expect(popup.getByText("Da banca")).toBeVisible();
    expect(popup.getByText("Da classificare")).toBeVisible();
    expect(popup.getByLabelText("Note")).toHaveValue("");
  });

  it("risolve la commissione storica senza scritture e salva il conto effettivo selezionato", async () => {
    stato.piano = true;
    const popup = await apriDettaglio("spese bancarie");
    const voce = "40.02 · Interessi passivi e oneri bancari";
    await waitFor(() => expect(popup.getAllByText(voce)).toHaveLength(2));
    expect(stato.aggiornati).toEqual([]);
    fireEvent.click(popup.getByRole("combobox", { name: "Conto di costo" }));
    const ricerca = await screen.findByPlaceholderText("Cerca codice o descrizione…");
    fireEvent.change(ricerca, { target: {value: "30.02"} });
    fireEvent.click(await screen.findByRole("option", {name:/Subappalti/}));
    await waitFor(() => expect(stato.aggiornati).toEqual([{category:"Subappalti", conto_generale_id:"s"}]));
  });

  it("senza contabilità attiva propone anche il piano e conserva il codice in categoria", async () => {
    const popup = await apriDettaglio();
    fireEvent.click(await popup.findByRole("combobox", { name: "Conto di costo" }));
    fireEvent.click(await screen.findByRole("option", { name: "30.02 · Subappalti" }));
    await waitFor(() => expect(stato.aggiornati).toEqual([{ category: "30.02 · Subappalti" }]));
  });
  it("il conto si cambia dal dettaglio, senza riaprire il modulo", async () => {
    const popup = await apriDettaglio();
    fireEvent.click(popup.getByRole("combobox", { name: "Conto di costo" }));
    fireEvent.click(await screen.findByRole("option", { name: "spese_bancarie" }));
    await waitFor(() => expect(stato.aggiornati).toEqual([{ category: "spese_bancarie" }]));
  });

  it("il conto già assegnato si vede in cima anche se non è tra i conti censiti", async () => {
    // Un valore storico/libero ("spese bancarie", con spazio) diverso da ogni conto in
    // cost_categories ("spese_bancarie", con underscore): il selettore deve comunque
    // mostrarlo, non «Seleziona…», come già fa «Cosa comprende» che stampa il valore grezzo.
    stato.uscite = [{ id: "u1", name: "Commissioni su bonifico", category: "spese bancarie", amount: 1.5, vat_rate: 0, documento_data: "2026-12-10", due_date: "2026-12-10",
      is_paid: true, paid_date: "2026-12-10", notes: null, allocations: null, supplier_id: null, order_id: null, mezzo_id: null, suppliers: null, orders: null, mezzi: null }];
    render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><UsciteSenzaFattura companyId="c1" puoModificare /></QueryClientProvider></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Uscite senza fattura · 1/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Commissioni su bonifico/ }));
    const popup = within(await screen.findByRole("dialog", { name: "Commissioni su bonifico" }));
    expect(popup.getByRole("combobox", { name: "Conto di costo" })).toHaveTextContent("spese bancarie");
  });

  it("la commessa si assegna dal dettaglio: tutto a una sola", async () => {
    const popup = await apriDettaglio();
    fireEvent.click(popup.getByRole("button", { name: "Ripartisci imponibile" }));
    fireEvent.click(popup.getByRole("combobox", { name: "Commessa 1" }));
    fireEvent.click(await screen.findByRole("option", { name: /C-2/ }));
    fireEvent.click(popup.getByRole("button", { name: "Salva ripartizione" }));
    await waitFor(() => expect(stato.aggiornati).toEqual([{ order_id: "o2", allocations: null }]));
  });

  it("dal dettaglio si allega un documento all'uscita già registrata", async () => {
    const popup = await apriDettaglio();
    const pdf = new File(["x"], "contabile.pdf", { type: "application/pdf" });
    fireEvent.change(popup.getByLabelText("File da allegare"), { target: { files: [pdf] } });
    await waitFor(() => expect(stato.inseriti.some((i) => i.tabella === "fattura_allegati")).toBe(true));
    expect(stato.caricati[0]).toMatch(/^c1\/company_cost\/u1\/.+-contabile\.pdf$/);
    expect(stato.inseriti.find((i) => i.tabella === "fattura_allegati")!.riga).toMatchObject({ company_cost_id: "u1", file_name: "contabile.pdf" });
  });

  it("correggendo le note il segno di banca resta", async () => {
    const popup = await apriDettaglio();
    fireEvent.change(popup.getByLabelText("Note"), { target: { value: "commissione" } });
    fireEvent.click(popup.getByRole("button", { name: "Salva note" }));
    await waitFor(() => expect(stato.aggiornati).toEqual([{ notes: `[BANCA:${ID}] commissione` }]));
  });
});

describe("Elenco delle uscite senza fattura: filtri e azioni in blocco", () => {
  const riga = (id: string, name: string, category: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ id, updated_at: "2026-12-14T10:00:00Z", name, category, amount: 10, vat_rate: 0, documento_data: "2026-12-10", due_date: "2026-12-10", is_paid: true, notes: null, allocations: null, supplier_id: null, order_id: null, mezzo_id: null, suppliers: null, orders: null, mezzi: null, ...extra });
  const apriElenco = async () => {
    stato.uscite = [riga("a", "Bollo furgone", "tasse_imposte"), riga("b", "Commissioni bonifico", "altro"), riga("c", "Imposta di bollo", "altro")];
    render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><UsciteSenzaFattura companyId="c1" puoModificare /></QueryClientProvider></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Uscite senza fattura · 3/ }));
    await screen.findByLabelText("Cerca nelle uscite");
    return screen;
  };

  it("cerca il protocollo e isola il pagamento senza prima nota", async () => {
    const popup = await apriElenco();
    fireEvent.click(await popup.findByRole("button", { name: "Da verificare (1)" }));
    // Protocollo, prima nota e stato si accendono dal menu delle colonne.
    fireEvent.click(popup.getByRole("button", { name: "Colonne" }));
    fireEvent.click(await popup.findByRole("button", { name: "Seleziona tutto" }));
    expect(popup.getByText("Manca movimento")).toBeVisible();
    expect(popup.getByText("SG-USF-1")).toBeVisible();
    expect(popup.getByText("Disattivata")).toBeVisible();
    expect(popup.queryByText("Commissioni bonifico")).toBeNull();
    fireEvent.click(popup.getByText("Azzera i filtri"));
    fireEvent.change(popup.getByLabelText("Cerca nelle uscite"), {target: {value:"usf-2026-00002"}});
    expect(popup.getByText("Commissioni bonifico")).toBeVisible();
    expect(popup.queryByText("Bollo furgone")).toBeNull();
  });

  it("la ricerca e «da classificare» restringono l'elenco e il totale", async () => {
    const popup = await apriElenco();
    expect(await popup.findByRole("status")).toHaveTextContent("3 di 3 uscite");
    fireEvent.change(popup.getByLabelText("Cerca nelle uscite"), { target: { value: "bollo" } });
    expect(popup.getByRole("status")).toHaveTextContent("2 di 3 uscite");
    fireEvent.click(popup.getByRole("button", { name: /Da classificare/ }));
    expect(popup.getByRole("status")).toHaveTextContent("1 di 3 uscite");
    expect(popup.queryByText("Bollo furgone")).toBeNull();
    fireEvent.click(popup.getByRole("button", { name: "Azzera i filtri" }));
    expect(popup.getByRole("status")).toHaveTextContent("3 di 3 uscite");
  });

  it("esclude dalla modifica in blocco le uscite nascoste dopo la selezione", async () => {
    const popup = await apriElenco();
    fireEvent.click(await popup.findByLabelText("Seleziona tutte le uscite filtrate"));
    fireEvent.change(popup.getByLabelText("Cerca nelle uscite"), { target: { value: "bonifico" } });
    expect(popup.getByText("Le uscite nascoste dai filtri sono escluse.")).toBeVisible();
    fireEvent.change(await popup.findByLabelText("Assegna conto di costo"), { target: { value: "spese_bancarie" } });
    await waitFor(() => expect(stato.gruppi).toEqual([["b"]]));
  });

  it("conferma tutte le uscite quando il server restituisce tutti gli identificativi", async () => {
    stato.rispostaCompleta = true;
    const popup = await apriElenco();
    fireEvent.click(await popup.findByLabelText("Seleziona tutte le uscite filtrate"));
    fireEvent.change(await popup.findByLabelText("Assegna conto di costo"), { target: { value: "spese_bancarie" } });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("3 uscite aggiornate"));
  });

  it("annulla l’assegnazione solo per le righe aggiornate e ripristina le categorie originali", async () => {
    stato.rispostaCompleta = true;
    const popup = await apriElenco();
    fireEvent.click(await popup.findByLabelText("Seleziona tutte le uscite filtrate"));
    fireEvent.change(await popup.findByLabelText("Assegna conto di costo"), { target: { value: "spese_bancarie" } });
    fireEvent.click(await popup.findByRole("button", { name: /Annulla ultima assegnazione/ }));
    await waitFor(() => expect(stato.aggiornati.slice(1)).toEqual([{ category: "tasse_imposte" }, { category: "altro" }, { category: "altro" }]));
  });

  it("se il server aggiorna una sola uscita su tre avvisa e ricarica", async () => {
    const popup = await apriElenco();
    fireEvent.click(await popup.findByRole("checkbox", { name: "Seleziona tutte le uscite filtrate" }));
    vi.mocked(toast.error).mockClear();
    expect(popup.getByText("3 selezionate")).toBeVisible();
    fireEvent.change(popup.getByLabelText("Assegna conto di costo"), { target: { value: "spese_bancarie" } });
    await waitFor(() => expect(stato.aggiornati).toEqual([{ category: "spese_bancarie" }]));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Aggiornamento incompleto", {
      description: expect.stringContaining("Uscite aggiornate 1 su 3"),
    }));
  });

  it("nel dettaglio si scorre da un'uscita all'altra senza chiudere", async () => {
    const popup = await apriElenco();
    fireEvent.click(await popup.findByRole("button", { name: /Bollo furgone/ }));
    const dettaglio = within(await screen.findByRole("dialog", { name: "Bollo furgone" }));
    expect(dettaglio.getByText("1/3")).toBeVisible();
    fireEvent.click(dettaglio.getByRole("button", { name: "Uscita successiva" }));
    expect(await screen.findByRole("dialog", { name: "Commissioni bonifico" })).toBeVisible();
  });

  it("propone il conto che le simili hanno già, nel dettaglio e in blocco", async () => {
    const popup = await apriElenco();
    stato.uscite = [riga("a", "Commissione SEPA · 1111", "spese_bancarie"), riga("b", "Commissione SEPA · 2222", "altro"), riga("c", "Imposta di bollo", "altro")];
    cleanup();
    render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><UsciteSenzaFattura companyId="c1" puoModificare /></QueryClientProvider></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Uscite senza fattura · 3/ }));
    const blocco = await screen.findByRole("button", { name: /Assegna i conti proposti/ });
    // La commissione segue la sua simile; il bollo lo dice il nome.
    expect(blocco).toHaveTextContent("2");
    fireEvent.click(await screen.findByRole("button", { name: /Commissione SEPA · 2222/ }));
    const dettaglio = within(await screen.findByRole("dialog", { name: "Commissione SEPA · 2222" }));
    expect(dettaglio.getByRole("status")).toHaveTextContent("spese_bancarie");
    fireEvent.click(dettaglio.getByRole("button", { name: /Usa «spese_bancarie»/ }));
    await waitFor(() => expect(stato.aggiornati).toEqual([{ category: "spese_bancarie" }]));
    expect(popup).toBeDefined();
  });
});

describe("Uscite piccole e ripetute", () => {
  const riga = (id: string, name: string, category: string, amount = 1): Record<string, unknown> => ({ id, updated_at: "2026-12-14T10:00:00Z", name, category, amount, vat_rate: 0, documento_data: "2026-12-10", due_date: "2026-12-10", is_paid: true, notes: null, allocations: null, supplier_id: null, order_id: null, mezzo_id: null, suppliers: null, orders: null, mezzi: null });
  const apriElenco = async () => {
    stato.rispostaCompleta = true;
    stato.uscite = [riga("a", "Commissioni bonifico rif. A1", "altro"), riga("b", "Affitto", "affitti", 900), riga("c", "Commissioni su bonifico", "affitti"), riga("d", "Comm. bonifico istantaneo", "altro"), riga("e", "Imposta di bollo", "altro")];
    render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><UsciteSenzaFattura companyId="c1" puoModificare /></QueryClientProvider></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Uscite senza fattura · 5/ }));
    return screen.findByText("Affitto");
  };

  const titoliInOrdine = () => screen.getAllByRole("button", { name: /Ordina per/ }).map(b => b.textContent);

  it("l'elenco è uno solo: una riga per uscita, nome intero al passaggio, data per prima", async () => {
    await apriElenco();
    for (const u of stato.uscite as Array<{ name: string }>) expect(screen.getByText(u.name)).toBeVisible();
    const nome = screen.getByText("Commissioni bonifico rif. A1");
    expect(nome).toHaveAttribute("title", "Commissioni bonifico rif. A1");
    const riga = nome.closest("button")!;
    expect(riga).toHaveClass("whitespace-nowrap");
    expect(riga.querySelector(".block, .break-words")).toBeNull();
    const data = [...riga.children].find(x => (x as HTMLElement).style.order === "0")!;
    expect(data).toHaveTextContent(/10 dic/);
    expect(screen.getByRole("button", { name: "Esporta CSV" })).toBeVisible();
  });

  it("scegli il tipo, seleziona tutte e dai il conto: tocca solo quelle", async () => {
    await apriElenco();
    fireEvent.change(screen.getByLabelText("Tipo di spesa"), { target: { value: "tipo:bonifici" } });
    expect(screen.getByRole("status")).toHaveTextContent("3 di 5 uscite");
    expect(screen.queryByText("Affitto")).toBeNull();
    fireEvent.click(screen.getByLabelText("Seleziona tutte le uscite filtrate"));
    fireEvent.change(await screen.findByLabelText("Assegna conto di costo"), { target: { value: "spese_bancarie" } });
    await waitFor(() => expect(stato.gruppi).toEqual([["a", "c", "d"]]));
    fireEvent.click(screen.getByRole("button", { name: "Azzera i filtri" }));
    expect(screen.getByText("Affitto")).toBeVisible();
  });

  it("nasconde le uscite sotto un importo, dice quante sono e le rimette", async () => {
    await apriElenco();
    fireEvent.change(screen.getByLabelText("Importo minimo"), { target: { value: "40" } });
    expect(screen.getByRole("status")).toHaveTextContent("1 di 5 uscite");
    expect(screen.queryByText("Imposta di bollo")).toBeNull();
    expect(screen.getByText(/4 nascoste per importo · 4,00/)).toBeVisible();
    fireEvent.click(screen.getByLabelText("Seleziona tutte le uscite filtrate"));
    fireEvent.change(await screen.findByLabelText("Assegna conto di costo"), { target: { value: "spese_bancarie" } });
    await waitFor(() => expect(stato.gruppi).toEqual([["b"]]));
    fireEvent.click(screen.getByRole("button", { name: "Mostra tutte" }));
    expect(screen.getByText("Imposta di bollo")).toBeVisible();
    expect(screen.queryByText(/nascoste per importo/)).toBeNull();
  });

  it("l'importo minimo resta alla riapertura, con l'avviso; «Azzera i filtri» lo toglie", async () => {
    await apriElenco();
    fireEvent.change(screen.getByLabelText("Importo minimo"), { target: { value: "40" } });
    cleanup();
    await apriElenco();
    expect(screen.getByLabelText("Importo minimo")).toHaveValue("40");
    expect(screen.getByText(/4 nascoste per importo/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Azzera i filtri" }));
    cleanup();
    await apriElenco();
    expect(screen.getByLabelText("Importo minimo")).toHaveValue("");
  });

  it("i filtri del menu si vedono come etichette e si tolgono con un clic", async () => {
    await apriElenco();
    fireEvent.click(screen.getByRole("button", { name: "Filtri" }));
    fireEvent.change(await screen.findByLabelText("Conto di costo"), { target: { value: "affitti" } });
    fireEvent.change(screen.getByLabelText("Mese"), { target: { value: "12" } });
    expect(screen.getByRole("status", { hidden: true })).toHaveTextContent("2 di 5 uscite");
    const togli = screen.getByRole("button", { name: "Togli Conto di costo", hidden: true });
    expect(togli).toHaveTextContent("Conto di costo: affitti");
    fireEvent.click(togli);
    expect(screen.getByRole("status", { hidden: true })).toHaveTextContent("5 di 5 uscite");
    expect(screen.queryByRole("button", { name: "Togli Conto di costo", hidden: true })).toBeNull();
    expect(screen.getByRole("button", { name: "Togli Mese", hidden: true })).toHaveTextContent(/dicembre/i);
  });

  it("le spese piccole si nascondono, o si vedono da sole", async () => {
    await apriElenco();
    const scelta = screen.getByLabelText("Spese piccole");
    fireEvent.change(scelta, { target: { value: "nascondi" } });
    expect(screen.getByRole("status")).toHaveTextContent("1 di 5 uscite");
    expect(screen.getByText("Affitto")).toBeVisible();
    expect(screen.queryByText("Imposta di bollo")).toBeNull();
    fireEvent.change(scelta, { target: { value: "solo" } });
    expect(screen.getByRole("status")).toHaveTextContent("4 di 5 uscite");
    expect(screen.queryByText("Affitto")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Azzera i filtri" }));
    expect(screen.getByRole("status")).toHaveTextContent("5 di 5 uscite");
  });

  it("da una commissione si scelgono tutte le simili, e tornano spese generali", async () => {
    await apriElenco();
    (stato.uscite as Array<Record<string, unknown>>)[0].order_id = "o1";
    cleanup(); // Rilette con la commessa sulla prima.
    render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><UsciteSenzaFattura companyId="c1" puoModificare /></QueryClientProvider></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Uscite senza fattura · 5/ }));
    fireEvent.click(await screen.findByLabelText("Seleziona Commissioni bonifico rif. A1"));
    fireEvent.click(screen.getByRole("button", { name: "Seleziona le simili (3)" }));
    expect(screen.getByText("3 selezionate")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Spese generali" }));
    await waitFor(() => expect(stato.gruppi).toEqual([["a", "c", "d"]]));
    expect(stato.aggiornati).toEqual([{ order_id: null, allocations: null }]);
  });

  it("mostra il totale delle scelte e dà a tutte lo stesso mese di competenza", async () => {
    await apriElenco();
    fireEvent.click(screen.getByLabelText("Seleziona Affitto"));
    fireEvent.click(screen.getByLabelText("Seleziona Imposta di bollo"));
    expect(screen.getByRole("region", { name: "Azioni sulle uscite selezionate" })).toHaveTextContent(/901,00/);
    fireEvent.click(screen.getByRole("button", { name: "Altre azioni" }));
    fireEvent.change(await screen.findByLabelText("Mese di competenza"), { target: { value: "2026-11" } });
    fireEvent.click(screen.getByRole("button", { name: "Applica" }));
    await waitFor(() => expect(stato.aggiornati).toEqual([{ mese_competenza: "2026-11-01" }]));
    expect([...stato.gruppi[0]].sort()).toEqual(["b", "e"]);
  });

  it("elimina le scelte dopo la conferma; quella già registrata resta e lo dice", async () => {
    await apriElenco();
    stato.protette = ["b"];
    fireEvent.click(screen.getByLabelText("Seleziona tutte le uscite filtrate"));
    fireEvent.click(screen.getByRole("button", { name: "Elimina" }));
    const conferma = within(await screen.findByRole("alertdialog"));
    expect(stato.eliminati).toEqual([]);
    fireEvent.click(conferma.getByRole("button", { name: "Elimina" }));
    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith("Eliminate 4 uscite su 5", expect.anything()));
    expect([...stato.eliminati].sort()).toEqual(["a", "c", "d", "e"]);
  });

  it("un clic sull'intestazione ordina, il secondo rovescia", async () => {
    await apriElenco();
    expect(titoliInOrdine()).toContain("Totale");
    const primo = () => screen.getAllByRole("checkbox", { name: /^Seleziona / })[1].getAttribute("aria-label");
    fireEvent.click(screen.getByRole("button", { name: "Ordina per Totale" }));
    expect(primo()).toBe("Seleziona Affitto");
    fireEvent.click(screen.getByRole("button", { name: "Ordina per Totale" }));
    expect(primo()).not.toBe("Seleziona Affitto");
  });

  it("«Assegna i conti proposti» si annulla tutta insieme, anche con più conti", async () => {
    await apriElenco();
    fireEvent.click(await screen.findByRole("button", { name: /Assegna i conti proposti.*3/ }));
    expect(await screen.findByRole("button", { name: "Annulla ultima assegnazione (3)" })).toBeVisible();
    expect(stato.gruppi).toEqual([["a", "d"], ["e"]]);
    expect(stato.aggiornati).toEqual([{ category: "affitti" }, { category: "tasse_imposte" }]);
  });

  it("scrivendo una commissione il conto si propone da solo; «Salva e aggiungi un'altra» svuota solo l'importo", async () => {
    const finestra = within(apri());
    fireEvent.change(finestra.getByLabelText("Cos'è"), { target: { value: "Commissioni bonifico" } });
    expect(await finestra.findByText(/Proposto dalla descrizione/)).toBeVisible();
    expect(finestra.getByRole("combobox", { name: "Conto di costo" })).toHaveTextContent("spese_bancarie");
    fireEvent.change(finestra.getByLabelText("Importo €"), { target: { value: "0,50" } });
    fireEvent.click(finestra.getByRole("button", { name: "Salva e aggiungi un'altra" }));
    await waitFor(() => expect(finestra.getByLabelText("Importo €")).toHaveValue(""));
    expect(finestra.getByLabelText("Cos'è")).toHaveValue("Commissioni bonifico");
    expect(finestra.getByRole("button", { name: "Salva e aggiungi un'altra" })).toBeDisabled();
    fireEvent.change(finestra.getByLabelText("Importo €"), { target: { value: "0,75" } });
    fireEvent.click(finestra.getByRole("button", { name: "Salva e aggiungi un'altra" }));
    await waitFor(() => expect(stato.inseriti).toHaveLength(2));
    expect(stato.inseriti.map(i => [i.riga.amount, i.riga.category])).toEqual([[0.5, "spese_bancarie"], [0.75, "spese_bancarie"]]);
  });

  it("la proposta non torna sopra un conto scelto a mano", async () => {
    const finestra = within(apri());
    fireEvent.change(finestra.getByLabelText("Cos'è"), { target: { value: "Commissioni bonifico" } });
    await finestra.findByText(/Proposto dalla descrizione/);
    fireEvent.click(finestra.getByRole("combobox", { name: "Conto di costo" }));
    fireEvent.click(await screen.findByRole("option", { name: "altro" }));
    expect(finestra.queryByText(/Proposto dalla descrizione/)).toBeNull();
    fireEvent.change(finestra.getByLabelText("Importo €"), { target: { value: "1" } });
    fireEvent.click(finestra.getByRole("button", { name: "Salva" }));
    await waitFor(() => expect(stato.inseriti[0].riga.category).toBe("altro"));
  });
});
