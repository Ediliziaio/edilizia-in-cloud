/**
 * Programmazione: quello che la pagina dice è vero (PRG-03, 04, 09, 11, 12, 18 — 24/12/2026).
 *
 * «Giornata salvata» su una proposta mai salvata, «serve il permesso» quando mancava la rete, giorni già preparati
 * già spuntati per essere sostituiti: qui si controlla la pagina vera, con i dati del giorno decisi dalla prova.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { giorniLavorativiDopo, type Giornata, type Intervento } from "@/lib/programmazione/giornata";
import type { EsitoCopia } from "@/components/programmazione/ChiRestaFuori";

type Letto = { giornata: Giornata | null; caricamento: boolean; errore: Error | null; versione: number };
const s = vi.hoisted(() => ({ dati: {} as Record<string, unknown>, giorni: {} as Record<string, unknown> }));

vi.mock("@/contexts/AuthContext", () => {
  const auth = { user: { id: "admin" }, effectiveCompany: { id: "azienda" }, role: "company_admin" };
  return { useAuth: () => auth };
});
vi.mock("@/hooks/usePermissions", () => {
  const permessi = { canViewOrders: true, canEditOrders: true, canViewTickets: true, isLoading: false, loadError: null as Error | null, solaLettura: false };
  return { usePermissions: () => permessi };
});
vi.mock("@/hooks/useProntezzaOperativa", () => ({ useProntezzaOperativa: () => ({ byOrder: {}, programmaConfermato: null as unknown, orderIdsConfermati: [] as string[], ordiniConfermati: {}, isPending: false, error: null as Error | null, refetch: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = new Proxy({}, { get: (_x, k) => k === "then" ? (ok: (x: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok) : () => q });
  return { supabase: { rpc: () => q, from: () => q } };
});
vi.mock("@/hooks/useProgrammazioneGiornata", async (originale) => ({
  ...(await originale<typeof import("@/hooks/useProgrammazioneGiornata")>()),
  useBozzaGiornata: () => s.dati,
  useGiornatePreparate: (_azienda: string, giorni: string[]) => giorni.map((giorno) => ({ giorno, ...((s.giorni[giorno] as Letto | undefined) ?? { giornata: null, caricamento: false, errore: null, versione: 0 }) })),
  useProposteGiorni: () => ({ data: {} }),
  useMeteoPunti: () => new Map(),
}));

import ProgrammazioneGiornata, { RipetiGiorni } from "@/components/programmazione/ProgrammazioneGiornata";

const G = "2027-01-12";
const DOPO = "2027-01-13";
const lavoro = (x: Partial<Intervento> & { id: string }): Intervento => ({ tipo: "commessa", orderId: "tigli", codice: "C-1", titolo: "Via Tigli", indirizzo: null, faseId: null, inizio: null, fine: null, persone: [], capoId: null, mezzi: [], note: null, ...x });
const MATTINA = lavoro({ id: "a", inizio: "08:00", fine: "12:00" });
const POMERIGGIO = lavoro({ id: "b", inizio: "13:00", fine: "17:00" });
const server = (x: Record<string, unknown> = {}) => ({ giorno: G, esiste: true, versione: 2, stato: "bozza", completa: true, interventi: [MATTINA, POMERIGGIO], utenti: {}, pubblicata_at: null as string | null, modificata_dopo: false, ...x });
const RETE = Object.assign(new Error("TypeError: Failed to fetch"), { code: "" });
const NEGATO = Object.assign(new Error("permission denied"), { code: "42501" });

function dati(x: Record<string, unknown> = {}) {
  s.dati = {
    config: null, caricamentoConfig: false, erroreConfig: false, propostaAttiva: false, suggerimenti: [], companyId: "azienda",
    giornata: { giorno: G, interventi: [MATTINA, POMERIGGIO] }, persone: [], squadre: [], mezzi: [], commesse: [], esterni: [], merce: [], uscite: [], utenteDi: new Map(), capi: new Map(),
    caricamento: false, errore: null, daBozza: true, modificata: false, conAbilitazioni: false, conCosti: false, nelDatabase: true, condivisa: true, pubblicando: false,
    salvataggio: "salvato", erroreSalvataggio: null, server: server(), erroreServer: null, fontiFerme: [], usciteNonLette: false, rilettura: false, puoAnnullare: false, puoRifare: false,
    riprovaLetture: vi.fn(), riprova: vi.fn(), rileggi: vi.fn(), ricarica: vi.fn(), tieniLaMia: vi.fn(async () => undefined), cambia: vi.fn(), annulla: vi.fn(), rifai: vi.fn(), ricominciaDallaProposta: vi.fn(),
    pubblica: vi.fn(), leggiGiorno: vi.fn(async () => null), verificaAltriGiorni: vi.fn(), salvaAltriGiorni: vi.fn(async () => ({ versioni: {} })), ...x,
  };
  return s.dati as Record<string, ReturnType<typeof vi.fn>>;
}

let client: QueryClient;
const pagina = () => render(
  <QueryClientProvider client={client}><MemoryRouter initialEntries={[`/azienda/ordini?tab=programmazione&giorno=${G}&vista_programmazione=lavagna`]}><ProgrammazioneGiornata /></MemoryRouter></QueryClientProvider>,
);
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); s.giorni = {}; dati(); client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); });
afterEach(() => { cleanup(); client.clear(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("persone o cantieri che non si leggono", () => {
  it("errore di rete: il testo non parla di permessi e «Riprova» rilegge", () => {
    const d = dati({ errore: RETE, giornata: null });
    pagina();
    const avviso = screen.getByRole("alert");
    expect(avviso).toHaveTextContent("Connessione assente o troppo debole");
    expect(avviso).not.toHaveTextContent(/permess/i);
    fireEvent.click(within(avviso).getByRole("button", { name: "Riprova" }));
    expect(d.riprovaLetture).toHaveBeenCalledTimes(1);
  });
  it("permesso che manca: lo dice, e non offre di riprovare", () => {
    dati({ errore: NEGATO, giornata: null });
    pagina();
    expect(screen.getByRole("alert")).toHaveTextContent("«Operai»");
    expect(screen.queryByRole("button", { name: "Riprova" })).toBeNull();
  });
});

describe("una fonte che non risponde", () => {
  it("si nomina sopra la giornata, che resta a schermo", () => {
    const d = dati({ fontiFerme: ["sopralluoghi", "mezzi"] });
    pagina();
    const avviso = screen.getByText(/Non riesco a leggere sopralluoghi e mezzi: quello che vedi può essere incompleto/);
    expect(screen.getByRole("region", { name: "Lavagna del giorno" })).toBeVisible();
    fireEvent.click(within(avviso.parentElement!).getByRole("button", { name: "Riprova" }));
    expect(d.riprovaLetture).toHaveBeenCalledTimes(1);
  });
  it("quando rispondono tutte non c'è nessun avviso", () => {
    pagina();
    expect(screen.queryByText(/Non riesco a leggere/)).toBeNull();
  });
  it("un'uscita arrivata dopo le mie modifiche si offre anche se la giornata è già salvata", () => {
    dati({ daBozza: false, modificata: true, uscite: [{ id: "sop-1", tipo: "sopralluogo", titolo: "Rossi", codice: null, indirizzo: null, punto: null, inizio: null, fine: null, persone: [], note: null, orderId: null }] });
    pagina();
    fireEvent.click(screen.getByRole("button", { name: "1 assistenza o sopralluogo non ancora nella giornata" }));
    expect(screen.getByText(/Le assegnazioni già preparate restano conservate/)).toBeVisible();
    expect(within(screen.getByRole("dialog")).getByRole("listitem")).toHaveTextContent("Rossi");
  });
});

describe("che cosa è salvato davvero", () => {
  const frase = () => screen.queryByText(/Giornata salvata/);

  it("giornata nuova: la scritta non è «salvata»", () => {
    dati({ server: server({ esiste: false, versione: 0, interventi: [] }), daBozza: false });
    pagina();
    expect(screen.getByText("Proposta, non ancora salvata")).toBeVisible();
    expect(frase()).toBeNull();
  });
  it.each<[string, Record<string, unknown>, string]>([
    ["giorno senza lavori", { giornata: { giorno: G, interventi: [] }, daBozza: false, server: server({ esiste: false, interventi: [] }) }, "Giornata vuota, non ancora salvata"],
    ["bozza rimasta in questo browser", { server: server({ esiste: false, interventi: [] }) }, "Bozza di questo browser, non ancora salvata"],
    ["fissata in parte e completata a schermo", { server: server({ completa: false, interventi: [MATTINA] }) }, "Preparata in parte: il resto è una proposta, non ancora salvata"],
    ["salvata senza sopralluoghi", { server: server({ completa: false }), modificata: true, usciteNonLette: true }, "Salvata, ma incompleta: mancano sopralluoghi o assistenze"],
  ])("%s", (_nome, x, testo) => {
    dati(x);
    pagina();
    expect(screen.getByText(testo)).toBeVisible();
    expect(frase()).toBeNull();
  });
  it("salvata davvero: lo dice", () => { pagina(); expect(frase()).toBeVisible(); });
  it("pubblicata in parte: non dice che gli operai vedono tutto", () => {
    dati({ server: server({ completa: false, interventi: [MATTINA], stato: "pubblicata", pubblicata_at: "2027-01-11T17:00:00Z" }) });
    pagina();
    expect(screen.getByText(/gli operai vedono solo la parte salvata/)).toBeVisible();
    expect(screen.queryByText(/gli operai la vedono nell'app/)).toBeNull();
  });
  it("mentre legge non dice né salvata né «si attiva con la migrazione»", () => {
    dati({ caricamento: true, giornata: null, nelDatabase: false, server: null });
    pagina();
    expect(frase()).toBeNull();
    expect(screen.queryByText(/migrazione/)).toBeNull();
  });

  it("caduta la rete: si riprova da soli, e c'è «Riprova ora»", () => {
    const d = dati({ salvataggio: "errore", erroreSalvataggio: RETE });
    pagina();
    expect(screen.getByText("Non salvato: manca la connessione. Riprovo da solo appena torna.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Riprova ora" }));
    expect(d.riprova).toHaveBeenCalledTimes(1);
  });
  it("permesso negato: il motivo del server, senza promettere un nuovo tentativo", () => {
    dati({ salvataggio: "errore", erroreSalvataggio: Object.assign(new Error("Non hai il permesso di modificare la programmazione."), { code: "42501" }) });
    pagina();
    expect(screen.getByText("Non salvato. Non hai il permesso di modificare la programmazione.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Riprova ora" })).toBeNull();
  });
  it("modifiche di una visita precedente: si possono salvare senza toccare niente", () => {
    const d = dati({ salvataggio: "errore" });
    pagina();
    expect(screen.getByText(/rimaste in questo browser/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Salva ora" }));
    expect(d.riprova).toHaveBeenCalledTimes(1);
  });
  it("giornata che non si legge: «Riprova» rilegge e non butta via niente, anche da «Pubblica»", () => {
    const d = dati({ erroreServer: RETE, nelDatabase: false, server: null });
    const errore = vi.spyOn(toast, "error");
    pagina();
    fireEvent.click(within(screen.getByText(/Non riesco a leggere la giornata salvata/).parentElement!).getByRole("button", { name: "Riprova" }));
    expect(d.rileggi).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Pubblica" }));
    expect(d.pubblica).not.toHaveBeenCalled();
    (errore.mock.calls[0][1]!.action as unknown as { onClick: () => void }).onClick();
    expect(d.rileggi).toHaveBeenCalledTimes(2);
    expect(d.ricarica).not.toHaveBeenCalled();
  });
  it("col conflitto si sceglie sempre, anche se la rilettura non riesce", () => {
    dati({ salvataggio: "conflitto", erroreSalvataggio: { code: "PT409" }, erroreServer: RETE, nelDatabase: false });
    pagina();
    expect(screen.getByRole("button", { name: "Ricarica la sua versione" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Tieni la mia" })).toBeVisible();
  });
});

describe("il promemoria della sera", () => {
  const alleSei = () => vi.useFakeTimers({ now: new Date("2027-01-11T17:00:00Z"), toFake: ["Date"] });
  it("una proposta non salvata non è «pronta»", () => {
    alleSei();
    dati({ server: server({ esiste: false, versione: 0, interventi: [] }), daBozza: false });
    pagina();
    expect(screen.getByText(/Per domani c'è solo una proposta, non ancora salvata/)).toBeVisible();
    expect(screen.queryByText(/Domani è pronto/)).toBeNull();
  });
  it("salvata e non pubblicata: resta il promemoria di sempre", () => {
    alleSei();
    pagina();
    expect(screen.getByText(/Domani è pronto ma non è pubblicato/)).toBeVisible();
  });
});

describe("porta al giorno dopo", () => {
  const porta = async () => {
    pagina();
    fireEvent.keyDown(screen.getByRole("button", { name: /^Prepara/, hidden: true }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Porta al giorno dopo…" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Porta 2 a/ }));
  };
  it("due lavori sulla stessa commessa arrivano entrambi, con la versione letta", async () => {
    const riuscito = vi.spyOn(toast, "success");
    const gia = lavoro({ id: "x", orderId: "olmi", titolo: "Via Olmi" });
    const d = dati({ leggiGiorno: vi.fn(async () => ({ giorno: DOPO, interventi: [gia], parziale: false, versione: 7 })) });
    await porta();
    await waitFor(() => expect(d.salvaAltriGiorni).toHaveBeenCalledTimes(1));
    const [[giornata], opzioni] = d.salvaAltriGiorni.mock.calls[0] as [[Giornata], unknown];
    expect(giornata.giorno).toBe(DOPO);
    expect(giornata.interventi.map((i) => `${i.titolo} ${i.inizio ?? ""}`.trim()).sort()).toEqual(["Via Olmi", "Via Tigli 08:00", "Via Tigli 13:00"]);
    expect(giornata).not.toHaveProperty("versione");
    expect(opzioni).toEqual({ versioni: { [DOPO]: 7 } });
    await waitFor(() => expect(riuscito).toHaveBeenCalledWith("2 interventi portati al giorno dopo", expect.objectContaining({ description: undefined })));
  });
  it("quelli che c'erano già si contano a parte", async () => {
    const riuscito = vi.spyOn(toast, "success");
    dati({ leggiGiorno: vi.fn(async () => ({ giorno: DOPO, interventi: [{ ...MATTINA, id: "x" }], parziale: false, versione: 7 })) });
    await porta();
    await waitFor(() => expect(riuscito).toHaveBeenCalledWith("2 interventi portati al giorno dopo", expect.objectContaining({ description: "Uno c'era già ed è stato aggiornato." })));
  });
  it("il giorno dopo non si legge: non si scrive niente e l'avviso è in italiano", async () => {
    const errore = vi.spyOn(toast, "error");
    const d = dati({ leggiGiorno: vi.fn(async () => { throw RETE; }) });
    await porta();
    await waitFor(() => expect(errore).toHaveBeenCalledWith("Non riuscito", { description: "Connessione assente: riprova appena torna la rete." }));
    expect(d.salvaAltriGiorni).not.toHaveBeenCalled();
  });
});

describe("ripeti nei prossimi giorni", () => {
  const giorni = giorniLavorativiDopo(G, 10);
  const pronta = (giorno: string, versione: number): Letto => ({ giornata: { giorno, interventi: [MATTINA] }, caricamento: false, errore: null, versione });
  const ferma: Letto = { giornata: null, caricamento: false, errore: new Error("Failed to fetch"), versione: 0 };
  const inLettura: Letto = { giornata: null, caricamento: true, errore: null, versione: 0 };
  const salva = vi.fn(async (giornate: Giornata[], _v: Record<string, number>): Promise<EsitoCopia | null> => ({ giornate, fuori: [], restano: [] }));
  const albero = () => (
    <QueryClientProvider client={client}>
      <RipetiGiorni aperto onChiudi={vi.fn()} giornata={{ giorno: G, interventi: [MATTINA] }} companyId="azienda" nelDatabase salva={salva} onFatto={vi.fn()} />
    </QueryClientProvider>
  );
  const spunte = () => screen.getAllByRole("checkbox").map((x) => (x as HTMLInputElement).checked);
  const conferma = () => screen.getByRole("button", { name: /^(Copia su|Leggo i giorni)/ });
  beforeEach(() => salva.mockClear());

  it("i giorni già preparati non sono già spuntati, e «Prossimi 5» li salta", () => {
    s.giorni = { [giorni[1]]: pronta(giorni[1], 4) };
    render(albero());
    expect(spunte().slice(0, 5)).toEqual([true, false, true, true, false]);
    expect(screen.getAllByText("già preparato")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Prossimi 5" }));
    expect(spunte().slice(0, 6)).toEqual([true, false, true, true, true, false]);
    expect(screen.queryByText(/verrà sostituito/)).toBeNull();
  });

  it("chi vuole sostituirne uno lo spunta a mano: è avvisato, e parte con la versione letta", async () => {
    s.giorni = { [giorni[1]]: pronta(giorni[1], 4) };
    render(albero());
    fireEvent.click(screen.getByRole("button", { name: "Nessuno" }));
    fireEvent.click(screen.getAllByRole("checkbox")[1]);
    expect(screen.getByText("Un giorno è già preparato e verrà sostituito.")).toBeVisible();
    fireEvent.click(conferma());
    await waitFor(() => expect(salva).toHaveBeenCalledTimes(1));
    expect(salva.mock.calls[0][0].map((g) => g.giorno)).toEqual([giorni[1]]);
    expect(salva.mock.calls[0][1]).toEqual({ [giorni[1]]: 4 });
  });

  it("la copia non parte: l'avviso è in italiano, le scelte restano e si può riprovare", async () => {
    const errore = vi.spyOn(toast, "error");
    salva.mockRejectedValueOnce(RETE);
    render(albero());
    fireEvent.click(conferma());
    await waitFor(() => expect(errore).toHaveBeenCalledWith("Copia non riuscita", { description: "Connessione assente: riprova appena torna la rete." }));
    expect(spunte().slice(0, 5)).toEqual([true, true, true, true, false]);
    expect(conferma()).toBeEnabled();
  });

  it("lettura fallita: conferma spenta", () => {
    s.giorni = Object.fromEntries(giorni.map((g) => [g, ferma]));
    render(albero());
    expect(conferma()).toBeDisabled();
    expect(spunte().some(Boolean)).toBe(false);
    for (const x of screen.getAllByRole("checkbox")) expect(x).toBeDisabled();
    const rilegge = vi.spyOn(client, "invalidateQueries");
    const avviso = screen.getByRole("alert");
    expect(avviso).toHaveTextContent("10 giorni non si leggono");
    fireEvent.click(within(avviso).getByRole("button", { name: "Riprova" }));
    expect(rilegge).toHaveBeenCalledTimes(10);
  });

  it("finché legge non si conferma; quando ha letto propone i giorni liberi", () => {
    s.giorni = Object.fromEntries(giorni.map((g) => [g, inLettura]));
    const vista = render(albero());
    expect(conferma()).toBeDisabled();
    expect(spunte().some(Boolean)).toBe(false);
    s.giorni = { [giorni[0]]: pronta(giorni[0], 1) };
    vista.rerender(albero());
    expect(spunte().slice(0, 5)).toEqual([false, true, true, true, false]);
    expect(conferma()).toBeEnabled();
    // La rilettura di ogni minuto non spegne e non rimescola niente.
    s.giorni = Object.fromEntries(giorni.map((g) => [g, inLettura]));
    vista.rerender(albero());
    expect(spunte().slice(0, 5)).toEqual([false, true, true, true, false]);
    expect(conferma()).toBeEnabled();
  });

  it("un collega prepara un giorno mentre la finestra è aperta: quello si toglie da solo", () => {
    const vista = render(albero());
    expect(spunte()[2]).toBe(true);
    s.giorni = { [giorni[2]]: pronta(giorni[2], 1) };
    vista.rerender(albero());
    expect(spunte().slice(0, 4)).toEqual([true, true, false, true]);
  });
});
