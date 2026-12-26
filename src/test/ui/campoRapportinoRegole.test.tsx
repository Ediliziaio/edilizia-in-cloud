import "fake-indexeddb/auto";
import type { RapportoInCoda } from "@/lib/campo/rapportoInCoda";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CampoRapportino from "@/pages/campo/CampoRapportino";
import { summarizeCampoTime } from "@/lib/campo/timeSummary";
import { REGOLE_COME_OGGI, type RegoleCampo } from "@/lib/campo/regoleCampo";
import type { RapportinoVocaleDraft } from "@/hooks/campo/useRapportinoVocale";
import { SCHEMA_COME_OGGI, type ModuloSchema } from "../../../supabase/functions/_shared/moduliCantiere";

type Membro = {
  key: string; employee_id?: string; subappaltatore_id?: string; nome: string; squadra?: string | null;
  rapportino_inviato?: boolean; gia_registrato_da_altri?: boolean; ore_timbrate?: number | null; timbratura_aperta?: boolean;
};
const state = vi.hoisted(() => ({
  insert: vi.fn(),
  update: vi.fn(),
  comeIeri: null as unknown,
  gia: null as Record<string, unknown> | null,
  role: { isCapocantiere: false, esisteCapo: false } as { isCapocantiere: boolean; esisteCapo: boolean; isCaposquadra?: boolean },
  crew: [] as Membro[],
  regole: undefined as RegoleCampo | undefined,
  oreGia: null as { ore: number; da: string } | null,
  fasi: [] as unknown[], sottofasi: [] as unknown[],
  verificaErrore: false, verificaCaricamento: false,
  params: "", proposta: null as RapportinoVocaleDraft | null, modulo: undefined as ModuloSchema | undefined,
  progressExplicit: false, progressPhases: {} as Record<string,boolean>, progressOrder:false,
  reportFlags:null as null|{create:boolean;edit:boolean;send:boolean;loading:boolean},
}));
vi.mock('@/hooks/useWorkReportAuthorization',async(importOriginal)=>{
 const original=await importOriginal<typeof import('@/hooks/useWorkReportAuthorization')>();
 return{useWorkReportAuthorization:()=>({...original.useWorkReportAuthorization(),...state.reportFlags})};
});
vi.mock('@/hooks/campo/useFieldProgressPermissions',()=>({useFieldProgressPermissions:()=>({
  guardRequired:state.progressExplicit,
  phaseAllowed:(id:string,native:boolean)=>state.progressExplicit?state.progressPhases[id]===true:native,
  orderAllowed:(native:boolean)=>state.progressExplicit?state.progressOrder:native,
  defaultPercentage:(id:string,current:number)=>state.progressExplicit&&state.progressPhases[id]!==true?0:current,
  unavailable:false,checking:false,retry:vi.fn(),
})}));
vi.mock("@/lib/campo/sync-queue", async (importOriginal) => {
  const originale = await importOriginal<typeof import("@/lib/campo/sync-queue")>();
  return { ...originale, syncQueue: { ...originale.syncQueue, enqueue: async (voce: { payload: RapportoInCoda; operationId: string }) => {
    const { inviaRapportoInCoda } = await import("@/lib/campo/rapportoInCoda");
    await inviaRapportoInCoda(voce.payload, voce.operationId);
    return voce.operationId;
  } } };
});
vi.mock("react-router-dom", () => ({ useParams: () => ({ orderId: "order" }), useNavigate: () => vi.fn(), useSearchParams: () => [new URLSearchParams(state.params), vi.fn()] }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "worker" }, profile: { company_id: "company", first_name: "Mario", last_name: "Rossi" } }) }));
vi.mock("@/hooks/useIsCampo", () => ({ useIsCampo: () => ({ isSubappaltatore: false }) }));
vi.mock("@/hooks/useGPS", () => ({ useGPS: () => ({ requestPosition: vi.fn() }) }));
vi.mock("@/hooks/useWeatherForecast", () => ({ useWeatherForecast: () => ({ data: undefined as Map<string, { code: number }> | undefined }) }));
vi.mock("@/hooks/campo/useRapportinoVocale", () => ({ useRapportinoVocale: () => ({
  draft: state.proposta, uploading: false, transcribing: false, error: null as string | null, processAudio: vi.fn(), resetDraft: vi.fn(),
}) }));
// Il registratore vero (microfono, MediaRecorder) non c'è in jsdom: un bottone consegna la proposta dell'AI.
vi.mock("@/components/campo/RegistraGiornata", () => ({
  RegistraGiornata: ({ onCompilato }: { onCompilato: (d: RapportinoVocaleDraft) => void }) =>
    <button type="button" onClick={() => onCompilato(state.proposta!)}>Racconta la giornata a voce</button>,
}));
vi.mock("@/hooks/campo/useCampoDayTime", () => ({ useCampoDayTime: () => ({
  summary: summarizeCampoTime([], { start: new Date("2026-09-24T00:00:00Z"), end: new Date("2026-09-25T00:00:00Z"), now: new Date("2026-09-24T18:00:00Z"), includeOpen: true }),
  isSuccess: true, isError: false, refetch: vi.fn(),
}) }));
vi.mock("@/components/campo/FirmaPad", () => ({ FirmaPad: ({ label, onChange }: { label: string; onChange: (v: string | null) => void }) => <div>Firma simulata<button onClick={() => onChange("data:image/png;base64,aGVsbG8=")}>Traccia {label}</button></div> }));
vi.mock("@/lib/campo/rapportinoAssignment", () => ({ hasRapportinoAssignment: async () => true }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(), warning: vi.fn() } }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    isSuccess: queryKey[0] === "campo-quantita-sottofasi",
    data: queryKey[0] === "campo-quantita-sottofasi" ? new Map() :
    queryKey[0] === "campo-articoli-commessa-rapportino" ? [] :
    queryKey[0] === "campo-rapportino-cantiere" ? { order_code: "C-123", description: "Ristrutturazione Via Roma" } :
    queryKey[0] === "campo-fasi-commessa" ? state.fasi :
    queryKey[0] === "campo-sottofasi" ? state.sottofasi :
    queryKey[0] === "campo-ruolo" ? state.role :
    queryKey[0] === "campo-squadra" ? state.crew :
    queryKey[0] === "campo-regole-ordine" ? state.regole :
    queryKey[0] === "modulo-rapportino" ? state.modulo :
    queryKey[0] === "campo-ore-gia-registrate" ? state.oreGia :
    queryKey[0] === "campo-rapportino-gia-oggi" ? state.gia :
    queryKey[0] === "campo-cantiere-coord" ? { lat: 45, lng: 9 } :
    queryKey[0] === "campo-come-ieri" ? state.comeIeri : undefined,
    isError: queryKey[0] === "campo-rapportino-gia-oggi" && state.verificaErrore,
    isLoading: queryKey[0] === "campo-ruolo" && state.verificaCaricamento,
    refetch: vi.fn() }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: (config: { mutationFn: () => Promise<unknown>; onSuccess?: (esito?: unknown) => void; onError?: (e: unknown) => void }) => ({
    isPending: false,
    mutate: async () => { try { config.onSuccess?.(await config.mutationFn()); } catch (e) { config.onError?.(e); } },
  }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: async (_name:string,args:Record<string,unknown>)=>({data:{actor:"worker",company:args._company,order:args._order,report:args._report,create:state.reportFlags?.create??true,edit:state.reportFlags?.edit??true,send:state.reportFlags?.send??true},error:null as null}),
  from: (table: string) => {
    const result = { data: table === "campo_rapportini" ? { id: "report" } : {}, error: null as Error | null };
    let ricevuta = false;
    const lettura = async () => ricevuta ? { ...result, data: state.gia } : result;
    const query = { insert: (value: unknown) => { if (table === "campo_rapportini") state.insert(value); return query; },
      update: (value: unknown) => { if (table === "campo_rapportini") state.update(value); return query; }, in: () => query,
      select: (colonne?: string) => { ricevuta = colonne?.startsWith("invio_operazione_id") ?? false; return query; }, eq: () => query, is: () => query, single: async () => result, maybeSingle: lettura,
      then: Promise.resolve(result).then.bind(Promise.resolve(result)) };
    return query;
  }, functions: { invoke: async () => ({ data: { pdf_url: "https://local.invalid/rapportino.pdf" }, error: null as null }) },
  storage: { from: () => ({ upload: async () => ({ data: { path: "firma.png" }, error: null as null }), getPublicUrl: () => ({ data: { publicUrl: "https://local.invalid/firma.png" } }) }) },
} }));
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  state.role = { isCapocantiere: true, esisteCapo: true }; state.crew = []; state.regole = undefined; state.oreGia = null; state.gia = null; state.comeIeri = null;
  state.fasi = []; state.sottofasi = [];
  state.verificaErrore = false; state.verificaCaricamento = false;
  state.params = ""; state.proposta = null; state.modulo = undefined;
  state.progressExplicit=false;state.progressPhases={};state.progressOrder=false;
  state.reportFlags=null;
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-09-24T15:00:00+02:00"));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const ore = () => screen.queryByLabelText("Ore ordinarie su questo cantiere");
const avanti = () => fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
const invia = () => fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));

it("riapre un invio fallito con testo e foto e riusa l’identificativo del rapportino", async () => {
  state.role = { isCapocantiere: false, esisteCapo: true };
  const { SyncPermanentError, syncQueue } = await vi.importActual<typeof import("@/lib/campo/sync-queue")>("@/lib/campo/sync-queue");
  const percorso = "company/order/bozza/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa.jpg";
  const foto = `campo-rapportini/${percorso}`;
  const allegato = { percorso, bytes: new Uint8Array([20, 21]).buffer, contentType: "image/jpeg" };
  syncQueue.registerProcessor(async () => { throw new SyncPermanentError("Correggi la descrizione"); });
  const salvato = await syncQueue.enqueue<RapportoInCoda>({ type: "rapportino", operationId: "stesso-rapporto", payload: {
    company_id: "company", user_id: "worker", order_id: "order", giorno: "2026-09-24", roleType: "employee",
    campi: { descrizione_lavori: "Testo precedente", ore_lavorate: 7, foto_urls: [foto] },
    allegati: [allegato], mezzi: [], bozzaCompilata: { descrizione: "Testo precedente", oreLavorate: 7, fotoUrls: [foto] },
  } });
  const ripartenza = vi.fn().mockResolvedValue(undefined);
  try {
    await syncQueue.processQueue();
    syncQueue.registerProcessor(ripartenza);
    render(<CampoRapportino />);
    expect(await screen.findByText("Testo precedente")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Foto del rapportino in coda" })).toBeInTheDocument();
    const correggi = screen.getByRole("button", { name: "Correggi il rapportino" });
    await waitFor(() => expect(correggi).toBeEnabled());
    fireEvent.click(correggi);
    const descrizione = await screen.findByLabelText("Descrizione dei lavori");
    expect(descrizione).toHaveValue("Testo precedente");
    fireEvent.change(descrizione, { target: { value: "Testo corretto" } });
    invia();
    await waitFor(() => expect(ripartenza).toHaveBeenCalledWith(expect.objectContaining({ operationId: "stesso-rapporto",
      payload: expect.objectContaining({ campi: expect.objectContaining({ descrizione_lavori: "Testo corretto", foto_urls: [foto] }),
        allegati: [allegato] }),
    })));
  } finally {
    await syncQueue.remove(salvato);
  }
});

describe("Il capocantiere, con le ore dalle timbrature", () => {
  const squadra: Membro[] = [
    { key: "emp-1", employee_id: "1", nome: "Mario", ore_timbrate: 7.5 },
    { key: "emp-2", employee_id: "2", nome: "Luca", ore_timbrate: null },
    { key: "emp-3", employee_id: "3", nome: "Anna", ore_timbrate: 6, timbratura_aperta: true },
    { key: "emp-4", employee_id: "4", nome: "Gina", gia_registrato_da_altri: true },
    { key: "emp-5", employee_id: "5", nome: "Piero", rapportino_inviato: true },
    { key: "sub-1", subappaltatore_id: "s1", nome: "Ditta Rossi", squadra: "Ditta" },
  ];
  const apriSquadra = () => {
    state.role = { isCapocantiere: true, esisteCapo: true }; state.crew = squadra;
    state.regole = { chiCompila: "capo", oreDalle: "timbrature", avvisoScostamentoMinuti: 30 };
    render(<CampoRapportino />);
  };

  it("dice per ognuno cosa dicono le timbrature e non rimette chi è già registrato", () => {
    apriSquadra();
    expect(screen.getByRole("button", { name: /Mario.*timbrate 7h 30/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Luca.*non ha timbrato/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Anna.*ancora dentro/ })).toBeInTheDocument();
    // la ditta non timbra: nessuna nota
    expect(screen.getByRole("button", { name: "Ditta Rossi" })).toBeInTheDocument();
    // chi è già coperto non si può selezionare, e il motivo è scritto
    expect(screen.getByText(/Gina · già registrato da un collega/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Gina/ })).toBeNull();
    expect(screen.getByText(/Piero · ha mandato il suo/)).toBeInTheDocument();
  });

  it("«Seleziona chi ha timbrato» prende solo chi ha ore definitive, con le sue ore", () => {
    apriSquadra();
    fireEvent.click(screen.getByRole("button", { name: "Seleziona chi ha timbrato (1)" }));
    expect(screen.getByLabelText("Ore di Mario")).toHaveValue(7.5);
    expect(screen.queryByLabelText("Ore di Luca")).toBeNull();
    expect(screen.queryByLabelText("Ore di Anna")).toBeNull();
    // chi non ha timbrato lo aggiunge il capo, e le ore le scrive lui
    fireEvent.click(screen.getByRole("button", { name: /Luca/ }));
    expect(screen.getByLabelText("Ore di Luca")).toHaveValue(null);
    expect(screen.getByText("Non ha timbrato: scrivi tu le ore.")).toBeInTheDocument();
  });

  it("avvisa se le ore scritte si allontanano dalle timbrate più della soglia", () => {
    apriSquadra();
    fireEvent.click(screen.getByRole("button", { name: "Seleziona chi ha timbrato (1)" }));
    expect(screen.getByText("Ha timbrato 7h 30.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Ore di Mario"), { target: { value: "9" } });
    expect(screen.getByText("Ha timbrato 7h 30: hai scritto più di 1h 30.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Ore di Mario"), { target: { value: "7.7" } });
    expect(screen.getByText("Ha timbrato 7h 30.")).toBeInTheDocument();
  });

  it("invia le presenze con le ore confermate dal capo", async () => {
    apriSquadra();
    fireEvent.click(screen.getByRole("button", { name: "Seleziona chi ha timbrato (1)" }));
    fireEvent.change(screen.getByLabelText("Ore di Mario"), { target: { value: "8" } });
    avanti(); invia();
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({
      presenze: [expect.objectContaining({ employee_id: "1", nome: "Mario", ore: 8 })],
    })));
  });
});

describe("Il capocantiere, con le ore scritte a mano (come oggi)", () => {
  it("non mostra nulla di nuovo se l'azienda non ha scelto: ore vuote, nessun avviso", () => {
    state.role = { isCapocantiere: true, esisteCapo: true };
    state.crew = [{ key: "emp-1", employee_id: "1", nome: "Mario", ore_timbrate: 7.5 }];
    render(<CampoRapportino />);
    expect(screen.queryByText(/timbrate/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Seleziona chi ha timbrato/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mario" }));
    expect(screen.getByLabelText("Ore di Mario")).toHaveValue(null);
  });

  it("con il solo avviso acceso mostra il confronto con le timbrate, senza precompilare", () => {
    state.role = { isCapocantiere: true, esisteCapo: true };
    state.regole = { ...REGOLE_COME_OGGI, avvisoScostamentoMinuti: 15 };
    state.crew = [{ key: "emp-1", employee_id: "1", nome: "Mario", ore_timbrate: 6 }];
    render(<CampoRapportino />);
    fireEvent.click(screen.getByRole("button", { name: /Mario/ }));
    expect(screen.getByLabelText("Ore di Mario")).toHaveValue(null);
    fireEvent.change(screen.getByLabelText("Ore di Mario"), { target: { value: "8" } });
    expect(screen.getByText("Ha timbrato 6h: hai scritto più di 2h.")).toBeInTheDocument();
  });
});

describe("L'operaio, secondo come lavora l'azienda", () => {
  it("nel flusso misto il capo racconta il cantiere ma non inserisce ore degli altri", () => {
    state.regole = { chiCompila: "ore_proprie", oreDalle: "timbrature", avvisoScostamentoMinuti: null };
    state.role = { isCapocantiere: true, esisteCapo: true };
    state.crew = [{ key: "emp-1", employee_id: "1", nome: "Luca", ore_timbrate: 8 }];
    render(<CampoRapportino />);
    expect(ore()).toBeInTheDocument(); expect(screen.getByLabelText("Lavori svolti nella giornata")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Luca/ })).toBeNull();
  });
  it("la voce è un bottone in cima al modulo: il modulo resta lì e si può andare avanti", () => {
    render(<CampoRapportino />);
    expect(screen.getByRole("button", { name: "Racconta la giornata a voce" })).toBeInTheDocument();
    expect(screen.getByLabelText("Lavori svolti nella giornata")).toBeVisible();
    expect(screen.getByRole("button", { name: "Avanti" })).toBeEnabled();
    expect(state.insert).not.toHaveBeenCalled();
  });
  it("un link vocale aspetta il ruolo e resta nel flusso di sole ore quando lo sceglie l'azienda", () => {
    state.params = "input=voce";
    state.verificaCaricamento = true;
    const view = render(<CampoRapportino />);
    expect(screen.queryByRole("button", { name: "Inizia registrazione" })).toBeNull();
    state.role = { isCapocantiere: false, esisteCapo: true };
    state.regole = { chiCompila: "ore_proprie", oreDalle: "capo", avvisoScostamentoMinuti: null };
    state.verificaCaricamento = false;
    view.rerender(<CampoRapportino />);
    expect(screen.queryByRole("button", { name: "Inizia registrazione" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Compila parlando" })).toBeNull();
    expect(ore()).toBeVisible();
  });
  it("inserisce la proposta solo su conferma e conserva testo e ore già scritti", () => {
    state.role = { isCapocantiere: false, esisteCapo: true };
    state.modulo = { ...SCHEMA_COME_OGGI, blocchi: { ...SCHEMA_COME_OGGI.blocchi, materiali: false } };
    state.proposta = { trascrizione: "Ho posato i telai", dati_estratti: { lavorazione: "Posati due telai", ore_lavorate: 8,
      materiali: [{ nome: "Telaio", quantita: 2, unita: "pz" }] }, audio_duration_sec: 7 };
    render(<CampoRapportino />);
    fireEvent.change(screen.getByLabelText("Lavori svolti nella giornata"), { target: { value: "Controllato il primo piano" } });
    fireEvent.change(ore()!, { target: { value: "6.5" } });
    // Un tocco: la voce compila da sola, senza cancellare testo e ore già scritti, e niente si invia.
    fireEvent.click(screen.getByRole("button", { name: "Racconta la giornata a voce" }));
    expect(screen.getByText("Ho compilato il rapportino")).toBeVisible();
    expect(screen.getByLabelText("Lavori svolti nella giornata")).toHaveValue("Controllato il primo piano\nPosati due telai");
    expect(ore()).toHaveValue(6.5);
    expect(state.insert).not.toHaveBeenCalled();
    // «Annulla» rimette com'era prima della voce.
    fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(screen.getByLabelText("Lavori svolti nella giornata")).toHaveValue("Controllato il primo piano");
    expect(screen.queryByText("Ho compilato il rapportino")).toBeNull();
  });
  it("se il rapportino lo fa il capo, propone solo timbratura e cantiere", () => {
    state.regole = { chiCompila: "capo", oreDalle: "capo", avvisoScostamentoMinuti: null };
    state.role = { isCapocantiere: false, esisteCapo: true };
    render(<CampoRapportino />);
    expect(ore()).toBeNull();
    expect(screen.getByRole("button", { name: "Entrata e uscita" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Invia rapportino" })).toBeNull();
    expect(screen.queryByLabelText("Lavori svolti nella giornata")).toBeNull();
    expect(state.insert).not.toHaveBeenCalled();
  });

  it("non lascia aggirare la scelta aziendale con una deroga personale", () => {
    state.regole = { chiCompila: "capo", oreDalle: "capo", avvisoScostamentoMinuti: null };
    state.role = { isCapocantiere: false, esisteCapo: true };
    render(<CampoRapportino />);
    expect(screen.queryByRole("button", { name: /Scrivo io le mie ore/ })).toBeNull();
    expect(state.insert).not.toHaveBeenCalled();
  });

  it("se il cantiere non ha un capocantiere, nessuno scriverebbe le ore: le scrive lui", () => {
    state.regole = { chiCompila: "capo", oreDalle: "capo", avvisoScostamentoMinuti: null };
    state.role = { isCapocantiere: false, esisteCapo: false };
    render(<CampoRapportino />);
    expect(ore()).not.toBeNull();
    expect(screen.queryByText("Le tue ore le registra il capocantiere")).toBeNull();
  });

  it("con «ognuno il suo» scrive le sue ore come sempre", () => {
    state.regole = { chiCompila: "ognuno", oreDalle: "capo", avvisoScostamentoMinuti: null };
    state.role = { isCapocantiere: false, esisteCapo: true };
    render(<CampoRapportino />);
    expect(ore()).not.toBeNull();
  });

  it("con «ore_proprie» manda solo le sue ore: niente racconto, foto o «Altro da segnalare»", async () => {
    state.regole = { chiCompila: "ore_proprie", oreDalle: "capo", avvisoScostamentoMinuti: null };
    state.role = { isCapocantiere: false, esisteCapo: true };
    render(<CampoRapportino />);
    expect(ore()).not.toBeNull();
    expect(screen.getByText("Le tue ore di oggi")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/Ho installato il telaio/)).toBeNull();
    expect(screen.queryByText("Foto cantiere")).toBeNull();
    expect(screen.queryByText(/Altro da segnalare/)).toBeNull();
    fireEvent.change(ore()!, { target: { value: "7" } });
    invia();
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ ore_lavorate: 7 })));
  });

  it("con «ore_proprie» ma senza capo in cantiere, racconta la giornata come sempre", () => {
    state.regole = { chiCompila: "ore_proprie", oreDalle: "capo", avvisoScostamentoMinuti: null };
    state.role = { isCapocantiere: false, esisteCapo: false };
    render(<CampoRapportino />);
    expect(ore()).not.toBeNull();
    expect(screen.getByText("Cosa hai fatto oggi?")).toBeInTheDocument();
    expect(screen.getByText("Foto cantiere")).toBeInTheDocument();
  });

  it("se il capo lo ha già messo nelle presenze, le sue ore non si scrivono due volte, in ogni flusso", async () => {
    state.regole = { chiCompila: "ognuno", oreDalle: "capo", avvisoScostamentoMinuti: null };
    state.role = { isCapocantiere: false, esisteCapo: true };
    state.oreGia = { ore: 8, da: "Marco Operaio" };
    render(<CampoRapportino />);
    expect(ore()).toBeNull();
    expect(screen.getByText(/Marco Operaio ha già segnato le tue ore di questa giornata \(8h\)/)).toBeInTheDocument();
    // «Oggi il capo non c'era» non ha senso: il capo c'era e le ha segnate
    expect(screen.queryByRole("button", { name: /Scrivo io le mie ore/ })).toBeNull();
    invia();
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ ore_lavorate: 0 })));
  });

  it("ma chi ha fatto ore diverse sullo stesso cantiere può aggiungerle: solo quelle in più", async () => {
    state.role = { isCapocantiere: false, esisteCapo: true };
    state.oreGia = { ore: 4, da: "Marco Operaio" };
    render(<CampoRapportino />);
    fireEvent.click(screen.getByRole("button", { name: /Ho fatto altre ore, non comprese in queste/ }));
    expect(screen.getByText(/ha già segnato 4h per te in questa giornata: scrivi qui solo le ore in più/)).toBeInTheDocument();
    fireEvent.change(ore()!, { target: { value: "3" } });
    invia();
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ ore_lavorate: 3 })));
  });
});


describe("Un rapportino diverso per chi lo compila", () => {
  const squadra: Membro[] = [
    { key: "emp-1", employee_id: "1", nome: "Mario" },
    { key: "emp-2", employee_id: "2", nome: "Luca" },
    { key: "emp-3", employee_id: "3", nome: "Anna" },
  ];

  it("l'operaio con un capo ha un passo solo: nessuna schermata di avanzamento, fine lavori o firma", () => {
    state.role = { isCapocantiere: false, esisteCapo: true };
    render(<CampoRapportino />);
    expect(screen.queryByRole("button", { name: "Avanti" })).toBeNull();
    expect(screen.getByRole("button", { name: "Invia rapportino" })).toBeInTheDocument();
    expect(screen.queryByText("Lavoro completato")).toBeNull();
    expect(screen.queryByText(/Passo \d di/)).toBeNull();
    expect(screen.getByText("Altro da segnalare (facoltativo)")).toBeInTheDocument();
    expect(screen.queryByText("Firma simulata")).toBeNull();
  });

  it("chi lavora senza un capo nominato ha il modulo corto, e il resto sta in «Altro»", () => {
    state.role = { isCapocantiere: false, esisteCapo: false };
    render(<CampoRapportino />);
    expect(screen.queryByRole("button", { name: "Avanti" })).toBeNull();
    expect(screen.getByRole("button", { name: "Invia rapportino" })).toBeInTheDocument();
    expect(screen.getByText("Altro da segnalare (facoltativo)")).toBeInTheDocument();
    expect(screen.getByText(/Avanzamento/)).toBeInTheDocument();
  });

  it("il capo usa le ore personali per sole note e le presenze quando seleziona la squadra", () => {
    state.role = { isCapocantiere: true, esisteCapo: true }; state.crew = squadra;
    render(<CampoRapportino />);
    expect(screen.getByText("Chi ha lavorato oggi?")).toBeInTheDocument();
    expect(ore()).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name:"Mario"}));
    expect(ore()).toBeNull();
    expect(screen.getByText("Cosa hai fatto oggi?")).toBeInTheDocument();
  });

  it("«Stesse ore per tutti» scrive le ore a tutti i selezionati con un tocco", async () => {
    state.role = { isCapocantiere: true, esisteCapo: true }; state.crew = squadra;
    render(<CampoRapportino />);
    expect(screen.queryByText("Stesse ore per tutti:")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mario" }));
    expect(screen.getByText("Stesse ore per tutti:")).toBeInTheDocument(); // anche con uno: un tocco invece di scrivere
    fireEvent.click(screen.getByRole("button", { name: "Luca" }));
    fireEvent.click(screen.getByRole("button", { name: "8 h" }));
    expect(screen.getByLabelText("Ore di Mario")).toHaveValue(8);
    expect(screen.getByLabelText("Ore di Luca")).toHaveValue(8);
    avanti(); invia();
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({
      presenze: [expect.objectContaining({ nome: "Mario", ore: 8 }), expect.objectContaining({ nome: "Luca", ore: 8 })],
    })));
  });

  it("«Tutta la squadra» segna tutti con un tocco e un altro tocco li toglie", () => {
    state.role = { isCapocantiere: true, esisteCapo: true }; state.crew = squadra;
    render(<CampoRapportino />);
    fireEvent.click(screen.getByRole("button", { name: "Tutta la squadra (3)" }));
    for (const nome of ["Mario", "Luca", "Anna"]) expect(screen.getByLabelText(`Ore di ${nome}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "9 h" }));
    expect(screen.getByLabelText("Ore di Anna")).toHaveValue(9);
    fireEvent.click(screen.getByRole("button", { name: "Togli tutti" }));
    expect(screen.queryByLabelText("Ore di Mario")).toBeNull();
  });

  it("la voce segna chi c'era, se il nome è nella squadra di oggi", () => {
    state.role = { isCapocantiere: true, esisteCapo: true }; state.crew = squadra;
    state.proposta = { trascrizione: "Oggi con Luca e Anna abbiamo fatto il massetto", audio_duration_sec: 9,
      dati_estratti: { lavorazione: "Massetto al primo piano", ore_lavorate: 8, team_presenti: ["Luca", "Anna", "Giuseppe"] } };
    render(<CampoRapportino />);
    fireEvent.click(screen.getByRole("button", { name: "Racconta la giornata a voce" }));
    expect(screen.getByLabelText("Ore di Luca")).toHaveValue(8);
    expect(screen.getByLabelText("Ore di Anna")).toHaveValue(8);
    expect(screen.queryByLabelText("Ore di Mario")).toBeNull();
    expect(screen.getByText("2 persone")).toBeInTheDocument();
  });

  it("se in cantiere non c'è nessuno da segnare, il capo scrive le sue ore come tutti", () => {
    state.role = { isCapocantiere: true, esisteCapo: true }; state.crew = [];
    render(<CampoRapportino />);
    expect(ore()).not.toBeNull();
  });
});

describe("Giornaliero e conferma del cliente sono percorsi diversi", () => {
  const scrivi = () => fireEvent.change(screen.getByLabelText("Lavori da confermare con il cliente"), { target: { value: "Conclusa la posa delle finestre. Nessun extra concordato." } });

  it("il rapportino non propone più di trasformarsi in collaudo", () => {
    render(<CampoRapportino />);
    avanti();
    expect(screen.getByRole("heading", { name: "Rapportino di squadra" })).toBeInTheDocument();
    expect(screen.queryByText("Collaudo col cliente")).toBeNull();
    expect(screen.queryByText("Lavoro completato")).toBeNull();
    expect(screen.queryByText("Firma del cliente")).toBeNull();
    expect(screen.getByRole("button", { name: "Invia rapportino" })).toBeInTheDocument();
  });

  it("il rapporto cliente richiede lavori, nome e una firma prima dell'invio", async () => {
    state.role = { isCapocantiere: true, esisteCapo: true };
    render(<CampoRapportino tipo="client" />);
    expect(screen.getByRole("button", { name: "Avanti" })).toBeDisabled();
    scrivi();
    expect(ore()).toBeNull();
    avanti(); avanti();
    expect(screen.getByText("Da mostrare al cliente")).toBeInTheDocument();
    const invio = screen.getByRole("button", { name: "Invia il collaudo" });
    expect(invio).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Nome e cognome del cliente"), { target: { value: "Luca Bianchi" } });
    expect(invio).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Traccia Firma del cliente" }));
    expect(invio).toBeEnabled();
    fireEvent.click(invio);
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ lavoro_completato: true, ore_lavorate: 0, ore_straordinario: 0, firma_cliente_nome: "Luca Bianchi", firma_cliente_url: expect.stringMatching(/^campo-rapportini\/company\/order\/firme\/.*_cliente\.png$/) })));
    expect(state.insert.mock.calls[0][0]).not.toHaveProperty("presenze");
  });

  it("l'operaio con un capocantiere non può inviare il rapporto cliente dal link diretto", () => {
    state.role = { isCapocantiere: false, esisteCapo: true };
    render(<CampoRapportino tipo="client" />);
    expect(screen.getByRole("alert")).toHaveTextContent("gestita dal capocantiere");
    expect(screen.getByRole("button", { name: "Avanti" })).toBeDisabled();
  });

  it("un fine lavori respinto conserva il tipo anche se aperto dal vecchio link giornaliero", async () => {
    state.gia = { id: "vecchio", stato: "rifiutato", lavoro_completato: true, descrizione_lavori: "Posa ultimata", ore_lavorate: 0 };
    render(<CampoRapportino />);
    expect(screen.getByText("Collaudo col cliente")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByDisplayValue("Posa ultimata")).toBeInTheDocument());
    avanti(); avanti();
    expect(screen.getByRole("button", { name: "Invia il collaudo" })).toBeDisabled();
    expect(state.insert).not.toHaveBeenCalled();
  });

  it("la correzione di un vecchio fine lavori conserva le ore storiche, senza azzerarle", async () => {
    state.gia = { id: "vecchio", stato: "rifiutato", lavoro_completato: true, descrizione_lavori: "Posa ultimata", ore_lavorate: 8 };
    render(<CampoRapportino tipo="client" />);
    await waitFor(() => expect(ore()).toHaveValue(8));
    avanti(); avanti();
    fireEvent.change(screen.getByLabelText("Nome e cognome del cliente"), { target: { value: "Luca Bianchi" } });
    fireEvent.click(screen.getByRole("button", { name: "Traccia Firma del cliente" }));
    fireEvent.click(screen.getByRole("button", { name: "Invia il collaudo" }));
    await waitFor(() => expect(state.update).toHaveBeenCalledWith(expect.objectContaining({ lavoro_completato: true, ore_lavorate: 8 })));
    expect(state.insert).not.toHaveBeenCalled();
  });

  it("non sostituisce il giornaliero già inviato con un fine lavori", () => {
    state.gia = { id: "giornaliero", stato: "inviato", lavoro_completato: false };
    render(<CampoRapportino tipo="client" />);
    expect(screen.queryByText(/non sostituiamo quello già inviato/)).toBeNull();
    expect(screen.getByLabelText("Lavori da confermare con il cliente")).toBeEnabled();
    expect(state.update).not.toHaveBeenCalled();
  });

  it("sospende l'invio se non riesce a controllare i doppioni", () => {
    state.verificaErrore = true;
    render(<CampoRapportino />);
    expect(screen.getByRole("button", { name: "Riprova la verifica" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Avanti" })).toBeDisabled();
  });

  it("aspetta il ruolo prima di abilitare l'invio", () => {
    state.verificaCaricamento = true;
    render(<CampoRapportino />);
    expect(screen.getByRole("button", { name: "Avanti" })).toBeDisabled();
  });

  it("offre fotocamera e galleria separate, con più foto dalla galleria", () => {
    render(<CampoRapportino />);
    expect(screen.getByLabelText("Scatta una foto")).toHaveAttribute("capture", "environment");
    expect(screen.getByLabelText("Scegli foto dalla galleria")).toHaveAttribute("multiple");
  });
});

describe("Il rapportino respinto si corregge e si rimanda", () => {
  const respinto = {
    id: "vecchio", created_at: "2026-09-24T08:00:00Z", stato: "rifiutato", motivo_rifiuto: "Mancano le foto del bagno",
    descrizione_lavori: "Posa del telaio al primo piano", ore_lavorate: 7, ore_straordinario: 0,
    foto_urls: ["https://local.invalid/foto1.jpg"], fasi_lavorate: [] as never[], presenze: [] as never[], materiali_usati: [{ nome: "Malta", quantita: 2, unita: "sacco" }],
    meteo: "nuvoloso", percentuale_avanzamento: 0,
  };

  it("lo riapre già compilato, col motivo dell'ufficio", async () => {
    state.gia = respinto;
    render(<CampoRapportino />);
    expect(screen.getByText("L’ufficio ha respinto questo rapportino")).toBeInTheDocument();
    expect(screen.getByText("Motivo: Mancano le foto del bagno")).toBeInTheDocument();
    expect(screen.queryByText(/Esiste già un rapportino per questa giornata/)).toBeNull();
    await waitFor(() => expect(screen.getByDisplayValue("Posa del telaio al primo piano")).toBeInTheDocument());
    expect(screen.getByLabelText("Ore ordinarie su questo cantiere")).toHaveValue(7);
  });

  it("lo rimanda aggiornando lo stesso rapportino, senza crearne un altro", async () => {
    state.gia = respinto;
    render(<CampoRapportino />);
    await waitFor(() => expect(screen.getByDisplayValue("Posa del telaio al primo piano")).toBeInTheDocument());
    fireEvent.change(screen.getByDisplayValue("Posa del telaio al primo piano"), { target: { value: "Posa del telaio e foto del bagno" } });
    avanti();
    fireEvent.click(screen.getByRole("button", { name: "Rimanda il rapportino" }));
    await waitFor(() => expect(state.update).toHaveBeenCalledWith(expect.objectContaining({
      stato: "inviato", motivo_rifiuto: null, approvato: false, pdf_url: null,
      descrizione_lavori: "Posa del telaio e foto del bagno", ore_lavorate: 7,
      materiali_usati: [expect.objectContaining({ nome: "Malta", quantita: 2, unita: "sacco" })],
    })));
    expect(state.insert).not.toHaveBeenCalled();
  });

  it.each(["inviato", "approvato"])("dopo un rapportino %s permette un altro invio nella stessa giornata", stato => {
    state.gia = { ...respinto, stato };
    render(<CampoRapportino />);
    expect(screen.queryByText(/Esiste già un rapportino per questa giornata/)).toBeNull();
    expect(screen.queryByText("L’ufficio ha respinto questo rapportino")).toBeNull();
    expect(screen.getByLabelText("Lavori svolti nella giornata")).toBeEnabled();
    expect(screen.getByLabelText("Lavori svolti nella giornata")).toHaveValue("");
    expect(state.update).not.toHaveBeenCalled();
  });
});

describe("Le sottofasi nel rapportino del capocantiere", () => {
  const sotto = (patch: Record<string, unknown>) => ({ id: "s1", phase_id: "f1", name: "Tracce", position: 0, peso: 1, fatta: false, fatta_il: null as string | null, ...patch });
  const apri = () => {
    state.role = { isCapocantiere: true, esisteCapo: true };
    state.fasi = [{ id: "f1", name: "Impianto elettrico", status: "in_corso", percentuale: 33 }];
    state.sottofasi = [sotto({ fatta: true }), sotto({ id: "s2", name: "Cavi", position: 1 }), sotto({ id: "s3", name: "Quadro", position: 2 })];
    render(<CampoRapportino />);
    fireEvent.change(ore()!, { target: { value: "8" } });   // le ore del capo: si confermano nel primo passo
    avanti();                                                // le fasi stanno nel secondo (l'ultimo)
    fireEvent.click(screen.getByRole("button", { name: "Impianto elettrico" }));
  };

  it("al posto dello slider: le già fatte sono ferme, le altre si dicono finite e l'anteprima cresce", () => {
    apri();
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.getByText("Già fatta")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Tracce: finita" })).toBeNull();
    // Il 33% compare due volte: nella colonna delle fasi e sopra le sottofasi. Qui conta quello delle sottofasi.
    const sottofasi = within(screen.getByRole("list", { name: "Sottofasi di Impianto elettrico" }).parentElement!);
    expect(sottofasi.getByText("33%")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cavi: finita" }));
    expect(sottofasi.getByText("67%")).toBeInTheDocument();
  });

  it("il rapportino porta le spunte, dentro la voce della fase, e l'avanzamento che ne deriva", async () => {
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Cavi: finita" }));
    invia();
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({
      fasi_lavorate: [{ phase_id: "f1", percentuale: 67, sottofasi_fatte: ["s2"], nome: "Impianto elettrico" }],
    })));
  });

  it("«ci ho lavorato» va nel rapportino come sottofase lavorata, senza cambiare l'avanzamento", async () => {
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Quadro: ci ho lavorato oggi" }));
    expect(screen.getByRole("button", { name: "Quadro: ci ho lavorato oggi" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Cavi: finita" }));
    invia();
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({
      fasi_lavorate: [{ phase_id: "f1", percentuale: 67, sottofasi_fatte: ["s2"], sottofasi_lavorate: ["s3"], nome: "Impianto elettrico" }],
    })));
  });
});

describe('Permesso di avanzamento distinto da ore e bozze',()=>{
  const phases=()=>{
    state.fasi=[{id:'f1',name:'Massetti',status:'in_corso',percentuale:40},{id:'f2',name:'Infissi',status:'in_corso',percentuale:10}];
  };
  const start=()=>{
    const view=render(<CampoRapportino/>);
    fireEvent.change(ore()!,{target:{value:'8'}});
    fireEvent.change(screen.getByLabelText('Lavori svolti nella giornata'),{target:{value:'Descrizione da conservare'}});
    avanti();return view;
  };
  it('un diniego non blocca le ore o i riferimenti alle fasi',async()=>{
    phases();state.progressExplicit=true;start();
    fireEvent.click(screen.getByRole('button',{name:'Massetti'}));
    expect(screen.getByRole('slider')).toBeDisabled();
    invia();await waitFor(()=>expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ore_lavorate:8,descrizione_lavori:'Descrizione da conservare',fasi_lavorate:[{phase_id:'f1',percentuale:0,nome:'Massetti'}]})));
  });
  it('abilita solo la fase effettivamente autorizzata',async()=>{
    phases();state.progressExplicit=true;state.progressPhases={f1:true};start();
    fireEvent.click(screen.getByRole('button',{name:'Massetti'}));fireEvent.click(screen.getByRole('button',{name:'Infissi'}));
    const sliders=screen.getAllByRole('slider');expect(sliders[0]).toBeEnabled();expect(sliders[1]).toBeDisabled();
    fireEvent.change(sliders[0],{target:{value:'55'}});invia();
    await waitFor(()=>expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({fasi_lavorate:[{phase_id:'f1',percentuale:55,nome:'Massetti'},{phase_id:'f2',percentuale:0,nome:'Infissi'}]})));
  });
  it('la revoca conserva la bozza e richiede un gesto esplicito per togliere solo gli avanzamenti',async()=>{
    phases();const view=start();fireEvent.click(screen.getByRole('button',{name:'Massetti'}));fireEvent.change(screen.getByRole('slider'),{target:{value:'65'}});
    state.progressExplicit=true;view.rerender(<CampoRapportino/>);
    expect(screen.getByRole('slider')).toBeDisabled();invia();
    const {toast}=await import('sonner');await waitFor(()=>expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('bozza contiene un avanzamento non autorizzato')));
    expect(state.insert).not.toHaveBeenCalled();expect(screen.getByRole('button',{name:'Massetti'})).toHaveAttribute('aria-pressed','true');
    fireEvent.click(screen.getByRole('button',{name:'Rimuovi solo quantità e percentuali dalla bozza'}));invia();
    await waitFor(()=>expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ore_lavorate:8,descrizione_lavori:'Descrizione da conservare',fasi_lavorate:[{phase_id:'f1',percentuale:0,nome:'Massetti'}]})));
  });
  it('un permesso quantitativo non concede la conferma firmata del cliente',()=>{
    phases();state.role={isCapocantiere:false,esisteCapo:true};state.progressExplicit=true;state.progressPhases={f1:true};render(<CampoRapportino tipo="client"/>);
    expect(screen.getByRole('alert')).toHaveTextContent('gestita dal capocantiere');expect(screen.getByRole('button',{name:'Avanti'})).toBeDisabled();
  });
  it('il diniego delle quantità lascia separate le spunte di completamento',async()=>{
    state.fasi=[{id:'f1',name:'Massetti',status:'in_corso',percentuale:0}];state.sottofasi=[{id:'s1',phase_id:'f1',name:'Posa',position:0,peso:1,fatta:false,fatta_il:null,percentuale:0}];
    state.progressExplicit=true;start();fireEvent.click(screen.getByRole('button',{name:'Massetti'}));
    const done=screen.getByRole('button',{name:'Posa: finita'});expect(done).toBeEnabled();fireEvent.click(done);invia();
    await waitFor(()=>expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({fasi_lavorate:[{phase_id:'f1',percentuale:100,sottofasi_fatte:['s1'],nome:'Massetti'}]})));
  });
});

it("il coordinatore può inviare sole note con zero ore esplicite e senza presenze", async () => {
 state.role={isCapocantiere:true,esisteCapo:true};
 state.crew=[{key:"emp-1",employee_id:"1",nome:"Mario"}];
 render(<CampoRapportino/>);
 fireEvent.change(screen.getByLabelText("Lavori svolti nella giornata"),{target:{value:"Sopralluogo documentale senza lavoro né presenze"}});
 fireEvent.change(screen.getByLabelText("Ore ordinarie su questo cantiere"),{target:{value:"0"}});
 avanti();invia();await waitFor(()=>expect(state.insert).toHaveBeenCalled());
 expect(state.insert.mock.calls[0][0]).toMatchObject({ore_lavorate:0});
 expect(state.insert.mock.calls[0][0].presenze).toBeUndefined();
});

describe("Cantieri grandi: 200 fasi", () => {
  it("mostra le fasi in corso e le prossime; le altre si trovano cercando", () => {
    state.role = { isCapocantiere: true, esisteCapo: true };
    state.fasi = Array.from({ length: 200 }, (_, i) => ({
      id: `f${i}`, name: i === 150 ? "Impianto elettrico piano terra" : `Fase ${i}`,
      status: i === 120 ? "in_corso" : "da_iniziare", percentuale: 0,
    }));
    render(<CampoRapportino />);
    fireEvent.change(ore()!, { target: { value: "8" } });
    avanti();
    expect(screen.getByRole("button", { name: "Fase 120" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Fase 199" })).toBeNull();
    expect(screen.getByText(/Le altre 192 le trovi cercando/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Cerca una fase"), { target: { value: "elettrico terra" } });
    fireEvent.click(screen.getByRole("button", { name: "Impianto elettrico piano terra" }));
    fireEvent.change(screen.getByLabelText("Cerca una fase"), { target: { value: "" } });
    // la fase scelta resta in vista anche dopo aver tolto la ricerca
    expect(screen.getByRole("button", { name: "Impianto elettrico piano terra" })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("Come l'ultimo rapportino", () => {
  it("ricopia con un tocco chi c'era con le ore e la fase ancora aperta; «Annulla» rimette com'era", () => {
    state.role = { isCapocantiere: true, esisteCapo: true };
    state.crew = [
      { key: "emp-1", employee_id: "1", nome: "Mario" },
      { key: "emp-2", employee_id: "2", nome: "Luca" },
      { key: "emp-3", employee_id: "3", nome: "Anna" },
    ];
    state.fasi = [{ id: "f1", name: "Massetti", status: "in_corso", percentuale: 40 }];
    state.comeIeri = { data_lavoro: "2026-09-23", ore_lavorate: 0, mezzi: [],
      presenze: [{ nome: "Mario", ore: 8, employee_id: "1" }, { nome: "Anna", ore: 6, employee_id: "3" }],
      fasi_lavorate: [{ phase_id: "f1", sottofasi_lavorate: [] }] };
    render(<CampoRapportino />);
    fireEvent.click(screen.getByRole("button", { name: /Come l'ultimo rapportino/ }));
    expect(screen.getByLabelText("Ore di Mario")).toHaveValue(8);
    expect(screen.getByLabelText("Ore di Anna")).toHaveValue(6);
    expect(screen.queryByLabelText("Ore di Luca")).toBeNull();
    expect(screen.getByText(/Ricopiato dal rapportino del/)).toBeInTheDocument();
    expect(screen.getByText("1 fase")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(screen.queryByLabelText("Ore di Mario")).toBeNull();
  });
});

describe("La voce segna anche le fasi", () => {
  it("«abbiamo sostituito gli infissi» seleziona la fase Sostituzione infissi, non le altre", () => {
    state.role = { isCapocantiere: false, esisteCapo: true };
    state.fasi = [
      { id: "f1", name: "Sostituzione infissi", status: "in_corso", percentuale: 10 },
      { id: "f2", name: "Impianto fotovoltaico", status: "da_iniziare", percentuale: 0 },
    ];
    state.proposta = { trascrizione: "Oggi abbiamo sostituito gli infissi al primo piano", audio_duration_sec: 8,
      dati_estratti: { lavorazione: "Sostituzione infissi primo piano" } };
    render(<CampoRapportino />);
    fireEvent.click(screen.getByRole("button", { name: "Racconta la giornata a voce" }));
    expect(screen.getByText("1 fase")).toBeInTheDocument();
  });
});

it('attende il primo snapshot senza mostrare un diniego e conserva il form ereditato a verifica conclusa',()=>{
 state.reportFlags={create:false,edit:false,send:false,loading:true};const view=render(<CampoRapportino/>);
 expect(screen.getByRole('status')).toHaveTextContent('Caricamento…');expect(screen.queryByText(/Non puoi compilare/)).toBeNull();
 state.reportFlags=null;view.rerender(<CampoRapportino/>);expect(screen.queryByText(/Non puoi compilare/)).toBeNull();
});
it('con edit3 negato invia solo lo stato della bozza persistita quando send4 è consentito',async()=>{
 state.gia={id:'report',stato:'bozza',updated_at:'versione',descrizione_lavori:'Testo già salvato',ore_lavorate:2};
 state.reportFlags={create:false,edit:false,send:true,loading:false};render(<CampoRapportino/>);
 expect(screen.queryByRole('button',{name:'Invia rapportino'})).toBeNull();fireEvent.click(screen.getByRole('button',{name:'Invia il rapportino salvato'}));
 await waitFor(()=>expect(state.update).toHaveBeenCalledWith({stato:'inviato',motivo_rifiuto:null,pdf_url:null}));expect(state.insert).not.toHaveBeenCalled();
});
it('con send4 negato non offre invio della bozza persistita',()=>{
 state.gia={id:'report',stato:'bozza',updated_at:'versione'};state.reportFlags={create:false,edit:false,send:false,loading:false};render(<CampoRapportino/>);
 expect(screen.queryByRole('button',{name:'Invia il rapportino salvato'})).toBeNull();expect(state.update).not.toHaveBeenCalled();
});
