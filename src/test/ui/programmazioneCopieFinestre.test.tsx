/**
 * Programmazione, le finestre che scrivono su altri giorni: sposta lavori, importa, ripeti da una nota, periodo e controllo
 * prima di pubblicare (PRG-05, 07, 14 — 24/12/2026).
 *
 * Ognuna si fermava alla prima assenza, senza nome. Adesso dice chi e quando e lascia proseguire con gli altri; quello
 * che non si può risolvere da soli (un doppio impegno, un turno di notte a metà) resta un blocco, col nome.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Giornata, Intervento, PersonaGiorno } from "@/lib/programmazione/giornata";
import type { AnteprimaGiornate, OpzioniSalvaGiornate, ProblemaGiornate } from "@/lib/programmazione/salvataggi";

const s = vi.hoisted(() => ({ archivio: {} as Record<string, unknown> }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditOrders: true, solaLettura: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));
vi.mock("@/hooks/useModalitaProgrammazione", async (originale) => ({ ...(await originale<typeof import("@/hooks/useModalitaProgrammazione")>()), operativa: async () => true }));
vi.mock("@/hooks/useOperai", async (originale) => ({ ...(await originale<typeof import("@/hooks/useOperai")>()), oggiRoma: () => "2026-12-17" }));
vi.mock("@/hooks/useProgrammazioneGiornata", () => ({ useGiornatePreparate: (_azienda: string, giorni: string[]) => giorni.map((giorno) => {
  const g = s.archivio[giorno] as (Giornata & { versione: number }) | undefined;
  return { giorno, giornata: g ?? null, versione: g?.versione ?? 0, caricamento: false, errore: null as Error | null };
}) }));

import { SpostaLavori } from "@/components/programmazione/SpostaLavori";
import ImportaGiornata from "@/components/programmazione/ImportaGiornata";
import { RipetiNota } from "@/components/programmazione/RipetiNota";
import ProgrammazionePeriodo from "@/components/programmazione/ProgrammazionePeriodo";
import { ControlloPubblicazione } from "@/components/programmazione/ControlloPubblicazione";

/** Venerdì. */
const G = "2026-12-18", LUNEDI = "2026-12-21";
const lavoro = (x: Partial<Intervento> = {}): Intervento => ({
  id: "a", tipo: "commessa", orderId: "tigli", codice: "C-1", titolo: "Via Tigli", indirizzo: null, faseId: null, inizio: "08:00", fine: "17:00",
  persone: ["luca", "mario"], capoId: "luca", mezzi: [], esterni: [], note: null, ...x,
});
const OLMI = lavoro({ id: "o", orderId: "olmi", titolo: "Via Olmi", persone: ["sara"], capoId: null, inizio: "08:00", fine: "10:00" });
const NOMI: Record<string, string> = { luca: "Luca Bianchi", mario: "Mario Verdi", sara: "Sara Neri" };
const nomeDi = (id: string) => NOMI[id];

let assenze: Record<string, string[]> = {};
/** Altri motivi che il server aggiunge da sé (un cantiere chiuso, un doppio impegno). */
let altri: ProblemaGiornate[] = [];
const archivio = () => s.archivio as Record<string, Giornata & { versione: number }>;
const verifica = vi.fn(async (giornate: Giornata[]): Promise<AnteprimaGiornate> => ({
  versioni: Object.fromEntries(giornate.map((g) => [g.giorno, archivio()[g.giorno]?.versione ?? 0])),
  precedenti: Object.fromEntries(giornate.map((g) => { const { versione: _v, ...x } = archivio()[g.giorno] ?? { giorno: g.giorno, interventi: [], parziale: true, versione: 0 }; return [g.giorno, JSON.parse(JSON.stringify(x)) as Giornata]; })),
  problemi: [...giornate.flatMap((g) => [...new Set(g.interventi.flatMap((i) => i.persone))].filter((p) => assenze[g.giorno]?.includes(p)).map((personaId) => ({ giorno: g.giorno, tipo: "assenza", personaId, bloccante: true }))),
    ...altri.filter((p) => giornate.some((g) => g.giorno === p.giorno && g.interventi.length))],
}));
const salva = vi.fn(async (giornate: Giornata[], opzioni?: OpzioniSalvaGiornate) => {
  for (const g of giornate) archivio()[g.giorno] = { ...g, versione: (opzioni?.versioni?.[g.giorno] ?? 0) + 1 };
  return { versioni: Object.fromEntries(giornate.map((g) => [g.giorno, archivio()[g.giorno].versione])), giaApplicata: false };
});
const preparata = (giorno: string, versione: number, ...interventi: Intervento[]) => { archivio()[giorno] = { giorno, interventi, versione }; };
const persone = (giorno: string) => archivio()[giorno]?.interventi.map((i) => `${i.titolo}: ${i.persone.join("+") || "nessuno"}`);
const premi = (nome: string | RegExp) => fireEvent.click(screen.getByRole("button", { name: nome }));

beforeEach(() => { s.archivio = {}; assenze = {}; altri = []; verifica.mockClear(); salva.mockClear(); vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("sposta lavori", () => {
  const apri = (g: Giornata = { giorno: G, interventi: [lavoro(), OLMI] }, iniziali = ["a"]) => {
    const chiudi = vi.fn();
    preparata(G, 2, ...g.interventi);
    render(<SpostaLavori g={g} versione={2} verso={LUNEDI} iniziali={iniziali} risorse={(i) => i.persone.map(nomeDi).join(", ")} verifica={verifica} salva={salva} nomeDi={nomeDi} chiudi={chiudi} />);
    return chiudi;
  };

  it("chi quel giorno è assente resta a casa: si legge prima, il lavoro si sposta e gli altri con lui", async () => {
    assenze = { [LUNEDI]: ["luca"] };
    const chiudi = apri();
    premi("Verifica disponibilità");
    const chi = within(await screen.findByRole("list", { name: "Chi resta fuori" }));
    expect(chi.getByText("Luca Bianchi").closest("li")).toHaveTextContent("assente o a riposo");
    expect(chi.getByText("lun 21 dic")).toBeVisible();
    // Le risorse che si vedono sono quelle che partono davvero.
    expect(screen.getByText("Mario Verdi")).toBeVisible();
    expect(salva).not.toHaveBeenCalled();
    premi("Conferma spostamento");
    await waitFor(() => expect(chiudi).toHaveBeenCalledWith(LUNEDI));
    expect(persone(G)).toEqual(["Via Olmi: sara"]);
    expect(persone(LUNEDI)).toEqual(["Via Tigli: mario"]);
    expect(archivio()[LUNEDI].interventi[0].capoId).toBeNull();
    expect(salva.mock.calls[0][1]?.versioni).toEqual({ [G]: 2, [LUNEDI]: 0 });
  });

  it("una commessa chiusa ferma lo spostamento: la scheda sparirebbe da tutti e due i giorni", async () => {
    apri();
    verifica.mockImplementationOnce(verifica.getMockImplementation()!);
    // L'id della scheda spostata è nuovo: il server risponde con quello.
    verifica.mockImplementationOnce(async (giornate) => ({ versioni: { [G]: 2, [LUNEDI]: 0 }, problemi: [{ giorno: LUNEDI, tipo: "cantiere_non_operativo", interventoId: giornate[1].interventi[0].id, bloccante: true }] }));
    premi("Verifica disponibilità");
    expect(await screen.findByRole("alert")).toHaveTextContent("lun 21 dic: cantiere sospeso, concluso o non disponibile");
    expect(screen.queryByRole("button", { name: "Conferma spostamento" })).toBeNull();
  });

  it("chi lì ha già un altro lavoro lo decide chi sposta, ma si sa di chi si parla", async () => {
    preparata(LUNEDI, 4, lavoro({ id: "x", orderId: "faggi", titolo: "Via Faggi", persone: ["mario"], capoId: null }));
    altri = [{ giorno: LUNEDI, tipo: "sovrapposizione", bloccante: true }];
    apri();
    premi("Verifica disponibilità");
    expect(await screen.findByRole("alert")).toHaveTextContent("lun 21 dic: Mario Verdi ha orari sovrapposti");
  });

  it("un mezzo già in due posti in quel giorno non dipende da chi sposta; quello che arriva sì", async () => {
    const furgone = { mezzi: ["furgone"], persone: [] as string[], capoId: null as string | null };
    preparata(LUNEDI, 4, lavoro({ id: "x", orderId: "f1", titolo: "Uno", ...furgone }), lavoro({ id: "y", orderId: "f2", titolo: "Due", ...furgone }));
    apri();
    premi("Verifica disponibilità");
    expect(await screen.findByRole("button", { name: "Conferma spostamento" })).toBeVisible();
    cleanup();
    apri({ giorno: G, interventi: [lavoro({ mezzi: ["furgone"] })] });
    premi("Verifica disponibilità");
    expect(await screen.findByRole("alert")).toHaveTextContent("Un mezzo è già impegnato");
  });

  it("un turno di notte è uno solo: se qualcuno manca domani non si divide, e si dice chi", async () => {
    assenze = { "2026-12-19": ["luca"] };
    apri();
    fireEvent.click(screen.getByRole("checkbox", { name: "Turno a cavallo della mezzanotte" }));
    fireEvent.click(screen.getByRole("radio", { name: /Via Tigli/ }));
    premi("Verifica disponibilità");
    expect(await screen.findByRole("alert")).toHaveTextContent("sab 19 dic: Luca Bianchi assente o a riposo");
    expect(salva).not.toHaveBeenCalled();
  });
});

describe("importa da un'altra giornata", () => {
  let client: QueryClient;
  beforeEach(() => { client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); });
  afterEach(() => client.clear());
  const apri = (attuale: Giornata, assenti = new Set<string>()) => {
    const applica = vi.fn();
    const leggi = vi.fn(async (giorno: string) => archivio()[giorno] ?? null);
    render(<QueryClientProvider client={client}><ImportaGiornata ambito="prova" attuale={attuale} versione={0} assenti={assenti} leggi={leggi} verifica={verifica} applica={applica} nomeDi={nomeDi} chiudi={vi.fn()} /></QueryClientProvider>);
    return { applica, leggi };
  };

  it("di lunedì propone il venerdì, non la domenica", async () => {
    preparata(G, 1, lavoro());
    const { leggi } = apri({ giorno: LUNEDI, interventi: [] });
    expect(await screen.findByLabelText(/Via Tigli/)).toBeChecked();
    expect(screen.getByLabelText(/Copia dal/)).toHaveValue(G);
    expect(leggi.mock.calls.map(([g]) => g)).toEqual(["2026-12-20", "2026-12-19", G]);
    expect(screen.getByRole("dialog")).toHaveAccessibleName("Importa nella giornata di lun 21 dic");
    // Scelta una data si legge quella, e se è vuota lo dice.
    fireEvent.change(screen.getByLabelText(/Copia dal/), { target: { value: "2026-12-16" } });
    expect(await screen.findByText("Nessuna scheda da copiare")).toBeVisible();
    expect(leggi).toHaveBeenLastCalledWith("2026-12-16");
  });

  it("chi non c'è, qui e secondo il server, resta fuori col nome; il resto si aggiunge", async () => {
    preparata(G, 1, lavoro({ persone: ["luca", "mario", "sara"] }));
    assenze = { [LUNEDI]: ["mario"] };
    const { applica } = apri({ giorno: LUNEDI, interventi: [] }, new Set(["luca"]));
    await screen.findByLabelText(/Via Tigli/);
    premi("Controlla anteprima");
    const chi = within(await screen.findByRole("list", { name: "Chi resta fuori" }));
    expect(chi.getAllByRole("listitem").map((x) => x.textContent)).toEqual(["Luca Bianchi assente o a riposolun 21 dic", "Mario Verdi assente o a riposolun 21 dic"]);
    premi("Aggiungi alla bozza");
    expect((applica.mock.calls[0][0] as Giornata).interventi).toMatchObject([{ titolo: "Via Tigli", persone: ["sara"], capoId: null }]);
  });

  it("una commessa chiusa intanto non si importa, e se era l'unica non c'è niente da aggiungere", async () => {
    preparata(G, 1, lavoro());
    apri({ giorno: LUNEDI, interventi: [OLMI] });
    await screen.findByLabelText(/Via Tigli/);
    verifica.mockImplementationOnce(async (giornate) => ({ versioni: { [LUNEDI]: 0 }, problemi: [{ giorno: LUNEDI, tipo: "cantiere_non_operativo", interventoId: giornate[0].interventi[1].id, bloccante: true }] }));
    premi("Controlla anteprima");
    expect((await screen.findByText("Via Tigli")).closest("li")).toHaveTextContent("commessa chiusa o sospesa");
    expect(screen.getByText("Non resta niente da aggiungere.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Aggiungi alla bozza" })).toBeDisabled();
  });
});

describe("ripeti la giornata da una nota", () => {
  it("assente il 22: quel giorno si prepara senza, gli altri interi, le feste si saltano", async () => {
    assenze = { "2026-12-22": ["luca"] };
    const base: Giornata = { giorno: G, interventi: [lavoro()] };
    render(<RipetiNota nota={2} revisione={1} testo="Ripeti giornata per 5 giorni feriali" pronta ops={{ base, verifica, salva, nomeDi, chiusure: new Set(["2026-12-25"]) }} />);
    premi("Controlla date e disponibilità");
    const chi = within(await screen.findByRole("list", { name: "Chi resta fuori" }));
    expect(chi.getByText("Luca Bianchi").closest("li")).toHaveTextContent("mar 22 dic");
    expect(salva).not.toHaveBeenCalled();
    premi("Conferma nuove bozze");
    expect(await screen.findByText(/Bozze salvate: 5/)).toBeVisible();
    expect(Object.keys(archivio()).sort()).toEqual([LUNEDI, "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28"]);
    expect([LUNEDI, "2026-12-22", "2026-12-28"].flatMap(persone)).toEqual(["Via Tigli: luca+mario", "Via Tigli: mario", "Via Tigli: luca+mario"]);
    expect(salva.mock.calls[0][1]).toMatchObject({ origineNota: { giorno: G, revisione: 1, nota: 2 }, versioni: { "2026-12-22": 0 } });
  });
});

describe("più attività insieme, dal periodo", () => {
  const persona = (id: string): PersonaGiorno => ({ id, nome: NOMI[id].split(" ")[0], cognome: NOMI[id].split(" ")[1], operaio: true, ruolo: "operaio", colore: null, mansione: null, squadraId: null, previstoOrderId: null, assenza: null });
  const apri = (chiusure?: ReadonlySet<string>) => {
    render(<ProgrammazionePeriodo companyId="azienda" giorno={G} nelDatabase persone={["luca", "mario", "sara"].map(persona)} squadraDellaPersona={new Map()} onApriGiorno={vi.fn()} onVerificaGiorni={verifica} onSalvaGiorni={salva} chiusure={chiusure} />);
    fireEvent.click(screen.getByRole("checkbox", { name: `Seleziona Via Tigli del ${G}` }));
  };
  const operazione = (azione: string) => fireEvent.change(screen.getByLabelText("Operazione sulle attività"), { target: { value: azione } });
  const conferma = () => screen.getByRole("button", { name: "Conferma operazione del periodo" });
  const ripeti = (dal: string, al: string) => {
    operazione("ripeti");
    fireEvent.change(screen.getByLabelText("Ripetizione dal"), { target: { value: dal } });
    fireEvent.change(screen.getByLabelText("Ripetizione fino al"), { target: { value: al } });
    premi("Prepara modifiche");
  };
  const FESTE = new Set(["2026-12-25"]);

  it("ripeti: chi manca un giorno resta fuori quel giorno, la festa si salta, e si contano solo le copie vere", async () => {
    preparata(G, 2, lavoro());
    preparata("2026-12-23", 7, OLMI);
    assenze = { "2026-12-22": ["luca"], "2026-12-23": ["luca", "mario"] };
    apri(FESTE);
    ripeti(LUNEDI, "2026-12-28");
    const finestra = within(await screen.findByRole("dialog"));
    expect(finestra.getByText("Luca Bianchi").closest("li")).toHaveTextContent("mar 22 dic, mer 23 dic");
    expect(finestra.getByText("Feste e chiusure saltate: ven 25 dic.")).toBeVisible();
    expect(finestra.getByText(/1 attività selezionata · 4 giornate da aggiornare · 4 attività aggiunte/)).toBeVisible();
    fireEvent.click(conferma());
    await waitFor(() => expect(salva).toHaveBeenCalledTimes(1));
    expect(salva.mock.calls[0][1]?.versioni).toEqual({ [LUNEDI]: 0, "2026-12-22": 0, "2026-12-24": 0, "2026-12-28": 0 });
    expect(persone("2026-12-22")).toEqual(["Via Tigli: mario"]);
    // Il 23 non resta nessuno: quella giornata non si tocca.
    expect(archivio()["2026-12-23"]).toMatchObject({ versione: 7, interventi: [{ titolo: "Via Olmi" }] });
    // Annullando si rimettono solo le giornate cambiate.
    fireEvent.click(await screen.findByRole("button", { name: "Annulla ultima operazione del periodo" }));
    await waitFor(() => expect(salva).toHaveBeenCalledTimes(2));
    expect(salva.mock.calls[1][0].map((g) => g.giorno)).toEqual([LUNEDI, "2026-12-22", "2026-12-24", "2026-12-28"]);
  });

  it("ripeti su una data sola che è festa: è una scelta precisa e si rispetta", async () => {
    preparata(G, 2, lavoro());
    apri(FESTE);
    ripeti("2026-12-25", "2026-12-25");
    await screen.findByRole("dialog");
    fireEvent.click(conferma());
    await waitFor(() => expect(persone("2026-12-25")).toEqual(["Via Tigli: luca+mario"]));
  });

  it("sposta: chi manca resta a casa e si dice; un doppio impegno invece ferma tutto, col nome", async () => {
    preparata(G, 2, lavoro());
    assenze = { [LUNEDI]: ["luca"] };
    apri();
    fireEvent.change(screen.getByLabelText("Nuova data prima attività"), { target: { value: LUNEDI } });
    premi("Prepara modifiche");
    expect(within(await screen.findByRole("list", { name: "Chi resta fuori" })).getByText("Luca Bianchi")).toBeVisible();
    fireEvent.click(conferma());
    await waitFor(() => expect(persone(LUNEDI)).toEqual(["Via Tigli: mario"]));
    expect(persone(G)).toEqual([]);

    cleanup(); salva.mockClear(); s.archivio = {}; assenze = {};
    preparata(G, 2, lavoro());
    preparata(LUNEDI, 4, lavoro({ id: "x", orderId: "faggi", titolo: "Via Faggi", persone: ["mario"], capoId: null }));
    altri = [{ giorno: LUNEDI, tipo: "sovrapposizione", bloccante: true }];
    apri();
    fireEvent.change(screen.getByLabelText("Nuova data prima attività"), { target: { value: LUNEDI } });
    premi("Prepara modifiche");
    expect(await screen.findByText("lun 21 dic: Mario Verdi ha orari sovrapposti")).toBeVisible();
    expect(conferma()).toBeDisabled();
    expect(salva).not.toHaveBeenCalled();
  });

  it("sostituisci: dove il sostituto è assente la scheda resta com'era", async () => {
    preparata(G, 2, lavoro({ persone: ["mario"], capoId: "mario" }));
    preparata(LUNEDI, 3, lavoro({ id: "b", persone: ["mario"], capoId: "mario" }));
    assenze = { [LUNEDI]: ["sara"] };
    apri();
    fireEvent.click(screen.getByRole("checkbox", { name: `Seleziona Via Tigli del ${LUNEDI}` }));
    operazione("sostituisci");
    fireEvent.change(screen.getByLabelText("Persona da sostituire"), { target: { value: "mario" } });
    fireEvent.change(screen.getByLabelText("Persona sostitutiva"), { target: { value: "sara" } });
    premi("Prepara modifiche");
    expect(within(await screen.findByRole("list", { name: "Chi resta fuori" })).getByText("Sara Neri").closest("li")).toHaveTextContent("lun 21 dic");
    fireEvent.click(conferma());
    await waitFor(() => expect(persone(G)).toEqual(["Via Tigli: sara"]));
    expect(archivio()[LUNEDI]).toMatchObject({ versione: 3, interventi: [{ persone: ["mario"], capoId: "mario" }] });
  });

  it("se nei giorni scelti manca sempre, non resta niente da confermare", async () => {
    preparata(G, 2, lavoro({ persone: ["luca"] }));
    assenze = { [LUNEDI]: ["luca"], "2026-12-22": ["luca"] };
    apri();
    ripeti(LUNEDI, "2026-12-22");
    expect(await screen.findByRole("list", { name: "Chi resta fuori" })).toBeVisible();
    expect(conferma()).toBeDisabled();
  });
});

describe("controllo prima di pubblicare", () => {
  it("dice chi è assente, e un orario sbagliato lo dice una volta sola", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const g: Giornata = { giorno: LUNEDI, interventi: [lavoro({ inizio: "14:00", fine: "09:00" })] };
    assenze = { [LUNEDI]: ["luca"] };
    altri = [{ giorno: LUNEDI, tipo: "orario_non_valido", interventoId: "a", bloccante: true }, { giorno: LUNEDI, tipo: "orario_non_valido", interventoId: "altra", bloccante: true }];
    render(<QueryClientProvider client={client}><ControlloPubblicazione scope="prova" g={g} versione={0} pronta verifica={verifica} nomeDi={nomeDi}
      controlli={[{ id: "a", blocco: true, testo: "Via Tigli · La fine viene prima dell’inizio" }]} conferma={vi.fn()} apri={vi.fn()} chiudi={vi.fn()} /></QueryClientProvider>);
    expect(await screen.findByText(/lun 21 dic: Luca Bianchi assente o a riposo/)).toBeVisible();
    expect(screen.getAllByText(/La fine viene prima/)).toHaveLength(1);
    // Quello di una scheda che la pagina non ha segnalato resta.
    expect(screen.getAllByText(/lun 21 dic: orario da correggere/)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Pubblica" })).toBeDisabled();
    client.clear();
  });
});
