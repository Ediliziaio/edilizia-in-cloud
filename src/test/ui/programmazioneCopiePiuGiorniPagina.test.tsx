/**
 * Programmazione, copie su più giorni sulla pagina vera (PRG-05, 07, 14 — 24/12/2026).
 *
 * Le ferie di Luca il 21 annullavano la copia di tutti i giorni, con «persona assente» e basta; le copie finivano a Natale;
 * un'assistenza copiata ne spostava la data; un turno 14–09 non diceva niente. Il server di prova risponde come quello
 * vero: ricontrolla assenze e versioni, scrive tutte le giornate o nessuna e, se rifiuta, manda i motivi nel dettaglio.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommessaGiorno, Giornata, Intervento, PersonaGiorno } from "@/lib/programmazione/giornata";
import { salvaGiornate, verificaGiornate, type OpzioniSalvaGiornate, type ProblemaGiornate } from "@/lib/programmazione/salvataggi";

const s = vi.hoisted(() => ({ dati: {} as Record<string, unknown>, archivio: {} as Record<string, unknown>, oggi: "2026-12-17" }));

vi.mock("@/contexts/AuthContext", () => {
  const auth = { user: { id: "admin" }, effectiveCompany: { id: "azienda" }, role: "company_admin" };
  return { useAuth: () => auth };
});
vi.mock("@/hooks/usePermissions", () => {
  const permessi = { canViewOrders: true, canEditOrders: true, canViewCustomers: true, canViewTickets: true, isLoading: false, loadError: null as Error | null, solaLettura: false };
  return { usePermissions: () => permessi };
});
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/hooks/useOperai", async (originale) => ({ ...(await originale<typeof import("@/hooks/useOperai")>()), oggiRoma: () => s.oggi }));
vi.mock("@/hooks/useProntezzaOperativa", () => ({ useProntezzaOperativa: () => ({ byOrder: {}, programmaConfermato: null as unknown, orderIdsConfermati: [] as string[], ordiniConfermati: {}, isPending: false, error: null as Error | null, refetch: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("@/test/helpers/postgrestFinto")).postgrestFinto.client }));
vi.mock("@/hooks/useProgrammazioneGiornata", async (originale) => ({
  ...(await originale<typeof import("@/hooks/useProgrammazioneGiornata")>()),
  useBozzaGiornata: () => s.dati,
  useGiornatePreparate: (_azienda: string, giorni: string[]) => giorni.map((giorno) => {
    const g = s.archivio[giorno] as (Giornata & { versione: number }) | undefined;
    return { giorno, giornata: g ?? null, caricamento: false, errore: null as Error | null, versione: g?.versione ?? 0 };
  }),
  useProposteGiorni: () => ({ data: {} }),
  useMeteoPunti: () => new Map(),
}));

import { postgrestFinto as db } from "@/test/helpers/postgrestFinto";
import ProgrammazioneGiornata from "@/components/programmazione/ProgrammazioneGiornata";

/** Venerdì. I dieci giorni di lavoro dopo: 21, 22, 23, 24, (25 Natale), 28, 29, 30, 31, (1 Capodanno), 4, 5. */
const G = "2026-12-18";
const lavoro = (x: Partial<Intervento> = {}): Intervento => ({
  id: "a", tipo: "commessa", orderId: "tigli", codice: "C-1", titolo: "Via Tigli", indirizzo: "Via Tigli 3", faseId: null, inizio: "08:00", fine: "17:00",
  persone: ["luca", "mario"], capoId: "luca", mezzi: [], esterni: [], note: null, ...x,
});
const ASSISTENZA = lavoro({ id: "t", tipo: "manutenzione", orderId: null, fonteId: "ticket-1", codice: null, titolo: "Assistenza Rossi", persone: ["sara"], capoId: "sara", inizio: "14:00", fine: "15:00" });
const persona = (id: string, nome: string, cognome: string): PersonaGiorno => ({ id, nome, cognome, colore: null, mansione: "Muratore", operaio: true, ruolo: "operaio", squadraId: null, previstoOrderId: null, assenza: null });
const PERSONE = [persona("luca", "Luca", "Bianchi"), persona("mario", "Mario", "Verdi"), persona("sara", "Sara", "Neri")];
const TIGLI: CommessaGiorno = { id: "tigli", codice: "C-1", cliente: "Via Tigli", descrizione: null, indirizzo: null, inizio: null, dal: "2026-12-01", al: "2027-01-08", chiusa: false };

/** Chi è assente e quando: il server le legge a ogni salvataggio, la pagina non le sa. */
let assenze: Record<string, string[]> = {};
const archivio = () => s.archivio as Record<string, Giornata & { versione: number }>;
const rpc = vi.fn(async (nome: string, a: Record<string, unknown>): Promise<{ data: unknown; error: unknown }> => {
  const giornate = a.p_giornate as Giornata[];
  const versioni = Object.fromEntries(giornate.map((g) => [g.giorno, archivio()[g.giorno]?.versione ?? 0]));
  const problemi: ProblemaGiornate[] = giornate.flatMap((g) => [...new Set(g.interventi.flatMap((i) => i.persone))]
    .filter((p) => assenze[g.giorno]?.includes(p)).map((personaId) => ({ giorno: g.giorno, tipo: "assenza", personaId, bloccante: true })));
  if (nome === "programmazione_verifica_giorni") return { data: { versioni, problemi, precedenti: Object.fromEntries(giornate.map((g) => [g.giorno, archivio()[g.giorno] ?? { giorno: g.giorno, interventi: [] as Intervento[], parziale: true }])) }, error: null };
  if (giornate.some((g) => (a.p_versioni as Record<string, number>)[g.giorno] !== versioni[g.giorno])) return { data: null, error: { code: "PT409", message: "Una giornata è cambiata", details: null } };
  if (problemi.length) return { data: null, error: { code: "22023", message: "Una giornata contiene problemi bloccanti", details: JSON.stringify(problemi) } };
  for (const g of giornate) archivio()[g.giorno] = { ...g, versione: versioni[g.giorno] + 1 };
  return { data: { versioni: Object.fromEntries(giornate.map((g) => [g.giorno, versioni[g.giorno] + 1])), giaApplicata: false }, error: null };
});
const salvataggi = () => rpc.mock.calls.filter(([nome]) => nome === "programmazione_salva_giorni");
/** Che cosa c'è nel database, giorno per giorno. */
const scritte = () => Object.fromEntries(Object.entries(archivio()).map(([g, x]) => [g, x.interventi.map((i) => `${i.titolo}: ${i.persone.join("+") || "nessuno"}`)]));

function dati(x: Record<string, unknown> = {}) {
  const interventi = (x.interventi as Intervento[] | undefined) ?? [lavoro()];
  s.dati = {
    config: null, caricamentoConfig: false, erroreConfig: false, propostaAttiva: false, suggerimenti: [], companyId: "azienda",
    giornata: { giorno: G, interventi }, persone: PERSONE, squadre: [], mezzi: [], commesse: [TIGLI], esterni: [], merce: [], uscite: [], utenteDi: new Map(), capi: new Map(),
    caricamento: false, errore: null, daBozza: true, modificata: false, conAbilitazioni: false, conCosti: false, nelDatabase: true, condivisa: true, pubblicando: false,
    salvataggio: "salvato", erroreSalvataggio: null, erroreServer: null, fontiFerme: [], usciteNonLette: false, rilettura: false, puoAnnullare: false, puoRifare: false,
    server: { giorno: G, esiste: true, versione: 2, stato: "bozza", completa: true, interventi, utenti: {}, pubblicata_at: null, modificata_dopo: false },
    cantieriFuori: null, cantieriConclusi: [], elencoCompleto: true, elenchiInArrivo: false, aggiornaElenchi: vi.fn(async () => undefined),
    riprovaLetture: vi.fn(), riprova: vi.fn(), rileggi: vi.fn(), ricarica: vi.fn(), tieniLaMia: vi.fn(), cambia: vi.fn(), annulla: vi.fn(), rifai: vi.fn(), ricominciaDallaProposta: vi.fn(), pubblica: vi.fn(),
    leggiGiorno: vi.fn(async (giorno: string) => archivio()[giorno] ?? null),
    verificaAltriGiorni: (giornate: Giornata[]) => verificaGiornate({ rpc }, "azienda", giornate),
    salvaAltriGiorni: (giornate: Giornata[], opzioni?: OpzioniSalvaGiornate) => salvaGiornate({ rpc }, "azienda", giornate, opzioni), ...x,
  };
}

let client: QueryClient;
const pagina = () => render(
  <QueryClientProvider client={client}><MemoryRouter initialEntries={[`/azienda/ordini?tab=programmazione&giorno=${G}&vista_programmazione=lavagna`]}><ProgrammazioneGiornata /></MemoryRouter></QueryClientProvider>,
);
const dalMenu = async (voce: string | RegExp) => {
  fireEvent.keyDown(screen.getByRole("button", { name: /^Prepara/, hidden: true }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: voce }));
};
/** «Ripeti nei giorni dopo» dal menu della scheda. */
const ripetiScheda = async (titolo: string, voce: string | RegExp) => {
  fireEvent.keyDown(screen.getByRole("button", { name: `Azioni ${titolo}` }), { key: "Enter" });
  fireEvent.keyDown(await screen.findByRole("menuitem", { name: "Ripeti nei giorni dopo" }), { key: "ArrowRight" });
  fireEvent.click(await screen.findByRole("menuitem", { name: voce }));
};
const elenco = async () => within(await screen.findByRole("alertdialog", { name: "Chi resta fuori" }));

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  s.archivio = {}; s.oggi = "2026-12-17"; assenze = {}; rpc.mockClear();
  db.azzera();
  db.funzioni = { programmazione_nota: { testo: "", versione: 0 } };
  dati();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => { cleanup(); client.clear(); vi.restoreAllMocks(); });

describe("ferie di una persona in un giorno solo (PRG-07)", () => {
  const ripeti = async () => { pagina(); await dalMenu("Ripeti nei prossimi giorni…"); fireEvent.click(await screen.findByRole("button", { name: "Copia su 4 giorni" })); };
  beforeEach(() => { assenze = { "2026-12-21": ["luca"] }; });

  it("Luca in ferie il 21: si dice chi e quando, poi le altre giornate si scrivono intere e la sua senza di lui", async () => {
    const riuscito = vi.spyOn(toast, "success");
    await ripeti();
    const chi = await elenco();
    expect(chi.getByText("Luca Bianchi")).toBeVisible();
    expect(chi.getByText("assente o a riposo")).toBeVisible();
    expect(chi.getByText("lun 21 dic")).toBeVisible();
    // Finché non si conferma non è stato scritto niente.
    expect(scritte()).toEqual({});
    fireEvent.click(chi.getByRole("button", { name: "Copia il resto" }));
    await waitFor(() => expect(riuscito).toHaveBeenCalledWith("Giornata copiata su 4 giorni", { description: "Le trovi andando avanti coi giorni: lì si ritoccano." }));
    expect(scritte()).toEqual({
      "2026-12-21": ["Via Tigli: mario"], "2026-12-22": ["Via Tigli: luca+mario"], "2026-12-23": ["Via Tigli: luca+mario"], "2026-12-24": ["Via Tigli: luca+mario"],
    });
    expect(archivio()["2026-12-21"].interventi[0].capoId).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("annullando non si scrive niente e i giorni scelti restano lì", async () => {
    const riuscito = vi.spyOn(toast, "success"), errore = vi.spyOn(toast, "error");
    await ripeti();
    fireEvent.click((await elenco()).getByRole("button", { name: "Annulla" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Copia su 4 giorni" })).toBeEnabled());
    expect(scritte()).toEqual({});
    expect(salvataggi()).toHaveLength(1);
    expect(riuscito).not.toHaveBeenCalled();
    expect(errore).not.toHaveBeenCalled();
  });

  it("nessun assente: nessuna domanda in più", async () => {
    assenze = {};
    const riuscito = vi.spyOn(toast, "success");
    await ripeti();
    await waitFor(() => expect(riuscito).toHaveBeenCalledWith("Giornata copiata su 4 giorni", { description: "Le trovi andando avanti coi giorni: lì si ritoccano." }));
    expect(salvataggi()).toHaveLength(1);
  });

  it("una scheda per 5 giorni: dove non resta nessuno quel giorno non si copia, e gli altri sì", async () => {
    assenze = { "2026-12-22": ["luca", "mario"], "2026-12-23": ["mario"] };
    s.archivio = { "2026-12-22": { giorno: "2026-12-22", versione: 3, interventi: [lavoro({ id: "o", orderId: "olmi", titolo: "Via Olmi", persone: ["sara"], capoId: null })] } };
    const riuscito = vi.spyOn(toast, "success");
    pagina();
    await ripetiScheda("Via Tigli", "Per 5 giorni, fino a lun 28 dic");
    const chi = await elenco();
    expect(chi.getByText("Mario Verdi").closest("li")).toHaveTextContent("mar 22 dic, mer 23 dic");
    expect(chi.getByText("non resta nessuno, quel giorno non si copia").closest("li")).toHaveTextContent("Via Tigli");
    fireEvent.click(chi.getByRole("button", { name: "Copia il resto" }));
    await waitFor(() => expect(riuscito).toHaveBeenCalledWith("Fisso su 4 giorni, fino a lun 28 dic", expect.objectContaining({ description: expect.stringContaining("Feste e chiusure saltate: ven 25 dic.") })));
    expect(scritte()).toEqual({
      "2026-12-21": ["Via Tigli: luca+mario"], "2026-12-22": ["Via Olmi: sara"], "2026-12-23": ["Via Tigli: luca"], "2026-12-24": ["Via Tigli: luca+mario"], "2026-12-28": ["Via Tigli: luca+mario"],
    });
    expect(archivio()["2026-12-22"].versione).toBe(3);
  });

  it("chi era già in programma lì, assente, non si toglie di nascosto: quel giorno resta com'è e lo si legge", async () => {
    s.archivio = { "2026-12-21": { giorno: "2026-12-21", versione: 5, interventi: [lavoro({ id: "o", orderId: "olmi", titolo: "Via Olmi", persone: ["luca"] })] } };
    dati({ interventi: [lavoro({ persone: ["mario"], capoId: "mario" })] });
    pagina();
    await ripetiScheda("Via Tigli", /^Per 5 giorni/);
    const chi = await elenco();
    expect(chi.getByText("Questi giorni restano come sono")).toBeVisible();
    expect(chi.getByText("lun 21 dic: Luca Bianchi assente o a riposo")).toBeVisible();
    fireEvent.click(chi.getByRole("button", { name: "Copia il resto" }));
    await waitFor(() => expect(Object.keys(archivio()).sort()).toEqual(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28"]));
    expect(archivio()["2026-12-21"]).toMatchObject({ versione: 5, interventi: [{ titolo: "Via Olmi", persone: ["luca"] }] });
  });

  it("se non resta niente lo dice, con il nome, e non scrive", async () => {
    const errore = vi.spyOn(toast, "error");
    dati({ interventi: [lavoro({ persone: ["luca"] })] });
    pagina();
    await ripetiScheda("Via Tigli", "Anche lun 21 dic");
    await waitFor(() => expect(errore).toHaveBeenCalledWith("Non riuscito", { description: "Nessuna giornata modificata. Luca Bianchi assente o a riposo (lun 21 dic)" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(scritte()).toEqual({});
  });

  it("un collega ha cambiato il giorno nel frattempo: nessuna scelta da fare, si dice e non si scrive", async () => {
    const errore = vi.spyOn(toast, "error");
    dati({ leggiGiorno: vi.fn(async (): Promise<Giornata | null> => null) });
    s.archivio = { "2026-12-21": { giorno: "2026-12-21", versione: 9, interventi: [] } };
    pagina();
    await ripetiScheda("Via Tigli", "Anche lun 21 dic");
    await waitFor(() => expect(errore).toHaveBeenCalledWith("Non riuscito", expect.anything()));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(archivio()["2026-12-21"].versione).toBe(9);
  });

  it("porta al giorno dopo: chi manca resta a casa, il lavoro si porta", async () => {
    const riuscito = vi.spyOn(toast, "success");
    pagina();
    await dalMenu("Porta al giorno dopo…");
    fireEvent.click(await screen.findByRole("button", { name: "Porta 1 a lun 21 dic" }));
    fireEvent.click((await elenco()).getByRole("button", { name: "Porta il resto" }));
    await waitFor(() => expect(riuscito).toHaveBeenCalledWith("1 intervento portato a lun 21 dic", expect.objectContaining({ description: undefined })));
    expect(scritte()).toEqual({ "2026-12-21": ["Via Tigli: mario"] });
  });
});

describe("riposi, feste e chiusure (PRG-07)", () => {
  it("«Ripeti nei prossimi giorni»: dieci giorni di lavoro, senza Natale e Capodanno, e si dice perché", async () => {
    pagina();
    await dalMenu("Ripeti nei prossimi giorni…");
    const finestra = within(await screen.findByRole("dialog", { name: "Ripeti questa giornata" }));
    expect(finestra.getAllByRole("checkbox").map((x) => x.closest("label")!.textContent)).toEqual([
      "lun 21 dic", "mar 22 dic", "mer 23 dic", "gio 24 dic", "lun 28 dic", "mar 29 dic", "mer 30 dic", "gio 31 dic", "lun 4 gen", "mar 5 gen",
    ]);
    expect(finestra.getByText("Feste e chiusure saltate: ven 25 dic, ven 1 gen.")).toBeVisible();
    // «Fino a venerdì» è il venerdì che viene, anche se è Natale: non quello di due settimane dopo.
    fireEvent.click(finestra.getByRole("button", { name: "Fino a venerdì" }));
    expect(finestra.getByRole("button", { name: "Copia su 4 giorni" })).toBeEnabled();
  });

  it("le chiusure scritte in Personale valgono come le feste nazionali", async () => {
    db.tabelle.hr_festivita = [{ id: "ponte", company_id: "azienda", data: "2026-12-24", descrizione: "Ponte", ricorrente: false }, { id: "altra", company_id: "un-altra", data: "2026-12-21", descrizione: "Altra azienda", ricorrente: false }];
    pagina();
    await waitFor(() => expect(db.lette("hr_festivita")).toHaveLength(1));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    await dalMenu("Ripeti nei prossimi giorni…");
    expect(await screen.findByText("Feste e chiusure saltate: gio 24 dic, ven 25 dic, ven 1 gen, mer 6 gen.")).toBeVisible();
    expect(screen.getByRole("dialog")).toHaveTextContent("lun 21 dic");
  });

  it("dal telefono si ripete dalla scheda aperta, senza menu a fianco", async () => {
    const largo = Object.getOwnPropertyDescriptor(window, "innerWidth")!;
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 390 });
    try {
      pagina();
      expect(screen.queryByRole("button", { name: "Azioni Via Tigli" })).toBeNull();
      fireEvent.click(await screen.findByRole("button", { name: /Via Tigli/, expanded: false }));
      fireEvent.click(screen.getByRole("button", { name: "Anche altri giorni" }));
      expect(screen.getByRole("button", { name: "Anche lun 21 dic" })).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Per 5 giorni, fino a lun 28 dic" }));
      await waitFor(() => expect(Object.keys(scritte())).toEqual(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28"]));
    } finally { Object.defineProperty(window, "innerWidth", largo); }
  });

  it("dal telefono si programma in quattro mosse, e si salva solo alla fine", async () => {
    const largo = Object.getOwnPropertyDescriptor(window, "innerWidth")!;
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 390 });
    try {
      dati({ interventi: [] });
      pagina();
      fireEvent.click((await screen.findAllByRole("button", { name: "Programma un lavoro" }))[0]);
      fireEvent.click(await screen.findByRole("button", { name: /Via Tigli/ }));
      expect(await screen.findByRole("heading", { name: "Quando?" })).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
      expect(await screen.findByRole("heading", { name: "Chi ci va?" })).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: /Luca/ }));
      fireEvent.click(screen.getByRole("button", { name: "Avanti con 1 persona" }));
      expect(s.dati.cambia).not.toHaveBeenCalled();
      const salva = await screen.findByRole("button", { name: "Salva il programma" });
      await waitFor(() => expect(salva).toBeEnabled());
      fireEvent.click(salva);
      await waitFor(() => expect(s.dati.cambia).toHaveBeenCalledTimes(1));
      const f = vi.mocked(s.dati.cambia as (f: (g: Giornata) => Giornata) => void).mock.calls[0][0];
      expect(f({ giorno: G, interventi: [ASSISTENZA] }).interventi).toMatchObject([{ orderId: "tigli", persone: ["luca"], inizio: "08:00" }, { titolo: "Assistenza Rossi" }]);
    } finally { Object.defineProperty(window, "innerWidth", largo); }
  });

  it("la settimana di Natale: il venerdì si salta e si legge nell'elenco", async () => {
    s.archivio = Object.fromEntries(["2026-12-14", "2026-12-17"].map((giorno) => [giorno, { giorno, versione: 1, interventi: [lavoro({ id: giorno })] }]));
    pagina();
    await dalMenu("Copia la settimana…");
    expect(await screen.findByText("festa o chiusura, si salta")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Copia 2 giorni" }));
    await waitFor(() => expect(salvataggi()).toHaveLength(1));
    expect(Object.keys(archivio()).sort()).toEqual(["2026-12-14", "2026-12-17", "2026-12-21", "2026-12-24"]);
  });

  it("fino a fine lavori: si ferma all'8 gennaio e salta anche l'Epifania", async () => {
    const riuscito = vi.spyOn(toast, "success");
    pagina();
    await ripetiScheda("Via Tigli", /^Fino a fine lavori/);
    await waitFor(() => expect(riuscito).toHaveBeenCalledWith("Fisso su 12 giorni, fino a ven 8 gen", expect.objectContaining({ description: expect.stringContaining("ven 25 dic, ven 1 gen, mer 6 gen") })));
    expect(Object.keys(archivio()).sort()).toEqual(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-04", "2027-01-05", "2027-01-07", "2027-01-08"]);
  });

  it("«porta al giorno dopo» propone il prossimo giorno di lavoro, e si può scegliere un altro giorno", async () => {
    pagina();
    await dalMenu("Porta al giorno dopo…");
    const giorno = await screen.findByLabelText("Giorno di arrivo");
    expect(giorno).toHaveValue("2026-12-21");
    fireEvent.change(giorno, { target: { value: G } });
    expect(screen.getByRole("button", { name: /^Porta 1/ })).toBeDisabled();
    // Un sabato scelto a mano è una scelta: si rispetta.
    fireEvent.change(giorno, { target: { value: "2026-12-19" } });
    fireEvent.click(screen.getByRole("button", { name: "Porta 1 a sab 19 dic" }));
    await waitFor(() => expect(scritte()).toEqual({ "2026-12-19": ["Via Tigli: luca+mario"] }));
  });

  it("di lunedì «Copia il giorno prima» prende il venerdì, dice chi manca e non tocca le uscite in agenda", async () => {
    const riuscito = vi.spyOn(toast, "success");
    s.archivio = { "2026-12-16": { giorno: "2026-12-16", versione: 1, interventi: [lavoro({ id: "m" }), ASSISTENZA] } };
    const cambia = vi.fn();
    const sopralluogo = lavoro({ id: "s", tipo: "sopralluogo", fonteId: "sop-1", orderId: null, titolo: "Sopralluogo Gialli", persone: [], capoId: null });
    dati({ interventi: [sopralluogo], cambia, persone: PERSONE.map((p) => p.id === "luca" ? { ...p, assenza: "ferie" } : p) });
    pagina();
    await dalMenu("Copia il giorno prima");
    await waitFor(() => expect(riuscito).toHaveBeenCalledWith("Copiato un intervento da mer 16 dic", { description: "Assente, non copiato: Luca Bianchi. 1 assistenza resta nel suo giorno." }));
    const dopo = (cambia.mock.calls.at(-1)![0] as (g: Giornata) => Giornata)({ giorno: G, interventi: [sopralluogo] });
    expect(dopo.interventi.map((i) => [i.titolo, i.persone])).toEqual([["Via Tigli", ["mario"]], ["Sopralluogo Gialli", []]]);
  });
});

describe("assistenze e sopralluoghi stanno in un giorno solo (PRG-05)", () => {
  beforeEach(() => dati({ interventi: [lavoro(), ASSISTENZA] }));

  it("ripetendo la giornata restano dove sono, e si legge prima di confermare", async () => {
    pagina();
    await dalMenu("Ripeti nei prossimi giorni…");
    expect(await screen.findByText(/1 assistenza resta nel suo giorno\./)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Copia su 4 giorni" }));
    await waitFor(() => expect(salvataggi()).toHaveLength(1));
    expect(scritte()["2026-12-21"]).toEqual(["Via Tigli: luca+mario"]);
  });

  it("se c'è solo quella non c'è niente da ripetere", async () => {
    dati({ interventi: [ASSISTENZA] });
    pagina();
    await dalMenu("Ripeti nei prossimi giorni…");
    expect(await screen.findByText(/Niente da copiare: 1 assistenza resta nel suo giorno\./)).toBeVisible();
    expect(screen.getByRole("button", { name: /^Copia su/ })).toBeDisabled();
  });

  it("ripetuta da sola diventa un lavoro a sé: la data in agenda non la decide più la copia", async () => {
    const riuscito = vi.spyOn(toast, "success");
    pagina();
    await ripetiScheda("Assistenza Rossi", "Anche lun 21 dic");
    await waitFor(() => expect(riuscito).toHaveBeenCalledWith("Copiato su lun 21 dic", expect.objectContaining({ description: expect.stringContaining("in agenda l'assistenza resta nel suo giorno") })));
    expect(archivio()["2026-12-21"].interventi[0]).toMatchObject({ titolo: "Assistenza Rossi", tipo: "manutenzione", fonteId: null, persone: ["sara"] });
  });

  it("portandola a un altro giorno il collegamento la segue, e si avvisa che cambia l'agenda", async () => {
    pagina();
    await dalMenu("Porta al giorno dopo…");
    await screen.findByLabelText("Giorno di arrivo");
    // Di suo non è scelta: si continua sui cantieri.
    expect(screen.queryByText(/anche in agenda/)).toBeNull();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("checkbox", { name: /Assistenza Rossi/ }));
    expect(screen.getByText("1 assistenza: quando pubblichi quel giorno, anche in agenda la data passa a lun 21 dic.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Porta 2 a lun 21 dic" }));
    await waitFor(() => expect(archivio()["2026-12-21"]?.interventi.map((i) => i.fonteId ?? null)).toEqual([null, "ticket-1"]));
  });
});

describe("orari (PRG-14)", () => {
  const avvisi = (titolo: string) => within(screen.getByRole("article", { name: titolo }));

  it("14–09: la scheda dice che la fine viene prima dell'inizio, e anche la finestra di modifica", async () => {
    dati({ interventi: [lavoro({ inizio: "14:00", fine: "09:00" })] });
    pagina();
    expect(avvisi("Via Tigli").getByText("La fine viene prima dell'inizio")).toBeVisible();
    expect(avvisi("Via Tigli").getByText("Problema")).toBeVisible();
    fireEvent.click(avvisi("Via Tigli").getByRole("button", { name: "Dettagli Via Tigli" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /Modifica/ }));
    expect(await screen.findByText(/La fine viene prima dell'inizio\. Se il turno passa la mezzanotte/)).toBeVisible();
  });

  it("dalle 08:00 senza fine e 10–12, la stessa persona: è un forse, non un problema", async () => {
    dati({ interventi: [lavoro({ fine: null }), lavoro({ id: "b", orderId: "olmi", titolo: "Via Olmi", inizio: "10:00", fine: "12:00", persone: ["luca"] })] });
    pagina();
    for (const titolo of ["Via Tigli", "Via Olmi"]) {
      expect(avvisi(titolo).getByText("Luca forse è in due posti: manca un'ora di fine")).toBeVisible();
      expect(avvisi(titolo).queryByText("Problema")).toBeNull();
    }
  });

  it("con le due fini indicate resta un problema", () => {
    dati({ interventi: [lavoro({ fine: "11:00" }), lavoro({ id: "b", orderId: "olmi", titolo: "Via Olmi", inizio: "10:00", fine: "12:00", persone: ["luca"] })] });
    pagina();
    expect(avvisi("Via Tigli").getByText("Luca è in due posti")).toBeVisible();
    expect(avvisi("Via Tigli").getByText("Problema")).toBeVisible();
  });
});
