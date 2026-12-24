/**
 * Programmazione, sulla pagina vera: chi è uscito dagli elenchi si vede e si toglie, una commessa chiusa si riconosce,
 * quello che la proposta lascia fuori si dice, un testo troppo lungo avvisa (PRG-06, 16, 17, 26 — 24/12/2026).
 *
 * La scheda diceva «Squadra · 2» e mostrava un nome solo: l'altro, disattivato nel Personale, restava in giornata senza
 * che si potesse togliere, e fermava pubblicazione e copie. La giornata la decide la prova; nomi e stati si leggono da
 * un PostgREST in memoria.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommessaGiorno, EsternoGiorno, Giornata, Intervento, MezzoGiorno, PersonaGiorno } from "@/lib/programmazione/giornata";

const s = vi.hoisted(() => ({ dati: {} as Record<string, unknown>, modifica: true, oggi: "2027-01-11" }));

vi.mock("@/contexts/AuthContext", () => {
  const auth = { user: { id: "admin" }, effectiveCompany: { id: "azienda" }, role: "company_admin" };
  return { useAuth: () => auth };
});
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ canViewOrders: true, canEditOrders: s.modifica, canViewCustomers: true, canViewTickets: true, isLoading: false, loadError: null as Error | null, solaLettura: false }),
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/hooks/useOperai", async (originale) => ({ ...(await originale<typeof import("@/hooks/useOperai")>()), oggiRoma: () => s.oggi }));
vi.mock("@/hooks/useProntezzaOperativa", () => ({ useProntezzaOperativa: () => ({ byOrder: {}, programmaConfermato: null as unknown, orderIdsConfermati: [] as string[], ordiniConfermati: {}, isPending: false, error: null as Error | null, refetch: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("@/test/helpers/postgrestFinto")).postgrestFinto.client }));
vi.mock("@/hooks/useProgrammazioneGiornata", async (originale) => ({
  ...(await originale<typeof import("@/hooks/useProgrammazioneGiornata")>()),
  useBozzaGiornata: () => s.dati,
  useGiornatePreparate: (_azienda: string, giorni: string[]) => giorni.map((giorno) => ({ giorno, giornata: null as Giornata | null, caricamento: false, errore: null as Error | null, versione: 0 })),
  useProposteGiorni: () => ({ data: {} }),
  useMeteoPunti: () => new Map(),
}));

import { postgrestFinto as db, type RigaFinta } from "@/test/helpers/postgrestFinto";
import ProgrammazioneGiornata from "@/components/programmazione/ProgrammazioneGiornata";

const G = "2027-01-12";
const lavoro = (x: Partial<Intervento> = {}): Intervento => ({
  id: "a", tipo: "commessa", orderId: "tigli", codice: "C-1", titolo: "Via Tigli", indirizzo: "Via Tigli 3, Milano", faseId: null, inizio: "08:00", fine: "17:00",
  persone: ["luca", "mario"], capoId: "luca", mezzi: ["furgone", "gru"], esterni: ["ponteggi"], note: null, ...x,
});
const persona = (id: string, nome: string, cognome: string): PersonaGiorno => ({ id, nome, cognome, colore: null, mansione: "Muratore", operaio: true, ruolo: "operaio", squadraId: null, previstoOrderId: null, assenza: null });
const LUCA = persona("luca", "Luca", "Rossi"), MARIO = persona("mario", "Mario", "Bianchi");
const FURGONE: MezzoGiorno = { id: "furgone", nome: "Furgone", targa: "AB123CD", orderId: null, attrezzatura: false };
const GRU: MezzoGiorno = { ...FURGONE, id: "gru", nome: "Gru", targa: null };
const PONTEGGI: EsternoGiorno = { id: "ponteggi", nome: "Ponteggi Sud", colore: null, telefono: null };
const TIGLI: CommessaGiorno = { id: "tigli", codice: "C-1", cliente: "Via Tigli", descrizione: null, indirizzo: null, inizio: null, dal: "2027-01-04", al: "2027-01-29", chiusa: false };

function dati(x: Record<string, unknown> = {}) {
  const interventi = (x.interventi as Intervento[] | undefined) ?? [lavoro()];
  s.dati = {
    config: null, caricamentoConfig: false, erroreConfig: false, propostaAttiva: false, suggerimenti: [], companyId: "azienda",
    giornata: { giorno: G, interventi }, persone: [LUCA], squadre: [], mezzi: [FURGONE], commesse: [TIGLI], esterni: [], merce: [], uscite: [], utenteDi: new Map(), capi: new Map(),
    caricamento: false, errore: null, daBozza: true, modificata: false, conAbilitazioni: false, conCosti: false, nelDatabase: true, condivisa: true, pubblicando: false,
    salvataggio: "salvato", erroreSalvataggio: null, erroreServer: null, fontiFerme: [], usciteNonLette: false, rilettura: false, puoAnnullare: false, puoRifare: false,
    server: { giorno: G, esiste: true, versione: 2, stato: "bozza", completa: true, interventi, utenti: {}, pubblicata_at: null, modificata_dopo: false },
    cantieriFuori: null, cantieriConclusi: [], elencoCompleto: true, elenchiInArrivo: false, aggiornaElenchi: vi.fn(async () => undefined),
    riprovaLetture: vi.fn(), riprova: vi.fn(), rileggi: vi.fn(), ricarica: vi.fn(), tieniLaMia: vi.fn(), cambia: vi.fn(), annulla: vi.fn(), rifai: vi.fn(), ricominciaDallaProposta: vi.fn(),
    pubblica: vi.fn(), leggiGiorno: vi.fn(async () => null), verificaAltriGiorni: vi.fn(async () => ({ versioni: { [G]: 2 }, problemi: [] })), salvaAltriGiorni: vi.fn(async () => ({ versioni: {} })), ...x,
  };
  return s.dati as Record<string, ReturnType<typeof vi.fn>>;
}
/** Che cosa resta dell'intervento dopo l'ultima modifica chiesta dalla pagina. */
const dopo = () => {
  const cambia = s.dati.cambia as ReturnType<typeof vi.fn>;
  return (cambia.mock.calls.at(-1)![0] as (g: Giornata) => Giornata)(s.dati.giornata as Giornata).interventi[0];
};

let client: QueryClient;
const albero = (vista: string) => (
  <QueryClientProvider client={client}><MemoryRouter initialEntries={[`/azienda/ordini?tab=programmazione&giorno=${G}&vista_programmazione=${vista}`]}><ProgrammazioneGiornata /></MemoryRouter></QueryClientProvider>
);
const pagina = (vista = "lavagna") => render(albero(vista));
const carta = (nome = "Via Tigli") => screen.getByRole("article", { name: nome });

const profilo = (x: RigaFinta = {}): RigaFinta => ({ id: "mario", company_id: "azienda", nome: "Mario", cognome: "Bianchi", attivo: false, colore_avatar: null, mansione: "Carpentiere", ...x });
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  s.modifica = true; s.oggi = "2027-01-11";
  db.azzera();
  db.funzioni = { programmazione_nota: { testo: "", versione: 0 } };
  db.tabelle = {
    hr_profili: [profilo()],
    mezzi: [{ id: "gru", company_id: "azienda", nome: "Gru a torre", targa: null, classe: "mezzo", deleted_at: "2027-01-08T10:00:00Z" }],
    external_teams: [{ id: "ponteggi", company_id: "azienda", name: "Ponteggi Sud", color: null, is_active: false }],
  };
  dati();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => { cleanup(); client.clear(); vi.restoreAllMocks(); });

describe("chi non è più in elenco resta visibile e si può togliere (PRG-17)", () => {
  it("sulla scheda: tanti nomi quanti se ne contano, col motivo", async () => {
    pagina();
    expect(await screen.findByText("non più attivo")).toBeVisible();
    const c = within(carta());
    expect(c.getByText(/Squadra · 2/)).toBeVisible();
    expect(c.getByText("Luca Rossi")).toBeVisible();
    expect(c.getByText("Mario Bianchi")).toBeVisible();
    expect(c.getByText("Gru a torre")).toBeVisible();
    expect(c.getByText("non più in uso")).toBeVisible();
    expect(c.getByText("Ponteggi Sud")).toBeVisible();
    expect(c.getByText("non più attiva")).toBeVisible();
    // Chi c'è ancora non ha etichette, e la scheda dice che c'è qualcosa da sistemare.
    expect(c.getAllByText(/^non più/)).toHaveLength(3);
    expect(c.getByText("Problema")).toBeVisible();
  });

  it("si toglie dalla scheda, uno per uno, senza toccare gli altri", async () => {
    pagina();
    await screen.findByText("non più attivo");
    fireEvent.click(within(carta()).getByRole("button", { name: "Togli Mario Bianchi" }));
    expect(dopo()).toMatchObject({ persone: ["luca"], mezzi: ["furgone", "gru"], esterni: ["ponteggi"], capoId: "luca" });
    fireEvent.click(within(carta()).getByRole("button", { name: "Togli Gru a torre" }));
    expect(dopo()).toMatchObject({ persone: ["luca", "mario"], mezzi: ["furgone"] });
    fireEvent.click(within(carta()).getByRole("button", { name: "Togli Ponteggi Sud" }));
    expect(dopo()).toMatchObject({ persone: ["luca", "mario"], esterni: [] });
  });

  it("nel riepilogo del lavoro e nella finestra di modifica, dove si toglie", async () => {
    pagina();
    await screen.findByText("non più attivo");
    fireEvent.click(within(carta()).getByRole("button", { name: "Dettagli Via Tigli" }));
    const riepilogo = within(await screen.findByRole("dialog"));
    expect(riepilogo.getByText("Mario Bianchi")).toBeVisible();
    expect(riepilogo.getByText("· non più attivo")).toBeVisible();
    expect(riepilogo.getByText(/Gru a torre \(non più in uso\)/)).toBeVisible();
    fireEvent.click(riepilogo.getByRole("button", { name: /Modifica/ }));
    const riga = (nome: string) => within(screen.getByText(nome, { selector: "[role=dialog] li *" }).closest<HTMLElement>("li")!);
    await screen.findByText("Cosa sapere");
    expect(riga("Mario Bianchi").getByText("non più attivo")).toBeVisible();
    expect(riga("Ponteggi Sud").getByText("non più attiva")).toBeVisible();
    // Un capocantiere che non c'è più non si nomina.
    expect(riga("Mario Bianchi").queryByRole("button", { name: "Fai capocantiere" })).toBeNull();
    expect(riga("Luca Rossi").getByRole("button", { name: "Togli capocantiere" })).toBeVisible();
    fireEvent.click(riga("Mario Bianchi").getByRole("button", { name: "Togli dall'intervento" }));
    expect(dopo().persone).toEqual(["luca"]);
  });

  it.each([["mario", 0], ["luca", 1]])("capocantiere della commessa si propone solo chi c'è ancora (capo del giorno: %s)", async (capoId, quante) => {
    dati({ interventi: [lavoro({ capoId })] });
    pagina();
    await screen.findByText("non più attivo");
    fireEvent.keyDown(within(carta()).getByRole("button", { name: "Azioni Via Tigli" }), { key: "Enter" });
    await screen.findByRole("menu");
    expect(screen.queryAllByRole("menuitem", { name: /capocantiere della commessa/ })).toHaveLength(quante);
  });

  it("nella vista per persona compare con i suoi impegni", async () => {
    pagina("persone");
    expect(await screen.findByText("non più attivo")).toBeVisible();
    expect(screen.getByText("Mario Bianchi")).toBeVisible();
  });

  it("il nome non si può leggere (il personale lo vede solo chi lo amministra): si toglie lo stesso", async () => {
    db.tabelle.hr_profili = [];
    pagina();
    expect(await screen.findByText("non più attivo")).toBeVisible();
    fireEvent.click(within(carta()).getByRole("button", { name: "Togli Persona" }));
    expect(dopo().persone).toEqual(["luca"]);
  });

  it("chi pubblica legge chi va tolto, e finché c'è non si pubblica", async () => {
    dati({ config: { attiva: true, origine: "manuale", organizzazione: "schede", nascosti: [] }, interventi: [lavoro({ mezzi: ["furgone"], esterni: [] })] });
    pagina();
    await screen.findByText("non più attivo");
    fireEvent.click(screen.getAllByRole("button", { name: /Pubblica/ })[0]);
    const pannello = within(await screen.findByRole("dialog"));
    const riga = (await pannello.findByText(/Via Tigli · Mario Bianchi \(non più attivo\)/)).closest("li");
    expect(riga).toHaveTextContent("Bloccante");
    await waitFor(() => expect(pannello.queryByText(/Attendo salvataggio/)).toBeNull());
    for (const b of pannello.getAllByRole("button", { name: /^Pubblica/ })) expect(b).toBeDisabled();
  });

  it("chi può solo leggere lo vede, senza pulsanti", async () => {
    s.modifica = false;
    pagina();
    expect(await screen.findByText("non più attivo")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Togli Mario Bianchi" })).toBeNull();
  });
});

describe("«non più attivo» si dice solo quando si sa", () => {
  const motivo = async (testo: string) => {
    pagina();
    expect(await screen.findByText(testo)).toBeVisible();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.getByText(testo)).toBeVisible();
    expect(screen.queryByText("non più attivo")).toBeNull();
    // Qualunque sia il motivo, si può togliere.
    expect(within(carta()).getByRole("button", { name: /^Togli (Mario Bianchi|Persona)$/ })).toBeVisible();
  };
  beforeEach(() => dati({ interventi: [lavoro({ mezzi: [], esterni: [] })] }));

  it("l'elenco del personale non risponde: «da verificare»", async () => {
    db.tabelle.hr_profili = [];
    dati({ interventi: [lavoro({ mezzi: [], esterni: [] })], fontiFerme: ["persone"] });
    await motivo("da verificare");
  });
  it("nel Personale risulta attivo (aggiunto adesso da un collega): «da verificare»", async () => {
    db.tabelle.hr_profili = [profilo({ attivo: true })];
    await motivo("da verificare");
  });
  it("la lettura del nome cade: «da verificare»", async () => {
    db.rotte.hr_profili = "rete";
    await motivo("da verificare");
  });
  it("chi vede solo gli operai del giorno non può sapere degli altri: «non nel tuo elenco»", async () => {
    db.tabelle.hr_profili = [];
    dati({ interventi: [lavoro({ mezzi: [], esterni: [] })], elencoCompleto: false });
    await motivo("non nel tuo elenco");
  });
  it("prima di dirlo si rileggono gli elenchi, e chi intanto è arrivato torna una persona come le altre", async () => {
    const d = dati({ interventi: [lavoro({ mezzi: [], esterni: [] })] });
    const vista = pagina();
    await screen.findByText("non più attivo");
    expect(d.aggiornaElenchi).toHaveBeenCalledTimes(1);
    s.dati = { ...s.dati, persone: [LUCA, MARIO] };
    vista.rerender(albero("lavagna"));
    expect(screen.queryByText("non più attivo")).toBeNull();
    expect(within(carta()).getByRole("button", { name: "Fai capo Mario Bianchi" })).toBeVisible();
  });
  it("finché gli elenchi arrivano non si legge e non si dice niente", async () => {
    dati({ elenchiInArrivo: true });
    pagina();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.queryByText(/non più/)).toBeNull();
    expect(db.lette("hr_profili")).toHaveLength(0);
  });
  it("se ci sono tutti non parte nessuna lettura in più", async () => {
    dati({ persone: [LUCA, MARIO], mezzi: [FURGONE, GRU], esterni: [PONTEGGI] });
    pagina();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(["hr_profili", "mezzi", "external_teams", "orders"].flatMap((t) => db.lette(t))).toHaveLength(0);
    expect(within(carta()).queryByText("Problema")).toBeNull();
  });
});

describe("una commessa chiusa dopo aver preparato la giornata (PRG-06)", () => {
  const chiusa = { id: "tigli", company_id: "azienda", deleted_at: null, order_code: "C-1", status: "confermato", current_status_id: "completata", fulfillment_status: "not_started", work_start_date: "2027-01-04", work_end_date: "2027-01-08", work_lat: null, work_lng: null } as RigaFinta;
  const prepara = (x: Partial<Intervento> = {}) => dati({ interventi: [lavoro({ persone: ["luca"], mezzi: [], esterni: [], ...x })], commesse: [] });
  beforeEach(() => {
    db.tabelle.order_statuses = [
      { id: "in-corso", company_id: "azienda", position: 1, is_support_phase: false }, { id: "completata", company_id: "azienda", position: 2, is_support_phase: false },
    ];
    db.tabelle.orders = [chiusa];
    prepara();
  });

  it("la scheda resta, con scritto che è chiusa: niente ritardi né ripetizioni fino a fine lavori", async () => {
    pagina();
    expect(await within(carta()).findByText("Commessa chiusa")).toBeVisible();
    expect(within(carta()).queryByText(/Oltre la fine/)).toBeNull();
    expect(within(carta()).queryByRole("button", { name: /fine lavori/ })).toBeNull();
  });
  it("la stessa commessa ancora aperta: nessuna etichetta, e il ritardo si dice", async () => {
    db.tabelle.orders = [{ ...chiusa, current_status_id: "in-corso" }];
    pagina();
    expect(await within(carta()).findByText(/Oltre la fine di 4 gg/)).toBeVisible();
    expect(within(carta()).queryByText("Commessa chiusa")).toBeNull();
  });
  it("in un giorno passato non si dice: allora il cantiere era aperto", async () => {
    s.oggi = "2027-01-20";
    pagina();
    await waitFor(() => expect(db.lette("orders")).toHaveLength(1));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(within(carta()).queryByText("Commessa chiusa")).toBeNull();
  });
  it("un'assistenza su un cantiere finito è normale: nessuna etichetta e nessun ritardo", async () => {
    prepara({ tipo: "manutenzione" });
    pagina();
    await waitFor(() => expect(db.lette("orders")).toHaveLength(1));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(within(carta()).queryByText("Commessa chiusa")).toBeNull();
    expect(within(carta()).queryByText(/Oltre la fine/)).toBeNull();
  });
});

describe("che cosa la proposta ha lasciato fuori (PRG-16)", () => {
  it("quanti cantieri mancano, e da lì si cercano", async () => {
    dati({ cantieriFuori: { quanti: 140 } });
    db.tabelle.orders = [];
    pagina();
    const avviso = screen.getByText(/Altri 140 cantieri aperti non sono nella proposta/);
    fireEvent.click(within(avviso).getByRole("button", { name: "Cerca e aggiungi" }));
    expect(await screen.findByRole("textbox", { name: "Cerca cantiere da programmare" })).toBeVisible();
  });
  it("chi può solo leggere sa che mancano, senza un pulsante che non può usare", () => {
    s.modifica = false;
    dati({ cantieriFuori: { quanti: null } });
    pagina();
    expect(screen.getByText(/Altri cantieri aperti non sono nella proposta/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Cerca e aggiungi" })).toBeNull();
  });
  it("i cantieri che ci si aspettava ma sono conclusi si nominano", () => {
    dati({ cantieriConclusi: ["Rossi", "Olmi srl"] });
    pagina();
    expect(screen.getByText(/2 cantieri previsti per questo giorno risultano conclusi o annullati, quindi non sono proposti: Rossi, Olmi srl\./)).toBeVisible();
  });
  it("quando non manca niente non si dice niente", () => {
    pagina();
    expect(screen.queryByText(/nella proposta|risulta(no)? conclus/)).toBeNull();
  });
});

describe("copia la settimana", () => {
  it("le commesse chiuse degli altri giorni restano fuori, anche se nel giorno aperto non ci sono", async () => {
    const LUNEDI = "2027-01-11";
    db.tabelle.order_statuses = [{ id: "in-corso", company_id: "azienda", position: 1, is_support_phase: false }, { id: "completata", company_id: "azienda", position: 2, is_support_phase: false }];
    db.tabelle.orders = [
      { id: "olmi", company_id: "azienda", deleted_at: null, order_code: "C-2", status: "confermato", current_status_id: "completata", fulfillment_status: null, work_start_date: null, work_end_date: null },
      { id: "faggi", company_id: "azienda", deleted_at: null, order_code: "C-3", status: "confermato", current_status_id: "in-corso", fulfillment_status: null, work_start_date: null, work_end_date: null },
    ];
    const semplice = (id: string, orderId: string, titolo: string) => lavoro({ id, orderId, titolo, persone: ["luca"], mezzi: [], esterni: [] });
    const d = dati({
      interventi: [semplice("a", "tigli", "Via Tigli")],
      leggiGiorno: vi.fn(async (giorno: string) => giorno === LUNEDI ? { giorno, versione: 1, interventi: [semplice("o", "olmi", "Via Olmi"), semplice("f", "faggi", "Via Faggi")] } : null),
    });
    pagina();
    fireEvent.keyDown(screen.getByRole("button", { name: "Altre azioni", hidden: true }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Copia la settimana…" }));
    expect(await screen.findByText("1 intervento · 1 finito")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Copia 2 giorni" }));
    await waitFor(() => expect(d.salvaAltriGiorni).toHaveBeenCalledTimes(1));
    const [copie] = d.salvaAltriGiorni.mock.calls[0] as [Giornata[]];
    expect(copie.map((g) => [g.giorno, g.interventi.map((i) => i.titolo)])).toEqual([["2027-01-18", ["Via Faggi"]], ["2027-01-19", ["Via Tigli"]]]);
  });
});

describe("un testo più lungo di quello che si salva (PRG-26)", () => {
  const LUNGA = "Portare la scala e avvisare il portiere. ".repeat(40).slice(0, 1500);

  it("nota incollata sulla scheda: si dice quanto si perde, prima di uscire dal campo", () => {
    dati({ interventi: [lavoro({ persone: ["luca"], mezzi: [], esterni: [] })] });
    pagina();
    fireEvent.click(within(carta()).getByRole("button", { name: "Aggiungi una nota" }));
    const campo = within(carta()).getByRole("textbox", { name: "Nota per la squadra" });
    fireEvent.change(campo, { target: { value: LUNGA } });
    expect(within(carta()).getByRole("status")).toHaveTextContent("Testo troppo lungo: gli ultimi 500 caratteri non si salvano.");
    // Il testo resta tutto lì, da accorciare: non sparisce mentre si incolla.
    expect(campo).toHaveValue(LUNGA);
    expect(s.dati.cambia).not.toHaveBeenCalled();
    fireEvent.change(campo, { target: { value: "Chiavi dal portiere" } });
    expect(within(carta()).queryByRole("status")).toBeNull();
  });

  it("il titolo di un'attività: il limite è più corto", async () => {
    pagina();
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi alla giornata" }));
    fireEvent.click(await screen.findByRole("button", { name: "Altre attività" }));
    const campo = screen.getByRole("textbox", { name: "Descrivi l’attività" });
    fireEvent.change(campo, { target: { value: "t".repeat(400) } });
    expect(screen.getByText("Testo troppo lungo: gli ultimi 100 caratteri non si salvano.")).toBeVisible();
    expect(campo).toHaveValue("t".repeat(400));
  });
});
