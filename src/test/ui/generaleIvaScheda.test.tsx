import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calcolaPianoEconomico, type PagamentoRiga, type RigaReale, type VocePiano } from "@/lib/orders/generali/pianoConti";
import type { IvaRiga } from "@/lib/orders/generali/pianoIva";
import type { VersionePiano } from "@/lib/orders/generali/pianoLettura";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";

/**
 * L'interruttore «Senza IVA / Con IVA» nella scheda del piano: spento di partenza, poi lordo in
 * tabella e nei totali, «di cui IVA» sotto il margine, aliquota dalla riga, celle che accettano il
 * lordo e salvano il netto, colori decisi sul netto; e la stessa cosa da telefono.
 * Il conto è provato in generalePianoIva.test.ts; qui si guarda cosa arriva a schermo.
 */
const m = vi.hoisted(() => ({
  mobile: false,
  numeri: null as unknown,
  iva: [] as IvaRiga[],
  salva: vi.fn(),
  mutazione: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => m.mobile }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" }, user: { id: "u1" } }) }));
vi.mock("@/components/orders/generali/piano/StoricoBusinessPlan", () => ({ StoricoBusinessPlan: (): null => null }));
vi.mock("@/components/orders/generali/piano/CassaScadenze", () => ({ CassaScadenze: (): null => null }));
vi.mock("@/hooks/useUnitaDalPiano", () => ({ useUnitaDalPiano: (): null => null }));
vi.mock("@/hooks/useCommesseGenerali", async (originale) => ({
  ...(await originale<object>()),
  useChiusuraGenerale: () => m.mutazione(),
}));
// L'IVA arriva da m.iva come la darebbe il database; l'interruttore è uno stato vero.
vi.mock("@/hooks/useIvaPiano", async () => {
  const React = await import("react");
  const { confrontoConIva } = await import("@/lib/orders/generali/pianoIva");
  return {
    chiaveIvaPiano: (id: string | undefined) => ["generale-piano-iva", id],
    useConIvaRicordato: () => React.useState(false),
    usePianoInVista: (piano: { confronto: Parameters<typeof confrontoConIva>[0] } | null, _g: string, acceso: boolean) => {
      const c = acceso && piano ? confrontoConIva(piano.confronto, m.iva) : null;
      return { piano: piano && c ? { ...piano, confronto: c } : piano, conIva: c, caricamento: false, errore: false, riprova: (): void => undefined };
    },
  };
});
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
  voce({ id: "v", tipo: "ricavo", categoria: "vendite", descrizione: "Vendita delle unità", importo: 2_400_000, mese: "2028-05", ordine: 1, aliquotaIva: 10 }),
  voce({ id: "t", categoria: "terreno", descrizione: "Terreno e notaio", importo: 350_000, ordine: 2, stato: "definitiva", aliquotaIva: 0 }),
  voce({ id: "c", categoria: "costruzione", descrizione: "Strutture", importo: 1_200_000, ordine: 3, stato: "provvisoria", aliquotaIva: 10 }),
  voce({ id: "p", categoria: "progettazione", descrizione: "Progetto architettonico", importo: 50_000, ordine: 4 }),
];
const riga = (id: string, voceId: string, importo: number): RigaReale =>
  ({ id, fonte: "spesa", rifId: id, orderId: "G", data: "2026-10-12", tipo: "costo", chiave: "generali", categoria: null, descrizione: `Fattura ${id}`, importo, voceId });
const righe = [riga("r1", "t", 352_000), riga("r2", "p", 50_000)];
const pagamenti: PagamentoRiga[] = [
  { rigaId: "r1", fonte: "spesa", tipo: "costo", data: "2026-10-20", importo: 352_000 },
  { rigaId: "r2", fonte: "spesa", tipo: "costo", data: "2026-10-22", importo: 25_000 },
];

beforeEach(() => {
  m.mobile = false;
  m.salva.mockReset();
  // Terreno da un privato: niente IVA. Progetto: fattura al 22%, ma la voce non ha l'aliquota.
  m.iva = [{ rigaId: "r1", iva: 0, quota: null }, { rigaId: "r2", iva: 11_000, quota: null }];
  const v: VersionePiano = { id: "ver-1", numero: 1, stato: "approvata", nota: null, approvataIl: "2026-10-15T09:00:00Z", creataIl: null };
  const piano = calcolaPianoEconomico({ oggi: "2026-10-30", generaleId: "G", voci, approvate: voci, righe, pagamenti, incassi: [], figlie: [] });
  m.numeri = {
    versioni: [v], inVista: v, approvata: v, bozza: null, voci,
    reale: { oggi: "2026-10-30", permessi: { costi: true, importi: true }, righe, incassi: [] as unknown[], categorie: [] as unknown[] },
    unita: null as unknown, piano, vuoto: false, isLoading: false, isError: false, refetch: vi.fn(), riepilogo: riepilogo(),
  };
});
afterEach(cleanup);

const disegna = () => {
  const r = riepilogo();
  return render(<MemoryRouter><PianoEconomico riepilogo={r} totali={totaliGenerale(r)} puoModificare /></MemoryRouter>);
};
const interruttore = () => screen.getByRole("group", { name: "Importi del piano: senza o con IVA" });
const accendi = () => fireEvent.click(within(interruttore()).getByRole("button", { name: "Con IVA" }));
const apri = (gruppo: RegExp) => {
  const b = screen.getAllByRole("button", { name: gruppo }).find((x) => x.getAttribute("aria-expanded") === "false");
  if (b) fireEvent.click(b);
};
const rigaDi = (testo: string) => {
  const tabella = screen.getByRole("table");
  return (within(tabella).queryByDisplayValue(testo) ?? within(tabella).getByText(testo)).closest("tr")!;
};

describe("l'interruttore dell'IVA sul computer", () => {
  it("parte spento: importi senza IVA, nessuna aliquota sulle righe", () => {
    disegna();
    expect(within(interruttore()).getByRole("button", { name: "Senza IVA" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("Importi con IVA")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Aliquota IVA di/ })).toBeNull();
    expect(screen.queryByText(/di cui IVA/)).toBeNull();
  });

  it("acceso: scritta fissa, importi lordi, «di cui IVA» sotto il margine", () => {
    disegna();
    accendi();
    fireEvent.click(screen.getByRole("button", { name: "Vista dettagliata" }));
    expect(screen.getAllByText("Importi con IVA").length).toBeGreaterThan(0);
    apri(/Costruzione/);
    const strutture = rigaDi("Strutture");
    // A finire netto 1.200.000 (proposto dal previsto) con il 10%.
    expect(within(strutture).getByLabelText("A finire di Strutture")).toHaveAttribute("placeholder", expect.stringContaining("1.320.000"));
    const tabella = screen.getByRole("table");
    expect(within(tabella).getByText("di cui IVA: sulle vendite 240.000 €, sugli acquisti 131.000 €")).toBeVisible();
  });

  it("la cella dell'a finire accetta il lordo e salva il netto", () => {
    disegna();
    accendi();
    fireEvent.click(screen.getByRole("button", { name: "Vista dettagliata" }));
    apri(/Costruzione/);
    const cella = screen.getByLabelText("A finire di Strutture");
    fireEvent.focus(cella);
    fireEvent.change(cella, { target: { value: "1.100.000" } });
    fireEvent.blur(cella);
    expect(m.salva).toHaveBeenCalledWith({ id: "c", modifica: { aFinire: 1_000_000 } }, expect.anything());
  });

  it("aliquota mancante: la riga lo dice, il menu segna quella della categoria, un clic la salva", () => {
    disegna();
    accendi();
    apri(/Progettazione e direzione lavori/);
    const progetto = rigaDi("Progetto architettonico");
    expect(within(progetto).getByText("IVA ?")).toBeVisible();
    // Sulla riga niente pulsante «Usa …»: schiacciava il nome. La proposta sta nel menu.
    expect(within(progetto).queryByRole("button", { name: /^Usa / })).toBeNull();
    fireEvent.keyDown(within(progetto).getByRole("button", { name: "Aliquota IVA di Progetto architettonico" }), { key: "Enter" });
    const ventidue = screen.getByRole("menuitemradio", { name: /^22%/ });
    expect(ventidue).toHaveTextContent("proposta");
    fireEvent.click(ventidue);
    expect(m.salva).toHaveBeenCalledWith({ id: "p", modifica: { aliquotaIva: 22 } }, expect.anything());
  });

  it("i colori restano quelli senza IVA: il progetto non diventa maggior spesa per l'IVA della fattura", () => {
    disegna();
    accendi();
    apri(/Progettazione e direzione lavori/);
    const progetto = rigaDi("Progetto architettonico");
    // Lordo: fatturato 61.000 contro un previsto senza aliquota di 50.000. Netto: in linea.
    expect(within(progetto).getAllByText("61.000 €").length).toBeGreaterThan(0);
    expect(progetto).not.toHaveAttribute("data-colore");
  });
});

describe("l'interruttore dell'IVA da telefono", () => {
  beforeEach(() => { m.mobile = true; });

  it("stessi numeri lordi, «di cui IVA» sotto il margine, aliquota dalla tendina", () => {
    disegna();
    expect(screen.getByText("Importi al netto dell’IVA")).toBeVisible();
    accendi();
    expect(screen.getByText("Importi con IVA")).toBeVisible();
    expect(screen.getByText("di cui IVA: sulle vendite 240.000 €, sugli acquisti 131.000 €")).toBeVisible();
    // jsdom non apre i <details> al clic: si apre a mano e si manda il «toggle».
    const gruppo = screen.getByText("Progettazione e direzione lavori").closest("details")!;
    gruppo.open = true;
    fireEvent(gruppo, new Event("toggle"));
    const voce = screen.getByText("Progetto architettonico").closest("li")!;
    expect(within(voce).getByText("Senza aliquota: lordo = netto")).toBeVisible();
    const selects = [...voce.querySelectorAll("select")];
    const aliquota = selects.find((x) => [...x.options].some((o) => o.value === "22"))!;
    fireEvent.change(aliquota, { target: { value: "22" } });
    expect(m.salva).toHaveBeenCalledWith({ id: "p", modifica: { aliquotaIva: 22 } }, expect.anything());
  });
});

it("modifica il lordo e conserva gli imponibili se cambia solo l’aliquota", async () => {
  const { ModificaVocePianoDialog } = await import("@/components/orders/generali/piano/ModificaVocePianoDialog");
  const salva = vi.fn().mockResolvedValue(null);
  render(<ModificaVocePianoDialog conIva voce={voce({id:"test", importo:100, aFinire:50})} salva={salva} chiudi={vi.fn()} />);
  const previsto = screen.getByLabelText("Previsto (€)");
  expect(previsto).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/IVA · Con IVA/), {target:{value:"22"}});
  expect(previsto).toHaveValue("122");
  expect(screen.getByLabelText("A finire (€)")).toHaveValue("61");
  fireEvent.change(previsto,{target:{value:"244"}});
  fireEvent.click(screen.getByRole("button",{name:"Salva voce"}));
  expect(salva).toHaveBeenCalledWith({aliquotaIva:22,importo:200});
});
