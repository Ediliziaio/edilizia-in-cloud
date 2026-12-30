import type {QuoteIvaMista} from "@/lib/orders/ivaMista";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/hooks/usePianoRateVerificato",()=>({usePianoRateVerificato:()=>({isSuccess:!mocks.pianoErrore,data:mocks.pianoErrore?undefined:mocks.pianoIncerto,isFetching:false,isPlaceholderData:false,isPending:false,refetch:async()=>({data:mocks.pianoErrore?undefined:mocks.pianoIncerto,error:mocks.pianoErrore?new Error("non disponibile"):null})})}));
import { CreaFatturaDialog } from "@/components/orders/CreaFatturaDialog";
import type { Installment } from "@/lib/orderUtils";
import { queryKeys } from "@/lib/queryKeys";
import { IMPORTI_BATTUTI, riscrivi } from "../helpers/battiTasti";

type Righe = Array<Record<string, unknown>>;
const mocks = vi.hoisted(() => ({
  pianoIncerto: false, pianoErrore: false,
  tabelle: {} as Record<string, unknown[]>,
  guaste: [] as string[],
  crea: vi.fn(),
  rpc: vi.fn(),
  collega: vi.fn(),
  anagraficaError: null as { message: string } | null,
  ricercaPerNome: vi.fn(),
  aziendaInLettura: false,
}));

vi.mock("@/integrations/supabase/client", () => {
  const costruttore = (tabella: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit", "in", "or", "is"]) q[m] = () => q;
    q.or = (...args: unknown[]) => { if (tabella === "anagrafiche_native") mocks.ricercaPerNome(...args); return q; };
    // Come PostgREST: maybeSingle con più righe è un errore, non «la prima».
    q.maybeSingle = async () => {
      if (tabella !== "anagrafiche_native") return { data: null as unknown, error: null as unknown };
      const righe = mocks.tabelle[tabella] ?? [];
      if (mocks.anagraficaError) return { data: null, error: mocks.anagraficaError };
      return righe.length > 1 ? { data: null, error: { code: "PGRST116", message: "multiple rows returned" } } : { data: righe[0] ?? null, error: null };
    };
    q.then = (ok: (v: unknown) => unknown) => ok(tabella === "anagrafiche_native" && mocks.anagraficaError ? { data: null, error: mocks.anagraficaError } : mocks.guaste.includes(tabella) ? { data: null, error: { message: "guasto di prova" } } : { data: mocks.tabelle[tabella] ?? [], error: null });
    return q;
  };
  return { supabase: { from: costruttore, rpc: (...args: unknown[]) => mocks.rpc(...args) } };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" } }) }));
vi.mock("@/hooks/useDocumentiFiscali", () => ({ useCreateDocumento: () => ({ mutateAsync: mocks.crea, isPending: false }) }));
vi.mock("@/hooks/billing/useFatturaOrdineLink", () => ({ useLinkFatturaOrdine: () => ({ mutateAsync: mocks.collega, isPending: false }) }));
vi.mock("@/hooks/useAnagraficaAzienda", () => ({ useAnagraficaAzienda: () => mocks.aziendaInLettura ? { data: undefined, isLoading: true } : { data: { iban_principale: "IT60X0542811101000000123456" }, isLoading: false } }));
vi.mock("@/hooks/useBonusFiscaliFlags", () => ({ useBonusFiscaliFlags: () => ({ bonusMultipli: false }) }));
vi.mock("@/components/fatturazione/PreviewFattura", () => ({ PreviewFattura: (): null => null }));

const apri = (installments: Installment[] = [], customerId: string | null = null, client = new QueryClient({ defaultOptions: { queries: { retry: false } } }), onApriBozza?: (id: string) => void, vatSplit?:QuoteIvaMista, totalAmount=30000, rataIniziale?: string) => render(
  <QueryClientProvider client={client}>
    <MemoryRouter>
      <CreaFatturaDialog open onOpenChange={vi.fn()} orderId="o1" orderCode="ORD-1" orderDescription="Lavori" totalAmount={totalAmount} vatRate={vatSplit ? 13.6 : 10} vatSplit={vatSplit} customerId={customerId} customerName="Mario" installments={installments} onApriBozza={onApriBozza} rataIniziale={rataIniziale} />
    </MemoryRouter>
  </QueryClientProvider>,
);
const fase = (id: string, name: string, percentuale: number, importo_venduto: number | null) => ({ id, name, status: "in_corso", percentuale, importo_venduto });
const righeCreate = () => (mocks.crea.mock.calls[0][0] as { righe: Righe }).righe;
/** Il riquadro delle fasi si apre dalla scelta già attiva. */
const apriFasi = async () => { fireEvent.click(await screen.findByRole("button", { name: "Fasi", pressed: true })); };
const creaFattura = async () => { await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Crea fattura ·/ })); }); };

beforeEach(() => {
  mocks.pianoIncerto=false; mocks.pianoErrore=false; mocks.guaste=[];
  mocks.rpc.mockImplementation(async (nome: string) => nome === 'fattura_quote_per_commessa'
    ? { data: (mocks.tabelle.documenti_fiscali ?? []).map((d: any) => ({ fattura_id:d.id, stato:'intera', importo:null as null })), error:null }
    : {error:null});
  mocks.crea.mockResolvedValue({id:"nuova-fattura"});
  mocks.collega.mockResolvedValue(undefined);
  mocks.anagraficaError = null;
  mocks.aziendaInLettura = false;
  mocks.tabelle = {
    order_work_phases: [fase("f1", "Opere murarie", 60, 20000), fase("f2", "Impianti", 0, 10000)],
    order_work_phase_voci: [
      { id: "v1", phase_id: "f1", descrizione: "Massetto", unita: "mq", quantita: 100, importo: 5000 },
      { id: "v2", phase_id: "f1", descrizione: "Tramezzi", unita: "mq", quantita: 50, importo: 15000 },
    ],
  };
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("Crea fattura: cosa fatturi", () => {
  it("con lavori maturati parte dalle fasi, mostra solo le scelte che esistono e crea una riga per fase", async () => {
    apri();
    expect(await screen.findByRole("button", { name: "Fasi", pressed: true })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "SAL" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Articoli" })).not.toBeInTheDocument();
    expect(screen.getAllByLabelText("Descrizione della riga").map((d) => (d as HTMLTextAreaElement).value)).toEqual(["Opere murarie — avanzamento lavori 60%"]);
    await apriFasi();
    expect(screen.getByLabelText("Importo da fatturare: Opere murarie")).toHaveValue("12.000,00");
    expect(screen.getByLabelText("Importo da fatturare: Impianti")).toHaveValue("0,00");
    await creaFattura();
    expect(mocks.crea.mock.calls[0][0].cliente_snapshot).toMatchObject({ ragione_sociale: "Mario" });
    expect(mocks.crea.mock.calls[0][0].anagrafica_id).toBeUndefined();
    expect(righeCreate()).toEqual([expect.objectContaining({ id: "fase:f1", prezzo_unitario: 12000, aliquota_iva: "10", descrizione: "Opere murarie — avanzamento lavori 60%" })]);
  });

  it("finché IBAN e regime dell'azienda non sono arrivati la fattura non si crea, e non si dice che l'IBAN manca", async () => {
    mocks.aziendaInLettura = true;
    apri();
    await screen.findByRole("button", { name: "Fasi", pressed: true });
    expect(screen.getByRole("button", { name: /Crea fattura ·/ })).toBeDisabled();
    expect(screen.queryByText(/Manca l'IBAN dell'azienda/)).not.toBeInTheDocument();
    cleanup();
    mocks.aziendaInLettura = false;
    apri();
    await screen.findByRole("button", { name: "Fasi", pressed: true });
    await waitFor(() => expect(screen.getByRole("button", { name: /Crea fattura ·/ })).toBeEnabled());
  });

  it("toglie il già fatturato di quella fase, letto dalle fatture", async () => {
    mocks.tabelle.fattura_ordine = [{ fattura_id: "d1", importo_associato: null }];
    mocks.tabelle.documenti_fiscali = [{ id: "d1", tipo: "fattura", stato: "emessa", righe: [{ id: "fase:f1", imponibile: 5000 }], totale_documento: 5500 }];
    apri();
    await apriFasi();
    expect(await screen.findByLabelText("Importo da fatturare: Opere murarie")).toHaveValue("7.000,00");
  });

  it("aperta la fase, in fattura vanno le sue voci del computo, ciascuna col suo importo", async () => {
    apri();
    await apriFasi();
    fireEvent.click(await screen.findByRole("button", { name: /2 voci del computo/ }));
    expect(screen.getByLabelText("Importo da fatturare: Massetto")).toHaveValue("3.000,00");
    expect(screen.getByLabelText("Importo da fatturare: Tramezzi")).toHaveValue("9.000,00");
    fireEvent.click(screen.getByLabelText("In fattura: Tramezzi"));
    await creaFattura();
    expect(righeCreate()).toEqual([expect.objectContaining({ id: "fase:f1:voce:v1", prezzo_unitario: 3000, descrizione: "Opere murarie: Massetto (100 mq) — quota del 60%" })]);
  });

  it("senza venduto scritto la fase vale la somma delle sue voci, come nel SAL", async () => {
    mocks.tabelle.order_work_phases = [fase("f1", "Opere murarie", 50, null)];
    mocks.tabelle.order_work_phase_voci = [
      { id: "v1", phase_id: "f1", descrizione: "Massetto", unita: "mq", quantita: 100, importo: 5000 },
      { id: "v2", phase_id: "f1", descrizione: "Tramezzi", unita: "mq", quantita: 50, importo: 15000 },
    ];
    apri();
    await apriFasi();
    expect(await screen.findByLabelText("Importo da fatturare: Opere murarie")).toHaveValue("10.000,00");
  });

  it("chi non riceve né il venduto né gli importi delle voci non vede proposte le fasi", async () => {
    mocks.tabelle.order_work_phases = [fase("f1", "Opere murarie", 50, null)];
    mocks.tabelle.order_work_phase_voci = [{ id: "v1", phase_id: "f1", descrizione: "Massetto", unita: "mq", quantita: 100, importo: null }];
    apri();
    await screen.findByRole("button", { name: /Crea fattura/ });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Fasi" })).not.toBeInTheDocument());
  });

  it("un importo scritto a mano vale per quella fase", async () => {
    apri();
    await apriFasi();
    fireEvent.change(await screen.findByLabelText("Importo da fatturare: Impianti"), { target: { value: "1.500,50" } });
    await creaFattura();
    expect(righeCreate().map((r) => [r.id, r.prezzo_unitario])).toEqual([["fase:f1", 12000], ["fase:f2", 1500.5]]);
  });

  it("la riga si scrive come in una fattura normale: descrizione, quantità, prezzo; vale ciò che scrivi", async () => {
    apri();
    const descrizione = await screen.findByLabelText("Descrizione della riga");
    fireEvent.change(descrizione, { target: { value: "Opere murarie, primo stato di avanzamento" } });
    fireEvent.change(screen.getByLabelText("Quantità"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Prezzo senza IVA"), { target: { value: "1.000,00" } });
    fireEvent.change(screen.getByLabelText("Aliquota IVA"), { target: { value: "22" } });
    await creaFattura();
    expect(righeCreate()).toEqual([expect.objectContaining({ id: "fase:f1", descrizione: "Opere murarie, primo stato di avanzamento", quantita: 2, prezzo_unitario: 1000, aliquota_iva: "22", imponibile: 2000 })]);
  });

  it("si aggiunge una riga vuota e senza descrizione la fattura non parte", async () => {
    apri();
    await screen.findByLabelText("Descrizione della riga");
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi riga" }));
    expect(screen.getAllByLabelText("Descrizione della riga")).toHaveLength(2);
    await creaFattura();
    expect(mocks.crea).not.toHaveBeenCalled();
    fireEvent.change(screen.getAllByLabelText("Descrizione della riga")[1], { target: { value: "Sopralluogo" } });
    fireEvent.change(screen.getAllByLabelText("Prezzo senza IVA")[1], { target: { value: "100" } });
    await creaFattura();
    expect(righeCreate().map((r) => r.descrizione)).toEqual(["Opere murarie — avanzamento lavori 60%", "Sopralluogo"]);
  });

  it("togliere una riga toglie anche la fase", async () => {
    apri();
    fireEvent.click(await screen.findByRole("button", { name: /Togli la riga: Opere murarie/ }));
    await waitFor(() => expect(screen.queryByLabelText("Descrizione della riga")).not.toBeInTheDocument());
  });

  it("commessa già fatturata per intero senza dettaglio: non ripropone i lavori e lo dice", async () => {
    mocks.tabelle.fattura_ordine = [{ fattura_id: "d1", importo_associato: null }];
    mocks.tabelle.documenti_fiscali = [{ id: "d1", tipo: "fattura", stato: "emessa", righe: [{ id: "importo-rata", imponibile: 30000 }], totale_documento: 33000 }];
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "Fasi" }));
    await screen.findByText(/in fatture o bozze senza dettaglio per fase/);
    await waitFor(() => expect(screen.getByLabelText("Importo da fatturare: Opere murarie")).toHaveValue("0,00"));
    expect(screen.getByText(/in fatture o bozze senza dettaglio per fase/)).toBeInTheDocument();
  });

  it("un SAL da fatturare viene prima di tutto, e la fattura si lega alla sua rata", async () => {
    mocks.tabelle.sal_records = [
      { id: "s1", numero_sal: 1, stato: "approvato", importo_totale: 9000, installment_id: "r1", data_emissione: "2026-10-01", sal_voci: [{ descrizione: "Opere", importo_sal: 9000 }] },
    ];
    apri([{ id: "r1", position: 1, type: "installment", label: "SAL 1", amount: 9900, is_paid: false } as unknown as Installment]);
    expect(await screen.findByRole("button", { name: "SAL", pressed: true })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: /Crea fattura ·/ })).toHaveTextContent("9.900,00"));
    await creaFattura();
    expect(righeCreate()).toEqual([expect.objectContaining({ id: "sal:s1:0", prezzo_unitario: 9000, descrizione: "SAL n. 1 — Opere" })]);
  });

  it("con una rata da fatturare parte da una riga sola, coi lavori scritti per esteso", async () => {
    apri([{ id: "r1", position: 1, type: "deposit", label: "Acconto 30%", amount: 9900, is_paid: false } as unknown as Installment]);
    expect(await screen.findByRole("button", { name: "Un importo", pressed: true })).toBeInTheDocument();
    const righe = await screen.findAllByLabelText("Descrizione della riga");
    expect(righe.map((r) => (r as HTMLTextAreaElement).value)).toEqual(["Acconto 30% — commessa n. ORD-1\nLavori"]);
    await creaFattura();
    expect(righeCreate()).toEqual([expect.objectContaining({ id: "importo-rata", prezzo_unitario: 9000, aliquota_iva: "10" })]);
  });

  it("una riga a prezzo 0 è solo testo e resta in fattura", async () => {
    apri();
    await screen.findByLabelText("Quantità");
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi riga" }));
    fireEvent.change(screen.getAllByLabelText("Descrizione della riga")[1], { target: { value: "CIG 66636856D1" } });
    await creaFattura();
    expect(righeCreate()[1]).toMatchObject({ descrizione: "CIG 66636856D1", prezzo_unitario: 0 });
  });

  it("le fatture in archivio contano nel già fatturato: la proposta si ferma al residuo del contratto", async () => {
    mocks.tabelle.invoices = [{ id: "i1", document_type: "invoice", status: "issued", subtotal: 25000 }];
    apri();
    await apriFasi();
    expect(await screen.findByLabelText("Importo da fatturare: Opere murarie")).toHaveValue("5.000,00");
    expect(screen.getByText(/in fatture o bozze senza dettaglio per fase/)).toHaveTextContent("25.000,00");
  });

  it("una rata già fatturata apre il documento esistente, senza consentire una seconda fattura", async () => {
    const rate = [
      { id: "r1", position: 1, type: "deposit", label: "Acconto", amount: 9900, is_paid: false, documento_fiscale_id: "d1", fattura: { id: "d1", numero: "FT-7", stato: "emessa" } },
      { id: "r2", position: 2, type: "balance", label: "Saldo", amount: 1100, is_paid: false },
    ] as unknown as Installment[];
    apri(rate);
    expect(await screen.findByRole("button", { name: /Saldo/ })).toBeInTheDocument();
    const acconto = screen.getByRole("button", { name: /Acconto.*FT-7/ });
    await waitFor(() => expect(screen.getAllByLabelText("Descrizione della riga")[0]).toHaveValue("Saldo — commessa n. ORD-1\nLavori"));
    fireEvent.click(acconto);
    expect(screen.getByText(/già fatturata con FT-7/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Crea fattura ·/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Apri fattura" }));
    expect(mocks.crea).not.toHaveBeenCalled();
  });

  it("una fattura con il piano 30/30/40 salva tre scadenze senza registrare incassi", async () => {
    const onApriBozza = vi.fn();
    apri([{ id: "r1", position: 1, type: "deposit", label: "Acconto 30%", amount: 9900, is_paid: false }], null, undefined, onApriBozza);
    expect(await screen.findByLabelText("Descrizione della riga")).toHaveValue("Acconto 30% — commessa n. ORD-1\nLavori");
    fireEvent.click(screen.getByRole("button", { name: "Nessuna rata" }));
    expect(screen.getByLabelText("Descrizione della riga")).toHaveValue("Lavori — commessa n. ORD-1\nLavori");
    fireEvent.change(screen.getByLabelText("Prezzo senza IVA"), { target: { value: "12.000,01" } });
    const pagamento = screen.getByText("Pagamento", { exact: true }).closest("summary");
    expect(pagamento).toBeInTheDocument();
    fireEvent.click(pagamento!);
    fireEvent.click(screen.getByRole("button", { name: "30% / 30% / 40%" }));
    expect(mocks.crea).not.toHaveBeenCalled();
    await creaFattura();
    await waitFor(() => expect(onApriBozza).toHaveBeenCalledWith("nuova-fattura"));
    expect(mocks.crea).toHaveBeenCalledTimes(1);
    const bozza = mocks.crea.mock.calls[0][0];
    expect(bozza.scadenze_pagamento).toEqual([
      expect.objectContaining({ numero_rata: 1, importo: 3960, pagato: false }),
      expect.objectContaining({ numero_rata: 2, importo: 3960.01, pagato: false }),
      expect.objectContaining({ numero_rata: 3, importo: 5280, pagato: false }),
    ]);
    const dateScadenze = bozza.scadenze_pagamento.map((rata: { data_scadenza: string }) => rata.data_scadenza);
    expect(bozza.data_scadenza).toBe(dateScadenze[0]);
    expect(Date.parse(dateScadenze[2]) - Date.parse(dateScadenze[0])).toBe(60 * 86_400_000);
    expect(mocks.collega).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).not.toHaveBeenCalledWith('collega_rata_fattura', expect.anything());
  });

  it("le righe delle fasi non vengono da chi non vede gli importi", async () => {
    mocks.tabelle.order_work_phases = [fase("f1", "Opere murarie", 60, null as unknown as number)];
    apri();
    expect(await screen.findByRole("button", { name: "Un importo", pressed: true })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Fasi" })).not.toBeInTheDocument();
  });
});

it("CHECK-57: una lettura fallita blocca la bozza e non cerca un omonimo", async () => {
  mocks.anagraficaError = { message: "Lettura non disponibile" };
  apri([], "cliente-demo");
  expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile verificare l’anagrafica");
  expect(screen.getByRole("button", { name: /Crea fattura ·/ })).toBeDisabled();
  expect(mocks.ricercaPerNome).not.toHaveBeenCalled();
  expect(mocks.crea).not.toHaveBeenCalled();
});
it("CHECK-57: un cliente senza anagrafica collegata non viene abbinato per nome", async () => {
  apri([], "cliente-demo");
  await screen.findByText(/Anagrafica fiscale non collegata/);
  await screen.findByLabelText("Descrizione della riga");
  await creaFattura();
  expect(mocks.crea.mock.calls[0][0].cliente_snapshot.ragione_sociale).toBe("Mario");
  expect(mocks.crea.mock.calls[0][0].anagrafica_id).toBeUndefined();
  expect(mocks.ricercaPerNome).not.toHaveBeenCalled();
});

describe("Crea fattura dalle lavorazioni di una commessa scontata (30/12/2026)", () => {
  // Fasi per 30.000 €, contratto 27.000 €: sconto del 10%.
  const apriScontata = () => apri([], null, undefined, undefined, undefined, 27000);
  const documento = (righe: Righe) => {
    mocks.tabelle.fattura_ordine = [{ fattura_id: "d1", importo_associato: null }];
    mocks.tabelle.documenti_fiscali = [{ id: "d1", tipo: "fattura", stato: "emessa", righe, totale_documento: 1 }];
  };
  const finite = () => { mocks.tabelle.order_work_phases = [fase("f1", "Opere murarie", 100, 20000), fase("f2", "Impianti", 100, 10000)]; };

  it("propone gli importi scontati, lo dice, e la fattura esce così", async () => {
    apriScontata();
    await apriFasi();
    expect(screen.getByLabelText("Importo da fatturare: Opere murarie")).toHaveValue("10.800,00");
    expect(screen.getByText(/gli importi sono già ridotti/)).toHaveTextContent(/30.000,00.*27.000,00/);
    expect(screen.queryByText(/controlla il venduto delle fasi/)).toBeNull();
    await creaFattura();
    expect(righeCreate()).toEqual([expect.objectContaining({ id: "fase:f1", prezzo_unitario: 10800, aliquota_iva: "10" })]);
  });

  it("aperta la fase, le voci sono scontate una volta sola e la quota resta quella dei lavori", async () => {
    apriScontata();
    await apriFasi();
    fireEvent.click(await screen.findByRole("button", { name: /2 voci del computo/ }));
    expect(screen.getByLabelText("Importo da fatturare: Massetto")).toHaveValue("2.700,00");
    expect(screen.getByLabelText("Importo da fatturare: Tramezzi")).toHaveValue("8.100,00");
    await creaFattura();
    expect(righeCreate()[0]).toMatchObject({ prezzo_unitario: 2700, descrizione: "Opere murarie: Massetto (100 mq) — quota del 60%" });
  });

  it("a fine lavori il saldo chiude al contratto, anche se la prima fattura era uscita a prezzo pieno", async () => {
    finite();
    documento([{ id: "fase:f1", imponibile: 10800 }]);
    apriScontata();
    await apriFasi();
    expect(await screen.findByLabelText("Importo da fatturare: Opere murarie")).toHaveValue("7.200,00");
    expect(screen.getByLabelText("Importo da fatturare: Impianti")).toHaveValue("9.000,00");
    cleanup();
    documento([{ id: "fase:f1", imponibile: 20000 }]);
    apriScontata();
    await apriFasi();
    expect(await screen.findByLabelText("Importo da fatturare: Opere murarie")).toHaveValue("0,00");
    expect(screen.getByLabelText("Importo da fatturare: Impianti")).toHaveValue("7.000,00");
  });

  it("un acconto e una fattura con la riga «Sconto» contano per quello che valgono", async () => {
    finite();
    documento([{ id: "acconto", imponibile: 7000 }, { id: "sconto-contratto-10", imponibile: -1000 }]);
    apriScontata();
    await apriFasi();
    expect(await screen.findByLabelText("Importo da fatturare: Opere murarie")).toHaveValue("18.000,00");
    expect(screen.getByLabelText("Importo da fatturare: Impianti")).toHaveValue("3.000,00");
  });

  it("i lavori extra restano al loro prezzo", async () => {
    finite();
    mocks.tabelle.order_work_phase_voci = [{ id: "vx", phase_id: "f2", descrizione: "Extra", unita: "a corpo", quantita: 1, importo: 10000, origine: "variante" }];
    apriScontata();
    await apriFasi();
    expect(await screen.findByLabelText("Importo da fatturare: Opere murarie")).toHaveValue("17.000,00");
    expect(screen.getByLabelText("Importo da fatturare: Impianti")).toHaveValue("10.000,00");
  });

  it("con un SAL già emesso usa gli importi di quel verbale", async () => {
    finite();
    mocks.tabelle.sal_records = [{ id: "s1", numero_sal: 1, stato: "emesso", importo_totale: 0, installment_id: null, data_emissione: "2026-12-01", sal_certificati: null, sal_voci: [
      { id: "a", descrizione: "Opere murarie", importo_sal: 0, importo_contrattuale: 19000, percentuale_avanzamento: 0, fase_id: "f1" },
      { id: "b", descrizione: "Impianti", importo_sal: 0, importo_contrattuale: 8000, percentuale_avanzamento: 0, fase_id: "f2" }] }];
    apriScontata();
    await apriFasi();
    expect(await screen.findByLabelText("Importo da fatturare: Opere murarie")).toHaveValue("19.000,00");
    expect(screen.getByLabelText("Importo da fatturare: Impianti")).toHaveValue("8.000,00");
  });
});

describe("un cliente con due schede fiscali", () => {
  const scheda = (id: string, altro: Record<string, unknown> = {}) => ({
    id, attivo: true, created_at: `2026-0${id.length}-01T00:00:00Z`, tipo_cliente: "B2B", ragione_sociale: "Rossi Srl",
    partita_iva: "01234567890", codice_sdi: "ABCDEFG", indirizzo_comune: "Milano", ...altro,
  });
  const pulsante = () => screen.getByRole("button", { name: /Crea fattura ·/ });

  it("uguali nei dati fiscali: si crea, con la prima", async () => {
    mocks.tabelle.anagrafiche_native = [scheda("a"), scheda("bb", { ragione_sociale: " ROSSI  srl", codice_sdi: "abcdefg" })];
    apri([], "cliente-demo");
    await screen.findByLabelText("Descrizione della riga");
    await waitFor(() => expect(pulsante()).toBeEnabled());
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    await creaFattura();
    expect(mocks.crea.mock.calls[0][0].anagrafica_id).toBe("a");
  });

  it("una attiva e una no: vale l'attiva, senza chiedere niente", async () => {
    mocks.tabelle.anagrafiche_native = [scheda("a", { attivo: false, partita_iva: "99999999999" }), scheda("bb")];
    apri([], "cliente-demo");
    await screen.findByLabelText("Descrizione della riga");
    await waitFor(() => expect(pulsante()).toBeEnabled());
    await creaFattura();
    expect(mocks.crea.mock.calls[0][0].anagrafica_id).toBe("bb");
  });

  it("con dati diversi non si crea finché la persona non sceglie, e vale la sua scelta", async () => {
    mocks.tabelle.anagrafiche_native = [scheda("a"), scheda("bb", { partita_iva: "09876543210" })];
    apri([], "cliente-demo");
    const seconda = await screen.findByRole("radio", { name: /09876543210/ });
    await screen.findByLabelText("Descrizione della riga");
    expect(pulsante()).toBeDisabled();
    fireEvent.click(seconda);
    await waitFor(() => expect(pulsante()).toBeEnabled());
    await creaFattura();
    expect(mocks.crea.mock.calls[0][0].anagrafica_id).toBe("bb");
    expect(mocks.crea.mock.calls[0][0].cliente_snapshot).toMatchObject({ partita_iva: "09876543210" });
    expect(mocks.ricercaPerNome).not.toHaveBeenCalled();
  });
});

it("CHECK-79: distingue una bozza dal fatturato emesso senza riproporre la quota", async () => {
  mocks.tabelle.fattura_ordine = [{ fattura_id: "d1", importo_associato: null }];
  mocks.tabelle.documenti_fiscali = [{ id: "d1", tipo: "fattura", stato: "bozza", righe: [{ id: "importo-rata", imponibile: 30000 }], totale_documento: 33000 }];
  apri();
  fireEvent.click(await screen.findByRole("button", { name: "Fasi" }));
  expect(await screen.findByText(/non sono fatturato emesso/)).toHaveTextContent("30.000,00");
  await waitFor(() => expect(screen.getByLabelText("Importo da fatturare: Opere murarie")).toHaveValue("0,00"));
});


it("il doppio clic attende anche il collegamento alla commessa e crea una sola bozza", async () => {
  let completa!: () => void;
  mocks.collega.mockImplementationOnce(() => new Promise<void>(resolve => { completa = resolve; }));
  apri();
  await screen.findByLabelText("Descrizione della riga");
  const button = screen.getByRole("button", {name:/Crea fattura ·/});
  fireEvent.click(button); fireEvent.click(button);
  await waitFor(() => expect(mocks.collega).toHaveBeenCalledTimes(1));
  expect(mocks.crea).toHaveBeenCalledTimes(1);
  expect(button).toBeDisabled();
  expect(mocks.crea.mock.calls[0][0]).toMatchObject({ordine_id:"o1"});
  completa();
  await waitFor(() => expect(button).not.toBeDisabled());
});


describe("Crea fattura dalla riga di una rata", () => {
  const rate = [
    { id: "r1", position: 0, type: "deposit", label: "Acconto", amount: 9900, is_paid: false },
    { id: "r2", position: 1, type: "balance", label: "Saldo lavori", amount: 3300, is_paid: false },
  ] as unknown as Installment[];

  it("parte dalla rata cliccata, non dalla prima e non dalle fasi maturate", async () => {
    apri(rate, null, undefined, undefined, undefined, undefined, "r2");
    expect(await screen.findByRole("button", { name: "Un importo", pressed: true })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: /Crea fattura ·/ })).toHaveTextContent("3.300,00"));
    await creaFattura();
    expect(righeCreate()).toEqual([expect.objectContaining({ id: "importo-rata", prezzo_unitario: 3000, descrizione: "Saldo lavori — commessa n. ORD-1\nLavori" })]);
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("collega_rata_fattura", { p_rata_id: "r2", p_documento_id: "nuova-fattura" }));
  });

  // 23/12/2026: chi fattura ma non vede gli importi riceve le rate senza cifra. «0,00 €» era un numero inventato.
  it("una rata di cui non si può leggere l'importo mostra il nome, mai «0,00 €»", async () => {
    apri(rate.map((r) => ({ ...r, amount: null as number | null })) as unknown as Installment[], null, undefined, undefined, undefined, 0);
    expect(await screen.findByRole("button", { name: "Acconto", pressed: true })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Saldo lavori", pressed: false })).toBeInTheDocument();
    expect(screen.queryByText(/rata prevista|^Contratto/)).toBeNull();
  });

  it("se la rata è quella di un SAL si parte dal suo SAL, anche se ce n'è uno più vecchio", async () => {
    mocks.tabelle.sal_records = [
      { id: "s2", numero_sal: 2, stato: "approvato", importo_totale: 12000, installment_id: "r2", sal_voci: [{ descrizione: "Opere", importo_sal: 12000 }] },
      { id: "s1", numero_sal: 1, stato: "approvato", importo_totale: 9000, installment_id: "r1", sal_voci: [{ descrizione: "Opere", importo_sal: 9000 }] },
    ];
    apri(rate, null, undefined, undefined, undefined, undefined, "r2");
    expect(await screen.findByRole("button", { name: "SAL", pressed: true })).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByLabelText("Descrizione della riga").map((d) => (d as HTMLTextAreaElement).value).join(" ")).toContain("SAL n. 2"));
  });
});

it("SAL successivo: fattura soltanto la quota nuova e la collega alla commessa e alla rata esistenti", async () => {
  mocks.tabelle.sal_records = [
    {id:"s1",numero_sal:1,stato:"approvato",importo_totale:400,installment_id:"r1",sal_voci:[{descrizione:"Opere",importo_sal:400}]},
    {id:"s2",numero_sal:2,stato:"approvato",importo_totale:1000,installment_id:"r2",sal_voci:[{descrizione:"Opere",importo_sal:1000}]},
  ];
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const chiaveRate = [...queryKeys.orders.installments("o1"), "quote-v1"];
  client.setQueryData(chiaveRate, [{ id: "r2", documento_fiscale_id: null }]);
  apri([{id:"r1",position:0,type:"deposit",label:"SAL 1",amount:440,is_paid:true,documento_fiscale_id:"precedente"}, {id:"r2",position:1,type:"balance",label:"SAL 2",amount:660,is_paid:false}], null, client);
  await screen.findByRole("button",{name:"SAL",pressed:true});
  await waitFor(()=>expect(screen.getByRole("button",{name:/Crea fattura ·/})).toHaveTextContent("660,00"));
  await creaFattura();
  await waitFor(()=>expect(mocks.rpc).toHaveBeenCalledWith("collega_rata_fattura",{p_rata_id:"r2",p_documento_id:"nuova-fattura"}));
  expect(client.getQueryState(chiaveRate)?.isInvalidated).toBe(true);
  expect(righeCreate()).toEqual([expect.objectContaining({id:"sal:s2:0",prezzo_unitario:600})]);
  expect(mocks.collega).toHaveBeenCalledWith({fatturaId:"nuova-fattura",ordineId:"o1",companyId:"c1",importoAssociato:undefined});
  expect(mocks.crea).toHaveBeenCalledTimes(1);
});

it("se la rata non si collega, la quota passa ancora dal collegamento alla commessa", async () => {
  mocks.rpc.mockImplementation(async (nome: string) => nome === "fattura_quote_per_commessa" ? { data: [], error: null } : { error: nome === "collega_rata_fattura" ? { message: "rifiutata" } : null });
  mocks.tabelle.sal_records = [{ id: "s2", numero_sal: 2, stato: "approvato", importo_totale: 1000, installment_id: "r2", sal_voci: [{ descrizione: "Opere", importo_sal: 1000 }] }];
  apri([{ id: "r2", position: 1, type: "balance", label: "SAL 2", amount: 660, is_paid: false }]);
  await screen.findByRole("button", { name: "SAL", pressed: true });
  await waitFor(() => expect(screen.getByRole("button", { name: /Crea fattura ·/ })).toHaveTextContent("1.100,00"));
  await creaFattura();
  await waitFor(() => expect(mocks.collega).toHaveBeenCalledWith(expect.objectContaining({ importoAssociato: 1100 })));
});

it("scegliere un'altra rata SAL compila il suo verbale e mantiene chiaro il passaggio all'importo manuale", async () => {
  mocks.tabelle.sal_records = [
    { id: "s1", numero_sal: 1, stato: "emesso", importo_totale: 400, installment_id: "r1", sal_voci: [{ descrizione: "Opere", importo_sal: 400 }] },
    { id: "s2", numero_sal: 2, stato: "emesso", importo_totale: 1000, installment_id: "r2",
      sal_certificati: { netto: 500 }, sal_voci: [{ descrizione: "Opere", importo_sal: 1000 }] },
  ];
  apri([
    { id: "r1", position: 0, type: "deposit", label: "SAL 1", amount: 440, is_paid: false },
    { id: "r2", position: 1, type: "balance", label: "SAL 2", amount: 550, is_paid: false },
  ]);
  await screen.findByRole("button", { name: "SAL", pressed: true });
  const rata = screen.getByRole("button", { name: /^SAL 2 550,00/ });
  fireEvent.click(rata);
  expect(rata).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "SAL", pressed: true })).toBeVisible();
  expect(screen.getByLabelText("Riepilogo della bozza")).toHaveTextContent("Verbale SAL n. 2");
  expect(screen.getByLabelText("Descrizione della riga")).toHaveValue("Certificato di pagamento n. 2 — SAL n. 2");
  expect(screen.getByRole("button", { name: /Crea fattura · 550,00/ })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Un importo" }));
  expect(rata).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: /Crea fattura · 550,00/ })).toBeEnabled();
  expect(mocks.crea).not.toHaveBeenCalled();
});

it('una garanzia già compresa nella fattura completa non propone un’altra fattura di svincolo', async()=>{
 mocks.tabelle.ritenute_garanzia=[{id:'garanzia',importo:100,note:'Già compresa nella fattura unica'}];
 mocks.tabelle.fattura_ordine=[{fattura_id:'full',importo_associato:null}];
 mocks.tabelle.documenti_fiscali=[{id:'full',tipo:'fattura',stato:'emessa',righe:[{id:'importo-rata',imponibile:30000}],totale_documento:33000}];
 apri();
 fireEvent.click(await screen.findByRole('button',{name:'Fasi'}));
 await screen.findByText(/in fatture o bozze senza dettaglio per fase/);
 await waitFor(()=>expect(screen.getByLabelText('Importo da fatturare: Opere murarie')).toHaveValue('0,00'));
 fireEvent.click(await screen.findByRole('button',{name:'Un importo'}));
 await screen.findByLabelText('Importo IVA inclusa');
 expect(screen.queryByRole('button',{name:'Fattura lo svincolo'})).toBeNull();
 expect(mocks.crea).not.toHaveBeenCalled();
});


describe("fattura da contratto con IVA mista",()=>{
  const split:QuoteIvaMista={mode:"net",amount10:"7000",amount22:"3000"};
  it("crea due righe con le aliquote effettive e il totale della rata",async()=>{
    apri([{id:"r1",position:0,type:"deposit",label:"Acconto",amount:5680,is_paid:false}],null,undefined,undefined,split,10000);
    await screen.findByRole("button",{name:"Un importo",pressed:true});
    await waitFor(()=>expect(screen.getAllByLabelText("Aliquota IVA")).toHaveLength(2));
    await creaFattura();
    expect(righeCreate()).toEqual([expect.objectContaining({aliquota_iva:"10",prezzo_unitario:3500}),expect.objectContaining({aliquota_iva:"22",prezzo_unitario:1500})]);
    expect(mocks.crea.mock.calls[0][0]).toMatchObject({iva_totale:680,totale_documento:5680});
  });
  it("blocca l’aliquota media su una fase finché l’utente non conferma le aliquote delle righe",async()=>{
    apri([],null,undefined,undefined,split,10000);
    await screen.findByRole("button",{name:"Fasi",pressed:true});
    await creaFattura();
    expect(mocks.crea).not.toHaveBeenCalled();
    for(const input of screen.getAllByLabelText("Aliquota IVA")) fireEvent.change(input,{target:{value:"10"}});
    await creaFattura();expect(mocks.crea).toHaveBeenCalledOnce();
  });
  it("eliminare una quota mantiene l’altra riga",async()=>{
    apri([{id:"r1",position:0,type:"deposit",label:"Acconto",amount:5680,is_paid:false}],null,undefined,undefined,split,10000);
    await waitFor(()=>expect(screen.getAllByLabelText("Aliquota IVA")).toHaveLength(2));
    fireEvent.click(screen.getAllByRole("button",{name:/Togli la riga:/})[0]);
    expect(screen.getAllByLabelText("Aliquota IVA")).toHaveLength(1);
    await creaFattura();expect(righeCreate()).toEqual([expect.objectContaining({aliquota_iva:"22"})]);
  });
});

it('non propone nuove fatture quando una fattura condivisa ha quota incerta', async () => {
 mocks.tabelle.fattura_ordine=[{fattura_id:'f-incerta',importo_associato:null}];
 mocks.tabelle.documenti_fiscali=[{id:'f-incerta',tipo:'fattura',stato:'emessa',righe:[],totale_documento:1000}];
 mocks.rpc.mockImplementation(async (nome:string)=>nome==='fattura_quote_per_commessa'
  ? {data:[{fattura_id:'f-incerta',stato:'da_verificare',importo:null}],error:null} : {error:null});
 apri();
 expect(await screen.findByText(/Non riesco a verificare le fatture già collegate/)).toBeInTheDocument();
 expect(screen.getByRole('button',{name:/Crea fattura ·/})).toBeDisabled();
 expect(mocks.crea).not.toHaveBeenCalled();
});

it('non deduce fasi da una quota parziale senza sapere quali righe appartengono alla commessa', async () => {
 mocks.tabelle.fattura_ordine=[{fattura_id:'f-parziale',importo_associato:500}];
 mocks.tabelle.documenti_fiscali=[{id:'f-parziale',tipo:'fattura',stato:'emessa',righe:[{id:'fase:f1',imponibile:1000}],totale_documento:1100}];
 mocks.rpc.mockImplementation(async (nome:string)=>nome==='fattura_quote_per_commessa'
  ? {data:[{fattura_id:'f-parziale',stato:'quota',importo:500}],error:null} : {error:null});
 apri();
 expect(await screen.findByText(/Non riesco a verificare le fatture già collegate/)).toBeInTheDocument();
 expect(screen.getByRole('button',{name:/Crea fattura ·/})).toBeDisabled();
});

it('non crea una nuova fattura se una fattura già attribuita è omessa dalla RLS', async () => {
 mocks.rpc.mockImplementation(async (nome:string)=>nome==='fattura_quote_per_commessa'
  ? {data:[{fattura_id:'riservata',stato:'intera',importo:null}],error:null} : {error:null});
 apri();
 expect(await screen.findByText(/Non riesco a verificare le fatture già collegate/)).toBeInTheDocument();
 expect(screen.getByRole('button',{name:/Crea fattura ·/})).toBeDisabled();
 expect(screen.queryByText(/riservata/)).toBeNull();
});


it.each(['incerto','errore'])('non crea fatture quando il piano rate è %s',async(stato)=>{
 mocks.pianoIncerto=stato==='incerto';mocks.pianoErrore=stato==='errore';
 apri();
 expect(await screen.findByRole('alert')).toHaveTextContent('Il piano rate è da verificare');
 expect(screen.getByRole('button',{name:/Crea fattura ·/})).toBeDisabled();
 expect(mocks.crea).not.toHaveBeenCalled();
});

// Le rate sulla commessa non si sono lette (22/12/2026): la fattura nasceva senza la sua rata, sugli importi vecchi dell'ordine.
it('coi SAL non letti la rata di un verbale non si fattura a importo: la finestra si ferma e lo dice',async()=>{
 mocks.guaste=['sal_records'];
 apri([{id:'r1',position:0,label:'SAL 1',type:'deposit',amount:11000,is_paid:false}]);
 expect(await screen.findByText('Non riesco a leggere i SAL della commessa: chiudi e riapri la finestra prima di creare la fattura.')).toBeInTheDocument();
 const crea=screen.getByRole('button',{name:/Crea fattura ·/});
 expect(crea).toBeDisabled();
 fireEvent.click(crea);
 expect(mocks.crea).not.toHaveBeenCalled();
});
it.each([['errore',true],['in_caricamento',false]] as const)('con le rate «%s» la fattura non si crea',async(statoRate,avvisa)=>{
 render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter>
  <CreaFatturaDialog open onOpenChange={vi.fn()} orderId="o1" orderCode="ORD-1" orderDescription="Lavori" totalAmount={30000} vatRate={10} customerId={null} customerName="Rossi" installments={[]} statoRate={statoRate} />
 </MemoryRouter></QueryClientProvider>);
 // Il resto è arrivato: se il comando è spento, è per le rate.
 await screen.findByRole('button',{name:'Fasi',pressed:true});
 expect(screen.getByRole('button',{name:/Crea fattura ·/})).toBeDisabled();
 if(avvisa) expect(await screen.findByRole('alert')).toHaveTextContent('Il piano rate è da verificare');
 else expect(screen.queryByRole('alert')).toBeNull();
});

// Battuti un tasto alla volta (23/12/2026): «1.250» faceva una riga da 1,25 €, e «12o» toglieva la riga dalla
// fattura senza dirlo.
describe("Crea fattura: i numeri scritti a mano", () => {
  /** Per etichetta, o per id quando la stessa etichetta sta anche sulle righe. */
  const campo = (nome: string | RegExp) => typeof nome === "string" && nome.startsWith("#")
    ? document.querySelector<HTMLInputElement>(nome)! : screen.getByLabelText<HTMLInputElement>(nome);
  const dalleFasi = async () => { apri([], null, undefined, undefined, undefined, 40000); await apriFasi(); };
  const dalleVoci = async () => { await dalleFasi(); fireEvent.click(await screen.findByRole("button", { name: /2 voci del computo/ })); };
  const daUnImporto = async () => {
    apri([{ id: "r1", position: 1, type: "deposit", label: "Acconto 30%", amount: 9900, is_paid: false }] as unknown as Installment[]);
    fireEvent.click(await screen.findByRole("button", { name: "Un importo", pressed: true }));
  };
  const dagliArticoli = async () => {
    mocks.tabelle.order_work_phases = [];
    mocks.tabelle.order_items = [{ id: "a1", name: "Finestra", description: null, quantity: 1, unita_misura: "pz", unit_price: 1000, vat_rate: 10, discount_percent: 0, position: 0 }];
    apri();
    fireEvent.click(await screen.findByRole("button", { name: "Articoli" }));
  };
  const conLaTrattenuta = async () => { apri(); fireEvent.click(await screen.findByLabelText(/^Trattenuta a garanzia/)); };
  const documento = () => mocks.crea.mock.calls[0]?.[0];
  const riga = (id: string) => (documento()?.righe as Righe | undefined)?.find((r) => r.id === id);

  it.each(IMPORTI_BATTUTI)("prezzo della riga: «%s» vale %s", async (scritto, letto) => {
    apri();
    await screen.findByLabelText("Prezzo senza IVA");
    riscrivi(campo("Prezzo senza IVA"), scritto);
    expect(campo("Prezzo senza IVA")).toHaveValue(scritto);
    await creaFattura();
    expect(riga("fase:f1")?.prezzo_unitario).toBe(letto);
  });

  const CAMPI: Array<[nome: string, campo: string | RegExp, apri: () => Promise<void>, scritto: string, salvato: () => unknown, letto: unknown]> = [
    ["quantità della riga", "Quantità", async () => { apri(); await screen.findByLabelText("Quantità"); }, "1.250", () => riga("fase:f1")?.quantita, 1250],
    ["IVA della riga", "Aliquota IVA", async () => { apri(); await screen.findByLabelText("Aliquota IVA"); }, "4", () => riga("fase:f1")?.aliquota_iva, "4"],
    ["fase", "Importo da fatturare: Impianti", dalleFasi, "1.250", () => riga("fase:f2")?.prezzo_unitario, 1250],
    ["voce del computo", "Importo da fatturare: Massetto", dalleVoci, "1.250", () => riga("fase:f1:voce:v1")?.prezzo_unitario, 1250],
    ["fuori dalle fasi", "Importo da fatturare fuori dalle fasi", dalleFasi, "1.250", () => riga("fuori-fasi")?.prezzo_unitario, 1250],
    ["importo IVA inclusa", "Importo IVA inclusa", daUnImporto, "1.250", () => documento()?.totale_documento, 1250],
    ["percentuale del contratto", "% del contratto", daUnImporto, "12,5", () => documento()?.totale_documento, 4125],
    ["IVA dell'importo", "#fatt-imp-iva", daUnImporto, "4", () => riga("importo-rata")?.aliquota_iva, "4"],
    ["quota degli articoli", /^Quota/, dagliArticoli, "12,5", () => riga("a1")?.prezzo_unitario, 125],
    ["percentuale trattenuta", /^Percentuale/, conLaTrattenuta, "2,5", () => (documento()?.righe as Righe | undefined)?.at(-1)?.prezzo_unitario, -300],
    ["beni significativi", /^Valore dei beni significativi/, async () => { apri(); await screen.findByLabelText("Prezzo senza IVA"); }, "1.250",
      () => /1\.250,00/.test(JSON.stringify(documento()?.causale)), true],
  ];
  describe.each(CAMPI)("%s", (_nome, etichetta, apriIlCampo, scritto, salvato, letto) => {
    it(`«${scritto}» arriva in fattura`, async () => {
      await apriIlCampo();
      riscrivi(campo(etichetta), scritto);
      expect(campo(etichetta)).toHaveValue(scritto);
      await creaFattura();
      expect(salvato()).toEqual(letto);
    });

    it("«12o» resta nel campo col motivo, anche uscendo, e la fattura non parte", async () => {
      await apriIlCampo();
      riscrivi(campo(etichetta), "12o");
      fireEvent.blur(campo(etichetta));
      expect(campo(etichetta)).toHaveValue("12o");
      expect(campo(etichetta)).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByText("Numero non valido")).toBeInTheDocument();
      await creaFattura();
      expect(mocks.crea).not.toHaveBeenCalled();
    });
  });

  it("quello che non si legge non si nasconde: il riquadro resta aperto finché non lo si corregge", async () => {
    await daUnImporto();
    riscrivi(campo("Importo IVA inclusa"), "12o");
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi riga" }));
    fireEvent.click(screen.getByRole("button", { name: "Un importo" }));
    expect(campo("Importo IVA inclusa")).toHaveValue("12o");
    riscrivi(campo("Importo IVA inclusa"), "550");
    expect(screen.queryByText("Numero non valido")).toBeNull();
  });

  it("senza rate il riquadro è già aperto, e la prima cifra non lo chiude mentre si scrive", async () => {
    mocks.tabelle.order_work_phases = [];
    apri();
    await screen.findByLabelText("Importo IVA inclusa");
    riscrivi(campo("Importo IVA inclusa"), "1.250");
    expect(campo("Importo IVA inclusa")).toHaveValue("1.250");
  });

  it("un campo che non conta più non ferma la fattura", async () => {
    await dalleFasi();
    riscrivi(campo("Importo da fatturare: Impianti"), "12o");
    fireEvent.click(screen.getByLabelText("In fattura: Impianti"));
    await creaFattura();
    expect(righeCreate().map((r) => r.id)).toEqual(["fase:f1"]);
  });

  it("uno sconto in negativo resta un prezzo valido", async () => {
    apri();
    await screen.findByLabelText("Prezzo senza IVA");
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi riga" }));
    fireEvent.change(screen.getAllByLabelText("Descrizione della riga")[1], { target: { value: "Sconto" } });
    riscrivi(screen.getAllByLabelText("Prezzo senza IVA")[1], "-1.250");
    expect(screen.queryByText("Numero non valido")).toBeNull();
    await creaFattura();
    expect(righeCreate()[1].prezzo_unitario).toBe(-1250);
  });
});
