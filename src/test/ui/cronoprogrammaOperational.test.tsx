import "@testing-library/jest-dom/vitest";
import {cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {CronoprogrammaCommessa} from "@/components/orders/CronoprogrammaCommessa";
const m = vi.hoisted(() => ({salva:vi.fn(), edit: false, mobile: false, costs: false, amounts: false, loading: false, phaseError: false, reportError: false, phases: [] as object[], reports: [] as object[], refetchPhases: vi.fn(), refetchReports: vi.fn()}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-1" }, user: { id: "utente-1" } }) }));
vi.mock("@/hooks/useCostiDirettiFasi", () => ({ useCostiDirettiFasi: () => ({ data: undefined as unknown }) }));
vi.mock("@/hooks/use-mobile", () => ({useIsMobile: () => m.mobile}));
vi.mock("@/hooks/usePermissions", () => ({usePermissions: () => ({canEditOrders: m.edit, canViewCosts: m.costs, canViewOrderAmounts: m.amounts})}));
vi.mock("@/hooks/useOrderWorkPhases", () => ({useOrderWorkPhases: () => ({spostaDate:{mutateAsync:m.salva}, phases: m.phases, materials: [] as unknown[], allAssignments: [] as unknown[], isLoading: m.loading, isError: m.phaseError, refetch: m.refetchPhases})}));
vi.mock("@/hooks/useCalendarioCantiere", () => ({ useCalendarioCantiere: () => ({ lavorativo: () => true, sabato: false, setSabato: () => {} }) }));
vi.mock("@/hooks/useSottofasi", () => ({useSottofasi: () => ({perFase: new Map()})}));
vi.mock("@/hooks/useCronoprogramma", () => ({useCronoprogramma: () => ({rapportini: m.reports, firmaPreventivo: null as null, isLoading: false, isError: m.reportError, refetch: m.refetchReports})}));
vi.mock("@/hooks/useCostiMaterialiFasi", () => ({useCostiMaterialiFasi: () => ({data: undefined as undefined})}));
vi.mock("@/hooks/useVociPrevisteFasi", () => ({ useVociPrevisteFasi: () => ({ data: [] as unknown[] }) }));
vi.mock("@/hooks/useAvanzamentoCommessa", () => ({useAvanzamentoCommessa: () => ({daMostrare: (n: number) => n})}));
const order = {created_at: "2025-12-15", work_start_date: "2025-03-25", work_end_date: "2025-05-10", expected_date: "2026-03-15"};
const phase = (extra = {}) => ({id: "f", name: "Allestimento e demolizioni", status: "completata", percentuale: 0, start_date: "2025-03-25", end_date: "2025-03-30", completata_il: "2026-10-09", ...extra});
beforeEach(() => {vi.clearAllMocks(); m.edit = false; m.mobile = false; m.costs = false; m.amounts = false; m.loading = false; m.phaseError = false; m.reportError = false; m.phases = [phase()]; m.reports = [];});
afterEach(cleanup);
const draw = (onOpenLavorazioni = vi.fn()) => render(<CronoprogrammaCommessa orderId="o" order={order} onOpenLavorazioni={onOpenLavorazioni} />);
describe("cronoprogramma utilizzabile senza alterare dati", () => {
  it("mostra un lavoro completato senza un falso allarme aperto di 558 giorni", () => {
    draw(); expect(screen.getByText("Lavori completati · 1/1 fasi")).toBeInTheDocument();
    expect(screen.queryByText(/1 fase in ritardo/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Storico e dati da verificare/)).toBeNull();
    expect(screen.getByText(/Periodo visualizzato: 22\/03\/2025 → 13\/05\/2025/)).toBeInTheDocument();
  });
  it("mostra la chiusura senza inventare un intervallo reale", () => {
    draw(); expect(screen.getByTestId("chiusura-f")).toHaveTextContent("09/10/2026");
    expect(screen.queryByTestId("reale-f")).not.toBeInTheDocument(); expect(screen.queryByTestId("oltre-f")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name: /Allestimento e demolizioni:/}));
    expect(screen.getByText(/Chiusura registrata 09\/10\/2026 · inizio non rilevato/)).toBeInTheDocument();
  });
  it("il confronto include le date reali e non allunga i lavori chiusi fino a oggi", () => {
    draw(); fireEvent.click(screen.getByRole("button", {name: "Mostra tutto il confronto"}));
    expect(screen.getByText(/Periodo visualizzato: 22\/03\/2025 → 12\/10\/2026/)).toBeInTheDocument();
    expect(screen.queryByRole("button", {name: "Mostra tutto il confronto"})).not.toBeInTheDocument();
    expect(screen.getByRole("button", {name: "Previsto e reale"})).toHaveAttribute("aria-pressed", "true");
  });
  it("da telefono mostra il Gantt, senza selettori di scala né storico", () => {
    m.mobile = true; draw();
    expect(screen.getByRole("region", {name: /Grafico delle fasi/})).toBeInTheDocument();
    expect(screen.queryByRole("group", {name: "Scala del cronoprogramma"})).not.toBeInTheDocument();
    expect(screen.queryByText(/Storico e dati da verificare/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", {name: /Allestimento e demolizioni:/})).toBeInTheDocument();
  });
  it("permette tabella e cambio scala senza cambiare commessa o inviare mutation", () => {
    draw(); const scala = within(screen.getByRole("group", {name: "Scala del cronoprogramma"}));
    fireEvent.click(scala.getByRole("button", {name: "Mesi"}));
    expect(scala.getByRole("button", {name: "Mesi"})).toHaveAttribute("aria-pressed", "true");
    // «Elenco fasi» non c'è più (31/10/2026): si passa dal grafico alla tabella.
    expect(screen.queryByRole("button", {name: "Elenco fasi"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name: "Tabella"}));
    expect(screen.queryByRole("region", {name: /Grafico delle fasi/})).not.toBeInTheDocument();
    expect(screen.getByRole("table", {name: "Tabella del cronoprogramma"})).toBeInTheDocument();
    expect(screen.getByRole("button", {name: /^PDF (previsionale|avanzamento)$/})).toBeInTheDocument();
    // Due versioni: con chi lavora o senza; di base senza.
    expect(screen.getByRole("checkbox", {name: "con chi lavora"})).not.toBeChecked();
    expect(m.refetchPhases).not.toHaveBeenCalled(); expect(m.refetchReports).not.toHaveBeenCalled();
  });
  it("non espone costi o venduto senza il relativo permesso", () => {
    m.mobile = true; draw();
    expect(screen.queryByText("Costo previsto")).not.toBeInTheDocument(); expect(screen.queryByText("Venduto")).not.toBeInTheDocument();
  });
  it("un errore sui rapportini non diventa un consuntivo vuoto e Riprova li ricarica", () => {
    m.reportError = true; draw(); // Il riquadro resta (23/12/2026), con l'errore dentro al posto della tabella.
    expect(screen.getByRole("alert")).toBeInTheDocument(); expect(screen.queryByRole("table", {name: "Tabella del cronoprogramma"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name: "Riprova"})); expect(m.refetchPhases).toHaveBeenCalledOnce(); expect(m.refetchReports).toHaveBeenCalledOnce();
  });
  it("segnala le fasi senza date e manda la pianificazione all'editor esistente", () => {
    m.phases = [phase({start_date: null, end_date: null, completata_il: null})]; const open = vi.fn(); draw(open);
    expect(screen.getByRole("region", {name: /Grafico delle fasi/})).toHaveTextContent("Senza date");
    fireEvent.click(screen.getByRole("button", {name: "Gestisci fasi e date"})); expect(open).toHaveBeenCalledOnce();
  });
  it("un rapportino inviato porta l'inizio reale senza completare la fase", () => {
    m.phases = [phase({status: "in_corso", completata_il: null, percentuale: 40, start_date: "2026-10-01", end_date: "2026-12-01"})];
    m.reports = [{data_lavoro: "2026-10-12", stato: "inviato", fasi_lavorate: [{phase_id: "f", ore: 8}]}]; draw();
    fireEvent.click(screen.getByRole("button", {name: /Allestimento e demolizioni:/}));
    expect(screen.getByText(/dal 12\/10\/2026, in corso/)).toBeInTheDocument();
    expect(screen.getByText(/8 h dichiarate/)).toBeInTheDocument(); expect(screen.queryByText(/Lavori completati ·/)).not.toBeInTheDocument();
  });
  it("un cantiere ancora aperto parte dal confronto, con oggi raggiungibile", () => {
    m.phases = [phase({status: "in_corso", completata_il: null, percentuale: 40})]; draw();
    expect(screen.getByRole("button", {name: "Previsto e reale"})).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", {name: "Vai a oggi"})).toBeInTheDocument();
    expect(screen.getByText(/1 fase in ritardo/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name: "Periodo previsto"}));
    expect(screen.getByRole("button", {name: "Periodo previsto"})).toHaveAttribute("aria-pressed", "true");
  });
  it("un cantiere privo di fasi ha un invito operativo e non uno 0% ingannevole", () => {
    m.phases = []; draw(); expect(screen.getByRole("button", {name: "Vai alle lavorazioni"})).toBeInTheDocument();
    expect(screen.queryByText(/Nessun ritardo/)).not.toBeInTheDocument();
  });
  it("le date incoerenti non generano barre reali arbitrarie", () => {
    m.mobile = true; m.phases = [phase({start_date: "2025-04-20"})]; draw();
    expect(screen.getByRole("button", {name: /Allestimento e demolizioni:/})).toBeInTheDocument();
    expect(screen.queryByText(/Scostamento storico: \+/)).not.toBeInTheDocument();
  });
});

vi.mock("@/components/orders/PianoDalPreventivo", () => ({PianoDalPreventivo: () => <div>Piano computo</div>}));
vi.mock("@/components/orders/ScenarioCantiere", () => ({ScenarioCantiere: () => <div>Simulazione cantiere</div>}));
it("presenta prima il grafico e permette di pianificare le fasi mancanti", async () => {
  m.edit = true;
  m.phases = [phase({start_date:null, end_date:null, status:"da_iniziare", completata_il:null})];
  const open = vi.fn();
  draw(open);
  const chart = screen.getByRole("region", {name:/Grafico delle fasi/});
  for (const label of [/Giorni di lavoro/, /Piano computo/, /Simulazione cantiere/]) {
    expect(chart.compareDocumentPosition(screen.getByText(label)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
  expect(screen.getByText(/Giorni di lavoro/).closest("details")).not.toHaveAttribute("open");
  fireEvent.click(screen.getByRole("button", {name:/Pianifica Allestimento/}));
  expect(open).not.toHaveBeenCalled();
  const salva=screen.getByRole("button",{name:"Conferma date"});
  expect(salva).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Inizio previsto"),{target:{value:"2026-12-21"}});
  fireEvent.change(screen.getByLabelText("Fine prevista"),{target:{value:"2026-12-18"}});
  expect(salva).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Fine prevista"),{target:{value:"2026-12-22"}});
  expect(salva).toBeEnabled();
  fireEvent.click(salva);
  expect(m.salva).toHaveBeenCalledWith([expect.objectContaining({id:"f",prima:null,fine:null,dal:"2026-12-21",al:"2026-12-22"})]);
  await screen.findByRole("button",{name:/Pianifica Allestimento/});
});

/** Un computo lungo (25/12/2026): si cerca, si filtra e si allunga una barra senza salvare per sbaglio. */
describe("cronoprogramma di un computo lungo", () => {
  const giorno = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
  const nomi = ["Scavi", "Fondazioni", "Solai", "Tetto", "Intonaci", "Massetti", "Pavimenti", "Serramenti", "Tinteggiature", "Giardino"];
  const lungo = () => nomi.map((name, i) => phase({id: `p${i}`, name, status: i ? "da_iniziare" : "in_corso", completata_il: null,
    start_date: giorno(i ? 30 + i * 5 : -20), end_date: giorno(i ? 33 + i * 5 : -10)}));
  const grafico = () => screen.getByRole("region", {name: /Grafico delle fasi/});
  const riga = (nome: string) => within(grafico()).queryByRole("button", {name: new RegExp(`^${nome}:`)});

  it("la ricerca lascia solo le fasi trovate, e se non trova nulla si torna a tutte", () => {
    m.phases = lungo(); draw();
    const cerca = screen.getByRole("searchbox", {name: "Cerca una fase"});
    fireEvent.change(cerca, {target: {value: "tetto"}});
    expect(riga("Tetto")).toBeInTheDocument(); expect(riga("Scavi")).toBeNull();
    fireEvent.change(cerca, {target: {value: "piscina"}});
    expect(screen.getByText("Nessuna fase con questo nome.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name: "Mostra tutte le fasi"}));
    expect(cerca).toHaveValue(""); expect(riga("Scavi")).toBeInTheDocument();
  });
  it("«In ritardo» mostra solo i ritardi aperti, anche nella tabella", () => {
    m.phases = lungo(); draw();
    fireEvent.click(screen.getByRole("button", {name: /^In ritardo/}));
    expect(riga("Scavi")).toBeInTheDocument(); expect(riga("Tetto")).toBeNull();
    fireEvent.click(screen.getByRole("button", {name: "Tabella"}));
    const tabella = screen.getByRole("table", {name: "Tabella del cronoprogramma"});
    expect(tabella).toHaveTextContent("Scavi"); expect(tabella).not.toHaveTextContent("Tetto");
  });
  it("con poche fasi la ricerca non occupa spazio", () => {
    draw(); expect(screen.queryByRole("searchbox", {name: "Cerca una fase"})).toBeNull();
  });
  it.each([
    ["2027-01-01", "2027-02-19"],
    ["2027-01-02", "2027-02-22"], // Dal venerdì si passa al lunedì.
  ])("il bordo propone il prossimo giorno lavorativo, Esc annulla e niente si salva senza conferma (%s)", async (oggi, fine) => {
    vi.useFakeTimers({toFake: ["Date"]});
    vi.setSystemTime(new Date(oggi + "T12:00:00Z"));
    m.edit = true; m.phases = lungo(); draw();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({width: 10_000, height: 30, top: 0, left: 0, right: 10_000, bottom: 30, x: 0, y: 0, toJSON: () => ({})});
    Object.assign(HTMLElement.prototype, {setPointerCapture: vi.fn()});
    const evento = (tipo: string, x: number) => Object.assign(new MouseEvent(tipo, {bubbles: true, cancelable: true, clientX: x, button: 0}), {pointerId: 1});
    try {
      const bordo = screen.getByRole("button", {name: "Allunga Tetto"});
      fireEvent(bordo, evento("pointerdown", 100)); fireEvent(bordo, evento("pointermove", 900));
      expect(within(grafico()).getByRole("status")).toHaveTextContent(/\d{2}\/\d{2}\/\d{4} → .* \+\d+ gg/);
      fireEvent.keyDown(bordo, {key: "Escape"}); fireEvent(bordo, evento("pointerup", 900));
      expect(within(grafico()).queryByRole("status")).toBeNull(); expect(screen.queryByRole("dialog")).toBeNull();
      fireEvent.keyDown(bordo, {key: "ArrowRight"});
      expect(await screen.findByLabelText("Fine prevista")).toHaveValue(fine);
      expect(screen.getByLabelText("Inizio previsto")).toHaveValue(giorno(45));
      expect(m.salva).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); vi.restoreAllMocks(); delete (HTMLElement.prototype as {setPointerCapture?: unknown}).setPointerCapture; }
  });
});
