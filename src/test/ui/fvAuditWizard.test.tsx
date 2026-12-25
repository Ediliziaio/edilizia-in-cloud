/**
 * Wizard Fotovoltaico, la pagina vera con dati e grafici finti: le Fasi 5 e 6 di un progetto
 * già creato (id nell'indirizzo), con il calcolo finanziario che risponde quello che
 * risponderebbe il server. Si guarda cosa vede e cosa salva chi compila.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { INITIAL } from "@/pages/azienda/fotovoltaico/FotovoltaicoWizard/constants";
import { creaDisegnoTetto } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
vi.mock('@/hooks/useLettureBollettaFv', () => ({ useLettureBollettaFv: () => ({ jobs: [] as never[], errore: '', ora: 0, ricarica: () => {} }) }));

const { stato, NESSUNO, aggiorna, invoca, vista, atomicSave, legacyRows } = vi.hoisted(() => ({
  stato: {
    company: 'c1',
    inverters: [] as unknown[],
    margini: true, approva: true,
    kit: null as unknown[] | null,
    progetto: null as Record<string, unknown> | null,
    scenario: null as Record<string, unknown> | null,
    regole: [] as unknown[],
    template: null as Record<string, unknown> | null,
    tabelle: [] as unknown[],
    top: [] as unknown[],
    /** Il catalogo dei pannelli, e dopo quanti millisecondi arriva (la ricarica della pagina non lo ha ancora in memoria). */
    pannelli: [] as unknown[],
    ritardoCatalogo: 0,
    /** Le righe di componenti già salvate sul progetto. */
    componenti: undefined as unknown,
  },
  NESSUNO: [] as unknown[],
  aggiorna: vi.fn(async (_: unknown): Promise<void> => undefined),
  invoca: vi.fn(async (_nome: string, _opzioni?: unknown): Promise<{ data: unknown; error: unknown }> => ({ data: null, error: null })),
  vista: { confronto: null as unknown, simulatore: null as unknown },
  atomicSave:vi.fn(),legacyRows:vi.fn(async()=>({})),
}));

vi.mock("react-router-dom", () => ({
  useParams: () => ({ id: "p1" }),
  useNavigate: () => vi.fn(),
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={String(to)}>{children}</a>,
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn(), message: vi.fn(), dismiss: vi.fn() }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, effectiveCompany: { id: stato.company, name: "Bianchi Solare" } }) }));
vi.mock("@/integrations/supabase/client", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const catena: any = new Proxy({}, { get: (_t, p) => (p === "then" ? undefined : p === "maybeSingle" || p === "single" ? () => Promise.resolve({ data: null as null, error: null as null }) : () => catena) });
  const nulla = () => Promise.resolve({ data: null as null, error: null as null });
  return { supabase: { from: () => catena, rpc: nulla, functions: { invoke: (nome: string, opzioni?: unknown) => invoca(nome, opzioni) }, storage: { from: () => catena } } };
});
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewMargins: stato.margini, canViewCosts: stato.margini, canApproveDiscounts: stato.approva }) }));
vi.mock("@/hooks/useSupportoModelliPreventivo", () => ({ useSupportoModelloPreventivo: () => ({ supported: true, isLoading: false }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => stato.company }));
vi.mock('@/lib/fotovoltaico/useConfigurazioneAtomica',()=>({useConfigurazioneAtomica:()=>({mutateAsync:atomicSave})}));
vi.mock('@/components/fotovoltaico/FotovoltaicoConversationalAiDialog',()=>({default:({data,onApply,onClose}:{data:import('@/pages/azienda/fotovoltaico/FotovoltaicoWizard/types').WizardData;onApply:(d:import('@/pages/azienda/fotovoltaico/FotovoltaicoWizard/types').WizardData)=>void;onClose:()=>void})=><div role="dialog" aria-label="Adattatore FV di prova"><button onClick={()=>{onApply({...data,numero_pannelli_scelti:20,potenza_kwp:9});onClose();}}>Conferma configurazione di prova</button><button onClick={onClose}>Annulla adattatore di prova</button></div>}));
vi.mock("@/hooks/useDiscountRules", () => ({ useDiscountRules: () => ({ data: stato.regole, isLoading: false }) }));
vi.mock("@/hooks/useBundles", () => ({ useBundlesList: () => ({ bundles: stato.kit ?? NESSUNO }) }));
vi.mock("@/lib/fotovoltaico/queries", async () => {
  const { useEffect, useState } = await import("react");
  const lista = { data: NESSUNO, isLoading: false };
  /** I pannelli arrivano dopo `ritardoCatalogo` ms; le altre categorie sono vuote. */
  function useArticoliFv(categoria: string) {
    const [pronto, setPronto] = useState(stato.ritardoCatalogo === 0);
    useEffect(() => {
      if (stato.ritardoCatalogo === 0) return undefined;
      const t = setTimeout(() => setPronto(true), stato.ritardoCatalogo);
      return () => clearTimeout(t);
    }, []);
    return categoria === "pannello" && pronto ? { data: stato.pannelli, isLoading: false } : categoria==='inverter'?{data:stato.inverters,isLoading:false}:{ data: NESSUNO, isLoading: !pronto };
  }
  const mutazione = { mutateAsync: vi.fn(() => Promise.resolve({})), mutate: vi.fn(), isPending: false };
  const aggiornamento = { mutateAsync: (x: unknown) => aggiorna(x), mutate: vi.fn(), isPending: false };
  return {
    useProgetto: () => ({ data: stato.progetto, isLoading: false }),
    useAggiornaProgetto: () => aggiornamento,
    useProfiliAutoconsumo: () => lista,
    useArticoliFv,
    useComponentiProgetto: () => ({ data: stato.componenti, isLoading: false }),
    useListinoPerFv: (q:string) => q === "Cavo" ? {data:[{id:"cavo1",nome:"Cavo solare",unita:"m",prezzo:3,testoPdf:"Posa in tubo"}]} : lista,
    useUpsertComponenti: () => ({...mutazione,mutateAsync:legacyRows}),
    useUpsertManodopera: () => ({...mutazione,mutateAsync:legacyRows}),
    useUpsertServizi: () => ({...mutazione,mutateAsync:legacyRows}),
    useTariffeFv: () => lista,
    useManodoperaProgetto: () => ({ data: NESSUNO, isLoading: false }),
    useServiziProgetto: () => ({ data: NESSUNO, isLoading: false }),
    useTabelleFinanziamentoFv: () => ({ data: stato.tabelle, isLoading: false }),
    useTopFinanziamentiFv: () => ({ data: stato.top, isLoading: false }),
    useTemplatePdf: () => ({ data: stato.template, isLoading: false }),
    useServiziCatalogo: () => lista,
    useDuplicaProgetto: () => mutazione,
  };
});
vi.mock("@/components/preventivatore/SelezionaCliente", () => ({ SelezionaCliente: () => <p>scelta del contatto</p>, SelezionaClienteDialog: (): null => null }));
vi.mock("@/components/fotovoltaico/CassaCumulataChart", () => ({ CassaCumulataChart: (): null => null }));
vi.mock("@/components/fotovoltaico/FvConfrontoVarianti", () => ({ FvConfrontoVarianti: (p: { ctx: unknown }): null => { vista.confronto = p.ctx; return null; } }));
vi.mock("@/components/fotovoltaico/FvLayoutTetto", () => ({ FvLayoutTetto: (): null => null }));
vi.mock("@/components/fotovoltaico/FvSimulatoreInterattivo", () => ({ FvSimulatoreInterattivo: (p: { base: unknown }): null => { vista.simulatore = p.base; return null; } }));
vi.mock("@/components/fotovoltaico/FvDimensionamentoStringhe", () => ({ FvDimensionamentoStringhe: (): null => null }));

import FotovoltaicoWizard from "@/pages/azienda/fotovoltaico/FotovoltaicoWizard";

/** Il progetto come lo rilegge il database: 5,4 kWp, 4.500 kWh di consumo, il cliente paga 0,25 €/kWh. */
function riga(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "p1", company_id: "c1", numero: "FV-2026-0101", stato: "bozza", archetipo: "privato_prima",
    cliente_nome: "Mario", cliente_cognome: "Rossi", cliente_telefono: "347 123 4567", cliente_email: null,
    indirizzo: "Via Roma 4", comune: "Vicenza", provincia: "VI", cap: "36100", regione: "Veneto", popolazione_comune: 110000,
    latitudine: 45.5, longitudine: 11.5, tipologia_immobile: "residenziale", superficie_immobile_mq: 120, prima_casa: true,
    consumo_annuo_kwh: 4500, costo_kwh_attuale: 0.25, tariffa_tipo: "monoraria", profilo_consumo: "misto",
    isee: null, numero_figli: 0, reddito_annuo_dichiarato: null,
    fonte_dati_tetto: "manuale", qualita_dati_tetto: null, imagery_date: null, ore_sole_annue: 1350,
    superficie_tetto_disponibile_mq: 60, numero_pannelli_max: 20, potenza_max_kwp: 9,
    azimut_tetto: null, inclinazione_tetto: null, layout_tetto: null, perdita_ombreggiamento_pct: 0,
    numero_pannelli_scelti: 12, potenza_kwp: 5.4, con_accumulo: false, capacita_accumulo_kwh: 0, con_wallbox: false, con_ottimizzatori: false,
    kit_bundle_id: null, kit_nome: null, kit_prezzo: null, prezzo_vendita_manuale: null, iva_aliquota: 0.1,
    layout_overlay: null, modalita_pagamento: null, sconto_tipo: null, sconto_valore: null,
    scenario_finanziamento: "cash", finanziamento_durata_mesi: null, finanziamento_tabella_id: null,
    prezzo_vendita_iva_inclusa: 12100, modello_snapshot: null, cliente: null,
    ...extra,
  };
}

/** Quello che risponde fv-calcolo-finanziario per 11.000 € di imponibile (12.100 con IVA 10%), 4 anni di rientro. */
function scenarioDelServer(extra: Record<string, unknown> = {}, costi: Record<string, unknown> = {}): Record<string, unknown> {
  const cassa = Array.from({ length: 26 }, (_, anno) => ({ anno, flusso: anno === 0 ? -12100 : 1500, cumulato: -12100 + 1500 * anno }));
  return {
    produzione_annua_kwh: 5515, autoconsumo_pct: 0.35, energia_autoconsumata_kwh: 1930, energia_immessa_rete_kwh: 3585,
    risparmio_bolletta_eur: 600, ricavi_rid_eur: 360, detrazione_anno_eur: 605, cassa_anno_per_anno: cassa,
    payback_anni: 8.1, npv_25_anni: 7000, irr_pct: 0.09, risparmio_totale_25_anni: 37500,
    sensitivity_minus15: { payback_anni: 9, npv: 5000 }, sensitivity_plus15: { payback_anni: 7.4, npv: 9000 },
    scenario_auto_elettrica: { payback_anni: 7, npv: 8000, autoconsumo: 0.55 }, scenario_pompa_calore: { payback_anni: 6, npv: 9000, autoconsumo: 0.65 },
    incentivi: [{ codice: "DETR_50_PRIMA", nome: "Detrazione 50%", tipo: "detrazione_irpef", importo_eur: 6050, durata_anni: 10 }],
    costi: {
      costo_totale_netto: 7300, prezzo_pieno_netto: 11000, sconto_eur_applicato: 0, sconto_limitato: false,
      prezzo_vendita_netto: 11000, prezzo_vendita_iva_inclusa: 12100, margine_eur: 3700, margine_pct: 0.3364,
      costi_incompleti: false, costo_componenti_vendita: 11000, ...costi,
    },
    ...extra,
  };
}

const monta = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <FotovoltaicoWizard />
  </QueryClientProvider>,
);

/** Il draft del browser per il progetto p1: serve a farlo aprire alla Fase voluta. */
function apriAllaFase(step: number, extra: Record<string, unknown> = {}) {
  localStorage.setItem(`fv_wizard_draft_v1_p1::u1:${stato.company}:generale`, JSON.stringify({
    step, completedSteps: [1, 2, 3, 4, 5].filter((n) => n < step), savedAt: Date.now(), data: { ...INITIAL, ...extra },
  }));
}

beforeEach(() => {
  stato.company='c1';stato.inverters=[];atomicSave.mockReset();legacyRows.mockClear();
  stato.margini = true; stato.kit = null;
  stato.progetto = riga();
  stato.scenario = scenarioDelServer();
  stato.regole = []; stato.approva = true;
  stato.template = null;
  stato.tabelle = [];
  stato.top = [];
  stato.pannelli = [];
  stato.ritardoCatalogo = 0;
  stato.componenti = undefined;
  vista.confronto = null;
  vista.simulatore = null;
  aggiorna.mockReset(); aggiorna.mockResolvedValue(undefined);
  vi.mocked(toast.error).mockClear();
  invoca.mockReset();
  invoca.mockImplementation(async (nome: string) => ({ data: nome === "fv-calcolo-finanziario" ? stato.scenario : nome === "fv-genera-pdf" ? { url: "x.html" } : null, error: null }));
  localStorage.clear();
});
afterEach(() => cleanup());

const arrivaAllaFase6 = async () => { await screen.findByText(/Anteprima finanziaria per il cliente/); };

describe("Fase 6: ipotesi e benefici leggibili", () => {
  it("usa la variazione restituita dal calcolo, senza garantire gli incentivi", async () => {
    stato.scenario = scenarioDelServer({ inflazione_energia_pct: .025, capienza_irpef_ok: false });
    apriAllaFase(6); monta(); await arrivaAllaFase6();
    expect(screen.getByText(/variazione ipotizzata 2,5%\/anno, come nel calcolo/)).toBeInTheDocument();
    expect(screen.getByText('Incentivi considerati nello scenario')).toBeInTheDocument();
    expect(screen.getByText(/requisiti, condizioni e capienza fiscale da verificare/i)).toBeInTheDocument();
    expect(screen.queryByText('Incentivi che ti spettano')).not.toBeInTheDocument();
  });
  it("non stampa una proiezione con tassi inventati per uno scenario storico", async () => {
    apriAllaFase(6); monta(); await arrivaAllaFase6();
    expect(screen.queryByText(/Spesa stimata in 25 anni senza impianto/)).not.toBeInTheDocument();
    expect(screen.getByText(/Saldo cumulato stimato a 25 anni/)).toBeInTheDocument();
  });
});

describe('Demo 2: conversational FV transfer and atomic native save',()=>{
  const prepare=()=>{
    stato.company='d2000000-0000-4000-a000-000000000002';
    stato.progetto=riga({company_id:stato.company,updated_at:'2026-10-24T08:00:00Z'});
    stato.pannelli=[{id:'panel',potenza_w:450,prezzo_vendita:180,prezzo_acquisto:100}];stato.inverters=[{id:'inv',prezzo_vendita:1200,prezzo_acquisto:700}];
    stato.componenti=[{id:'c1',categoria:'pannello',articolo_id:'panel',quantita:12},{id:'c2',categoria:'inverter',articolo_id:'inv',quantita:1}];
    atomicSave.mockResolvedValue({projectId:'p1',updatedAt:'2026-10-24T09:00:00Z',replayed:false});
    apriAllaFase(5);return monta();
  };
  it('opens the module adapter; transfers confirmed data without saving until the native save action',async()=>{
    prepare();fireEvent.click(await screen.findByRole('button',{name:'Apri Silvio AI'}));
    fireEvent.click(await screen.findByRole('button',{name:'Conferma configurazione di prova'}));
    expect(atomicSave).not.toHaveBeenCalled();expect(aggiorna).not.toHaveBeenCalled();expect(legacyRows).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:/Avanti/}));await waitFor(()=>expect(atomicSave).toHaveBeenCalledTimes(1));
    expect(atomicSave).toHaveBeenCalledWith(expect.objectContaining({p_expected_updated_at:'2026-10-24T08:00:00Z',p_project:expect.objectContaining({numero_pannelli_scelti:20,potenza_kwp:9}),p_components:expect.arrayContaining([expect.objectContaining({categoria:'pannello',quantita:20})])}));
    expect(legacyRows).not.toHaveBeenCalled();
    // Entering phase 6 may calculate finance on the mocked LOCAL backend,
    // but no configuration project patch or legacy row replacement is used.
    expect(aggiorna.mock.calls.every(([value])=>!('potenza_kwp' in (value as {patch:object}).patch))).toBe(true);
    // La Fase 5 legge anche la vista satellitare del tetto (maps-proxy, sola lettura per il piano di posa).
    expect(invoca.mock.calls.every(([name])=>name==='fv-calcolo-finanziario'||name==='maps-proxy')).toBe(true);
  });
  it('uses the same atomic path for Save and close, and does not fall back if it fails',async()=>{
    prepare();atomicSave.mockRejectedValue(new Error('Transazione fallita'));
    await screen.findByRole('button',{name:'Apri Silvio AI'});
    fireEvent.click(screen.getAllByRole('button',{name:'Esci dal preventivo'})[0]);await waitFor(()=>expect(atomicSave).toHaveBeenCalledTimes(1));
    expect(aggiorna).not.toHaveBeenCalled();expect(legacyRows).not.toHaveBeenCalled();expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Transazione fallita'));
  });
  it('keeps the version belonging to the loaded editor, not a newer background project snapshot',async()=>{
    prepare();await screen.findByRole('button',{name:'Apri Silvio AI'});
    fireEvent.click(await screen.findByRole('button',{name:'3. Prezzo e IVA'}));
    stato.progetto={...stato.progetto,updated_at:'2026-10-25T08:00:00Z'};
    fireEvent.change(screen.getByRole('textbox',{name:'Prezzo a corpo (imponibile, IVA esclusa)'}),{target:{value:'9000'}});
    fireEvent.click(screen.getAllByRole('button',{name:'Esci dal preventivo'})[0]);await waitFor(()=>expect(atomicSave).toHaveBeenCalledTimes(1));
    expect(atomicSave.mock.calls[0][0].p_expected_updated_at).toBe('2026-10-24T08:00:00Z');
  });
});

describe("Fase 6: confronto varianti e simulatore", () => {
  it("partono dal prezzo del kWh del cliente (0,25), non da uno scritto nel codice: il rientro della configurazione scelta deve tornare con quello della scheda", async () => {
    apriAllaFase(6);
    monta();
    await arrivaAllaFase6();
    await waitFor(() => expect(vista.confronto).not.toBeNull());
    const ctx = vista.confronto as { costo_kwh_attuale: number; prezzo_rid_kwh: number };
    expect(ctx.costo_kwh_attuale).toBe(0.25);
    expect((vista.simulatore as { costo_kwh_attuale: number }).costo_kwh_attuale).toBe(0.25);
    // il ritiro dell'energia resta quello del calcolo (di serie 0,10)
    expect(ctx.prezzo_rid_kwh).toBe(0.1);
  });

  it("se il server lo risponde (prezzo del kWh e ritiro usati nel calcolo) si usano quei valori", async () => {
    stato.scenario = scenarioDelServer({ costo_kwh_attuale: 0.27, prezzo_rid_eur_kwh: 0.12 });
    apriAllaFase(6);
    monta();
    await arrivaAllaFase6();
    await waitFor(() => expect(vista.confronto).not.toBeNull());
    expect(vista.confronto).toMatchObject({ costo_kwh_attuale: 0.27, prezzo_rid_kwh: 0.12 });
  });
});

describe("Fase 6: il guadagno in 25 anni", () => {
  it("«guadagno netto» è quello che resta tolta la spesa (la cassa a fine vita, come nel PDF: +25.400), non la somma dei risparmi (37.500)", async () => {
    // 25 anni a 1.500 € = 37.500 di risparmi; investimento 12.100 → in tasca 25.400
    apriAllaFase(6);
    monta();
    await arrivaAllaFase6();
    expect(screen.getByText(/Saldo cumulato stimato a 25 anni/).textContent).toContain("25.400");
    expect(document.body.textContent).not.toContain("37.500");
    // e le cifre che gonfiavano la proposta non ci sono più
    expect(document.body.textContent).not.toMatch(/240%|Codacons|stipendio/);
  });
});

/** Un progetto con la Fase 6 già confermata: tasso zero in 60 mesi e un anticipo del 30% alla firma. */
const conAnticipo = (anticipo: number, extra: Record<string, unknown> = {}) => riga({
  scenario_finanziamento: "zero", finanziamento_durata_mesi: 60,
  modalita_pagamento: { tranche: [{ label: "Saldo", pct: 100 }], note: null, anticipo_pct: anticipo },
  ...extra,
});

describe("Fase 6: la rata col finanziamento a tasso zero e l'anticipo", () => {
  it("la rata grande e il «costo netto reale» sono quelli del capitale finanziato (70%), gli stessi del riquadro «Modalità di pagamento» e del PDF", async () => {
    stato.progetto = conAnticipo(30);
    apriAllaFase(6);
    monta();
    await arrivaAllaFase6();
    // 12.100 − anticipo 30% (3.630) = 8.470 in 60 rate = 141 al mese; il risparmio in bolletta è 960 / 12 = 80 → costo netto 61
    const rata = (await screen.findByText("Rata mensile (tasso 0%)")).parentElement as HTMLElement;
    expect(rata.textContent).toContain("€ 141");
    expect(rata.textContent).not.toContain("€ 202");
    const netto = screen.getByText("Tolto il risparmio in bolletta, l'impianto costa").parentElement as HTMLElement;
    expect(netto.textContent).toContain("€ 61");
    // il riquadro dei pagamenti dice la stessa rata
    expect(screen.getByText("Rata mensile").parentElement?.textContent).toContain("€ 141");
  });

  it("senza anticipo la rata è quella intera (12.100 / 60 = 202)", async () => {
    stato.progetto = conAnticipo(0);
    apriAllaFase(6);
    monta();
    await arrivaAllaFase6();
    expect((await screen.findByText("Rata mensile (tasso 0%)")).parentElement?.textContent).toContain("€ 202");
  });
});

/** Il patch che «Avanti» della Fase 6 scrive sul progetto (l'unico che porta la scelta di finanziamento). */
async function premiAvantiEprendiIlSalvataggio(): Promise<Record<string, unknown>> {
  fireEvent.click(await screen.findByRole("button", { name: /Avanti/ }));
  await waitFor(() => expect(aggiorna.mock.calls.some((c) => "finanziamento_rata_eur" in ((c[0] as { patch: Record<string, unknown> }).patch))).toBe(true));
  return (aggiorna.mock.calls.map((c) => (c[0] as { patch: Record<string, unknown> }).patch).find((p) => "finanziamento_rata_eur" in p)) as Record<string, unknown>;
}

describe("Fase 6: cosa salva «Avanti» per il noleggio", () => {
  it("la durata salvata è quella con cui si è calcolato il canone: 24 mesi richiesti, ma il noleggio parte da 36 (canone 11.000 · 1,12 / 36 = 342,22)", async () => {
    stato.progetto = riga({
      archetipo: "pmi", scenario_finanziamento: "noleggio", finanziamento_durata_mesi: 24,
      modalita_pagamento: { tranche: [{ label: "Saldo", pct: 100 }], note: null, anticipo_pct: 0 },
    });
    apriAllaFase(6);
    monta();
    await arrivaAllaFase6();
    const patch = await premiAvantiEprendiIlSalvataggio();
    expect(patch.scenario_finanziamento).toBe("noleggio");
    expect(patch.finanziamento_rata_eur).toBeCloseTo(342.22, 2);
    // nel PDF «Canone mensile · N mesi»: N deve essere i 36 mesi su cui è fatto il canone, non i 24 richiesti
    expect(patch.finanziamento_durata_mesi).toBe(36);
  });
});

describe("Fase 6: cosa salva «Avanti» per il tasso zero", () => {
  it("la rata è al centesimo: 12.345,67 € in 60 rate = 205,76 (non 206: 60 rate da 206 fanno 12.360, 14 € più del prezzo)", async () => {
    stato.progetto = conAnticipo(0);
    stato.scenario = scenarioDelServer({}, { prezzo_vendita_iva_inclusa: 12345.67, prezzo_vendita_netto: 11223.34, prezzo_pieno_netto: 11223.34 });
    apriAllaFase(6);
    monta();
    await arrivaAllaFase6();
    const patch = await premiAvantiEprendiIlSalvataggio();
    expect(patch.scenario_finanziamento).toBe("zero");
    expect(patch.finanziamento_durata_mesi).toBe(60);
    expect(patch.finanziamento_rata_eur).toBe(205.76);
    expect(patch.finanziamento_totale_dovuto_eur).toBe(12345.67);
    expect(patch.finanziamento_taeg).toBe(0);
    // la rata per le rate resta entro mezzo euro dal prezzo: la somma torna
    expect(Math.abs((patch.finanziamento_rata_eur as number) * 60 - 12345.67)).toBeLessThan(0.5);
  });
});

describe("Fase 5: le righe non ancora confermate con «Avanti» si ritrovano alla ricarica", () => {
  it("manodopera, servizi e prodotti extra della bozza del browser tornano sullo schermo (il database non li ha ancora)", async () => {
    apriAllaFase(5, {
      manodopera_righe: [{ tariffa_id: null, descrizione: "Posa pannelli", ore: 16, tariffa_oraria_netta: 25, tariffa_oraria_vendita: 40 }],
      servizi_righe: [{ tipo: "altro", descrizione: "Pratica GSE", quantita: 1, prezzo_netto: 200, prezzo_vendita: 350, note_operative: null }],
      prodotti_extra: [{ uid: "u-1", listino_id: null, descrizione: "Staffe speciali", quantita: 4, prezzo_vendita: 35, prezzo_acquisto: null }],
    });
    monta();
    expect(await screen.findByDisplayValue("Posa pannelli")).toBeTruthy();
    expect(screen.getByDisplayValue("Pratica GSE")).toBeTruthy();
    expect(screen.getByDisplayValue("Staffe speciali")).toBeTruthy();
    expect(screen.queryByText(/Nessuna manodopera/)).toBeNull();
  });
});

/** Un progetto con 12 moduli da 450 W (5,4 kWp), già salvato con quel modello di pannello. */
const PANNELLO_450 = { id: "pan-1", categoria: "pannello", marca: "Acme", modello: "P450", potenza_w: 450, prezzo_vendita: 180, prezzo_acquisto: 120, attivo: true };
function progettoCon12ModuliDa450() {
  stato.pannelli = [PANNELLO_450];
  stato.componenti = [{ id: "c1", progetto_id: "p1", categoria: "pannello", articolo_id: "pan-1", descrizione: "Acme P450", quantita: 12, prezzo_unitario_vendita: 180, prezzo_unitario_netto: 120, unita_misura: "pz" }];
  stato.progetto = riga({ numero_pannelli_scelti: 12, potenza_kwp: 5.4 });
}
/** Quello che dice il riquadro «Potenza» della Fase 5. */
const potenzaMostrata = () => screen.getByText("Potenza", { selector: "div" }).parentElement?.textContent;

describe("Fase 5: la potenza dell'impianto alla riapertura del progetto", () => {
  it("riapre la posa con le dimensioni confermate, anche quando il catalogo ha solo misure stimate", async () => {
    progettoCon12ModuliDa450();
    const layout = creaDisegnoTetto("singola", 12, 8, { corto: 1.134, lungo: 2.278, stimato: false });
    stato.progetto = riga({ layout_overlay: layout, numero_pannelli_scelti: 0, potenza_kwp: 0 });
    apriAllaFase(5, { layout_overlay: layout, pannello_id: "pan-1" });
    monta();
    fireEvent.click(await screen.findByRole("button",{name:"2. Posa sul tetto"}));
    fireEvent.click(await screen.findByRole("button", { name: "Modifica disposizione pannelli" }));
    // Alla prima apertura React carica anche il motore 3D con lazy().
    expect(await screen.findByText("450 Wp · 1,13 × 2,28 m", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText("Dimensioni dalla scheda del pannello.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    fireEvent.click(screen.getByRole("button", { name: "Modifica disposizione pannelli" }));
    expect(await screen.findByText("450 Wp · 1,13 × 2,28 m")).toBeInTheDocument();
  });
  it('blocca gli extra incompleti prima di consentire il salvataggio della configurazione', async () => {
    apriAllaFase(5, { pannello_id: 'pan-1', inverter_id: 'inv-1', prodotti_extra: [{ uid: 'extra', listino_id: null, descrizione: '', quantita: 0, prezzo_vendita: 0, prezzo_acquisto: null }] });
    monta(); await screen.findByText(/Prezzo di vendita e IVA/);
    fireEvent.click(screen.getByRole('button', { name: '3. Prezzo e IVA' }));
    expect(screen.getByRole('button', { name: /Avanti/ })).toBeDisabled();
  });
  it('un articolo non più disponibile non provoca neppure il primo aggiornamento del progetto', async () => {
    apriAllaFase(5, { pannello_id: 'deleted', inverter_id: 'inv-1' });
    monta(); await screen.findByText(/Prezzo di vendita e IVA/); aggiorna.mockClear();
    fireEvent.click(screen.getByRole('button', { name: '3. Prezzo e IVA' }));
    fireEvent.click(screen.getByRole('button', { name: /Avanti/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('non è disponibile')));
    expect(aggiorna).not.toHaveBeenCalled(); expect(screen.getByText(/Prezzo di vendita e IVA/)).toBeInTheDocument();
  });
  it("con il catalogo dei pannelli che arriva dopo i componenti la potenza resta 5,40 kWp (12 × 450 W), non diventa 12 × 540 W = 6,48", async () => {
    progettoCon12ModuliDa450();
    stato.ritardoCatalogo = 150;
    apriAllaFase(5);
    monta();
    await screen.findByText(/Prezzo di vendita e IVA/);
    await new Promise((r) => setTimeout(r, 450));
    expect(potenzaMostrata()).toContain("5,40");
  });

  it("se il modello salvato non è più a listino la potenza salvata non cambia (prima diventava moduli × 540 W)", async () => {
    progettoCon12ModuliDa450();
    stato.pannelli = [{ ...PANNELLO_450, id: "altro", potenza_w: 600 }];
    apriAllaFase(5);
    monta();
    await screen.findByText(/Prezzo di vendita e IVA/);
    await new Promise((r) => setTimeout(r, 300));
    expect(potenzaMostrata()).toContain("5,40");
  });

  it("riaprendo il preventivo tornano quantità e prezzo scritti sui prodotti, non quelli del listino", async () => {
    progettoCon12ModuliDa450();
    stato.componenti = [
      { ...(stato.componenti as Array<Record<string, unknown>>)[0], prezzo_unitario_vendita: 210 },
    ];
    apriAllaFase(5);
    monta();
    await waitFor(() => expect(screen.getByLabelText("Prezzo unitario · Pannelli")).toHaveValue("210,00"));
    expect(screen.getByText(/Nel listino costa/)).toHaveTextContent("180");
  });

  it("la quantità di un prodotto extra si cancella e si riscrive: 25 resta 25", async () => {
    progettoCon12ModuliDa450();
    apriAllaFase(5);
    monta();
    fireEvent.click(await screen.findByRole("button", { name: "+ Prodotto libero" }));
    const quantita = await screen.findByLabelText("Quantità · pz");
    fireEvent.change(quantita, { target: { value: "" } });
    expect(quantita).toHaveValue(null);
    fireEvent.change(quantita, { target: { value: "25" } });
    expect(quantita).toHaveValue(25);
  });

  it("chi sposta il numero dei moduli ricalcola la potenza sui watt del modello scelto: 16 × 450 W = 7,20 kWp", async () => {
    progettoCon12ModuliDa450();
    apriAllaFase(5);
    monta();
    await screen.findByText(/Prezzo di vendita e IVA/);
    await waitFor(() => expect(potenzaMostrata()).toContain("5,40"));
    fireEvent.change(screen.getByLabelText("Numero pannelli"), { target: { value: "16" } });
    await waitFor(() => expect(potenzaMostrata()).toContain("7,20"));
  });
});

/** Il patch che il calcolo della Fase 6 scrive sul progetto PRIMA di chiamare il server (sconto, prezzo a corpo, IVA, ombra). */
const patchPrimaDelCalcolo = () =>
  aggiorna.mock.calls.map((c) => (c[0] as { patch: Record<string, unknown> }).patch).find((p) => "prezzo_vendita_manuale" in p);

describe("Fase 6: riaprendo il progetto il calcolo che parte da solo non cancella sconto e prezzo a corpo", () => {
  it("lo sconto del 7% salvato torna nel patch, non null (la bozza del browser lo porta)", async () => {
    stato.progetto = riga({ sconto_tipo: "pct", sconto_valore: 7 });
    apriAllaFase(6, { sconto_tipo: "pct", sconto_valore: 7 });
    monta();
    await arrivaAllaFase6();
    await waitFor(() => expect(patchPrimaDelCalcolo()).toBeDefined());
    expect(patchPrimaDelCalcolo()).toMatchObject({ sconto_tipo: "pct", sconto_valore: 7, prezzo_vendita_manuale: null });
  });

  it("il prezzo a corpo di 9.000 € salvato torna nel patch, non null (altrimenti il preventivo si ricalcola dal listino)", async () => {
    stato.progetto = riga({ prezzo_vendita_manuale: 9000 });
    apriAllaFase(6, { prezzo_vendita_manuale: 9000 });
    monta();
    await arrivaAllaFase6();
    await waitFor(() => expect(patchPrimaDelCalcolo()).toBeDefined());
    expect(patchPrimaDelCalcolo()).toMatchObject({ prezzo_vendita_manuale: 9000 });
  });
});

describe("Fase 6: riaprire un progetto ripristina la scelta di finanziamento, la durata e la tabella", () => {
  const PAGAMENTO: { tranche: Array<{ label: string; pct: number }>; note: string | null; anticipo_pct: number } = { tranche: [{ label: "Saldo", pct: 100 }], note: null, anticipo_pct: 0 };
  /** La riga del riquadro grande della rata: titolo e sottotitolo con modalità, durata, finanziaria. */
  const riquadroRata = (titolo: string) => screen.getByText(titolo).parentElement?.textContent ?? "";

  it("tasso zero in 60 mesi (la bozza del browser dice «rate, 84 mesi»: vince quello salvato)", async () => {
    stato.progetto = riga({ scenario_finanziamento: "zero", finanziamento_durata_mesi: 60, modalita_pagamento: PAGAMENTO });
    apriAllaFase(6);
    monta();
    await arrivaAllaFase6();
    await waitFor(() => expect(riquadroRata("Rata mensile (tasso 0%)")).toContain("Tasso 0% · 60 mesi"));
  });

  it("rate con la tabella della finanziaria scelta, in 60 mesi: la tessera dice finanziaria, durata e TAEG di QUELLA tabella", async () => {
    stato.tabelle = [{ id: "t-fin", finanziaria_nome: "Findomestic" }, { id: "t-altra", finanziaria_nome: "Compass" }];
    const rata = (importo: number, taeg: number, tan: number): Record<string, unknown> => ({
      id: "r", tabella_id: "t", importo_erogato: 12100, durata_mesi: 60, numero_rate: 60, importo_rata: importo, tan, taeg,
      importo_totale_dovuto: importo * 60, spese_istruttoria: null, spese_incasso_rata: null, interessi_cliente: null,
    });
    stato.top = [
      { id: "t-altra", finanziaria_nome: "Compass", rata: rata(120, 4.2, 3.9) },
      { id: "t-fin", finanziaria_nome: "Findomestic", rata: rata(150, 6.1, 5.7) },
    ];
    stato.progetto = riga({ scenario_finanziamento: "rate", finanziamento_durata_mesi: 60, finanziamento_tabella_id: "t-fin", modalita_pagamento: PAGAMENTO });
    apriAllaFase(6);
    monta();
    await arrivaAllaFase6();
    await waitFor(() => expect(riquadroRata("Rata mensile finanziata")).toContain("Findomestic · 60 mesi · TAEG 6,10%"));
    // la rata è quella della tabella scelta (150), non quella della «top consigliata» (120)
    expect(riquadroRata("Rata mensile finanziata")).toContain("€ 150");
  });

  it("noleggio in 36 mesi per una PMI: il canone è «Canone operativo» su 36 mesi", async () => {
    stato.progetto = riga({ archetipo: "pmi", scenario_finanziamento: "noleggio", finanziamento_durata_mesi: 36, modalita_pagamento: PAGAMENTO });
    apriAllaFase(6);
    monta();
    await arrivaAllaFase6();
    await waitFor(() => expect(riquadroRata("Canone operativo")).toContain("Noleggio operativo · 36 mesi"));
  });
});

describe("Fase 6: se il calcolo del server risponde con un errore si legge il messaggio vero, in italiano", () => {
  /** Come lo dà supabase-js per una risposta non 2xx: `message` è la frase inglese generica, il messaggio vero sta nel corpo (`context.json()`). */
  const rispostaNon2xx = (corpo: () => Promise<unknown>) =>
    Object.assign(new Error("Edge Function returned a non-2xx status code"), { context: { json: corpo } });
  const calcoloInErrore = (errore: unknown) =>
    invoca.mockImplementation(async (nome: string) => (nome === "fv-calcolo-finanziario" ? { data: null, error: errore } : { data: null, error: null }));

  it("il messaggio del server (nel corpo della risposta) arriva a chi compila, sia nel riquadro sia nell'avviso", async () => {
    calcoloInErrore(rispostaNon2xx(async () => ({ error: "Progetto non trovato" })));
    apriAllaFase(6);
    monta();
    expect(await screen.findByText("Progetto non trovato")).toBeTruthy();
    expect(screen.queryByText(/non-2xx/)).toBeNull();
    await waitFor(() => expect(vi.mocked(toast.error)).toHaveBeenCalledWith("Calcolo finanziario fallito: Progetto non trovato"));
  });

  it("se il corpo non si legge, la frase generica inglese diventa una frase italiana", async () => {
    calcoloInErrore(rispostaNon2xx(async () => { throw new SyntaxError("Unexpected token < in JSON"); }));
    apriAllaFase(6);
    monta();
    expect(await screen.findByText("Il server ha risposto con un errore. Riprova fra qualche istante.")).toBeTruthy();
    expect(vi.mocked(toast.error).mock.calls.flat().join(" ")).not.toMatch(/non-2xx/);
  });

  it("senza rete (supabase-js non arriva al server) il messaggio dice di controllare la connessione", async () => {
    calcoloInErrore(new Error("Failed to send a request to the Edge Function"));
    apriAllaFase(6);
    monta();
    expect(await screen.findByText("Il server non risponde: controlla la connessione e riprova.")).toBeTruthy();
  });
});

it("Fase 5 · usa il testo PDF del listino e impedisce un doppio inserimento", async () => {
  progettoCon12ModuliDa450();
  apriAllaFase(5, {pannello_id:"pan-1"});
  monta();
  fireEvent.click(await screen.findByRole("button", {name:/1. Prodotti/}));
  fireEvent.click(await screen.findByRole("button", {name:"Cavo"}));
  fireEvent.click(await screen.findByRole("button", {name:"Aggiungi Cavo solare"}));
  expect(await screen.findByLabelText("Descrizione del prodotto nel PDF")).toHaveValue("Cavo solare — Posa in tubo");
  fireEvent.click(screen.getByRole("button", {name:"Cavo"}));
  expect(await screen.findByRole("button", {name:"Già aggiunto Cavo solare"})).toBeDisabled();
  fireEvent.keyDown(screen.getByLabelText("Cerca nel listino"),{key:"Escape"});
  expect(screen.queryByRole("button", {name:"Già aggiunto Cavo solare"})).toBeNull();
});

it("Fase 5 · conferma la posa del kit e permette di escluderla", async () => {
  const {disponiModuliAutomaticamente} = await import("../../../supabase/functions/_shared/fvDisegnoCommerciale");
  const layout = disponiModuliAutomaticamente(creaDisegnoTetto("singola",12,10),12);
  const kit={kit_bundle_id:"kit1",kit_prezzo:8182,kit_nome:"Kit 1050",layout_overlay:layout,numero_pannelli_scelti:12,potenza_kwp:6};
  stato.progetto=riga(kit);
  apriAllaFase(5,kit);
  monta();
  fireEvent.click(await screen.findByRole("button",{name:/2. Posa sul tetto/}));
  fireEvent.click(await screen.findByRole("button",{name:"Modifica disposizione pannelli"}));
  fireEvent.click(await screen.findByRole("button",{name:"Centra e compatta"}));
  fireEvent.click(await screen.findByRole("button",{name:"Conferma posa del kit per il PDF"}));
  expect(await screen.findByText(/Posa confermata · 12/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Escludi il disegno dal PDF"}));
  expect(screen.queryByText(/Posa confermata · 12/)).toBeNull();
});

describe("Kit pronto o prodotti singoli, e il prezzo scritto a mano", () => {
  const KIT = { id: "k1", company_id: "c1", nome: "Kit 6 kWp", descrizione: null as string | null, attivo: true, fv_kwp: 6, fv_accumulo_kwh: 10, prezzo_offerta: 9000, voci: [] as unknown[] };
  const scelta = (nome: RegExp) => screen.findByRole("button", { name: nome });

  it("la scelta si vede anche senza kit a listino", async () => {
    apriAllaFase(5); monta();
    expect(await scelta(/^Kit pronto.*Nessun kit a listino/)).toBeDisabled();
    expect(await scelta(/^Prodotti singoli/)).toHaveAttribute("aria-pressed", "true");
  });

  it("col kit scelto si aggiunge manodopera, si scrive un prezzo e si torna ai prodotti singoli", async () => {
    const kit = { kit_bundle_id: "k1", kit_nome: "Kit 6 kWp", kit_prezzo: 9000, potenza_kwp: 6, prezzo_vendita_manuale: 8500 };
    stato.kit = [KIT];
    stato.progetto = riga(kit);
    apriAllaFase(5, kit); monta();
    expect(await scelta(/^Kit pronto.*Kit 6 kWp.*Cambia kit/)).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getAllByRole("button", { name: "+ Voce libera" })[0]);
    expect(await screen.findByText(/Manodopera e servizi · 1 voce/)).toBeInTheDocument();
    expect(screen.getByLabelText("Prezzo a corpo (imponibile, IVA esclusa)")).toHaveValue("8500");
    fireEvent.click(await scelta(/^Prodotti singoli/));
    expect(await scelta(/^Prodotti singoli/)).toHaveAttribute("aria-pressed", "true");
    // La manodopera aggiunta resta; il prezzo scritto era per il kit.
    expect(screen.getByText(/Manodopera e servizi · 1 voce/)).toBeInTheDocument();
    expect(screen.getByLabelText("Prezzo a corpo (imponibile, IVA esclusa)")).toHaveValue("");
  });

  it("dalla Finanza: prezzo a mano sul kit, sconto tolto da quello, e il conto si rifà con i valori nuovi", async () => {
    const kit = { kit_bundle_id: "k1", kit_nome: "Kit 6 kWp", kit_prezzo: 9000, potenza_kwp: 6 };
    stato.progetto = riga(kit);
    apriAllaFase(6, kit); monta(); await arrivaAllaFase6();
    await waitFor(() => expect(invoca).toHaveBeenCalledWith("fv-calcolo-finanziario", expect.anything()));
    aggiorna.mockClear(); invoca.mockClear();
    fireEvent.click(await screen.findByRole("button", { name: "Cambia prezzo o sconto" }));
    const popup = within(await screen.findByRole("dialog"));
    fireEvent.change(popup.getByLabelText("Prezzo (IVA esclusa)"), { target: { value: "10.000" } });
    fireEvent.change(popup.getByLabelText("Sconto"), { target: { value: "5" } });
    expect(popup.getByTestId("fv-pop-totale")).toHaveTextContent("€ 10.450,00");
    fireEvent.click(popup.getByRole("button", { name: "Applica" }));
    await waitFor(() => expect(patchPrimaDelCalcolo()).toMatchObject({ prezzo_vendita_manuale: 10000, sconto_tipo: "pct", sconto_valore: 5 }));
    await waitFor(() => expect(invoca).toHaveBeenCalledWith("fv-calcolo-finanziario", expect.anything()));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("chi non approva gli sconti viene avvisato se prezzo e sconto insieme scendono troppo sotto il listino", async () => {
    const kit = { kit_bundle_id: "k1", kit_nome: "Kit 6 kWp", kit_prezzo: 10000, potenza_kwp: 6 };
    stato.approva = false;
    stato.progetto = riga(kit);
    apriAllaFase(6, kit); monta(); await arrivaAllaFase6();
    fireEvent.click(await screen.findByRole("button", { name: "Cambia prezzo o sconto" }));
    const popup = within(await screen.findByRole("dialog"));
    fireEvent.change(popup.getByLabelText("Prezzo (IVA esclusa)"), { target: { value: "9500" } });
    expect(popup.queryByText(/sotto il listino/)).toBeNull();
    fireEvent.change(popup.getByLabelText("Sconto"), { target: { value: "10" } });
    expect(popup.getByText(/14,5% sotto il listino/)).toBeInTheDocument();
  });
});

describe("Le modifiche non si perdono", () => {
  const patch = () => Object.assign({}, ...aggiorna.mock.calls.map(([x]) => (x as { patch: object }).patch)) as Record<string, unknown>;
  const fase = (n: number) => document.querySelector(`nav [data-fase="${n}"]`) as HTMLElement;
  const pronta = () => {
    stato.company = 'd2000000-0000-4000-a000-000000000002';
    stato.pannelli = [{ id: 'panel', potenza_w: 450, prezzo_vendita: 180, prezzo_acquisto: 100 }];
    stato.inverters = [{ id: 'inv', prezzo_vendita: 1200, prezzo_acquisto: 700 }];
    stato.componenti = [{ id: 'c1', categoria: 'pannello', articolo_id: 'panel', quantita: 12 }, { id: 'c2', categoria: 'inverter', articolo_id: 'inv', quantita: 1 }];
    stato.progetto = riga({ company_id: stato.company, updated_at: '2026-10-24T08:00:00Z' });
    atomicSave.mockResolvedValue({ projectId: 'p1', updatedAt: '2026-10-24T09:00:00Z', replayed: false });
  };
  const vaiAGenera = async () => {
    apriAllaFase(6, { finanziamento_modalita: 'cash' }); monta(); await arrivaAllaFase6();
    fireEvent.click(screen.getByRole('button', { name: /Avanti/ }));
    await screen.findByRole('button', { name: /Vai a generazione/ });
    await new Promise((fatto) => setTimeout(fatto, 220)); // il blocco dei doppi clic
    fireEvent.click(screen.getByRole('button', { name: /Vai a generazione/ }));
    await screen.findByRole('button', { name: /Genera ed emetti preventivo/ });
    aggiorna.mockClear(); invoca.mockClear();
  };

  it("il telefono corretto tornando indietro si salva prima di emettere, e il documento parte dopo", async () => {
    pronta(); await vaiAGenera();
    fireEvent.click(fase(1));
    fireEvent.change(await screen.findByDisplayValue("347 123 4567"), { target: { value: "333 999 0000" } });
    fireEvent.click(fase(8));
    await waitFor(() => expect(patch().cliente_telefono).toBe("333 999 0000"));
    fireEvent.click(await screen.findByRole('button', { name: /Genera ed emetti preventivo/ }));
    await waitFor(() => expect(patch().stato).toBe("emesso"));
    const prima = aggiorna.mock.calls.findIndex(([x]) => 'cliente_telefono' in (x as { patch: object }).patch);
    expect(aggiorna.mock.invocationCallOrder[prima]).toBeLessThan(
      invoca.mock.invocationCallOrder[invoca.mock.calls.findIndex(([n]) => n === "fv-genera-pdf")]);
  });

  it("cambiati i consumi non si salta alla generazione col conto vecchio: si salva e si rifà", async () => {
    pronta(); await vaiAGenera();
    fireEvent.click(fase(3));
    fireEvent.change(await screen.findByDisplayValue("4500"), { target: { value: "6000" } });
    fireEvent.click(fase(8));
    await arrivaAllaFase6();
    expect(patch().consumo_annuo_kwh).toBe(6000);
    expect(invoca.mock.calls.filter(([n]) => n === "fv-calcolo-finanziario")).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Genera ed emetti preventivo/ })).not.toBeInTheDocument();
  });

  it("un dato lasciato vuoto ferma la barra col motivo, invece di passare", async () => {
    pronta(); await vaiAGenera();
    fireEvent.click(fase(1));
    fireEvent.change(await screen.findByDisplayValue("Rossi"), { target: { value: "" } });
    fireEvent.click(fase(8));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Cognome obbligatorio"));
    expect(aggiorna).not.toHaveBeenCalled();
  });

  it("«Salva bozza» in Impianto scrive anche una configurazione a metà: il pannello senza inverter", async () => {
    pronta();
    stato.componenti = [{ id: 'c1', categoria: 'pannello', articolo_id: 'panel', quantita: 12 }];
    apriAllaFase(5); monta();
    fireEvent.click(await screen.findByRole('button', { name: 'Salva' }));
    await waitFor(() => expect(legacyRows).toHaveBeenCalledTimes(3));
    expect(legacyRows).toHaveBeenCalledWith(expect.objectContaining({ righe: [expect.objectContaining({ categoria: 'pannello', articolo_id: 'panel' })] }));
    expect(atomicSave).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith("Bozza salvata");
  });

  it("se il salvataggio fallisce la modifica resta da salvare: il tentativo dopo la riscrive", async () => {
    pronta(); await vaiAGenera();
    fireEvent.click(fase(1));
    fireEvent.change(await screen.findByDisplayValue("Mario"), { target: { value: "Marco" } });
    aggiorna.mockRejectedValueOnce(new Error("rete assente"));
    fireEvent.click(fase(8));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("rete assente")));
    aggiorna.mockClear();
    await waitFor(() => expect(screen.getByDisplayValue("Marco")).toBeInTheDocument());
    fireEvent.click(fase(8));
    await waitFor(() => expect(patch().cliente_nome).toBe("Marco"));
  });

  it("percentuali che non fanno 100 non passano la finanza", async () => {
    pronta();
    stato.progetto = riga({ company_id: stato.company, updated_at: '2026-10-24T08:00:00Z', modalita_pagamento: { tranche: [{ label: "Acconto", pct: 30 }, { label: "Saldo", pct: 40 }], note: null } });
    apriAllaFase(6); monta(); await arrivaAllaFase6();
    aggiorna.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /Avanti/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("100%")));
    expect(aggiorna).not.toHaveBeenCalled();
  });
});

describe("Pagamento, sconti e aziende", () => {
  const TABELLA = { id: "t1", finanziaria_nome: "Findomestic", nome_prodotto: "Verde", durate_disponibili: [60, 72], righe_count: 3, importo_min: 1000, importo_max: 60000 };
  const TOP = { ...TABELLA, rata: { id: "r", tabella_id: "t1", importo_erogato: 12100, durata_mesi: 72, numero_rate: 72, importo_rata: 190, tan: 5, taeg: 6, importo_totale_dovuto: 13680, spese_istruttoria: null as number | null, spese_incasso_rata: null as number | null, interessi_cliente: null as number | null } };
  const daImpianto = async () => {
    stato.company = 'd2000000-0000-4000-a000-000000000002';
    stato.pannelli = [{ id: 'panel', potenza_w: 450, prezzo_vendita: 180, prezzo_acquisto: 100 }];
    stato.inverters = [{ id: 'inv', prezzo_vendita: 1200, prezzo_acquisto: 700 }];
    stato.componenti = [{ id: 'c1', categoria: 'pannello', articolo_id: 'panel', quantita: 12 }, { id: 'c2', categoria: 'inverter', articolo_id: 'inv', quantita: 1 }];
    stato.progetto = { ...riga({ company_id: stato.company, updated_at: '2026-10-24T08:00:00Z' }), ...stato.progetto };
    atomicSave.mockResolvedValue({ projectId: 'p1', updatedAt: '2026-10-24T09:00:00Z', replayed: false });
    apriAllaFase(5); monta();
    fireEvent.click(await screen.findByRole('button', { name: /^Avanti/ }));
    await arrivaAllaFase6();
  };

  it("senza tabelle si parte dal pagamento diretto, senza nessuna rata, e si va avanti", async () => {
    stato.progetto = { company_id: 'd2000000-0000-4000-a000-000000000002' };
    await daImpianto();
    expect(screen.getByText("Senza rate")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/stima generica|84 mesi/);
    await waitFor(() => expect(screen.getByRole('button', { name: /^Avanti/ })).not.toBeDisabled());
  });

  it("con una tabella propone le rate, sulla durata che la tabella ha davvero", async () => {
    stato.tabelle = [TABELLA]; stato.top = [TOP];
    stato.progetto = { company_id: 'd2000000-0000-4000-a000-000000000002' };
    await daImpianto();
    expect(screen.getByText("Rata mensile finanziata").parentElement?.textContent).toMatch(/190.*Findomestic · 72 mesi/);
  });

  it("se nessuna tabella copre il prezzo resta il pagamento diretto, e si va avanti", async () => {
    stato.tabelle = [{ ...TABELLA, importo_max: 5000 }]; stato.top = [];
    stato.progetto = { company_id: 'd2000000-0000-4000-a000-000000000002' };
    await daImpianto();
    expect(await screen.findByText("Senza rate")).toBeInTheDocument();
  });

  it("uno sconto scritto in Impianto non toglie la proposta delle rate", async () => {
    stato.tabelle = [TABELLA]; stato.top = [TOP];
    stato.progetto = { company_id: 'd2000000-0000-4000-a000-000000000002', sconto_tipo: "pct", sconto_valore: 3 };
    stato.approva = true;
    stato.company = 'd2000000-0000-4000-a000-000000000002';
    stato.pannelli = [{ id: 'panel', potenza_w: 450, prezzo_vendita: 180, prezzo_acquisto: 100 }];
    stato.inverters = [{ id: 'inv', prezzo_vendita: 1200, prezzo_acquisto: 700 }];
    stato.componenti = [{ id: 'c1', categoria: 'pannello', articolo_id: 'panel', quantita: 12 }, { id: 'c2', categoria: 'inverter', articolo_id: 'inv', quantita: 1 }];
    stato.progetto = { ...riga({ company_id: stato.company, updated_at: '2026-10-24T08:00:00Z' }), modalita_pagamento: null };
    atomicSave.mockResolvedValue({ projectId: 'p1', updatedAt: '2026-10-24T09:00:00Z', replayed: false });
    apriAllaFase(5); monta();
    fireEvent.click(await screen.findByRole('button', { name: '3. Prezzo e IVA' }));
    fireEvent.change(screen.getByPlaceholderText(/es\. 5/), { target: { value: "3" } });
    fireEvent.click(screen.getByRole('button', { name: /^Avanti/ }));
    await arrivaAllaFase6();
    expect(await screen.findByText("Rata mensile finanziata")).toBeInTheDocument();
  });

  it("scelte le rate senza tabella la rata è un trattino, non un numero inventato", async () => {
    stato.progetto = { company_id: 'd2000000-0000-4000-a000-000000000002' };
    await daImpianto();
    fireEvent.click(screen.getByRole('button', { name: /Rateale finanziato/ }));
    expect((await screen.findByText("Rata mensile finanziata")).parentElement?.textContent).toMatch(/—.*Nessuna tabella/);
  });

  it("la vista del cliente non mostra margini nemmeno a chi può vederli", async () => {
    apriAllaFase(6); monta(); await arrivaAllaFase6();
    expect(document.body.textContent).not.toMatch(/Margine lordo|Margine reale|per un contatto/);
  });

  const REGOLA = { id: "r1", nome: "Sconti", scope: "globale", sconto_max_pct: 10, approva_oltre_pct: 5, margine_min_pct: 0, priority: 1, is_active: true };
  const emetti = async (approva: boolean, pct: number, aCorpo: number | null = null) => {
    stato.regole = [REGOLA]; stato.approva = approva;
    stato.company = 'd2000000-0000-4000-a000-000000000002';
    stato.pannelli = [{ id: 'panel', potenza_w: 450, prezzo_vendita: 180, prezzo_acquisto: 100 }];
    stato.inverters = [{ id: 'inv', prezzo_vendita: 1200, prezzo_acquisto: 700 }];
    stato.componenti = [{ id: 'c1', categoria: 'pannello', articolo_id: 'panel', quantita: 12 }, { id: 'c2', categoria: 'inverter', articolo_id: 'inv', quantita: 1 }];
    stato.progetto = riga({ company_id: stato.company, updated_at: '2026-10-24T08:00:00Z', sconto_tipo: "pct", sconto_valore: pct, prezzo_vendita_manuale: aCorpo });
    atomicSave.mockResolvedValue({ projectId: 'p1', updatedAt: '2026-10-24T09:00:00Z', replayed: false });
    stato.scenario = scenarioDelServer({}, { prezzo_pieno_netto: 11000, sconto_eur_applicato: aCorpo ? 0 : 110 * Math.min(pct, 10), prezzo_vendita_netto: aCorpo ?? 11000 - 110 * Math.min(pct, 10) }); // il server taglia al 10%
    apriAllaFase(6, { sconto_tipo: "pct", sconto_valore: pct, prezzo_vendita_manuale: aCorpo }); monta(); await arrivaAllaFase6();
    fireEvent.click(screen.getByRole('button', { name: /^Avanti/ }));
    await screen.findByRole('button', { name: /Vai a generazione/ });
    await new Promise((fatto) => setTimeout(fatto, 220));
    fireEvent.click(screen.getByRole('button', { name: /Vai a generazione/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Genera ed emetti preventivo/ }));
  };
  const generati = () => invoca.mock.calls.filter(([n]) => n === "fv-genera-pdf").length;

  it("sconto oltre la soglia, da chi non può approvarlo: il preventivo resta in bozza e dice cosa fare", async () => {
    await emetti(false, 8);
    expect(await screen.findByText("Sconto da approvare")).toBeInTheDocument();
    expect(generati()).toBe(0);
  });
  it("oltre il massimo il calcolo taglia al massimo, che è comunque sopra la soglia: fermo lo stesso", async () => {
    await emetti(false, 40);
    expect(await screen.findByText("Sconto da approvare")).toBeInTheDocument();
    expect(generati()).toBe(0);
  });
  it("chi approva gli sconti emette, e sotto la soglia emettono tutti", async () => {
    await emetti(true, 8);
    await waitFor(() => expect(generati()).toBe(1));
    cleanup(); localStorage.clear(); invoca.mockClear();
    await emetti(false, 5);
    await waitFor(() => expect(generati()).toBe(1));
  });

  it("il prezzo a corpo molto sotto il listino si approva come uno sconto", async () => {
    await emetti(false, 0, 8000);
    expect(await screen.findByText("Prezzo da approvare")).toBeInTheDocument();
    expect(screen.getByText(/27,3% sotto il listino/)).toBeInTheDocument();
    expect(generati()).toBe(0);
  });
  it("il prezzo a corpo sopra il listino, o di chi approva gli sconti, si emette", async () => {
    await emetti(false, 0, 12000);
    await waitFor(() => expect(generati()).toBe(1));
    cleanup(); localStorage.clear(); invoca.mockClear();
    await emetti(true, 0, 8000);
    await waitFor(() => expect(generati()).toBe(1));
  });

  it("un'azienda va avanti con la sola ragione sociale; nome e cognome sono il referente", async () => {
    stato.progetto = riga({ cliente_tipo: "azienda", archetipo: "pmi", cliente_nome: null, cliente_cognome: null, cliente_ragione_sociale: "Rossi Costruzioni S.r.l." });
    apriAllaFase(1); monta();
    expect(await screen.findByText("Nome del referente")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Avanti/ })).not.toBeDisabled();
    // il referente da solo non basta: preventivo e commessa vanno intestati all'azienda
    fireEvent.change(screen.getByLabelText(/Nome del referente/), { target: { value: "Mario" } });
    fireEvent.change(screen.getByLabelText(/Ragione sociale/), { target: { value: "" } });
    await waitFor(() => expect(screen.getByRole('button', { name: /^Avanti/ })).toBeDisabled());
  });

  it("Reddito Energetico: chiede ISEE e figli e dice subito se il contributo non spetta", async () => {
    stato.progetto = riga({ archetipo: "privato_isee" });
    apriAllaFase(1); monta();
    expect(await screen.findByText(/Senza ISEE il contributo non entra/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/ISEE della famiglia/), { target: { value: "20000" } });
    expect(await screen.findByText(/Con questo ISEE il contributo non spetta/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Figli a carico"), { target: { value: "4" } });
    expect(await screen.findByText(/finché il fondo della regione è aperto/)).toBeInTheDocument();
  });

  it("Impianto nuovo: un solo «Avanti» che passa le schede, poi salva", async () => {
    stato.componenti = [];
    stato.pannelli = [{ id: 'panel', potenza_w: 450, prezzo_vendita: 180, prezzo_acquisto: 100 }];
    stato.inverters = [{ id: 'inv', prezzo_vendita: 1200, prezzo_acquisto: 700 }];
    apriAllaFase(5, { pannello_id: 'panel', inverter_id: 'inv' }); monta();
    fireEvent.click(await screen.findByRole('button', { name: /^Avanti · Posa sul tetto/ }));
    expect(screen.getByRole('button', { name: "2. Posa sul tetto" })).toHaveAttribute("aria-current", "step");
    await new Promise((fatto) => setTimeout(fatto, 220));
    fireEvent.click(screen.getByRole('button', { name: /^Avanti · Prezzo e IVA/ }));
    expect(screen.queryByRole('button', { name: /^Continua/ })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: "Avanti" })).toBeInTheDocument();
  });
});
