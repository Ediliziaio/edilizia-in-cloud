import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calcolaPianoEconomico, type PagamentoRiga, type RigaReale, type VocePiano } from "@/lib/orders/generali/pianoConti";
import type { VersionePiano } from "@/lib/orders/generali/pianoLettura";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";

/**
 * I colori delle voci nella scheda del piano: fondo della riga, etichetta con la parola,
 * barra con legenda/filtro/totali, proposta «definitiva», e la stessa cosa da telefono.
 * La regola è provata in generaleColoriVoce.test.ts; qui si guarda cosa arriva a schermo.
 */
const m = vi.hoisted(() => ({
  mobile: false,
  numeri: null as unknown,
  salva: vi.fn(),
  mutazione: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => m.mobile }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" } }) }));
vi.mock("@/components/orders/generali/piano/StoricoBusinessPlan", () => ({ StoricoBusinessPlan: (): null => null }));
vi.mock("@/components/orders/generali/piano/CassaScadenze", () => ({ CassaScadenze: (): null => null }));
vi.mock("@/hooks/useUnitaDalPiano", () => ({ useUnitaDalPiano: (): null => null }));
vi.mock("@/hooks/useCommesseGenerali", async (originale) => ({
  ...(await originale<object>()),
  useChiusuraGenerale: () => m.mutazione(),
}));
// La vista «Con IVA» resta spenta qui: la provano generaleIvaScheda.test.tsx e generalePianoIva.test.ts.
vi.mock("@/hooks/useIvaPiano", () => ({
  chiaveIvaPiano: (id: string | undefined) => ["generale-piano-iva", id],
  useConIvaRicordato: (): [boolean, (v: boolean) => void] => [false, () => undefined],
  usePianoInVista: (piano: unknown) => ({ piano, conIva: null as unknown, caricamento: false, errore: false, riprova: (): void => undefined }),
}));
vi.mock("@/hooks/useGeneralePiano", () => ({
  useGeneralePianoNumeri: () => m.numeri,
  useNuovaVersionePiano: () => m.mutazione(),
  useApprovaPiano: () => m.mutazione(),
  useEliminaBozzaPiano: () => m.mutazione(),
  useModificaVoce: () => ({ mutate: m.salva, mutateAsync: vi.fn(), isPending: false }),
  useAggiungiVoci: () => m.mutazione(),
  useImportaBusinessPlanPiano: () => m.mutazione(),
  useEliminaVoce: () => m.mutazione(),
  useFotografaOra: () => m.mutazione(),
  useFotografieGenerale: () => ({ data: [] as unknown[], isLoading: false, isError: false, refetch: vi.fn() }),
  messaggioPiano: (_e: unknown, cosa: string) => `errore ${cosa}`,
}));

import { PianoEconomico } from "@/components/orders/generali/piano/PianoEconomico";
import { totaliGenerale } from "@/lib/orders/commesseGenerali";

const riepilogo = (): RiepilogoGenerale => ({
  generale: { id: "G", codice: "C-020", nome: "Residenza Via Roma", cliente: null, clienteId: null, modello: "sviluppo", creataIl: null, valore: 2_400_000 },
  figlie: [],
  permessi: { importi: true, costi: true, margini: true },
});
const voce = (p: Partial<VocePiano> & Pick<VocePiano, "id">): VocePiano => ({
  tipo: "costo", categoria: "costruzione", descrizione: "Voce", importo: 0, mese: "2026-11", durataMesi: 1,
  figliaId: null, categorieCosto: [], aFinire: null, nota: null, ordine: 0, origineId: null, ...p,
});
const voci = [
  voce({ id: "v", tipo: "ricavo", categoria: "vendite", descrizione: "Vendita delle unità", importo: 2_400_000, mese: "2028-05", ordine: 1 }),
  voce({ id: "t", categoria: "terreno", descrizione: "Terreno e notaio", importo: 350_000, ordine: 2, stato: "definitiva" }),
  voce({ id: "c", categoria: "costruzione", descrizione: "Strutture", importo: 1_200_000, ordine: 3, stato: "provvisoria" }),
  voce({ id: "p", categoria: "progettazione", descrizione: "Progetto architettonico", importo: 50_000, ordine: 4 }),
  voce({ id: "o", categoria: "oneri", descrizione: "Oneri comunali", importo: 100_000, ordine: 5, stato: "definitiva" }),
];
const riga = (id: string, voceId: string, importo: number): RigaReale =>
  ({ id, fonte: "spesa", rifId: id, orderId: "G", data: "2026-10-12", tipo: "costo", chiave: "generali", categoria: null, descrizione: `Fattura ${id}`, importo, voceId });
// Il terreno costa 2.000 € più del previsto: definitiva sulla carta, arancione a schermo.
const righe = [riga("r1", "t", 352_000), riga("r2", "p", 50_000), riga("r3", "o", 60_000)];
const pagamenti: PagamentoRiga[] = [
  { rigaId: "r1", fonte: "spesa", tipo: "costo", data: "2026-10-20", importo: 352_000 },
  { rigaId: "r2", fonte: "spesa", tipo: "costo", data: "2026-10-22", importo: 50_000 },
];

const prepara = () => {
  const v: VersionePiano = { id: "ver-1", numero: 1, stato: "approvata", nota: null, approvataIl: "2026-10-15T09:00:00Z", creataIl: null };
  const piano = calcolaPianoEconomico({ oggi: "2026-10-30", generaleId: "G", voci, approvate: voci, righe, pagamenti, incassi: [], figlie: [] });
  m.numeri = {
    versioni: [v], inVista: v, approvata: v, bozza: null, voci,
    reale: { oggi: "2026-10-30", permessi: { costi: true, importi: true }, righe, incassi: [] as unknown[], categorie: [] as unknown[] },
    unita: null as unknown, piano, vuoto: false, isLoading: false, isError: false, refetch: vi.fn(), riepilogo: riepilogo(),
  };
};
const disegna = (puoModificare = true) => {
  const r = riepilogo();
  return render(<MemoryRouter><PianoEconomico riepilogo={r} totali={totaliGenerale(r)} puoModificare={puoModificare} /></MemoryRouter>);
};
const chip = (nome: RegExp) => within(screen.getByRole("group", { name: "Stato delle voci: legenda e filtro" })).getByRole("button", { name: nome });
const rigaDi = (testo: string) => {
  const tabella = screen.getByRole("table");
  const campo = within(tabella).queryByDisplayValue(testo) ?? within(tabella).getByText(testo);
  return campo.closest("tr")!;
};

beforeEach(() => { m.mobile = false; m.salva.mockReset(); prepara(); });
afterEach(cleanup);

describe("i colori delle voci in tabella", () => {
  it("la barra dice quanto pesa ogni colore: sforamento, provvisorio, definitivo", () => {
    disegna();
    expect(chip(/In maggior spesa/)).toHaveTextContent(/\+2\.000/);
    expect(chip(/Ancora provvisorio/)).toHaveTextContent(/1\.200\.000/);
    expect(chip(/Definitivo/)).toHaveTextContent(/100\.000/);
  });

  it("il filtro per colore mostra solo quelle voci, col fondo e la parola; «Mostra tutte» lo toglie", () => {
    disegna();
    fireEvent.click(chip(/In maggior spesa/));
    const terreno = rigaDi("Terreno e notaio");
    expect(terreno).toHaveAttribute("data-colore", "maggior_spesa");
    expect(within(terreno).getByText("Maggior spesa")).toBeVisible();
    const tabella = screen.getByRole("table");
    expect(within(tabella).queryByDisplayValue("Strutture")).toBeNull();
    expect(within(tabella).queryByText("Vendita delle unità")).toBeNull();
    expect(within(tabella).getByText("Totale costi filtrati")).toBeVisible();
    expect(within(tabella).queryByText("Margine")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mostra tutte" }));
    expect(within(tabella).getByText("Margine")).toBeVisible();
  });

  it("giallo la provvisoria, verde la definitiva che non sfora", () => {
    disegna();
    fireEvent.click(chip(/Ancora provvisorio/));
    expect(rigaDi("Strutture")).toHaveAttribute("data-colore", "provvisoria");
    fireEvent.click(chip(/Ancora provvisorio/));
    fireEvent.click(chip(/Definitivo/));
    const oneri = rigaDi("Oneri comunali");
    expect(oneri).toHaveAttribute("data-colore", "definitiva");
    expect(within(oneri).getByText("Definitiva")).toBeVisible();
  });

  it("un costo tutto fatturato e pagato propone «Segna definitiva», e un clic lo salva", () => {
    disegna();
    fireEvent.click(screen.getByRole("button", { name: /Progettazione e direzione lavori/ }));
    const progetto = rigaDi("Progetto architettonico");
    expect(progetto).not.toHaveAttribute("data-colore");
    fireEvent.click(within(progetto).getByRole("button", { name: "Segna definitiva Progetto architettonico" }));
    expect(m.salva).toHaveBeenCalledWith({ id: "p", modifica: { stato: "definitiva" } }, expect.anything());
    // Gli oneri sono pagati solo in parte (niente pagamento registrato): nessuna proposta.
    fireEvent.click(screen.getByRole("button", { name: /Oneri, permessi e imposte/ }));
    expect(within(rigaDi("Oneri comunali")).queryByRole("button", { name: /Segna definitiva/ })).toBeNull();
  });

  it("un gruppo chiuso mostra quante voci colorate contiene", () => {
    disegna();
    // Lo stesso nome compare anche nel riepilogo delle differenze: il gruppo è quello che si apre.
    const gruppo = screen.getAllByRole("button", { name: /Terreno e acquisto/ }).find((b) => b.hasAttribute("aria-expanded"))!;
    expect(gruppo).toHaveAttribute("aria-expanded", "false");
    expect(within(gruppo).getByText("Maggior spesa")).toBeInTheDocument();
  });

  it("chi non può modificare vede i colori ma non la proposta né la scelta dello stato", () => {
    disegna(false);
    fireEvent.click(screen.getByRole("button", { name: /Progettazione e direzione lavori/ }));
    expect(screen.queryByRole("button", { name: /Segna definitiva/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Stato di/ })).toBeNull();
    fireEvent.click(chip(/In maggior spesa/));
    expect(rigaDi("Terreno e notaio")).toHaveAttribute("data-colore", "maggior_spesa");
  });
});

describe("i colori delle voci da telefono", () => {
  beforeEach(() => { m.mobile = true; });

  it("barra compatta con gli stessi totali; il filtro apre le voci col loro colore", () => {
    disegna();
    expect(chip(/In maggior spesa/)).toHaveTextContent(/\+2\.000/);
    fireEvent.click(chip(/Ancora provvisorio/));
    const voce = screen.getByText("Strutture").closest("li")!;
    expect(voce).toHaveAttribute("data-colore", "provvisoria");
    expect(voce.querySelector(".generale-colore-pill")).toHaveTextContent("Provvisoria");
    expect(screen.queryByText("Terreno e notaio")).toBeNull();
  });

  it("lo stato si cambia dalla tendina della voce", () => {
    disegna();
    fireEvent.click(chip(/Ancora provvisorio/));
    // La tendina uniforme tiene sotto un <select> vero: è lui la fonte dell'evento.
    fireEvent.change(screen.getByText("Strutture").closest("li")!.querySelector("select")!, { target: { value: "definitiva" } });
    expect(m.salva).toHaveBeenCalledWith({ id: "c", modifica: { stato: "definitiva" } }, expect.anything());
  });
});
