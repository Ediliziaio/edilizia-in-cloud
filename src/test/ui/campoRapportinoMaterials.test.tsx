import { inheritedWorkReportReceipt } from "../helpers/workReportTransport";
import "fake-indexeddb/auto";
import type { RapportoInCoda } from "@/lib/campo/rapportoInCoda";
import { changeFormControl } from "@/test/helpers/changeFormControl";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CampoRapportino from "@/pages/campo/CampoRapportino";
import { summarizeCampoTime, type CampoPunch } from "@/lib/campo/timeSummary";
import type { RapportinoArticle } from "@/lib/campo/rapportinoMaterials";

const state = vi.hoisted(() => ({
  insert: vi.fn(), update: vi.fn(), timbrature: vi.fn(), error: vi.fn(), allowed: true,
  ricevute: new Map<string, Record<string, unknown>>(),
  invii: [] as Array<{ payload: RapportoInCoda; operationId: string }>,
  role: { isCapocantiere: false, esisteCapo: false } as { isCapocantiere: boolean; esisteCapo: boolean } | undefined,
  phases: [] as Array<{ id: string; name: string; status: string; percentuale: number }>,
  punches: [] as CampoPunch[], timeError: false, orderId: "order",
  crew: [] as Array<{ key: string; employee_id: string; nome: string }>,
  weather: undefined as Map<string, { code: number }> | undefined,
  articles: [] as RapportinoArticle[], articlesError: false, articlesRefetch: vi.fn(),
  deliveries: [] as RapportinoArticle[], deliveriesError: false,
  daRendere: [] as Array<Record<string, unknown>>, resi: [] as unknown[],
  prodotti: [] as Array<{ id: string; nome: string; unit_of_measure: string | null }>,
  giaUsati: new Map<string, { quantita: number | null; unita: string | null; giornate: number; unitaDiscordi: boolean }>(),
  reportDate: null as string | null, existing: null as ({ id: string; created_at: string; stato?: string; invio_operazione_id?: string; descrizione_lavori?: string; ore_lavorate?: number } & Record<string, unknown>) | null,
  dayArgs: vi.fn(), setParams: vi.fn(),
}));
vi.mock("@/lib/campo/sync-queue", async (importOriginal) => {
  const originale = await importOriginal<typeof import("@/lib/campo/sync-queue")>();
  return { ...originale, syncQueue: { ...originale.syncQueue, enqueue: async (voce: { type: string; payload: RapportoInCoda; operationId: string }) => {
    if (voce.type === "reso") { state.resi.push(voce.payload); return voce.operationId; }
    state.invii.push(voce);
    const { inviaRapportoInCoda } = await import("@/lib/campo/rapportoInCoda");
    await inviaRapportoInCoda(voce.payload, voce.operationId);
    return voce.operationId;
  } } };
});
vi.mock("react-router-dom", () => ({ useParams: () => ({ orderId: state.orderId }), useNavigate: () => vi.fn(), useSearchParams: () => [new URLSearchParams(state.reportDate ? { data: state.reportDate } : {}), state.setParams] }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "worker" }, profile: { company_id: "company", first_name: "Mario", last_name: "Rossi" } }) }));
vi.mock("@/hooks/useIsCampo", () => ({ useIsCampo: () => ({ isSubappaltatore: false }) }));
vi.mock("@/hooks/useGPS", () => ({ useGPS: () => ({ requestPosition: vi.fn() }) }));
vi.mock("@/hooks/useWeatherForecast", () => ({ useWeatherForecast: () => ({ data: state.weather }) }));
vi.mock("@/hooks/campo/useCampoDayTime", () => ({ useCampoDayTime: (...args: unknown[]) => { state.dayArgs(...args); return ({
  summary: summarizeCampoTime(state.punches, { start: new Date("2026-09-24T00:00:00Z"), end: new Date("2026-09-25T00:00:00Z"), now: new Date("2026-09-24T18:00:00Z"), includeOpen: true }),
  isSuccess: !state.timeError, isError: state.timeError, refetch: vi.fn(),
}); } }));
vi.mock("@/components/campo/FirmaPad", () => ({ FirmaPad: () => <div>Firma simulata</div> }));
vi.mock("@/lib/campo/rapportinoAssignment", () => ({ hasRapportinoAssignment: async () => state.allowed }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: state.error, loading: vi.fn(), warning: vi.fn() } }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({ data:
    queryKey[0] === "campo-quantita-sottofasi" ? new Map() :
    queryKey[0] === "campo-articoli-commessa-rapportino" ? state.articles :
    queryKey[0] === "campo-materiali-consegnati-rapportino" ? state.deliveries :
    queryKey[0] === "campo-da-rendere" ? state.daRendere :
    queryKey[0] === "campo-prodotti-listino-rapportino" ? state.prodotti :
    queryKey[0] === "campo-materiali-gia-usati" ? state.giaUsati :
    queryKey[0] === "campo-rapportino-cantiere" ? { order_code: "C-123", description: "Ristrutturazione Via Roma" } :
    queryKey[0] === "campo-fasi-commessa" ? state.phases :
    queryKey[0] === "campo-ruolo" ? state.role :
    queryKey[0] === "campo-squadra" ? state.crew :
    queryKey[0] === "campo-rapportino-gia-oggi" ? state.existing :
    queryKey[0] === "campo-cantiere-coord" ? { lat: 45, lng: 9 } : undefined,
    isSuccess: queryKey[0] === "campo-quantita-sottofasi",
    isError: (queryKey[0] === "campo-articoli-commessa-rapportino" && state.articlesError) || (queryKey[0] === "campo-materiali-consegnati-rapportino" && state.deliveriesError), refetch: state.articlesRefetch }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: (config: { mutationFn: () => Promise<unknown>; onSuccess?: (esito?: unknown) => void; onError?: (e: unknown) => void }) => ({
    isPending: false,
    mutate: async () => { try { config.onSuccess?.(await config.mutationFn()); } catch (e) { config.onError?.(e); } },
  }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: async (_name:string,args:Record<string,unknown>)=>inheritedWorkReportReceipt("worker",args),
  from: (table: string) => {
    const result = { data: table === "campo_rapportini" ? { id: "report" } : {}, error: null as Error | null };
    let ricevuta = false;
    const filtri: Record<string, unknown> = {};
    const lettura = async () => {
      if (!ricevuta) return result;
      const candidata = state.ricevute.get(String(filtri.id)) ?? (state.existing?.id === filtri.id ? state.existing : null);
      const corrisponde = candidata && Object.entries(filtri).every(([key, value]) => candidata[key] === value);
      return { ...result, data: corrisponde ? candidata : null };
    };
    const query = { insert: (value: unknown) => {
      if (table === "campo_rapportini") {
        state.insert(value);
        const row = value as Record<string, unknown>;
        state.ricevute.set(String(row.id), { ...row });
        result.data = { id: String(row.id) };
      }
      if (table === "campo_timbrature") state.timbrature(value);
      return query;
    },
      update: (value: unknown) => { if (table === "campo_rapportini") state.update(value); return query; },
      select: (colonne?: string) => { ricevuta = colonne?.startsWith("invio_operazione_id") ?? false; return query; },
      eq: (key: string, value: unknown) => { filtri[key] = value; return query; }, is: () => query, single: async () => result, maybeSingle: lettura,
      then: Promise.resolve(result).then.bind(Promise.resolve(result)) };
    return query;
  }, functions: { invoke: async () => ({ data: { pdf_url: "https://local.invalid/rapportino-v2-test.pdf" }, error: null as null }) },
} }));
beforeEach(() => { vi.clearAllMocks(); state.allowed = true; state.role = { isCapocantiere: true, esisteCapo: true }; state.phases = []; state.punches = []; state.timeError = false; state.crew = []; state.orderId = "order"; state.weather = undefined; state.articles = [{ id: "article", name: "Malta", categoria: "Materiali" }]; state.articlesError = false; });
beforeEach(() => { localStorage.clear(); state.ricevute.clear(); state.invii = []; state.reportDate = null; state.existing = null; vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-09-24T15:00:00+02:00")); });
beforeEach(() => { state.daRendere = []; state.resi = []; state.deliveries = []; state.deliveriesError = false; state.prodotti = []; });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const openMaterials = () => { render(<CampoRapportino />); changeFormControl(screen.getByLabelText("Ore ordinarie su questo cantiere"), { target: { value: "0" } }); fireEvent.click(screen.getByRole("button", { name: "Avanti" })); fireEvent.click(screen.getByRole("button", { name: "Malta" })); };

describe('Materiali consegnati: scelta esplicita senza nuovo scarico',()=>{
  it('salva lo SKU scelto senza inventare il collegamento al computo',async()=>{
    state.deliveries=[{id:'libero_stock_cement',name:'Cemento',stock_item_id:'cement',order_item_id:null,categoria:'Materiali'}];
    openMaterials();fireEvent.click(screen.getByRole('button',{name:'Rimuovi materiale Malta'}));
    fireEvent.click(screen.getByText('Dal magazzino al cantiere (1)'));
    fireEvent.click(screen.getByRole('button',{name:'Cemento'}));
    expect(screen.getByLabelText('Unità Cemento')).toHaveValue('');
    changeFormControl(screen.getByLabelText('Unità Cemento'),{target:{value:'kg'}});
    changeFormControl(screen.getByLabelText('Quantità Cemento'),{target:{value:'25'}});
    fireEvent.click(screen.getByRole('button',{name:'Invia rapportino'}));
    await waitFor(()=>expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({materiali_usati:[{nome:'Cemento',quantita:25,unita:'kg',da_furgone:false,stock_item_id:'cement'}]})));
  });
  it('un errore consegne non cancella le scelte del rapportino',()=>{
    state.deliveriesError=true;openMaterials();
    expect(screen.getByRole('alert')).toHaveTextContent('Materiali consegnati non disponibili');
    fireEvent.click(screen.getByRole('button',{name:'Riprova consegne'}));
    expect(state.articlesRefetch).toHaveBeenCalled();expect(screen.getByLabelText('Quantità Malta')).toHaveValue(1);
  });
});

describe("È avanzato del materiale? Il reso parte col rapportino", () => {
  const avanzo = (id: string, nome: string, rendibile: number) =>
    ({ stock_item_id: id, nome, unita_misura: "kg", magazzino: "Deposito", warehouse_id: "d", rendibile, gia_usato: 0, conferma: true });
  it("non chiede niente se dal magazzino non è arrivato niente", () => {
    openMaterials();
    expect(screen.queryByText("È avanzato del materiale?")).toBeNull();
  });
  it("propone l'avanzo senza quello usato oggi e lo manda come reso a sé, una volta sola", async () => {
    state.deliveries = [{ id: "libero_stock_cement", name: "Cemento", stock_item_id: "cement", order_item_id: null, categoria: "Materiali" }];
    state.daRendere = [avanzo("cement", "Cemento", 40), avanzo("sabbia", "Sabbia", 10)];
    openMaterials(); fireEvent.click(screen.getByRole("button", { name: "Rimuovi materiale Malta" }));
    fireEvent.click(screen.getByText("Dal magazzino al cantiere (1)"));
    fireEvent.click(screen.getByRole("button", { name: "Cemento" }));
    changeFormControl(screen.getByLabelText("Unità Cemento"), { target: { value: "kg" } });
    changeFormControl(screen.getByLabelText("Quantità Cemento"), { target: { value: "25" } });
    fireEvent.click(screen.getByText("È avanzato del materiale?"));
    fireEvent.click(screen.getByRole("button", { name: "Riporta tutto l’avanzo" }));
    expect(screen.getByLabelText("Quantità di Cemento")).toHaveValue("15");
    fireEvent.click(screen.getByRole("button", { name: "Rimuovi Sabbia" }));
    fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
    await waitFor(() => expect(state.resi).toHaveLength(1));
    expect(state.resi[0]).toMatchObject({ company_id: "company", user_id: "worker", order_id: "order", note: "Dal rapportino del 24/09/2026",
      righe: [{ stock_item_id: "cement", quantita: 15 }] });
    expect(state.invii).toHaveLength(1);
    expect(state.invii[0].payload.bozzaCompilata).toMatchObject({ resoSel: {} });
  });
  it("se usato e riportato insieme superano quello che c'è, si ferma prima di inviare", async () => {
    state.daRendere = [avanzo("sabbia", "Sabbia", 10)];
    openMaterials();
    changeFormControl(screen.getByLabelText("Unità Malta"), { target: { value: "kg" } });
    fireEvent.click(screen.getByText("È avanzato del materiale?"));
    fireEvent.click(screen.getByRole("button", { name: "Riporta Sabbia" }));
    changeFormControl(screen.getByLabelText("Quantità di Sabbia"), { target: { value: "11" } });
    fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
    await waitFor(() => expect(state.error).toHaveBeenCalledWith("Materiale da riportare: controlla la quantità di Sabbia."));
    expect(state.invii).toHaveLength(0); expect(state.resi).toHaveLength(0);
  });
});

describe("Prodotti del listino nel materiale libero (25/11/2026)", () => {
  it("propone i prodotti del listino e ne prende l'unità", async () => {
    state.prodotti = [{ id: "a1", nome: "GUAINA", unit_of_measure: "mq" }];
    openMaterials(); fireEvent.click(screen.getByRole("button", { name: "Rimuovi materiale Malta" }));
    const campo = screen.getByPlaceholderText("Altro materiale…");
    const elenco = document.getElementById(campo.getAttribute("list") ?? "");
    expect(elenco?.querySelector('option[value="GUAINA"]')).not.toBeNull();
    changeFormControl(campo, { target: { value: "guaina" } });
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi" }));
    expect(screen.getByLabelText("Unità GUAINA")).toHaveValue("m²");
    fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ materiali_usati: [expect.objectContaining({ nome: "GUAINA", quantita: 1, unita: "m²", article_family_id: "a1" })] })));
  });
});

describe("Giornata e invio entro il giorno successivo", () => {
  it("recupera ieri e conserva quella data nel payload e nel riepilogo", async () => {
    state.reportDate = "2026-09-23"; render(<CampoRapportino />);
    expect(screen.getByLabelText("Giornata di lavoro")).toHaveValue("2026-09-23");
    expect(state.dayArgs).toHaveBeenCalledWith("worker", "company", "2026-09-23");
    expect(screen.getByText(/entro oggi alle 23:59/)).toBeInTheDocument();
    changeFormControl(screen.getByLabelText("Ore ordinarie su questo cantiere"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
    expect(screen.getByText("23 settembre 2026")).toBeInTheDocument();
    expect(screen.getByText("Materiali usati nella giornata")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ data_lavoro: "2026-09-23", ore_lavorate: 3 })));
  });
  it.each(["2026-09-22", "2026-09-25", "broken"])("non cambia silenziosamente la data non inviabile %s", date => {
    state.reportDate = date; render(<CampoRapportino />);
    expect(screen.getByRole("alert")).toHaveTextContent("giorno successivo");
    expect(screen.getByLabelText("Giornata di lavoro")).toHaveValue(date);
    expect(screen.getByRole("button", { name: "Avanti" })).toBeDisabled();
  });
  it("blocca anche l'invio da modulo già aperto dopo la scadenza", async () => {
    state.reportDate = "2026-09-23"; render(<CampoRapportino />);
    changeFormControl(screen.getByLabelText("Ore ordinarie su questo cantiere"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
    vi.setSystemTime(new Date("2026-09-25T00:00:00+02:00"));
    fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
    await waitFor(() => expect(state.error).toHaveBeenCalledWith(expect.stringContaining("giorno successivo")));
    expect(state.insert).not.toHaveBeenCalled();
    expect(screen.getByText("4h")).toBeInTheDocument();
  });
  it.each(["inviato", "approvato"])("dopo un giornaliero %s crea un documento distinto senza sovrascrivere l'originale e senza duplicare il replay", async stato => {
    // Dal contratto main bda1af77b e migrazione documenti_operativi_multipli:
    // stessa giornata è ammessa, stessa operazione resta idempotente.
    const originale = Object.freeze({ id: "old-report", created_at: "2026-09-24T08:00:00Z", stato,
      company_id: "company", order_id: "order", user_id: "worker", data_lavoro: "2026-09-24",
      materiali_usati: [{ nome: "Cavo", stock_item_id: "old-stock", quantita: 20, unita: "m" }],
      approvato_da: stato === "approvato" ? "responsabile" : null, firma_operaio_url: "firma-originale",
      invio_operazione_id: "old-operation", descrizione_lavori: "Primo intervento già inviato", ore_lavorate: 8 });
    state.existing = originale;
    state.ricevute.set(originale.id, { ...originale });
    render(<CampoRapportino />);
    expect(screen.getByRole("button", { name: "Avanti" })).toBeEnabled();
    expect(screen.getByLabelText("Lavori svolti nella giornata")).toHaveValue("");
    changeFormControl(screen.getByLabelText("Lavori svolti nella giornata"), { target: { value: "Secondo intervento autonomo" } });
    changeFormControl(screen.getByLabelText("Ore ordinarie su questo cantiere"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
    fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
    await waitFor(() => expect(state.insert).toHaveBeenCalledTimes(1));
    const nuovo = state.insert.mock.calls[0][0] as Record<string, unknown>;
    expect(nuovo).toMatchObject({ data_lavoro: originale.data_lavoro, ore_lavorate: 2, descrizione_lavori: "Secondo intervento autonomo" });
    expect(nuovo.materiali_usati ?? []).toEqual([]);
    expect(nuovo.stato).not.toBe("approvato");
    expect(nuovo.approvato_da ?? null).toBeNull();
    expect(nuovo.firma_operaio_url ?? null).toBeNull();
    expect(nuovo.id).not.toBe(originale.id);
    expect(nuovo.id).toBe(nuovo.invio_operazione_id);
    expect(nuovo.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(nuovo.invio_operazione_id).not.toBe(originale.invio_operazione_id);
    expect(state.update).not.toHaveBeenCalled();
    expect(state.ricevute.get(originale.id)).toEqual(originale);
    const { inviaRapportoInCoda } = await import("@/lib/campo/rapportoInCoda");
    await inviaRapportoInCoda(state.invii[0].payload, state.invii[0].operationId);
    expect(state.insert).toHaveBeenCalledTimes(1);
    expect(state.update).not.toHaveBeenCalled();
    expect(state.ricevute.size).toBe(2);
    expect(state.ricevute.get(originale.id)).toEqual(originale);
  });
  it("con questo cantiere ancora aperto l'invio chiude anche la giornata: prima l'uscita, poi il rapportino", async () => {
    state.punches = [punch("entrata", "08:00")]; render(<CampoRapportino />);
    await waitFor(() => expect(screen.getByLabelText("Ore ordinarie su questo cantiere")).toHaveValue(10));
    fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
    fireEvent.click(screen.getByRole("button", { name: "Invia e chiudi la giornata" }));
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ ore_lavorate: 10 })));
    expect(state.timbrature).toHaveBeenCalledWith(expect.objectContaining({ tipo: "uscita", order_id: "order" }));
    expect(state.timbrature.mock.invocationCallOrder[0]).toBeLessThan(state.insert.mock.invocationCallOrder[0]);
  });
  it("ieri non eredita il meteo di oggi", async () => {
    state.reportDate = "2026-09-23"; state.weather = new Map([["2026-09-24", { code: 0 }]]);
    render(<CampoRapportino />);
    changeFormControl(screen.getByLabelText("Ore ordinarie su questo cantiere"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Avanti" })); fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ meteo: null as null })));
  });
  it("il meteo non si sceglie: si salva da solo dalle previsioni, senza chiederlo", async () => {
    state.weather = new Map([["2026-09-24", { code: 0 }]]);
    render(<CampoRapportino />);
    expect(screen.queryByText("Condizioni meteo")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Sole/ })).not.toBeInTheDocument();
    await new Promise(resolve => setTimeout(resolve, 20)); // le previsioni si applicano appena arrivate
    changeFormControl(screen.getByLabelText("Ore ordinarie su questo cantiere"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Avanti" })); fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ meteo: "soleggiato" })));
  });
});

describe("Rapportino mobile, interazione con API simulate", () => {
  it("conserva il prodotto di magazzino scelto senza registrare un secondo scarico", async () => {
    state.articles[0].stock_item_id = 'stock-cement';
    state.articles[0].template = { unit_of_measure: 'kg', category: null as null };
    openMaterials();
    fireEvent.click(screen.getByRole('button', { name: 'Invia rapportino' }));
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({
      materiali_usati: [expect.objectContaining({ stock_item_id: 'stock-cement', order_item_id: 'article', unita: 'kg' })],
    })));
  });
  it("mantiene il cantiere identificabile in entrambi i passi", () => {
    render(<CampoRapportino />); expect(screen.getByLabelText("Cantiere del rapportino")).toHaveTextContent("C-123");
    fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
    expect(screen.getByLabelText("Cantiere del rapportino")).toHaveTextContent("Ristrutturazione Via Roma");
  });
  it("non inventa pz quando il listino non specifica l'unità", async () => {
    openMaterials(); expect(screen.getByLabelText("Unità Malta")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
    await waitFor(() => expect(state.error).toHaveBeenCalledWith(expect.stringContaining("unità di misura")));
    expect(state.insert).not.toHaveBeenCalled();
  });
  it("recupera l'unità strutturata del listino e la conserva nel payload", async () => {
    state.articles[0].template = { unit_of_measure: "mq", category: null as null };
    openMaterials(); expect(screen.getByLabelText("Unità Malta")).toHaveValue("m²");
    fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ materiali_usati: [expect.objectContaining({ unita: "m²" })] })));
  });
  it("esclude le prestazioni classificate e separa quelle non classificate", () => {
    state.articles.push({ id: "labor", name: "Posa", categoria: "Manodopera" }, { id: "unknown", name: "Impianto", categoria: null as null });
    openMaterials();
    expect(screen.queryByRole("button", { name: "Posa" })).not.toBeInTheDocument();
    expect(screen.getByText("Articoli da verificare (1)")).toBeInTheDocument();
    expect(screen.getByText("Impianto").closest("details")).not.toHaveAttribute("open");
  });
  // Il numero da solo non dice niente: «30 pannelli» non spiega se sei a metà o se hai già sforato.
  // Nella riga ci va il saldo — quello che chi è davanti al pallet deve sapere.
  it("nella riga dice quanto ne resta", () => {
    state.articles.push({ id: "v1", name: "Pannello", categoria: "Materiale", quantity: 300, unita_misura: "pz" });
    state.giaUsati = new Map([["voce:v1", { quantita: 120, unita: "pz", giornate: 4, unitaDiscordi: false }]]);
    openMaterials();
    expect(screen.getByText("restano 180 pz")).toBeInTheDocument();
    // Il saldo non è parte del nome del comando, ma chi legge con la voce lo deve sentire.
    expect(screen.getByRole("button", { name: "Pannello" }))
      .toHaveAccessibleDescription("restano 180 pz");
  });

  // Un «restano 0» su 20 pezzi di troppo direbbe il falso: fino al 09/12/2026 era così.
  it("sforato lo dice, e lo dice in rosso", () => {
    state.articles.push({ id: "v1", name: "Pannello", categoria: "Materiale", quantity: 300, unita_misura: "pz" });
    state.giaUsati = new Map([["voce:v1", { quantita: 320, unita: "pz", giornate: 9, unitaDiscordi: false }]]);
    openMaterials();
    const saldo = screen.getByText("sforato di 20 pz");
    expect(saldo).toBeInTheDocument();
    expect(saldo.className).toContain("text-destructive");
  });

  // Materiale libero: previsto non ce n'è, quindi nessun confronto, solo quello che si è usato.
  it("senza previsto resta il solo dichiarato", () => {
    state.articles.push({ id: "v1", name: "Pannello", categoria: "Materiale" });
    state.giaUsati = new Map([["voce:v1", { quantita: 7, unita: "pz", giornate: 2, unitaDiscordi: false }]]);
    openMaterials();
    expect(screen.getByRole("button", { name: "Pannello" }).textContent).toContain("usati 7");
    expect(screen.getByRole("button", { name: "Pannello" }).textContent).not.toMatch(/restano|sforato|tutto usato/);
  });

  it("dichiarare 30 scala il saldo, e lo scala nella riga come nella scheda", () => {
    state.articles.push({ id: "v1", name: "Pannello", categoria: "Materiale", quantity: 300, unita_misura: "pz" });
    state.giaUsati = new Map([["voce:v1", { quantita: 120, unita: "pz", giornate: 4, unitaDiscordi: false }]]);
    openMaterials();
    fireEvent.click(screen.getByRole("button", { name: "Pannello" }));
    fireEvent.change(screen.getByLabelText("Quantità Pannello"), { target: { value: "30" } });
    expect(screen.getByText(/Previsto 300 pz/)).toBeInTheDocument();
    expect(screen.getAllByText(/restano 150 pz/)).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Pannello" }).textContent).toContain("restano 150 pz");
  });

  it("distingue errore caricamento articoli dalla lista vuota", () => {
    state.articlesError = true; state.articles = []; render(<CampoRapportino />);
    fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Non riesco a caricare gli articoli");
    fireEvent.click(screen.getByRole("button", { name: "Riprova materiali" })); expect(state.articlesRefetch).toHaveBeenCalled();
  });
  it("l'operaio dichiara la lavorazione svolta, non una percentuale di avanzamento", () => {
    state.role = { isCapocantiere: false, esisteCapo: true };
    state.phases = [{ id: "p", name: "Tinteggiature", status: "da_iniziare", percentuale: 0 }];
    render(<CampoRapportino />);
    // un passo solo: le lavorazioni stanno in «Altro da segnalare», senza avanzamento
    fireEvent.click(screen.getByRole("button", { name: "Tinteggiature" }));
    expect(screen.getByText(/servono ad attribuire le tue ore\. L'avanzamento lo dichiara il capocantiere/)).toBeInTheDocument();
    expect(screen.queryByText("Segna completata")).not.toBeInTheDocument();
    expect(screen.queryByText(/Avanzamento attuale/)).not.toBeInTheDocument();
    expect(screen.queryByText("→ 0%")).not.toBeInTheDocument();
  });
  it("invia articolo, quantità decimale e unità scelti nell'interfaccia", async () => {
    openMaterials();
    changeFormControl(screen.getByLabelText("Quantità Malta"), { target: { value: "2.5" } });
    changeFormControl(screen.getByLabelText("Unità Malta"), { target: { value: "kg" } });
    fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ materiali_usati: [{ nome: "Malta", quantita: 2.5, unita: "kg", order_item_id: "article", da_furgone: false }] })));
    expect(state.error).not.toHaveBeenCalled();
  });
  it("non salva una quantità nulla e conserva il materiale per correggerlo", async () => {
    openMaterials(); changeFormControl(screen.getByLabelText("Quantità Malta"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
    await waitFor(() => expect(state.error).toHaveBeenCalledWith(expect.stringContaining("quantità maggiore di zero")));
    expect(state.insert).not.toHaveBeenCalled(); expect(screen.getByLabelText("Quantità Malta")).toHaveValue(0);
  });
  it("non invia per un lavoro non assegnato", async () => {
    state.allowed = false; openMaterials();
    changeFormControl(screen.getByLabelText("Unità Malta"), { target: { value: "kg" } });
    fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
    await waitFor(() => expect(state.error).toHaveBeenCalledWith(expect.stringContaining("non assegnato"))); expect(state.insert).not.toHaveBeenCalled();
  });
  it("rimuove solo il materiale scelto senza salvare", () => {
    openMaterials(); fireEvent.click(screen.getByRole("button", { name: "Rimuovi materiale Malta" }));
    expect(screen.queryByLabelText("Quantità Malta")).not.toBeInTheDocument(); expect(state.insert).not.toHaveBeenCalled();
  });
  it("non abilita percentuali di fase quando il ruolo non è stato verificato", () => {
    state.role = undefined; state.phases = [{ id: "p", name: "Posa", status: "in_corso", percentuale: 20 }];
    render(<CampoRapportino />); fireEvent.click(screen.getByRole("button", { name: "Avanti" })); fireEvent.click(screen.getByRole("button", { name: "Posa" }));
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
  });
  it("mantiene le percentuali per il cantiere senza capocantiere dopo verifica del ruolo", () => {
    state.phases = [{ id: "p", name: "Posa", status: "in_corso", percentuale: 20 }];
    render(<CampoRapportino />); fireEvent.click(screen.getByRole("button", { name: "Avanti" })); fireEvent.click(screen.getByRole("button", { name: "Posa" }));
    expect(screen.getByRole("slider")).toHaveValue("20");
  });
});

const punch = (tipo: string, at: string, order_id: string | null = "order"): CampoPunch => ({ tipo, timestamp_evento: `2026-09-24T${at}:00Z`, order_id });
describe("Ore del rapportino: interazione e arrivo asincrono dei dati", () => {
  it("non precompila 8 ore e richiede un valore esplicito prima dell'invio", async () => {
    render(<CampoRapportino />);
    expect(screen.getByLabelText("Ore ordinarie su questo cantiere")).toHaveValue(null);
    fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
    fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Indica le ore");
    expect(state.insert).not.toHaveBeenCalled();
  });
  it("propone solo il cantiere corrente, pause escluse", async () => {
    state.punches = [punch("entrata", "08:00"), punch("pausa_inizio", "10:00", null), punch("pausa_fine", "10:30", null), punch("uscita", "12:00", null), punch("entrata", "13:00", "other"), punch("uscita", "17:00", "other")];
    render(<CampoRapportino />);
    await waitFor(() => expect(screen.getByLabelText("Ore ordinarie su questo cantiere")).toHaveValue(3.5));
    fireEvent.click(screen.getByRole("button", { name: "Avanti" })); fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ ore_lavorate: 3.5 })));
  });
  it("non sovrascrive un valore manuale quando arrivano le timbrature", async () => {
    const page = render(<CampoRapportino />);
    changeFormControl(screen.getByLabelText("Ore ordinarie su questo cantiere"), { target: { value: "2" } });
    state.punches = [punch("entrata", "08:00"), punch("uscita", "16:00")]; page.rerender(<CampoRapportino />);
    await waitFor(() => expect(screen.getByLabelText("Ore ordinarie su questo cantiere")).toHaveValue(2));
  });
  it("meteo arrivato prima non impedisce la proposta ore successiva", async () => {
    const now = new Date();
    state.weather = new Map([[`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`, { code: 0 }]]);
    const page = render(<CampoRapportino />);
    await waitFor(() => expect(screen.getByLabelText("Ore ordinarie su questo cantiere")).toBeInTheDocument());
    state.punches = [punch("entrata", "08:00"), punch("uscita", "12:00")]; page.rerender(<CampoRapportino />);
    await waitFor(() => expect(screen.getByLabelText("Ore ordinarie su questo cantiere")).toHaveValue(4));
  });
  it("segnala la lettura fallita invece di proporre ore zero", () => {
    state.timeError = true; render(<CampoRapportino />);
    expect(screen.getByText(/Timbrature non disponibili/)).toBeInTheDocument();
    expect(screen.getByLabelText("Ore ordinarie su questo cantiere")).toHaveValue(null);
  });
  it("segnala una sequenza anomala senza precompilarla come confermata", () => {
    state.punches = [punch("uscita", "12:00")]; render(<CampoRapportino />);
    expect(screen.getByText(/Verifica le timbrature/)).toBeInTheDocument();
    expect(screen.getByLabelText("Ore ordinarie su questo cantiere")).toHaveValue(null);
  });
  it("scegliere un membro non assegna otto ore e blocca la presenza vuota", async () => {
    state.role = { isCapocantiere: true, esisteCapo: true }; state.crew = [{ key: "emp-e", employee_id: "e", nome: "Luca Bianchi" }];
    render(<CampoRapportino />);
    fireEvent.click(screen.getByRole("button", { name: "Luca Bianchi" }));
    expect(screen.getByLabelText("Ore di Luca Bianchi")).toHaveValue(null);
    fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
    fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ogni persona selezionata");
    expect(state.insert).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Modifica ore e presenze" }));
    changeFormControl(screen.getByLabelText("Ore di Luca Bianchi"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
    fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
    await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({ presenze: [{ employee_id: "e", nome: "Luca Bianchi", ore: 3 }] })));
  });
  it("il cambio cantiere non trascina ore o campi dalla bozza precedente", () => {
    const page = render(<CampoRapportino />);
    changeFormControl(screen.getByLabelText("Ore ordinarie su questo cantiere"), { target: { value: "5" } });
    state.orderId = "other"; page.rerender(<CampoRapportino />);
    expect(screen.getByLabelText("Ore ordinarie su questo cantiere")).toHaveValue(null);
  });
  it("distingue nel riepilogo le ore dell'autore dalle presenze della squadra", () => {
    state.role = { isCapocantiere: true, esisteCapo: true };
    state.crew = [{ key: "emp-e", employee_id: "e", nome: "Luca Bianchi" }];
    render(<CampoRapportino />);
    // Finché non sceglie nessuno il capo lavora da solo e scrive le sue ore (dal 14/10);
    // segnata la squadra, niente secondo campo «ore personali»: le ore sono le presenze.
    expect(screen.getByLabelText("Ore ordinarie su questo cantiere")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Luca Bianchi" }));
    expect(screen.queryByLabelText("Ore ordinarie su questo cantiere")).not.toBeInTheDocument();
    expect(screen.getByText(/Se hai lavorato anche tu/)).toBeInTheDocument();
    changeFormControl(screen.getByLabelText("Ore di Luca Bianchi"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
    // Collaudo 23/11: con le presenze la riga delle ore personali («Vedi presenze squadra») era un doppione.
    expect(screen.queryByText(/ore ordinarie/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Vedi presenze squadra")).not.toBeInTheDocument();
    expect(screen.getByText("Presenze squadra")).toBeInTheDocument();
    expect(screen.getByText("4 h")).toBeInTheDocument();
  });

});

it("registra un prodotto nuovo senza ordine, listino o magazzino e conserva l'origine dichiarata", async () => {
  state.articles = [];
  render(<CampoRapportino />);
  changeFormControl(screen.getByLabelText("Ore ordinarie su questo cantiere"), { target: { value: "0" } });
  fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
  changeFormControl(screen.getByPlaceholderText("Altro materiale…"), { target: { value: "Tubi PVC" } });
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi" }));
  changeFormControl(screen.getByLabelText("Quantità Tubi PVC"), { target: { value: "15" } });
  changeFormControl(screen.getByLabelText("Unità Tubi PVC"), { target: { value: "pz" } });
  changeFormControl(screen.getByLabelText("Provenienza di Tubi PVC"), { target: { value: "acquistato" } });
  fireEvent.click(screen.getByRole("button", { name: "Invia rapportino" }));
  await waitFor(() => expect(state.insert).toHaveBeenCalledWith(expect.objectContaining({
    materiali_usati: [{ nome: "Tubi PVC", quantita: 15, unita: "pz", provenienza: "acquistato", da_furgone: false }],
  })));
});
