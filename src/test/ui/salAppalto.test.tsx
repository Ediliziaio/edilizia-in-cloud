import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {afterEach, beforeAll, beforeEach, expect, it, vi} from "vitest";
import {SalAppalto} from "@/components/orders/SalAppalto";

const m = vi.hoisted(() => ({
  mancanti: 0, caricamento: false, sal: [] as unknown[], componi: vi.fn(), stato: vi.fn(),
  stampa: vi.fn(), naviga: vi.fn(), billing: true, external: false, documenti: [] as unknown[],
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-1" }, user: { id: "utente-1" } }) }));
vi.mock("@/contexts/BillingModeContext", () => ({useBillingMode: () => ({isExternal: m.external})}));
vi.mock("@/hooks/use-toast", () => ({useToast: () => ({toast: vi.fn()})}));
vi.mock("@/integrations/supabase/client", () => ({supabase: {}}));
vi.mock("@/hooks/usePermissions", () => ({usePermissions: () => ({canViewOrders:true,canViewCustomers:true,canEditOrders:true,canViewOrderAmounts:true,canViewBilling: m.billing})}));
vi.mock("@/hooks/useRendicontoAppaltoPDF", () => ({
  useRendicontoAppaltoPDF: () => ({stampa: m.stampa, isGenerating: false}),
}));
vi.mock("@/components/orders/AccettazioneRendiconto", () => ({
  useRichiesteFirmaRendiconti: () => new Map(),
  StatoAccettazione: (): null => null,
  SegnaAccettatoDialog: () => <div>popup accettato</div>,
  MandaFirmaDialog: () => <div>popup firma</div>,
}));
vi.mock("@/components/orders/AggiungiGiornate", () => ({ AggiungiGiornateDialog: () => <div>popup giornate</div> }));
vi.mock("@/components/orders/RiportaInBozza", () => ({
  useRiapertureRendiconti: () => new Map(),
  NotaRiapertura: (): null => null,
  RiportaInBozzaDialog: () => <div>popup riporta in bozza</div>,
}));
vi.mock("react-router-dom", () => ({
  useNavigate: () => m.naviga,
  Link: ({to, children}: {to: string; children: unknown}) => <a href={to}>{children as never}</a>,
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({invalidateQueries: vi.fn()}),
  useMutation: ({mutationFn}: {mutationFn: unknown}) => ({isPending: false, mutate: (v: unknown) => { void mutationFn; m.componi(v); }}),
  // Due query distinte: i rendiconti e i documenti collegabili. Un mock unico
  // faceva disegnare i rendiconti come se fossero fatture.
  useQuery: ({queryKey}: {queryKey: unknown[]}) => ({
    data: queryKey[1] === "anteprima" ? {versione:"test",commesse:1,senzaPrezzo:m.mancanti,confermate:1,bozze:2,importo:85,categorie:[] as {categoria:string;importo:number}[]} : queryKey[0] === "appalto-sal" ? m.sal : m.documenti,
    isLoading: m.caricamento, isFetching: m.caricamento, isSuccess: !m.caricamento,
  }),
}));

const doc = (o: Record<string, unknown> = {}) => ({
  id: "s1", numero: 3, stato: "bozza", periodo_dal: "2026-09-01", periodo_al: "2026-09-30",
  totale: 1000, ritenuta: 5, netto: 995, righe_contate: 7, order_id: "o", note: null as string | null,
  contratto_id: "c1", documento_fiscale_id: null as string | null,
  documenti_fiscali: null as { id: string; numero: string; stato: string } | null, ...o,
});

beforeAll(() => {
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as {ResizeObserver: unknown}).ResizeObserver = class {
      observe() {} unobserve() {} disconnect() {}
    };
  }
});
beforeEach(() => {
  m.mancanti = 0; m.caricamento = false;
  m.sal = [doc()]; m.componi = vi.fn(); m.stampa = vi.fn(); m.naviga = vi.fn();
  m.billing = true; m.external = false; m.documenti = [];
});
afterEach(cleanup);

const draw = (p: Partial<Parameters<typeof SalAppalto>[0]> = {}) => render(
  <SalAppalto committenteId="k" orderId="o" modoFatturazione="per_commessa" puoModificare vedeImporti {...p} />
);

it("una bozza si può mandare e annullare; un approvato no", () => {
  draw();
  expect(screen.getByRole("button", {name: /Mandato al committente/})).toBeVisible();
  expect(screen.getByRole("button", {name: "Annulla"})).toBeVisible();

  cleanup();
  m.sal = [doc({stato: "approvato"})];
  draw();
  expect(screen.queryByRole("button", {name: /Mandato al committente/})).not.toBeInTheDocument();
  expect(screen.queryByRole("button", {name: "Annulla"})).not.toBeInTheDocument();
  expect(screen.getByRole("button", {name: /Prepara la fattura/})).toBeVisible();
});

it("solo un rendiconto mandato e non ancora accettato si riporta in bozza", () => {
  m.sal = [doc({stato: "inviato"})];
  draw();
  fireEvent.click(screen.getByRole("button", {name: "Riporta in bozza"}));
  expect(screen.getByText("popup riporta in bozza")).toBeVisible();
  for (const stato of ["bozza", "approvato", "fatturato"]) {
    cleanup();
    m.sal = [doc({stato})];
    draw();
    expect(screen.queryByRole("button", {name: "Riporta in bozza"})).not.toBeInTheDocument();
  }
});

it("le giornate si aggiungono solo in bozza; l'accettazione si annulla solo se segnata a mano", () => {
  draw();
  expect(screen.getByRole("button", {name: "Aggiungi giornate"})).toBeVisible();
  for (const [sal, visibile] of [
    [doc({stato: "approvato", accettato_come: "voce"}), true],
    [doc({stato: "approvato", accettato_come: "firma_elettronica"}), false],
    [doc({stato: "approvato", accettato_come: "voce", documento_fiscale_id: "f"}), false],
    [doc({stato: "fatturato", accettato_come: "voce"}), false],
  ] as const) {
    cleanup();
    m.sal = [sal];
    draw();
    expect(screen.queryAllByRole("button", {name: "Annulla accettazione"})).toHaveLength(visibile ? 1 : 0);
    expect(screen.queryByRole("button", {name: "Aggiungi giornate"})).not.toBeInTheDocument();
  }
});

it("un rendiconto fatturato non si fattura di nuovo, ma si stampa sempre", () => {
  m.sal = [doc({stato: "fatturato"})];
  draw();
  expect(screen.queryByRole("button", {name: /Prepara la fattura/})).not.toBeInTheDocument();
  expect(screen.queryByRole("button", {name: /L'ha fatturato lui/})).not.toBeInTheDocument();
  expect(screen.getByText("Fatturato")).toBeVisible();
  expect(screen.getByRole("button", {name: /Stampa/})).toBeVisible();
  // Il documento si può ancora agganciare: è la prova che manca, non la fattura.
  expect(screen.getByRole("button", {name: /Collega una fattura già fatta/})).toBeVisible();
});

it("mostra il netto e, se c'è, la ritenuta trattenuta", () => {
  draw();
  expect(screen.getByText("€ 995,00")).toBeVisible();
  expect(screen.getByText(/di ritenuta/)).toBeVisible();
});

it("il documento cumulativo si riconosce da quello di una commessa sola", () => {
  m.sal = [doc({order_id: null})];
  draw();
  expect(screen.getByText(/Cumulativo · c1/)).toBeVisible();
});

it("senza il permesso sugli importi il blocco non compare affatto", () => {
  const {container} = draw({vedeImporti: false});
  expect(container).toBeEmptyDOMElement();
});

it("chi non può modificare non vede né Componi né le azioni, ma stampa sì", () => {
  draw({puoModificare: false});
  expect(screen.queryByRole("button", {name: "Prepara rendiconto"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button", {name: /Mandato al committente/})).not.toBeInTheDocument();
  expect(screen.getByRole("button", {name: /Stampa/})).toBeVisible();
});

it("componendo propone il mese appena chiuso, non quello in corso", () => {
  draw();
  fireEvent.click(screen.getByRole("button", {name: "Prepara rendiconto"}));
  const oggi = new Date();
  const anno = oggi.getMonth() === 0 ? oggi.getFullYear() - 1 : oggi.getFullYear();
  const mese = String(oggi.getMonth() === 0 ? 12 : oggi.getMonth()).padStart(2, "0");
  expect(screen.getByLabelText("Dal")).toHaveValue(`${anno}-${mese}-01`);
});

it("dice che entrano solo le righe confermate: le bozze restano fuori", () => {
  m.sal = [];
  draw();
  expect(screen.getByText(/le righe in bozza restano fuori/i)).toBeVisible();
});

/* ─── La stampa e la fattura (28/10/2026) ─────────────────────────────── */

it("la stampa c'è su ogni rendiconto, anche su una bozza", () => {
  draw();
  fireEvent.click(screen.getByRole("button", {name: /Stampa/}));
  expect(m.stampa).toHaveBeenCalledWith("s1");
});

it("una bozza non si fattura: le sue righe non sono ancora congelate", () => {
  draw();
  expect(screen.queryByRole("button", {name: /Prepara la fattura/})).not.toBeInTheDocument();
  expect(screen.queryByRole("button", {name: /Collega una fattura/})).not.toBeInTheDocument();
});

it("chi non ha la fatturazione può comunque collegare una fattura già fatta", () => {
  m.billing = false;
  m.sal = [doc({stato: "approvato"})];
  draw();
  expect(screen.queryByRole("button", {name: /Prepara la fattura/})).not.toBeInTheDocument();
  expect(screen.getByRole("button", {name: /Collega una fattura già fatta/})).toBeVisible();
});

it("quando una fattura è agganciata si dice QUALE, con il link", () => {
  m.sal = [doc({
    stato: "fatturato", documento_fiscale_id: "d9",
    documenti_fiscali: {id: "d9", numero: "FT/2026/41", stato: "emessa"},
  })];
  draw();
  const link = screen.getByRole("link", {name: /FT\/2026\/41/});
  expect(link).toHaveAttribute("href", "/azienda/documenti/d9/dettaglio");
  expect(screen.queryByRole("button", {name: /Prepara la fattura/})).not.toBeInTheDocument();
});

it("una fattura ancora in bozza lo dice: il rendiconto non è fatturato finché non la emetti", () => {
  m.sal = [doc({
    stato: "approvato", documento_fiscale_id: "d9",
    documenti_fiscali: {id: "d9", numero: "Bozza 7", stato: "bozza"},
  })];
  draw();
  expect(screen.getByText(/passa a «fatturato» quando la emetti/)).toBeVisible();
});

it("l'autofattura del committente ha la sua strada, separata dalla fattura tua", () => {
  m.sal = [doc({stato: "approvato"})];
  draw();
  expect(screen.getByRole("button", {name: /L'ha fatturato lui/})).toBeVisible();

  cleanup();
  m.sal = [doc({stato: "inviato"})];
  draw();
  // Mandato ma non ancora approvato: la fattura si può preparare, ma non si
  // dichiara fatturato un documento che il committente non ha accettato.
  expect(screen.getByRole("button", {name: /Prepara la fattura/})).toBeVisible();
  expect(screen.queryByRole("button", {name: /L'ha fatturato lui/})).not.toBeInTheDocument();
});

it("un rendiconto mandato si segna accettato o si manda da firmare, e non cambia stato con un clic", () => {
  m.sal = [doc({stato: "inviato"})];
  render(<SalAppalto committenteId="c" modoFatturazione="per_commessa" puoModificare vedeImporti />);
  fireEvent.click(screen.getByRole("button", {name: /Segna accettato/}));
  expect(screen.getByText("popup accettato")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name: /Manda da firmare/}));
  expect(screen.getByText("popup firma")).toBeInTheDocument();
  expect(m.componi).not.toHaveBeenCalled();
});


it("con fatturazione esterna spiega il requisito e non apre un editor irraggiungibile", () => {
  m.sal = [doc({stato: "approvato"})]; m.external = true; draw();
  expect(screen.getByRole("button", {name: "Prepara la fattura"})).toBeDisabled();
  expect(screen.getByRole("link", {name: "fatturazione nativa"})).toHaveAttribute("href", "/azienda/impostazioni/fatturazione");
});

it("distingue bozze e confermate e impedisce periodi invertiti",()=>{
  draw();
  fireEvent.click(screen.getByRole("button",{name:"Prepara rendiconto"}));
  expect(screen.getByText(/Anteprima · Confermate 1/)).toBeVisible();
  expect(screen.getByText("In bozza · 2")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Dal"),{target:{value:"2100-12-31"}});
  expect(screen.getByRole("button",{name:"Crea e salva bozza"})).toBeDisabled();
});

it("attende gli estremi prima di proporre il periodo", () => {
  m.caricamento = true;
  draw();
  expect(screen.getByRole("button", {name:"Prepara rendiconto"})).toBeDisabled();
});

it("blocca le confermate senza prezzo e indica il rimedio", () => {
  m.mancanti = 2;
  draw();
  fireEvent.click(screen.getByRole("button", {name:"Prepara rendiconto"}));
  expect(screen.getByText(/2 senza prezzo/)).toBeVisible();
  expect(screen.getByRole("button", {name:"Crea e salva bozza"})).toBeDisabled();
});

it("collega la stessa fattura a un secondo cantiere del committente", () => {
  m.sal = [doc({id: "s2", order_id: "o2", stato: "approvato"})];
  m.documenti = [{id: "d9", numero: "FT-90", tipo: "fattura_riepilogativa", stato: "emessa", data_emissione: "2026-09-30", totale_documento: 2440, imponibile_totale: 2000, appalto_sal: [{id:"s1", numero:1, netto:1005}]}];
  draw({orderId: "o2"});
  fireEvent.click(screen.getByRole("button", {name: /Collega una fattura già fatta/}));
  expect(screen.getByText(/più rendiconti dello stesso committente/)).toBeVisible();
  expect(screen.getByText(/Rendiconti già collegati: 1/)).toBeVisible();
  expect(screen.queryByText(/Imponibile superiore/)).toBeNull();
  fireEvent.click(screen.getByRole("button", {name: /FT-90/}));
  expect(m.componi).toHaveBeenCalledWith({salId: "s2", documentoId: "d9"});
});

it("se l’imponibile è diverso permette di annullare prima del collegamento", () => {
  m.sal = [doc({stato: "approvato"})];
  m.documenti = [{id:"d1", numero:"FT-1", tipo:"fattura", stato:"emessa", data_emissione:"2026-09-30",
    totale_documento:1220, imponibile_totale:1000, appalto_sal:[]}];
  const conferma = vi.spyOn(window, "confirm").mockReturnValue(false);
  try {
    draw();
    fireEvent.click(screen.getByRole("button", {name: /Collega una fattura già fatta/}));
    fireEvent.click(screen.getByRole("button", {name: /FT-1/}));
    expect(conferma).toHaveBeenCalledWith(expect.stringMatching(/superiore.*5,00/));
    expect(m.componi).not.toHaveBeenCalled();
  } finally { conferma.mockRestore(); }
});
