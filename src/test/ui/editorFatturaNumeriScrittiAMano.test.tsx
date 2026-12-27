/**
 * L'editor della fattura legge i numeri come si scrivono in Italia (23/12/2026).
 *
 * Quantità, prezzi, sconti, rate, aliquote, bollo e arrotondamento erano campi `type="number"`: battendo «1.250» il
 * browser svuotava il campo al punto e arrivava 250, «15.000» arrivava 0 e «1.250,50» arrivava 250,5. La bozza si
 * salva da sola dopo due secondi: il numero sbagliato entrava nella fattura senza che nessuno premesse niente.
 *
 * Le sezioni e lo stato sono quelli veri: si batte un tasto alla volta e si guarda cosa arriva alla scrittura.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentoFiscale } from "@/types/fatturazione";
import { battiTasti, IMPORTI_BATTUTI, riscrivi } from "../helpers/battiTasti";

const m = vi.hoisted(() => ({
  doc: undefined as unknown,
  salva: vi.fn(), fermato: vi.fn(), emetti: vi.fn(), converti: vi.fn(), pdf: vi.fn(),
  errore: vi.fn(), successo: vi.fn(),
  nessuno: [] as unknown[],
  vuoto: (): null => null,
}));

vi.mock("@/hooks/useArticoliNative", () => ({ useArticoliNative: () => ({ data: m.nessuno }) }));
vi.mock("@/hooks/useAnagraficaAzienda", () => ({ useAnagraficaAzienda: (): { data: null } => ({ data: null }) }));
vi.mock("@/hooks/useDocumentiFiscali", () => ({
  useDocumentoFiscale: () => ({ data: m.doc, isLoading: false }),
  useCreateDocumento: () => ({ mutate: vi.fn() }),
  useDuplicaDocumentoBozza: () => ({ mutate: vi.fn(), mutateAsync: vi.fn() }),
  useUpdateDocumento: () => ({ mutateAsync: m.salva, isPending: false }),
  useEmittiDocumento: () => ({ mutate: m.emetti, isPending: false }),
  useDeleteDocumento: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: (): { effectiveCompany: null } => ({ effectiveCompany: null }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: async () => ({ error: null as unknown }) } }));
vi.mock("@/hooks/useContestoControlliPa", () => ({ useContestoControlliPa: (): undefined => undefined }));
vi.mock("@/hooks/useInvioSdi", () => ({
  useInvioSdi: () => ({ isPending: false, mutate: vi.fn() }),
  useAggiornaStatoSdi: () => ({ isPending: false, mutate: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast: { success: m.successo, error: m.errore, info: vi.fn() } }));
vi.mock("@/lib/fatturazione/generatePDF", () => ({ downloadNativePDF: m.pdf }));
vi.mock("@/lib/fatturazione/proforma", async (originale) => ({
  ...(await originale<typeof import("@/lib/fatturazione/proforma")>()), convertiProformaInFattura: m.converti,
}));
vi.mock("@/components/fatturazione/AllegatiFattura", () => ({ AllegatiFattura: m.vuoto }));
vi.mock("@/pages/azienda/fatturazione/editor/EditorClienteSection", () => ({ EditorClienteSection: m.vuoto }));
vi.mock("@/pages/azienda/fatturazione/editor/EditorDatiDocumento", () => ({ EditorDatiDocumento: m.vuoto }));
vi.mock("@/pages/azienda/fatturazione/editor/EditorOrdineSection", () => ({ EditorOrdineSection: m.vuoto }));
vi.mock("@/pages/azienda/fatturazione/editor/RipartizioneFatturaCommesse", () => ({ RipartizioneFatturaCommesse: m.vuoto }));
vi.mock("@/pages/azienda/fatturazione/editor/EditorFatturazioneElettronicaSection", () => ({
  EditorFatturazioneElettronicaSection: m.vuoto, APRI_FATTURAZIONE_ELETTRONICA: "apri-fe",
}));
vi.mock("@/pages/azienda/fatturazione/editor/EditorCommessaRiferimentiSection", () => ({
  EditorCommessaRiferimentiSection: m.vuoto, APRI_RIFERIMENTI_PA: "apri-riferimenti",
}));
vi.mock("@/pages/azienda/fatturazione/editor/EditorSendEmailDialog", () => ({
  EditorSendEmailDialog: ({ open }: { open: boolean }) => (open ? <p>Finestra email</p> : null),
}));

import EditorDocumento from "@/pages/azienda/fatturazione/EditorDocumento";
import { EditorContributiRitenuteSection } from "@/pages/azienda/fatturazione/editor/EditorContributiRitenuteSection";
import { EditorOpzioniAvanzateSection } from "@/pages/azienda/fatturazione/editor/EditorOpzioniAvanzateSection";
import { EditorPagamentoSection } from "@/pages/azienda/fatturazione/editor/EditorPagamentoSection";
import { EditorRigheSection } from "@/pages/azienda/fatturazione/editor/EditorRigheSection";
import { EditorTotaliSection } from "@/pages/azienda/fatturazione/editor/EditorTotaliSection";
import { useEditorState } from "@/pages/azienda/fatturazione/editor/useEditorState";

Element.prototype.scrollIntoView ??= () => {};
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const RIGA = {
  id: "riga-1", numero_linea: 1, descrizione: "Posa pavimento", quantita: 2, unita_misura: "m²", prezzo_unitario: 10,
  aliquota_iva: "22", imponibile: 20, imposta: 4.4, totale_riga: 24.4,
};
const BOZZA = {
  id: "bozza-1", version: 1, company_id: "azienda-1", tipo: "fattura", stato: "bozza", numero: "Bozza FATT0001",
  data_emissione: "2026-12-23", created_at: "2026-12-23T08:00:00Z", updated_at: "2026-12-23T08:01:00Z",
  metodo_pagamento_codice: "MP05", cliente_snapshot: { ragione_sociale: "Cliente di prova S.r.l." },
  righe: [RIGA], riepilogo_iva: [],
  scadenze_pagamento: [{ numero_rata: 1, data_scadenza: "2027-01-22", importo: 24.4, metodo_pagamento: "MP05", pagato: false }],
  subtotale: 20, imponibile_totale: 20, iva_totale: 4.4, totale_documento: 24.4, totale_da_pagare: 24.4,
} as unknown as DocumentoFiscale;

type Dati = Record<string, unknown> & { righe: Array<Record<string, unknown>>; scadenze_pagamento: Array<Record<string, unknown>> };

function Editor({ documento }: { documento: DocumentoFiscale }) {
  const { state, dispatch, saveNow } = useEditorState(documento);
  if (!state._initialized) return null;
  return (
    <>
      <EditorRigheSection state={state} dispatch={dispatch} />
      <EditorPagamentoSection state={state} dispatch={dispatch} />
      <EditorOpzioniAvanzateSection state={state} dispatch={dispatch} />
      <EditorContributiRitenuteSection state={state} dispatch={dispatch} />
      <EditorTotaliSection state={state} dispatch={dispatch} />
      <button onClick={() => { saveNow().catch((errore: Error) => m.fermato(errore.message)); }}>Salva adesso</button>
    </>
  );
}

const monta = (cambi: Partial<Record<keyof DocumentoFiscale, unknown>> = {}) =>
  render(<Editor documento={{ ...BOZZA, ...cambi } as DocumentoFiscale} />);
const salvaAdesso = () => fireEvent.click(screen.getByRole("button", { name: "Salva adesso" }));
const ultimo = () => m.salva.mock.calls.at(-1)?.[0] as Dati;
async function salvato(): Promise<Dati> {
  salvaAdesso();
  await waitFor(() => expect(m.salva).toHaveBeenCalled());
  return ultimo();
}

/** Il campo sotto la sua etichetta: si trova allo stesso modo prima e dopo la correzione. */
const campoDi = (etichetta: string) => screen.getByText(etichetta).parentElement!.querySelector("input") as HTMLInputElement;
const apriRiga = () => fireEvent.click(screen.getByRole("button", { name: "Modifica la riga 1" }));
const apri = (sezione: string) => fireEvent.click(screen.getByText(sezione));
function accendi(etichetta: string) {
  let vicino: HTMLElement | null = screen.getByText(etichetta);
  while (vicino && !vicino.querySelector('[role="switch"]')) vicino = vicino.parentElement;
  fireEvent.click(vicino!.querySelector('[role="switch"]')!);
}

interface Campo { prepara: () => void; campo: () => HTMLInputElement; arriva: (dati: Dati) => unknown; dove: RegExp }
const dellaRiga = (etichetta: string, chiave: string, dove: RegExp): Campo =>
  ({ prepara: apriRiga, campo: () => campoDi(etichetta), arriva: (d) => d.righe[0][chiave], dove });
const opzione = (etichetta: string, chiave: string, dove: RegExp, prima?: string): Campo => ({
  prepara: () => { apri("Opzioni avanzate"); if (prima) accendi(prima); },
  campo: () => campoDi(etichetta), arriva: (d) => d[chiave], dove,
});
const aliquota = (voce: string, chiave: string, dove: RegExp): Campo => ({
  prepara: () => { apri("Contributi e Ritenute"); accendi(voce); },
  campo: () => campoDi("Aliquota %"), arriva: (d) => d[chiave], dove,
});

const CAMPI: Array<[nome: string, campo: Campo]> = [
  ["la quantità", dellaRiga("Quantità", "quantita", /Riga 1.*quantità/i)],
  ["il prezzo", dellaRiga("Prezzo", "prezzo_unitario", /Riga 1.*prezzo/i)],
  ["lo sconto della riga", dellaRiga("Sconto %", "sconto_percentuale", /Riga 1.*sconto/i)],
  ["l'importo di una rata", {
    prepara: () => {}, campo: () => screen.getByLabelText("Importo rata 1") as HTMLInputElement,
    arriva: (d) => d.scadenze_pagamento[0].importo, dove: /Rata 1/i,
  }],
  ["lo sconto sul totale", opzione("Sconto %", "sconto_globale_percentuale", /Sconto sul totale/i)],
  ["l'arrotondamento", opzione("Arrotondamento (€)", "arrotondamento", /Arrotondamento/i)],
  ["il bollo", opzione("Importo bollo", "bollo_importo", /bollo/i, "Imposta di bollo virtuale")],
  ["l'aliquota della cassa", aliquota("Cassa previdenziale", "cassa_aliquota", /cassa previdenziale/i)],
  ["l'aliquota della rivalsa", aliquota("Rivalsa INPS (Gestione Separata)", "rivalsa_aliquota", /rivalsa INPS/i)],
  ["l'aliquota della ritenuta", aliquota("Ritenuta d'acconto", "ritenuta_aliquota", /ritenuta d'acconto/i)],
  ["l'aliquota dell'altra ritenuta", aliquota("Altra ritenuta", "altra_ritenuta_aliquota", /altra ritenuta/i)],
];

beforeEach(() => {
  vi.clearAllMocks();
  let versione = 1;
  m.salva.mockImplementation(async () => ({ ...BOZZA, version: ++versione }));
  m.doc = BOZZA;
  localStorage.clear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe.each(CAMPI)("Editor della fattura: %s", (_nome, { prepara, campo, arriva, dove }) => {
  it.each(IMPORTI_BATTUTI)("battuto «%s» resta scritto così e si salva %s", async (scritto, letto) => {
    monta();
    prepara();
    riscrivi(campo(), scritto);
    expect(campo()).toHaveValue(scritto);
    expect(arriva(await salvato())).toBe(letto);
  });

  it("«12o» resta scritto, si vede e ferma il salvataggio dicendo dove; corretto, si salva", async () => {
    monta();
    prepara();
    riscrivi(campo(), "12o");
    expect(campo()).toHaveValue("12o");
    expect(campo()).toBeInvalid();
    expect(screen.getByText("Numero non valido")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/NaN/);
    salvaAdesso();
    await waitFor(() => expect(m.fermato).toHaveBeenCalledWith(expect.stringMatching(dove)));
    expect(m.salva).not.toHaveBeenCalled();
    riscrivi(campo(), "12");
    expect(campo()).toBeValid();
    expect(arriva(await salvato())).toBe(12);
  });
});

describe("Editor della fattura: il salvataggio automatico", () => {
  it("si ferma finché un numero non si legge e riparte da solo quando è corretto", async () => {
    vi.useFakeTimers();
    monta();
    apriRiga();
    riscrivi(campoDi("Quantità"), "12o");
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(m.salva).not.toHaveBeenCalled();
    riscrivi(campoDi("Quantità"), "1.250");
    await act(async () => { await vi.advanceTimersByTimeAsync(2_100); });
    expect(m.salva).toHaveBeenCalledTimes(1);
    expect(ultimo().righe[0]).toMatchObject({ quantita: 1250, imponibile: 12_500 });
  });

  it("si ferma anche se il numero vuoto era già vuoto: un arrotondamento che non si legge non è «nessuna modifica»", async () => {
    vi.useFakeTimers();
    monta({ arrotondamento: null });
    apri("Opzioni avanzate");
    riscrivi(campoDi("Arrotondamento (€)"), "o");
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(m.salva).not.toHaveBeenCalled();
    salvaAdesso();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(m.fermato).toHaveBeenCalledWith(expect.stringMatching(/Arrotondamento/));
  });
});

describe("Editor della fattura: il numero sbagliato resta visibile anche a riga o sezione chiusa", () => {
  it("la riga chiusa lo dice al posto di quantità e prezzo, e il salvataggio resta fermo", async () => {
    monta();
    apriRiga();
    riscrivi(campoDi("Quantità"), "12o");
    fireEvent.click(screen.getByRole("button", { name: "Chiudi riga" }));
    expect(within(screen.getByRole("button", { name: "Modifica la riga 1" })).getAllByText("Numero non valido").length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/NaN/);
    salvaAdesso();
    await waitFor(() => expect(m.fermato).toHaveBeenCalled());
    expect(m.salva).not.toHaveBeenCalled();
    apriRiga();
    expect(campoDi("Quantità")).toBeInvalid();
    riscrivi(campoDi("Quantità"), "3,5");
    expect((await salvato()).righe[0].quantita).toBe(3.5);
  });

  it.each([
    ["Opzioni avanzate", "Arrotondamento (€)", undefined],
    ["Contributi e Ritenute", "Aliquota %", "Ritenuta d'acconto"],
  ])("la sezione «%s» chiusa lo dice nel titolo", (sezione, etichetta, voce) => {
    monta();
    apri(sezione);
    if (voce) accendi(voce);
    riscrivi(campoDi(etichetta), "2o");
    fireEvent.click(screen.getByText(sezione));
    expect(within(screen.getByText(sezione).closest("button")!).getByText("Numero non valido")).toBeInTheDocument();
  });

  it("un'aliquota che non si legge di una voce spenta non ferma niente, e riaccendendola torna quella di sempre", async () => {
    monta();
    apri("Contributi e Ritenute");
    accendi("Ritenuta d'acconto");
    riscrivi(campoDi("Aliquota %"), "2o");
    accendi("Ritenuta d'acconto");
    apriRiga();
    riscrivi(campoDi("Quantità"), "3");
    const dati = await salvato();
    expect(dati.righe[0].quantita).toBe(3);
    expect(dati.ritenuta_aliquota ?? null).toBeNull();
    accendi("Ritenuta d'acconto");
    expect(campoDi("Aliquota %")).toHaveValue("20");
  });

  it("la riga chiusa scrive la quantità con la virgola", () => {
    monta({ righe: [{ ...RIGA, quantita: 12.5 }] });
    expect(screen.getByRole("button", { name: "Modifica la riga 1" })).toHaveTextContent("12,5 m²");
  });
});

describe("Editor della fattura: il prezzo", () => {
  it("vuoto è «da definire», e riscritto torna un prezzo", async () => {
    monta();
    apriRiga();
    fireEvent.change(campoDi("Prezzo"), { target: { value: "" } });
    expect((await salvato()).righe[0]).toMatchObject({ prezzo_da_definire: true, prezzo_unitario: 0 });
    battiTasti(campoDi("Prezzo"), "1.250,50");
    salvaAdesso();
    await waitFor(() => expect(m.salva).toHaveBeenCalledTimes(2));
    expect(ultimo().righe[0]).toMatchObject({ prezzo_da_definire: false, prezzo_unitario: 1250.5 });
  });

  it("col meno davanti resta: una riga di sconto o di acconto già fatturato", async () => {
    monta();
    apriRiga();
    riscrivi(campoDi("Prezzo"), "-1.500,50");
    expect((await salvato()).righe[0].prezzo_unitario).toBe(-1500.5);
  });

  it.each([["9", 7.377], ["99,9", 81.8852], ["122", 100], ["1.250,50", 1025]])(
    "con «Prezzi lordi» battuto «%s» resta scritto così e nella riga va il netto %s", async (scritto, netto) => {
      monta();
      fireEvent.click(screen.getByRole("checkbox", { name: "Prezzi lordi (IVA inclusa)" }));
      apriRiga();
      riscrivi(campoDi("Lordo"), scritto);
      expect(campoDi("Lordo")).toHaveValue(scritto);
      expect((await salvato()).righe[0].prezzo_unitario).toBe(netto);
    });

  it("con «Prezzi lordi» un netto già salvato si vede al lordo da cui viene, non a 8,9999", () => {
    monta({ righe: [{ ...RIGA, prezzo_unitario: 7.377 }] });
    fireEvent.click(screen.getByRole("checkbox", { name: "Prezzi lordi (IVA inclusa)" }));
    apriRiga();
    expect(campoDi("Lordo")).toHaveValue("9");
  });
});

describe("Editor della fattura: importi già salvati con tre decimali", () => {
  it("ritoccandoli non cambiano grandezza", async () => {
    monta({ righe: [{ ...RIGA, quantita: 1.234, prezzo_unitario: 12.345 }] });
    apriRiga();
    expect(campoDi("Quantità")).toHaveValue("1,234");
    battiTasti(campoDi("Quantità"), "5");
    fireEvent.change(campoDi("Prezzo"), { target: { value: "12,346" } });
    expect((await salvato()).righe[0]).toMatchObject({ quantita: 1.2345, prezzo_unitario: 12.346 });
  });
});

describe("Editor della fattura: bollo e sconto sul totale", () => {
  it("il bollo svuotato torna ai 2 € di legge, senza rimettere il numero mentre si riscrive", async () => {
    monta({ bollo_virtuale: true, bollo_importo: 3 });
    apri("Opzioni avanzate");
    fireEvent.change(campoDi("Importo bollo"), { target: { value: "" } });
    expect(campoDi("Importo bollo")).toHaveValue("");
    expect((await salvato()).bollo_importo).toBe(2);
    battiTasti(campoDi("Importo bollo"), "4");
    expect(campoDi("Importo bollo")).toHaveValue("4");
    fireEvent.change(campoDi("Importo bollo"), { target: { value: "" } });
    fireEvent.blur(campoDi("Importo bollo"));
    expect(campoDi("Importo bollo")).toHaveValue("2");
  });

  it("un bollo che non si legge vale 2 € nel riepilogo come nel totale, non zero in uno e due nell'altro", () => {
    monta({ bollo_virtuale: true, bollo_importo: 3 });
    apri("Opzioni avanzate");
    riscrivi(campoDi("Importo bollo"), "3o");
    expect(screen.getByText("Bollo virtuale").parentElement).toHaveTextContent("+2,00 €");
  });

  it("«+ Sconto sul totale»: 12,5 è 12,5, oltre il cento si ferma a cento, vuoto è nessuno sconto", async () => {
    monta();
    fireEvent.click(screen.getByRole("button", { name: /Sconto sul totale/ }));
    riscrivi(campoDi("Sconto % sul totale"), "12,5");
    expect(screen.getByRole("button", { name: "+ Sconto sul totale (12,5%)", hidden: true })).toBeInTheDocument();
    expect((await salvato()).sconto_globale_percentuale).toBe(12.5);
    riscrivi(campoDi("Sconto % sul totale"), "150");
    expect(campoDi("Sconto % sul totale")).toHaveValue("100");
    fireEvent.change(campoDi("Sconto % sul totale"), { target: { value: "" } });
    salvaAdesso();
    await waitFor(() => expect(m.salva).toHaveBeenCalledTimes(2));
    expect(ultimo().sconto_globale_percentuale).toBeNull();
  });

  it("«+ Sconto sul totale» che non si legge ferma il salvataggio e si vede sul pulsante", async () => {
    monta();
    const pulsante = () => screen.getByRole("button", { name: /^\+ Sconto sul totale/, hidden: true });
    fireEvent.click(pulsante());
    riscrivi(campoDi("Sconto % sul totale"), "1o");
    expect(campoDi("Sconto % sul totale")).toBeInvalid();
    expect(pulsante().className).toMatch(/destructive/);
    salvaAdesso();
    await waitFor(() => expect(m.fermato).toHaveBeenCalledWith(expect.stringMatching(/Sconto sul totale/)));
    expect(m.salva).not.toHaveBeenCalled();
  });
});

const dueRate = [36.6, 85.4].map((importo, i) => ({ ...(BOZZA.scadenze_pagamento as object[])[0], numero_rata: i + 1, importo }));
describe("Editor della fattura: le rate mentre un numero non si legge", () => {
  it("restano quelle dell'ultimo numero letto, senza dire che non tornano né offrire di rifarle", async () => {
    monta({ righe: [{ ...RIGA, quantita: 1, prezzo_unitario: 100 }], scadenze_pagamento: dueRate, totale_da_pagare: 122 });
    apriRiga();
    riscrivi(campoDi("Quantità"), "2o");
    expect(screen.getByLabelText("Importo rata 1")).toHaveValue("73,2");
    expect(screen.queryByText("Somma ≠ totale")).toBeNull();
    expect(screen.queryByRole("button", { name: "Ripartisci in parti uguali" })).toBeNull();
    riscrivi(campoDi("Quantità"), "3");
    expect((await salvato()).scadenze_pagamento.map((r) => r.importo)).toEqual([109.8, 256.2]);
  });

  it("una rata che non si legge lo dice sotto il suo campo, non anche in fondo", () => {
    monta({ righe: [{ ...RIGA, quantita: 1, prezzo_unitario: 100 }], scadenze_pagamento: dueRate, totale_da_pagare: 122 });
    riscrivi(screen.getByLabelText("Importo rata 1") as HTMLInputElement, "36o");
    expect(screen.getAllByText("Numero non valido")).toHaveLength(1);
    expect(screen.queryByText("Somma ≠ totale")).toBeNull();
  });
});

describe("Editor della fattura: i calcoli di aiuto", () => {
  it("«Calcolo inverso» legge il punto delle migliaia e non calcola su un testo che non si legge", () => {
    monta();
    fireEvent.click(screen.getByRole("button", { name: "Calcolo inverso" }));
    riscrivi(campoDi("Prezzo IVA inclusa (€)"), "1.220");
    expect(screen.getByText("1.000,0000 €")).toBeInTheDocument();
    riscrivi(campoDi("Prezzo IVA inclusa (€)"), "1.22o");
    expect(campoDi("Prezzo IVA inclusa (€)")).toBeInvalid();
    expect(screen.queryByText("Prezzo netto")).toBeNull();
  });

  it("«Beni significativi» non aggiunge righe da un importo che non si legge", () => {
    monta();
    fireEvent.click(screen.getByRole("button", { name: /Beni significativi/ }));
    battiTasti(screen.getByPlaceholderText("es. Caldaia a condensazione 25 kW"), "Caldaia");
    riscrivi(screen.getByPlaceholderText("27.500,00"), "27.5oo");
    expect(screen.getByPlaceholderText("27.500,00")).toBeInvalid();
    expect(screen.getByRole("button", { name: "Aggiungi le righe" })).toBeDisabled();
    riscrivi(screen.getByPlaceholderText("27.500,00"), "27.500");
    expect(screen.getByRole("button", { name: "Aggiungi le righe" })).toBeEnabled();
    riscrivi(screen.getByPlaceholderText("800,00"), "8oo");
    expect(screen.getByRole("button", { name: "Aggiungi le righe" })).toBeDisabled();
    expect(screen.queryByText(/Il totale non basta nemmeno/)).toBeNull();
  });

  it("«Beni significativi» conta le altre prestazioni dalle righe: con una riga da correggere dice quale e aspetta", () => {
    monta({ righe: [{ ...RIGA, aliquota_iva: "10" }] });
    apriRiga();
    riscrivi(campoDi("Quantità"), "2o");
    fireEvent.click(screen.getByRole("button", { name: /Beni significativi/ }));
    battiTasti(screen.getByPlaceholderText("es. Caldaia a condensazione 25 kW"), "Caldaia");
    riscrivi(screen.getByPlaceholderText("27.500,00"), "27.500");
    const finestra = within(screen.getByRole("dialog"));
    expect(finestra.getByRole("button", { name: "Aggiungi le righe" })).toBeDisabled();
    expect(finestra.getByText(/Riga 1.*quantità/)).toBeInTheDocument();
    expect(finestra.queryByText(/Il totale non basta nemmeno/)).toBeNull();
  });
});

function Destinazione() {
  const posizione = useLocation();
  return <output>{posizione.pathname + posizione.search}</output>;
}
async function montaPagina(cambi: Partial<Record<keyof DocumentoFiscale, unknown>> = {}) {
  m.doc = { ...BOZZA, ...cambi };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/azienda/documenti/bozza-1"]}>
        <Routes>
          <Route path="/azienda/documenti/:id" element={<EditorDocumento />} />
          <Route path="/azienda/documenti" element={<Destinazione />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: "Modifica la riga 1" });
  apriRiga();
  riscrivi(campoDi("Quantità"), "12o");
}

describe("Editor della fattura: la pagina con un numero che non si legge", () => {
  const motivo = expect.objectContaining({ description: expect.stringMatching(/Riga 1.*quantità/i) });

  it("«Salva bozza» dice perché non salva, e uscendo si resta sulla pagina", async () => {
    await montaPagina();
    fireEvent.click(screen.getByRole("button", { name: "Salva bozza" }));
    await waitFor(() => expect(m.errore).toHaveBeenCalledWith("Modifiche non salvate", motivo));
    expect(m.salva).not.toHaveBeenCalled();
    expect(m.successo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Torna ai documenti" }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Salva bozza" }));
    });
    expect(m.errore).toHaveBeenCalledTimes(2);
    // La finestra si toglie: il campo da correggere sta sotto.
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(campoDi("Quantità")).toHaveValue("12o");
    expect(screen.queryByText("/azienda/documenti?stato=bozza")).toBeNull();
    expect(m.salva).not.toHaveBeenCalled();
  });

  it("«Emetti» non emette e il riepilogo dice una volta sola cosa correggere", async () => {
    await montaPagina({ cliente_snapshot: { ragione_sociale: "Cliente di prova S.r.l.", partita_iva: "01234567897" } });
    fireEvent.click(screen.getByRole("button", { name: "Emetti" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(m.emetti).not.toHaveBeenCalled();
    const riepilogo = within(screen.getByTestId("mancanze-riepilogo"));
    expect(riepilogo.getAllByRole("button", { name: /Riga 1/ })).toHaveLength(1);
    expect(riepilogo.getByRole("button", { name: /Riga 1.*quantità/i })).toBeInTheDocument();
  });

  it("nel riepilogo è rosso da subito, perché ferma anche il salvataggio; quello che manca resta grigio", async () => {
    await montaPagina({ cliente_snapshot: {} });
    const riepilogo = within(screen.getByTestId("mancanze-riepilogo"));
    expect(riepilogo.getByRole("button", { name: /Riga 1.*quantità/i }).className).toMatch(/text-destructive/);
    for (const manca of riepilogo.getAllByRole("button", { name: /^Da completare/ })) {
      expect(manca.className).toMatch(/text-muted-foreground/);
    }
  });

  it("un avviso porta alla sua riga o al suo campo, non solo alla sezione: in una fattura lunga era da cercare", async () => {
    await montaPagina({ scadenze_pagamento: dueRate });
    riscrivi(screen.getByLabelText("Importo rata 2"), "1.98o");
    const arrivi: Element[] = [];
    const portato = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) { arrivi.push(this); });
    try {
      const riepilogo = within(screen.getByTestId("mancanze-riepilogo"));
      fireEvent.click(riepilogo.getByRole("button", { name: /Rata 2/ }));
      fireEvent.click(riepilogo.getByRole("button", { name: /Riga 1/ }));
      expect(arrivi).toHaveLength(2);
      expect(arrivi[0]).toBe(screen.getByLabelText("Importo rata 2"));
      expect(arrivi[1]).toContainElement(campoDi("Quantità"));
      expect(arrivi[1].id).not.toBe("ed-righe");
    } finally { portato.mockRestore(); }
  });

  it("il PDF, l'email e la conversione, che partono dalla versione salvata, si fermano invece di usare quella vecchia", async () => {
    await montaPagina({ stato: "emessa", numero: "FT-2026-0025", numero_progressivo: 25 });
    fireEvent.click(screen.getByRole("button", { name: "PDF" }));
    expect(m.errore).toHaveBeenCalledWith("Modifiche non salvate", motivo);
    expect(m.pdf).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Email" }));
    expect(m.errore).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Finestra email")).toBeNull();
    cleanup();
    m.errore.mockClear();
    await montaPagina({ tipo: "proforma" });
    fireEvent.pointerDown(screen.getByRole("button", { name: "Altre azioni sul documento" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Converti in Fattura" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Converti in Fattura" }));
    expect(m.errore).toHaveBeenCalledWith("Modifiche non salvate", motivo);
    expect(m.converti).not.toHaveBeenCalled();
  });

  it("l'anteprima accanto non scrive mai «NaN», quella da stampare non si apre", async () => {
    localStorage.setItem("editor-fattura-anteprima", "1");
    await montaPagina();
    expect(screen.getByLabelText("Anteprima del documento")).toHaveTextContent("Posa pavimento");
    expect(document.body.textContent).not.toMatch(/NaN/);
    fireEvent.click(screen.getByRole("button", { name: "Anteprima" }));
    expect(m.errore).toHaveBeenCalledWith("Modifiche non salvate", motivo);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
