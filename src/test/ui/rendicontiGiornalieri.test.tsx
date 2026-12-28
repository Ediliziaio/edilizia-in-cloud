import { refreshRapportinoFromOrderEvent } from "@/lib/orders/refreshRapportinoQueries";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { HrOreFatturabili } from "@/components/personale/HrOreFatturabili";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { RendicontiGiornalieri } from "@/components/orders/RendicontiGiornalieri";
import { NUMERI_BATTUTI, battiTasti, riscrivi } from "../helpers/battiTasti";

const m = vi.hoisted(() => ({
  importi: true, modifica: true,
  tabelle: {} as Record<string, unknown[]>,
  rpc: vi.fn(),
  predefinite: {} as Record<string, unknown>,
  tabelleLette: [] as string[],
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({
  canViewOrderAmounts: m.importi, canEditWarehouse: m.modifica, canEditOrders: m.modifica, canViewPersone: true, canViewOrders: true,
  canViewGiornaleLavori: true, canViewCosts: true, canViewMargins: true,
}) }));
vi.mock("@/hooks/useOrderWorkPhases", () => ({ useOrderWorkPhases: () => ({ employees: [{ id: "e1", label: "Mario Rossi" }] }) }));
vi.mock("@/components/orders/PulsantePdfRendiconto", () => ({ PulsantePdfRendiconto: () => <button type="button">PDF</button> }));
vi.mock("@/hooks/useMezzi", () => ({ useMezzi: () => ({ data: [] as unknown[] }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, effectiveCompany: { id: "c1", name: "Impresa" } }) }));
vi.mock("@/components/orders/CercaVoceRendiconto", () => ({
  CercaVoceRendiconto: ({ onScegliGenerale, conProdotti }: { onScegliGenerale: (v: unknown) => void; conProdotti?: boolean }) => conProdotti ? (
    <button type="button" onClick={() => onScegliGenerale({ tariffa_id: null, descrizione: "Cavo", unita: "m", prezzo: 4 })}>scegli-prodotto</button>
  ) : (
    <button type="button" onClick={() => onScegliGenerale({ tariffa_id: "t1", codice: null, descrizione: "Posa pavimento", unita: "mq", prezzo: 20, fonte: "committente" })}>scegli-voce</button>
  ),
}));
vi.mock("@/components/orders/CercaNelListino", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/orders/CercaNelListino")>()),
  CercaNelListino: ({ onScegli }: { onScegli: (v: unknown) => void }) => (
    <button type="button" onClick={() => onScegli({ tariffa_id: "t1", codice: null, descrizione: "Posa pavimento", unita: "mq", prezzo: 20, fonte: "committente" })}>scegli-voce</button>
  ),
}));
vi.mock("@/integrations/supabase/client", () => {
  const from = (t: string) => {
    const b: Record<string, unknown> = {};
    for (const k of ["eq", "in", "order", "ilike", "limit"]) b[k] = () => b;
    b.select = (c: string) => { m.tabelleLette.push(`${t}:${c}`); return b; };
    b.maybeSingle = async () => ({ data: { tariffa_manodopera_id: "tar-man" }, error: null as unknown });
    b.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: m.tabelle[t] ?? [], error: null }).then(res);
    return b;
  };
  return { supabase: { from, rpc: (f: string, a: object) => {
    const response = m.rpc(f, a);
    return Object.assign(response, { abortSignal: () => response });
  } } };
});

const testata = (o: Record<string, unknown> = {}) => ({
  id: "g1", order_id: "o", data: "2026-11-20", numero: 3, stato: "bozza", descrizione_lavori: "Massetto piano terra",
  note: null as string | null, rapportino_id: null as string | null, righe: 4, totale: 1250.5, senza_prezzo: 0, sal_id: null as string | null, rapportini: 0, rapportini_nuovi: 0, rapportini_ritirati: 0,
  n_manodopera: 4, n_mezzi: 0, n_trasporti: 0, n_materiali: 0, n_voci: 0, ...o,
});

beforeAll(() => {
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  }
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
});
beforeEach(() => {
  m.importi = true; m.modifica = true; m.tabelle = { v_rendiconti_giornalieri: [testata()], appalto_rendiconto_righe: [] };
  m.rpc.mockReset(); m.tabelleLette = []; m.predefinite = {};
  m.rpc.mockImplementation(async (f: string) => ({
    data: f === "rendiconto_voci_predefinite" ? m.predefinite : f === "rendiconto_giornaliero_del_giorno" ? { id: "g1", numero: 3, stato: "bozza", aggiunti: 0, rapportini: 0, nuovi: 0 } : "g1",
    error: null,
  }));
});
afterEach(cleanup);

const draw = (client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => render(
  <QueryClientProvider client={client}>
    <RendicontiGiornalieri orderId="o" />
  </QueryClientProvider>,
);

it("elenca i rendiconti con totale, stato e avvisi", async () => {
  m.tabelle.v_rendiconti_giornalieri = [
    testata(),
    testata({ id: "g2", numero: 4, stato: "confermato", senza_prezzo: 2, sal_id: "s1", descrizione_lavori: "Intonaco" }),
  ];
  draw();
  expect(await screen.findByText(/Massetto piano terra/)).toBeVisible();
  const riga = screen.getByText("Intonaco").closest("tr")!;
  expect(within(riga).getByText("4")).toBeVisible();
  expect(within(riga).getByText("2 senza prezzo")).toBeVisible();
  expect(within(riga).getByText("nel periodo")).toBeVisible();
  expect(within(riga).getByText("Confermato")).toBeVisible();
});

it("senza descrizione dice cosa contiene, senza leggere le righe di ogni rendiconto", async () => {
  m.tabelle.v_rendiconti_giornalieri = [
    testata({ id: "g1", descrizione_lavori: null, righe: 3, n_manodopera: 2, n_mezzi: 1 }),
    testata({ id: "g2", numero: 4, descrizione_lavori: "", righe: 0, n_manodopera: 0 }),
  ];
  draw();
  expect((await screen.findAllByText("2 persone · 1 mezzo"))[0]).toBeVisible();
  expect(screen.getAllByText("Vuoto")[0]).toBeVisible();
  expect(screen.queryByText("Senza descrizione")).not.toBeInTheDocument();
  // I conteggi stanno nella vista: l'elenco non apre la tabella delle righe.
  expect(m.tabelleLette.filter((x) => x.startsWith("appalto_rendiconto_righe"))).toEqual([]);
});

it("senza il permesso sugli importi spiega perché non mostra l'elenco", () => {
  m.importi = false;
  draw();
  expect(screen.getByText(/serve il permesso «Venduto e importi»/)).toBeVisible();
  expect(screen.queryByText("Rendiconto lavori")).not.toBeInTheDocument();
});

it("«Crea dai rapportini» prima prova e mostra i conteggi, poi crea", async () => {
  m.rpc.mockImplementation(async (f: string, a: { p_prova?: boolean }) => ({
    data: f === "rendiconti_giornalieri_da_rapportini" ? { prova: a.p_prova, giorni: 4, da_creare: 3, da_aggiornare: 1, gia_fatti: 1, errori: [], creati: a.p_prova ? [] : ["x", "y", "z"] } : null,
    error: null,
  }));
  draw();
  fireEvent.click(await screen.findByRole("button", { name: /Crea dai rapportini/ }));
  // Il singolare si accorda: «1 bozza», non «1 bozze» (29/11/2026).
  expect(await screen.findByText("Creo 3 rendiconti, uno per giorno; aggiorno 1 bozza.")).toBeVisible();
  expect(screen.getByText("Giorni con rapportini: 4")).toBeVisible();
  expect(screen.getByText("Già fatti: 1")).toBeVisible();
  expect(m.rpc).toHaveBeenCalledWith("rendiconti_giornalieri_da_rapportini", { p_order_id: "o", p_dal: null, p_al: null, p_prova: true });
  fireEvent.click(screen.getByRole("button", { name: "Crea" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("rendiconti_giornalieri_da_rapportini", { p_order_id: "o", p_dal: null, p_al: null, p_prova: false }));
});

async function nuovoConVoce(materiale = false) {
  draw();
  fireEvent.click(await screen.findByRole("button", { name: /Rendiconto lavori/ }));
  fireEvent.change(await screen.findByLabelText("Giorno"), { target: { value: "2026-11-20" } });
  fireEvent.click(screen.getByRole("button", { name: "Apri" }));
  fireEvent.change(await screen.findByLabelText("Lavori del giorno"), { target: { value: "Posa" } });
  fireEvent.click(screen.getByRole("button", { name: materiale ? "Aggiungi Materiali" : "Aggiungi Altre voci" }));
  fireEvent.click(screen.getByRole("button", { name: materiale ? "scegli-prodotto" : "scegli-voce" }));
}

it("salva mandando il payload giusto: col listino il prezzo lo calcola il database", async () => {
  await nuovoConVoce();
  fireEvent.change(screen.getByLabelText("Quantità"), { target: { value: "2,5" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("rendiconto_giornaliero_salva",
    { p: expect.objectContaining({ id: "g1", righe: expect.arrayContaining([expect.any(Object)]) }) }));
  const p = (m.rpc.mock.calls.filter((c) => c[0] === "rendiconto_giornaliero_salva").at(-1)![1] as { p: Record<string, unknown> }).p;
  expect(p).toMatchObject({ order_id: "o", descrizione_lavori: "Posa" });
  // Il rendiconto del giorno esiste già (lo ha aperto «del giorno»): si aggiorna, non se ne crea un altro.
  expect(p.id).toBe("g1");
  expect(p.righe).toEqual([{ categoria: "voce", descrizione: "Posa pavimento", unita: "mq", quantita: 2.5, prezzo_a_mano: false, listino_voce_id: "t1" }]);
});

it("un prezzo modificato diventa prezzo a mano", async () => {
  await nuovoConVoce();
  fireEvent.change(screen.getByLabelText("Prezzo"), { target: { value: "55,5" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("rendiconto_giornaliero_salva",
    { p: expect.objectContaining({ id: "g1", righe: expect.arrayContaining([expect.any(Object)]) }) }));
  const p = (m.rpc.mock.calls.filter((c) => c[0] === "rendiconto_giornaliero_salva").at(-1)![1] as { p: { righe: Array<Record<string, unknown>> } }).p;
  expect(p.righe[0]).toMatchObject({ prezzo_unitario: 55.5, prezzo_a_mano: true, listino_voce_id: "t1" });
});

it("«Nuovo rendiconto» crea un documento distinto anche nello stesso giorno", async () => {
  draw();
  fireEvent.click(await screen.findByRole("button", { name: /Rendiconto lavori/ }));
  fireEvent.change(await screen.findByLabelText("Giorno"), { target: { value: "2026-11-20" } });
  fireEvent.click(screen.getByRole("button", { name: "Apri" }));
  await screen.findByLabelText("Lavori del giorno");
  expect(m.rpc).toHaveBeenCalledWith("rendiconto_giornaliero_salva", { p: expect.objectContaining({ order_id: "o", data: "2026-11-20", righe: [], richiesta_id: expect.any(String) }) });
  expect(m.rpc).not.toHaveBeenCalledWith("rendiconto_giornaliero_del_giorno", expect.anything());
});

it("l'elenco dice da quanti rapportini nasce ogni rendiconto e quanti sono nuovi", async () => {
  m.tabelle.v_rendiconti_giornalieri = [testata({ rapportini: 3, rapportini_nuovi: 1, rapportini_ritirati: 0 })];
  draw();
  expect(await screen.findByText("da 3 rapp.")).toBeVisible();
  expect(screen.getByText("1 nuovo")).toBeVisible();
});

it("in bozza con rapportini nuovi, il pulsante li aggiunge richiamando «del giorno»", async () => {
  m.tabelle.v_rendiconti_giornalieri = [testata({ rapportini: 1, rapportini_nuovi: 2, rapportini_ritirati: 0 })];
  draw();
  fireEvent.click(await screen.findByText(/Massetto piano terra/));
  fireEvent.click(await screen.findByRole("button", { name: /Aggiungi le voci dei rapportini nuovi/ }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("rendiconto_giornaliero_del_giorno", { p_order_id: "o", p_data: "2026-11-20", p_rendiconto_id: "g1" }));
  expect(m.rpc.mock.calls.map((c) => c[0])).toContain("rendiconto_giornaliero_salva");
});

it("confermato: si corregge lì, e i rapportini nuovi si aggiungono senza riaprirlo", async () => {
  m.tabelle.v_rendiconti_giornalieri = [testata({ stato: "confermato", rapportini: 1, rapportini_nuovi: 1, rapportini_ritirati: 0 })];
  draw();
  fireEvent.click(await screen.findByText(/Massetto piano terra/));
  expect(await screen.findByText(/quello che salvi resta confermato/)).toBeVisible();
  expect(screen.getByRole("button", { name: /Aggiungi le voci dei rapportini nuovi/ })).toBeVisible();
  // Confermato non si riconferma: resta il «Salva», e il ritorno in bozza è un comando a parte.
  expect(screen.getByRole("button", { name: "Salva" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Conferma" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Riporta in bozza" })).toBeVisible();
});

it("«Rendiconto trasporti» parte con un viaggio da compilare", async () => {
  m.tabelle.v_rendiconti_giornalieri = [testata({ righe: 0, n_manodopera: 0, descrizione_lavori: null })];
  draw();
  fireEvent.click(await screen.findByRole("button", { name: /Rendiconto trasporti/ }));
  fireEvent.change(await screen.findByLabelText("Giorno"), { target: { value: "2026-11-20" } });
  fireEvent.click(screen.getByRole("button", { name: "Apri" }));
  expect(await screen.findByLabelText("Carico")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Carico"), { target: { value: "Cava Rossi" } });
  fireEvent.change(screen.getByLabelText("Scarico"), { target: { value: "Cantiere Po" } });
  fireEvent.change(screen.getByLabelText("Km"), { target: { value: "42" } });
  fireEvent.change(screen.getByLabelText("Prezzo"), { target: { value: "80" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("rendiconto_giornaliero_salva", expect.anything()));
  const p = (m.rpc.mock.calls.filter((c) => c[0] === "rendiconto_giornaliero_salva").at(-1)![1] as { p: { righe: Array<Record<string, unknown>> } }).p;
  expect(p.righe[0]).toMatchObject({ categoria: "trasporto", unita: "viaggio", quantita: 1, prezzo_unitario: 80,
    viaggio: { carico: "Cava Rossi", scarico: "Cantiere Po", km: "42" } });
});

it("una persona aggiunta con la voce a giornata: 8 ore diventano 1 giornata, col prezzo e la nota", async () => {
  m.predefinite = { data: "2026-11-20", manodopera: { listino_voce_id: "tar-giorn", unita: "giornata", prezzo: 248, fonte: "committente" } };
  draw();
  fireEvent.click(await screen.findByRole("button", { name: /Rendiconto lavori/ }));
  fireEvent.change(await screen.findByLabelText("Giorno"), { target: { value: "2026-11-20" } });
  fireEvent.click(screen.getByRole("button", { name: "Apri" }));
  await screen.findByLabelText("Lavori del giorno");
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("rendiconto_voci_predefinite", { p_order_id: "o", p_data: "2026-11-20" }));
  await new Promise((r) => setTimeout(r, 30));
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Aggiungi persona" }), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: "Mario Rossi" }));
  expect(await screen.findByText("Nel listino è a giornata: 8 h = 1")).toBeVisible();
  expect(screen.getByLabelText("Quantità")).toHaveValue("1");
  expect(screen.getByLabelText("Prezzo")).toHaveValue("248");
  expect(screen.queryByText("prezzo da definire")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("rendiconto_giornaliero_salva", expect.anything()));
  const p = (m.rpc.mock.calls.filter((c) => c[0] === "rendiconto_giornaliero_salva").at(-1)![1] as { p: { righe: Array<Record<string, unknown>> } }).p;
  expect(p.righe[0]).toMatchObject({ unita: "giornata", quantita: 1, listino_voce_id: "tar-giorn", employee_id: "e1" });
});

it("l'editor non chiede più tariffa_manodopera_id a orders", async () => {
  draw();
  fireEvent.click(await screen.findByRole("button", { name: /Rendiconto lavori/ }));
  fireEvent.change(await screen.findByLabelText("Giorno"), { target: { value: "2026-11-20" } });
  fireEvent.click(screen.getByRole("button", { name: "Apri" }));
  await screen.findByLabelText("Lavori del giorno");
  // Il nome del committente legge altre colonne di orders: quella delle ore non si chiede più (orders_visibili non la ha).
  expect(m.tabelleLette.filter((x) => x.startsWith("orders") && x.includes("tariffa_manodopera_id"))).toEqual([]);
});

/**
 * Il mezzo senza voce di listino (28/11/2026): il rendiconto lo dice e offre il collegamento, che
 * si fa una volta sul mezzo. Visto su Impresa Vulcano, dove 26 mezzi su 38 non hanno una voce e il
 * rendiconto usciva con «prezzo mancante» senza spiegare perché.
 */
it("una riga mezzo senza prezzo offre di collegare il mezzo al listino", async () => {
  m.tabelle.appalto_rendiconto_righe = [{
    id: "r1", categoria: "mezzo", descrizione: "MAN CAMION 3 ASSI · HE749NF", unita_misura: "ora",
    quantita: 9, prezzo_unitario: 0, prezzo_a_mano: false, prezzo_fonte: "mancante",
    listino_voce_id: null, tariffa_id: null, employee_id: null, subappaltatore_id: null,
    mezzo_id: "mz1", fase_id: null, da_rapportino_id: null, maggiorazione_pct: 0, note: null,
    viaggio: null, ordine: 1, voce_computo_id: null, extra_contratto: false,
  }];
  m.rpc.mockImplementation(async (f: string) => ({
    data: f === "mezzo_voci_suggerite"
      ? [{ listino_voce_id: "t9", appalto_tariffa_id: null, descrizione: "Camion 3 assi - a freddo",
           unita: "h", prezzo: 35, fonte: "generale", somiglianza: 0.54 }]
      : f === "rendiconto_voci_predefinite" ? {} : "g1",
    error: null,
  }));
  draw();
  fireEvent.click(await screen.findByText(/Massetto piano terra/));
  const collega = await screen.findByRole("button", { name: /questo mezzo non ha una voce di listino/i });
  fireEvent.click(collega);
  expect(await screen.findByLabelText("Voce di listino per questo mezzo")).toBeTruthy();
});

it("una riga senza prezzo cerca la voce nel listino, e per le ore la fissa sulla commessa", async () => {
  m.tabelle.appalto_rendiconto_righe = [{
    id: "r1", categoria: "manodopera", descrizione: "Ore operaio in economia", unita_misura: "ora",
    quantita: 8, prezzo_unitario: 0, prezzo_a_mano: false, prezzo_fonte: "mancante",
    listino_voce_id: null, tariffa_id: null, employee_id: null, subappaltatore_id: null,
    mezzo_id: null, fase_id: null, da_rapportino_id: null, maggiorazione_pct: 0, note: null,
    viaggio: null, ordine: 1, voce_computo_id: null, extra_contratto: false,
  }];
  m.rpc.mockImplementation(async (f: string) => ({
    data: f === "voci_listino_simili"
      ? [{ listino_voce_id: "t7", appalto_tariffa_id: null, descrizione: "Manodopera in economia",
           unita: "h", prezzo: 35, fonte: "generale", somiglianza: 0.61 }]
      : f === "commessa_voce_manodopera_imposta"
        ? { tariffa_manodopera_id: "t7", descrizione: "Manodopera in economia", prezzo: 35, unita: "h" }
        : f === "rendiconto_voci_predefinite" ? {} : "g1",
    error: null,
  }));
  draw();
  fireEvent.click(await screen.findByText(/Massetto piano terra/));
  fireEvent.click(await screen.findByRole("button", { name: /Cerca il prezzo nel listino/ }));
  // La ricerca parte da quello che c'è scritto nella riga, con la sua categoria.
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("voci_listino_simili",
    { p_order: "o", p_testo: "Ore operaio in economia", p_categoria: "manodopera", p_limite: 8 }));
  expect(await screen.findByLabelText("Voce di listino per questa riga")).toBeTruthy();
});


it("rilegge il ricavo e il margine tornando dal rendiconto dopo avere cambiato l’IVA", async () => {
  let compresa = false;
  m.rpc.mockImplementation(async (name: string, args: { p_da?: string; p_a?: string; p_compresa?: boolean }) => {
    if (name === "hr_confronto_ore_commessa") {
      const revenue = compresa ? 360 : 439.2;
      return { data: {
        companyId: "c1", orderId: "o", start: args.p_da, end: args.p_a,
        workedHours: 10, billableHours: 8, laborCost: 250, revenue, laborMargin: compresa ? 110 : 189.2,
        reports: 1, pendingReports: 0, missingSnapshots: 0, invalidSnapshots: 0, confirmedLines: 1,
        draftLines: 0, invoicedLines: 0, nonHourlyLines: 0, missingPrices: 0,
      }, error: null };
    }
    if (name === "rendiconto_iva_imposta") compresa = args.p_compresa === true;
    if (name === "rendiconto_iva_commessa" || name === "rendiconto_iva_imposta") {
      return { data: { iva_pct: 22, iva_compresa: compresa, inversione: false }, error: null };
    }
    return { data: {}, error: null };
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = (pagina: "confronto" | "rendiconti") => <MemoryRouter><QueryClientProvider client={client}>
    {pagina === "confronto" ? <HrOreFatturabili orderId="o" /> : <RendicontiGiornalieri orderId="o" />}
  </QueryClientProvider></MemoryRouter>;
  const page = render(view("confronto"));
  fireEvent.click(screen.getByRole("button", { name: "Ore lavorate e rendicontate" }));
  expect(await screen.findByText(/439,20/)).toBeVisible();
  expect(screen.getByText(/189,20/)).toBeVisible();

  page.rerender(view("rendiconti"));
  fireEvent.click(await screen.findByText(/Massetto piano terra/));
  const iva = await screen.findByRole("group", { name: "IVA dei rendiconti di questa commessa" });
  // Le aliquote stanno tutte in vista, zero compreso.
  for (const pct of ["0%", "4%", "10%", "22%"]) expect(within(iva).getByRole("button", { name: pct })).toBeVisible();
  await waitFor(() => expect(within(iva).getByRole("button", { name: "22%" })).toHaveAttribute("aria-pressed", "true"));
  const nelPrezzo = screen.getByRole("button", { name: "Già compresa" });
  fireEvent.click(nelPrezzo);
  await waitFor(() => expect(nelPrezzo).toHaveAttribute("aria-pressed", "true"));
  expect(m.rpc).toHaveBeenCalledWith("rendiconto_iva_imposta", { p_order: "o", p_pct: 22, p_compresa: true });

  page.rerender(view("confronto"));
  fireEvent.click(screen.getByRole("button", { name: "Ore lavorate e rendicontate" }));
  expect(await screen.findByText(/360,00/)).toBeVisible();
  expect(screen.getByText(/110,00/)).toBeVisible();
  expect(m.rpc.mock.calls.filter(([name]) => name === "hr_confronto_ore_commessa")).toHaveLength(2);
});

it("41 · una voce di prodotto senza magazzino entra una volta in bozza con quantità decimale", async () => {
  await nuovoConVoce(true);
  fireEvent.change(screen.getByLabelText("Quantità"), { target: { value: "2,75" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("rendiconto_giornaliero_salva", { p: expect.objectContaining({ id: "g1" }) }));
  const scritture = m.rpc.mock.calls.filter(([nome]) => nome === "rendiconto_giornaliero_salva");
  expect(scritture).toHaveLength(2);
  expect(scritture[0][1].p.righe).toEqual([]);
  expect(scritture[1][1].p).toMatchObject({
    id: "g1", order_id: "o",
    righe: [{ categoria: "materiale", descrizione: "Cavo", unita: "m", quantita: 2.75, prezzo_unitario: 4, prezzo_a_mano: true }],
  });
  expect(scritture[1][1].p.righe[0].da_rapportino_id ?? null).toBeNull();
});

it("64 · collega il deposito scelto e blocca unità incompatibili senza leggere i costi", async () => {
  m.tabelle.warehouse_stock = [
    { id: "s1", name: "Cavo", internal_code: "CAV-23", quantity_available: 23, unita_misura: "m", warehouses: { name: "Centrale" } },
    { id: "s2", name: "Bobina", quantity_available: 2, unita_misura: "pz", warehouses: { name: "Deposito" } },
  ];
  await nuovoConVoce(true);
  fireEvent.click(screen.getByRole("button", { name: "Scarica dal magazzino" }));
  const cavo = await screen.findByRole("button", { name: /Cavo.*Centrale/ });
  expect(screen.getByRole("button", { name: /Bobina/ })).toBeDisabled();
  fireEvent.click(cavo);
  expect(await screen.findByText(/Scarico alla conferma/)).toBeVisible();
  expect(await screen.findByText(/CAV-23/)).toBeVisible();
  fireEvent.change(screen.getByLabelText("Quantità"),{target:{value:"24"}});
  expect(await screen.findByText(/24 m > 23 m/)).toBeVisible();
  fireEvent.change(screen.getByLabelText("Quantità"),{target:{value:"2"}});
  expect(screen.queryByText(/24 m > 23 m/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("rendiconto_giornaliero_salva", {
    p: expect.objectContaining({ righe: [expect.objectContaining({ prelievo_stock_id: "s1", consumo_id: expect.any(String) })] }),
  }));
  expect(m.tabelleLette.filter(t => t.startsWith("warehouse_stock:")).join()).not.toContain("unit_cost");
});

it("notifica il nuovo rapportino a editor aperto senza riscrivere la bozza o importare di nascosto", async () => {
  const qc = new QueryClient();
  draw(qc);
  fireEvent.click(await screen.findByText(/Massetto piano terra/));
  const campo = await screen.findByDisplayValue("Massetto piano terra");
  fireEvent.change(campo, {target:{value:"Variante ancora da salvare"}});
  m.tabelle.v_rendiconti_giornalieri = [testata({rapportini_nuovi:1})];
  refreshRapportinoFromOrderEvent(qc,"c1","o",{event_type:"reportino_cantiere",company_id:"c1",order_id:"o"});
  expect(await screen.findByRole("button",{name:/Aggiungi le voci dei rapportini nuovi/})).toBeVisible();
  expect(campo).toHaveValue("Variante ancora da salvare");
  expect(m.rpc).not.toHaveBeenCalledWith("rendiconto_giornaliero_salva",expect.anything());
});

it("non perde i dati se la conferma si ferma già al salvataggio della bozza", async () => {
  await nuovoConVoce(true);
  fireEvent.change(screen.getByLabelText("Quantità"),{target:{value:"12"}});
  m.rpc.mockImplementation(async (nome:string) => nome==="rendiconto_giornaliero_salva"
    ? {error:{message:"Salvataggio rifiutato"},data:null} : {data:"g1",error:null});
  const conferma = screen.getByRole("button",{name:"Conferma"});
  fireEvent.click(conferma);
  await waitFor(()=>expect(m.rpc).toHaveBeenCalledWith("rendiconto_giornaliero_salva",expect.anything()));
  await waitFor(()=>expect(conferma).toBeEnabled());
  expect(screen.getByLabelText("Lavori del giorno")).toHaveValue("Posa");
  expect(screen.getByLabelText("Quantità")).toHaveValue("12");
  expect(m.rpc).not.toHaveBeenCalledWith("rendiconto_giornaliero_conferma",expect.anything());
});

it("se un altro ha salvato intanto non sovrascrive: tiene ciò che è scritto e carica la versione nuova a richiesta", async () => {
  m.tabelle.v_rendiconti_giornalieri = [testata({ updated_at: "2026-12-28T10:00:00.123456+00:00" })];
  draw();
  fireEvent.click(await screen.findByText(/Massetto piano terra/));
  fireEvent.change(await screen.findByDisplayValue("Massetto piano terra"), { target: { value: "Il mio testo" } });
  m.rpc.mockImplementation(async (nome: string) => nome === "rendiconto_giornaliero_salva"
    ? { error: { code: "PT409", message: "cambiato" }, data: null } : { data: "g1", error: null });
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  expect(await screen.findByText(/qualcuno ha cambiato questo rendiconto/)).toBeInTheDocument();
  expect(m.rpc).toHaveBeenCalledWith("rendiconto_giornaliero_salva", { p: expect.objectContaining({ id: "g1", versione_vista: "2026-12-28T10:00:00.123456+00:00" }) });
  expect(screen.getByLabelText("Lavori del giorno")).toHaveValue("Il mio testo");
  m.tabelle.v_rendiconti_giornalieri = [testata({ descrizione_lavori: "Testo del collega", updated_at: "2026-12-28T11:00:00+00:00" })];
  fireEvent.click(screen.getByRole("button", { name: "Carica la versione aggiornata" }));
  await waitFor(() => expect(screen.getByLabelText("Lavori del giorno")).toHaveValue("Testo del collega"));
  expect(screen.queryByText(/qualcuno ha cambiato questo rendiconto/)).not.toBeInTheDocument();
});

it("blocca il secondo salvataggio durante l'importazione dei rapportini", async () => {
  m.tabelle.v_rendiconti_giornalieri = [testata({rapportini_nuovi:1})];
  draw();
  fireEvent.click(await screen.findByText(/Massetto piano terra/));
  const aggiungi = await screen.findByRole("button",{name:/Aggiungi le voci dei rapportini nuovi/});
  let fine!: () => void;
  const attesa = new Promise<void>(resolve => { fine = resolve; });
  m.rpc.mockImplementation(async (nome:string) => {
    if (nome==="rendiconto_giornaliero_del_giorno") {
      await attesa;
      return {data:{id:"g1",aggiunti:1,rapportini:1},error:null};
    }
    return {data:"g1",error:null};
  });
  fireEvent.click(aggiungi);
  try {
    await waitFor(()=>expect(aggiungi).toBeDisabled());
    expect(screen.getByRole("button",{name:"Salva"})).toBeDisabled();
  } finally { fine(); }
  await waitFor(()=>expect(screen.getByRole("button",{name:"Salva"})).toBeEnabled());
});

it("dopo un salvataggio riuscito riprova solo la lettura del documento", async () => {
  await nuovoConVoce();
  m.rpc.mockClear(); // La preparazione ha già creato la bozza del giorno.
  m.tabelle.v_rendiconti_giornalieri = [];
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  expect(await screen.findByText("Rendiconto salvato")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Salva" })).toBeNull();
  m.tabelle.v_rendiconti_giornalieri = [testata()];
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(await screen.findByLabelText("Lavori del giorno")).toBeVisible();
  expect(m.rpc.mock.calls.filter(([name]) => name === "rendiconto_giornaliero_salva")).toHaveLength(1);
});

it("ricontrolla il periodo e crea solo per le date verificate", async () => {
  m.rpc.mockImplementation(async (_f:string, a:{p_prova:boolean}) => ({
    data:{prova:a.p_prova,giorni:1,da_creare:1,da_aggiornare:0,gia_fatti:0,creati:a.p_prova?[]:["nuovo"]},error:null
  }));
  draw();
  fireEvent.click(await screen.findByRole("button",{name:/Crea dai rapportini/}));
  fireEvent.change(await screen.findByLabelText("Dal"),{target:{value:"2026-02-01"}});
  fireEvent.change(screen.getByLabelText("Al"),{target:{value:"2026-01-31"}});
  expect(screen.getByRole("button",{name:"Ricalcola"})).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Al"),{target:{value:"2026-02-28"}});
  fireEvent.click(screen.getByRole("button",{name:"Ricalcola"}));
  fireEvent.click(await screen.findByRole("button",{name:"Crea"}));
  for (const p_prova of [true,false]) await waitFor(()=>expect(m.rpc).toHaveBeenCalledWith("rendiconti_giornalieri_da_rapportini",{p_order_id:"o",p_dal:"2026-02-01",p_al:"2026-02-28",p_prova}));
});

it("commessa appena creata con tariffa solo del committente, conserva il riferimento al salvataggio", async () => {
  m.rpc.mockImplementation(async (f: string) => ({
    data: f === "rendiconto_voci_predefinite" ? { manodopera: null }
      : f === "rendiconto_listino_committente" ? [{ tipo: "manodopera", appalto_tariffa_id: "at1", tariffa_id: null, prezzo: 32, unita: "ora", fonte: "committente" }]
      : f === "rendiconto_giornaliero_del_giorno" ? { id: "g1", numero: 3, stato: "bozza", aggiunti: 0, rapportini: 0, nuovi: 0 } : "g1", error: null,
  }));
  draw();
  fireEvent.click(await screen.findByRole("button", { name: /Rendiconto lavori/ }));
  fireEvent.change(await screen.findByLabelText("Giorno"), { target: { value: "2026-11-20" } });
  fireEvent.click(screen.getByRole("button", { name: "Apri" }));
  const persona = await screen.findByRole("combobox", { name: "Aggiungi persona" });
  await waitFor(() => expect(persona).toBeEnabled());
  fireEvent.keyDown(persona, { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: "Mario Rossi" }));
  expect(screen.getByLabelText("Prezzo")).toHaveValue("32");
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("rendiconto_giornaliero_salva", {
    p: expect.objectContaining({ righe: [expect.objectContaining({ appalto_tariffa_id: "at1", employee_id: "e1", quantita: 8 })] }),
  }));
});

it("Mendicino recupera 35 euro anche con gruppo posa senza confondere le ditte", async () => {
  const { tariffaOreIniziale, campiDaPredefinita } = await import("@/lib/rendiconti/rendicontiGiornalieri");
  const voce = {categoria:"posa",descrizione:"Ore in economia operai",tariffa_id:"ore",unita:"h",prezzo:35,fonte:"generale"};
  const ditte = Array.from({length:5},(_,i)=>({...voce,descrizione:"Ore in economia subappaltatore - "+i,tariffa_id:String(i)}));
  for (const [voci, atteso] of [[[voce,...ditte],35], [ditte,null], [[voce,{...voce,tariffa_id:"altra",prezzo:40}],null]] as const) {
    m.rpc.mockResolvedValueOnce({data:[]}).mockResolvedValueOnce({data:voci});
    expect(campiDaPredefinita(await tariffaOreIniziale("o","2026-12-16")).prezzo_unitario).toBe(atteso);
  }
});

it("non indovina la tariffa tra più prezzi di manodopera", async () => {
  const { tariffaOreIniziale } = await import("@/lib/rendiconti/rendicontiGiornalieri");
  m.rpc.mockResolvedValueOnce({ data: [25, 32].map(prezzo => ({ tipo: "manodopera", prezzo, appalto_tariffa_id: String(prezzo) })) });
  expect(await tariffaOreIniziale("o", "2026-12-01")).toBeNull();
  expect(m.rpc).toHaveBeenCalledTimes(1);
});

it.each([32, 35])("distingue la tariffa degli operai a %i dalle cinque tariffe di ditte esterne", async prezzo => {
  const { tariffaOreIniziale } = await import("@/lib/rendiconti/rendicontiGiornalieri");
  const voci = [35, 0, 35, 35, 35].map((p, i) => ({ descrizione: "Ore in economia subappaltatore - " + i,
    categoria: "manodopera", unita: "h", prezzo: p, tariffa_id: String(i) }));
  const operaio = { ...voci[0], descrizione: "Ore in economia operai", tariffa_id: "operaio", prezzo, fonte: prezzo === 32 ? "committente" : "generale" };
  m.rpc.mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: [...voci, operaio] });
  expect(await tariffaOreIniziale("o", "2026-12-01")).toMatchObject({ listino_voce_id: "operaio", prezzo, fonte: operaio.fonte });
  for (const extra of [{ abbinamento_ambiguo: true }, { unita: "giornata" }, { prezzo: 0 }]) {
    m.rpc.mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: [{ ...operaio, ...extra }] });
    expect(await tariffaOreIniziale("o", "2026-12-01")).toBeNull();
  }
});

it("quattordici nominativi e una tariffa comune, si ferma se un prezzo diverge", async () => {
  const { tariffaOreIniziale } = await import("@/lib/rendiconti/rendicontiGiornalieri");
  const voci = Array.from({ length: 15 }, (_, i) => ({ tipo: "manodopera", unita: "ora", tariffa_id: "ore",
    appalto_tariffa_id: String(i), descrizione: i === 14 ? "Ore economia operai" : "Persona " + i, prezzo: 32, fonte: "committente" }));
  m.rpc.mockResolvedValueOnce({ data: voci });
  expect(await tariffaOreIniziale("o", "2026-12-01")).toMatchObject({ appalto_tariffa_id: "14", prezzo: 32 });
  m.rpc.mockResolvedValueOnce({ data: [{ ...voci[0], prezzo: 33 }, ...voci.slice(1)] });
  expect(await tariffaOreIniziale("o", "2026-12-01")).toBeNull();
});

/**
 * I numeri delle righe, battuti un tasto alla volta (22/12/2026). «1.020» restava scritto così ma
 * si salvava 1,02; e un campo svuotato, o con dentro qualcosa che non è un numero, teneva in
 * silenzio il numero di prima: a schermo una cosa, nel documento per il committente un'altra.
 */
const salvataggi = () => m.rpc.mock.calls.filter(([nome]) => nome === "rendiconto_giornaliero_salva")
  .map(([, a]) => (a as { p: { righe: Array<Record<string, unknown>> } }).p);
const salvaERighe = async () => {
  const prima = salvataggi().length;
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(salvataggi()).toHaveLength(prima + 1));
  return salvataggi().at(-1)!.righe;
};
const rigaSalvata = (o: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: "r1", categoria: "manodopera", descrizione: "Mario Rossi", unita_misura: "ora", quantita: 8, prezzo_unitario: 30,
  prezzo_a_mano: true, prezzo_fonte: "manuale", listino_voce_id: null, tariffa_id: null, employee_id: null,
  subappaltatore_id: null, mezzo_id: null, fase_id: null, da_rapportino_id: null, maggiorazione_pct: 0, note: null,
  viaggio: null, ordine: 1, voce_computo_id: null, extra_contratto: false, ...o,
});
const apriConRiga = async (o: Record<string, unknown> = {}) => {
  m.tabelle.appalto_rendiconto_righe = [rigaSalvata(o)];
  draw();
  fireEvent.click(await screen.findByText(/Massetto piano terra/));
  await screen.findByLabelText("Quantità");
};

it.each(NUMERI_BATTUTI)("battendo «%s» un tasto alla volta, quantità e prezzo restano scritti così e si salva %s", async (scritto, letto) => {
  await nuovoConVoce();
  for (const nome of ["Quantità", "Prezzo"]) {
    const campo = screen.getByLabelText(nome);
    riscrivi(campo, scritto);
    expect(campo).toHaveValue(scritto);
    expect(campo).not.toHaveAttribute("aria-invalid");
  }
  expect((await salvaERighe())[0]).toMatchObject({ quantita: letto, prezzo_unitario: letto, prezzo_a_mano: true });
});

it.each(NUMERI_BATTUTI)("la maggiorazione «%s» battuta un tasto alla volta si salva %s, e il campo non sparisce mentre si riscrive", async (scritto, letto) => {
  await apriConRiga({ maggiorazione_pct: 25 });
  const campo = screen.getByLabelText("Maggiorazione straordinario %");
  riscrivi(campo, scritto);
  expect(screen.getByLabelText("Maggiorazione straordinario %")).toBe(campo);
  expect(campo).toHaveValue(scritto);
  expect((await salvaERighe())[0]).toMatchObject({ maggiorazione_pct: letto });
});

it("incollati, «1.020» e «1.020,5» sono milleventi: anche nell'importo della riga", async () => {
  await nuovoConVoce();
  fireEvent.change(screen.getByLabelText("Quantità"), { target: { value: "1.020" } });
  fireEvent.change(screen.getByLabelText("Prezzo"), { target: { value: "1.020,5" } });
  expect(screen.getByLabelText("Quantità").closest("li")).toHaveTextContent("1.040.910,00");
  expect((await salvaERighe())[0]).toMatchObject({ quantita: 1020, prezzo_unitario: 1020.5 });
});

it.each([["Quantità", "12a"], ["Quantità", "-5"], ["Prezzo", "1,2,3"]])("%s «%s»: resta nel campo, dice perché e ferma ogni salvataggio", async (nome, scritto) => {
  await nuovoConVoce();
  const campo = screen.getByLabelText(nome);
  riscrivi(campo, scritto);
  expect(campo).toHaveValue(scritto);
  expect(campo).toHaveAttribute("aria-invalid", "true");
  expect(campo).toHaveAccessibleDescription("Numero non valido");
  const prima = salvataggi().length;
  for (const pulsante of ["Salva", "Conferma"]) {
    vi.mocked(toast.error).mockClear();
    fireEvent.click(screen.getByRole("button", { name: pulsante }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Posa pavimento · Numero non valido"));
  }
  expect(salvataggi()).toHaveLength(prima);
  expect(m.rpc).not.toHaveBeenCalledWith("rendiconto_giornaliero_conferma", expect.anything());
  // Corretto, si salva.
  riscrivi(campo, "12,5");
  expect(campo).not.toHaveAttribute("aria-invalid");
  expect((await salvaERighe())[0]).toMatchObject(nome === "Quantità" ? { quantita: 12.5 } : { prezzo_unitario: 12.5 });
});

it("svuotata, la quantità non resta quella di prima: il salvataggio dice quale riga scrivere", async () => {
  await apriConRiga();
  const campo = screen.getByLabelText("Quantità");
  fireEvent.change(campo, { target: { value: "" } });
  expect(campo).toHaveValue("");
  expect(campo).not.toHaveAttribute("aria-invalid");
  vi.mocked(toast.error).mockClear();
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("La riga «Mario Rossi» ha quantità 0: scrivila o toglila"));
  expect(salvataggi()).toHaveLength(0);
});

it("svuotato, il prezzo scritto a mano torna quello del listino", async () => {
  await nuovoConVoce();
  const campo = screen.getByLabelText("Prezzo");
  riscrivi(campo, "55,5");
  fireEvent.change(campo, { target: { value: "" } });
  expect(campo).toHaveValue("");
  expect(await salvaERighe()).toEqual([{ categoria: "voce", descrizione: "Posa pavimento", unita: "mq", quantita: 1, prezzo_a_mano: false, listino_voce_id: "t1" }]);
});

it("un prezzo che arriva da fuori prende il posto di quello battuto nel campo", async () => {
  await nuovoConVoce();
  const campo = screen.getByLabelText("Prezzo");
  riscrivi(campo, "100,00");
  fireEvent.click(screen.getByRole("button", { name: "Applica sconto" }));
  battiTasti(await screen.findByLabelText("Sconto %"), "10");
  fireEvent.click(screen.getAllByRole("button", { name: "Applica sconto" }).at(-1)!);
  expect(screen.getByLabelText("Prezzo")).toHaveValue("90");
});

it("dopo il salvataggio e la rilettura i campi seguono il database", async () => {
  await apriConRiga();
  riscrivi(screen.getByLabelText("Quantità"), "1.020,50");
  m.tabelle.appalto_rendiconto_righe = [rigaSalvata({ quantita: 1020.5 })];
  await salvaERighe();
  await waitFor(() => expect(screen.getByLabelText("Quantità")).toHaveValue("1020,5"));
});
