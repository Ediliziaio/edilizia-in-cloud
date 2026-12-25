/**
 * Contabilità generale per lo studio (11/11/2026): il bilancio diviso in stato patrimoniale e conto
 * economico, e le scritture filtrate per origine (fatture ricevute, emesse, incassi).
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({
  rpc: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  liquidati: new Set<string>(),
  manuale: false,
  mostraF24: false,
  csv: vi.fn(),
  conflittoGenera: false,
  erroreCron: false,
  massivo: 0,
  /** Il blocco che risponde con un errore: quello delle scritture con numero sotto questo. */
  paginaErrore: null as number | null,
  puoScrivere: true as boolean | null,
  scrittureAnnoPrima: undefined as number | undefined,
  /** I blocchi letti: [numero prima del quale si legge, quante righe]. */
  pagine: [] as Array<[number | null, number]>,
  toastErrore: vi.fn(),
  toastSuccesso: vi.fn(),
}));
beforeEach(() => { state.manuale = false; state.conflittoGenera = false; state.erroreCron = false; state.massivo = 0; state.paginaErrore = null; state.puoScrivere = true; state.scrittureAnnoPrima = undefined; state.pagine = []; state.toastErrore.mockClear(); state.toastSuccesso.mockClear(); state.rpc = []; });

const conti = [
  { id: "clienti", codice: "05.01", descrizione: "Crediti verso clienti", natura: "attivo", sezione_cee: "SPA", voce_cee: "C.II.1", mastro_id: null as string | null, movimentabile: true, attivo: true, codice_standard: "05.01" },
  { id: "ricavi", codice: "20.01", descrizione: "Ricavi delle prestazioni", natura: "ricavo", sezione_cee: "CE", voce_cee: "A.1", mastro_id: null as string | null, movimentabile: true, attivo: true, codice_standard: "20.01" },
  { id: "iva", codice: "13.10", descrizione: "IVA su vendite", natura: "passivo", sezione_cee: "SPP", voce_cee: "D.12", mastro_id: null as string | null, movimentabile: true, attivo: true, codice_standard: "13.10" },
  { id: "materie", codice: "30.01", descrizione: "Acquisti di materie prime", natura: "costo", sezione_cee: "CE", voce_cee: "B.6", mastro_id: null as string | null, movimentabile: true, attivo: true, codice_standard: "30.01" },
  { id: "fornitori", codice: "13.01", descrizione: "Debiti verso fornitori", natura: "passivo", sezione_cee: "SPP", voce_cee: "D.7", mastro_id: null as string | null, movimentabile: true, attivo: true, codice_standard: "13.01" },
  { id: "banca", codice: "06.01", descrizione: "Banca", natura: "attivo", sezione_cee: "SPA", voce_cee: "C.IV.1", mastro_id: null as string | null, movimentabile: true, attivo: true, codice_standard: "06.01" },
];

const scrittura = (numero: number, data: string, origine: string, causale: string, righe: Array<[string, number, number, string | null]>) => ({
  id: `s${numero}`, esercizio: 2026, numero, data_registrazione: data, causale, descrizione: null as string | null,
  documento_numero: `F${numero}`, documento_data: data, origine, storno_di: null as string | null,
  contabilita_righe: righe.map(([conto_id, dare, avere, descrizione], i) => ({ riga: i + 1, conto_id, dare, avere, descrizione })),
});

const scritture = [
  scrittura(1, "2026-01-05", "fattura_emessa", "Fattura emessa F1", [["clienti", 122, 0, null], ["ricavi", 0, 100, null], ["iva", 0, 22, null]]),
  scrittura(2, "2026-02-10", "incasso", "Incasso F1", [["banca", 122, 0, null], ["clienti", 0, 122, null]]),
  scrittura(3, "2026-02-20", "fattura_ricevuta", "Fattura ricevuta A7", [["materie", 40, 0, null], ["fornitori", 0, 40, null]]),
];

// L'esito dell'ultima generazione, con due documenti da guardare.
const esercizio = { anno: 2026, chiuso_il: null as string | null, stampato_fino_al: null as string | null, stampe: [] as unknown[], generato_il: null as string | null,
  generato_esito: { avvisi: ["Fattura ricevuta 7 del 01/02/2026: 40.00 € fra totale e imponibile più IVA, su «Partite da verificare».",
    "Movimento di prima nota del 03/02/2026 (1000 €, «bonifico»): su «Partite da verificare», va classificato."], errori: [] as string[] } };

function builder(table: string) {
  const dati = table === "contabilita_scritture" && state.massivo ? Array.from({ length: state.massivo }, (_, i) => scrittura(i + 1, "2026-03-01", "fattura_ricevuta", `Acquisto ${i + 1}`, [["materie", 40, 0, null], ["fornitori", 0, 40, null]])) : table === "contabilita_conti" ? conti : table === "contabilita_scritture" ? (state.mostraF24 ? [{ ...scrittura(4, "2026-02-16", "f24", "Versamento F24", [["banca", 0, 50, null], ["iva", 50, 0, null]]), origine_id: "versamento-4" }] : [...scritture, ...(state.manuale ? [scrittura(4, "2026-11-19", "manuale", "Giroconto di prova", [["banca", 100, 0, null], ["clienti", 0, 100, null]])] : [])])
    : table === "f24_entries" ? { tributo_code: "6001", tributo_descrizione: "IVA gennaio", importo: 50, stato: "pagato", data_pagamento: "2026-02-16" }
    : table === "contabilita_esercizi" ? (state.erroreCron ? { ...esercizio, generato_il: "2026-12-05T10:00:00Z", generato_esito: { errore: "Documenti potenzialmente sovrapposti: riepilogo da verificare" } } : esercizio) : [];
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "range", "limit", "lt", "in", "is", "maybeSingle", "single"]) b[m] = () => b;
  // Come il database: le scritture arrivano dalla più recente, a blocchi sotto l'ultimo numero letto.
  let primaDi: number | null = null; let quante = Infinity;
  b.lt = (_colonna: string, n: number) => { primaDi = n; return b; };
  b.limit = (n: number) => { quante = n; if (table === "contabilita_scritture" && n === 1000) state.pagine.push([primaDi, n]); return b; };
  const pagina = () => (dati as ReturnType<typeof scrittura>[]).filter((s) => primaDi === null || s.numero < primaDi).sort((x, y) => y.numero - x.numero).slice(0, quante);
  b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ count: state.scrittureAnnoPrima, data: table === "contabilita_scritture" && Array.isArray(dati) ? pagina() : dati, error: table === "contabilita_scritture" && state.paginaErrore !== null && primaDi === state.paginaErrore ? { message: "Timeout pagina" } : null }).then(ok);
  return b;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => builder(t),
    rpc: async (fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: unknown }> => {
      state.rpc.push({ fn, args });
      if (fn === "contabilita_genera_da_documenti") {
        if (state.conflittoGenera) return { data: null, error: { code: "40001", message: "Dati in aggiornamento" } };
        return { data: { fatture_emesse: 0, fatture_ricevute: 0, incassi: 0, pagamenti: 0, errori: [], avvisi: [] }, error: null };
      }
      if (fn === "contabilita_puo_scrivere") return { data: state.puoScrivere, error: null };
      if (fn !== "contabilita_liquida_iva") return { data: null, error: null };
      const gennaio = args.p_dal === "2026-01-01";
      const febbraio = args.p_dal === "2026-02-01";
      return {
        data: {
          iva_vendite: gennaio ? 22 : febbraio ? 11 : 0, iva_acquisti: 0, saldo: gennaio ? 22 : febbraio ? 11 : 0,
          credito_precedente: 0, compensato: 0, da_versare: gennaio ? 22 : febbraio ? 11 : 0, a_credito: 0,
          gia_liquidato: state.liquidati.has(String(args.p_dal)),
        },
        error: null as { message: string } | null,
      };
    },
  },
}));
const permessi = vi.hoisted(() => ({ isAdmin: true, solaLettura: false }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => permessi }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-finta" } }) }));
vi.mock("@/hooks/useAnagraficaAzienda", () => ({ useAnagraficaAzienda: () => ({ data: { ragione_sociale: "Prova srl" } }) }));
vi.mock("@/lib/csv", () => ({ scaricaCsv: state.csv }));
vi.mock("sonner", () => ({ toast: { error: state.toastErrore, success: state.toastSuccesso, warning: vi.fn() } }));
vi.mock("@/components/shared/PrintPreviewModal", () => ({ PrintPreviewModal: ({ htmlContent }: { htmlContent: string }) => <div data-testid="stampa">{htmlContent}</div> }));

import ContabilitaGenerale from "@/components/contabilita/ContabilitaGenerale";

// jsdom non lo ha, e le tendine lo chiamano aprendosi.
Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});

/** Stampe ed esportazioni stanno in «Stampa ed esporta», accanto ai comandi (25/12/2026). */
async function dalMenu(voce: string) {
  fireEvent.keyDown(await screen.findByRole("button", { name: "Stampa ed esporta" }), { key: "Enter", code: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: voce }));
}

function apri(vista: string) {
  return render(
    <MemoryRouter initialEntries={[`/?anno=2026&vista=${vista}`]}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ContabilitaGenerale />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

afterEach(() => { cleanup(); state.mostraF24 = false; });

it("il bilancio si legge diviso: stato patrimoniale e conto economico, con l'utile", async () => {
  apri("bilancio");
  const sp = await screen.findByRole("region", { name: "Stato patrimoniale" });
  const ce = screen.getByRole("region", { name: "Conto economico" });
  // Attivo: banca 122 · Passivo: IVA 22 + fornitori 40 = 62, più l'utile 60
  expect(sp.textContent).toMatch(/Attivo122,00/);
  expect(sp.textContent).toMatch(/Passivo e netto122,00/);
  expect(sp.textContent).toContain("Utile dell'esercizio");
  expect(ce.textContent).toMatch(/Costi100,00/);
  expect(ce.textContent).toMatch(/Ricavi100,00/);
  fireEvent.click(screen.getByRole("button", { name: "Bilancio di verifica" }));
  expect(await screen.findByText("Dare")).toBeTruthy();
  // La prova del bilancio di verifica è la riga dei totali: dare e avere uguali, saldi dare e avere uguali.
  const totali = screen.getByText("Totali").closest("tr")!;
  const [, dare, avere, saldi] = [...totali.querySelectorAll("td")].map((c) => c.textContent);
  expect(dare).toBe(avere);
  expect(dare).not.toMatch(/^0,00/);
  expect(saldi).toMatch(/^(.+) D\1 A$/);
});

it("le scritture si filtrano per origine: fatture ricevute, emesse, incassi", async () => {
  apri("scritture");
  const origine = () => screen.getByRole("combobox", { name: "Da dove vengono le scritture" });
  expect(await screen.findByRole("combobox", { name: "Da dove vengono le scritture" })).toHaveTextContent("Tutte 3");
  fireEvent.click(origine());
  fireEvent.click(await screen.findByRole("option", { name: /Fatture ricevute \(costi\)/ }));
  await waitFor(() => expect(screen.queryByText("Fattura emessa F1")).toBeNull());
  expect(screen.getByText("Fattura ricevuta A7")).toBeTruthy();
  fireEvent.click(origine());
  fireEvent.click(await screen.findByRole("option", { name: /Fatture emesse \(ricavi\)/ }));
  expect(await screen.findByText("Fattura emessa F1")).toBeTruthy();
  expect(screen.queryByText("Incasso F1")).toBeNull();
});

it("quello che la generazione non sa classificare si vede: «Da guardare»", async () => {
  apri("scritture");
  fireEvent.click(await screen.findByRole("button", { name: /Da guardare\s*2/ }));
  expect(screen.getByText("2 avvisi")).toBeTruthy();
  expect(screen.getByText(/40.00 € fra totale e imponibile più IVA/)).toBeTruthy();
  expect(screen.getByText(/va classificato/)).toBeTruthy();
});

it("modifica una manuale provvisoria con il modulo precompilato, conservando la quadratura", async () => {
  state.manuale = true;
  apri("scritture");
  fireEvent.click(await screen.findByRole("button", { name: "Apri scrittura 4/2026" }));
  fireEvent.click(await screen.findByRole("button", { name: "Modifica scrittura" }));
  expect(screen.getByRole("heading", { name: "Modifica scrittura provvisoria" })).toBeInTheDocument();
  expect(screen.getByDisplayValue("Giroconto di prova")).toBeInTheDocument();
  for (const campo of screen.getAllByDisplayValue("100")) fireEvent.change(campo, { target: { value: "150" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
  await waitFor(() => expect(state.rpc.find((r) => r.fn === "contabilita_modifica_scrittura")?.args).toMatchObject({
    p_scrittura: "s4", p_revisione: 1, p_causale: "Giroconto di prova", p_righe: [
      { conto_id: "banca", dare: 150, avere: 0 }, { conto_id: "clienti", dare: 0, avere: 150 },
    ],
  }));
});

it("nella selezione mista storna solo la scrittura manuale", async () => {
  state.manuale = true;
  apri("scritture");
  fireEvent.click(await screen.findByRole("checkbox", { name: "Seleziona le scritture di questa pagina" }));
  expect(screen.getByText("4 selezionate · 1 elaborabili")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Storna selezionate" }));
  fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "Registrazione duplicata" } });
  fireEvent.click(screen.getByRole("button", { name: "Conferma storni" }));
  await waitFor(() => expect(state.rpc.filter((r) => r.fn === "contabilita_storna_scrittura")).toEqual([
    { fn: "contabilita_storna_scrittura", args: { p_scrittura: "s4", p_data: expect.any(String), p_motivo: "Registrazione duplicata" } },
  ]));
});

it("apre dal giornale il versamento F24 della scrittura", async () => {
  state.mostraF24 = true;
  apri("giornale");
  fireEvent.click(await screen.findByRole("button", { name: /Apri scrittura 4\/2026, 06.01/ }));
  const versamento = await screen.findByText("Versamento F24 · 6001");
  fireEvent.click(versamento);
  expect(versamento.closest("details")?.open).toBe(true);
  expect(versamento.closest("details")?.textContent).toMatch(/IVA gennaio.*50,00.*pagato.*16\/02\/2026/);
});

it("stampa ed esporta il giornale filtrato conservando solo le scritture cercate", async () => {
  state.csv.mockClear();
  apri("giornale");
  fireEvent.change(await screen.findByLabelText("Cerca nelle scritture"), { target: { value: "Incasso F1" } });
  await dalMenu("Esporta vista filtrata");
  expect(state.csv).toHaveBeenCalledWith("libro-giornale-2026-filtrato", expect.stringContaining("Incasso F1"));
  expect(state.csv.mock.calls[0][1]).not.toContain("Fattura ricevuta A7");
  await dalMenu("Stampa vista filtrata");
  expect(await screen.findByTestId("stampa")).toHaveTextContent("Incasso F1");
  expect(screen.getByTestId("stampa").textContent).not.toContain("Fattura ricevuta A7");
});


it("il bilancio al termine scelto esclude le scritture successive dalla stampa", async () => {
  apri("bilancio");
  fireEvent.change(await screen.findByLabelText("Bilancio al"), { target: { value: "2026-01-31" } });
  await dalMenu("Stampa stato patrimoniale e conto economico");
  expect(await screen.findByTestId("stampa")).toHaveTextContent("31/01/2026");
  expect(screen.getByTestId("stampa")).not.toHaveTextContent("40,00");
});

// 25/11/2026: una scrittura nata da una fattura, finché il periodo è provvisorio, si
// corregge e si elimina dalla pagina. Prima si poteva solo rifare il documento.
it("corregge ed elimina una scrittura nata da una fattura, finché il periodo è provvisorio", async () => {
  apri("scritture");
  fireEvent.click(await screen.findByRole("button", { name: "Apri scrittura 3/2026" }));
  fireEvent.click(await screen.findByRole("button", { name: "Modifica scrittura" }));
  expect(screen.getByRole("heading", { name: "Modifica scrittura provvisoria" })).toBeInTheDocument();
  for (const campo of screen.getAllByDisplayValue("40")) fireEvent.change(campo, { target: { value: "45" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
  await waitFor(() => expect(state.rpc.filter((r) => r.fn === "contabilita_modifica_scrittura").at(-1)?.args).toMatchObject({
    p_scrittura: "s3", p_righe: [{ conto_id: "materie", dare: 45, avere: 0 }, { conto_id: "fornitori", dare: 0, avere: 45 }],
  }));
  fireEvent.click(await screen.findByRole("button", { name: "Apri scrittura 3/2026" }));
  fireEvent.click(await screen.findByRole("button", { name: "Elimina scrittura" }));
  expect(screen.getByText(/resta fuori dal giornale finché non lo riprendi/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Motivo dell’eliminazione"), { target: { value: "Fattura doppia" } });
  fireEvent.click(screen.getByRole("button", { name: "Elimina scrittura" }));
  await waitFor(() => expect(state.rpc.filter((r) => r.fn === "contabilita_elimina_scrittura").at(-1)?.args).toMatchObject({
    p_scrittura: "s3", p_motivo: "Fattura doppia",
  }));
});

it("un conflitto di generazione mostra un errore e permette un retry esplicito", async () => {
  state.conflittoGenera = true;
  apri("scritture");
  fireEvent.click(await screen.findByRole("button", { name: "Aggiorna adesso" }));
  await waitFor(() => expect(state.toastErrore).toHaveBeenCalled());
  expect(state.toastSuccesso).not.toHaveBeenCalled();
  const opzioni = state.toastErrore.mock.calls.at(-1)?.[1] as { action?: { label: string; onClick: () => void } };
  expect(opzioni.action?.label).toBe("Riprova");
  expect(state.rpc.filter((r) => r.fn === "contabilita_genera_da_documenti")).toHaveLength(1);
  state.conflittoGenera = false;
  opzioni.action!.onClick();
  await waitFor(() => expect(state.toastSuccesso).toHaveBeenCalled());
  expect(state.rpc.filter((r) => r.fn === "contabilita_genera_da_documenti")).toHaveLength(2);
});


it("l'errore del cron è visibile anche nel riepilogo e non viene presentato come aggiornamento riuscito", async () => {
  state.erroreCron = true;
  apri("riepilogo");
  fireEvent.click(await screen.findByRole("button", { name: "Aggiornamento contabile non riuscito" }));
  expect(screen.getByText("Documenti potenzialmente sovrapposti: riepilogo da verificare")).toBeInTheDocument();
  expect(screen.queryByText(/aggiornata alle/)).toBeNull();
  expect(await screen.findByText("Costi contabilizzati")).toBeInTheDocument();
});

it("carica più di mille scritture prima di presentare i costi per conto", async () => {
  state.massivo = 1505;
  apri("riepilogo");
  expect((await screen.findAllByText(/60.200,00/)).length).toBeGreaterThan(0);
  expect(state.pagine).toEqual([[null, 1000], [506, 1000]]);
});

it("un errore nella seconda pagina non pubblica un totale parziale e il retry rilegge l'intero esercizio", async () => {
  state.massivo = 1505;
  state.paginaErrore = 506;
  apri("riepilogo");
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(screen.queryByText("Costi contabilizzati")).toBeNull();
  state.paginaErrore = null;
  fireEvent.click(screen.getByRole("button", { name: "Riprova caricamento" }));
  expect((await screen.findAllByText(/60.200,00/)).length).toBeGreaterThan(0);
  expect(state.pagine).toEqual([[null, 1000], [506, 1000], [null, 1000], [506, 1000]]);
});

it("se l'anno prima ha scritture ma non è chiuso, dice che i saldi iniziali mancano", async () => {
  state.scrittureAnnoPrima = 12;
  apri("scritture");
  fireEvent.click(await screen.findByRole("button", { name: /Mancano: Saldi iniziali/ }));
  expect(await screen.findByText(/Mancano i saldi iniziali del 2026: l'esercizio 2025 non è ancora chiuso/)).toBeInTheDocument();
  expect(screen.queryByText(/non ci sono scritture dell'anno prima/)).toBeNull();
});

it("se l'anno prima è vuoto, chiede di registrare i saldi a mano", async () => {
  state.scrittureAnnoPrima = 0;
  apri("scritture");
  fireEvent.click(await screen.findByRole("button", { name: /Mancano: Saldi iniziali/ }));
  expect(await screen.findByText(/non ci sono scritture dell'anno prima/)).toBeInTheDocument();
});

// 22/12/2026: «registra i saldi con una scrittura manuale» li contava fra gli incassi e l'avviso restava.
it("i saldi iniziali si registrano dal loro pulsante, solo sui conti del patrimonio", async () => {
  state.scrittureAnnoPrima = 0;
  apri("bilancio");
  fireEvent.click(await screen.findByRole("button", { name: /Mancano: Saldi iniziali/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Registra i saldi iniziali" }));
  const finestra = await screen.findByRole("dialog");
  expect(within(finestra).getByRole("heading", { name: "Saldi iniziali al 01/01/2026" })).toBeInTheDocument();
  // Data e causale non si scelgono: sono fisse.
  expect(within(finestra).queryByText("Causale")).toBeNull();
  expect(finestra.querySelector('input[type="date"]')).toBeNull();
});

it("il bilancio stampato senza saldi iniziali lo scrive sul foglio", async () => {
  state.scrittureAnnoPrima = 0;
  apri("bilancio");
  await screen.findByRole("button", { name: /Mancano: Saldi iniziali/ });
  await dalMenu("Stampa bilancio CEE");
  expect(await screen.findByTestId("stampa")).toHaveTextContent("Manca l'apertura dell'esercizio");
});

it("chi può solo leggere non vede pulsanti che gli darebbero errore", async () => {
  state.puoScrivere = false;
  state.manuale = true;
  state.scrittureAnnoPrima = 0;
  apri("scritture");
  expect(await screen.findByText(/Hai la sola consultazione/)).toBeInTheDocument();
  fireEvent.click(await screen.findByRole("button", { name: /Mancano: Saldi iniziali/ }));
  for (const nome of ["Nuova scrittura", "Aggiorna adesso", "Registra i saldi iniziali"]) expect(screen.queryByRole("button", { name: nome })).toBeNull();
  expect(screen.queryByRole("checkbox", { name: "Seleziona le scritture di questa pagina" })).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "Apri scrittura 4/2026" }));
  expect(screen.queryByRole("button", { name: "Modifica scrittura" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Elimina scrittura" })).toBeNull();
});

it("l'indirizzo che apre una scrittura nuova non la apre a chi può solo leggere", async () => {
  apri("scritture&nuova=scrittura");
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
  cleanup();
  state.puoScrivere = false;
  apri("scritture&nuova=scrittura");
  expect(await screen.findByText(/Hai la sola consultazione/)).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("se il permesso non risponde i pulsanti restano: decide il server", async () => {
  state.puoScrivere = null;
  apri("scritture");
  expect(await screen.findByRole("button", { name: "Aggiorna adesso" })).toBeInTheDocument();
  expect(screen.queryByText(/Hai la sola consultazione/)).toBeNull();
});

it("delega in sola lettura: le scritture si leggono e si esportano, senza comandi che il server rifiuterebbe", async () => {
  state.puoScrivere = false;
  {
    apri("scritture");
    expect(await screen.findByText("Fattura emessa F1")).toBeTruthy();
    for (const nome of ["Nuova scrittura", "Aggiorna adesso"]) expect(screen.queryByRole("button", { name: nome })).toBeNull();
    // La stampa c'è anche per chi può solo leggere.
    fireEvent.keyDown(screen.getByRole("button", { name: "Stampa ed esporta" }), { key: "Enter", code: "Enter" });
    expect(await screen.findByRole("menuitem", { name: /Stampa libro giornale/ })).toBeTruthy();
    cleanup();
    // Lo studio con delega operativa lavora come l'amministrazione.
    state.puoScrivere = true;
    apri("scritture");
    expect(await screen.findByRole("button", { name: "Nuova scrittura" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Aggiorna adesso" })).toBeTruthy();
  }
});
