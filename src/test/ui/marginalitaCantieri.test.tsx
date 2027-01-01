import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";

const stato = vi.hoisted(() => ({
  tabelle: {} as Record<string, Record<string, unknown>[]>,
  chiamate: [] as { tabella: string; metodo: string; args: unknown[] }[],
  companyId: "azienda",
  struttura: null as unknown,
  cdgInArrivo: false,
  timeoutConteggio: false,
  structureError: null as unknown,
  impostazioni: null as unknown,
  sedi: [] as unknown[],
  tipoSede: null as string | null,
  sediSelezionate: [] as string[],
  cdg: [] as unknown[],
  errore: null as unknown,
  errori: {} as Record<string, unknown>,
  refetchSedi: vi.fn(),
  refetchStruttura: vi.fn(),
  refetchCdg: vi.fn(),
}));

vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => stato.companyId }));
// Il dettaglio costi della voce (useCostiVociCollegati) legge l'azienda da useAuth: senza questo
// finto tutto il file andava rosso («useAuth must be used within an AuthProvider»).
vi.mock("@/contexts/AuthContext", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/contexts/AuthContext")>()),
  useAuth: () => ({ effectiveCompany: { id: stato.companyId }, user: { id: "utente-prova" }, role: "company_admin" }),
}));
vi.mock("@/lib/orders/archivedOrderScope", () => ({
  loadArchivedOrderIds: async (): Promise<string[]> => [],
  excludeArchivedOrders: <T,>(q: T) => q,
}));
vi.mock("@/hooks/controlloGestione/useCompanyStructure", () => ({
  useCompanyStructure: () => ({ data: stato.struttura, error: stato.structureError, refetch: stato.refetchStruttura }),
}));
vi.mock("@/hooks/controlloGestione/useMarginalitaCommesse", () => ({
  useMarginalitaCommesse: () => ({ data: stato.cdgInArrivo ? undefined : { righe: stato.cdg }, isLoading: stato.cdgInArrivo, refetch: stato.refetchCdg }),
}));
vi.mock("@/hooks/useSediAnalytics", () => ({ useSediAnalytics: () => ({ data: { sedi: stato.sedi }, isLoading: false, refetch: stato.refetchSedi }) }));
vi.mock("@/store/sedeFilterStore", () => ({ useSedeFilter: () => ({ sediSelezionate: stato.sediSelezionate, tipoSede: stato.tipoSede, periodo: { da: "", a: "" } }) }));
vi.mock("@/components/sedi/SedeFilterBar", () => ({ SedeFilterBar: () => <div role="group" aria-label="Filtri sedi">Controlli sedi disponibili</div> }));
vi.mock("@/components/sedi/SedeMargineCard", () => ({
  SedeMargineCard: ({ sede }: { sede: { nome: string; margine_pct: number } }) => <div>{`${sede.nome}: ${sede.margine_pct.toFixed(1)}%`}</div>,
}));
vi.mock("@/integrations/supabase/client", () => {
  const costruttore = (tabella: string) => {
    const righe = () => stato.tabelle[tabella] ?? [];
    let da = 0, a = Infinity;
    let conteggioEsatto = false;
    const b: Record<string, unknown> = {};
    for (const metodo of ["select", "eq", "is", "order", "limit", "range", "in", "or", "not", "gt", "returns"]) {
      b[metodo] = (...args: unknown[]) => { stato.chiamate.push({ tabella, metodo, args }); if (metodo === "select") conteggioEsatto = (args[1] as {count?:string} | undefined)?.count === "exact"; if (metodo === "range") { da = Number(args[0]); a = Number(args[1]); } return b; };
    }
    b.maybeSingle = async () => ({ data: stato.impostazioni, error: stato.errori[tabella] ?? null });
    b.then = (ok: (r: unknown) => unknown) => ok(tabella === "economia_commesse_azienda" && stato.timeoutConteggio && conteggioEsatto ? { data: null, error: {code:"57014",message:"canceling statement due to statement timeout"}, count:null } : stato.errori[tabella] ? {data:null,error:stato.errori[tabella]} : tabella === "economia_commesse_azienda" && stato.errore
      ? { data: null, error: stato.errore, count: null }
      : { data: righe().slice(da, a + 1), error: null, count: righe().length });
    return b;
  };
  const rpc = (nome: string, args: unknown) => { stato.chiamate.push({ tabella: nome, metodo: "rpc", args: [args] }); return costruttore(nome); };
  return { supabase: { from: costruttore, rpc } };
});

const scaricaCsv = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => undefined));
vi.mock("@/lib/controlloGestione/esportaTutto", async (originale) => ({ ...(await originale<Record<string, unknown>>()), scaricaCsv }));
import MarginalitaCantieri from "@/pages/azienda/MarginalitaCantieri";

const riga = (id: string, over: Record<string, unknown>) => ({
  id, company_id: "azienda", order_code: id, description: `lavori ${id}`, preventivo_contratto: 1000, variazioni_approvate: 0,
  preventivo_totale: 1000, costo_acquisti: 0, costo_materiali_magazzino: 0, movimenti_magazzino_senza_costo: 0,
  costo_manodopera: 0, costo_provvigioni: 0, costo_diretto: 0, costo_rimborsi_km: 0, costo_errori: 0, consuntivo: 0, margine: 1000,
  margine_perc: 100, cliente_nome: "Cliente", work_start_date: null as string | null, work_end_date: null as string | null,
  percentuale_avanzamento: 0, created_at: "2026-05-01T10:00:00Z", ...over,
});

function apri(indirizzo = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[indirizzo]}>
        <TooltipProvider>
          <MarginalitaCantieri />
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Avanzamento e costi previsti arrivano dopo le righe: fino ad allora gli stati restano in attesa. */
const numeriArrivati = () => waitFor(() => expect(screen.queryByText(/Sto leggendo avanzamento e costi fissi/)).toBeNull());
const tabella = () => screen.getByRole("table");
const codici = () => within(tabella()).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent?.match(/#([A-Z]+)/)?.[1]);

beforeEach(() => {
  stato.companyId = "azienda";
  stato.timeoutConteggio = false;
  stato.struttura = null;
  stato.cdgInArrivo = false;
  stato.structureError = null;
  stato.chiamate = [];
  stato.errore = null;
  stato.errori = {};
  vi.clearAllMocks();
  stato.impostazioni = null;
  stato.sedi = [];
  stato.tipoSede = null;
  stato.sediSelezionate = [];
  // Lavori finiti: il loro margine è definitivo. Quelli aperti hanno le loro prove in fondo.
  stato.cdg = ["PERDITA", "SOTTO", "MEDIA", "SANA", "VERIFICA"].map((id) => ({ id, work_state: "completed", pct_avanzamento: 1, margine_atteso_perc: null as number | null }));
  // Senza struttura né percentuale dell'azienda le fasce seguono il margine diretto.
  stato.tabelle = {
    economia_commesse_azienda: [
      riga("VUOTA", { preventivo_totale: 0, preventivo_contratto: 0, margine: 0, margine_perc: 0, cliente_nome: "" }),
      riga("PERDITA", { consuntivo: 1100, costo_manodopera: 1100, margine: -100, margine_perc: -10 }),
      riga("SOTTO", { consuntivo: 750, costo_acquisti: 750, margine: 50, margine_perc: 5 }),
      riga("MEDIA", { consuntivo: 650, costo_acquisti: 650, margine: 150, margine_perc: 15 }),
      riga("SANA", { consuntivo: 500, costo_manodopera: 400, costo_acquisti: 100, margine: 500, margine_perc: 50 }),
      riga("SENZACOSTI", { cliente_nome: "" }),
    ],
    orders: [{ id: "SENZACOSTI", client_company: "Rossi Srl", client_name: "Mario" }],
    order_errors: [],
    v_ordine_costi_mezzi_stimati: [],
  };
});

/** Lo stato del margine è una tendina della barra (24/12/2026): si apre e si sceglie la voce. */
async function scegliStato(nome: string) {
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView ?? (() => {});
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Stato del margine" }), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: nome }));
}

describe("Marginalità cantieri", () => {
  it("distingue i due margini e mostra i dettagli costi soltanto quando richiesti", async () => {
    apri();
    await waitFor(() => expect(codici()).toHaveLength(6));
    expect(screen.getByRole("columnheader", {name:"Contratto − costi €"})).toBeVisible();
    expect(screen.getByRole("columnheader", {name:"Dopo struttura"})).toBeVisible();
    expect(screen.queryByRole("columnheader", {name:"Materiali"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name:"Dettagli costi"}));
    expect(screen.getByRole("columnheader", {name:"Materiali"})).toBeVisible();
    expect(screen.getByRole("columnheader", {name:"Errori"})).toBeVisible();
    fireEvent.click(screen.getByRole("button", {name:"Nascondi dettagli costi"}));
    expect(screen.queryByRole("columnheader", {name:"Errori"})).not.toBeInTheDocument();
  });

  it("carica i dati anche quando farsi contare le righe manderebbe la lettura in timeout", async () => {
    stato.timeoutConteggio = true;
    apri();
    await waitFor(() => expect(codici()).toHaveLength(6));
    expect(screen.queryByText("Errore nel caricamento dati.")).not.toBeInTheDocument();
  });

  it("ogni commessa sta in un solo filtro e le incomplete non sono «in perdita»", async () => {
    apri();
    await waitFor(() => expect(codici()).toHaveLength(6));
    const attese: [string, string[]][] = [
      ["In perdita", ["PERDITA"]],
      ["Sotto target", ["SOTTO"]],
      ["Da monitorare", ["MEDIA"]],
      ["Sani", ["SANA"]],
      ["Dati incompleti", ["VUOTA", "SENZACOSTI"]],
    ];
    for (const [filtro, attesi] of attese) {
      await scegliStato(filtro);
      expect(codici().sort()).toEqual([...attesi].sort());
    }
  });

  it("all'apertura mostra prima le perdite vere, non le righe senza margine", async () => {
    apri();
    await waitFor(() => expect(codici()).toHaveLength(6));
    expect(codici()[0]).toBe("PERDITA");
    expect(codici().slice(-2).sort()).toEqual(["SENZACOSTI", "VUOTA"]);
  });

  it("usa il nome scritto sulla commessa quando manca il profilo cliente", async () => {
    apri();
    await waitFor(() => expect(within(tabella()).getByText("Rossi Srl")).toBeTruthy());
  });

  it("mostra la proiezione solo sui lavori aperti, con l'avanzamento delle fasi", async () => {
    stato.cdg = [
      { id: "MEDIA", work_state: "open", pct_avanzamento: 0.4, margine_atteso_perc: 12.5 },
      { id: "SANA", work_state: "completed", pct_avanzamento: 0.36, margine_atteso_perc: null },
    ];
    apri();
    await waitFor(() => expect(codici()).toHaveLength(6));
    // Una colonna per dato (24/12/2026): prima stavano in una frase sotto lo stato.
    await numeriArrivati();
    expect(within(tabella()).getByText("40%")).toBeTruthy();
    expect(within(tabella()).getByText("12,5%")).toBeTruthy();
    expect(within(tabella()).queryByText("36%")).toBeNull();
  });

  it("non inventa la quota di struttura se l'azienda non ha dati né percentuale", async () => {
    apri();
    await waitFor(() => expect(codici()).toHaveLength(6));
    expect(screen.getByText("struttura non disponibile")).toBeTruthy();
    expect(within(tabella()).queryByText("% azienda")).toBeNull();
    expect(screen.queryByText(/20\.0%/)).toBeNull();
  });

  it("usa la percentuale solo se è quella dell'azienda", async () => {
    stato.impostazioni = { overhead_percentuale: 8, margine_target_default: 10 };
    apri();
    await waitFor(() => expect(within(tabella()).getAllByText("% azienda").length).toBeGreaterThan(0));
    expect(screen.queryByText("struttura non disponibile")).toBeNull();
  });

  it("con una sola sede non ripete i totali in una scheda", async () => {
    stato.sedi = [{ sede_id: "S1", nome: "Sede unica", margine_pct: 70 }];
    apri();
    await waitFor(() => expect(codici()).toHaveLength(6));
    expect(screen.queryByText("Performance per Sede")).toBeNull();
    expect(screen.queryByText(/Sede unica/)).toBeNull();
    expect(stato.chiamate.some((c) => c.tabella === "orders" && c.metodo === "select" && c.args[0] === "id, sede_id")).toBe(false);
  });

  it("con più sedi il margine viene dalle commesse, non dai preventivi", async () => {
    stato.sedi = [
      { sede_id: "S1", nome: "Milano", margine_pct: 99 },
      { sede_id: "S2", nome: "Torino", margine_pct: 99 },
      { sede_id: "S3", nome: "Vuota", margine_pct: 99 },
    ];
    stato.tabelle.orders = [
      { id: "SANA", sede_id: "S1", client_company: null, client_name: null },
      { id: "PERDITA", sede_id: "S2", client_company: null, client_name: null },
      { id: "SENZACOSTI", sede_id: "S1", client_company: "Rossi Srl", client_name: "Mario" },
    ];
    apri();
    expect(await screen.findByText("Milano: 50.0%")).toBeTruthy();
    expect(screen.getByText("Torino: -10.0%")).toBeTruthy();
    expect(screen.queryByText(/Vuota/)).toBeNull();
  });

  it("legge le anomalie per azienda, senza elencare le commesse nell'indirizzo", async () => {
    apri();
    await waitFor(() => expect(codici()).toHaveLength(6));
    await waitFor(() => expect(stato.chiamate.some((c) => c.tabella === "order_errors" && c.metodo === "range")).toBe(true));
    expect(stato.chiamate.some((c) => c.tabella === "order_errors" && c.metodo === "in")).toBe(false);
  });

  it("se i dati non arrivano non dice che le commesse sono sopra il target", async () => {
    stato.tabelle.economia_commesse_azienda = [];
    stato.errore = { message: "canceling statement due to statement timeout" };
    apri();
    await waitFor(() => expect(screen.getByText(/Dati non caricati: premi Aggiorna dati/)).toBeTruthy());
    expect(screen.queryByText(/sono sopra il target/)).toBeNull();
    expect(screen.queryByText(/Nessuna commessa sotto soglia/)).toBeNull();
    stato.errore = null;
  });

  it("senza permesso sui mezzi non mostra un costo zero", async () => {
    stato.tabelle.v_ordine_costi_mezzi_stimati = [{ order_id: "SANA", costo_mezzi_stimato: 0, mezzi_usati: 0, giorni_mezzo: 0, mezzi_senza_costo: 0, dati_mezzi_visibili: false }];
    apri();
    await waitFor(() => expect(screen.getByText("non visibili con i tuoi permessi")).toBeTruthy());
  });

  it("il dettaglio spiega tutto il consuntivo, manodopera compresa", async () => {
    apri();
    await waitFor(() => expect(codici()).toHaveLength(6));
    fireEvent.click(within(tabella()).getByText("#SANA"));
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText("Manodopera e ditte esterne")).toBeTruthy();
    expect(within(dialogo).getByText("Acquisti impegnati (ODA)")).toBeTruthy();
  });

  it("il dettaglio di una commessa senza costi non mostra un falso margine del 100%", async () => {
    apri();
    await waitFor(() => expect(codici()).toHaveLength(6));
    fireEvent.click(within(tabella()).getByText("#SENZACOSTI"));
    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getAllByText("Nessun costo registrato").length).toBeGreaterThan(0);
    expect(within(dialogo).queryByText("100,0%")).toBeNull();
    expect(within(dialogo).queryByText("Margine lordo")).toBeNull();
  });
});


describe("Audit pulsanti e stati limite marginalità", () => {
  it("trova un codice incollato con spazi e cancelletto", async () => {
    apri(); await waitFor(() => expect(codici()).toHaveLength(6));
    fireEvent.change(screen.getByPlaceholderText("Cerca ordine, cliente..."), {target:{value:"  #SANA  "}});
    expect(codici()).toEqual(["SANA"]);
    fireEvent.click(screen.getByRole("button",{name:"Azzera filtri"}));
    expect(codici()).toHaveLength(6);
  });
  it("nessun risultato non viene descritto come sopra target", async () => {
    apri(); await waitFor(() => expect(codici()).toHaveLength(6));
    fireEvent.change(screen.getByPlaceholderText("Cerca ordine, cliente..."), {target:{value:"INESISTENTE"}});
    expect(screen.queryByText(/sono sopra il target/)).toBeNull();
    expect(screen.queryByText(/Nessuna commessa sotto soglia/)).toBeNull();
    // «Esporta vista» sta nel «⋯» della testata comune (25/11/2026): senza risultati è spenta.
    fireEvent.keyDown(screen.getByRole("button",{name:"Altre azioni"}),{key:"Enter",code:"Enter"});
    expect(await screen.findByRole("menuitem",{name:"Scarica in CSV"})).toHaveAttribute("aria-disabled","true");
  });
  it("gli scenari sono locali e si possono ripristinare ai valori aziendali", async () => {
    stato.impostazioni={overhead_percentuale:8,margine_target_default:30};
    apri(); const target=screen.getByLabelText("Target dopo struttura %");
    await waitFor(()=>expect((target as HTMLInputElement).value).toBe("30"));
    fireEvent.change(target,{target:{value:"15"}});
    expect(screen.getByText(/Simulazione locale/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Ripristina valori aziendali"}));
    expect((target as HTMLInputElement).value).toBe("30");
  });
  it("Aggiorna rilegge anche impostazioni e sedi", async () => {
    apri(); await waitFor(() => expect(codici()).toHaveLength(6));
    const prima=stato.chiamate.filter(c=>c.tabella==="preventivo_impostazioni" && c.metodo==="select").length;
    fireEvent.click(screen.getByRole("button",{name:"Aggiorna dati"}));
    await waitFor(()=>expect(stato.refetchSedi).toHaveBeenCalledOnce());
    expect(stato.refetchStruttura).toHaveBeenCalledOnce();
    expect(stato.refetchCdg).toHaveBeenCalledOnce();
    expect(stato.chiamate.filter(c=>c.tabella==="preventivo_impostazioni" && c.metodo==="select").length).toBeGreaterThan(prima);
  });
  it("ordinamento e filtri espongono la selezione alla tastiera", async () => {
    apri(); await waitFor(() => expect(codici()).toHaveLength(6));
    fireEvent.click(screen.getByRole("button",{name:"Ricavi"}));
    expect(screen.getByRole("columnheader",{name:"Ricavi"}).getAttribute("aria-sort")).toBe("ascending");
    fireEvent.click(screen.getByRole("button",{name:"Ricavi"}));
    expect(screen.getByRole("columnheader",{name:"Ricavi"}).getAttribute("aria-sort")).toBe("descending");
    await scegliStato("Sani");
    expect(screen.getByRole("combobox",{name:"Stato del margine"}).textContent).toContain("Sani");
    expect(screen.getByRole("button",{name:"Dettaglio margine SANA"})).toBeTruthy();
  });
  it("il dettaglio mantiene la perdita e un'anomalia non caricata non diventa assente", async () => {
    stato.errori.order_errors={message:"Rete assente"};
    apri(); await waitFor(() => expect(codici()).toHaveLength(6));
    fireEvent.click(screen.getByRole("button",{name:"Dettaglio margine PERDITA"}));
    const d=await screen.findByRole("dialog");
    expect(within(d).getByText("Perdita diretta")).toBeTruthy();
    expect(within(d).queryByText("Margine lordo")).toBeNull();
    const barra = within(d).getByRole("region", { name: "Barra economica" });
    expect(within(barra).getByRole("img").getAttribute("aria-label")).toContain("perdita");
    expect(barra.textContent).toContain("La linea rossa indica il limite dei ricavi");
    expect(await within(d).findByText("Impossibile caricare le anomalie.")).toBeTruthy();
    expect(within(d).getByRole("button",{name:"Riprova anomalie"})).toBeTruthy();
    expect(within(d).queryByText("Nessuna anomalia aperta su questa commessa.")).toBeNull();
  });
  it("il dettaglio non inventa un margine per le voci senza costo", async () => {
    stato.tabelle.order_items=[{id:"item",name:"Materiale nuovo",quantity:2,unit_price:100,purchase_price:null,standard_cost:null,position:1}];
    apri(); await waitFor(() => expect(codici()).toHaveLength(6));
    fireEvent.click(screen.getByRole("button",{name:"Dettaglio margine SANA"}));
    const d=await screen.findByRole("dialog");
    expect(await within(d).findByText("Da completare")).toBeTruthy();
    const tabella = within(d).getByRole("table", { name: "Ricavi e margini stimati per voce" });
    expect(within(tabella).getByRole("columnheader", { name: "Costo stimato" })).toBeTruthy();
    expect(within(tabella).getByRole("columnheader", { name: "Margine diretto stimato" })).toBeTruthy();
    expect(within(tabella).getByText("Stime incomplete")).toBeTruthy();
    expect(within(tabella).getByText("Totale non disponibile")).toBeTruthy();
    expect(within(d).queryByText("100,0%")).toBeNull();
  });
});


it("nel dettaglio riporta la stessa quota e il target della vista", async () => {
  stato.impostazioni={overhead_percentuale:8,margine_target_default:30};
  apri(); await waitFor(() => expect(codici()).toHaveLength(6));
  fireEvent.click(screen.getByRole("button",{name:"Dettaglio margine SANA"}));
  const d=await screen.findByRole("dialog");
  const net=within(d).getByRole("region",{name:"Margine dopo struttura"});
  expect(net.textContent).toContain("420,00");
  expect(net.textContent).toContain("42,0%");
  expect(net.textContent).toContain("target 30%");
  expect(within(d).getByRole("img", { name: "Grafico a torta dei costi diretti" })).toBeTruthy();
  expect(within(d).getByText("Dai ricavi al margine")).toBeTruthy();
  expect(within(d).getByText("Sopra il target")).toBeTruthy();
  const barra = within(d).getByRole("region", { name: "Barra economica" });
  expect(within(barra).getByRole("img").getAttribute("aria-label")).toContain("margine residuo 420,00");
  expect(barra.textContent).toContain("Struttura 8%");
});


it("le simulazioni non si trasferiscono passando a un'altra azienda", async()=>{
  stato.impostazioni={overhead_percentuale:8,margine_target_default:30};
  const view=apri();await waitFor(()=>expect(codici()).toHaveLength(6));
  fireEvent.change(screen.getByLabelText("Target dopo struttura %"),{target:{value:"15"}});
  fireEvent.change(screen.getByPlaceholderText("Cerca ordine, cliente..."),{target:{value:"SANA"}});
  stato.companyId="seconda-azienda";
  stato.impostazioni={overhead_percentuale:4,margine_target_default:22};
  view.rerender(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter><TooltipProvider><MarginalitaCantieri/></TooltipProvider></MemoryRouter></QueryClientProvider>);
  await waitFor(()=>expect((screen.getByLabelText("Target dopo struttura %") as HTMLInputElement).value).toBe("22"));
  expect((screen.getByPlaceholderText("Cerca ordine, cliente...") as HTMLInputElement).value).toBe("");
  expect(screen.queryByText(/Simulazione locale/)).toBeNull();
});

it("gli errori di struttura e impostazioni rimangono visibili", async()=>{
  stato.structureError={message:"Rete assente"};stato.errori.preventivo_impostazioni={message:"Rete assente"};
  apri();await waitFor(()=>expect(screen.getByRole("alert").textContent).toContain("Impostazioni di margine non caricate"));
  expect(screen.getByRole("alert").textContent).toContain("Struttura aziendale non caricata");
});

it("i mezzi oltre la prima pagina sono inclusi nel riepilogo",async()=>{
  stato.tabelle.v_ordine_costi_mezzi_stimati=[...Array.from({length:1000},(_,i)=>({order_id:`altra-${i}`,costo_mezzi_stimato:1,mezzi_usati:1,dati_mezzi_visibili:true})),{order_id:"SANA",costo_mezzi_stimato:123.45,mezzi_usati:2,dati_mezzi_visibili:true}];
  apri();await waitFor(()=>expect(screen.getByText(/123,45/)).toBeTruthy());
  expect(stato.chiamate.some(c=>c.tabella==="v_ordine_costi_mezzi_stimati"&&c.metodo==="range"&&c.args[0]===1000)).toBe(true);
});
it("completa il cliente anche quando la sua anagrafica è oltre mille commesse",async()=>{
  stato.tabelle.orders=[...Array.from({length:1000},(_,i)=>({id:`altra-${i}`,client_name:"Altro cliente"})),{id:"SENZACOSTI",client_company:"Cliente oltre pagina",client_name:null}];
  apri();await waitFor(()=>expect(within(tabella()).getByText("Cliente oltre pagina")).toBeTruthy());
});


describe("Altre simulazioni per aziende con impostazioni diverse",()=>{
 it("le commesse da monitorare compaiono anche tra le azioni da controllare",async()=>{
  apri();await waitFor(()=>expect(codici()).toHaveLength(6));
  await scegliStato("Da monitorare");
  expect(codici()).toEqual(["MEDIA"]);
  fireEvent.click(screen.getByText("Mostra priorità").closest("summary")!);
  expect(screen.getByText(/1 commessa richiede attenzione/)).toBeTruthy();
  expect(screen.queryByText(/Le commesse filtrate sono sopra/)).toBeNull();
  expect(screen.getByRole("button",{name:/#MEDIA · Cliente Margine/})).toBeTruthy();
 });
 it("un prelievo con costo mancante o provvisorio non viene classificato come sano",async()=>{
  stato.tabelle.economia_commesse_azienda=[riga("PARZIALE",{consuntivo:100,margine:900,margine_perc:90,movimenti_magazzino_senza_costo:2})];
  apri();await waitFor(()=>expect(codici()).toHaveLength(1));
  expect(within(tabella()).getByText("Dati incompleti")).toBeTruthy();
  expect(within(tabella()).queryByText("Sano")).toBeNull();
  expect(screen.getAllByText(/2 prelievi di magazzino con costo mancante o provvisorio/).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole("button",{name:"Dettaglio margine PARZIALE"}));
  const dialog=await screen.findByRole("dialog");
  expect(within(dialog).getByText("Costi di magazzino da completare")).toBeTruthy();
  expect(within(dialog).queryByText("90,0%")).toBeNull();
 });
 it("suggerisce una causa aperta e non una anomalia già risolta",async()=>{
  stato.tabelle.economia_commesse_azienda=[riga("PERDITA",{consuntivo:1100,margine:-100,margine_perc:-10})];
  stato.tabelle.order_errors=[{id:"risolta",order_id:"PERDITA",amount:9000,detailed_cause:"Problema risolto",review_status:"risolta"},{id:"aperta",order_id:"PERDITA",amount:10,detailed_cause:"Consegna da verificare",review_status:"aperta"}];
  apri();await waitFor(()=>expect(screen.getAllByText(/Prima causa da chiudere: Consegna da verificare/).length).toBeGreaterThan(0));
  expect(screen.queryByText(/Prima causa da chiudere: Problema risolto/)).toBeNull();
 });
 it("il tipo sede applica il filtro e i comandi restano anche senza risultati",async()=>{
  stato.sedi=[{sede_id:"S1",nome:"Milano",tipo:"ufficio"},{sede_id:"S2",nome:"Torino",tipo:"magazzino"}];
  stato.tabelle.orders=[{id:"SANA",sede_id:"S1"},{id:"PERDITA",sede_id:"S2"}];
  stato.tipoSede="showroom";
  apri();await waitFor(()=>expect(screen.getByText(/Nessuna sede con commesse calcolabili/)).toBeTruthy());
  expect(screen.getByRole("group",{name:"Filtri sedi"})).toBeTruthy();
  expect(screen.queryByText(/Milano: /)).toBeNull();
  expect(screen.queryByText(/Torino: /)).toBeNull();
 });
 it("sceglie soltanto le sedi del tipo richiesto",async()=>{
  stato.sedi=[{sede_id:"S1",nome:"Milano",tipo:"ufficio"},{sede_id:"S2",nome:"Torino",tipo:"magazzino"}];
  stato.tabelle.orders=[{id:"SANA",sede_id:"S1"},{id:"PERDITA",sede_id:"S2"}];
  stato.tipoSede="magazzino";apri();
  expect(await screen.findByText("Torino: -10.0%")).toBeTruthy();
  expect(screen.queryByText(/Milano: /)).toBeNull();
 });
});

it("i pulsanti informativi funzionano con un clic anche senza hover",async()=>{
 apri();await waitFor(()=>expect(codici()).toHaveLength(6));
 fireEvent.click(screen.getByRole("button",{name:"Informazioni sul target di margine"}));
 expect(await screen.findByRole("dialog")).toBeTruthy();
 expect(screen.getByText(/Soglia minima dopo l'incidenza stimata/)).toBeTruthy();
});

describe("Pulsanti Riprova con errori simulati",()=>{
 it.each([0,1])("Riprova ripristina i dati nella vista %s",async(index)=>{
  stato.errore={message:"Connessione assente"};apri();
  const buttons=await screen.findAllByRole("button",{name:"Riprova"});
  stato.errore=null;fireEvent.click(buttons[index]);
  await waitFor(()=>expect(codici()).toHaveLength(6));
  expect(screen.queryByText(/Dati non caricati: premi Aggiorna dati/)).toBeNull();
 });
 it("Riprova ricarica le voci nel dettaglio senza perdere la commessa",async()=>{
  stato.errori.order_items={message:"Connessione assente"};apri();await waitFor(()=>expect(codici()).toHaveLength(6));
  fireEvent.click(screen.getByRole("button",{name:"Dettaglio margine SANA"}));
  const d=await screen.findByRole("dialog");await within(d).findByText("Impossibile caricare le voci d'ordine.");
  delete stato.errori.order_items;stato.tabelle.order_items=[{id:"x",name:"Materiale dopo ripristino",quantity:1,unit_price:100,purchase_price:50,standard_cost:null}];
  fireEvent.click(within(d).getByRole("button",{name:"Riprova"}));
  expect(await within(d).findByText("Materiale dopo ripristino")).toBeTruthy();
  expect(within(d).getByRole("link",{name:"#SANA"})).toBeTruthy();
 });
 it("Riprova anomalie ripristina importi e causa senza chiudere il dettaglio",async()=>{
  stato.errori.order_errors={message:"Connessione assente"};apri();await waitFor(()=>expect(codici()).toHaveLength(6));
  fireEvent.click(screen.getByRole("button",{name:"Dettaglio margine SANA"}));
  const d=await screen.findByRole("dialog");const retry=await within(d).findByRole("button",{name:"Riprova anomalie"});
  delete stato.errori.order_errors;stato.tabelle.order_errors=[{id:"x",order_id:"SANA",amount:50,detailed_cause:"Consegna ripristinata",review_status:"aperta"}];
  fireEvent.click(retry);expect(await within(d).findByText("Consegna ripristinata")).toBeTruthy();
  expect(within(d).queryByText("Impossibile caricare le anomalie.")).toBeNull();
 });
});

describe("Coerenza per aziende con target e struttura differenti",()=>{
 it.each([
  {azienda:"target-zero",target:0,struttura:0,margine:50,stato:"Da monitorare",filtro:"Da monitorare"},
  {azienda:"target-otto",target:8,struttura:0,margine:70,stato:"Sotto target",filtro:"Sotto target"},
  {azienda:"target-dieci",target:10,struttura:0,margine:100,stato:"Da monitorare",filtro:"Da monitorare"},
  {azienda:"target-venticinque",target:25,struttura:0,margine:250,stato:"Sano",filtro:"Sani"},
  {azienda:"target-trenta",target:30,struttura:0,margine:280,stato:"Sotto target",filtro:"Sotto target"},
  {azienda:"target-cento",target:100,struttura:0,margine:990,stato:"Sotto target",filtro:"Sotto target"},
  {azienda:"struttura-alta",target:10,struttura:100,margine:500,stato:"In perdita",filtro:"In perdita"},
 ])("$azienda: badge, filtro e target leggono le impostazioni della stessa azienda",async(caso)=>{
  stato.companyId=caso.azienda;stato.impostazioni={overhead_percentuale:caso.struttura,margine_target_default:caso.target};
  stato.tabelle.economia_commesse_azienda=[riga("VERIFICA",{company_id:caso.azienda,consuntivo:1000-caso.margine,margine:caso.margine,margine_perc:caso.margine/10})];
  apri();await waitFor(()=>expect(codici()).toHaveLength(1));
  await waitFor(()=>expect((screen.getByLabelText("Target dopo struttura %") as HTMLInputElement).value).toBe(String(caso.target)));
  expect(within(tabella()).getAllByText(caso.stato).length).toBeGreaterThan(0);
  await scegliStato(caso.filtro);
  expect(codici()).toEqual(["VERIFICA"]);
  expect(stato.chiamate.filter(c=>c.metodo==="rpc").map(c=>c.args[0])).toEqual([{p_company_id:caso.azienda,p_interne:false}]);
 });
});

it("mostra lo scostamento dei consumi collegati senza inventare costi sulle altre voci", async () => {
  stato.tabelle.order_items = [
    {id:"voce-a",name:"Materiale A",quantity:2,unit_price:100,purchase_price:30,standard_cost:null,position:1},
    {id:"voce-b",name:"Materiale B",quantity:1,unit_price:100,purchase_price:20,standard_cost:null,position:2},
  ];
  stato.tabelle.warehouse_movements = [{order_item_id:"voce-a",movement_type:"scarico",quantity:2,unit_cost:40,rientro_commessa:false}];
  apri(); await waitFor(() => expect(codici()).toHaveLength(6));
  fireEvent.click(screen.getByRole("button", {name:"Dettaglio margine SANA"}));
  const d = await screen.findByRole("dialog");
  const tabella = await within(d).findByRole("table", {name:"Ricavi e margini stimati per voce"});
  await waitFor(() => expect(tabella.textContent).toContain("Magazzino · consumo netto"));
  const riga = within(tabella).getByRole("row", {name:/Materiale A/});
  expect(riga.textContent).toContain("80,00");
  expect(riga.textContent).toContain("+20,00");
  expect(within(tabella).getByRole("row", {name:/Materiale B/}).textContent).toContain("Non collegato");
});

it("un errore sui collegamenti lascia visibili le stime e permette di riprovare", async () => {
  stato.errori.warehouse_movements = {message:"Rete assente"};
  apri(); await waitFor(() => expect(codici()).toHaveLength(6));
  fireEvent.click(screen.getByRole("button", {name:"Dettaglio margine SANA"}));
  const d = await screen.findByRole("dialog");
  expect(await within(d).findByRole("button", {name:"Riprova costi"})).toBeTruthy();
  expect(within(d).getByText(/Costi collegati non disponibili/)).toBeTruthy();
});

it("il riepilogo non somma la stima percentuale allo storico già assorbito",async()=>{
  stato.tabelle.economia_commesse_azienda=[
    riga("A",{preventivo_totale:30000,preventivo_contratto:30000,consuntivo:25000,costo_acquisti:25000,margine:5000,margine_perc:16.67,work_start_date:"2026-04-01"}),
    riga("B",{preventivo_totale:20000,preventivo_contratto:20000,consuntivo:10000,costo_acquisti:10000,margine:10000,margine_perc:50})
  ];
  stato.struttura={today:"2026-04-30",monthlyStructure:9000,monthlyPerActiveOrder:4500,
    activeOrders:2,daAttribuire:{totale:0,righe:0},giaContati:{totale:0,righe:0},
    storico:{perOrdine:new Map([["A",{totale:9000,mesi:1,righe:[]}]]),esclusi:1}};
  stato.impostazioni={overhead_percentuale:10,margine_target_default:10};
  apri();
  expect(await screen.findByText(/Storico 1 · Stime escluse 1/)).toHaveTextContent("8.000,00");
  fireEvent.change(screen.getByPlaceholderText("Cerca ordine, cliente..."), {target:{value:"lavori A"}});
  await waitFor(()=>expect(within(tabella()).getAllByRole("row")).toHaveLength(2));
  expect(tabella().textContent).toContain("9.000,00");
});


describe("Lavori aperti, frase in testata e dati da completare (26/12/2026)", () => {
  const aperta = (id: string, over: Record<string, unknown> = {}) => ({ id, work_state: "open", pct_avanzamento: 0, margine_atteso_perc: null as number | null, ...over });

  it("pochi costi su un lavoro aperto sono «Provvisorio», mai «Sano», e la testata non dice che va bene", async () => {
    stato.tabelle.economia_commesse_azienda = [riga("APERTA", { consuntivo: 20, costo_acquisti: 20, margine: 980, margine_perc: 98 })];
    stato.cdg = [aperta("APERTA")];
    apri(); await waitFor(() => expect(codici()).toEqual(["APERTA"]));
    await numeriArrivati();
    expect(within(tabella()).getByText("Provvisorio")).toBeTruthy();
    expect(within(tabella()).queryByText("Sano")).toBeNull();
    expect(screen.getAllByText(/1 lavoro aperto è ancora provvisorio/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/sono sopra il target/)).toBeNull();
    await scegliStato("Provvisori");
    expect(codici()).toEqual(["APERTA"]);
  });

  it("il costo previsto completo decide lo stato, ma una perdita solo stimata è «a rischio»", async () => {
    stato.tabelle.economia_commesse_azienda = ["BUONA", "CATTIVA", "PARZIALE"].map((id) => riga(id, { consuntivo: 200, costo_acquisti: 200, margine: 800, margine_perc: 80 }));
    stato.cdg = ["BUONA", "CATTIVA", "PARZIALE"].map((id) => aperta(id));
    stato.tabelle.costo_previsto_commesse = [
      { order_id: "BUONA", costo_previsto: 600, lavorazioni: 2, parziale: false },
      { order_id: "CATTIVA", costo_previsto: 1200, lavorazioni: 2, parziale: false },
      { order_id: "PARZIALE", costo_previsto: 300, lavorazioni: 2, parziale: true },
    ];
    apri();
    await waitFor(() => expect(within(tabella()).getByText("A rischio perdita")).toBeTruthy());
    const di = (id: string) => within(tabella()).getByRole("button", { name: `Dettaglio margine ${id}` }).closest("tr")!.textContent;
    expect(di("BUONA")).toContain("Sano");
    expect(di("BUONA")).toContain("40,0%");
    expect(di("CATTIVA")).toContain("-20,0%");
    expect(di("PARZIALE")).toContain("Provvisorio");
    expect(screen.getByText("Un cantiere su 3 rischia di chiudere in perdita.")).toBeTruthy();
    expect(screen.queryByText(/perde soldi/)).toBeNull();
  });

  it("nomina la struttura solo quando la quota è stata calcolata", async () => {
    apri(); await waitFor(() => expect(codici()).toHaveLength(6));
    expect(screen.getByText("Un cantiere su 6 perde soldi.")).toBeTruthy();
    expect(screen.queryByText(/contando anche la struttura/)).toBeNull();
    expect(screen.getByText(/non sono contati: mancano le date/)).toBeTruthy();
  });

  it("con la quota calcolata la nomina", async () => {
    stato.impostazioni = { overhead_percentuale: 8, margine_target_default: 10 };
    apri();
    expect(await screen.findByText(/perd(e|ono) soldi, contando anche la struttura/)).toBeTruthy();
  });

  it("da telefono ogni riga dice lo stato", async () => {
    apri(); await waitFor(() => expect(codici()).toHaveLength(6));
    const elenco = screen.getByRole("list", { name: "Commesse" });
    for (const nome of ["In perdita", "Sotto target", "Da monitorare", "Sano"]) expect(within(elenco).getByText(nome)).toBeTruthy();
  });

  it("«Completa i dati» elenca solo le commesse cominciate, col collegamento giusto", async () => {
    stato.tabelle.economia_commesse_azienda = [
      riga("INCORSO", { consuntivo: 100, costo_acquisti: 100, margine: 900, margine_perc: 90 }),
      riga("FERMA", { work_start_date: "2026-01-10" }),
      riga("NUOVA", {}),
    ];
    stato.cdg = [aperta("INCORSO"), aperta("FERMA"), aperta("NUOVA")];
    apri(); await waitFor(() => expect(codici()).toHaveLength(3));
    await numeriArrivati();
    const elenco = screen.getByRole("list", { name: "Completa i dati", hidden: true });
    expect(elenco.textContent).toContain("INCORSO");
    expect(elenco.textContent).not.toContain("NUOVA");
    expect(within(elenco).getByRole("link", { name: "Data di inizio lavori · INCORSO", hidden: true })).toHaveAttribute("href", "/azienda/ordini/INCORSO/modifica");
    expect(within(elenco).getByRole("link", { name: "Costi · FERMA", hidden: true })).toHaveAttribute("href", "/azienda/ordini/FERMA?tab=costi");
    expect(within(elenco).queryByRole("link", { name: "Costi · INCORSO", hidden: true })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Costi 1$/, hidden: true }));
    expect(elenco.textContent).not.toContain("INCORSO");
  });
});

it("con la sede nell'indirizzo l'elenco mostra solo le sue commesse, anche con una sede sola", async () => {
  stato.sedi = [{ sede_id: "S1", nome: "Milano", margine_pct: 0 }];
  stato.tabelle.orders = [{ id: "SANA", sede_id: "S1" }, { id: "PERDITA", sede_id: null }];
  apri("/?sede=S1");
  expect(await screen.findByText("Solo le commesse della sede «Milano».")).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText(/lavori PERDITA/)).not.toBeInTheDocument());
  expect(screen.getAllByText(/lavori SANA/).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole("button", { name: "Mostra tutte le sedi" }));
  expect((await screen.findAllByText(/lavori PERDITA/)).length).toBeGreaterThan(0);
});

it("le ore senza costo orario si vedono sulla riga della commessa, e se non si leggono lo dice", async () => {
  stato.tabelle.order_employees = [
    { id: "1", order_id: "SANA", hours_worked: 8 }, { id: "2", order_id: "SANA", hours_worked: 4.5 }, { id: "3", order_id: "MEDIA", hours_worked: 0 },
  ];
  const { unmount } = apri();
  const di = (id: string) => within(tabella()).getByRole("button", { name: `Dettaglio margine ${id}` }).closest("tr")!.textContent;
  await waitFor(() => expect(di("SANA")).toContain("12,5 ore senza costo"));
  expect(di("MEDIA")).not.toContain("ore senza costo");
  const lettura = stato.chiamate.filter((c) => c.tabella === "order_employees");
  expect(lettura).toContainEqual({ tabella: "order_employees", metodo: "eq", args: ["order.company_id", "azienda"] });
  expect(lettura).toContainEqual({ tabella: "order_employees", metodo: "eq", args: ["total_cost", 0] });
  unmount();
  stato.errori.order_employees = { message: "Rete assente" };
  apri();
  expect(await screen.findByText(/Ore senza costo non controllate/)).toBeTruthy();
});

it("finché l'avanzamento non è arrivato stati e totali restano in attesa", async () => {
  stato.cdgInArrivo = true;
  apri(); await waitFor(() => expect(codici()).toHaveLength(6));
  expect(screen.getByText(/Sto leggendo avanzamento e costi fissi/)).toBeTruthy();
  expect(screen.queryByText(/perde soldi/)).toBeNull();
  const riga = within(tabella()).getByRole("button", { name: "Dettaglio margine PERDITA" }).closest("tr")!;
  expect(riga.textContent).not.toContain("In perdita");
  expect(riga.textContent).toContain("…");
});

it("gli errori ancora da verificare si vedono a parte, con l'importo", async () => {
  stato.tabelle.order_errors = [
    { id: "e1", order_id: "SANA", amount: 120, review_status: null }, { id: "e2", order_id: "SANA", amount: 80, review_status: "risolta" },
  ];
  apri();
  await waitFor(() => expect(within(tabella()).getByText(/1 anomalie aperte · 120,00/)).toBeTruthy());
});

it("nel foglio esportato le voci di costo sommate danno il consuntivo", async () => {
  stato.tabelle.economia_commesse_azienda = [riga("TUTTE", {
    costo_acquisti: 100, costo_materiali_magazzino: 20, costo_manodopera: 300, costo_diretto: 40, costo_provvigioni: 50, costo_rimborsi_km: 6, costo_errori: 7,
    consuntivo: 523, margine: 477, margine_perc: 47.7,
  })];
  apri(); await waitFor(() => expect(codici()).toHaveLength(1)); await numeriArrivati();
  fireEvent.keyDown(screen.getByRole("button", { name: "Altre azioni" }), { key: "Enter", code: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Scarica in CSV" }));
  const [vista] = scaricaCsv.mock.calls[0] as unknown as [{ tabelle: { colonne: string[]; righe: unknown[][] }[] }[]];
  const { colonne, righe } = vista[0].tabelle[0];
  const valore = (nome: string) => Number(righe[0][colonne.indexOf(nome)]);
  expect(colonne).toHaveLength(righe[0].length);
  expect(["Acquisti (€)", "Materiali da scorta (€)", "Manodopera e ditte (€)", "Altri costi diretti (€)", "Provvigioni (€)", "Rimborsi chilometrici (€)", "Costo errori e anomalie (€)"]
    .reduce((somma, nome) => somma + valore(nome), 0)).toBe(valore("Consuntivo (€)"));
});

it("la percentuale dei lavori finiti sta separata da quella dei lavori aperti", async () => {
  stato.cdg = ["PERDITA", "SOTTO", "MEDIA"].map((id) => ({ id, work_state: "completed", pct_avanzamento: 1, margine_atteso_perc: null as number | null }))
    .concat([{ id: "SANA", work_state: "open", pct_avanzamento: 0.5, margine_atteso_perc: null }]);
  apri(); await waitFor(() => expect(codici()).toHaveLength(6)); await numeriArrivati();
  expect(screen.getAllByText(/finiti 3,3% · aperti 50%, provvisorio/).length).toBeGreaterThan(0);
});

it("la stima di un lavoro aperto non ricompra la merce già arrivata", async () => {
  stato.tabelle.economia_commesse_azienda = [riga("MERCE", { consuntivo: 400, costo_acquisti: 300, costo_manodopera: 100, margine: 600, margine_perc: 60 })];
  stato.cdg = [{ id: "MERCE", work_state: "open", pct_avanzamento: 0.5, margine_atteso_perc: 20 }];
  stato.tabelle.magazzino_righe = [{ id: "1", order_id: "MERCE", da_comprare: 0, purchase_price: 300 }];
  const { unmount } = apri(); await waitFor(() => expect(codici()).toHaveLength(1)); await numeriArrivati();
  await waitFor(() => expect(within(tabella()).getByText("50,0%")).toBeTruthy());
  unmount();
  stato.errori.magazzino_righe = { message: "Rete assente" };
  apri();
  expect(await screen.findByText(/Materiali da comprare non caricati/)).toBeTruthy();
  expect(within(tabella()).getByText("20,0%")).toBeTruthy();
});
