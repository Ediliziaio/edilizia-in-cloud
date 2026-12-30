import { calcolaPianoEconomico } from "@/lib/orders/generali/pianoConti";
import { ipotesiDiPartenza, vociPiano } from "@/lib/orders/generali/simulatore";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";

/**
 * Commesse generali (30/10/2026): la pagina della generale e l'interruttore in Impostazioni.
 * I numeri sono quelli di commesseGenerali.test.ts; qui si guarda cosa vede chi usa l'app.
 */
const m = vi.hoisted(() => ({
  riepilogo: null as RiepilogoGenerale | null,
  unita: undefined as undefined | { unita: { mq: number | null; divisaIl?: string }[] },
  piano: null as ReturnType<typeof calcolaPianoEconomico> | null,
  fotografie: [] as { mese: string; ricaviPrevisti: number; costiPrevisti: number; ricaviStima: number; costiStima: number }[],
  mobile: false,
  contratto: undefined as undefined | { contratto: { importoBase: number; ribassoPct: number; oneriSicurezza: number }; atti: never[]; sal: { diContratto: boolean; stato: string; numero: number; cumulativo: number; netto: number; al: string | null }[] },
  canEditOrders: true,
  modelli: [] as string[],
  salva: vi.fn(),
  salvaDati: vi.fn(),
  commessaCliente: true,
  salvaCliente: vi.fn(),
  navigate: vi.fn(),
  quote: null as null | { totale: number; criterio: string; motivo: string; perFiglia: Map<string, { importo: number; parte: number; base: number }> },
  costoErrore: false,
  riprovaCosto: vi.fn(),
}));
vi.mock("@/hooks/useQuoteCostiComuni", () => ({
  useQuoteCostiComuni: () => ({ quote: m.quote, errore: m.costoErrore, riprova: m.riprovaCosto }),
}));

vi.mock("@/hooks/useUnitaDalPiano", () => ({ useUnitaDalPiano: (): null => null }));
// La vista «Con IVA» resta spenta qui: la provano generaleIvaScheda.test.tsx e generalePianoIva.test.ts.
vi.mock("@/hooks/useIvaPiano", () => ({
  chiaveIvaPiano: (id: string | undefined) => ["generale-piano-iva", id],
  useConIvaRicordato: (): [boolean, (v: boolean) => void] => [false, () => undefined],
  usePianoInVista: (piano: unknown) => ({ piano, conIva: null as unknown, caricamento: false, errore: false, riprova: (): void => undefined }),
}));
vi.mock("@/hooks/useGeneralePiano", () => ({
  useGeneralePianoNumeri: () => ({ piano: m.piano, voci: [] as never[], inVista: m.piano ? { stato: "bozza" } : null }),
  // Le fotografie di fine mese, per il grafico dell'utile in Panoramica.
  useFotografieGenerale: () => ({ data: m.fotografie, isLoading: false, isError: false }),
  // Il confronto computo / business plan della scheda Progetto: qui nessuna versione del piano.
  useVersioniPiano: (): { data: [] } => ({ data: [] }),
  useVociPiano: (): { data: [] } => ({ data: [] }),
}));
vi.mock("@/hooks/useGeneraleContratto", () => ({ useDatiContratto: () => ({ data: m.contratto && { ...m.contratto, permessi: { importi: true, modifica: false } } }) }));
// Il documento originale ha i suoi test in contrattoAppaltoOriginale.test.tsx.
vi.mock("@/components/orders/generali/contratto/DocumentoContrattoAppalto", () => ({ DocumentoContrattoAppalto: (): null => null }));
vi.mock("@/components/orders/generali/PerPartire", () => ({ PerPartire: (): ReactElement => <p>Per partire</p> }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => m.mobile }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditOrders: m.canEditOrders, isLoading: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" } }) }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({}), useQuery: () => ({ data: {} }) }));
vi.mock("@/hooks/useAppaltatoreModule", () => ({ useAppaltatoreModuleEnabled: () => false }));
vi.mock("@/components/orders/generali/CollegaCommesseDialog", () => ({ CollegaCommesseDialog: (): null => null }));
vi.mock("@/components/orders/generali/ModificaGeneraleDialog", () => ({ ModificaGeneraleDialog: (): null => null }));
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => m.navigate,
}));
// Un modulo pronto (il contratto) e uno no (il piano): solo il primo deve comparire, e solo per l'appalto.
vi.mock("@/components/orders/generali/moduli/ContrattoScheda", () => ({
  modulo: { pronto: true, titolo: "Contratto e SAL", telefono: false, Scheda: (): ReactElement => <p>Scheda del contratto</p>, Riquadro: (): ReactElement => <p>Riquadro del contratto</p> },
}));
// Il piano economico è pronto (30/10): qui resta «non pronto» per provare che un modulo spento non compare.
vi.mock("@/components/orders/generali/moduli/PianoScheda", () => ({
  modulo: { pronto: false, titolo: "Piano economico", telefono: false, Scheda: (): null => null },
}));
// Anche gli investitori sono pronti (30/10): qui restano «non pronti», per la stessa prova.
vi.mock("@/components/orders/generali/moduli/InvestitoriScheda", () => ({
  modulo: { pronto: false, titolo: "Investitori", telefono: false, Scheda: (): null => null },
}));
// Il modulo delle unità vero ha i suoi test (generaleUnita.test.tsx): qui resta spento, così lo sviluppo non ha moduli pronti.
vi.mock("@/components/orders/generali/moduli/UnitaScheda", () => ({
  modulo: { pronto: false, titolo: "Unità e vendite", telefono: true, Scheda: (): null => null },
}));
// I moduli veri, man mano che diventano pronti, non devono cambiare queste prove: qui conta il meccanismo.
vi.mock("@/components/orders/generali/moduli/DocumentiScheda", () => ({
  modulo: { pronto: false, titolo: "Documenti", telefono: true, Scheda: (): null => null },
}));
vi.mock("@/hooks/useCommesseGenerali", () => ({
  useRiepilogoGenerale: () => ({ data: m.riepilogo, isLoading: false, isError: false, refetch: vi.fn() }),
  useScollegaCommessa: () => ({ mutate: vi.fn(), isPending: false }),
  messaggioGenerale: (_e: unknown, cosa: string) => `errore ${cosa}`,
  useImpostazioniCommesseGenerali: () => ({ modelli: m.modelli, disponibile: true, isLoading: false, salva: { mutate: m.salva, isPending: false }, commessaCliente: m.commessaCliente, commessaInterna: false, salvaCommessaInterna: { mutate: vi.fn(), isPending: false }, salvaCommessaCliente: { mutate: m.salvaCliente, isPending: false } }),
  // Usato da PerLavorare: senza questo export il mock fa fallire l'intero file.
  usePrerequisitiGenerale: () => ({ data: undefined as unknown, isLoading: false, isError: false }),
  // La superficie si scrive dal quadro previsionale (SuperficieAMano, 16/11/2026).
  useSalvaDatiGenerale: () => ({ mutate: m.salvaDati, isPending: false }),
}));

// I metri quadri del quadro previsionale/reale vengono dalle unità (16/11/2026).
vi.mock("@/hooks/useGeneraleUnita", () => ({
  useUnitaGenerale: () => ({ data: m.unita, isLoading: false, isError: false }),
}));

import { CommessaGeneraleDettaglio } from "@/components/orders/generali/CommessaGeneraleDettaglio";
import CommesseGeneraliConfig from "@/components/settings/CommesseGeneraliConfig";

const permessiPieni = { importi: true, costi: true, margini: true };
const riepilogo = (permessi = permessiPieni): RiepilogoGenerale => ({
  generale: { id: "g", codice: "C-014", nome: "Appalto scuole 2027", cliente: "Comune di Prova", clienteId: "cli", modello: "appalto", creataIl: null, valore: permessi.importi ? 2_970_000 : null },
  figlie: [
    { id: "a", codice: "ODL-1", nome: "Scuola Rodari", stato: null, statoNome: "In corso", statoColore: "#f59e0b", indirizzo: null, inizio: null, fine: null, avanzamento: 60,
      importo: permessi.importi ? 1_500_000 : null, eseguito: permessi.importi ? 900_000 : null, fatturato: permessi.importi ? 800_000 : null, incassato: permessi.importi ? 600_000 : null,
      costo: permessi.costi ? 700_000 : null, margine: permessi.margini ? 100_000 : null },
    { id: "b", codice: "ODL-2", nome: "Scuola Collodi", stato: null, statoNome: null, statoColore: null, indirizzo: null, inizio: null, fine: null, avanzamento: 40,
      importo: permessi.importi ? 900_000 : null, eseguito: permessi.importi ? 360_000 : null, fatturato: permessi.importi ? 394_000 : null, incassato: permessi.importi ? 300_000 : null,
      costo: permessi.costi ? 420_000 : null, margine: permessi.margini ? -60_000 : null },
  ],
  permessi,
});

const disegna = () => render(<MemoryRouter><CommessaGeneraleDettaglio generaleId="g" /></MemoryRouter>);
const apriImportiLavori = () => fireEvent.click(screen.getByRole("button", { name: "Importi per lavoro" }));
const IndirizzoAttuale = () => <output aria-label="Indirizzo attuale">{useLocation().search}</output>;

beforeEach(() => {
  m.piano = null;
  m.fotografie = [];
  m.riepilogo = riepilogo();
  m.mobile = false;
  m.contratto = undefined;
  m.canEditOrders = true;
  m.modelli = [];
  m.salva.mockReset();
  m.salvaDati.mockReset();
  m.navigate.mockReset();
  m.quote = { totale: 0, criterio: "parti_uguali", motivo: "", perFiglia: new Map() };
  m.costoErrore = false;
  m.riprovaCosto.mockReset();
  m.unita = undefined;
});
afterEach(cleanup);

describe("la pagina della commessa generale", () => {
  it("dice cos'è, di chi è e quanti lavori collegati contiene", () => {
    disegna();
    expect(screen.getByRole("heading", { level: 1, name: "Appalto scuole 2027" })).toBeVisible();
    expect(screen.getByText("Commessa generale · Appalto a contratto")).toBeVisible();
    expect(screen.getByText(/Committente: Comune di Prova · 2 lavori collegati/)).toBeVisible();
  });

  it("il contratto scala: valore, da assegnare, eseguito, fatturato e incassato con le stesse basi", () => {
    disegna();
    const scala = screen.getByRole("region", { name: "La commessa in numeri" });
    expect(within(scala).getByText("Valore del contratto").closest(".dato")).toHaveTextContent(/2\.970\.000/);
    expect(within(scala).getByText("Fatturato", { selector: ".dato-nome > span" }).closest(".dato")).toHaveTextContent(/1\.194\.000/);
    expect(within(scala).getByText("Da assegnare").closest(".dato")).toHaveTextContent(/570\.000/);
    expect(within(scala).getByText("Incassato")).toBeVisible();
    expect(within(scala).getByText(/900\.000\s+€/, { selector: "dd span" })).toBeVisible();
  });

  it("mostra gli indicatori sotto le schede e prima dei lavori, e gli importi dei lavori solo su richiesta", () => {
    disegna();
    const numeri = screen.getByRole("region", { name: "La commessa in numeri" });
    const schede = screen.getByRole("tablist", { name: "Schede della commessa" });
    const lavori = screen.getByRole("region", { name: /Lavori collegati/ });
    expect(schede.compareDocumentPosition(numeri) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(numeri.compareDocumentPosition(lavori) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(lavori).queryByRole("columnheader", { name: "Margine a oggi" })).not.toBeInTheDocument();
    apriImportiLavori();
    expect(within(lavori).getByRole("columnheader", { name: "Margine a oggi" })).toBeVisible();
  });

  it("apre il quadro completo in Panoramica e permette di ridurlo", () => {
    disegna();
    const numeri = screen.getByRole("region", { name: "La commessa in numeri" });
    expect(within(numeri).getByRole("table", { name: "Previsionale e reale" })).toBeVisible();
    const riduci = within(numeri).getByRole("button", { name: "Riduci i numeri" });
    expect(riduci).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(riduci);
    expect(within(numeri).queryByRole("table", { name: "Previsionale e reale" })).not.toBeInTheDocument();
    fireEvent.click(within(numeri).getByRole("button", { name: "Dettaglio dei numeri" }));
    expect(within(numeri).getByRole("table", { name: "Previsionale e reale" })).toBeVisible();
  });

  it("una commessa in perdita compare tra le cose da guardare, e il margine è rosso nella tabella", () => {
    disegna();
    expect(screen.getByText("ODL-2 è in perdita.")).toBeVisible();
    apriImportiLavori();
    const riga = screen.getByRole("link", { name: /^Scuola Collodi/ }).closest("tr")!;
    expect(within(riga).getByText(/-60\.000\s+€/)).toHaveClass("text-destructive");
  });

  it("«Nuovo lavoro collegato» apre la creazione con generale e committente già scelti", () => {
    disegna();
    fireEvent.click(screen.getAllByRole("button", { name: /Nuovo lavoro collegato/ })[0]);
    expect(m.navigate).toHaveBeenCalledWith("/azienda/ordini/nuovo?generale=g&customer_id=cli");
  });

  it("chi non vede gli importi non vede euro né la scala, solo quante commesse e l'avanzamento", () => {
    m.riepilogo = riepilogo({ importi: false, costi: false, margini: false });
    disegna();
    expect(screen.queryByText(/€/)).not.toBeInTheDocument();
    expect(screen.queryByText("Valore del contratto")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Dettaglio dei numeri|Importi per lavoro/ })).not.toBeInTheDocument();
    expect(screen.getAllByText("Avanzamento").length).toBeGreaterThan(0);
  });

  it("l'utile mese per mese sta in Panoramica, con la prima fotografia e la nota che cresce a fine mese", () => {
    m.fotografie = [{ mese: "2026-11", ricaviPrevisti: 1000, costiPrevisti: 700, ricaviStima: 1000, costiStima: 760 }];
    disegna();
    const grafico = screen.getByRole("region", { name: "Utile mese per mese" });
    expect(within(grafico).getByText("Stimato a nov 2026")).toBeVisible();
    expect(within(grafico).getByText("240 €")).toBeVisible();
    expect(within(grafico).getByText("−60 € sul previsto")).toBeVisible();
    expect(within(grafico).getByText(/Aggiornamento automatico il 30, a febbraio l’ultimo giorno/)).toBeVisible();
    // In questa prova la scheda del piano è spenta: niente collegamento verso Andamento.
    expect(within(grafico).queryByRole("button", { name: /Dettaglio in Andamento/ })).not.toBeInTheDocument();
  });

  it("chi non vede i margini non vede il grafico dell'utile, e senza storico non c'è un riquadro vuoto", () => {
    disegna();
    expect(screen.queryByRole("region", { name: "Utile mese per mese" })).not.toBeInTheDocument();
    cleanup();
    m.fotografie = [{ mese: "2026-11", ricaviPrevisti: 1000, costiPrevisti: 700, ricaviStima: 1000, costiStima: 760 }];
    m.riepilogo = riepilogo({ importi: true, costi: true, margini: false });
    disegna();
    expect(screen.queryByRole("region", { name: "Utile mese per mese" })).not.toBeInTheDocument();
  });

  it("da telefono si legge soltanto: niente bottoni per creare, collegare o modificare", () => {
    m.mobile = true;
    disegna();
    expect(screen.queryByRole("button", { name: /Nuovo lavoro collegato|Collega|Modifica/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Scuola Rodari/ })).toHaveAttribute("href", "/azienda/ordini/a");
  });

  it("previsionale e reale affiancati, col €/m² dalle unità", () => {
    m.riepilogo!.generale.modello = "sviluppo";
    m.unita = { unita: [{ mq: 600 }, { mq: 400 }, { mq: null }] };
    disegna();
    expect(screen.getByRole("table", { name: "Previsionale e reale" })).toBeVisible();
    expect(screen.getAllByRole("link", { name: "Unità e vendite" })[0]).toHaveAttribute("href", "/azienda/ordini/g?scheda=unita&vista-unita=tabella");
    expect(screen.getByRole("link", { name: "Fatture e costi" })).toHaveAttribute("href", "/azienda/ordini/g?scheda=cantiere&vista-cantiere=contabilita");
    expect(screen.getByRole("link", { name: "Piano economico" })).toHaveAttribute("href", "/azienda/ordini/g?scheda=piano&vista-piano=voci");
    // 1.000 m² da due unità; la terza non ha la superficie e lo si dice.
    expect(screen.getByText(/1000 m²/, { selector: ".quadro-prev-mq" })).toBeVisible();
    expect(screen.getByText(/2 unità, 1 senza metri quadri/)).toBeVisible();
    expect(screen.getByText(/Superficie parziale/)).toBeVisible();
    expect(screen.queryByText("2970 €/m²")).toBeNull();
    expect(screen.queryByText(/1194 €\/m²/)).toBeNull();
    expect(screen.queryByText(/1120 €\/m²/)).toBeNull();
  });

  it("usa solo le parti attive e mostra i prezzi al m² con la superficie completa", () => {
    m.riepilogo!.generale.modello = "sviluppo";
    m.unita = { unita: [{ mq: 600 }, { mq: 400 }, { mq: 1000, divisaIl: "2026-01-01" }] };
    disegna();
    // Previsto: il valore della generale (2.970.000) su 1.000 m².
    expect(screen.getByText("2970 €/m²")).toBeVisible();
    // Le sole fatture non identificano la superficie venduta.
    expect(screen.queryByText(/1194 €\/m²/)).toBeNull();
    expect(screen.getByText(/1120 €\/m²/)).toBeVisible();
  });

  it("nell'operazione immobiliare senza superficie la si scrive da lì", () => {
    m.riepilogo!.generale.modello = "sviluppo";
    m.unita = { unita: [] };
    disegna();
    expect(screen.getByText(/Per i €\/m² serve la superficie vendibile/)).toBeVisible();
    // Nessun valore al metro quadro: il testo d'aiuto non è un numero.
    expect(screen.queryByText(/^[\d.]+ €\/m²/)).not.toBeInTheDocument();
    // Il campo si apre lì, senza passare dalla scheda Dati (che nessuno compila).
    fireEvent.click(screen.getByRole("button", { name: /metti la superficie/ }));
    fireEvent.change(screen.getByLabelText(/Superficie vendibile in metri quadri/), { target: { value: "1.250" } });
    fireEvent.click(screen.getByRole("button", { name: /Salva la superficie/ }));
    expect(m.salvaDati).toHaveBeenCalledWith({ area: { mq_vendibili: 1250 } }, expect.anything());
  });

  it("l'appalto non chiede superficie vendibile e distingue il valore principale dai lavori collegati", () => {
    m.riepilogo!.generale.valore = null;
    disegna();
    expect(screen.queryByText(/Per i €\/m² serve la superficie vendibile/)).not.toBeInTheDocument();
    expect(screen.getByText("Importo dei lavori collegati")).toBeVisible();
    expect(screen.getByText("Valore del contratto principale non indicato")).toBeVisible();
  });

  it("generale vuota: il prossimo passo, non una tabella di zeri", () => {
    m.riepilogo = { ...riepilogo(), figlie: [] };
    disegna();
    expect(screen.getByText(/Puoi lavorare direttamente sulla commessa generale/)).toBeVisible();
    expect(screen.getByRole("button", { name: /Collega commesse esistenti/ })).toBeVisible();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});

describe("Impostazioni → Tipi di commessa", () => {
  it("un interruttore per tipo; accenderne uno salva l'elenco nell'ordine giusto", () => {
    m.modelli = ["compravendita"];
    render(<MemoryRouter><CommesseGeneraliConfig puoModificare /></MemoryRouter>);
    const appalto = screen.getByRole("switch", { name: "Appalto a contratto" });
    expect(appalto).not.toBeChecked();
    expect(screen.getByRole("switch", { name: "Compra, ristruttura, vendi" })).toBeChecked();
    fireEvent.click(appalto);
    expect(m.salva).toHaveBeenCalledWith(["compravendita", "appalto"], expect.anything());
  });

  it("senza il permesso gli interruttori si vedono ma non si toccano", () => {
    render(<MemoryRouter><CommesseGeneraliConfig puoModificare={false} /></MemoryRouter>);
    for (const s of screen.getAllByRole("switch")) expect(s).toBeDisabled();
  });
});

describe("le schede dei moduli", () => {
  it.each(["sal", "elenco", "misure", "subappalti"])("il collegamento diretto alla sezione %s apre il contratto anche senza scheda", sezione => {
    render(<MemoryRouter initialEntries={[`/azienda/ordini/g?sezione=${sezione}`]}><CommessaGeneraleDettaglio generaleId="g" /></MemoryRouter>);
    expect(screen.getByRole("tab", { name: "Contratto e SAL" })).toHaveAttribute("aria-selected", "true");
  });

  it("rispetta la scheda esplicita e non apre il contratto da una sezione residua", () => {
    render(<MemoryRouter initialEntries={["/azienda/ordini/g?scheda=panoramica&sezione=elenco"]}><CommessaGeneraleDettaglio generaleId="g" /></MemoryRouter>);
    expect(screen.getByRole("tab", { name: "Panoramica" })).toHaveAttribute("aria-selected", "true");
  });

  it("tornare alla Panoramica toglie la sezione del contratto ma conserva gli altri filtri", () => {
    render(<MemoryRouter initialEntries={["/azienda/ordini/g?sezione=elenco&filtro=aperti"]}><CommessaGeneraleDettaglio generaleId="g" /><IndirizzoAttuale /></MemoryRouter>);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Panoramica" }), { button: 0, ctrlKey: false });
    expect(screen.getByRole("tab", { name: "Panoramica" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText("Indirizzo attuale")).toHaveTextContent("?filtro=aperti");
  });

  it("una sezione del contratto non apre moduli non disponibili sul modello", () => {
    m.riepilogo = { ...riepilogo(), generale: { ...riepilogo().generale, modello: "sviluppo" } };
    render(<MemoryRouter initialEntries={["/azienda/ordini/g?sezione=elenco"]}><CommessaGeneraleDettaglio generaleId="g" /></MemoryRouter>);
    expect(screen.getByRole("tab", { name: "Panoramica" })).toHaveAttribute("aria-selected", "true");
  });
  it("un modulo pronto del modello aggiunge la sua scheda e il suo riquadro in Panoramica; quelli non pronti no", () => {
    disegna();
    expect(screen.getByRole("tab", { name: "Panoramica" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Contratto e SAL" })).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Piano economico" })).not.toBeInTheDocument();
    expect(screen.getByText("Riquadro del contratto")).toBeVisible();
  });

  it("la scheda si apre dall'indirizzo (?scheda=contratto)", () => {
    render(<MemoryRouter initialEntries={["/azienda/ordini/g?scheda=contratto"]}><CommessaGeneraleDettaglio generaleId="g" /></MemoryRouter>);
    expect(screen.getByRole("tab", { name: "Contratto e SAL" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Scheda del contratto")).toBeVisible();
    expect(screen.getByRole("region", { name: "La commessa in numeri" })).toBeVisible();
    const numeri = screen.getByRole("region", { name: "La commessa in numeri" });
    expect(within(numeri).getByRole("button", { name: "Dettaglio dei numeri" })).toHaveAttribute("aria-expanded", "false");
  });

  it("un'operazione che costruisce e non vende ancora: spesa nei numeri una volta sola e «Apri il cantiere» come bottone", () => {
    const base = riepilogo();
    m.riepilogo = {
      ...base,
      generale: { ...base.generale, modello: "sviluppo", valore: 4_480_000 },
      figlie: base.figlie.map((f) => ({ ...f, statoVendita: "libera", fatturato: 0, incassato: 0 })),
    };
    disegna();
    // Un solo blocco di numeri (07/12/2026): col quadro «Previsionale e reale» aperto lo speso sta lì,
    // e la casella «Speso finora» che lo ripeteva non c'è più.
    const numeri = screen.getByRole("region", { name: "La commessa in numeri" });
    expect(numeri.textContent?.match(/1\.120\.000/g)).toHaveLength(1);
    expect(within(numeri).queryByText("Speso finora")).not.toBeInTheDocument();
    // Senza piano non c'è un budget: niente barre (prima: prezzi, fatturato e incassato a zero).
    expect(screen.queryByText("Ancora da spendere")).not.toBeInTheDocument();
    expect(screen.queryByText("Da incassare")).not.toBeInTheDocument();
    expect(screen.queryByText("Fatturato")).not.toBeInTheDocument();
    const testata = document.querySelector(".generale-page-heading") as HTMLElement;
    expect(within(testata).getByRole("button", { name: "Apri il cantiere" })).toBeVisible();
    expect(within(testata).queryByRole("button", { name: /Nuova unità/ })).not.toBeInTheDocument();
  });

  it("compravendita in corso: la testata mette in fila acquisto e rivendita", () => {
    const base = riepilogo();
    m.riepilogo = {
      ...base,
      generale: { ...base.generale, modello: "compravendita", valore: 320_000, dati: { immobile: { prezzo: 185_000 } } },
      figlie: base.figlie.map((f) => ({ ...f, statoVendita: "libera", fatturato: 0, incassato: 0 })),
    };
    disegna();
    expect(screen.getByText("Acquisto").parentElement).toHaveTextContent(/185\.000/);
    expect(screen.getByText("Rivendita").parentElement).toHaveTextContent(/320\.000/);
  });

  it.each([true, false])("mostra il confronto del margine in bozza solo con i permessi necessari (%s)", margini => {
    const base = riepilogo();
    m.riepilogo = { ...base, generale: { ...base.generale, modello: "sviluppo" }, permessi: { ...base.permessi, margini } };
    m.piano = calcolaPianoEconomico({
      oggi: "2026-01-01", generaleId: "g", voci: vociPiano(ipotesiDiPartenza("sviluppo", "2026-01")),
      righe: [], incassi: [], immobiliare: true, figlie: [], unita: null,
    });
    disegna();
    expect(screen.queryByRole("region", { name: "Quadro imprenditore" })).not.toBeInTheDocument();
    const confronto = screen.queryByText("Margine a fine operazione · Bozza");
    if (!margini) expect(confronto).not.toBeInTheDocument();
    else {
      expect(confronto).toBeVisible();
      expect(confronto!.closest("a")).toHaveAttribute("href", "/azienda/ordini/g?scheda=piano&vista-piano=voci");
      expect(confronto!.closest("a")).toHaveTextContent("Stima aggiornata");
    }
  });

  it("la sintesi conserva quadro, confronto e pulsante per tornare alla vista completa", () => {
    const base = riepilogo();
    m.riepilogo = { ...base, generale: { ...base.generale, modello: "sviluppo" } };
    m.piano = calcolaPianoEconomico({
      oggi: "2026-01-01", generaleId: "g", voci: vociPiano(ipotesiDiPartenza("sviluppo", "2026-01")),
      righe: [], incassi: [], immobiliare: true, figlie: [], unita: null,
    });
    disegna();
    const quadro = within(screen.getByRole("region", { name: "La commessa in numeri" }));
    const tabella = quadro.getByRole("table", { name: "Previsionale e reale" });
    const cambio = quadro.getByRole("button", { name: "Vista sintetica" });
    cambio.focus();
    fireEvent.click(cambio);
    expect(quadro.getByRole("button", { name: "Vista completa" })).toBe(cambio);
    expect(cambio).toHaveFocus();
    expect(tabella).toBeVisible();
    expect(quadro.queryByText(/Costi registrati/)).toBeNull();
    fireEvent.click(cambio);
    expect(cambio).toHaveAccessibleName("Vista sintetica");
    expect(tabella).toBeVisible();
    expect(quadro.getByText(/Costi registrati/)).toBeVisible();
  });

  it("mostra come provvisoria la stima a finire separandola dal budget originario",()=>{
    const base=riepilogo();
    m.riepilogo={...base,generale:{...base.generale,modello:"sviluppo"}};
    m.piano=calcolaPianoEconomico({oggi:"2026-01-01",generaleId:"g",
      voci:vociPiano(ipotesiDiPartenza("sviluppo","2026-01")),righe:[],incassi:[],immobiliare:true,figlie:[],unita:null});
    m.piano.budgetCompleto=false;
    disegna();
    expect(screen.getByRole("heading", { name: "La commessa in numeri" })).toBeVisible();
    const area=screen.getByText("Margine a fine operazione · Bozza").closest("a")!;
    expect(area).toHaveTextContent("Stima provvisoria");
    expect(area).not.toHaveTextContent("Margine a budget");
    expect(area).not.toHaveTextContent("Variazione sul budget");
    expect(area).toHaveTextContent("Costi registrati");
  });

  it("una prenotazione senza incassi mantiene la vista cantiere", () => {
    const base = riepilogo();
    m.riepilogo = {
      ...base,
      generale: { ...base.generale, modello: "sviluppo" },
      figlie: base.figlie.map((f, i) => ({ ...f, statoVendita: i === 0 ? "prenotata" : "libera", fatturato: 0, incassato: 0, residuoUnita: i === 0 ? f.importo : 0 })),
    };
    disegna();
    const numeri = screen.getByRole("region", { name: "La commessa in numeri" });
    expect(within(numeri).queryByText("Vendite confermate", { selector: ".dato-nome > span" })).toBeNull();
    expect(within(numeri).queryByText("Da incassare")).toBeNull();
    expect(within(numeri).queryByText(/Picco|Fabbisogno stimato/i)).toBeNull();
    expect(within(document.querySelector(".generale-page-heading") as HTMLElement).getByRole("button",{name:"Apri il cantiere"})).toBeVisible();
    expect(screen.queryByText("Speso finora")).not.toBeInTheDocument();
  });

  it("un modello che non usa il modulo non ne mostra la scheda", () => {
    m.riepilogo = { ...riepilogo(), generale: { ...riepilogo().generale, modello: "sviluppo" } };
    disegna();
    expect(screen.queryByRole("tab", { name: "Contratto e SAL" })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Cantiere" })).toBeInTheDocument();
  });

  it("da telefono una scheda che non lo dichiara non compare, ma il suo riquadro in Panoramica sì", () => {
    m.mobile = true;
    disegna();
    expect(screen.queryByRole("tab", { name: "Contratto e SAL" })).not.toBeInTheDocument();
    expect(screen.getByText("Riquadro del contratto")).toBeInTheDocument();
  });

  it("nell'appalto la barra che scala ha anche «A SAL», appena c'è il contratto", () => {
    disegna();
    expect(screen.queryByText("A SAL")).not.toBeInTheDocument();
    cleanup();
    m.contratto = { contratto: { importoBase: 100_000, ribassoPct: 0, oneriSicurezza: 0 }, atti: [], sal: [{ diContratto: true, stato: "emesso", numero: 1, cumulativo: 40_000, netto: 36_000, al: "2026-10-01" }] };
    disegna();
    expect(screen.getByText("A SAL").parentElement).toHaveTextContent(/40\.000/);
  });

  it("appalto: in testata i giorni alla fine contrattuale, e in ritardo la penale col tetto", () => {
    const contratto = (fine: string) => ({ contratto: { importoBase: 100_000, ribassoPct: 0, oneriSicurezza: 0, dataFinePrevista: fine, dataUltimazione: null as string | null, penaleGiornaliera: 100, penaleMassimaPct: 10 }, atti: [] as never[], sal: [] as never[] });
    m.contratto = contratto("2099-01-01") as never;
    disegna();
    expect(screen.getByText("Fine lavori").closest(".generale-kpi")).toHaveTextContent(/tra \d+ giorni/);
    cleanup();
    m.contratto = contratto("2020-01-01") as never;
    disegna();
    const kpi = screen.getByText("Fine lavori").closest(".generale-kpi") as HTMLElement;
    expect(kpi).toHaveTextContent(/giorni di ritardo/);
    expect(kpi).toHaveTextContent(/penale maturata 10\.000.*al tetto/);
  });

  it("«Per partire» è per chi può fare i passi, non per chi legge da telefono", () => {
    disegna();
    expect(screen.getByText("Per partire")).toBeInTheDocument();
    cleanup();
    m.mobile = true;
    disegna();
    expect(screen.queryByText("Per partire")).not.toBeInTheDocument();
  });
});

describe("costi comuni nella panoramica", () => {
  it("sospende il margine della singola lavorazione quando i costi comuni non sono leggibili", () => {
    m.quote = null;
    m.costoErrore = true;
    disegna();
    apriImportiLavori();
    const riga = screen.getByRole("link", { name: /^Scuola Collodi/ }).closest("tr")!;
    expect(within(riga).getByText("Non disponibile")).toBeVisible();
    expect(within(riga).queryByText(/-60\.000\s+€/)).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Riprova" }));
    expect(m.riprovaCosto).toHaveBeenCalledOnce();
  });
  it("il margine diventa quello dell'operazione e ogni commessa porta la sua quota", () => {
    m.quote = { totale: 50_000, criterio: "importo", motivo: "Ripartiti in proporzione all'importo.", perFiglia: new Map([["a", { importo: 31_250, parte: 0.625, base: 1 }], ["b", { importo: 18_750, parte: 0.375, base: 1 }]]) };
    disegna();
    expect(screen.getByText("Margine dell'operazione")).toBeVisible();
    apriImportiLavori();
    // 100.000 − 60.000 delle commesse, meno 50.000 di costi comuni
    expect(screen.getAllByText(/-10\.000\s+€/).length).toBeGreaterThan(0);
    const rodari = screen.getByRole("link", { name: /^Scuola Rodari/ }).closest("tr")!;
    expect(within(rodari).getByText(/quota comuni −31\.250/)).toBeInTheDocument();
    expect(within(rodari).getByText(/68\.750\s+€/)).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Margine a oggi" })).toBeInTheDocument();
  });
});

it("mostra il rapporto completo tra prezzi e stima anche oltre il 100% in sviluppo", () => {
  const base = riepilogo();
  m.riepilogo = { ...base, generale: { ...base.generale, modello: "sviluppo", valore: 620000 },
    figlie: base.figlie.map((f, i) => ({ ...f, importo: i === 0 ? 402000 : 410000, statoVendita: i === 0 ? "rogitata" : "libera", costo: 0 })) };
  disegna();
  expect(screen.getByText("Prezzi delle unità").parentElement).toHaveTextContent("131%");
  expect(screen.getByText("Il margine si valuta a fine operazione")).toBeVisible();
});
