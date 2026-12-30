import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { serieMensile, capitaleMassimo, calcolaPianoEconomico, type RigaReale, type VocePiano } from "@/lib/orders/generali/pianoConti";
import type { VersionePiano } from "@/lib/orders/generali/pianoLettura";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";

/**
 * Piano economico della commessa generale: cosa vede chi usa la scheda e il riquadro in
 * Panoramica. I conti sono in generalePianoConti.test.ts; qui i dati arrivano finti.
 */
const m = vi.hoisted(() => ({
  mobile: false,
  conIva: null as unknown,
  chiudi: vi.fn(),
  numeri: null as unknown,
  aggiungi: vi.fn(),
  modifica: vi.fn(),
  crea: vi.fn(),
  mutazione: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => m.mobile }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useGeneraleInvestitori", () => ({
  useFontiGenerale: () => ({ data: [] as never[], isLoading: false, isError: false }),
  useMovimentiFonti: () => ({ data: [] as never[], isLoading: false, isError: false }),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" } }) }));
vi.mock("@/components/orders/generali/piano/StoricoBusinessPlan", () => ({ StoricoBusinessPlan: () => <p>Archivio Excel</p> }));
vi.mock("@/components/orders/generali/piano/CassaScadenze", () => ({ CassaScadenze: () => <p>Scadenze IVA inclusa</p> }));
vi.mock("@/hooks/useUnitaDalPiano", () => ({ useUnitaDalPiano: (): null => null }));
vi.mock("@/hooks/useCommesseGenerali", async (originale) => ({
  ...(await originale<object>()),
  useChiusuraGenerale: () => ({ mutate: m.chiudi, isPending: false }),
}));
// La vista «Con IVA» è spenta, salvo dove la prova la accende: la provano generaleIvaScheda.test.tsx e generalePianoIva.test.ts.
vi.mock("@/hooks/useIvaPiano", () => ({
  chiaveIvaPiano: (id: string | undefined) => ["generale-piano-iva", id],
  useConIvaRicordato: (): [boolean, (v: boolean) => void] => [!!m.conIva, () => undefined],
  usePianoInVista: (piano: unknown) => ({ piano, conIva: m.conIva, caricamento: false, errore: false, riprova: (): void => undefined }),
}));
vi.mock("@/hooks/useGeneraleInvestitori", () => ({
  useFontiGenerale: () => ({ data: [] as never[], isLoading: false, isError: false }),
  useMovimentiFonti: () => ({ data: [] as never[], isLoading: false, isError: false }),
}));
vi.mock("@/hooks/useGeneralePiano", () => ({
  useGeneralePianoNumeri: () => m.numeri,
  useNuovaVersionePiano: () => ({ mutate: m.crea, isPending: false }),
  useApprovaPiano: () => m.mutazione(),
  useEliminaBozzaPiano: () => m.mutazione(),
  useModificaVoce: () => ({ ...m.mutazione(), mutateAsync: m.modifica }),
  useAggiungiVoci: () => ({ mutate: m.aggiungi, isPending: false }),
  useImportaBusinessPlanPiano: () => m.mutazione(),
  useEliminaVoce: () => m.mutazione(),
  useFotografaOra: () => m.mutazione(),
  useFotografieGenerale: () => ({ data: [] as unknown[], isLoading: false, isError: false, refetch: vi.fn() }),
  messaggioPiano: (_e: unknown, cosa: string) => `errore ${cosa}`,
}));

import { PianoEconomico } from "@/components/orders/generali/piano/PianoEconomico";
import { RiquadroPiano } from "@/components/orders/generali/piano/RiquadroPiano";
import { CassaIndicatori } from "@/components/orders/generali/piano/CassaIndicatori";
import { totaliGenerale } from "@/lib/orders/commesseGenerali";

const riepilogo = (margini = true): RiepilogoGenerale => ({
  generale: { id: "G", codice: "C-020", nome: "Residenza Via Roma", cliente: null, clienteId: null, modello: "sviluppo", creataIl: null, valore: 2_400_000 },
  figlie: [
    { id: "f1", codice: "C-101", nome: "A1", stato: null, statoNome: null, statoColore: null, indirizzo: null, inizio: null, fine: null, avanzamento: 0,
      importo: 1_200_000, eseguito: 0, fatturato: 0, incassato: 0, costo: 40_000, margine: 1_160_000 },
  ],
  permessi: { importi: true, costi: true, margini },
});

const voce = (p: Partial<VocePiano> & Pick<VocePiano, "id">): VocePiano => ({
  tipo: "costo", categoria: "costruzione", descrizione: "Voce", importo: 0, mese: "2026-11", durataMesi: 1,
  figliaId: null, categorieCosto: [], aFinire: null, nota: null, ordine: 0, origineId: null, ...p,
});

const voci = [
  voce({ id: "v", tipo: "ricavo", categoria: "vendite", descrizione: "Vendita delle unità", importo: 2_400_000, mese: "2028-05", durataMesi: 8, ordine: 1 }),
  voce({ id: "t", categoria: "terreno", descrizione: "Terreno e notaio", importo: 350_000, ordine: 2 }),
  voce({ id: "c", categoria: "costruzione", descrizione: "Costruzione", importo: 1_200_000, mese: "2027-03", durataMesi: 16, ordine: 3 }),
];
const righe: RigaReale[] = [
  { id: "r1", fonte: "spesa", rifId: "s1", orderId: "G", data: "2026-10-12", tipo: "costo", chiave: "terreno", categoria: "notaio", descrizione: "Rogito · Studio Bianchi", importo: 352_000, voceId: "t" },
  { id: "r2", fonte: "oda", rifId: "o1", orderId: "f1", data: "2026-10-20", tipo: "costo", chiave: "materiali", categoria: null, descrizione: "OdA 12 · Edilferro", importo: 40_000, voceId: "c" },
  { id: "r3", fonte: "spesa", rifId: "s2", orderId: "G", data: "2026-10-02", tipo: "costo", chiave: "generali", categoria: "assicurazioni", descrizione: "Polizza CAR", importo: 4_000, voceId: null },
];

const versione = (stato: VersionePiano["stato"], numero = 1): VersionePiano => ({
  id: `ver-${numero}`, numero, stato, nota: null, approvataIl: stato === "approvata" ? "2026-10-15T09:00:00Z" : null, creataIl: null,
});

const numeri = (stato: VersionePiano["stato"] | null) => {
  const r = riepilogo();
  const v = stato ? versione(stato) : null;
  const piano = v ? calcolaPianoEconomico({ oggi: "2026-10-30", generaleId: "G", voci, righe, incassi: [], figlie: [{ id: "f1", nome: "C-101 · A1", importo: 1_200_000 }] }) : null;
  return {
    versioni: v ? [v] : [],
    inVista: v,
    approvata: stato === "approvata" ? v : null,
    bozza: stato === "bozza" ? v : null,
    voci: v ? voci : [],
    reale: v ? { oggi: "2026-10-30", permessi: { costi: true, importi: true }, righe, incassi: [] as unknown[], categorie: [] as unknown[] } : null,
    unita: null as unknown,
    piano,
    vuoto: v === null,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    riepilogo: r,
  };
};

const disegna = (puoModificare = true, r = riepilogo()) =>
  render(
    <MemoryRouter>
      <PianoEconomico riepilogo={r} totali={totaliGenerale(r)} puoModificare={puoModificare} />
    </MemoryRouter>,
  );

beforeEach(() => {
  m.mobile = false;
  m.crea.mockReset();
});
afterEach(cleanup);

describe("la scheda del piano economico", () => {
  it("reinserisce una voce di progettazione anche quando la categoria è vuota", () => {
    m.numeri = numeri("bozza");
    disegna();
    fireEvent.change(screen.getByLabelText("Aggiungi costo per categoria"), { target: { value: "progettazione" } });
    expect(m.aggiungi).toHaveBeenCalledWith([expect.objectContaining({tipo:"costo", categoria:"progettazione", importo:0})], expect.anything());
  });
  it("il filtro dal grafico mostra solo i costi selezionati e si può rimuovere", () => {
    m.numeri = numeri("approvata");
    const r = riepilogo();
    render(<MemoryRouter initialEntries={["/azienda/ordini/G?categorie-costo=terreno&base-costi=reale"]}><PianoEconomico riepilogo={r} totali={totaliGenerale(r)} puoModificare={false} /></MemoryRouter>);
    const tabella = screen.getByRole("table");
    expect(within(tabella).getByText("Terreno e notaio")).toBeVisible();
    expect(within(tabella).queryByText("Costruzione")).not.toBeInTheDocument();
    expect(within(tabella).queryByText("Margine")).not.toBeInTheDocument();
    expect(within(tabella).getByText("Totale costi filtrati").closest("tr")).toHaveTextContent("352.000");
    fireEvent.click(screen.getByRole("button", { name: "Rimuovi filtro" }));
    expect(within(tabella).getByText("Vendita delle unità")).toBeVisible();
    expect(within(tabella).getAllByText("Costruzione").length).toBeGreaterThan(0);
  });
  it("le colonne si ordinano col clic sulla testa: i gruppi per totale, le voci dentro il gruppo", () => {
    m.numeri = numeri("approvata");
    disegna(false);
    fireEvent.click(screen.getByRole("button", { name: "Vista dettagliata" }));
    const tabella = screen.getByRole("table");
    const gruppi = () => [...tabella.querySelectorAll(".generale-plan-cat-name")].map((x) => x.textContent);
    const prima = gruppi();
    const previsto = within(tabella).getByRole("button", { name: /^Previsto/ });
    fireEvent.click(previsto);
    expect(previsto.closest("th")).toHaveAttribute("aria-sort", "ascending");
    fireEvent.click(previsto);
    expect(previsto.closest("th")).toHaveAttribute("aria-sort", "descending");
    const dopo = gruppi();
    expect(dopo).toEqual(["Costruzione", "Terreno e acquisto", "Spese generali"]);
    fireEvent.click(previsto);
    expect(gruppi()).toEqual(prima);
    expect(screen.getByRole("button", { name: "Colonne" })).toBeInTheDocument();
  });
  it("previsione completa: il mese per mese ha le colonne a scelta e si ordina col clic", () => {
    const piano = calcolaPianoEconomico({ oggi: "2026-10-30", generaleId: "G", voci, righe, incassi: [], figlie: [] });
    render(<CassaIndicatori piano={piano} scenario={{ prezzoPct: 0, ritardoMesi: 0, costiPct: 0 }} onScenario={vi.fn()} conUnita={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Mese per mese" }));
    expect(screen.getByRole("button", { name: "Colonne" })).toBeInTheDocument();
    const tabella = screen.getAllByRole("table").find((x) => within(x).queryByText("Cassa cumulata"))!;
    const mesi = () => within(tabella).getAllByRole("row").slice(1).map((r) => r.querySelector("td")?.textContent ?? "");
    const prima = mesi();
    expect(prima.length).toBeGreaterThan(1);
    const uscite = within(tabella).getByRole("button", { name: "Uscite" });
    fireEvent.click(uscite);
    fireEvent.click(uscite);
    expect(uscite.closest("th")).toHaveAttribute("aria-sort", "descending");
    expect(mesi()).not.toEqual(prima);
    fireEvent.click(uscite);
    expect(mesi()).toEqual(prima);
  });
  it("senza il permesso dei margini non mostra numeri", () => {
    m.numeri = numeri("bozza");
    disegna(true, riepilogo(false));
    expect(screen.getByText(/lo vede chi ha il permesso di vedere i margini/)).toBeVisible();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("senza piano: il prossimo passo con le voci tipiche del modello", () => {
    m.numeri = numeri(null);
    disegna();
    expect(screen.getByRole("heading", { name: "Scrivi il business plan" })).toBeVisible();
    expect(screen.getByText("Terreno, notaio e imposte d'acquisto")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Parti con queste voci/ }));
    const [vociPassate] = m.crea.mock.calls[0];
    expect(vociPassate).toHaveLength(9);
    expect(vociPassate[0]).toMatchObject({ tipo: "ricavo", categoria: "vendite", importo: 2_400_000 });
  });

  it("chi non può modificare vede il prossimo passo ma nessun bottone", () => {
    m.numeri = numeri(null);
    disegna(false);
    expect(screen.queryByRole("button", { name: /Parti con queste voci/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Il piano lo scrive chi può modificare le commesse/)).toBeVisible();
  });

  it("apre l'anteprima Excel senza creare una bozza prima della conferma", () => {
    m.numeri = numeri(null);
    disegna();
    fireEvent.click(screen.getByRole("button", { name: "Importa business plan" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Importa business plan");
    expect(m.crea).not.toHaveBeenCalled();
  });

  // Dal 07/12/2026 i gruppi di costo partono chiusi, tranne quelli con scostamenti o voci da
  // stimare: per leggere le celle si aprono, come fa chi usa la tabella.
  const apriGruppi = () =>
    document
      .querySelectorAll<HTMLButtonElement>('th[scope="rowgroup"] button[aria-expanded="false"]')
      .forEach((b) => fireEvent.click(b));

  it("duplica una voce in bozza senza importare importi o collegamenti contabili",async()=>{
    m.numeri = numeri("bozza");
    disegna();
    apriGruppi();
    const azione = screen.getByRole("button",{name:"Azioni per Terreno e notaio"});
    fireEvent.keyDown(azione,{key:"Enter"});
    fireEvent.click(await screen.findByText("Duplica struttura senza importi"));
    expect(m.aggiungi).toHaveBeenCalledWith([expect.objectContaining({
      tipo:"costo", categoria:"terreno",descrizione:"Copia di Terreno e notaio",importo:0,nota:"[EIC:DA_STIMARE]"
    })],expect.anything());
  });
  it("salva solo i campi cambiati e distingue zero dal residuo automatico", () => {
    m.numeri = numeri("bozza");
    disegna();
    apriGruppi();
    fireEvent.click(screen.getByRole("button", { name: "Modifica voce Costruzione" }));
    const dialog = within(screen.getByRole("dialog"));
    const salva = dialog.getByRole("button", { name: "Salva voce" });
    expect(salva).toBeDisabled();
    fireEvent.change(dialog.getByLabelText("Previsto (€)"), { target: { value: "-1" } });
    expect(salva).toBeDisabled();
    fireEvent.change(dialog.getByLabelText("Previsto (€)"), { target: { value: "1.230.000,25" } });
    fireEvent.change(dialog.getByLabelText("A finire (€)"), { target: { value: "0" } });
    fireEvent.click(salva);
    expect(m.modifica).toHaveBeenCalledWith({ id: "c", attendiConferma: true, modifica: { importo: 1230000.25, aFinire: 0 } });
  });

  it("una bozza: celle modificabili, totali, reale fuori piano e Approva", () => {
    m.numeri = numeri("bozza");
    disegna();
    fireEvent.click(screen.getByRole("button", { name: "Vista dettagliata" }));
    apriGruppi();
    expect(screen.getByRole("button", { name: /Approva/ })).toBeEnabled();
    expect(screen.getByLabelText("Previsto di Costruzione")).toBeInTheDocument();
    expect(screen.getByLabelText("Descrizione di Terreno e notaio")).toHaveValue("Terreno e notaio");
    expect(within(screen.getByRole("table")).getByText("Fuori piano · Spese generali")).toBeVisible();
    const totaleCosti = screen.getByText("Totale costi").closest("tr")!;
    // previsto 1.550.000 · reale 396.000 · a finire 1.160.000 · stima 1.556.000
    expect(within(totaleCosti).getByText("1.550.000 €")).toBeVisible();
    expect(within(totaleCosti).getByText("396.000 €")).toBeVisible();
    expect(within(totaleCosti).getByText("1.556.000 €")).toBeVisible();
    expect(screen.getByText(/non ha una voce nel piano/)).toBeVisible();
  });

  it("con l'IVA e senza aliquota il previsto già scritto resta visibile", () => {
    // 29/12/2026: al suo posto c'era solo «Scegli l'aliquota IVA», e l'importo sembrava finito nella stima finale.
    m.numeri = numeri("bozza");
    m.conIva = { iva: { ricavi: 0, acquisti: 0, saldo: 0 } };
    try {
      disegna();
      fireEvent.click(screen.getByRole("button", { name: "Vista dettagliata" }));
      apriGruppi();
      const riga = screen.getByLabelText("Descrizione di Costruzione").closest("tr")!;
      const cella = within(riga).getAllByText("Scegli l’aliquota IVA")[0].closest("td")!;
      expect(cella.textContent).toMatch(/\d.*€/);
      expect(screen.queryByLabelText("Previsto di Costruzione")).not.toBeInTheDocument();
    } finally { m.conIva = null; }
  });

  it("fatturato e pagato insieme: colonne, nomi nuovi, costi prima dei ricavi", () => {
    const d = numeri("approvata");
    const ricavo: RigaReale = { id: "r4", fonte: "fattura", rifId: "i1", orderId: "f1", data: "2026-10-25", tipo: "ricavo", chiave: "ricavi", categoria: null, descrizione: "Fattura 1 · Rossi", importo: 100_000, voceId: "v" };
    d.piano = calcolaPianoEconomico({
      oggi: "2026-10-30", generaleId: "G", voci, righe: [...righe, ricavo], incassi: [], figlie: [{ id: "f1", nome: "C-101 · A1", importo: 1_200_000 }],
      pagamenti: [
        { rigaId: "r1", fonte: "spesa", tipo: "costo", data: "2026-10-14", importo: 352_000 },
        { rigaId: "r2", fonte: "oda", tipo: "costo", data: "2026-10-28", importo: 10_000 },
        { rigaId: "r4", fonte: "fattura", tipo: "ricavo", data: "2026-10-29", importo: 25_000 },
        { rigaId: "rogito:u9:f9", fonte: "rogito", tipo: "ricavo", data: "2026-10-01", importo: 15_000 },
      ],
    });
    m.numeri = d;
    disegna(false);
    expect(screen.queryByRole("columnheader", { name: /Registrato/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Vista dettagliata" }));
    apriGruppi();
    const tabella = screen.getByRole("table");
    const teste = within(tabella).getAllByRole("columnheader").map((x) => x.textContent?.trim());
    expect(teste).toEqual(expect.arrayContaining(["Previsto", "Registrato", "Pagato", "Da pagare", "A finire", "Stima finale", "Differenza sul previsto"]));
    expect(teste.indexOf("Registrato")).toBeLessThan(teste.indexOf("Pagato"));
    expect(teste.indexOf("Da pagare")).toBeLessThan(teste.indexOf("A finire"));
    expect(screen.queryByText("Reale a oggi")).not.toBeInTheDocument();
    expect(within(tabella).queryByText("Scostamento")).not.toBeInTheDocument();
    // Costi: fatturati 396.000, pagati 362.000, da pagare 34.000.
    const totaleCosti = within(tabella).getByText("Totale costi").closest("tr")!;
    expect(within(totaleCosti).getByText("396.000 €")).toBeVisible();
    expect(within(totaleCosti).getByText("362.000 €")).toBeVisible();
    expect(within(totaleCosti).getByText("34.000 €")).toBeVisible();
    // La differenza porta anche la percentuale sul previsto: +6.000 € su 1.550.000.
    expect(totaleCosti).toHaveTextContent("+6.000 €+0,4%");
    // Ricavi: le stesse colonne si leggono Incassato e Da incassare; le caparre hanno la loro riga.
    const testaRicavi = within(tabella).getByText("Ricavi").closest("tr")!;
    expect(testaRicavi).toHaveTextContent("Incassato");
    expect(testaRicavi).toHaveTextContent("Da incassare");
    expect(within(tabella).getByText("Caparre e acconti di unità non ancora rogitate").closest("tr")).toHaveTextContent("15.000 €");
    const totaleRicavi = within(tabella).getByText("Totale ricavi").closest("tr")!;
    expect(within(totaleRicavi).getByText("40.000 €")).toBeVisible();
    expect(within(totaleRicavi).getByText("75.000 €")).toBeVisible();
    // Prima i costi, poi i ricavi, poi il margine.
    const righeTabella = within(tabella).getAllByRole("row").map((x) => x.textContent ?? "");
    const posto = (testo: string) => righeTabella.findIndex((x) => x.includes(testo));
    expect(posto("Totale costi")).toBeLessThan(posto("Totale ricavi"));
    expect(posto("Totale ricavi")).toBeLessThan(posto("Margine"));
    // In testa: le scritte piccole mostrano il saldato; i costi vengono prima dei ricavi.
    const indicatori = screen.getByLabelText("Indicatori del piano economico");
    expect(within(indicatori).getByText("Costi finali stimati").parentElement).toHaveTextContent("Pagati 362.000 €");
    expect(within(indicatori).getByText("Ricavi stimati").parentElement).toHaveTextContent("Incassati 40.000 €");
    expect(indicatori).not.toHaveTextContent(/registrati/i);
    expect(screen.getByLabelText("Saldato")).toHaveTextContent(/322.000/);
    const caselle = indicatori.textContent ?? "";
    expect(caselle.indexOf("Costi finali stimati")).toBeLessThan(caselle.indexOf("Ricavi stimati"));
  });

  it("se il pagato non arriva le sue colonne restano con la lineetta, il fatturato no", () => {
    m.numeri = numeri("approvata");
    disegna(false);
    fireEvent.click(screen.getByRole("button", { name: "Vista dettagliata" }));
    const totaleCosti = within(screen.getByRole("table")).getByText("Totale costi").closest("tr")!;
    expect(within(totaleCosti).getByText("396.000 €")).toBeVisible();
    expect(totaleCosti).not.toHaveTextContent("pagati");
    expect(within(screen.getByLabelText("Indicatori del piano economico")).getByText("Costi finali stimati").parentElement).toHaveTextContent("Saldo non disponibile");
  });

  it("una voce a zero confermato non segnala un mese mancante quando non ha movimenti o residui", () => {
    const d = numeri("approvata");
    d.voci = [...d.voci, voce({ id: "zero", descrizione: "Voce a zero confermato", importo: 0, mese: null })];
    d.piano = calcolaPianoEconomico({ oggi: "2026-10-30", generaleId: "G", voci: d.voci, righe, incassi: [], figlie: [] });
    m.numeri = d;
    disegna(false);
    fireEvent.click(screen.getByRole("button", { name: "Vista dettagliata" }));
    apriGruppi();
    // Le voci senza importo stanno raccolte sotto il loro gruppo: si aprono a richiesta.
    expect(within(screen.getByRole("table")).queryByText("Voce a zero confermato")).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("table")).getByRole("button", { name: /Mostra 1 voce senza importo/ }));
    const riga = within(screen.getByRole("table")).getByText("Voce a zero confermato").closest("tr")!;
    expect(within(riga).getByText("Non necessario")).toBeVisible();
  });

  it("spiega che caparre e acconti sono incassi, non ricavi, finché non c'è fattura o rogito", () => {
    m.numeri = numeri("bozza");
    disegna();
    expect(screen.getByText(/Caparre e acconti delle unità sono incassi/)).toBeVisible();
  });

  it("chiudere l'operazione chiede conferma e passa dal database", () => {
    m.numeri = numeri("approvata");
    disegna();
    // Sta nel menu «Altre azioni», lontano dagli strumenti di tutti i giorni.
    fireEvent.pointerDown(screen.getByRole("button", { name: "Altre azioni" }), { button: 0, ctrlKey: false });
    fireEvent.click(screen.getByRole("menuitem", { name: "Chiudi l'operazione" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Chiudi l'operazione" }));
    expect(m.chiudi.mock.calls[0][0]).toBe(true);
  });

  it("da chiusa: niente più «a finire», si dice, e si può riaprire", () => {
    const n = numeri("approvata");
    n.piano = calcolaPianoEconomico({ oggi: "2026-10-30", generaleId: "G", voci, righe, incassi: [], figlie: [], chiusa: true });
    m.numeri = n;
    disegna();
    expect(screen.getByText(/la stima finale è il registrato, niente più «a finire»/)).toBeVisible();
    expect(screen.getByRole("button", { name: /Riapri l'operazione/ })).toBeVisible();
  });

  it("ogni numero del reale apre le righe da cui viene", () => {
    m.numeri = numeri("bozza");
    disegna();
    fireEvent.click(screen.getByRole("button", { name: "Vista dettagliata" }));
    apriGruppi(); // 2.000 € su 350.000: sotto la soglia, il gruppo parte chiuso
    fireEvent.click(within(screen.getByRole("table")).getByRole("button", { name: /352\.000/ }));
    const dialogo = screen.getByRole("dialog");
    expect(within(dialogo).getByText("Rogito · Studio Bianchi").closest("a")).toHaveAttribute("href", "/azienda/costi?costo=s1");
    expect(within(dialogo).getByText("Generale (costo comune)")).toBeVisible();
  });

  it("una versione approvata è bloccata: si scrive solo l'a finire, e si apre una revisione", () => {
    m.numeri = numeri("approvata");
    disegna();
    fireEvent.click(screen.getByRole("button", { name: "Vista dettagliata" }));
    expect(screen.getByText("bloccata")).toBeVisible();
    apriGruppi();
    expect(screen.queryByLabelText("Previsto di Costruzione")).not.toBeInTheDocument();
    expect(screen.getByLabelText("A finire di Costruzione")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Nuova revisione/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Approva/ })).not.toBeInTheDocument();
  });
});

describe("il riquadro in Panoramica", () => {
  const riquadro = (r = riepilogo()) =>
    render(<MemoryRouter><RiquadroPiano riepilogo={r} totali={totaliGenerale(r)} puoModificare /></MemoryRouter>);

  it("confronto con il previsto senza ripetere il margine finale e il picco", () => {
    m.numeri = numeri("approvata");
    riquadro();
    expect(screen.getByText("Margine previsto")).toBeVisible();
    expect(screen.getByText("850.000 €")).toBeVisible();
    expect(screen.getByText("Scostamento del margine")).toBeVisible();
    expect(screen.queryByText("844.000 €")).not.toBeInTheDocument();
    expect(screen.getByText("Costi registrati al netto degli incassi")).toBeVisible();
    expect(screen.getByText(/sotto il previsto di 6\.?000/)).toBeVisible();
  });

  it("con le stime incomplete è una riga: capitale investito, niente «—» ripetuti", () => {
    const n = numeri("approvata");
    m.numeri = { ...n, piano: { ...n.piano!, budgetCompleto: false } };
    riquadro();
    expect(screen.getByText("Costi registrati al netto degli incassi", { exact: false })).toBeVisible();
    expect(screen.queryByText("Margine previsto")).not.toBeInTheDocument();
    expect(screen.queryByText("Scostamento del margine")).not.toBeInTheDocument();
    expect(screen.getByText(/margine rimane provvisorio finché non completi tutte le stime/)).toBeVisible();
  });

  it("senza piano dice il prossimo passo; senza margini non c'è", () => {
    m.numeri = numeri(null);
    riquadro();
    expect(screen.getByText(/Scrivi il business plan per vedere qui il margine a finire/)).toBeVisible();
    cleanup();
    riquadro(riepilogo(false));
    expect(screen.queryByText("Piano economico")).not.toBeInTheDocument();
  });
});


describe("indicatori economici nella prima schermata", () => {
  it("presenta ricavi, costi e margine finali coerenti con i costi già registrati", () => {
    m.numeri = numeri("approvata"); disegna();
    const indicatori=screen.getByRole("region",{name:"Indicatori del piano economico"});
    expect(within(indicatori).getByText("Ricavi stimati").parentElement).toHaveTextContent("2.400.000");
    expect(within(indicatori).getByText("Costi finali stimati").parentElement).toHaveTextContent("1.556.000");
    expect(within(indicatori).getByText("Margine stimato a fine lavori").parentElement).toHaveTextContent("844.000");
  });
  it("separa il fabbisogno cumulato dalle vendite e dal ROI sui costi", async () => {
    const n = numeri("approvata");
    const stima = serieMensile([
      { mese: "2026-12", partita: { tipo: "costo", importo: 744173, etichetta: "Registrato", origine: "reale" } },
      { mese: "2027-08", partita: { tipo: "costo", importo: 1033929, etichetta: "Cantiere", origine: "a_finire" } },
      { mese: "2027-09", partita: { tipo: "costo", importo: 120874, etichetta: "Saldo", origine: "a_finire" } },
      { mese: "2027-09", partita: { tipo: "ricavo", importo: 2496000, etichetta: "Vendite", origine: "a_finire" } },
    ], "2026-12");
    const picco = capitaleMassimo(stima);
    expect(picco).toEqual({ mese: "2027-08", importo: 1778102 });
    const piano = n.piano!;
    piano.cassa.stima = stima;
    piano.capitale.massimoStima = picco.importo;
    piano.capitale.meseMassimoStima = picco.mese;
    piano.confronto.totali.ricavi.stima = 2496000;
    piano.confronto.totali.costi.stima = 1898976;
    piano.confronto.totali.margine.stima = 597024;
    m.numeri = n;
    disegna();
    expect(screen.queryByText("Margine sul capitale massimo")).not.toBeInTheDocument();
    expect(screen.getByText("ROI (margine sui costi)")).toHaveTextContent("31,4%");
    expect(screen.queryByText(/Picco a |Capitale massimo impegnato|1.778.102/)).not.toBeInTheDocument();
    expect(screen.getByText("Costi a finire")).toBeVisible();
  });
  it("col budget ancora parziale i numeri finali sono segnati come provvisori", () => {
    const n=numeri("approvata");m.numeri={...n,piano:{...n.piano!,budgetCompleto:false}};disegna();
    const indicatori=screen.getByRole("region",{name:"Indicatori del piano economico"});
    // 15/11/2026: i numeri ci sono, segnati come provvisori (prima erano lineette).
    expect(within(indicatori).getByText("Margine stimato a fine lavori").parentElement).toHaveTextContent("provvisorio");
    expect(within(indicatori).getByText("Ricavi stimati").parentElement).toHaveTextContent("2.400.000");
    expect(within(indicatori).getByText("Ricavi stimati").parentElement).not.toHaveTextContent("provvisorio");
    expect(within(indicatori).getByText("Costi finali stimati").parentElement).toHaveTextContent("provvisorio");
    expect(within(indicatori).getByText("Costi finali stimati").closest(".generale-indicator")).toHaveTextContent(/€/);
  });
  it("gli indicatori rispettano i permessi di importi e costi", () => {
    m.numeri=numeri("approvata");const r=riepilogo();r.permessi.importi=false;r.permessi.costi=false;
    render(<MemoryRouter><PianoEconomico riepilogo={r} totali={totaliGenerale(r)} puoModificare={false}/></MemoryRouter>);
    const indicatori=screen.getByRole("region",{name:"Indicatori del piano economico"});
    expect(within(indicatori).getAllByText("Riservato")).toHaveLength(2);
    expect(within(indicatori).queryByText(/2.400.000/)).not.toBeInTheDocument();
    expect(within(indicatori).queryByText(/1.556.000/)).not.toBeInTheDocument();
  });
});


it("da telefono cerca anche nei movimenti di costo e mantiene i totali del piano", async () => {
  m.mobile = true;
  m.numeri = numeri("approvata");
  disegna();
  const riepilogoMobile = within(screen.getByRole("region", { name: "Costi e margine del piano" }));
  expect(riepilogoMobile.getByText("1.556.000 €")).toBeVisible();
  expect(riepilogoMobile.getByText("844.000 €")).toBeVisible();
  const categorie = screen.getByRole("region", { name: "Voci di costo" });
  expect(within(categorie).queryByText("Terreno e notaio")).not.toBeInTheDocument();
  fireEvent.change(within(categorie).getByRole("searchbox"), { target: { value: "Studio Bianchi" } });
  expect(within(categorie).getByText("1 voce trovata")).toBeVisible();
  expect(within(categorie).getByText("Terreno e notaio")).toBeVisible();
  fireEvent.click(within(categorie).getByText("Movimenti registrati (1)"));
  expect(await within(categorie).findByText("Rogito · Studio Bianchi")).toBeVisible();
  expect(within(categorie).getByText("12/10/2026")).toBeVisible();
  expect(riepilogoMobile.getByText("1.556.000 €")).toBeVisible();
  expect(riepilogoMobile.getByText("844.000 €")).toBeVisible();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

it.each([true, false])("apre le scadenze senza versione del piano e torna al budget, telefono %s", telefono => {
  m.mobile = telefono;
  m.numeri = numeri(null);
  const r = riepilogo();
  render(<MemoryRouter initialEntries={["/azienda/ordini/G?scheda=piano&vista-piano=cassa"]}>
    <PianoEconomico riepilogo={r} totali={totaliGenerale(r)} puoModificare={false} />
  </MemoryRouter>);
  expect(screen.getByText("Scadenze IVA inclusa")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Torna al piano economico" }));
  expect(screen.queryByText("Scadenze IVA inclusa")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Apri cassa e scadenze" }));
  expect(screen.getByText("Scadenze IVA inclusa")).toBeVisible();
  expect(m.crea).not.toHaveBeenCalled();
});
it("non apre le scadenze con un collegamento diretto senza permesso sui costi", () => {
  m.numeri = numeri(null);
  const r = riepilogo();
  r.permessi.costi = false;
  render(<MemoryRouter initialEntries={["/azienda/ordini/G?scheda=piano&vista-piano=cassa"]}>
    <PianoEconomico riepilogo={r} totali={totaliGenerale(r)} puoModificare={false} />
  </MemoryRouter>);
  expect(screen.queryByText("Scadenze IVA inclusa")).toBeNull();
  expect(screen.queryByText("Apri cassa e scadenze")).toBeNull();
});

it("su telefono con piano conserva gli indicatori accanto alle scadenze", () => {
  m.mobile = true;
  m.numeri = numeri("approvata");
  const r = riepilogo();
  render(<MemoryRouter initialEntries={["/azienda/ordini/G?scheda=piano&vista-piano=cassa"]}>
    <PianoEconomico riepilogo={r} totali={totaliGenerale(r)} puoModificare={false} />
  </MemoryRouter>);
  expect(screen.getByText("Scadenze IVA inclusa")).toBeVisible();
  expect(screen.getByRole("region", { name: "Indicatori di cassa" })).toBeVisible();
});

it("distingue gli importi ancora da stimare dalle date mancanti in cassa", () => {
  const piano = calcolaPianoEconomico({oggi:"2026-10-30",generaleId:"G",righe:[],incassi:[],figlie:[],
    voci:[voce({id:"m",nota:"[EIC:DA_STIMARE]",mese:null})]});
  render(<CassaIndicatori piano={piano} scenario={{ prezzoPct: 0, ritardoMesi: 0, costiPct: 0 }} onScenario={vi.fn()} conUnita={false} />);
  expect(screen.getByText(/conferma esplicitamente zero/)).toBeVisible();
  expect(screen.queryByText(/Completa il mese/)).toBeNull();
});

it("consente prove provvisorie e segnala le vendite non collegate senza cambiare il piano", () => {
  const scenario = { prezzoPct: 5, costiPct: 0, ritardoMesi: 0 };
  const piano = calcolaPianoEconomico({oggi:"2026-10-30",generaleId:"G",righe:[],incassi:[],figlie:[],scenario,
    voci:[voce({id:"m",nota:"[EIC:DA_STIMARE]"}),voce({id:"r",tipo:"ricavo",categoria:"vendite",mese:"2027-01",importo:365000,figliaId:null})]});
  const cambia = vi.fn();
  render(<CassaIndicatori piano={piano} scenario={scenario} onScenario={cambia} conUnita />);
  expect(screen.getByText(/Simulazione provvisoria/)).toBeVisible();
  expect(screen.getByText(/Vendite senza unità collegata/)).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Azzera"}));
  expect(cambia).toHaveBeenCalledWith({prezzoPct:0,costiPct:0,ritardoMesi:0});
  expect(piano.indicatori.stima.ricavi).toBe(365000);
  expect(piano.indicatori.scenario?.ricavi).toBe(346750);
});

it("in Cassa spiega il minimo e separa il capitale già disponibile", () => {
  const piano = calcolaPianoEconomico({oggi:"2026-10-30",generaleId:"G",righe:[],incassi:[],figlie:[],
    voci:[voce({id:"a",mese:"2027-01",importo:800000}),voce({id:"b",tipo:"ricavo",categoria:"vendite",mese:"2027-12",importo:1000000})]});
  render(<CassaIndicatori piano={piano} scenario={{ prezzoPct:0,ritardoMesi:0,costiPct:0 }} onScenario={vi.fn()} conUnita />);
  expect(screen.getByText(/Il fabbisogno massimo è il disavanzo/)).toBeVisible();
  fireEvent.change(screen.getByLabelText(/Capitale iniziale disponibile/), {target:{value:"200000"}});
  expect(screen.getByText(/Fino a .*uscite/)).toHaveTextContent(/800.000.*200.000.*600.000/);
});

it("senza date delle varianti non propone un picco provvisorio", () => {
  const piano = calcolaPianoEconomico({oggi:"2026-10-30",generaleId:"G",righe:[],incassi:[],figlie:[],
    voci:[voce({id:"a",mese:"2027-01",importo:800000})],varianti:{ricavo:50000,costo:30000}});
  render(<CassaIndicatori piano={piano} scenario={{ prezzoPct:0,ritardoMesi:0,costiPct:0 }} onScenario={vi.fn()} conUnita />);
  expect(screen.getByText(/Varianti fuori calendario/)).toBeVisible();
  expect(screen.queryByText(/Picco di cassa|Mese del picco|Fabbisogno massimo/)).toBeNull();
});
