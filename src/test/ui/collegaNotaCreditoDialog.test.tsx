/**
 * Il dialogo non collega mai da solo: mostra la proposta di `nota_credito_proposta` CON IL SUO
 * PERCORSO (il riferimento del file, o la frase del documento), dice quando non c'è o non è univoca,
 * e la chiamata al database parte solo dalla conferma.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IMPORTI_BATTUTI, riscrivi } from "../helpers/battiTasti";

const rpc = vi.fn();
let candidate: unknown[] = [];
let esito: unknown;
let storni: unknown[] = [];

function catena(risposta: () => unknown) {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq"]) c[m] = () => c;
  c.maybeSingle = () => Promise.resolve({ data: risposta(), error: null });
  c.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: risposta(), error: null }).then(ok);
  return c;
}
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (nome: string, args: unknown) => {
      rpc(nome, args);
      if (nome === "nota_credito_candidate") return Promise.resolve({ data: candidate, error: null });
      if (nome === "nota_credito_proposta") return Promise.resolve({ data: esito, error: null });
      if (nome === "nota_credito_collega") return Promise.resolve({ data: { stornato: 61, fatture_chiuse: [], credito_residuo: 0, non_assegnato: 0, riba_avvisate: [] }, error: null });
      return Promise.resolve({ data: { fatture_restano_contabilizzate: [] }, error: null });
    },
    from: (t: string) => catena(() => (t === "note_credito_storni" ? storni : { ritenuta_importo: null })),
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/lib/orders/financialRefresh", () => ({ refreshFinancialQueries: vi.fn() }));

import { CollegaNotaCreditoDialog } from "@/components/fatturazione/CollegaNotaCreditoDialog";

const f = (id: string, numero: string, totale = 122) => ({ id, numero_fattura: numero, data_fattura: "2026-10-01", totale_documento: totale, stato: "contabilizzata", storico_esterno: false, company_cost_id: "c1", aperto: totale, stornato: 0 });
const nota = { id: "n1", company_id: "az", numero_fattura: "NC", data_fattura: "2026-10-19", cedente_ragione_sociale: "Fornitore", totale_documento: -61, imponibile_totale: -50, iva_totale: -11 };

/** Com'è fatta la risposta di `nota_credito_proposta`. */
interface PropostaFinta { fattura_id: string; numero: string; importo: number; percorso: string; motivo: string | null }
interface IrrisoltoFinto { numero: string; motivo: string; percorso: string }
interface EsitoFinto {
  certezza: "certa" | "proposta" | "nessuna";
  proposte: PropostaFinta[];
  irrisolti: IrrisoltoFinto[];
  importo_nota: number;
  collegata: boolean;
  non_assegnato: number;
}
const propone = (certezza: "certa" | "proposta", p: (Omit<PropostaFinta, "motivo"> & { motivo?: string | null })[]): EsitoFinto =>
  ({ certezza, proposte: p.map((x): PropostaFinta => ({ ...x, motivo: x.motivo ?? null })), irrisolti: [], importo_nota: 61, collegata: false, non_assegnato: 0 });
const chiede = (irrisolti: IrrisoltoFinto[]): EsitoFinto =>
  ({ certezza: "nessuna", proposte: [], irrisolti, importo_nota: 61, collegata: false, non_assegnato: 61 });

/** Nessuna proposta: la nota non dice niente, o è di Fatture in Cloud. */
const vuoto = (): EsitoFinto =>
  ({ certezza: "nessuna", proposte: [], irrisolti: [], importo_nota: 61, collegata: false, non_assegnato: 61 });

const apri = (della = nota) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <CollegaNotaCreditoDialog nota={della} onChiudi={() => undefined} />
  </QueryClientProvider>,
);
const conferma = (nome = "Collega e riduci il debito") => screen.findByRole("button", { name: nome });
const spunta = (numero: string) => screen.findByRole("checkbox", { name: `Storna la fattura ${numero}` });

beforeEach(() => {
  rpc.mockClear();
  candidate = [];
  storni = [];
  esito = vuoto();
});

describe("collegare una nota di credito", () => {
  it("storno totale provato: già scelto, col percorso in vista, ma non parte niente finché non si conferma", async () => {
    candidate = [f("a", "12", 61), f("b", "13")];
    esito = propone("certa", [{ fattura_id: "a", numero: "12", importo: 61, percorso: "dalla frase: STORNO TOTALE FATT. NR. 12 DEL 01/10/26" }]);
    apri();
    await waitFor(async () => expect((await spunta("12")).getAttribute("data-state")).toBe("checked"));
    expect((await spunta("13")).getAttribute("data-state")).toBe("unchecked");
    // Il perché si vede: è quello che permette a una persona di correggere.
    expect(await screen.findByText(/STORNO TOTALE FATT\. NR\. 12 DEL 01\/10\/26/)).toBeTruthy();
    expect(await screen.findByText(/storna 12 per intero/)).toBeTruthy();
    expect(rpc).not.toHaveBeenCalledWith("nota_credito_collega", expect.anything());

    fireEvent.click(await conferma());
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("nota_credito_collega", { p_nota: "n1", p_quote: [{ fattura_id: "a", importo: 61 }] }));
  });

  it("storno parziale: si propone, ma il testo dice che decide una persona", async () => {
    candidate = [f("a", "12")];
    esito = propone("proposta", [{ fattura_id: "a", numero: "12", importo: 61, percorso: "dalla frase: Storno parziale fattura 12 del 01/10/2026" }]);
    apri();
    expect(await screen.findByText(/Credo che storni 12/)).toBeTruthy();
    expect(await screen.findByText(/Storno parziale fattura 12/)).toBeTruthy();
  });

  it("«Scegli un’altra» toglie la proposta e lascia scegliere, senza salvare niente", async () => {
    candidate = [f("a", "12", 61), f("b", "13")];
    esito = propone("certa", [{ fattura_id: "a", numero: "12", importo: 61, percorso: "dal riferimento nel file della nota" }]);
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "Scegli un’altra" }));
    await waitFor(async () => expect((await spunta("12")).getAttribute("data-state")).toBe("unchecked"));
    expect(rpc).not.toHaveBeenCalledWith("nota_credito_collega", expect.anything());
    // Senza niente di scelto non si può salvare: la nota resta da collegare.
    expect((await conferma("Riduci il debito")).hasAttribute("disabled")).toBe(true);
  });

  it("«Lascia stare» chiude senza toccare niente", async () => {
    candidate = [f("a", "12", 61)];
    esito = propone("certa", [{ fattura_id: "a", numero: "12", importo: 61, percorso: "dal riferimento nel file della nota" }]);
    const chiuso = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CollegaNotaCreditoDialog nota={nota} onChiudi={chiuso} />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Lascia stare" }));
    expect(chiuso).toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalledWith("nota_credito_collega", expect.anything());
  });

  it("più fatture con quel numero: nessuna spuntata, conferma ferma", async () => {
    candidate = [f("a", "12"), { ...f("b", "12"), data_fattura: "2025-01-01" }];
    esito = chiede([{ numero: "12", motivo: "piu_fatture", percorso: "dalla frase: Storno totale fattura 12" }]);
    apri();
    expect(await screen.findByText(/Più fatture di questo fornitore/)).toBeTruthy();
    for (const c of await screen.findAllByRole("checkbox")) expect(c.getAttribute("data-state")).toBe("unchecked");
    expect((await conferma("Riduci il debito")).hasAttribute("disabled")).toBe(true);
  });

  it("riferimento che non si trova: lo dice e si sceglie a mano", async () => {
    candidate = [f("a", "12")];
    esito = chiede([{ numero: "999", motivo: "non_trovata", percorso: "dalla frase: Storno totale fattura 999" }]);
    apri();
    expect(await screen.findByText(/cita la fattura «999»/)).toBeTruthy();
    fireEvent.click(await spunta("12"));
    fireEvent.click(await conferma("Riduci il debito"));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("nota_credito_collega", { p_nota: "n1", p_quote: [{ fattura_id: "a", importo: 61 }] }));
  });

  it("la fattura citata è già stornata del tutto: lo dice", async () => {
    candidate = [f("a", "12")];
    esito = chiede([{ numero: "12", motivo: "niente_da_stornare", percorso: "dalla frase: Storno totale fattura 12" }]);
    apri();
    expect(await screen.findByText(/è già stornata del tutto/)).toBeTruthy();
  });

  it("nota che non dice niente (o da Fatture in Cloud): si sceglie a mano", async () => {
    candidate = [f("a", "12")];
    apri();
    expect(await screen.findByText(/non dice quale fattura rettifica/)).toBeTruthy();
    expect((await spunta("12")).getAttribute("data-state")).toBe("unchecked");
  });

  it("già collegata: riparte da com'è e si può togliere", async () => {
    candidate = [f("a", "12")];
    storni = [{ fattura_id: "a", importo: 40 }];
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "Togli il collegamento" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("nota_credito_scollega", { p_nota: "n1" }));
  });
});

// Un tasto alla volta (23/12/2026): «1.250» stornava 1,25 €, e il debito verso il fornitore restava com'era.
describe("L'importo da stornare scritto a mano", () => {
  const grande = { ...nota, totale_documento: -3000, imponibile_totale: -2459.02, iva_totale: -540.98 };
  const importo = (numero: string) => screen.findByLabelText<HTMLInputElement>(`Importo da stornare sulla fattura ${numero}`);
  const apriESpunta = async () => {
    candidate = [f("a", "12", 2000), f("b", "13", 2000)];
    apri(grande);
    fireEvent.click(await spunta("12"));
    return importo("12");
  };

  it.each(IMPORTI_BATTUTI)("«%s» storna %s", async (scritto, letto) => {
    const campo = await apriESpunta();
    riscrivi(campo, scritto);
    expect(campo).toHaveValue(scritto);
    fireEvent.click(await conferma("Riduci il debito"));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("nota_credito_collega", { p_nota: "n1", p_quote: [{ fattura_id: "a", importo: letto }] }));
  });

  it("«12o» resta nel campo col motivo, non si collega e la fattura dopo ha un importo vero", async () => {
    const campo = await apriESpunta();
    riscrivi(campo, "12o");
    expect(campo).toHaveValue("12o");
    expect(campo).toHaveAttribute("aria-invalid", "true");
    expect(await conferma("Riduci il debito")).toBeDisabled();
    fireEvent.click(await spunta("13"));
    expect(await importo("13")).toHaveValue("2000");
  });
});
