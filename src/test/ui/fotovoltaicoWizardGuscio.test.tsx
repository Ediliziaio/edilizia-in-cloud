/**
 * Il wizard Fotovoltaico nel guscio comune: fasi in alto col totale sempre in vista,
 * anteprima live a destra che si ricalcola mentre si scrive nella Fase 5, «Impresa»
 * solo a chi può vedere i margini, colonna che si nasconde e si ricorda. Si prova la
 * pagina vera (le fasi, i conti, il listino), con i dati e i grafici finti.
 *
 * Il progetto è «nuovo»: la bozza locale porta cliente, tetto e componenti scelti, e
 * da lì si lavora come farebbe chi compila (voci di manodopera, sconto, prezzo a corpo).
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INITIAL } from "@/pages/azienda/fotovoltaico/FotovoltaicoWizard/constants";

const { stato, ARTICOLI, NESSUNO, apiInvoke, aggiorna } = vi.hoisted(() => ({
  stato: { margini: true, id: undefined as string | undefined, progetto: undefined as unknown, componenti: undefined as unknown },
  apiInvoke: vi.fn(),
  aggiorna: vi.fn((_args:unknown) => Promise.resolve({})),
  ARTICOLI: {
    pannello: [{ id: "pan1", descrizione: "Pannello 450 W bifacciale", prezzo_vendita: 180, prezzo_acquisto: 120, potenza_w: 450, garanzia_anni: 25 }],
    inverter: [{ id: "inv1", descrizione: "Inverter ibrido 6 kW", prezzo_vendita: 1500, prezzo_acquisto: 1000, potenza_kw: 6, garanzia_anni: 10 }],
    accumulo: [{ id: "acc1", descrizione: "Batteria 10 kWh", prezzo_vendita: 5000, prezzo_acquisto: 3500, capacita_kwh: 10, garanzia_anni: 10 }],
  } as Record<string, Array<Record<string, unknown>>>,
  NESSUNO: [] as unknown[],
}));

vi.mock("react-router-dom", () => ({
  useParams: () => ({ id: stato.id }),
  useNavigate: () => vi.fn(),
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={String(to)}>{children}</a>,
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn(), dismiss: vi.fn() }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, effectiveCompany: { id: "c1", name: "Bianchi Solare" } }) }));
vi.mock("@/integrations/supabase/client", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const catena: any = new Proxy({}, { get: (_t, p) => (p === "then" ? undefined : p === "maybeSingle" || p === "single" ? () => Promise.resolve({ data: null as null, error: null as null }) : () => catena) });
  const nulla = () => Promise.resolve({ data: null as null, error: null as null });
  return { supabase: { from: () => catena, rpc: nulla, functions: { invoke: apiInvoke }, storage: { from: () => catena } } };
});
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewMargins: stato.margini, canViewCosts: stato.margini }) }));
vi.mock("@/hooks/useSupportoModelliPreventivo", () => ({ useSupportoModelloPreventivo: () => ({ supported: true, isLoading: false }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "c1" }));
vi.mock("@/hooks/useDiscountRules", () => ({ useDiscountRules: () => ({ data: NESSUNO, isLoading: false }) }));
vi.mock("@/hooks/useBundles", () => ({ useBundlesList: () => ({ bundles: NESSUNO }) }));
vi.mock("@/lib/fotovoltaico/queries", () => {
  const lista = { data: NESSUNO, isLoading: false };
  const niente = { data: undefined as unknown, isLoading: false };
  const mutazione = { mutateAsync: vi.fn(() => Promise.resolve({})), mutate: vi.fn(), isPending: false };
  return {
    useProgetto: () => (stato.progetto ? { data: stato.progetto, isLoading: false } : niente),
    useAggiornaProgetto: () => ({ ...mutazione, mutateAsync: aggiorna }),
    useProfiliAutoconsumo: () => lista,
    useArticoliFv: (categoria: string) => ({ data: ARTICOLI[categoria] ?? NESSUNO, isLoading: false }),
    useComponentiProgetto: () => (stato.componenti ? { data: stato.componenti, isLoading: false } : niente),
    useListinoPerFv: () => lista,
    useUpsertComponenti: () => mutazione,
    useUpsertManodopera: () => mutazione,
    useUpsertServizi: () => mutazione,
    useTariffeFv: () => lista,
    useManodoperaProgetto: () => niente,
    useServiziProgetto: () => niente,
    useTabelleFinanziamentoFv: () => lista,
    useTopFinanziamentiFv: () => lista,
    useTemplatePdf: () => niente,
    useServiziCatalogo: () => lista,
    useDuplicaProgetto: () => mutazione,
  };
});
// Grafici, mappe e simulatori hanno i loro test: qui basta che non pesino.
vi.mock("@/components/preventivatore/SelezionaCliente", () => ({ SelezionaCliente: () => <p>scelta del contatto</p>, SelezionaClienteDialog: (): null => null }));
vi.mock("@/components/fotovoltaico/CassaCumulataChart", () => ({ CassaCumulataChart: (): null => null }));
vi.mock("@/components/fotovoltaico/FvConfrontoVarianti", () => ({ FvConfrontoVarianti: (): null => null }));
vi.mock("@/components/fotovoltaico/FvLayoutTetto", () => ({ FvLayoutTetto: (): null => null }));
vi.mock("@/components/fotovoltaico/FvSimulatoreInterattivo", () => ({ FvSimulatoreInterattivo: (): null => null }));
vi.mock("@/components/fotovoltaico/FvDimensionamentoStringhe", () => ({ FvDimensionamentoStringhe: (): null => null }));

import FotovoltaicoWizard from "@/pages/azienda/fotovoltaico/FotovoltaicoWizard";

/** La bozza di chi è arrivato alla Fase 5: 12 pannelli da 450 W (5,4 kWp) e un inverter dal listino. */
function seminaBozza(step: number, extra: Record<string, unknown> = {}, completate: number[] = [1, 2, 3, 4].filter((n) => n < step)) {
  localStorage.setItem(`fv_wizard_draft_v1_${stato.id ?? "new"}::u1:c1:generale`, JSON.stringify({
    step,
    completedSteps: completate,
    savedAt: Date.now(),
    data: {
      ...INITIAL,
      cliente_nome: "Mario", cliente_cognome: "Rossi", cliente_telefono: "347 123 4567",
      indirizzo: "Via Roma 4", cap: "36100", comune: "Vicenza", provincia: "VI",
      consumo_annuo_kwh: 4500, ore_sole_annue: 1350, numero_pannelli_max: 20, potenza_max_kwp: 9,
      numero_pannelli_scelti: 12, potenza_kwp: 5.4, pannello_id: "pan1", inverter_id: "inv1",
      ...extra,
    },
  }));
}

const pagina = () => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <FotovoltaicoWizard />
  </QueryClientProvider>
);
const monta = () => render(pagina());
const tab = (nome: string) => within(screen.getByRole("navigation", { name: "Fasi del preventivo fotovoltaico" })).getByRole("button", { name: nome });
const barra = () => tab("Configurazione").closest(".sticky") as HTMLElement;
const anteprima = () => screen.getByRole("complementary", { name: "Anteprima del preventivo", hidden: true });
const arrivaAllaFase5 = async () => { await screen.findByText("Prezzo di vendita e IVA"); };

beforeEach(() => { stato.margini = true; stato.id = undefined; stato.progetto = undefined; stato.componenti = undefined; apiInvoke.mockReset().mockResolvedValue({ data: null, error: null }); aggiorna.mockClear(); localStorage.clear(); localStorage.setItem("preventivatore_anteprima_nascosta", "0"); });
afterEach(() => cleanup());

describe("Fotovoltaico nel guscio comune", () => {
  it("senza preferenze l'anteprima è visibile e ricorda la chiusura scelta dall'utente", async () => {
    localStorage.removeItem("preventivatore_anteprima_nascosta");
    seminaBozza(5);
    monta();
    await arrivaAllaFase5();
    expect(anteprima()).toBeInTheDocument();
    fireEvent.click(within(anteprima()).getByRole("button", { name: "Nascondi l'anteprima" }));
    expect(screen.queryByRole("complementary", { name: "Anteprima del preventivo", hidden: true })).toBeNull();
    expect(localStorage.getItem("preventivatore_anteprima_nascosta")).toBe("1");
  });
  it("nella Fase 1 il tipo Azienda mostra anagrafica senza anticipare la scelta di pagamento",async()=>{
    seminaBozza(1,{cliente_tipo:"azienda",archetipo:"pmi"});monta();await screen.findByRole("heading",{name:/Dati del cliente/});
    expect(screen.getByRole("radio",{name:"Azienda"})).toHaveAttribute("aria-checked","true");
    expect(screen.queryByRole("heading",{name:"Come vuole procedere l’azienda?"})).not.toBeInTheDocument();
  });
  it("otto fasi in alto coi nomi corti (per esteso per lo screen reader) e il totale IVA inclusa sempre in vista", async () => {
    seminaBozza(5);
    monta();
    await arrivaAllaFase5();
    const fasi = Array.from(barra().querySelectorAll<HTMLElement>("[data-fase]"));
    expect(fasi.map((f) => f.getAttribute("aria-label"))).toEqual([
      "Cliente", "Immobile", "Consumi", "Configurazione", "Anteprima finanziaria", "Vista impresa", "Genera preventivo",
    ]);
    // Nome corto visibile; nome completo per lettori di schermo, senza una seconda riga ripetuta.
    expect(tab("Configurazione").textContent).toContain("Impianto");
    expect(tab("Configurazione").textContent).not.toContain("Configurazione");
    expect(tab("Anteprima finanziaria").textContent).toContain("Finanza");
    expect(tab("Genera preventivo").textContent).toContain("Genera");
    expect(within(barra()).queryByText(/Fase 5 di 8/)).toBeNull();
    expect(tab("Configurazione").getAttribute("aria-current")).toBe("step");
    // 12 × 180 + 1.500 = 3.660 + IVA 10% = 4.026
    expect(within(barra()).getByText("€ 4.026,00")).toBeTruthy();
    expect(within(barra()).getByText("Totale IVA incl.")).toBeTruthy();
  });

  it("a destra il preventivo: cliente, impianto, righe dal listino, totali e i numeri dell'impianto", async () => {
    seminaBozza(5);
    monta();
    await arrivaAllaFase5();
    const a = within(anteprima());
    expect(a.getByText("Bianchi Solare")).toBeTruthy();
    expect(a.getByText("Mario Rossi")).toBeTruthy();
    expect(a.getByText("Via Roma 4, 36100 Vicenza, VI")).toBeTruthy();
    expect(a.getByText("Impianto fotovoltaico da 5,4 kWp")).toBeTruthy();
    // le righe sono quelle che la Fase 5 salva
    expect(a.getByText("Pannello 450 W bifacciale")).toBeTruthy();
    expect(a.getByText("Inverter ibrido 6 kW")).toBeTruthy();
    // i numeri dell'impianto: potenza, moduli, produzione (5,4 × 1.350 × 0,7565) e copertura dei consumi
    expect(a.getByText("5,4 kWp")).toBeTruthy();
    expect(a.getByText("5.515 kWh/anno")).toBeTruthy();
    expect(a.getByText("123%")).toBeTruthy();
    // totali: 3.660 + IVA 10% (366) = 4.026
    expect(a.getByText("Totale voci")).toBeTruthy();
    expect(a.getByText("IVA 10%")).toBeTruthy();
    expect(a.getByText("€ 4.026,00")).toBeTruthy();
  });

  it("mentre compili la Fase 5 anteprima e totale in barra si ricalcolano a ogni voce, sconto e prezzo a corpo", async () => {
    seminaBozza(5);
    monta();
    await arrivaAllaFase5();

    fireEvent.click(screen.getByRole("button",{name:"1. Prodotti"}));
    // manodopera: 10 h × 50 €/h = 500 → 4.160 + IVA = 4.576
    fireEvent.click(screen.getAllByRole("button", { name: "+ Voce libera" })[0]);
    fireEvent.change(await screen.findByPlaceholderText("Descrizione"), { target: { value: "Posa impianto" } });
    fireEvent.change(screen.getByTitle("Ore"), { target: { value: "10" } });
    fireEvent.change(screen.getByTitle("€/h vendita"), { target: { value: "50" } });
    await waitFor(() => expect(within(barra()).getByText("€ 4.576,00")).toBeTruthy());
    expect(within(anteprima()).getByText("Posa impianto")).toBeTruthy();
    expect(within(anteprima()).getByText("Installazione e manodopera")).toBeTruthy();

    // servizio: pratica a 250 € → 4.410 + IVA = 4.851
    fireEvent.click(screen.getAllByRole("button", { name: "+ Voce libera" })[1]);
    fireEvent.change(await screen.findByPlaceholderText("Descrizione servizio"), { target: { value: "Pratica GSE" } });
    fireEvent.change(screen.getByTitle("Prezzo vendita"), { target: { value: "250" } });
    await waitFor(() => expect(within(barra()).getByText("€ 4.851,00")).toBeTruthy());
    expect(within(anteprima()).getByText("Pratica GSE")).toBeTruthy();

    fireEvent.click(screen.getByRole("button",{name:"3. Prezzo e IVA"}));
    // sconto di 300 €: imponibile 4.110 + IVA = 4.521
    fireEvent.click(screen.getByRole("button", { name: "€" }));
    fireEvent.change(screen.getByPlaceholderText("es. 500"), { target: { value: "300" } });
    await waitFor(() => expect(within(barra()).getByText("€ 4.521,00")).toBeTruthy());
    expect(within(anteprima()).getByText("− € 300,00")).toBeTruthy();
    expect(within(anteprima()).getByText("Imponibile")).toBeTruthy();

    // prezzo a corpo di 5.000 €: prende il posto della somma delle voci, i 300 € di sconto si tolgono da lì → 4.700 + IVA = 5.170
    const corpo = screen.getByLabelText("Prezzo a corpo (imponibile, IVA esclusa)");
    fireEvent.change(corpo, { target: { value: "5000" } });
    fireEvent.blur(corpo);
    await waitFor(() => expect(within(barra()).getByText("€ 5.170,00")).toBeTruthy());
    expect(within(anteprima()).getByText("Prezzo concordato")).toBeTruthy();
    expect(within(anteprima()).getByText("− € 300,00")).toBeTruthy();
    expect(within(anteprima()).getByText(/Prezzo scritto a mano/)).toBeTruthy();
  });

  it("«Impresa» compare solo a chi può vedere i margini, e col costo di ogni riga il margine è vero", async () => {
    seminaBozza(5);
    stato.margini = false;
    const { unmount } = monta();
    await arrivaAllaFase5();
    expect(within(anteprima()).queryByRole("button", { name: "Impresa" })).toBeNull();
    unmount();

    stato.margini = true;
    monta();
    await arrivaAllaFase5();
    expect(within(anteprima()).queryByText("Costo")).toBeNull();
    fireEvent.click(within(anteprima()).getByRole("button", { name: "Impresa" }));
    await waitFor(() => expect(within(anteprima()).getByText("Costo")).toBeTruthy());
    expect(within(anteprima()).getByText(/Vista impresa/)).toBeTruthy();
    // costo 12 × 120 + 1.000 = 2.440 su 3.660 di imponibile → margine 1.220
    expect(within(anteprima()).getByText("€ 1.220,00")).toBeTruthy();
  });

  it("prima della Fase 5 non c'è un impianto inventato: si vedono i dati del tetto e il totale non c'è", async () => {
    seminaBozza(2, { pannello_id: null, inverter_id: null });
    monta();
    await waitFor(() => expect(tab("Immobile")).toHaveAttribute("aria-current", "step"));
    const a = within(anteprima());
    expect(a.getByText("Impianto fotovoltaico")).toBeTruthy();
    expect(a.getByText("4.500 kWh")).toBeTruthy();
    expect(a.getByText("fino a 20 moduli (9 kWp)")).toBeTruthy();
    expect(a.queryByText("Potenza")).toBeNull();
    expect(within(barra()).queryByText("Totale IVA incl.")).toBeNull();
  });

  it("tornando indietro dalla Fase 5 l'impianto scelto resta in anteprima, col suo totale", async () => {
    seminaBozza(5);
    monta();
    await arrivaAllaFase5();
    fireEvent.click(tab("Immobile"));
    await waitFor(() => expect(tab("Immobile")).toHaveAttribute("aria-current", "step"));
    expect(within(anteprima()).getByText("Impianto fotovoltaico da 5,4 kWp")).toBeTruthy();
    expect(within(barra()).getByText("€ 4.026,00")).toBeTruthy();
  });

  it("un preventivo nuovo, ancora vuoto, mostra la carta bianca e non un totale", async () => {
    monta();
    await waitFor(() => expect(tab("Cliente")).toHaveAttribute("aria-current", "step"));
    expect(within(anteprima()).getByText("Nome del cliente")).toBeTruthy();
    expect(within(barra()).queryByText("Totale IVA incl.")).toBeNull();
  });

  it("nascondere l'anteprima la toglie e la ricorda per tutti i preventivatori; dalla barra torna", async () => {
    seminaBozza(5);
    monta();
    await arrivaAllaFase5();
    fireEvent.click(within(anteprima()).getByRole("button", { name: "Nascondi l'anteprima" }));
    expect(screen.queryByRole("complementary", { name: "Anteprima del preventivo", hidden: true })).toBeNull();
    expect(localStorage.getItem("preventivatore_anteprima_nascosta")).toBe("1");
    fireEvent.click(within(barra()).getByRole("button", { name: /Mostra anteprima/ }));
    expect(anteprima()).toBeTruthy();
    expect(localStorage.getItem("preventivatore_anteprima_nascosta")).toBe("0");
  });

  it("da telefono il totale nel piede apre l'anteprima dal basso", async () => {
    seminaBozza(5);
    monta();
    await arrivaAllaFase5();
    fireEvent.click(screen.getByRole("button", { name: /Totale € 4\.026,00: apri l'anteprima/ }));
    const tendina = await screen.findByRole("dialog");
    expect(within(tendina).getByText("Pannello 450 W bifacciale")).toBeTruthy();
    expect(within(tendina).getByText("€ 4.026,00")).toBeTruthy();
  });

  it("senza la colonna (tablet e telefono) l'anteprima si apre anche dall'occhio nella barra", async () => {
    seminaBozza(5);
    monta();
    await arrivaAllaFase5();
    fireEvent.click(within(barra()).getByRole("button", { name: "Apri l'anteprima" }));
    const tendina = await screen.findByRole("dialog");
    expect(within(tendina).getByText("Inverter ibrido 6 kW")).toBeTruthy();
  });

  it("cambiando fase si riparte dall'alto della pagina (scorre <main>, non la finestra)", async () => {
    seminaBozza(5);
    const main = document.createElement("main");
    main.id = "main-content";
    main.scrollTo = vi.fn();
    document.body.appendChild(main);
    try {
      monta();
      await arrivaAllaFase5();
      (main.scrollTo as ReturnType<typeof vi.fn>).mockClear();
      fireEvent.click(tab("Immobile"));
      await waitFor(() => expect(tab("Immobile")).toHaveAttribute("aria-current", "step"));
      expect(main.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
    } finally {
      main.remove();
    }
  });
});


describe("Preventivo fotovoltaico senza mappa", () => {
  it("dalla località calcola da solo la stima e avanza senza mappe né limiti inventati", async () => {
    apiInvoke.mockResolvedValue({ data: { ore_sole_annue_equivalenti: 1450 }, error: null });
    seminaBozza(4, { latitudine: 42.56, longitudine: 12.64, ore_sole_annue: null, numero_pannelli_max: null, potenza_max_kwp: null });
    monta();
    expect(screen.getByRole("button", { name: /Preventivo senza mappa/ })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(screen.getByRole("button", { name: /^Avanti/ })).not.toBeDisabled());
    expect(apiInvoke).toHaveBeenCalledWith("fv-pvgis-fetch", expect.anything());
    expect(screen.getByText(/Impostazioni avanzate/).closest("details")).not.toHaveAttribute("open");
    fireEvent.click(screen.getByRole("button", { name: /^Avanti/ }));
    await arrivaAllaFase5();
    expect(screen.queryByTestId("fv-piano-tetto")).toBeNull();
    expect(apiInvoke).not.toHaveBeenCalledWith("maps-proxy", expect.anything());
    expect(screen.getByText(/Capienza del tetto da verificare/)).toBeTruthy();
  });

  it("calcola con PVGIS e salva geometria assente e scelta senza mappa sul progetto", async () => {
    stato.id = "progetto-locale";
    apiInvoke.mockResolvedValueOnce({ data: { ore_sole_annue_equivalenti: 1500 }, error: null });
    seminaBozza(4, { latitudine: 42.56, longitudine: 12.64, ore_sole_annue: null, numero_pannelli_max: null, potenza_max_kwp: null });
    monta();
    await waitFor(() => expect(screen.getByLabelText("Ore equivalenti annue")).toHaveValue(1500));
    expect(apiInvoke).toHaveBeenCalledWith("fv-pvgis-fetch", { body: { lat: 42.56, lng: 12.64, kwp: 5.4 } });
    expect(aggiorna).toHaveBeenCalledWith(expect.objectContaining({ patch: expect.objectContaining({
      fonte_dati_tetto: "pvgis", superficie_tetto_disponibile_mq: null, numero_pannelli_max: null, potenza_max_kwp: null,
      layout_overlay: { modalita: "senza_mappa" },
    }) }));
    fireEvent.click(screen.getByRole("button", { name: "3. Prezzo e IVA" }));
    fireEvent.click(screen.getByRole("button", { name: /^Avanti/ }));
    await arrivaAllaFase5();
    await waitFor(()=>expect(aggiorna).toHaveBeenCalledWith(expect.objectContaining({ patch: expect.objectContaining({numero_pannelli_scelti:12,ore_sole_annue:1500, layout_overlay: { modalita: "senza_mappa" } }) })));
    expect(apiInvoke).not.toHaveBeenCalledWith("fv-solar-api-fetch", expect.anything());
    expect(apiInvoke).not.toHaveBeenCalledWith("maps-proxy", expect.anything());
  });

  it("inserisce 200 moduli senza limite fittizio di 60 e calcola i kWp dal modello scelto", async () => {
    seminaBozza(5, { numero_pannelli_max: null, potenza_max_kwp: null });
    monta(); await arrivaAllaFase5();
    fireEvent.change(screen.getByLabelText("Numero pannelli"), { target: { value: "200" } });
    expect(screen.getByLabelText("Numero pannelli")).toHaveValue(200);
    fireEvent.click(screen.getByRole("button", { name: "Aumenta · Numero pannelli" }));
    fireEvent.click(screen.getByRole("button", { name: "Diminuisci · Numero pannelli" }));
    expect(screen.getByLabelText("Numero pannelli")).toHaveValue(200);
    expect(document.querySelector('input[type="range"]')).toBeNull();
    expect(within(anteprima()).getByText("90 kWp")).toBeTruthy();
  });
});


it("dopo la creazione da Immobile rilegge la lista FV senza attendere la scadenza della cache", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 300_000 } } });
  const queryKey = ["unified-prev-fv", "c1"];
  const altraAzienda = ["unified-prev-fv", "c2"];
  client.setQueryData(queryKey, []);
  client.setQueryData(altraAzienda, []);
  apiInvoke.mockResolvedValue({ data: { progetto_id: "bozza-locale" }, error: null });
  seminaBozza(2, {});
  render(<QueryClientProvider client={client}><FotovoltaicoWizard /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: /^Avanti/ }));
  await waitFor(() => expect(apiInvoke).toHaveBeenCalledWith("fv-onboarding-cliente", expect.anything()));
  await waitFor(() => expect(client.getQueryState(queryKey)?.isInvalidated).toBe(true));
  expect(client.getQueryState(altraAzienda)?.isInvalidated).toBe(false);
  const lista = await client.fetchQuery({ queryKey, queryFn: async () => [{ id: "bozza-locale" }] });
  expect(lista).toEqual([{ id: "bozza-locale" }]);
});

it("il nuovo progetto comunica al salvataggio iniziale la scelta senza mappa", async () => {
  apiInvoke.mockResolvedValue({ data: { progetto_id: "bozza-locale" }, error: null });
  seminaBozza(2, { latitudine: 42.56, longitudine: 12.64 });
  monta();
  fireEvent.click(screen.getByRole("button", { name: /^Avanti/ }));
  await waitFor(() => expect(apiInvoke).toHaveBeenCalledWith("fv-onboarding-cliente", {
    body: expect.objectContaining({ senza_mappa: true, company_id: "c1" }),
  }));
});


it("se la stima automatica fallisce consente il retry dalla località senza chiedere un numero tecnico", async () => {
  apiInvoke.mockResolvedValueOnce({ data: null, error: new Error("Servizio non disponibile") });
  seminaBozza(4, { latitudine: 42.56, longitudine: 12.64, ore_sole_annue: null, numero_pannelli_max: null });
  monta();
  await waitFor(() => expect(apiInvoke).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByRole("button", { name: "Ricalcola dalla località" })).not.toBeDisabled());
  expect(screen.getByRole("button", { name: /^Avanti/ })).toBeDisabled();
  apiInvoke.mockResolvedValueOnce({ data: { ore_sole_annue_equivalenti: 1500 }, error: null });
  fireEvent.click(screen.getByRole("button", { name: "Ricalcola dalla località" }));
  await waitFor(() => expect(screen.getByRole("button", { name: /^Avanti/ })).not.toBeDisabled());
  expect(apiInvoke).toHaveBeenCalledTimes(2);
});

it("il disegno aggiorna quantità, potenza e prezzi solo dopo conferma; Annulla conserva la configurazione", async () => {
  const {creaDisegnoTetto,disponiModuliAutomaticamente}=await import("../../../supabase/functions/_shared/fvDisegnoCommerciale");
  // La prova riguarda la conferma del disegno. Carica prima il modulo 3D per
  // misurare separatamente l'attesa dei controlli dall'importazione del bundle.
  await import("@/components/fotovoltaico/tetto/FvEditorTettoInterno");
  seminaBozza(5,{layout_overlay:disponiModuliAutomaticamente(creaDisegnoTetto("due_falde"),12),con_accumulo:false});
  monta();await arrivaAllaFase5();
  fireEvent.click(screen.getByRole("button",{name:"2. Posa sul tetto"}));
  fireEvent.click(screen.getByRole("button",{name:"Modifica disposizione pannelli"}));
  const dialogo = await screen.findByRole("dialog", { name: "Piano di posa dei pannelli" });
  fireEvent.keyDown(await within(dialogo).findByRole("button",{name:"Modulo 1"},{timeout:5000}),{key:"Delete"});
  expect(screen.getByLabelText("Riepilogo disposizione")).toHaveTextContent("11 pannelli");
  expect(screen.getByLabelText("Numero pannelli")).toHaveValue(12);
  fireEvent.click(screen.getByRole("button",{name:"Annulla"}));
  expect(screen.getByLabelText("Numero pannelli")).toHaveValue(12);
  fireEvent.click(screen.getByRole("button",{name:"Modifica disposizione pannelli"}));
  fireEvent.keyDown(await screen.findByRole("button",{name:"Modulo 1"},{timeout:5000}),{key:"Delete"});
  fireEvent.click(screen.getByRole("button",{name:"Usa disposizione nel preventivo"}));
  expect(screen.getByLabelText("Numero pannelli")).toHaveValue(11);
  expect(anteprima()).toHaveTextContent("4,95");
  expect(anteprima()).toHaveTextContent("1.980");
  fireEvent.click(screen.getByRole("button",{name:"Escludi il disegno dal PDF"}));
  fireEvent.change(screen.getByLabelText("Numero pannelli"),{target:{value:"8"}});
  fireEvent.click(screen.getByRole("button",{name:"Disegna il tetto"}));
  expect(screen.getByLabelText("Numero pannelli")).toHaveValue(8);
  expect(screen.getByLabelText("Riepilogo disposizione")).toHaveTextContent("11 pannelli");
  fireEvent.click(screen.getByRole("button",{name:"Annulla"}));
  expect(screen.getByLabelText("Numero pannelli")).toHaveValue(8);
});


it("aprire e chiudere il disegno facoltativo mantiene il preventivo senza mappa", async () => {
  seminaBozza(5,{numero_pannelli_max:null,potenza_max_kwp:null});monta();await arrivaAllaFase5();
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"2. Posa sul tetto"}));
  fireEvent.click(screen.getByRole("button",{name:"Disegna il tetto"}));
  expect(screen.getByRole("dialog",{name:"Piano di posa dei pannelli"})).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Annulla"}));
  expect(screen.getByLabelText("Numero pannelli")).not.toBeDisabled();
  expect(screen.getByLabelText("Numero pannelli")).toHaveValue(12);
  expect(screen.getByText(/Preventivo senza mappa: capienza/)).toBeTruthy();
  expect(apiInvoke).not.toHaveBeenCalledWith("maps-proxy",expect.anything());
});


it("prepara il tetto 2D/3D anche senza pannello senza inventare potenza o prezzo",async()=>{
 seminaBozza(5,{pannello_id:null,potenza_kwp:0});monta();await arrivaAllaFase5();
 fireEvent.click(screen.getByRole("button",{name:"2. Posa sul tetto"}));
 expect(screen.getByRole("button",{name:"Disegna il tetto"})).not.toBeDisabled();
 fireEvent.click(screen.getByRole("button",{name:"Disegna il tetto"}));fireEvent.click(await screen.findByRole("button",{name:"Crea il disegno del tetto"}));
 expect(screen.getByRole("button",{name:"Vista 3D"})).toBeTruthy();expect(screen.queryByRole("button",{name:"Usa disposizione nel preventivo"})).toBeNull();
 expect(screen.getByLabelText("Riepilogo disposizione")).toHaveTextContent("Da definire");
 expect(screen.getByRole("button",{name:"Conserva e scegli il pannello"})).not.toBeDisabled();
 fireEvent.click(screen.getByRole("button",{name:"Conserva e scegli il pannello"}));expect(screen.queryByRole("dialog")).toBeNull();
 expect(screen.getByLabelText("Numero pannelli")).toHaveValue(12);
});

it("riprende in configurazione la stessa falda e i pannelli orientati salvati nella fase Tetto",async()=>{
 stato.id="progetto-mappa";
 const {pianoDaMappaFv}=await import("@/components/fotovoltaico/tetto/mappaGeometria");
 const {disponiModuliAutomaticamente}=await import("../../../supabase/functions/_shared/fvDisegnoCommerciale");
 const posizione={lat:45,lng:9};
 const piano=disponiModuliAutomaticamente(pianoDaMappaFv({versione:1,origine:posizione,ricerca:{indirizzo:"Via Roma 4",posizione},distanzaOstacoli:.3,falde:[{id:"tetto-cliente",nome:"Falda del cliente",punti:[{x:0,y:0},{x:18,y:0},{x:18,y:12},{x:0,y:12}],inclinazione:30,azimut:180,inclinazioneStimata:true}]},{corto:1.134,lungo:1.762,stimato:true}),4,false,undefined,27);
 seminaBozza(4,{latitudine:45,longitudine:9,layout_overlay:piano,numero_pannelli_scelti:4,potenza_kwp:1.8});monta();
 await arrivaAllaFase5();expect(screen.queryByRole("button",{name:"Stima solare"})).toBeNull();
 expect(screen.queryByRole("button",{name:"Disponi pannelli sul tetto"})).toBeNull();
 expect(screen.queryByRole("button",{name:"Disegna falda"})).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Modifica disposizione pannelli"}));
 fireEvent.click(await screen.findByRole("button",{name:"Pin e falde"}));
 expect(screen.queryByText("Torna alla pianta")).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Pianta e posa"}));
 expect(screen.getByRole("button",{name:"Modulo 1"})).toHaveAttribute("transform",expect.stringContaining("rotate(27 "));
 fireEvent.click(screen.getByRole("button",{name:"Pin e falde"}));
 fireEvent.click(screen.getByRole("button",{name:"Pannelli sulla mappa"}));
 const secondo=screen.getByRole("dialog",{name:"Piano di posa dei pannelli"});
 expect(await within(secondo).findByRole("button",{name:"Pannelli sulla mappa"})).toHaveAttribute("aria-pressed","true");
 expect(within(secondo).queryByRole("button",{name:"Capannone"})).toBeNull();
 fireEvent.click(within(secondo).getByRole("button",{name:"Pannelli sulla mappa"}));
 expect(within(secondo).getByRole("button",{name:"Modulo foto 1"})).toBeTruthy();
 fireEvent.click(within(secondo).getByRole("button",{name:"Pianta e posa"}));
 expect(within(secondo).getByRole("button",{name:"Modulo 1"})).toHaveAttribute("transform",expect.stringContaining("rotate(27 "));
 expect(within(secondo).getByText(/^FALDA DEL CLIENTE/)).toBeTruthy();
});

it("l'analisi solare non riscrive bollette modificate mentre la stima è in corso", async()=>{
  const {analisiConsumiIniziale}=await import("../../../supabase/functions/_shared/fvBollette");
  const analisi={...analisiConsumiIniziale(),correzioni:{consumoAnnuo:6000,costiEvitabiliAnnui:1440}};
  stato.id="progetto-locale";
  let rispondi:(r:{data:{ore_sole_annue_equivalenti:number};error:null})=>void=()=>{};
  apiInvoke.mockImplementation((nome:string)=>nome==="fv-pvgis-fetch"?new Promise(resolve=>{rispondi=resolve;}):Promise.resolve({data:null,error:null}));
  seminaBozza(4,{latitudine:42.56,longitudine:12.64,ore_sole_annue:null,analisi_consumi:analisi,consumo_annuo_kwh:6000,costo_kwh_attuale:.24});monta();
  await waitFor(()=>expect(apiInvoke).toHaveBeenCalledWith("fv-pvgis-fetch",expect.anything()));
  fireEvent.click(tab("Consumi"));
  fireEvent.change(screen.getByLabelText("Consumo annuo confermato (kWh)"),{target:{value:"7200"}});
  fireEvent.click(screen.getByRole("button",{name:"Conferma e usa questi dati"}));
  rispondi({data:{ore_sole_annue_equivalenti:1500},error:null});
  await waitFor(()=>expect(aggiorna).toHaveBeenCalledWith(expect.objectContaining({patch:expect.objectContaining({ore_sole_annue:1500})})));
  const patch=aggiorna.mock.calls.map(c=>(c[0] as unknown as {patch:Record<string,unknown>}).patch).find(p=>p?.ore_sole_annue===1500)!;
  expect(patch).not.toHaveProperty("analisi_consumi");expect(patch).not.toHaveProperty("riferimento_tetto");
  expect(screen.getByLabelText("Consumo annuo confermato (kWh)")).toHaveValue(7200);
});

it("passa dai consumi direttamente a Impianto e torna ai consumi", async()=>{
  stato.id="flusso-impianto";
  seminaBozza(3);
  monta();
  fireEvent.click(await screen.findByRole("button",{name:/^Avanti/}));
  await arrivaAllaFase5();
  expect(tab("Configurazione")).toHaveAttribute("aria-current","step");
  expect(screen.queryByRole("button",{name:"Stima solare"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:/^Indietro/}));
  expect(tab("Consumi")).toHaveAttribute("aria-current","step");
});

it("senza indirizzo la bozza nasce lo stesso, con la posizione vuota", async () => {
  apiInvoke.mockResolvedValue({ data: { progetto_id: "bozza-locale" }, error: null });
  seminaBozza(2, { indirizzo: "", latitudine: null, longitudine: null });
  monta();
  const avanti = screen.getByRole("button", { name: /^Avanti/ });
  expect(avanti).not.toBeDisabled();
  fireEvent.click(avanti);
  await waitFor(() => expect(apiInvoke).toHaveBeenCalledWith("fv-onboarding-cliente", {
    body: expect.objectContaining({ indirizzo: "", latitudine: null, longitudine: null }),
  }));
});

it("la resa senza indirizzo: dice cosa serve e bastano le ore scritte a mano", async () => {
  seminaBozza(4, { indirizzo: "", latitudine: null, longitudine: null, ore_sole_annue: null, numero_pannelli_max: null });
  monta();
  expect(screen.getByRole("button", { name: /^Avanti/ })).toBeDisabled();
  expect(screen.getByText(/Per la resa serve l'indirizzo/)).toBeInTheDocument();
  expect(screen.getByText(/Impostazioni avanzate/).closest("details")).toHaveAttribute("open");
  fireEvent.change(screen.getByLabelText("Ore equivalenti annue"), { target: { value: "1450" } });
  await waitFor(() => expect(screen.getByRole("button", { name: /^Avanti/ })).not.toBeDisabled());
  expect(apiInvoke).not.toHaveBeenCalledWith("fv-pvgis-fetch", expect.anything());
});

describe("Il sole del disegno", () => {
  const casaNord = async (extra: Record<string, unknown> = {}) => {
    const { creaDisegnoTetto, disponiModuliAutomaticamente } = await import("../../../supabase/functions/_shared/fvDisegnoCommerciale");
    const { orientaFalda } = await import("../../../supabase/functions/_shared/fvSoleTetto");
    return { ...disponiModuliAutomaticamente(orientaFalda(creaDisegnoTetto("singola", 14, 9), "falda-1", 0), 12), ...extra };
  };
  const risposta = (ore: number, altro: Record<string, unknown> = {}) => ({ data: { fonte: "pvgis", ore_sole_annue_equivalenti: ore, produzione_mensile_kwh: Array(12).fill(100), ...altro }, error: null as null });
  const bozza = () => JSON.parse(localStorage.getItem(`fv_wizard_draft_v1_${stato.id ?? "new"}::u1:c1:generale`)!).data;

  it("con il disegno escluso dal PDF la stima chiede comunque la direzione vera, e il disegno resta escluso", async () => {
    stato.id = "progetto-nord";
    apiInvoke.mockResolvedValue(risposta(1000));
    seminaBozza(5, { latitudine: 42, longitudine: 12, ore_sole_annue: null, fonte_dati_tetto: "pvgis", layout_overlay: { modalita: "senza_mappa", piano_precedente: await casaNord() } });
    monta();
    await waitFor(() => expect(apiInvoke).toHaveBeenCalledWith("fv-pvgis-fetch", expect.objectContaining({ body: expect.objectContaining({ azimuth_solar: 0 }) })));
    await waitFor(() => expect(aggiorna).toHaveBeenCalledWith(expect.objectContaining({ patch: expect.objectContaining({
      ore_sole_annue: 1000, layout_overlay: expect.objectContaining({ modalita: "senza_mappa", piano_precedente: expect.objectContaining({ soleFalde: expect.any(Array) }) }),
    }) })));
  });
  it("le ore scritte mentre la stima è in viaggio non vengono cancellate dalla risposta in ritardo", async () => {
    stato.id = "progetto-ritardo";
    let rispondi: (r: unknown) => void = () => {};
    apiInvoke.mockImplementation((nome: string) => nome === "fv-pvgis-fetch" ? new Promise((r) => { rispondi = r; }) : Promise.resolve({ data: null, error: null }));
    seminaBozza(5, { latitudine: 42, longitudine: 12, ore_sole_annue: null, fonte_dati_tetto: "pvgis", layout_overlay: await casaNord() });
    monta();
    await waitFor(() => expect(apiInvoke).toHaveBeenCalledWith("fv-pvgis-fetch", expect.anything()));
    fireEvent.click(screen.getByRole("button", { name: "2. Posa sul tetto" }));
    fireEvent.click(screen.getByRole("button", { name: /^Manuale/ }));
    fireEvent.change(await screen.findByPlaceholderText(/1450|1500|1400/), { target: { value: "1350" } });
    rispondi(risposta(1536));
    await new Promise((r) => setTimeout(r, 50));
    expect(aggiorna).not.toHaveBeenCalledWith(expect.objectContaining({ patch: expect.objectContaining({ ore_sole_annue: 1536 }) }));
    await waitFor(() => expect(bozza()).toMatchObject({ ore_sole_annue: 1350, fonte_dati_tetto: "manuale" }), { timeout: 4000 });
  });
  it("«Usa il valore del disegno» riprende il calcolo; con i dati NASA avvisa che la stima è provvisoria", async () => {
    const piano = await casaNord({ ombre: "manuale", vicini: [{ id: "v", tipo: "edificio", azimut: 0, distanza: 4, altezza: 20, larghezza: 25 }] });
    apiInvoke.mockResolvedValue(risposta(1000));
    seminaBozza(5, { latitudine: 42, longitudine: 12, fonte_dati_tetto: "pvgis", qualita_dati_tetto: "nasa", perdita_ombreggiamento_pct: .02, layout_overlay: piano });
    monta(); await arrivaAllaFase5();
    fireEvent.click(screen.getByRole("button", { name: "2. Posa sul tetto" }));
    expect(screen.getByText("Stima solare provvisoria")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Usa il valore del disegno", hidden: true }));
    expect(await screen.findByText("calcolata dal disegno")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Usa il valore del disegno", hidden: true })).toBeNull();
  });
  it("sul capannone, dove l'ombra si scrive a mano, non offre un valore che la azzererebbe", async () => {
    const { CAPANNONE_BASE, POSA_BASE, configuraCapannone, fonteCapannone } = await import("@/components/fotovoltaico/tetto/capannone");
    const piano = configuraCapannone(fonteCapannone(CAPANNONE_BASE), { corto: 1.134, lungo: 1.762, stimato: false }, POSA_BASE, 20, 1.2);
    seminaBozza(5, { latitudine: 42, longitudine: 12, fonte_dati_tetto: "manuale", perdita_ombreggiamento_pct: .1, layout_overlay: { ...piano, ombre: "manuale", vicini: [{ id: "v", tipo: "edificio", azimut: 180, distanza: 6, altezza: 20, larghezza: 25 }] } });
    monta(); await arrivaAllaFase5();
    fireEvent.click(screen.getByRole("button", { name: "2. Posa sul tetto" }));
    expect((await screen.findByLabelText("Ombra da alberi o edifici vicini (opzionale)", { selector: "input" }) as HTMLInputElement).value).toBe("10");
    expect(screen.queryByRole("button", { name: "Usa il valore del disegno", hidden: true })).toBeNull();
  });
});

it("i materiali salvati tornano anche se le righe arrivano prima del preventivo", async () => {
  stato.id = "progetto-materiali";
  stato.componenti = [{ id: "c1", categoria: "altro", unita_misura: "pz", descrizione: "Staffe speciali", quantita: 4, prezzo_unitario_vendita: 35, prezzo_unitario_netto: 20 }];
  seminaBozza(5);
  const vista = monta();
  await new Promise((r) => setTimeout(r, 60));
  stato.progetto = { id: "progetto-materiali", stato: "bozza", layout_overlay: null };
  vista.rerender(pagina());
  await waitFor(() => expect(JSON.parse(localStorage.getItem("fv_wizard_draft_v1_progetto-materiali::u1:c1:generale")!).data.prodotti_extra)
    .toEqual([expect.objectContaining({ descrizione: "Staffe speciali", quantita: 4, prezzo_vendita: 35 })]), { timeout: 4000 });
});
