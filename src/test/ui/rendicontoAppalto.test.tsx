import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {afterEach, beforeAll, beforeEach, expect, it, vi} from "vitest";
import {RendicontoAppalto} from "@/components/orders/RendicontoAppalto";

const m = vi.hoisted(() => ({
  righe: [] as unknown[],
  costi: true, margini: true,
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda-1" }, user: { id: "utente-1" } }) }));
vi.mock("@/hooks/use-toast", () => ({useToast: () => ({toast: vi.fn()})}));
vi.mock("@/integrations/supabase/client", () => ({supabase: {}}));
// Il blocco dei rendiconti è montato qui dentro: porta con sé router,
// permessi e stampa del PDF.
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({canViewBilling: true, canViewCosts: m.costi, canViewMargins: m.margini}),
}));
vi.mock("@/hooks/useRendicontoAppaltoPDF", () => ({
  useRendicontoAppaltoPDF: () => ({stampa: vi.fn(), isGenerating: false}),
}));
vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
  Link: ({to, children}: {to: string; children: unknown}) => <a href={to}>{children as never}</a>,
}));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({invalidateQueries: vi.fn()}),
  useMutation: () => ({isPending: false, mutate: vi.fn()}),
  useQuery: ({queryKey}: {queryKey: unknown[]}) => {
    const k = String(queryKey[0]);
    if (k === "appalto-rendiconto") return {data: m.righe, isLoading: false};
    if (k === "appalto-listino-commessa") return {
      data: [{id: "t1", tipo: "trasporto", codice: null, descrizione: "Viaggio", unita_misura: "viaggio", prezzo_unitario: 60, valido_dal: null, valido_al: null, attivo: true, maggiorazione_straordinario_pct: null, maggiorazione_festivo_pct: null}],
      isLoading: false,
    };
    if (k === "appalto-eccezioni") return {data: [{id: "o1", tariffa_id: "t1", prezzo_unitario: 80, nota: "qui 80"}], isLoading: false};
    return {data: [] as unknown[], isLoading: false};
  },
}));

const riga = (o: Record<string, unknown> = {}) => ({
  id: "r1", data: "2026-10-20", tariffa_id: "t1", descrizione: "Viaggio", unita_misura: "viaggio",
  prezzo_unitario: 80, quantita: 4, maggiorazione_pct: 0, importo: 320,
  costo_interno: null as number | null, margine: null as number | null,
  employee_id: null as string | null, fase_id: null as string | null,
  origine: "manuale", extra_contratto: false, stato: "confermata", note: null as string | null, ...o,
});

beforeAll(() => {
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as {ResizeObserver: unknown}).ResizeObserver = class {
      observe() {} unobserve() {} disconnect() {}
    };
  }
});
beforeEach(() => {m.righe = [riga()]; m.costi = true; m.margini = true;});
afterEach(cleanup);

const draw = (p: Partial<Parameters<typeof RendicontoAppalto>[0]> = {}) => render(
  <RendicontoAppalto orderId="o" contrattoId="c" valorizzazione="a_misura"
    tettoImporto={null} importoCommessa={1400} puoModificare vedeImporti {...p} />
);

it("senza il permesso sugli importi non mostra niente del rendiconto", () => {
  draw({vedeImporti: false});
  expect(screen.getByText(/Importi delle commesse/)).toBeVisible();
  expect(screen.queryByText("€ 320,00")).not.toBeInTheDocument();
});

it("mostra il confermato e tiene il margine vuoto quando il costo non si sa", () => {
  draw();
  // Il riquadro «Rendicontato», non una delle altre comparse dello stesso numero.
  expect(screen.getByText("Rendicontato").parentElement).toHaveTextContent("€ 320,00");
  // «Margine» c'è come etichetta, ma col trattino: nessun numero inventato.
  expect(screen.getByText("Margine", {selector: "p"}).parentElement).toHaveTextContent("—");
  expect(screen.getAllByText("nessun costo noto")[0]).toBeVisible();
});

it("il margine compare solo sulle righe che hanno un costo, e dice quante restano fuori", () => {
  m.righe = [riga({costo_interno: 200, margine: 120}), riga({id: "r2", importo: 100, descrizione: "Posa"})];
  draw();
  expect(screen.getByText(/1 riga non lo ha/)).toBeVisible();
});

it("avvisa quando il rendicontato supera il tetto concordato", () => {
  m.righe = [riga({importo: 1800})];
  draw({tettoImporto: 1500});
  expect(screen.getByText(/su un tetto concordato di/)).toBeVisible();
});

it("non avvisa se il rendicontato sta dentro il tetto", () => {
  m.righe = [riga({importo: 900})];
  draw({tettoImporto: 1500});
  expect(screen.queryByText(/su un tetto concordato di/)).not.toBeInTheDocument();
});

it("il tetto considera anche il lavoro già entrato in un rendiconto", () => {
  m.righe = [riga({importo: 1400, stato: "in_sal"}), riga({id: "r2", importo: 200})];
  draw({tettoImporto: 1500});
  expect(screen.getByText(/su un tetto concordato di/)).toHaveTextContent("1.600,00");
  expect(screen.getByText(/rendicontato finora/)).toHaveTextContent("1.600,00");
});

it("le righe fuori contratto si vedono come tali", () => {
  m.righe = [riga({extra_contratto: true, importo: 150, descrizione: "Smaltimento"})];
  draw();
  expect(screen.getByText("fuori contratto")).toBeVisible();
  expect(screen.getByText(/si discutono a fine lavori/)).toBeVisible();
});

it("una commessa senza contratto lo dice, invece di mostrare un listino vuoto", () => {
  m.righe = [];
  draw({contrattoId: null});
  expect(screen.getByText(/non ha un contratto agganciato/)).toBeVisible();
});

it("chi non può modificare non vede i pulsanti di scrittura", () => {
  draw({puoModificare: false});
  expect(screen.queryByRole("button", {name: "Riga"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button", {name: "Elimina la riga"})).not.toBeInTheDocument();
});

// Dal 27/11/2026 il rapportino non scrive più nel rendiconto: niente «rimasto fuori», una riga rimanda ai Rendiconti.
it("rimanda a Cantiere → Rendiconti invece del vecchio «rimasto fuori»", () => {
  draw();
  expect(screen.queryByText("Rimasto fuori dal rendiconto")).not.toBeInTheDocument();
  expect(screen.getByRole("link", {name: "Cantiere → Rendiconti"})).toHaveAttribute("href", "?tab=cantiere&vista_cantiere=diario&sezione=rendiconti");
});

it("le righe nate da un rapportino si distinguono da quelle scritte a mano", () => {
  m.righe = [riga({origine: "rapportino"})];
  draw();
  expect(screen.getByText(/rapportino/)).toBeVisible();
});

it("costi e margini hanno due permessi loro: senza «Margini» il margine è riservato", () => {
  m.righe = [riga({costo_interno: 200, margine: 120})];
  m.margini = false;
  draw();
  expect(screen.getByText("Margine", {selector: "p"}).parentElement).toHaveTextContent("riservato");
  expect(screen.getByText(/serve il permesso «Margini»/)).toBeVisible();
  // Il costo invece si vede: il permesso sui costi c'è.
  expect(screen.getByText("Costo", {selector: "p"}).parentElement).toHaveTextContent("€ 200,00");
});

it("senza «Costi» il costo è riservato", () => {
  m.righe = [riga({costo_interno: 200, margine: 120})];
  m.costi = false;
  draw();
  expect(screen.getByText("Costo", {selector: "p"}).parentElement).toHaveTextContent("riservato");
});


it("un costo non numerico resta visibile e blocca il salvataggio, mentre lo zero esplicito resta zero", () => {
  draw(); fireEvent.click(screen.getByRole("button", {name: "Riga"}));
  fireEvent.change(screen.getByLabelText("Quantità"),{target:{value:"2"}});
  fireEvent.change(screen.getByLabelText("Descrizione"),{target:{value:"Demo"}});
  fireEvent.change(screen.getByLabelText("Prezzo unitario"),{target:{value:"250"}});
  const costo=screen.getByLabelText("Costo tuo (facoltativo)");
  fireEvent.change(costo,{target:{value:"abc"}}); fireEvent.blur(costo);
  expect(costo).toHaveValue("abc");
  expect(screen.getByText(/Il costo deve essere un numero/)).toBeVisible();
  expect(screen.getByRole("button",{name:"Salva"})).toBeDisabled();
  fireEvent.change(costo,{target:{value:"0"}}); fireEvent.blur(costo);
  expect(costo).toHaveValue("0,00");
  expect(screen.queryByText(/Il costo deve essere un numero/)).not.toBeInTheDocument();
});

it("avvisa se una singola lavorazione è in perdita anche quando il totale è positivo", () => {
  m.righe = [riga({costo_interno: 350, margine: -30}), riga({id:"altra", costo_interno: 100, margine: 220})];
  draw();
  expect(screen.getByText("Margine negativo (1)")).toBeVisible();
});
it("senza permesso margini non rivela la perdita", () => {
  m.margini = false;
  m.righe = [riga({costo_interno: 350, margine: -30})];
  draw();
  expect(screen.queryByText(/Margine negativo/)).toBeNull();
});
